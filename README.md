<p align="center">
  <img src="public/favicon.svg" width="64" height="64" alt="Dues logo" />
</p>

<h1 align="center">Dues</h1>

<p align="center">A self-hosted ledger for your subscriptions and everything else you spend.</p>

<p align="center">
  <img src="docs/images/overview-dark.webp" width="49%" alt="Overview, dark theme" />
  <img src="docs/images/spending-light.webp" width="49%" alt="Spending, light theme" />
</p>

---

Most trackers keep one row per subscription with a price and a next date, or
one big list of card transactions. Real life is messier: several accounts on
one service, plans that changed from Pro to Max, a reseller paid in roubles
for a service billed in dollars, an employer or parents who pay some of it
back, money moved between your own accounts, a friend sending their share of
dinner.

Dues is **ledger-first**. You record (or import) what actually happened, and
everything else is derived from it:

- which subscriptions are active, renewing, overdue in their grace period
  or cancelled, with plan history and seats;
- what you spend each month, with subscriptions and everyday spending kept
  apart, and transfers between your own accounts never counted;
- who owes you what, and what they already paid back.

## Features

**Subscriptions**

- **Payments ledger:** subscriptions, one-time fees, top-ups and refunds,
  with paid, pending, void and failed statuses. Bulk edits, search and
  context menus.
- **Many accounts per service:** each with its own renewal terms and
  history. A plan timeline shows upgrades, downgrades and overlapping
  seats.
- **Grace periods:** a renewal paid a few days late continues the same
  subscription. Renewals carry the plan, price, card and payer forward.
- **Duplicate linking:** a vendor invoice that duplicates a reseller payment
  stays in the history and leaves the totals.

**Everyday spending**

- **Statement import:**
  - T-Bank CSV, Alfa-Bank CSV and XLSX, Sber PDF;
  - other banks' CSV, recognised by their column names.

  Re-importing adds only new lines, and holds turn into posted lines.

- **Purposes, not just categories.** Every line is spending, a
  subscription charge, income, a transfer between your own accounts, a
  refund, money lent, or money paid back to you. Totals never mix them.
- **Matching:**
  - transfers between your accounts pair up across banks;
  - bank charges link to the subscription payments they paid, so nothing is
    counted twice;
  - a friend's transfer after a bill you paid is read as their share and
    lowers that spending.
- **Rules and bulk classification:** decide once and remember it for
  similar lines, or select many lines and set them at once.
- **Month, year and all-time views:**
  - total spent, income and what is left;
  - categories and where the money comes from;
  - a monthly allowance;
  - a month in review;
  - recurring charges that look like untracked subscriptions.
- **Automation:** personal tokens that can only upload statements or add
  operations. Comes with an iOS Shortcuts recipe for sharing a statement
  straight from a banking app.

**Paybacks**

- Mark subscriptions or any spending as paid back by someone: parents, an
  employer, a partner.
- Dues collects what is not requested yet and turns it into a request.
  Requests can be shared as text or saved as a printable PDF.
- Record money received and tick what it pays for: open requests and
  charges not requested yet, in any currency. A rounded-up transfer is kept
  as rounding or a gift only when you say so, and any payback can be undone.

**People and workspaces**

- One server for a household or friends: everyone signs in with their own
  username and keeps a private workspace (their own ledger).
- Share a workspace when it makes sense (a family budget, a trip) with
  **owner**, **editor** or **viewer** rights.
- A server admin invites people with one-time links and can block an
  account, send a password reset link, or remove it. No mail server needed.
- Each workspace is a separate SQLite file, so one person's money never
  shows up in another person's view by mistake.

**Everything else**

- **Multi-currency with historical rates:** the Bank of Russia for pairs with
  RUB, the European Central Bank (via Frankfurter) for the rest. A line
  without a rate is flagged rather than mis-converted.
- **Service catalog:** about a hundred popular services with their brand
  icons.
- **Themes:** Frost (light) and Smoke (dark) by default, Ink, Paper, Onyx
  and Chalk built in, or your own made in the editor (closed color roles,
  contrast-checked).
