import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowUpIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CircleAlertIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import type { UpdateOverview } from "@shared/update"
import { CodeBlock } from "@/components/app/code-block"
import { Logo } from "@/components/app/logo"
import { noteUnits, Notes } from "@/components/app/markdown"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import {
  Dot,
  ListRow,
  ListRows,
  Meta,
  RowIcon,
  SectionHead,
} from "@/components/app/settings-list"
import { ShowMore, useReveal } from "@/components/app/show-more"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useAgo } from "@/features/account/labels"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useFormat } from "@/lib/format"
import { safeHref } from "@/lib/markdown"
import { toast } from "@/lib/toast"
import { UPDATE_KEY, useUpdateOverview } from "@/lib/update-signal"
import { showUpdate, useUpdateWatch } from "@/lib/update-watch"
import { cn } from "@/lib/utils"
import { UpdateCenter } from "./center"
import {
  installRoute,
  lastProblem,
  MANUAL_DOCKER_UPDATE,
  shown,
  stepMarks,
  underway,
  UPDATING_GUIDE,
} from "./update-state"
import { UPDATE_STEPS } from "@shared/update"

type Available = NonNullable<UpdateOverview["available"]>

/**
 * Settings → Server, first: the version this server runs, the release on
 * offer with its notes, and the way to install it (a button when the
 * updater can, the commands when it cannot). Server admins only.
 */
export function UpdatesBlock() {
  const { t } = useI18n()
  const client = useQueryClient()
  const errorText = useErrorText()
  const { watch } = useUpdateWatch()
  // Fresher than the navigation's dot; followed while someone else's
  // update runs (this tab's own is followed by the update center).
  const query = useUpdateOverview({
    staleTime: 30_000,
    refetchInterval: (data) => (underway(data) && !watch ? 3_000 : false),
  })
  const check = useMutation({
    mutationFn: api.checkForUpdate,
    onSuccess: (next) => client.setQueryData(UPDATE_KEY, next),
    onError: (error) => toast.error(errorText(error)),
  })
  const [confirming, setConfirming] = useState(false)
  const overview = query.data

  return (
    <section aria-labelledby="updates-title">
      <SectionHead
        title={<span id="updates-title">{t("update.title")}</span>}
        action={
          overview?.check.enabled && (
            <Button
              variant="outline"
              disabled={check.isPending}
              onClick={() => check.mutate()}
            >
              <RefreshCwIcon
                className={cn(check.isPending && "animate-spin")}
              />
              {t("update.check")}
            </Button>
          )
        }
      />
      <ListRows>
        {overview ? (
          <>
            <CurrentRow overview={overview} />
            <ProgressRow overview={overview} />
            {overview.available && (
              <ReleaseRow
                overview={overview}
                available={overview.available}
                onUpdate={() => {
                  void UpdateCenter.preload().catch(() => undefined)
                  setConfirming(true)
                }}
              />
            )}
          </>
        ) : query.isError ? (
          <ListRow
            title={t("common.error")}
            trailing={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                {t("common.retry")}
              </Button>
            }
          />
        ) : (
          <ListRow
            icon={<Skeleton className="size-9 rounded-lg" />}
            title={<Skeleton className="h-4 w-28" />}
          >
            <Skeleton className="mt-1.5 h-3 w-44" />
          </ListRow>
        )}
      </ListRows>
      {overview?.available && (
        <ConfirmUpdate
          key={overview.available.version}
          open={confirming}
          onOpenChange={setConfirming}
          overview={overview}
          available={overview.available}
        />
      )}
    </section>
  )
}

function CurrentRow({ overview }: { overview: UpdateOverview }) {
  const { t } = useI18n()
  const { ago } = useAgo()
  const { current, check, available } = overview
  const upToDate =
    check.enabled && check.checkedAt && !check.error && !available
  return (
    <ListRow
      icon={<Logo className="size-9" />}
      title={
        <>
          <span>Dues {shown(current.version)}</span>
          {current.commit && (
            <span className="font-mono text-[12px] font-normal text-muted-foreground">
              {current.commit.slice(0, 7)}
            </span>
          )}
        </>
      }
    >
      <Meta>
        {!check.enabled ? (
          t("update.checksOff")
        ) : (
          <>
            {upToDate && (
              <>
                <span className="inline-flex items-center gap-1 text-positive">
                  <CheckIcon className="size-3.5" strokeWidth={2.5} />
                  {t("update.upToDate")}
                </span>
                <Dot />
              </>
            )}
            <span>
              {check.checkedAt
                ? t("update.checked", { when: ago(check.checkedAt) })
                : t("update.notChecked")}
            </span>
          </>
        )}
      </Meta>
      {check.enabled && check.error && (
        <Meta className="items-start gap-x-1.5">
          <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {t(
              check.error === "invalid"
                ? "update.invalid"
                : "update.unreachable"
            )}
          </span>
        </Meta>
      )}
    </ListRow>
  )
}

