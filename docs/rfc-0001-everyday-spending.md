# RFC 0001: everyday spending beside subscriptions

Status: accepted. An MVP has been implemented since 2026-11-20.

Not implemented yet:
- splitting one line into several parts in the UI;
- balance checkpoints;
- funding targets beyond a single monthly allowance setting;
- matching one operation that appears in both the CSV and the XLSX format
  of the same account;
- per-batch evidence for undo.

## Problem

Dues tracks subscriptions as a ledger of payments. Owners also want every
other expense in the same place (groceries, taxi, metro, cafés, money sent to
friends) without losing the clean subscription view. Different kinds of
money answer different questions and must never mix:

- How much did AI subscriptions cost this month?
- How much did I spend this month **excluding** subscriptions, against a
  monthly allowance someone gives me?
- Moving money between my own accounts (deposit to card, card to a metro
  card) is not spending.
- Money sent to a friend for my share of a bill is spending (food), not a
  transfer. Money I paid for a friend is a receivable until they pay back.
- Subscriptions are reimbursed separately (claims, already modelled).

Data arrives from bank exports (CSV, XLSX, PDF) of several banks, cards and
currencies, and later from phone automations.

## Principles

1. **Bank lines are evidence, splits are meaning.** A bank row is stored
   verbatim; what it means lives in one or more splits that sum to it.
2. **Purpose is not category.** Whether money counts as subscription,
   everyday spending, internal movement or reimbursement is a validated
   `purpose` on the split, not a side effect of an editable category tree.
3. **Count once.** Subscription `payments` stay the source of coverage,
   renewals and claims; cash reporting uses bank splits plus whatever part of
   a paid invoice is not yet matched to a bank split.
4. **Only posted money is actual.** Holds and pending lines are shown but
   never counted.

## Model

### Money accounts and instruments

New `money_accounts`: where a balance lives.

| column | meaning |
| --- | --- |
| `kind` | `current`, `deposit`, `cash`, `transit`, `wallet`, `credit` |
| `currency` | one currency per account (USD cash and EUR cash are two) |
| `institution`, `name` | display |
| `liability` | true for credit cards |
| `coverage` | `full` (every operation imported or entered), `partial`, `none` |
| `opening_on`, `opening_minor` | dated opening balance |

`balance_checkpoints(account_id, on, balance_minor, source)` stores statement
balances to reconcile against.

`payment_methods` stays as instrument metadata (card label, last four) and
gains `account_id`, so a reissued card keeps the account's history.

### Bank entries and splits

`entries` (one per bank line or manual operation):

| column | meaning |
| --- | --- |
| `account_id`, `method_id?` | where it happened, with which card |
| `authorized_at?`, `posted_on?` | hold time and settlement date |
| `state` | `pending`, `posted`, `released`, `void` |
| `amount_minor` | signed, account currency, outflow < 0 |
| `merchant_minor?`, `merchant_currency?` | amount at the merchant |
| `description`, `mcc?`, `bank_category?` | verbatim from the bank |
| `bank_ref?`, `auth_ref?` | bank identifiers, unique per account when present |
| `payee_id?`, `note` | normalized merchant or person |

`splits(entry_id, amount_minor, purpose, category_id?, party_id?,
transfer_group_id?, claim_id?)`, signed, and their sum equals the entry.

`purpose` is one of:

- `spend`: everyday spending (food, transport, shopping, people...)
- `subscription`: a service charge, normally allocated to `payments`
- `transfer`: movement between own accounts, grouped by `transfer_group_id`
- `income`: allowance, salary, gifts, interest, cashback rewards
- `receivable`: money paid for someone else, owed back
- `reimbursement`: money received against a claim or receivable
- `refund`: return of an earlier `spend` or `subscription`, linked to it
- `fee`: bank fees and conversion costs
- `adjustment`: balance corrections, never counted

### Transfers

`transfer_groups(id, note)` link principal splits across accounts: two legs
on different days, several legs, a missing leg (counterpart account without
coverage) and different currencies (each leg keeps its real amount). Fees are
separate `fee` splits. Card repayments, deposit moves, ATM withdrawals into a
tracked cash wallet and metro top-ups are transfers. Spending inside a cash
wallet or transit card is spending when that account has coverage.

For a transit card without ride history, the owner can turn on **top-ups as
spending** with a cutover date. Before the cutover, top-ups count as transport
spending, labeled as an estimate. From the cutover on, rides count instead.

### Subscriptions

`payment_allocations(payment_id, split_id, amount_minor)` connects invoices
and bank splits many to many: one debit can pay several invoices, and one
invoice can be paid by several debits. Subscription spending in a month is
the allocated bank amount plus the unallocated part of paid invoices. Coverage
and renewals keep using invoice dates. Refunds of subscription charges keep the
`subscription` purpose.

### Shared bills

- I send a friend my share of the bill: a `spend` split to dining, with the
  friend as the party.
- I pay ₽3 000 and the friend owes ₽2 000: the entry splits into ₽1 000 `spend`
  and ₽2 000 `receivable`. Their repayment is a `reimbursement` split that
  clears the receivable, so it never shows up as income.

### Allowance

`funding_targets(id, party_id, currency, amount_minor, period, scope)` turns
"a family member gives a fixed amount a month for everyday spending" into a
monthly target. Each incoming transfer from that party is allocated explicitly
(`funding_receipts(split_id, target_id, period, amount_minor)`). Allocations
can be partial or late, and foreign cash can be earmarked for subscriptions.
The overview shows three numbers side by side:

- the target;
- what was received;
- everyday spending (`spend` purpose only).

Subscription claims continue as today.

### Categories

`categories(id, parent_id, name, kind, icon, archived_at)` with two levels.
A category suggests a default purpose but never decides it.

## Import

```
file ─▶ import_batches ─▶ import_rows (verbatim) ─▶ matching ─▶ rules ─▶ review ─▶ entries
```

1. **Batches** store the file hash (an exact re-upload is a no-op), parser
   id, account and statement period. Rows are kept verbatim with their
   statement order.
2. **Identity.** Bank references are matched first. Otherwise there is a
   one-to-one candidate match on account, amount, currency, dates and order.
   Repeated identical purchases on one day stay separate because order is
   part of identity. A re-export with changed descriptions updates evidence
   but not manual edits.
3. **Holds.** A pending row matches its later posted row by auth reference
   or by amount within tolerance. Partial captures are supported, and
   released holds expire.
4. **Rules.** Transfer candidates are matched only when there is a unique
   candidate with strong account evidence. Subscription allocation uses
   amount, date ±3 days and payee. Payee rules map a description pattern to
   payee, category, purpose and party. The bank category and MCC are
   fallbacks.
5. **Review** asks only about what is undecided: unclassified rows,
   ambiguous transfers and possible duplicates. A decision can be saved as a
   rule.
6. **Reconciliation** compares computed balances with statement checkpoints.
7. **Undo** detaches a batch's evidence. An entry stays if other imports or
   later manual edits support it.

Parsers, by priority:

- Т-Банк CSV and XLSX;
- Сбер PDF;
- Альфа XLSX;
- ВТБ, Озон, Яндекс;
- a generic CSV mapper.

## Not in scope now

- Live bank sync. There is no consumer open-banking API in Russia.
  Screen scraping is fragile and needs bank credentials, which a self-hosted
  ledger should not hold. Statement import and phone automations (iOS
  Shortcuts on Wallet transactions, bank push parsing) cover the need instead.
- Investments, net worth history and full double-entry bookkeeping.
