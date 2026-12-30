import { createHash, randomUUID } from "node:crypto"
import {
  brotliCompressSync,
  constants as zlibConstants,
  gzipSync,
} from "node:zlib"
import type Database from "better-sqlite3"
import { Hono, type Context, type Handler } from "hono"
import { bodyLimit } from "hono/body-limit"
import { HTTPException } from "hono/http-exception"
import { z, ZodError } from "zod"
import {
  claimInput,
  methodInput,
  methodPatch,
  partyInput,
  partyPatch,
  settlementInput,
  paybackInput,
  paybackPreviewInput,
  composePaymentInput,
  accountInput,
  accountPatch,
  currencyCode,
  displayCurrencies,
  isoDate,
  paymentInput,
  paymentPatch,
  planInput,
  planPatch,
  serviceInput,
  servicePatch,
  locale,
} from "../shared/domain"
import {
  createOwner,
  hasOwner,
  resolveLogin,
  USERNAME,
  UserInputError,
  type Auth,
} from "./auth"
import { actor } from "./actor"
import { ForbiddenError, type Control } from "./control"
import type { WorkspaceRole } from "./db/control-schema"
import { inviteApi, peopleApi, type PeopleEnv } from "./people-api"
import { notificationsApi, type NotifyDeps } from "./notifications-api"
import { SignedOutError } from "./notifications"
import { CALENDAR_PATH, calendarApi, calendarFeedRoute } from "./calendar"
import { TOKEN_PATTERN, type TokenScope } from "./tokens"
import { findOperation, llmsTxt, openApiDocument } from "./agent-api"
import { mcpHandler } from "./mcp"
import { ACCESS_TOKEN_PREFIX } from "./oauth"
import { isOAuthPath, oauthGrantsApi, oauthRoutes } from "./oauth-routes"
import { SHARE_PATTERN, type ShareEventKind } from "./shares"
import { loadClaimDocument, type ClaimDocumentOptions } from "./claim-document"
import { NewerDatabaseError } from "./db/client"
import { PdfBusyError, renderClaimPdf } from "./pdf"
import { isIP } from "node:net"
import { isLocale, preferredLocale, type Locale } from "../shared/locales"
import {
  documentCopy,
  documentFileName,
  type SharedClaim,
} from "../shared/claim-document"
import type { Ledger, Workspaces } from "./workspaces"
import { BUILTIN_THEMES, resolveTheme, themeProblems } from "../shared/theme"
import { customThemeSchema } from "../shared/theme-schema"
import { env } from "./env"
import { BUILD, SOURCE_URL, VERSION } from "./version"
import { updateApi } from "./update/api"
import type { UpdateService } from "./update/service"
import type { FxService } from "./fx/sync"
import { exportLedger, importLedger, ledgerDocument } from "./transfer"
import { logger } from "./logger"
import { webLink } from "../shared/web-url"
import { CATALOG } from "../shared/catalog"
import {
  budgetAmountInput,
  budgetAssignment,
  budgetEndInput,
  budgetMonthInput,
  budgetInput,
  budgetPatch,
} from "../shared/budgets"
import { CLIENT_HEADER, parseClientHints, parseVisit } from "../shared/devices"
import { passkeyUserHandle } from "./sign-ins"
import {
  brandIcon,
  brandSvg,
  fetchSiteIcon,
  loadBrandIcons,
  searchBrandIcons,
} from "./icons"
import { MAX_ICON_BYTES, sniffImage, validIconDimensions } from "./image"
import { ConflictError, NotFoundError, type Store } from "./store"
import {
  AttemptWindow,
  clientIp,
  etagMatches,
  forAuth,
  fromThisMachine,
  idParam,
  Mutex,
  rateKey,
  rateLimit,
  sameOriginWrites,
  timingSafeEqual,
  tooMany,
  validate,
} from "./http"
import { ledgerReads } from "./ledger-reads"
import {
  categoryInput,
  budgetItemsQuery,
  operationsQuery,
  paymentsLookupQuery,
  paymentsQuery,
  reviewDecision,
  spendingQuery,
  statementCommit,
  subscriptionsQuery,
  tokenInput,
  tokenPatch,
  tokenRegenerate,
  uploadQuery,
} from "./api-schemas"
import { cardTotals, unassignedTotal } from "../shared/card-totals"
import { addDays, addMonths, monthKey, today } from "../shared/dates"
import type { Convert } from "./spending"
import {
  MAX_STATEMENT_BYTES,
  StatementBusyError,
  StatementError,
} from "./importers"
import { originHint } from "./base-url"
import {
  bulkClassifyInput,
  entryClassifyInput,
  manualEntryInput,
  moneyAccountInput,
  moneyAccountPatch,
  ruleInput,
  SPENDING_TEXT_MAX,
} from "../shared/spending"

type Deps = {
  control: Control
  workspaces: Workspaces
  fx: FxService
  auth: Auth
  setupToken: () => string | null
  /** Called once the owner exists: the setup token is spent. */
  setupDone?: () => void
  /** A public demo: one-click sign-in as this account, risky actions off. */
  demo?: { username: string; password: string }
  /** Renewal reminders by Web Push; absent when the server has them off. */
  notify?: NotifyDeps | null
  /** Release checks and update requests; absent in tests that skip them. */
  updates?: UpdateService
}

/** A value a synchronous database transaction can return. */
type Sync<T> = T extends PromiseLike<unknown> ? never : T

/** A database lock held elsewhere: worth retrying after letting go. */
function busy(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" && /^SQLITE_(BUSY|LOCKED)/.test(code)
}

/** A pause outside any transaction, so a retry can find the lock free. */
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Runs ledger work in one immediate transaction, waiting briefly for a lock
 * another process holds. A lock taken first fails at BEGIN, before any row
 * is written, so trying again is always safe; a ledger that stays locked is
 * a retryable 503 rather than a 500 after the five-second default timeout.
 * The short wait is restored before the pause, while other requests can run.
 * `guard` runs before each attempt: a workspace archived during the pause is
 * then a 404, not a pragma on a closed connection.
 */
async function ledgerStep<T>(
  sqlite: Database.Database,
  work: () => T,
  guard?: () => void
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      guard?.()
      const wait = sqlite.pragma("busy_timeout", { simple: true }) as number
      try {
        sqlite.pragma("busy_timeout = 250")
        return sqlite.transaction(work).immediate()
      } finally {
        sqlite.pragma(`busy_timeout = ${wait}`)
      }
    } catch (error) {
      if (!busy(error)) throw error
      if (attempt === 2)
        throw new HTTPException(503, {
          message: "The workspace is busy: try again",
        })
    }
    await pause(75 * (attempt + 1))
  }
}

/** A bare page with one sentence, for answers to a form post. */
const page = (text: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Dues</title><p style="font:16px system-ui;margin:3rem auto;max-width:28rem;padding:0 1rem">${escapeHtml(text)}</p>`

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ]!
  )

/** A PDF to save, named in its language (with a plain fallback name). */
function pdfResponse(
  c: Context,
  pdf: Buffer,
  file: { name: string; ascii: string }
) {
  c.header("content-type", "application/pdf")
  c.header(
    "content-disposition",
    `attachment; filename="${file.ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`
  )
  c.header("cache-control", "no-store")
  c.header("x-content-type-options", "nosniff")
  return c.body(new Uint8Array(pdf))
}

/** Picks the best supported response compression from `Accept-Encoding`. */
export function pickEncoding(header: string | undefined): "br" | "gzip" | null {
  if (!header) return null
  let brQ = 0
  let gzipQ = 0
  for (const part of header.split(",")) {
    const [rawName, ...params] = part.trim().toLowerCase().split(";")
    if (rawName !== "br" && rawName !== "gzip") continue
    let q = 1
    for (const p of params) {
      const [k, v] = p.trim().split("=")
      if (k === "q" && v !== undefined) {
        const n = Number(v)
        if (Number.isFinite(n)) q = n
      }
    }
    if (rawName === "br") brQ = q
    else gzipQ = q
  }
  if (brQ > 0 && brQ >= gzipQ) return "br"
  if (gzipQ > 0) return "gzip"
  return null
}

type CachedPayload = {
  etag: string
  json: string
  br?: Buffer
  gzip?: Buffer
}

const DEFAULT_CACHE_CONTROL = "private, no-cache"
const DEFAULT_VARY = "Cookie, Authorization, X-Dues-Workspace, Accept-Encoding"

function strongEtag(seed: string): string {
  return `"${createHash("sha256").update(seed).digest("base64url").slice(0, 22)}"`
}

/** Fast 304 check before computing/serializing a cached payload. */
function notModifiedIfMatch(
  c: Context,
  etag: string,
  opts?: { cacheControl?: string; vary?: string }
): Response | null {
  const ifNoneMatch = c.req.header("if-none-match")
  if (ifNoneMatch === undefined || !etagMatches(ifNoneMatch, etag)) return null
  c.header("cache-control", opts?.cacheControl ?? DEFAULT_CACHE_CONTROL)
  c.header("vary", opts?.vary ?? DEFAULT_VARY)
  c.header("etag", etag)
  return c.body(null, 304)
}

/**
 * Serves a cached JSON payload with strong ETag + 304 conditional caching
 * and lazily cached native Brotli/Gzip buffers matching `Accept-Encoding`.
 */
function cachedJsonResponse(
  c: Context,
  entry: CachedPayload,
  opts?: { cacheControl?: string; vary?: string }
): Response {
  const cacheControl = opts?.cacheControl ?? DEFAULT_CACHE_CONTROL
  const vary = opts?.vary ?? DEFAULT_VARY
  c.header("cache-control", cacheControl)
  c.header("vary", vary)
  c.header("etag", entry.etag)
  const ifNoneMatch = c.req.header("if-none-match")
  if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, entry.etag))
    return c.body(null, 304)
  c.header("content-type", "application/json; charset=UTF-8")
  const encoding = pickEncoding(c.req.header("accept-encoding"))
  if (encoding === "br") {
    if (!entry.br) {
      const buf = Buffer.from(entry.json, "utf8")
      entry.br = brotliCompressSync(buf, {
        params: {
          [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: buf.length,
        },
      })
    }
    c.header("content-encoding", "br")
    c.header("content-length", String(entry.br.byteLength))
    return c.body(new Uint8Array(entry.br))
  }
  if (encoding === "gzip") {
    entry.gzip ??= gzipSync(Buffer.from(entry.json, "utf8"), { level: 6 })
    c.header("content-encoding", "gzip")
    c.header("content-length", String(entry.gzip.byteLength))
    return c.body(new Uint8Array(entry.gzip))
  }
  return c.body(entry.json)
}

let brandIconsReady = false
async function ensureBrandIcons() {
  if (brandIconsReady) return
  await loadBrandIcons()
  brandIconsReady = true
}

