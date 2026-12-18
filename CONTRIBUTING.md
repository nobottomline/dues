# Contributing to Dues

Thank you for helping. Dues is a small project with a high bar for
correctness: it handles people's money records.

## Before you start

- For anything larger than a small fix, open an issue first so we can agree
  on the approach.
- Never include real financial data in issues, tests or screenshots. Use
  `npm run demo` for synthetic data.

## Development

```bash
npm install
npm run dev
npm test && npm run build && npm run test:e2e
npm run lint && npm run typecheck && npm run format:check
```

A change is ready when all of these pass and it has tests for new
behaviour. Dues ships in ten languages: a new or changed string goes into
`src/i18n/en.ts` and every other catalog in `src/i18n/`, and reminder or
calendar text into `shared/delivery-copy.ts` and
`shared/delivery-locales.ts`. `tests/i18n.test.ts` fails when a key is
missing. If you cannot translate a string well, say so in the pull request;
see [Localizing Dues](docs/localization.md).

## Commits

Conventional Commits (`feat:`, `fix:`, `perf:`, `docs:`...), in English,
one coherent change per commit.

Commit with an email that is on your GitHub account, so each commit can be
matched to the person who signed the agreement below.

## Contributor License Agreement

Before your first pull request is merged, you sign the
[Contributor License Agreement](CLA.md) once. A bot asks in the pull request,
and you sign by posting one comment. You keep the copyright on your work.

Why there is one: Dues is AGPL-3.0-only, and it will also have apps for iOS
and Android and a hosted service, Dues Cloud. The maintainer, B.I.K.S.
Trading OÜ, releases those on its own terms, which may differ from the AGPL. App Store terms, for
example, add restrictions on use and redistribution that conflict with the
AGPL, so AGPL code from several copyright holders cannot be shipped there
without everyone's permission. The agreement gives that permission for
contributed code. Everything published in this repository stays available
to everyone under the AGPL.
