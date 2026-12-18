import { randomUUID } from "node:crypto"
import {
  compareVersions,
  UPDATE_PROTOCOL,
  UPDATE_STEPS,
  type Release,
  type UpdateRun,
  type UpdateState,
  type UpdateStep,
  UPDATE_FAILED_MARKER,
} from "../../shared/update"
import {
  checkUpgrade,
  isFresh,
  parseRequest,
  Refusal,
  REQUEST_TTL_MS,
  requestIdentity,
} from "./request"
import { isTransient } from "./errors"
import type { Journal, StateDir } from "./state"

export type Log = (message: string) => void

/** What a driver gets for each step: the journal to keep its own state in. */
export type RunContext = {
  journal: Journal
  /** Persists the journal; call after every change a crash must not lose. */
  save(): void
  log: Log
}

/**
 * One way of installing Dues (Docker, systemd). Every step throws on
 * failure with a message an admin can read. `rollback` must be safe to
 * run again from any point: after a crash it runs on whatever the
 * journal recorded.
 */
export interface Driver {
  readonly kind: "docker" | "systemd"
  /** How a run left waiting carries on, for the note that says so. */
  readonly retryLater: string
  /** What the updater waits for when it waits: "Docker" or "systemd". */
  readonly system: string
  /** What a person does about a tidy-up the updater gave up on. */
  tidyHelp(run: RunContext): string
  /** The version actually running, found by the driver itself. */
  runningVersion(): Promise<string>
  /** Checks only this kind of install makes (Node, target), before anything changes. */
  check(release: Release | null): void | Promise<void>
  download(run: RunContext): Promise<void>
  stop(run: RunContext): Promise<void>
  /** Returns the backup directory, as the CLI printed it. */
  backup(run: RunContext): Promise<string>
  migrate(run: RunContext): Promise<void>
  start(run: RunContext): Promise<void>
  health(run: RunContext): Promise<void>
  /** After a passed health check: drop what a rollback would have needed. */
  commit(run: RunContext): Promise<void>
  /**
   * Must be idempotent: after a crash it runs on whatever the journal
   * recorded. Sets `journal.driver.restored` once the data is back and
   * `journal.replaced` from the restore's answer.
   */
  rollback(run: RunContext): Promise<void>
  /**
   * Leaves `<data>/.update-failed` (as the server's own user), so nothing
   * starts on data a rollback could not put back.
   */
  markFailed(run: RunContext, message: string): Promise<void>
  /**
   * After `failed`, whatever marker there is: puts back what the update
   * paused and removes what it no longer needs (best effort).
   */
  afterFailure(run: RunContext): Promise<void>
  /** Another way out a person has after `failed`, if this install has one. */
  failureHelp?(run: RunContext): string | null
}

/** What `.update-failed` holds: enough for a person to pick it up. */
export function failedMarker(journal: Journal, message: string) {
  return JSON.stringify(
    {
      id: journal.id,
      from: journal.from,
      to: journal.to,
      error: message,
      backup: journal.backup,
      at: new Date().toISOString(),
    },
    null,
    2
  )
}

const STEP_NAMES: Record<UpdateStep, string> = {
  download: "Download",
  stop: "Stopping the server",
  backup: "Backup",
  migrate: "Migration",
  start: "Starting the new version",
  health: "Health check",
  rollback: "Rollback",
}

/**
 * The pre-update backup's name, unique per run: `cli backup --name` never
 * replaces a set, so a retry of the same versions needs its own.
 */
export function backupName(journal: Pick<Journal, "id" | "from" | "to">) {
  return `pre-update-${journal.from}-to-${journal.to}-${journal.id.slice(0, 8)}`
}

/** One line for status.json: never a stack, never multi-line output. */
export function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const line = message.replace(/\s+/g, " ").trim()
  return line.length > 500
    ? `${line.slice(0, 497)}...`
    : line || "Unknown error"
}

/**
 * Rounds of tidy-up retries (each with ROLLBACK_BACKOFF_MS inside) before
 * the updater stops trying and leaves `done` with the note.
 */
export const TIDY_ROUNDS = 5

/** Waits between attempts at a rollback Docker or systemd kept from finishing. */
export const ROLLBACK_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000]