export function createApp(deps: Deps) {
  const { fx, auth, workspaces, control } = deps
  const app = new Hono()

  // A browser's write refused for its origin usually means DUES_BASE_URL is
  // not the address the page was opened at; say so in the log.
  const hint = originHint({ baseUrl: env.baseUrl })
  app.use("/api/*", async (c, next) => {
    await next()
    hint(c.req.method, c.req.header("origin"), c.res.status)
  })

  const demo = deps.demo
  // The public demo has no OAuth at all: its one account is everyone's.
  if (demo)
    app.use("*", async (c, next) => {
      if (isOAuthPath(c.req.path)) return c.json({ error: "Not found" }, 404)
      await next()
    })
  if (demo) {
    // Everyone shares the demo account. Nothing may outlive a reset, reach
    // other visitors beyond the sample data, or make the server work for a
    // visitor elsewhere: no credentials, sessions (they carry visitors'
    // addresses), links, people, workspaces, restores or tokens; no
    // statement uploads (a real statement would be shown to everyone); no
    // fetching of icons or rates on request. Better Auth is allowlisted:
    // the demo session is created in-process by /api/demo/session.
    const allowedAuth =
      /^(GET \/api\/auth\/get-session|POST \/api\/auth\/sign-out)$/
    const blocked = [
      /^(PATCH|PUT|DELETE) \/api\/v1\/me(\/|$)/,
      /^[A-Z]+ \/api\/v1\/me\/(sessions|passkeys)(\/|$)/,
      /^(POST|PATCH|PUT|DELETE) \/api\/v1\/me\/notifications(\/|$)/,
      /^(POST|PATCH|PUT|DELETE) \/api\/v1\/me\/calendar(\/|$)/,
      /^[A-Z]+ \/api\/public\/calendar(\/|$)/,
      /^[A-Z]+ \/api\/v1\/admin(\/|$)/,
      /^(POST|PATCH|PUT|DELETE) \/api\/v1\/(workspaces|invites|tokens|shares|import$)/,
      /^POST \/api\/v1\/claims\/[^/]+\/shares$/,
      /^POST \/api\/v1\/spending\/(upload|import)/,
      /^POST \/api\/v1\/(icons\/fetch|services\/[^/]+\/icon(\/fetch)?|fx\/sync)$/,
      /^POST \/api\/invites\//,
    ]
    // Before any body is read.
    app.use("/api/*", async (c, next) => {
      const key = `${c.req.method} ${c.req.path}`
      if (
        c.req.path.startsWith("/api/auth/")
          ? !allowedAuth.test(key)
          : blocked.some((rule) => rule.test(key))
      )
        return c.json({ error: "Not available in the demo" }, 403)
      await next()
    })
  }

  // Request bodies are small JSON, except statement and backup uploads.
  const smallBody = bodyLimit({
    maxSize: 2 * 1024 * 1024,
    onError: (c) => c.json({ error: "Request too large" }, 413),
  })
  const largeBody = bodyLimit({
    maxSize: 32 * 1024 * 1024,
    onError: (c) => c.json({ error: "File too large" }, 413),
  })
  const uploadBody = bodyLimit({
    maxSize: 11 * 1024 * 1024,
    onError: (c) => c.json({ error: "File too large" }, 413),
  })
  app.use("/api/*", (c, next) =>
    c.req.path === "/api/v1/spending/upload"
      ? uploadBody(c, next)
      : /^\/api\/v1\/(import|spending\/import)/.test(c.req.path)
        ? largeBody(c, next)
        : smallBody(c, next)
  )

  app.onError(handleError)

  // Every API response names the release, so an open page can notice that
  // it runs older code than the server and offer to reload.
  const build = BUILD
  app.use("/api/*", async (c, next) => {
    await next()
    c.header("x-dues-build", build)
    // An update is on its way: when the server goes quiet next, open pages
    // say it is updating instead of showing errors.
    if (deps.updates?.inProgress()) c.header("x-dues-update", "running")
  })
  app.get("/api/health", async (c) => {
    try {
      control.sqlite.prepare("select 1").get()
    } catch {
      return c.json({ ok: false }, 503)
    }
    if (c.req.query("detail") === "1") {
      // The updater asks on this machine; anyone else must be an admin. A
      // client address is not enough: behind a proxy that names no client,
      // every request would look local.
      let allowed = fromThisMachine(c)
      if (!allowed) {
        const session = await auth.api
          .getSession({ headers: c.req.raw.headers })
          .catch(() => null)
        allowed = !!session && control.isAdmin(session.user.id)
      }
      if (allowed)
        return c.json({
          ok: true,
          version: VERSION,
          build,
          fxLastSync: fx.lastSync,
        })
    }
    return c.json({ ok: true })
  })
  /* ------------------------- Shared payback requests ------------------------ */

  // A payback request opened from a share link: no session, read-only. The
  // token travels in a header or a form body, never in a URL, so it stays
  // out of access logs; the page reads it from the link's #fragment.
  const sharedLedger = (token: string) => {
    const workspaceId = SHARE_PATTERN.exec(token)?.[1]
    // Links made before workspaces carry no workspace id: look them up in
    // every ledger (their hash is unique).
    const ledgers = workspaceId
      ? [workspaces.find(workspaceId)].filter((l) => l !== null)
      : SHARE_PATTERN.test(token)
        ? workspaces.all()
        : []
    for (const ledger of ledgers) {
      const found = ledger.shares.resolve(token)
      if (found) return { ledger, ...found }
    }
    return null
  }
  const shareDocument = async (
    shared: NonNullable<ReturnType<typeof sharedLedger>>,
    options?: ClaimDocumentOptions
  ) => {
    const doc = await loadClaimDocument(
      shared.ledger,
      shared.claim,
      control.workspaceName(shared.ledger.id) ?? "",
      options
    )
    // Links sent before payment details existed show what they showed then.
    return shared.link.full ? doc : { ...doc, paymentDetails: null }
  }
  const privateResponse = (c: Context) => {
    c.header("cache-control", "no-store")
    c.header("x-robots-tag", "noindex, nofollow")
  }
  /** Someone signed in to the workspace looking at their own link. */
  const isMember = async (c: Context, workspaceId: string) => {
    if (!/(^|;\s*)[\w.-]*session_token=/.test(c.req.header("cookie") ?? ""))
      return false
    const session = await auth.api
      .getSession({ headers: c.req.raw.headers })
      .catch(() => null)
    return !!session && !!control.roleIn(workspaceId, session.user.id)
  }
  // Notes a visit by someone outside the workspace (owners checking their
  // own link are not counted).
  // Never in the way of the answer: a failing lookup loses one row.
  const noteVisit = (
    c: Context,
    ip: string,
    shared: NonNullable<ReturnType<typeof sharedLedger>>,
    kind: ShareEventKind,
    locale: string | null
  ) =>
    recordVisit(c, ip, shared, kind, locale).catch((error: unknown) =>
      logger.warn({ error: String(error) }, "share visit not recorded")
    )
  const recordVisit = async (
    c: Context,
    ip: string,
    shared: NonNullable<ReturnType<typeof sharedLedger>>,
    kind: ShareEventKind,
    locale: string | null
  ) => {
    if (demo || (await isMember(c, shared.ledger.id))) return
    const address = isIP(ip) ? ip : null
    const place = address
      ? ((await control.signIns.geo.lookup([address])).get(address) ?? null)
      : null
    const userAgent = c.req.header("user-agent") ?? null
    shared.ledger.shares.record(shared.link.id, {
      kind,
      locale,
      device: parseVisit(
        userAgent,
        parseClientHints(c.req.header(CLIENT_HEADER))
      ),
      userAgent,
      ip: address,
      place,
    })
  }
  const publicReads = rateLimit(120, 60_000)
  app.get("/api/public/claim", publicReads, async (c) => {
    privateResponse(c)
    const shared = sharedLedger(c.req.header("x-share-token") ?? "")
    if (!shared)
      return c.json({ error: "This link has expired or was revoked" }, 404)
    const doc: SharedClaim = {
      ...(await shareDocument(shared, { forPdf: false })),
      linkEndsOn: shared.link.endsAt?.slice(0, 10) ?? null,
    }
    const json = JSON.stringify(doc)
    const etag = strongEtag(json)
    c.header("etag", etag)
    c.header("vary", "X-Share-Token, Accept-Encoding")
    const ifNoneMatch = c.req.header("if-none-match")
    if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, etag))
      return c.body(null, 304)
    c.header("content-type", "application/json; charset=UTF-8")
    return c.body(json)
  })
  // One page load is one visit: the page sends a random id with it, so a
  // repeated call (a remount, a retry) is not counted twice.
  const seenViews = new Map<string, number>()
  app.post(
    "/api/public/claim/open",
    publicReads,
    validate(
      "json",
      z.object({
        view: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
        locale: locale.nullable().optional(),
      })
    ),
    async (c) => {
      const ip = clientIp(c)
      privateResponse(c)
      const shared = sharedLedger(c.req.header("x-share-token") ?? "")
      if (!shared) return c.body(null, 404)
      const { view, locale: shown } = c.req.valid("json")
      const now = Date.now()
      const key = `${shared.link.id}:${view}`
      if ((seenViews.get(key) ?? 0) > now) return c.body(null, 204)
      // Oldest first: every entry lives as long, so the first in is the
      // first to end.
      while (seenViews.size >= 20_000)
        seenViews.delete(seenViews.keys().next().value!)
      seenViews.delete(key)
      seenViews.set(key, now + 6 * 3_600_000)
      void noteVisit(c, ip, shared, "view", shown ?? null)
      return c.body(null, 204)
    }
  )
  // A plain form post: it downloads in every browser and in apps' built-in
  // browsers, where a script-made file often cannot be saved.
  // Too many PDFs from one address: said in words too, as the form opens
  // the answer in the payer's tab.
  const pdfLimit = rateLimit(20, 60_000)
  const pdfRate = async (c: Context, next: () => Promise<void>) => {
    try {
      await pdfLimit(c, next)
    } catch (error) {
      if (!(error instanceof HTTPException) || error.status !== 429) throw error
      // The page's language, which its form puts in the address so this
      // answer needs no body, else the browser's.
      const asked = c.req.query("lang")
      const reader = isLocale(asked)
        ? asked
        : preferredLocale(
            (c.req.header("accept-language") ?? "")
              .split(",")
              .map((part) => part.split(";")[0].trim())
          )
      return c.html(page(documentCopy(reader).busy), 429)
    }
  }
  app.post("/api/public/claim/pdf", pdfRate, async (c) => {
    const ip = clientIp(c)
    privateResponse(c)
    // Only this site's own page posts here: another site's form could make
    // its visitors' browsers ask for PDFs and pose as the payer. The page
    // sends no referrer, so its form's Origin is "null"; browsers still say
    // where a request comes from in Sec-Fetch-Site.
    const origin = c.req.header("origin")
    const site = c.req.header("sec-fetch-site")
    if (
      (origin && origin !== "null" && origin !== new URL(env.baseUrl).origin) ||
      (site && site !== "same-origin" && site !== "none")
    )
      return c.json({ error: "Cross-site request" }, 403)
    const form = await c.req.parseBody()
    const token = typeof form.token === "string" ? form.token : ""
    const asked = c.req.query("lang") ?? form.lang
    const lang = isLocale(asked) ? asked : null
    const shared = sharedLedger(token)
    if (!shared) {
      const copy = documentCopy(lang ?? "en")
      return c.html(page(`${copy.expired} ${copy.expiredHint}`), 404)
    }
    const doc = await shareDocument(shared, { forPdf: true })
    const shown = lang ?? doc.locale ?? "en"
    let pdf: Buffer
    try {
      pdf = await renderClaimPdf(
        doc,
        shown,
        today(shared.ledger.store.getSettings().timeZone)
      )
    } catch (error) {
      // The form opened this answer in the payer's tab: words, not JSON.
      logger.warn({ error: String(error) }, "shared pdf failed")
      return c.html(
        page(documentCopy(shown).busy),
        error instanceof PdfBusyError ? 503 : 500
      )
    }
    void noteVisit(c, ip, shared, "pdf", shown)
    return pdfResponse(c, pdf, documentFileName(doc, shown))
  })

  // Subscribed calendars fetch their feed with the secret in the URL (they
  // cannot send a header). Not in the public demo.
  if (!demo)
    app.route(
      CALENDAR_PATH.replace(/\/$/, ""),
      calendarFeedRoute({
        control,
        workspaces,
        fx,
        feeds: control.calendars,
        origin: new URL(env.baseUrl).origin,
      })
    )
  // What runs here, for Settings → About: the version, and where its source
  // is (AGPL section 13).
  app.get("/api/build", (c) => {
    c.header("cache-control", "no-store")
    return c.json({ build, version: VERSION, source: SOURCE_URL })
  })

  // Bundled brand glyphs (public, CC0). Rendered as CSS masks by the client.
  app.get("/api/icons/:file", async (c) => {
    await loadBrandIcons()
    const slug = c.req.param("file").replace(/\.svg$/, "")
    const icon = brandIcon(slug)
    if (!icon) return c.json({ error: "Unknown icon" }, 404)
    c.header("content-type", "image/svg+xml")
    c.header("cache-control", "public, max-age=604800, immutable")
    c.header("content-security-policy", "default-src 'none'; sandbox")
    return c.body(brandSvg(icon))
  })

  /* --------------------------- Auth & first run --------------------------- */

  // OAuth for MCP clients: discovery, the open endpoints, consent.
  if (!demo) app.route("/", oauthRoutes({ auth, control }))

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    if (c.req.path === "/api/auth/passkey/generate-register-options")
      return passkeyOptions(c)
    if (c.req.method === "POST" && SECURING.has(c.req.path)) return securing(c)
    const response = await auth.handler(forAuth(c))
    if (c.req.path === "/api/auth/passkey/verify-registration" && response.ok)
      await notePasskey(c, response.clone())
    return response
  })

  /**
   * Signing out every other device (alone, or with a new password) is what
   * someone does who thinks another person had the account: reminder
   * channels pause and calendar links stop working.
   */
  const trustedOrigin = new URL(env.baseUrl).origin
  const SECURING = new Set([
    "/api/auth/revoke-other-sessions",
    "/api/auth/revoke-sessions",
    "/api/auth/change-password",
  ])
  async function securing(c: Context) {
    const ip = clientIp(c)
    // Like every other write here, and before anything below changes.
    const origin = c.req.header("origin")
    if (origin && origin !== trustedOrigin)
      throw new HTTPException(403, { message: "Cross-origin request" })
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    const text = await c.req.text()
    let everywhere = c.req.path !== "/api/auth/change-password"
    if (!everywhere)
      try {
        everywhere = JSON.parse(text)?.revokeOtherSessions === true
      } catch {
        /* Better Auth answers the malformed body */
      }
    // Sent on as it came; a POST without a body is an empty object.
    const forward = forAuth(c, { ip, body: text.trim() ? text : "{}" })
    // A password change ends this device's session too: its browser stays
    // put, to move to the session that replaces it.
    const replaced =
      session && c.req.path === "/api/auth/change-password"
        ? session.session.id
        : undefined
    const response =
      everywhere && session
        ? await auth.handlerSecuring(forward, {
            keep: replaced,
            // Once Better Auth goes ahead, before any session ends: stop
            // browsers, pause channels and revoke calendar links atomically
            // inside Better Auth's own transaction.
            before: () =>
              control.stopDeliveryForSecuring(
                session.user.id,
                c.req.path === "/api/auth/revoke-sessions"
                  ? undefined
                  : session.session.id
              ),
          })
        : await auth.handler(forward)
    if (!response.ok || !everywhere || !session) return response
    const keep = await stillSignedIn(c.req.path, session.session.id, response)
    // Channels and calendars were already stopped in `before`. Move this
    // device's browser to the replacement session (if any) and sweep anything
    // added concurrently; if another Better Auth request briefly holds a
    // control transaction (ConflictError), retry and never overwrite Better
    // Auth's already-committed 200 response with a 409.
    let secured = false
    for (let attempt = 0; attempt < 15; attempt++) {
      try {
        control.secureDelivery(session.user.id, keep)
        secured = true
        break
      } catch (error) {
        if (error instanceof ConflictError) {
          if (attempt < 14) {
            await new Promise((resolve) => setTimeout(resolve, 20))
            continue
          }
          logger.error(
            { error: String(error) },
            "could not finish securing deliveries while another transaction was active"
          )
          break
        }
        // Better Auth has already committed, and after a password change
        // there is no session left to retry from: once more, stopping every
        // browser (this one turns reminders on again).
        logger.error(
          { error: String(error) },
          "could not secure deliveries; stopping every browser"
        )
        try {
          control.secureDelivery(session.user.id)
        } catch (fallbackError) {
          logger.error(
            { error: String(fallbackError) },
            "could not run fallback delivery sweep after credential change"
          )
          // After a password change, Better Auth has already issued a
          // replacement session cookie that a 500 would discard.
          if (c.req.path !== "/api/auth/change-password") throw fallbackError
        }
        secured = true
        break
      }
    }
    if (!secured) {
      try {
        control.secureDelivery(session.user.id)
      } catch (error) {
        logger.error(
          { error: String(error) },
          "could not run fallback delivery sweep after credential change"
        )
      }
    }
    return response
  }

  /**
   * The session of the device that just secured the account, if it stays
   * signed in: its reminders keep going. A password change replaces it
   * with a new one, named by the token in the answer.
   */
  async function stillSignedIn(
    path: string,
    current: string,
    response: Response
  ) {
    if (path === "/api/auth/revoke-other-sessions") return { session: current }
    if (path !== "/api/auth/change-password") return undefined
    // Without the new session no browser is known to be this one.
    const { token } = (await response
      .clone()
      .json()
      .catch(() => ({}))) as { token?: unknown }
    return typeof token === "string" ? { token, replaced: current } : undefined
  }

  /**
   * New passkeys carry the account's sign-in name and display name, which
   * is what password managers show (Better Auth would use the passkey's own
   * label and an internal address), and one stable user handle per account.
   */
  async function passkeyOptions(c: Context) {
    const response = await auth.handler(forAuth(c))
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!response.ok || !session) return response
    const options = (await response.json()) as {
      user?: { id: string; name: string; displayName: string }
    }
    const user = control.user(session.user.id)
    if (options.user && user) {
      const ctx = await auth.$context
      options.user = {
        id: passkeyUserHandle(ctx.secret, user.id),
        name: user.username ?? user.name,
        displayName: user.name,
      }
    }
    const headers = new Headers(response.headers)
    headers.delete("content-length")
    return new Response(JSON.stringify(options), {
      status: response.status,
      headers,
    })
  }

  /** Where a passkey was made, for the account page. */
  async function notePasskey(c: Context, response: Response) {
    try {
      const passkey = (await response.json()) as { id?: unknown }
      const session = await auth.api.getSession({
        headers: c.req.raw.headers,
      })
      const user = session && control.user(session.user.id)
      if (typeof passkey.id !== "string" || !user) return
      const ctx = await auth.$context
      control.signIns.registered(
        passkey.id,
        c.req.header("user-agent") ?? null,
        parseClientHints(c.req.header(CLIENT_HEADER)),
        passkeyUserHandle(ctx.secret, user.id)
      )
    } catch (error) {
      logger.warn({ error: String(error) }, "could not note a new passkey")
    }
  }

  app.get("/api/setup", async (c) =>
    c.json({ needsSetup: !(await ownerExists()), demo: !!demo })
  )

  if (demo) {
    // One button into the demo, through Better Auth's own sign-in.
    app.post("/api/demo/session", sameOriginWrites(), (c) =>
      auth.handler(
        forAuth(c, {
          url: new URL("/api/auth/sign-in/username", env.baseUrl),
          body: JSON.stringify({
            username: demo.username,
            password: demo.password,
            rememberMe: false,
          }),
        })
      )
    )
  }

  // Password sign-in by username (or, on a server with one account, by the
  // password alone). Forwarded to Better Auth's own endpoint, so its rate
  // limiting and session cookies apply. An unknown name is sent on as an
  // address nobody has, so the answer does not reveal which names exist.
  app.post(
    "/api/session/password",
    sameOriginWrites(),
    validate(
      "json",
      z.object({
        login: z.string().trim().max(120).optional(),
        password: z.string().min(1).max(256),
      })
    ),
    async (c) => {
      const ip = clientIp(c)
      // Spends the setup token too when the owner was made with the CLI.
      if (!(await ownerExists()))
        throw new HTTPException(409, { message: "Setup is not complete" })
      const { login, password } = c.req.valid("json")
      // With several accounts and no username, this fails like a wrong
      // password: the answer reveals nothing about who is on the server.
      const email = await resolveLogin(auth, login)
      return auth.handler(
        forAuth(c, {
          ip,
          url: new URL("/api/auth/sign-in/email", env.baseUrl),
          body: JSON.stringify({
            // No account can have this address (not a valid username).
            email: email ?? "-@users.dues.local",
            password,
            rememberMe: true,
          }),
        })
      )
    }
  )

  const setupBody = z.object({
    token: z.string().min(1),
    name: z.string().trim().max(80).default(""),
    username: z.string().trim().toLowerCase().regex(USERNAME).optional(),
    password: z.string().min(10).max(256),
    reportingCurrency: currencyCode.default("USD"),
    timeZone: z.string().min(1).max(64).default("UTC"),
  })
  const setupLock = new Mutex()
  let setupDone = false

  /**
   * Whether an owner exists. One made with `cli create-owner` while this
   * server runs spends the setup token too: its file goes at once, not at
   * the next start.
   */
  async function ownerExists() {
    if (!(await hasOwner(auth))) return false
    if (!setupDone) {
      setupDone = true
      deps.setupDone?.()
    }
    return true
  }

  app.post(
    "/api/setup",
    sameOriginWrites(),
    // The setup token is a secret printed to the server log: no guessing.
    rateLimit(10, 60_000),
    validate("json", setupBody),
    async (c) => {
      // Serialize setup: concurrent requests with a valid token must not be
      // able to create two owners between the check and the insert.
      const release = await setupLock.acquire()
      try {
        return await runSetup(c)
      } finally {
        release()
      }
    }
  )

  async function runSetup(c: Context) {
    const body = setupBody.parse(await c.req.json())
    const expected = deps.setupToken()
    if (!expected || setupDone || (await ownerExists())) {
      throw new HTTPException(409, { message: "Setup is already complete" })
    }
    if (!timingSafeEqual(body.token.trim(), expected)) {
      throw new HTTPException(403, { message: "Invalid setup token" })
    }
    const user = await createOwner(auth, body)
    setupDone = true
    deps.setupDone?.()
    // A ledger already on disk (filled from the CLI) becomes theirs;
    // otherwise they start with a fresh one.
    if (control.adoptOrphans(user.id).length === 0)
      control.createWorkspace(user.id, body.name || user.name, (ledger) =>
        ledger.store.updateSettings({
          reportingCurrency: body.reportingCurrency,
          timeZone: isValidTimeZone(body.timeZone) ? body.timeZone : "UTC",
        })
      )
    logger.info({}, "owner account created")
    return c.json({ ok: true })
  }

  /** Currency and time zone a new ledger starts with, from the person's own. */
  const defaults = (userId: string) => {
    const id = control.defaultWorkspace(userId)
    const settings = id ? workspaces.ledger(id).store.getSettings() : null
    return {
      reportingCurrency: settings?.reportingCurrency ?? "USD",
      timeZone: settings?.timeZone ?? "UTC",
    }
  }
  app.route("/api/invites", inviteApi(control, auth, defaults))

  /* ------------------------------ Signed in ------------------------------ */

  // The published contract for tokens and agents (no sign-in needed: it
  // describes the API, not anyone's data).
  // The release (build id) versions the contract; serialized once per app.
  const version = build
  const apiOrigin = new URL(env.baseUrl).origin
  let openApiJson: string | null = null
  let llmsBody: string | null = null
  app.get("/api/v1/openapi.json", (c) => {
    openApiJson ??= JSON.stringify(openApiDocument(apiOrigin, version))
    c.header("cache-control", "public, max-age=300")
    c.header("access-control-allow-origin", "*")
    c.header("content-type", "application/json; charset=utf-8")
    return c.body(openApiJson)
  })
  app.get("/llms.txt", (c) => {
    llmsBody ??= llmsTxt(apiOrigin)
    c.header("cache-control", "public, max-age=300")
    return c.text(llmsBody)
  })

  const v1 = new Hono<PeopleEnv>()

  // Tokens reach only the operations listed in server/agent-api.ts that
  // their scopes grant, in their own workspace. They carry no cookies, so
  // the cross-site checks below do not apply.
  // A runaway agent should not starve the server: 600 calls a minute.
  const tokenCalls = new AttemptWindow(600, 60_000)
  const iconFetches = new AttemptWindow(10, 60_000)
  v1.use("*", async (c, next) => {
    const ip = clientIp(c)
    const header = c.req.header("authorization")
    const bearer = /^Bearer\s+(\S+)$/i.exec(header ?? "")?.[1]
    // A malformed header is an error, not a reason to try cookies.
    if (header !== undefined && !bearer)
      throw new HTTPException(401, {
        message: "Use Authorization: Bearer <token>",
      })
    if (bearer) {
      // RFC 8707: an app connected over OAuth holds a token for /mcp, and
      // reaches the API only through the tools /mcp dispatches here. A
      // workspace token (dues_) works on both.
      const mcpDispatch = Boolean(
        (c.env as { mcpDispatch?: unknown } | undefined)?.mcpDispatch
      )
      if (bearer.startsWith(ACCESS_TOKEN_PREFIX) && !mcpDispatch)
        throw new HTTPException(403, {
          message: "This token is for MCP at /mcp only",
        })
      const found = checkToken(c, bearer)
      if (!found) throw new HTTPException(401, { message: "Invalid token" })
      const op = findOperation(c.req.method, c.req.path.slice("/api/v1".length))
      if (!op)
        throw new HTTPException(403, {
          message:
            "Tokens cannot do this; see /api/v1/openapi.json for what they can",
        })
      if (!op.scopes.some((s) => found.scopes.includes(s)))
        throw new HTTPException(403, {
          message: `This token needs the ${op.scopes.map((s) => `"${s}"`).join(" or ")} scope`,
        })
      // Telemetry & call budget: internal MCP dispatches were already touched
      // and charged at /mcp, so skip double-charging here.
      const mcpInternal = Boolean(
        (c.env as { mcpInternal?: unknown } | undefined)?.mcpInternal
      )
      if (!mcpInternal) {
        found.touch()
        const wait = tokenCalls.hit(found.id)
        if (wait !== null) throw tooMany(c, wait, "Too many requests")
      }
      c.set("userId", found.actor)
      c.set("token", true)
      c.set("tokenScopes", found.scopes)
      c.set("tokenRole", found.role)
      c.set("workspaceId", found.workspaceId)
      return next()
    }
    const headers = c.req.raw.headers
    const { response: session, headers: sessionHeaders } =
      await auth.api.getSession({ headers, returnHeaders: true })
    const blocked =
      !!session && !!(session.user as { disabledAt?: unknown }).disabledAt
    // /me opens the app. Pass on the cookie when Better Auth renews the
    // session (or clears a dead one), just as its standalone session-check
    // endpoint does; never a renewal for a blocked account.
    if (!blocked && c.req.method === "GET" && c.req.path === "/api/v1/me") {
      for (const cookie of sessionHeaders?.getSetCookie() ?? [])
        c.header("set-cookie", cookie, { append: true })
    }
    if (!session || blocked)
      throw new HTTPException(401, { message: "Not signed in" })
    c.set("userId", session.user.id)
    c.set("sessionId", session.session.id)
    control.signIns.seen(
      session.session,
      ip,
      parseClientHints(c.req.header(CLIENT_HEADER)),
      c.req.raw.headers
    )
    await next()
  })
  const sameOrigin = sameOriginWrites()
  v1.use("*", (c, next) => (c.get("token") ? next() : sameOrigin(c, next)))
  v1.use("*", async (c, next) => {
    await next()
    // Pictures, icons and templates say how long they keep themselves.
    if (!c.res.headers.has("cache-control"))
      c.header("cache-control", "no-store")
  })

  /**
   * Wrong tokens, counted per client address: a token without a workspace
   * prefix (made before prefixes) is looked up in every ledger, so guessing
   * must not get to open every workspace file over and over. Scoped tokens
   * name one workspace, so failures are isolated per (address, workspace)
   * and bad legacy guesses behind a shared NAT cannot lock them out.
   */
  const legacyTokenFailures = new AttemptWindow(20, 60_000)
  const scopedTokenFailures = new AttemptWindow(60, 60_000)
  const ipTokenFailures = new AttemptWindow(120, 60_000)
  const oauthTokenFailures = new AttemptWindow(60, 60_000)
  function checkToken(c: Context, token: string) {
    const ip = rateKey(clientIp(c))
    const overallWait = ipTokenFailures.blocked(ip)
    if (overallWait !== null)
      throw tooMany(c, overallWait, "Too many attempts, wait a minute")
    // An OAuth access token this server issued but that no longer works
    // (expired, revoked, its person's access gone) is not a guess: cloud
    // clients share addresses, and one client's stale token must not lock
    // out the rest. Only tokens nobody issued count.
    if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
      const wait = oauthTokenFailures.blocked(ip)
      if (wait !== null)
        throw tooMany(c, wait, "Too many attempts, wait a minute")
      const checked = control.oauth.check(token)
      if (checked.ok) return oauthFound(checked)
      if (!checked.known) {
        oauthTokenFailures.hit(ip)
        ipTokenFailures.hit(ip)
      }
      return null
    }
    const match = TOKEN_PATTERN.exec(token)
    if (!match || !match[1]) {
      const wait = legacyTokenFailures.blocked(ip)
      if (wait !== null)
        throw tooMany(c, wait, "Too many attempts, wait a minute")
      const found = match ? verifyToken(token) : null
      if (!found) {
        legacyTokenFailures.hit(ip)
        ipTokenFailures.hit(ip)
      }
      return found
    }
    // Route non-existent workspace IDs into a shared per-IP bucket so random
    // UUIDs cannot bypass rate limiting or evict legitimate workspace buckets.
    const exists = workspaces.exists(match[1])
    const key = exists ? `${ip}:${match[1]}` : `${ip}:unknown`
    const wait = scopedTokenFailures.blocked(key)
    if (wait !== null)
      throw tooMany(c, wait, "Too many attempts, wait a minute")
    const found = exists ? verifyToken(token) : null
    if (!found) {
      scopedTokenFailures.hit(key)
      ipTokenFailures.hit(ip)
    }
    return found
  }

  /** A bearer token that works, and what it may do. */
  type FoundToken = {
    id: string
    /** Who the audit log names: `token:<id>` or `oauth:<grant id>`. */
    actor: string
    workspaceId: string
    scopes: TokenScope[]
    role: WorkspaceRole
    /** Notes that it was used. */
    touch: () => void
  }

  /**
   * A token is valid while its workspace exists, whoever made it can still
   * edit there and their password has not been reset since. Tokens name
   * their workspace; older ones are looked up in every ledger.
   */
  function verifyToken(token: string): FoundToken | null {
    if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
      const checked = control.oauth.check(token)
      return checked.ok ? oauthFound(checked) : null
    }
    const match = TOKEN_PATTERN.exec(token)
    if (!match) return null
    const candidates = match[1]
      ? [workspaces.find(match[1])].filter((l) => l !== null)
      : workspaces.all()
    for (const ledger of candidates) {
      const found = ledger.tokens.verify(token)
      if (!found) continue
      // Every token acts for a person (older ones were given to the first
      // owner by the upgrade), who must still be able to edit here.
      const maker = found.createdBy
      if (!maker || !control.isActive(maker)) return null
      const role = control.roleIn(ledger.id, maker)
      if (!role || role === "viewer") return null
      if (found.generation !== control.tokenGeneration(maker)) return null
      return {
        id: found.id,
        actor: `token:${found.id}`,
        workspaceId: ledger.id,
        scopes: found.scopes as TokenScope[],
        role: "editor",
        touch: () => ledger.tokens.touch(found.id, found.lastUsedAt),
      }
    }
    return null
  }

  /**
   * A connected app (OAuth) acts as the person who connected it, with the
   * role they have now and no more than they granted.
   */
  function oauthFound(
    checked: Extract<ReturnType<Control["oauth"]["check"]>, { ok: true }>
  ): FoundToken {
    return {
      id: checked.grant.id,
      actor: `oauth:${checked.grant.id}`,
      workspaceId: checked.grant.workspaceId,
      scopes: checked.scopes,
      role: checked.role,
      touch: () => control.oauth.touch(checked.grant.id),
    }
  }

  v1.route(
    "/me/notifications",
    notificationsApi(control, demo ? null : (deps.notify ?? null))
  )
  v1.route(
    "/me/calendar",
    calendarApi(control, demo ? null : control.calendars, env.baseUrl)
  )
  if (deps.updates) v1.route("/", updateApi(control, deps.updates))
  v1.route("/", peopleApi(control, defaults))
  v1.route("/oauth-grants", oauthGrantsApi(control))

  // Everything else belongs to one workspace: the one the token names, the
  // one the client asks for, or the one the person opened last.
  v1.all("*", async (c) => {
    const userId = c.get("userId")
    // Plain links (downloads, images) cannot send a header: they name the
    // workspace in `?w=`. Either way, membership is checked below.
    const workspaceId =
      c.get("workspaceId") ??
      c.req.header("x-dues-workspace") ??
      // An empty `?w=` names no workspace.
      (c.req.query("w") || undefined) ??
      control.defaultWorkspace(userId)
    if (!workspaceId)
      throw new HTTPException(404, { message: "No workspace yet" })
    // A token acts with its own role: an automation token's maker must be
    // able to edit; a connected app has its person's role.
    const role = c.get("token")
      ? (c.get("tokenRole") ?? "editor")
      : control.roleIn(workspaceId, userId)
    if (!role) throw new HTTPException(404, { message: "Workspace not found" })
    if (role === "viewer" && !["GET", "HEAD"].includes(c.req.method))
      throw new HTTPException(403, {
        message: "You can only view this workspace",
      })
    // Access is checked again once the body has arrived and right before a
    // long import writes, so a slow request cannot outlive a revocation.
    const writes = !["GET", "HEAD"].includes(c.req.method)
    const sessionId = c.get("sessionId")
    const allowedNow = () => {
      if (c.get("token")) {
        // The same decision as on arrival: token, expiry, maker's access,
        // workspace and the scope this operation needs.
        const bearer = /^Bearer\s+(\S+)$/i.exec(
          c.req.header("authorization") ?? ""
        )?.[1]
        const found = bearer ? verifyToken(bearer) : null
        const op = findOperation(
          c.req.method,
          c.req.path.slice("/api/v1".length)
        )
        return (
          !!found &&
          !!op &&
          found.workspaceId === workspaceId &&
          op.scopes.some((s) => found.scopes.includes(s))
        )
      }
      const now = control.roleIn(workspaceId, userId)
      // A blocked account is refused (403), as a recheck has always done; a
      // reset or sign-out ends the session itself (401).
      if (!now || !control.isActive(userId)) return false
      if (!sessionId || !control.sessionLive(sessionId, userId))
        throw new HTTPException(401, { message: "Signed out" })
      return !writes || now !== "viewer"
    }
    const recheck = () => {
      if (!allowedNow())
        throw new HTTPException(403, { message: "Access was revoked" })
    }
    const ledger = workspaces.ledger(workspaceId)
    /** A workspace archived while this request waited is simply not there. */
    const stillOpen = () => {
      if (!ledger.sqlite.open || !workspaces.exists(workspaceId))
        throw new HTTPException(404, { message: "Workspace not found" })
    }
    /**
     * For a write whose result outlives the session (a token, a share link,
     * as invites do in server/people-api.ts): the access check and the write
     * run in one immediate transaction on the control database, so a reset
     * cannot commit between them, and the ledger work is one immediate
     * transaction inside it.
     *
     * Control is locked before the ledger and both waits are short. A busy
     * control database is answered at once: another process is mid-write
     * there. A busy ledger failed at its BEGIN, before a row was written, so
     * it is tried again after a pause; the pause happens after both
     * transactions are closed, so nothing stays locked between attempts.
     */
    const guarded = async <T>(write: () => Sync<T>): Promise<T> => {
      const sqlite = ledger.sqlite
      const controlSqlite = control.sqlite
      // Check before its pragmas: a ledger closed during an earlier step is
      // a 404, not a TypeError from a closed database; a busy control read
      // is another process mid-write.
      try {
        stillOpen()
      } catch (error) {
        if (busy(error))
          throw new HTTPException(503, {
            message: "The server is busy: try again",
          })
        throw error
      }
      const ledgerWait = sqlite.pragma("busy_timeout", {
        simple: true,
      }) as number
      const controlWait = controlSqlite.pragma("busy_timeout", {
        simple: true,
      }) as number
      for (let attempt = 0; ; attempt++) {
        // A busy BEGIN of the ledger wrote nothing, so it is the one error
        // worth trying again. Busy inside the callback or at the ledger
        // COMMIT is rolled back and is never retried; once the ledger has
        // committed, a failure at the control COMMIT is not a rollback.
        let atLedgerBegin = false
        let inLedger = false
        /** The ledger transaction committed: the write is in the ledger. */
        let committed = false
        try {
          stillOpen()
          // Better Auth may hold a transaction open on the control connection
          // across an await. A transaction started inside it would be a
          // savepoint, and both checks below would read the snapshot it took
          // before a reset committed. Refuse before any write, as
          // ownTransaction() does in server/control.ts.
          if (controlSqlite.inTransaction)
            throw new HTTPException(503, {
              message: "The server is busy: try again",
            })
          sqlite.pragma("busy_timeout = 250")
          try {
            controlSqlite.pragma("busy_timeout = 250")
            return controlSqlite
              .transaction(() => {
                recheck()
                atLedgerBegin = true
                sqlite.exec("begin immediate")
                atLedgerBegin = false
                inLedger = true
                try {
                  // A bearer token lives in this ledger, so a revoke that
                  // committed while BEGIN waited is only visible now.
                  recheck()
                  const result = write() as T
                  sqlite.exec("commit")
                  committed = true
                  return result
                } catch (error) {
                  // SQLite may have ended the transaction itself; roll back
                  // only an open one so the connection is not left in it.
                  if (sqlite.inTransaction) sqlite.exec("rollback")
                  throw error
                }
              })
              .immediate()
          } finally {
            sqlite.pragma(`busy_timeout = ${ledgerWait}`)
            controlSqlite.pragma(`busy_timeout = ${controlWait}`)
          }
        } catch (error) {
          // The ledger committed before this failure: the write is applied,
          // even when the control COMMIT failed for another reason. An
          // Idempotency-Key is never released for a 500.
          if (committed)
            throw new HTTPException(500, {
              message:
                "The write was applied, but the answer was not confirmed; check the ledger to confirm it, and do not repeat the write",
            })
          if (!busy(error)) throw error
          if (!atLedgerBegin) {
            if (!inLedger)
              // Another process is mid-write in the control database.
              throw new HTTPException(503, {
                message: "The server is busy: try again",
              })
            // The transaction was rolled back: nothing was written, so the
            // same Idempotency-Key may retry.
            throw new HTTPException(503, {
              message: "The workspace is busy: try again",
            })
          }
          if (attempt === 2)
            throw new HTTPException(503, {
              message: "The workspace is busy: try again",
            })
        }
        await pause(75 * (attempt + 1))
      }
    }
    let request = c.req.raw
    let body = new Uint8Array()
    if (writes) {
      body = new Uint8Array(await c.req.arrayBuffer())
      recheck()
      request = new Request(c.req.raw.url, {
        method: c.req.method,
        headers: c.req.raw.headers,
        body,
      })
    }
    ledger.api ??= ledgerApi(ledger, fx, iconFetches) as unknown as Hono
    const run = () =>
      actor.run(userId, () =>
        ledger.api!.fetch(request, {
          userId,
          role,
          tokenScopes: c.get("tokenScopes"),
          recheck,
          guarded,
          tokenGeneration: (id) => control.tokenGeneration(id),
          workspaceName: () => control.workspaceName(workspaceId) ?? "",
        } satisfies LedgerBindings)
      )
    // Only for the published writes with an Idempotency-Key: never for reads,
    // never for issuing tokens or links (whose answers hold secrets that must
    // not be stored), and never for a read that takes a body (a statement
    // preview), whose answer must not claim a write was applied.
    const idempotencyHeader = writes
      ? c.req.header("idempotency-key")
      : undefined
    const op =
      idempotencyHeader !== undefined
        ? findOperation(c.req.method, c.req.path.slice("/api/v1".length))
        : undefined
    const key = op && !op.readOnly ? idempotencyHeader : undefined
    const response =
      writes && key !== undefined
        ? await idempotent(
            ledger,
            userId,
            key,
            c.req,
            body,
            run,
            recheck,
            stillOpen
          )
        : await run()
    const out = new Response(response.body, response)
    out.headers.set("x-dues-workspace", workspaceId)
    out.headers.set("x-dues-role", role)
    return out
  })
  app.route("/api/v1", v1)
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404))

  // MCP for agents: the same operations as tools, over Streamable HTTP.
  // Not in the public demo: its one account is shared by every visitor.
  if (demo)
    app.all("/mcp", (c) => c.json({ error: "Not available in the demo" }, 403))
  else
    app.all(
      "/mcp",
      mcpHandler({
        app,
        version,
        origin: apiOrigin,
        resourceMetadata: `${apiOrigin}/.well-known/oauth-protected-resource/mcp`,
        authenticate: (token, c) => {
          const found = checkToken(c, token)
          if (!found) return null
          found.touch()
          const wait = tokenCalls.hit(found.id)
          if (wait !== null) throw tooMany(c, wait, "Too many requests")
          return { id: found.id, scopes: found.scopes }
        },
      })
    )
  return app
}

