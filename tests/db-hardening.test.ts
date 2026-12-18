import { execFile } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { strToU8, zipSync } from "fflate"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"
import { createDb, runMigrations } from "../server/db/client"
import { importBatches } from "../server/db/schema"
import { cbrProvider, ecbProvider } from "../server/fx/providers"
import { FxService } from "../server/fx/sync"
import { parseStatement } from "../server/importers"
import { pdfLines } from "../server/importers/pdf"
import { readFirstSheet } from "../server/importers/xlsx"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"
import { exportLedger, importLedger, ledgerDocument } from "../server/transfer"
import { today } from "../shared/dates"
import { RateTable } from "../shared/fx"
import { numberToMinor } from "../shared/money"
import {
  accountInput,
  partyInput,
  paymentInput,
  serviceInput,
} from "../shared/domain"

const FULL_MIGRATIONS = join(process.cwd(), "drizzle")
const CLI_TIMEOUT = 20_000
const dirs: string[] = []

function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

afterEach(() => {
  vi.restoreAllMocks()
})

function freshLedger() {
  const { sqlite, db } = createDb(":memory:")
  runMigrations(db, FULL_MIGRATIONS)
  const store = new Store(db)
  const spending = new SpendingStore(db, store)
  return { sqlite, db, store, spending }
}

/** Builds a minimal migrations directory containing migrations up to `maxIdx`. */
function partialMigrationsDir(maxIdx: number) {
  const dir = tempDir(`dues-mig-${maxIdx}-`)
  const journal = JSON.parse(
    readFileSync(join(FULL_MIGRATIONS, "meta/_journal.json"), "utf8")
  ) as {
    version: string
    dialect: string
    entries: {
      idx: number
      tag: string
      when: number
      version: string
      breakpoints: boolean
    }[]
  }
  const kept = journal.entries.filter((e) => e.idx <= maxIdx)
  mkdirSync(join(dir, "meta"), { recursive: true })
  writeFileSync(
    join(dir, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries: kept })
  )
  for (const e of kept)
    copyFileSync(
      join(FULL_MIGRATIONS, `${e.tag}.sql`),
      join(dir, `${e.tag}.sql`)
    )
  return dir
}

/** Creates a minimal valid PNG header with the requested width and height. */
function fakePng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write("IHDR", 12, "ascii")
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  buf[24] = 8
  buf[25] = 2
  return buf
}

/** Minimal valid PDF with text positioned at arbitrary (x, y) coordinates. */
function makePdf(items: { text: string; x: number; y: number }[]): Uint8Array {
  const stream = items
    .map(
      (i) =>
        `BT /F1 10 Tf 1 0 0 1 ${i.x} ${i.y} Tm (${i.text.replace(/[()\\]/g, "\\$&")}) Tj ET`
    )
    .join("\n")
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${Buffer.byteLength(stream, "utf8")} >> stream\n${stream}\nendstream endobj`,
  ]
  let out = "%PDF-1.4\n"
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(out, "utf8"))
    out += obj + "\n"
  }
  const xref = Buffer.byteLength(out, "utf8")
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++)
    out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`
  out += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

function runCli(args: string[], envOverrides: Record<string, string>) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(
    (resolve) => {
      execFile(
        process.execPath,
        ["--import", "tsx", "server/cli.ts", ...args],
        {
          env: {
            ...process.env,
            DUES_FX_SYNC: "0",
            DUES_PUSH: "0",
            DUES_FETCH_ICONS: "0",
            ...envOverrides,
          },
          timeout: CLI_TIMEOUT,
        },
        (error, stdout, stderr) => {
          const code =
            error && "code" in error && typeof error.code === "number"
              ? error.code
              : error
                ? 1
                : 0
          resolve({ code, stdout, stderr })
        }
      )
    }
  )
}

