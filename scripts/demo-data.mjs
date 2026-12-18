#!/usr/bin/env node
// Writes a synthetic Dues backup (dues.ledger JSON) for demos, screenshots
// and tests: a made-up person with subscriptions, everyday spending, own
// transfers, a friend's share and an employer paying work tools back.
// Deterministic: the same date gives the same file. Nothing here is real.
//
//   node scripts/demo-data.mjs > demo.json
//   node dist/server/cli.mjs import demo.json --apply

const today = process.argv[2] ?? new Date().toISOString().slice(0, 10)

// mulberry32: a small seeded PRNG so the demo is stable.
let seed = 20261120
const rand = () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a, b) => Math.round(a + rand() * (b - a))
const pick = (list) => list[Math.floor(rand() * list.length)]

const iso = (d) => d.toISOString().slice(0, 10)
const day = (y, m, d) => iso(new Date(Date.UTC(y, m, Math.min(d, 28))))
const [ty, tm] = today.split("-").map(Number)
const months = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.UTC(ty, tm - 1 - (13 - i), 1))
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() }
})
const addMonth = (date) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1)
  return iso(d)
}

// ------------------------------- Subscriptions -------------------------------

const services = [
  {
    id: "demo-claude",
    name: "Claude",
    website: "https://claude.ai",
    category: "AI",
    icon: "si:claude",
  },
  {
    id: "demo-chatgpt",
    name: "ChatGPT",
    website: "https://chatgpt.com",
    category: "AI",
  },
  {
    id: "demo-cursor",
    name: "Cursor",
    website: "https://cursor.com",
    category: "Developer tools",
    icon: "si:cursor",
  },
  {
    id: "demo-copilot",
    name: "GitHub Copilot",
    website: "https://github.com",
    category: "Developer tools",
    icon: "si:githubcopilot",
  },
  {
    id: "demo-spotify",
    name: "Spotify",
    website: "https://spotify.com",
    category: "Music",
    icon: "si:spotify",
  },
  {
    id: "demo-netflix",
    name: "Netflix",
    website: "https://netflix.com",
    category: "Video",
    icon: "si:netflix",
  },
  {
    id: "demo-icloud",
    name: "iCloud+",
    website: "https://icloud.com",
    category: "Cloud",
    icon: "si:icloud",
  },
  {
    id: "demo-figma",
    name: "Figma",
    website: "https://figma.com",
    category: "Design",
    icon: "si:figma",
  },
].map((s) => ({ color: null, notes: null, graceDays: null, icon: null, ...s }))

const plans = [
  {
    id: "demo-claude-pro",
    serviceId: "demo-claude",
    name: "Pro",
    rank: 10,
    priceMinor: 1800,
    currency: "EUR",
  },
  {
    id: "demo-claude-max",
    serviceId: "demo-claude",
    name: "Max 5x",
    rank: 20,
    priceMinor: 9000,
    currency: "EUR",
  },
  {
    id: "demo-chatgpt-plus",
    serviceId: "demo-chatgpt",
    name: "Plus",
    rank: 10,
    priceMinor: 2300,
    currency: "EUR",
  },
  {
    id: "demo-cursor-pro",
    serviceId: "demo-cursor",
    name: "Pro",
    rank: 10,
    priceMinor: 2000,
    currency: "USD",
  },
  {
    id: "demo-spotify-family",
    serviceId: "demo-spotify",
    name: "Family",
    rank: 10,
    priceMinor: 1799,
    currency: "EUR",
  },
  {
    id: "demo-netflix-standard",
    serviceId: "demo-netflix",
    name: "Standard",
    rank: 10,
    priceMinor: 1399,
    currency: "EUR",
  },
  {
    id: "demo-icloud-200",
    serviceId: "demo-icloud",
    name: "200 GB",
    rank: 10,
    priceMinor: 299,
    currency: "EUR",
  },
  {
    id: "demo-figma-pro",
    serviceId: "demo-figma",
    name: "Professional",
    rank: 10,
    priceMinor: 1500,
    currency: "EUR",
  },
]

