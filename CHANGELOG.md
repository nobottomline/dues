# Changelog

Notable changes to Dues. Versions follow [semantic versioning](https://semver.org).

## 0.1.0 (unreleased)

The first public release.

- **Subscriptions:** a payment ledger with several accounts per service,
  plan history, grace periods, refunds, top-ups and duplicate linking.
- **Everyday spending:** bank statement import (T-Bank, Alfa-Bank, Sber and
  generic CSV), purposes instead of bare categories, transfer and
  subscription matching, rules, budgets and a month in review.
- **Paybacks:** what parents, an employer or a partner owe, requests shared
  as text or PDF, and payments received ticked against them.
- **People and workspaces:** private ledgers per person, shared workspaces
  with owner, editor and viewer roles, invites without a mail server,
  passkeys first.
- **Reminders:** Web Push, ntfy, Telegram, Home Assistant, signed webhooks
  and a renewal calendar feed.
- **Agents:** scoped tokens, a REST API with OpenAPI, an MCP server at
  `/mcp` that apps can also connect to with OAuth, and `/llms.txt`; an
  operator CLI for backups, imports and people.
- **Self-hosting:** one Node process and SQLite, a Docker image for amd64
  and arm64, release tarballs with a systemd installer, signed updates an
  admin installs from Settings (backed up, migrated and rolled back on
  failure), historical exchange rates, ten interface languages, custom
  themes, and an installable PWA.

Upgrading from a pre-release build: a regex rule whose pattern could stall
the server on a long statement line no longer runs. Each one stays as it
was stored and is listed under Settings → Statements to be replaced, and
the server logs at start how many each workspace has.
