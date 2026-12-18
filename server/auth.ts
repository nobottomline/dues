import { AsyncLocalStorage } from "node:async_hooks"
import type Database from "better-sqlite3"
import { passkey } from "@better-auth/passkey"
import { APIError, betterAuth } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import { verifyPassword } from "better-auth/crypto"
import { getMigrations } from "better-auth/db/migration"
import { username } from "better-auth/plugins"
import { USERNAME } from "../shared/people"
import { env } from "./env"
import { logger } from "./logger"
import { CONSENT_PATH, oauthPlugins } from "./oauth"
import { recordSessionStart } from "./sign-ins"
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider"

export { USERNAME }

/**
 * True only while the current request is inside Better Auth's own
 * `runWithTransaction` (`/change-password`), so `stopDeliveryForSecuring`
 * joins only that transaction and never another request's.
 */
export const securingTransaction = new AsyncLocalStorage<boolean>()

/**
 * This person's session, by id or by token, unless it was signed out or
 * expired. Better Auth checks a session as a request starts; work that
 * must not outlive it checks again where it writes.
 */
export function liveSession(
  sqlite: Database.Database,
  userId: string,
  by: { session: string } | { token: string }
): string | undefined {
  const row = sqlite
    .prepare(
      `select id, "expiresAt" as expires from auth_sessions where "userId" = ? and ${"token" in by ? "token" : "id"} = ?`
    )
    .get(userId, "token" in by ? by.token : by.session) as
    { id: string; expires: string | number } | undefined
  return row && new Date(row.expires).getTime() > Date.now()
    ? row.id
    : undefined
}