export class Updater {
  constructor(
    private readonly state: StateDir,
    private readonly driver: Driver,
    private readonly options: {
      log: Log
      keys?: Record<string, string>
      now?: () => number
      nodeMajor?: number
      sleep?: (ms: number) => Promise<void>
      /** How often a running status is refreshed (default a minute). */
      heartbeatMs?: number
    }
  ) {}

  /** The last status written, refreshed while it says `running`. */
  private current: UpdateRun | null = null
  private heartbeat: ReturnType<typeof setInterval> | null = null

  /** The server log and the run's own log (last-run.log). */
  private readonly log: Log = (message) => {
    this.options.log(message)
    try {
      this.state.appendRunLog(message)
    } catch {
      // A full disk must not stop the update itself.
    }
  }

  private now() {
    return this.options.now?.() ?? Date.now()
  }

  private iso() {
    return new Date(this.now()).toISOString()
  }

  private sleep(ms: number) {
    return (
      this.options.sleep?.(ms) ??
      new Promise<void>((resolve) => setTimeout(resolve, ms))
    )
  }

  private status(
    journal: Pick<Journal, "id" | "from" | "to" | "startedAt" | "backup"> & {
      replaced?: string | null
    },
    state: UpdateState,
    step: UpdateStep,
    error: string | null
  ) {
    const run: UpdateRun = {
      protocol: UPDATE_PROTOCOL,
      id: journal.id,
      from: journal.from,
      to: journal.to,
      state,
      step,
      error,
      backup: journal.backup,
      replaced: journal.replaced ?? null,
      startedAt: journal.startedAt,
      updatedAt: this.iso(),
    }
    this.state.writeStatus(run)
    this.current = run
    if (state !== "running")
      try {
        this.state.markAnswered({ id: run.id, state, error, at: run.updatedAt })
      } catch {
        // status.json carries the answer too.
      }
    // A data step can run for an hour without a word: `updatedAt` moves
    // every minute so the app can tell a long step from a dead updater.
    if (state === "running") {
      this.heartbeat ??= setInterval(() => {
        if (!this.current) return
        try {
          this.current = { ...this.current, updatedAt: this.iso() }
          this.state.writeStatus(this.current)
        } catch {
          // Tried again in a minute.
        }
      }, this.options.heartbeatMs ?? 60_000)
      this.heartbeat.unref?.()
    } else this.stopHeartbeat()
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
  }

  private context(journal: Journal): RunContext {
    return {
      journal,
      save: () => this.state.writeJournal(journal),
      log: this.log,
    }
  }

  /** A run is in the journal: no new request until it has ended. */
  pending(): boolean {
    return this.state.readJournal() !== null
  }

  /**
   * Brings an interrupted run to a safe end: forward when the new version
   * had passed its health check, back otherwise. Called before anything
   * else whenever the updater starts, and again while a rollback waits to
   * be retried. `running` means it is still waiting.
   */
  async recover(): Promise<UpdateState | null> {
    const journal = this.state.readJournal()
    if (!journal) {
      const status = this.state.readStatus()
      if (status?.state === "running") {
        // The journal is written before the first step changes anything,
        // so the updater died while checking the request.
        this.state.writeStatus({
          ...status,
          replaced: status.replaced ?? null,
          state: "refused",
          step: "download",
          error: "The updater stopped before the update began; nothing changed",
          updatedAt: this.iso(),
        })
        this.state.markAnswered({
          id: status.id,
          state: "refused",
          error: "The updater stopped before the update began; nothing changed",
          at: this.iso(),
        })
        return "refused"
      }
      return null
    }
    this.log(`resuming update ${journal.id} after an interruption`)
    const run = this.context(journal)
    if (journal.healthy && !journal.rollingBack) {
      await this.finish(run)
      return "done"
    }
    return this.rollback(
      run,
      journal.error ?? "The updater stopped in the middle of the update"
    )
  }

