import { useCallback } from "react"
import { LANGUAGES, type Locale } from "@shared/locales"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { ApiError, UNREADABLE, Unreachable } from "./api"
import { parseAmount } from "@shared/money"
import { useFormat } from "./format"

/**
 * The server answers in English, for agents and logs. The screen says the
 * same thing in the reader's language: a message listed here by its exact
 * text or matched by a pattern, anything else by its status.
 * tests/error-copy.test.ts checks that each listed message is still one the
 * server sends, and that every refusal (409) the server can send is either
 * listed here or known to need no words of its own.
 */
export const SERVER_MESSAGES: Record<string, MessageKey> = {
  "Invalid input": "error.invalid",
  // Dues says these only when nothing was written; a 503 from elsewhere (a
  // proxy) says nothing of the kind.
  "The server is busy: try again": "error.busy",
  "The workspace is busy: try again": "error.busy",
  "A referenced item no longer exists": "error.changedMeanwhile",
  "The write was applied, but the answer was not confirmed; check the ledger to confirm it, and do not repeat the write":
    "error.applied",
  "The write was applied but its answer could not be stored; check the ledger to confirm it, and do not repeat the write":
    "error.applied",
  // A repeated write (Idempotency-Key) whose first attempt is unsettled.
  "A request with this Idempotency-Key is still running: wait, then retry with the same key":
    "error.stillSaving",
  "The first request with this Idempotency-Key failed or did not finish: check the ledger, and use a new key only if nothing was recorded":
    "error.unclearSave",
  "Nothing was written; the Idempotency-Key stays reserved, so use a new key":
    "error.nothingSavedReopen",
  "This Idempotency-Key was used for a different request":
    "error.nothingSavedReopen",
  "Not available in the demo": "error.demo",
  // Updates (server admins)
  "Only a server admin can do this": "error.adminOnly",
  "This version is no longer the one on offer. Check again.":
    "error.updateGone",
  "This version cannot be installed from here": "error.updateBlocked",
  "The updater is not running on this server": "error.updaterDown",
  "An update is already in progress": "error.updateBusy",
  "Update checks are turned off": "update.checksOff",
  "Someone else is signed in now; nothing was allowed": "oauth.error.switched",
  "Account is blocked": "error.blocked",
  "You can only view this workspace": "error.viewOnly",
  "Too many attempts, wait a minute": "error.tooMany",
  "Invalid setup token": "error.setupToken",
  "Setup is already complete": "error.setupDone",
  // Names
  "A payer with this name already exists": "error.payerNameTaken",
  "A service with this name already exists": "error.serviceNameTaken",
  "This service already has a plan with this name": "error.planNameTaken",
  "This username is taken": "error.usernameTaken",
  "Usernames are 3-30 letters, digits, dots, dashes or underscores":
    "error.usernameRules",
  "Password must be at least 10 characters": "error.passwordShort",
  // What has to go first
  "This payer has requests. Delete them first or archive the payer.":
    "error.payerHasRequests",
  "This payer funds a budget. Archive the payer instead.":
    "error.payerFundsBudget",
  "This service still has payments. Move or delete them first.":
    "error.serviceHasPayments",
  "This account still has payments. Move or delete them first.":
    "error.accountHasPayments",
  "Delete or undo the imports of this account first":
    "error.moneyAccountHasImports",
  "An account with operations keeps its currency; add another account for the new one":
    "error.moneyAccountCurrency",
  "Statement lines cannot be deleted; undo their import instead":
    "error.statementLineDelete",
  "Charges are assigned to this budget. Move them first or stop the budget.":
    "error.budgetHasCharges",
  "This budget already counted past months. Stop it and start a new one to change what it counts.":
    "error.budgetPastMonths",
  "This budget already counted past months. Stop it instead.":
    "error.budgetPastMonthsStop",
  // Paybacks and requests
  "This charge is part of a payback request. Delete the request first.":
    "error.inRequest",
  "Cannot delete a payment that is part of a payback request":
    "error.inRequest",
  "This line is part of a payback request; delete the request first":
    "error.inRequest",
  "Some lines of this import are part of a payback request; delete the request first":
    "error.importInRequest",
  "The operation is part of a payback request": "error.inRequest",
  "Undo the money received for it first": "error.requestPaid",
  "More than what is still owed": "error.moreThanOwed",
  "This is part of a larger payback; undo the whole payback":
    "error.partOfPayback",
  "Mark the subscription payment as paid back instead":
    "error.markPaymentPaidBack",
  "Period end must not be before its start": "error.periodOrder",
  "Split lines are edited one by one": "error.splitLines",
  "Set the card's currency first": "error.cardCurrency",
  "Invalid or unsafe pattern": "error.unsafePattern",
  "Nothing to request": "error.nothingToRequest",
  "Only paid, counted charges can be requested": "error.onlyPaid",
  "The chosen charges and refunds leave nothing owed": "error.nothingOwed",
  "This money pays for nothing that is owed": "error.paysForNothing",
  "The request total must be positive": "error.requestTotal",
  // Chosen when the list was read, gone or taken since.
  "A payment is already part of another request": "error.changedMeanwhile",
  "A charge is assigned to a different payer": "error.changedMeanwhile",
  "A chosen charge is requested already or not owed by this payer":
    "error.changedMeanwhile",
  "A statement line is not owed by this payer or is already requested":
    "error.changedMeanwhile",
  "A chosen request is paid already or belongs to another payer":
    "error.changedMeanwhile",
  "That payment is already confirmed for another line": "error.paymentTaken",
  "This payment is not this line's charge": "error.changedMeanwhile",
  "Only a whole posted line can be a payment's charge": "error.wholeLine",
  // Budgets and cards
  "Only unmatched subscription debits can repeat": "error.repeatDebit",
  "A charge left out of budgets cannot count toward one": "error.offBudget",
  "A charge someone pays back counts toward no budget": "error.paidBackBudget",
  "A top-up adds to the balance; it cannot be paid from it":
    "error.balanceTopUp",
  "A charge paid from the balance has no card: the top-up was paid with one":
    "error.balanceCard",
  "A charge paid from the balance is paid back with the top-up, not on its own":
    "error.balancePayer",
  "A charge paid from the balance counts toward no budget: the top-up does":
    "error.balanceBudget",
  "Unlink the statement line before marking this payment as paid from the balance":
    "error.balanceLinkedLine",
  "A prorated refund needs the subscription being replaced":
    "error.replaceNeeded",
  "Only a new subscription can replace an earlier period": "error.replaceKind",
  "The replaced payment belongs to a different account": "error.replaceAccount",
  "Only a paid subscription period can be replaced": "error.replacePaid",
  "The new plan cannot start before the replaced period started":
    "error.replaceOrder",
  "The replaced period already ended before the new plan starts":
    "error.replaceEnded",
  "This card draws on another account": "error.cardOtherAccount",
  "Two accounts of the statement cannot go to the same account":
    "error.twoAccounts",
  // Workspaces and people
  "This is your only workspace: create another one before deleting it":
    "error.onlyWorkspace",
  "You are the only member: delete the workspace instead": "error.onlyMember",
  "A workspace needs at least one owner: make someone else an owner first":
    "error.lastOwner",
  "They are the only owner of a shared workspace: make someone else an owner first":
    "error.theyLastOwner",
  "You cannot delete your own account": "error.ownAccountDelete",
  "You cannot block your own account": "error.ownAccountBlock",
  "A server needs at least one admin": "error.lastAdmin",
  "Up to 24 custom themes": "error.themeLimit",
  "Calendars are turned off on this server": "error.calendarsOff",
  "Notifications are turned off on this server": "error.notificationsOff",
  "Push notifications are turned off on this server": "error.pushOff",
  "Reminder channels are turned off on this server": "error.channelsOff",
  "Icon fetching is turned off on this server": "error.iconsOff",
  "Exchange rate downloads are turned off on this server": "error.fxSyncOff",
  "Someone else turned reminders on in this browser": "error.pushTaken",
  "This workspace already has a calendar link: reissue it":
    "error.calendarExists",
  "The channel changed meanwhile: try again": "error.changedMeanwhile",
  "The saved credentials cannot be read: enter them again":
    "error.reenterCredentials",
  "The saved address cannot be read: enter it again": "error.reenterAddress",
  "Enter the access token again for the new server": "error.reenterToken",
  "This address is on a private network. The server's admin can allow it with DUES_CHANNEL_PRIVATE_NETWORKS.":
    "channels.error.private_address",
  "Use https for an address on the internet": "channels.error.insecure",
  "A signing secret holds 24 to 64 bytes": "error.channelSecretSize",
  "A signing secret starts with whsec_": "error.channelSecretPrefix",
  "Enter an http or https address without a user name or password":
    "error.channelAddress",
  "Letters, digits, - and _ only": "error.channelTopic",
  "A token is plain ASCII": "error.channelTokenAscii",
  "A chat id is a number or @name": "error.channelChatId",
  "This does not look like a bot token from @BotFather":
    "error.channelBotToken",
  "The server address has no query": "error.channelServerQuery",
  "Use the webhook address: …/api/webhook/<id>, or a Nabu Casa cloudhook":
    "error.channelWebhook",
  // The page is not open at the address the server knows (DUES_BASE_URL).
  "Cross-origin request": "error.crossOrigin",
  "Cross-site request": "error.crossOrigin",
  "Other records are linked to this payment as duplicates":
    "error.hasDuplicates",
  "Link to the primary record, not to another duplicate": "error.linkPrimary",
  "Nothing is left over to keep": "error.nothingLeft",
  "This session has already ended": "error.sessionGone",
  // Signed in as someone else in another tab while an invite was open.
  "Someone else is signed in now; nothing was accepted":
    "error.changedMeanwhile",
  "Sign out to end the session on this device": "error.thisSession",
  "This account has no password": "error.noPassword",
  // Links
  "This link has expired or was already used": "error.linkExpired",
  "This link has expired or was revoked": "error.linkExpired",
  "This link has expired, was used, or was revoked": "error.linkExpired",
  "This link was already used": "error.linkExpired",
  "This link can't be shown again": "error.linkHidden",
  // Files and pictures
  "The file is too large": "error.tooLarge",
  "File too large": "error.tooLarge",
  "Request too large": "error.tooLarge",
  "The file is empty or too large": "error.fileEmpty",
  "The file does not look like a statement": "error.notStatement",
  "Unknown spreadsheet layout": "error.notStatement",
  "The spreadsheet is too large": "error.tooLarge",
  "The PDF has too much to read": "error.tooLarge",
  "The server is busy reading statements: try again shortly": "error.busy",
  "Too many rows": "error.statementRows",
  "The spreadsheet has too many rows": "error.statementRows",
  "The spreadsheet has no worksheet": "error.statementUnreadable",
  "The PDF has too much text": "error.tooLarge",
  "No operations table in the statement": "error.statementEmpty",
  "No operations found in the Sber statement": "error.statementEmpty",
  "No account number in the statement": "error.statementAccount",
  "Missing T-Bank columns": "error.statementColumns",
  "Missing Alfa-Bank columns": "error.statementColumns",
  "Malformed CSV: an unclosed quote": "error.statementQuote",
  "Could not read every operation of this T-Bank statement (its totals do not match); export CSV from the T-Bank website instead":
    "error.statementTotals",
  "Could not read every operation of this Sber statement (its balances do not match)":
    "error.sberBalances",
  "Unknown PDF statement; export CSV or XLSX if your bank offers it":
    "error.statementPdf",
  "Unknown statement format: no date and amount columns found":
    "error.statementFormat",
  "Unreadable spreadsheet": "error.statementUnreadable",
  "Unreadable PDF": "error.statementUnreadable",
  "Use a PNG, JPEG or WebP image": "error.pictureType",
  "The image is too large": "error.pictureSize",
  "Use a picture up to 1024 × 1024 pixels": "error.pictureDimensions",
  "Use a PNG, JPEG, WebP, GIF, ICO or SVG image": "error.iconType",
  "The image is larger than 300 KB": "error.iconSize",
  "Set the service website first": "error.iconWebsite",
}