describe("migration 0000 -> 0027 step-by-step parity & covering indexes", () => {
  it("steps through 0000 -> 0027 with fixtures and matches fresh sqlite_master tables & indexes", () => {
    const stepped = createDb(":memory:")
    // Step 1: 0000 -> 0017 (before paybacks, request documents, card currency, perf indexes)
    runMigrations(stepped.db, partialMigrationsDir(17))
    stepped.sqlite.exec(`
      insert into services (id, name, category) values ('s1', 'Cloud', 'cloud');
      insert into accounts (id, service_id, label) values ('a1', 's1', 'Main');
      insert into parties (id, name) values ('party1', 'Alice');
      insert into money_accounts (id, name, kind, currency) values ('ma1', 'Bank USD', 'card', 'USD');
      insert into payment_methods (id, label, kind, account_id) values ('pm-acc', 'Linked Card', 'card', 'ma1');
      insert into payment_methods (id, label, kind) values ('pm-single', 'Single Cur', 'card');
      insert into payment_methods (id, label, kind) values ('pm-mixed', 'Mixed Cur', 'card');
      insert into payments (id, account_id, paid_on, amount_minor, currency, kind, status, method_id, reimburse_by_id)
        values
          ('p1', 'a1', '2026-01-10', 1000, 'EUR', 'charge', 'paid', 'pm-single', 'party1'),
          ('p2', 'a1', '2026-01-11', 2000, 'EUR', 'charge', 'paid', 'pm-mixed', 'party1'),
          ('p3', 'a1', '2026-01-12', 3000, 'USD', 'charge', 'paid', 'pm-mixed', 'party1');
      insert into claims (id, party_id, currency, requested_on) values
        ('c1', 'party1', 'EUR', '2026-01-15'),
        ('c2', 'party1', 'EUR', '2026-01-16');
      insert into claim_lines (claim_id, payment_id, amount_minor) values ('c1', 'p1', 1000);
      insert into settlements (id, claim_id, received_on, amount_minor) values ('st1', 'c1', '2026-01-20', 1000);
    `)

    // Step 2: through 0019 (paybacks & budgets)
    runMigrations(stepped.db, partialMigrationsDir(19))
    // Step 3: through 0020 (request documents / claim numbering backfill)
    runMigrations(stepped.db, partialMigrationsDir(20))
    const numbers = stepped.sqlite
      .prepare("select id, number from claims order by id")
      .all() as { id: string; number: number }[]
    expect(numbers).toEqual([
      { id: "c1", number: 1 },
      { id: "c2", number: 2 },
    ])

    // Step 4: through 0021 (card currency backfill)
    runMigrations(stepped.db, partialMigrationsDir(21))
    const cardCurrencies = Object.fromEntries(
      (
        stepped.sqlite
          .prepare("select id, currency from payment_methods")
          .all() as { id: string; currency: string | null }[]
      ).map((r) => [r.id, r.currency])
    )
    expect(cardCurrencies).toEqual({
      "pm-acc": "USD",
      "pm-single": "EUR",
      "pm-mixed": null,
    })

    // Step 5: through 0025 -> 0026 -> 0027 (HEAD)
    runMigrations(stepped.db, partialMigrationsDir(25))
    runMigrations(stepped.db, partialMigrationsDir(26))
    runMigrations(stepped.db, FULL_MIGRATIONS)

    const fresh = createDb(":memory:")
    runMigrations(fresh.db, FULL_MIGRATIONS)

    const schemaObjects = (db: Database.Database) =>
      (
        db
          .prepare(
            `select type, name, tbl_name from sqlite_master
             where type in ('table', 'index')
               and name not like 'sqlite_%'
               and name != '__drizzle_migrations'
             order by type, name`
          )
          .all() as { type: string; name: string; tbl_name: string }[]
      ).map((r) => `${r.type}:${r.tbl_name}:${r.name}`)

    expect(schemaObjects(stepped.sqlite)).toEqual(schemaObjects(fresh.sqlite))
    expect(stepped.sqlite.pragma("integrity_check", { simple: true })).toBe(
      "ok"
    )

    // Verify all 3 covering indexes from 0027 exist and are chosen by SQLite.
    const indexNames = fresh.sqlite
      .prepare("select name from sqlite_master where type = 'index'")
      .pluck()
      .all() as string[]
    expect(indexNames).toContain("entries_method_card_idx")
    expect(indexNames).toContain("entries_account_summary_idx")
    expect(indexNames).toContain("splits_entry_spend_idx")

    const cardPlan = (
      fresh.sqlite
        .prepare(
          `explain query plan
           select e.method_id, e.currency, e.occurred_on, sum(s.amount_minor), count(distinct e.id)
           from entries e join splits s on s.entry_id = e.id
           where e.method_id is not null and e.state = 'posted'
             and s.purpose in ('spend', 'subscription', 'fee', 'refund')
           group by e.method_id, e.currency, e.occurred_on`
        )
        .all() as { detail: string }[]
    )
      .map((r) => r.detail)
      .join("\n")
    expect(cardPlan).toContain("entries_method_card_idx")
    expect(cardPlan).toContain("splits_entry_spend_idx")

    const accountsPlan = (
      fresh.sqlite
        .prepare(
          `explain query plan
           select account_id, count(*), min(occurred_on), max(occurred_on),
                  coalesce(sum(case when state = 'posted' then amount_minor else 0 end), 0)
           from entries group by account_id`
        )
        .all() as { detail: string }[]
    )
      .map((r) => r.detail)
      .join("\n")
    expect(accountsPlan).toContain("entries_account_summary_idx")

    stepped.sqlite.close()
    fresh.sqlite.close()
  })
})

