# Architecture

## Overview

```
browser ──HTTPS──▶ reverse proxy ──▶ Node process (Hono)
                                       ├── /api/auth/*   Better Auth (sessions, passkeys)
                                       ├── /api/setup    first-run owner creation
                                       ├── /api/session/password  password fallback
                                       ├── /api/invites/* invite and reset links
                                       ├── /api/v1/me, /workspaces, /admin  people (session)
                                       ├── /api/v1/*     ledger API of one workspace
                                       └── /api/public/claim  shared payback request
                                       └── /*            built web app (SPA)
                                     DUES_DATA_DIR/dues.db            accounts, workspaces, rates
                                     DUES_DATA_DIR/workspaces/<id>.db one ledger each (WAL)
                                     FX sync every 6 h → CBR, ECB/Frankfurter
```

One process serves the API and the static web app from the same origin, so
there is no CORS surface and cookies stay first-party.

| Layer   | Choice                                                                                                                                                                                                          |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server  | Node.js 24+, Hono, Zod validation                                                                                                                                                                               |
| Storage | SQLite via better-sqlite3 (WAL), Drizzle ORM and migrations                                                                                                                                                     |
| Auth    | Better Auth: passkeys first, owner password as fallback (no email), server-side sessions, rate limits                                                                                                           |
| Client  | React 19, TanStack Router, Query and Virtual, shadcn/ui on Base UI, Tailwind CSS 4, charts drawn as SVG by hand (`src/components/ui/chart.tsx`)                                                                 |
| Tooling | Vite 8 (Rolldown, Lightning CSS), TypeScript 7 for type checking (TypeScript 6 only as typescript-eslint's parser until it supports 7), oxlint then ESLint (React Compiler rules), Prettier, Vitest, Playwright |
| Shared  | `shared/`: money, dates, FX conversion and analytics, used by server and tests                                                                                                                                  |

## Directory layout

```
server/           HTTP app, auth, data access (store), FX sync, import/export, CLI
shared/           isomorphic domain: types, schemas, money, dates, fx, analytics
src/              web client (pages, components, i18n)
drizzle/          SQL migrations of each workspace ledger (drizzle-kit),
                  applied when the workspace is first opened
drizzle-control/  SQL migrations of the control database dues.db (accounts,
                  workspaces, rates), applied when the server starts
deploy/           systemd unit, reverse-proxy examples (docs/reverse-proxy.md)
tests/            Vitest: unit tests for shared/, API integration tests
```

## Data model

```
Service 1──* Plan            (rank orders tiers)
Service 1──* Account         (renewal terms: interval, auto/manual/off)
Account 1──* Payment ──? Plan
Payment ──? Payment          (refundOf, duplicateOf)
```

**Payment** is the source of truth. Fields worth noting:

- `kind`: `subscription` buys a period of access; `one_time` is a fee or a
  lifetime purchase; `top_up` is prepaid credit; `refund` returns money and
  is subtracted.
- `status`: `paid`, `pending`, `void`, `failed`. Only `paid` money counts.
- `amountMinor` + `currency`: what was actually paid, in integer minor units.
- `periodStart`/`periodEnd`: optional explicit coverage (end exclusive). When
  absent, coverage is one account interval from `paidOn`. Zero-length periods
  (`periodStart === periodEnd`) and subscriptions refunded in full give no
  coverage and never renew. Mid-cycle plan changes trim the replaced
  subscription's `periodEnd` to the new plan's start and optionally record the
  prorated refund in the same transaction (`composePayment`).
- `faceAmountMinor` + `faceCurrency`: the vendor's price when you paid a
  reseller in another currency.
- `creditAmountMinor` + `creditCurrency`: a top-up only, what the service
  added to its balance when it kept part of the charge (a fee, a spread the
  receipt does not itemize). The charge stays one record with one amount,
  so the bank's one line still matches it and spend counts the whole charge;
  the difference is never stored as a payment of its own. Empty means the
  top-up credited its face value, else its amount. It is not a face value
  on purpose: the face value is the price a statement line is matched by,
  and a card in a third currency needs all three figures.
- `duplicateOfId`: this record documents a charge already counted elsewhere.
- `fromBalance`: paid from credit kept at the service (an earlier `top_up`)
  rather than by card. It takes effect (buys its period, sets the plan and
  monthly cost) but is not spending of its own, has no card, payer or budget,
  and never links to a bank statement line; the top-up carries all of those.
  An account's remaining credit is derived per currency from its top-ups
  (their credit, else their face value, else their amount) less
  balance-paid charges. A refund of a top-up to the card takes back the
  share of that credit matching the share of the charge it returns (by
  the price when both carry one, since a card in another currency returns
  it at a new rate). Refunds of one top-up add up first, so parts that
  make the whole take back all of its credit and never more. An account
  opened by a top-up does not renew until its first paid subscription is
  recorded through the compose write, which turns renewal on at the
  interval the subscription's period implies; an account holding anything
  but top-ups and their refunds keeps the renewal it has.
- `source` + `externalId`: unique together, so re-importing a file is
  idempotent.

Every write goes through `server/store.ts`, which enforces cross-entity rules
(a plan must belong to the account's service, duplicates link to a primary
record, accounts and services with payments cannot be deleted) and appends
to `audit_log`.

Money tables sit beside the ledger:

```
PaymentMethod ←? Payment ?→ Party        (who pays the charge back)
Party 1──* Claim 1──* ClaimLine *──1 Payment   (a charge is claimed once)
Party 1──* Payback 1──* Settlement *──1 Claim  (money received, spread over requests)
```

A claim line stores the amount agreed in the claim currency, converted at
the charge day's rate when the claim is made, so later rate changes do not
alter a request that was already sent.

A payback is one transfer from a payer, in the currency it arrived in. Its
settlements are the parts applied to requests: `amount_minor` in the request
currency, `source_minor` taken from the payback. Rules (`planPayback` in
`server/store.ts`, shared by the preview, the write and agents):

- The money pays only what the write names (`cover`, required): the chosen
  open requests oldest first, then one new request of the chosen charges
  not requested yet (each payment with its own refunds), made only if the
  money reaches it. Nothing else the payer owes is ever touched.
- A request is settled only when the money covers it in full at the rate of
  the day it arrived; the last one reached may be paid in part, never
  settled by rounding. A request the money is worth less than one unit of
  is skipped.
- What is left over (`amount − Σ source_minor`) is kept by the owner as
  rounding or a gift, and only when the write names it exactly
  (`keepMinor`); otherwise nothing is written and the 409 carries the plan.
  Rounding below one unit of every request it paid in another currency
  (`dust`) is kept without asking. There is no credit towards later debt.
- Undoing a payback removes its parts and the request it made, unless other
  money was received for that request or a live link shows it.
- A request with money received for it cannot be deleted (`RESTRICT`).
- A backup never adds parts to a payback already here, and a payback names
  the request it made only if it paid part of it.

Settlements written before migration 0018 became one payback each; older
paybacks spread over several requests cannot be regrouped. A renewal
inherits the payer of the period it renews, falling back to the account's
default.

## Everyday spending

Bank statements live beside the subscription ledger (RFC 0001):

```
MoneyAccount 1──* Entry 1──* Split ──? Payment      (a bank charge that paid a subscription)
                          Split ──? Party        (who gave or owes it)
                          Split ── transferGroup (the other leg of an own-account transfer)
```

- **Entries** keep the bank's line verbatim with a fingerprint unique per
  account (bank reference, or a hash of time, amount and normalised text
  plus the occurrence number), so re-imports add only new lines and a hold
  becomes the posted line.
- **Splits** carry a `purpose`, which decides the totals: everyday spending,
  subscriptions, income, transfers between own accounts (never counted),
  refunds, money lent or paid back.
- **Names are read, not stored.** A card descriptor (`MOSKVA\FRESHMARKET 28514K`,
  `YANDEX 4121 GO` under the aggregate code 3990) is turned into a name
  (`Freshmarket`, `Yandex Go`) by `shared/merchant.ts` each time a line is shown
  or searched, so a better parser reaches every line already imported and
  the fingerprint never depends on it. It drops only what is certainly
  noise (the place, facilitator prefixes, trailing store and terminal
  numbers) and never guesses Cyrillic from a transliteration; the owner's
  name for a line (`payee`) always wins. There are no merchant logos: a
  bank draws them from a merchant database, and a hand list or a guessed
  website would cover a few shops and send spending out. Lines show their
  category's glyph, and a line linked to a subscription the service's icon.
- **Classification:** owner rules, then built-in rules (own-account
  transfers, cashback, common merchants), then the merchant category code
  (the real one inside an aggregate code), then the bank's own category
  name. The bank's name only ever picks a purchase category, never a
  purpose, and names of money movements ("Переводы") or of nothing in
  particular ("Прочие расходы") are ignored. Every import re-runs this over
  lines nobody has decided, so a better built-in rule also re-files older
  lines; what the owner sets by hand is never overwritten. A regex rule
  runs over every line on the server's thread, so `shared/regex-safety.ts`
  refuses patterns that can backtrack without bound (a variable repeat
  inside a repeat, overlapping alternatives under a repeat, wildcards that
  can trade characters, backreferences) and those whose cost grows with
  the cube of a line (two chained wildcards in a pattern that can start
  again inside the first, `x.*a.*b`; `^x.*a.*b` is fine, and so is
  `.*кофе.*`: a repeat that ends the pattern never gives characters back).
  The rule writer refuses them (409); backups restore them, and they are
  checked again when compiled, so a stored one, whether restored or written
  before a check existed, matches nothing. Such a rule is never rewritten:
  `listRules` marks it `problem: "unsafe"` (the API and MCP carry it),
  Settings → Statements lists it for the owner to delete, and the server
  logs at start how many each workspace has. What passes can still cost
  the square of a text's length, so a pattern reads only the first
  `RULE_TEXT_MAX` (256) characters of a text; `contains` and `equals` are
  linear and read all of it.
- **Matching:**
  - transfer legs are paired globally across accounts (both legs flagged
    first, then the closest day), and automatic pairs are rebuilt on every
    run;
  - bank charges link to subscription payments within three days, one to
    one, only for digital or unexplained lines, so a charge is counted
    once. A line filed under services by the "miscellaneous" code alone
    (7299, where payment processors put what fits nowhere) may take a
    payment of exactly its amount that no other line wants, always as a
    guess, and gives it back when a digital charge of that amount arrives.
    Three passes, each only over what the previous left:
    1. the exact charge: the same money in the account's currency;
    2. the merchant's amount a payment was written in (an older record, or
       a payment made without a card);
    3. a payment's face value meeting the line's merchant price: always a
       guess, since the payment holds the rate's estimate.
  - a guessed link gives way to an exact charge found later, on either
    side: a payment taken from its guessed line, or a line taken from its
    guessed payment. The owner's own links never move. A line and a payment
    that name two different cards, or a card on another account, are never
    linked, by matching or by the owner; the same rule rechecks links when
    payments change.
  - matching never rewrites a payment, so undoing an import leaves the
    ledger as it was. A link to an older record written in the merchant's
    currency, on a card charged in the line's currency (or not yet set),
    goes to the owner as a guess. Confirming a guessed link (only a whole
    posted line: a hold may still change) writes the line's figure and
    currency into the payment when it held the rate's estimate or such an
    older record (its price then kept as the face value), unless a request
    was already made from it or its card is charged in another currency
    than the line's.
- **Cards and currencies.** Every money account has one currency, and a card
  is charged in the currency of the account it draws on (or its own, until
  it is linked to one). What left the card is the amount, in that currency;
  a price in another currency is the payment's face value or the line's
  merchant price. Budgets, card totals and paybacks count the amount. The
  server refuses a new or changed payment on a card in another currency than
  the card's; records written before a card had its currency stay as they
  are and show under "Needs review" until the owner enters the bank's
  figure. An account keeps its currency once it has lines, and its cards
  follow it. A hand-added line paid with a card that has no account yet
  draws on the one account that answers to the card's ending, or else gets
  one in the card's currency answering to it; a card added after its
  statement is tied to that account at once. A statement line names its card
  by the last four digits: the card on that account, else the only unlinked
  one in the statement's currency, else none. A hand-added line and a
  statement line of two different cards never join, nor does an export in
  another format take one card's operation for another's. Hand lines join a
  card's rows first; only a card no hand line names falls back to hand lines
  without a card, and a row naming no card never takes a hand line its card
  still has rows for. Only untouched holds give way to a hand line, the same
  in the preview as in the import, and a bank price replaces the owner's
  only as a whole. When a statement joins a hand-added line, the card and
  price the owner wrote are kept (`hand_*`) and come back if the import is
  undone (a card deleted meanwhile does not). Migration 0021 and restoring a
  backup set a linked card to its account's currency; a backup whose account
  is in another currency here is refused. An account takes only statements
  in its own currency: one T-Bank account name exported in two currencies is
  two accounts.
- **Card totals** (`shared/card-totals.ts`): the posted lines paid with a card
  (spending, fees, subscriptions, less refunds), plus its payments no posted
  line paid with any card explains, each in the currency it was recorded in.
  The line says which card the money left, so a payment linked to it adds
  nothing on its own card. Transfers, income and paybacks are not spending.
  A card's turnover is never inferred from its account, which several cards
  may share. Payments without a card are shown apart, by the same rule. The
  line aggregates are kept until a line's money, day, state or card, or a
  split's money, purpose or payment really changes (temporary triggers
  comparing old and new values), or another process writes the ledger.