/**
 * One answer for every failed icon download. Whether a name does not
 * exist, is private, refused or timed out would map the server's network
 * for whoever asks; the log keeps the reason.
 */
function iconFetchFailed(url: string, error: unknown) {
  logger.info({ url, error: String(error) }, "no icon fetched")
  return new HTTPException(422, {
    message: "No usable icon was found at this address",
  })
}

/**
 * Fetches a site icon in the background; failures leave the monogram.
 *
 * Not access-checked, deliberately: it starts after the request that made
 * the service passed its checks, it only fills an icon that is still empty,
 * and an icon is cosmetic. Only the website's origin is fetched so arbitrary
 * paths or query strings cannot exfiltrate data.
 */
export async function autoIcon(
  store: Store,
  serviceId: string,
  website: string
) {
  try {
    const link = webLink(website)
    if (!link) return
    const icon = await fetchSiteIcon(link.origin)
    const current = store.listServices().find((s) => s.id === serviceId)
    if (current && current.icon === null) store.setCustomIcon(serviceId, icon)
  } catch (error) {
    logger.info(
      { serviceId, error: String(error) },
      "no icon fetched from the website"
    )
  }
}

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The id written by the web build (vite.config.ts); "dev" without a build. */
/** A path as logs may show it: never a calendar's secret address. */
export function redactPath(path: string) {
  return path.startsWith(CALENDAR_PATH) ? `${CALENDAR_PATH}…` : path
}

