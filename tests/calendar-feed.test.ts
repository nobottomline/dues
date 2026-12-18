import Database from "better-sqlite3"
import ICAL from "ical.js"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { addDays, today } from "../shared/dates"

const verification = vi.hoisted(() => ({
  afterMatch: undefined as ((password: string) => Promise<void>) | undefined,
}))

vi.mock("better-auth/crypto", async (load) => {
  const crypto = await load<typeof import("better-auth/crypto")>()
  return {
    ...crypto,
    verifyPassword: async (
      input: Parameters<typeof crypto.verifyPassword>[0]
    ) => {
      const matched = await crypto.verifyPassword(input)
      if (matched) await verification.afterMatch?.(input.password)
      return matched
    },
  }
})

// Subscribable renewal calendars end to end: the address, what a calendar
// app gets, conditional requests, and everything that turns it off.
// Synthetic people and data only.

const ORIGIN = "http://localhost:5173"
const SECRET = "test-secret-test-secret-test-secret"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function start(dir: string, options: { demo?: boolean } = {}) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: SECRET,
  })
  const app: App = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => "setup-token",
    demo: options.demo
      ? { username: "demo", password: "demo pass 1234" }
      : undefined,
  })
  return { server, app }
}

let ip = 0
function client(app: App) {
  return async (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      headers?: Record<string, string>
    } = {}
  ) => {
    const headers: Record<string, string> = {
      origin: ORIGIN,
      "x-real-ip": `10.7.${(++ip >> 8) % 250}.${ip % 250}`,
      ...init.headers,
    }
    if (init.body !== undefined) headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    const res = await app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
    const text = await res.text()
    return {
      status: res.status,
      headers: res.headers,
      text,
      json: text ? parse(text) : null,
    }
  }
}

const cookieOf = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

const pathOf = (url: string) => new URL(url).pathname

