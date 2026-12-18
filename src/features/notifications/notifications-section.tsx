import { LANGUAGES, type Locale } from "@shared/locales"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  BellIcon,
  BellOffIcon,
  LockIcon,
  ShareIcon,
  SquarePlusIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import { LEAD_DAYS, type LeadDays } from "@shared/notify"
import {
  Dot,
  ListRow,
  ListRows,
  Meta,
  RowIcon,
  SectionHead,
} from "@/components/app/settings-list"
import { Row, Rows } from "@/components/app/settings-rows"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import {
  browserTimeZone,
  TimeZonePicker,
} from "@/components/app/time-zone-picker"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { DeviceIcon, useAgo, useDeviceNames } from "@/features/account/labels"
import { useI18n } from "@/i18n"
import {
  api,
  type NotificationPrefs,
  type NotificationSettings,
} from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import {
  disablePush,
  enablePush,
  isAppleMobile,
  pushCapability,
  thisDevice,
} from "@/lib/push"
import { keys, useMe } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { ChannelsSection } from "./channels-section"

export const NOTIFICATIONS_KEY = keys.notifications

export function NotificationsSection() {
  const { t } = useI18n()
  const me = useMe()
  const userId = me.data?.user.id ?? ""
  const query = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: api.notifications,
  })
  // This browser's device when it gets this person's reminders; undefined
  // while that is being found out.
  const [deviceId, setDeviceId] = useState<string | null | undefined>()
  useEffect(() => {
    let alive = true
    if (userId) void thisDevice(userId).then((id) => alive && setDeviceId(id))
    return () => {
      alive = false
    }
  }, [userId])
  const data = query.data
  if (!data) return <div className="h-40" aria-busy />
  if (!data.available)
    return <Notice icon={<BellOffIcon />}>{t("notify.unavailable")}</Notice>
  // The server may have dropped this browser (signed out elsewhere, the
  // push service said it is gone): then it is off here too.
  const here = !!deviceId && data.devices.some((d) => d.id === deviceId)
  return (
    <div className="flex flex-col gap-10">
      <ThisDevice
        settings={data}
        userId={userId}
        deviceId={deviceId}
        setDeviceId={setDeviceId}
        here={here}
      />
      <ChannelsSection settings={data} />
      <Reminders
        prefs={data.prefs}
        hasDevices={data.devices.length > 0}
        here={deviceId === undefined ? undefined : here}
      />
      {data.workspaces.length > 0 && <Workspaces settings={data} />}
      {data.devices.length > 0 && (
        <Devices
          settings={data}
          deviceId={deviceId ?? null}
          onRemoveThisDevice={() => setDeviceId(null)}
        />
      )}
    </div>
  )
}

/* ------------------------------ This device ------------------------------ */