export function createAuth(
  sqlite: Database.Database,
  secret: string,
  options: {
    /** Tests stub the network that Client ID Metadata Documents come from. */
    fetchClientMetadata?: ClientMetadataResourceFetch
  } = {}
) {
  // The password this request verified and the one it set, not those of
  // any concurrent request.
  const passwordRequest = new AsyncLocalStorage<{
    verifiedHash?: string
    newHash?: string
  }>()
  // Whether the account's password is still this one. A reset always sets
  // a new hash (it is salted), so a request that verified the old password
  // finds out here that it lost the race. A reset from the CLI, in another
  // process, commits before or after this read: SQLite has one writer.
  const credentialIs = (userId: string, hash: string) =>
    !!sqlite
      .prepare(
        `select 1 from auth_accounts where "userId" = ?
           and "providerId" = 'credential' and password = ?`
      )
      .get(userId, hash)
  const refuse = () =>
    new APIError("UNAUTHORIZED", { message: "Invalid sign-in credentials" })
  // What the passkey triggers below note for this request. A reset removes
  // the account's passkeys and ends its sessions, also from the CLI in
  // another process, while a WebAuthn response is still being verified.
  //
  // A registration's insert is checked in the same statement against the
  // session that registers (SQLite has one writer): either the reset came
  // first and the insert is refused (`refused`), or it came after and
  // removes the passkey with the rest.
  //
  // A sign-in's counter update names the row the plugin read and verified
  // the assertion with; `signedInWith` keeps its id, so a row that replaced
  // it under the same credential ID does not pass for it.
  const passkeyRequest = new AsyncLocalStorage<{
    registeringSession?: string
    refused?: boolean
    signingIn?: boolean
    signedInWith?: string
  }>()
  sqlite.function(
    "dues_registering_session",
    () => passkeyRequest.getStore()?.registeringSession ?? null
  )
  sqlite.function("dues_registration_refused", () => {
    const request = passkeyRequest.getStore()
    if (request) request.refused = true
    return null
  })
  sqlite.function("dues_passkey_signed_in", (id: unknown) => {
    const request = passkeyRequest.getStore()
    if (request?.signingIn && typeof id === "string") request.signedInWith = id
    return null
  })
  // Created per ceremony: TEMP triggers belong to this connection and go
  // away when the table is rebuilt (a migration).
  const guardPasskeys = () =>
    sqlite.exec(
      `create temp trigger if not exists passkey_needs_session
         before insert on main.auth_passkeys
         when dues_registering_session() is not null and not exists (
           select 1 from auth_sessions where id = dues_registering_session()
         )
       begin
         select dues_registration_refused();
         select raise(abort, 'registering session ended');
       end;
       create temp trigger if not exists passkey_signs_in
         after update on main.auth_passkeys
       begin
         select dues_passkey_signed_in(new.id);
       end`
    )
  const SESSION_ENDED = {
    code: "SESSION_ENDED",
    message: "The session ended while the passkey was being added",
  }
  // Whether the passkey row a sign-in verified is still the account's. Read
  // after the session row is written, so a reset that commits later ends
  // that session itself.
  const passkeyStands = (userId: string) => {
    const id = passkeyRequest.getStore()?.signedInWith
    return (
      !!id &&
      !!sqlite
        .prepare(`select 1 from auth_passkeys where id = ? and "userId" = ?`)
        .get(id, userId)
    )
  }
  // A request securing the account: the session whose browsers it moves
  // on itself, if any, and what to do once sessions are about to end.
  const securing = new AsyncLocalStorage<{
    keep?: string
    before: () => void
    started?: boolean
  }>()
  // Once per request; a failure is left to the next session's hook and to
  // the cleanup after the answer, which does the same.
  const runBefore = (request: { before: () => void; started?: boolean }) => {
    try {
      request.before()
      request.started = true
    } catch (error) {
      logger.warn({ error: String(error) }, "could not stop browsers yet")
    }
  }
  // Better Auth has checked the request's session (and sets it on the
  // context) before an endpoint acts; deletions while checking come first.
  const accepted = (ctx: unknown) =>
    Boolean(
      (ctx as { context?: { session?: unknown } } | null)?.context?.session
    )
  const expired = (session: object) =>
    new Date(
      (session as { expiresAt?: Date | string | number }).expiresAt ?? 0
    ).getTime() <= Date.now()
  const auth = betterAuth({
    appName: "Dues",
    database: sqlite,
    baseURL: env.baseUrl,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [new URL(env.baseUrl).origin],
    telemetry: { enabled: false },
    // Better Auth's messages go to the server's own log, all but one.
    // On SQLite its migrator creates list fields (string[], the OAuth
    // tables' redirect URIs, scopes, resources) as TEXT, and its own schema
    // check then wants a type containing "json", so it warns about every
    // such column on every start (better-auth 1.7.30 and 1.8 beta,
    // db/get-migration: typeMap["string[]"].sqlite vs matchType). Changing
    // the columns would mean owning Better Auth's DDL; only that exact pair
    // (a list field found as TEXT) is dropped, any other drift still shows.
    // tests/oauth.test.ts checks those columns hold JSON text.
    logger: {
      log: (level, message, ...args) => {
        if (
          /^Field \w+ in table \w+ has a different type in the database\. Expected (string|number)\[\] but got text\.$/i.test(
            message
          )
        )
          return
        const write =
          level === "error"
            ? logger.error
            : level === "warn"
              ? logger.warn
              : level === "debug"
                ? logger.debug
                : logger.info
        write(
          args.length ? { details: args.map((a) => String(a)) } : {},
          `Better Auth: ${message}`
        )
      },
    },
    // An authorization request that cannot be sent back to its app (an
    // unknown client, a redirect URI it did not register) is explained on
    // Dues's own page, never redirected elsewhere.
    onAPIError: { errorURL: `${env.baseUrl}${CONSENT_PATH}` },
    // Nobody signs up on their own, and whether a name is taken is nobody's
    // business before signing in. Profile and email changes go through Dues's
    // own guarded routes, never Better Auth's unguarded defaults.
    disabledPaths: [
      "/is-username-available",
      "/sign-up/email",
      "/update-user",
      "/change-email",
      "/verify-password",
      "/list-sessions",
      "/revoke-session",
      "/list-accounts",
      "/unlink-account",
      "/update-session",
      "/passkey/update-passkey",
      "/passkey/list-user-passkeys",
    ],
    emailAndPassword: {
      enabled: true,
      // No public sign-up: the first account comes from setup or the CLI,
      // the rest from invite links a server admin makes.
      disableSignUp: true,
      minPasswordLength: 10,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      password: {
        verify: async (input) => {
          const matched = await verifyPassword(input)
          const request = passwordRequest.getStore()
          if (matched && request) request.verifiedHash = input.hash
          return matched
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      modelName: "auth_sessions",
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 6 },
        "/sign-in/username": { window: 60, max: 6 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    user: {
      modelName: "auth_users",
      additionalFields: {
        /** Server role: admins manage people on this server. */
        role: {
          type: "string",
          required: false,
          defaultValue: "member",
          input: false,
        },
        /** Set when an admin blocks the account; sign-in is refused. */
        disabledAt: { type: "date", required: false, input: false },
      },
    },
    databaseHooks: {
      account: {
        update: {
          // Changing one's own password checks the current one first, and a
          // reset may land before the new one is written: the reset wins.
          // Swapped here in one statement, which also takes the write lock
          // before Better Auth's own update (a read here first could leave
          // its transaction on a stale snapshot; Better Auth's own reads when
          // it also signs out other devices are its own).
          before: async (account, ctx) => {
            const request = passwordRequest.getStore()
            const userId = ctx?.context.session?.user.id
            if (
              ctx?.path !== "/change-password" ||
              typeof account.password !== "string" ||
              !request?.verifiedHash ||
              !userId
            )
              return
            const swapped = sqlite
              .prepare(
                `update auth_accounts set password = ? where "userId" = ?
                   and "providerId" = 'credential' and password = ?`
              )
              .run(account.password, userId, request.verifiedHash)
            if (swapped.changes !== 1) throw refuse()
            request.newHash = account.password
          },
        },
      },
      session: {
        create: {
          // A blocked account cannot start a session by any method.
          before: async (session) => {
            const user = sqlite
              .prepare('select "disabledAt" from auth_users where id = ?')
              .get(session.userId) as { disabledAt: unknown } | undefined
            if (!user || user.disabledAt) return false
          },
          after: async (session, ctx) => {
            const request = passwordRequest.getStore()
            // Which password the session stands on, by route: a password
            // change verified the old one but its session follows the new.
            const hash =
              ctx?.path === "/sign-in/email" ||
              ctx?.path === "/sign-in/username"
                ? request?.verifiedHash
                : ctx?.path === "/change-password"
                  ? request?.newHash
                  : undefined
            // A reset may have replaced that password since, even after the
            // insert swept this row (the CLI can, from another process).
            // Refuse before Better Auth returns a token.
            if (hash && !credentialIs(session.userId, hash)) {
              sqlite
                .prepare(`delete from auth_sessions where id = ?`)
                .run(session.id)
              throw refuse()
            }
            // Likewise the passkey a sign-in verified. Answered as for a
            // passkey this server does not know, so the client can tell the
            // password manager to drop it.
            if (
              ctx?.path === "/passkey/verify-authentication" &&
              !passkeyStands(session.userId)
            ) {
              sqlite
                .prepare(`delete from auth_sessions where id = ?`)
                .run(session.id)
              throw new APIError("UNAUTHORIZED", {
                code: "PASSKEY_NOT_FOUND",
                message: "Passkey not found",
              })
            }
            // Sign-in metadata for the account page is best-effort.
            try {
              recordSessionStart(
                sqlite,
                session,
                ctx as never,
                passkeyRequest.getStore()?.signedInWith
              )
            } catch (error) {
              logger.warn({ error: String(error) }, "could not note a sign-in")
            }
          },
        },
        delete: {
          // A request securing the account acts once its sessions are about
          // to end: Better Auth has accepted it (checked the password, for a
          // change), and this runs in its transaction where it has one.
          // Better Auth dropping an expired session while it checks the
          // request is not that: the request is refused.
          before: async (_session, ctx) => {
            const request = securing.getStore()
            if (!request || request.started || !accepted(ctx)) return
            if (ctx?.path === "/change-password")
              securingTransaction.run(true, () => runBefore(request))
            else runBefore(request)
          },
          // Signing a device out (here or from another device, or by a
          // password change) stops its reminders. A session that merely
          // expired does not: the reminders still belong to that person,
          // unless they are securing the account.
          after: async (session, ctx) => {
            const request = securing.getStore()
            if (expired(session) && (!request || !accepted(ctx))) return
            if (request?.keep === session.id) return
            try {
              sqlite
                .prepare("delete from push_devices where session_id = ?")
                .run(session.id)
            } catch (error) {
              logger.warn(
                { error: String(error) },
                "could not stop notifications of a signed-out device"
              )
            }
          },
        },
      },
      verification: {
        create: {
          // A registration challenge remembers the session that asked for
          // it, checked by afterVerification below. Better Auth stores it
          // with the challenge as the plugin's context, which Dues does not
          // otherwise use; a client's own value is never kept.
          before: async (verification, ctx) => {
            if (ctx?.path !== "/passkey/generate-register-options") return
            const sessionId = ctx.context.session?.session.id
            // The endpoint requires a session; without one, refuse loudly
            // rather than answer with options whose challenge was not kept.
            if (!sessionId)
              throw new APIError("UNAUTHORIZED", {
                message: "A session is required to add a passkey",
              })
            const value = JSON.parse(verification.value) as Record<
              string,
              unknown
            >
            return {
              data: { value: JSON.stringify({ ...value, context: sessionId }) },
            }
          },
        },
      },
    },
    account: { modelName: "auth_accounts" },
    verification: { modelName: "auth_verifications" },
    plugins: [
      // Sign-in names instead of emails: there is no mail server to verify
      // addresses with, and a family server wants "anna", not an address.
      username({
        minUsernameLength: 3,
        maxUsernameLength: 30,
        usernameValidator: (name) => USERNAME.test(name),
      }),
      // Face ID / Touch ID / security keys. The relying party is the public
      // host, so passkeys keep working across the owner's devices.
      passkey({
        rpID: new URL(env.baseUrl).hostname,
        rpName: "Dues",
        origin: new URL(env.baseUrl).origin,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "preferred",
        },
        schema: { passkey: { modelName: "auth_passkeys" } },
        registration: {
          // Only through the handler below, and only for the session that
          // asked for the options (see the verification hook): a challenge
          // outlives a reset that ends that session.
          afterVerification: async ({ ctx, context }) => {
            const request = passkeyRequest.getStore()
            const sessionId = ctx.context.session?.session.id
            if (!request || !sessionId || context !== sessionId)
              throw new APIError("UNAUTHORIZED", SESSION_ENDED)
            request.registeringSession = sessionId
            guardPasskeys()
          },
        },
        authentication: {
          // Only through the handler below, which notes the passkey row
          // this sign-in verified (see the session hook).
          afterVerification: async () => {
            const request = passkeyRequest.getStore()
            if (!request) throw refuse()
            request.signingIn = true
            guardPasskeys()
          },
        },
      }),
      // Connected apps over OAuth, for MCP clients (server/oauth.ts).
      ...oauthPlugins({
        baseUrl: env.baseUrl,
        fetchClientMetadata: options.fetchClientMetadata,
      }),
    ],
    hooks: {
      // A passkey registration does not start a session: Dues adds passkeys
      // to a signed-in session. With one, the plugin would write the passkey
      // and the session in a Better Auth transaction on this connection,
      // which a reset in this process would join instead of waiting for.
      before: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path === "/passkey/verify-registration" &&
          (ctx.body as { createSession?: unknown } | undefined)?.createSession
        )
          throw new APIError("BAD_REQUEST", {
            code: "SESSION_NOT_STARTED",
            message: "A passkey registration does not start a session",
          })
      }),
    },
    advanced: {
      cookiePrefix: "dues",
      useSecureCookies: new URL(env.baseUrl).protocol === "https:",
      // Set by server/app.ts from the socket (or a local proxy); inbound
      // copies of this header are always overwritten.
      ipAddress: { ipAddressHeaders: ["x-dues-client-ip"] },
    },
  })
  // Every POST, also one that secures the account (handlerSecuring), goes
  // through the password and passkey checks.
  const handler = async (request: Request) => {
    if (request.method !== "POST") return auth.handler(request)
    const passkeys: { refused?: boolean } = {}
    const response = await passkeyRequest.run(passkeys, () =>
      passwordRequest.run({}, () => auth.handler(request))
    )
    // Better Auth answers the registration trigger's refusal with a 500.
    if (passkeys.refused) return Response.json(SESSION_ENDED, { status: 401 })
    return response
  }
  return {
    ...auth,
    /** The control database the auth tables live in. */
    sqlite,
    handler,
    /**
     * Answers a request that secures the account. Once Better Auth has
     * accepted it, `before` runs as the first session is about to end (or
     * after the answer, if none did); every session it ends stops its
     * browsers, expired or not, except `keep`, a session ended while its
     * device stays signed in on a new one (a password change that signs
     * out everywhere else), whose browsers the caller moves.
     */
    async handlerSecuring(
      request: Request,
      options: { keep?: string; before: () => void }
    ) {
      const securingThis: typeof options & { started?: boolean } = {
        ...options,
      }
      const response = await securing.run(securingThis, () => handler(request))
      // Accepted with no session to end (nobody else was signed in).
      if (response.ok && !securingThis.started) runBefore(securingThis)
      return response
    },
  }
}