/**
 * Messages that carry a value of their own. Named groups become the
 * message's parameters: days, months and amounts are shown in the reader's
 * format, `count` as a number, anything else (a name, a currency) as it is.
 */
export const SERVER_PATTERNS: [RegExp, MessageKey][] = [
  [/^Not enough contrast: /, "error.contrast"],
  [/^Another operation is in progress\./, "error.busy"],
  [/^No exchange rate for (?<currency>\S+) on (?<day>\S+)$/, "error.noRate"],
  [
    /^Two budgets would count the same charges from (?<day>\S+)\. /,
    "error.budgetOverlap",
  ],
  [
    /^A month's period ends between the day it starts, (?<day>[^,]+), /,
    "error.periodEndRange",
  ],
  [/^This budget runs again from (?<day>[^;]+);/, "error.budgetRunsAgain"],
  [/^This budget stopped on (?<day>\S+)\. /, "error.budgetStopped"],
  [
    /^A budget stops where one of its months begins, and this one began on (?<day>[^;]+);/,
    "error.budgetStopBegun",
  ],
  [/^A budget keeps at most (?<count>\d+) months /, "error.budgetEnds"],
  [
    /^The budget has no period in (?<month>\S+) to end(?: on \S+)?\./,
    "error.budgetNoPeriod",
  ],
  [
    /^The period of (?<month>\S+) is set to end on (?<end>\S+), but it starts on (?<start>\S+) and the next one starts on (?<next>[^.]+)\./,
    "error.periodEndMismatch",
  ],
  [
    /^(?<amount>\d+(?:\.\d+)?(?: [A-Z]{3})?) is more than this pays for\./,
    "error.leftover",
  ],
  [
    /^The statement is in (?<statement>\S+), the account in (?<account>\S+)$/,
    "error.statementCurrency",
  ],
  [
    /^The account is in (?<currency>\S+): enter the amount alone$/,
    "error.accountAmount",
  ],
  [
    /^The account is in (?<currency>\S+) now: check the amount$/,
    "error.accountCurrency",
  ],
  [
    /^This card draws on (?<name>.+), which is in (?<currency>\S+)$/,
    "error.cardDrawsOn",
  ],
  [
    /^This card is charged in (?<card>\S+), the account is in (?<account>\S+)$/,
    "error.cardAccountCurrency",
  ],
  [
    /^This card is charged in (?<card>[^:]+): .* put the price in (?<price>\S+) as the face value$/,
    "error.cardChargedIn",
  ],
  [
    /^Unsupported currency "(?<currency>[^"]*)"$/,
    "error.statementCurrencyCode",
  ],
  [
    /^The PDF has more than (?<count>\d+) pages; export a shorter period$/,
    "error.pdfPages",
  ],
  [
    /^Could not read the Sber operation of (?<day>\S+) on line (?<line>\d+)$/,
    "error.sberOperation",
  ],
  [
    /^Could not read the Sber operation of (?<day>\S+) on line (?<line>\d+): the statement's opening balance or totals were not found or do not match$/,
    "error.sberOpening",
  ],
  [/^At most (?<count>\d+) channels$/, "error.channelLimit"],
  [/^At most (?<count>\d+) push devices\. /, "error.pushLimit"],
]