/** Errors to JSON: expected ones keep their message, the rest are logged. */
function handleError(error: Error, c: Context) {
  if (error instanceof HTTPException)
    return c.json({ error: error.message }, error.status)
  if (error instanceof NotFoundError)
    return c.json({ error: error.message }, 404)
  if (error instanceof ConflictError)
    return c.json(
      error.details === undefined
        ? { error: error.message }
        : { error: error.message, details: error.details },
      409
    )
  if (error instanceof PdfBusyError)
    return c.json({ error: error.message }, 503)
  if (error instanceof NewerDatabaseError) {
    logger.error({ database: error.database }, error.message)
    return c.json({ error: error.message }, 503)
  }
  if (error instanceof ForbiddenError)
    return c.json({ error: error.message }, 403)
  if (error instanceof UserInputError)
    return c.json({ error: error.message }, 400)
  if (error instanceof SignedOutError)
    return c.json({ error: error.message }, 401)
  if (error instanceof ZodError)
    return c.json(
      { error: "Invalid input", issues: z.treeifyError(error) },
      400
    )
  if (/FOREIGN KEY constraint failed/.test(error.message))
    return c.json({ error: "A referenced item no longer exists" }, 409)
  logger.error(
    {
      method: c.req.method,
      path: redactPath(c.req.path),
      status: 500,
      error: error.stack ?? String(error),
    },
    "unhandled error"
  )
  return c.json({ error: "Internal error" }, 500)
}

/* ------------------------------ Ledger API ------------------------------ */

export type LedgerBindings = {
  /** Signed-in user id, or `token:<id>` for automation tokens. */
  userId: string
  role: WorkspaceRole
  /** Scopes of an automation token (absent for cookie sessions). */
  tokenScopes?: TokenScope[]
  /** Throws when the caller lost access since the request began. */
  recheck: () => void
  /** Runs the write with `recheck`, in one ledger and control transaction. */
  guarded: <T>(write: () => Sync<T>) => Promise<T>
  /** A person's current token generation (see server/tokens.ts). */
  tokenGeneration: (userId: string) => string
  /** The workspace's name, as a request names who asks. */
  workspaceName: () => string
}
type LedgerEnv = { Bindings: LedgerBindings }

/**
 * Everything inside one workspace. Built once per open ledger and reached
 * only through mountWorkspaceApi, which has already authenticated the
 * caller, picked the workspace and checked the role.
 */
/** The first day the ECB published reference rates. */
const FX_FIRST_DAY = "1999-01-04"
/** When a quote last fetched rates for a pair and day, per process. */
const quoteAttempts = new Map<string, number>()