export type Auth = ReturnType<typeof createAuth>

export async function migrateAuth(auth: Auth) {
  const { runMigrations } = await getMigrations(auth.options)
  await runMigrations()
}

/** Where internal addresses live; nobody receives mail there. */
export const INTERNAL_EMAIL_DOMAIN = "@users.dues.local"
/** Internal address for accounts without an email (Better Auth needs one). */
export const internalEmail = (username: string) =>
  `${username}${INTERNAL_EMAIL_DOMAIN}`

export type NewUser = {
  name: string
  username: string
  password: string
  role: "admin" | "member"
}

/** An account ready to be written: checked, its password hashed. */
export type PreparedUser = {
  id: string
  accountId: string
  name: string
  username: string
  email: string
  role: NewUser["role"]
  hash: string
}

/**
 * Checks a new account and hashes its password, the slow part, so that
 * insertUser can write it in one synchronous transaction of the caller's.
 */
export async function prepareUser(
  auth: Auth,
  input: NewUser
): Promise<PreparedUser> {
  const ctx = await auth.$context
  const username = input.username.trim().toLowerCase()
  if (!USERNAME.test(username))
    throw new UserInputError(
      "Usernames are 3-30 letters, digits, dots, dashes or underscores"
    )
  if (input.password.length < 10)
    throw new UserInputError("Password must be at least 10 characters")
  // Checked again when the account is written.
  if (await findByUsername(auth, username))
    throw new UserInputError("This username is taken")
  const id = ctx.generateId({ model: "user" })
  const accountId = ctx.generateId({ model: "account" })
  if (!id || !accountId) throw new Error("Better Auth generated no id")
  return {
    id,
    accountId,
    name: input.name.trim() || username,
    username,
    email: internalEmail(username),
    role: input.role,
    hash: await ctx.password.hash(input.password),
  }
}

