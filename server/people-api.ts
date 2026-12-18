import { createHash } from "node:crypto"
import { Hono, type Context } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import { currencyCode } from "../shared/domain"
import { USERNAME, UserInputError, type Auth } from "./auth"
import { WORKSPACE_ROLES, type WorkspaceRole } from "./db/control-schema"
import type { Control } from "./control"
import { env } from "./env"
import {
  clientIp,
  etagMatches,
  forAuth,
  idParam,
  rateLimit,
  sameOriginWrites,
  validate,
} from "./http"
import type { Ledger } from "./workspaces"
import { imageSize, sniffImage } from "./image"
import type { TokenScope } from "./tokens"

const MAX_AVATAR_BYTES = 200 * 1024

const isoDate = (value: unknown) => {
  if (value === null || value === undefined) return null
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export type PeopleEnv = {
  Variables: {
    userId: string
    token?: boolean
    /** Scopes of an automation token (absent for cookie sessions). */
    tokenScopes?: TokenScope[]
    /** The role a token acts with (a connected app's is its person's). */
    tokenRole?: WorkspaceRole
    workspaceId?: string
    /** The signed-in session (none for automation tokens). */
    sessionId?: string
  }
}

/**
 * Checks that the caller's account is active and their session is still live.
 * Must be called inside `control.ownTransaction()`.
 */
export function assertLiveSession(
  c: Context<PeopleEnv>,
  control: Control,
  blockedMessage = "Access was revoked"
) {
  const userId = c.get("userId")
  if (!control.isActive(userId))
    throw new HTTPException(403, { message: blockedMessage })
  const sessionId = c.get("sessionId")
  if (!sessionId || !control.sessionLive(sessionId, userId))
    throw new HTTPException(401, { message: "Signed out" })
}

/**
 * Runs a mutating session write inside a control transaction of its own,
 * re-checking that the account is active and the session is still live
 * after reading the request body or waiting on external I/O.
 */
export function sessionWrite<T>(
  c: Context<PeopleEnv>,
  control: Control,
  write: () => T,
  blockedMessage = "Access was revoked"
): T {
  return control.ownTransaction(() => {
    assertLiveSession(c, control, blockedMessage)
    return write()
  })
}

const workspaceName = z.string().trim().min(1).max(60)
const role = z.enum(WORKSPACE_ROLES)
const days = z.number().int().min(1).max(30).default(7)
const inviteToken = z.string().regex(/^[A-Za-z0-9_-]{32}$/)
const password = z.string().min(10).max(256)
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME, "3-30 letters, digits, dots, dashes or underscores")
const wsParam = z.object({ id: z.uuid() })
const memberParam = z.object({ id: z.uuid(), userId: z.string().min(1) })

/** New ledgers start with the currency and time zone the person already uses. */
export type LedgerDefaults = (userId: string) => {
  reportingCurrency: string
  timeZone: string
}

/**
 * Account, workspace and server administration routes, mounted on the
 * signed-in /api/v1 router (never reachable with an automation token).
 */
