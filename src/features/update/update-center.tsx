import { useQueryClient } from "@tanstack/react-query"
import { ArrowUpRightIcon, CheckIcon, XIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  UPDATE_STEPS,
  type UpdateOverview,
  type UpdateRun,
} from "@shared/update"
import { CopyButton } from "@/components/app/copy-button"
import { noteUnits, Notes } from "@/components/app/markdown"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, ApiError } from "@/lib/api"
import { safeHref } from "@/lib/markdown"
import { updateNow } from "@/lib/pwa"
import { noteUpdateUnderway } from "@/lib/server-status"
import { UPDATE_KEY, useUpdateOverview } from "@/lib/update-signal"
import {
  endUpdate,
  hideUpdate,
  noteWhatsNew,
  reloadForNews,
  useUpdateWatch,
  type UpdateWatch,
  type WhatsNew,
} from "@/lib/update-watch"
import { cn } from "@/lib/utils"
import {
  phaseOf,
  shown,
  stepMarks,
  type Phase,
  type Step,
  type StepMark,
} from "./update-state"

/** How often the overview is read while the server answers. */
const POLL_MS = 1_500
/** How often a server that went away is asked whether it is back. */
const AWAY_POLL_MS = 2_000
/** "Updated" stays on screen this long before the page reloads. */
const RELOAD_AFTER_MS = 900

/**
 * The update this tab watches and what it brought: the progress of a run
 * until it ends, and once the new release is in, what is new in it. The
 * app shell loads this only while src/lib/update-watch.ts holds one.
 */
export function UpdateCenter() {
  const { watch, open, news } = useUpdateWatch()
  return (
    <>
      {watch && <UpdateProgress key={watch.id} watch={watch} open={open} />}
      <WhatsNewDialog news={news} />
    </>
  )
}