function ThisDevice({
  settings,
  userId,
  deviceId,
  setDeviceId,
  here,
}: {
  settings: Extract<NotificationSettings, { available: true }>
  userId: string
  deviceId: string | null | undefined
  setDeviceId: (id: string | null) => void
  here: boolean
}) {
  const { t, locale } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const capability = pushCapability()

  const refresh = () =>
    client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
  const enable = useMutation({
    mutationFn: () => enablePush(userId, settings.publicKey ?? "", locale),
    onSuccess: async (id) => {
      setDeviceId(id)
      await refresh()
      toast.success(t("notify.turnedOn"))
    },
    onError: (error) => {
      // Saying no to the prompt is a choice, not an error.
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "denied"
      )
        setDeviceId(null)
      else
        toast.error(
          errorText(error, {
            fallback: "notify.enableFailed",
            status: { 400: "notify.enableFailed" },
          })
        )
    },
  })
  const disable = useMutation({
    mutationFn: () => disablePush(deviceId),
    onSuccess: async () => {
      setDeviceId(null)
      await refresh()
      toast.success(t("notify.turnedOff"))
    },
  })
  const test = useTest()

  const state = !settings.publicKey
    ? "server-off"
    : (capability ?? (deviceId === undefined ? null : here ? "on" : "off"))

  return (
    <section>
      <SectionHead title={t("notify.thisDevice")} />
      {state === "server-off" ? (
        <Notice icon={<BellOffIcon />}>{t("notify.pushOff")}</Notice>
      ) : state === "install" ? (
        <InstallSteps />
      ) : state === "insecure" ? (
        <Notice icon={<LockIcon />}>{t("notify.insecure")}</Notice>
      ) : state === "unsupported" ? (
        <Notice icon={<BellOffIcon />}>{t("notify.unsupported")}</Notice>
      ) : state === "denied" ? (
        <Notice icon={<BellOffIcon />}>
          {isAppleMobile() ? t("notify.deniedIos") : t("notify.denied")}
        </Notice>
      ) : (
        <div className="flex flex-col gap-4 rounded-2xl card-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <RowIcon className={cn(state === "on" && "text-brand")}>
              {state === "on" ? <BellIcon /> : <BellOffIcon />}
            </RowIcon>
            <div className="min-w-0">
              <div className="text-[14px] font-medium">
                {state === "on" ? t("notify.onTitle") : t("notify.offTitle")}
              </div>
              <div className="text-[12.5px] text-muted-foreground">
                {state === "on" ? t("notify.onHint") : t("notify.offHint")}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            {state === "on" ? (
              <>
                <Button
                  variant="outline"
                  disabled={test.isPending}
                  onClick={() => deviceId && test.mutate(deviceId)}
                >
                  {t("notify.test")}
                </Button>
                <Button
                  variant="ghost"
                  disabled={disable.isPending}
                  onClick={() => disable.mutate()}
                >
                  {t("notify.turnOff")}
                </Button>
              </>
            ) : (
              <Button
                disabled={state === null || enable.isPending || !userId}
                onClick={() => enable.mutate()}
              >
                <BellIcon /> {t("notify.turnOn")}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function useTest() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.testPushDevice(id),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
      if (result.ok) toast.success(t("notify.testSent"))
      else
        toast.error(
          result.gone ? t("notify.testGone") : t("notify.testFailed"),
          { description: result.gone ? undefined : result.error }
        )
    },
    onError: (error) => toast.error(errorText(error, { read: true })),
  })
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl card-surface p-4">
      <RowIcon className="text-muted-foreground">{icon}</RowIcon>
      <p className="pt-2 text-[13px] text-text-2">{children}</p>
    </div>
  )
}

