import {
  UPDATE_STEPS,
  type UpdateOverview,
  type UpdateRun,
} from "@shared/update"

/**
 * What the Updates screens show, worked out from the server's overview:
 * pure, so the rules are tested without a browser (tests/update-ui.test.ts).
 */

export type Step = (typeof UPDATE_STEPS)[number]
export type StepMark = "waiting" | "active" | "done" | "failed"

/** The commands for an install the updater does not manage. */
/**
 * Updating a Docker install by hand, run where compose.yaml is: a backup
 * first, as the updater would take (README.md, "Updating").
 */
export const MANUAL_DOCKER_UPDATE =
  "docker compose exec dues node server/cli.mjs backup --name before-update && docker compose pull && docker compose up -d"

const REPOSITORY = "https://github.com/nobottomline/dues"
/** How to update an install made some other way. */
export const UPDATING_GUIDE = `${REPOSITORY}#updating`
export const releaseUrl = (version: string) =>
  `${REPOSITORY}/releases/tag/v${version}`

/** Versions are shown the way releases are tagged. */
export const shown = (version: string) => `v${version}`

/** The updater has not answered a request after this long: say so. */
export const STALLED_MS = 60_000
/** The server has been away this long: longer than an update should take. */
export const SLOW_MS = 3 * 60_000

const isStep = (step: string): step is Step =>
  (UPDATE_STEPS as readonly string[]).includes(step)

/**
 * Each step's mark, in UPDATE_STEPS order. A run that is rolling back (or
 * ended rolled back) reports "rollback" as its step; `lastStep`, the last
 * real step this page saw, then says which one failed.
 */
export function stepMarks(
  run: UpdateRun | null,
  lastStep: Step | null = null
): StepMark[] {
  if (!run) return UPDATE_STEPS.map(() => "waiting")
  if (run.state === "done") return UPDATE_STEPS.map(() => "done")
  // Refused before the first step: nothing ran, nothing failed.
  if (run.state === "refused") return UPDATE_STEPS.map(() => "waiting")
  const step = isStep(run.step) ? run.step : lastStep
  const at = step ? UPDATE_STEPS.indexOf(step) : -1
  const stopped = run.state !== "running" || run.step === "rollback"
  return UPDATE_STEPS.map((_, i) =>
    i < at ? "done" : i === at ? (stopped ? "failed" : "active") : "waiting"
  )
}

export type Phase =
  /** Asked; the updater has not taken it up yet (or never will). */
  | { kind: "waiting"; stalled: boolean }
  | { kind: "running"; run: UpdateRun }
  /** The server does not answer: stopped for the update, or starting. */
  | { kind: "away"; slow: boolean }
  | { kind: "done"; run: UpdateRun }
  | { kind: "refused"; run: UpdateRun }
  | { kind: "rolled_back"; run: UpdateRun }
  | { kind: "failed"; run: UpdateRun }

export function phaseOf({
  overview,
  id,
  since,
  awaySince,
  now,
}: {
  /** The last overview read, if any. */
  overview: UpdateOverview | null
  /** The request watched. */
  id: string
  /** When this page started watching. */
  since: number
  /** When the server stopped answering; null while it answers. */
  awaySince: number | null
  now: number
}): Phase {
  if (awaySince !== null)
    return { kind: "away", slow: now - awaySince > SLOW_MS }
  const run = overview?.run?.id === id ? overview.run : null
  if (run) {
    if (run.state === "running") return { kind: "running", run }
    return { kind: run.state, run }
  }
  // Answered, though status.json has since gone back to an earlier run.
  const answer = overview?.answer?.id === id ? overview.answer : null
  if (answer && overview)
    return {
      kind: answer.state,
      run: {
        protocol: 1,
        id,
        from: overview.current.version,
        to: answer.to,
        state: answer.state,
        step: "download",
        error: answer.error,
        backup: null,
        replaced: null,
        startedAt: answer.at,
        updatedAt: answer.at,
      },
    }
  // Asked and not answered yet; or the request expired unanswered.
  const asked = overview === null || overview.requested?.id === id
  return {
    kind: "waiting",
    stalled: !asked || now - since > STALLED_MS,
  }
}

/** The update in progress on the server, whoever started it. */
export function underway(
  overview: UpdateOverview | undefined
): { id: string; to: string } | null {
  if (!overview) return null
  if (overview.run?.state === "running")
    return { id: overview.run.id, to: overview.run.to }
  return overview.requested
    ? { id: overview.requested.id, to: overview.requested.to }
    : null
}

/**
 * The last run, when it went wrong while trying to install the version
 * still on offer, or installed it with something left to tidy up (a note
 * on a done run): worth a word until the next attempt.
 */
export function lastProblem(
  overview: UpdateOverview | undefined
): UpdateRun | null {
  const run = overview?.run
  if (!run || underway(overview)) return null
  if (run.state === "done" && run.error && overview?.current.version === run.to)
    return run
  if (
    run.state !== "refused" &&
    run.state !== "rolled_back" &&
    run.state !== "failed"
  )
    return null
  return overview?.available?.version === run.to ? run : null
}

/** How the release on offer can be installed here. */
export function installRoute(
  overview: UpdateOverview
): "button" | "blocked" | "docker" | "systemd" | "other" | null {
  const available = overview.available
  if (!available) return null
  if (available.blocked) return "blocked"
  if (overview.updater?.alive) return "button"
  return overview.updater?.kind ?? overview.install
}
