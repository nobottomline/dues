import { useQuery } from "@tanstack/react-query"
import { FileDownIcon, EyeIcon, LinkIcon } from "lucide-react"
import { Fragment, useEffect, useMemo, useState } from "react"
import type { InAppBrowser } from "@shared/devices"
import { isLocale, LANGUAGES, type Locale } from "@shared/locales"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { ShowMore, useReveal } from "@/components/app/show-more"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DeviceIcon,
  useAgo,
  useDeviceNames,
  usePlaceName,
} from "@/features/account/labels"
import { useI18n } from "@/i18n"
import { api, type ShareEvent, type ShareLink } from "@/lib/api"
import { cn } from "@/lib/utils"
import { activityKey } from "@/features/money/request-links"

const EMPTY_EVENTS: ShareEvent[] = []

type ActivityFormatters = {
  rtf: Intl.RelativeTimeFormat
  dayThisYear: Intl.DateTimeFormat
  dayOtherYear: Intl.DateTimeFormat
  time: Intl.DateTimeFormat
  shortDay: Intl.DateTimeFormat
}

const activityFormatters = new Map<Locale, ActivityFormatters>()

function formattersFor(locale: Locale): ActivityFormatters {
  let cached = activityFormatters.get(locale)
  if (!cached) {
    const intl = LANGUAGES[locale].intl
    cached = {
      rtf: new Intl.RelativeTimeFormat(intl, { numeric: "auto" }),
      dayThisYear: new Intl.DateTimeFormat(intl, {
        day: "numeric",
        month: "long",
      }),
      dayOtherYear: new Intl.DateTimeFormat(intl, {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
      time: new Intl.DateTimeFormat(intl, {
        hour: "2-digit",
        minute: "2-digit",
      }),
      shortDay: new Intl.DateTimeFormat(intl, {
        day: "numeric",
        month: "short",
      }),
    }
    activityFormatters.set(locale, cached)
  }
  return cached
}

/** Apps that open links in their own browser: name and brand glyph. */
const APPS: Record<InAppBrowser, { name: string; icon: string | null }> = {
  telegram: { name: "Telegram", icon: "telegram" },
  whatsapp: { name: "WhatsApp", icon: "whatsapp" },
  instagram: { name: "Instagram", icon: "instagram" },
  facebook: { name: "Facebook", icon: "facebook" },
  messenger: { name: "Messenger", icon: "messenger" },
  vk: { name: "VK", icon: "vk" },
  wechat: { name: "WeChat", icon: "wechat" },
  line: { name: "LINE", icon: "line" },
  tiktok: { name: "TikTok", icon: "tiktok" },
  snapchat: { name: "Snapchat", icon: "snapchat" },
  linkedin: { name: "LinkedIn", icon: null },
  google: { name: "Google", icon: "google" },
  yandex: { name: "Yandex", icon: null },
}

function Glyph({ slug }: { slug: string }) {
  return (
    <span
      aria-hidden
      className="inline-block size-3 shrink-0 bg-current align-[-1px]"
      style={{
        maskImage: `url(/api/icons/${slug}.svg)`,
        WebkitMaskImage: `url(/api/icons/${slug}.svg)`,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
      }}
    />
  )
}

/** True once `on` has held for `ms`: a wait long enough to show. */
function useDelayed(on: boolean, ms: number) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setLate(true), ms)
    return () => {
      clearTimeout(timer)
      setLate(false)
    }
  }, [on, ms])
  return on && late
}

/** A request's link activity: fetched ahead by the request panel. */
export const activityQuery = (claimId: string) => ({
  queryKey: activityKey(claimId),
  queryFn: () => api.claimActivity(claimId),
})

