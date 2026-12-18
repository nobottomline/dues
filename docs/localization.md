# Localizing Dues

Dues ships English, Russian, German, Spanish, French, Japanese, Brazilian
Portuguese, Turkish, Ukrainian and Simplified Chinese. App screens, reminder
delivery and renewal calendars use the same language registry. A new language
does not change which currencies a workspace can use.

This first group balances coverage with the cost of maintaining translations.
Neither a currency list nor another project's language picker defines a Dues
audience. Add languages when there is someone to check them in context. An RTL
language also needs a separate pass over layout, directional icons, charts,
mixed-script amounts and plain-text delivery. CJK uses system fonts so a
self-hosted instance never needs to fetch a font from a third party.

## Update existing copy

1. Edit the source English message in `src/i18n/en.ts` or
   `shared/delivery-copy.ts`. Update every affected locale if the meaning
   changes, including when the key stays the same. Keep unchanged copy out of
   the diff.
2. Preserve named placeholders like `{amount}` and exact plural selectors
   such as `=1`. Choose forms from
   `Intl.PluralRules(locale).resolvedOptions().pluralCategories`. Use `#` for
   the formatted count inside a plural block. Avoid nested blocks. Place a
   second variable outside the block and reorder the phrase when needed.
3. Read the translation in the app, not just in the file. Check small mobile
   controls, descriptive text, the same message at several counts, and
   reminder wording. Translation drafts still need language review.
4. Run `npx vitest run tests/i18n.test.ts` for app and delivery contracts.
   Run `npm run build` and `npx playwright test tests/e2e/locales.e2e.ts` for
   language switching and layout. With the Playwright WebKit browser installed,
   set `E2E_WEBKIT=1` and pass `--project=webkit` to run the same checks in WebKit.

## Add a language

Add the canonical BCP 47 tag, autonym, Intl locale and text direction to
`shared/locales.ts`. Add the full UI dictionary and a dynamic import to
`src/i18n/catalogs.ts`, then add the reminder and calendar text to
`shared/delivery-locales.ts`. Use the same language tag on the landing page
where its translation is ready.

The saved browser choice wins. Otherwise the app tries the browser's language
list in order, falling back to English. It does not treat Traditional Chinese
as Simplified Chinese. Non-English UI dictionaries load in their own chunks.
The service worker precaches the built app shell, including its chunks, for
offline startup. Reminder delivery uses the saved recipient preference.
Calendar feeds keep their own language, selected when the feed is created.

## Glossary

| Term                     | Meaning in Dues                                                   |
| ------------------------ | ----------------------------------------------------------------- |
| Subscription             | An ongoing service with a renewal schedule.                       |
| Payment                  | An outgoing payment recorded in the subscription ledger.          |
| Charge                   | A debit, usually on a card or bank statement.                     |
| Operation                | A spending entry, which can be a debit, credit or transfer.       |
| Payback or reimbursement | Money another person, client or employer pays back.               |
| Refund                   | Money the merchant returns. Distinct from a payback.              |
| Claim or request         | A request for a payback, not a legal claim or a new charge.       |
| Payer                    | A person or organisation who pays some charges back.              |
| Archive                  | Kept with its history but out of new choices; it can be restored. |
| Workspace                | A separate ledger, optionally shared with other people.           |
| Account                  | A login at a service or a bank account, depending on context.     |
| Plan                     | The service's own subscription tier.                              |
| Update                   | A newer version of Dues installed on the server; never "upgrade". |

Keep Dues, Dues Cloud, third-party brands, ISO currency codes, command and
configuration literals unchanged. Translate the surrounding examples, never
the exact name of a statement line used to demonstrate a match. Use complete
sentences instead of gluing translated fragments together.