/** Better Auth's codes, for the password and the session it guards. */
const AUTH_CODES: Record<string, MessageKey> = {
  INVALID_PASSWORD: "error.wrongPassword",
  PASSWORD_TOO_SHORT: "error.passwordShort",
  PASSWORD_TOO_LONG: "error.passwordLong",
  SESSION_EXPIRED: "error.signInAgain",
  // Its own origin check, on its endpoints (passkeys, signing out).
  INVALID_ORIGIN: "error.crossOrigin",
  MISSING_OR_NULL_ORIGIN: "error.crossOrigin",
}

function byStatus(status: number): MessageKey {
  if (status === 400 || status === 415) return "error.invalid"
  if (status === 401) return "error.signedOut"
  if (status === 403) return "error.forbidden"
  if (status === 404) return "error.notFound"
  // A rule the server keeps; which one is in its message, so unlisted
  // ones say only that nothing was saved.
  if (status === 409) return "error.conflict"
  if (status === 413) return "error.tooLarge"
  if (status === 422) return "error.invalid"
  if (status === 429) return "error.tooMany"
  if (status >= 500) return "error.server"
  return "error.unexpected"
}

/**
 * A fetch that got no answer: one of ours says so by its class; another
 * by the browser's words: Chrome "Failed to fetch", Safari "Load failed"
 * (or the system's "The network connection was lost."), Firefox
 * "NetworkError when attempting to fetch resource.".
 */
