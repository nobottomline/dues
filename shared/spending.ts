import { z } from "zod"
import { schema } from "./schema"
import { dayNumber, monthKey, type IsoDate } from "./dates"
import { currencyCode, isoDate } from "./domain"
import { MAX_MINOR, type CurrencyCode } from "./money"
import { effectiveMcc, merchantKey, parseCardDescriptor } from "./merchant"
import { clipText } from "./limits"
import { isSafePattern } from "./regex-safety"

/** Ascending order of two strings, 0 when equal: a consistent comparator. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/*
 * Everyday spending (RFC 0001)
 * ----------------------------
 * A bank line is an *entry*; what it means lives in its *splits*, whose
 * amounts sum to the entry. `purpose` decides which totals a split belongs
 * to, so moving money between your own accounts, paying a friend back, or a
 * subscription charge can never be mixed up with everyday spending, whatever
 * category is picked.
 */

export const SPLIT_PURPOSES = [
  "spend",
  "subscription",
  "transfer",
  "income",
  "reimbursement",
  "receivable",
  "refund",
  "fee",
  "adjustment",
] as const
export type SplitPurpose = (typeof SPLIT_PURPOSES)[number]

export const MONEY_ACCOUNT_KINDS = [
  "current",
  "savings",
  "card",
  "cash",
  "transit",
  "wallet",
  "credit",
] as const
export type MoneyAccountKind = (typeof MONEY_ACCOUNT_KINDS)[number]

export const ENTRY_STATES = ["posted", "pending", "void"] as const
export type EntryState = (typeof ENTRY_STATES)[number]

/* ------------------------------ Categories ------------------------------ */

export type CategoryKind = "expense" | "income"

/** Built-in categories. `key` doubles as the translation key and the id. */
export const DEFAULT_CATEGORIES: {
  key: string
  parent?: string
  kind: CategoryKind
}[] = [
  { key: "food", kind: "expense" },
  { key: "groceries", parent: "food", kind: "expense" },
  { key: "restaurants", parent: "food", kind: "expense" },
  { key: "fast_food", parent: "food", kind: "expense" },
  { key: "delivery", parent: "food", kind: "expense" },
  { key: "transport", kind: "expense" },
  { key: "public_transport", parent: "transport", kind: "expense" },
  { key: "taxi", parent: "transport", kind: "expense" },
  { key: "scooters", parent: "transport", kind: "expense" },
  { key: "car", parent: "transport", kind: "expense" },
  { key: "shopping", kind: "expense" },
  { key: "marketplaces", parent: "shopping", kind: "expense" },
  { key: "clothes", parent: "shopping", kind: "expense" },
  { key: "electronics", parent: "shopping", kind: "expense" },
  { key: "home", kind: "expense" },
  { key: "utilities", parent: "home", kind: "expense" },
  { key: "digital", kind: "expense" },
  { key: "digital_goods", parent: "digital", kind: "expense" },
  { key: "hosting", parent: "digital", kind: "expense" },
  { key: "connectivity", kind: "expense" },
  { key: "health", kind: "expense" },
  { key: "beauty", kind: "expense" },
  { key: "fun", kind: "expense" },
  { key: "travel", kind: "expense" },
  { key: "education", kind: "expense" },
  { key: "services", kind: "expense" },
  { key: "people", kind: "expense" },
  { key: "cash", kind: "expense" },
  { key: "fees", kind: "expense" },
  { key: "other", kind: "expense" },
  { key: "allowance", kind: "income" },
  { key: "salary", kind: "income" },
  { key: "cashback", kind: "income" },
  { key: "interest", kind: "income" },
  { key: "gifts", kind: "income" },
  { key: "from_people", kind: "income" },
  { key: "other_income", kind: "income" },
]

export const categoryId = (key: string) => `cat-${key}`

/** Merchant category codes (ISO 18245) mapped to a default category. */
const MCC_CATEGORIES: [number[], string][] = [
  [[4111, 4112, 4131, 4784, 4011], "public_transport"],
  [[4121], "taxi"],
  [[5411, 5422, 5441, 5451, 5462, 5499, 5921, 5331], "groceries"],
  [[5811, 5812, 5813], "restaurants"],
  [[5814], "fast_food"],
  [
    [
      5511, 5521, 5531, 5532, 5533, 5541, 5542, 5571, 5983, 7523, 7531, 7534,
      7535, 7538, 7542, 7549,
    ],
    "car",
  ],
  [[5262, 5300, 5310, 5311, 5399, 5964], "marketplaces"],
  [[5611, 5621, 5631, 5641, 5651, 5655, 5661, 5691, 5699], "clothes"],
  [[5045, 5722, 5732, 5946], "electronics"],
  [
    [5039, 5198, 5200, 5211, 5231, 5251, 5261, 5712, 5713, 5714, 5718, 5719],
    "home",
  ],
  [[4900], "utilities"],
  // 3990 is a platform's aggregate code; the real one, when the name
  // carries it, is read first (effectiveMcc).
  [[3990, 5815, 5816, 5817, 5818], "digital_goods"],
  [[7372, 5734, 4816], "hosting"],
  [[4812, 4814, 4899], "connectivity"],
  [
    [5912, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099],
    "health",
  ],
  [[5977, 7230, 7297, 7298], "beauty"],
  [
    [
      7832, 7841, 7911, 7922, 7929, 7932, 7933, 7941, 7991, 7992, 7994, 7996,
      7997, 7998, 7999,
    ],
    "fun",
  ],
  [[4411, 4511, 4582, 4722, 7011, 7512], "travel"],
  [[8211, 8220, 8241, 8244, 8249, 8299], "education"],
  [
    [7210, 7211, 7216, 7221, 7251, 7299, 7311, 7333, 7338, 8999, 5943, 5941],
    "services",
  ],
  [[6010, 6011], "cash"],
]

/**
 * Airlines, car rental and hotels have a code per brand. The aggregate
 * codes platforms use (3990 Yandex, 3991 Sber) sit past these ranges.
 */
const MCC_RANGES: [number, number, string][] = [
  [3000, 3299, "travel"],
  [3351, 3441, "travel"],
  [3501, 3838, "travel"],
]

/** Merchant codes banks use for money transfers rather than purchases. */
export const TRANSFER_MCC = new Set([
  "4829",
  "6012",
  "6051",
  "6536",
  "6537",
  "6538",
  "6540",
])

/** Each listed code's category, the first list naming it winning. */
let mccCategory: Map<number, string> | null = null

export function categoryForMcc(mcc: string | null | undefined): string | null {
  const code = Number.parseInt(mcc ?? "", 10)
  if (!Number.isFinite(code)) return null
  if (!mccCategory) {
    mccCategory = new Map()
    for (const [codes, key] of MCC_CATEGORIES)
      for (const c of codes)
        if (!mccCategory.has(c)) mccCategory.set(c, categoryId(key))
  }
  const listed = mccCategory.get(code)
  if (listed) return listed
  for (const [first, last, key] of MCC_RANGES)
    if (code >= first && code <= last) return categoryId(key)
  return null
}