/** An update in progress, or the last one when it went wrong. */
function ProgressRow({ overview }: { overview: UpdateOverview }) {
  const { t } = useI18n()
  const { watch } = useUpdateWatch()
  const going = underway(overview)
  const problem = lastProblem(overview)
  if (!going && !problem) return null
  const open = (id: string, to: string) =>
    showUpdate(
      watch?.id === id
        ? undefined
        : {
            id,
            from: overview.current.version,
            to,
            build: overview.current.build,
            // The notes of the release this run installs, never another's.
            notes:
              overview.available?.version === to
                ? overview.available.notes
                : "",
            notesUrl:
              overview.available?.version === to
                ? overview.available.notesUrl
                : "",
          }
    )
  if (going) {
    const run = overview.run?.id === going.id ? overview.run : null
    const at = stepMarks(run).indexOf("active")
    return (
      <ListRow
        icon={
          <RowIcon className="bg-brand/12 text-brand">
            <Spinner className="size-4!" />
          </RowIcon>
        }
        title={t("update.underway", { version: shown(going.to) })}
        trailing={
          <Button
            variant="outline"
            size="sm"
            onClick={() => open(going.id, going.to)}
          >
            {t("update.showProgress")}
          </Button>
        }
      >
        <Meta>
          {at >= 0
            ? t(`update.step.${UPDATE_STEPS[at]}`)
            : run?.step === "rollback"
              ? t("update.status.rollback")
              : t("update.status.waiting")}
        </Meta>
      </ListRow>
    )
  }
  const run = problem!
  return (
    <ListRow
      icon={
        <RowIcon
          className={
            run.state === "failed"
              ? "bg-negative/12 text-negative"
              : "bg-warning/14 text-warning"
          }
        >
          <TriangleAlertIcon />
        </RowIcon>
      }
      title={
        <span className="min-w-0 font-normal">
          {t(
            run.state === "failed"
              ? "update.problemFailed"
              : run.state === "refused"
                ? "update.problemRefused"
                : run.state === "done"
                  ? "update.problemTidy"
                  : "update.problemRolledBack",
            { version: shown(run.to) }
          )}
        </span>
      }
      trailing={
        // An installed version's note is all there is to say: shown whole.
        run.state === "done" ? undefined : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => open(run.id, run.to)}
          >
            {t("update.details")}
          </Button>
        )
      }
    >
      {run.error && (
        <Meta
          className={cn(run.state === "done" ? "break-words" : "line-clamp-2")}
        >
          {run.error}
        </Meta>
      )}
    </ListRow>
  )
}