describe("SpendingStore cache rollback safety, triggers, matching & queries", () => {
  it("does not poison accountsCache or busiestCurrency on rolled-back commitImport", async () => {
    const { store, spending, sqlite } = freshLedger()
    const rubAcc = spending.createAccount({
      name: "T-Bank Card1",
      kind: "card",
      institution: "T-Bank",
      currency: "RUB",
      identifiers: ["tbank:Card1:RUB"],
    })
    const usdAcc = spending.createAccount({
      name: "USD Wallet",
      kind: "current",
      institution: "Bank",
      currency: "USD",
      identifiers: [],
    })
    // Warm caches outside transaction.
    expect(
      spending.listAccounts().find((a) => a.id === rubAcc.id)?.identifiers
    ).toEqual(["tbank:Card1:RUB"])
    expect(spending.busiestCurrency()).toBe("RUB")

    // Two-group T-Bank CSV: group 1 adds a new card ending *4444 to rubAcc,
    // group 2 is explicitly assigned to usdAcc (currency mismatch -> rollback!).
    const csv = [
      "Дата операции;Дата платежа;Номер карты;Статус;Сумма операции;Валюта операции;Сумма платежа;Валюта платежа;Кэшбэк;Категория;MCC;Описание;Бонусы (включая кэшбэк);Округление на инвесткопилку;Сумма операции с округлением",
      "01.03.2026 10:00:00;02.03.2026;*4444;OK;-500,00;RUB;-500,00;RUB;0;Еда;5814;Cafe;0;0;-500,00",
      "01.03.2026 11:00:00;02.03.2026;*5555;OK;-200,00;EUR;-200,00;EUR;0;Еда;5814;Euro Cafe;0;0;-200,00",
    ].join("\n")
    const bytes = new TextEncoder().encode(csv)
    await expect(
      spending.commitImport(bytes, "mixed.csv", {
        "tbank:T-Bank:RUB": rubAcc.id,
        "tbank:T-Bank:EUR": usdAcc.id,
      })
    ).rejects.toThrow(/currency|RUB|EUR|USD/i)

    // Cache must still reflect committed state (no *4444 identifier, 0 entries).
    const after = spending.listAccounts().find((a) => a.id === rubAcc.id)!
    expect(after.identifiers).toEqual(["tbank:Card1:RUB"])
    expect(after.entryCount).toBe(0)
    expect(spending.busiestCurrency()).toBe("RUB")

    // Unrelated writes (e.g. settings) must not thrash accounts_revision.
    const revBefore = sqlite
      .prepare("select n from temp.accounts_revision")
      .pluck()
      .get()
    store.updateSettings({ reportingCurrency: "EUR" })
    const revAfter = sqlite
      .prepare("select n from temp.accounts_revision")
      .pluck()
      .get()
    expect(revAfter).toBe(revBefore)
    sqlite.close()
  })

  it("invalidates dirty_months when undoImport(keepEdited) clears entries.import_id", async () => {
    const { spending, sqlite } = freshLedger()
    const csv = [
      "Date,Description,Amount,Currency",
      "2026-03-10,Coffee Shop,-50.00,USD",
    ].join("\n")
    const res = await spending.commitImport(
      new TextEncoder().encode(csv),
      "march.csv",
      {}
    )
    const batchId = res.batches[0].id
    const page = spending.operations({
      from: "2026-03-01",
      to: "2026-04-01",
      filter: "all",
      category: null,
      query: "",
      cursor: null,
      limit: 10,
    })
    const entryId = page.items[0].id
    // Mark entry as edited so undoImport({ keepEdited: true }) keeps it and clears import_id.
    spending.classifyEntry(entryId, {
      purpose: "spend",
      categoryId: "cat-groceries",
      partyId: null,
      reimburseById: null,
      payee: "Edited Coffee",
      note: null,
      remember: "no",
    })
    const identity = (m: number) => m
    const readView = () =>
      spending.view({
        month: "2026-03",
        range: "month",
        currency: "USD",
        today: "2026-03-20",
        convert: identity,
        ratesVersion: 1,
      })
    const before = readView()
    expect(before.biggest[0]?.importId).toBe(batchId)

    spending.undoImport(batchId, { keepEdited: true })

    const after = readView()
    expect(after.biggest[0]?.importId).toBeNull()
    sqlite.close()
  })

  it("skips redundant count scan on page 1 when all rows fit while keeping exact cursor totals", () => {
    const { spending, sqlite } = freshLedger()
    const acc = spending.createAccount({
      name: "Cash",
      kind: "cash",
      institution: null,
      currency: "USD",
      identifiers: [],
    })
    for (let i = 1; i <= 5; i++) {
      spending.addEntry({
        accountId: acc.id,
        occurredOn: `2026-04-0${i}`,
        amountMinor: -1000 * i,
        purpose: "spend",
        description: `Item ${i}`,
        categoryId: null,
        partyId: null,
        reimburseById: null,
        methodId: null,
        merchantMinor: null,
        merchantCurrency: null,
        note: null,
      })
    }
    // Single-page query (limit 10 >= 5 rows)
    const all = spending.operations({
      from: "2026-04-01",
      to: "2026-05-01",
      filter: "all",
      category: null,
      query: "",
      cursor: null,
      limit: 10,
    })
    expect(all.items).toHaveLength(5)
    expect(all.total).toBe(5)
    expect(all.next).toBeNull()

    // Empty search query
    const empty = spending.operations({
      from: "2026-04-01",
      to: "2026-05-01",
      filter: "all",
      category: null,
      query: "nonexistent",
      cursor: null,
      limit: 10,
    })
    expect(empty.items).toHaveLength(0)
    expect(empty.total).toBe(0)
    expect(empty.next).toBeNull()

    // Multi-page cursor pagination preserves total on every page
    const p1 = spending.operations({
      from: "2026-04-01",
      to: "2026-05-01",
      filter: "all",
      category: null,
      query: "",
      cursor: null,
      limit: 2,
    })
    expect(p1.total).toBe(5)
    expect(p1.next).toBeTruthy()
    const p2 = spending.operations({
      from: "2026-04-01",
      to: "2026-05-01",
      filter: "all",
      category: null,
      query: "",
      cursor: p1.next,
      limit: 2,
    })
    expect(p2.total).toBe(5)
    expect(p2.items).toHaveLength(2)
    sqlite.close()
  })

  it("matches weak border lines consistently between scoped matchAround and full match()", () => {
    const { store, spending, sqlite } = freshLedger()
    const acc = spending.createAccount({
      name: "Card RUB",
      kind: "card",
      institution: null,
      currency: "RUB",
      identifiers: [],
    })
    const svc = store.createService(serviceInput.parse({ name: "SaaS" }))
    const subAcc = store.createAccount(
      accountInput.parse({ serviceId: svc.id, label: "Main" })
    )
    // Weakly held border line on 2026-03-06 (outside matchAround(["2026-03-10"])'s +/-3d
    // open window, inside borderRivals for pNew on 2026-03-08). Held via merchant-currency guess on pOld.
    const pOld = store.createPayment(
      paymentInput.parse({
        accountId: subAcc.id,
        paidOn: "2026-03-04",
        amountMinor: 1000,
        currency: "USD",
      })
    )
    const borderEntryId = "ent-border-weak"
    sqlite
      .prepare(
        `insert into entries (id, account_id, occurred_on, state, amount_minor, currency, merchant_minor, merchant_currency, description, fingerprint)
         values (?, ?, '2026-03-06', 'posted', -90000, 'RUB', -1000, 'USD', 'SAAS BILLING', 'fp-border')`
      )
      .run(borderEntryId, acc.id)
    sqlite
      .prepare(
        `insert into splits (id, entry_id, amount_minor, purpose, payment_id, manual, match_doubt)
         values ('spl-border', ?, -90000, 'subscription', ?, 0, 1)`
      )
      .run(borderEntryId, pOld.id)

    // New payment (2026-03-08, within 3d of both 2026-03-10 and 2026-03-06) + new line (2026-03-10).
    const pNew = store.createPayment(
      paymentInput.parse({
        accountId: subAcc.id,
        paidOn: "2026-03-08",
        amountMinor: 1000,
        currency: "USD",
      })
    )
    const newEntryId = "ent-new-merchant"
    sqlite
      .prepare(
        `insert into entries (id, account_id, occurred_on, state, amount_minor, currency, merchant_minor, merchant_currency, description, fingerprint)
         values (?, ?, '2026-03-10', 'posted', -91000, 'RUB', -1000, 'USD', 'SAAS BILLING 2', 'fp-new')`
      )
      .run(newEntryId, acc.id)
    sqlite
      .prepare(
        `insert into splits (id, entry_id, amount_minor, purpose, manual, match_doubt)
         values ('spl-new', ?, -91000, 'spend', 0, 0)`
      )
      .run(newEntryId)

    // Run scoped matching for 2026-03-17 (ranges [2026-03-10..24], so borderEntry on
    // 2026-03-06 is in borderRivals, outside open) and compare against full match().
    ;(
      spending as unknown as { matchAround(days: string[]): unknown }
    ).matchAround(["2026-03-17"])
    const scopedState = sqlite
      .prepare("select payment_id, match_doubt from splits where entry_id = ?")
      .get(newEntryId) as { payment_id: string | null; match_doubt: number }

    // Reset and run full match(): scoped and full must agree identically.
    sqlite
      .prepare(
        "update splits set payment_id = null, match_doubt = 0, purpose = 'spend' where entry_id = ?"
      )
      .run(newEntryId)
    spending.match()
    const fullState = sqlite
      .prepare("select payment_id, match_doubt from splits where entry_id = ?")
      .get(newEntryId) as { payment_id: string | null; match_doubt: number }

    expect(scopedState).toEqual(fullState)
    expect(fullState.payment_id).toBe(pNew.id)
    sqlite.close()
  })
})