/**
 * Purchase categories Russian banks print, by our category. Only names that
 * say what was bought: "Переводы", "Пополнения", "Накопления" describe a
 * movement of money, which pairing and rules decide, and "Прочие расходы"
 * or "Сервис" say nothing, so neither kind is here. How much a label alone
 * counts in other guesses: categoryFromBankOnly.
 */
const BANK_CATEGORIES: [string[], string][] = [
  [["продукты", "супермаркеты"], "groceries"],
  [["кафе и рестораны", "рестораны"], "restaurants"],
  [["фастфуд"], "fast_food"],
  [["доставка еды"], "delivery"],
  [["местный транспорт"], "public_transport"],
  [["транспорт"], "transport"],
  [["такси"], "taxi"],
  [["азс", "топливо", "автозапчасти", "автоуслуги", "авто"], "car"],
  [["маркетплейсы"], "marketplaces"],
  [["одежда и обувь", "одежда"], "clothes"],
  [["техника", "гаджеты и техника", "электроника"], "electronics"],
  [["дом и ремонт"], "home"],
  [["жкх", "коммунальные платежи", "коммунальные услуги"], "utilities"],
  [["цифровые товары"], "digital_goods"],
  [["связь", "мобильная связь", "связь, интернет и тв"], "connectivity"],
  [["аптеки", "медицина", "здоровье"], "health"],
  [["красота"], "beauty"],
  [["развлечения", "кино"], "fun"],
  [["путешествия", "отели", "авиабилеты", "ж/д билеты"], "travel"],
  [["образование", "книги"], "education"],
  [["фото и копицентры"], "services"],
  [["канцтовары"], "shopping"],
  [["наличные"], "cash"],
]
const BANK_CATEGORY = new Map(
  BANK_CATEGORIES.flatMap(([names, key]) =>
    names.map((n) => [n, categoryId(key)] as const)
  )
)

export function categoryForBank(
  name: string | null | undefined
): string | null {
  if (!name) return null
  const key = name
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ru")
    .replace(/ё/g, "е")
  return BANK_CATEGORY.get(key) ?? null
}

/**
 * Whether a line's category rests on nothing but the bank's label: not the
 * owner's choice, not a rule that names a category, not a merchant code.
 * Such a label says the line is a purchase, which keeps it from being a
 * transfer leg, but it is too weak to make someone's transfer a share of
 * it, or to rule out a subscription when it names entertainment or
 * courses.
 */
export function categoryFromBankOnly(
  split: { manual: boolean; categoryId: string | null; ruleId: string | null },
  entry: {
    description: string
    mcc: string | null
    bankCategory: string | null
  },
  ruleNamesCategory: (ruleId: string) => boolean
): boolean {
  return (
    !split.manual &&
    split.categoryId !== null &&
    !(split.ruleId && ruleNamesCategory(split.ruleId)) &&
    categoryForMcc(effectiveMcc(entry)) === null &&
    split.categoryId === categoryForBank(entry.bankCategory)
  )
}

/**
 * A purchase's category when no rule names one: the merchant code (the
 * real one inside an aggregate), then the bank's own category.
 */
export function purchaseCategory(line: {
  description: string
  mcc: string | null
  bankCategory: string | null
}): string | null {
  const mcc = effectiveMcc(line)
  // A transfer's code outweighs the label: it is no purchase at all.
  if (mcc && TRANSFER_MCC.has(mcc)) return null
  return categoryForMcc(mcc) ?? categoryForBank(line.bankCategory)
}

/* -------------------------------- Rules --------------------------------- */

export const RULE_FIELDS = ["text", "description", "counterparty"] as const
export const RULE_OPS = ["contains", "equals", "regex"] as const
export const RULE_DIRECTIONS = ["any", "in", "out"] as const

/** Lengths the forms cap their fields at, as the schemas here do. */
export const SPENDING_TEXT_MAX = {
  description: 200,
  /** A name the owner goes by in statements (settings). */
  ownName: 80,
  payee: 80,
  accountName: 80,
} as const

export const ruleInput = schema(() =>
  z.object({
    field: z.enum(RULE_FIELDS).default("text"),
    op: z.enum(RULE_OPS).default("contains"),
    value: z.string().trim().min(1).max(200),
    direction: z.enum(RULE_DIRECTIONS).default("any"),
    purpose: z.enum(SPLIT_PURPOSES).nullable().optional(),
    categoryId: z.string().nullable().optional(),
    partyId: z.string().nullable().optional(),
    payee: z.string().trim().max(SPENDING_TEXT_MAX.payee).nullable().optional(),
    priority: z.number().int().min(-1000).max(1000).default(0),
  })
)

export type RuleInput = z.output<typeof ruleInput>

export type Rule = RuleInput & {
  id: string
  builtin?: boolean
  /**
   * Set on a stored rule that does not run: its pattern is one the safety
   * check refuses (a backup, or a release before the check, wrote it). It
   * matches nothing until the owner replaces it; nothing rewrites it.
   */
  problem?: "unsafe"
}

/** What a rule or the defaults decided about a line. */
export type Classification = {
  purpose: SplitPurpose
  categoryId: string | null
  partyId: string | null
  payee: string | null
  /** Which rule decided, for explanations in the UI. */
  ruleId: string | null
}

export type ClassifyInput = {
  amountMinor: number
  description: string
  counterparty: string | null
  mcc: string | null
  bankCategory: string | null
}

/**
 * Payment processors behind marketplaces of keys and subscriptions: the
 * rule knows the goods are digital, not what was bought.
 */
export const RESELLERS_RULE = "builtin-resellers"

/**
 * Generic rules that hold for most Russian banks and common merchants.
 * Owner-specific facts (your own name, your parents) are owner rules.
 */
