import { lstatSync, readdirSync, statfsSync, statSync } from "node:fs"
import { join } from "node:path"
import { UPDATE_FAILED_MARKER } from "../../shared/update"
import { Refusal } from "./request"

const MiB = 1024 * 1024

/**
 * Bytes of every database in a data directory, WAL files included. The
 * directory belongs to the service user and the systemd updater is root:
 * links and anything but plain files are not followed or counted.
 */
export function databaseBytes(dataDir: string): number {
  let total = 0
  const add = (dir: string) => {
    let names: string[]
    try {
      if (!lstatSync(dir).isDirectory()) return
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names)
      if (/\.db(-wal)?$/.test(name)) {
        try {
          const info = lstatSync(join(dir, name))
          if (info.isFile()) total += info.size
        } catch {
          // Gone meanwhile.
        }
      }
  }
  add(dataDir)
  add(join(dataDir, "workspaces"))
  return total
}

function size(bytes: number) {
  return bytes >= 1024 * MiB
    ? `${(bytes / (1024 * MiB)).toFixed(1)} GB`
    : `${Math.ceil(bytes / MiB)} MB`
}

/**
 * Refuses an update the disk cannot carry through, before anything stops:
 * the data directory needs room for the backup, the migration's WAL growth
 * and a restore (2.5 times the databases, plus 256 MB), and each further
 * directory its own amount. Directories on one filesystem add up.
 */
export function checkDiskSpace(
  dataDir: string,
  others: { path: string; bytes: number; what: string }[] = []
) {
  const wanted = [
    {
      path: dataDir,
      bytes: Math.ceil(databaseBytes(dataDir) * 2.5) + 256 * MiB,
      what: "the backup and migration",
    },
    ...others,
  ]
  const byDevice = new Map<
    number,
    { path: string; bytes: number; what: string[] }
  >()
  for (const w of wanted) {
    const dev = statSync(w.path).dev
    const entry = byDevice.get(dev) ?? { path: w.path, bytes: 0, what: [] }
    entry.bytes += w.bytes
    entry.what.push(w.what)
    byDevice.set(dev, entry)
  }
  for (const { path, bytes, what } of byDevice.values()) {
    const fs = statfsSync(path)
    const free = Number(fs.bavail) * Number(fs.bsize)
    if (free < bytes)
      throw new Refusal(
        `Not enough disk space for ${what.join(" and ")}: ${size(free)} free on ${path}, ${size(bytes)} needed`
      )
  }
}

/**
 * Runs `fn` up to `attempts` times, waiting longer after each failure, for
 * downloads and pulls that a flaky network or registry can break.
 */
export async function withRetries<T>(
  fn: () => Promise<T>,
  options: {
    attempts?: number
    sleep: (ms: number) => Promise<void>
    log: (message: string) => void
    what: string
  }
): Promise<T> {
  const attempts = options.attempts ?? 3
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= attempts) throw error
      options.log(
        `${options.what} failed (${(error as Error).message}); trying again`
      )
      await options.sleep(attempt * 3000)
    }
  }
}

/** What `cli restore` leaves while it works, and after it was cut short. */
export const RESTORE_MARKER = ".restoring"

function present(path: string) {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * Refuses to touch a data directory a restore was cut short in, or one an
 * earlier update left half-migrated: only a person should decide what
 * next.
 */
export function checkDataSettled(dataDir: string) {
  if (present(join(dataDir, RESTORE_MARKER)))
    throw new Refusal(
      `An interrupted restore left ${join(dataDir, RESTORE_MARKER)}: the data is incomplete. Finish the restore by hand (cli restore <backup> --yes) before updating`
    )
  if (present(join(dataDir, UPDATE_FAILED_MARKER)))
    throw new Refusal(
      `An earlier update could not put the data back (${join(dataDir, UPDATE_FAILED_MARKER)} says how far it got). Restore its backup with "cli restore <backup> --yes", which also removes that file`
    )
}

/** The CLI's refusal while a server or another command has the data open. */
const IN_USE = "is using this data directory"

/**
 * Runs a data step again while the CLI says the directory is still in use:
 * a stopped server can take a few seconds to let go of it. Other failures,
 * and the last refusal, are thrown.
 */
export async function whileInUse<T>(
  fn: () => Promise<T>,
  options: { sleep: (ms: number) => Promise<void>; log: (m: string) => void }
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= 6 || !(error as Error).message.includes(IN_USE))
        throw error
      options.log("the data directory is still in use; waiting")
      await options.sleep(2_500)
    }
  }
}