function ReleaseRow({
  overview,
  available,
  onUpdate,
}: {
  overview: UpdateOverview
  available: Available
  onUpdate: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const units = useMemo(() => noteUnits(available.notes), [available.notes])
  const reveal = useReveal(units, {
    initial: 6,
    step: Math.max(units.length, 1),
    reset: available.version,
  })
  const notesHref = safeHref(available.notesUrl)
  const route = underway(overview) ? null : installRoute(overview)
  return (
    <li className="flex gap-3 px-4 py-4">
      <RowIcon
        className={
          available.security
            ? "bg-warning/14 text-warning"
            : "bg-brand/12 text-brand"
        }
      >
        {available.security ? <ShieldAlertIcon /> : <ArrowUpIcon />}
      </RowIcon>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-9 flex-col justify-center">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium">
            <span>Dues {shown(available.version)}</span>
            {available.security && (
              <Badge className="bg-warning/14 text-warning">
                {t("update.security")}
              </Badge>
            )}
            {available.major && (
              <Badge variant="outline">{t("update.major")}</Badge>
            )}
          </div>
          <Meta>
            <span>
              {t("update.released", {
                date: f.date(available.publishedAt.slice(0, 10)),
              })}
            </span>
            {notesHref && (
              <>
                <Dot />
                <ExternalLink href={notesHref}>
                  {t("update.notesLink")}
                </ExternalLink>
              </>
            )}
          </Meta>
        </div>
        {available.security && (
          <p className="mt-2 text-[12.5px] font-medium text-warning">
            {t("update.securityHint")}
          </p>
        )}
        {units.length > 0 && (
          <div className="mt-3">
            <Notes units={reveal.visible} />
            <ShowMore
              reveal={reveal}
              as="div"
              flush
              moreLabel={t("update.notesAll")}
              noun={() => ""}
              className="mt-1"
            />
          </div>
        )}
        {route && (
          <div className="mt-4 border-t border-foreground/8 pt-4">
            <Install route={route} available={available} onUpdate={onUpdate} />
          </div>
        )}
      </div>
    </li>
  )
}

function Install({
  route,
  available,
  onUpdate,
}: {
  route: NonNullable<ReturnType<typeof installRoute>>
  available: Available
  onUpdate: () => void
}) {
  const { t } = useI18n()
  const version = shown(available.version)
  switch (route) {
    case "button":
      return (
        <Button onClick={onUpdate}>{t("update.action", { version })}</Button>
      )
    case "blocked":
      return (
        <div className="flex flex-col gap-2">
          <Explain>
            {available.blocked === "node"
              ? t("update.blockedNode", { version, node: available.minNode })
              : t("update.blockedPath", {
                  version,
                  min: shown(available.minUpgradeFrom ?? ""),
                })}
          </Explain>
          {available.blocked === "upgrade-path" && (
            <ExternalLink href={UPDATING_GUIDE} className="text-[12.5px]">
              {t("update.manualGuide")}
            </ExternalLink>
          )}
        </div>
      )
    case "docker":
      return (
        <div>
          <Explain>{t("update.manualDocker")}</Explain>
          <CodeBlock
            value={MANUAL_DOCKER_UPDATE}
            label={t("update.copyCommand")}
          />
        </div>
      )
    case "systemd":
      return (
        <div className="flex flex-col gap-2">
          <Explain>{t("update.manualSystemd")}</Explain>
          <ExternalLink href={UPDATING_GUIDE} className="text-[12.5px]">
            {t("update.manualGuide")}
          </ExternalLink>
        </div>
      )
    case "other":
      return (
        <div className="flex flex-col gap-2">
          <Explain>{t("update.manualOther")}</Explain>
          <ExternalLink href={UPDATING_GUIDE} className="text-[12.5px]">
            {t("update.manualGuide")}
          </ExternalLink>
        </div>
      )
  }
}

function Explain({ children }: { children: ReactNode }) {
  return (
    <p className="max-w-xl text-[12.5px] text-muted-foreground">{children}</p>
  )
}

function ExternalLink({
  href,
  children,
  className,
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex w-fit items-center gap-0.5 font-medium text-foreground underline decoration-foreground/25 underline-offset-2 transition-colors hover:decoration-foreground",
        className
      )}
    >
      {children}
      <ArrowUpRightIcon className="size-3.5" />
    </a>
  )
}

/** What pressing Update will do, and for a major version, a second look. */
function ConfirmUpdate({
  open,
  onOpenChange,
  overview,
  available,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  overview: UpdateOverview
  available: Available
}) {
  const { t } = useI18n()
  const client = useQueryClient()
  const errorText = useErrorText()
  const [read, setRead] = useState(false)
  const start = useMutation({
    mutationFn: () => api.startUpdate(available.version),
    onSuccess: (next) => {
      client.setQueryData(UPDATE_KEY, next)
      const going = underway(next)
      if (going)
        showUpdate({
          id: going.id,
          from: overview.current.version,
          to: going.to,
          build: next.current.build,
          notes: available.notes,
          notesUrl: available.notesUrl,
        })
      onOpenChange(false)
    },
    onError: (error) => {
      toast.error(errorText(error))
      void client.invalidateQueries({ queryKey: UPDATE_KEY })
    },
  })
  const version = shown(available.version)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setRead(false)
      }}
      title={t("update.confirmTitle", { version })}
    >
      <div className="flex flex-col gap-3 text-[13.5px] leading-relaxed text-text-2">
        <p>{t("update.confirmBody")}</p>
        <p>{t("update.confirmSafety")}</p>
        {available.major && (
          <label className="mt-1 flex items-start gap-2.5 rounded-xl bg-wash px-3 py-2.5 text-foreground">
            <Checkbox
              checked={read}
              onCheckedChange={(v) => setRead(v === true)}
              className="mt-[3px]"
            />
            <span>{t("update.confirmMajor")}</span>
          </label>
        )}
      </div>
      <DialogFooter className="mt-5">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {t("action.cancel")}
        </Button>
        <Button
          disabled={(available.major && !read) || start.isPending}
          onClick={() => start.mutate()}
        >
          {t("update.start")}
        </Button>
      </DialogFooter>
    </ResponsiveDialog>
  )
}
