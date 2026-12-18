import type { UpdateState } from "../../shared/update"

/**
 * One pass of the Docker sidecar's loop, kept apart so its timing can be
 * tested. A run left waiting (a rollback or tidy-up Docker kept from
 * finishing) is tried again a minute after the last attempt ended, never
 * back to back however long an attempt took; the request file is read on
 * every pass, so a request meanwhile is answered rather than left.
 */
export function sidecarLoop(options: {
  updater: {
    pending(): boolean
    recover(): Promise<UpdateState | null>
    handle(bytes: Buffer): Promise<UpdateState | null>
  }
  readRequest: () => Buffer | null
  /** Runs the work, deals with what escapes it, and returns its state. */
  guarded: (
    work: () => Promise<UpdateState | null>
  ) => Promise<UpdateState | null | undefined>
  now?: () => number
  everyMs?: number
}): () => Promise<void> {
  const now = options.now ?? Date.now
  const every = options.everyMs ?? 60_000
  let last = now()
  return async () => {
    const { updater } = options
    if (updater.pending() && now() - last >= every) {
      await options.guarded(() => updater.recover())
      last = now()
    }
    // Requests do not move the retry: a stream of them must not put it
    // off. A refusal the next retry writes over stays in answered.json.
    const bytes = options.readRequest()
    if (bytes) await options.guarded(() => updater.handle(bytes))
  }
}