const methods = [
  {
    id: "demo-card-main",
    label: "Main card",
    kind: "card",
    institution: "Demo Bank",
    last4: "4242",
    currency: "EUR",
    accountId: "demo-acc-main",
    archivedAt: null,
  },
  {
    id: "demo-card-travel",
    label: "Travel card",
    kind: "card",
    institution: "Demo Neo",
    last4: "5555",
    currency: "USD",
    accountId: null,
    archivedAt: null,
  },
]
const parties = [
  {
    id: "demo-employer",
    name: "Employer",
    currency: "EUR",
    note: "Work tools are paid back monthly",
    archivedAt: null,
  },
]

const accounts = [
  {
    id: "demo-claude-main",
    serviceId: "demo-claude",
    label: "alex@example.com",
    renewal: "auto",
    defaultMethodId: "demo-card-main",
  },
  {
    id: "demo-chatgpt-main",
    serviceId: "demo-chatgpt",
    label: "alex@example.com",
    renewal: "auto",
    defaultMethodId: "demo-card-main",
  },
  {
    id: "demo-cursor-work",
    serviceId: "demo-cursor",
    label: "alex@work.example",
    renewal: "auto",
    defaultMethodId: "demo-card-travel",
    reimburseById: "demo-employer",
  },
  {
    id: "demo-copilot-work",
    serviceId: "demo-copilot",
    label: "alex-codes",
    renewal: "auto",
    intervalUnit: "year",
    defaultMethodId: "demo-card-travel",
    reimburseById: "demo-employer",
  },
  {
    id: "demo-spotify-family",
    serviceId: "demo-spotify",
    label: "Family plan",
    renewal: "auto",
    defaultMethodId: "demo-card-main",
  },
  {
    id: "demo-netflix-home",
    serviceId: "demo-netflix",
    label: "Home",
    renewal: "auto",
    defaultMethodId: "demo-card-main",
  },
  {
    id: "demo-icloud-main",
    serviceId: "demo-icloud",
    label: "Apple ID",
    renewal: "auto",
    defaultMethodId: "demo-card-main",
  },
  {
    id: "demo-figma-main",
    serviceId: "demo-figma",
    label: "alex@example.com",
    renewal: "off",
    defaultMethodId: "demo-card-main",
  },
].map((a) => ({
  login: null,
  intervalUnit: "month",
  intervalCount: 1,
  notes: null,
  kycVerified: false,
  banned: false,
  bannedOn: null,
  archivedAt: null,
  reimburseById: null,
  ...a,
}))

const payments = []
let n = 0
const pay = (accountId, planId, paidOn, amountMinor, currency, extra = {}) => {
  const p = {
    id: `demo-pay-${++n}`,
    accountId,
    planId,
    kind: "subscription",
    status: "paid",
    paidOn,
    amountMinor,
    currency,
    seats: 1,
    source: "demo",
    note: null,
    ...extra,
  }
  payments.push(p)
  return p
}
const usd = 0.92 // the demo's fixed USD → EUR rate for bank lines
months.forEach(({ y, m }, i) => {
  const last = i === months.length - 1
  if (!last || Number(today.slice(8, 10)) >= 5)
    pay(
      "demo-claude-main",
      i < 6 ? "demo-claude-pro" : "demo-claude-max",
      day(y, m, 5),
      i < 6 ? 1800 : 9000,
      "EUR",
      { methodId: "demo-card-main" }
    )
  if (i >= 3)
    pay("demo-chatgpt-main", "demo-chatgpt-plus", day(y, m, 12), 2300, "EUR", {
      methodId: "demo-card-main",
    })
  // Priced in dollars, charged to the euro card: the bank's euros are the
  // amount, the dollar price its face value.
  pay(
    "demo-cursor-work",
    "demo-cursor-pro",
    day(y, m, 18),
    Math.round(2000 * usd),
    "EUR",
    {
      methodId: "demo-card-main",
      reimburseById: "demo-employer",
      faceAmountMinor: 2000,
      faceCurrency: "USD",
    }
  )
  pay("demo-spotify-family", "demo-spotify-family", day(y, m, 2), 1799, "EUR", {
    methodId: "demo-card-main",
  })
  pay(
    "demo-netflix-home",
    "demo-netflix-standard",
    day(y, m, 21),
    1399,
    "EUR",
    { methodId: "demo-card-main" }
  )
  pay("demo-icloud-main", "demo-icloud-200", day(y, m, 9), 299, "EUR", {
    methodId: "demo-card-main",
  })
  if (i < 6)
    pay("demo-figma-main", "demo-figma-pro", day(y, m, 15), 1500, "EUR", {
      methodId: "demo-card-main",
    })
  if (i === 2)
    pay("demo-copilot-work", null, day(y, m, 3), 10000, "USD", {
      methodId: "demo-card-travel",
      reimburseById: "demo-employer",
      periodStart: day(y, m, 3),
      periodEnd: day(y + 1, m, 3),
    })
})
for (const p of payments)
  if (p.paidOn > today) payments.splice(payments.indexOf(p), 1)