function unreachable(error: unknown) {
  if (error instanceof Unreachable) return true
  return (
    error instanceof TypeError &&
    /^(Failed to fetch|Load failed)$|^NetworkError when attempting|^The (network connection was lost|Internet connection appears to be offline)\.$/.test(
      error.message
    )
  )
}

/**
 * A write given up because the tab moved to another workspace or session
 * while it was on its way: nothing is said about it.
 */
export class AbandonedWrite extends Error {}

/**
 * The currency of a card or account changed under an amount typed for its
 * earlier one (seen in the form): nothing was written.
 */
export class CurrencyChanged extends Error {
  readonly currency: string
  constructor(currency: string) {
    super(`The account is in ${currency} now`)
    this.currency = currency
  }
}

export type ErrorCopy = {
  /** A failure that is not the server's: a passkey sheet, a bad file. */
  fallback?: MessageKey
  /** What a status means here, when the server's message is not listed. */
  status?: Partial<Record<number, MessageKey>>
  /**
   * Nothing the request did needs looking at before trying again (a
   * preview, a test message). A write's failure without an answer may
   * have saved it, so the reader is asked to look first.
   */
  read?: boolean
}

export type ErrorMessage = {
  key: MessageKey
  /** Values the server named: a day, a currency, a count. */
  params?: Record<string, string>
}