describe("Store bulk deduplication & zero-converted claim lines", () => {
  it("deduplicates ids in bulkUpdatePayments and movePayments", () => {
    const { store, sqlite } = freshLedger()
    const svc1 = store.createService(serviceInput.parse({ name: "Svc A" }))
    const svc2 = store.createService(serviceInput.parse({ name: "Svc B" }))
    const acc1 = store.createAccount(
      accountInput.parse({ serviceId: svc1.id, label: "Acc 1" })
    )
    const acc2 = store.createAccount(
      accountInput.parse({ serviceId: svc2.id, label: "Acc 2" })
    )
    const p1 = store.createPayment(
      paymentInput.parse({
        accountId: acc1.id,
        paidOn: "2026-03-01",
        amountMinor: 1000,
        currency: "USD",
      })
    )
    const p2 = store.createPayment(
      paymentInput.parse({
        accountId: acc1.id,
        paidOn: "2026-03-02",
        amountMinor: 2000,
        currency: "USD",
      })
    )

    const auditCountBefore = sqlite
      .prepare("select count(*) from audit_log")
      .pluck()
      .get() as number
    expect(
      store.bulkUpdatePayments([p1.id, p1.id, p2.id, p1.id], { note: "hi" })
    ).toBe(2)
    const auditAfterBulk = sqlite
      .prepare("select count(*) from audit_log")
      .pluck()
      .get() as number
    expect(auditAfterBulk - auditCountBefore).toBe(2)

    expect(store.movePayments([p1.id, p1.id, p2.id], acc2.id)).toBe(2)
    const auditAfterMove = sqlite
      .prepare("select count(*) from audit_log")
      .pluck()
      .get() as number
    expect(auditAfterMove - auditAfterBulk).toBe(2)
    sqlite.close()
  })

  it("omits zero-converted payments from claimLinesFor so they stay open", () => {
    const { store, sqlite } = freshLedger()
    const svc = store.createService(serviceInput.parse({ name: "Tiny" }))
    const acc = store.createAccount(
      accountInput.parse({ serviceId: svc.id, label: "Main" })
    )
    const party = store.createParty(partyInput.parse({ name: "Friend" }))
    const tiny = store.createPayment(
      paymentInput.parse({
        accountId: acc.id,
        paidOn: "2026-03-01",
        amountMinor: 1, // 0.01 RUB -> 0.00 USD
        currency: "RUB",
        reimburseById: party.id,
      })
    )
    const big = store.createPayment(
      paymentInput.parse({
        accountId: acc.id,
        paidOn: "2026-03-01",
        amountMinor: 10000, // 100 RUB -> 1.00 USD
        currency: "RUB",
        reimburseById: party.id,
      })
    )
    const convert = (minor: number, from: string, to: string) =>
      from === "RUB" && to === "USD" ? Math.round(minor / 100) : minor

    const claim = store.createClaim(
      {
        partyId: party.id,
        currency: "USD",
        requestedOn: "2026-03-02",
        paymentIds: [tiny.id, big.id],
        splitIds: [],
        note: null,
      },
      convert
    )
    expect(claim.lines).toEqual([
      expect.objectContaining({ paymentId: big.id, amountMinor: 100 }),
    ])
    expect(claim.totalMinor).toBe(100)
    expect(store.claimedPaymentIds().has(tiny.id)).toBe(false)
    sqlite.close()
  })
})