describe("renewal calendars", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""
  let ws = ""
  const day = today("UTC")

  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
        })
      ).headers
    )

  /** Someone new, invited by the admin to the workspace with `role`. */
  async function person(name: string, role: "viewer" | "editor" | "owner") {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const password = `${name} password 1234`
    await call("/api/invites/sign-up", {
      body: { token: invite.json.token, name, username: name, password },
    })
    const cookie = await login(name, password)
    const link = await call(`/api/v1/workspaces/${ws}/invites`, {
      cookie: admin,
      body: { role },
    })
    await call("/api/invites/accept", {
      cookie,
      body: { token: link.json.token },
    })
    const me = (await call("/api/v1/me", { cookie })).json
    return { cookie, id: me.user.id as string }
  }

  async function subscription(name: string, inDays: number, renewal = "auto") {
    const service = (
      await call("/api/v1/services", { cookie: admin, body: { name } })
    ).json
    const account = (
      await call("/api/v1/accounts", {
        cookie: admin,
        body: { serviceId: service.id, label: "Main", renewal },
      })
    ).json
    const end = addDays(day, inDays)
    const payment = (
      await call("/api/v1/payments", {
        cookie: admin,
        body: {
          accountId: account.id,
          paidOn: addDays(end, -30),
          periodStart: addDays(end, -30),
          periodEnd: end,
          amountMinor: 2000,
          currency: "USD",
        },
      })
    ).json
    return { service, account, payment }
  }

  const create = (cookie: string, body: object = {}, workspace = ws) =>
    call(`/api/v1/me/calendar/${workspace}`, { cookie, body })
  const feed = (url: string, headers: Record<string, string> = {}) =>
    call(pathOf(url), { headers })

  beforeAll(async () => {
    ctx = await start(mkdtempSync(join(tmpdir(), "dues-calendar-")))
    call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Admin",
        username: "admin",
        password: "admin password 123",
        reportingCurrency: "USD",
        timeZone: "UTC",
      },
    })
    admin = await login("admin", "admin password 123")
    ws = (await call("/api/v1/me", { cookie: admin })).json.workspaces[0].id
  })

  it("serves an empty ledger as a valid, empty calendar", async () => {
    const made = await create(admin)
    expect(made.status).toBe(201)
    expect(made.headers.get("cache-control")).toBe("no-store")
    expect(made.json.url).toMatch(
      /^http:\/\/localhost:5173\/api\/public\/calendar\/dcal_[\w-]{43}\.ics$/
    )
    const res = await feed(made.json.url)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8")
    const calendar = new ICAL.Component(ICAL.parse(res.text))
    expect(calendar.getAllSubcomponents("vevent")).toHaveLength(0)
    // Turned off again for the next tests to start clean.
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
  })

  it("shows the address once and keeps only its hash", async () => {
    await subscription("Claude", 3)
    await subscription("Cursor", -1, "manual")
    const made = await create(admin, { amounts: true, locale: "en" })
    const token = /dcal_[\w-]{43}/.exec(made.json.url)![0]
    const listed = await call("/api/v1/me/calendar", { cookie: admin })
    expect(listed.json).toMatchObject({
      available: true,
      secure: false,
      reach: "local",
      workspaces: [
        {
          id: ws,
          role: "owner",
          feed: { amounts: true, locale: "en", lastFetchedAt: null },
        },
      ],
    })
    expect(listed.text).not.toContain(token)
    const stored = ctx.server.sqlite
      .prepare("select * from calendar_feeds")
      .all() as Record<string, unknown>[]
    expect(JSON.stringify(stored)).not.toContain(token)
    // A second create would silently kill the address just shown: refused.
    expect((await create(admin)).status).toBe(409)
  })

  it("serves the renewals with the headers calendar apps expect", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    const res = await feed(json.url, {
      "user-agent": "macOS/26.1 (25B78) CalendarAgent/1006.1",
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("private, no-cache")
    expect(res.headers.get("content-disposition")).toBe(
      'inline; filename="dues-renewals.ics"'
    )
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("etag")).toMatch(/^"[\w-]{32}"$/)
    const lastModified = res.headers.get("last-modified")!
    expect(new Date(lastModified).getTime() % 1000).toBe(0)
    expect(res.text).toMatch(/^BEGIN:VCALENDAR\r\n/)
    expect(res.text).toContain("X-WR-CALNAME:Dues · ")
    expect(res.text).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT4H\r\n")
    expect(res.text).toContain("X-PUBLISHED-TTL:PT4H\r\n")

    const calendar = new ICAL.Component(ICAL.parse(res.text))
    const events = calendar
      .getAllSubcomponents("vevent")
      .map((v) => new ICAL.Event(v))
    expect(events.map((e) => [e.startDate.toString(), e.summary])).toEqual([
      [addDays(day, -1), "Cursor: renewal not recorded"],
      // Amounts are off unless asked for.
      [addDays(day, 3), "Claude renews"],
    ])
    expect(events[1].description).toContain(`${ORIGIN}/services/`)
    const listed = (await call("/api/v1/me/calendar", { cookie: admin })).json
    expect(listed.workspaces[0].feed.lastClient).toBe("apple")
    expect(listed.workspaces[0].feed.lastFetchedAt).not.toBeNull()
  })

  it("answers HEAD and conditional requests without a body", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    const first = await feed(json.url)
    const etag = first.headers.get("etag")!
    const head = await call(pathOf(json.url), { method: "HEAD" })
    expect(head.status).toBe(200)
    expect(head.text).toBe("")
    expect(head.headers.get("etag")).toBe(etag)

    for (const ifNoneMatch of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
      const again = await feed(json.url, { "if-none-match": ifNoneMatch })
      expect(again.status).toBe(304)
      expect(again.text).toBe("")
      expect(again.headers.get("etag")).toBe(etag)
    }
    expect((await feed(json.url, { "if-none-match": '"other"' })).status).toBe(
      200
    )
    const since = first.headers.get("last-modified")!
    expect((await feed(json.url, { "if-modified-since": since })).status).toBe(
      304
    )
    // If-None-Match wins over If-Modified-Since (RFC 9110 §13.2.2).
    expect(
      (
        await feed(json.url, {
          "if-none-match": '"other"',
          "if-modified-since": since,
        })
      ).status
    ).toBe(200)
  })

  it("changes its ETag and date when the content changes, and only then", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    const before = await feed(json.url)
    const same = await feed(json.url)
    expect(same.headers.get("etag")).toBe(before.headers.get("etag"))
    expect(same.text).toBe(before.text)

    // Hiding amounts changes the text: a new ETag, a later date, and
    // DTSTAMP/LAST-MODIFIED follow it.
    vi.useFakeTimers({ now: Date.now() + 2000, toFake: ["Date"] })
    try {
      await call(`/api/v1/me/calendar/${ws}`, {
        cookie: admin,
        method: "PATCH",
        body: { amounts: true, locale: "ru" },
      })
      const after = await feed(json.url, {
        "if-none-match": before.headers.get("etag")!,
      })
      expect(after.status).toBe(200)
      expect(after.headers.get("etag")).not.toBe(before.headers.get("etag"))
      expect(Date.parse(after.headers.get("last-modified")!)).toBeGreaterThan(
        Date.parse(before.headers.get("last-modified")!)
      )
      expect(after.text).toMatch(/SUMMARY:Claude: автопродление · 20\s\$\r\n/)
      const stamp = /DTSTAMP:(\w+)/.exec(after.text)![1]
      expect(after.text).toContain(`LAST-MODIFIED:${stamp}`)
    } finally {
      vi.useRealTimers()
    }
  })

  it("persists an expanded locale and serves calendar text in it", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const made = await create(admin, { amounts: true, locale: "zh-Hans" })
    expect(made.status).toBe(201)
    expect(made.json.feed.locale).toBe("zh-Hans")
    const localized = await feed(made.json.url)
    expect(localized.status).toBe(200)
    expect(localized.text).toContain("Dues 订阅续订")
    expect(localized.text).toContain("Claude 自动续订")
  })

  it("stops the old address at once when reissued, and when turned off", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const old = (await create(admin)).json.url
    expect((await feed(old)).status).toBe(200)
    const reissued = await call(`/api/v1/me/calendar/${ws}/reissue`, {
      cookie: admin,
      body: {},
    })
    expect(reissued.status).toBe(200)
    expect(reissued.json.feed).toMatchObject({ lastFetchedAt: null })
    const gone = await feed(old)
    expect(gone.status).toBe(404)
    expect(gone.headers.get("cache-control")).toBe("no-store")
    expect((await feed(reissued.json.url)).status).toBe(200)
    // Settings survive a reissue.
    expect(reissued.json.feed.locale).toBe("en")

    expect(
      (
        await call(`/api/v1/me/calendar/${ws}`, {
          cookie: admin,
          method: "DELETE",
        })
      ).status
    ).toBe(204)
    expect((await feed(reissued.json.url)).status).toBe(404)
    // Malformed and unknown addresses look the same as revoked ones.
    for (const path of [
      "/api/public/calendar/nope.ics",
      `/api/public/calendar/dcal_${"A".repeat(43)}.ics`,
      `/api/public/calendar/dcal_${"A".repeat(43)}`,
    ])
      expect((await call(path)).status).toBe(404)
  })

  it("lets a viewer subscribe, and ends with their access", async () => {
    const vera = await person("vera", "viewer")
    const made = await create(vera.cookie)
    expect(made.status).toBe(201)
    expect((await feed(made.json.url)).status).toBe(200)
    // A viewer made an editor keeps it.
    await call(`/api/v1/workspaces/${ws}/members/${vera.id}`, {
      cookie: admin,
      method: "PATCH",
      body: { role: "editor" },
    })
    expect((await feed(made.json.url)).status).toBe(200)
    // Removed from the workspace: gone, and a new invitation does not
    // bring the old address back.
    await call(`/api/v1/workspaces/${ws}/members/${vera.id}`, {
      cookie: admin,
      method: "DELETE",
    })
    expect((await feed(made.json.url)).status).toBe(404)
    const link = await call(`/api/v1/workspaces/${ws}/invites`, {
      cookie: admin,
      body: { role: "viewer" },
    })
    await call("/api/invites/accept", {
      cookie: vera.cookie,
      body: { token: link.json.token },
    })
    expect((await feed(made.json.url)).status).toBe(404)
    // Nobody makes a calendar of a workspace they are not in.
    const stranger = await call(
      "/api/v1/me/calendar/00000000-0000-4000-8000-000000000000",
      { cookie: vera.cookie, body: {} }
    )
    expect(stranger.status).toBe(404)
  })

  it("stops for a blocked person for good, and for a deleted one", async () => {
    const bo = await person("boris", "editor")
    const url = (await create(bo.cookie)).json.url
    expect((await feed(url)).status).toBe(200)
    await call(`/api/v1/admin/users/${bo.id}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: true },
    })
    expect((await feed(url)).status).toBe(404)
    await call(`/api/v1/admin/users/${bo.id}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: false },
    })
    // The address may be what leaked: unblocking does not revive it.
    expect((await feed(url)).status).toBe(404)

    const cy = await person("cyril", "editor")
    const cyUrl = (await create(cy.cookie)).json.url
    await call(`/api/v1/admin/users/${cy.id}`, {
      cookie: admin,
      method: "DELETE",
    })
    expect((await feed(cyUrl)).status).toBe(404)
    const left = ctx.server.sqlite
      .prepare("select count(*) as n from calendar_feeds where user_id = ?")
      .get(cy.id) as { n: number }
    expect(left.n).toBe(0)
  })

  it("revokes the old link on signing out everywhere and on password reset", async () => {
    const eve = await person("eve", "editor")
    const other = await login("eve", "eve password 1234")
    const first = (await create(other)).json.url
    expect((await feed(first)).status).toBe(200)
    expect(
      (
        await call("/api/auth/revoke-other-sessions", {
          cookie: eve.cookie,
          body: {},
        })
      ).status
    ).toBe(200)
    expect((await feed(first)).status).toBe(404)
    expect((await create(other)).status).toBe(401)
    const current = (await create(eve.cookie)).json.url
    expect((await feed(current)).status).toBe(200)

    const reset = await call(`/api/v1/admin/users/${eve.id}/reset`, {
      cookie: admin,
      body: {},
    })
    expect(reset.status).toBe(201)
    expect(
      (
        await call("/api/invites/reset", {
          body: { token: reset.json.token, password: "eve password 5678" },
        })
      ).status
    ).toBe(200)
    expect((await feed(current)).status).toBe(404)
    expect((await create(eve.cookie)).status).toBe(401)
    const fresh = await login("eve", "eve password 5678")
    expect((await create(fresh)).status).toBe(201)
  })

  it.each(["email", "username"] as const)(
    "refuses a %s sign-in if its verified password was just replaced",
    async (method) => {
      const name = `frank-${method}`
      const frank = await person(name, "editor")
      const oldPassword = `${name} password 1234`
      const newPassword = `${name} password 5678`
      let resume!: () => void
      const canResume = new Promise<void>((resolve) => (resume = resolve))
      let verified!: () => void
      const didVerify = new Promise<void>((resolve) => (verified = resolve))
      verification.afterMatch = async (password) => {
        if (password !== oldPassword) return
        verification.afterMatch = undefined
        verified()
        await canResume
      }
      const pending =
        method === "email"
          ? call("/api/session/password", {
              body: { login: name, password: oldPassword },
            })
          : call("/api/auth/sign-in/username", {
              body: { username: name, password: oldPassword },
            })
      try {
        await Promise.race([
          didVerify,
          pending.then(() => {
            throw new Error("Sign-in did not wait after password verification")
          }),
        ])
        const changed = await call("/api/auth/change-password", {
          cookie: frank.cookie,
          body: {
            currentPassword: oldPassword,
            newPassword,
            revokeOtherSessions: true,
          },
        })
        expect(changed.status).toBe(200)
      } finally {
        verification.afterMatch = undefined
        resume()
      }
      const stale = await pending
      expect(stale.status).toBe(401)
      expect(stale.headers.getSetCookie()).toEqual([])
      expect(
        ctx.server.sqlite
          .prepare('select count(*) from auth_sessions where "userId" = ?')
          .pluck()
          .get(frank.id)
      ).toBe(1) // Only the replacement session from the password change.
      const fresh = await login(name, newPassword)
      expect((await create(fresh)).status).toBe(201)
    }
  )

  it("keeps a session started right after a reset, and refuses the old password", async () => {
    const grace = await person("grace", "editor")
    const oldPassword = "grace password 1234"
    const newPassword = "grace password 5678"
    const reset = await call(`/api/v1/admin/users/${grace.id}/reset`, {
      cookie: admin,
      body: {},
    })
    expect(reset.status).toBe(201)
    // A sign-in with the old password is past its check when the reset lands.
    let resume!: () => void
    const canResume = new Promise<void>((resolve) => (resume = resolve))
    let verified!: () => void
    const didVerify = new Promise<void>((resolve) => (verified = resolve))
    verification.afterMatch = async (password) => {
      if (password !== oldPassword) return
      verification.afterMatch = undefined
      verified()
      await canResume
    }
    const pending = call("/api/session/password", {
      body: { login: "grace", password: oldPassword },
    })
    // Awaited below, unless an assertion fails first.
    pending.catch(() => {})
    // The clock stands still, so any delayed work a reset might schedule
    // runs only when it is moved on below, after everything here happened.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
    try {
      await Promise.race([
        didVerify,
        pending.then(() => {
          throw new Error("Sign-in did not wait after password verification")
        }),
      ])
      expect(
        (
          await call("/api/invites/reset", {
            body: { token: reset.json.token, password: newPassword },
          })
        ).status
      ).toBe(200)
      // Signed in again at once, with a calendar of her own.
      const fresh = await login("grace", newPassword)
      const made = await create(fresh)
      expect(made.status).toBe(201)

      resume()
      const stale = await pending
      expect(stale.status).toBe(401)
      expect(stale.headers.getSetCookie()).toEqual([])

      await vi.advanceTimersByTimeAsync(60_000)
      expect((await call("/api/v1/me", { cookie: fresh })).status).toBe(200)
      expect((await feed(made.json.url)).status).toBe(200)
      expect(
        ctx.server.sqlite
          .prepare('select count(*) from auth_sessions where "userId" = ?')
          .pluck()
          .get(grace.id)
      ).toBe(1)
    } finally {
      verification.afterMatch = undefined
      resume()
      vi.useRealTimers()
    }
  })

  it("refuses a password change whose checked password a reset replaced", async () => {
    const hal = await person("hal", "editor")
    const oldPassword = "hal password 1234"
    const reset = await call(`/api/v1/admin/users/${hal.id}/reset`, {
      cookie: admin,
      body: {},
    })
    let resume!: () => void
    const canResume = new Promise<void>((resolve) => (resume = resolve))
    let verified!: () => void
    const didVerify = new Promise<void>((resolve) => (verified = resolve))
    verification.afterMatch = async (password) => {
      if (password !== oldPassword) return
      verification.afterMatch = undefined
      verified()
      await canResume
    }
    const pending = call("/api/auth/change-password", {
      cookie: hal.cookie,
      body: {
        currentPassword: oldPassword,
        newPassword: "hal password 0000",
        revokeOtherSessions: true,
      },
    })
    // Awaited below, unless an assertion fails first.
    pending.catch(() => {})
    try {
      await Promise.race([
        didVerify,
        pending.then(() => {
          throw new Error(
            "The password change did not wait after password verification"
          )
        }),
      ])
      expect(
        (
          await call("/api/invites/reset", {
            body: { token: reset.json.token, password: "hal password 5678" },
          })
        ).status
      ).toBe(200)
    } finally {
      verification.afterMatch = undefined
      resume()
    }
    const stale = await pending
    expect(stale.status).toBe(401)
    expect(stale.headers.getSetCookie()).toEqual([])
    expect(
      ctx.server.sqlite
        .prepare('select count(*) from auth_sessions where "userId" = ?')
        .pluck()
        .get(hal.id)
    ).toBe(0)
    // The reset's password is the one that holds.
    expect(
      (
        await call("/api/session/password", {
          body: { login: "hal", password: "hal password 0000" },
        })
      ).status
    ).toBe(401)
    expect((await create(await login("hal", "hal password 5678"))).status).toBe(
      201
    )
  })

  it("refuses a sign-in whose session a reset ended before it was returned", async () => {
    const ivy = await person("ivy", "editor")
    const auth = await ctx.server.auth.$context
    const replaced = await auth.password.hash("ivy password 5678")
    const sqlite = ctx.server.sqlite
    const prepare = sqlite.prepare.bind(sqlite)
    const sessions = () =>
      prepare('select count(*) from auth_sessions where "userId" = ?')
        .pluck()
        .get(ivy.id) as number
    const before = sessions()
    let inserted = 0
    // The session row is in; just before its password is checked again, a
    // reset replaces the password and ends every session (as resetWith).
    const spy = vi.spyOn(sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        !inserted &&
        /from auth_accounts/.test(source) &&
        /password = \?/.test(source)
      ) {
        inserted = sessions()
        prepare(
          `update auth_accounts set password = ? where "userId" = ? and "providerId" = 'credential'`
        ).run(replaced, ivy.id)
        prepare('delete from auth_sessions where "userId" = ?').run(ivy.id)
      }
      return prepare(source)
    }) as typeof sqlite.prepare)
    try {
      const stale = await call("/api/session/password", {
        body: { login: "ivy", password: "ivy password 1234" },
      })
      expect(inserted).toBe(before + 1)
      expect(stale.status).toBe(401)
      expect(stale.headers.getSetCookie()).toEqual([])
    } finally {
      spy.mockRestore()
    }
    expect((await create(await login("ivy", "ivy password 5678"))).status).toBe(
      201
    )
  })

  it("ends every session and calendar on a reset from the server CLI", async () => {
    const joan = await person("joan", "editor")
    const url = (await create(joan.cookie)).json.url
    expect((await feed(url)).status).toBe(200)
    await ctx.server.control.resetPassword(joan.id, "joan password 5678")
    expect((await feed(url)).status).toBe(404)
    expect((await call("/api/v1/me", { cookie: joan.cookie })).status).toBe(401)
    expect(
      (
        await call("/api/session/password", {
          body: { login: "joan", password: "joan password 1234" },
        })
      ).status
    ).toBe(401)
    expect(
      (await create(await login("joan", "joan password 5678"))).status
    ).toBe(201)
  })

  it("changes a password while another process writes", async () => {
    const kim = await person("kim", "editor")
    const sqlite = ctx.server.sqlite
    const prepare = sqlite.prepare.bind(sqlite)
    // The server CLI, say, with its own connection to the same database.
    const other = new Database(sqlite.name, { timeout: 0 })
    let wrote: boolean | undefined
    const spy = vi.spyOn(sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      // Just before Better Auth writes the new password.
      if (wrote === undefined && source.startsWith('update "auth_accounts"'))
        try {
          other
            .prepare(
              `update auth_accounts set "updatedAt" = ? where "userId" <> ?`
            )
            .run(new Date().toISOString(), kim.id)
          wrote = true
        } catch {
          wrote = false // Locked out until the change commits.
        }
      return prepare(source)
    }) as typeof sqlite.prepare)
    try {
      const changed = await call("/api/auth/change-password", {
        cookie: kim.cookie,
        body: {
          currentPassword: "kim password 1234",
          newPassword: "kim password 5678",
        },
      })
      expect(changed.status).toBe(200)
    } finally {
      spy.mockRestore()
      other.close()
    }
    expect(wrote).toBe(false)
    expect((await call("/api/v1/me", { cookie: kim.cookie })).status).toBe(200)
    expect((await create(await login("kim", "kim password 5678"))).status).toBe(
      201
    )
  })

  it("gives an account without a password one on a reset from the CLI", async () => {
    const lee = await person("lee", "editor")
    // Signed up with a passkey only, say.
    ctx.server.sqlite
      .prepare(
        `delete from auth_accounts where "userId" = ? and "providerId" = 'credential'`
      )
      .run(lee.id)
    const credentials = () =>
      ctx.server.sqlite
        .prepare(
          `select count(*) from auth_accounts where "userId" = ? and "providerId" = 'credential'`
        )
        .pluck()
        .get(lee.id)
    // A reset that fails part way leaves no password behind.
    const sqlite = ctx.server.sqlite
    const prepare = sqlite.prepare.bind(sqlite)
    const spy = vi.spyOn(sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (source.startsWith("delete from auth_sessions"))
        throw new Error("disk")
      return prepare(source)
    }) as typeof sqlite.prepare)
    try {
      await expect(
        ctx.server.control.resetPassword(lee.id, "lee password 0000")
      ).rejects.toThrow("disk")
    } finally {
      spy.mockRestore()
    }
    expect(credentials()).toBe(0)
    expect((await call("/api/v1/me", { cookie: lee.cookie })).status).toBe(200)

    await ctx.server.control.resetPassword(lee.id, "lee password 5678")
    expect(credentials()).toBe(1)
    expect((await call("/api/v1/me", { cookie: lee.cookie })).status).toBe(401)
    expect((await create(await login("lee", "lee password 5678"))).status).toBe(
      201
    )
  })

  it.each(["block", "sign-out"] as const)(
    "writes nothing for a request that outlives a %s",
    async (action) => {
      const dana = await person(`dana-${action}`, "editor")
      const current =
        action === "sign-out"
          ? await login("dana-sign-out", "dana-sign-out password 1234")
          : null
      // Signed in and past the session check, the server starts reading the
      // body; it arrives only after blocking or signing out that session.
      let send!: () => void
      const ready = new Promise<void>((resolve) => (send = resolve))
      let reading!: () => void
      const started = new Promise<void>((resolve) => (reading = resolve))
      let sent = false
      const body = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            if (sent) return controller.close()
            reading()
            await ready
            sent = true
            controller.enqueue(new TextEncoder().encode("{}"))
          },
          // Pulled only when the server reads, not ahead of it.
        },
        new CountQueuingStrategy({ highWaterMark: 0 })
      )
      const pending = ctx.app.request(`/api/v1/me/calendar/${ws}`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: dana.cookie,
          "content-type": "application/json",
          // As a browser sends it: the size limit then reads nothing early.
          "content-length": "2",
          "x-real-ip": "10.98.0.1",
        },
        body,
        duplex: "half",
      } as RequestInit)
      await started
      try {
        const result = current
          ? await call("/api/auth/revoke-other-sessions", {
              cookie: current,
              body: {},
            })
          : await call(`/api/v1/admin/users/${dana.id}`, {
              cookie: admin,
              method: "PATCH",
              body: { disabled: true },
            })
        expect(result.status).toBe(200)
      } finally {
        send()
      }
      expect((await pending).status).toBe(current ? 401 : 403)
      const rows = ctx.server.sqlite
        .prepare("select count(*) as n from calendar_feeds where user_id = ?")
        .get(dana.id) as { n: number }
      expect(rows.n).toBe(0)
    }
  )

  it("stops when the workspace is deleted", async () => {
    const made = await call("/api/v1/workspaces", {
      cookie: admin,
      body: { name: "Side project" },
    })
    const side = made.json.id as string
    const url = (await create(admin, {}, side)).json.url
    expect((await feed(url)).status).toBe(200)
    expect(
      (
        await call(`/api/v1/workspaces/${side}`, {
          cookie: admin,
          method: "DELETE",
        })
      ).status
    ).toBe(204)
    expect((await feed(url)).status).toBe(404)
  })

  it("limits how often one address is fetched", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    const statuses: number[] = []
    for (let i = 0; i < 13; i++) statuses.push((await feed(json.url)).status)
    expect(statuses.slice(0, 12).every((s) => s === 200)).toBe(true)
    const limited = await feed(json.url)
    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0)
  })

  it("slows down an address that keeps asking for missing feeds", async () => {
    const guess = (n: number) =>
      call(`/api/public/calendar/dcal_${String(n).padStart(43, "A")}.ics`, {
        headers: { "x-real-ip": "10.99.0.1" },
      })
    for (let n = 0; n < 30; n++) expect((await guess(n)).status).toBe(404)
    const slowed = await guess(30)
    expect(slowed.status).toBe(429)
    expect(slowed.headers.get("cache-control")).toBe("no-store")
    // A working feed from the same address is not held up.
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    expect(
      (await call(pathOf(json.url), { headers: { "x-real-ip": "10.99.0.1" } }))
        .status
    ).toBe(200)
  })

  it("never dates a change later than the response", async () => {
    await call(`/api/v1/me/calendar/${ws}`, { cookie: admin, method: "DELETE" })
    const { json } = await create(admin)
    const first = await feed(json.url)
    // Two changes within one second push the revision a second ahead.
    await call(`/api/v1/me/calendar/${ws}`, {
      cookie: admin,
      method: "PATCH",
      body: { amounts: true },
    })
    const second = await feed(json.url)
    for (const res of [first, second])
      expect(Date.parse(res.headers.get("last-modified")!)).toBeLessThanOrEqual(
        Date.now()
      )
    // Not "unchanged since" the first copy, whatever the clock says.
    const since = await feed(json.url, {
      "if-modified-since": first.headers.get("last-modified")!,
    })
    expect(since.status).toBe(200)
  })

  it("keeps the address out of the logs", async () => {
    const { redactPath } = await import("../server/app")
    const path = `/api/public/calendar/dcal_${"x".repeat(43)}.ics`
    expect(redactPath(path)).toBe("/api/public/calendar/…")
    expect(redactPath("/api/v1/services")).toBe("/api/v1/services")
  })

  it("is out of reach of automation tokens", async () => {
    const token = (
      await call("/api/v1/tokens", {
        cookie: admin,
        headers: { "x-dues-workspace": ws },
        body: { name: "bot", scopes: ["read"] },
      })
    ).json.token
    const res = await ctx.app.request("/api/v1/me/calendar", {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(403)
  })
})