export const BUILTIN_RULES: Rule[] = [
  b(
    "own-1",
    "regex",
    "^(себе из другого банка|между своими счетами|перевод между своими счетами|внутрибанковский перевод между счетами)",
    "any",
    "transfer"
  ),
  b("own-2", "contains", "перевод между счетами", "any", "transfer"),
  b(
    "own-3",
    "regex",
    "^(себе в другой банк|перевод себе|открытие (депозита|вклада)|пополнение (депозита|вклада)|закрытие (депозита|вклада)|возврат (депозита|вклада))",
    "any",
    "transfer"
  ),
  b(
    "cashback-1",
    "regex",
    "^(выплата за операции покупок|кэшбэк|cashback|(начисление|зачисление) кэшбэка)",
    "in",
    "income",
    "cashback"
  ),
  b(
    "interest-1",
    "regex",
    "(выплата проц(ентов|\\.|\\s)|начисление процентов|капитализация)",
    "in",
    "income",
    "interest"
  ),
  b("refund-1", "regex", "^(возврат|возвраты к физику|refund)", "in", "refund"),
  b(
    "fees-1",
    "regex",
    "^(комиссия|плата за (обслуживание|оповещения|уведомления|смс)|abonent fee)",
    "out",
    "fee",
    "fees"
  ),
  b(
    "scooters",
    "regex",
    "(scooters|whoosh|бибибайк|urent|юрент)",
    "out",
    "spend",
    "scooters"
  ),
  b(
    "taxi",
    "regex",
    "(yandex[^a-z]*4121|yandex go|яндекс[ .]?go|uber|citymobil|ситимобил)",
    "out",
    "spend",
    "taxi"
  ),
  b(
    "delivery",
    "regex",
    "(yandex[^a-z]*5814[^a-z]*eda|яндекс[ .]?ед|delivery club|самокат|купер)",
    "out",
    "spend",
    "delivery"
  ),
  b(
    "metro",
    "regex",
    "(метрополитен|metro tpp|мосметро|\\bmetro\\b)",
    "out",
    "spend",
    "public_transport"
  ),
  b(
    "marketplaces",
    "regex",
    "(озон|ozon|wildberries|вайлдберриз|wb pay|яндекс.?маркет)",
    "out",
    "spend",
    "marketplaces"
  ),
  b(
    "groceries",
    "regex",
    "(пятёрочка|пятерочка|перекр[её]сток|дикси|вкусвилл|агроторг|лента|магнит|ашан|азбука вкуса)",
    "out",
    "spend",
    "groceries"
  ),
  b(
    "hosting",
    "regex",
    "(timeweb|аеза|aeza|hetzner|digitalocean|selectel|beget)",
    "out",
    "spend",
    "hosting"
  ),
  b("telegram", "contains", "telegram", "out", "spend", "digital_goods"),
  b(
    "resellers",
    "regex",
    '(нко "?перспектива|нко "?монета|моби\\.?деньги|меп сервисис|вайбстрим|товарищество с ограниченной)',
    "out",
    "spend",
    "digital_goods"
  ),
  b(
    "cash",
    "regex",
    "(снятие в банкомате|выдача наличных|atm)",
    "out",
    "spend",
    "cash"
  ),
  // A person written as "Имя Ф." (how banks show transfers to people).
  b("people", "regex", "^[А-ЯЁ][а-яё]+ [А-ЯЁ]\\.$", "out", "spend", "people"),
  b(
    "people-in",
    "regex",
    "^[А-ЯЁ][а-яё]+ [А-ЯЁ]\\.$",
    "in",
    "income",
    "from_people"
  ),
]

function b(
  id: string,
  op: Rule["op"],
  value: string,
  direction: Rule["direction"],
  purpose: SplitPurpose,
  category?: string
): Rule {
  return {
    id: `builtin-${id}`,
    builtin: true,
    field: "text",
    op,
    value,
    direction,
    purpose,
    categoryId: category ? categoryId(category) : null,
    partyId: null,
    payee: null,
    priority: -100,
  }
}

/** Compiled patterns by source; a long-running server meets only so many. */
const regexCache = new Map<string, RegExp | null>()
const REGEX_CACHE_MAX = 2_000
function compiled(source: string): RegExp | null {
  let found = regexCache.get(source)
  if (found === undefined) {
    // A pattern stored before the check (an old row, a hand-edited backup)
    // that could stall the server matches nothing instead.
    found = isSafePattern(source) ? new RegExp(source, "iu") : null
    if (regexCache.size >= REGEX_CACHE_MAX)
      regexCache.delete(regexCache.keys().next().value!)
    regexCache.set(source, found)
  }
  return found
}

/** Whether a stored rule runs: a refused pattern matches nothing. */
export const ruleRuns = (rule: Pick<Rule, "op" | "value">) =>
  rule.op !== "regex" || compiled(rule.value) !== null

/** A rule ready to test many lines: its value lowered, its pattern compiled. */
type PreparedRule<
  R extends Pick<Rule, "field" | "op" | "value" | "direction">,
> = { rule: R; value: string; pattern: RegExp | null }

function prepareRule<
  R extends Pick<Rule, "field" | "op" | "value" | "direction">,
>(rule: R): PreparedRule<R> {
  return {
    rule,
    value: rule.value.toLocaleLowerCase("ru"),
    pattern: rule.op === "regex" ? compiled(rule.value) : null,
  }
}

/**
 * How much of a description or counterparty a pattern reads. One that
 * passes `isSafePattern` can still take time growing with the square of
 * the text (`\d+x` on a run of digits), and every rule runs over every
 * line on the server's thread; a bank's text fits well within this.
 * `contains` and `equals` take time in step with the text and read all of it.
 */
export const RULE_TEXT_MAX = 256

/** A line's texts, trimmed, lowered and cut once for every rule tested on it. */
class LineTexts {
  private lowered: [string | undefined, string | undefined] = [
    undefined,
    undefined,
  ]
  private cut: [string | undefined, string | undefined] = [undefined, undefined]
  readonly raw: [string, string]
  constructor(line: ClassifyInput) {
    this.raw = [line.description.trim(), (line.counterparty ?? "").trim()]
  }
  lower(i: 0 | 1) {
    return (this.lowered[i] ??= this.raw[i].toLocaleLowerCase("ru"))
  }
  /** What a pattern reads (`RULE_TEXT_MAX`). */
  forPattern(i: 0 | 1) {
    return (this.cut[i] ??= clipText(this.raw[i], RULE_TEXT_MAX))
  }
}

function preparedMatches(
  {
    rule,
    value,
    pattern,
  }: PreparedRule<Pick<Rule, "field" | "op" | "value" | "direction">>,
  line: ClassifyInput,
  texts: LineTexts
): boolean {
  if (rule.direction === "in" && line.amountMinor <= 0) return false
  if (rule.direction === "out" && line.amountMinor >= 0) return false
  const which: (0 | 1)[] =
    rule.field === "description"
      ? [0]
      : rule.field === "counterparty"
        ? [1]
        : [0, 1]
  return which.some((i) => {
    const text = texts.lower(i)
    if (!text) return false
    if (rule.op === "equals") return text === value
    if (rule.op === "contains") return text.includes(value)
    return pattern?.test(texts.forPattern(i)) ?? false
  })
}

export function ruleMatches(
  rule: Pick<Rule, "field" | "op" | "value" | "direction">,
  line: ClassifyInput
): boolean {
  return preparedMatches(prepareRule(rule), line, new LineTexts(line))
}

/**
 * Decides the purpose and category of a new line: owner rules first (by
 * priority), then built-in rules, then the merchant code and the bank's
 * category, then the sign.
 */
export function classify(
  line: ClassifyInput,
  ownerRules: Rule[]
): Classification {
  return compileClassifier(ownerRules)(line)
}

