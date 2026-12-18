# Dues

Dues is a self-hosted, ledger-first tracker for subscriptions and everyday
spending. People record or import what actually happened: payments, bank
statement lines, paybacks. Everything else is derived from that record:
which subscriptions run, what a month cost, who owes what. One Node process
(Hono) serves the API and the React app from the same origin, with SQLite
underneath.

Most installs are one person's server or Mac holding a few workspaces:
their own ledger, a partner's, a friend's. A good share of the data is
entered by AI agents through the API, the CLI and MCP rather than by hand.
The same code will later run as Dues Cloud and behind the mobile apps.

## What we never compromise on

1. **The money is right.** Amounts are integer minor units. A payment is
   converted at the latest rate on or before its day, and without a
   trustworthy rate it is counted as incomplete instead of guessed. Money a payer sends goes
   only where the write says it goes. Check money changes against several
   currencies, refunds, grace periods and partial paybacks, not one
   happy path.
2. **Self-hosting is the default, not a lesser tier.** The core app never
   requires a third-party service, an email server or a paid database.
   Integrations that need the outside world (FX, push, Telegram and other
   channels, icons, geo) are optional, and the app works cleanly without
   them.
3. **It stays fast on big ledgers.** The target is a million statement
   lines and a hundred thousand payments. Never load a whole ledger into
   the client; page and virtualize. `docs/architecture.md` explains the
   caches and how to measure with `scripts/bench.ts`.
4. **No personal data in the repository.** Tests, fixtures, screenshots,
   docs and RFCs use invented people and amounts. `npm run demo` makes
   synthetic data.

## Ways to hurt the project

- **Touching real data.** Real instances hold real people's money. Never
  point a dev server, a test or a script at a data directory you did not
  create. E2E tests and previews make a throwaway `DUES_DATA_DIR`.
- **Editing a migration that has run.** Migrations in `drizzle/` (each
  workspace ledger) and `drizzle-control/` (the control database) are
  generated with `npm run db:generate` / `db:generate:control`. Once one is
  pushed, change the schema with a new migration; an amended one leaves
  every existing database out of step.
- **Clobbering parallel work.** Someone else may have uncommitted changes
  in the same tree. Stage only your own files, never stash, reset or
  reformat theirs, and use your own branch or worktree when the task is
  large.

## Hit every surface

A change that works on the screen you tried is usually missing somewhere
else. Before calling UI work done, go through this list and say which
entries applied:

- **Layouts.** Phone, tablet and desktop (container queries), browser zoom,
  long names and amounts, no horizontal overflow.
- **Browsers.** Chromium and Safari/WebKit, and the installed PWA.
- **Themes.** Light and dark built-ins, and custom themes.
- **Languages.** Ten locales with real plural forms; see
  `docs/localization.md`. No English left in a translated screen.
- **Roles.** Owner, editor, viewer. Hide actions a role cannot take rather
  than leaving dead buttons; the server enforces the same rule.
- **Agents.** Anything a person can do should be reachable through the
  agent API (OpenAPI), MCP and, where it fits, the CLI.
- **Outside the app.** The public payer page and its PDF, reminder and
  calendar text (`shared/delivery-copy.ts`), demo mode (`DUES_DEMO=1`).
- **Same pattern elsewhere.** When you fix a dialog, a hover or a picker,
  find every other place with the same defect and fix those too.

## Verifying

```bash
npm ci
npm run typecheck && npm run lint && npm run format:check
npm test                                  # Vitest: shared/, server, API
npm run build && npm run test:e2e         # Playwright against the built app
```

- Node 24 or later. E2E tests run against `dist/`, so build first, and
  install the browser once (`npx playwright install chromium-headless-shell`,
  plus `webkit` for Safari). Set `E2E_PORT` to a free port when another
  agent may be running them. `E2E_WEBKIT=1 npm run test:e2e` runs only the
  Safari checks (locales, the currency, card and payer pickers, dialogs
  that keep still as they open, pages that keep still as their content
  changes, the phone layout held sideways, the update dialogs, and a
  stored website that is no address), not the full suite.
- A flaky test needs a diagnosis. Raising a timeout or adding a retry hides
  the bug.
