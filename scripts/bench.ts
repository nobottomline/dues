/**
 * Performance check on a large synthetic workspace (no real data):
 *   npx tsx scripts/bench.ts [entries=200000] [payments=0]
 * Times the main API calls a page makes: the first call (a cache may be
 * cold) and the median of 3, plus the uncompressed response size. Lines
 * are spread over six years, as a busy ledger has them; payments over a
 * thousand accounts of two hundred services.
 */
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

process.env.DUES_FX_SYNC = "0"
process.env.DUES_FETCH_ICONS = "0"
const N = Number(process.argv[2] ?? 200_000)
const PAYMENTS = Number(process.argv[3] ?? 0)
const dir = mkdtempSync(join(tmpdir(), "dues-bench-"))
const { openServer } = await import("../server/server")
const { createApp } = await import("../server/app")
const { createOwner } = await import("../server/auth")
try {
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "bench-secret-bench-secret-bench-secret",
  })
  const user = await createOwner(server.auth, {
    name: "Bench",
    username: "bench",
    password: "bench password 1",
  })
  const ws = server.control.createWorkspace(user.id, "Bench", (l) =>
    l.store.updateSettings({ reportingCurrency: "RUB" })
  )
  const ledger = server.workspaces.ledger(ws.id)
  const db = ledger.sqlite

  // Accounts, then N statement lines over the six years back from today.
  const accounts = ["Main card", "Savings", "Metro card"].map((name) =>
    ledger.spending.createAccount({
      name,
      kind: "card",
      currency: "RUB",
      identifiers: [],
    })
  )
  const merchants = [
    ["Perekrestok", "cat-groceries", 5411],
    ["Yandex Go", "cat-taxi", 4121],
    ["Coffee House", "cat-restaurants", 5814],
    ["Pharmacy 36.6", null, 5912],
    ["Ozon", null, 5399],
    ["Example Host", "cat-hosting", 4816],
  ] as const
  const insertEntry = db.prepare(
    `insert into entries (id, account_id, occurred_on, amount_minor, currency, description, mcc, fingerprint, state)
     values (?, ?, ?, ?, 'RUB', ?, ?, ?, 'posted')`
  )
  const insertSplit = db.prepare(
    `insert into splits (id, entry_id, amount_minor, purpose, category_id) values (?, ?, ?, ?, ?)`
  )
  const today = new Date()
  const DAYS = 6 * 365
  const t0 = performance.now()
  db.transaction(() => {
    for (let i = 0; i < N; i++) {
      const day = new Date(
        today.getTime() - Math.floor((i * DAYS) / N) * 86_400_000
      )
      const on = day.toISOString().slice(0, 10)
      const [name, category, mcc] = merchants[i % merchants.length]
      const amount = -((i * 7919) % 500000) - 1000
      const id = randomUUID()
      const income = i % 97 === 0
      insertEntry.run(
        id,
        accounts[i % 3].id,
        on,
        income ? 4_000_000 : amount,
        income ? "Transfer from parents" : name,
        String(mcc),
        `bench-${i}`
      )
      insertSplit.run(
        randomUUID(),
        id,
        income ? 4_000_000 : amount,
        income ? "income" : "spend",
        income ? null : category
      )
    }
  })()
  console.log(`seeded ${N} lines in ${Math.round(performance.now() - t0)} ms`)
  if (PAYMENTS > 0) {
    const t1 = performance.now()
    const seats: string[] = []
    for (let s = 0; s < 200; s++) {
      const service = ledger.store.createService({ name: `Service ${s}` })
      for (let a = 0; a < 5; a++)
        seats.push(
          ledger.store.createAccount({
            serviceId: service.id,
            label: `seat ${a}`,
            intervalUnit: "month",
            intervalCount: 1,
            renewal: "auto",
            kycVerified: false,
            banned: false,
          }).id
        )
    }
    const insertPayment = db.prepare(
      `insert into payments (id, account_id, kind, status, paid_on, amount_minor, currency, period_start, period_end, seats, source)
       values (?, ?, 'subscription', 'paid', ?, ?, 'RUB', ?, ?, 1, 'manual')`
    )
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    db.transaction(() => {
      for (let i = 0; i < PAYMENTS; i++) {
        const start =
          today.getTime() - (Math.floor(i / seats.length) + 1) * 30 * 86_400_000
        insertPayment.run(
          randomUUID(),
          seats[i % seats.length],
          day(start),
          49_900 + (i % 7) * 1_000,
          day(start),
          day(start + 30 * 86_400_000)
        )
      }
    })()
    console.log(
      `seeded ${PAYMENTS} payments in ${Math.round(performance.now() - t1)} ms`
    )
  }
  // As on a server that opens an existing ledger: planner statistics exist.
  const { optimize } = await import("../server/db/client")
  db.exec("analyze")
  optimize(db)

  const app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
  })
  const origin = "http://localhost:5173"
  const login = await app.request("/api/session/password", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ login: "bench", password: "bench password 1" }),
  })
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  const month = today.toISOString().slice(0, 7)
  const monthsBack = (n: number) => {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - n, 1)
    )
    return d.toISOString().slice(0, 7)
  }
  const benchService = ledger.store.createService({ name: "Bench" })
  const benchAccount = ledger.store.createAccount({
    serviceId: benchService.id,
    label: "bench",
    intervalUnit: "month",
    intervalCount: 1,
    renewal: "manual",
    kycVerified: false,
    banned: false,
  })

  async function time(label: string, path: string, init: RequestInit = {}) {
    const runs: number[] = []
    let size = 0
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const res = await app.request(path, {
        ...init,
        headers: { origin, cookie, ...init.headers },
      })
      size = (await res.arrayBuffer()).byteLength
      runs.push(performance.now() - start)
      if (res.status >= 300) {
        // A failed request is not a timing: stop with an error.
        console.error(`${label}: HTTP ${res.status}`)
        process.exitCode = 1
        return
      }
    }
    const first = runs[0]
    runs.sort((a, b) => a - b)
    console.log(
      `${label.padEnd(30)} ${String(Math.round(first)).padStart(6)} ms first ${String(Math.round(runs[1])).padStart(6)} ms median ${(size / 1024).toFixed(0).padStart(7)} KB`
    )
  }

  await time("spending month", `/api/v1/spending?month=${month}&currency=RUB`)
  // Stepping back: a month two years ago (its twelve-month window cold),
  // then the month before it (one more month to count).
  await time(
    "spending past month",
    `/api/v1/spending?month=${monthsBack(24)}&currency=RUB`
  )
  await time(
    "spending month before",
    `/api/v1/spending?month=${monthsBack(25)}&currency=RUB`
  )
  await time(
    "spending past year",
    `/api/v1/spending?month=${monthsBack(48)}&currency=RUB&range=year`
  )
  await time("spending, default currency", `/api/v1/spending?month=${month}`)
  await time(
    "spending year",
    `/api/v1/spending?month=${month}&currency=RUB&range=year`
  )
  await time(
    "spending all",
    `/api/v1/spending?month=${month}&currency=RUB&range=all`
  )
  await time(
    "operations page (all)",
    `/api/v1/spending/operations?range=all&month=${month}&limit=100`
  )
  await time(
    "operations search (all)",
    `/api/v1/spending/operations?range=all&month=${month}&limit=100&q=coffee`
  )
  await time(
    "operations unsorted (all)",
    `/api/v1/spending/operations?range=all&month=${month}&limit=100&filter=unsorted`
  )
  await time("badges", `/api/v1/badges`)
  await time("ledger summary", `/api/v1/ledger/summary`)
  await time("payments page", `/api/v1/payments?limit=100`)
  await time("payments search", `/api/v1/payments?limit=100&q=service%2042`)
  await time("ledger (whole, for agents)", `/api/v1/ledger`)
  await time("money", `/api/v1/money`)
  await time("catalog", `/api/v1/catalog`)
  await time("add payment (re-match)", `/api/v1/payments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      accountId: benchAccount.id,
      amountMinor: 99900,
      currency: "RUB",
      paidOn: today.toISOString().slice(0, 10),
      kind: "one_time",
    }),
  })
  server.close()
} finally {
  // BENCH_KEEP=1 leaves the data directory for a browser check.
  if (process.env.BENCH_KEEP) console.log(`DATA ${dir}`)
  else rmSync(dir, { recursive: true, force: true })
}