/**
 * `classify` for many lines under the same rules: the rules are sorted,
 * lowered and compiled once, and each line's texts are lowered once.
 */
export function compileClassifier(
  ownerRules: Rule[]
): (line: ClassifyInput) => Classification {
  const rules = [
    ...[...ownerRules].sort((a, b) => b.priority - a.priority),
    ...BUILTIN_RULES,
  ].map(prepareRule)
  return (line) => classifyPrepared(line, rules)
}

function classifyPrepared(
  line: ClassifyInput,
  rules: PreparedRule<Rule>[]
): Classification {
  const texts = new LineTexts(line)
  for (const prepared of rules) {
    if (!preparedMatches(prepared, line, texts)) continue
    const rule = prepared.rule
    const purpose = rule.purpose ?? (line.amountMinor < 0 ? "spend" : "income")
    return {
      purpose,
      categoryId:
        rule.categoryId ??
        (purpose === "spend" ? purchaseCategory(line) : null),
      partyId: rule.partyId ?? null,
      payee: rule.payee ?? null,
      ruleId: rule.id,
    }
  }
  if (line.amountMinor < 0)
    return {
      purpose: "spend",
      categoryId: purchaseCategory(line),
      partyId: null,
      payee: null,
      ruleId: null,
    }
  return {
    purpose: "income",
    categoryId: null,
    partyId: null,
    payee: null,
    ruleId: null,
  }
}

/* -------------------------------- Inputs -------------------------------- */

export const moneyAccountInput = schema(() =>
  z.object({
    name: z.string().trim().min(1).max(SPENDING_TEXT_MAX.accountName),
    kind: z.enum(MONEY_ACCOUNT_KINDS).default("current"),
    institution: z.string().trim().max(80).nullable().optional(),
    currency: currencyCode,
    identifiers: z.array(z.string().trim().min(2).max(40)).max(10).default([]),
  })
)
/** What is left out stays as it is: no default fills it in. */
export const moneyAccountPatch = schema(() =>
  moneyAccountInput.partial().extend({
    kind: z.enum(MONEY_ACCOUNT_KINDS).optional(),
    identifiers: moneyAccountInput.shape.identifiers.unwrap().optional(),
    archived: z.boolean().optional(),
  })
)

export const entryClassifyInput = schema(() =>
  z.object({
    repeatDays: z
      .number()
      .int()
      .min(1)
      .max(3650)
      .nullable()
      .optional()
      .describe(
        "Days between reminders for an unmatched subscription debit. Null stops them."
      ),
    purpose: z.enum(SPLIT_PURPOSES),
    categoryId: z.string().nullable().optional(),
    partyId: z.string().nullable().optional(),
    reimburseById: z.string().nullable().optional(),
    /** A readable name for the line ("NetMonet" for "OOO BANK PAYGINE"). */
    payee: z.string().trim().max(SPENDING_TEXT_MAX.payee).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    /** Also classify similar lines and remember it as a rule. */
    remember: z.enum(["no", "counterparty", "description"]).default("no"),
  })
)

/** One decision for many lines (no rule is created). */
export const bulkClassifyInput = schema(() =>
  z.object({
    ids: z.array(z.string().min(1)).min(1).max(2000),
    purpose: z.enum(SPLIT_PURPOSES),
    categoryId: z.string().nullable().optional(),
    partyId: z.string().nullable().optional(),
    reimburseById: z.string().nullable().optional(),
  })
)

export const manualEntryInput = schema(() =>
  z
    .object({
      /** Where the money left or arrived; a card's own account when omitted. */
      accountId: z.string().min(1).optional(),
      /** The card it was paid with. */
      methodId: z.string().min(1).nullable().optional(),
      occurredOn: isoDate,
      /**
       * The account's currency as the writer knew it, the one the amount was
       * typed in. An empty account's currency can still change; the entry is
       * refused rather than read in another one.
       */
      currency: currencyCode.optional(),
      /** Signed, in the account's currency: spending is negative. */
      amountMinor: z
        .number()
        .int()
        .min(-MAX_MINOR)
        .max(MAX_MINOR)
        .refine((v) => v !== 0, "Amount cannot be zero"),
      /**
       * The merchant's price when it was in another currency than the
       * account's (unsigned; it takes the amount's sign).
       */
      merchantMinor: z
        .number()
        .int()
        .positive()
        .max(MAX_MINOR)
        .nullable()
        .optional(),
      merchantCurrency: currencyCode.nullable().optional(),
      description: z.string().trim().min(1).max(SPENDING_TEXT_MAX.description),
      purpose: z.enum(SPLIT_PURPOSES).optional(),
      categoryId: z.string().nullable().optional(),
      partyId: z.string().nullable().optional(),
      reimburseById: z.string().nullable().optional(),
      budgetId: z.string().min(1).nullable().optional(),
      offBudget: z.boolean().optional(),
      note: z.string().trim().max(500).nullable().optional(),
    })
    .refine((v) => v.accountId || v.methodId, {
      message: "Name the account or the card",
      path: ["accountId"],
    })
    .refine((v) => (v.merchantMinor == null) === (v.merchantCurrency == null), {
      message: "The merchant's price needs both an amount and a currency",
      path: ["merchantCurrency"],
    })
)

/* ------------------------------ Read models ----------------------------- */

export type MoneyAccount = {
  id: string
  name: string
  kind: MoneyAccountKind
  institution: string | null
  currency: CurrencyCode
  identifiers: string[]
  archivedAt: string | null
  entryCount: number
  firstOn: IsoDate | null
  lastOn: IsoDate | null
  /** Sum of posted entries since the first one (no opening balance yet). */
  flowMinor: number
}

export type Category = {
  id: string
  key: string | null
  name: string | null
  parentId: string | null
  kind: CategoryKind
}

export type Split = {
  id: string
  amountMinor: number
  purpose: SplitPurpose
  categoryId: string | null
  partyId: string | null
  transferGroup: string | null
  paymentId: string | null
  /** Who promised to pay this spending back. */
  reimburseById: string | null
  manual: boolean
  /** The rule that classified it; `builtin-shared-bill` marks a friend's share. */
  ruleId: string | null
  /** For a friend's share: the bill split it pays part of. */
  shareOf: string | null
  note: string | null
}

/**
 * A statement line's description made readable, for lists and agents:
 * whitespace folded, account and card numbers cut to their last four
 * digits, tax ids and bank boilerplate dropped. The raw description stays
 * in the ledger untouched.
 */