export function ledgerApi(
  ws: Ledger,
  fx: FxService,
  iconFetches = new AttemptWindow(10, 60_000)
) {
  const { store, spending, tokens, shares } = ws
  const api = new Hono<LedgerEnv>()
  /** Subscriptions and payments as derived views, kept until they change. */
  const reads = ledgerReads(ws, fx)

  // Per-connection epoch so strong ETags stay stable while the ledger stays
  // open, yet never collide across workspaces or after a restart.
  const connEpoch = randomUUID().slice(0, 8)
  const dataVersionStmt = ws.sqlite.prepare("pragma data_version").pluck()
  let apiRevStmt: Database.Statement | null = null
  const apiRevisions = (): {
    catalog: number
    money: number
    dataVersion: number
  } | null => {
    if (!apiRevStmt) {
      if (ws.sqlite.inTransaction) return null
      const triggerAll = (table: string, body: string) =>
        ["insert", "update", "delete"].map(
          (op) =>
            `create temp trigger if not exists api_rev_${table}_${op} after ${op} on main.${table} begin update api_revisions set ${body}; end;`
        )
      ws.sqlite.exec(
        [
          "create temp table if not exists api_revisions (catalog integer not null, money integer not null);",
          "insert into api_revisions select 0, 0 where not exists (select 1 from api_revisions);",
          ...triggerAll("services", "catalog = catalog + 1"),
          ...triggerAll("service_icons", "catalog = catalog + 1"),
          ...triggerAll("plans", "catalog = catalog + 1"),
          ...triggerAll("accounts", "catalog = catalog + 1"),
          ...triggerAll(
            "payment_methods",
            "catalog = catalog + 1, money = money + 1"
          ),
          ...triggerAll("parties", "catalog = catalog + 1, money = money + 1"),
          ...triggerAll("budgets", "catalog = catalog + 1"),
          ...triggerAll("budget_amounts", "catalog = catalog + 1"),
          ...triggerAll("budget_month_ends", "catalog = catalog + 1"),
          ...triggerAll("settings", "catalog = catalog + 1, money = money + 1"),
          ...triggerAll("claims", "money = money + 1"),
          ...triggerAll("claim_lines", "money = money + 1"),
          ...triggerAll("claim_split_lines", "money = money + 1"),
          ...triggerAll("paybacks", "money = money + 1"),
          ...triggerAll("settlements", "money = money + 1"),
        ].join("\n")
      )
      apiRevStmt = ws.sqlite.prepare(
        "select catalog, money from temp.api_revisions"
      )
    }
    const row = apiRevStmt.get() as { catalog: number; money: number }
    return { ...row, dataVersion: dataVersionStmt.get() as number }
  }
  const claimOutstandingStmt = ws.sqlite.prepare(
    `select c.party_id as partyId, c.currency as currency,
       coalesce((select total(cl.amount_minor) from claim_lines cl where cl.claim_id = c.id), 0)
       + coalesce((select total(csl.amount_minor) from claim_split_lines csl where csl.claim_id = c.id), 0)
       - coalesce((select total(s.amount_minor) from settlements s where s.claim_id = c.id), 0)
       as outstanding
     from claims c`
  )

  let catalogCache: { key: string; payload: CachedPayload } | null = null
  let moneyCache: { key: string; payload: CachedPayload } | null = null
  let owedCache: { key: string; payload: CachedPayload } | null = null
  let cardsCache: { key: string; payload: CachedPayload } | null = null
  let badgesCache: { key: string; payload: CachedPayload } | null = null
  let spendingCatalogCache: {
    rev: string
    full?: CachedPayload
    spending?: CachedPayload
  } | null = null
  let spendingCacheRev = ""
  const spendingCache = new Map<string, CachedPayload>()
  let serviceSummaryRev = ""
  const serviceSummaryCache = new Map<string, CachedPayload>()

  // Bank lines and ledger payments are matched both ways: when a payment or
  // card-account binding changes after statements were imported, re-match.
  // A failure here is logged, never reported as a failed write.
  const relinkPayments = (days: (string | null | undefined)[]) => {
    const affected = [
      ...new Set(
        days.filter((d): d is string => typeof d === "string" && d.length > 0)
      ),
    ]
    try {
      spending.relinkPayments(affected.length ? affected : undefined)
    } catch (error) {
      logger.error({ error: String(error) }, "relinking payments failed")
    }
  }

  /**
   * Background site-icon fetch for interactive user sessions only: automation
   * tokens/MCP never trigger outbound fetches, and human sessions share the
   * `iconFetches` rate limit.
   */
  const maybeAutoIcon = (
    c: Context<LedgerEnv>,
    service: { id: string; icon: string | null; website: string | null }
  ) => {
    if (
      service.icon !== null ||
      !service.website ||
      !env.fetchIcons ||
      env.demo ||
      c.env.tokenScopes !== undefined
    )
      return
    if (iconFetches.hit(c.env.userId) !== null) return
    void autoIcon(store, service.id, service.website)
  }

  // Hono and Zod await between the validate hook and the handler it guards,
  // so a reset can still commit after the hook's recheck. Every write
  // registration goes through here, and the handler checks once more as it
  // starts: one place, so no route can forget it.
  for (const method of ["post", "patch", "put", "delete"] as const) {
    const register = api[method].bind(api) as (
      path: string,
      ...handlers: Handler<LedgerEnv>[]
    ) => Hono<LedgerEnv>
    Object.defineProperty(api, method, {
      value: (path: string, ...handlers: Handler<LedgerEnv>[]) => {
        const handler = handlers.pop()
        if (!handler) return register(path)
        return register(path, ...handlers, ((
          c: Context<LedgerEnv>,
          next: () => Promise<void>
        ) => {
          c.env.recheck()
          return handler(c, next)
        }) as Handler<LedgerEnv>)
      },
    })
  }

  api.get("/catalog", async (c) => {
    const rev = apiRevisions()
    const key = rev ? `${rev.catalog}|${rev.dataVersion}` : null
    if (key) {
      const etag = strongEtag(`${connEpoch}|catalog|${key}`)
      const hit304 = notModifiedIfMatch(c, etag)
      if (hit304) return hit304
      if (catalogCache?.key === key)
        return cachedJsonResponse(c, catalogCache.payload)
    }
    let services = store.listServices()
    if (!brandIconsReady && services.some((s) => s.icon?.startsWith("si:"))) {
      await ensureBrandIcons()
      services = store.listServices()
    }
    const json = JSON.stringify({
      services,
      plans: store.listPlans(),
      accounts: store.listAccounts(),
      methods: store.listMethods(),
      parties: store.listParties(),
      budgets: store.listBudgets(),
      settings: store.getSettings(),
    })
    const etag = key
      ? strongEtag(`${connEpoch}|catalog|${key}`)
      : strongEtag(json)
    const payload: CachedPayload = { etag, json }
    if (key && !ws.sqlite.inTransaction) catalogCache = { key, payload }
    return cachedJsonResponse(c, payload)
  })

  // What each card spent, in the currency it was charged in.
  api.get("/money/cards", (c) => {
    const key = `${reads.etag()}|${spending.cardRevision()}`
    const etag = strongEtag(`${connEpoch}|cards|${key}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    if (cardsCache?.key === key)
      return cachedJsonResponse(c, cardsCache.payload)
    const view = reads.view()
    const reporting = view.reportingCurrency
    const { lines, explained } = spending.cardFacts()
    const cards = cardTotals({
      methods: store.listMethods(),
      payments: view.rows,
      lines,
      explained,
      month: view.asOf.slice(0, 7),
      convert: (amount, currency, day) =>
        fx.table.convert(amount, currency, reporting, day)?.amountMinor ?? null,
    })
    const unassigned = unassignedTotal({
      payments: view.rows,
      explained,
      month: view.asOf.slice(0, 7),
      convert: (amount, currency, day) =>
        fx.table.convert(amount, currency, reporting, day)?.amountMinor ?? null,
    })
    const payload: CachedPayload = {
      etag,
      json: JSON.stringify({
        reportingCurrency: reporting,
        asOf: view.asOf,
        cards,
        unassigned,
      }),
    }
    if (!ws.sqlite.inTransaction) cardsCache = { key, payload }
    return cachedJsonResponse(c, payload)
  })

  // Lightweight per-party outstanding summary for Overview and Spending
  // (avoids downloading full historical claims, paybacks, and split lines).
  api.get("/money/owed", (c) => {
    const rev = apiRevisions()
    const key = rev
      ? `${rev.money}|${spending.spendingRevision()}|${fx.version}`
      : null
    if (key) {
      const etag = strongEtag(`${connEpoch}|money-owed|${key}`)
      const hit304 = notModifiedIfMatch(c, etag)
      if (hit304) return hit304
      if (owedCache?.key === key)
        return cachedJsonResponse(c, owedCache.payload)
    }
    const settings = store.getSettings()
    const partyList = store.listParties()
    const partyById = new Map(partyList.map((p) => [p.id, p]))
    const requestedByParty = new Map<string, Record<string, number>>()
    const unrequestedByParty = new Map<string, Record<string, number>>()
    const addAmt = (
      map: Map<string, Record<string, number>>,
      partyId: string,
      currency: string,
      minor: number
    ) => {
      if (minor === 0) return
      let bucket = map.get(partyId)
      if (!bucket) map.set(partyId, (bucket = {}))
      bucket[currency] = (bucket[currency] ?? 0) + minor
    }
    for (const row of claimOutstandingStmt.all() as {
      partyId: string
      currency: string
      outstanding: number
    }[]) {
      if (row.outstanding > 0)
        addAmt(requestedByParty, row.partyId, row.currency, row.outstanding)
    }
    for (const p of store.listUnrequestedPayments()) {
      const partyId = p.reimburseById!
      const currency =
        partyById.get(partyId)?.currency ?? settings.reportingCurrency
      const converted =
        fx.table.convert(p.amountMinor, p.currency, currency, p.paidOn)
          ?.amountMinor ?? null
      if (converted !== null)
        addAmt(
          unrequestedByParty,
          partyId,
          currency,
          p.kind === "refund" ? -converted : converted
        )
    }
    for (const line of store.reimbursableSplits()) {
      const currency =
        partyById.get(line.partyId)?.currency ?? settings.reportingCurrency
      const converted =
        fx.table.convert(
          line.owedMinor,
          line.currency,
          currency,
          line.occurredOn
        )?.amountMinor ?? null
      if (converted !== null)
        addAmt(unrequestedByParty, line.partyId, currency, converted)
    }
    const clean = (rec: Record<string, number> | undefined) => {
      const out: Record<string, number> = {}
      if (!rec) return out
      for (const [cur, val] of Object.entries(rec))
        if (val !== 0) out[cur] = val
      return out
    }
    const parties = partyList
      .map((p) => ({
        id: p.id,
        name: p.name,
        currency: p.currency ?? settings.reportingCurrency,
        requested: clean(requestedByParty.get(p.id)),
        unrequested: clean(unrequestedByParty.get(p.id)),
      }))
      .filter(
        (p) =>
          Object.keys(p.requested).length > 0 ||
          Object.keys(p.unrequested).length > 0
      )
    const json = JSON.stringify({ parties })
    const etag = key
      ? strongEtag(`${connEpoch}|money-owed|${key}`)
      : strongEtag(json)
    const payload: CachedPayload = { etag, json }
    if (key && !ws.sqlite.inTransaction) owedCache = { key, payload }
    return cachedJsonResponse(c, payload)
  })

  // Money: payment methods, payers, requests and what is still to request.
  api.get("/money", (c) => {
    const rev = apiRevisions()
    const key = rev
      ? `${rev.money}|${spending.spendingRevision()}|${fx.version}`
      : null
    if (key) {
      const etag = strongEtag(`${connEpoch}|money|${key}`)
      const hit304 = notModifiedIfMatch(c, etag)
      if (hit304) return hit304
      if (moneyCache?.key === key)
        return cachedJsonResponse(c, moneyCache.payload)
    }
    const settings = store.getSettings()
    const partyList = store.listParties()
    const partyById = new Map(partyList.map((p) => [p.id, p]))
    const toRequest = store.listUnrequestedPayments().map((p) => {
      const currency =
        partyById.get(p.reimburseById!)?.currency ?? settings.reportingCurrency
      // Historical rate only: a later quote must never stand in for the charge day.
      const converted =
        fx.table.convert(p.amountMinor, p.currency, currency, p.paidOn)
          ?.amountMinor ?? null
      return {
        paymentId: p.id as string | null,
        splitId: null as string | null,
        partyId: p.reimburseById!,
        currency,
        amountMinor:
          converted === null
            ? null
            : p.kind === "refund"
              ? -converted
              : converted,
      }
    })
    // Statement lines someone promised to pay back.
    for (const line of store.reimbursableSplits()) {
      const currency =
        partyById.get(line.partyId)?.currency ?? settings.reportingCurrency
      toRequest.push({
        paymentId: null,
        splitId: line.splitId,
        partyId: line.partyId,
        currency,
        amountMinor:
          fx.table.convert(
            line.owedMinor,
            line.currency,
            currency,
            line.occurredOn
          )?.amountMinor ?? null,
      })
    }
    const claimList = store.listClaims()
    // How to show statement lines that are requested or waiting to be.
    const splitIds = [
      ...toRequest.map((r) => r.splitId),
      ...claimList.flatMap((c) => c.lines.map((l) => l.splitId)),
    ].filter(Boolean) as string[]
    const statementLines = Object.fromEntries(
      spending
        .describeSplits(splitIds, { includePublicTitle: false })
        .map((d) => [d.splitId, d])
    )
    // ...and payments directly from SQLite by id, without building the whole ledger view.
    const paymentIds = [
      ...toRequest.map((r) => r.paymentId),
      ...claimList.flatMap((c) => c.lines.map((l) => l.paymentId)),
    ].filter(Boolean) as string[]
    const paymentLines = store.paymentSummaryByIds([...new Set(paymentIds)])
    const json = JSON.stringify({
      methods: store.listMethods(),
      parties: partyList,
      claims: claimList,
      paybacks: store.listPaybacks(),
      toRequest,
      statementLines,
      paymentLines,
    })
    const etag = key
      ? strongEtag(`${connEpoch}|money|${key}`)
      : strongEtag(json)
    const payload: CachedPayload = { etag, json }
    if (key && !ws.sqlite.inTransaction) moneyCache = { key, payload }
    return cachedJsonResponse(c, payload)
  })
  // A card's currency needs rates for its totals and for the price hint.
  const syncCardRates = (currency: string | null | undefined) => {
    if (currency && env.fxSync && !env.demo)
      void fx.sync(store.getSettings().reportingCurrency)
  }
  api.post("/methods", validate("json", methodInput), (c) => {
    const created = store.transaction(() => {
      const made = store.createMethod(c.req.valid("json"))
      spending.linkCard(made.id)
      return made
    })
    const method = store.listMethods().find((m) => m.id === created.id)!
    syncCardRates(method.currency)
    return c.json(method, 201)
  })
  api.patch(
    "/methods/:id",
    validate("param", idParam),
    validate("json", methodPatch),
    (c) => {
      const patch = c.req.valid("json")
      const id = c.req.valid("param").id
      const prevAccountId =
        store.listMethods().find((m) => m.id === id)?.accountId ?? null
      store.transaction(() => {
        store.updateMethod(id, patch)
        spending.linkCard(id)
      })
      const method = store.listMethods().find((m) => m.id === id)!
      if (method.accountId !== prevAccountId) relinkPayments([])
      syncCardRates(method.currency)
      return c.json(method)
    }
  )
  api.delete("/methods/:id", validate("param", idParam), (c) => {
    store.deleteMethod(c.req.valid("param").id)
    relinkPayments([])
    return c.body(null, 204)
  })
  api.post("/parties", validate("json", partyInput), (c) => {
    const party = store.createParty(c.req.valid("json"))
    // A payer currency needs rates for requests.
    if (env.fxSync && !env.demo)
      void fx.sync(store.getSettings().reportingCurrency)
    return c.json(party, 201)
  })
  api.patch(
    "/parties/:id",
    validate("param", idParam),
    validate("json", partyPatch),
    (c) =>
      c.json(store.updateParty(c.req.valid("param").id, c.req.valid("json")))
  )
  api.delete("/parties/:id", validate("param", idParam), (c) => {
    store.deleteParty(c.req.valid("param").id)
    return c.body(null, 204)
  })
  api.post("/claims", validate("json", claimInput), (c) =>
    c.json(
      store.createClaim(
        c.req.valid("json"),
        (amount, from, to, day) =>
          fx.table.convert(amount, from, to, day)?.amountMinor ?? null
      ),
      201
    )
  )
  // The request as its payer sees it (shared/claim-document.ts): for the
  // owner's message and preview.
  const ownedDocument = (
    c: Context<LedgerEnv>,
    id: string,
    options?: ClaimDocumentOptions
  ) => {
    const claim = store.getClaim(id)
    if (!claim) throw new NotFoundError("Request not found")
    return loadClaimDocument(ws, claim, c.env.workspaceName(), options)
  }
  api.get("/claims/:id/document", validate("param", idParam), async (c) =>
    c.json(await ownedDocument(c, c.req.valid("param").id))
  )
  api.get(
    "/claims/:id/pdf",
    validate("param", idParam),
    validate(
      "query",
      z.object({ lang: locale.optional(), w: z.string().optional() })
    ),
    async (c) => {
      const doc = await ownedDocument(c, c.req.valid("param").id, {
        forPdf: true,
      })
      const lang =
        (c.req.valid("query").lang as Locale | undefined) ?? doc.locale ?? "en"
      const pdf = await renderClaimPdf(
        doc,
        lang,
        today(store.getSettings().timeZone)
      )
      return pdfResponse(c, pdf, documentFileName(doc, lang))
    }
  )
  api.get("/claims/:id/shares", validate("param", idParam), (c) =>
    c.json(shares.list(c.req.valid("param").id))
  )
  // The request's live link, made on first use; the answer holds its token.
  api.post(
    "/claims/:id/shares",
    validate("param", idParam),
    validate("json", z.object({ days: z.unknown().optional() })),
    async (c) => {
      // Links had a number of days before; one asked for that way would
      // work longer than its maker was told, so it is refused, not made.
      if (c.req.valid("json").days !== undefined)
        throw new HTTPException(400, {
          message:
            "Links no longer take a number of days: a link works while its request is open. Reload the app.",
        })
      return c.json(
        // A secret link outlives the session that made it: the same rule as
        // a token.
        await c.env.guarded(() => shares.ensure(c.req.valid("param").id)),
        201
      )
    }
  )
  // Who opened a link, from where: for the people who send requests, not
  // for viewers of the workspace.
  api.get("/claims/:id/activity", validate("param", idParam), (c) => {
    if (c.env.role === "viewer")
      throw new HTTPException(403, {
        message: "Only editors see link activity",
      })
    return c.json(shares.activity(c.req.valid("param").id))
  })
  // The address of a link that already exists; never makes one.
  api.post("/shares/:id/token", validate("param", idParam), (c) =>
    c.json({ token: shares.token(c.req.valid("param").id) })
  )
  api.delete("/shares/:id", validate("param", idParam), (c) => {
    shares.revoke(c.req.valid("param").id)
    return c.body(null, 204)
  })
  api.delete("/claims/:id", validate("param", idParam), (c) => {
    store.deleteClaim(c.req.valid("param").id)
    return c.body(null, 204)
  })
  const convertOnDay = (
    amount: number,
    from: string,
    to: string,
    day: string
  ) => fx.table.convert(amount, from, to, day)?.amountMinor ?? null
  api.post(
    "/parties/:id/paybacks/preview",
    validate("param", idParam),
    validate("json", paybackPreviewInput),
    (c) =>
      c.json(
        store.planPayback(
          c.req.valid("param").id,
          c.req.valid("json"),
          convertOnDay,
          store.getSettings().reportingCurrency
        )
      )
  )
  api.post(
    "/parties/:id/paybacks",
    validate("param", idParam),
    validate("json", paybackInput),
    (c) =>
      c.json(
        store.recordPayback(
          c.req.valid("param").id,
          c.req.valid("json"),
          convertOnDay,
          store.getSettings().reportingCurrency
        ),
        201
      )
  )
  api.delete("/paybacks/:id", validate("param", idParam), (c) =>
    c.json(store.deletePayback(c.req.valid("param").id))
  )
  api.post("/settlements", validate("json", settlementInput), (c) =>
    c.json(store.addSettlement(c.req.valid("json")), 201)
  )
  api.delete("/settlements/:id", validate("param", idParam), (c) => {
    store.deleteSettlement(c.req.valid("param").id)
    return c.body(null, 204)
  })

  api.get("/ledger", (c) => c.json(reads.view()))
  // What the app loads instead of the whole ledger: a summary (optionally
  // slimmed via `?slim=1`), pages of payments, and records by id.
  api.get("/ledger/summary", (c) => {
    const scope = c.req.query("scope")
    const slim = c.req.query("slim") === "1"
    const variant = scope === "overview" ? "overview" : slim ? "slim" : "full"
    const etag = strongEtag(`${connEpoch}|summary|${variant}|${reads.etag()}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    const compressed =
      variant === "overview"
        ? reads.summaryOverviewCompressed()
        : variant === "slim"
          ? reads.summarySlimCompressed()
          : reads.summaryCompressed()
    // Forward lazy getters so only the requested Content-Encoding is compressed.
    return cachedJsonResponse(c, {
      json: compressed.json,
      etag,
      get br() {
        return compressed.br
      },
      get gzip() {
        return compressed.gzip
      },
    })
  })
  // Full account summaries (all segments & changes) and hints for one service.
  api.get("/services/:id/summary", validate("param", idParam), (c) => {
    const id = c.req.valid("param").id
    const rev = reads.etag()
    const etag = strongEtag(`${connEpoch}|svc-summary|${id}|${rev}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    if (serviceSummaryRev !== rev) {
      serviceSummaryCache.clear()
      serviceSummaryRev = rev
    }
    let payload = serviceSummaryCache.get(id)
    if (payload) {
      serviceSummaryCache.delete(id)
      serviceSummaryCache.set(id, payload)
    } else {
      payload = { etag, json: JSON.stringify(reads.serviceSummary(id)) }
      if (serviceSummaryCache.size >= 16)
        serviceSummaryCache.delete(serviceSummaryCache.keys().next().value!)
      serviceSummaryCache.set(id, payload)
    }
    return cachedJsonResponse(c, payload)
  })
  // Payment-form defaults for a single account, computed lazily on demand.
  api.get("/accounts/:id/hints", validate("param", idParam), (c) => {
    const id = c.req.valid("param").id
    const etag = strongEtag(`${connEpoch}|acc-hints|${id}|${reads.etag()}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    return cachedJsonResponse(c, {
      etag,
      json: JSON.stringify(reads.accountHints(id)),
    })
  })
  api.get("/payments", validate("query", paymentsQuery), (c) => {
    const { cursor, limit, ...filter } = c.req.valid("query")
    // Tokens also get names and decimals (agents read ids and minor
    // units otherwise); the app has its catalog and skips the extra bytes.
    return c.json(
      c.env.tokenScopes !== undefined
        ? reads.pageWithContext(filter, cursor ?? null, limit)
        : reads.page(filter, cursor ?? null, limit)
    )
  })
  // Subscriptions as agents read them: names, status, next charge and
  // exact decimals in one call (the app reads /ledger/summary instead).
  api.get("/subscriptions", validate("query", subscriptionsQuery), (c) =>
    c.json(reads.subscriptions(c.req.valid("query").include))
  )
  // `?id=a&id=b`: one parameter per id, as ids may hold any character.
  api.get("/payments/lookup", (c) => {
    const parsed = paymentsLookupQuery.safeParse({
      id: c.req.queries("id") ?? [],
    })
    if (!parsed.success)
      return c.json(
        {
          error: "Invalid input",
          issues: z.treeifyError(parsed.error as unknown as ZodError),
        },
        400
      )
    return c.json(reads.byIds([...new Set(parsed.data.id)]))
  })
  // The id as a parameter: an imported id may be "." or hold a slash.
  api.get("/payments/duplicates", (c) =>
    c.json(reads.duplicates(c.req.query("id") ?? ""))
  )

  // Everyday spending
  /** Historical conversion: the rate of the day, never a later one. */
  const historical: Convert = (amount, from, to, day) =>
    fx.table.convert(amount, from, to, day)?.amountMinor ?? null
  const fileBytes = (data: string) => {
    const bytes = Buffer.from(data, "base64")
    if (bytes.length === 0 || bytes.length > MAX_STATEMENT_BYTES)
      throw new HTTPException(413, { message: "The file is too large" })
    return new Uint8Array(bytes)
  }
  const statementErrors = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn()
    } catch (error) {
      // Busy is no fault of the file: try again (503), like PDFs to make.
      if (error instanceof StatementBusyError)
        throw new HTTPException(503, { message: error.message })
      if (error instanceof StatementError)
        throw new HTTPException(422, { message: error.message })
      throw error
    }
  }
  /** Everyday money is usually in the currency of the accounts it lives in. */
  const spendingCurrency = (asked?: string) => {
    if (asked) return asked
    const settings = store.getSettings()
    return (
      settings.spendingCurrency ??
      spending.busiestCurrency() ??
      settings.reportingCurrency
    )
  }
  api.get("/spending", validate("query", spendingQuery), (c) => {
    const q = c.req.valid("query")
    const settings = store.getSettings()
    const nowDay = today(settings.timeZone)
    const month = q.month ?? nowDay.slice(0, 7)
    const currency = spendingCurrency(q.currency)
    const slim = c.req.query("slim") === "1"
    const rev = `${spending.spendingRevision()}|${fx.version}`
    const cacheKey = `${rev}|${fx.busy ? 1 : 0}|${month}|${q.range}|${currency}|${nowDay}|${slim ? 1 : 0}`
    const etag = strongEtag(`${connEpoch}|spending|${cacheKey}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    if (spendingCacheRev !== rev) {
      spendingCache.clear()
      spendingCacheRev = rev
    }
    let payload = spendingCache.get(cacheKey)
    if (payload) {
      spendingCache.delete(cacheKey)
      spendingCache.set(cacheKey, payload)
      return cachedJsonResponse(c, payload)
    }
    const view = spending.view({
      month,
      range: q.range,
      currency,
      today: nowDay,
      convert: historical,
      ratesVersion: fx.version,
      slim,
    })
    payload = {
      etag,
      json: JSON.stringify({
        ...view,
        payments: linkedPayments(view.biggest),
        // Lines are left out while a download may still bring their rates:
        // the totals are not final yet.
        ratesLoading: view.missingRates > 0 && fx.busy,
      }),
    }
    if (!ws.sqlite.inTransaction) {
      if (spendingCache.size >= 12)
        spendingCache.delete(spendingCache.keys().next().value!)
      spendingCache.set(cacheKey, payload)
    }
    return cachedJsonResponse(c, payload)
  })
  /** The payments statement lines are linked to, so lines show their names. */
  const linkedPayments = (
    lines: { splits: { paymentId: string | null }[] }[]
  ) =>
    store.paymentRefs(
      lines.flatMap((e) =>
        e.splits.flatMap((s) => (s.paymentId ? [s.paymentId] : []))
      )
    )
  api.get("/spending/budget-items", validate("query", budgetItemsQuery), (c) =>
    c.json(
      spending.budgetPage(
        c.req.valid("query"),
        today(store.getSettings().timeZone),
        historical
      )
    )
  )
  // Statement lines of a period, a page at a time.
  api.get("/spending/operations", validate("query", operationsQuery), (c) => {
    const q = c.req.valid("query")
    const settings = store.getSettings()
    const now = today(settings.timeZone)
    const { first, end } = spending.period(
      q.month ?? now.slice(0, 7),
      q.range,
      now
    )
    const page = spending.operations({
      from: first,
      to: end,
      filter: q.filter,
      category: q.category ?? null,
      query: q.q,
      cursor: q.cursor ?? null,
      limit: q.limit,
    })
    return c.json({ ...page, payments: linkedPayments(page.items) })
  })
  api.get("/spending/catalog", (c) => {
    const scope = c.req.query("scope") === "spending" ? "spending" : "full"
    const rev = spending.catalogRevision()
    const etag = strongEtag(`${connEpoch}|spending-catalog|${scope}|${rev}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    if (spendingCatalogCache?.rev !== rev) spendingCatalogCache = { rev }
    let payload = spendingCatalogCache[scope]
    if (!payload) {
      const body =
        scope === "spending"
          ? {
              accounts: spending.listAccounts(),
              categories: spending.listCategories(),
            }
          : {
              accounts: spending.listAccounts(),
              categories: spending.listCategories(),
              rules: spending.listRules(),
              imports: spending.listImports(),
            }
      payload = { etag, json: JSON.stringify(body) }
      if (!ws.sqlite.inTransaction) spendingCatalogCache[scope] = payload
    }
    return cachedJsonResponse(c, payload)
  })
  // Small counters for the navigation, cheap enough to load on every page.
  api.get("/badges", (c) => {
    const month = today(store.getSettings().timeZone).slice(0, 7)
    const key = `${spending.spendingRevision()}|${month}`
    const etag = strongEtag(`${connEpoch}|badges|${key}`)
    const hit304 = notModifiedIfMatch(c, etag)
    if (hit304) return hit304
    if (badgesCache?.key === key)
      return cachedJsonResponse(c, badgesCache.payload)
    const payments = store.countUnrequestedPayments()
    const payload: CachedPayload = {
      etag,
      json: JSON.stringify({
        unclassifiedThisMonth: spending.unclassifiedBetween(
          `${month}-01`,
          `${monthKey(addMonths(`${month}-01`, 1))}-01`
        ),
        toRequest: payments + store.countReimbursableSplits(),
        toReview: spending.reviewCount(),
      }),
    }
    if (!ws.sqlite.inTransaction) badgesCache = { key, payload }
    return cachedJsonResponse(c, payload)
  })
  // Accounts as automations need them: no numbers, balances or history.
  api.get("/spending/accounts", (c) =>
    c.json(
      spending
        .listAccounts()
        .filter((a) => !a.archivedAt)
        .map((a) => ({
          id: a.id,
          name: a.name,
          currency: a.currency,
          kind: a.kind,
        }))
    )
  )
  api.post("/spending/accounts", validate("json", moneyAccountInput), (c) =>
    c.json(spending.createAccount(c.req.valid("json")), 201)
  )
  api.patch(
    "/spending/accounts/:id",
    validate("param", idParam),
    validate("json", moneyAccountPatch),
    (c) =>
      c.json(
        spending.updateAccount(c.req.valid("param").id, c.req.valid("json"))
      )
  )
  api.delete("/spending/accounts/:id", validate("param", idParam), (c) => {
    spending.deleteAccount(c.req.valid("param").id)
    return c.body(null, 204)
  })
  api.post("/spending/categories", validate("json", categoryInput), (c) =>
    c.json(spending.createCategory(c.req.valid("json")), 201)
  )
  api.post("/spending/rules", validate("json", ruleInput), (c) =>
    c.json(spending.createRule(c.req.valid("json")), 201)
  )
  api.delete("/spending/rules/:id", validate("param", idParam), (c) => {
    spending.deleteRule(c.req.valid("param").id)
    return c.body(null, 204)
  })
  api.post(
    "/spending/import/preview",
    validate("json", statementCommit),
    async (c) => {
      const body = c.req.valid("json")
      return c.json(
        await statementErrors(() =>
          spending.previewImport(fileBytes(body.data), body.assign)
        )
      )
    }
  )
  api.post("/spending/import", validate("json", statementCommit), async (c) => {
    const body = c.req.valid("json")
    const result = await statementErrors(() =>
      spending.commitImport(
        fileBytes(body.data),
        body.fileName ?? null,
        body.assign,
        c.env.recheck
      )
    )
    // Statement currencies and dates may need rates the ledger did not.
    if (env.fxSync && !env.demo)
      void fx.sync(store.getSettings().reportingCurrency)
    return c.json(result, 201)
  })
  // Raw file upload for automations: the body is the statement itself.
  api.post("/spending/upload", validate("query", uploadQuery), async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.length === 0 || bytes.length > MAX_STATEMENT_BYTES)
      throw new HTTPException(413, {
        message: "The file is empty or too large",
      })
    const result = await statementErrors(() =>
      spending.commitImport(
        bytes,
        c.req.valid("query").name ?? null,
        {},
        c.env.recheck
      )
    )
    if (env.fxSync && !env.demo)
      void fx.sync(store.getSettings().reportingCurrency)
    return c.json(
      {
        added: result.batches.reduce((sum, b) => sum + b.rowsNew, 0),
        transfersPaired: result.transfersPaired,
        paymentsMatched: result.paymentsMatched,
      },
      201
    )
  })
  api.get("/tokens", (c) => c.json(tokens.list(c.env.tokenGeneration)))
  api.post("/tokens", validate("json", tokenInput), async (c) => {
    const body = c.req.valid("json")
    const expiresAt =
      body.expiresInDays === null
        ? null
        : new Date(Date.now() + body.expiresInDays * 86_400_000).toISOString()
    // A token outlives the session that made it: refuse to mint one once a
    // reset or sign-out has ended that session, with the check and the
    // write in one transaction. The generation is read there too, so a
    // reset that commits later still reaches this token.
    const created = await c.env.guarded(() =>
      tokens.create(body.name, c.env.userId, {
        scopes: body.scopes,
        expiresAt,
        generation: c.env.tokenGeneration(c.env.userId),
      })
    )
    return c.json(created, 201)
  })
  /**
   * Anyone who may edit here can switch a token off or delete it. Every
   * other change (its name, more access, back on, a new secret) is for its
   * maker alone, since the token acts as them, and runs like minting:
   * checked and written in one transaction.
   */
  const ownToken = (c: { env: LedgerBindings }, id: string) => {
    const token = tokens.find(id, c.env.tokenGeneration)
    if (token.createdBy !== c.env.userId)
      throw new HTTPException(403, {
        message: "Only the person who made this token can change it",
      })
    return token
  }
  api.patch(
    "/tokens/:id",
    validate("param", idParam),
    validate("json", tokenPatch),
    async (c) => {
      const { id } = c.req.valid("param")
      const patch = c.req.valid("json")
      // Switching it off is the one change anyone here may make.
      if (
        patch.disabled === true &&
        patch.name === undefined &&
        patch.scopes === undefined
      ) {
        return c.json(tokens.update(id, patch, c.env.tokenGeneration))
      }
      ownToken(c, id)
      return c.json(
        await c.env.guarded(() => {
          ownToken(c, id)
          return tokens.update(id, patch, c.env.tokenGeneration)
        })
      )
    }
  )
  api.post(
    "/tokens/:id/regenerate",
    validate("param", idParam),
    validate("json", tokenRegenerate),
    async (c) => {
      const { id } = c.req.valid("param")
      const { expiresInDays } = c.req.valid("json")
      ownToken(c, id)
      const expiresAt =
        expiresInDays === null
          ? null
          : new Date(Date.now() + expiresInDays * 86_400_000).toISOString()
      const made = await c.env.guarded(() => {
        ownToken(c, id)
        return tokens.regenerate(id, {
          expiresAt,
          generation: c.env.tokenGeneration(c.env.userId),
        })
      })
      return c.json(made)
    }
  )
  api.delete("/tokens/:id", validate("param", idParam), (c) => {
    tokens.revoke(c.req.valid("param").id)
    return c.body(null, 204)
  })
  // Payment links matching made by a guess, for the owner to decide.
  api.get(
    "/spending/review",
    validate(
      "query",
      z.object({ limit: z.coerce.number().int().min(1).max(500).optional() })
    ),
    (c) => c.json(spending.reviewQueue(c.req.valid("query").limit))
  )
  api.post(
    "/spending/review/:id",
    validate("param", idParam),
    validate("json", reviewDecision),
    (c) => {
      spending.resolveMatch(c.req.valid("param").id, c.req.valid("json"))
      return c.body(null, 204)
    }
  )
  api.get("/spending/imports/:id/impact", validate("param", idParam), (c) =>
    c.json(spending.importImpact(c.req.valid("param").id))
  )
  api.delete(
    "/spending/imports/:id",
    validate("param", idParam),
    validate(
      "query",
      z.object({ keepEdited: z.enum(["true", "false"]).default("true") })
    ),
    (c) =>
      c.json(
        spending.undoImport(c.req.valid("param").id, {
          keepEdited: c.req.valid("query").keepEdited === "true",
        })
      )
  )
  api.post("/spending/entries", validate("json", manualEntryInput), (c) =>
    c.json(spending.addEntry(c.req.valid("json")), 201)
  )
  api.delete("/spending/entries/:id", validate("param", idParam), (c) => {
    spending.deleteEntry(c.req.valid("param").id)
    return c.body(null, 204)
  })
  api.post(
    "/spending/entries/classify",
    validate("json", bulkClassifyInput),
    (c) => c.json(spending.classifyMany(c.req.valid("json")))
  )
  api.put(
    "/spending/entries/:id/budget",
    validate("param", idParam),
    validate("json", budgetAssignment),
    (c) =>
      c.json(
        spending.setEntryBudget(c.req.valid("param").id, c.req.valid("json"))
      )
  )

  // Budgets: a rule and dated amounts. Month usage comes with /spending.
  // A budget currency may need rates the ledger did not (not in the demo,
  // which fetches nothing on request).
  const budgetRates = () => {
    if (env.fxSync && !env.demo)
      void fx.sync(store.getSettings().reportingCurrency)
  }
  api.post("/budgets", validate("json", budgetInput), (c) => {
    const budget = store.createBudget(c.req.valid("json"))
    budgetRates()
    return c.json(budget, 201)
  })
  api.patch(
    "/budgets/:id",
    validate("param", idParam),
    validate("json", budgetPatch),
    (c) => {
      const budget = store.updateBudget(
        c.req.valid("param").id,
        c.req.valid("json")
      )
      budgetRates()
      return c.json(budget)
    }
  )
  api.put(
    "/budgets/:id/amount",
    validate("param", idParam),
    validate("json", budgetAmountInput),
    (c) => {
      const budget = store.setBudgetAmount(
        c.req.valid("param").id,
        c.req.valid("json")
      )
      budgetRates()
      return c.json(budget)
    }
  )
  // A month's amount, start and end, checked together.
  api.put(
    "/budgets/:id/month",
    validate("param", idParam),
    validate("json", budgetMonthInput),
    (c) => {
      const budget = store.setBudgetMonth(
        c.req.valid("param").id,
        c.req.valid("json")
      )
      budgetRates()
      return c.json(budget)
    }
  )
  // One month's period ending before the next one starts.
  api.put(
    "/budgets/:id/end",
    validate("param", idParam),
    validate("json", budgetEndInput),
    (c) =>
      c.json(store.setBudgetEnd(c.req.valid("param").id, c.req.valid("json")))
  )
  api.delete("/budgets/:id", validate("param", idParam), (c) => {
    store.deleteBudget(c.req.valid("param").id)
    return c.body(null, 204)
  })

  api.patch(
    "/spending/entries/:id",
    validate("param", idParam),
    validate("json", entryClassifyInput),
    (c) =>
      c.json(
        spending.classifyEntry(c.req.valid("param").id, c.req.valid("json"))
      )
  )

  // Services
  api.post("/services", validate("json", serviceInput), async (c) => {
    await loadBrandIcons()
    // Ordinary data, but the service row and its audit entry must not come
    // apart: a retry after a busy ledger would find the service there and
    // report a conflict. One ledger step writes both or neither.
    const service = await c.env.guarded(() =>
      store.createService(c.req.valid("json"))
    )
    maybeAutoIcon(c, service)
    return c.json(service, 201)
  })
  api.patch(
    "/services/:id",
    validate("param", idParam),
    validate("json", servicePatch),
    async (c) => {
      await loadBrandIcons()
      c.env.recheck()
      return c.json(
        store.updateService(c.req.valid("param").id, c.req.valid("json"))
      )
    }
  )
  api.delete("/services/:id", validate("param", idParam), (c) => {
    store.deleteService(c.req.valid("param").id)
    return c.body(null, 204)
  })

  // Service icons (includes SVG `path` so IconPicker renders inline without 48 requests).
  api.get(
    "/icons",
    validate("query", z.object({ q: z.string().max(60).default("") })),
    async (c) => {
      await ensureBrandIcons()
      return c.json(
        searchBrandIcons(c.req.valid("query").q).map((i) => ({
          slug: i.slug,
          title: i.title,
          hex: i.hex,
          path: i.path,
        }))
      )
    }
  )
  // Popular-service templates with their brand colors resolved.
  api.get("/templates", async (c) => {
    await loadBrandIcons()
    c.header("cache-control", "private, max-age=3600")
    return c.json(
      CATALOG.map((e) => ({
        ...e,
        hex: e.icon ? `#${brandIcon(e.icon)?.hex ?? "5C6B63"}` : null,
      }))
    )
  })

  // Preview of a website's icon before the service exists (nothing stored).
  api.post(
    "/icons/fetch",
    validate("json", z.object({ url: z.string().min(3).max(300) })),
    async (c) => {
      if (!env.fetchIcons)
        throw new HTTPException(409, {
          message: "Icon fetching is turned off on this server",
        })
      const wait = iconFetches.hit(c.env.userId)
      if (wait !== null)
        throw tooMany(c, wait, "Too many icon fetches, wait a minute")
      const url = c.req.valid("json").url
      try {
        const icon = await fetchSiteIcon(url)
        if (!validIconDimensions(icon.data, icon.mime))
          throw new Error("The icon image dimensions are invalid or too large")
        return c.json({
          mime: icon.mime,
          data: icon.data.toString("base64"),
          source: icon.source,
        })
      } catch (error) {
        throw iconFetchFailed(url, error)
      }
    }
  )
  api.get("/services/:id/icon", validate("param", idParam), (c) => {
    const icon = store.getCustomIcon(c.req.valid("param").id)
    if (!icon) return c.json({ error: "No custom icon" }, 404)
    const etag = `"${createHash("sha256").update(icon.data).digest("base64url").slice(0, 22)}"`
    // Revalidate on every load so a signed-out or switched browser cannot
    // read another workspace's custom icon from the HTTP cache.
    c.header("cache-control", "private, no-cache")
    c.header("etag", etag)
    const ifNoneMatch = c.req.header("if-none-match")
    if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, etag))
      return c.body(null, 304)
    c.header("content-type", icon.mime)
    // Uploaded SVG is untrusted: never let it run or load anything.
    c.header(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    )
    return c.body(new Uint8Array(icon.data))
  })
  api.post(
    "/services/:id/icon",
    validate("param", idParam),
    validate(
      "json",
      z.object({
        data: z.base64().max(Math.ceil((MAX_ICON_BYTES * 4) / 3) + 4),
      })
    ),
    (c) => {
      const data = Buffer.from(c.req.valid("json").data, "base64")
      const mime = sniffImage(data)
      if (!mime)
        throw new HTTPException(415, {
          message: "Use a PNG, JPEG, WebP, GIF, ICO or SVG image",
        })
      if (data.length > MAX_ICON_BYTES)
        throw new HTTPException(413, {
          message: "The image is larger than 300 KB",
        })
      if (!validIconDimensions(data, mime))
        throw new HTTPException(413, {
          message: "The image dimensions are invalid or too large",
        })
      return c.json(
        store.setCustomIcon(c.req.valid("param").id, {
          mime,
          data,
          source: "upload",
        })
      )
    }
  )
  api.post(
    "/services/:id/icon/fetch",
    validate("param", idParam),
    validate("json", z.object({ url: z.string().max(300).optional() })),
    async (c) => {
      if (!env.fetchIcons)
        throw new HTTPException(409, {
          message: "Icon fetching is turned off on this server",
        })
      const wait = iconFetches.hit(c.env.userId)
      if (wait !== null)
        throw tooMany(c, wait, "Too many icon fetches, wait a minute")
      const id = c.req.valid("param").id
      const service = store.listServices().find((s) => s.id === id)
      if (!service) throw new NotFoundError("Service not found")
      const target = c.req.valid("json").url || service.website
      if (!target)
        throw new HTTPException(400, {
          message: "Set the service website first",
        })
      let icon: Awaited<ReturnType<typeof fetchSiteIcon>>
      try {
        icon = await fetchSiteIcon(target)
        if (!validIconDimensions(icon.data, icon.mime))
          throw new Error("The icon image dimensions are invalid or too large")
      } catch (error) {
        throw iconFetchFailed(target, error)
      }
      // The download stays outside the transaction: only the check and the
      // store are serialized. The store is a ledger step of its own (icon and
      // audit entry) and the same check decides both.
      return c.json(await c.env.guarded(() => store.setCustomIcon(id, icon)))
    }
  )

  // Plans
  api.post("/plans", validate("json", planInput), (c) =>
    c.json(store.createPlan(c.req.valid("json")), 201)
  )
  api.patch(
    "/plans/:id",
    validate("param", idParam),
    validate("json", planPatch),
    (c) =>
      c.json(store.updatePlan(c.req.valid("param").id, c.req.valid("json")))
  )
  api.delete("/plans/:id", validate("param", idParam), (c) => {
    store.deletePlan(c.req.valid("param").id)
    return c.body(null, 204)
  })

  // Accounts
  api.post("/accounts", validate("json", accountInput), (c) =>
    c.json(store.createAccount(c.req.valid("json")), 201)
  )
  api.patch(
    "/accounts/:id",
    validate("param", idParam),
    validate("json", accountPatch),
    (c) =>
      c.json(store.updateAccount(c.req.valid("param").id, c.req.valid("json")))
  )
  api.delete("/accounts/:id", validate("param", idParam), (c) => {
    store.deleteAccount(c.req.valid("param").id)
    return c.body(null, 204)
  })

  // Payments
  api.post("/payments", validate("json", paymentInput), (c) => {
    const payment = store.createPayment(c.req.valid("json"))
    relinkPayments([payment.paidOn])
    return c.json(payment, 201)
  })
  api.post(
    "/payments/compose",
    validate("json", composePaymentInput),
    async (c) => {
      await loadBrandIcons()
      c.env.recheck()
      const body = c.req.valid("json")
      const before = body.id ? store.paymentDates([body.id]) : []
      const payment = store.composePayment(body)
      relinkPayments([
        ...before,
        payment.paidOn,
        ...(body.refund?.paidOn ? [body.refund.paidOn] : []),
      ])
      // A service created from a name or template without a bundled glyph
      // takes its website's icon in the background.
      const account = store
        .listAccounts()
        .find((a) => a.id === payment.accountId)
      const service = store
        .listServices()
        .find((s) => s.id === account?.serviceId)
      if (service) maybeAutoIcon(c, service)
      return c.json(payment, 201)
    }
  )
  api.patch(
    "/payments/:id",
    validate("param", idParam),
    validate("json", paymentPatch),
    (c) => {
      const id = c.req.valid("param").id
      const before = store.paymentDates([id])
      const after = store.updatePayment(id, c.req.valid("json"))
      relinkPayments([...before, after.paidOn])
      return c.json(after)
    }
  )
  api.post(
    "/payments/bulk-update",
    validate(
      "json",
      z.object({
        ids: z.array(z.string().min(1)).min(1).max(5000),
        patch: paymentPatch,
      })
    ),
    (c) => {
      const { ids, patch } = c.req.valid("json")
      const before = store.paymentDates(ids)
      const updated = store.bulkUpdatePayments(ids, patch)
      relinkPayments([...before, patch.paidOn])
      return c.json({ updated })
    }
  )
  api.post(
    "/payments/move",
    validate(
      "json",
      z.object({
        ids: z.array(z.string().min(1)).min(1).max(5000),
        accountId: z.string().min(1),
      })
    ),
    (c) => {
      const { ids, accountId } = c.req.valid("json")
      const before = store.paymentDates(ids)
      const updated = store.movePayments(ids, accountId)
      relinkPayments(before)
      return c.json({ updated })
    }
  )
  api.post(
    "/payments/bulk-delete",
    validate(
      "json",
      z.object({ ids: z.array(z.string().min(1)).min(1).max(5000) })
    ),
    (c) => {
      const ids = c.req.valid("json").ids
      const before = store.paymentDatesWithDuplicates(ids)
      const deleted = store.deletePayments(ids)
      if (deleted > 0) relinkPayments(before)
      return c.json({ deleted })
    }
  )

  // Settings
  api.patch(
    "/settings",
    validate(
      "json",
      z.object({
        reportingCurrency: currencyCode.optional(),
        timeZone: z
          .string()
          .refine(isValidTimeZone, "Unknown time zone")
          .optional(),
        spendingCurrency: currencyCode.nullable().optional(),
        displayCurrencies: displayCurrencies.optional(),
        ownNames: z
          .array(z.string().trim().min(2).max(SPENDING_TEXT_MAX.ownName))
          .max(10)
          .optional(),
      })
    ),
    async (c) => {
      const body = c.req.valid("json")
      const before = store.getSettings().displayCurrencies
      const updated = store.updateSettings(body)
      // Names decide which transfers are to yourself: re-read the statements.
      if (body.ownNames) spending.match()
      const added = (body.displayCurrencies ?? []).filter(
        (code) => !before.includes(code)
      )
      if (env.fxSync && !env.demo && added.length) {
        // A currency added to look at the totals in is looked at next: its
        // history is fetched now, and the answer waits for it a while so
        // the first totals are whole. A sync already running gets a pass
        // of its own for it.
        await Promise.race([
          fx
            .sync(updated.reportingCurrency, {
              currencies: added,
              since: today(updated.timeZone),
            })
            .catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 15_000)),
        ])
      } else if (env.fxSync && !env.demo)
        void fx.sync(updated.reportingCurrency)
      return c.json(updated)
    }
  )

  // Custom themes, one at a time so two devices cannot overwrite each other.
  const storedTheme = customThemeSchema.extend({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  })
  api.put(
    "/themes/:id",
    validate(
      "param",
      z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/) })
    ),
    validate("json", storedTheme),
    (c) => {
      const theme = c.req.valid("json")
      if (theme.id !== c.req.valid("param").id)
        throw new HTTPException(400, { message: "Theme id mismatch" })
      if (BUILTIN_THEMES.some((b) => b.id === theme.id))
        throw new HTTPException(409, {
          message: "Built-in themes cannot be replaced",
        })
      const problems = themeProblems(resolveTheme(theme).tokens)
      if (problems.length)
        throw new HTTPException(422, {
          message: `Not enough contrast: ${problems[0]}`,
        })
      return c.json(store.saveTheme(theme))
    }
  )
  api.delete(
    "/themes/:id",
    validate("param", z.object({ id: z.string().min(1).max(40) })),
    (c) => c.json(store.deleteTheme(c.req.valid("param").id))
  )

  // Exchange rates
  api.get("/fx", (c) => c.json({ lastSync: fx.lastSync }))
  // Currencies totals can be shown in: with downloads on, any a source
  // publishes; without them, those whose rates are already here.
  api.get("/fx/currencies", async (c) =>
    c.json(await fx.convertible(env.fxSync && !env.demo))
  )
  api.post("/fx/sync", async (c) => {
    if (!env.fxSync)
      throw new HTTPException(409, {
        message: "Exchange rate downloads are turned off on this server",
      })
    return c.json(await fx.sync(store.getSettings().reportingCurrency))
  })
  // What an amount comes to in another currency on a day, at the reference
  // rate: a starting point for the bank's own figure, never a substitute.
  api.get(
    "/fx/quote",
    validate(
      "query",
      z.object({
        amount: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        from: currencyCode,
        to: currencyCode,
        day: isoDate,
      })
    ),
    async (c) => {
      const { amount, from, to, day } = c.req.valid("query")
      const quote = () => fx.table.convert(amount, from, to, day)
      let found = quote()
      // No usable rate for the day (a currency the ledger has not used, a
      // day before its first rate, or a series that stopped): an editor's
      // form fetches it, answering within a few seconds either way, at most
      // once in ten minutes for the same pair and day, and only for days
      // the reference rates cover. Read-only automation tokens never trigger
      // outbound FX syncs.
      const canTriggerSync =
        c.env.tokenScopes !== undefined
          ? c.env.tokenScopes.includes("write")
          : c.env.role !== "viewer"
      const settings = store.getSettings()
      const attempt = `${from}|${to}|${day}`
      const last = quoteAttempts.get(attempt) ?? 0
      if (
        !found &&
        canTriggerSync &&
        Date.now() - last > 10 * 60_000 &&
        day >= FX_FIRST_DAY &&
        day <= today(settings.timeZone) &&
        env.fxSync &&
        !env.demo
      ) {
        quoteAttempts.set(attempt, Date.now())
        if (quoteAttempts.size > 500)
          quoteAttempts.delete(quoteAttempts.keys().next().value!)
        await Promise.race([
          fx
            .sync(settings.reportingCurrency, {
              currencies: [from, to],
              since: addDays(day, -10),
            })
            .catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 5000)),
        ])
        found = quote()
      }
      return c.json(
        found
          ? {
              amountMinor: found.amountMinor,
              rate: found.rate,
              source: found.source,
              rateDay: found.rateDay,
            }
          : { amountMinor: null, rate: null, source: null, rateDay: null }
      )
    }
  )

  // Backup & restore
  api.get("/export", (c) => {
    const doc = exportLedger(store)
    c.header(
      "content-disposition",
      `attachment; filename="dues-${doc.exportedAt.slice(0, 10)}.json"`
    )
    return c.json(doc)
  })
  api.post(
    "/import",
    validate(
      "json",
      z.object({ document: ledgerDocument, dryRun: z.boolean().default(true) })
    ),
    (c) => {
      const { document, dryRun } = c.req.valid("json")
      const report = importLedger(store, document, { dryRun })
      if (!dryRun && env.fxSync && !env.demo)
        void fx.sync(store.getSettings().reportingCurrency)
      return c.json(report)
    }
  )

  const app = new Hono<LedgerEnv>()
  app.onError(handleError)
  return app.route("/api/v1", api)
}