// Work tools: two requests paid back by one payroll transfer rounded up to
// whole euros (the extra is kept), the rest still to request.
const work = payments
  .filter((p) => p.reimburseById === "demo-employer")
  .slice(0, 3)
const eur = (p) => Math.round(p.amountMinor * usd)
const asked = [work.slice(0, 2), work.slice(2, 3)]
const claims = asked.map((group, i) => ({
  id: `demo-claim-${i + 1}`,
  partyId: "demo-employer",
  currency: "EUR",
  requestedOn: addMonth(group.at(-1).paidOn).slice(0, 8) + "01",
  note: null,
  lines: group.map((p) => ({
    paymentId: p.id,
    splitId: null,
    amountMinor: eur(p),
  })),
  settlements: [],
}))
const paidOn = addMonth(work[2].paidOn).slice(0, 8) + "06"
const owed = claims.map((c) => c.lines.reduce((s, l) => s + l.amountMinor, 0))
const paybacks = [
  {
    id: "demo-payback-1",
    partyId: "demo-employer",
    receivedOn: paidOn,
    amountMinor: Math.ceil((owed[0] + owed[1] + 1) / 100) * 100,
    currency: "EUR",
    note: "Payroll",
    createdClaimId: null,
  },
]
claims.forEach((c, i) =>
  c.settlements.push({
    id: `demo-settle-${i + 1}`,
    paybackId: "demo-payback-1",
    receivedOn: paidOn,
    amountMinor: owed[i],
    sourceMinor: owed[i],
    note: null,
  })
)

// ---------------------------------- Spending ----------------------------------

const moneyAccounts = [
  {
    id: "demo-acc-main",
    name: "Demo Bank · Current",
    kind: "current",
    institution: "Demo Bank",
    currency: "EUR",
    identifiers: ["DE00DEMO0000000001", "*4242"],
    archivedAt: null,
  },
  {
    id: "demo-acc-savings",
    name: "Demo Bank · Savings",
    kind: "savings",
    institution: "Demo Bank",
    currency: "EUR",
    identifiers: ["DE00DEMO0000000002"],
    archivedAt: null,
  },
]
const entries = []
let e = 0
const line = (on, amountMinor, description, split, extra = {}) => {
  const id = `demo-line-${++e}`
  const entry = {
    id,
    accountId: "demo-acc-main",
    methodId: "demo-card-main",
    occurredOn: on,
    occurredAt: null,
    postedOn: on,
    state: "posted",
    amountMinor,
    currency: "EUR",
    merchantMinor: null,
    merchantCurrency: null,
    description,
    counterparty: null,
    mcc: null,
    bankCategory: null,
    bankRef: null,
    cashbackMinor: null,
    payee: null,
    note: null,
    importId: null,
    fingerprint: `demo:${id}`,
    raw: null,
    ...extra,
    splits: [
      {
        id: `${id}-s`,
        amountMinor,
        purpose: "spend",
        categoryId: null,
        partyId: null,
        transferGroup: null,
        paymentId: null,
        reimburseById: null,
        manual: false,
        ruleId: null,
        shareOf: null,
        note: null,
        ...split,
      },
    ],
  }
  if (entry.occurredOn <= today) entries.push(entry)
  return entry
}