/** "Opened 3 times · last 20 min ago": one line for the request panel. */
export function useActivitySummary() {
  const { t } = useI18n()
  const { ago } = useAgo()
  return (summary: {
    opens: number
    downloads: number
    lastOpenedAt: string | null
  }) =>
    summary.opens === 0 && summary.downloads === 0
      ? summary.lastOpenedAt
        ? // Opened before visits were recorded one by one.
          t("request.openedAt", { when: ago(summary.lastOpenedAt) })
        : t("request.notOpened")
      : [
          summary.opens > 0 && t("request.opened", { count: summary.opens }),
          summary.opens > 0 &&
            summary.lastOpenedAt &&
            t("request.lastOpened", { when: ago(summary.lastOpenedAt) }),
          summary.downloads > 0 &&
            t("request.downloads", { count: summary.downloads }),
        ]
          .filter(Boolean)
          .join(" · ")
}

/**
 * Everything that happened to a request's links, newest first: each visit
 * with the device, the app it was opened in, where, and the address while
 * it is kept.
 */
export function ActivityDialog({
  claimId,
  title,
  links,
  open,
  onOpenChange,
}: {
  claimId: string
  title: string
  links: ShareLink[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("request.activityTitle")}
      description={title}
    >
      {open && <ActivityBody claimId={claimId} links={links} />}
    </ResponsiveDialog>
  )
}

