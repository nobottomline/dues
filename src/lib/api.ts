import type { CardTotal } from "@shared/card-totals"
import type { AccountSummary, LedgerRow } from "@shared/analytics"
import type { IsoDate } from "@shared/dates"
import type { CurrencyCode } from "@shared/money"
import type {
  AccountHints,
  LedgerSummary,
  PaymentsFilter,
  PaymentsPage,
} from "@shared/ledger-reads"
import type {
  Account,
  Claim,
  Party,
  Payback,
  PaybackPlan,
  Payment,
  PaymentMethod,
  Plan,
  Service,
} from "@shared/domain"
import type { CustomTheme } from "@shared/theme"
import type { CatalogEntry } from "@shared/catalog"
import type { Budget, BudgetMonth } from "@shared/budgets"
import type {
  Category,
  Entry,
  MoneyAccount,
  Rule,
  SpendingTotals,
} from "@shared/spending"
import type {
  AccountPasskey,
  AccountSessions,
  Device,
  Place,
  Visit,
} from "@shared/devices"
import type { ClaimDocument, SharedClaim } from "@shared/claim-document"
import type { UpdateOverview } from "@shared/update"
import type { Locale } from "@shared/locales"
import type { LeadDays, NotifyLocale } from "@shared/notify"
import type {
  ChannelConfig,
  ChannelKind,
  ChannelTestResult,
  ChannelView,
  TelegramLookup,
} from "@shared/channels"
import { clientHints } from "./client-hints"
import { noteServerBuild } from "./pwa"
import { noteServerAnswer, noteServerQuiet } from "./server-status"
import { forgetPushHere } from "./push"
import {
  currentWorkspace,
  rememberWorkspace,
  workspaceSession,
  workspaceUrl,
} from "./workspace"
import { urlPath } from "./url-path"

export type Settings = {
  reportingCurrency: string
  timeZone: string
  themes: CustomTheme[]
  spendingCurrency: string | null
  /** More currencies the spending totals can be shown in. */
  displayCurrencies: string[]
  ownNames: string[]
}

export type WorkspaceRole = "owner" | "editor" | "viewer"

export type Me = {
  user: {
    id: string
    name: string
    username: string | null
    role: "admin" | "member"
    avatar: string | null
  }
  workspaces: {
    id: string
    name: string
    role: WorkspaceRole
    members: number
    avatar: string | null
  }[]
  defaultWorkspaceId: string | null
  /** When the product tour was finished or skipped; null: offer it. */
  tourDoneAt: string | null
  /** When the account was made. */
  memberSince: string | null
  /** When the password was last set; null without one. */
  passwordChangedAt: string | null
  /** Whether this server is running in public demo mode. */
  demo?: boolean
}

export type Member = {
  userId: string
  name: string
  username: string | null
  role: WorkspaceRole
  joinedAt: string
  avatar: string | null
}

export type PendingInvite = {
  id: string
  kind: "join" | "account" | "reset"
  role: WorkspaceRole | null
  workspaceId: string | null
  note: string | null
  userId: string | null
  expiresAt: string
  createdAt: string
}

export type ServerUser = {
  id: string
  name: string
  username: string | null
  role: "admin" | "member"
  disabled: boolean
  createdAt: string
  lastActiveAt: string | null
  workspaces: number
  avatar: string | null
}

export type InviteView = {
  kind: "join" | "account" | "reset"
  workspace: string | null
  role: WorkspaceRole | null
  username: string | null
  invitedBy: string
}

type NewLink = { id: string; token: string; expiresAt: string }

export type ShareLink = {
  id: string
  claimId: string
  /** Its token can be derived again: the owner can copy it any time. */
  copyable: boolean
  full: boolean
  createdAt: string
  revokedAt: string | null
  /** When it stops working; null while the request is open. */
  endsAt: string | null
  live: boolean
  lastOpenedAt: string | null
  opens: number
  downloads: number
}

/** A visit to a share link: opened, or the PDF downloaded. */
export type ShareEvent = {
  id: number
  linkId: string
  kind: "view" | "pdf"
  at: string
  lastAt: string
  count: number
  locale: string | null
  device: Visit | null
  userAgent: string | null
  place: Place | null
  ip: string | null
  network: string | null
}

export type SpendingRange = "month" | "year" | "all"

export type SpendingView = {
  /** The payments of the biggest lines (see PaymentRefs). */
  payments: PaymentRefs
  month: string
  range: SpendingRange
  from: string
  to: string
  /** Months with records, always including the current one (YYYY-MM). */
  bounds: { first: string; last: string; current: string }
  totals: SpendingTotals
  currency: string
  recurring: {
    key: string
    name: string
    count: number
    months: number
    lastOn: string
    averageMinor: number
    currency: string
    categoryId: string | null
  }[]
  /** `noRates`: the month has lines but none could be converted. */
  series: { month: string; totals: SpendingTotals; noRates: boolean }[]
  /** The period's largest spending (statement lines come from operations). */
  biggest: Entry[]
  unclassified: number
  missingRates: number
  /** Lines are there but none could be converted: the totals are unknown. */
  noRates: boolean
  /** Rates are still downloading for lines left out: totals will change. */
  ratesLoading: boolean
  /** The month's budgets (month range only). */
  budgets: (BudgetMonth & { outsideTotal?: number }) | null
}

/** A payment link matching made by a guess, with every candidate. */
export type MatchReview = {
  splitId: string
  occurredOn: string
  description: string
  amountMinor: number
  currency: string
  account: string | null
  candidates: {
    paymentId: string
    service: string
    account: string | null
    plan: string | null
    paidOn: string
    amountMinor: number
    currency: string
    linkedHere: boolean
    linkedElsewhere: boolean
    /** Confirming it writes the bank's figure into the payment. */
    settles: boolean
  }[]
}

export type OperationsFilter =
  "all" | "spend" | "subscription" | "transfer" | "income" | "unsorted"

export type Operation = Entry & {
  /** What friends sent back for this bill. */
  returnedMinor: number
  /** For a friend's share: the bill it pays. */
  shareBill: { description: string; occurredOn: string } | null
}

/** What a line shows of the payment it is linked to, by payment id. */
export type PaymentRefs = Record<
  string,
  { accountId: string; planId: string | null }
>

export type OperationsPage = {
  items: Operation[]
  payments: PaymentRefs
  /** Counted up to 10 000; more shows as "10 000+". */
  total: number
  next: string | null
}