/** What to tell a person about a failure. */
export function describeError(
  error: unknown,
  copy: ErrorCopy = {}
): ErrorMessage {
  if (error instanceof ApiError) {
    if (error.code && Object.hasOwn(AUTH_CODES, error.code))
      return { key: AUTH_CODES[error.code] }
    // An answer that came but could not be read (a proxy's page, a body
    // cut short): a write may or may not have been taken.
    if (error.status < 400)
      return { key: copy.read ? "error.serverRead" : "error.unclearSave" }
    if (Object.hasOwn(SERVER_MESSAGES, error.message))
      return { key: SERVER_MESSAGES[error.message] }
    for (const [pattern, key] of SERVER_PATTERNS) {
      const match = pattern.exec(error.message)
      if (match) return { key, params: { ...match.groups } }
    }
    // An answer cut off while read, with a refusal's status (4xx): nothing
    // was written, and neither the status's words nor the screen's (a bad
    // file) name the cause. With a 5xx it may have been: said below.
    if (
      error.message === UNREADABLE &&
      error.status >= 400 &&
      error.status < 500 &&
      // These say what happened by their status alone.
      ![401, 403, 429].includes(error.status)
    )
      return { key: "error.unexpected" }
    if (copy.read && error.status >= 500)
      return { key: copy.status?.[error.status] ?? "error.serverRead" }
    return { key: copy.status?.[error.status] ?? byStatus(error.status) }
  }
  if (error instanceof CurrencyChanged)
    return {
      key: "error.accountCurrency",
      params: { currency: error.currency },
    }
  if (unreachable(error))
    return { key: copy.read ? "error.networkRead" : "error.network" }
  return { key: copy.fallback ?? "error.unexpected" }
}

