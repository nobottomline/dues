import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it, onTestFinished } from "vitest"
import { parseDevice, passkeyProvider } from "../shared/devices"

const UA = {
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
  iphoneApp:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
  linuxFirefox:
    "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0",
  yandex:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 YaBrowser/25.10.0.0 Safari/537.36",
}

describe("devices", () => {
  it("names the device and browser from the user agent", () => {
    expect(parseDevice(UA.macSafari)).toMatchObject({
      platform: "mac",
      browser: "safari",
      kind: "desktop",
    })
    expect(parseDevice(UA.iphoneSafari)).toMatchObject({
      platform: "iphone",
      browser: "safari",
      kind: "phone",
    })
    expect(parseDevice(UA.iphoneChrome).browser).toBe("chrome")
    expect(parseDevice(UA.windowsEdge)).toMatchObject({
      platform: "windows",
      browser: "edge",
    })
    expect(parseDevice(UA.androidChrome)).toMatchObject({
      platform: "android",
      browser: "chrome",
      kind: "phone",
    })
    expect(parseDevice(UA.linuxFirefox)).toMatchObject({
      platform: "linux",
      browser: "firefox",
    })
    expect(parseDevice(UA.yandex).browser).toBe("yandex")
    expect(parseDevice(null)).toMatchObject({ platform: null, browser: null })
  })

  it("uses the client's hints for what the user agent hides", () => {
    // iPadOS says "Macintosh"; only the touch screen gives it away.
    expect(
      parseDevice(UA.macSafari, { app: false, touch: true })
    ).toMatchObject({ platform: "ipad", kind: "tablet" })
    expect(parseDevice(UA.iphoneApp, { app: true, touch: true })).toMatchObject(
      { platform: "iphone", app: true }
    )
  })
})

describe("passkey providers", () => {
  const zero = "00000000-0000-0000-0000-000000000000"
  it("names known providers by their AAGUID", () => {
    expect(
      passkeyProvider({
        aaguid: "EA9B8D66-4D01-1D21-3CE4-B6B48CB575D4",
        backedUp: true,
        transports: "internal,hybrid",
        createdOn: "android",
      })
    ).toMatchObject({ kind: "known", name: "Google Password Manager" })
    expect(
      passkeyProvider({
        aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
        backedUp: true,
        transports: "internal,hybrid",
        createdOn: null,
      }).kind
    ).toBe("icloud")
  })

  it("recognises iCloud Keychain when Apple hides the provider", () => {
    const apple = {
      aaguid: zero,
      backedUp: true,
      transports: "hybrid,internal",
    }
    expect(passkeyProvider({ ...apple, createdOn: "mac" }).kind).toBe("icloud")
    // Older passkeys: where they were made is unknown.
    expect(passkeyProvider({ ...apple, createdOn: null }).kind).toBe("icloud")
    expect(
      passkeyProvider({
        ...apple,
        transports: "internal",
        createdOn: "windows",
      }).kind
    ).toBe("synced")
  })

  it("tells device-bound passkeys from security keys", () => {
    expect(
      passkeyProvider({
        aaguid: zero,
        backedUp: false,
        transports: "usb,nfc",
        createdOn: "mac",
      }).kind
    ).toBe("securityKey")
    expect(
      passkeyProvider({
        aaguid: zero,
        backedUp: false,
        transports: "internal",
        createdOn: "windows",
      }).kind
    ).toBe("device")
  })
})