function ActivityBody({
  claimId,
  links,
}: {
  claimId: string
  links: ShareLink[]
}) {
  const { t, locale } = useI18n()
  const events = useQuery({
    ...activityQuery(claimId),
    refetchInterval: 30_000,
  })
  const slow = useDelayed(events.isPending, 200)
  const list = events.data ?? EMPTY_EVENTS
  const reveal = useReveal(list, {
    initial: 30,
    step: 50,
    reset: claimId,
  })
  const ordinal = useMemo(
    () => new Map([...links].reverse().map((l, i) => [l.id, i + 1] as const)),
    [links]
  )
  const days = useMemo(() => {
    const grouped = new Map<string, ShareEvent[]>()
    for (const e of reveal.visible) {
      const day = new Date(e.lastAt).toDateString()
      let bucket = grouped.get(day)
      if (!bucket) grouped.set(day, (bucket = []))
      bucket.push(e)
    }
    return [...grouped]
  }, [reveal.visible])
  const now = new Date()
  const todayStr = now.toDateString()
  const todayYear = now.getFullYear()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const yesterdayStr = yesterday.toDateString()
  const fmt = formattersFor(locale)
  return (
    <>
      {events.isPending ? (
        // Usually fetched ahead; a cold open holds the room quietly and
        // shows the placeholder only if the wait is long enough to notice.
        <div className="flex min-h-28 flex-col gap-3 py-2">
          {slow && (
            <>
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
            </>
          )}
        </div>
      ) : events.isError && !events.data ? (
        <div className="rounded-2xl border border-dashed border-foreground/15 px-4 py-8 text-center">
          <p className="text-[13px] text-muted-foreground">
            {t("common.error")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={events.isFetching}
            onClick={() => void events.refetch()}
          >
            {t("common.retry")}
          </Button>
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-foreground/15 px-4 py-8 text-center">
          <EyeIcon className="mx-auto mb-2 size-5 text-muted-foreground" />
          <p className="text-[13px] text-muted-foreground">
            {links.length === 0
              ? t("request.noLinkYet")
              : t("request.noActivity")}
          </p>
        </div>
      ) : (
        <ol className="flex flex-col">
          {days.map(([day, group]) => (
            <Fragment key={day}>
              <li className="sticky top-0 z-10 glass-pin pt-3 pb-1.5 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase first:pt-0">
                <DayLabel
                  iso={group[0].lastAt}
                  locale={locale}
                  fmt={fmt}
                  todayStr={todayStr}
                  yesterdayStr={yesterdayStr}
                  todayYear={todayYear}
                />
              </li>
              {group.map((e) => (
                <EventRow
                  key={e.id}
                  event={e}
                  fmt={fmt}
                  link={links.length > 1 ? ordinal.get(e.linkId) : undefined}
                />
              ))}
            </Fragment>
          ))}
          <ShowMore reveal={reveal} flush />
        </ol>
      )}
      <p className="mt-4 text-[12px] text-muted-foreground">
        {t("request.activityHint")}
      </p>
    </>
  )
}

function DayLabel({
  iso,
  locale,
  fmt,
  todayStr,
  yesterdayStr,
  todayYear,
}: {
  iso: string
  locale: Locale
  fmt: ActivityFormatters
  todayStr: string
  yesterdayStr: string
  todayYear: number
}) {
  const d = new Date(iso)
  const dayStr = d.toDateString()
  const capital = (s: string) =>
    s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
  if (dayStr === todayStr) return <>{capital(fmt.rtf.format(0, "day"))}</>
  if (dayStr === yesterdayStr) return <>{capital(fmt.rtf.format(-1, "day"))}</>
  return (
    <>
      {(d.getFullYear() === todayYear
        ? fmt.dayThisYear
        : fmt.dayOtherYear
      ).format(d)}
    </>
  )
}

function EventRow({
  event,
  fmt,
  link,
}: {
  event: ShareEvent
  fmt: ActivityFormatters
  link?: number
}) {
  const { t } = useI18n()
  const devices = useDeviceNames()
  const placeName = usePlaceName()
  const time = (d: Date) => fmt.time.format(d)
  // One time for visits within a minute; a range otherwise, from the day
  // the first one fell on when that is not the day this row sits under.
  const span = (from: string, to: string) => {
    const fromDate = new Date(from)
    const toDate = new Date(to)
    if (
      Math.floor(fromDate.getTime() / 60_000) ===
      Math.floor(toDate.getTime() / 60_000)
    )
      return time(toDate)
    const sameDay = fromDate.toDateString() === toDate.toDateString()
    const start = sameDay
      ? time(fromDate)
      : `${fmt.shortDay.format(fromDate)} ${time(fromDate)}`
    return `${start}–${time(toDate)}`
  }
  const app = event.device?.inApp ? APPS[event.device.inApp] : null
  const system =
    event.device?.osVersion && event.device.platform
      ? event.device.platform === "android"
        ? `Android ${event.device.osVersion}`
        : `${event.device.platform === "ipad" ? "iPadOS" : "iOS"} ${event.device.osVersion}`
      : null
  const language =
    event.locale && isLocale(event.locale)
      ? LANGUAGES[event.locale].label
      : null
  const Icon = event.kind === "pdf" ? FileDownIcon : EyeIcon
  return (
    <li className="flex gap-3 border-b border-foreground/8 py-3 last:border-b-0">
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          event.kind === "pdf" ? "text-brand" : "text-muted-foreground"
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13.5px] font-medium">
            {event.kind === "pdf"
              ? t("request.eventPdf")
              : t("request.eventView")}
            {event.count > 1 && (
              <span className="ml-1.5 font-figure text-[12px] font-normal text-muted-foreground">
                ×{event.count}
              </span>
            )}
          </span>
          <span className="shrink-0 font-figure text-[12px] text-muted-foreground">
            {span(event.at, event.lastAt)}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-muted-foreground">
          {event.device && (
            <DeviceIcon device={event.device} className="size-3.5" />
          )}
          <span>
            {[event.device && devices.full(event.device), system]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {app && (
            <span className="inline-flex items-center gap-1">
              · {app.icon ? <Glyph slug={app.icon} /> : null}
              {t("request.inApp", { app: app.name })}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap gap-x-1.5 text-[12px] text-muted-foreground/80">
          {event.place && <span>{placeName(event.place)}</span>}
          {event.ip && (
            <span className="tabular-nums">
              {event.place ? "· " : ""}
              {event.ip}
            </span>
          )}
          {language && (
            <span>
              {event.place || event.ip ? "· " : ""}
              {language}
            </span>
          )}
          {link !== undefined && (
            <span className="inline-flex items-center gap-1">
              {event.place || event.ip || language ? "· " : ""}
              <LinkIcon className="size-3" />
              {t("request.linkNumber", { number: String(link) })}
            </span>
          )}
        </div>
      </div>
    </li>
  )
}
