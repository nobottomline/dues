import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from "node:fs"
import { dirname } from "node:path"
import { z } from "zod"
import {
  compareVersions,
  parseVersion,
  UPDATE_PROTOCOL,
  type Release,
  type UpdateRequest,
} from "../../shared/update"
import { RELEASE_KEYS, ReleaseError, verifyRelease } from "../update/release"

/** A request the updater will not act on; the message is for the admin. */
export class Refusal extends Error {}

/** The request file is small: a signed release is under 360 KB. */
export const REQUEST_MAX_BYTES = 512 * 1024

/**
 * An admin's request is acted on within this long, or never: the app lets
 * a new request replace one left unanswered this long, and an updater that
 * comes up a day later must not run what nobody is waiting for.
 */
export const REQUEST_TTL_MS = 10 * 60 * 1000
/** Clock skew tolerated for a request dated in the future. */
const REQUEST_SKEW_MS = 60 * 1000

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/

const version = z.string().refine((v) => parseVersion(v) !== null)

const requestSchema = z.strictObject({
  protocol: z.number().int(),
  id: z.string().regex(REQUEST_ID),
  from: version,
  to: version,
  requestedAt: z.iso.datetime({ offset: true }),
  requestedBy: z.string().max(200),
  release: z.unknown(),
})

/**
 * Whatever can be read off a request that is not valid, so the refusal can
 * still be reported against its id. Null when not even the id is usable.
 */
export function requestIdentity(bytes: Buffer): {
  id: string
  from: string
  to: string
  requestedAt: number
} | null {
  let json: unknown
  try {
    json = JSON.parse(bytes.toString("utf8"))
  } catch {
    return null
  }
  if (!json || typeof json !== "object") return null
  const { id, from, to, requestedAt } = json as Record<string, unknown>
  if (typeof id !== "string" || !REQUEST_ID.test(id)) return null
  const text = (v: unknown) =>
    typeof v === "string" && parseVersion(v) ? v : ""
  return {
    id,
    from: text(from),
    to: text(to),
    requestedAt:
      typeof requestedAt === "string" ? Date.parse(requestedAt) : Number.NaN,
  }
}

/** Whether a request is fresh enough to act on (see REQUEST_TTL_MS). */
export function isFresh(requestedAt: number, now: number): boolean {
  return (
    Number.isFinite(requestedAt) &&
    now - requestedAt <= REQUEST_TTL_MS &&
    requestedAt - now <= REQUEST_SKEW_MS
  )
}

/**
 * The request file's bytes, or null when there is none or it is not a
 * plain file of a sane size. The directory belongs to the service user and
 * the systemd updater is root, so neither the file nor its directory may
 * be a link, and a FIFO must not block the read.
 */
export function readRequestFile(
  path: string,
  /**
   * The owner the file must have (systemd: the service user). A hard link
   * (more than one name) is refused too: it could be a file of someone
   * else's that the directory's owner linked in.
   */
  options: { uid?: number } = {}
): Buffer | null {
  try {
    if (!lstatSync(dirname(path)).isDirectory()) return null
  } catch {
    return null
  }
  let fd: number
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    )
  } catch {
    return null
  }
  try {
    const info = fstatSync(fd)
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      (options.uid !== undefined && info.uid !== options.uid) ||
      info.size > REQUEST_MAX_BYTES
    )
      return null
    const bytes = Buffer.alloc(info.size)
    let read = 0
    while (read < info.size) {
      const n = readSync(fd, bytes, read, info.size - read, read)
      if (n === 0) break
      read += n
    }
    return bytes.subarray(0, read)
  } finally {
    closeSync(fd)
  }
}

/**
 * Reads `request.json` strictly: exact shape, the protocol this updater
 * speaks, and a release whose signature checks out against the updater's
 * own keys (never anything the app passes along).
 */
export function parseRequest(
  bytes: Buffer,
  keys: Record<string, string> = RELEASE_KEYS
): { request: UpdateRequest; release: Release } {
  if (bytes.length > REQUEST_MAX_BYTES)
    throw new Refusal("The update request is too large")
  let json: unknown
  try {
    json = JSON.parse(bytes.toString("utf8"))
  } catch {
    throw new Refusal("The update request is not valid JSON")
  }
  if (
    json &&
    typeof json === "object" &&
    "protocol" in json &&
    json.protocol !== UPDATE_PROTOCOL
  )
    throw new Refusal(
      `The update request uses protocol ${String(json.protocol)}; this updater speaks ${UPDATE_PROTOCOL}. Update by hand once.`
    )
  const parsed = requestSchema.safeParse(json)
  if (!parsed.success) throw new Refusal("The update request is malformed")
  let release: Release
  try {
    release = verifyRelease(parsed.data.release, keys)
  } catch (error) {
    if (error instanceof ReleaseError) throw new Refusal(error.message)
    throw error
  }
  const request = parsed.data as UpdateRequest
  if (release.version !== request.to)
    throw new Refusal(
      `The request asks for ${request.to} but the release is ${release.version}`
    )
  return { request, release }
}

/**
 * The checks against the install itself: the version really running (as
 * the updater found it, not as the request claims) and the release's
 * upgrade path. `nodeMajor` only where the updater
 * provides Node (systemd).
 */
export function checkUpgrade(
  request: UpdateRequest,
  release: Release,
  running: string,
  options: { nodeMajor?: number } = {}
) {
  if (request.from !== running)
    throw new Refusal(
      `The request was made on ${request.from}, but ${running} is running`
    )
  if (compareVersions(release.version, running) <= 0)
    throw new Refusal(
      `${release.version} is not newer than the running ${running}`
    )
  if (
    release.minUpgradeFrom &&
    compareVersions(running, release.minUpgradeFrom) < 0
  )
    throw new Refusal(
      `${release.version} needs ${release.minUpgradeFrom} or later first; ${running} is running`
    )
  if (options.nodeMajor !== undefined && options.nodeMajor < release.minNode)
    throw new Refusal(
      `${release.version} needs Node.js ${release.minNode}; this server has ${options.nodeMajor}. Run deploy/install.sh from the new release.`
    )
}
