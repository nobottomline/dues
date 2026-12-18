/**
 * Upload budgets, shared so the browser can refuse a file before reading
 * it. The server enforces the same numbers (and body limits per route).
 */
export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024

/**
 * The longest bank texts a statement line keeps, in characters. Importers
 * cut what a file holds to these, so rules, matching and storage never see
 * a huge string, and a backup's longer ones (stored before the cut) are cut
 * the same way as it is restored.
 */
export const STATEMENT_TEXT_MAX = {
  description: 500,
  counterparty: 500,
  bankCategory: 120,
  bankRef: 120,
  mcc: 8,
  /** Each cell of the bank's own row, kept as evidence. */
  raw: 2_000,
} as const

/** At most `max` UTF-16 code units, never half of a surrogate pair. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}