/** The server answers: a page of its own, not a proxy's. */
async function serverAnswers(): Promise<boolean> {
  try {
    const response = await fetch("/api/build", {
      cache: "no-store",
      credentials: "same-origin",
    })
    return response.ok && response.headers.has("x-dues-build")
  } catch {
    return false
  }
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

function UpdateProgress({
  watch,
  open,
}: {
  watch: UpdateWatch
  open: boolean
}) {
  const { t } = useI18n()
  const client = useQueryClient()
  const [overview, setOverview] = useState<UpdateOverview | null>(null)
  const [lastStep, setLastStep] = useState<Step | null>(null)
  const [awaySince, setAwaySince] = useState<number | null>(null)
  const [since] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const phase = phaseOf({ overview, id: watch.id, since, awaySince, now })
  const ended =
    phase.kind === "done" ||
    phase.kind === "refused" ||
    phase.kind === "rolled_back" ||
    phase.kind === "failed"

  // Reads the overview until the run ends; while the server is away, asks
  // only whether it is back.
  useEffect(() => {
    let alive = true
    let away = false
    void (async () => {
      while (alive) {
        if (away) {
          if (await serverAnswers()) {
            away = false
            if (alive) setAwaySince(null)
            continue
          }
          await wait(AWAY_POLL_MS)
          continue
        }
        try {
          const next = await api.updateOverview()
          if (!alive) return
          client.setQueryData(UPDATE_KEY, next)
          setOverview(next)
          const run = next.run?.id === watch.id ? next.run : null
          if (run && run.step !== "rollback") setLastStep(run.step)
          if (run && run.state !== "running") return
          // Answered while an earlier run still held the updater.
          if (next.answer?.id === watch.id) return
          noteUpdateUnderway()
        } catch (error) {
          if (!alive) return
          // Signed out or no longer an admin: nothing more to read here.
          if (
            error instanceof ApiError &&
            (error.status === 401 || error.status === 403)
          ) {
            endUpdate()
            return
          }
          // Stopped for the update, or starting again: calm, and patient.
          // Any other answer from Dues itself is read again next time.
          if (
            !(error instanceof ApiError) ||
            (error.status >= 502 && error.status <= 504)
          ) {
            away = true
            setAwaySince((was) => was ?? Date.now())
            noteUpdateUnderway()
          }
        }
        await wait(POLL_MS)
      }
    })()
    return () => {
      alive = false
    }
  }, [client, watch.id])

  // The clock for "the updater has not picked this up" and "taking longer".
  useEffect(() => {
    if (ended) return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [ended])

  // Done: into the new release, which then says what is new once.
  useEffect(() => {
    if (phase.kind !== "done" || !overview) return
    const news: WhatsNew = {
      to: watch.to,
      notes: watch.notes,
      notesUrl: watch.notesUrl,
      note: overview.run?.id === watch.id ? overview.run.error : null,
    }
    if (overview.current.build === __DUES_BUILD__) {
      // This page already runs it (it reloaded on its own on the way).
      endUpdate()
      noteWhatsNew(news)
      return
    }
    reloadForNews(news)
    const timer = setTimeout(() => {
      if (!updateNow({ force: true })) window.location.reload()
    }, RELOAD_AFTER_MS)
    return () => clearTimeout(timer)
  }, [phase.kind, overview, watch])

  const run = overview?.run?.id === watch.id ? overview.run : null
  const marks = stepMarks(awayRun(run, phase), lastStep)
  const kind = overview?.updater?.kind ?? overview?.install ?? "other"
  const status = describe(phase, t, kind, watch.to)
  const close = () => {
    // Over, or never taken up: nothing left to watch.
    if (
      ended ||
      (phase.kind === "waiting" && phase.stalled && !overview?.requested)
    )
      endUpdate()
    else hideUpdate()
    if (ended) void client.invalidateQueries({ queryKey: UPDATE_KEY })
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title={t("update.progressTitle", { version: shown(watch.to) })}
    >
      <ol
        className="flex flex-col"
        aria-label={t("update.progressTitle", { version: shown(watch.to) })}
      >
        {UPDATE_STEPS.map((step, i) => (
          <li
            key={step}
            aria-current={marks[i] === "active" ? "step" : undefined}
            className={cn(
              "flex h-8 items-center gap-3 text-[13.5px] transition-colors duration-200",
              marks[i] === "waiting" && "text-muted-foreground",
              marks[i] === "active" && "font-medium text-foreground",
              marks[i] === "done" && "text-text-2",
              marks[i] === "failed" && "font-medium text-negative"
            )}
          >
            <StepIcon mark={marks[i]} />
            <span className="min-w-0 truncate">{t(`update.step.${step}`)}</span>
          </li>
        ))}
      </ol>
      <div
        className="relative mt-4 h-[4.375rem] border-t border-foreground/8 pt-3"
        data-testid="update-status"
      >
        <div className={cn("min-w-0", status.copy && "pr-10")}>
          <p
            aria-live="polite"
            className={cn(
              "truncate text-[14px] leading-5 font-medium",
              status.tone === "warning" && "text-warning",
              status.tone === "negative" && "text-negative"
            )}
          >
            {status.title}
          </p>
          {/* Two lines tall, like every state before it, so the dialog
              keeps its size; a longer error scrolls inside them instead of
              being cut off. */}
          <div className="mt-0.5 h-9 overflow-y-auto overscroll-contain text-[12.5px] leading-[18px] break-words text-muted-foreground select-text">
            {status.lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </div>
        {status.copy && (
          <CopyButton
            value={status.copy}
            label={t("update.copyBackup")}
            className="absolute top-3 right-0 text-muted-foreground"
          />
        )}
      </div>
      <DialogFooter className="mt-2">
        <Button variant="secondary" onClick={close}>
          {t("action.close")}
        </Button>
      </DialogFooter>
    </ResponsiveDialog>
  )
}

/**
 * While the server is away it has stopped at least: the steps up to the
 * stop are as good as taken, whatever the last answer said.
 */
function awayRun(run: UpdateRun | null, phase: Phase): UpdateRun | null {
  if (phase.kind !== "away" || !run || run.step === "rollback") return run
  const stop = UPDATE_STEPS.indexOf("stop")
  return UPDATE_STEPS.indexOf(run.step) < stop ? { ...run, step: "stop" } : run
}

type Status = {
  title: string
  lines: string[]
  tone: "default" | "warning" | "negative"
  /** A path to copy (the backup). */
  copy?: string
}

function describe(
  phase: Phase,
  t: ReturnType<typeof useI18n>["t"],
  kind: "docker" | "systemd" | "other",
  to: string
): Status {
  const plain = (title: MessageKey, line: MessageKey): Status => ({
    title: t(title),
    lines: [t(line)],
    tone: "default",
  })
  switch (phase.kind) {
    case "waiting":
      if (!phase.stalled)
        return plain("update.status.waiting", "update.status.waitingHint")
      return {
        ...plain(
          "update.status.stalled",
          kind === "docker"
            ? "update.status.stalledDocker"
            : kind === "systemd"
              ? "update.status.stalledSystemd"
              : "update.status.stalledOther"
        ),
        tone: "warning",
      }
    case "running":
      return phase.run.step === "rollback"
        ? plain("update.status.rollback", "update.status.rollbackHint")
        : plain("update.status.running", "update.status.runningHint")
    case "away":
      return phase.slow
        ? plain("update.status.slow", "update.status.slowHint")
        : plain("update.status.away", "update.status.awayHint")
    case "done":
      // Installed and checked; an error here is a note about tidying up
      // afterwards (a restart policy or a backup timer to put back).
      return {
        title: t("update.status.done", { version: shown(to) }),
        lines: [phase.run.error ?? t("update.status.doneHint")],
        tone: phase.run.error ? "warning" : "default",
      }
    case "refused":
      // The updater said why; the server is as it was.
      return {
        title: t("update.status.refused"),
        lines: [
          phase.run.error ?? t("update.status.refusedHint"),
          ...(phase.run.error ? [t("update.status.refusedHint")] : []),
        ],
        tone: "warning",
      }
    case "rolled_back":
    case "failed": {
      const { run } = phase
      const rolledBack = phase.kind === "rolled_back"
      const backup = run.backup && t("update.backup", { path: run.backup })
      // Two lines. Rolled back, the data is back: that first, then why.
      // Failed, why first, then where the data is.
      const lines = (
        rolledBack
          ? [t("update.status.rolledBackHint"), run.error ?? backup]
          : [run.error ?? t("update.status.failedHint"), backup]
      ).filter((line): line is string => Boolean(line))
      return {
        title: t(
          rolledBack ? "update.status.rolledBack" : "update.status.failed"
        ),
        lines,
        tone: rolledBack ? "warning" : "negative",
        copy: run.backup ?? undefined,
      }
    }
  }
}

function StepIcon({ mark }: { mark: StepMark }) {
  return (
    <span
      aria-hidden
      className="flex size-5 shrink-0 items-center justify-center"
    >
      {mark === "waiting" && (
        <span className="size-2 rounded-full bg-foreground/15" />
      )}
      {mark === "active" && <Spinner className="size-4 text-brand" />}
      {mark === "done" && (
        <span className="flex size-5 animate-in items-center justify-center rounded-full bg-positive/14 text-positive duration-200 fade-in-0 zoom-in-75">
          <CheckIcon className="size-3" strokeWidth={3} />
        </span>
      )}
      {mark === "failed" && (
        <span className="flex size-5 animate-in items-center justify-center rounded-full bg-negative/12 text-negative duration-200 fade-in-0 zoom-in-75">
          <XIcon className="size-3" strokeWidth={3} />
        </span>
      )}
    </span>
  )
}

/**
 * Once, after an update this admin started: what the new version brings.
 * Shown only if the server really runs it now.
 */
function WhatsNewDialog({ news }: { news: WhatsNew | null }) {
  const { t } = useI18n()
  const { data } = useUpdateOverview()
  // The notes are read first; the focus waits on Close, not on a link.
  const closeRef = useRef<HTMLButtonElement>(null)
  // Kept while it closes, so it leaves with its content.
  const [last, setLast] = useState(news)
  if (news && news !== last) setLast(news)
  const running = data?.current.version
  const stale = news !== null && running !== undefined && running !== news.to
  useEffect(() => {
    if (stale) noteWhatsNew(null)
  }, [stale])
  const units = useMemo(() => (last ? noteUnits(last.notes) : []), [last])
  if (!last) return null
  const href = safeHref(last.notesUrl)
  return (
    <ResponsiveDialog
      open={news !== null && running === news.to}
      onOpenChange={(next) => !next && noteWhatsNew(null)}
      title={t("update.newsTitle", { version: shown(last.to) })}
      initialFocus={closeRef}
    >
      {typeof last.note === "string" && last.note && (
        <p className="mb-4 rounded-xl bg-warning/10 px-3 py-2.5 text-[13px] leading-relaxed break-words text-warning select-text">
          {last.note}
        </p>
      )}
      {units.length > 0 && <Notes units={units} />}
      <DialogFooter className="mt-5">
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "secondary" })}
          >
            {t("update.notesLink")}
            <ArrowUpRightIcon />
          </a>
        )}
        <Button ref={closeRef} onClick={() => noteWhatsNew(null)}>
          {t("action.close")}
        </Button>
      </DialogFooter>
    </ResponsiveDialog>
  )
}