export function cleanDescription(text: string, mcc?: string | null): string {
  // A card descriptor is read first ("MOSKVA\SHOP 123" → "Shop"); the
  // masking below still applies to what it leaves.
  text = parseCardDescriptor(text, mcc)?.name ?? text
  let s = text.replace(/\s+/g, " ").trim()
  // Alfa-Bank: "Внутрибанковский перевод между счетами, <name>. Со счёта N на счёт M".
  const own =
    /^Внутрибанковский перевод между счетами.*?Со сч[её]т ?а (\d{10,}) на сч[её]т (\d{10,})/i.exec(
      s
    )
  if (own)
    return `Перевод между счетами ··${own[1].slice(-4)} → ··${own[2].slice(-4)}`
  // A tax id says nothing to a person reading the list.
  s = s.replace(/,?\s*ИНН\s*\d{10,12}/gi, "")
  // Account, card and contract numbers: only the last four digits.
  s = s.replace(/\b(?:\d[\d ]{8,}\d)\b/g, (m) => {
    const digits = m.replace(/ /g, "")
    return digits.length >= 10 ? `··${digits.slice(-4)}` : m
  })
  s = s.replace(/\s+([,.])/g, "$1").trim()
  // Nothing but a tax id: keep its last four digits, never the whole number.
  return (
    s ||
    text
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\d{10,}/g, (m) => `··${m.slice(-4)}`)
  )
}

/** What a line is called in lists: the name given to it, or a clean description. */
export const entryTitle = (e: {
  payee: string | null
  counterparty: string | null
  description: string
  mcc?: string | null
}) =>
  e.payee ??
  (e.counterparty ? cleanDescription(e.counterparty) : null) ??
  cleanDescription(e.description, e.mcc)

export type Entry = {
  id: string
  accountId: string
  occurredOn: IsoDate
  occurredAt: string | null
  postedOn: IsoDate | null
  state: EntryState
  amountMinor: number
  currency: CurrencyCode
  /** The merchant's price in another currency, signed like the amount. */
  merchantMinor: number | null
  merchantCurrency: CurrencyCode | null
  /** The card it was paid with, when known. */
  methodId: string | null
  description: string
  counterparty: string | null
  mcc: string | null
  bankCategory: string | null
  cashbackMinor: number | null
  payee: string | null
  /** What lists show: `payee`, the counterparty or a clean description. */
  title: string
  note: string | null
  importId: string | null
  /** The budget the owner assigned the line to; null lets rules decide. */
  budgetId: string | null
  /** Left out of every budget. */
  repeatDays?: number | null
  offBudget: boolean
  splits: Split[]
}

/* ------------------------------- Summaries ------------------------------ */

export type SpendingTotals = {
  /** Everyday spending: `spend` and `fee` net of refunds. */
  everydayMinor: number
  /** Subscription charges from statements plus unmatched ledger payments. */
  subscriptionsMinor: number
  incomeMinor: number
  /** Money moved between own accounts (shown, never counted). */
  transfersMinor: number
  reimbursedMinor: number
  lentMinor: number
  /** Part of everyday spending someone promised to pay back. */
  reimbursableMinor: number
  byCategory: Record<string, number>
  incomeByParty: Record<string, number>
  incomeByCategory: Record<string, number>
  /** Each income once: `party:<id>` when a payer is known, else `category:<id>`. */
  incomeBySource: Record<string, number>
}

export const emptyTotals = (): SpendingTotals => ({
  everydayMinor: 0,
  subscriptionsMinor: 0,
  incomeMinor: 0,
  transfersMinor: 0,
  reimbursedMinor: 0,
  lentMinor: 0,
  reimbursableMinor: 0,
  byCategory: {},
  incomeByParty: {},
  incomeByCategory: {},
  incomeBySource: {},
})

type Convert = (
  amountMinor: number,
  currency: CurrencyCode,
  day: IsoDate
) => number | null

/**
 * Totals per month in one currency. Each split counts once by purpose;
 * transfers and adjustments are never spending. Ledger payments that no
 * statement line was matched to are added to subscriptions, so a charge
 * paid from an account without statements is not lost and a matched one is
 * not counted twice.
 */
export function spendingByMonth(input: {
  everydayBudgetIds?: ReadonlySet<string>
  entries: Entry[]
  /** Paid subscription payments: id, day, amount, currency, kind. */
  payments: {
    id: string
    paidOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    refund: boolean
  }[]
  /** Payments matched to bank lines anywhere (also outside `entries`). */
  allocated?: Set<string>
  convert: Convert
}): {
  months: Map<string, SpendingTotals>
  missingRates: number
  /** Lines without a rate, per month. */
  missingByMonth: Map<string, number>
} {
  const missingByMonth = new Map<string, number>()
  const miss = (day: IsoDate) => {
    const key = monthKey(day)
    missingByMonth.set(key, (missingByMonth.get(key) ?? 0) + 1)
  }
  const months = new Map<string, SpendingTotals>()
  let missingRates = 0
  const allocated = new Set<string>(input.allocated ?? [])
  const bucket = (day: IsoDate) => {
    const key = monthKey(day)
    let t = months.get(key)
    if (!t) months.set(key, (t = emptyTotals()))
    return t
  }
  const add = (record: Record<string, number>, key: string, value: number) => {
    record[key] = (record[key] ?? 0) + value
  }

  for (const entry of input.entries) {
    if (entry.state !== "posted") continue
    for (const split of entry.splits) {
      if (split.paymentId) allocated.add(split.paymentId)
      // Adjustments and money arriving from another own account count
      // nowhere: a missing rate for them leaves no total incomplete.
      if (
        split.purpose === "adjustment" ||
        (split.purpose === "transfer" && split.amountMinor >= 0)
      )
        continue
      const value = input.convert(
        split.amountMinor,
        entry.currency,
        entry.occurredOn
      )
      if (value === null) {
        missingRates += 1
        miss(entry.occurredOn)
        continue
      }
      const t = bucket(entry.occurredOn)
      // Outflows are negative; spending totals are positive numbers.
      const out = -value
      const category = split.categoryId ?? "uncategorized"
      const everyday =
        split.purpose === "subscription" &&
        !split.paymentId &&
        entry.budgetId &&
        input.everydayBudgetIds?.has(entry.budgetId)
      switch (everyday ? "spend" : split.purpose) {
        case "spend":
        case "fee":
          t.everydayMinor += out
          add(t.byCategory, category, out)
          if (split.reimburseById) t.reimbursableMinor += out
          break
        case "refund":
          // A refund lowers the spending it returns, and what someone was
          // to pay back of it.
          if (split.paymentId) t.subscriptionsMinor += out
          else {
            t.everydayMinor += out
            add(t.byCategory, category, out)
            if (split.reimburseById) t.reimbursableMinor += out
          }
          break
        case "subscription":
          t.subscriptionsMinor += out
          break
        case "income":
          t.incomeMinor += value
          add(t.incomeByParty, split.partyId ?? "none", value)
          add(t.incomeByCategory, split.categoryId ?? "uncategorized", value)
          add(
            t.incomeBySource,
            split.partyId
              ? `party:${split.partyId}`
              : `category:${split.categoryId ?? "uncategorized"}`,
            value
          )
          break
        case "transfer":
          if (value < 0) t.transfersMinor += out
          break
        case "reimbursement":
          t.reimbursedMinor += value
          break
        case "receivable":
          t.lentMinor += out
          break
      }
    }
  }

  for (const p of input.payments) {
    if (allocated.has(p.id)) continue
    const value = input.convert(p.amountMinor, p.currency, p.paidOn)
    if (value === null) {
      missingRates += 1
      miss(p.paidOn)
      continue
    }
    bucket(p.paidOn).subscriptionsMinor += p.refund ? -value : value
  }
  return { months, missingRates, missingByMonth }
}