describe("transfer.ts backup validation & aliased-payment claim invariant", () => {
  it("blocks aliased-payment claim invariant bypass against existing void/other-payer payment", () => {
    const { store, sqlite } = freshLedger()
    const svc = store.createService(serviceInput.parse({ name: "Streaming" }))
    const acc = store.createAccount(
      accountInput.parse({ serviceId: svc.id, label: "Main" })
    )
    const alice = store.createParty(partyInput.parse({ name: "Alice" }))
    const bob = store.createParty(partyInput.parse({ name: "Bob" }))
    const existingVoid = store.createPayment(
      paymentInput.parse({
        accountId: acc.id,
        paidOn: "2026-03-01",
        amountMinor: 1500,
        currency: "USD",
        status: "void",
        reimburseById: alice.id,
      })
    )
    sqlite
      .prepare(
        "update payments set source = 'bank', external_id = 'ext-1' where id = ?"
      )
      .run(existingVoid.id)

    const base = exportLedger(store)
    const crafted = ledgerDocument.parse({
      ...base,
      payments: [
        {
          id: "p-alias",
          accountId: acc.id,
          planId: null,
          methodId: null,
          paidOn: "2026-03-01",
          amountMinor: 1500,
          currency: "USD",
          faceAmountMinor: null,
          faceCurrency: null,
          kind: "subscription",
          status: "paid",
          seats: 1,
          periodStart: null,
          periodEnd: null,
          duplicateOfId: null,
          refundOfId: null,
          reimburseById: bob.id,
          budgetId: null,
          offBudget: false,
          source: "bank",
          externalId: "ext-1",
          note: null,
        },
      ],
      claims: [
        {
          id: "claim-bypass",
          partyId: bob.id,
          currency: "USD",
          requestedOn: "2026-03-02",
          number: 1,
          note: null,
          lines: [{ paymentId: "p-alias", amountMinor: 1500 }],
          settlements: [],
        },
      ],
    })
    const dry = importLedger(store, crafted, { dryRun: true })
    expect(dry.errors.length).toBeGreaterThan(0)
    const commit = importLedger(store, crafted, { dryRun: false })
    expect(commit.errors.length).toBeGreaterThan(0)
    expect(store.listClaims()).toHaveLength(0)
    sqlite.close()
  })

  it("catches all 3 dryRun vs commit validation gaps and oversized raster icons", () => {
    const { store, spending, sqlite } = freshLedger()
    const ma = spending.createAccount({
      name: "Main Bank",
      kind: "current",
      institution: null,
      currency: "USD",
      identifiers: [],
    })
    // Seed an existing import batch so we can test duplicate (fileHash, accountId)
    store.db
      .insert(importBatches)
      .values({
        id: "imp-existing",
        format: "csv",
        fileName: "a.csv",
        fileHash: "hash-dup",
        accountId: ma.id,
        rowsTotal: 1,
        rowsNew: 1,
      })
      .run()

    // Gap 1 & 2: bad reimburseById, bad import.accountId, duplicate (fileHash, accountId)
    const base = exportLedger(store)
    const badSpendingDoc = ledgerDocument.parse({
      ...base,
      spending: {
        accounts: [],
        categories: [],
        rules: [],
        imports: [
          {
            id: "imp-bad-acc",
            format: "csv",
            fileName: "b.csv",
            fileHash: "hash-1",
            accountId: "no-such-account",
            periodFrom: null,
            periodTo: null,
            rowsTotal: 0,
            rowsNew: 0,
          },
          {
            id: "imp-dup-hash",
            format: "csv",
            fileName: "c.csv",
            fileHash: "hash-dup",
            accountId: ma.id,
            periodFrom: null,
            periodTo: null,
            rowsTotal: 0,
            rowsNew: 0,
          },
        ],
        entries: [
          {
            id: "ent-bad-reimburse",
            accountId: ma.id,
            methodId: null,
            occurredOn: "2026-03-01",
            occurredAt: null,
            postedOn: null,
            state: "posted",
            amountMinor: -500,
            currency: "USD",
            merchantMinor: null,
            merchantCurrency: null,
            description: "Lunch",
            counterparty: null,
            mcc: null,
            bankCategory: null,
            bankRef: null,
            cashbackMinor: null,
            payee: null,
            note: null,
            importId: null,
            fingerprint: "fp-1",
            fromManual: false,
            handDescription: null,
            handPayee: null,
            handMethodId: null,
            handMerchantMinor: null,
            handMerchantCurrency: null,
            budgetId: null,
            offBudget: false,
            splits: [
              {
                id: "spl-1",
                amountMinor: -500,
                purpose: "spend",
                categoryId: null,
                partyId: null,
                transferGroup: null,
                paymentId: null,
                reimburseById: "no-such-party",
                manual: false,
                ruleId: null,
                matchDoubt: false,
                shareOf: null,
                note: null,
              },
            ],
          },
        ],
      },
    })
    const drySpending = importLedger(store, badSpendingDoc, { dryRun: true })
    expect(drySpending.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("imp-bad-acc"),
        expect.stringContaining("imp-dup-hash"),
        expect.stringContaining("ent-bad-reimburse"),
      ])
    )

    // Gap 3: dangling method.accountId when doc.spending is omitted
    const noSpendingDoc = ledgerDocument.parse({
      format: "dues.ledger",
      version: 5,
      exportedAt: new Date().toISOString(),
      services: [],
      plans: [],
      methods: [
        {
          id: "m-dangling",
          label: "Ghost Card",
          kind: "card",
          last4: "9999",
          currency: "USD",
          accountId: "missing-money-account",
          archivedAt: null,
        },
      ],
      parties: [],
      accounts: [],
      payments: [],
      claims: [],
      paybacks: [],
      budgets: [],
      serviceIcons: [],
    })
    const dryMethod = importLedger(store, noSpendingDoc, { dryRun: true })
    expect(dryMethod.errors).toEqual(
      expect.arrayContaining([expect.stringContaining("m-dangling")])
    )

    // Oversized raster icon rejected via validIconDimensions()
    const oversizedDoc = ledgerDocument.parse({
      format: "dues.ledger",
      version: 5,
      exportedAt: new Date().toISOString(),
      services: [
        {
          id: "svc-huge-icon",
          name: "Huge Icon Co",
          category: "other",
          website: null,
          icon: "custom",
          archivedAt: null,
          graceDays: 0,
        },
      ],
      plans: [],
      methods: [],
      parties: [],
      accounts: [],
      payments: [],
      claims: [],
      paybacks: [],
      budgets: [],
      serviceIcons: [
        {
          serviceId: "svc-huge-icon",
          mime: "image/png",
          data: fakePng(4096, 4096).toString("base64"),
          source: "upload",
        },
      ],
    })
    const dryIcon = importLedger(store, oversizedDoc, { dryRun: true })
    expect(dryIcon.errors).toEqual(
      expect.arrayContaining([expect.stringContaining("svc-huge-icon")])
    )
    sqlite.close()
  })
})

