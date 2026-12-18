import { existsSync } from "node:fs"
import { join } from "node:path"
import { UPDATE_FAILED_MARKER } from "../../shared/update"
import type { Log, Updater } from "./run"
import type { StateDir } from "./state"

/**
 * `systemd-recover`: brings an interrupted run to a safe end before the
 * server starts, and answers with the exit code that decides whether it
 * may (0) or not (1).
 *
 * It takes the lock and names itself in holder.json, like any updater
 * that may start dues.service: that start runs this again (dues.service
 * requires it), and the inner run must see the lock held by a live
 * updater and step aside rather than wait on it.
 */
export async function recoverBeforeStart(options: {
  state: StateDir
  updater: Updater
  dataDir: string
  log: Log
  /** How long to wait for a lock held by something that is not the updater. */
  lockWaitMs?: number
}): Promise<number> {
  const { state, updater, log } = options
  const marker = join(options.dataDir, UPDATE_FAILED_MARKER)
  if (existsSync(marker)) {
    console.error(
      `An update could not put the data back (${marker} says how far it got); restore its backup with "cli restore <backup> --yes", which also removes that file, then start Dues`
    )
    return 1
  }
  let unlock = state.lock()
  if (!unlock) {
    // The updater that holds the lock owns the run (and is what is
    // starting the server now).
    if (state.holderAlive()) return 0
    unlock = await state.lockWithin(options.lockWaitMs ?? 60_000)
    if (!unlock) {
      console.error(
        `${state.dir}/lock.db is held by a process that is not the updater; not starting Dues until it is released`
      )
      return 1
    }
  }
  state.writeHolder()
  try {
    const result = await updater.recover()
    if (result) log(`interrupted update ended ${result}`)
    return result === "failed" || result === "running" ? 1 : 0
  } finally {
    state.clearHolder()
    unlock()
  }
}