/**
 * Refusals that say what is recorded is not what the screen read (changed
 * or taken meanwhile, a card or account now in another currency), or is
 * still being written.
 */
const STATE_REFUSALS = new Set<MessageKey>([
  "error.changedMeanwhile",
  "error.paymentTaken",
  "error.accountCurrency",
  "error.accountAmount",
  "error.cardCurrency",
  "error.cardDrawsOn",
  "error.cardAccountCurrency",
  "error.cardChargedIn",
  "error.stillSaving",
  "error.unclearSave",
])

/**
 * Whether a failed write leaves what the screen shows to be read again:
 * its outcome is unknown (no answer, one that could not be read, a server
 * failure other than Dues' own busy answer, which it sends only when
 * nothing was written), it was applied after all, or its refusal says that
 * what is recorded changed since it was read (something gone, taken, or a
 * first attempt still unsettled). Any other refusal (input the server does
 * not take, a name taken, a rule) wrote nothing and changed nothing shown.
 */
export function rereadAfter(error: unknown): boolean {
  // Said before anything was sent, or by a form that reads for itself.
  if (error instanceof CurrencyChanged || error instanceof AbandonedWrite)
    return false
  // No answer, or a failure on the way that may follow a write.
  if (!(error instanceof ApiError)) return true
  if (error.status < 400) return true
  const { key } = describeError(error)
  if (error.status >= 500) return key !== "error.busy"
  return error.status === 404 || STATE_REFUSALS.has(key)
}

/** What to tell a person about a failure, as a message key. */
export function errorMessageKey(error: unknown, copy?: ErrorCopy) {
  return describeError(error, copy).key
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH = /^\d{4}-\d{2}$/
const AMOUNT = /^(\d+(?:\.\d+)?) ([A-Z]{3})$/
/** Parameters that name a day; `month` names a month. */
const DAYS = new Set(["day", "end", "start", "next"])

// A month inside a sentence: "march 2026", not the heading "March 2026".
// Cached per locale so every component calling useWrite/useErrorText reuses it.
const inlineMonthFormatters = new Map<Locale, Intl.DateTimeFormat>()
function inlineMonthFormatter(locale: Locale): Intl.DateTimeFormat {
  let formatter = inlineMonthFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LANGUAGES[locale].intl, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    })
    inlineMonthFormatters.set(locale, formatter)
  }
  return formatter
}

/** `describeError`, in the reader's words and formats. */
export function useErrorText() {
  const { t, locale } = useI18n()
  const f = useFormat()
  const inline = inlineMonthFormatter(locale)
  return useCallback(
    (error: unknown, copy?: ErrorCopy) => {
      const { key, params = {} } = describeError(error, copy)
      // Days, months and amounts as the reader writes them; anything else
      // (a name, a currency) as the server wrote it.
      const shown: Record<string, string | number> = {}
      for (const [name, value] of Object.entries(params)) {
        const amount = name === "amount" ? AMOUNT.exec(value) : null
        const minor = amount && parseAmount(amount[1], amount[2])
        try {
          shown[name] =
            DAYS.has(name) && DAY.test(value)
              ? f.date(value)
              : name === "month" && MONTH.test(value)
                ? inline.format(new Date(`${value}-01T00:00:00Z`))
                : name === "count"
                  ? Number(value)
                  : amount && minor !== null
                    ? f.money(minor!, amount[2])
                    : value
        } catch {
          // Not a real day or month after all: as the server wrote it.
          shown[name] = value
        }
      }
      return t(key, shown)
    },
    [t, f, inline]
  )
}