export function peopleApi(
  control: Control,
  defaults: LedgerDefaults,
  options?: { demo?: boolean } | boolean
) {
  const demoOption = typeof options === "boolean" ? options : options?.demo
  const api = new Hono<PeopleEnv>()
  // Mounted at the root of /api/v1, so the guard names its own paths.
  for (const path of [
    "/me",
    "/me/*",
    "/avatars/*",
    "/workspaces/*",
    "/workspaces",
    "/invites/*",
    "/admin/*",
  ])
    api.use(path, async (c, next) => {
      if (c.get("token"))
        throw new HTTPException(403, {
          message: "Tokens can only upload statements and add operations",
        })
      await next()
    })
  const seed = (userId: string, currency?: string) => (ledger: Ledger) => {
    const base = defaults(userId)
    ledger.store.updateSettings({
      reportingCurrency: currency ?? base.reportingCurrency,
      timeZone: base.timeZone,
    })
  }

  const write = <T>(c: Context<PeopleEnv>, fn: () => T): T =>
    sessionWrite(c, control, fn)

  /* ------------------------------- Me ---------------------------------- */

  api.get("/me", (c) => {
    const id = c.get("userId")
    const user = control.user(id)!
    return c.json({
      user: {
        id,
        name: user.name,
        username: user.username,
        role: user.role,
        avatar: control.avatarVersion("user", id),
      },
      workspaces: control.workspacesOf(id),
      defaultWorkspaceId: control.defaultWorkspace(id),
      tourDoneAt: control.tourDoneAt(id, user.createdAt),
      memberSince: isoDate(user.createdAt),
      passwordChangedAt: control.signIns.passwordChangedAt(id),
      demo: Boolean(demoOption ?? env.demo),
    })
  })

  /* --------------------------- Sign-in & devices ------------------------- */

  // Where the person is signed in. Each session can be signed out on its
  // own; this device signs out the usual way.
  api.get("/me/sessions", async (c) =>
    c.json(
      await control.signIns.sessions(
        c.get("userId"),
        c.get("sessionId") ?? null
      )
    )
  )
  api.delete("/me/sessions/:id", validate("param", idParam), (c) => {
    const id = c.req.valid("param").id
    if (id === c.get("sessionId"))
      throw new UserInputError("Sign out to end the session on this device")
    write(c, () => control.signIns.revoke(c.get("userId"), id))
    return c.body(null, 204)
  })

  // Passkeys with where they live and were last used. Adding and removing
  // go through Better Auth (/api/auth/passkey/*).
  api.get("/me/passkeys", (c) =>
    c.json({
      rpId: new URL(env.baseUrl).hostname,
      passkeys: control.signIns.passkeys(c.get("userId")),
    })
  )
  // Better Auth's own rename refuses an empty name; null here goes back
  // to the provider's name.
  api.patch(
    "/me/passkeys/:id",
    validate("param", idParam),
    validate(
      "json",
      z.object({
        name: z
          .string()
          .trim()
          .max(60)
          .nullable()
          .transform((v) => v || null),
      })
    ),
    (c) => {
      write(c, () =>
        control.signIns.rename(
          c.get("userId"),
          c.req.valid("param").id,
          c.req.valid("json").name
        )
      )
      return c.body(null, 204)
    }
  )

  // The product tour: finished or skipped (done), or asked for again.
  api.put(
    "/me/tour",
    validate("json", z.object({ done: z.boolean() })),
    (c) => {
      write(c, () =>
        control.setTourDone(c.get("userId"), c.req.valid("json").done)
      )
      return c.body(null, 204)
    }
  )

  api.patch(
    "/me",
    validate(
      "json",
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        username: username.optional(),
      })
    ),
    (c) => {
      write(c, () =>
        control.updateProfile(c.get("userId"), c.req.valid("json"))
      )
      return c.json({ ok: true })
    }
  )

  /* ------------------------------ Pictures ----------------------------- */

  const picture = z.object({
    // 256 px squares from the client are a few dozen KB; allow some slack.
    data: z.base64().max(Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 4),
  })
  const readPicture = (data: string) => {
    const bytes = Buffer.from(data, "base64")
    const mime = sniffImage(bytes)
    if (!mime || !["image/png", "image/jpeg", "image/webp"].includes(mime))
      throw new HTTPException(415, { message: "Use a PNG, JPEG or WebP image" })
    if (bytes.length > MAX_AVATAR_BYTES)
      throw new HTTPException(413, { message: "The image is too large" })
    const size = imageSize(bytes, mime)
    if (!size || size.width > 1024 || size.height > 1024)
      throw new HTTPException(413, {
        message: "Use a picture up to 1024 × 1024 pixels",
      })
    return { mime, data: bytes }
  }
  api.put("/me/avatar", validate("json", picture), (c) => {
    const img = readPicture(c.req.valid("json").data)
    return c.json({
      avatar: write(c, () =>
        control.setAvatar(c.get("userId"), "user", c.get("userId"), img)
      ),
    })
  })
  api.delete("/me/avatar", (c) => {
    write(c, () =>
      control.setAvatar(c.get("userId"), "user", c.get("userId"), null)
    )
    return c.body(null, 204)
  })
  api.put(
    "/workspaces/:id/avatar",
    validate("param", wsParam),
    validate("json", picture),
    (c) => {
      const img = readPicture(c.req.valid("json").data)
      return c.json({
        avatar: write(c, () =>
          control.setAvatar(
            c.get("userId"),
            "workspace",
            c.req.valid("param").id,
            img
          )
        ),
      })
    }
  )
  api.delete("/workspaces/:id/avatar", validate("param", wsParam), (c) => {
    write(c, () =>
      control.setAvatar(
        c.get("userId"),
        "workspace",
        c.req.valid("param").id,
        null
      )
    )
    return c.body(null, 204)
  })
  api.get(
    "/avatars/:kind/:id",
    validate(
      "param",
      z.object({ kind: z.enum(["user", "workspace"]), id: z.string().min(1) })
    ),
    (c) => {
      const { kind, id } = c.req.valid("param")
      const image = control.avatar(c.get("userId"), kind, id)
      if (!image) return c.json({ error: "No picture" }, 404)
      const etag = `"${createHash("sha256").update(image.data).digest("base64url").slice(0, 22)}"`
      // Revalidate on every load so a signed-out or switched browser cannot
      // read another account's picture from the HTTP cache; unchanged copies
      // answer 304 with no body.
      c.header("cache-control", "private, no-cache")
      c.header("etag", etag)
      const ifNoneMatch = c.req.header("if-none-match")
      if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, etag))
        return c.body(null, 304)
      c.header("content-type", image.mime)
      c.header("content-security-policy", "default-src 'none'; sandbox")
      return c.body(new Uint8Array(image.data))
    }
  )

  /* ---------------------------- Workspaces ----------------------------- */

  api.post(
    "/workspaces",
    validate(
      "json",
      z.object({
        name: workspaceName,
        reportingCurrency: currencyCode.optional(),
      })
    ),
    (c) => {
      const id = c.get("userId")
      const body = c.req.valid("json")
      return c.json(
        write(c, () =>
          control.createWorkspace(
            id,
            body.name,
            seed(id, body.reportingCurrency)
          )
        ),
        201
      )
    }
  )
  api.patch(
    "/workspaces/:id",
    validate("param", wsParam),
    validate("json", z.object({ name: workspaceName })),
    (c) => {
      write(c, () =>
        control.renameWorkspace(
          c.req.valid("param").id,
          c.get("userId"),
          c.req.valid("json").name
        )
      )
      return c.json({ ok: true })
    }
  )
  api.delete("/workspaces/:id", validate("param", wsParam), async (c) => {
    await control.deleteWorkspace(
      c.req.valid("param").id,
      c.get("userId"),
      () => assertLiveSession(c, control)
    )
    return c.body(null, 204)
  })
  /** Remembers the last workspace opened, to start there next time. */
  api.post("/workspaces/:id/open", validate("param", wsParam), (c) => {
    const { id } = c.req.valid("param")
    write(c, () => {
      if (!control.roleIn(id, c.get("userId")))
        throw new HTTPException(404, { message: "Workspace not found" })
      control.touch(id, c.get("userId"))
    })
    return c.body(null, 204)
  })

  api.get("/workspaces/:id/members", validate("param", wsParam), (c) =>
    c.json(control.members(c.req.valid("param").id, c.get("userId")))
  )
  api.patch(
    "/workspaces/:id/members/:userId",
    validate("param", memberParam),
    validate("json", z.object({ role })),
    (c) => {
      const p = c.req.valid("param")
      control.setRole(
        p.id,
        c.get("userId"),
        p.userId,
        c.req.valid("json").role,
        () => assertLiveSession(c, control)
      )
      return c.json({ ok: true })
    }
  )
  api.delete(
    "/workspaces/:id/members/:userId",
    validate("param", memberParam),
    (c) => {
      const p = c.req.valid("param")
      write(c, () => control.removeMember(p.id, c.get("userId"), p.userId))
      return c.body(null, 204)
    }
  )

  api.get("/workspaces/:id/invites", validate("param", wsParam), (c) =>
    c.json(control.pendingInvites(c.get("userId"), c.req.valid("param").id))
  )
  api.post(
    "/workspaces/:id/invites",
    validate("param", wsParam),
    validate(
      "json",
      z.object({
        role: role.default("editor"),
        days,
        note: z.string().trim().max(80).optional(),
        /** Admins only: the link can also create an account. */
        newAccount: z.boolean().default(false),
      })
    ),
    (c) => {
      const body = c.req.valid("json")
      return c.json(
        write(c, () =>
          control.createInvite(c.get("userId"), {
            kind: body.newAccount ? "account" : "join",
            workspaceId: c.req.valid("param").id,
            role: body.role,
            note: body.note,
            days: body.days,
          })
        ),
        201
      )
    }
  )
  api.delete("/invites/:id", validate("param", idParam), (c) => {
    write(c, () =>
      control.revokeInvite(c.get("userId"), c.req.valid("param").id)
    )
    return c.body(null, 204)
  })

  /* ------------------------------ Server ------------------------------- */

  api.get("/admin/users", (c) => c.json(control.users(c.get("userId"))))
  api.get("/admin/invites", (c) =>
    c.json(control.pendingInvites(c.get("userId"), null))
  )
  api.post(
    "/admin/invites",
    validate(
      "json",
      z.object({ days, note: z.string().trim().max(80).optional() })
    ),
    (c) =>
      c.json(
        write(c, () =>
          control.createInvite(c.get("userId"), {
            kind: "account",
            ...c.req.valid("json"),
          })
        ),
        201
      )
  )
  api.patch(
    "/admin/users/:id",
    validate("param", idParam),
    validate(
      "json",
      z.object({
        role: z.enum(["admin", "member"]).optional(),
        disabled: z.boolean().optional(),
      })
    ),
    (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      write(c, () => control.updateUser(c.get("userId"), id, body))
      return c.json({ ok: true })
    }
  )
  api.delete("/admin/users/:id", validate("param", idParam), async (c) => {
    await control.deleteUser(c.get("userId"), c.req.valid("param").id, () =>
      assertLiveSession(c, control)
    )
    return c.body(null, 204)
  })
  api.post("/admin/users/:id/reset", validate("param", idParam), (c) =>
    c.json(
      write(c, () =>
        control.createInvite(c.get("userId"), {
          kind: "reset",
          userId: c.req.valid("param").id,
          days: 2,
        })
      ),
      201
    )
  )

  return api
}