/** Keys whose first request is running in this process right now. */
const running = new Set<string>()

/**
 * Runs a write once per Idempotency-Key: a repeat with the same request
 * returns the stored answer, a repeat with a different request is refused.
 * Keys belong to whoever sent them (a person or a token) and last a day.
 */
async function idempotent(
  ledger: Ledger,
  actorId: string,
  key: string,
  req: { method: string; url: string },
  body: Uint8Array,
  run: () => Promise<Response> | Response,
  recheck: () => void,
  stillOpen: () => void
): Promise<Response> {
  if (!/^[\x21-\x7e]{1,120}$/.test(key))
    throw new HTTPException(400, {
      message: "Idempotency-Key must be 1-120 visible ASCII characters",
    })
  const url = new URL(req.url)
  const fingerprint = createHash("sha256")
    .update(`${req.method} ${url.pathname}${url.search}\n`)
    .update(body)
    .digest("hex")
  // The body has been read once already; a reset or sign-out from another
  // process may have landed since the check that followed it, and a stored
  // answer must not outrun the session.
  recheck()
  const db = ledger.sqlite
  // Pruning, looking the key up and reserving it are one ledger step with a
  // short wait: waiting out the five-second default here answered 500 when
  // the ledger was locked, before the write could answer a retryable 503.
  // Nothing is stored when it fails, so a retry is safe. The guard before
  // each attempt answers 404 when the workspace was archived while waiting.
  const seen = await ledgerStep(
    db,
    () => {
      // Finished requests are remembered for a day. One that never finished
      // (the server stopped mid-way) is kept for a week and never run again:
      // its write may or may not have happened.
      db.prepare(
        `delete from idempotency_keys where
         (status is not null and created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day'))
         or created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')`
      ).run()
      const row = db
        .prepare(
          "select fingerprint, status, content_type as contentType, body from idempotency_keys where actor = ? and key = ?"
        )
        .get(actorId, key) as
        | {
            fingerprint: string
            status: number | null
            contentType: string | null
            body: string | null
          }
        | undefined
      if (!row)
        db.prepare(
          "insert into idempotency_keys (actor, key, fingerprint) values (?, ?, ?)"
        ).run(actorId, key, fingerprint)
      return row
    },
    stillOpen
  )
  if (seen) {
    if (seen.fingerprint !== fingerprint)
      throw new HTTPException(422, {
        message: "This Idempotency-Key was used for a different request",
      })
    if (seen.status === null)
      throw new HTTPException(409, {
        message: running.has(`${ledger.id}:${actorId}:${key}`)
          ? "A request with this Idempotency-Key is still running: wait, then retry with the same key"
          : "The first request with this Idempotency-Key failed or did not finish: check the ledger, and use a new key only if nothing was recorded",
      })
    // Reading and pruning the key may have waited on the ledger; a reset or
    // sign-out could have committed meanwhile. The row stays for a fresh
    // session of the same person.
    recheck()
    return new Response(seen.status === 204 ? null : seen.body, {
      status: seen.status,
      headers: {
        ...(seen.contentType ? { "content-type": seen.contentType } : {}),
        "idempotent-replayed": "true",
      },
    })
  }
  const slot = `${ledger.id}:${actorId}:${key}`
  running.add(slot)
  /**
   * Drops the key after a refusal or a failure that wrote nothing. True only
   * when the row is gone: a busy ledger leaves the key reserved, and the
   * answer must say so rather than invite a retry that would meet a 409.
   */
  const forget = async () => {
    try {
      await ledgerStep(
        db,
        () =>
          db
            .prepare("delete from idempotency_keys where actor = ? and key = ?")
            .run(actorId, key),
        stillOpen
      )
      return true
    } catch (error) {
      // An archived workspace is a 404, not a key that stays reserved. A
      // busy workspace check is the lock behind this failure: the key stays
      // reserved and the refusal answers as itself, not as a generic 500.
      try {
        stillOpen()
      } catch (unchecked) {
        if (!busy(unchecked)) throw unchecked
      }
      logger.warn(
        { error: String(error) },
        "could not clear an idempotency key"
      )
      return false
    }
  }
  /** Nothing was written, but the key stays reserved: a new one is needed. */
  const stuck = () =>
    new HTTPException(409, {
      message:
        "Nothing was written; the Idempotency-Key stays reserved, so use a new key",
    })
  try {
    let response: Response
    try {
      // The last check before the write: reserving the key may have waited
      // while a reset ended the session.
      recheck()
      response = await run()
    } catch (error) {
      // A refusal or a retryable 503 threw before anything was written;
      // any other failure may follow a commit, so its key stays reserved.
      const status = error instanceof HTTPException ? error.status : 500
      if (status < 500 || status === 503) {
        const released = await forget()
        if (!released && status === 503) throw stuck()
      }
      throw error
    }
    // A refusal that ended the session (401, 403), a conflict (409), a rate
    // limit (429) or the retryable busy answer wrote nothing: drop the key so
    // the same one may be used again, and say so only once it is really gone.
    // A plain 4xx answered without throwing (400, 404, 413, 422) is stored
    // like any other answer: the request itself was wrong, not the session.
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 409 ||
      response.status === 429 ||
      response.status === 503
    ) {
      const released = await forget()
      // A plain "try again" is only honest once the key is free.
      if (!released && response.status === 503) throw stuck()
      return response
    }
    // Any other 5xx is not remembered and not dropped either: the write may
    // have committed before it failed, so the key stays unresolved and a
    // retry is told the outcome is unknown above.
    if (response.status >= 500) return response
    const text = response.status === 204 ? null : await response.text()
    // Only a 2xx handler answer is known to have committed the write.
    const applied = response.status >= 200 && response.status < 300
    try {
      await ledgerStep(
        db,
        () =>
          db
            .prepare(
              "update idempotency_keys set status = ?, content_type = ?, body = ? where actor = ? and key = ?"
            )
            .run(
              response.status,
              response.headers.get("content-type"),
              text,
              actorId,
              key
            ),
        stillOpen
      )
    } catch (error) {
      // An archived workspace answers 404, never a 500 for a write it no
      // longer holds.
      if (error instanceof HTTPException && error.status === 404) throw error
      logger.warn(
        { error: String(error) },
        "could not store an idempotent answer"
      )
      // A refusal wrote nothing: answer it as it came from the handler, and
      // drop the key if the ledger lets us so the same key may be retried.
      // Saying "applied" is only honest for a 2xx, whose key stays
      // unresolved so a retry cannot apply the write again.
      if (!applied) {
        if (response.status >= 400 && response.status < 500) await forget()
        return new Response(text, {
          status: response.status,
          headers: response.headers,
        })
      }
      throw new HTTPException(500, {
        message:
          "The write was applied but its answer could not be stored; check the ledger to confirm it, and do not repeat the write",
      })
    }
    return new Response(text, {
      status: response.status,
      headers: response.headers,
    })
  } finally {
    running.delete(slot)
  }
}