export type SpendingCatalog = {
  accounts: MoneyAccount[]
  categories: Category[]
  rules: Rule[]
  imports: {
    id: string
    format: string
    fileName: string | null
    accountId: string | null
    periodFrom: string | null
    periodTo: string | null
    rowsTotal: number
    rowsNew: number
    createdAt: string
  }[]
}

export type ImportPreview = {
  format: string
  fileHash: string
  groups: {
    key: string
    name: string
    kind: string
    institution: string
    currency: string
    identifiers: string[]
    periodFrom: string | null
    periodTo: string | null
    rows: number
    accountId: string | null
    newRows: number
    handRows: number
    alreadyImported: boolean
  }[]
}

export type SpendingCatalogScoped = Pick<
  SpendingCatalog,
  "accounts" | "categories"
>

export type MoneyOwedParty = {
  id: string
  name: string
  currency: CurrencyCode | null
  requested: Record<string, number>
  unrequested: Record<string, number>
}

export type MoneyOwed = {
  parties: MoneyOwedParty[]
}

export type ServiceSummary = {
  reportingCurrency: CurrencyCode
  asOf: IsoDate
  summaries: AccountSummary[]
  hints: Record<string, AccountHints>
}

export type Catalog = {
  services: Service[]
  plans: Plan[]
  accounts: Account[]
  methods: PaymentMethod[]
  parties: Party[]
  budgets: Budget[]
  settings: Settings
}

export type StatementLine = {
  splitId: string
  description: string
  occurredOn: string
  amountMinor: number
  currency: string
  categoryId: string | null
  account: string | null
}

export type MoneyView = {
  methods: PaymentMethod[]
  parties: Party[]
  claims: Claim[]
  paybacks: Payback[]
  toRequest: {
    paymentId: string | null
    splitId: string | null
    partyId: string
    currency: string
    amountMinor: number | null
  }[]
  statementLines: Record<string, StatementLine>
  /** The payments that toRequest and the requests' lines point at. */
  paymentLines: Record<string, PaymentLine>
}

export type PaymentLine = Pick<
  LedgerRow,
  | "accountId"
  | "planId"
  | "kind"
  | "refundOfId"
  | "paidOn"
  | "amountMinor"
  | "currency"
>

export type {
  AccountHints,
  LedgerSummary,
  PaymentsFilter,
  PaymentsMonth,
  PaymentsPage,
} from "@shared/ledger-reads"

/** What an API token may do (see server/agent-api.ts). */
export type TokenScope = "read" | "write" | "statements"

