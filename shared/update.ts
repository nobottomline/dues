/**
 * Self-update: the release description every install reads, and the state
 * the updater reports back. Shared by the server, the updater and the web
 * client; signature checks live in server/update/release.ts (node:crypto).
 * docs/architecture.md, "Updates", explains the moving parts.
 */

/** Bumped only when an older updater could misread a newer request. */
export const UPDATE_PROTOCOL = 1

/**
 * `<data>/.update-failed`: left by an update whose rollback did not finish
 * while the data may be half-migrated. Nothing opens the data directory
 * while it exists.
 */
export const UPDATE_FAILED_MARKER = ".update-failed"

export const RELEASE_TARGETS = ["linux-x64", "linux-arm64"] as const
export type ReleaseTarget = (typeof RELEASE_TARGETS)[number]

export type ReleaseArtifact = {
  url: string
  /** Lowercase hex SHA-256 of the file. */
  sha256: string
  size: number
}

/** One stable release, as signed by the release workflow. */
export type Release = {
  schema: 1
  /** `MAJOR.MINOR.PATCH`, no pre-release part: there is one channel. */
  version: string
  publishedAt: string
  /** Fixes a security problem: the notice is louder, never automatic. */
  security: boolean
  /**
   * The oldest version that may update straight to this one; older installs
   * step through `minUpgradeFrom` first. Null: any version.
   */
  minUpgradeFrom: string | null
  /** Major Node.js version the bare (systemd) install needs. */
  minNode: number
  /** Release notes, Markdown as written on the GitHub release. */
  notes: string
  notesUrl: string
  /** The multi-arch image index, pinned by digest. */
  image: { name: string; digest: string }
  tarballs: Partial<Record<ReleaseTarget, ReleaseArtifact>>
}

/**
 * What the release workflow publishes as `dues-release.json`: the exact
 * bytes that were signed (base64) and one or more Ed25519 signatures over
 * `RELEASE_SIGNING_CONTEXT + bytes`.
 */
export type SignedRelease = {
  payload: string
  signatures: { keyId: string; sig: string }[]
}

export const RELEASE_SIGNING_CONTEXT = "dues-release-v1\n"

/** The asset name on every GitHub release. */
export const RELEASE_ASSET = "dues-release.json"

const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/

/** `[major, minor, patch]`, or null for anything that is not plain semver. */
export function parseVersion(value: string): [number, number, number] | null {
  const m = VERSION.exec(value)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Negative, zero or positive as `a` is older, equal or newer than `b`. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) throw new Error(`Not a release version: ${x ? b : a}`)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** The updater's steps, in the order it takes them. */
export const UPDATE_STEPS = [
  "download",
  "stop",
  "backup",
  "migrate",
  "start",
  "health",
] as const
export type UpdateStep = (typeof UPDATE_STEPS)[number] | "rollback"

/**
 * - `running`: the updater is at work (or waiting to retry a rollback that
 *   Docker or systemd kept from finishing; it resumes when it restarts).
 * - `done`: the new version passed its health check.
 * - `refused`: the updater would not start (signature, version, upgrade
 *   path, Node, disk space, an install it cannot update): nothing was
 *   touched, the running version and its data are as they were. `error`
 *   says why; updating by hand is the way forward.
 * - `rolled_back`: a step failed after the update began, and the previous
 *   version and the data from the backup are back and running.
 * - `failed`: the rollback itself did not finish. The server needs a
 *   person: `error` says what happened, `backup` holds the data from
 *   before the update. When the data may be half-migrated, the updater
 *   also leaves `<data>/.update-failed` and the server refuses to start
 *   until a person has restored the backup and removed that file.
 */
export type UpdateState =
  "running" | "done" | "refused" | "rolled_back" | "failed"

/** `status.json`, written by the updater only. */
export type UpdateRun = {
  protocol: number
  id: string
  from: string
  to: string
  state: UpdateState
  step: UpdateStep
  /** Plain English for the server log and the admin; never a stack. */
  error: string | null
  /** The pre-update backup directory, once it exists. */
  backup: string | null
  /**
   * After a rollback: where the restore set aside the databases it
   * replaced. They hold anything the new version wrote before it failed.
   */
  replaced: string | null
  startedAt: string
  updatedAt: string
}

/**
 * `answered.json`: the last requests the updater gave a final answer (any
 * state but `running`), newest last. A request listed here is no longer
 * pending, even when status.json has since gone back to an earlier run
 * (a refusal while that run was still tidying up or rolling back).
 */
export type UpdateAnswer = {
  id: string
  state: Exclude<UpdateState, "running">
  error: string | null
  at: string
}

/** `updater.json`: who will act on a request, and that it is alive. */
export type UpdaterInfo = {
  protocol: number
  kind: "docker" | "systemd"
  /** The Dues version the updater itself runs. */
  version: string
  /** Docker: refreshed every minute. Systemd: when it was installed or last ran. */
  seenAt: string
}

/** `<data>/update/request.json`, written by the app for the updater. */
export type UpdateRequest = {
  protocol: number
  id: string
  /** The version the app was running when the admin asked. */
  from: string
  to: string
  requestedAt: string
  /** Account id of the server admin who asked (for the log). */
  requestedBy: string
  /** The signed release, re-verified by the updater with its own keys. */
  release: SignedRelease
}

/** How this server was installed, for the commands an admin would run. */
export type InstallKind = "docker" | "systemd" | "other"

/** `GET /api/v1/admin/update`: everything the Updates screen shows. */
export type UpdateOverview = {
  current: { version: string; build: string; commit: string | null }
  install: InstallKind
  check: {
    /** False when DUES_UPDATE_CHECK=0. */
    enabled: boolean
    checkedAt: string | null
    /** Why the last check found nothing usable. */
    error: "unreachable" | "invalid" | null
  }
  /** A release newer than this one, when the last good check found one. */
  available: {
    version: string
    publishedAt: string
    security: boolean
    /** A new major version: the screen asks for a second look. */
    major: boolean
    notes: string
    notesUrl: string
    /**
     * Why the button cannot install it: `upgrade-path` (this version is
     * older than `minUpgradeFrom`), `node` (the installed Node is older
     * than `minNode`).
     */
    blocked: "upgrade-path" | "node" | null
    minUpgradeFrom: string | null
    minNode: number
  } | null
  /** Null when no updater is installed: the admin updates by hand. */
  updater: { kind: UpdaterInfo["kind"]; version: string; alive: boolean } | null
  /** The admin asked and the updater has not reported on it yet. */
  requested: { id: string; to: string; requestedAt: string } | null
  /** The updater's latest run: in progress, or how the last one ended. */
  run: UpdateRun | null
  /**
   * The updater's word on the latest request when status.json has since
   * gone back to an earlier run (a request refused while that run was
   * still tidying up or rolling back). Null otherwise.
   */
  answer: (UpdateAnswer & { to: string }) | null
}
