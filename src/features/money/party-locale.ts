import type { Locale } from "@shared/locales"

/** Picks still on their way to the server, by payer. */
const pending = new Map<string, { locale: Locale; done: Promise<void> }>()

/**
 * Saves a payer's document language. Saves for one payer go out one after
 * another, and a pick is compared with the last one still on its way, not
 * with the payer as last loaded: a quick en → de → en ends on en, also when
 * the dialog of another request of the same payer makes the next pick.
 * Each pick is saved with the `save` it came with, so whatever that binds
 * (the payer's workspace) is the one of the moment it was made.
 */
export function savePartyLocale(
  partyId: string,
  saved: Locale | null,
  next: Locale,
  save: (locale: Locale) => Promise<unknown>
) {
  const last = pending.get(partyId)
  if (next === (last ? last.locale : saved)) return
  const done: Promise<void> = (last?.done ?? Promise.resolve())
    .then(() => save(next))
    .then(
      () => undefined,
      () => undefined
    )
    // Settled: the payer as loaded again is what to compare with.
    .finally(() => {
      if (pending.get(partyId)?.done === done) pending.delete(partyId)
    })
  pending.set(partyId, { locale: next, done })
}