/**
 * Writes the account and its password, as Better Auth's own createUser and
 * linkAccount would (the username plugin's hook only lowercases the name
 * and copies it to displayUsername, done here), but synchronously, so the
 * caller can write it in one transaction with everything else the account
 * needs: if that rolls back, no account was made.
 */
export function insertUser(sqlite: Database.Database, user: PreparedUser) {
  return sqlite
    .transaction(() => {
      const taken = sqlite
        .prepare(`select 1 from auth_users where username = ? or email = ?`)
        .get(user.username, user.email)
      if (taken) throw new UserInputError("This username is taken")
      const now = new Date().toISOString()
      sqlite
        .prepare(
          `insert into auth_users (id, name, email, "emailVerified", image,
             "createdAt", "updatedAt", username, "displayUsername", role)
           values (?, ?, ?, 1, null, ?, ?, ?, ?, ?)`
        )
        .run(
          user.id,
          user.name,
          user.email,
          now,
          now,
          user.username,
          user.username,
          user.role
        )
      sqlite
        .prepare(
          `insert into auth_accounts (id, "accountId", "providerId", "userId",
             password, "createdAt", "updatedAt")
           values (?, ?, 'credential', ?, ?, ?, ?)`
        )
        .run(user.accountId, user.id, user.id, user.hash, now, now)
      return { id: user.id, name: user.name, username: user.username }
    })
    .immediate()
}