/** iPhone and iPad: push comes only to the Home Screen app. */
function InstallSteps() {
  const { t } = useI18n()
  const steps: [ReactNode, string][] = [
    [<ShareIcon key="share" />, t("notify.install.share")],
    [<SquarePlusIcon key="add" />, t("notify.install.add")],
    [<BellIcon key="bell" />, t("notify.install.open")],
  ]
  return (
    <div className="rounded-2xl card-surface p-4">
      <div className="text-[14px] font-medium">{t("notify.install.title")}</div>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
        {t("notify.install.hint")}
      </p>
      <ol className="mt-4 flex flex-col gap-3">
        {steps.map(([icon, text], i) => (
          <li key={i} className="flex items-center gap-3 text-[13.5px]">
            <RowIcon className="text-brand">{icon}</RowIcon>
            <span>
              <span className="text-muted-foreground tabular-nums">
                {i + 1}.{" "}
              </span>
              {text}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/* ------------------------------- Reminders ------------------------------- */

function useSavePrefs() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  return useMutation({
    mutationKey: keys.notificationPrefs,
    mutationFn: (patch: Partial<NotificationPrefs>) =>
      api.updateNotifications(patch),
    // A read in flight (the app start keeps the device current) must not
    // land over the change; the server's settings are read again after
    // every change, saved or not.
    onMutate: async (patch) => {
      await client.cancelQueries({ queryKey: NOTIFICATIONS_KEY })
      client.setQueryData<NotificationSettings>(NOTIFICATIONS_KEY, (data) =>
        data?.available ? { ...data, prefs: { ...data.prefs, ...patch } } : data
      )
    },
    onSuccess: () => toast.success(t("form.saved")),
    onError: (error) => toast.error(errorText(error)),
    onSettled: () => client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  })
}

const hourFormats = new Map<Locale, Intl.DateTimeFormat>()

function hourFormatFor(locale: Locale): Intl.DateTimeFormat {
  let format = hourFormats.get(locale)
  if (!format) {
    format = new Intl.DateTimeFormat(LANGUAGES[locale].intl, {
      hour: "numeric",
      minute: "2-digit",
    })
    hourFormats.set(locale, format)
  }
  return format
}

function Reminders({
  prefs,
  hasDevices,
  here,
}: {
  prefs: NotificationPrefs
  hasDevices: boolean
  /**
   * This browser gets the reminders, so "automatic" may take its zone;
   * undefined while that is being found out.
   */
  here: boolean | undefined
}) {
  const { t, locale } = useI18n()
  const save = useSavePrefs()
  const deviceZone = useMemo(() => browserTimeZone(), [])
  // Automatic with no device yet: the first browser turned on sets the
  // zone, so show this browser's rather than the stored default.
  const zone = prefs.timeZoneAuto && !hasDevices ? deviceZone : prefs.timeZone
  // What "Same as device" would mean if picked now. Unknown when this
  // browser has no reminders but others do: the next of them opened
  // brings its zone.
  const autoZone = prefs.timeZoneAuto
    ? zone
    : here || !hasDevices
      ? deviceZone
      : undefined
  const hours = useMemo(() => {
    const format = hourFormatFor(locale)
    return Array.from({ length: 24 }, (_, hour) => ({
      value: String(hour),
      label: format.format(new Date(2000, 0, 1, hour)),
    }))
  }, [locale])
  const ahead = (n: LeadDays) =>
    n === 0 ? t("notify.ahead.none") : t("notify.ahead.days", { count: n })

  return (
    <section>
      <SectionHead
        title={t("notify.reminders")}
        hint={t("notify.remindersHint")}
      />
      <Rows>
        <Row label={t("notify.ahead")} hint={t("notify.aheadHint")}>
          <Select
            value={String(prefs.leadDays)}
            onValueChange={(v) =>
              save.mutate({ leadDays: Number(v) as LeadDays })
            }
          >
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue>{ahead(prefs.leadDays)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {LEAD_DAYS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {ahead(n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label={t("notify.onTheDay")} hint={t("notify.onTheDayHint")}>
          <Switch
            checked={prefs.onTheDay}
            onCheckedChange={(v) => save.mutate({ onTheDay: v })}
          />
        </Row>
        <Row label={t("notify.overdue")} hint={t("notify.overdueHint")}>
          <Switch
            checked={prefs.overdue}
            onCheckedChange={(v) => save.mutate({ overdue: v })}
          />
        </Row>
        <Row label={t("notify.time")} hint={t("notify.timeHint")}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={String(prefs.hour)}
              onValueChange={(v) => save.mutate({ hour: Number(v) })}
            >
              <SelectTrigger className="w-full sm:w-28">
                <SelectValue>
                  {hours.find((h) => h.value === String(prefs.hour))?.label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {hours.map((h) => (
                  <SelectItem key={h.value} value={h.value}>
                    {h.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <TimeZonePicker
              value={zone}
              onChange={(zone) =>
                save.mutate({ timeZone: zone, timeZoneAuto: false })
              }
              automatic={{
                active: prefs.timeZoneAuto,
                zone: autoZone,
                disabled: !prefs.timeZoneAuto && here === undefined,
                onPick: () => {
                  if (prefs.timeZoneAuto) return
                  // This browser's zone goes along when it is the one
                  // that counts: it gets reminders, or no browser does.
                  save.mutate(
                    here || !hasDevices
                      ? { timeZone: deviceZone, timeZoneAuto: true }
                      : { timeZoneAuto: true }
                  )
                },
              }}
              className="sm:w-72"
            />
          </div>
        </Row>
        <Row label={t("notify.details")} hint={t("notify.detailsHint")}>
          <Switch
            checked={prefs.details}
            onCheckedChange={(v) => save.mutate({ details: v })}
          />
        </Row>
      </Rows>
    </section>
  )
}

/* ------------------------------ Workspaces ------------------------------- */

function Workspaces({
  settings,
}: {
  settings: Extract<NotificationSettings, { available: true }>
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const set = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.notifyWorkspace(id, enabled),
    onMutate: ({ id, enabled }) => {
      client.setQueryData<NotificationSettings>(NOTIFICATIONS_KEY, (data) =>
        data?.available
          ? {
              ...data,
              workspaces: data.workspaces.map((w) =>
                w.id === id ? { ...w, enabled } : w
              ),
            }
          : data
      )
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
      toast.error(errorText(error))
    },
  })
  const reveal = useReveal(settings.workspaces, { initial: 10, step: 20 })
  return (
    <section>
      <SectionHead
        title={t("notify.workspaces")}
        hint={t("notify.workspacesHint")}
      />
      <ListRows>
        {reveal.visible.map((w, i) => (
          <ListRow
            key={w.id}
            className={freshRow(reveal, i)}
            title={<span className="truncate">{w.name}</span>}
            trailing={
              <Switch
                checked={w.enabled}
                aria-label={w.name}
                onCheckedChange={(enabled) => set.mutate({ id: w.id, enabled })}
              />
            }
          >
            <Meta>{t(`workspace.role.${w.role}`)}</Meta>
          </ListRow>
        ))}
        <ShowMore reveal={reveal} />
      </ListRows>
    </section>
  )
}

/* -------------------------------- Devices -------------------------------- */

function Devices({
  settings,
  deviceId: mine,
  onRemoveThisDevice,
}: {
  settings: Extract<NotificationSettings, { available: true }>
  deviceId: string | null
  onRemoveThisDevice: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const names = useDeviceNames()
  const { ago, day } = useAgo()
  const client = useQueryClient()
  const test = useTest()
  const remove = useMutation({
    mutationFn: (id: string) =>
      id === mine ? disablePush(id) : api.removePushDevice(id),
    onSuccess: (_, id) => {
      if (id === mine) onRemoveThisDevice()
      void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
      toast.success(t("notify.deviceRemoved"))
    },
    onError: (error) => toast.error(errorText(error)),
  })

  return (
    <section>
      <SectionHead title={t("notify.devices")} hint={t("notify.devicesHint")} />
      <ListRows>
        {settings.devices.map((d) => (
          <ListRow
            key={d.id}
            icon={
              <RowIcon>
                <DeviceIcon device={d.device} />
              </RowIcon>
            }
            title={
              <>
                <span className="truncate">{names.full(d.device)}</span>
                {d.id === mine && (
                  <span className="shrink-0 rounded-full bg-brand/12 px-2 py-px text-[11.5px] font-medium text-brand">
                    {t("security.thisDevice")}
                  </span>
                )}
              </>
            }
            trailing={
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={test.isPending}
                  onClick={() => test.mutate(d.id)}
                >
                  {t("notify.testShort")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(d.id)}
                >
                  {t("notify.remove")}
                </Button>
              </div>
            }
          >
            <Meta>
              <span>{t("notify.addedOn", { date: day(d.createdAt) })}</span>
              {d.lastSuccessAt && (
                <>
                  <Dot />
                  <span>
                    {t("notify.lastDelivered", { when: ago(d.lastSuccessAt) })}
                  </span>
                </>
              )}
            </Meta>
            {d.failures > 0 && d.lastError && (
              <Meta className="text-warning">
                <TriangleAlertIcon className="size-3.5" />
                <span className="truncate">
                  {t("notify.failing", { count: d.failures })}
                </span>
              </Meta>
            )}
          </ListRow>
        ))}
      </ListRows>
    </section>
  )
}