- To look at a built app by hand, run `node dist/server/index.mjs` with a
  throwaway `DUES_DATA_DIR`, a free `DUES_PORT`, `DUES_FX_SYNC=0` and
  `DUES_BASE_URL` set to the address you open. Create the owner first with
  `node dist/server/cli.mjs create-owner` under the same `DUES_DATA_DIR`
  (password on stdin, as `scripts/e2e-server.mjs` does); without it the
  CLI writes to `./data`. Passkeys, push and PWA install need trusted
  HTTPS. A pull request with a visible change carries before and after
  screenshots.
- Before claiming a bug or a number is wrong, reproduce it on data. Some
  behaviour that looks odd is a deliberate rule documented in
  `docs/architecture.md`.

## Interface taste

The bar is a mature product, not a template. Look at how strong products
solve the same problem, then design our own version.

- Use the components in `src/components/ui` and `src/components/app`, never
  native selects, date inputs or browser menus. The one exception is the
  public payer page, whose language picker stays native for in-app
  browsers.
- Nothing moves unless the user moved it. Dialogs open at their final size
  and do not grow, jump or scroll by a pixel. Filters, steppers and menus
  keep their position when their content changes. Pages do not flash an
  empty or wrong state before the real one.
- Motion is shared. Every menu, select and popover opens with the same
  animation; there are no instant pop-ins next to animated ones.
- Consistency in the details: rounded hover highlights that cover a row's
  trailing action, equal-size buttons side by side, one copy-button
  behaviour (the icon becomes a check, the label stays).
- Minimal means fewer controls and less text, never hiding what the user
  came for. Remove explanatory sentences that add nothing.
- After a mutation the screen reflects it at once. Errors are worded for
  people and offer a way forward; raw messages such as `undefined` never
  reach the screen.
- Lists that can grow are paged, virtualized or collapsed behind
  "Show all".
- Do not hard-code what the platform knows (time zones and plural rules
  come from `Intl`) or limit what a person may choose without a reason.

## Copy

Plain, serious, complete sentences. Use the terms in the glossary of
`docs/localization.md` (a refund is not a payback, a request is not a
charge). Public copy describes a product that is running today. App
strings start in `src/i18n/en.ts`; reminder and calendar text in
`shared/delivery-copy.ts` and `shared/delivery-locales.ts`. Update every
locale when the meaning changes.

## Where code lives

- `server/`: Hono app, auth, the main ledger writers with their rules
  (`store.ts` for subscriptions, payments and paybacks; `spending.ts` for
  statement lines, splits, statement imports and classification;
  `transfer.ts` for JSON import and export), `ledger-reads.ts`
  (cached derived views), importers, FX, reminders and channels, PDF
  worker, agent API and MCP, CLI.
- `shared/`: the isomorphic domain used by server, client and tests:
  money, dates, FX, analytics, budgets, locales, delivery copy.
- `src/`: the web client. `pages/` are routes, `features/` group screens
  by area, `components/ui` holds the shadcn primitives on Base UI,
  `components/app` the app's own building blocks, `i18n/` the catalogs.
- `drizzle-control/`, `drizzle/`: generated migrations. The control
  database migrates when the server starts, each ledger when its
  workspace is first opened.
- `tests/`: Vitest suites; `tests/e2e/` Playwright flows.
- `docs/`: `architecture.md` (model, invariants, performance),
  `localization.md`, RFCs.

Read `docs/architecture.md` before changing the ledger, paybacks,
renewals, reminders or caching.

## Commits and releases

- Conventional Commits in plain English, describing the change from the
  user's side: `fix(web): keep a form dialog's actions in place as it
opens in Safari`. The body says what was wrong and how it is fixed.
- One coherent change per commit. No AI attribution or co-author trailers.
- Pushing a `v*.*.*` tag publishes a Docker image to GHCR and drafts a
  GitHub release; publishing that draft signs it and offers the update to
  every install (`RELEASING.md`). Only the maintainer pushes version tags
  and publishes releases.

## Documentation

Agents can read the code. `docs/architecture.md` holds decisions, invariants
and traps that the code cannot show; when one changes, rewrite the passage
instead of appending a new one. Do not commit plans, review notes or
scratch files (`.reviews/` is excluded for that reason).