export type ApiToken = {
  id: string
  name: string
  prefix: string
  scopes: TokenScope[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  /** When it was switched off; null while it works. */
  disabledAt: string | null
  /** When its current secret was issued (made or regenerated). */
  issuedAt: string
  /** Who made it (a user id); the token acts as them. */
  createdBy: string | null
}

/** An app connected over OAuth to one workspace (Settings → API & agents). */
export type OAuthGrant = {
  id: string
  /** The name the app gave itself: not verified. */
  clientName: string | null
  /** The host of a client named by its own metadata address, if it is one. */
  clientHost: string | null
  redirectHost: string
  scopes: TokenScope[]
  connectedBy: { id: string; name: string | null }
  createdAt: string
  lastUsedAt: string | null
  canRevoke: boolean
}

/** An authorization request waiting for consent. */
export type OAuthRequest = {
  /** Who is consenting; sent back with the answer. */
  user: { id: string; name: string }
  client: { name: string | null; host: string | null }
  redirectUri: string
  redirectHost: string
  requested: TokenScope[]
  workspaces: {
    id: string
    name: string
    role: WorkspaceRole
    /** What may be granted there: the request narrowed to the role. */
    allowed: TokenScope[]
  }[]
}

export type NotificationPrefs = {
  leadDays: LeadDays
  onTheDay: boolean
  overdue: boolean
  hour: number
  timeZone: string
  timeZoneAuto: boolean
  locale: NotifyLocale
  details: boolean
}

export type PushDevice = {
  id: string
  device: Device
  createdAt: string
  lastSuccessAt: string | null
  lastFailureAt: string | null
  lastError: string | null
  failures: number
}

/** Which kind of app fetched a calendar last (server/calendar.ts). */
export type CalendarClient =
  "apple" | "google" | "microsoft" | "fastmail" | "thunderbird" | "other"

export type CalendarFeed = {
  amounts: boolean
  locale: NotifyLocale
  issuedAt: string
  lastFetchedAt: string | null
  lastClient: CalendarClient | null
}

export type CalendarSettings =
  | { available: false }
  | {
      available: true
      /** The server's public address (DUES_BASE_URL), as links carry it. */
      host: string
      /** Whether the server's address is https. */
      secure: boolean
      /** Who can reach it: services on the internet, or only this network. */
      reach: "public" | "private" | "local"
      workspaces: {
        id: string
        name: string
        role: "owner" | "editor" | "viewer"
        feed: CalendarFeed | null
      }[]
    }

export type NotificationSettings =
  | { available: false }
  | {
      available: true
      /** null: the server has push turned off. */
      publicKey: string | null
      prefs: NotificationPrefs
      workspaces: {
        id: string
        name: string
        role: "owner" | "editor" | "viewer"
        enabled: boolean
      }[]
      devices: PushDevice[]
      /** null: the server has channels turned off. */
      channels: ChannelView[] | null
    }

export type ChannelDraft = {
  kind: ChannelKind
  name: string
  config: ChannelConfig
  secrets: Record<string, string>
}

/** An answer that came but could not be read (a proxy's page, a body cut short). */
export const UNREADABLE = "Unexpected response"

/** A request that got no answer: the network, not the server. */
export class Unreachable extends TypeError {}

export class ApiError extends Error {
  readonly status: number
  readonly details?: unknown
  /** Better Auth's error code (INVALID_PASSWORD), when it sent one. */
  readonly code?: string
  constructor(
    status: number,
    message: string,
    details?: unknown,
    code?: string
  ) {
    super(message)
    this.status = status
    this.details = details
    this.code = code
  }
}

const ETAG_CACHE_MAX = 64
const etagCache = new Map<string, { etag: string; data: unknown }>()
let etagSession = workspaceSession()
let etagEpoch = 0

/** Drops every cached ETag entry (called on workspace switch and sign-out). */
export function clearApiEtagCache() {
  etagEpoch++
  etagCache.clear()
  etagSession = workspaceSession()
}

function storeEtag(key: string, etag: string, data: unknown) {
  if (etagCache.has(key)) etagCache.delete(key)
  else if (etagCache.size >= ETAG_CACHE_MAX) {
    const oldest = etagCache.keys().next().value
    if (oldest !== undefined) etagCache.delete(oldest)
  }
  etagCache.set(key, { etag, data })
}

async function request<T>(
  path: string,
  init: {
    method?: string
    body?: unknown
    /** A particular workspace instead of the one this tab is in. */
    workspace?: string
    /** Lets the server answer a repeated write once (see Idempotency-Key). */
    idempotencyKey?: string
    signal?: AbortSignal
  } = {}
): Promise<T> {
  const method = (
    init.method ?? (init.body === undefined ? "GET" : "POST")
  ).toUpperCase()
  const headers: Record<string, string> = { "x-dues-client": clientHints() }
  if (init.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey
  if (init.body !== undefined) headers["content-type"] = "application/json"
  const workspace = currentWorkspace()
  if ((init.workspace ?? workspace) && path.startsWith("/api/v1/"))
    headers["x-dues-workspace"] = init.workspace ?? workspace!

  const sessionBefore = workspaceSession()
  if (sessionBefore !== etagSession) {
    etagEpoch++
    etagCache.clear()
    etagSession = sessionBefore
  }
  if (method !== "GET") {
    etagEpoch++
    etagCache.clear()
  }
  const epochBefore = etagEpoch
  const cacheKey = `${sessionBefore}:${init.workspace ?? ""}:${path}`
  const cached =
    method === "GET" && !headers["if-none-match"]
      ? etagCache.get(cacheKey)
      : undefined
  if (cached) headers["if-none-match"] = cached.etag

  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    // Ensure conditional 304 responses reach JS directly instead of being
    // rewritten into 200 + re-parsed JSON by the browser's HTTP cache.
    cache: cached ? "no-store" : undefined,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal,
  }).catch((error: unknown) => {
    // Cancelled on purpose (a read no longer wanted): as it is.
    if (error instanceof DOMException && error.name === "AbortError")
      throw error
    // No answer at all, in whatever words the browser (or the system, in
    // its language) puts it.
    noteServerQuiet()
    throw new Unreachable(
      error instanceof Error ? error.message : "Failed to fetch"
    )
  })
  // Any non-GET answer (including 409 conflicts) drops cached ETags so
  // post-write and conflict-recovery refetches always receive fresh bodies.
  if (method !== "GET") {
    etagEpoch++
    etagCache.clear()
  }
  noteServerBuild(response.headers.get("x-dues-build"))
  // A proxy's own page for a server that is down, or an answer from Dues.
  if (
    response.status >= 502 &&
    response.status <= 504 &&
    !response.headers.get("x-dues-build")
  )
    noteServerQuiet()
  else noteServerAnswer(response.headers.get("x-dues-update") === "running")
  // Without a choice yet, the server opened the last-used workspace: keep it.
  const served = response.headers.get("x-dues-workspace")
  if (served && !workspace) rememberWorkspace(served)
  if (response.status === 304 && cached) {
    if (etagEpoch === epochBefore && workspaceSession() === sessionBefore) {
      etagCache.delete(cacheKey)
      etagCache.set(cacheKey, cached)
    }
    return cached.data as T
  }
  if (response.status === 204) return undefined as T

  const saveEtag = (value: unknown) => {
    if (method !== "GET" || etagEpoch !== epochBefore) return
    const etag = response.headers.get("etag")
    if (!etag) return
    const sessionNow = workspaceSession()
    // Keep only answers for the active session; drop if the tab moved on.
    if (sessionNow === sessionBefore) {
      storeEtag(cacheKey, etag, value)
    } else if (served && !workspace && sessionNow.endsWith(`:${served}`)) {
      // Only clear once when transitioning from unset workspace -> served,
      // not on subsequent parallel cold-boot responses for the same workspace.
      if (etagSession !== sessionNow) {
        etagCache.clear()
        etagSession = sessionNow
      }
      storeEtag(`${sessionNow}:${init.workspace ?? ""}:${path}`, etag, value)
    }
  }

  const contentType = response.headers.get("content-type") ?? ""
  if (
    response.ok &&
    contentType.includes("application/json") &&
    response.headers.get("content-length") !== "0"
  ) {
    const parsed = (await response.json().catch(() => {
      throw new ApiError(response.status, UNREADABLE)
    })) as T
    saveEtag(parsed)
    return parsed
  }

  // A body cut off while it was read: the answer came, so a write may have
  // been taken.
  const text = await response.text().catch(() => {
    throw new ApiError(response.status, UNREADABLE)
  })
  // A proxy in front may answer with HTML (a 413 page, say): keep the
  // status and say something useful instead of a JSON parse error.
  let data: {
    error?: string
    message?: string
    code?: string
    issues?: unknown
    details?: unknown
  } | null = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    if (response.ok) throw new ApiError(response.status, UNREADABLE)
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error ??
        data?.message ??
        (response.status === 413
          ? "The file is too large"
          : response.statusText || `HTTP ${response.status}`),
      data?.details ?? data?.issues,
      typeof data?.code === "string" ? data.code : undefined
    )
  }
  saveEtag(data)
  return data as T
}

let signedOutAt = 0
/**
 * When this device last signed out: from storage, so every tab knows, and
 * from memory, for this tab when storage cannot be written.
 */
export function lastSignOut(): number {
  let stored = 0
  try {
    stored = Number(localStorage.getItem("dues.signedOut")) || 0
  } catch {
    /* storage unavailable */
  }
  return Math.max(stored, signedOutAt)
}

/** Another tab signed out (its message arrives even when storage fails). */
export function noteSignOutElsewhere() {
  signedOutAt = Date.now()
}

/** Lifts the mark: the visitor asked to go back in. */
export function clearSignOut() {
  signedOutAt = 0
  try {
    localStorage.removeItem("dues.signedOut")
  } catch {
    /* storage unavailable */
  }
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return typeof AbortSignal !== "undefined" && value instanceof AbortSignal
}