- **Importers** (`server/importers`): T-Bank CSV, Alfa-Bank CSV and XLSX,
  T-Bank and Sber PDF, and any bank's CSV by its column names. They use a
  small XLSX reader over fflate with real decompression caps and refuse
  malformed files. A file is untrusted input on the server's one thread,
  so every stage is bounded: a CSV field or XLSX cell holds at most 10 000
  characters, and a sheet's cells at most as much text as it may inflate
  to (a shared string is stored once but can be named by every cell); a
  PDF line is cut at 2 000 characters; and `finish()` cuts every text a
  line keeps to `STATEMENT_TEXT_MAX` (`shared/limits.ts`) before anything
  classifies or stores it. The fingerprint is hashed from the uncut texts
  first: lines stored whole by earlier releases keep their identity, so a
  re-import does not add them twice. A backup's longer texts (from those
  releases) are cut the same way as it is restored, with the fingerprint
  it carries.
  Statement patterns run on every line, so none may backtrack: an amount
  repeats only items the next one cannot take, and an amount searched for
  anywhere in a line may not start inside a run of digit groups. A Sber
  PDF's operation lines are read from the end (balance, then amount);
  how an amount that reads two ways is settled is a decision below.
  Which neighbour came before is read from the balance chain (how many
  pairs chain in each order); on a tie the summary's balances, then the
  times, decide, since operations of one minute, or listed by processing
  day, do not order by them. Only a line that ends in a balance (a
  currency mark, an amount abroad and seconds allowed) after the
  "Расшифровка операций" heading that the operations follow counts as an
  operation, so period lines and page footers pass; a second line whose
  operation was not read refuses the file, so a header in an unknown
  shape cannot take its operation with it. The summary is gathered from
  every line above the operations (columns with values below, a value
  after each label, one figure a line; "Всего пополнений" or the newer
  "Пополнение", "Остаток на" or "Остаток по счёту на"), and balances at
  two days are ordered by day. An amount abroad is read in its own
  currency's minor units and signed by the operation (a "+0,00" ruble
  amount is a credit); one that does not fit stays in the description. Operations are checked against its totals, or without
  totals against its balances: some statements print balances that
  disagree with their own totals (Ev2geny/Sberbank2Excel#52). A line
  nothing can settle, an operation without its second line, or
  operations that do not add up refuse the file instead of being dropped
  or guessed. Reading
  a PDF's text is the PDF library's work and has no such bound (a 612 KB
  file with one compressed page inflated to 1.3 GB), so a release reads
  each PDF in a fresh worker thread of its own
  (`server/statement-worker.ts`), one file at a time, the next only once
  the last thread is gone. Its memory is bounded two ways, because the
  library decodes in two ways, and both are required. Content streams,
  fonts and character maps are inflated natively through
  `DecompressionStream`, off the JavaScript thread and as fast as the CPU
  allows; the thread replaces that global with one that counts every chunk
  before the library sees it and stops at 192 MB in total and 96 MB in any
  one stream (the library copies a stream's chunks into one buffer at its
  end, so it briefly holds twice the stream), so that bound holds on any
  CPU (`server/importers/inflate-cap.ts`). A stream past a cap is held
  back, not failed: the library answers a failed `DecompressionStream` by
  inflating the same stream again in JavaScript. Much never reaches the
  native inflater at all: predictors, LZW, object streams, an image posing
  as a font, a Flate stream whose header Node refuses but the library does
  not (a window size past 32 KB, CINFO above 7), and from pdf.js 6.5 any
  Flate stream under 1 KB compressed, which it inflates in JavaScript. All
  of that, and the library's own objects, is bounded only by readings of
  the thread's heap and buffers, which interrupt JavaScript: the first as
  soon as the thread is online, then every 25 ms until it is gone (the
  next only after the last one answered, and a reading the thread could
  not give is asked for again, never the end of the watch); the thread
  ends past 192 MB. Buffers count when they are allocated, before their
  pages are touched, so one huge allocation is caught before it costs
  memory. The heap itself is capped at 256 MB (a 400-page statement peaks
  near 50 MB). With a 45-second deadline, a file past any of these fails
  alone as "too much to read". A request waits at most 10 seconds for its
  turn and is told the server is busy (503), so it stays within a proxy's
  usual minute. The release bundle leaves out the
  in-process fallback that tests and `tsx` use, and with it the PDF
  library: a release without the worker file says so instead of reading on
  the server's own thread, and a worker that cannot load a chunk of its
  code is a logged server error (500), never "Unreadable PDF".

## Themes

`shared/theme.ts` defines a closed set of color roles. Built-in themes are
immutable; a custom theme names a base and overrides roles with `#RRGGBB`
values only. Values reach the page through fixed CSS custom properties
(`themeCssVars`), both from React and from `public/theme-init.js`, which
applies the cached palette before first paint and accepts only the same
variable names. Writing a theme turns transitions off for two frames
(`theme-switching`) so colors switch at once, but only when a color or
light and dark actually changes: with nothing cached, the first write puts
the stylesheet's own default palette in place, and holding transitions off
then took the app's first motion with it. Each color also gets a `-rgb` companion with its channels
(`--brand-rgb: 169 79 42`) for browsers without `color-mix()`; see the
Safari 15 decision below. Saving is per theme (`PUT /api/v1/themes/:id`) and checks
WCAG contrast on the server.

**Glass is a material, not a palette.** Frost (light) and Smoke (dark) are
the default built-ins; Ink, Paper, Onyx and Chalk stay selectable, and every
theme, custom ones included, gets the same materials from `src/index.css`:
`glass` for what floats briefly (menus, selects, popovers, toasts),
`glass-panel` for what holds a task (dialogs, sheets, drawers), `glass-bar`
for what content scrolls under (the app bar, sticky headers) and
`glass-pin` for a sticky strip inside a panel. Each is a complete recipe
(fill from `--popover` or `--background`, blur, hairline, sheen, shadow),
so components add only a radius; pages and cards stay solid
(`card-surface`), because a long list of blurred cards is expensive to
scroll and blur only reads as glass over moving content. Glass turns solid
without `backdrop-filter`, with `prefers-reduced-transparency`, and in
Safari before 16, which redraws a blurred layer on every animation frame.
A layer inside a blurred panel is not blurred again (the panel is its
backdrop root), so `glass-pin` is nearly opaque. Radii nest on the Tailwind
scale rather than custom names, so `cn` still merges them: `rounded-lg`
(10px) for inputs and rows, `rounded-2xl` (16px) for menus and cards,
`rounded-3xl` (24px) for panels; actions, chips and badges are pills.
Quiet fills are the theme colors `wash`, `wash-strong` (a tint of the text
color, legible on any surface) and `scrim`.

**The page is one surface at every width.** It is the card's tone
(`--background: var(--card)` on `SidebarInset`), and cards on it are
drawn by their hairline and lift, not by a darker page: a phone shows a
page exactly as the desktop's inset does. The background tone is for the
chrome around the page (the sidebar and the inset's gutters) and for what
floats over it (sheets, dialogs). A gray page with white cards on the
phone was dropped: the same screen read differently on each device, and
the desktop's inset cannot be gray without a third tone for the chrome
in every theme. The browser's bar (`theme-color`) takes the tone at the
window's top edge: the page's on a phone, the background's from the
desktop layout on.

**The desktop page is an inset surface beside a sidebar that folds away.**
The app's background takes the sidebar's tone and the page sits on a
rounded surface with a small gutter around it; folding the sidebar (the
toggle or ⌘B) slides it out entirely, as native apps do, and the page grows
to the window. The page still scrolls with the window, because its long
lists are window-virtualized and sticky headers pin to the viewport, so it
cannot clip itself: a fixed frame (`SidebarFrame` in
`src/components/ui/sidebar.tsx`) draws the rounded outline and paints the
gutters and corners with a shadow spread past the viewport. The sidebar
keeps its width and moves by its `left` edge while the gap beside it
changes width, both on one curve (`--sidebar-duration`, `--sidebar-ease`).
Neither is a transform on purpose: a transform runs on the compositor and,
whenever the main thread is busy laying the page out (charts re-measure
on every frame), the sidebar arrived early and slid over the page while
the page caught up in a jump. Freezing the page at its final width for the
fold was tried and rejected: the first frame cuts the right column. The
page relays out on each frame instead (under a millisecond at 1280 px),
but its layout holds still: while the sidebar moves, the page's container
queries read the width the page has beside the open sidebar, so folding
keeps that layout until the page is still and unfolding takes it at once.
On a tablet that is the payments table becoming a list, or the settings
rows stacking, exactly once and never mid-move. The hold (`fold-hold` in
`src/index.css`) is padding on the container that its child reaches back
over, sized from a registered property on the sidebar's own transition, so
it is exact on every frame; `tests/e2e/page-still.e2e.ts` checks it in
Chromium and WebKit. The test pauses the fold's transitions and reads the
page at set points of the move rather than on the frames the browser
draws: a busy machine gives WebKit two or three frames of the 300 ms, or
none, and a test that counted them failed at random. A new container that
spans the page needs the hold too.

**The desktop layout needs a window regular in both directions.** The
sidebar and the inset page start at 48rem wide _and_ 30rem tall
(`DESKTOP_QUERY` in `src/hooks/use-mobile.ts`; Tailwind's `md` is
redefined to the same query in `src/index.css`). A phone on its side is
wide enough for the desktop layout (up to about 956 by 440) but keeps the
phone layout and its tab bar, as native iPhone apps keep theirs; tablets
are at least 744 tall either way. The width-only breakpoint swapped the
whole layout while a phone turned, and an iPhone home-screen app answered
the swap by leaving its fixed bars where the old layout had them: the tab
bar part-way up the screen, scrolling with the page, until the app was
reopened. That is a WebKit fault in the standalone viewport, not ours,
but nothing reliable can be done from script once it has happened (the
stale positions are in the UI process and the page's own measurements
agree with them), so the layout no longer changes with orientation at
all. A pinned-shell layout (a fixed `html` with its own scroller) avoids
the whole class of bugs but would cost window virtualization, sticky
headers and scroll restoration; it was not worth it for this. In the
phone layout on its side, the bars and the page pad themselves by the
horizontal safe areas, which `viewport-fit=cover` otherwise leaves under
the notch. Hand-written media queries repeat the query in `min-width`
form for Safari 15, and `scripts/legacy-css.ts` restates the main
container's rules for a phone layout of any width.

**A dialog scrolls as one piece.** A form dialog, its phone sheet, an alert
and a sheet each have one scroll area (`DialogBody` for forms) that holds
the title and its close button, the fields, then the actions. A
short dialog shows all of it; a long one scrolls to its actions, which come
after the last field on the panel's own glass with no fill or rule of their
own. Actions pinned to the bottom edge were dropped: they stayed on screen
over every form, drew a band of a different tone under themselves, and
needed a script to follow the phone keyboard, compact the buttons and keep
Tab from hiding a field under them, while Safari still showed them dropping
into place as a dialog opened. In the flow, the browser scrolls a field
reached with Tab into view, and Base UI's keyboard provider keeps a focused
field above the keyboard. A dialog still opens at its final size, without a
pixel of movement inside it, and glides between heights as its form changes
(`useAnimatedHeight`); `tests/e2e/dialogs.e2e.ts` checks both in Chromium
and WebKit. It reads the actions' place from layout offsets, not as the
difference of two bounding boxes: while a panel slides in on the
compositor, WebKit computes its boxes from the clock at the moment of each
read, so two reads in one frame disagree by a few pixels when a
millisecond passes between them, and nothing has moved.

**One modal hands over to the next without a flash.** A command in ⌘K
that opens a form used to close the palette and open the form as two
separate modals. The palette's scrim faded out while the form's faded in,
so the whole page brightened for a moment, more so while the form's code
was still loading and for a blank frame with reduced motion; and the
palette left as an empty panel, its rows dropped on the first frame of its
exit. Three rules now hold. A command that opens a dialog returns a promise
of its opener (`Run` in `src/components/app/command-menu.tsx`, the payment
form's `prepare` in `payment-dialog.tsx`): the palette stays up, with a
spinner if it is slow, while the form's code, its first mounting and any
data it needs arrive, then closes in the same commit as the dialog opens.
A backdrop that mounts while another is leaving takes the dim over
(`useScrimHandoff` in `src/components/ui/overlay-presence.tsx`): the
leaving scrim holds at full strength under its fading popup until Base UI
hides it, and the new one skips its fade-in and shows in that same frame,
so the dim neither dips nor doubles and the leaving panel keeps its
brightness. Without `:has` (Firefox before 121) the handoff is off and the
old crossfade remains, which is better than a doubled dim. And a closing
modal keeps the content it had while it leaves (`OverlayContent`, fed by
each root's `open`): content is usually built from the state that opens
it, and that state is cleared as the modal starts to close. Each opening
still starts afresh, including one that catches the modal mid-exit. And
every modal comes in with its entrance, also one that mounts already
open (the first ⌘K, a form whose code has just arrived, the home screen's
"Add payment"): Base UI shows such a root at once, as it would markup open
when the page loaded, so each root renders closed once and opens before
the first paint (`useEnteringOpen`). Mounting closed and opening a frame
later was not enough, as React may commit the two together. A
shared scrim behind every modal was considered and dropped: a drawer's
scrim follows its swipe, and a modal opened over another should still dim
the one below. `tests/e2e/modal-handoff.e2e.ts` reads the dim and the
leaving panel's content every sixtieth of a second of the animations' own
time, for the desktop dialog and the phone's sheets, in Chromium and
WebKit. The product tour's offer is part of
the page, so it sits under every scrim and dims with the page; it used to
float over them, bright beside a dialog and over the phone's search sheet.
Toasts stay above: they answer what was just done in the dialog.

## Large ledgers

Measured with `npx tsx scripts/bench.ts 1000000` (a million synthetic
statement lines over six years, Apple M-series); the first call fills the
month cache, the median is what a repeated or neighbouring step costs:

| Request                          | First  | Median |
| -------------------------------- | ------ | ------ |
| Spending, this month             | 0.8 s  | 11 ms  |
| Spending, a month two years back | 0.9 s  | 65 ms  |
| Spending, the month before it    | 151 ms | 74 ms  |
| Spending, a past year            | 0.8 s  | 2 ms   |
| Spending, all time               | 2.4 s  | 1 ms   |
| A page of operations             | 2 ms   | 2 ms   |
| Counters                         | 3 ms   | 2 ms   |

A month's median is mostly its budgets, which read the month's own lines
and those of the periods it shows.
Before the month facts held the suggestions, every past month read and
hydrated its twelve months and everything after them: 360 ms a step on
150 k lines, 12 ms now.

How:

- **Lines are paged, not shipped.** `/spending/operations` returns 100 lines
  at a time with a keyset cursor (no OFFSET) over the date index, filtered
  and searched on the server (a deterministic `ulower` SQL function folds
  Cyrillic, which SQLite's `lower` does not). The client keeps pages in an
  infinite query and renders them with TanStack Virtual: a few dozen rows
  are in the DOM whatever the length. Counts stop at 10 000 ("more than").
- **Month facts are cached, invalidated precisely.** Totals, the lines to
  sort, the largest spending and each merchant's digital charges ("Looks
  like subscriptions") are additive per month, so each month is computed
  once per currency and rates version and a period merges its months. The
  suggestions cover the twelve months ending with the period, never past
  the current one. Computing a month reads its own lines and the payments
  paid in it, or in the run of months computed with it (the paid-day
  index), never the whole ledger; whether a posted line anywhere already
  paid one of them is asked of the ledger per payment. Temporary SQLite
  triggers on the ledger connection record the months of every line, split
  and payment written (whatever code wrote it), each month once however
  many rows a write touches; only those months are computed again. A write from another process (the CLI) changes
  `PRAGMA data_version`, which drops the cache. Each currency keeps at most
  2 500 months (about 200 years of history), the least recently read dropped
  first, and all time starts no earlier than 1900-01: a mistyped year would
  otherwise span thousands of empty months. A month's budget totals are cached
  per spending revision and rates version, while entry queries never read
  `entries.raw` and aggregate with `total(...)` to avoid 64-bit SQLite integer
  overflow on large ledgers. Operations search uses a single combined
  `entry_matches` UDF and caches filtered counts per revision.
- **A step is ready before it is taken.** The page asks for a period's view
  and its first lines side by side (the route loader too). Pointing at or
  focusing an arrow or a range loads that period, and the month before is
  loaded once a month has settled; the current month is always asked for
  without a month, so it has one cache entry. Figures are plain text: digit
  rolling (NumberFlow) on the eighteen figures of a month cost about 450 ms
  of style recalculation per step and could leave a digit over the
  currency sign; plain text costs about 50 ms in all.
- **Matching is scoped.** Editing a payment re-checks only lines linked to
  payments and lines near an unlinked payment with its amount. A line
  added, deleted or classified by hand (one or many, without a new rule)
  and a guessed link decided rerun the whole pass over the lines within a
  week of the days they touched: transfer legs and a charge and its
  payment are at most three days apart, so nothing outside can change.
  Pairs with a leg in that window are let go whole, and a leg just outside
  joins the pass; a bill keeps what shares outside it already took. A
  test compares each such write with the full pass on the same ledger.
  The full pass (reclassify everything, pair transfers) runs on imports,
  rule changes and the owner's own names. Matching itself indexes
  payments and inflows by amount and day, so 5 000 charges against
  5 000 payments take milliseconds, not seconds.
- **Indexes and statistics.** Partial and covering indexes for paybacks,
  friends' shares, unsorted/doubtful splits, counted active payments, ordered
  lists, and control-DB memberships/invites/avatars (`drizzle/0029`,
  `drizzle-control/0010`), so counters, filters and deletes never scan the
  ledger; SQLite runs with `temp_store = MEMORY`, 64 MB ledger cache (16 MB
  control), 256 MB mmap, and `PRAGMA optimize` on open and every six hours so
  the planner does not pick an index that matches every row.

### Subscription payments

Measured with `npx tsx scripts/bench.ts 100000 100000` (100 k statement
lines and 100 k payments over 1 000 accounts):

| Request                      | Before              | Now                    |
| ---------------------------- | ------------------- | ---------------------- |
| What the app loads first     | 4.6 s, 64 MB ledger | 0.5 s once, 2 ms after |
| A page of payments, a search | (all rows at once)  | 2–40 ms, 69 KB         |
| Counters, Money              | 250–280 ms          | 8–20 ms                |
| Adding a payment             | 18.6 s              | 0.1 s                  |
| Spending, a month of budgets | 211 ms              | 8 ms                   |
| Payments page in the browser | 0.65 s, 32 k nodes  | 30 ms, 2 k nodes       |

How:

- **The app never loads the whole ledger — and each screen reads only its
  slice.** `/ledger/summary` holds full subscription summaries for API callers;
  screens fetch compact, revision-cached slices: `?scope=overview` for the
  Overview (~30 KB raw / ~7 KB Brotli even at 2 000+ accounts), `?slim=1` for
  Subscriptions, `/services/:id/summary` for one service, `/accounts/:id/hints`
  when a payment form opens, `/money/owed` for the compact owed strip,
  `/spending?slim=1` (dropping historical series and capping `outside`) and
  `/spending/catalog?scope=spending` (omitting rules/imports outside Settings).
  Payments come from `/payments` a page at a time, filtered and searched on
  the server. What a statement line or a payback shows of its payment comes
  with the line (`/spending`, `/spending/operations`, `/money`); a renewal
  reads its payment from `/payments/lookup`. `/ledger` stays whole for
  automations; agents read `/subscriptions` (see "Agents read names and
  exact decimals" under Decisions).
- **Derived once per change.** `server/ledger-reads.ts` keeps the derived
  view of each open workspace (up to eight, and 300 k payments together, in
  memory) until something it reads changes: temporary triggers on the
  ledger's own connection count writes to services, plans, accounts,
  payments, payment methods, settings, budgets and budget amounts, whatever
  code made them;
  `PRAGMA data_version` catches another process; the FX version and the
  workspace's local day complete the key. Heavy JSON endpoints (`/catalog`,
  `/ledger/summary`, `/services/:id/summary`, `/money`, `/money/owed`,
  `/money/cards`, `/badges`, `/spending`, `/spending/catalog`) serialize once
  per revision, lazily pre-compress Brotli and gzip buffers on demand, and
  answer conditional requests with strong `ETag` / `304 Not Modified` (the
  client keeps an in-memory ETag cache invalidated on writes, workspace
  switches and sign-out). Pages of payments are binary searches over the
  cached, totally ordered rows (paid day, when recorded, id), so totals per
  month and the review filter use the same code as the Overview.
- **Near-linear analytics.** Each account is summarized from its own
  rows, grouped in one pass. Renewal chains, seats and plan segments look
  only at the periods that can qualify (binary search over sorted dates),
  so one account with 20 000 periods is summarized in milliseconds; day
  arithmetic is remembered per date.
- **Matching after a write is scoped.** Lines near unlinked payments are
  found with one indexed query per (amount, day), or for many of them one
  pass over the statement lines with a binary search per amount; only the
  payments those lines point at are loaded.
- **A month of budgets reads its own payments.** Those paid in its
  window (the calendar month and the periods it shows, which reaches at
  most one month either side), those its lines and the bills its friends' shares pay are
  linked to, and the charges any of them refunds, in the ledger's order; a
  test compares each month with the same month computed from every payment,
  with periods that start on the 1st and later.
- **Compressed transfer and consolidated chunks.** The build writes Brotli
  and gzip copies of its text files, served as the browser accepts them, and
  consolidates vendor/shared chunks in `vite.config.ts` (keeping `locale-*`
  isolated for the service worker and `index-*.js` above the precompression
  threshold); large ledger and money reads compress via native `node:zlib`
  Brotli or gzip. Nothing that carries a secret is compressed. Heavy lists
  (reimbursements, cards, service accounts, subscriptions, entity pickers)
  virtualize or fold rows and hoist shared dialogs so screen DOM stays under
  ~1 100 nodes even at extreme data volumes.

## Derived views

`buildLedgerView` recomputes everything from the payments and runs once per
change to the ledger (see "Subscription payments" above): recomputation
keeps the model free of stale aggregates, and the cache keeps it cheap.

- **Totals** are cash-basis: a payment lands in the month it was paid,
  converted at the rate of its day.
- **Grace**: each service has a grace period (default 3 days) during which
  access usually continues after a period ends. Periods closer than that
  read as continuous, and a renewal paid within it continues the same
  subscription, even at a different price.
- **Segments**: coverage on the same plan that is continuous (within grace)
  or overlapping merges into one segment. Seats are the peak number of
  concurrent payments, where a payment made within 7 days of another one's
  end renews it instead of adding a seat.
- **Renewal chains**: a payment made within 7 days of another one's end (or
  after it, within the continuity gap) renews it; each payment renews at
  most one predecessor, preferring the same plan, so a plan change at
  renewal stays one seat. The run-rate sums today's price of every chain
  running today; the upcoming list holds the end of every chain, including
  prepaid periods that start later.
- **Status**: `active` / `due_soon` while coverage runs; `grace` when a
  period ended within the grace window and nothing covers today (overdue,
  or a prepaid period starts later); afterwards `ended` when renewal is
  off, otherwise `expired` (lapsed). Accounts with only fees
  or top-ups are `one_time`.

## Exchange rates

The ECB stopped publishing a RUB reference rate in 2022, so pairs involving
RUB use the Bank of Russia's official daily rates; other pairs use the ECB
through Frankfurter. Rates are stored as "value of one unit in the source's
pivot currency" per day, and cross rates go through the pivot.

Lookups take the latest rate on or before the payment day (weekends and
holidays), within 14 days. Without a trustworthy rate the payment is counted
as _incomplete_ and the UI says so, rather than guessing. Forward-looking
numbers (run-rate, upcoming) use the most recent rate.

Only the currencies the ledger needs are fetched (payments and their face
values, lines and their merchant prices, cards, payers, budgets, the
reporting and spending currencies, and `displayCurrencies`), from 10 days
before the first payment, then incrementally.

`displayCurrencies` is a workspace setting: currencies the spending totals
can also be shown in, beyond the ledger's own (a EUR view of a RUB and USD
ledger). It is a setting rather than a per-browser choice because only
currencies in demand keep their rates current: a currency looked at once
would go stale after 14 days and quietly leave lines out. Adding one fetches
its whole history before the write answers (up to 15 seconds). Which of the
offered currencies a person is looking at is theirs alone, kept in the
browser per workspace. `GET /fx/currencies` offers what can actually be
converted: with downloads on, everything the ECB or the Bank of Russia
publishes (BGN, now the euro, is not offered); with them off, only currencies
with current rates. A view in a currency where no line of the period has a
rate reports `noRates` and shows its totals as unknown, never as zero, and
`ratesLoading` while a running download may still bring them.

A form asking for a
quote (`GET /fx/quote`) with no usable rate for its day (a currency the
ledger has not used, a day before the first rate, a series that stopped)
fetches the rates on the spot for an editor, after any sync already running,
waiting at most five seconds, at most once in ten minutes per pair and day,
and only for days from 1999 to today; the quote only pre-fills what a
card was charged, which the owner corrects with the bank's figure.

## Renewal reminders

Web Push (RFC 8030, 8291, 8292) from the server straight to each browser's
push service; nothing in between and no account with Apple or Google. The
server makes its VAPID key pair once (`vapid.json` in the data directory,
or `DUES_VAPID_*`).

- **What is due** comes from the same derived renewals as the Overview
  (`shared/notify.ts`): upcoming within the person's lead days, due today,
  or overdue (a period that ended inside the grace window with nothing
  recorded after it). Each reminder's key is `kind:paymentId:dueOn`;
  recording the renewal moves the chain on and the reminder is no longer
  due. Archived, banned and non-renewing accounts never remind.
- **When:** one digest per person per day at the hour they pick (any of
  the 24) in their own time zone; renewal dates follow each workspace's
  zone. The person's zone follows the browser with reminders they last
  opened the app in, until they pick one (`time_zone_auto`). The
  scheduler (`server/notifications.ts`) looks every five minutes and
  recomputes from the ledgers instead of queueing events, so a restart or
  a server that was down at the hour needs no bookkeeping: the digest
  goes out once it is back, within three hours of the hour on their
  clock and never past their midnight, and a sent key is never sent again (`notification_log`, 120
  days).
- **Who:** settings, devices and the log live in the control database (a
  person's, not a ledger's). Owners and editors hear about a workspace by
  default, viewers only if they choose. Membership and account state are
  checked on every pass.
- **Devices:** a browser belongs to whoever turned it on last. Ending the
  session it was turned on with (signing out there or from elsewhere, a
  password change) removes it; a session that merely expires does not.
  Securing the account goes by person instead, so browsers whose session
  expired or is gone stop too: a reset (admin link or CLI) and signing
  out everywhere stop every browser; signing out every other device and a
  password change that does so stop all but those on this device's
  session, which a password change moves to the session that replaces it.
  They stop once Better Auth has accepted the request and before any
  session ends (inside its transaction for a password change), and once
  more after the answer, when there is one. Stopping ends new sends; a
  push the push service already accepted may still arrive. A browser on
  this same session elsewhere (a copied cookie) is indistinguishable from
  this one and stays.
  Push services answering 404/410, or ten failures over a week, remove it.
  The push address is never returned by the API. Each person can register
  up to 20 devices and can still refresh existing subscriptions at the limit.
  Registration, deletion and test sends have separate per-person rate limits.
- **Payload:** declarative Web Push (`web_push: 8030`), so Safari 18.4+
  shows it even without the service worker; `public/push-sw.js` (imported
  into the generated worker) shows it everywhere else and routes a tap to
  an open window. Without "names and amounts", the text names nothing.
  Every push shows a notification: browsers revoke silent ones.
- **Outbound:** pushes go through the same connector as icon downloads,
  which refuses private addresses and the server's own at connect time.
  For diagnostics, the server reads up to 2 KiB of an error body before
  cancelling the stream and logs at most 200 characters; the person (and
  the device list) sees only the push service's host and status, so
  whatever answers at a registered address cannot send its pages back.
- **Demo:** off (`DUES_DEMO=1` never starts the scheduler, and the API
  refuses changes).

### Channels

ntfy, Telegram, Home Assistant and a generic webhook get the same digest
as push devices, from the same pass (`server/channels/`). They exist for
servers without HTTPS or push and for people who live in those apps.

- **One digest, many targets.** `Notifier.deliver()` sends to every device
  and every channel that is on, with at most four pushes in flight per
  person. Queued pushes recheck the digest window, account, workspace
  access and privacy settings before starting. If the snapshot becomes
  stale before any target takes it, the next pass recomputes what is still
  due without waiting for a delivery retry. The digest counts as delivered
  when any target takes it: its keys and the day are recorded in one
  transaction. If nothing took it, the person is retried with backoff
  (10 minutes, doubling to 4 hours) and the digest recomputed. A channel
  that missed a digest others took for a reason that may pass (network,
  timeout, 408/425/429/5xx) is owed it: kept in memory as the reminder keys only,
  never the text, and retried with the same backoff (or the later
  `Retry-After`, capped at 4 hours) within the same digest's window (three
  hours from the person's hour, never past their midnight). Each retry
  recomputes what is due with the person's current settings and
  workspaces at the moment it is sent, and sends
  only the owed (workspace, key) pairs still due,
  so a payment recorded, "names and amounts" turned off or a workspace
  left meanwhile is respected. A restart forgets owed retries (as it does
  push backoff). A channel that asked to wait (for its current revision)
  is not contacted until then; that is not a failure and does not grow
  the backoff, and the next try is when the first such wait ends. A
  channel that refused a digest for good is not asked again that day;
  when every target did, the person is left alone until the next day,
  unless their targets change (a fixed token, a new channel or device).
  The account is checked again right before sending.
- **Idempotency.** Every message has an id derived from its content (the
  channel, the reminders, words and settings): the same content gives the
  same `webhook-id`, so receivers can drop repeats; delivery is at least
  once.
- **Failures.** Results are classified, never shown raw: refused tokens
  (401/403), missing things (404/410, Telegram "chat not found"), other
  4xx, redirects (never followed), private or insecure addresses are
  permanent; the rest may pass. Only Telegram's `description` and ntfy's
  `error` (known formats) are kept as detail, with every credential (also
  URL-encoded, and anything shaped like a bot token) removed before
  cutting to length; a webhook's answer is never stored or shown. A
  refused token, an unreadable credential or a refused address pauses the
  channel at once; three permanent refusals in a row, or a week of
  failures without a success, pause it too. Outcomes are recorded only on
  the revision they were sent to: a channel pointed elsewhere (or given a
  new signing secret) meanwhile is a new revision, with a clean history
  when its destination really changed. Saving the same settings or a new
  name changes nothing else. Turning a channel on, and every pause after
  a reset or "sign out everywhere", are new revisions too, so nothing held
  against the old one (a refusal today, an edit still on its way) applies.
  An edit is applied only to the revision it was read on, and a new
  channel or an edit only while the account is active and the session
  that made it exists and has not expired (the address check may wait on DNS, for at most
  three seconds). Channels are never
  deleted automatically, and only turning one back on lifts a pause; a
  channel whose credentials no longer open is turned on only together
  with them (its switch opens the form, and saving there turns it on).
  Telegram groups that became supergroups are followed to their new id,
  once.
- **Outbound.** Each request gets its own undici connector that resolves
  the name itself and checks every address it returns when connecting, so
  DNS cannot change the answer between a check and the connect; IP
  literals (after URL normalisation) are checked before. Public addresses
  only over https; private ones only when the admin lists them in
  `DUES_CHANNEL_PRIVATE_NETWORKS` (addresses or CIDRs, optionally down to
  a port). Loopback needs an entry inside loopback, and the server's other
  addresses (`os.networkInterfaces()`, its public one too: hairpin NAT
  would carry a request to it past the firewall) an entry naming that
  address, so a broad network never opens the server's own ports;
  link-local and metadata ranges and
  IPv6 forms that embed an IPv4 address are never reachable, nor cloud
  metadata addresses inside private ranges (100.100.100.200,
  fd00:ec2::254). Names are also resolved when a channel is saved, for a
  clear answer then; the connect-time check is what holds. Names are
  looked up by asking DNS directly (`resolveHost`: c-ares, with a deadline
  of its own of three seconds, since c-ares waits longer with every try and
  every server in resolv.conf), not with `dns.lookup`, whose getaddrinfo
  has no deadline and occupies one of libuv's four threads, which file
  access, compression and password hashing share. With private networks
  allowed, the system is asked (`/etc/hosts`, mDNS) for `.local` and
  single-label names first, and for any name DNS does not know or cannot
  answer for within two seconds; one lookup at a time, at most five
  queued (more fail at once), and one whose caller stopped waiting is
  never started. No
  redirects, 10 seconds for the whole request, at most 64 KB of an answer
  read (1 MB for Telegram's chat lookup); a webhook's status decides, its
  body is not waited for. The chat lookup reads Telegram's first page of
  updates without an offset, which would make Telegram forget them. Test and chat lookup are rate
  limited per address and per person; at most ten channels per person,
  four people's digests (or owed retries) at a time. The key is read on
  first use, so a server with channels off never creates it.
- **Credentials.** Everything that grants access is stored sealed:
  tokens, the webhook signing secret, the whole address of webhooks and
  Home Assistant (their paths are the token), and the ntfy topic (on
  ntfy.sh, knowing it is reading it; it is still shown to its owner, who
  subscribes with it). Moving an ntfy channel to another server needs its
  access token entered again, so a token never follows it unasked. AES-256-GCM with a key
  in `channels.key` next to the database (or `DUES_CHANNELS_KEY`), bound
  to the row (channel and person) as additional data. This keeps a copy
  of `dues.db` alone (a debug dump, `VACUUM INTO`, a stray backup) free of
  live tokens; it is no defence against someone holding the whole data
  directory, which is the boundary `auth-secret` already has. The backup
  copies the key, so a restore works; a lost key pauses each channel
  until its token is entered again. The API returns only which
  credentials are set and a display target without them (`ntfy.sh/topic`,
  `hooks.example.com/…`). Credentials live in memory as a `Secret` that
  prints as `[secret]`; logs carry the channel id, kind and error code.
  The signing secret is shown once, when made or rotated.
- **Who.** Channels belong to a person, not a session: they are the point
  of reminders that arrive without opening Dues. An admin's reset link,
  the CLI `reset-password`, signing out every other device and a password
  change that does so pause all of the person's channels (someone else may
  have added one). Blocking an account pauses its channels, revokes its
  calendar links and removes all push devices, even if their sessions had
  already expired. These changes commit together with session revocation
  and the account block. Unblocking does not restore delivery: the person
  must turn a channel on, issue a new calendar link or register a device
  again. Deleting the account deletes its channels. Tokens never reach
  these endpoints, and the demo has no channels. Adding a channel takes
  the browser's zone (while it follows the device) and the app's language,
  as turning on a browser
  does: someone without push still gets the digest at their own hour.
  Without any push device, opening the app keeps that zone current (and
  picking "same as device" saves this browser's zone with it): the server applies it only while the zone
  follows the device, a channel is on and no push device exists.
- **Formats.** The generic webhook and Home Assistant get a versioned JSON
  (`reminders.digest`, version 1) with the push words, counts, and with
  "names and amounts" a structured list; without it the list is left out
  and the link is the front page. ntfy is published as JSON (UTF-8 titles,
  which headers cannot carry without RFC 2047), Telegram as HTML with
  every name escaped; both are cut to the service's limit (4096 bytes,
  4096 characters) with "and N more". Home Assistant uses a webhook
  trigger rather than the REST API, which would need a long-lived token
  with full control of the home.

A native iOS app would need APNs with the publisher's key, which cannot be
given to every server: that would go through a relay that only forwards
encrypted payloads. Web Push needs nothing of the kind.

## Updates

Most self-hosted installs are set up once and never touched again, so the
server tells its admins when a new version is out and installs it when one
of them presses Update. Three parts take part, and only the last one can
change code:

```
app (Node, the dues user)      updater (Docker sidecar or root systemd unit)
  checks the release file  ──▶   <data>/update/request.json  ──▶  verify, download,
  shows it to admins                                                stop, back up, migrate,
  reads status.json        ◀──   DUES_UPDATE_STATE_DIR/status.json   start, health check
```

**One channel.** A release is a `vX.Y.Z` tag equal to the version in
`package.json`. There is no nightly or beta channel: migrations only go
forward, so an install that ran ahead of stable could not come back without
restoring a backup, which a ledger of real money should never need.

**Where releases are announced.** Every published GitHub release carries
`dues-release.json` (`RELEASE_ASSET`). The server fetches
`https://github.com/nobottomline/dues/releases/latest/download/dues-release.json`;
`latest` never resolves to a draft or a pre-release. Not the GitHub API: it
allows 60 requests an hour per address, carries nothing machine-readable
about upgrade paths and is not signed. The server checks, never the browser,
about ten minutes after it starts and then every 24 hours with two hours of
jitter, with no version, instance id or query string in the request.
`DUES_UPDATE_CHECK=0` turns the check off; `DUES_UPDATE_URL` points it at a
mirror (`https:`) or a file (`file:`) for servers without internet access. A
404 (a release published a minute ago, its file still uploading) means
"nothing new yet", not an error.

**Making one.** A tag builds; a person announces. `release.yml` pushes the
image as `X.Y.Z` only, builds the tarballs (`scripts/release-tarball.mjs`:
plain files under `dues-X.Y.Z/`, sorted, owner 0:0, every mtime the
commit's, so one commit packs to the same bytes) and drafts the release with
them and `dues-build.json` (commit, image digest, tarball hashes, Node
floor), which it also keeps as a run artifact. Publishing the draft runs
`release-publish.yml`. Release assets can be replaced by anyone with write
access, so the signature never rests on them: the build record comes from
the artifact of the tag's own release run, found by the commit the tag
points at; the image must be this repository's; the tarballs on the
release must match the recorded hashes. The signer and the trusted keys are
built from the tag in a job without the key into one dependency-free file,
and the job that holds the key (GitHub environment `release`) installs no
packages. It reads `security` and `minUpgradeFrom` from markers in the
notes, signs, verifies against the tag's keys and attaches
`dues-release.json`, then moves the image's `X.Y` and `latest` tags, only
forward: `docker compose pull` never takes a build nobody announced, and a
fix for an older line moves neither `latest` nor GitHub's latest release,
which is the one installs read. It signs after publishing so that installs
show the notes the maintainer finished, which is also why GitHub's
immutable releases must stay off. `RELEASING.md` is the checklist.

**Trust.** The file is a `SignedRelease`: the exact bytes of a `Release`
(`shared/update.ts`) and Ed25519 signatures over `"dues-release-v1\n"` plus
those bytes. `server/update/release.ts` holds the two public keys every
install trusts: `ci`, a secret of the release workflow, and `offline`, kept
off GitHub for the day the first is lost or leaks. A new key ships a release
before it signs anything, and no key leaves the list while installs may
still rely on it. The release pins the Docker image by digest and each
tarball by SHA-256, so the signature covers what is installed, not only the
announcement. The app offers only a version newer than its own; the updater
checks the signature again with its own copy of the keys and refuses a
version that is not newer than the one running, one whose `minUpgradeFrom`
the running version is older than, and (systemd) one whose `minNode` is
newer than the installed Node.

**The app never changes its own code.** It has no Docker socket and cannot
write to its release directory, so a hole in the app cannot persist itself
or reach the host. It writes `<data>/update/request.json` (`UpdateRequest`,
written aside and renamed in) and from then on only reads
`DUES_UPDATE_STATE_DIR` (default `/var/lib/dues-update`), where the updater
keeps `updater.json` (`UpdaterInfo`: which updater, alive since when) and
`status.json` (`UpdateRun`). Without `updater.json` the install is
unmanaged and the admin sees the commands to update by hand instead of a
button.

- **Docker.** `compose.yaml` runs a second service, `updater`, from the same
  image (`node server/updater.mjs docker`), with the Docker socket, no
  network, no ports and no listener. The socket is root on the host, which
  is why the sidecar reads nothing but the request file (`DAC_READ_SEARCH`
  on a read-only mount of the data) and does every data operation (backup,
  migrate, restore, the failure marker) in a one-off container of the app's
  own image, user, environment and mounts, without a network or entrypoint
  override, labelled with the run's id so a rollback stops one an
  interrupted run left behind and never touches another's. Their recipe is
  saved in the journal before anything changes, so a restore works even if
  the old container is gone. It speaks the Engine API over the socket
  (node:http, no client library; version negotiated, Docker 20.10 and
  newer). It pulls `image@digest`, tags it as the reference the app
  container was created from, and recreates the app container from its own
  configuration with only the image changed: settings the container merely
  inherited from its image (environment, command, labels) are left to the
  new image, its networks and aliases are carried over, and the old
  container is kept, renamed `-previous`, until the new one passes. The
  app's restart policy is off from the stop until the end (a reboot
  mid-update must not start the old server on half-migrated data, or old and
  new side by side) and comes back on whichever container runs. Before
  anything stops it refuses what it cannot carry over faithfully: an image
  pinned to one version (an exact tag, a digest, or a `X.Y` line the release
  leaves; only `latest` and `X.Y`, the tags releases move, are followed), data in an anonymous volume a
  new container would not get (a volume no `-v name:` or Compose volume
  names), `network_mode: container:…` (another container's namespace), or a
  disk without room for the backup. After a successful update the sidecar
  replaces itself with one of the new image built the same way: it renames
  itself `-previous`, starts the new one and hands it the lock. The new one
  removes it once it holds the lock and has announced itself in
  `updater.json`; at the deadline whoever holds the lock has won, and an old
  one that cannot take its name back exits so Docker's restart sorts it out.
  `stop_grace_period: 60s` lets a stopped sidecar finish the step it is on.
- **systemd.** The layout `deploy/install.sh` creates: `/opt/dues/node` (a
  link to `node-v<x>`, swapped in one rename),
  `/opt/dues/releases/<version>`, `/opt/dues/app` pointing at the active
  one, and `/opt/dues/updater` pointing at the last release that passed an
  update: the units run the updater from there, so a crash or power cut is
  never recovered by code an update had not yet proven. It moves in commit
  only. `dues-update.path` watches the request file and starts
  `dues-update.service`, a root oneshot. It downloads the tarball (https on
  every redirect hop, its exact size, SHA-256 while streaming, retried on
  failure) and unpacks it next to the others with its own tar reader:
  exactly one `dues-<version>/` directory, plain files and directories only,
  no absolute paths or `..`, modes 0644/0755. The daily backup timer is
  paused while it works. Data steps run as the `dues` user (libuv drops
  root's supplementary groups) with `/etc/dues/dues.env`; it switches the
  link in one rename and restarts `dues.service`. Three releases are kept,
  and directories not named as versions are never touched. If the updater
  dies, its `ExecStopPost` ends the run at once (`systemd-recover --live`),
  before `dues.service`, which restarts on failure, keeps running an
  unproven release. `dues-update-recover.service` runs before every start of
  `dues.service`, which requires it (no `RemainAfterExit`, so a start later
  in the same boot is covered too), and ends a run a power cut interrupted;
  it does not stop or start `dues.service`, whose start waits on it, steps
  aside when a live updater holds the run (`holder.json`), and fails,
  keeping the server down, while a run cannot be ended or
  `<data>/.update-failed` exists. The path unit does not fire for a request
  written while the service runs, so the updater reads the file again until
  it has seen the one there, and waits for the lock rather than drop a fresh
  request. The tarball carries `deploy/`, so `install.sh` from a newer
  release also updates by hand: the release's own updater (`systemd-local`)
  takes the same steps in a transient unit (`systemd-run`, with the same
  `ExecStopPost` recovery) that outlives the SSH session, without a
  signature (root chose the files). Unit files change only afterwards, and
  only those nobody edited (`/opt/dues/units` keeps what was shipped; local
  changes go in drop-ins). So the very first update of an install from
  before in-app updates runs without `dues-update-recover.service` and the
  `Requires=` on it: a power cut in the middle of that one update is not
  ended before the server starts, and needs the manual restore. Its
  `ExecStopPost` recovery does cover the updater dying.

**One request, once.** The updater acts on a request only within ten minutes
of `requestedAt` (the app offers a new request after the same time; a
sidecar that comes up a day later must not run what nobody waits for). Older
ones are ignored without touching `status.json`, which may describe a run
that did happen. Ids are recorded before anything else, so a request never
runs twice, and none starts while an earlier run is unfinished: it is
answered `refused` at once. Every final answer is also listed in
`answered.json` (the last 20, 0644), so the app does not wait on a request
whose answer status.json has since written over with the earlier run's. The
file is read with `O_NOFOLLOW` (its directory belongs to `dues`, the systemd
updater is root), must be a regular file with one name under 512 KB (on
systemd, owned by `dues`), and must match `UpdateRequest` exactly. On pickup
`status.json` says `running` before any slow check. A request the updater
will not act on (signature, version, upgrade path, Node, the Docker checks
above, a data directory with `.restoring` or `.update-failed`, free disk:
2.5 times the databases plus 256 MB beside the data, and room for the
unpacked release on systemd) ends `refused`: nothing was touched. A journal
(`run.json`) records each step before it starts; an updater that dies
mid-run finishes it on its next start (the Docker sidecar also after
anything that escapes a run, a full disk say): forward if the health check
had passed, else back. The journal's shape does not change between versions.
A second updater waits on a lock the kernel releases when its holder dies:
an exclusive SQLite transaction on `lock.db`, 0600 and root's, so the app's
user cannot hold it. State files are written aside, chmodded explicitly (the
app reads them whatever the umask), renamed in and the directory synced.

**Sequence.** Download while the old version still serves; stop it; back up
with the old version (`cli backup --offline --name
pre-update-<from>-to-<to>-<first 8 characters of the request id>`: offline,
since nothing holds the data any more; a named set is never replaced, so a
retry needs its own name); migrate every database with the new one (`cli
migrate`: the control database and every ledger, so a broken ledger
migration fails here and not at the first open hours later); start; health
check (`/api/health?detail=1` over loopback reports exactly the new version,
in Docker through `docker exec` in the new container; the server shows its
version only to its own machine, so one bound to a single other address is
asked `/api/build` instead, and must answer the build id in the new
release's `web/build.json`; asked every 250 ms, then the same process is
watched every second for 8 seconds and asked once more). A data step the CLI
refuses because the directory is still in use (a server letting go of it) is
tried again for about fifteen seconds; any other non-zero exit is final. A
failure at any step before the health check puts the data from the backup
and the old version back and ends `rolled_back`; `replaced` in `status.json`
names where the restore set the replaced databases aside (they hold anything
the new version wrote before it failed), and the old version's own check
accepts an answer without a version, since it may predate it. A Docker
rollback gives the old container its name back before the data, so a failed
restore leaves something `docker compose up` recognises; a container someone
made by hand meanwhile from the old image is used instead of ours, and with
none at all the updater makes one from the configuration it saved before it
began (`status.json` then carries a note). Docker or systemd not answering
during a rollback is waited out (5, 15, 30, 60 s); beyond that the run stays
`running` with its journal: the sidecar tries again a minute after the last
attempt ended (never back to back), systemd the next time the server starts
or an update is requested. A rollback that fails otherwise, a refused
restore first of all, ends `failed`, with the error and the backup's
location, and the server is left stopped (Docker: restart policy off); when
the data may be half-migrated, `<data>/.update-failed` (JSON: id, from, to,
error, backup, time) keeps the server, the CLI, the next update and the
systemd boot from opening it until a person has restored the backup, which
removes it. After `failed` the daily backup timer runs again rather than
stay off until someone remembers it (its backup refuses to open data with
`.update-failed`, and works again once the restore has removed it), and the
staging directory is removed. The new release stays when the data was
migrated and not restored, since running it on that data is the other way
out (the error says where it is); otherwise it goes too, unless it is still
the active one. Nothing is reported as done before the health check passes;
what follows it (restart policy, backup timer, the updater link, cleanup) is
retried the same way, and a failure there is a note on the `done` run, not a
failed update. Once `done` has been written it is never taken back by a
retry (`announced` in the journal), and after five rounds of retries the
updater stops and leaves the note. While a run is `running`, `updatedAt`
moves every minute, so the app can tell an hour-long migration from a dead
updater. Each step's output goes to the updater's log as it comes, and to
`last-run.log` in the state directory (the last run, at most 64 KB), which
outlives the sidecar a handover removes. A release from before in-app
updates has no `backup --offline` or `restore`: the new release's CLI takes
that backup and would restore it (it copies files, it migrates nothing).

**Who may touch the data directory.** Two SQLite locks on files of their
own (`server/data-dir.ts`), which the operating system drops when the
holder dies, so no lock is ever stale. The data lock (`migrate.lock`,
exclusive) is taken by every process before it opens or creates any
database file, and held through its migrations; a restore, an offline
backup and `cli migrate` hold it from start to end, so a server or CLI
starting meanwhile waits up to 30 seconds and then fails without having
touched a file. The presence lock (`in-use.lock`) is held shared by every
process that has the directory open, for its whole life; the three
commands that need the directory to themselves check they can lock it
exclusively, which works whatever state `dues.db` is in (also a damaged one,
which is when a restore is needed). They also try an exclusive lock on
`dues.db` itself, which a server from before the presence lock blocks by
keeping its WAL connection open. So `cli migrate` refuses while any server
runs: a newer binary must not change the schema under an older one.

**The commands.** `cli backup` copies online by default (SQLite's backup
API, next to a running server, for daily backups); `--offline` checkpoints
each WAL and copies whole files, as reflinks where the filesystem has them.
Either way the set is built under a hidden name, each copy is quick-checked
once and synced, and it appears with one rename; the path is the last line
of stdout. A named set is never replaced and never pruned as a daily one;
a new `pre-update-*` set in `<data>/backups` keeps the three newest of its
kind. `cli migrate` opens every ledger in turn (which migrates it) and
closes it again, quick-checks only what ran a migration, stops at the first
failure naming the workspace, and puts SQLite's temporary files in
`<data>/update/tmp` (migrations sort whole tables; `/tmp` in the container
is memory). `cli restore` checks the set cheaply (present, not newer than
this binary, no live `-wal` beside it), writes `<data>/.restoring`, moves
`dues.db` with its WAL and `workspaces/` to `<data>/update/replaced-<time>/`
(renames, refused up front if they would cross filesystems), copies the set
in, checks and syncs each copy, copies key files only where the data
directory has none, and removes the marker. A failure removes only what it
created and moves back only what it moved; if even that fails, the marker
stays. While it exists nothing opens the directory, nor one where
`dues.db` is gone but ledgers remain: either would start an empty server
that offers anyone to create its owner. The two newest replaced sets are
kept.

**No downgrades.** A binary refuses to open a database that has a migration
it does not know (`NewerDatabaseError`): the control database at start (the
server logs the sentence and exits 1), a ledger when it opens (that
workspace answers 503, the others keep working). The test is the newest
`created_at` the database recorded against the largest `when` in the
binary's journal, the exact complement of Drizzle's own rule, which skips
every migration not later than the last one recorded. Hashes are not
compared: one migration file amended after release would lock every
install out. Going back is restoring the pre-update backup with the older
version, which the updater does on its own before it commits and a person
does by hand after.

**Who.** Server admins, through their session: not automation tokens, MCP
or the agent API, never in demo mode. `GET /api/v1/admin/update` returns the
running version, the last check, the release on offer, the updater and the
current run; `POST /api/v1/admin/update/check` checks now (throttled);
`POST /api/v1/admin/update` with `{ version }` writes the request and
answers 202, or 409 while a run is in progress. From the request to the run's end
every API answer carries `x-dues-update: running` (the state files are read
at most every two seconds), so a page open for anyone can say the server is
updating when it goes quiet, instead of showing errors.

**On screen.** Settings → Server starts with the Updates block
(`src/features/update/`); Settings carries a dot while a release is on offer
(warning-coloured for a security fix). Release notes are rendered by
`src/lib/markdown.ts` into React elements: no HTML, https links only, since
a leaked signing key would put the notes in front of every admin. The update
an admin starts is kept in session storage (`src/lib/update-watch.ts`), so
the progress survives the reload into the new release, and a marker left
just before that reload makes the new page say what is new, once. The page
reloads only after the run reports `done`, never on the first answer from
the new build, which is still in its health check and may yet be rolled
back. While the server is away for an update (`src/lib/server-status.ts`),
error toasts wait and one notice says it is updating.

## Renewal calendar

A subscribable iCalendar feed (RFC 5545) per person and workspace, for
Apple Calendar, Google Calendar, Outlook, Fastmail and the rest.

- **Address:** `GET|HEAD /api/public/calendar/dcal_<43 base64url>.ics`.
  Calendar apps send no headers and keep no fragment, so this is the one
  secret Dues accepts in a URL. Only its SHA-256 is stored
  (`calendar_feeds` in the control database), it is shown once, a reissue
  replaces it in place (settings kept) and turning it off deletes it. The
  row has a foreign key to its membership: leaving or being removed from
  the workspace, deleting the workspace or the account removes it, and a
  later invitation never revives an old address. Blocking an account
  deletes its addresses too (they may be what leaked), as do password
  resets or signing out of all other sessions. Unlike a reminder channel
  that can be resumed, a revoked address must be replaced. Every request
  also checks that the person is active and still a
  member, and unknown, replaced and revoked addresses all get the same 404.
  `handleError` never logs the path; the proxy should not either (the
  nginx example turns off its access and error log for that path).
- **What is in it** (`shared/calendar.ts`): the renewals the Overview and
  the reminders use, for accounts that are not archived or banned. The
  next renewal of every chain up to a year ahead, an overdue one while its
  grace window is open, and recorded renewals whose day was in the last
  31 days (or is still ahead, when paid early). Nothing is projected
  beyond the next renewal: the ledger does not know it yet, and an
  invented series would move whenever a payment is recorded. Accounts that
  no longer renew are left out, as in the reminders. Names follow the
  reminders (the account's label when a service has several). No logins,
  notes or payment notes; amounts only when the person turns them on
  (off by default: the text goes to a third-party calendar).
- **One event per renewal:** an all-day event (`DTSTART;VALUE=DATE`, the
  exclusive `DTEND` the next day, transparent). Its UID is the payment the
  renewal continues plus its due day, namespaced by workspace
  (percent-encoded, so an imported id cannot break the line). Chains are
  built over a total order of payments, so the Overview and the calendar
  always pair the same ones. Recording
  the renewal keeps the same UID and turns the event into "renewed" on the
  day it was due; a changed period end is a new UID, and the old event
  disappears. That is how subscribed calendars behave anyway: they replace
  the whole calendar on every refresh, so a UID missing from the feed is
  removed and nothing depends on `SEQUENCE` (always 0: there is no iTIP
  ordering to express, and a status-based number would go down again when
  a payment is deleted).
- **Stable bytes, honest dates:** a fingerprint of the calendar rendered
  without timestamps decides whether its content changed; when it does,
  `changed_at` moves to now, to the second and at least one second past
  the previous value. That time is every event's `DTSTAMP` and
  `LAST-MODIFIED` and the response's `Last-Modified` (never later than the
  response itself: when two changes within a second put it ahead of the
  clock, the header says now and `If-Modified-Since` alone gets no 304),
  so the same content is always the same bytes. The strong `ETag` is of those exact bytes;
  `If-None-Match` (weak comparison, lists, `*`) answers 304, and
  `If-Modified-Since` only without it. `Cache-Control: private, no-cache`:
  a 304 is cheap, and settings or revocation apply on the next refresh.
  `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` ask for four hours; Apple roughly
  follows it, Google and Outlook.com refresh on their own schedule (a day
  or longer).
- **No alarms (VALARM):** Apple removes alerts from subscribed calendars
  by default, Google and Outlook ignore them, and an alarm on an all-day
  event fires at a floating midnight. Web Push already reminds at the
  person's hour, once; a second channel would only nag twice.
- **Subscribing:** Apple gets `webcal://`. Google's one-click `cid=` link
  takes only `webcal://`, which Google may fetch over plain http, secret
  included, so the Google button copies the https address and opens
  Google's "From URL" page. Outlook gets its `addfromweb` page with the
  https address (Outlook.com or Microsoft 365). The settings page says
  when the server's address cannot be reached by those services.
- **Limits:** 12 requests a minute and 240 an hour per feed, with
  `Retry-After`; past 30 missing feeds a minute, an address gets 429
  instead of 404. Working feeds are not limited per address: Google fetches every
  feed on a server from a few shared ones. A leaked address can use up its
  own feed's budget; reissuing it ends that.
- **Content-Type** is `text/calendar; charset=utf-8` without
  `method=PUBLISH`: `METHOD:PUBLISH` marks a published calendar, as feeds
  commonly do, but this is no iTIP message (no `ORGANIZER`), and a method
  parameter makes some mail and calendar clients treat it as one.
- **Demo:** off (the routes are not mounted and the guard refuses them).

## Decisions

**A Sber amount that reads two ways is settled by evidence, never by a
guess.** Sber prints amounts with spaces between digit groups and puts
the category just before them, so `Связь 4 500,00` is 4 500,00 under
"Связь" or 500,00 under "Связь 4"; every amount of a thousand or more
reads two ways. In order: (1) balances: the earlier neighbour's
balance plus the amount must give this balance; for the oldest
operation, which has no earlier neighbour, the summary's opening
balance, then its totals (money in less money out must equal the sum of
every operation). (2) Only when the statement has neither, format
knowledge: a closed list of the category names Sber prints
(`SBER_CATEGORIES`, collected from the MIT-licensed fixtures of
dvarkless/russian-bank-pdf-parser and Ev2geny/Sberbank2Excel); if exactly
one reading's category is on it, that reading is the one Sber could have
printed. A summary that fits neither reading is wrong or misread, and a
category name proves nothing against it. (3) Otherwise the import is
refused, naming the line and saying the opening balance or totals were
not found or do not match, so a report from a real statement says at
once what was missing. A list that falls
behind Sber's categories can only cause a refusal, never a wrong
amount. Rejected: refusing whenever balances cannot settle it (the
oldest operation of a period is often a thousand or more, and a
statement whose summary is not read would be refused for that alone),
and reading a trailing number as part of the amount unless proven
otherwise (what earlier releases did; it is a guess that misreads every
category that really ends in a number).

**Ledger-first rather than schedule-first.** Existing self-hosted trackers
(Wallos, SubTrackr, Renewlet, Zublo) store a subscription with a current
price and next date. That cannot represent several accounts with different
histories, tier changes, cross-currency reseller purchases or duplicate
documents. Recording money movements and deriving state makes those cases
plain data instead of special features.

**The source offer lives in the app, and so do the notices.** AGPL
section 13 asks a modified server to offer its users the source. Settings
→ About shows the version and build from `/api/build` (public, like the
build id it already returned), the licence, and a source link from
`DUES_SOURCE_URL`, which defaults to the upstream repository and must be an
http(s) address or the server refuses to start. A release links its own tag
instead: the release workflow passes it as `DUES_RELEASE_TAG`, kept in
`web/build.json` beside the build id, and the server uses it only when it
names the running version. The build id keeps the commit as its label,
which the updater and the release checks read. The build writes the
licences of what it bundles from the bundlers' own records (Vite's module
ids and asset sources plus the Workbox parts of the service worker,
esbuild's metafile) rather than from `package.json`, so the list matches
what ships: `dist/web/third-party-licenses.txt`, linked from About and
ending with `NOTICE`, and `dist/THIRD_PARTY_LICENSES` for the whole
release (`scripts/third-party-licenses.mjs`). Each package's licence files
are read from anywhere inside it, since a package that bundles others'
code ships their licences beside it (unpdf: PDF.js, OpenJPEG, JBIG2). A
package that ships no licence file is listed with its SPDX identifier and
author. The web build leaves its list as data
(`third-party-licenses.json`) for the server build, which renders the
release's file itself, `NOTICE` included, so `npm run build:server` alone
still writes a complete one.

**A production server defaults to its own address.** Without
`DUES_BASE_URL`, `npm start` used to assume Vite's `localhost:5173`, so
the first setup on `localhost:8790` was refused as cross-origin. In
production the default is now `http://localhost:<port>`; development keeps
the Vite address. Writes from any other origin are still refused, and the
server logs which origin it refused and which one it expected, at most
every ten minutes (`server/base-url.ts`).

**The product tour walks the ledger, not the navigation.** The first walk
through Dues used to point at seven fixed places (the nav rows, the search,
the add button) and describe them. It read as a label on a button someone
had already found. The tour now plans a short route from what the ledger
holds (`src/components/app/product-tour.tsx`): the month's figure on
Overview, the Spending total and what it leaves out, one running
subscription, that same subscription's own row on its service page, and the
payer who still owes something. Each step opens its own page, lifts one
section out of the dimmed app and says the one thing that section is easy
to misread; the button that leads on names its destination. What a step
says follows what its section really shows: the service step promises a
next charge only when the row carries one, and says where the account
stands when it carries none, rather than naming a date the page does not
have. A ledger with nothing in it gets a shorter first-use branch on the
same real screens, ending in the Spending import rather than a closing
button; a ledger with only part of the picture gets the steps it has, so no
step ever points at an empty screen. A role changes the branch as well as
the controls: a viewer of an empty ledger is told what will appear there
and is not walked to the Spending import, which is an action they cannot
take.

The tour loads the spotlight code and plans the route in parallel. It
uses `ensureQueryData` for the ledger summary, catalogue, money and
spending catalogue. A cold start can fetch all four, even when the final
route omits a page. Planning once keeps the step count stable.

Pages use `src/lib/tour-focus.ts` to mark the selected account or payer.
The subscription list and service detail highlight the same account.
The virtual list pins that row in the DOM and scrolls to it once on entry
(`src/hooks/use-window-list.ts`).

The app stays inert from planning through the last step, and its own
shortcuts (N, ⌘K) stay quiet behind the dim, including while the route is
still being planned: the dim carries `data-page-held`, which `OPEN_MODAL`
counts as a dialog holding the page, and the overlay swallows the keys the
app would otherwise answer. While a route loads, the overlay hides the
previous highlight. The next step starts looking for its target only once
the router settles on the expected page, and the keys that move through
the walk wait for that target, so an arrow cannot step past a section
nobody has seen. A section that goes away under a step already standing on
it — a background read redrawing that part of the page, or an error taking
its place — closes the window at once, stops counting the step as anchored
and is looked for again under the same bounded wait. Giving up hands the
app back without marking the tour taken, which the offer on the next visit
depends on: a timeout during planning or navigation, and a section that
never appears on a page that did, or never comes back — the Spending
figures failing to load, say, where a card over an inert app would sit
between the person and the page's own retry.

Steps replace the current history entry. Closing restores the original
URL, scroll position and focus. Browser Back ends the tour at the chosen
destination, even during navigation and while the route is still being
planned, where the plan is dropped rather than opened over the page the
person went back to. Opening the import dialog hands focus to that dialog.

The spotlight measures both the target and the card in the overlay's CSS
pixels. Mixing viewport coordinates with CSS offsets applies page zoom
twice. A pinch is separate again: it leaves the layout untouched and shows
a window of it, which it then moves about, so the fixed overlay still
covers the whole page while only part of it is on screen. Every step is
laid out inside that window (`visible` in
`src/components/app/tour-spotlight.tsx`), which is also what an on-screen
keyboard leaves, while scrolling is counted in the layout's own pixels,
which a pinch does not scale.

A card that cannot fit beside the target docks across that window instead,
and a docked card never covers the section it is about. It takes the foot
of the window, and the section is lifted into the room above it — as far as
the page will carry it, which on a page already at its end is nowhere. Once
the compact targets below are exhausted and that room is still short, the
card takes the head of the window instead and holds the section below it:
the last rows of a list have nothing beneath them to scroll into, and a
step that gave up there would stop marking the one row it is about. Only
when neither end has the room is the step said on its own, over an app left
whole. Which end a step docks at is settled once while it is up, like the
choice to dock at all: read afresh from wherever the section happens to
stand, the card would swap ends under the person's own scrolling. Lending
the page room at its foot was the alternative to the head, and it buys
nothing the head does not: it leaves a screen of dimmed blank under the
section, and taking the room back at the end of the walk jumps the page.

A section is held off both ends of the window the same way a card is. The
head of the stage is below the app's sticky header; its foot is above the
app's own navigation, which stands over the foot of a phone's screen. Only
a card docked at the head has to care: one at the foot covers that
navigation itself. A card's text can scroll independently so the controls
remain in view.

Each step can offer a full section, a narrower figure and a compact
target, and a compact target can follow the ledger: the Money step marks
the figure that payer's money is in — what is still to request, or what is
already owed — never the zero beside it. The card needs room for its
controls, the localized heading and at least one line of text. Measure
those at the actual width, since the heading can wrap. Within that room
only the body scrolls. A screen shorter than the frame itself, which a
landscape phone pinched right in leaves, would push the controls off the
bottom edge instead: there the card carries `data-cramped` and scrolls as
one, heading and controls with it, with the body floored at a line so the
scroll stays short and the whole card a tab stop so a keyboard can take
hold of it. If no target fits, keep the card readable without cutting a
window over the wrong content.

The card and invitation use `glass-tour` at 98% opacity. In WebKit the
second backdrop blur can leave page text readable through a normal panel.

**Vite SPA + Hono over Next.js.** The app sits behind a login, so server
rendering brings little. A single small Node process keeps memory use low on
modest VPSes and leaves a clean JSON API for scripts and future clients.

**Pages load their data before they show.** Each route's loader fills the
query cache entries its page reads (the same query options), on hover or
focus of a link and otherwise on the click; the page being left stays until
then, with a progress bar after 150 ms, and a placeholder only after a
second. Data already cached shows at once and refreshes in the background,
and a failed or offline load never holds a navigation up: the page shows
its own retry. The alternative, a placeholder per page while it loads,
showed a layout for one frame that collapsed into something else (an empty
state, a short list), which read as a glitch.

**The first load carries the shell, not every screen.** The entry holds the
router, the query layer, the shell and the primitives; each page, the
sign-in page included, is its own chunk. Code a page shows only sometimes
loads when it is wanted: the payment form on its first opening (then once
the app is idle), search (⌘K) on intent, the product tour's placement when
it starts, the overview's chart and each settings section. Whatever the
page draws at once is fetched by the route loader with its data
(`lazyComponent` in `src/lib/lazy-component.tsx` draws code already here
without a frame of placeholder; `React.lazy` would show one), so the rule
above holds. Search opens before its field can take the keys: on a first
⌘K its code is still on its way, and on any opening the focus lands a
frame later. What is typed meanwhile is held for the field (`typed` in
`app-shell.tsx`) and handed to it with the focus; those keys used to reach
the page, where N opened the payment form, and the field got only the
tail of the word, so Enter ran whatever matched it. An Enter typed before
the field has the focus runs nothing, since nothing it would run has been
shown, and a press elsewhere meanwhile closes search, as the person has
moved on. Kept out of the browser entirely:

- **zod.** The shared modules declare the server's schemas next to the
  constants the client imports. Each top-level schema is built through
  `schema()` (`shared/schema.ts`), a call marked free of side effects, so a
  bundle that never reads it drops it and zod with it. The client reads
  addresses and theme files by hand (`src/router.tsx`, `parseCustomTheme`);
  the server's theme schema is `shared/theme-schema.ts`, and a test keeps
  the two readers in step. A new top-level schema in `shared/` that skips
  `schema()` brings zod back into `dist/web`.
- **Other languages.** Every catalog is its own chunk and the page waits
  for its own before the first render. English stays in the service
  worker's precache as the offline fallback; the other catalogs and the
  date picker's locales are named `locale-*` (`vite.config.ts`) and cached
  when first used, so an install does not download ten languages.

**One control for a choice that needs explaining.** When a form asks for
one of a few options whose names alone do not say enough (a token's
access, a workspace role, what a budget counts), it uses `ChoiceSelect`:
the field shows the chosen label, and the open list gives every option one
short sentence on what sets it apart, so they can be compared side by side.
That sentence is not repeated under the field: it doubled the text, and
the dialog changed height with the choice and the language. Stacked radio
cards were dropped because four of them took most of a phone's sheet; a
nested submenu per option, as some consoles do for permissions, needs
hover or an extra step to compare and reads as an action menu to a screen
reader. A row's own menu (a member's role) keeps a menu, with the same
lines. Lists of data to pick from (match candidates, found chats) and icon
tiles are not this pattern.

**A value shown once is plain text, a link to copy again is one line.** A
token, a webhook's signing secret and a calendar address exist on screen
only right after they are made, so `SecretText` shows them whole, wrapped,
as text any part of which can be selected by hand; copying is a labelled
button beside it, never an icon inside the box, and a dialog that holds one
(`SecretOnce`) is not closed by a press outside, only by Done, Escape or
Close. `select-all` made a partial selection impossible, and a button in
the box hid the end of the value on a phone. A link that can be copied
again at any time (the payer link, an invite while it is fresh) is
`LinkText`: one line cut to fit, shown without its scheme, selected whole
by a press because only its start is visible, and copied by hand with the
scheme, so it still opens when pasted. The payer page's payment details
wrap and stay selectable in part: a payer copies the account number alone.

**Every copy works on a plain-HTTP server.** A self-hosted install reached
at `http://<lan-ip>` is not a secure context, so it has no async Clipboard
API. Every copy goes through `copyText` (`src/lib/clipboard.ts`) and, in
the interface, `useCopyText` or `CopyButton`. Without the API, `copyText`
falls back to the editing command, which Safari allows only while the click
is still being handled. The command copies a selection of an invisible copy
made inside the open dialog, because a modal dialog makes the rest of the
page inert. The copy event carries the exact text. The focus and the
person's selection never move. A value that must come from the server
first (the payer link is checked again as it is copied) takes `now`, the
value already on screen, so the click still copies it; only when the
server answers with something else, or the link is being made, can the copy
fail. Then one toast offers the text with a Copy button of its own (a new
click the browser counts), never a stack of "copy by hand" notices.

**Toasts never pile up and can always be closed.** Toasts come from
`@/lib/toast`, not Sonner directly (lint enforces it). A toast of the same
kind and title replaces the one on screen. A confirmation stays 4 s, a
message 6 s, an error 8 s, and an error that asks for a step (Reload) stays
until it is taken or closed. Each toast has a close button, shown on hover
or focus with a pointer and always on touch. It also closes with a swipe
up or sideways, or with Escape while it has the focus. That Escape stops at
the toast, so a dialog underneath stays open.

**The control that was pressed stays where it is.** Browsers keep the scroll
position anchored to whatever is near the top of the viewport, not to what
was pressed, and Safari re-anchors whenever content is replaced, even
mid-page and at the same height. So a press that changes content above
itself (a month picked on the spending chart brings its budgets and review
above the chart) calls `keepInPlace` (`src/lib/keep-in-place.ts`), which
scrolls by as much as the content moved the control, frame by frame
before paint, until the person scrolls, presses or types, the page can no
longer hold it, or eight seconds pass. It tells the two apart by the
control's place in the document: content moving it is held, the page
scrolling around it ends the hold. It is opt-in, never a global listener:
a press that opens another page or section (Settings) should start at
its top, and a control in a dialog scrolls a box of its own. Filters and
tabs that only change the address (Payments, Money) navigate with
`resetScroll: false`, as the router otherwise scrolls to the top. A
block that switches between alternatives of its own (the Connect guides)
keeps them all mounted in one grid cell and switches visibility, so there
is no replacement to re-anchor on. Spending's Operations filters can
shorten the page enough for the browser to clamp the scroll position.
The results keep a minimum height, including when empty: the largest
viewport height minus the app bar, top safe area and existing page-end
padding (which clears the phone navigation). That leaves some blank
space after short lists, but the search and chips stay in place without
sticking to the screen or adding a scroll handler.

**Safari 15.4 is the oldest browser that keeps working.** iPads are often
left on iPadOS 15. Tailwind 4 targets Safari 16.4, and on 15.x its output
fails in three ways: translucent theme colors (`bg-positive/15`,
`ring-foreground/10`) come out opaque because `color-mix()` arrived in 16.2;
every `@container` rule is dropped (16.0); and a regex lookbehind (16.4)
makes the whole module that holds it fail to load. The modern CSS stays as
it is. Additions made at build time by `scripts/legacy-css.ts` take effect
only in older engines, being either behind a condition modern ones fail or
earlier in the cascade than the modern rule: an `rgb(var(--x-rgb) / P)` copy
before each `color-mix()` block, the `main` container's queries restated as
media queries per sidebar state, and the shared enter and exit animations
without their filter, which Safari 15 redraws on every frame (for the same
reason its dialog overlays only dim, in `src/index.css`). Nested containers
(cards, field groups, the bulk bar) keep their narrow layout there, since
their width is not the viewport's; a runtime container-query polyfill would
move the layout after first paint. `build.target` includes `safari15.4` for
the scripts and `build.cssTarget` for the final CSS pass, which keeps media
queries in the `min-width` form; targets past 16.3 would silently break
every `md:` and `lg:` on Safari 15. `tests/e2e/old-safari.e2e.ts` checks the
built files for all of this. ESLint rejects lookbehind in `src/` and
`shared/`. 15.4 is the floor because Tailwind's CSS lives in `@layer`, which
older engines ignore entirely. The dev server is not readable there
(unflattened nesting); check a build.

**Searchable pickers search in their own field.** Cards, payers, services,
accounts, plans, time zones and the currency of the spending totals are
picked with Base UI's Combobox (`src/components/app/combobox-field.tsx`):
the field looks like the selects around it, a click turns it into the
search, and the list opens under it with the same motion as every menu. On
phones the time zone and currency lists open in a bottom sheet, with a
search of its own when the list is long (a viewer's few currencies need
none), because a long list anchored in a scrolling page fights the on-screen
keyboard. Base UI reads the chosen row's index while the list is closed and
keeps the highlighted row through an opening that cuts the closing fade
short; read from a list a search had narrowed, either points at another row
of the whole list the opening shows, and Enter would take it. So a list
fades out as it was and then hands Base UI its whole list, and an opening
during the fade ends it first, unless it opens by typing, which keeps the
narrowed list (`usePickerOpen`). The time zone list empties once its fade
has ended, as building it in every closed render would hold up the page.
Without it an arrow key opened the list on its first zone, so an arrow key
on the closed field hands Base UI the whole list synchronously, just before
Base UI reads the index (`beforeArrowOpen`): built then, the list has the
offsets and city data the opening shows, which a list built ahead of time
can lose to a clock change or late data. Base UI keeps a highlight by its
index, so city data landing while a row is highlighted waits until it is
not. Being virtualized, the list keeps the highlighted row rendered
wherever it is scrolled: Base UI's Enter takes a row by its element, and
an opening renders from the top until the scroll to the chosen zone lands,
so Enter pressed at once did nothing. A search header inside the popup
made the menu taller than the field it served, and cmdk renders every row:
the time zone list (some 420 rows) took longer to mount than the opening
animation lasts, so it appeared without one. The time zone list is
virtualized, its built rows are kept between openings, and the first build
runs while the page is idle, because creating one `Intl` formatter per zone
was most of the cost; the currency list (some fifty rows at most) renders
whole. Focus stays in the field while the list is open, so a row's own
button (taking an added currency off) is out of the keyboard's reach;
Shift+Delete does it for the highlighted row, as in a browser's address bar
(Shift+Backspace on an empty search, for keyboards without a forward
Delete). cmdk stays for the command menu and the icon grid, whose rows are
commands and tiles. A row's secondary text (a bank) gives way before its
name and currency, and drops to a clipped second line rather than showing as
a stray letter.

**A card or payer typed into its picker is added at once, and once.** The
other pickers' "Add" rows (service, account, plan) only name what the
payment's save creates; a card or payer is created when its row is picked,
because forms other than the payment's use it too. The field shows the name
while it is being added, and one request serves a name however often it is
picked meanwhile, from this form or one opened since: the requests are
shared by workspace session, kind and name in any letter case
(`useCreateOnPick`). The request runs as a TanStack mutation, so switching
workspace waits for it as for any write, and in network mode `always`, so
offline it fails at once rather than waiting to add later what the person
has abandoned by then. An answer that comes back in another workspace or
session (`workspaceSession` counts the sessions a tab has ended) changes
nothing on screen; the entry it made stays, since a request already sent
cannot be taken back, and picking the name again in the new session adds
another. A page holds one person's data: the person of the first profile it
reads. A profile read that shows someone else (signed in in another tab, a
message missed, a page the browser brought back from its cache) loads the
app anew at its start, so nothing read or typed for the person before, an
open form included, stays on screen, and the page they had open (its search,
its tab) is not handed to whoever signs in next. An invite being accepted is
the exception: opened signed out, for whoever signs in, it is where the page
starts afresh instead, and it names who is signed in before they join;
joining tells the server whom the page named, and it refuses when someone
else has signed in since. The
way back to it, after signing in or starting afresh, carries its token in
the #fragment, as the link did, so a reload keeps it, and the kept invite is
dropped once its page is back. The tab keeps whose data it
showed in `sessionStorage`, across reloads, until someone signs in or up in
it; a page that starts afresh keeps the person it will hold, or, with no one
known to be signed in, the person before, and drops any page kept for after
signing in. A reload, or a step back from the sign-in page, that finds
someone else signed in (in another tab) starts afresh as well, and one that
finds no session does not remember the address as the page to open after
signing in. Nor is a page kept for someone made by an invite whose own
sign-in did not go through (too many sign-ins): they sign in by hand next. A profile read refused in the background (the session ended
without a word from another tab) makes the app check again and go to sign
in, and a page the browser brings back from its cache reads the profile
again. Tabs also tell each other on the `dues-session` channel, naming who
is signed in now: the app and the sign-in page when they find the session
gone, a sign-up with the new person, and a sign-in with the person its own
answer names (the demo names no one, and every tab holding data then reads
who it is), also when the visitor left the sign-in page before its answer.
A tab in the app that holds someone else's data, or the data of a session
that is gone, starts afresh the same way at once rather than at its next
profile read; one already on its way to the sign-in page (a sign-out heard
first) does not. A sign-out heard from another tab takes only the app's
pages to sign in: a page that shows no one's data (the public payer page,
an invite, a password reset) stays, drops what the app had read, and reads
again who is signed in. A link only hovered changes nothing, even
when its preload follows the redirect to the sign-in page: its click checks
again. A picker that has gone picks nothing, and the form's current handlers
take the answer, so amounts typed meanwhile stay. The cash wallet a new
spending entry makes follows the same rule: one wallet per workspace session
and currency, shared by the forms of the tab, kept when its entry then
fails, and used again on the next save unless a list read since no longer
has it or has it in another currency. Its request carries one
Idempotency-Key for that wallet: when the answer is lost (or the server may
still finish it), the next save sends the same request with the same key and
gets the wallet the first made, unless a list read meanwhile shows it
archived, which makes a new one. The key is kept until the wallet is known
(made, or in a list read since) or an answer says nothing was made; a
refusal of a repeat (a busy server) says nothing of the first attempt, and
one whose first attempt never finished reads the list before the next save. A form in another tab makes its own
wallet unless it has read the list since. An empty account's currency can
still change, and a card's without an account. A figure typed for one
currency is not saved in another: the form keeps the chosen card or
account's currency as the person saw it (what it shows until something is
typed, then the one it showed, and again when they choose one or a change
was said), and when a list read since has changed it, the save says so and
writes nothing, whatever was typed; otherwise the entry names the currency
shown, and the server refuses it in the same transaction when the account's
or the card's is another by then. Either way the form then shows the lists
as they are, keeping what was typed, and the next save is for the currency
shown. Payer names are unique (SQLite's `lower()`, which folds only ASCII),
so a refused name is matched by that rule: an active payer added elsewhere
meanwhile is picked, an archived one is not, since archived payers are
offered in a search under their own heading and picked knowingly. The
search's "Add" row still compares names with Unicode case folding, stricter
than the server, so "ира" is not offered beside "Ира".

**Archived payers are restored, not added again.** A payer's name stays
taken while they are archived, so the payer form refuses an archived payer's
name under the field, by the pickers' rule (any letter case), and offers to
restore them there. A new or changed name is checked against the list read
afresh, since a payer may have been added or archived since it was read, and
the app is stricter than the server, which would take a name that differs
only in a non-ASCII letter's case; a refusal from the server is checked the
same way. The Reimbursements page keeps archived payers with nothing owed
under Archived, one click from being restored. Forms that start a new charge
(an operation, a classification) offer only active payers, keeping one
already chosen (the spending form does the same with cards and accounts, and
with the wallet its "new wallet" row has shown, so its select never falls
back on its own to another under a typed amount; one deleted meanwhile stays
chosen, named as gone); the pickers show archived payers in a search, under
their own heading.

**Errors are said in the reader's language.** The server answers in English,
which agents, logs and the CLI read. The web client does not show that text
as its message; it appears only as a diagnostic under a translated title
(the records a JSON import could not take, why a test message to a channel
or a browser failed), for whoever fixes the cause, and small on the crash
screen, which shows the technical message on purpose. `src/lib/errors.ts`
turns a message it lists by its exact text, or matches by a pattern that
keeps its values (a day, a currency, a count), into a message of the
reader's language. Anything else is said by its status, and a status is
never given a cause it may not have: an unlisted refusal (409) says only
that it clashes with what is recorded and nothing was saved, since most
refusals are rules, not changes made meanwhile. A write whose outcome is
unknown (no answer, an answer that could not be read, a 5xx other than Dues'
own busy answer, which it sends only when nothing was written) asks the
reader to refresh and look before making it again; a preview or a test
message, which saves nothing, and an answer cut off with a refusal's status
(4xx), where nothing was written either, just say to try again (a cut-off
401, 403 or 429 keeps its status's words). After a failed write the views
are read again only when what is recorded may differ from what is shown:
the outcome is unknown, the write was applied after all, the refusal says
what is recorded is not what was read (something gone or taken meanwhile,
a card or account now in another currency) or a first attempt is
unsettled, or the write takes
several requests and an earlier one may have landed. A plain refusal (input
the server does not take, a name taken, a rule) wrote nothing, so the heavy
ledger views are not read again; a form that needs a list as it is now to
explain its refusal (a payer's name taken, a currency changed, a payback
that no longer fits) reads that list itself. A repeated Idempotency-Key whose
first attempt is still running asks to wait and try again in the same place,
where the key is the same. A fetch that never reached the server says so,
and a failure that is not the server's (a passkey sheet, a file that would
not parse) gets the screen's own words. The alternative, a code on every
error, would change the agent API and every place that throws; listing
messages keeps the API as it is. `tests/error-copy.test.ts` fails when a
listed message no longer exists on the server, and when the server can
refuse a write (a `ConflictError`, or an `HTTPException` with 409 or 500,
any branch of a ternary included) with a message that has neither words here
nor a line saying why it needs none (refusals only agents or the first run
can reach). Better Auth's own errors are read by their codes
(`INVALID_PASSWORD`). Name and note fields stop at the length their schema
allows (`TEXT_MAX`, `SPENDING_TEXT_MAX`), and so does a picker's search
where typing adds an entry, so a long name is not refused after it is typed.

**Recurring bank debits.** An unmatched subscription split explicitly
assigned to an everyday budget keeps its subscription label and is also
searchable under spending. Its amount enters everyday totals only. Linking
a ledger payment restores the ordinary matched-payment rules. An optional
interval on the bank entry schedules reminders from the original debit
in workspace calendar days. Each scheduled date has its own delivery key.
Only posted, unmatched subscription debits on open accounts qualify. No
payment or Overview renewal is inferred from a reminder. Clear the interval
on the original debit to stop the series.

**Budget details.** The period total and its pages share the same charge
resolver, including split shares, matched payments, refunds and missing
rates. Detail requests collect only the requested budget's contributions
before paging them. The cached monthly summary never holds the list.

**A budget's month is a period with a start and an end of its own.**
Allowances and salaries rarely arrive on the 1st, and until the new money
comes, spending is paid from the old. Each amount row names the day its
months start (`start_day`, the last day of a shorter month); a month whose
money ran out early has its own end in `budget_month_ends`, apart from the
amounts, which hold from a month on and would otherwise freeze the amount
of every month that only wanted an end.

- _Start._ A row without a day follows the row before it, so moving a day
  carries to the months that never got one of their own; a write without a
  day never moves a period, which keeps an agent that only knows
  `fromMonth` harmless, and naming the day a month already starts on keeps
  the day written, so the same request twice leaves the same ledger.
  Moving a start moves that month's first days into the month before (for
  a past month as much as the running one): that is how a late payday is
  recorded.
- _End._ Without one a period runs to the day before the next one starts,
  which is how every ledger behaved before. An end is a date that belongs
  to its month alone and is never inherited: it says that month's money ran
  out, not how the months after go; moving the start or changing an amount
  leaves it where it is, and setting it touches no amount nor start. Every
  write checks that each end a budget names is the end its period
  actually has (on or after its start, before the next period begins) and
  refuses one that would carry a start past an end or let the next start
  cut one short; reading still clamps to the day before the next start, so
  periods never overlap. The days after an end and before the next start
  belong to no period. A stop takes away the ends of its month and the
  ones after. The dialog writes a month's amount, start and end in one
  request (`PUT /budgets/:id/month`), checked as a whole, so moving both
  never passes through a state one of them refuses.
- _Charges._ A charge falls in at most one period, by its day (a refund
  following its charge's budget, by its own day). One no period covers
  waits for the owner under "counts toward no budget" while its budget
  bears on the month (a period of its own there, or one before it meant to
  reach in), which does not depend on the day the month is read; a budget
  stopped from the 1st is simply over. Overlaps between budgets are
  checked by day.
- _Unrecorded renewals._ A statement line becomes a subscription charge by
  matching a payment, so a renewal nobody recorded has nothing to match,
  and its "digital goods" label would count it as everyday spending. A
  digital line that no payment, decision or rule naming its merchant
  explains (the built-in rule for resellers names none), charged from a
  week before to two weeks after a subscription ran out, at between half
  and twice its last price (converted at the day's rate), waits for the
  owner under "counts toward no budget" with the subscription it may renew
  (`shared/probable-renewals.ts`). Recorded renewals are paired with the
  periods they continue as everywhere else (`renewalSuccessors`), so one
  seat's renewal does not answer for another's. A charge that came back in
  full, and one a single budget takes either way, count where they are. It
  stays a guess: nothing is recorded, the line's purpose and the month's
  totals do not change, and picking a budget or classifying the line
  settles it. Rejected: recording the payment automatically (the plan and
  period would be invented), and holding back every large digital charge
  (most are simply purchases).
- _Stops._ A stop ends a month's period where that period begins, whatever
  day is asked for, writes that day down so later edits leave it alone, and
  is refused for a period that has begun (the app offers the next month).
  A stop that has taken effect holds: the budget comes back from that very
  day or from a later month.
- _Reading._ A month page shows each budget's period running today in the
  current month, otherwise the month's own, with its dates when it is not
  the calendar month; what counted toward none, was left out, is paid back
  or came in stays the calendar month's. The months a budget ran are
  reachable even when nothing else happened in them. A backup carries the
  days as written, so a restored ledger answers the next edit the same way.

Rejected: a workspace-wide start day (budgets funded by different people
start on different days), a one-off override per month (a payday that
moves for good would need one every month), rows keyed by date (the day of
an amount change would silently become the payday), and an end as a day of
the month (which month it falls in would shift with the start).

**SQLite.** One file to back up, no separate service, more than enough for
one person's ledger. WAL mode keeps reads non-blocking.

**People and workspaces: one SQLite file per ledger.** A family or a group of
friends shares one server, each with a private ledger, sometimes a shared
one. The alternatives were a `workspace_id` column on every table (one
forgotten filter leaks someone's money) and one server per person (separate
logins, updates and backups for every person). A file per workspace makes
isolation structural: the router authenticates, picks the workspace from the
token, the `x-dues-workspace` header or the last one opened, checks the
membership, and only then hands the request to that ledger's API, built once
per open file. Export, backup and deletion of one person's data are file
operations. The same shape carries over to a hosted version (one Durable
Object or SQLite file per workspace).

Rules that always hold:

- Roles per workspace: owner (everything, including people), editor
  (records and settings), viewer (reads only; the router refuses anything
  but GET). Every workspace keeps at least one owner; every server keeps at
  least one active admin.
- Server admins manage accounts: invite (one-time link), block (sessions are
  revoked and new ones refused by a Better Auth hook), reset links (a reset
  ends every session, removes the account's passkeys, and stops the
  automation tokens and pending links the person made), delete.
  Deleting an account removes workspaces only they could reach (moved to
  `<data>/trash`, pruned by the backup after 30 days) and is refused while
  they are the only owner of a workspace others use.
- Workspace owners invite existing accounts only; a link that creates an
  account needs an admin. A link dies with its maker's right to make it.
- Automation tokens name their workspace and act for the person who made
  them: they stop working when that person loses edit rights or leaves, or
  their password is reset (from an admin's link or the CLI). Signing out
  everywhere and a password change keep them: those are routine, and
  integrations would break every time.
- Anyone who may edit a workspace can switch a token off or delete it.
  Every other change (its name, more access, switching it back on, a new
  secret) belongs to its maker alone, because the token acts as them:
  whoever regenerated someone else's token would hold a secret that speaks
  in that person's name, and a token its maker switched off after a leak
  must not be switched on behind their back. Those writes run in `guarded`, like minting,
  and only on a token of the maker's current generation, so a token stopped
  by a password reset cannot be brought back. Regenerating keeps the id,
  name and access, starts the expiry again, switches the token on and kills
  the old secret at once: no grace period, which would need a second hash
  per row for a case that "create the new one, switch, delete the old"
  already covers. An expiry is never extended in place; a new one comes
  only with a new secret.
- The audit log records who made each change.
- Viewers never see a control that would only fail for them: mutating
  actions are hidden (`Editable`), records open read-only, workspace
  settings show disabled with a note. The server enforces the same rule.
- Pictures for people and workspaces are optional, at most 200 KB and
  1024 × 1024 px (checked from the header, not trusted from the client,
  which resizes to 256 px WebP), PNG, JPEG or WebP only, and visible to
  people who share a workspace (people) or its members (workspaces).
- One-time links are shown once: copied when made, copyable again only in
  that session; afterwards they can only be revoked.

Each ledger file has at most one open connection, kept for the life of the
process. better-sqlite3 refuses to close a connection while a statement is
still being read from it; such a connection stays cached, even after its
workspace is deleted, so no second connection to the file is ever opened.
Registration is checked before the cache, so a deleted workspace's
connection is never served, and the next close (shutdown) retries it. The
control database closes only after every ledger has closed and the files of
deleted ones are removed, since a removal checks the workspace is not
registered first; until then each close tries again (a failed start closes
it regardless).

Deleting a workspace (alone or with an account) commits the control change
first, in a transaction of its own; inside one a Better Auth request keeps
open across awaits it is refused (409, try again), since a rollback there
would bring the workspace back without its file. Once that transaction
returns the deletion is committed, so nothing is read again to decide it.
Then the files are archived one by one: each is copied to the trash, closed
and removed. The first that fails ends the deletion with its error; for an
account, the workspaces after it are then neither copied nor removed, and
the account stays disabled instead of deleted. A deleted workspace's file
stays in `workspaces/`, unregistered and so never opened, listed or backed
up, when:

- the copy to the trash fails (the file is the only copy left);
- its connection cannot close yet, its registration cannot be checked, or
  the file cannot be removed: the deletion reports the error, and the file
  goes once a later close succeeds, or stays if the process stops first;
- `Workspaces.remove()` is called inside a transaction (not done by the
  server): the copy is made, the connection and file are left as they are.

Sign-in is by username (Better Auth's username plugin) because a self-hosted
server has no mail server to verify addresses. While a server has a single
account, the password alone still works, as before.

Upgrading a single-ledger data directory happens on start: the ledger is
copied with `VACUUM INTO` into the first workspace file, the existing account
becomes its owner and a server admin, and the ledger tables are dropped from
`dues.db` in the same transaction that records the workspace. Until that
commits the old layout is intact, so an interrupted upgrade simply runs
again.

**Passkeys first, password without email.** A self-hosted instance has one
owner and no mail server, so there is nothing to send a reset link to.
Passkeys (WebAuthn, rpID = host of `DUES_BASE_URL`) are the primary sign-in;
a password stays as a fallback and can be reset from the server CLI. A reset,
from an admin's link or the CLI, removes every passkey of the account along
with its sessions: someone else may have added one, and no screen lets an
admin remove another person's passkeys. Ceremonies in flight lose to the
reset, also one from the CLI in another process (SQLite has one writer):

- A registration is bound to the session that asked for its options, and
  a temporary trigger in `server/auth.ts` refuses the passkey insert, in the
  same statement, once that session is gone. A registration never starts a
  session: with one, Better Auth would store the passkey and the session in
  a transaction on the shared connection, which a reset in the same process
  would join rather than wait for.
- A passkey sign-in checks after its session row is written that the
  passkey row it verified (noted by a trigger on its counter update) still
  exists, not just one with the same credential ID, and deletes the session
  otherwise; a reset that commits later deletes that session itself.
- Passkey details for the account page are written only in the statement
  that finds the passkey, so none outlive it on a reset. (Removing one's
  own passkey on the account page still leaves its details row.)

Better Auth and `@better-auth/passkey` are pinned exactly (`1.7.25`). The
reset guards depend on the order in which the plugin reads, verifies and
updates a passkey relative to the core's database hooks, on the challenge
`context` field and on `account.update` semantics. A bump re-verifies those
against the reset and passkey tests before it merges.

The reset also stops the automation tokens the person made, in every
workspace, and revokes the pending links they made: whoever had the account
may have made them. Other members' tokens keep working. Tokens live in the
ledgers, separate files the reset neither opens nor locks. Instead each
person has a token generation in the control database (`token_generations`;
no row means the first one, `"0"`), and every token stores its maker's
generation at mint time. The reset sets a new random generation in the
reset's transaction, with the password, sessions and passkeys;
`verifyToken` accepts a token only while its generation is its maker's
current one, a primary-key read next to the membership check it already
does. So:

- No ledger can be missed: one that is busy, missing or restored later from
  a backup still holds only outdated tokens, refused on REST and MCP alike.
  The control database is another matter: restoring a `dues.db` snapshot
  taken before a reset brings back the old generation, and with it the old
  password, the sessions and passkeys the reset ended, and whichever of
  the stopped tokens and links were not deleted since. Repeat the reset for
  the affected accounts before starting the server on such a snapshot; it
  ends all of them again.
- Minting reads the generation inside `guarded`, in the immediate control
  transaction that re-checks the session, so a reset cannot commit between
  the check and the mint; one that commits afterwards outdates the token.
- A random value rather than a timestamp: no clock skew or same-millisecond
  edge, and the server never issues an old generation again.
- Deleting an account keeps its generation row, so tokens from before its
  last reset that a busy ledger kept stay hidden and refused.
- Tokens from before generations carry `"0"`, as does everyone never reset,
  so the upgrade changes nothing that works.

Outdated tokens are hidden from the token list and their rows are deleted
when the person next makes a token in that workspace, in the same write;
until then they are inert (they can only be refused).

**The client address comes from the proxy, read from the right.** Rate
limits on sign-in, setup, invite and share links count per client
address, so the address must be one a client cannot choose. Behind a
reverse proxy every connection comes from the proxy, and a proxy passes
on headers it did not write (Caddy and cloudflared hand a client's own
`X-Real-IP` through). `server/http.ts` reads a header only from a
connection that comes from a trusted proxy (loopback, plus
`DUES_TRUSTED_PROXIES`), and by default reads `X-Forwarded-For` from the
right: each proxy appends the address it was reached from, so the first
address that is not a trusted proxy is the client, whatever the client
wrote to the left of it. `X-Real-IP` or `CF-Connecting-IP` is read only
when `DUES_CLIENT_IP_HEADER` names it, for a proxy (or Cloudflare) that
overwrites it. Addresses are compared in one spelling (IPv6 lowercased
and compressed with any zone id kept, IPv4 carried in IPv6 as plain
IPv4), and an IPv6 client
is counted by its /64, which one subscriber usually holds whole; the
signed-in device list keeps the full address. A trusted proxy that sends
no header makes every client behind it one client; the server warns once
when such a request looks relayed, whether the proxy is on loopback or
not: a host other than this machine, any forwarding header
(`X-Forwarded-Proto` and `Forwarded` included), a browser page on another
host, or HTTP/1.0, which nginx speaks to the app unless configured
otherwise. A request that looks direct is someone on this machine, or a
browser at `localhost` through Docker's published port, which arrives
from the same bridge gateway a proxy on the host uses.
`/api/health?detail=1` does not rely on the address at all: it answers in
full, with the version, to a loopback connection that does not look
relayed (the updater on the same machine), or to an admin. Setups are in
`docs/reverse-proxy.md`.

**Agents read names and exact decimals; the app reads ids.** One list,
`OPERATIONS` in `server/agent-api.ts`, drives token authorization, the
OpenAPI document and the MCP tools. The app's reads (`/ledger/summary`,
`/ledger`) carry ids and integer minor units, which suits a client that
holds the catalog, and they stay as they are: cached and compressed per
revision. Agents answering a person did badly with them: an agent that
skipped `get_catalog` named services by their ids, and one read 500000 RUB
in minor units as 500 000 RUB. So agents get reads of their own, shaped
like Stripe's and Linear's tools rather than like a screen:

- `GET /subscriptions` (`list_subscriptions`) answers "check my
  subscriptions" in one call. One row per account, soonest charge first,
  with service, account and plan names next to their ids, status, renewal
  mode, paid-through day, next and last charge, monthly cost in the
  reporting currency and `attention` codes; `include=current` (the default:
  active, due_soon, grace, scheduled) or `all`. No monthly history, recent
  payments or form hints. A `legend` explains only the statuses and codes in
  that answer. Rows are built once per revision in `LedgerReads` from the
  same account summaries as the app, so the figures cannot disagree.
  `no_rate` means a renewing account lacks a rate: a cancelled one still in
  its paid time has no monthly cost by design. `totals` keeps charges ahead
  (today through 30 days) apart from charges already past due, and each
  total says when a renewal without a rate is missing from it.
- Money for agents is `{ amount, currency, amountMinor }`: `amount` is the
  exact decimal string with every minor digit (`toExactDecimal`: "5000.00"
  RUB, "1049" JPY, "1.500" KWD), never a float.
- `GET /payments` pages for tokens also carry `names` (each account with
  its service, each plan) and `currencyDecimals` for the ids and currencies
  on that page, read from the same revision as the page; items keep the
  app's shape. The app's own pages leave them out: it has the catalog.
- Rules every tool shares (money, statuses, retries with `idempotency_key`)
  are said once, in the MCP server instructions, which point at
  `list_subscriptions` first. Tool descriptions say what the tool is for and
  stay under 900 characters; a test holds them to it. OpenAPI keeps the
  retry rules on the `Idempotency-Key` header, where HTTP clients look.

**End-to-end tests sign the owner in once per run.** The server allows
six password sign-ins a minute from one address, and tests do not relax
it. Every Playwright project and every worker restarted after a failed
test used to sign in again, so in a WebKit run one failure sent every
later test to the sign-in page. `tests/e2e/global-setup.ts` signs in once
and keeps the session in a file for the run. A test that ends that session
forgets it, and the next one signs in from a loopback address of its own
(the test server reads `X-Real-IP`, `DUES_CLIENT_IP_HEADER=x-real-ip`,
trusted from loopback as from a local proxy), as the invented people of
the session tests do. Tests about signing in still use
the form. The setup also marks the owner's tour done: its offer lies under
any dialog a test opens, where a press on Skip lands on the scrim, so only
the tour's own test asks for it again.

**End-to-end tests read motion on its own clock, not on painted frames.**
A test that something stays still while it animates holds the animation
and steps it through evenly spaced points of its timeline
(`tests/e2e/opening.ts`), or moves every animation on by a sixtieth of a
second of its own time each frame (`tests/e2e/modal-handoff.e2e.ts`), with
a frame between points so the effects, observers and timers the change
starts still run. The entrance walk never reads a point before as much
real time has passed, so a change a timer makes mid-entrance is caught on
a fast machine too, and a popup with no entrance, or a 0 ms one, fails
there and then. One that waits for a
scroll or an animation to reach a state watches for that state inside the
page, on the frame it happens. Counting `requestAnimationFrame` frames, or
acting a few round trips to the browser after a condition held, left the
result to the machine: headless WebKit on a Linux runner paints a few
frames a second while a glass dialog opens, and a busy runner let a smooth
scroll finish before the test could stop it. Rejected: stretching
animations with injected durations, and longer thresholds, which only
move the line a slower machine crosses.

**The CLA check runs without `pull_request_target`.** GitHub blocks that
event in public repositories unless a repository policy allows it, and
every CLA run ended in a startup failure once the repository went public.
`cla-request.yml` runs on `pull_request` with no permissions and does
nothing; `cla.yml` runs from the default branch on `workflow_run` when it
finishes. Signing and an exact `recheck` comment still arrive through
`issue_comment`. The logic lives in `.github/scripts/cla.mjs`, tested in
`tests/cla.test.ts`, and every job checks out the default branch for it,
never the pull request. A `resolve` job finds the open pull requests whose
head is the run's commit (a fork's are not listed on the run, so they are
looked up by branch and head repository); the jobs after it queue on that
number, the same group a comment on the pull request uses, so a signature
and a push never race. The status is success on a commit only when every
pull request with that head passes, and the signatures are read again
before a failure is posted. Only the job for a signing comment may write
contents (the signatures branch); the others can post statuses and
comments and read. A first-time contributor's fork waits for a maintainer
to approve its workflows before the check runs, as CI does. Rejected: a
repository policy that lets `pull_request_target` through for `cla.yml`,
which works but turns a security default off in a setting nobody sees in
review.

**Writes after a session ends.** A reset, sign-out or block can commit
between the arrival check and the write. The router reads the body, then
checks access again; the handler checks once more as it starts, and a slow
step (a download, a parse) checks right before it writes. An ordinary write
takes no control lock, so a reset committed while it waits for the ledger
lock can still let it land just after the reset. That is the same as landing
just before it: the session is gone and no lasting access is granted.
Reminder writes (turning a browser on, adding or changing a channel,
rotating a webhook's signing secret) check in their write transaction that
the account is not blocked (403) and that the request's session is still
this person's and unexpired (401).

Anything in a workspace that outlives the session — tokens, share links, a
service's audit pairing, icons — goes through `guarded`: one immediate
control transaction with the access re-check, and inside it one immediate
ledger transaction, so the lock order is control then ledger and a reset
cannot commit between the check and the write. Invites live in the control
database alone: they are checked and written in one control transaction of
their own. A busy control database
answers 503 "The server is busy: try again" at once; a busy ledger is tried
twice more, then answers 503 "The workspace is busy: try again"; once the
ledger has committed, a failure at the control commit answers 500 saying the
write was applied. A 401, 403, 409, 429 or 503 answer releases the
Idempotency-Key; a plain 4xx answered without throwing (400, 404, 413, 422)
is stored with it; a 500 leaves it reserved because the write may have
committed. A transaction already open on the control connection (Better Auth
keeps one across awaits) makes `guarded` answer the same 503 before any
write: inside it, a transaction would be a savepoint and both checks would
read the snapshot taken before a reset committed. Every other control write
that checks before it writes (invites, calendar links, reminder settings,
joining by link, blocking, roles and the last admin or owner, securing
deliveries) runs through `Control.ownTransaction` and answers 409 "Another
operation is in progress" in that case; their session checks also refuse a
session that has expired.

A sign-up from an account link hashes the password first, the one slow
step, and then writes everything in one immediate control transaction: it
re-checks the link (unused, unexpired, its maker active and allowed to make
it, its workspace there), inserts the account and its password, spends the
link, adds the membership the link names, creates the personal workspace
and its ledger, and marks the workspace to open first. The account rows are
written with SQL in the shape Better Auth's adapter writes them
(`insertUser` in server/auth.ts; the username plugin's create hook only
lowercases the name and copies it to `displayUsername`, done there; a test
compares both shapes and signs in through Better Auth). The first account,
from setup or the CLI, goes through the same function. So:

- A reset, block, demotion or deletion of the link's maker, or deletion of
  the workspace it names, while the password is hashed revokes the link,
  and the sign-up is refused (404) with nothing made. Afterwards the
  account already exists, like one made from any link used before.
- A failure or a crash at any point rolls the whole sign-up back: no
  account holds the username, and the link is as it was. Nothing is
  cleaned up later. Two people using one link get one account; a username
  taken while the password was hashed is refused (400) and the link stays
  usable.
- The ledger file is created inside the transaction, since a registered
  workspace without its file is damage. On a rollback it is closed and
  removed (if it cannot close yet, once a later close succeeds). A process
  that dies after creating it and before the commit leaves an unregistered
  file in `workspaces/`, as any workspace creation always could: nothing
  opens, lists or backs it up.
- The transaction is refused (409) when another one is open on the
  connection (Better Auth keeps one across awaits), as for a reset: as a
  savepoint, that request could roll it back after it reported success.
- The person lands in the workspace the sign-up returns (the shared one,
  if the link names one), and it is the one that opens first next time.

**Connected apps sign in with OAuth, through Better Auth's provider.** MCP
clients (claude.ai and ChatGPT connectors, Claude Code, Codex, Cursor, VS
Code) connect by the address `<base>/mcp` alone and sign in in a browser.
Better Auth's `@better-auth/oauth-provider` and `@better-auth/cimd`
(server/oauth.ts) run the protocol: authorization code with PKCE S256,
RFC 8707 resource binding, refresh rotation with reuse detection, RFC 7009
revocation, code-replay revocation, Client ID Metadata Documents (fetched
over HTTPS from public addresses only, no redirects, 5 s, 5 KB) and open
dynamic registration for clients that still need it. Dues decides what a
grant reaches (server/oauth.ts `OAuthGrants`, server/oauth-routes.ts).

Why these packages: the protocol is where the security bugs are, and
Better Auth already holds the sessions the consent depends on. An in-house
server (built as a prototype) was about the same size in Dues code once the
grant layer is counted, but left PKCE, rotation races, CIMD fetching and
every future spec revision to us. Rejected besides: `@better-auth/mcp` (its
check reads JWTs only and it refuses a plain-HTTP LAN base URL) and JWT
access tokens (they cannot be revoked before they expire).

Invariants:

- A grant is one connection: one sign-in through one client, one person,
  one workspace and its scopes (`oauth_grants`, next to Better Auth's
  `auth_oauth_*` tables). Every consent begins its own row; the consent
  call runs inside `withConsentReference`, an `AsyncLocalStorage` that
  Better Auth's `postLogin.consentReferenceId` reads, so the row's id
  becomes the `referenceId` of the code and of every token issued under it.
  Two machines running one app are two rows, revoked one by one, and a
  consent started and abandoned (or refused, or failed) never changes a
  connection that already works. Rejected: one row per app, person and
  workspace, updated at consent. It mixed the pending choice with the
  working one (a dropped read-only consent took writing away from a working
  connection) and could revive old tokens when the same app came back.
  Better Auth's own consent record is deleted once the consent is answered;
  outside that call the reference is empty, so `/authorize` never finds an
  earlier consent and always asks again.
- The row is written before Better Auth makes the code, so no code exists
  without it. `exchanged_at` is null until the code is exchanged (the token
  route reads the answer and calls `noteIssued`). `reconcile()`, run after
  every token and revocation answer and hourly, drops a connection with no
  live token once it was exchanged, or once its code has expired, and
  sweeps Better Auth's tokens, consents and codes whose connection is gone.
  Settings lists only connections with a live token.
- The token route admits a code only while its connection is waiting, its
  person active, under the same password generation and still a member;
  otherwise the code is deleted and the answer is `invalid_grant`. A
  refresh token whose connection is gone gets the same. Revoking,
  removal, blocking, a password reset and signing out everywhere delete
  codes in flight with the tokens (`auth_verifications` rows whose JSON
  names the connection).
- The consent page sends back the user it showed (`asUserId`); a different
  session gets 409 and nothing is allowed. The page forgets the signed
  request once it is answered, refused as expired (400) or switched (409),
  or when `/oauth/consent` is loaded without one.
- Consent offers the token dialog's presets (read, read + write,
  statements), each one only where every scope in it was requested and the
  role allows it. An app that asked for no whole preset (`write` alone,
  only `offline_access`) gets a plain message and can only be refused:
  Better Auth refuses scopes the request did not name, so Dues cannot add
  `read` for it.
- A grant cascades from its membership (foreign key to `memberships`), so
  leaving, removal, a deleted workspace or account take it along. Blocking
  an account, a password reset, deleting it and signing out everywhere
  (revoking other sessions, alone or with a password change) also delete
  every connection and token the person holds: refresh tokens carry
  `offline_access` and outlive sessions.
- Access tokens are opaque (`duesat_`), stored as SHA-256, live an hour and
  are looked up on every request. Each request re-derives what the token
  may do: granted scopes ∩ token scopes ∩ what the role allows now (a
  viewer reads only). They work only at `/mcp` and on the internal API
  calls `/mcp` makes for its tools (`mcpDispatch` in the request env, which
  no outside request can set); sent to `/api/v1` directly they get 403.
  Workspace tokens (`dues_`) work on both, unchanged.
- Refresh tokens (`duesrt_`) rotate on each use. A retry within 30 s gets
  the same answer (a lost reply). A later replay makes Better Auth delete
  every refresh token of that client for that person
  (`invalidateRefreshFamily` keys on client and user, not reference), so
  it ends all of the person's connections through that app, in every
  workspace. Accepted: a replay means a stolen token, and the person
  connects again.
- Only authorize, token, register, revoke and the metadata are reachable
  from outside. Consent is a same-origin JSON POST to `/api/oauth/consent`
  (`sameOriginWrites`), never a cookie form post. Invalid redirects end on
  Dues's own error page.
- OpenID's `prompt=login|create|select_account` and `max_age` are dropped
  from the authorization request before Better Auth sees it: Dues is not an
  OpenID provider, RFC 6749 §3.1 has a server ignore what it does not
  define, and Better Auth would send a signed-in person to the sign-in page
  that only signed-out people reach, in a loop. Consent is asked every
  time; `prompt=none` stays and gets `consent_required`.
- Rate limits never count success, nor a client's own stale state: cloud
  clients refresh for many people from a few addresses. A known but expired
  `duesat_` token is not a guess; unknown ones count per address. At the
  token endpoint only refused client secrets count (30 a minute per
  address, and only requests carrying a secret are then held back); a
  refused code or refresh token never does. Better Auth's own limit there
  is a flood guard (600). Registration is counted per address (5 a minute)
  before anything is read; registrations never used count against 200
  overall and 10 per address for a day, read-only, and the hourly prune
  (server/index.ts) drops them. A registration that was used once stays,
  so an app that cached its `client_id` can come back.
- Server metadata is built once per process from `auth.api` (server side,
  so Better Auth's 60-a-minute limit never answers discovery) and served
  with an ETag; resource metadata is Dues's own static document.
- `DUES_BASE_URL` is read without trailing slashes (server/env.ts), so the
  issuer, resource and consent addresses match exactly however it is
  written.
- The public demo has no OAuth: every path 404s, and the client neither
  routes `/oauth/consent` nor asks for connected apps.

Issuer: Better Auth takes its issuer from its base URL when the JWT plugin
is off, so it is `<base>/api/auth`, from `DUES_BASE_URL`, never the Host
header. RFC 8414 metadata is served only at the address derived from it,
`/.well-known/oauth-authorization-server/api/auth`; the bare address and
OpenID discovery 404, since a document there would name an issuer it does
not derive from (§3.3). RFC 9728 resource metadata names `<base>/mcp` and
that issuer, and a 401 from `/mcp` points at it; the MCP SDK, Claude Code
and Codex discover from there. `iss` comes back with the code (RFC 9207).
Dues edits the metadata Better Auth writes: no introspection endpoint (not
served), and `none` among the revocation auth methods (public clients).

Traps:

- Legacy clients of the 2025-03-26 MCP revision skip resource metadata and
  look for server metadata at the bare root,
  `/.well-known/oauth-authorization-server`. They do not find it here, by
  design (RFC 8414 §3.3, above); current clients (2025-06-18 and later)
  start from the resource metadata.
- `onAPIError.errorURL` (server/auth.ts) is global to Better Auth: any of
  its endpoints that ends in a redirect on error lands on
  `/oauth/consent?error=…`, which explains it as a failed connection.
  Nothing else in Dues uses Better Auth's redirecting errors today; a
  feature that does needs its own page first.
- Raw SQL coupling. `OAuthGrants` reads and deletes in Better Auth's tables
  directly (one transaction with Dues's own rows), and in
  `auth_verifications` it matches codes by their JSON. The canary in
  `tests/oauth.test.ts` lists every table and column it touches, checks
  the exact ISO format the SQL compares as strings (milliseconds and `Z`,
  as `Date#toISOString()` writes it), the JSON shape of codes, and that
  every Better Auth package is pinned to one exact version.
- The retry window stores the answer to a refresh, a usable token pair,
  encrypted with the auth secret in `rotationReplayResponse`: the one
  exception to hash-only tokens. Better Auth leaves it after the 30 s;
  `prune()` clears it.
- Better Auth's schema check reports its SQLite list columns (TEXT) as a
  type mismatch at every start; server/auth.ts drops exactly that message.
  Its rate limiter needs the client address (`x-dues-client-ip`), also on
  requests Dues builds itself, or every caller shares one bucket.

Upgrading Better Auth: bump `better-auth` and every `@better-auth/*`
package to the same exact version, read the oauth-provider changelog for
table, `referenceId`, `consentReferenceId`, rotation and metadata changes,
then run `tests/oauth.test.ts` (canary first), the reset and passkey
tests, and one real client login (Claude Code `claude mcp login`).

**Bundled brand icons, direct site fetch.** Brand marks come from Simple
Icons bundled into the build. A site icon is fetched by the server directly
from the service's own website, never through a third-party favicon proxy
that would learn the list of services you pay for. Fetching pins resolved
public addresses (no private, loopback or IPv4-embedded IPv6 ranges, none
of the server's own), caps candidates and time, and can be turned off with
`DUES_FETCH_ICONS=0`. Every failure gets one answer ("No usable icon was
found at this address"), the reason only in the log: telling a missing
name from a refused address would let anyone map the server's network.

**Stored links are web addresses.** A service's website and a payment's
receipt link are opened from the app, so forms, agents and the API keep
only http and https addresses with a real host and without credentials
(`shared/web-url.ts`); one typed without a scheme is stored as https,
which is how icons were always fetched. Only `scheme://` counts as a
scheme, so `javascript:…` becomes a host that does not parse. The URL
parser checks an address, but what is stored is the text as typed, with
only the scheme and host lowercased: `url.href` would write a Cyrillic
path as percent-escapes (a 266-character receipt link becomes 1331
characters and no longer fits) and an international host as punycode.
Lengths are checked on the stored text. The browser escapes the rest when
a link is opened and resolves the host as the parser did; an escaped host
(`ex%61mple.com`) is refused because it would show one name and open
another. The page shows the host as the parser writes it, in ASCII:
punycode for any international name, the port as the parser canonicalizes
it. The one exception, for the many people here who use Russian names: a
host made only of Cyrillic letters, ASCII digits, hyphens and dots, whose
top-level domain is itself all Cyrillic (`пример.рф`, `.рус`, `.бел`),
shows in its own letters. Nothing else does, not `пример.com` and not a
name with a combining mark: every looser rule tried let a lookalike
through (a combining mark, Cyrillic letters that look Latin, a sign that
looks like a slash), so the rule is closed. A value written before the
check stays as it is: the client renders a stored value only through
`webLink`, so it shows as text and never crashes a page or runs, the forms
send it back only when it was changed (so it never blocks renaming the
service), and a backup restores it as the live ledger holds it. Brand
icons match through `webLink` too, so a website stored without a scheme
still counts. The demo shows links as text.

**No offline data in the PWA.** The service worker caches the app shell
only; financial data is always fetched over the authenticated API.

**Read-only links to payback requests.** A payer can see one request
without an account: `/s#<token>`. A request has at most one live link. Its
token is `<workspace>.<secret>`, where the secret is an HMAC of the link's
id under `share-links.key` in the data directory (copied by `cli.mjs
backup`), so the owner can copy the link again; the database keeps only
its SHA-256 hash. A link works while the request is open and for 90 days
after it is paid back in full; revoking keeps the row and its history.
Links made before this have random tokens and a fixed end, keep working
until then and cannot be shown again. The token sits in the URL fragment
and reaches the server only in an `x-share-token` header or a form body,
so it never lands in access logs or referrers. The page, its PDF and the
owner's message all read one projection (`server/claim-document.ts`):
payer name, amounts, dates, line titles (the owner's name for a line or
the cleaned merchant text, never the counterparty field, account labels or
logins), brand or category marks and the payer's payment details. Answers
are `no-store`, `noindex` and rate limited. Restoring a database snapshot
taken before a revocation brings that link back; revoke again after such a
restore.

**Link activity.** Opens (one per page load) and PDF downloads by people
not signed in to the workspace are kept in `share_link_events`: time,
device and app parsed from the user agent, city and country from the
offline geo database when there is one, and the address and raw user
agent for 30 days (cleared on a timer). Visits
from one device and network within half an hour are one row with a count;
a link keeps its latest 500. The shared page says that the sender sees
opens and downloads.

**Request PDFs.** Rendered on the server with `@react-pdf/renderer`
(`server/claim-pdf.tsx`) in any of the app's languages, in a worker thread
(`server/pdf.ts`, `dist/server/pdf-worker.mjs`) with a heap limit: the
renderer's memory goes when the thread ends after two idle minutes, and a
document too large for the limit fails alone with 503 instead of taking
the server down. One render at a time, at most four waiting, the same
document asked for twice is rendered once, and recent PDFs are kept (up to
8 MB). Fonts are not committed: `scripts/pdf-fonts.mjs` fetches Golos
Text, Noto Sans and Noto Sans JP/SC at pinned commits, checks their
SHA-256, writes which characters each draws (`coverage.json`, so the CJK
faces are parsed only to render), and the build copies them with their
licences into `dist/server/fonts` (`DUES_PDF_FONTS` points elsewhere).
