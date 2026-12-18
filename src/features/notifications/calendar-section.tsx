import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CalendarDaysIcon,
  CalendarOffIcon,
  ChevronDownIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import type { NotifyLocale } from "@shared/notify"
import { LanguageSelect } from "@/components/app/language-select"
import { CopyButton, useCopyText } from "@/components/app/copy-button"
import { SecretText } from "@/components/app/secret-once"
import {
  Dot,
  ListRows,
  Meta,
  RowIcon,
  SectionHead,
} from "@/components/app/settings-list"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { useAgo } from "@/features/account/labels"
import { useI18n } from "@/i18n"
import { api, type CalendarFeed, type CalendarSettings } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { keys } from "@/lib/queries"
import { cn } from "@/lib/utils"

type Settings = Extract<CalendarSettings, { available: true }>
type Choice = Settings["workspaces"][number]

/** Where each app subscribes. Google cannot take a webcal link safely. */
export function subscribeLinks(url: string, name: string) {
  const webcal = url.replace(/^https?:\/\//, "webcal://")
  const outlook = (host: string) =>
    `https://${host}/calendar/0/addfromweb/?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}`
  return {
    apple: webcal,
    // Google's one-click `cid=` link only takes webcal://, which Google may
    // fetch over plain http, secret included. Its "From URL" page takes
    // the https address as it is: the button copies it and opens that page.
    google: "https://calendar.google.com/calendar/u/0/r/settings/addbyurl",
    outlookPersonal: outlook("outlook.live.com"),
    outlookWork: outlook("outlook.office.com"),
  }
}

/**
 * Settings → Notifications → Calendar: a secret calendar address per
 * workspace, for Apple Calendar, Google Calendar, Outlook and the rest.
 */
export function CalendarSection() {
  const { t } = useI18n()
  const query = useQuery({ queryKey: keys.calendar, queryFn: api.calendars })
  const data = query.data
  const workspaces = data?.available ? data.workspaces : []
  const reveal = useReveal(workspaces, { initial: 10, step: 20 })
  const [confirm, setConfirm] = useState<{
    open: boolean
    kind: "reissue" | "off"
    action: () => void
  } | null>(null)
  return (
    <section>
      <SectionHead title={t("calendar.title")} hint={t("calendar.hint")} />
      {!data ? (
        <div className="h-16" aria-busy />
      ) : !data.available ? (
        <Notice icon={<CalendarOffIcon />}>{t("calendar.unavailable")}</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          <Reach settings={data} />
          <ListRows>
            {reveal.visible.map((w, i) => (
              <FeedRow
                key={w.id}
                choice={w}
                settings={data}
                className={freshRow(reveal, i)}
                onConfirm={(kind, action) =>
                  setConfirm({ open: true, kind, action })
                }
              />
            ))}
            <ShowMore reveal={reveal} />
          </ListRows>
          <GoodToKnow />
          <AlertDialog
            open={!!confirm?.open}
            onOpenChange={(open) =>
              !open && setConfirm((c) => (c ? { ...c, open: false } : null))
            }
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {confirm?.kind === "reissue"
                    ? t("calendar.reissueTitle")
                    : t("calendar.turnOffTitle")}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {confirm?.kind === "reissue"
                    ? t("calendar.reissueText")
                    : t("calendar.turnOffText")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  variant={confirm?.kind === "off" ? "destructive" : "default"}
                  onClick={() => {
                    confirm?.action()
                    setConfirm((c) => (c ? { ...c, open: false } : null))
                  }}
                >
                  {confirm?.kind === "reissue"
                    ? t("calendar.reissue")
                    : t("calendar.turnOff")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </section>
  )
}

function Notice({
  icon,
  children,
  tone,
}: {
  icon: ReactNode
  children: ReactNode
  tone?: "warning"
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl card-surface p-4">
      <RowIcon
        className={cn(
          "text-muted-foreground",
          tone === "warning" && "text-warning"
        )}
      >
        {icon}
      </RowIcon>
      <p className="pt-2 text-[13px] text-text-2">{children}</p>
    </div>
  )
}

/** Honest words when cloud calendars cannot reach this server. */
function Reach({ settings }: { settings: Settings }) {
  const { t } = useI18n()
  const host = settings.host
  if (settings.reach !== "public")
    return (
      <Notice icon={<TriangleAlertIcon />} tone="warning">
        {t("calendar.local", { host })}
      </Notice>
    )
  if (!settings.secure)
    return (
      <Notice icon={<TriangleAlertIcon />} tone="warning">
        {t("calendar.insecure", { host })}
      </Notice>
    )
  return null
}

function GoodToKnow() {
  const { t } = useI18n()
  return (
    <div className="px-1">
      <h4 className="text-[12.5px] font-medium text-text-2">
        {t("calendar.howTitle")}
      </h4>
      <ul className="mt-1.5 flex max-w-2xl list-disc flex-col gap-1 pl-4 text-[12.5px] text-muted-foreground marker:text-muted-foreground/50">
        <li>{t("calendar.how.overview")}</li>
        <li>{t("calendar.how.refresh")}</li>
        <li>{t("calendar.how.public")}</li>
        <li>{t("calendar.how.privacy")}</li>
      </ul>
    </div>
  )
}

/* --------------------------------- Rows ---------------------------------- */

function useSetFeed() {
  const client = useQueryClient()
  return (id: string, feed: CalendarFeed | null) =>
    client.setQueryData<CalendarSettings>(keys.calendar, (data) =>
      data?.available
        ? {
            ...data,
            workspaces: data.workspaces.map((w) =>
              w.id === id ? { ...w, feed } : w
            ),
          }
        : data
    )
}

function FeedRow({
  choice,
  settings,
  className,
  onConfirm,
}: {
  choice: Choice
  settings: Settings
  className?: string
  onConfirm: (kind: "reissue" | "off", action: () => void) => void
}) {
  const { t, locale } = useI18n()
  const errorText = useErrorText()
  const { ago, day } = useAgo()
  const client = useQueryClient()
  const setFeed = useSetFeed()
  // The address exists only in the answer that made it, and only while it
  // is still the current one (another tab may have reissued it since).
  const [fresh, setFresh] = useState<{ url: string; issuedAt: string } | null>(
    null
  )
  const feed = choice.feed
  const shown = feed && fresh?.issuedAt === feed.issuedAt ? fresh.url : null
  // A refetch that started before a change, or while it ran, must not
  // overwrite its answer: cancelled when it starts and again before the
  // answer is written.
  const settle = () => client.cancelQueries({ queryKey: keys.calendar })

  const create = useMutation({
    mutationFn: () => api.createCalendar(choice.id, { locale }),
    onMutate: settle,
    onSuccess: async ({ url, feed }) => {
      await settle()
      setFeed(choice.id, feed)
      setFresh({ url, issuedAt: feed.issuedAt })
      toast.success(t("calendar.created"))
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: keys.calendar })
      toast.error(errorText(error))
    },
  })
  const reissue = useMutation({
    mutationFn: () => api.reissueCalendar(choice.id),
    // The old address may be dead whatever the answer: never offer it again.
    onMutate: () => {
      setFresh(null)
      return settle()
    },
    onSuccess: async ({ url, feed }) => {
      await settle()
      setFeed(choice.id, feed)
      setFresh({ url, issuedAt: feed.issuedAt })
      toast.success(t("calendar.reissued"))
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: keys.calendar })
      toast.error(errorText(error))
    },
  })
  const remove = useMutation({
    mutationFn: () => api.removeCalendar(choice.id),
    onMutate: () => {
      setFresh(null)
      return settle()
    },
    onSuccess: async () => {
      await settle()
      setFeed(choice.id, null)
      setFresh(null)
      toast.success(t("calendar.turnedOff"))
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: keys.calendar })
      toast.error(errorText(error))
    },
  })
  const update = useMutation({
    mutationFn: (patch: { amounts?: boolean; locale?: NotifyLocale }) =>
      api.updateCalendar(choice.id, patch),
    // The switches show what the server confirmed, not what was clicked:
    // a failed save must not look like hidden amounts.
    onMutate: settle,
    onSuccess: async (next) => {
      await settle()
      setFeed(choice.id, next)
      toast.success(t("calendar.savedLater"))
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: keys.calendar })
      toast.error(errorText(error))
    },
  })

  // One change at a time per row: answers never cross.
  const busy =
    create.isPending ||
    reissue.isPending ||
    remove.isPending ||
    update.isPending

  return (
    <li className={cn("px-4 py-3.5", className)}>
      <div className="flex items-center gap-3">
        <RowIcon className={cn(feed && "text-brand")}>
          {feed ? <CalendarDaysIcon /> : <CalendarOffIcon />}
        </RowIcon>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{choice.name}</div>
          <Meta>
            {!feed ? (
              <span>{t("calendar.off")}</span>
            ) : (
              <>
                <span>
                  {t("calendar.issued", { date: day(feed.issuedAt) })}
                </span>
                <Dot />
                <span>
                  {feed.lastFetchedAt
                    ? t("calendar.fetched", {
                        client: t(
                          `calendar.client.${feed.lastClient ?? "other"}`
                        ),
                        when: ago(feed.lastFetchedAt),
                      })
                    : t("calendar.notFetched")}
                </span>
              </>
            )}
          </Meta>
        </div>
        {!feed ? (
          <Button
            variant="outline"
            className="shrink-0"
            disabled={busy}
            onClick={() => create.mutate()}
          >
            {t("calendar.create")}
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={busy}
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={t("calendar.options")}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onClick={() => onConfirm("reissue", () => reissue.mutate())}
              >
                <RefreshCwIcon />
                {t("calendar.reissue")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onConfirm("off", () => remove.mutate())}
              >
                <XIcon />
                {t("calendar.turnOff")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {feed && (
        <div className="mt-3 flex flex-col gap-3 sm:pl-12">
          {shown && (
            <Subscribe
              url={shown}
              name={`Dues · ${choice.name}`}
              cloud={settings.reach === "public"}
              onDone={() => setFresh(null)}
            />
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex items-center gap-2.5 text-[13px]">
              <Switch
                checked={feed.amounts}
                disabled={busy}
                onCheckedChange={(amounts) => update.mutate({ amounts })}
              />
              <span>
                {t("calendar.amounts")}
                <span className="text-muted-foreground">
                  {" "}
                  · {t("calendar.amountsHint")}
                </span>
              </span>
            </label>
            <div className="flex items-center gap-2.5 text-[13px]">
              <span>{t("calendar.language")}</span>
              <LanguageSelect
                value={feed.locale}
                disabled={busy}
                onChange={(locale) => update.mutate({ locale })}
                label={t("calendar.language")}
                className="min-w-40"
              />
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

/* ------------------------------- Subscribe ------------------------------- */

/** The address, right after it was made, and one click into each app. */
function Subscribe({
  url,
  name,
  cloud,
  onDone,
}: {
  url: string
  name: string
  /** Whether services on the internet can reach this server. */
  cloud: boolean
  onDone: () => void
}) {
  const { t } = useI18n()
  const copy = useCopyText()
  const links = subscribeLinks(url, name)
  const open = (href: string) =>
    window.open(href, "_blank", "noopener,noreferrer")

  return (
    <div className="animate-in rounded-2xl bg-wash p-3 duration-200 fade-in-0">
      <SecretText value={url} className="bg-card" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          nativeButton={false}
          render={<a href={links.apple} />}
        >
          {t("calendar.apple")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!cloud}
          onClick={async () => {
            // The copy starts first, while this page has the focus; the tab
            // opens within the same click, so no popup blocker objects.
            // Never the address itself if it fails: a notification
            // outlives the panel.
            const copied = copy(url, { failed: t("calendar.copyFailed") })
            open(links.google)
            if (await copied)
              toast.success(t("calendar.googleCopied"), {
                description: t("calendar.googlePaste"),
                duration: 12_000,
              })
          }}
        >
          {t("calendar.google")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={!cloud}
            render={<Button size="sm" variant="outline" />}
          >
            {t("calendar.outlook")}
            <ChevronDownIcon className="-mr-0.5 opacity-60" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem onClick={() => open(links.outlookPersonal)}>
              {t("calendar.outlookPersonal")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open(links.outlookWork)}>
              {t("calendar.outlookWork")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <CopyButton
          value={url}
          label={t("calendar.copy")}
          variant="outline"
          secret
        >
          {t("calendar.copy")}
        </CopyButton>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="max-w-lg text-[12px] text-muted-foreground">
          {t("calendar.shownOnce")}
        </p>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t("calendar.done")}
        </Button>
      </div>
    </div>
  )
}