  /**
   * Acts on one request file's bytes, once per request id. Returns the
   * final state, or null when there was nothing to do.
   */
  async handle(bytes: Buffer): Promise<UpdateState | null> {
    const identity = requestIdentity(bytes)
    if (!identity) {
      this.log("ignoring an update request without a valid id")
      return null
    }
    if (this.state.processed().includes(identity.id)) return null
    // Recorded before anything else: a request never runs twice, even if
    // the updater dies right after this.
    this.state.markProcessed(identity.id)
    if (!isFresh(identity.requestedAt, this.now())) {
      // Nobody waits for it any more (the app offers a new request after
      // the same time), and status.json may describe a run that did happen:
      // leave it alone.
      this.log(
        `ignoring update request ${identity.id}: older than ${REQUEST_TTL_MS / 60_000} minutes`
      )
      return null
    }
    const startedAt = this.iso()
    // An unfinished run comes first. The admin who asked hears so at once
    // instead of waiting on a request nobody will take up.
    const unfinished = this.state.readJournal()
    if (unfinished) {
      const message =
        unfinished.healthy && !unfinished.rollingBack
          ? "The previous update is still tidying up; try again in a minute"
          : "The previous update is still being rolled back; try again when it has finished"
      this.log(`refused update ${identity.id}: ${message}`)
      this.status(
        { ...identity, startedAt, backup: null },
        "refused",
        "download",
        message
      )
      return "refused"
    }
    this.state.startRunLog()
    // The app sees its request picked up before any slow check.
    this.status(
      { ...identity, startedAt, backup: null },
      "running",
      "download",
      null
    )
    let journal: Journal
    try {
      const { request, release } = parseRequest(bytes, this.options.keys)
      const running = await this.driver.runningVersion()
      checkUpgrade(request, release, running, {
        nodeMajor: this.options.nodeMajor,
      })
      await this.driver.check(release)
      journal = {
        id: request.id,
        from: running,
        to: release.version,
        release,
        startedAt,
        reached: [],
        backup: null,
        replaced: null,
        healthy: false,
        rollingBack: false,
        error: null,
        driver: {},
      }
    } catch (error) {
      const message =
        error instanceof Refusal
          ? error.message
          : `The update could not start: ${plainError(error)}`
      this.log(`refused update ${identity.id}: ${message}`)
      // Nothing changed: the running version and its data are as they were.
      this.status(
        { ...identity, startedAt, backup: null },
        "refused",
        "download",
        message
      )
      return "refused"
    }
    this.log(`updating ${journal.from} -> ${journal.to} (${journal.id})`)
    return this.execute(journal)
  }

  /**
   * Installs a release an operator unpacked by hand (deploy/install.sh on
   * an existing install): the same steps and rollback, with the release
   * taken from `source` instead of downloaded. The operator is root and
   * chose the files, so there is no signature to check.
   */
  async applyLocal(source: string, version: string): Promise<UpdateState> {
    if (this.pending())
      throw new Refusal(
        "An earlier update has not finished; run the updater's recovery first"
      )
    const running = await this.driver.runningVersion()
    if (compareVersions(version, running) <= 0)
      throw new Refusal(`${version} is not newer than the running ${running}`)
    const journal: Journal = {
      // Random from its first character: the backup name takes eight.
      id: randomUUID(),
      from: running,
      to: version,
      release: null,
      startedAt: this.iso(),
      reached: [],
      backup: null,
      replaced: null,
      healthy: false,
      rollingBack: false,
      error: null,
      driver: { source },
    }
    this.state.startRunLog()
    await this.driver.check(null)
    this.log(`installing ${version} over ${running} from ${source}`)
    return this.execute(journal)
  }

  private async execute(journal: Journal): Promise<UpdateState> {
    const run = this.context(journal)
    const step = async (name: (typeof UPDATE_STEPS)[number]) => {
      journal.reached.push(name)
      run.save()
      this.status(journal, "running", name, null)
      this.log(`step ${name}`)
      if (name === "backup") {
        journal.backup = await this.driver.backup(run)
        run.save()
        this.status(journal, "running", name, null)
      } else {
        await this.driver[name](run)
      }
    }
    try {
      for (const name of UPDATE_STEPS) await step(name)
    } catch (error) {
      const failed = journal.reached.at(-1) ?? "download"
      const message = `${STEP_NAMES[failed]} failed: ${plainError(error)}`
      this.log(message)
      return this.rollback(run, message)
    }
    journal.healthy = true
    run.save()
    await this.finish(run)
    return "done"
  }