describe("Importers (PDF, XLSX, CSV)", () => {
  it("extracts PDF lines deterministically with baseline jitter (strict weak order)", async () => {
    // Previously A(y=102, x=200), B(y=100.5, x=100), C(y=99, x=50) violated transitivity.
    const pdf = makePdf([
      { text: "RIGHT", x: 200, y: 102 },
      { text: "MID", x: 100, y: 100.5 },
      { text: "LEFT", x: 50, y: 99 },
      { text: "NEXT", x: 50, y: 70 },
    ])
    const lines = await pdfLines(pdf)
    expect(lines.join(" ")).toContain("LEFT")
    expect(lines.join(" ")).toContain("MID")
    expect(lines.join(" ")).toContain("RIGHT")
    expect(lines.at(-1)).toBe("NEXT")
  })

  it("returns empty string for empty <v></v> on shared-string XLSX cells and skips unused sheets", () => {
    const sst = `<?xml version="1.0"?><sst><si><t>Sheet Title</t></si><si><t>Real Cell</t></si></sst>`
    const sheet1 = `<?xml version="1.0"?><worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v></v></c><c r="B1" t="s"><v>1</v></c></row>
    </sheetData></worksheet>`
    // A 45 MiB unused sheet2 compresses to ~50 KB; must NOT be inflated against MAX_UNZIPPED_BYTES.
    const giantUnusedSheet2 = "A".repeat(45 * 1024 * 1024)
    const xlsx = zipSync({
      "xl/worksheets/sheet2.xml": strToU8(giantUnusedSheet2),
      "xl/worksheets/sheet1.xml": strToU8(sheet1),
      "xl/sharedStrings.xml": strToU8(sst),
    })
    const rows = readFirstSheet(xlsx)
    expect(rows).toEqual([["", "Real Cell"]])
  })

  it("handles mid-field quotes in parseCsv and thousands-separated amounts in genericCsv", async () => {
    const csv = [
      "Date,Description,Amount,Currency",
      '2026-03-01,ООО "Ромашка","-1,500.00",USD',
      '2026-03-02,IP "IVANOV,"-1.500,00",EUR',
      '2026-03-03,Transfer Out,"-1 500,00",RUB',
      '2026-03-04,Big Purchase,"-1,234,567",USD',
      "2026-03-05,Coffee,-4.50,USD",
    ].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    const byDesc = new Map(
      parsed.groups
        .flatMap((g) => g.rows)
        .map((r) => [r.description, { amount: r.amountMinor, cur: r.currency }])
    )
    expect(byDesc.get('ООО "Ромашка"')).toEqual({
      amount: -150000,
      cur: "USD",
    })
    expect(byDesc.get('IP "IVANOV')).toEqual({
      amount: -150000,
      cur: "EUR",
    })
    expect(byDesc.get("Transfer Out")).toEqual({
      amount: -150000,
      cur: "RUB",
    })
    expect(byDesc.get("Big Purchase")).toEqual({
      amount: -123456700,
      cur: "USD",
    })
    expect(byDesc.get("Coffee")).toEqual({ amount: -450, cur: "USD" })
  })

  it("skips non-date footer/summary rows in tbankCsv and alfaCsv currency pre-scans", async () => {
    const tbank = [
      "Дата операции;Дата платежа;Номер карты;Статус;Сумма операции;Валюта операции;Сумма платежа;Валюта платежа;Кэшбэк;Категория;MCC;Описание;Бонусы (включая кэшбэк);Округление на инвесткопилку;Сумма операции с округлением",
      "01.03.2026 10:00:00;02.03.2026;*1234;OK;-500,00;RUB;-500,00;RUB;0;Еда;5814;Cafe;0;0;-500,00",
      "Итого;;;;;;;Итого;;;;;;Card1;",
    ].join("\n")
    const tbankParsed = await parseStatement(new TextEncoder().encode(tbank))
    expect(tbankParsed.format).toBe("tbank-csv")
    expect(tbankParsed.groups[0].rows).toHaveLength(1)

    const alfa = [
      "operationDate,transactionDate,accountName,accountNumber,cardNumber,merchant,amount,currency,type,status,category,mcc,comment,bonusValue",
      "01.03.2026,02.03.2026,Текущий,40817810000000001234,*9876,Coffee,350.00,RUR,Списание,Выполнено,Еда,5814,,0",
      "Итого,,,40817810000000001234,,,350.00,ИТОГО,,,,,,",
    ].join("\n")
    const alfaParsed = await parseStatement(new TextEncoder().encode(alfa))
    expect(alfaParsed.format).toBe("alfa-csv")
    expect(alfaParsed.groups[0].rows).toHaveLength(1)
  })
})

