import { describe, expect, it } from "vitest"
import {
  installRoute,
  lastProblem,
  phaseOf,
  SLOW_MS,
  STALLED_MS,
  stepMarks,
  underway,
} from "../src/features/update/update-state"
import type { UpdateOverview, UpdateRun } from "../shared/update"

// What the Updates block and the progress dialog show for each state the
// server reports (src/features/update/update-state.ts).

const run = (patch: Partial<UpdateRun> = {}): UpdateRun => ({
  protocol: 1,
  id: "run-1",
  from: "1.2.0",
  to: "1.3.0",
  state: "running",
  step: "backup",
  error: null,
  backup: null,
  replaced: null,
  startedAt: "2026-12-18T12:00:00Z",
  updatedAt: "2026-12-18T12:00:10Z",
  ...patch,
})

const overview = (patch: Partial<UpdateOverview> = {}): UpdateOverview => ({
  current: { version: "1.2.0", build: "b1", commit: "1234567" },
  install: "docker",
  check: { enabled: true, checkedAt: "2026-12-18T09:00:00Z", error: null },
  available: {
    version: "1.3.0",
    publishedAt: "2026-12-17T10:00:00Z",
    security: false,
    major: false,
    notes: "- Faster imports",
    notesUrl: "https://example.com/notes",
    blocked: null,
    minUpgradeFrom: null,
    minNode: 24,
  },
  updater: { kind: "docker", version: "1.2.0", alive: true },
  requested: null,
  run: null,
  answer: null,
  ...patch,
})

describe("step marks", () => {
  it("marks the steps before the current one done", () => {
    expect(stepMarks(run({ step: "migrate" }))).toEqual([
      "done",
      "done",
      "done",
      "active",
      "waiting",
      "waiting",
    ])
  })

  it("marks the step a run ended on as failed", () => {
    expect(stepMarks(run({ state: "rolled_back", step: "health" }))).toEqual([
      "done",
      "done",
      "done",
      "done",
      "done",
      "failed",
    ])
  })

  it("names the failed step from the last one seen while rolling back", () => {
    expect(stepMarks(run({ step: "rollback" }), "migrate")).toEqual([
      "done",
      "done",
      "done",
      "failed",
      "waiting",
      "waiting",
    ])
  })

  it("marks everything done when it is", () => {
    expect(stepMarks(run({ state: "done", step: "health" }))).toEqual(
      Array(6).fill("done")
    )
    expect(stepMarks(null)).toEqual(Array(6).fill("waiting"))
  })
})

describe("the phase of a watched update", () => {
  const at = Date.parse("2026-12-18T12:00:00Z")
  const base = { id: "run-1", since: at, awaySince: null, now: at }

  it("waits for the updater, then says it has not picked the request up", () => {
    const asked = overview({
      requested: {
        id: "run-1",
        to: "1.3.0",
        requestedAt: "2026-12-18T12:00:00Z",
      },
    })
    expect(phaseOf({ ...base, overview: asked })).toEqual({
      kind: "waiting",
      stalled: false,
    })
    expect(
      phaseOf({ ...base, overview: asked, now: at + STALLED_MS + 1 })
    ).toEqual({ kind: "waiting", stalled: true })
    // The request expired without an answer.
    expect(phaseOf({ ...base, overview: overview() })).toEqual({
      kind: "waiting",
      stalled: true,
    })
  })

  it("follows the run with the request's id only", () => {
    expect(phaseOf({ ...base, overview: overview({ run: run() }) }).kind).toBe(
      "running"
    )
    expect(
      phaseOf({
        ...base,
        overview: overview({
          run: run({ id: "an-earlier-run", state: "done" }),
        }),
      }).kind
    ).toBe("waiting")
    for (const state of ["done", "rolled_back", "failed"] as const)
      expect(
        phaseOf({ ...base, overview: overview({ run: run({ state }) }) }).kind
      ).toBe(state)
  })

  it("is away while the server does not answer, and slow after a while", () => {
    const away = { ...base, overview: overview({ run: run() }), awaySince: at }
    expect(phaseOf(away)).toEqual({ kind: "away", slow: false })
    expect(phaseOf({ ...away, now: at + SLOW_MS + 1 })).toEqual({
      kind: "away",
      slow: true,
    })
  })
})

describe("the Updates block", () => {
  it("offers the button only with a live updater and nothing in the way", () => {
    expect(installRoute(overview())).toBe("button")
    expect(
      installRoute(
        overview({
          updater: { kind: "docker", version: "1.2.0", alive: false },
        })
      )
    ).toBe("docker")
    expect(installRoute(overview({ updater: null, install: "systemd" }))).toBe(
      "systemd"
    )
    expect(installRoute(overview({ updater: null, install: "other" }))).toBe(
      "other"
    )
    const blocked = overview()
    blocked.available!.blocked = "node"
    expect(installRoute(blocked)).toBe("blocked")
    expect(installRoute(overview({ available: null }))).toBeNull()
  })

  it("knows an update in progress, whoever started it", () => {
    expect(underway(overview({ run: run() }))).toEqual({
      id: "run-1",
      to: "1.3.0",
    })
    expect(
      underway(
        overview({
          requested: {
            id: "r2",
            to: "1.3.0",
            requestedAt: "2026-12-18T12:00:00Z",
          },
        })
      )
    ).toEqual({ id: "r2", to: "1.3.0" })
    expect(underway(overview({ run: run({ state: "done" }) }))).toBeNull()
  })

  it("mentions a failed attempt only while its version is still on offer", () => {
    const failed = run({ state: "rolled_back", step: "health" })
    expect(lastProblem(overview({ run: failed }))).toBe(failed)
    expect(
      lastProblem(overview({ run: run({ ...failed, to: "1.2.9" }) }))
    ).toBeNull()
    expect(lastProblem(overview({ run: run({ state: "done" }) }))).toBeNull()
  })

  it("keeps a note on an installed version until the next update", () => {
    const noted = run({
      state: "done",
      step: "health",
      error: "Updated to 1.3.0, but tidying up after it failed",
    })
    const installed = overview({
      current: { version: "1.3.0", build: "b", commit: null },
      run: noted,
    })
    expect(lastProblem(installed)).toBe(noted)
    expect(
      lastProblem({ ...installed, run: { ...noted, error: null } })
    ).toBeNull()
  })
})

describe("an answer the updater gave while an earlier run held it", () => {
  it("ends the watch with that answer, not as stalled", () => {
    const phase = phaseOf({
      overview: overview({
        run: run({ id: "old", state: "running", step: "rollback" }),
        answer: {
          id: "new",
          to: "1.3.0",
          state: "refused",
          error: "The previous update is still being rolled back",
          at: "2026-12-18T12:00:00Z",
        },
      }),
      id: "new",
      since: 0,
      awaySince: null,
      now: 120_000,
    })
    expect(phase.kind).toBe("refused")
    expect(phase.kind === "refused" && phase.run.error).toMatch(/rolled back/)
  })
})