/** Creates an account with a password. */
export async function createUser(auth: Auth, input: NewUser) {
  return insertUser(auth.sqlite, await prepareUser(auth, input))
}

/** A message safe to show the person who typed the input. */
export class UserInputError extends Error {}

/** Creates the first account (an admin). Fails if one already exists. */
export async function createOwner(
  auth: Auth,
  input: { name: string; username?: string; password: string }
) {
  if (await hasOwner(auth)) throw new Error("An owner account already exists")
  await removeOrphanUsers(auth)
  return createUser(auth, {
    name: input.name,
    username: input.username?.trim() || "owner",
    password: input.password,
    role: "admin",
  })
}

export async function findByUsername(auth: Auth, username: string) {
  const ctx = await auth.$context
  return ctx.adapter.findOne<{ id: string; email: string }>({
    model: "user",
    where: [{ field: "username", value: username.trim().toLowerCase() }],
  })
}

/** An owner exists once a user with a password credential exists. */
export async function hasOwner(auth: Auth): Promise<boolean> {
  const ctx = await auth.$context
  const count = await ctx.adapter.count({
    model: "account",
    where: [{ field: "providerId", value: "credential" }],
  })
  return count > 0
}

/**
 * Removes users left without credentials (by a release that wrote the
 * account and its password apart, and crashed in between) so setup can be
 * completed again.
 */