describe("sessions and passkeys on the account page", () => {
  it("lists sessions by device and signs out one of them", async () => {
    process.env.DUES_FX_SYNC = "0"
    const { openServer } = await import("../server/server")
    const { createApp } = await import("../server/app")
    const { createOwner } = await import("../server/auth")
    const { recordSessionStart, adoptPasskeys } =
      await import("../server/sign-ins")
    const dir = mkdtempSync(join(tmpdir(), "dues-sign-ins-"))
    // Gone even when the server fails to open or the test times out
    // inside it.
    onTestFinished(() =>
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      })
    )
    const server = await openServer({
      dataDir: dir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: "sign-ins-secret-sign-ins-secret-xx",
    })
    // Registered last, so it runs first: closed before the dir goes away.
    onTestFinished(() => server.close())
    const user = await createOwner(server.auth, {
      name: "Anna",
      username: "anna",
      password: "anna password 1",
    })
    server.control.createWorkspace(user.id, "Home")
    const app = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => null,
    })
    const origin = "http://localhost:5173"
    const signIn = async (userAgent: string, client = "") => {
      const res = await app.request("/api/session/password", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "user-agent": userAgent,
          "x-dues-client": client,
        },
        body: JSON.stringify({ login: "anna", password: "anna password 1" }),
      })
      expect(res.status).toBe(200)
      return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ")
    }
    // Places come from the server's own database; a stand-in here.
    const looked: string[] = []
    Object.defineProperty(server.control.signIns, "geo", {
      value: {
        enabled: true,
        fromHeaders: () => null,
        lookup: async (ips: string[]) => {
          looked.push(...ips)
          return new Map(
            ips.map((ip) => [
              ip,
              ip === "127.0.0.1"
                ? null
                : { country: "RU", city: { en: "Moscow" } },
            ])
          )
        },
        source: async () => ({
          attribution: "IP geolocation by DB-IP",
          url: "https://db-ip.com",
        }),
      },
    })
    const mac = await signIn(UA.macSafari)
    const phone = await signIn(UA.iphoneApp, "app touch")

    type Session = {
      id: string
      current: boolean
      device: { platform: string; browser: string | null; app: boolean }
      method: string | null
      place: unknown
    }
    const list = async (cookie: string) => {
      const res = await app.request("/api/v1/me/sessions", {
        headers: { cookie, "x-dues-client": "" },
      })
      expect(res.status).toBe(200)
      return ((await res.json()) as { sessions: Session[] }).sessions
    }
    const fromMac = await list(mac)
    expect(fromMac).toHaveLength(2)
    expect(fromMac[0]).toMatchObject({
      current: true,
      method: "password",
      device: { platform: "mac", browser: "safari" },
    })
    const phoneSession = fromMac[1]
    // Local addresses have no place; nothing is looked up twice.
    expect(fromMac[0].place).toBeNull()
    const lookedOnce = looked.length
    await list(mac)
    expect(looked.length).toBe(lookedOnce)
    server.sqlite
      .prepare(
        `update session_details set last_ip = '93.184.216.34' where session_id = ?`
      )
      .run(phoneSession.id)
    const placed = await app.request("/api/v1/me/sessions", {
      headers: { cookie: mac },
    })
    const placedBody = (await placed.json()) as {
      sessions: (Session & { place: unknown })[]
      geo: { attribution: string } | null
    }
    expect(
      placedBody.sessions.find((x) => x.id === phoneSession.id)?.place
    ).toEqual({
      country: "RU",
      city: { en: "Moscow" },
    })
    expect(placedBody.geo?.attribution).toMatch(/DB-IP/)
    expect(phoneSession.device).toMatchObject({ platform: "iphone", app: true })

    // This device signs out the usual way, not from the list.
    const self = await app.request(`/api/v1/me/sessions/${fromMac[0].id}`, {
      method: "DELETE",
      headers: { cookie: mac, origin },
    })
    expect(self.status).toBe(400)

    const revoked = await app.request(
      `/api/v1/me/sessions/${phoneSession.id}`,
      { method: "DELETE", headers: { cookie: mac, origin } }
    )
    expect(revoked.status).toBe(204)
    expect(
      (await app.request("/api/v1/me", { headers: { cookie: phone } })).status
    ).toBe(401)
    expect(await list(mac)).toHaveLength(1)
    // Another person's session (or a gone one) cannot be named.
    expect(
      (
        await app.request(`/api/v1/me/sessions/${phoneSession.id}`, {
          method: "DELETE",
          headers: { cookie: mac, origin },
        })
      ).status
    ).toBe(404)

    // /me says when the password was set and since when the account exists.
    const me = (await (
      await app.request("/api/v1/me", { headers: { cookie: mac } })
    ).json()) as { memberSince: string | null; passwordChangedAt: string }
    expect(me.memberSince).toMatch(/^\d{4}-/)
    expect(me.passwordChangedAt).toMatch(/^\d{4}-/)

    // New passkeys are made for the account's sign-in name, not "Mac".
    const options = await app.request(
      "/api/auth/passkey/generate-register-options",
      { headers: { cookie: mac, origin } }
    )
    expect(options.status).toBe(200)
    expect(options.headers.getSetCookie().join()).toMatch(/passkey/)
    const body = (await options.json()) as {
      user: { id: string; name: string; displayName: string }
    }
    expect(body.user.name).toBe("anna")
    expect(body.user.displayName).toBe("Anna")
    const again = (await (
      await app.request("/api/auth/passkey/generate-register-options", {
        headers: { cookie: mac, origin },
      })
    ).json()) as typeof body
    expect(again.user.id).toBe(body.user.id)

    // An older passkey named after the Mac it was made on: the name goes,
    // the provider's shows; a passkey sign-in is noted with its handle.
    server.sqlite
      .prepare(
        `insert into auth_passkeys (id, name, "publicKey", "userId", "credentialID",
           counter, "deviceType", "backedUp", transports, "createdAt", aaguid)
         values ('pk1', 'Mac', 'key', ?, 'cred-1', 0, 'multiDevice', 1,
           'hybrid,internal', ?, '00000000-0000-0000-0000-000000000000')`
      )
      .run(user.id, new Date().toISOString())
    adoptPasskeys(server.sqlite)
    recordSessionStart(
      server.sqlite,
      { id: "s-passkey", userId: user.id, userAgent: UA.iphoneSafari },
      {
        path: "/passkey/verify-authentication",
        body: { response: { id: "cred-1", response: { userHandle: "h-1" } } },
        headers: new Headers({ "x-dues-client": "touch" }),
      },
      "pk1"
    )
    const passkeys = (await (
      await app.request("/api/v1/me/passkeys", { headers: { cookie: mac } })
    ).json()) as {
      rpId: string
      passkeys: {
        id: string
        name: string | null
        provider: { kind: string }
        userHandle: string | null
        lastUsedOn: { platform: string } | null
      }[]
    }
    expect(passkeys.passkeys).toEqual([
      expect.objectContaining({
        id: "pk1",
        name: null,
        provider: expect.objectContaining({ kind: "icloud" }),
        userHandle: "h-1",
        lastUsedOn: expect.objectContaining({ platform: "iphone" }),
      }),
    ])
    // A name chosen afterwards stays, even "Mac".
    server.sqlite.prepare(`update auth_passkeys set name = 'Mac'`).run()
    adoptPasskeys(server.sqlite)
    expect(
      (
        server.sqlite.prepare(`select name from auth_passkeys`).get() as {
          name: string
        }
      ).name
    ).toBe("Mac")

    // Renaming to nothing goes back to the provider's name; other
    // people's passkeys cannot be named.
    const rename = (id: string, name: string | null) =>
      app.request(`/api/v1/me/passkeys/${id}`, {
        method: "PATCH",
        headers: { cookie: mac, origin, "content-type": "application/json" },
        body: JSON.stringify({ name }),
      })
    expect((await rename("pk1", "Laptop")).status).toBe(204)
    expect((await rename("pk1", "  ")).status).toBe(204)
    expect(
      server.sqlite.prepare(`select name from auth_passkeys`).get()
    ).toEqual({ name: null })
    // Someone else's passkey: not found, and left as it was.
    server.sqlite
      .prepare(
        `insert into auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt")
         values ('u2', 'Boris', 'boris@users.dues.local', 1, ?, ?)`
      )
      .run(new Date().toISOString(), new Date().toISOString())
    server.sqlite
      .prepare(
        `insert into auth_passkeys (id, name, "publicKey", "userId", "credentialID",
           counter, "deviceType", "backedUp", transports, "createdAt", aaguid)
         values ('pk-boris', 'Boris key', 'key', 'u2', 'cred-b', 0, 'singleDevice', 0,
           'usb', ?, null)`
      )
      .run(new Date().toISOString())
    expect((await rename("pk-boris", "mine now")).status).toBe(404)
    expect(
      server.sqlite
        .prepare(`select name from auth_passkeys where id = 'pk-boris'`)
        .get()
    ).toEqual({ name: "Boris key" })

    // Only a credential the server does not know may be reported to the
    // password manager as gone; an expired challenge is something else.
    const verify = (cookieHeader: string) =>
      app.request("/api/auth/passkey/verify-authentication", {
        method: "POST",
        headers: {
          cookie: cookieHeader,
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          response: {
            id: "cred-gone",
            rawId: "cred-gone",
            type: "public-key",
            response: {
              clientDataJSON: Buffer.from(
                JSON.stringify({ type: "webauthn.get", origin })
              ).toString("base64url"),
            },
          },
        }),
      })
    const challenge = await app.request(
      "/api/auth/passkey/generate-authenticate-options",
      { headers: { origin } }
    )
    const challengeCookie = challenge.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ")
    const gone = (await (await verify(challengeCookie)).json()) as {
      code?: string
    }
    const expired = (await (await verify("")).json()) as { code?: string }
    const { isUnknownPasskey } = await import("../src/lib/passkey-errors")
    expect(isUnknownPasskey(gone)).toBe(true)
    expect(expired.code).toBe("CHALLENGE_NOT_FOUND")
    expect(isUnknownPasskey(expired)).toBe(false)

    // A password change that signs out elsewhere starts a new session here,
    // confirmed with the password.
    const changed = await app.request("/api/auth/change-password", {
      method: "POST",
      headers: { cookie: mac, origin, "content-type": "application/json" },
      body: JSON.stringify({
        currentPassword: "anna password 1",
        newPassword: "anna password 2",
        revokeOtherSessions: true,
      }),
    })
    expect(changed.status).toBe(200)
    const fresh = changed.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ")
    const after = await list(fresh)
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ current: true, method: "password" })
  })
})
