import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CirclePauseIcon,
  CirclePlayIcon,
  KeyRoundIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import { ChoiceSelect } from "@/components/app/choice-select"
import { CodeBlock } from "@/components/app/code-block"
import { CopyButton } from "@/components/app/copy-button"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { SecretOnce } from "@/components/app/secret-once"
import { Segmented } from "@/components/app/segmented"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { SectionHead } from "@/components/app/settings-list"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useAgo } from "@/features/account/labels"
import { useIsMobile } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, type ApiToken, type TokenScope } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useCanEdit, useMe, useServerInfo } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { currentWorkspace, workspaceSession } from "@/lib/workspace"
import { ACCESS, ACCESS_ORDER, accessOf, type Access } from "./access"
import { ConnectedApps } from "./connected-apps"

const EXPIRY = ["30", "90", "365", "never"] as const
type Expiry = (typeof EXPIRY)[number]

/** Where a token goes, and what such a token needs by default. */
type Client = "claude" | "codex" | "cursor" | "mcp" | "script" | "iphone"
const CLIENT_PRESET: Record<
  Client,
  { name: string; access: Access; expiry: Expiry }
> = {
  claude: { name: "Claude Code", access: "agent", expiry: "90" },
  codex: { name: "Codex", access: "agent", expiry: "90" },
  cursor: { name: "Cursor", access: "agent", expiry: "90" },
  mcp: { name: "MCP", access: "read", expiry: "90" },
  script: { name: "Script", access: "read", expiry: "30" },
  iphone: { name: "iPhone", access: "statements", expiry: "365" },
}

type Draft = { name: string; access: Access; expiry: Expiry; client?: Client }

const TOKENS_KEY = ["tokens"] as const

/**
 * Settings → API & agents: the workspace's access tokens, and how to plug
 * them into Claude Code, Codex, Cursor, any MCP client, a script or an iPhone.
 */