describe("Financial math & FX sync", () => {
  it("rounds exact decimal half-away-from-zero without double-rounding or float drift at large magnitudes", () => {
    expect(numberToMinor(1.005, "USD")).toBe(101)
    expect(numberToMinor(-1.005, "USD")).toBe(-101)
    expect(numberToMinor(10_000_000_000.005, "USD")).toBe(1_000_000_000_001)
    expect(numberToMinor(100_000_000_000.0046, "USD")).toBe(10_000_000_000_000)
    expect(numberToMinor(10_000_000_000.00496, "USD")).toBe(1_000_000_000_000)

    const table = new RateTable([
      {
        source: "cbr",
        day: "2026-03-01",
        currency: "USD",
        perUnit: 1.000000000000046,
      },
      {
        source: "cbr",
        day: "2026-03-02",
        currency: "USD",
        perUnit: 1.0000000000015,
      },
    ])
    expect(
      table.convert(10_000_000_000_000, "USD", "RUB", "2026-03-01")?.amountMinor
    ).toBe(10_000_000_000_000)
    expect(
      table.convert(1_000_000_000_000, "USD", "RUB", "2026-03-02")?.amountMinor
    ).toBe(1_000_000_000_002)
  })

  it("includes claims, paybacks, and money_accounts currencies in FX demand and never lags Moscow/workspace TZ", async () => {
    const { db, store, spending, sqlite } = freshLedger()
    store.updateSettings({
      reportingCurrency: "RUB",
      timeZone: "Pacific/Kiritimati",
    })
    const svc = store.createService(serviceInput.parse({ name: "Cloud" }))
    const acc = store.createAccount(
      accountInput.parse({ serviceId: svc.id, label: "Main" })
    )
    const party = store.createParty(partyInput.parse({ name: "Payer" }))
    const p = store.createPayment(
      paymentInput.parse({
        accountId: acc.id,
        paidOn: "2026-03-01",
        amountMinor: 1000,
        currency: "RUB",
        reimburseById: party.id,
      })
    )
    // Claim in CHF (not present on payments/entries/parties)
    store.createClaim(
      {
        partyId: party.id,
        currency: "CHF",
        requestedOn: "2026-03-02",
        paymentIds: [p.id],
        splitIds: [],
        note: null,
      },
      (m) => m
    )
    // Payback in GBP (not present on payments/entries/parties)
    const claim = store.listClaims()[0]
    store.recordPayback(
      party.id,
      {
        receivedOn: "2026-03-03",
        amountMinor: 500,
        currency: "GBP",
        cover: { claimIds: [claim.id], paymentIds: [], splitIds: [] },
        note: null,
      },
      (m) => m,
      "RUB"
    )
    // Empty money_account in JPY
    spending.createAccount({
      name: "Tokyo Card",
      kind: "card",
      institution: null,
      currency: "JPY",
      identifiers: [],
    })

    const cbrCalls: { currencies: string[]; from: string; to: string }[] = []
    vi.spyOn(cbrProvider, "fetchRange").mockImplementation(
      async (currencies, from, to) => {
        cbrCalls.push({ currencies: [...currencies], from, to })
        return []
      }
    )
    vi.spyOn(cbrProvider, "currencyIds").mockResolvedValue(new Map())
    vi.spyOn(ecbProvider, "fetchRange").mockResolvedValue([])

    const fx = new FxService(db)
    await fx.sync("RUB")

    expect(cbrCalls.length).toBeGreaterThan(0)
    const demanded = new Set(cbrCalls.flatMap((c) => c.currencies))
    expect(demanded.has("CHF")).toBe(true)
    expect(demanded.has("GBP")).toBe(true)
    expect(demanded.has("JPY")).toBe(true)

    const expectedMinEnd = [
      today("UTC"),
      today("Europe/Moscow"),
      today("Pacific/Kiritimati"),
    ]
      .sort()
      .at(-1)!
    for (const c of cbrCalls) {
      expect(c.to >= expectedMinEnd).toBe(true)
    }
    sqlite.close()
  })
})