- **Passkeys first,** with a password as a fallback.
- **Phone-friendly, installable PWA.** Financial data is never cached
  offline.
- **Renewal reminders** by Web Push to phones and computers: one digest a
  day at an hour you pick, never twice for the same renewal. Nothing to set
  up on the server and no account with Apple or Google: Dues creates its own
  keys. On iPhone and iPad, add Dues to the Home Screen first.
- **Reminder channels:** the same digest in [ntfy](https://ntfy.sh) (ntfy.sh
  or your own), a Telegram bot, a Home Assistant automation or any webhook
  (versioned JSON signed per [Standard Webhooks](https://www.standardwebhooks.com),
  for n8n, Zapier or your code). They work without HTTPS and in browsers
  without push. Tokens stay on the server, sealed with a key of their own.
- **Renewal calendar** for Apple Calendar, Google Calendar, Outlook,
  Fastmail and any app that subscribes to a calendar address: the next
  renewal of every subscription as an all-day event, overdue ones, and
  renewals recorded in the last month. One secret address per person and
  workspace, shown once, reissued or turned off in Settings →
  Notifications; amounts (off by default) and language are up to you.
  Google, Outlook, Fastmail and iCloud fetch it from their own servers, so
  Dues must be reachable from the internet for them; Apple Calendar on a
  Mac or an iPhone also works on a home network.
- **Ten languages:** English, Russian, German, Spanish, French, Japanese,
  Brazilian Portuguese, Turkish, Ukrainian and Simplified Chinese.
- **Agents:** a token API, an MCP server and an operator CLI, so AI agents
  and scripts can read and fill a ledger (see [Agents](#agents-api-cli-and-mcp)).
- **Your data:**
  - one SQLite file per workspace;
  - versioned JSON export and import (including spending);
  - an operator CLI;
  - no telemetry.

  Outgoing requests go only to exchange-rate sources, to the push services
  of browsers that turned reminders on, to the channels people add, and,
  unless you turn it off, to a service's own website for its icon.

## Try it locally

### Docker

```bash
mkdir dues && cd dues
curl -fsSLO https://raw.githubusercontent.com/nobottomline/dues/main/compose.yaml
mkdir -p data && sudo chown 1000:1000 data   # Linux: the container runs as uid 1000
docker compose up -d
docker compose exec dues cat /data/setup-token
```

Open <http://localhost:8790>, enter the setup token and create the owner
account.

To build the image from a checkout instead of pulling it:
`docker compose -f compose.yaml -f compose.build.yaml up -d --build`.

### From source

Requires Node.js 24 or newer.

```bash
git clone https://github.com/nobottomline/dues && cd dues
npm ci
npm run build          # web app + server bundle into dist/
npm start              # http://localhost:8790, data in ./data
```

The setup token is in `data/setup-token`. To look around with data in it,
create the owner, then load a synthetic ledger from a second terminal:
`npm run --silent demo > demo.json && node dist/server/cli.mjs import demo.json --apply`.

## Running it on a server

Set `DUES_BASE_URL` to the address people will open, and put a TLS
reverse proxy in front of port 8790; see
[Reverse proxy](docs/reverse-proxy.md). With Docker, in the folder with
`compose.yaml` (or with the variable in a `.env` file beside it):

```bash
DUES_BASE_URL=https://dues.example.com docker compose up -d
```

`compose.yaml` trusts the whole Docker bridge range to name the client, so
a proxy on the host works out of the box; narrow `DUES_TRUSTED_PROXIES` to
the proxy's address as [Reverse proxy](docs/reverse-proxy.md#docker)
shows.

Without Docker, on a Linux server with systemd, install a release tarball
(x64 or arm64):

```bash
curl -fsSLO https://github.com/nobottomline/dues/releases/download/v<version>/dues-<version>-linux-x64.tar.gz
tar -xzf dues-<version>-linux-x64.tar.gz
sudo DUES_BASE_URL=https://dues.example.com dues-<version>/deploy/install.sh
```

The installer creates the `dues` user, puts Node.js (checked against
nodejs.org's checksums) and the release under `/opt/dues`, the settings in
`/etc/dues/dues.env` and the data in `/var/lib/dues`, and enables the
server, a daily backup and the updater. Running it again is safe.

Elsewhere, `dist/` is self-contained (the SQLite driver ships prebuilt
binaries for Linux, macOS and Windows): copy it to the server and run
`NODE_ENV=production node server/index.mjs` there, with the settings from
[`.env.example`](.env.example). A hardened systemd unit is in
[`deploy/dues.service`](deploy/dues.service).

The server refuses sign-ins and changes from any address other than
`DUES_BASE_URL`, and says so in its log.

To verify a release image or tarball before deploying it, see
[Verifying an image](RELEASING.md#verifying-an-image).

## Configuration

| Variable                                           | Default                        | Purpose                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DUES_BASE_URL`                                    | `http://localhost:<DUES_PORT>` | Public origin, what people open in the browser. Used for cookies, passkeys, links and same-origin checks. In development (`npm run dev`) the default is Vite's `http://localhost:5173`.                                                                                                                                                                                                                             |
| `DUES_HOST` / `DUES_PORT`                          | `127.0.0.1` / `8790`           | Listen address.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `DUES_DATA_DIR`                                    | `./data`                       | `dues.db` (accounts, workspaces), `workspaces/*.db` (ledgers), generated auth secret, setup token (until the owner exists).                                                                                                                                                                                                                                                                                         |
| `DUES_AUTH_SECRET`                                 | generated                      | Session signing secret, if you prefer to manage it yourself.                                                                                                                                                                                                                                                                                                                                                        |
| `DUES_FX_SYNC`                                     | `1`                            | Set to `0` to disable exchange-rate downloads.                                                                                                                                                                                                                                                                                                                                                                      |
| `DUES_TRUSTED_PROXIES`                             | (loopback)                     | Comma-separated addresses/CIDRs of the reverse proxies in front of Dues, allowed to name the client (see [Reverse proxy](docs/reverse-proxy.md)). Loopback is always trusted; an entry that does not parse stops the server.                                                                                                                                                                                        |
| `DUES_CLIENT_IP_HEADER`                            | `x-forwarded-for`              | Where a trusted proxy names the client: `x-forwarded-for` (read from the right, past trusted proxies), `x-real-ip` or `cf-connecting-ip` (only when the proxy overwrites it).                                                                                                                                                                                                                                       |
| `DUES_FETCH_ICONS`                                 | `1`                            | Set to `0` to never fetch service icons from websites.                                                                                                                                                                                                                                                                                                                                                              |
| `DUES_GEOIP_DB`                                    | (none)                         | Path to an offline IP location database (`.mmdb`: [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite), free, monthly; or MaxMind GeoLite2 City) to show the city and country of each signed-in device. Looked up on the server only, loaded on demand.                                                                                                                                                 |
| `DUES_GEO_HEADERS`                                 | (off)                          | `cloudflare`: take the location from Cloudflare's `CF-IPCountry`/`CF-IPCity` headers instead. Only when every request comes through Cloudflare, or clients could claim any location.                                                                                                                                                                                                                                |
| `DUES_PUSH`                                        | `1`                            | Renewal reminders by Web Push. Needs HTTPS and outbound access to the browsers' push services (`*.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`). Set to `0` on servers without internet access.                                                                                                                                                               |
| `DUES_VAPID_PUBLIC_KEY` / `DUES_VAPID_PRIVATE_KEY` | generated                      | Push keys, only when several servers answer at one address. Otherwise `vapid.json` is created in the data directory: keep it in backups (`cli.mjs backup` does). New keys, or a new address, mean turning reminders on again on each device.                                                                                                                                                                        |
| `DUES_VAPID_SUBJECT`                               | `DUES_BASE_URL`                | How push services can reach the operator: an `https:` URL or `mailto:` address.                                                                                                                                                                                                                                                                                                                                     |
| `DUES_CHANNELS`                                    | `1`                            | Reminder channels (ntfy, Telegram, Home Assistant, webhooks). Set to `0` so the server never sends to addresses its users type in.                                                                                                                                                                                                                                                                                  |
| `DUES_CHANNEL_PRIVATE_NETWORKS`                    | (none)                         | Private addresses channels may reach, for ntfy or Home Assistant at home: addresses or CIDRs, each optionally with a port, e.g. `192.168.1.10:8123, 10.0.0.0/24`. Every account on the server can then send there, so keep it narrow. Loopback is reachable only through a loopback entry (`127.0.0.1:8080`); link-local and metadata addresses never. Without it, channels reach public addresses over https only. |
| `DUES_CHANNELS_KEY`                                | generated                      | Key (32 bytes, base64) that seals channel tokens in the database. Otherwise `channels.key` is created in the data directory; keep it with backups (`cli.mjs backup` does) or every channel asks for its token again. Several servers sharing one database must share it.                                                                                                                                            |
| `DUES_PDF_FONTS`                                   | bundled                        | Directory with the fonts request PDFs use (`node scripts/pdf-fonts.mjs <dir>` fetches them). Releases and the Docker image carry them.                                                                                                                                                                                                                                                                              |
| `DUES_SOURCE_URL`                                  | this repository at its tag     | Where people get the source of the code the server runs, shown in Settings → About; a release links the tag it was built from. A modified version must point it at its own source (AGPL section 13).                                                                                                                                                                                                                |
| `DUES_LOG_LEVEL`                                   | `info`                         | `debug`, `info`, `warn` or `error`.                                                                                                                                                                                                                                                                                                                                                                                 |
| `DUES_UPDATE_CHECK`                                | `1`                            | Looks once a day for a newer release (a request to GitHub with nothing about this server in it), shown to admins in Settings → Server. Set to `0` to never check.                                                                                                                                                                                                                                                   |
| `DUES_UPDATE_URL`                                  | GitHub's latest release        | Where releases are announced: a mirror (`https:`) or a file (`file:`), for servers without internet access.                                                                                                                                                                                                                                                                                                         |
| `DUES_UPDATE_STATE_DIR`                            | `/var/lib/dues-update`         | Where the updater reports; the app only reads it. `compose.yaml` sets it to the shared `update-state` volume.                                                                                                                                                                                                                                                                                                       |
| `DUES_DEMO`                                        | `0`                            | `1` runs a public demo: one button signs visitors in as the demo account (`DUES_DEMO_USERNAME`, default `demo`, and `DUES_DEMO_PASSWORD`), and actions that would affect other visitors or reach outside the sample data are off. Reset its data directory periodically.                                                                                                                                            |
| `DUES_WEB_DIR`                                     | `web/` beside the server       | The built web app, if you keep it elsewhere. `DUES_MIGRATIONS_DIR` and `DUES_CONTROL_MIGRATIONS_DIR` likewise point at the migrations.                                                                                                                                                                                                                                                                              |

## Operations

```bash
node dist/server/cli.mjs users | workspaces        # who is on this server
node dist/server/cli.mjs invite                    # a one-time link that creates an account
node dist/server/cli.mjs reset-password anna       # new password from stdin; signs out every session, removes passkeys, stops their tokens and pending links
node dist/server/cli.mjs backup                    # online copies of every database, 30 days kept
node dist/server/cli.mjs backup --name before-move # a set under <data>/backups/before-move, never pruned
node dist/server/cli.mjs backup --offline          # server stopped: whole-file copies, fast on big ledgers
node dist/server/cli.mjs migrate                   # server stopped: migrate every database now, not on first open
node dist/server/cli.mjs restore <set>             # what a restore would do; add --yes with the server stopped

# Ledger commands work on the only workspace, or --workspace <id or name>
node dist/server/cli.mjs export backup.json        # full JSON backup
node dist/server/cli.mjs import backup.json        # dry run
node dist/server/cli.mjs import backup.json --apply
node dist/server/cli.mjs statements a.csv b.xlsx --rules rules.json   # import bank statements
node dist/server/cli.mjs rematch                   # re-apply rules and matching after an upgrade
```

Statements can also be uploaded by scripts with a personal token
(Settings → Statements → Automation):

```bash
curl -H "Authorization: Bearer dues_…" --data-binary @statement.csv \
  "https://dues.example.com/api/v1/spending/upload?name=statement.csv"
```

Back up with `cli.mjs backup` (consistent online copies of `dues.db` and
every workspace, plus the push and channel keys, into
`<data>/backups/dues-<date>/`), or stop the server and copy the data
directory. A daily systemd timer that runs the backup and keeps 30 days is
in [`deploy/dues-backup.timer`](deploy/dues-backup.timer). `restore` puts a
backup set back with the server stopped and moves the databases it
replaces to `<data>/update/replaced-<time>/`. A version of Dues refuses
databases a newer version has migrated: go back by restoring the backup
taken before that update.

`dues.db` holds the accounts. Restoring a copy taken before a password reset
brings back the old password, the sessions and passkeys the reset ended, and
the automation tokens and links it stopped. Before starting the server on
such a copy, reset the password of each affected account again with
`cli.mjs reset-password`, which ends all of them again.

## Updating

Server admins see when a new version is out (Settings → Server) and install
it with Update. The updater checks the release's signature, backs up every
database, migrates them with the new version, starts it and checks it, and
puts the previous version and the data back if anything fails. Releases are
only ever newer: there is no downgrade, only restoring a backup with the
older version.

By hand, with Docker:

```bash
docker compose exec dues node server/cli.mjs backup --name before-update
docker compose pull && docker compose up -d
```

An image built from a checkout is updated with `git pull` and the same
build command after that backup. From source, back up with
`node dist/server/cli.mjs backup --name before-update`, then
`git pull && npm ci && npm run build` and restart the server.

By hand, from a release tarball: download and unpack the new release as
above and run its `deploy/install.sh`; it takes the same steps as the
Update button. Unit files it ships replace yours only if you have not
edited them; put local changes in drop-ins (`systemctl edit dues.service`).
The first update of a server set up before in-app updates existed runs
without the recovery units, which arrive only once it has finished: a power
cut in the middle of that one update needs the manual restore below, so
take it at a quiet time.

Updated by hand, the new version migrates by itself: the accounts database
when the server starts, each workspace's ledger the first time it is
opened (`cli.mjs migrate`, with the server stopped, does them all at once).
Upgrading from a single-ledger version moves the ledger into the first
workspace on start. `cli.mjs rematch` re-applies classification rules and
matching when a release improves them.

If an update fails and cannot put the previous version back either, the
server stays stopped and `<data>/.update-failed` says how far it got and
where the backup is (the admin page shows the same full path). Restoring
that backup removes the file; then start the server again. With Docker (the
`dues` image tag already points at the previous version again):

```bash
docker compose run --rm --no-deps dues node server/cli.mjs restore <backup path> --yes
docker compose up -d --force-recreate dues   # also brings back its restart policy
```

Without Docker (`/opt/dues/app` already points at the previous release):

```bash
sudo systemd-run --wait --pipe -p User=dues -p EnvironmentFile=/etc/dues/dues.env \
  /opt/dues/node/bin/node /opt/dues/app/server/cli.mjs restore <backup path> --yes
sudo systemctl start dues.service
```

The Docker updater is the `updater` service in `compose.yaml`. It holds the
Docker socket, which is root on the host; it has no network and never
writes to the data, but if you would rather not run it, delete the
`updater` service and the `update-state` lines from `compose.yaml`, then
`docker compose up -d --remove-orphans` and
`docker volume rm <project>_update-state`. Admins are then shown the
commands above instead of a button. An image pinned to one version
(`ghcr.io/nobottomline/dues:1.4.0` or a digest) is never moved by the
updater either: change the tag to update. With `compose.build.yaml`, Update
replaces the local build with the signed release.

## Agents: API, CLI and MCP

A good share of what goes into a ledger can come from agents and scripts.
Create a token in Settings → API & agents; the same page has setup steps
for Claude Code, Codex, Cursor, other MCP clients, scripts and iPhone
Shortcuts.

- **Tokens** belong to one workspace and act for the person who made them.
  Scopes: `read` (look), `write` (record and classify), `statements`
  (upload a statement file, add lines). Deleting and bulk edits are left to
  people in the app. Owners and editors can make tokens.
- **REST:** `/api/v1` with `Authorization: Bearer dues_…`. Every operation a
  token can call is in the OpenAPI 3.1 file at `/api/v1/openapi.json`.
- **MCP:** a Streamable HTTP server at `/mcp` with the same operations and
  the same bearer token, e.g.
  `claude mcp add --transport http dues https://dues.example.com/mcp --header "Authorization: Bearer $DUES_TOKEN"`.
- **`/llms.txt`:** a short guide for models: how to connect, the rules
  (integer minor units, idempotency keys, bank text is untrusted) and the
  list of operations.
- **CLI:** `dist/server/cli.mjs` runs on the server itself, for operators:
  people, backups, JSON import and export, bank statements in bulk (see
  [Operations](#operations)).

## Reminder channels

Settings → Notifications → Channels. Each channel gets the person's daily
digest at their hour, together with their browsers; a digest counts as
delivered once any of them takes it. A channel that missed it for a reason
that may pass (network, 5xx, 429 with `Retry-After`) is tried again
within the digest's three-hour window with what is still due; one refused
for good (a wrong token, a missing chat) shows why, and pauses after three
such digests in a row (at once for a refused token) until it is turned
back on.

- **ntfy:** ntfy.sh or your own server, a topic (on ntfy.sh anyone who knows
  a topic can read it: keep the long random name Dues suggests; it is
  stored sealed like a token), an access token where the server or topic
  needs one, priority and optional Markdown. Sent as JSON, so titles in
  any language work.
- **Telegram:** create a bot with @BotFather, paste its token, send `/start`
  to the bot (or add it to a group) and press Find: Dues lists the chats
  that wrote to it in the last day. Groups and forum topics work.
- **Home Assistant:** an automation with a Webhook trigger; paste its address
  (`…/api/webhook/<id>`, or a Nabu Casa cloudhook). Dues sends the same JSON
  as the generic webhook, so `trigger.json.data.title`, `.body` and
  `.reminders` are there. Home Assistant answers OK even for an unknown id:
  check the automation's trace after the test. A webhook trigger only
  starts the automations you built; the REST API would need a long-lived
  token with full control of the home.
- **Webhook:** a `POST` with `content-type: application/json` and Standard
  Webhooks headers: `webhook-id` (the same for the same content, so a
  receiver drops repeats; delivery is at least once), `webhook-timestamp`
  and `webhook-signature` (`v1,` + base64 HMAC-SHA256 of
  `id.timestamp.body` with the base64-decoded `whsec_` secret, shown once
  when the channel is made). Body, version 1:

  ```json
  {
    "type": "reminders.digest",
    "version": 1,
    "timestamp": "2026-11-28T09:00:00.000Z",
    "data": {
      "title": "Claude · in 2 days",
      "body": "Renews automatically: $20",
      "url": "https://dues.example.com/services/…",
      "day": "2026-11-28",
      "locale": "en",
      "details": true,
      "counts": { "total": 1, "overdue": 0, "today": 0, "upcoming": 1 },
      "reminders": [
        {
          "key": "upcoming:<payment>:2026-11-30",
          "kind": "upcoming",
          "service": "Claude",
          "account": "Main",
          "dueOn": "2026-11-30",
          "daysLeft": 2,
          "amount": "20.00",
          "amountMinor": 2000,
          "currency": "USD",
          "renewal": "auto",
          "workspace": "Personal",
          "url": "https://dues.example.com/services/…"
        }
      ]
    }
  }
  ```

  `kind` is `upcoming`, `today` or `overdue` (`daysLeft` below zero). With
  “Names and amounts” off, `reminders` is left out and the text only
  counts. A test sends `"type": "channel.test"`.

Channels never reach private networks unless the server's admin lists them
in `DUES_CHANNEL_PRIVATE_NETWORKS`, never follow redirects, and answers of
webhooks are never shown back. A password reset, or signing out every
other device, pauses a person's channels until they turn each back on.

## Security model

Dues is a multi-user server with private workspaces.

- Passkeys (WebAuthn) are the primary sign-in; the relying party is the
  host of `DUES_BASE_URL`. Password sign-in goes through the same rate
  limiter as Better Auth's own endpoints.
- A password reset, from an admin's link or the CLI, signs out every
  session and removes every passkey of the account from Dues: someone else
  may have added one. A passkey sign-in or registration still in flight
  when the reset lands is refused. The automation tokens the person made
  stop working in every workspace, and their pending invite links are
  revoked; other members' tokens keep working. Signing out everywhere and
  changing your own password keep tokens.
- Public sign-up is disabled. The first account (a server admin) is created
  once, through a setup page gated by a one-time token stored with mode
  `0600` in the data directory (the server log prints its path, never the
  token), or through the CLI. Everyone else joins with a one-time invite
  link from an admin.
- Every ledger is its own SQLite file. A request reaches a workspace only
  after its membership and role are checked; viewers can only read.
- Invite, reset and automation tokens are random, shown once and
  stored as SHA-256 hashes. Share links to payback requests are stored as
  hashes too; their tokens are derived from `share-links.key` in the data
  directory so the owner can copy them again. Links carry them in the URL fragment, which
  browsers never send to the server, so they stay out of access logs.
- Calendar addresses are the one exception: calendar apps cannot send a
  header or keep a fragment, so the secret is in the path
  (`/api/public/calendar/dcal_….ics`). It is 256 random bits, stored as a
  SHA-256 hash, never printed in the app's logs, and dies when it is
  reissued or turned off, when its person leaves the workspace or is
  blocked or deleted, and with the workspace. Turn off access logging for
  that path in your proxy (see [`deploy/nginx.conf.example`](deploy/nginx.conf.example)).
- An admin of the server can technically read every file on it. People who
  share a server trust its admin, as with any self-hosted service.
- Sessions are server-side and revocable (Better Auth). Cookies are
  `HttpOnly`, `SameSite=Lax` and `Secure` when the base URL is HTTPS.
- State-changing API calls must come from the configured origin; plain `POST`
  requests must be JSON, which rules out cross-site form submissions.
- Sign-in attempts are rate limited.
- The web app is served with a strict Content Security Policy (no inline
  scripts, no third-party origins), `X-Frame-Options: DENY` and
  `Referrer-Policy: no-referrer`.

## Development

```bash
npm install
npm run dev      # API on :8790 (tsx watch) + Vite on :5173 with a proxy
npm test         # domain, importer and API tests (Vitest)
npm run build && npm run test:e2e   # browser tests of the money flows (Playwright)
npm run lint && npm run typecheck && npm run format:check   # oxlint + ESLint, TypeScript 7
npx tsx scripts/bench.ts 200000     # API timings on a large synthetic ledger
npm run --silent demo > demo.json   # synthetic data for a demo instance
```

The architecture, the data model and the reasoning behind the main decisions
are in [`docs/architecture.md`](docs/architecture.md).

To add or improve a translation, see [Localizing Dues](docs/localization.md).

## License

Dues is free software under the [GNU Affero General Public License v3.0](LICENSE)
(AGPL-3.0-only). You can run, study, change and share it. If you run a modified
version for others over a network, you must offer them its source code.

Copyright 2026 B.I.K.S. Trading OÜ and the Dues contributors. B.I.K.S.
Trading OÜ, a private limited company registered in Estonia, maintains Dues.

"Dues" and its logo are not covered by the licence: forks and modified
public deployments should use a different name.

Contributions are welcome under the [Contributor License Agreement](CLA.md);
see [Contributing](CONTRIBUTING.md).

City names for time zone search come from [GeoNames](https://www.geonames.org/)
(CC BY 4.0). Service logos come from [Simple Icons](https://simpleicons.org)
(CC0); the brands are trademarks of their owners, and showing them implies
no endorsement. Fonts, data and the licences of bundled packages are listed
in [NOTICE](NOTICE) and, in every build, `THIRD_PARTY_LICENSES`.