export function ApiSection() {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const workspace = useMe().workspace
  // The public demo has no OAuth: no connected apps to list or ask for.
  const demo = useServerInfo().data?.demo !== false
  // Opening the create dialog, maybe for a particular client.
  const [draft, setDraft] = useState<Draft | null>(null)
  const create = (client?: Client) =>
    setDraft(
      client
        ? { ...CLIENT_PRESET[client], client }
        : { name: "", access: "read", expiry: "30" }
    )

  return (
    <div className="flex flex-col gap-10">
      <section>
        <SectionHead
          title={t("api.tokens")}
          hint={t("api.tokensHint", { workspace: workspace?.name ?? "" })}
          action={
            canEdit && (
              <Button variant="outline" onClick={() => create()}>
                <PlusIcon />
                {t("api.create")}
              </Button>
            )
          }
        />
        {/* Tokens belong to a workspace: switching shows that one's. */}
        <TokenList key={workspace?.id} />
      </section>
      {!demo && <ConnectedApps />}
      <Connect canEdit={canEdit} onCreate={create} />
      <Reference />
      {draft && (
        <CreateToken
          key={workspace?.id}
          draft={draft}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  )
}

/* --------------------------------- Tokens --------------------------------- */

function TokenList() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const list = useQuery({ queryKey: TOKENS_KEY, queryFn: api.tokens })
  const canEdit = useCanEdit()
  const me = useMe()
  const ws = me.workspace
  const members = useQuery({
    queryKey: ["people", "members", ws?.id],
    queryFn: () => api.members(ws!.id),
    enabled: !!ws,
  })
  const membersById = useMemo(
    () => new Map((members.data ?? []).map((m) => [m.userId, m.name])),
    [members.data]
  )
  const nameOf = (id: string | null) => (id && membersById.get(id)) || null
  const [disableTarget, setDisableTarget] = useState<{
    open: boolean
    token: Token
    maker: string | null
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{
    open: boolean
    token: Token
  } | null>(null)
  const toggle = useMutation({
    mutationFn: ({ id, off }: { id: string; name: string; off: boolean }) =>
      api.updateToken(id, { disabled: off }),
    onSuccess: async (_, { name, off }) => {
      await client.invalidateQueries({ queryKey: TOKENS_KEY })
      toast.success(t(off ? "api.disabledToast" : "api.enabledToast", { name }))
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const remove = useMutation({
    mutationFn: ({ id }: { id: string; name: string }) => api.revokeToken(id),
    onSuccess: async (_, { name }) => {
      await client.invalidateQueries({ queryKey: TOKENS_KEY })
      toast.success(t("api.deleted", { name }))
    },
    onError: (error) => toast.error(errorText(error)),
  })

  const tokens = list.data ?? []
  const reveal = useReveal(tokens)
  if (list.isPending)
    return <div className="h-[104px] rounded-2xl card-surface" />
  if (tokens.length === 0)
    return (
      <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed px-4 py-8 text-center">
        <KeyRoundIcon
          className="mb-1 size-5 text-muted-foreground"
          strokeWidth={1.8}
        />
        <p className="text-[13.5px] font-medium">{t("api.none")}</p>
        <p className="text-[12.5px] text-muted-foreground">
          {t(canEdit ? "api.noneHint" : "api.guide.tokenAsk")}
        </p>
      </div>
    )
  return (
    <>
      <div className="@container overflow-hidden rounded-2xl card-surface fold-hold">
        <div className="fold-hold-content">
          <table className="w-full text-left text-[13px]">
            <thead className="hidden border-b border-foreground/8 text-[12px] text-muted-foreground @2xl:table-header-group">
              <tr>
                <th className="py-2 pr-3 pl-4 font-medium">{t("api.name")}</th>
                <th className="px-3 py-2 font-medium">{t("api.access")}</th>
                <th className="px-3 py-2 font-medium">{t("api.col.key")}</th>
                <th className="px-3 py-2 font-medium">
                  {t("api.col.lastUsed")}
                </th>
                <th className="px-3 py-2 font-medium">{t("api.expiry")}</th>
                <th className="w-12">
                  <span className="sr-only">{t("api.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/8">
              {reveal.visible.map((token, i) => {
                const mine = token.createdBy === me.data?.user.id
                const maker = mine ? null : nameOf(token.createdBy)
                return (
                  <TokenRow
                    key={token.id}
                    token={token}
                    maker={maker}
                    mine={mine}
                    canEdit={canEdit}
                    className={freshRow(reveal, i)}
                    onToggle={(off) =>
                      toggle.mutate({ id: token.id, name: token.name, off })
                    }
                    onAskDisable={() =>
                      setDisableTarget({ open: true, token, maker })
                    }
                    onAskDelete={() => setDeleteTarget({ open: true, token })}
                  />
                )
              })}
            </tbody>
          </table>
          <ShowMore
            reveal={reveal}
            as="div"
            className="border-t border-foreground/8"
          />
        </div>
      </div>
      {/* Two hoisted dialogs, so one closing keeps its own content while it
          fades out without mounting 2N dialogs for N tokens. */}
      <AlertDialog
        open={!!disableTarget?.open}
        onOpenChange={(open) =>
          !open && setDisableTarget((d) => (d ? { ...d, open: false } : null))
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {t("api.disableTitle", { name: disableTarget?.token.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("api.disableHint", {
                name: disableTarget?.maker ?? t("api.itsMaker"),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = disableTarget?.token
                setDisableTarget((d) => (d ? { ...d, open: false } : null))
                if (target)
                  toggle.mutate({ id: target.id, name: target.name, off: true })
              }}
            >
              {t("api.disable")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!deleteTarget?.open}
        onOpenChange={(open) =>
          !open && setDeleteTarget((d) => (d ? { ...d, open: false } : null))
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {t("api.deleteTitle", { name: deleteTarget?.token.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("api.deleteHint", {
                prefix: deleteTarget?.token.prefix ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = deleteTarget?.token
                setDeleteTarget((d) => (d ? { ...d, open: false } : null))
                if (target) remove.mutate({ id: target.id, name: target.name })
              }}
            >
              {t("action.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

type Token = ApiToken

/** Within this many days an expiry is worth showing on a phone. */
const SOON_DAYS = 7

function TokenRow({
  token,
  maker,
  mine,
  canEdit,
  className,
  onToggle,
  onAskDisable,
  onAskDelete,
}: {
  token: Token
  /** Who made it, when it was someone else. */
  maker: string | null
  /** Made by the person looking: only they may widen or renew it. */
  mine: boolean
  canEdit: boolean
  className?: string
  onToggle: (off: boolean) => void
  onAskDisable: () => void
  onAskDelete: () => void
}) {
  const { t } = useI18n()
  const { ago, day } = useAgo()
  const [dialog, setDialog] = useState<"edit" | "regenerate" | null>(null)
  // Read again whenever the menu opens: a token can expire while the page
  // stays open, and the menu must not offer to switch it on or off then.
  const [now, setNow] = useState(() => Date.now())
  const expiresIn = token.expiresAt ? Date.parse(token.expiresAt) - now : null
  const expired = expiresIn !== null && expiresIn <= 0
  const disabled = !!token.disabledAt
  const access = accessLabel(t, token.scopes)
  // A phone has room for one line under the name: the access, when it was
  // last used, and the expiry only once it is near or past.
  const soon =
    expiresIn !== null && (expired || expiresIn <= SOON_DAYS * 86_400_000)
  const muted = disabled || expired
  return (
    <tr className={cn("align-middle", className)}>
      <td className="max-w-0 py-3 pr-3 pl-4 @2xl:w-[34%]">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "truncate font-medium",
              muted && "text-muted-foreground"
            )}
          >
            {token.name}
          </span>
          {disabled && (
            <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11.5px] text-muted-foreground">
              {t("api.disabled")}
            </span>
          )}
        </div>
        {/* Tells apart tokens of the same name, and why the menu of
            someone else's token is shorter. */}
        {maker && (
          <div className="truncate text-[12px] text-muted-foreground">
            {t("api.by", { name: maker })}
          </div>
        )}
        <div className="mt-0.5 truncate text-[12px] text-muted-foreground @2xl:hidden">
          {access} ·{" "}
          {token.lastUsedAt
            ? t("api.lastUsed", { when: ago(token.lastUsedAt) })
            : t("api.neverUsed")}
          {soon && (
            <>
              {" · "}
              <span className={cn(expired && "font-medium text-negative")}>
                {t(expired ? "api.expired" : "api.expires", {
                  date: day(token.expiresAt!),
                })}
              </span>
            </>
          )}
        </div>
      </td>
      <td className="hidden px-3 py-3 whitespace-nowrap @2xl:table-cell">
        <span className="rounded-full bg-wash px-2 py-0.5 text-[11.5px] text-muted-foreground">
          {access}
        </span>
      </td>
      <td className="hidden px-3 py-3 font-mono text-[12px] whitespace-nowrap text-muted-foreground @2xl:table-cell">
        {token.prefix}
      </td>
      <td className="hidden px-3 py-3 whitespace-nowrap text-muted-foreground @2xl:table-cell">
        {token.lastUsedAt ? ago(token.lastUsedAt) : t("api.unused")}
      </td>
      <td className="hidden px-3 py-3 whitespace-nowrap text-muted-foreground @2xl:table-cell">
        {token.expiresAt ? (
          <span className={cn(expired && "font-medium text-negative")}>
            {day(token.expiresAt)}
          </span>
        ) : (
          t("api.expiry.never")
        )}
      </td>
      <td className="w-12 py-2 pr-2 text-right">
        {canEdit && (
          <>
            <DropdownMenu onOpenChange={(open) => open && setNow(Date.now())}>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("api.optionsFor", { name: token.name })}
                  />
                }
              >
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                {mine && (
                  <>
                    <DropdownMenuItem onClick={() => setDialog("edit")}>
                      <PencilIcon />
                      {t("action.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setDialog("regenerate")}>
                      <RefreshCwIcon />
                      {t("api.regenerate")}
                    </DropdownMenuItem>
                  </>
                )}
                {/* Switching off a dead token would only mislead; anyone
                    may switch one off, only its maker back on. */}
                {!expired && !disabled && (
                  <DropdownMenuItem
                    onClick={() => (mine ? onToggle(true) : onAskDisable())}
                  >
                    <CirclePauseIcon />
                    {t("api.disable")}
                  </DropdownMenuItem>
                )}
                {!expired && disabled && mine && (
                  <DropdownMenuItem onClick={() => onToggle(false)}>
                    <CirclePlayIcon />
                    {t("api.enable")}
                  </DropdownMenuItem>
                )}
                {(mine || !(expired || disabled)) && <DropdownMenuSeparator />}
                <DropdownMenuItem variant="destructive" onClick={onAskDelete}>
                  <Trash2Icon />
                  {t("action.delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {mine && dialog === "edit" && (
              <EditToken token={token} onClose={() => setDialog(null)} />
            )}
            {mine && dialog === "regenerate" && (
              <RegenerateToken token={token} onClose={() => setDialog(null)} />
            )}
          </>
        )}
      </td>
    </tr>
  )
}

/** "Read only", or the scopes of a mix the presets do not name. */
function accessLabel(t: ReturnType<typeof useI18n>["t"], scopes: TokenScope[]) {
  const preset = accessOf(scopes)
  return preset
    ? t(`api.access.${preset}` as MessageKey)
    : scopes.map((s) => t(`api.scope.${s}` as MessageKey)).join(" + ")
}

function AccessField({
  value,
  onChange,
}: {
  value: Access
  onChange: (value: Access) => void
}) {
  const { t } = useI18n()
  return (
    <Field>
      <FieldLabel htmlFor="token-access">{t("api.access")}</FieldLabel>
      <ChoiceSelect
        id="token-access"
        value={value}
        onChange={onChange}
        choices={ACCESS_ORDER.map((a) => ({
          value: a,
          label: t(`api.access.${a}` as MessageKey),
          hint: t(`api.access.${a}Hint` as MessageKey),
        }))}
      />
    </Field>
  )
}

function ExpiryField({
  value,
  onChange,
}: {
  value: Expiry
  onChange: (value: Expiry) => void
}) {
  const { t } = useI18n()
  return (
    <Field>
      <FieldLabel htmlFor="token-expiry">{t("api.expiry")}</FieldLabel>
      <Select
        value={value}
        onValueChange={(v) => onChange(v as Expiry)}
        items={EXPIRY.map((e) => ({
          value: e,
          label: t(`api.expiry.${e}` as MessageKey),
        }))}
      >
        <SelectTrigger id="token-expiry" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {EXPIRY.map((e) => (
            <SelectItem key={e} value={e}>
              {t(`api.expiry.${e}` as MessageKey)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value === "never" && (
        <FieldDescription>{t("api.expiryNeverHint")}</FieldDescription>
      )}
    </Field>
  )
}

const daysOf = (expiry: Expiry) => (expiry === "never" ? null : Number(expiry))

/**
 * The choice closest to how long the current secret was given, so a new
 * secret lives as long as the last one rather than a default.
 */
const lifetimeOf = (token: Token): Expiry => {
  if (!token.expiresAt) return "never"
  const days =
    (Date.parse(token.expiresAt) - Date.parse(token.issuedAt)) / 86_400_000
  return EXPIRY.filter((e) => e !== "never").reduce((best, e) =>
    Math.abs(Number(e) - days) < Math.abs(Number(best) - days) ? e : best
  )
}

/**
 * The secret, shown once: plain text that can be selected by hand or
 * copied whole, and nothing else to read.
 */
function EditToken({ token, onClose }: { token: Token; onClose: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const [open, setOpen] = useState(true)
  // What the token was when the form opened: only what the person changes
  // here is sent, even if the list refreshes meanwhile with another tab's
  // edit. A mix of scopes no preset names (made through the API) keeps its
  // scopes: the form offers only the name then.
  const [initial] = useState(() => ({
    name: token.name,
    access: accessOf(token.scopes),
  }))
  const [name, setName] = useState(initial.name)
  const [access, setAccess] = useState<Access | null>(initial.access)
  const renamed = name.trim() !== initial.name
  const reached = !!access && access !== initial.access
  const save = useMutation({
    mutationFn: () =>
      api.updateToken(token.id, {
        ...(renamed && { name: name.trim() }),
        ...(reached && { scopes: ACCESS[access] }),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: TOKENS_KEY })
      setOpen(false)
      onClose()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const changed = renamed || reached
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (next || save.isPending) return
        setOpen(false)
        onClose()
      }}
      title={t("api.editTitle")}
      description={<span className="font-mono">{token.prefix}</span>}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (changed && name.trim()) save.mutate()
        }}
      >
        <FieldGroup className="gap-5">
          <Field>
            <FieldLabel htmlFor="token-name">{t("api.name")}</FieldLabel>
            <Input
              id="token-name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          {access && <AccessField value={access} onChange={setAccess} />}
        </FieldGroup>
        <DialogFooter className="mt-5">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setOpen(false)
              onClose()
            }}
            disabled={save.isPending}
          >
            {t("action.cancel")}
          </Button>
          <Button
            type="submit"
            disabled={save.isPending || !changed || !name.trim()}
          >
            {t("action.save")}
          </Button>
        </DialogFooter>
      </form>
    </ResponsiveDialog>
  )
}

/**
 * A new secret for a token, then that secret once. The old one stops
 * working as soon as the server answers, so leaving midway costs nothing
 * but another try: the token keeps its name and access either way.
 */
function RegenerateToken({
  token,
  onClose,
}: {
  token: Token
  onClose: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const [open, setOpen] = useState(true)
  const [expiry, setExpiry] = useState<Expiry>(() => lifetimeOf(token))
  const [pending, setPending] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const close = () => {
    setSecret(null)
    setOpen(false)
    onClose()
  }
  // One request at a time: a second one would make the first secret,
  // perhaps the one shown, useless.
  const busy = useRef(false)
  const submit = async () => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    const session = workspaceSession()
    const workspace = currentWorkspace() ?? undefined
    try {
      const made = await api.regenerateToken(
        token.id,
        { expiresInDays: daysOf(expiry) },
        workspace
      )
      void client.invalidateQueries({ queryKey: TOKENS_KEY })
      // Gone, or now in another workspace or session: nobody can see the
      // secret, and another try makes a new one.
      if (!alive.current || workspaceSession() !== session) {
        if (alive.current) close()
        return
      }
      // The old secret is dead already: show the new one at once, while
      // the list catches up.
      setSecret(made.token)
    } catch (error) {
      if (alive.current && workspaceSession() === session)
        toast.error(errorText(error))
    } finally {
      busy.current = false
      if (alive.current) setPending(false)
    }
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => !next && !pending && close()}
      dismissible={!secret}
      title={
        secret ? (
          t("api.createdTitle")
        ) : (
          <span className="[overflow-wrap:anywhere]">
            {t("api.regenerateTitle", { name: token.name })}
          </span>
        )
      }
      description={
        secret
          ? t("api.secretHint")
          : t(
              token.disabledAt ? "api.regenerateHintOff" : "api.regenerateHint",
              {
                prefix: token.prefix,
              }
            )
      }
    >
      {secret ? (
        <SecretOnce
          secret={secret}
          copyLabel={t("api.copyToken")}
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
            <ExpiryField value={expiry} onChange={setExpiry} />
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
            <Button type="submit" disabled={pending}>
              {t("api.regenerate")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </ResponsiveDialog>
  )
}

/**
 * Create, then show the secret once. The secret lives only in this
 * dialog's state (not in the query or mutation caches) and is gone when
 * it closes.
 */
function CreateToken({
  draft,
  onClose,
}: {
  draft: Draft
  onClose: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const [name, setName] = useState(draft.name)
  const [access, setAccess] = useState<Access>(draft.access)
  const [expiry, setExpiry] = useState<Expiry>(draft.expiry)
  const [pending, setPending] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const [open, setOpen] = useState(true)
  // Left while the token was being made (Back, another workspace): nobody
  // can see its only copy, so it is deleted as soon as it exists.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const close = () => {
    setSecret(null)
    setOpen(false)
    onClose()
  }
  const busy = useRef(false)
  const submit = async () => {
    // One token per press, however fast Enter is pressed again.
    if (busy.current) return
    busy.current = true
    setPending(true)
    // The token belongs to the workspace open now, even if the tab
    // switches meanwhile.
    const session = workspaceSession()
    const workspace = currentWorkspace() ?? undefined
    try {
      const made = await api.createToken(
        {
          name: name.trim(),
          scopes: ACCESS[access],
          expiresInDays: daysOf(expiry),
        },
        workspace
      )
      // Gone, or now in another workspace or session: its secret would be
      // lost.
      if (!alive.current || workspaceSession() !== session) {
        await api.revokeToken(made.id, workspace).catch(() =>
          toast.error(t("api.orphaned", { name: name.trim() }), {
            duration: 20_000,
          })
        )
        if (alive.current) close()
        return
      }
      setSecret(made.token)
      void client.invalidateQueries({ queryKey: TOKENS_KEY })
    } catch (error) {
      if (alive.current && workspaceSession() === session)
        toast.error(errorText(error))
    } finally {
      busy.current = false
      if (alive.current) setPending(false)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      // Not while the token is being made: its only copy is on its way.
      onOpenChange={(next) => !next && !pending && close()}
      dismissible={!secret}
      title={secret ? t("api.createdTitle") : t("api.createTitle")}
      description={secret ? t("api.secretHint") : t("api.createHint")}
    >
      {secret ? (
        <SecretOnce
          secret={secret}
          copyLabel={t("api.copyToken")}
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
            <Field>
              <FieldLabel htmlFor="token-name">{t("api.name")}</FieldLabel>
              <Input
                id="token-name"
                value={name}
                maxLength={60}
                placeholder={t("api.namePlaceholder")}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </Field>
            <AccessField value={access} onChange={setAccess} />
            <ExpiryField value={expiry} onChange={setExpiry} />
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
            <Button type="submit" disabled={pending || !name.trim()}>
              {t("api.createSubmit")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </ResponsiveDialog>
  )
}

/* --------------------------------- Connect -------------------------------- */

function Connect({
  canEdit,
  onCreate,
}: {
  canEdit: boolean
  onCreate: (client: Client) => void
}) {
  const { t } = useI18n()
  const [client, setClient] = useState<Guide>("claude")
  const mobile = useIsMobile()
  const origin = window.location.origin
  const mcp = `${origin}/mcp`
  // claude.ai and ChatGPT reach Dues from their servers, not this device.
  const reachable = isPublicHttps(window.location)
  /** A step that makes a token for this client (or says who can). */
  const token = (c: Client, text: string, code?: string): GuideStep => ({
    text,
    code,
    token: c,
  })
  const guides: Record<Guide, GuideStep[]> = {
    claude: [
      {
        text: t("api.guide.claude.add"),
        code: `claude mcp add --transport http dues ${mcp}`,
      },
      { text: t("api.guide.claude.check"), code: "/mcp" },
      token(
        "claude",
        t("api.guide.claude.token"),
        `claude mcp add --transport http dues ${mcp} \\\n  --header "Authorization: Bearer $DUES_TOKEN"`
      ),
    ],
    codex: [
      {
        text: t("api.guide.codex.add"),
        code: `codex mcp add dues --url ${mcp}`,
      },
      { text: t("api.guide.codex.login"), code: "codex mcp login dues" },
      token(
        "codex",
        t("api.guide.codex.token"),
        `codex mcp add dues --url ${mcp} \\\n  --bearer-token-env-var DUES_TOKEN`
      ),
    ],
    cursor: [
      {
        text: t("api.guide.cursor.add"),
        code: [
          "{",
          '  "mcpServers": {',
          `    "dues": { "url": ${JSON.stringify(mcp)} }`,
          "  }",
          "}",
        ].join("\n"),
      },
      { text: t("api.guide.cursor.check") },
      token(
        "cursor",
        t("api.guide.cursor.token"),
        '"headers": { "Authorization": "Bearer ${env:DUES_TOKEN}" }'
      ),
    ],
    chat: [
      {
        text: reachable
          ? t("api.guide.chat.public")
          : t("api.guide.chat.notPublic", { origin }),
        warn: !reachable,
      },
      { text: t("api.guide.chat.add"), code: mcp },
      { text: t("api.guide.chat.signIn") },
    ],
    mcp: [
      { text: t("api.guide.mcp.url"), code: mcp },
      { text: t("api.guide.mcp.oauth") },
      token("mcp", t("api.guide.mcp.header"), "Authorization: Bearer <token>"),
    ],
    script: [
      token("script", t("api.guide.token", { access: accessName("script") })),
      {
        text: t("api.guide.script.try"),
        code: `curl -H "Authorization: Bearer $DUES_TOKEN" \\\n  ${origin}/api/v1/ledger`,
      },
      { text: t("api.guide.script.docs") },
    ],
    iphone: [
      token("iphone", t("api.guide.token", { access: accessName("iphone") })),
      { text: t("automation.step1") },
      { text: t("automation.step2") },
      {
        text: t("api.guide.iphone.url"),
        code: `${origin}/api/v1/spending/upload`,
      },
      { text: t("automation.step4") },
      { text: t("automation.step5") },
    ],
  }
  function accessName(c: Client) {
    return t(`api.access.${CLIENT_PRESET[c].access}` as MessageKey)
  }
  const shownGuides = Object.keys(guides) as Guide[]

  return (
    <section>
      <SectionHead title={t("api.connect")} />
      <div className="rounded-2xl card-surface">
        <div className="[scrollbar-width:none] overflow-x-auto border-b border-foreground/8 px-3 py-2.5">
          <Segmented
            variant={mobile ? "chips" : "segmented"}
            label={t("api.client")}
            value={client}
            onChange={setClient}
            options={shownGuides.map((c) => ({
              value: c,
              label: t(`api.client.${c}` as MessageKey),
            }))}
          />
        </div>
        {/* Every guide stays in the page, stacked in one cell, and only the
            chosen one is visible. The box is as tall as the tallest guide
            and no node is removed on a switch, so the page keeps its height
            and its scroll position (Safari re-anchors badly when the
            content it anchors to is replaced). A hidden guide turns off its
            descendants' transitions: a button's transition-all covers the
            inherited visibility and would keep the guide just left visible
            over the chosen one for the length of the transition. */}
        <div className="grid grid-cols-[minmax(0,1fr)]">
          {shownGuides.map((c) => {
            const shown = c === client
            return (
              <ol
                key={c}
                aria-hidden={!shown || undefined}
                inert={!shown}
                className={cn(
                  "col-start-1 row-start-1 flex min-w-0 flex-col gap-4 px-4 py-4",
                  !shown && "invisible [&_*]:transition-none"
                )}
              >
                {guides[c].map((step, i) => (
                  <Step key={i} n={i + 1}>
                    <span className={cn(step.warn && "text-negative")}>
                      {/* A viewer cannot make a token: say who can. */}
                      {step.token && !canEdit
                        ? t("api.guide.tokenAsk")
                        : step.text}
                    </span>
                    {step.token && canEdit && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2 w-fit"
                        onClick={() => onCreate(step.token!)}
                      >
                        <KeyRoundIcon />
                        {t("api.createFor", {
                          client: t(`api.client.${step.token}` as MessageKey),
                        })}
                      </Button>
                    )}
                    {step.code && (!step.token || canEdit) && (
                      <CodeBlock value={step.code} />
                    )}
                  </Step>
                ))}
              </ol>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/** The clients the guides cover; claude.ai and ChatGPT sign in only. */
type Guide = Client | "chat"
type GuideStep = {
  text: string
  code?: string
  /** Offers a token for this client (a viewer is told who can make one). */
  token?: Client
  /** Said as a problem: this server cannot be reached as the step needs. */
  warn?: boolean
}

/**
 * Whether cloud services can reach this address: HTTPS, and a name rather
 * than loopback, a private range or a .local host.
 */
function isPublicHttps(location: Location) {
  if (location.protocol !== "https:") return false
  const host = location.hostname
  return !(
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(
      host
    ) ||
    host.startsWith("[")
  )
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-[13.5px]">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-wash text-[12px] font-medium tabular-nums"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col pt-0.5">{children}</div>
    </li>
  )
}

/* -------------------------------- Reference ------------------------------- */

function Reference() {
  const { t } = useI18n()
  const origin = window.location.origin
  const links = [
    {
      label: t("api.openapi"),
      hint: t("api.openapiHint"),
      url: `${origin}/api/v1/openapi.json`,
    },
    {
      label: t("api.guideFile"),
      hint: t("api.guideFileHint"),
      url: `${origin}/llms.txt`,
    },
  ]
  return (
    <section>
      <SectionHead title={t("api.reference")} />
      <ul className="divide-y divide-foreground/8 rounded-2xl card-surface">
        {links.map((link) => (
          <li
            key={link.url}
            className="flex items-center gap-3 py-1.5 pr-1.5 pl-4 text-[13px]"
          >
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 font-medium hover:underline"
            >
              {link.label}
            </a>
            <span className="min-w-0 flex-1 truncate text-muted-foreground max-sm:invisible">
              {link.hint}
            </span>
            <CopyButton value={link.url} label={t("api.copyUrl")} />
          </li>
        ))}
      </ul>
    </section>
  )
}
