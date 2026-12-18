import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ChevronRightIcon,
  KeyRoundIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SendIcon,
  ShieldAlertIcon,
  Trash2Icon,
  TriangleAlertIcon,
  WandSparklesIcon,
  WebhookIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import {
  MAX_CHANNELS,
  NTFY_PRIORITIES,
  type ChannelError,
  type ChannelKind,
  type ChannelView,
  type TelegramChat,
} from "@shared/channels"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { SecretOnce } from "@/components/app/secret-once"
import {
  Dot,
  ListRow,
  ListRows,
  Meta,
  RowIcon,
  SectionHead,
} from "@/components/app/settings-list"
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { DialogFooter } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useAgo } from "@/features/account/labels"
import { channelEdit } from "@/features/notifications/channel-edit"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, ApiError, type NotificationSettings } from "@/lib/api"
import { errorMessageKey, useErrorText } from "@/lib/errors"
import { workspaceSession } from "@/lib/workspace"
import { cn } from "@/lib/utils"

/**
 * Settings → Notifications → Channels: the same daily digest in ntfy,
 * Telegram, Home Assistant or any webhook. Works where Web Push cannot (a
 * server without HTTPS, a browser without push).
 */

const KEY = ["notifications"] as const
const KINDS: ChannelKind[] = ["ntfy", "telegram", "homeassistant", "webhook"]
const BRAND: Partial<Record<ChannelKind, string>> = {
  ntfy: "ntfy",
  telegram: "telegram",
  homeassistant: "homeassistant",
}

type Settings = Extract<NotificationSettings, { available: true }>

export function ChannelsSection({ settings }: { settings: Settings }) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<
    { kind: ChannelKind } | { channel: ChannelView; turnOn?: boolean } | null
  >(null)
  const channels = settings.channels
  if (!channels) return null
  const full = channels.length >= MAX_CHANNELS
  return (
    <section>
      <SectionHead
        title={t("channels.title")}
        hint={t("channels.hint")}
        action={
          channels.length > 0 &&
          !full && (
            <Button
              variant="outline"
              onClick={() => setEditing({ kind: "ntfy" })}
            >
              <PlusIcon />
              {t("channels.add")}
            </Button>
          )
        }
      />
      {channels.length === 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setEditing({ kind })}
              className="group flex items-center gap-3 rounded-2xl card-surface p-3.5 text-left transition-colors hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              <RowIcon>
                <KindIcon kind={kind} />
              </RowIcon>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">
                  {t(`channels.kind.${kind}` as MessageKey)}
                </span>
                <span className="block text-[12.5px] text-muted-foreground">
                  {t(`channels.kind.${kind}Hint` as MessageKey)}
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          ))}
        </div>
      ) : (
        <ListRows>
          {channels.map((c) => (
            <ChannelRow
              key={c.id}
              channel={c}
              onEdit={(turnOn) => setEditing({ channel: c, turnOn })}
            />
          ))}
        </ListRows>
      )}
      {editing && (
        <ChannelDialog
          key={"channel" in editing ? editing.channel.id : "new"}
          start={editing}
          settings={settings}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

/** The service's own mark, drawn in the current text color. */
function KindIcon({ kind }: { kind: ChannelKind }) {
  const brand = BRAND[kind]
  if (!brand) return <WebhookIcon strokeWidth={1.8} />
  return (
    <span
      className="size-[17px] bg-current"
      style={{
        maskImage: `url(/api/icons/${brand}.svg)`,
        WebkitMaskImage: `url(/api/icons/${brand}.svg)`,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    />
  )
}

/** A failure in the person's words, with the other side's own when given. */
function useChannelErrorText() {
  const { t } = useI18n()
  return (error: ChannelError) => {
    const reason = t(`channels.error.${error.code}` as MessageKey, {
      status: error.status ?? "",
    })
    return error.detail ? `${reason} (${error.detail})` : reason
  }
}

function useTestChannel() {
  const { t } = useI18n()
  const message = useErrorText()
  const errorText = useChannelErrorText()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.testChannel(id),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: KEY })
      if (result.ok) toast.success(t("channels.testSent"))
      else
        toast.error(t("channels.testFailed"), {
          description: errorText(result.error),
        })
    },
    onError: (error) => toast.error(message(error, { read: true })),
  })
}