  /**
   * Done, then the driver's commit (restart policy, backup timer, the
   * updater link, cleanup), which must be safe to run again. Docker or
   * systemd away is waited out and beyond that left in the journal for the
   * next start; any other failure is noted on the done run.
   */
  private async finish(run: RunContext) {
    const { journal } = run
    // Still `running` until the commit has finished or given up: the page
    // reloads on `done` and would never see a note written after it. Once
    // `done` has been said, a retry never takes it back.
    if (!journal.announced) this.status(journal, "running", "health", null)
    for (let attempt = 0; ; attempt++) {
      try {
        await this.driver.commit(run)
        break
      } catch (error) {
        const why = plainError(error)
        if (isTransient(error)) {
          const wait = ROLLBACK_BACKOFF_MS[attempt]
          if (wait !== undefined) {
            this.log(`after the update: ${why}; trying again`)
            await this.sleep(wait)
            continue
          }
          journal.tidyRounds = (journal.tidyRounds ?? 0) + 1
          if (journal.tidyRounds < TIDY_ROUNDS) {
            const note = `Updated to ${journal.to}. Tidying up after it is waiting for ${this.driver.system} (${why}); ${this.driver.retryLater}`
            this.log(note)
            journal.announced = true
            run.save()
            this.status(journal, "done", "health", note)
            return
          }
        }
        // Not Docker being away, or away for too long: the update stands,
        // the leftover is for a person.
        const note = `Updated to ${journal.to}, but tidying up after it failed: ${why}. ${this.driver.tidyHelp(run)}`
        this.log(note)
        this.status(journal, "done", "health", note)
        this.state.clearJournal()
        return
      }
    }
    this.status(journal, "done", "health", null)
    this.state.clearJournal()
    this.log(`updated to ${journal.to}`)
  }

  /**
   * Puts the previous version and its data back. Docker or systemd not
   * answering is waited out (ROLLBACK_BACKOFF_MS), and beyond that the
   * journal stays for the next start: `running`. Anything else, a CLI
   * refusal first of all, ends `failed`, with `<data>/.update-failed`
   * when the data may be half-migrated.
   */
  private async rollback(
    run: RunContext,
    message: string
  ): Promise<UpdateState> {
    const { journal } = run
    journal.rollingBack = true
    journal.error = message
    run.save()
    for (let attempt = 0; ; attempt++) {
      this.status(journal, "running", "rollback", message)
      try {
        await this.driver.rollback(run)
        this.log(`rolled back to ${journal.from}`)
        this.status(
          journal,
          "rolled_back",
          "rollback",
          journal.note ? `${message}. ${journal.note}` : message
        )
        this.state.clearJournal()
        return "rolled_back"
      } catch (error) {
        const why = plainError(error)
        if (isTransient(error)) {
          const wait = ROLLBACK_BACKOFF_MS[attempt]
          if (wait !== undefined) {
            this.log(`rolling back: ${why}; trying again`)
            await this.sleep(wait)
            continue
          }
          // The journal stays: the updater tries again (the sidecar every
          // minute, systemd from ExecStopPost and before the next start).
          const waiting = `${message}. Rolling back is waiting for ${this.driver.system} (${why}); ${this.driver.retryLater}`
          this.log(waiting)
          this.status(journal, "running", "rollback", waiting)
          // Nothing is at work until then: no heartbeat to pretend otherwise,
          // nor to write over the answer to a request that comes meanwhile.
          this.stopHeartbeat()
          return "running"
        }
        let final = `${message}. Rolling back also failed: ${why}`
        if (journal.backup)
          final += `. The data from before the update is in ${journal.backup}`
        const help = this.driver.failureHelp?.(run)
        if (help) final += `. ${help}`
        this.log(final)
        if (run.journal.driver.dataTouched && !run.journal.driver.restored)
          await this.driver
            .markFailed(run, final)
            .catch((markError) =>
              this.log(
                `could not leave ${UPDATE_FAILED_MARKER}: ${plainError(markError)}`
              )
            )
        await this.driver
          .afterFailure(run)
          .catch((cleanupError) =>
            this.log(`after the failure: ${plainError(cleanupError)}`)
          )
        this.status(journal, "failed", "rollback", final)
        this.state.clearJournal()
        return "failed"
      }
    }
  }
}