function fetchSpendingCatalog(
  opts: { scope: "spending"; signal?: AbortSignal },
  signal?: AbortSignal
): Promise<SpendingCatalogScoped>
function fetchSpendingCatalog(
  opts?: { scope?: undefined; signal?: AbortSignal } | AbortSignal,
  signal?: AbortSignal
): Promise<SpendingCatalog>
function fetchSpendingCatalog(
  opts?: { scope?: "spending"; signal?: AbortSignal } | AbortSignal,
  signal?: AbortSignal
): Promise<SpendingCatalog | SpendingCatalogScoped> {
  const scope = isAbortSignal(opts) ? undefined : opts?.scope
  const sig = isAbortSignal(opts) ? opts : (opts?.signal ?? signal)
  return request<SpendingCatalog | SpendingCatalogScoped>(
    scope
      ? urlPath`/api/v1/spending/catalog?scope=${scope}`
      : "/api/v1/spending/catalog",
    { signal: sig }
  )
}

export const api = {
  spending: (
    month?: string,
    currency?: string,
    range: SpendingRange = "month",
    signalOrOpts?: AbortSignal | { slim?: boolean; signal?: AbortSignal },
    opts?: { slim?: boolean }
  ) => {
    const signal = isAbortSignal(signalOrOpts)
      ? signalOrOpts
      : signalOrOpts?.signal
    const slim =
      (isAbortSignal(signalOrOpts) ? undefined : signalOrOpts?.slim) ??
      opts?.slim
    return request<SpendingView>(
      urlPath`/api/v1/spending?${new URLSearchParams({
        range,
        ...(month ? { month } : {}),
        ...(currency ? { currency } : {}),
        ...(slim ? { slim: "1" } : {}),
      })}`,
      { signal }
    )
  },
  budgetItems: (
    month: string,
    budgetId: string,
    offset: number,
    signal: AbortSignal
  ) =>
    request<import("@shared/budgets").BudgetPage>(
      urlPath`/api/v1/spending/budget-items?${new URLSearchParams({ month, budgetId, offset: String(offset) })}`,
      { signal }
    ),
  operations: (
    params: {
      month?: string
      range: SpendingRange
      filter: OperationsFilter
      category: string | null
      q: string
      cursor: string | null
      limit?: number
    },
    signal?: AbortSignal
  ) =>
    request<OperationsPage>(
      urlPath`/api/v1/spending/operations?${new URLSearchParams({
        range: params.range,
        filter: params.filter,
        limit: String(params.limit ?? 100),
        ...(params.month ? { month: params.month } : {}),
        ...(params.category ? { category: params.category } : {}),
        ...(params.q ? { q: params.q } : {}),
        ...(params.cursor ? { cursor: params.cursor } : {}),
      })}`,
      { signal }
    ),
  addEntry: (body: unknown) =>
    request<Entry>("/api/v1/spending/entries", { body }),
  deleteEntry: (id: string) =>
    request<void>(urlPath`/api/v1/spending/entries/${id}`, {
      method: "DELETE",
    }),
  createMoneyAccount: (body: unknown, idempotencyKey?: string) =>
    request<MoneyAccount>("/api/v1/spending/accounts", {
      body,
      idempotencyKey,
    }),
  spendingCatalog: fetchSpendingCatalog,
  badges: (signal?: AbortSignal) =>
    request<{
      unclassifiedThisMonth: number
      toRequest: number
      toReview: number
    }>("/api/v1/badges", { signal }),
  reviewQueue: (limit?: number | unknown, signal?: AbortSignal) =>
    request<MatchReview[]>(
      typeof limit === "number"
        ? urlPath`/api/v1/spending/review?limit=${limit}`
        : "/api/v1/spending/review",
      { signal }
    ),
  spendingReview: (limit?: number, signal?: AbortSignal) =>
    request<MatchReview[]>(
      typeof limit === "number"
        ? urlPath`/api/v1/spending/review?limit=${limit}`
        : "/api/v1/spending/review",
      { signal }
    ),
  resolveMatch: (
    splitId: string,
    decision:
      | { action: "confirm" }
      | { action: "unlink" }
      | { action: "link"; paymentId: string }
  ) =>
    request<void>(urlPath`/api/v1/spending/review/${splitId}`, {
      body: decision,
    }),
  previewStatement: (body: {
    fileName: string
    data: string
    assign?: Record<string, string>
  }) => request<ImportPreview>("/api/v1/spending/import/preview", { body }),
  importStatement: (body: {
    fileName: string
    data: string
    assign: Record<string, string>
  }) =>
    request<{
      batches: {
        id: string
        accountId: string
        rowsNew: number
        rowsUpdated: number
        rowsMerged: number
      }[]
      transfersPaired: number
      paymentsMatched: number
    }>("/api/v1/spending/import", { body }),
  importImpact: (id: string) =>
    request<{ lines: number; edited: number }>(
      urlPath`/api/v1/spending/imports/${id}/impact`
    ),
  undoImport: (id: string, keepEdited = true) =>
    request<{ removed: number; kept: number }>(
      urlPath`/api/v1/spending/imports/${id}?keepEdited=${keepEdited}`,
      { method: "DELETE" }
    ),
  tokens: () => request<ApiToken[]>("/api/v1/tokens"),
  createToken: (
    body: {
      name: string
      scopes: TokenScope[]
      expiresInDays: number | null
    },
    workspace?: string
  ) =>
    request<{ id: string; token: string; scopes: TokenScope[] }>(
      "/api/v1/tokens",
      { body, workspace }
    ),
  updateToken: (
    id: string,
    patch: { name?: string; scopes?: TokenScope[]; disabled?: boolean }
  ) =>
    request<ApiToken>(urlPath`/api/v1/tokens/${id}`, {
      method: "PATCH",
      body: patch,
    }),
  /** A new secret for the same token; the old one stops working at once. */
  regenerateToken: (
    id: string,
    body: { expiresInDays: number | null },
    workspace?: string
  ) =>
    request<ApiToken & { token: string }>(
      urlPath`/api/v1/tokens/${id}/regenerate`,
      { body, workspace }
    ),
  oauthGrants: () => request<OAuthGrant[]>("/api/v1/oauth-grants"),
  revokeOAuthGrant: (id: string) =>
    request<void>(urlPath`/api/v1/oauth-grants/${id}`, { method: "DELETE" }),
  oauthRequest: (query: string) =>
    request<OAuthRequest>(
      "/api/oauth/request?" + new URLSearchParams({ query }).toString()
    ),
  oauthConsent: (
    body:
      | { accept: false; query: string; asUserId: string }
      | {
          accept: true
          query: string
          asUserId: string
          workspaceId: string
          scopes: TokenScope[]
        }
  ) => request<{ url: string }>("/api/oauth/consent", { body }),
  revokeToken: (id: string, workspace?: string) =>
    request<void>(urlPath`/api/v1/tokens/${id}`, {
      method: "DELETE",
      workspace,
    }),
  claimShares: (claimId: string) =>
    request<ShareLink[]>(urlPath`/api/v1/claims/${claimId}/shares`),
  /** The request's live link with its token: the one there is, or a new one. */
  shareLink: (claimId: string) =>
    request<ShareLink & { token: string }>(
      urlPath`/api/v1/claims/${claimId}/shares`,
      { body: {} }
    ),
  /** The address of a link that exists; never makes one. */
  shareToken: (id: string) =>
    request<{ token: string }>(urlPath`/api/v1/shares/${id}/token`, {
      body: {},
    }),
  revokeShare: (id: string) =>
    request<void>(urlPath`/api/v1/shares/${id}`, { method: "DELETE" }),
  claimActivity: (claimId: string) =>
    request<ShareEvent[]>(urlPath`/api/v1/claims/${claimId}/activity`),
  /** The request as its payer sees it, for the message and the preview. */
  claimDocument: (claimId: string) =>
    request<ClaimDocument>(urlPath`/api/v1/claims/${claimId}/document`),
  /** A plain link (it downloads): the workspace travels in the URL. */
  claimPdfUrl: (claimId: string, lang: Locale) =>
    workspaceUrl(urlPath`/api/v1/claims/${claimId}/pdf?lang=${lang}`),
  /** No cookies: a share link must not depend on, or use, a session. */
  publicClaim: async (token: string): Promise<SharedClaim | null> => {
    const response = await fetch("/api/public/claim", {
      credentials: "omit",
      headers: { "x-share-token": token },
    })
    if (response.status === 404) return null
    if (!response.ok) throw new ApiError(response.status, response.statusText)
    return (await response.json()) as SharedClaim
  },
  /**
   * Tells the server the page was opened, once per page load. Same-origin
   * cookies go along only so the owner's own visits are not counted.
   */
  publicOpened: (token: string, view: string, locale: Locale) =>
    fetch("/api/public/claim/open", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: {
        "x-share-token": token,
        "content-type": "application/json",
        "x-dues-client": clientHints(),
      },
      body: JSON.stringify({ view, locale }),
    }).then(
      () => undefined,
      () => undefined
    ),
  classifyMany: (body: unknown) =>
    request<{ updated: number; skipped: number }>(
      "/api/v1/spending/entries/classify",
      { body }
    ),
  classifyEntry: (id: string, body: unknown) =>
    request<Entry>(urlPath`/api/v1/spending/entries/${id}`, {
      method: "PATCH",
      body,
    }),
  setEntryBudget: (
    id: string,
    body: { budgetId: string | null; offBudget: boolean }
  ) =>
    request<Entry>(urlPath`/api/v1/spending/entries/${id}/budget`, {
      method: "PUT",
      body,
    }),
  createBudget: (body: unknown) => request<Budget>("/api/v1/budgets", { body }),
  updateBudget: (id: string, body: unknown) =>
    request<Budget>(urlPath`/api/v1/budgets/${id}`, { method: "PATCH", body }),
  setBudgetAmount: (
    id: string,
    body: {
      fromMonth: string
      startDay?: number
      amountMinor: number | null
    }
  ) =>
    request<Budget>(urlPath`/api/v1/budgets/${id}/amount`, {
      method: "PUT",
      body,
    }),
  setBudgetMonth: (
    id: string,
    body: {
      amount?: {
        fromMonth: string
        startDay?: number
        amountMinor: number | null
      }
      end?: { month: string; endsOn: string | null }
    }
  ) =>
    request<Budget>(urlPath`/api/v1/budgets/${id}/month`, {
      method: "PUT",
      body,
    }),
  setBudgetEnd: (id: string, body: { month: string; endsOn: string | null }) =>
    request<Budget>(urlPath`/api/v1/budgets/${id}/end`, {
      method: "PUT",
      body,
    }),
  deleteBudget: (id: string) =>
    request<void>(urlPath`/api/v1/budgets/${id}`, { method: "DELETE" }),
  updateMoneyAccount: (id: string, body: unknown) =>
    request<MoneyAccount>(urlPath`/api/v1/spending/accounts/${id}`, {
      method: "PATCH",
      body,
    }),
  deleteRule: (id: string) =>
    request<void>(urlPath`/api/v1/spending/rules/${id}`, { method: "DELETE" }),

  catalog: (signal?: AbortSignal) =>
    request<Catalog>("/api/v1/catalog", { signal }),
  /** Subscriptions without their payments; those come in pages and by id. */
  ledgerSummary: (
    opts?:
      | { slim?: boolean; scope?: "overview"; signal?: AbortSignal }
      | AbortSignal,
    signal?: AbortSignal
  ) => {
    const slim = isAbortSignal(opts) ? false : opts?.slim
    const scope = isAbortSignal(opts) ? undefined : opts?.scope
    const sig = isAbortSignal(opts) ? opts : (opts?.signal ?? signal)
    const path =
      scope === "overview"
        ? "/api/v1/ledger/summary?scope=overview"
        : slim
          ? "/api/v1/ledger/summary?slim=1"
          : "/api/v1/ledger/summary"
    return request<LedgerSummary>(path, { signal: sig })
  },
  serviceSummary: (serviceId: string, signal?: AbortSignal) =>
    request<ServiceSummary>(urlPath`/api/v1/services/${serviceId}/summary`, {
      signal,
    }),
  accountHints: (accountId: string, signal?: AbortSignal) =>
    request<AccountHints | null>(urlPath`/api/v1/accounts/${accountId}/hints`, {
      signal,
    }),
  payments: (
    filter: PaymentsFilter,
    cursor: string | null,
    limit = 100,
    signal?: AbortSignal
  ) =>
    request<PaymentsPage>(
      urlPath`/api/v1/payments?${new URLSearchParams({
        limit: String(limit),
        ...(filter.q ? { q: filter.q } : {}),
        ...(filter.service ? { service: filter.service } : {}),
        ...(filter.account ? { account: filter.account } : {}),
        ...(filter.kind ? { kind: filter.kind } : {}),
        ...(filter.view && filter.view !== "all" ? { view: filter.view } : {}),
        ...(filter.refundable ? { refundable: "1" } : {}),
        ...(cursor ? { cursor } : {}),
      })}`,
      { signal }
    ),
  paymentsByIds: (ids: string[], signal?: AbortSignal) =>
    request<LedgerRow[]>(
      urlPath`/api/v1/payments/lookup?${new URLSearchParams(ids.map((id) => ["id", id]))}`,
      { signal }
    ),
  paymentDuplicates: (id: string, signal?: AbortSignal) =>
    request<LedgerRow[]>(
      urlPath`/api/v1/payments/duplicates?${new URLSearchParams({ id })}`,
      { signal }
    ),

  createService: (body: unknown) =>
    request<Service>("/api/v1/services", { body }),
  updateService: (id: string, body: unknown) =>
    request<Service>(urlPath`/api/v1/services/${id}`, {
      method: "PATCH",
      body,
    }),
  deleteService: (id: string) =>
    request<void>(urlPath`/api/v1/services/${id}`, { method: "DELETE" }),

  searchIcons: (q: string) =>
    request<{ slug: string; title: string; hex: string; path?: string }[]>(
      urlPath`/api/v1/icons?q=${q}`
    ),
  uploadServiceIcon: (id: string, data: string) =>
    request<Service>(urlPath`/api/v1/services/${id}/icon`, { body: { data } }),
  fetchServiceIcon: (id: string, url?: string) =>
    request<Service>(urlPath`/api/v1/services/${id}/icon/fetch`, {
      body: url ? { url } : {},
    }),
  fetchIconPreview: (url: string) =>
    request<{ mime: string; data: string; source: string }>(
      "/api/v1/icons/fetch",
      { body: { url } }
    ),
  templates: () =>
    request<(CatalogEntry & { hex: string | null })[]>("/api/v1/templates"),

  createPlan: (body: unknown) => request<Plan>("/api/v1/plans", { body }),
  updatePlan: (id: string, body: unknown) =>
    request<Plan>(urlPath`/api/v1/plans/${id}`, { method: "PATCH", body }),
  deletePlan: (id: string) =>
    request<void>(urlPath`/api/v1/plans/${id}`, { method: "DELETE" }),

  createAccount: (body: unknown) =>
    request<Account>("/api/v1/accounts", { body }),
  updateAccount: (id: string, body: unknown) =>
    request<Account>(urlPath`/api/v1/accounts/${id}`, {
      method: "PATCH",
      body,
    }),
  deleteAccount: (id: string) =>
    request<void>(urlPath`/api/v1/accounts/${id}`, { method: "DELETE" }),

  createPayment: (body: unknown) =>
    request<Payment>("/api/v1/payments", { body }),
  composePayment: (body: unknown) =>
    request<Payment>("/api/v1/payments/compose", { body }),
  updatePayment: (id: string, body: unknown) =>
    request<Payment>(urlPath`/api/v1/payments/${id}`, {
      method: "PATCH",
      body,
    }),
  bulkUpdatePayments: (ids: string[], patch: unknown) =>
    request<{ updated: number }>("/api/v1/payments/bulk-update", {
      body: { ids, patch },
    }),
  movePayments: (ids: string[], accountId: string) =>
    request<{ updated: number }>("/api/v1/payments/move", {
      body: { ids, accountId },
    }),
  deletePayments: (ids: string[]) =>
    request<{ deleted: number }>("/api/v1/payments/bulk-delete", {
      body: { ids },
    }),

  saveTheme: (theme: CustomTheme) =>
    request<Settings>(urlPath`/api/v1/themes/${theme.id}`, {
      method: "PUT",
      body: theme,
    }),
  deleteTheme: (id: string) =>
    request<Settings>(urlPath`/api/v1/themes/${id}`, { method: "DELETE" }),
  updateSettings: (body: Partial<Omit<Settings, "themes">>) =>
    request<Settings>("/api/v1/settings", { method: "PATCH", body }),
  /** Currencies the server can show totals in. */
  fxCurrencies: () =>
    request<{ currencies: string[]; complete: boolean; reading: boolean }>(
      "/api/v1/fx/currencies"
    ),
  syncFx: () =>
    request<{ inserted: number; errors: string[] }>("/api/v1/fx/sync", {
      body: {},
    }),
  importLedger: (document: unknown, dryRun: boolean) =>
    request<{
      dryRun: boolean
      created: Record<string, number>
      skipped: Record<string, number>
      errors: string[]
    }>("/api/v1/import", { body: { document, dryRun } }),

  money: (signal?: AbortSignal) =>
    request<MoneyView>("/api/v1/money", { signal }),
  moneyOwed: (signal?: AbortSignal) =>
    request<MoneyOwed>("/api/v1/money/owed", { signal }),
  cardTotals: (signal?: AbortSignal) =>
    request<{
      reportingCurrency: string
      asOf: string
      cards: CardTotal[]
      /** Payments without a card, in the reporting currency. */
      unassigned: {
        monthMinor: number
        allMinor: number
        count: number
        incomplete: boolean
      }
    }>("/api/v1/money/cards", { signal }),
  /** An amount at a day's reference rate; null when no rate is known. */
  fxQuote: (
    amountMinor: number,
    from: string,
    to: string,
    day: string,
    signal?: AbortSignal
  ) =>
    request<{
      amountMinor: number | null
      rate: number | null
      source: "cbr" | "ecb" | "identity" | null
      rateDay: string | null
    }>(
      urlPath`/api/v1/fx/quote?${new URLSearchParams({
        amount: String(amountMinor),
        from,
        to,
        day,
      })}`,
      { signal }
    ),
  createMethod: (body: unknown) =>
    request<PaymentMethod>("/api/v1/methods", { body }),
  updateMethod: (id: string, body: unknown) =>
    request<PaymentMethod>(urlPath`/api/v1/methods/${id}`, {
      method: "PATCH",
      body,
    }),
  deleteMethod: (id: string) =>
    request<void>(urlPath`/api/v1/methods/${id}`, { method: "DELETE" }),
  createParty: (body: unknown) => request<Party>("/api/v1/parties", { body }),
  updateParty: (id: string, body: unknown, workspace?: string) =>
    request<Party>(urlPath`/api/v1/parties/${id}`, {
      method: "PATCH",
      body,
      workspace,
    }),
  deleteParty: (id: string) =>
    request<void>(urlPath`/api/v1/parties/${id}`, { method: "DELETE" }),
  createClaim: (body: unknown) => request<Claim>("/api/v1/claims", { body }),
  deleteClaim: (id: string) =>
    request<void>(urlPath`/api/v1/claims/${id}`, { method: "DELETE" }),
  addSettlement: (body: unknown) =>
    request<Claim>("/api/v1/settlements", { body }),
  previewPayback: (partyId: string, body: unknown, signal?: AbortSignal) =>
    request<PaybackPlan>(urlPath`/api/v1/parties/${partyId}/paybacks/preview`, {
      body,
      signal,
    }),
  recordPayback: (partyId: string, body: unknown, idempotencyKey?: string) =>
    request<{
      id: string
      applied: { claimId: string; amountMinor: number; currency: string }[]
      currency: string
      amountMinor: number
      leftoverMinor: number
      createdClaimId: string | null
    }>(urlPath`/api/v1/parties/${partyId}/paybacks`, { body, idempotencyKey }),
  deletePayback: (id: string) =>
    request<{ removedClaimId: string | null }>(
      urlPath`/api/v1/paybacks/${id}`,
      {
        method: "DELETE",
      }
    ),
  deleteSettlement: (id: string) =>
    request<void>(urlPath`/api/v1/settlements/${id}`, { method: "DELETE" }),

  setupStatus: () =>
    request<{ needsSetup: boolean; demo: boolean }>("/api/setup"),
  /** The running release and where its source is (Settings → About). */
  about: () =>
    request<{ build: string; version: string; source: string }>("/api/build"),
  demoSession: () => request<unknown>("/api/demo/session", { body: {} }),
  setup: (body: unknown) => request<{ ok: true }>("/api/setup", { body }),

  session: () =>
    request<{ user: { id: string; email: string; name: string } } | null>(
      "/api/auth/get-session"
    ),
  signInPassword: (password: string, login?: string) =>
    request<unknown>("/api/session/password", {
      body: { password, ...(login ? { login } : {}) },
    }),

  /* People and workspaces */
  me: (signal?: AbortSignal) => request<Me>("/api/v1/me", { signal }),
  setTour: (done: boolean) =>
    request<void>("/api/v1/me/tour", { method: "PUT", body: { done } }),
  updateMe: (body: { name?: string; username?: string }) =>
    request<{ ok: true }>("/api/v1/me", { method: "PATCH", body }),
  createWorkspace: (body: { name: string; reportingCurrency?: string }) =>
    request<Me["workspaces"][number]>("/api/v1/workspaces", { body }),
  renameWorkspace: (id: string, name: string) =>
    request<{ ok: true }>(urlPath`/api/v1/workspaces/${id}`, {
      method: "PATCH",
      body: { name },
    }),
  deleteWorkspace: (id: string) =>
    request<void>(urlPath`/api/v1/workspaces/${id}`, { method: "DELETE" }),
  openWorkspace: (id: string) =>
    request<void>(urlPath`/api/v1/workspaces/${id}/open`, { body: {} }),
  members: (id: string) =>
    request<Member[]>(urlPath`/api/v1/workspaces/${id}/members`),
  setMemberRole: (id: string, userId: string, role: WorkspaceRole) =>
    request<{ ok: true }>(urlPath`/api/v1/workspaces/${id}/members/${userId}`, {
      method: "PATCH",
      body: { role },
    }),
  removeMember: (id: string, userId: string) =>
    request<void>(urlPath`/api/v1/workspaces/${id}/members/${userId}`, {
      method: "DELETE",
    }),
  workspaceInvites: (id: string) =>
    request<PendingInvite[]>(urlPath`/api/v1/workspaces/${id}/invites`),
  inviteToWorkspace: (
    id: string,
    body: { role: WorkspaceRole; newAccount: boolean; days?: number }
  ) => request<NewLink>(urlPath`/api/v1/workspaces/${id}/invites`, { body }),
  revokeInvite: (id: string) =>
    request<void>(urlPath`/api/v1/invites/${id}`, { method: "DELETE" }),
  /** Server admins: the running version, the release on offer, the run. */
  updateOverview: (signal?: AbortSignal) =>
    request<UpdateOverview>("/api/v1/admin/update", { signal }),
  checkForUpdate: () =>
    request<UpdateOverview>("/api/v1/admin/update/check", { body: {} }),
  startUpdate: (version: string) =>
    request<UpdateOverview>("/api/v1/admin/update", { body: { version } }),
  serverUsers: () => request<ServerUser[]>("/api/v1/admin/users"),
  serverInvites: () => request<PendingInvite[]>("/api/v1/admin/invites"),
  inviteToServer: (body: { days?: number; note?: string }) =>
    request<NewLink>("/api/v1/admin/invites", { body }),
  updateServerUser: (
    id: string,
    body: { role?: "admin" | "member"; disabled?: boolean }
  ) =>
    request<{ ok: true }>(urlPath`/api/v1/admin/users/${id}`, {
      method: "PATCH",
      body,
    }),
  deleteServerUser: (id: string) =>
    request<void>(urlPath`/api/v1/admin/users/${id}`, { method: "DELETE" }),
  resetLink: (id: string) =>
    request<NewLink>(urlPath`/api/v1/admin/users/${id}/reset`, { body: {} }),

  setMyAvatar: (data: string) =>
    request<{ avatar: string }>("/api/v1/me/avatar", {
      method: "PUT",
      body: { data },
    }),
  removeMyAvatar: () =>
    request<void>("/api/v1/me/avatar", { method: "DELETE" }),
  setWorkspaceAvatar: (id: string, data: string) =>
    request<{ avatar: string }>(urlPath`/api/v1/workspaces/${id}/avatar`, {
      method: "PUT",
      body: { data },
    }),
  removeWorkspaceAvatar: (id: string) =>
    request<void>(urlPath`/api/v1/workspaces/${id}/avatar`, {
      method: "DELETE",
    }),

  /* Invite links (the token never goes into a URL) */
  inspectInvite: async (token: string): Promise<InviteView | null> => {
    const response = await fetch("/api/invites/inspect", {
      headers: { "x-invite-token": token },
    })
    if (response.status === 404) return null
    if (!response.ok) throw new ApiError(response.status, response.statusText)
    return (await response.json()) as InviteView
  },
  /** `as`: the account the page named, refused if no longer signed in. */
  acceptInvite: (token: string, as?: string) =>
    request<{ workspaceId: string }>("/api/invites/accept", {
      body: { token, as },
    }),
  signUpWithInvite: (body: {
    token: string
    name: string
    username: string
    password: string
  }) =>
    request<{ userId: string; workspaceId: string; signedIn: boolean }>(
      "/api/invites/sign-up",
      { body }
    ),
  resetWithInvite: (token: string, password: string) =>
    request<{ username: string }>("/api/invites/reset", {
      body: { token, password },
    }),
  revokeOtherSessions: () =>
    request<unknown>("/api/auth/revoke-other-sessions", { body: {} }),
  notifications: () =>
    request<NotificationSettings>("/api/v1/me/notifications"),
  updateNotifications: (patch: Partial<NotificationPrefs>) =>
    request<NotificationPrefs>("/api/v1/me/notifications", {
      method: "PATCH",
      body: patch,
    }),
  notifyWorkspace: (id: string, enabled: boolean) =>
    request<void>(urlPath`/api/v1/me/notifications/workspaces/${id}`, {
      method: "PUT",
      body: { enabled },
    }),
  addPushDevice: (body: {
    endpoint: string
    keys: { p256dh: string; auth: string }
    timeZone?: string
    locale?: NotifyLocale
    refresh?: boolean
    replaces?: string
    deviceId?: string
  }) => request<{ id: string }>("/api/v1/me/notifications/devices", { body }),
  removePushDevice: (id: string) =>
    request<void>(urlPath`/api/v1/me/notifications/devices/${id}`, {
      method: "DELETE",
    }),
  testPushDevice: (id: string) =>
    request<{ ok: true } | { ok: false; gone: boolean; error: string }>(
      urlPath`/api/v1/me/notifications/devices/${id}/test`,
      { body: {} }
    ),
  createChannel: (
    body: ChannelDraft & { timeZone?: string; locale?: NotifyLocale }
  ) =>
    request<{ channel: ChannelView; signingSecret?: string }>(
      "/api/v1/me/notifications/channels",
      { body }
    ),
  updateChannel: (
    id: string,
    patch: {
      name?: string
      enabled?: boolean
      revision?: number
      /** A value replaces, null removes, a field left out stays. */
      config?: { [K in keyof ChannelConfig]?: ChannelConfig[K] | null }
      secrets?: Record<string, string | null>
    }
  ) =>
    request<ChannelView & { signingSecret?: string }>(
      urlPath`/api/v1/me/notifications/channels/${id}`,
      { method: "PATCH", body: patch }
    ),
  removeChannel: (id: string) =>
    request<void>(urlPath`/api/v1/me/notifications/channels/${id}`, {
      method: "DELETE",
    }),
  testChannel: (id: string) =>
    request<ChannelTestResult>(
      urlPath`/api/v1/me/notifications/channels/${id}/test`,
      { body: {} }
    ),
  rotateChannelSecret: (id: string) =>
    request<{ signingSecret: string }>(
      urlPath`/api/v1/me/notifications/channels/${id}/rotate`,
      { body: {} }
    ),
  /** Channels without push: where the app is opened (the server decides). */
  syncChannelZone: (body: { timeZone: string; locale?: NotifyLocale }) =>
    request<{ changed: boolean }>("/api/v1/me/notifications/zone", { body }),
  findTelegramChats: (by: { token: string } | { channelId: string }) =>
    request<TelegramLookup>("/api/v1/me/notifications/telegram/lookup", {
      body: by,
    }),
  calendars: () => request<CalendarSettings>("/api/v1/me/calendar"),
  createCalendar: (
    workspaceId: string,
    body: { amounts?: boolean; locale?: NotifyLocale }
  ) =>
    request<{ url: string; feed: CalendarFeed }>(
      urlPath`/api/v1/me/calendar/${workspaceId}`,
      { body }
    ),
  reissueCalendar: (workspaceId: string) =>
    request<{ url: string; feed: CalendarFeed }>(
      urlPath`/api/v1/me/calendar/${workspaceId}/reissue`,
      { body: {} }
    ),
  updateCalendar: (
    workspaceId: string,
    patch: { amounts?: boolean; locale?: NotifyLocale }
  ) =>
    request<CalendarFeed>(urlPath`/api/v1/me/calendar/${workspaceId}`, {
      method: "PATCH",
      body: patch,
    }),
  removeCalendar: (workspaceId: string) =>
    request<void>(urlPath`/api/v1/me/calendar/${workspaceId}`, {
      method: "DELETE",
    }),
  /**
   * Ends the session. A failure (offline, the server down) throws and
   * changes nothing here: the person stays signed in, reminders included.
   */
  signOut: async () => {
    try {
      await request<unknown>("/api/auth/sign-out", { body: {} })
    } catch (error) {
      // Ended already (expired, revoked elsewhere): signed out all the same.
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    clearApiEtagCache()
    // The public demo signs in by itself; after signing out it waits, in
    // every tab (src/pages/login.tsx).
    signedOutAt = Date.now()
    try {
      localStorage.setItem("dues.signedOut", String(signedOutAt))
    } catch {
      /* storage unavailable */
    }
    // Reminders stop on a device that signs out. Only the browser's own
    // subscription is left to drop: the server let go of it with the
    // session.
    await forgetPushHere().catch(() => undefined)
  },
  changePassword: (args: {
    currentPassword: string
    newPassword: string
    revokeOtherSessions: boolean
  }) => request<unknown>("/api/auth/change-password", { body: args }),
  sessions: () => request<AccountSessions>("/api/v1/me/sessions"),
  revokeSession: (id: string) =>
    request<void>(urlPath`/api/v1/me/sessions/${id}`, {
      method: "DELETE",
    }),
  passkeys: () =>
    request<{ rpId: string; passkeys: AccountPasskey[] }>(
      "/api/v1/me/passkeys"
    ),
  /** Null goes back to the provider's name. */
  renamePasskey: (id: string, name: string | null) =>
    request<void>(urlPath`/api/v1/me/passkeys/${id}`, {
      method: "PATCH",
      body: { name },
    }),
}