describe("CLI ergonomics & non-migrating backup safety", () => {
  it(
    "does not create dataDir on --help, unknown command, or missing --rules value",
    async () => {
      const missingDir = join(tempDir("dues-cli-nodir-"), "should-not-exist")
      const help = await runCli(["--help"], { DUES_DATA_DIR: missingDir })
      expect(help.code).toBe(0)
      expect(existsSync(missingDir)).toBe(false)

      const unknown = await runCli(["totally-unknown-cmd"], {
        DUES_DATA_DIR: missingDir,
      })
      expect(unknown.code).toBe(1)
      expect(existsSync(missingDir)).toBe(false)

      const badRules = await runCli(["statements", "foo.csv", "--rules"], {
        DUES_DATA_DIR: missingDir,
      })
      expect(badRules.code).toBe(1)
      expect(badRules.stderr).toMatch(/--rules needs a value/i)
      expect(existsSync(missingDir)).toBe(false)
    },
    CLI_TIMEOUT
  )

  it(
    "says a data directory has no workspaces yet instead of listing none",
    async () => {
      const dataDir = tempDir("dues-cli-empty-")
      const listed = await runCli(["workspaces"], { DUES_DATA_DIR: dataDir })
      expect(listed.code).toBe(0)
      expect(listed.stdout).toBe("")
      expect(listed.stderr).toMatch(/No workspaces in this data directory yet/)
      const exported = await runCli(["export"], { DUES_DATA_DIR: dataDir })
      expect(exported.code).toBe(1)
      expect(exported.stderr).toMatch(
        /No workspaces in this data directory yet/
      )
      expect(exported.stderr).not.toMatch(/Several workspaces/)
    },
    CLI_TIMEOUT
  )

  it(
    "backup preserves pre-upgrade schema without running migrations, sweeps stale prev dirs, and respects --out",
    async () => {
      const dataDir = tempDir("dues-cli-preupgrade-")
      const outDir = tempDir("dues-cli-out-")
      const wsDir = join(dataDir, "workspaces")
      mkdirSync(wsDir, { recursive: true })
      const wsId = "11111111-1111-4111-8111-111111111111"

      // Build a control DB with a registered workspace and a pre-0027 (0025) workspace DB.
      const control = new Database(join(dataDir, "dues.db"))
      control.exec(`
        create table workspaces (id text primary key, name text not null);
        insert into workspaces (id, name) values ('${wsId}', 'PreUpgrade');
      `)
      control.close()

      const wsDb = createDb(join(wsDir, `${wsId}.db`))
      runMigrations(wsDb.db, partialMigrationsDir(25))
      wsDb.sqlite.close()

      // Seed an old backup in outDir and an old subdirectory in dataDir/trash.
      const oldBackup = join(outDir, "dues-2020-01-01")
      mkdirSync(oldBackup, { recursive: true })
      const oldTime = new Date("2020-01-01T00:00:00Z")
      utimesSync(oldBackup, oldTime, oldTime)

      const stalePrev = join(outDir, ".dues-2026-01-01-prev-99999")
      mkdirSync(stalePrev, { recursive: true })
      const existingSameDay = join(outDir, "dues-2026-01-01")
      mkdirSync(existingSameDay, { recursive: true })

      const trashDir = join(dataDir, "trash")
      const oldTrashSubdir = join(trashDir, "old-subdir")
      mkdirSync(oldTrashSubdir, { recursive: true })
      writeFileSync(join(oldTrashSubdir, "x.txt"), "x")
      utimesSync(oldTrashSubdir, oldTime, oldTime)

      // 1) Backup with --out: must NOT migrate wsId to 0027, MUST sweep stale prev dir,
      // and must NOT delete oldBackup in outDir or oldTrashSubdir in dataDir/trash.
      const resOut = await runCli(["backup", "--out", outDir], {
        DUES_DATA_DIR: dataDir,
      })
      expect(resOut.code).toBe(0)
      expect(existsSync(stalePrev)).toBe(false)
      expect(existsSync(oldBackup)).toBe(true)
      expect(existsSync(oldTrashSubdir)).toBe(true)

      const day = new Date().toISOString().slice(0, 10)
      const backedWs = new Database(
        join(outDir, `dues-${day}`, "workspaces", `${wsId}.db`),
        { readonly: true }
      )
      const liveWs = new Database(join(wsDir, `${wsId}.db`), { readonly: true })
      try {
        const countMig = (db: Database.Database) =>
          db
            .prepare("select count(*) from __drizzle_migrations")
            .pluck()
            .get() as number
        // Both live and backed-up workspace DBs remain at 0025 (26 rows: 0000..0025), NOT migrated!
        expect(countMig(liveWs)).toBe(26)
        expect(countMig(backedWs)).toBe(26)
      } finally {
        backedWs.close()
        liveWs.close()
      }

      // 2) Default backup (no --out): prunes old subdirectory in trash without EISDIR.
      const resDefault = await runCli(["backup"], { DUES_DATA_DIR: dataDir })
      expect(resDefault.code).toBe(0)
      expect(existsSync(oldTrashSubdir)).toBe(false)
      expect(
        readdirSync(join(dataDir, "backups")).some((n) => n === `dues-${day}`)
      ).toBe(true)
    },
    CLI_TIMEOUT
  )
})