/**
 * Invite links, used before or right after signing in. The token comes in a
 * header or body, never in a URL path, so it stays out of access logs.
 */
export function inviteApi(
  control: Control,
  auth: Auth,
  defaults: LedgerDefaults
) {
  const api = new Hono()
  // Tokens are 192 random bits, so this is about load, not guessing.
  api.use("*", rateLimit(30, 60_000))
  api.get("/inspect", (c) => {
    c.header("cache-control", "no-store")
    const view = control.inspect(c.req.header("x-invite-token") ?? "")
    if (!view)
      return c.json(
        { error: "This link has expired, was used, or was revoked" },
        404
      )
    return c.json(view)
  })

  api.post(
    "/accept",
    sameOriginWrites(),
    validate(
      "json",
      z.object({
        token: inviteToken,
        /**
         * The account the page named when Join was pressed: the browser's
         * session may have changed hands in another tab since.
         */
        as: z.string().min(1).max(200).optional(),
      })
    ),
    async (c) => {
      const session = await auth.api.getSession({
        headers: c.req.raw.headers,
      })
      if (!session) throw new HTTPException(401, { message: "Not signed in" })
      const body = c.req.valid("json")
      if (body.as !== undefined && body.as !== session.user.id)
        throw new HTTPException(409, {
          message: "Someone else is signed in now; nothing was accepted",
        })
      const workspaceId = control.accept(body.token, session.user.id, () => {
        if (!control.isActive(session.user.id))
          throw new HTTPException(403, { message: "Account is blocked" })
        if (!control.sessionLive(session.session.id, session.user.id))
          throw new HTTPException(401, { message: "Signed out" })
      })
      return c.json({ workspaceId })
    }
  )

  api.post(
    "/sign-up",
    sameOriginWrites(),
    validate(
      "json",
      z.object({
        token: inviteToken,
        name: z.string().trim().min(1).max(80),
        username,
        password,
      })
    ),
    async (c) => {
      const ip = clientIp(c)
      const body = c.req.valid("json")
      const { user, workspaceId } = await control.signUp(
        body.token,
        body,
        (ledger, inviterId) => ledger.store.updateSettings(defaults(inviterId))
      )
      // Sign the new account in through Better Auth, so the usual session
      // cookie, rate limits and hooks apply.
      const signedIn = await auth.handler(
        forAuth(c as Context, {
          ip,
          url: new URL("/api/auth/sign-in/username", env.baseUrl),
          body: JSON.stringify({
            username: body.username,
            password: body.password,
            rememberMe: true,
          }),
        })
      )
      // The account exists either way; if signing in failed (a rate limit,
      // say), the client sends the person to the sign-in page instead.
      const response = new Response(
        JSON.stringify({ userId: user.id, workspaceId, signedIn: signedIn.ok }),
        {
          status: 201,
          headers: { "content-type": "application/json" },
        }
      )
      for (const cookie of signedIn.headers.getSetCookie())
        response.headers.append("set-cookie", cookie)
      return response
    }
  )

  api.post(
    "/reset",
    sameOriginWrites(),
    validate("json", z.object({ token: inviteToken, password })),
    async (c) => {
      const body = c.req.valid("json")
      const username = await control.resetWith(body.token, body.password)
      return c.json({ username })
    }
  )
  return api
}