describe("renewal calendars in the demo", () => {
  it("are not offered", async () => {
    const ctx = await start(mkdtempSync(join(tmpdir(), "dues-cal-demo-")), {
      demo: true,
    })
    const call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Demo",
        username: "demo",
        password: "demo pass 1234",
        reportingCurrency: "USD",
      },
    })
    const cookie = cookieOf(
      (await call("/api/demo/session", { body: {} })).headers
    )
    expect((await call("/api/v1/me/calendar", { cookie })).json).toEqual({
      available: false,
    })
    const ws = (await call("/api/v1/me", { cookie })).json.workspaces[0].id
    expect(
      (await call(`/api/v1/me/calendar/${ws}`, { cookie, body: {} })).status
    ).toBe(403)
    expect(
      (await call(`/api/public/calendar/dcal_${"A".repeat(43)}.ics`)).status
    ).toBe(403)
  })
})

describe("reachability", () => {
  it("tells public addresses from local and private ones", async () => {
    const { reachOf, calendarClient } = await import("../server/calendar")
    expect(reachOf("https://dues.example.com")).toEqual({
      secure: true,
      reach: "public",
    })
    expect(reachOf("http://localhost:5173").reach).toBe("local")
    expect(reachOf("http://127.0.0.1:8790").reach).toBe("local")
    for (const url of [
      "http://192.168.1.20:8790",
      "http://10.0.0.2",
      "http://172.20.0.5",
      "http://100.100.1.1",
      "http://nas.local:8790",
      "http://dues",
      "http://[fd00::1]:8790",
    ])
      expect(reachOf(url).reach).toBe("private")
    expect(reachOf("http://172.32.0.5").reach).toBe("public")
    expect(calendarClient("Google-Calendar-Importer")).toBe("google")
    expect(calendarClient("iOS/26.1 (23B85) dataaccessd/1.0")).toBe("apple")
    expect(
      calendarClient("Microsoft Office/16.0 (Windows NT 10.0; Outlook 16.0)")
    ).toBe("microsoft")
    expect(calendarClient("curl/8.7.1")).toBe("other")
    // A browser on a Mac that opens the link is not Apple Calendar.
    expect(
      calendarClient(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15"
      )
    ).toBe("other")
    expect(reachOf("http://0.0.0.0:8790").reach).toBe("local")
    expect(reachOf("http://[::ffff:192.168.1.2]:8790").reach).toBe("private")
    expect(reachOf("http://[::ffff:127.0.0.1]:8790").reach).toBe("local")
  })
})