/* ----------------------------- Recurring ------------------------------ */

const DIGITAL = new Set([
  "cat-digital_goods",
  "cat-hosting",
  "cat-connectivity",
])

export type RecurringCharge = {
  /** An opaque id for the merchant; two merchants can share a name. */
  key: string
  name: string
  count: number
  months: number
  lastOn: IsoDate
  averageMinor: number
  currency: CurrencyCode
  categoryId: string | null
}

/** One merchant's digital charges within one month (see recurringCharges). */
export type RecurringPart = {
  count: number
  /** Money spent, positive, in the lines' currency. */
  totalMinor: number
  /** The earliest charge of the month, which names the group. */
  firstOn: IsoDate
  firstId: string
  /** The latest charge of the month, which the group is shown as. */
  lastOn: IsoDate
  name: string
  currency: CurrencyCode
  categoryId: string | null
}

/**
 * Digital charges not tracked as subscriptions, grouped by merchant, per
 * month. Months are additive, so a period's recurring charges are merged
 * from cached months instead of read line by line.
 */
export function recurringParts(
  entries: Entry[]
): Map<string, Map<string, RecurringPart>> {
  const out = new Map<string, Map<string, RecurringPart>>()
  for (const e of entries) {
    const s = e.splits[0]
    if (
      e.state !== "posted" ||
      !s ||
      s.purpose !== "spend" ||
      s.paymentId ||
      e.amountMinor >= 0
    )
      continue
    if (!(s.categoryId && DIGITAL.has(s.categoryId))) continue
    // One shop written from two cities is one shop; two contracts ending
    // in the same four digits are two charges.
    const name =
      e.payee?.trim().toLocaleLowerCase("ru") ?? merchantKey(e.description)
    const key = `${e.currency}|${name}`
    const month = monthKey(e.occurredOn)
    let groups = out.get(month)
    if (!groups) out.set(month, (groups = new Map()))
    const part = groups.get(key)
    const shown = e.payee ?? cleanDescription(e.description, e.mcc)
    if (!part) {
      groups.set(key, {
        count: 1,
        totalMinor: -e.amountMinor,
        firstOn: e.occurredOn,
        firstId: e.id,
        lastOn: e.occurredOn,
        name: shown,
        currency: e.currency,
        categoryId: s.categoryId,
      })
      continue
    }
    part.count += 1
    part.totalMinor -= e.amountMinor
    // The first line of the latest day names it, as lines come newest
    // first; the earliest line of all gives the group its id.
    if (e.occurredOn > part.lastOn) {
      part.lastOn = e.occurredOn
      part.name = shown
      part.categoryId = s.categoryId
    }
    if (
      e.occurredOn < part.firstOn ||
      (e.occurredOn === part.firstOn && e.id < part.firstId)
    ) {
      part.firstOn = e.occurredOn
      part.firstId = e.id
    }
  }
  return out
}

/**
 * Charges that look like subscriptions the ledger does not track yet: the
 * same merchant, in a digital category, in at least two different months.
 */
export function recurringCharges(entries: Entry[]): RecurringCharge[] {
  return mergeRecurring(recurringParts(entries).values())
}

/**
 * The same, from months counted apart: months are additive, so a period
 * merges the months a cache already holds (see RecurringPart).
 */
export function mergeRecurring(
  months: Iterable<Map<string, RecurringPart>>
): RecurringCharge[] {
  const merged = new Map<string, RecurringPart & { months: number }>()
  for (const groups of months)
    for (const [key, part] of groups) {
      const into = merged.get(key)
      if (!into) {
        merged.set(key, { ...part, months: 1 })
        continue
      }
      into.count += part.count
      into.months += 1
      into.totalMinor += part.totalMinor
      if (part.lastOn > into.lastOn) {
        into.lastOn = part.lastOn
        into.name = part.name
        into.categoryId = part.categoryId
      }
      if (
        part.firstOn < into.firstOn ||
        (part.firstOn === into.firstOn && part.firstId < into.firstId)
      ) {
        into.firstOn = part.firstOn
        into.firstId = part.firstId
      }
    }
  // Ranked by the money spent, exactly: an average rounded to minor units
  // times the count can tie or swap two merchants that differ.
  const totals = new Map(
    [...merged.values()].map((r) => [r.firstId, r.totalMinor])
  )
  return [...merged.values()]
    .filter((r) => r.months >= 2)
    .map((r) => ({
      // The group's earliest line in view: unique, unchanged by newer
      // charges, and it reveals nothing the line itself does not.
      key: r.firstId,
      name: r.name,
      count: r.count,
      months: r.months,
      lastOn: r.lastOn,
      averageMinor: Math.round(r.totalMinor / r.count),
      currency: r.currency,
      categoryId: r.categoryId,
    }))
    .sort(
      (a, b) =>
        totals.get(b.key)! - totals.get(a.key)! ||
        compare(b.lastOn, a.lastOn) ||
        compare(a.key, b.key)
    )
}

/* ------------------------------ Shared bills ----------------------------- */

/** Where friends typically send their share after you paid for everyone. */
const SHARED_BILL = new Set([
  "cat-restaurants",
  "cat-fast_food",
  "cat-delivery",
  "cat-groceries",
  "cat-fun",
  "cat-taxi",
  "cat-other",
])
/** How many days after the bill a share usually arrives. */
export const SHARED_BILL_DAYS = 3

/**
 * Money from a person shortly after you paid a bigger bill (café, delivery,
 * taxi) is most likely their share of it: it lowers that spending instead
 * of counting as income. Several shares can go to one bill as long as they
 * stay below it. Returns [share, bill] pairs.
 */
