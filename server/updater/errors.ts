/**
 * How a failure ends an update. A data step the CLI refused (a non-zero
 * exit) is final: running it again gives the same answer. Docker or
 * systemd not answering is not: a rollback waits and tries again, and
 * keeps its journal so a restarted updater finishes it.
 */

/** `cli backup|migrate|restore` exited non-zero; the message is its own. */
export class StepRefused extends Error {}

/** Docker's socket or systemd did not answer as it should right now. */
export class Unavailable extends Error {}

// ENOENT is not among them: a missing release or settings file stays
// missing. A missing Docker socket arrives as Unavailable (docker-api.ts).
const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "EAGAIN",
])

/** Whether waiting and trying again could get past this failure. */
export function isTransient(error: unknown): boolean {
  if (error instanceof StepRefused) return false
  if (error instanceof Unavailable) return true
  const e = error as { code?: unknown; status?: unknown; name?: unknown }
  if (typeof e?.status === "number" && e.status >= 500) return true
  if (typeof e?.code === "string" && NETWORK_CODES.has(e.code)) return true
  return e?.name === "TimeoutError"
}