/* --------------------------------- A row --------------------------------- */

function ChannelRow({
  channel: c,
  onEdit,
}: {
  channel: ChannelView
  /** `turnOn`: opened by the switch, so saving also turns it on. */
  onEdit: (turnOn?: boolean) => void
}) {
  const { t } = useI18n()
  const message = useErrorText()
  const { ago } = useAgo()
  const client = useQueryClient()
  const errorText = useChannelErrorText()
  const test = useTestChannel()
  const [confirm, setConfirm] = useState<"remove" | "rotate" | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const on = c.enabled && !c.pausedAt

  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.updateChannel(c.id, { enabled }),
    onMutate: (enabled) => {
      client.setQueryData<NotificationSettings>(KEY, (data) =>
        data?.available && data.channels
          ? {
              ...data,
              channels: data.channels.map((x) =>
                x.id === c.id
                  ? {
                      ...x,
                      enabled,
                      ...(enabled ? { pausedAt: null, pauseReason: null } : {}),
                    }
                  : x
              ),
            }
          : data
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
    onError: (error) => toast.error(message(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.removeChannel(c.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: KEY })
      toast.success(t("channels.removed", { name: c.name }))
    },
    onError: (error) => toast.error(message(error)),
  })
  const rotate = useMutation({
    mutationFn: () => api.rotateChannelSecret(c.id),
    onSuccess: (made) => {
      setSecret(made.signingSecret)
      // A new revision: the next edit must be made on it.
      void client.invalidateQueries({ queryKey: KEY })
    },
    onError: (error) => toast.error(message(error)),
  })

  const paused = !!c.pausedAt
  return (
    <ListRow
      icon={
        <RowIcon className={cn(!on && "text-muted-foreground")}>
          <KindIcon kind={c.kind} />
        </RowIcon>
      }
      title={
        <>
          <span className="truncate">{c.name}</span>
          {paused ? (
            <span className="shrink-0 rounded-full bg-warning/12 px-2 py-px text-[11.5px] font-medium text-warning">
              {t("channels.attention")}
            </span>
          ) : (
            !c.enabled && (
              <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11.5px] font-normal text-muted-foreground">
                {t("channels.off")}
              </span>
            )
          )}
        </>
      }
      trailing={
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="hidden sm:inline-flex"
            disabled={test.isPending}
            onClick={() => test.mutate(c.id)}
          >
            {t("channels.test")}
          </Button>
          <Switch
            checked={on}
            // Credentials that no longer open are entered again first,
            // and saving them turns the channel on.
            onCheckedChange={(v) =>
              v && c.unreadable ? onEdit(true) : toggle.mutate(v)
            }
            aria-label={t("channels.toggle", { name: c.name })}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("channels.optionsFor", { name: c.name })}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                className="sm:hidden"
                onClick={() => test.mutate(c.id)}
              >
                <SendIcon />
                {t("channels.sendTest")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onEdit()}>
                <PencilIcon />
                {t("channels.edit")}
              </DropdownMenuItem>
              {c.kind === "webhook" && (
                <DropdownMenuItem onClick={() => setConfirm("rotate")}>
                  <KeyRoundIcon />
                  {t("channels.rotate")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setConfirm("remove")}
              >
                <Trash2Icon />
                {t("channels.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <AlertDialog
            open={confirm !== null}
            onOpenChange={(open) => !open && setConfirm(null)}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {confirm === "rotate"
                    ? t("channels.rotateTitle")
                    : t("channels.removeTitle", { name: c.name })}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {confirm === "rotate"
                    ? t("channels.rotateHint")
                    : t("channels.removeHint")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  variant={confirm === "remove" ? "destructive" : "default"}
                  onClick={() =>
                    confirm === "rotate" ? rotate.mutate() : remove.mutate()
                  }
                >
                  {confirm === "rotate"
                    ? t("channels.rotate")
                    : t("channels.remove")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {secret && (
            <ResponsiveDialog
              open
              onOpenChange={(open) => !open && setSecret(null)}
              dismissible={false}
              title={t("channels.secretTitle")}
              description={t("channels.secretHint")}
            >
              <SecretOnce
                secret={secret}
                copyLabel={t("channels.copySecret")}
                onDone={() => setSecret(null)}
              />
            </ResponsiveDialog>
          )}
        </div>
      }
    >
      <Meta>
        <span>{t(`channels.kind.${c.kind}` as MessageKey)}</span>
        {c.target && (
          <>
            <Dot />
            <span className="min-w-0 truncate font-mono text-[11.5px]">
              {c.target}
            </span>
          </>
        )}
      </Meta>
      <Meta>
        <span>
          {c.lastSuccessAt
            ? t("channels.lastSent", { when: ago(c.lastSuccessAt) })
            : t("channels.neverSent")}
        </span>
      </Meta>
      {paused && c.pauseReason && (
        <Note tone="warning">
          {t(`channels.paused.${c.pauseReason}` as MessageKey)}
        </Note>
      )}
      {c.lastError && (paused || c.failures > 0) && (
        <Note tone={paused ? "muted" : "warning"}>
          {errorText(c.lastError)}
        </Note>
      )}
    </ListRow>
  )
}

/** A meta line that may wrap, its icon kept by the first line. */
function Note({
  tone,
  children,
}: {
  tone: "warning" | "muted"
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "mt-0.5 flex items-start gap-1.5 text-[12.5px]",
        tone === "warning" ? "text-warning" : "pl-5 text-muted-foreground"
      )}
    >
      {tone === "warning" && (
        <TriangleAlertIcon className="mt-[3px] size-3.5 shrink-0" />
      )}
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}

/* ------------------------------ Add and edit ----------------------------- */

type Form = {
  name: string
  server: string
  topic: string
  priority: string
  markdown: boolean
  chatId: string
  threadId: string
  url: string
  token: string
  botToken: string
  signingSecret: string
  /** ntfy: remove the saved token (a server without one). */
  removeToken: boolean
}

function randomTopic() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  const abc = "abcdefghijkmnpqrstuvwxyz23456789"
  return `dues-${Array.from(bytes, (b) => abc[b % abc.length]).join("")}`
}

function ChannelDialog({
  start,
  settings,
  onClose,
}: {
  start: { kind: ChannelKind } | { channel: ChannelView; turnOn?: boolean }
  settings: Settings
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const message = useErrorText()
  const client = useQueryClient()
  const errorText = useChannelErrorText()
  const editing = "channel" in start ? start.channel : null
  const turnOn = "channel" in start && !!start.turnOn
  const [kind, setKind] = useState<ChannelKind>(
    editing?.kind ?? ("kind" in start ? start.kind : "ntfy")
  )
  const kindName = (k: ChannelKind) => t(`channels.kind.${k}` as MessageKey)
  const [form, setForm] = useState<Form>(() => ({
    name: editing?.name ?? kindName(kind),
    server: editing?.config.server ?? "https://ntfy.sh",
    // A topic that can no longer be read is entered again, not invented.
    topic: editing ? (editing.config.topic ?? "") : randomTopic(),
    priority: String(editing?.config.priority ?? 3),
    markdown: editing?.config.markdown ?? false,
    chatId: editing?.config.chatId ?? "",
    threadId: editing?.config.threadId ? String(editing.config.threadId) : "",
    url: "",
    token: "",
    botToken: "",
    signingSecret: "",
    removeToken: false,
  }))
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }))
  const [pending, setPending] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const [open, setOpen] = useState(true)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const close = () => {
    setOpen(false)
    onClose()
  }

  // A new kind keeps a name the person typed, else takes the kind's.
  const pick = (next: ChannelKind) => {
    if (form.name === kindName(kind)) set("name", kindName(next))
    setKind(next)
  }

  const config = () => {
    if (kind === "ntfy")
      return {
        server: form.server.trim() || "https://ntfy.sh",
        topic: form.topic.trim(),
        priority: Number(form.priority) as 1 | 2 | 3 | 4 | 5,
        markdown: form.markdown,
      }
    if (kind === "telegram")
      return {
        chatId: form.chatId.trim(),
        ...(form.threadId.trim() ? { threadId: Number(form.threadId) } : {}),
      }
    return {}
  }
  /** Only what was typed: an empty credential keeps the saved one. */
  const secrets = () => {
    const out: Record<string, string | null> = {}
    if ((kind === "webhook" || kind === "homeassistant") && form.url.trim())
      out.url = form.url.trim()
    if (kind === "webhook" && form.signingSecret.trim())
      out.signingSecret = form.signingSecret.trim()
    if (kind === "ntfy" && form.token.trim()) out.token = form.token.trim()
    else if (kind === "ntfy" && form.removeToken) out.token = null
    if (kind === "telegram" && form.botToken.trim())
      out.botToken = form.botToken.trim()
    return out
  }

  const submit = async () => {
    // The session the save was made in: an answer that comes back in
    // another one (someone else signed in meanwhile) says and reads nothing.
    const place = workspaceSession()
    const gone = () => workspaceSession() !== place
    setPending(true)
    try {
      if (editing) {
        const updated = await api.updateChannel(
          editing.id,
          channelEdit(
            editing,
            {
              kind,
              name: form.name.trim(),
              config: config(),
              secrets: secrets(),
            },
            turnOn
          )
        )
        await client.invalidateQueries({ queryKey: KEY })
        if (gone()) return
        toast.success(t("form.saved"))
        // A webhook whose secret had to be made again shows it, once.
        if (updated.signingSecret && alive.current)
          setSecret(updated.signingSecret)
        else close()
        return
      }
      const made = await api.createChannel({
        kind,
        name: form.name.trim(),
        config: config(),
        // Nothing to remove on a new channel: only values.
        secrets: secrets() as Record<string, string>,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale,
      })
      await client.invalidateQueries({ queryKey: KEY })
      if (gone()) return
      // The first message right away: the person sees it work, or why not.
      void api.testChannel(made.channel.id).then(
        (result) =>
          gone()
            ? undefined
            : result.ok
              ? toast.success(t("channels.addedTested"))
              : toast.error(t("channels.addedFailed"), {
                  description: errorText(result.error),
                }),
        () => undefined
      )
      if (made.signingSecret && alive.current) setSecret(made.signingSecret)
      else close()
    } catch (error) {
      if (gone()) return
      // Changed elsewhere meanwhile: the form is closed, to be opened again
      // on what the channel is now. Other refusals keep it, with their
      // words.
      if (
        editing &&
        error instanceof ApiError &&
        error.status === 409 &&
        errorMessageKey(error) === "error.changedMeanwhile"
      ) {
        toast.error(t("channels.changedElsewhere"))
        // Closed once the list holds the current channel (the form stays
        // pending meanwhile), so opening it again starts from that.
        // Fetched here, not through the query (which pauses offline): only
        // a list actually loaded into the cache closes the form; otherwise
        // it stays open and saving again tries once more.
        await api.notifications().then(
          (fresh) => {
            // Not into the cache of a session begun meanwhile.
            if (gone()) return
            client.setQueryData(KEY, fresh)
            close()
          },
          () => undefined
        )
        return
      }
      toast.error(message(error))
    } finally {
      if (alive.current) setPending(false)
    }
  }

  // A saved credential that no longer opens must be entered again.
  const saved = !!editing && !editing.unreadable
  const required =
    kind === "ntfy"
      ? !!form.topic.trim()
      : kind === "telegram"
        ? !!form.chatId.trim() && (saved || !!form.botToken.trim())
        : saved || !!form.url.trim()
  const workspaces = settings.workspaces.filter((w) => w.enabled).length

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => !next && !pending && close()}
      dismissible={!secret}
      title={
        secret
          ? t("channels.secretTitle")
          : editing
            ? t("channels.editTitle", { name: editing.name })
            : t("channels.addTitle")
      }
      description={
        secret
          ? t("channels.secretHint")
          : editing
            ? undefined
            : t("channels.addHint")
      }
    >
      {secret ? (
        <SecretOnce
          secret={secret}
          copyLabel={t("channels.copySecret")}
          onDone={close}
        />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <FieldGroup className="gap-5">
            {!editing && (
              <Field>
                <FieldLabel>{t("channels.kind")}</FieldLabel>
                <RadioGroup
                  value={kind}
                  onValueChange={(v) => pick(v as ChannelKind)}
                  className="grid grid-cols-2 gap-2"
                >
                  {KINDS.map((k) => (
                    <label
                      key={k}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-lg border border-foreground/12 px-3 py-2.5 transition-colors hover:bg-wash",
                        kind === k && "border-foreground/30 bg-wash"
                      )}
                    >
                      <RadioGroupItem value={k} className="sr-only" />
                      <span className="flex size-5 items-center justify-center [&>svg]:size-[17px]">
                        <KindIcon kind={k} />
                      </span>
                      <span className="min-w-0 text-[13.5px] leading-tight font-medium">
                        {kindName(k)}
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="channel-name">
                {t("channels.name")}
              </FieldLabel>
              <Input
                id="channel-name"
                value={form.name}
                maxLength={60}
                onChange={(e) => set("name", e.target.value)}
                required
              />
            </Field>
            {editing?.unreadable && (
              <p className="flex gap-2 rounded-lg bg-warning/10 px-3 py-2.5 text-[12.5px] text-warning">
                <TriangleAlertIcon className="mt-px size-4 shrink-0" />
                <span>{t("channels.reenter")}</span>
              </p>
            )}
            {kind === "ntfy" && (
              <NtfyFields form={form} set={set} editing={editing} />
            )}
            {kind === "telegram" && (
              <TelegramFields form={form} set={set} editing={editing} />
            )}
            {kind === "homeassistant" && (
              <HomeAssistantFields form={form} set={set} editing={editing} />
            )}
            {kind === "webhook" && (
              <WebhookFields form={form} set={set} editing={editing} />
            )}
            <p className="flex gap-2 rounded-lg bg-wash px-3 py-2.5 text-[12.5px] text-text-2">
              <ShieldAlertIcon className="mt-px size-4 shrink-0 text-muted-foreground" />
              <span>
                {settings.prefs.details
                  ? t("channels.privacyDetails", {
                      count: workspaces,
                      service: kindName(kind),
                    })
                  : t("channels.privacyQuiet", { service: kindName(kind) })}
              </span>
            </p>
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="secondary"
              onClick={close}
              disabled={pending}
            >
              {t("action.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={pending || !form.name.trim() || !required}
            >
              {turnOn
                ? t("channels.saveTurnOn")
                : editing
                  ? t("action.save")
                  : t("channels.addSubmit")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </ResponsiveDialog>
  )
}

type FieldsProps = {
  form: Form
  set: <K extends keyof Form>(key: K, value: Form[K]) => void
  editing: ChannelView | null
}

/** A credential field: empty when editing means "keep the saved one". */
function SecretInput({
  id,
  value,
  onChange,
  saved,
  placeholder,
  address,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  saved: boolean
  placeholder?: string
  /** An address is shown while typed (it is pasted and checked by eye). */
  address?: boolean
}) {
  const { t } = useI18n()
  return (
    <Input
      id={id}
      type={address ? "url" : "password"}
      autoComplete="off"
      spellCheck={false}
      value={value}
      placeholder={saved ? t("channels.savedSecret") : placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="font-mono text-[13px]"
    />
  )
}

function NtfyFields({ form, set, editing }: FieldsProps) {
  const { t } = useI18n()
  const publicServer = /^https:\/\/ntfy\.sh\/?$/.test(form.server.trim())
  return (
    <>
      <Field>
        <FieldLabel htmlFor="ntfy-server">
          {t("channels.ntfy.server")}
        </FieldLabel>
        <Input
          id="ntfy-server"
          inputMode="url"
          value={form.server}
          onChange={(e) => set("server", e.target.value)}
          placeholder="https://ntfy.sh"
        />
        <FieldDescription>{t("channels.ntfy.serverHint")}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="ntfy-topic">{t("channels.ntfy.topic")}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="ntfy-topic"
            value={form.topic}
            onChange={(e) => set("topic", e.target.value)}
            className="font-mono text-[13px]"
            spellCheck={false}
            required
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => set("topic", randomTopic())}
            aria-label={t("channels.ntfy.generate")}
          >
            <WandSparklesIcon />
            <span className="hidden sm:inline">
              {t("channels.ntfy.generate")}
            </span>
          </Button>
        </div>
        <FieldDescription>
          {publicServer
            ? t("channels.ntfy.topicPublicHint")
            : t("channels.ntfy.topicHint")}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="ntfy-token">{t("channels.ntfy.token")}</FieldLabel>
        <div className="flex gap-2">
          <SecretInput
            id="ntfy-token"
            value={form.token}
            onChange={(v) => {
              set("token", v)
              set("removeToken", false)
            }}
            saved={!!editing?.secrets.token && !form.removeToken}
            placeholder="tk_…"
          />
          {editing?.secrets.token && !form.removeToken && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                set("token", "")
                set("removeToken", true)
              }}
            >
              {t("channels.ntfy.removeToken")}
            </Button>
          )}
        </div>
        <FieldDescription>{t("channels.ntfy.tokenHint")}</FieldDescription>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ntfy-priority">
            {t("channels.ntfy.priority")}
          </FieldLabel>
          <Select
            value={form.priority}
            onValueChange={(v) => v && set("priority", v)}
            items={NTFY_PRIORITIES.map((p) => ({
              value: String(p),
              label: t(`channels.ntfy.priority.${p}` as MessageKey),
            }))}
          >
            <SelectTrigger id="ntfy-priority" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NTFY_PRIORITIES.map((p) => (
                <SelectItem key={p} value={String(p)}>
                  {t(`channels.ntfy.priority.${p}` as MessageKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="ntfy-markdown">
            {t("channels.ntfy.markdown")}
          </FieldLabel>
          <div className="flex h-9 items-center">
            <Switch
              id="ntfy-markdown"
              checked={form.markdown}
              onCheckedChange={(v) => set("markdown", v)}
            />
          </div>
        </Field>
      </div>
    </>
  )
}

function TelegramFields({ form, set, editing }: FieldsProps) {
  const { t } = useI18n()
  const message = useErrorText()
  const errorText = useChannelErrorText()
  const [found, setFound] = useState<{
    bot: string
    chats: TelegramChat[]
  } | null>(null)
  const lookup = useMutation({
    mutationFn: () =>
      api.findTelegramChats(
        form.botToken.trim() || !editing
          ? { token: form.botToken.trim() }
          : { channelId: editing.id }
      ),
    onSuccess: (result) => {
      if (!result.ok) {
        setFound(null)
        toast.error(t("channels.telegram.lookupFailed"), {
          description:
            result.error.code === "conflict"
              ? t("channels.telegram.webhookSet")
              : errorText(result.error),
        })
        return
      }
      setFound({ bot: result.bot.username, chats: result.chats })
      if (result.chats.length === 1) set("chatId", result.chats[0].id)
    },
    onError: (error) => toast.error(message(error, { read: true })),
  })
  const canLookup = !!form.botToken.trim() || !!editing?.secrets.botToken
  return (
    <>
      <Field>
        <FieldLabel htmlFor="tg-token">
          {t("channels.telegram.token")}
        </FieldLabel>
        <SecretInput
          id="tg-token"
          value={form.botToken}
          onChange={(v) => set("botToken", v)}
          saved={!!editing?.secrets.botToken}
          placeholder="123456789:AA…"
        />
        <FieldDescription>{t("channels.telegram.tokenHint")}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="tg-chat">{t("channels.telegram.chat")}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="tg-chat"
            value={form.chatId}
            onChange={(e) => set("chatId", e.target.value)}
            className="font-mono text-[13px]"
            placeholder="123456789"
            spellCheck={false}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!canLookup || lookup.isPending}
            onClick={() => lookup.mutate()}
          >
            {t("channels.telegram.find")}
          </Button>
        </div>
        <FieldDescription>
          {found
            ? found.chats.length
              ? t("channels.telegram.pick", { bot: found.bot })
              : t("channels.telegram.none", { bot: found.bot })
            : t("channels.telegram.chatHint")}
        </FieldDescription>
        {found && found.chats.length > 0 && (
          <RadioGroup
            value={form.chatId}
            onValueChange={(v) => set("chatId", v as string)}
            className="mt-1 gap-1.5"
          >
            {found.chats.map((chat) => (
              <label
                key={chat.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border border-foreground/12 px-3 py-2 transition-colors hover:bg-wash",
                  form.chatId === chat.id && "border-foreground/30 bg-wash"
                )}
              >
                <RadioGroupItem value={chat.id} />
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {chat.title}
                </span>
                <span className="shrink-0 text-[12px] text-muted-foreground">
                  {t(`channels.telegram.type.${chat.type}` as MessageKey)}
                </span>
              </label>
            ))}
          </RadioGroup>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor="tg-thread">
          {t("channels.telegram.thread")}
        </FieldLabel>
        <Input
          id="tg-thread"
          inputMode="numeric"
          value={form.threadId}
          onChange={(e) => set("threadId", e.target.value.replace(/\D/g, ""))}
          className="w-full font-mono text-[13px] sm:w-40"
        />
        <FieldDescription>{t("channels.telegram.threadHint")}</FieldDescription>
      </Field>
    </>
  )
}

const HA_EXAMPLE = `triggers:
  - trigger: webhook
    webhook_id: dues-renewals
    allowed_methods: [POST]
    local_only: true
actions:
  - action: notify.notify
    data:
      title: "{{ trigger.json.data.title }}"
      message: "{{ trigger.json.data.body }}"`

function HomeAssistantFields({ form, set, editing }: FieldsProps) {
  const { t } = useI18n()
  return (
    <Field>
      <FieldLabel htmlFor="ha-url">{t("channels.ha.url")}</FieldLabel>
      <SecretInput
        id="ha-url"
        value={form.url}
        onChange={(v) => set("url", v)}
        saved={!!editing?.secrets.url}
        placeholder="http://homeassistant.local:8123/api/webhook/dues-renewals"
        address
      />
      <FieldDescription>{t("channels.ha.urlHint")}</FieldDescription>
      <Example label={t("channels.ha.example")}>{HA_EXAMPLE}</Example>
    </Field>
  )
}

const WEBHOOK_EXAMPLE = `{
  "type": "reminders.digest",
  "version": 1,
  "timestamp": "2026-11-28T09:00:00.000Z",
  "data": {
    "title": "Claude · in 2 days",
    "body": "Renews automatically: $20",
    "url": "https://dues.example.com/services/…",
    "day": "2026-11-28",
    "locale": "en",
    "details": true,
    "counts": { "total": 1, "overdue": 0, "today": 0, "upcoming": 1 },
    "reminders": [{
      "key": "upcoming:…:2026-11-30",
      "kind": "upcoming",
      "service": "Claude",
      "account": "Main",
      "dueOn": "2026-11-30",
      "daysLeft": 2,
      "amount": "20.00",
      "amountMinor": 2000,
      "currency": "USD",
      "renewal": "auto",
      "workspace": "Personal",
      "url": "https://dues.example.com/services/…"
    }]
  }
}`

function WebhookFields({ form, set, editing }: FieldsProps) {
  const { t } = useI18n()
  return (
    <>
      <Field>
        <FieldLabel htmlFor="hook-url">{t("channels.webhook.url")}</FieldLabel>
        <SecretInput
          id="hook-url"
          value={form.url}
          onChange={(v) => set("url", v)}
          saved={!!editing?.secrets.url}
          placeholder="https://n8n.example.com/webhook/…"
          address
        />
        <FieldDescription>{t("channels.webhook.urlHint")}</FieldDescription>
      </Field>
      {!editing && (
        <Field>
          <FieldLabel htmlFor="hook-secret">
            {t("channels.webhook.secret")}
          </FieldLabel>
          <SecretInput
            id="hook-secret"
            value={form.signingSecret}
            onChange={(v) => set("signingSecret", v)}
            saved={false}
            placeholder="whsec_…"
          />
          <FieldDescription>
            {t("channels.webhook.secretHint")}
          </FieldDescription>
        </Field>
      )}
      <Example label={t("channels.webhook.example")}>{WEBHOOK_EXAMPLE}</Example>
    </>
  )
}

function Example({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Collapsible className="mt-1">
      <CollapsibleTrigger className="group flex items-center gap-1 text-[12.5px] font-medium text-text-2 hover:text-foreground">
        <ChevronRightIcon className="size-3.5 transition-transform group-data-[panel-open]:rotate-90" />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-wash p-3 font-mono text-[11.5px] leading-relaxed">
          {children}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  )
}