export function matchSharedBills(
  shares: {
    id: string
    occurredOn: IsoDate
    /** Positive: money a friend sent. */
    amountMinor: number
    currency: CurrencyCode
  }[],
  bills: {
    id: string
    occurredOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    categoryId: string | null
    /** Already taken by shares not passed in (a scoped matching pass). */
    takenMinor?: number
  }[]
): [string, string][] {
  // Only bills of a sharable kind can take a share. Per currency, ordered so
  // that walking back from a day meets the latest day first, then the larger
  // bill, then the smaller id (independent of query row order).
  type Bill = { id: string; day: number; amountMinor: number }
  const left = new Map<string, number>()
  const byCurrency = new Map<string, Bill[]>()
  for (const b of bills) {
    if (!b.categoryId || !SHARED_BILL.has(b.categoryId)) continue
    left.set(b.id, -b.amountMinor - (b.takenMinor ?? 0))
    const bill = {
      id: b.id,
      day: dayNumber(b.occurredOn),
      amountMinor: b.amountMinor,
    }
    const list = byCurrency.get(b.currency)
    if (list) list.push(bill)
    else byCurrency.set(b.currency, [bill])
  }
  for (const list of byCurrency.values())
    list.sort(
      (a, b) =>
        a.day - b.day || b.amountMinor - a.amountMinor || compare(b.id, a.id)
    )
  const result: [string, string][] = []
  for (const share of [...shares].sort((a, b) =>
    compare(a.occurredOn, b.occurredOn)
  )) {
    const list = byCurrency.get(share.currency)
    if (!list) continue
    const day = dayNumber(share.occurredOn)
    // The last bill on or before the share's day, then back in time.
    let i = upperBound(list, day) - 1
    for (; i >= 0 && list[i].day >= day - SHARED_BILL_DAYS; i--)
      if (left.get(list[i].id)! > share.amountMinor) break
    if (i < 0 || list[i].day < day - SHARED_BILL_DAYS) continue
    const bill = list[i]
    left.set(bill.id, left.get(bill.id)! - share.amountMinor)
    result.push([share.id, bill.id])
  }
  return result
}

/** The first index whose day is after `day`, in a list sorted by day. */
function upperBound(list: { day: number }[], day: number) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].day <= day) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The first index whose day is not before `day`, in a list sorted by day. */
function lowerBound(list: { day: number }[], day: number) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].day < day) lo = mid + 1
    else hi = mid
  }
  return lo
}

/* ------------------------------- Matching ------------------------------- */

/** Days apart two legs of a transfer may be booked. */
export const TRANSFER_WINDOW_DAYS = 3
/** Days between a ledger payment and its bank charge. */
export const PAYMENT_WINDOW_DAYS = 3

export type TransferCandidate = {
  id: string
  accountId: string
  occurredOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  flagged: boolean
}

/**
 * Pairs the two legs of transfers between own accounts: opposite amounts
 * in the same currency, different accounts, within a few days. At least one
 * leg must be flagged as a transfer, so ordinary income is never mistaken
 * for one. Matching is global, not first-come: pairs where both legs are
 * flagged win, then the closest days, so an earlier transfer cannot steal
 * a later one's partner.
 */
export function pairTransfers(lines: TransferCandidate[]): [string, string][] {
  // Inflows by currency, amount and day: each outflow looks up the few days
  // around its own instead of every inflow of its amount.
  const inflows = new Map<string, TransferCandidate[]>()
  const key = (currency: string, amount: number, day: number) =>
    `${currency}|${amount}|${day}`
  for (const y of lines) {
    if (y.amountMinor <= 0) continue
    const k = key(y.currency, y.amountMinor, dayNumber(y.occurredOn))
    const list = inflows.get(k)
    if (list) list.push(y)
    else inflows.set(k, [y])
  }
  const options: {
    out: TransferCandidate
    in: TransferCandidate
    both: boolean
    distance: number
  }[] = []
  for (const x of lines) {
    if (x.amountMinor >= 0) continue
    const day = dayNumber(x.occurredOn)
    for (let d = -TRANSFER_WINDOW_DAYS; d <= TRANSFER_WINDOW_DAYS; d++)
      for (const y of inflows.get(key(x.currency, -x.amountMinor, day + d)) ??
        []) {
        if (y.accountId === x.accountId || !(x.flagged || y.flagged)) continue
        options.push({
          out: x,
          in: y,
          both: x.flagged && y.flagged,
          distance: Math.abs(d),
        })
      }
  }
  options.sort(
    (a, b) =>
      Number(b.both) - Number(a.both) ||
      a.distance - b.distance ||
      compare(a.out.occurredOn, b.out.occurredOn) ||
      compare(a.out.id, b.out.id) ||
      compare(a.in.id, b.in.id)
  )
  const used = new Set<string>()
  const pairs: [string, string][] = []
  for (const o of options) {
    if (used.has(o.out.id) || used.has(o.in.id)) continue
    used.add(o.out.id)
    used.add(o.in.id)
    pairs.push([o.out.id, o.in.id])
  }
  return pairs
}

export type PaymentCandidate = {
  id: string
  paidOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  /** The merchant's price, when the card was charged in another currency. */
  faceAmountMinor?: number | null
  faceCurrency?: CurrencyCode | null
  /** The card it was paid with, and the account that card draws on. */
  methodId?: string | null
  methodAccountId: string | null
  /** Held by another line through a guess: only an exact charge takes it. */
  weak?: boolean
}

/**
 * How a line resembles the charge a payment records, strongest first:
 * - `amount`: the same money left the account, in its currency;
 * - `merchant`: the payment was written in the merchant's currency, at the
 *   line's original amount (sure on its own, but on a card charged in
 *   another currency the payment still lacks the bank's figure);
 * - `price`: the payment's face value is the line's merchant price, a
 *   guess (the payment holds the rate's estimate).
 */
export function paymentFitsLine(
  p: Pick<
    PaymentCandidate,
    "amountMinor" | "currency" | "faceAmountMinor" | "faceCurrency"
  >,
  line: {
    amountMinor: number
    currency: CurrencyCode
    merchantMinor?: number | null
    merchantCurrency?: CurrencyCode | null
  }
): "amount" | "merchant" | "price" | null {
  if (
    p.currency === line.currency &&
    p.amountMinor === Math.abs(line.amountMinor)
  )
    return "amount"
  // Without the merchant's own figure there is nothing more to compare.
  if (line.merchantMinor == null || line.merchantMinor === 0) return null
  const merchant = Math.abs(line.merchantMinor)
  if (
    !!line.merchantCurrency &&
    p.currency === line.merchantCurrency &&
    p.amountMinor === merchant
  )
    return "merchant"
  if (
    !!line.merchantCurrency &&
    p.faceCurrency === line.merchantCurrency &&
    p.faceAmountMinor === merchant
  )
    return "price"
  return null
}

/** Categories a subscription charge can carry before it is matched. */
export const SUBSCRIPTION_LIKE = DIGITAL
/**
 * Categories a bank's label gives streaming services and courses: such a
 * label alone does not rule out a subscription charge.
 */
export const LABEL_FITS_SUBSCRIPTION = new Set(["cat-fun", "cat-education"])

/** "Miscellaneous services", where processors file what fits nowhere. */
const MISC_SERVICES_MCC = "7299"

/**
 * Whether a line is filed under services by nothing but that code. It says
 * so little that a payment of exactly the line's amount may explain it,
 * though only as a guess for the owner to confirm.
 */