const shops = {
  "cat-groceries": ["REWE", "Lidl", "Edeka", "Aldi Süd"],
  "cat-restaurants": [
    "Café Luna",
    "Ramen Ya",
    "Trattoria Nonna",
    "Bäckerei Hoff",
  ],
  "cat-delivery": ["Wolt", "Lieferando"],
  "cat-taxi": ["Bolt", "FreeNow"],
  "cat-marketplaces": ["Amazon", "Zalando"],
}
months.forEach(({ y, m }, i) => {
  line(day(y, m, 1), 320000, "Acme GmbH Salary", {
    purpose: "income",
    categoryId: "cat-salary",
  })
  line(day(y, m, 1), -4900, "Deutschlandticket", {
    categoryId: "cat-public_transport",
  })
  // Money moved to savings: two legs of one transfer, never spending.
  const group = `demo-transfer-${i}`
  line(day(y, m, 2), -50000, "To savings", {
    purpose: "transfer",
    transferGroup: group,
  })
  line(
    day(y, m, 2),
    50000,
    "From current account",
    { purpose: "transfer", transferGroup: group },
    { accountId: "demo-acc-savings", methodId: null }
  )
  for (let k = 0; k < between(8, 12); k++)
    line(
      day(y, m, between(1, 28)),
      -between(900, 6500),
      pick(shops["cat-groceries"]),
      { categoryId: "cat-groceries" }
    )
  for (let k = 0; k < between(3, 6); k++)
    line(
      day(y, m, between(1, 28)),
      -between(450, 3800),
      pick(shops["cat-restaurants"]),
      { categoryId: "cat-restaurants" }
    )
  for (let k = 0; k < between(1, 3); k++)
    line(
      day(y, m, between(1, 28)),
      -between(1500, 3200),
      pick(shops["cat-delivery"]),
      { categoryId: "cat-delivery" }
    )
  for (let k = 0; k < between(0, 2); k++)
    line(
      day(y, m, between(1, 28)),
      -between(900, 2600),
      pick(shops["cat-taxi"]),
      { categoryId: "cat-taxi" }
    )
  if (rand() > 0.4)
    line(
      day(y, m, between(1, 28)),
      -between(1900, 8900),
      pick(shops["cat-marketplaces"]),
      { categoryId: "cat-marketplaces" }
    )
  line(day(y, m, 28), between(120, 900), "Cashback", {
    purpose: "income",
    categoryId: "cat-cashback",
  })
  // Every third month: dinner for four, two friends send their share.
  if (i % 3 === 1) {
    const bill = line(day(y, m, 14), -16800, "Trattoria Nonna", {
      categoryId: "cat-restaurants",
    })
    for (const friend of ["Sam K.", "Lena W."])
      line(day(y, m, 15), 4200, friend, {
        purpose: "refund",
        categoryId: "cat-restaurants",
        ruleId: "builtin-shared-bill",
        shareOf: bill.splits[0].id,
      })
  }
})
// Subscription charges on the main card's statement, linked to their
// payments (counted once). The travel card has no statement here.
for (const p of payments) {
  if (p.methodId !== "demo-card-main") continue
  const eur = p.amountMinor
  const service = services.find(
    (s) => s.id === accounts.find((a) => a.id === p.accountId).serviceId
  )
  line(
    p.paidOn,
    -eur,
    service.name.toUpperCase(),
    { purpose: "subscription", paymentId: p.id },
    p.faceCurrency
      ? {
          merchantMinor: -p.faceAmountMinor,
          merchantCurrency: p.faceCurrency,
          methodId: "demo-card-main",
        }
      : {}
  )
}

const doc = {
  format: "dues.ledger",
  version: 3,
  exportedAt: new Date(`${today}T12:00:00Z`).toISOString(),
  settings: {
    reportingCurrency: "EUR",
    timeZone: "Europe/Berlin",
    spendingCurrency: "EUR",
    ownNames: ["Alex Morgan"],
  },
  services,
  serviceIcons: [],
  plans,
  accounts,
  payments,
  methods,
  parties,
  claims,
  paybacks,
  // A monthly cap on everyday spending, from a year back.
  budgets: [
    {
      id: "demo-budget-everyday",
      name: null,
      partyId: null,
      scope: "everyday",
      currencies: [],
      currency: "EUR",
      amounts: [
        {
          fromMonth: `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}`,
          amountMinor: 150000,
        },
      ],
    },
  ],
  spending: {
    accounts: moneyAccounts,
    categories: [],
    rules: [],
    imports: [],
    entries,
  },
}
process.stdout.write(JSON.stringify(doc, null, 2) + "\n")