async function removeOrphanUsers(auth: Auth) {
  const ctx = await auth.$context
  const users = await ctx.adapter.findMany<{ id: string }>({ model: "user" })
  for (const user of users) {
    const accounts = await ctx.internalAdapter.findAccounts(user.id)
    if (accounts.length === 0) await ctx.internalAdapter.deleteUser(user.id)
  }
}

/**
 * The sign-in email behind a username or email, or, on a server with a
 * single account, that account (so the password alone still works there).
 */
export async function resolveLogin(
  auth: Auth,
  login: string | undefined
): Promise<string | null> {
  const ctx = await auth.$context
  const value = login?.trim().toLowerCase()
  if (value) {
    if (value.includes("@")) return value
    return (await findByUsername(auth, value))?.email ?? null
  }
  const accounts = await ctx.adapter.findMany<{ userId: string }>({
    model: "account",
    where: [{ field: "providerId", value: "credential" }],
  })
  if (accounts.length !== 1) return null
  const user = await ctx.internalAdapter.findUserById(accounts[0].userId)
  return user?.email ?? null
}

/** Whose password the server CLI resets, by username or email. */
export async function userToReset(auth: Auth, login: string | null) {
  const ctx = await auth.$context
  const email = await resolveLogin(auth, login ?? undefined)
  if (!email)
    throw new Error(login ? `No user ${login}` : "Name the user to reset")
  const found = await ctx.internalAdapter.findUserByEmail(email)
  if (!found) throw new Error(`No user ${login}`)
  return found.user.id
}