export function vagueService(
  split: { manual: boolean; categoryId: string | null; ruleId: string | null },
  entry: {
    description: string
    mcc: string | null
    bankCategory: string | null
  }
): boolean {
  return (
    !split.manual &&
    !split.ruleId &&
    split.categoryId === "cat-services" &&
    effectiveMcc(entry) === MISC_SERVICES_MCC &&
    // A bank that calls it a salon or a café does say something.
    [null, "cat-services"].includes(categoryForBank(entry.bankCategory))
  )
}

/**
 * Whether the bank's label names a purchase that cannot be a subscription
 * charge ("Супермаркеты"), whatever the sign: a refund of groceries is no
 * refund of a subscription.
 */
export function labelRulesOutSubscription(entry: {
  bankCategory: string | null
}): boolean {
  const category = categoryForBank(entry.bankCategory)
  return (
    category !== null &&
    !SUBSCRIPTION_LIKE.has(category) &&
    !LABEL_FITS_SUBSCRIPTION.has(category)
  )
}

/**
 * Matches bank outflows to ledger payments with the same amount and
 * currency within a few days, one to one, closest day first. A payment tied
 * to a card of another account is not matched.
 */
export function matchPayments(
  outflows: {
    id: string
    accountId: string
    occurredOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    merchantMinor?: number | null
    merchantCurrency?: CurrencyCode | null
    /** The card the bank names on the line, when known. */
    methodId?: string | null
    /** Held by a guess on the price: only an exact amount takes it. */
    weak?: boolean
    /**
     * Filed under a code that says nothing (`vagueService`): takes only an
     * exact amount no other line wanted, always as a guess.
     */
    vague?: boolean
  }[],
  payments: PaymentCandidate[]
): [lineId: string, paymentId: string, doubtful: boolean][] {
  type Line = (typeof outflows)[number] & { day: number; at: number }
  type Payment = PaymentCandidate & { day: number }
  const used = new Set<string>()
  const taken = new Set<string>()
  const result: [string, string, boolean][] = []
  const near = (line: Line, p: Payment) =>
    // Outflows only: a credit is passed in with its sign turned.
    line.amountMinor < 0 &&
    Math.abs(p.day - line.day) <= PAYMENT_WINDOW_DAYS &&
    (p.methodAccountId === null || p.methodAccountId === line.accountId) &&
    // Two known cards that differ are two different charges.
    !(p.methodId && line.methodId && p.methodId !== line.methodId)
  const sorted: Line[] = outflows
    .map((l, at) => ({ ...l, day: dayNumber(l.occurredOn), at }))
    .sort((a, b) => compare(a.occurredOn, b.occurredOn) || a.at - b.at)

  // Payments by the money they hold (`amount` and `merchant` likenesses
  // compare it) and by their face value (`price`), each list by day.
  const push = <T extends { day: number }>(
    map: Map<string, T[]>,
    key: string,
    item: T
  ) => {
    const list = map.get(key)
    if (list) list.push(item)
    else map.set(key, [item])
  }
  const byMoney = new Map<string, Payment[]>()
  const byFace = new Map<string, Payment[]>()
  for (const p of payments) {
    const payment = { ...p, day: dayNumber(p.paidOn) }
    push(byMoney, `${p.currency}|${p.amountMinor}`, payment)
    if (p.faceCurrency && p.faceAmountMinor != null)
      push(byFace, `${p.faceCurrency}|${p.faceAmountMinor}`, payment)
  }
  // Lines by their own money and by the merchant's, for the rivals check.
  const linesByMoney = new Map<string, Line[]>()
  const linesByMerchant = new Map<string, Line[]>()
  for (const line of sorted) {
    push(linesByMoney, `${line.currency}|${Math.abs(line.amountMinor)}`, line)
    if (line.merchantMinor && line.merchantCurrency)
      push(
        linesByMerchant,
        `${line.merchantCurrency}|${Math.abs(line.merchantMinor)}`,
        line
      )
  }
  for (const map of [byMoney, byFace, linesByMoney, linesByMerchant])
    for (const list of map.values()) list.sort((a, b) => a.day - b.day)
  /** Items of a day-sorted list within the payment window of a day. */
  function* around<T extends { day: number }>(
    list: T[] | undefined,
    day: number
  ) {
    if (!list) return
    for (
      let i = lowerBound(list, day - PAYMENT_WINDOW_DAYS);
      i < list.length && list[i].day <= day + PAYMENT_WINDOW_DAYS;
      i++
    )
      yield list[i]
  }
  const rank = { amount: 0, merchant: 1, price: 2 } as const

  // The bank's own figure first, then the merchant's amount a payment was
  // written in, then a face value: a weaker likeness must not take a
  // payment from the line that charged exactly that. A line held by a
  // guess gives way only to the exact charge. A line that says nothing about
  // itself comes last and is no rival to one that does.
  for (const [by, vague] of [
    ["amount", false],
    ["merchant", false],
    ["price", false],
    ["amount", true],
  ] as const)
    for (const line of sorted) {
      if (
        !!line.vague !== vague ||
        taken.has(line.id) ||
        (by !== "amount" && line.weak)
      )
        continue
      const merchant =
        line.merchantMinor && line.merchantCurrency
          ? `${line.merchantCurrency}|${Math.abs(line.merchantMinor)}`
          : null
      const pool =
        by === "amount"
          ? byMoney.get(`${line.currency}|${Math.abs(line.amountMinor)}`)
          : merchant === null
            ? undefined
            : (by === "merchant" ? byMoney : byFace).get(merchant)
      const options: Payment[] = []
      for (const p of around(pool, line.day))
        if (
          !used.has(p.id) &&
          !(p.weak && (line.weak || line.vague || by !== "amount")) &&
          near(line, p) &&
          paymentFitsLine(p, line) === by
        )
          options.push(p)
      if (!options.length) continue
      options.sort(
        (a, b) =>
          Math.abs(a.day - line.day) - Math.abs(b.day - line.day) ||
          compare(a.id, b.id)
      )
      const chosen = options[0]
      used.add(chosen.id)
      taken.add(line.id)
      // A guess, not a certainty: the line had another payment to choose
      // from, the payment would also fit another line, or only the price
      // agrees. The owner decides.
      // Another line resembling the payment only more loosely is no rival.
      const rival = (others: Line[] | undefined) => {
        for (const other of around(others, chosen.day)) {
          if (other === line || (other.vague && !line.vague)) continue
          if (!near(other, chosen)) continue
          const fit = paymentFitsLine(chosen, other)
          if (fit !== null && rank[fit] <= rank[by]) return true
        }
        return false
      }
      const money = `${chosen.currency}|${chosen.amountMinor}`
      const doubtful =
        vague ||
        options.length > 1 ||
        by === "price" ||
        rival(linesByMoney.get(money)) ||
        (by === "merchant" && rival(linesByMerchant.get(money)))
      result.push([line.id, chosen.id, doubtful])
    }
  return result
}
