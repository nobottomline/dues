import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type {
  AccountPasskey,
  AccountSession,
  AccountSessions,
} from "@shared/devices"
import {
  EyeIcon,
  EyeOffIcon,
  LifeBuoyIcon,
  LogOutIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RectangleEllipsisIcon,
  Trash2Icon,
} from "lucide-react"
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { toast } from "@/lib/toast"
import { AvatarEditor, UserAvatar } from "@/components/app/avatars"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { Dot, Meta, SectionHead } from "@/components/app/settings-list"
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
import { Checkbox } from "@/components/ui/checkbox"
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
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { passkeySignals, passkeysSupported } from "@/lib/passkey-support"
import {
  keys,
  PASSKEYS_KEY,
  useAddPasskey,
  useMe,
  usePasskeys,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import {
  DeviceIcon,
  PasskeyGlyph,
  useAgo,
  useDeviceNames,
  usePasskeyLabel,
  usePlaceName,
} from "./labels"

export { PASSKEYS_KEY, useAddPasskey, usePasskeys }
const SESSIONS_KEY = ["sessions"] as const

/** Profile, sign-in methods and devices: everything about your account. */
export function AccountSection() {
  return (
    <div className="flex flex-col gap-10">
      <Profile />
      <SignInMethods />
      <Devices />
      <Recovery />
    </div>
  )
}

/* -------------------------------- Profile --------------------------------- */

function Profile() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const me = useMe()
  const client = useQueryClient()
  const { day } = useAgo()
  const [editing, setEditing] = useState(false)
  const picture = useMutation({
    mutationFn: async (data: string | null) => {
      if (data === null) await api.removeMyAvatar()
      else await api.setMyAvatar(data)
    },
    onSuccess: () => client.invalidateQueries({ queryKey: keys.me }),
    onError: (error) => toast.error(errorText(error)),
  })
  const user = me.data?.user
  if (!user) return <div className="h-[88px] rounded-2xl card-surface" />
  const since = me.data?.memberSince

  return (
    <section className="flex items-center gap-4 rounded-2xl card-surface px-4 py-4 sm:px-5">
      <AvatarEditor
        label={t("avatar.change")}
        hasPicture={!!user.avatar}
        busy={picture.isPending}
        onUpload={(data) => picture.mutateAsync(data)}
        onRemove={() => picture.mutateAsync(null)}
      >
        <UserAvatar
          id={user.id}
          name={user.name}
          avatar={user.avatar}
          className="size-14 text-[20px]"
        />
      </AvatarEditor>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[17px] font-semibold tracking-[-0.015em]">
          {user.name}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted-foreground">
          {user.username && (
            <span className="font-mono text-text-2">@{user.username}</span>
          )}
          {user.role === "admin" && (
            <>
              <Dot />
              <span>{t("server.admin")}</span>
            </>
          )}
          {since && (
            <>
              <Dot />
              <span>{t("security.since", { date: day(since) })}</span>
            </>
          )}
        </div>
      </div>
      <Button variant="outline" onClick={() => setEditing(true)}>
        <PencilIcon />
        <span className="hidden sm:inline">{t("security.editProfile")}</span>
        <span className="sr-only sm:hidden">{t("security.editProfile")}</span>
      </Button>
      <ResponsiveDialog
        open={editing}
        onOpenChange={setEditing}
        title={t("security.profile")}
        description={t("security.profileHint")}
      >
        <ProfileForm
          key={String(editing)}
          name={user.name}
          username={user.username ?? ""}
          onDone={() => setEditing(false)}
        />
      </ResponsiveDialog>
    </section>
  )
}

function ProfileForm({
  name: initialName,
  username: initialUsername,
  onDone,
}: {
  name: string
  username: string
  onDone: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const [name, setName] = useState(initialName)
  const [username, setUsername] = useState(initialUsername)
  const nextName = name.trim()
  const nextUsername = username.trim().toLowerCase()
  const changed =
    (nextName && nextName !== initialName) ||
    (nextUsername && nextUsername !== initialUsername)
  const save = useMutation({
    mutationFn: () =>
      api.updateMe({
        name: nextName !== initialName ? nextName : undefined,
        username: nextUsername !== initialUsername ? nextUsername : undefined,
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.me }),
        client.invalidateQueries({ queryKey: keys.session }),
        // Password managers get the new names on the next look.
        client.invalidateQueries({ queryKey: PASSKEYS_KEY }),
      ])
      toast.success(t("form.saved"))
      onDone()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (changed) save.mutate()
      }}
    >
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="profile-name">{t("account.name")}</FieldLabel>
          <Input
            id="profile-name"
            value={name}
            maxLength={80}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            required
          />
          <FieldDescription>{t("account.nameHint")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="profile-username">
            {t("account.username")}
          </FieldLabel>
          <Input
            id="profile-username"
            value={username}
            maxLength={30}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="font-mono"
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <FieldDescription>{t("account.usernameHint")}</FieldDescription>
        </Field>
      </FieldGroup>
      <DialogActions>
        <Button type="button" variant="secondary" onClick={onDone}>
          {t("action.cancel")}
        </Button>
        <Button type="submit" disabled={!changed || save.isPending}>
          {t("action.save")}
        </Button>
      </DialogActions>
    </form>
  )
}

/** The same action row as every other dialog in the app. */
function DialogActions({ children }: { children: ReactNode }) {
  return <DialogFooter className="mt-4">{children}</DialogFooter>
}

/* ----------------------------- Sign-in methods ---------------------------- */

function SignInMethods() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const label = usePasskeyLabel()
  const client = useQueryClient()
  const list = usePasskeys()
  const add = useAddPasskey()
  const supported = passkeysSupported()
  const items = list.data?.passkeys ?? []
  const reveal = useReveal(items, { initial: 10, step: 20 })
  const [renaming, setRenaming] = useState<{
    open: boolean
    key: number
    passkey: AccountPasskey
  } | null>(null)
  const [removing, setRemoving] = useState<{
    open: boolean
    passkey: AccountPasskey
  } | null>(null)
  const remove = useMutation({
    mutationFn: async (p: AccountPasskey) => {
      const { passkeys } = await import("@/lib/auth-client")
      await passkeys.remove(p.id)
      return p
    },
    onSuccess: async (p) => {
      if (list.data?.rpId)
        void passkeySignals.unknown(list.data.rpId, p.credentialId)
      await client.invalidateQueries({ queryKey: PASSKEYS_KEY })
      toast.success(t("security.passkeyRemoved"))
    },
    onError: (error) =>
      toast.error(
        errorText(error, { fallback: "security.passkeyRemoveFailed" })
      ),
  })
  const preloadPasskeys = () => {
    void import("@/lib/auth-client").catch(() => {})
  }
  useWalletNames(list.data)

  return (
    <section>
      <SectionHead
        title={t("security.signIn")}
        hint={t("security.signInHint")}
        action={
          supported &&
          items.length > 0 && (
            <Button
              variant="outline"
              onClick={() => add.mutate()}
              onPointerEnter={preloadPasskeys}
              onFocus={preloadPasskeys}
              disabled={add.isPending}
            >
              <PlusIcon />
              {t("security.addPasskey")}
            </Button>
          )
        }
      />
      <ul className="divide-y divide-foreground/8 rounded-2xl card-surface">
        {list.isPending && <li className="h-[68px]" />}
        {list.data && items.length === 0 && (
          <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
            <PasskeyGlyph
              passkey={{
                provider: {
                  kind: "device",
                  name: null,
                  icon: null,
                  synced: false,
                },
              }}
              className="bg-brand/10 [&_svg]:text-brand"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium">
                {t("security.noPasskeysTitle")}
              </div>
              <div className="text-[12.5px] text-muted-foreground">
                {t("security.noPasskeys")}
              </div>
            </div>
            {supported && (
              <Button
                onClick={() => add.mutate()}
                onPointerEnter={preloadPasskeys}
                onFocus={preloadPasskeys}
                disabled={add.isPending}
              >
                <PlusIcon />
                {t("security.addPasskey")}
              </Button>
            )}
          </li>
        )}
        {reveal.visible.map((p, i) => (
          <PasskeyRow
            key={p.id}
            passkey={p}
            className={freshRow(reveal, i)}
            onRename={() =>
              setRenaming((prev) => ({
                open: true,
                key: (prev?.key ?? 0) + 1,
                passkey: p,
              }))
            }
            onRemove={() => setRemoving({ open: true, passkey: p })}
          />
        ))}
        <ShowMore reveal={reveal} />
        <PasswordRow />
      </ul>

      <ResponsiveDialog
        open={!!renaming?.open}
        onOpenChange={(open) =>
          !open &&
          setRenaming((prev) => (prev ? { ...prev, open: false } : null))
        }
        title={t("security.renameTitle")}
      >
        {renaming && (
          <RenameForm
            key={renaming.key}
            passkey={renaming.passkey}
            fallback={label({ ...renaming.passkey, name: null })}
            onDone={() =>
              setRenaming((prev) => (prev ? { ...prev, open: false } : null))
            }
          />
        )}
      </ResponsiveDialog>

      <AlertDialog
        open={!!removing?.open}
        onOpenChange={(open) =>
          !open &&
          setRemoving((prev) => (prev ? { ...prev, open: false } : null))
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("security.removeTitle", {
                name: removing ? label(removing.passkey) : "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.passkey.provider.synced
                ? t("security.removeSynced")
                : t("security.removeDevice")}{" "}
              {t("security.removeManager")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (removing) remove.mutate(removing.passkey)
                setRemoving((prev) => (prev ? { ...prev, open: false } : null))
              }}
            >
              {t("security.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

/** The names last sent for each user handle this visit (useWalletNames). */
const sentNames = new Map<string, string>()

/**
 * Keeps the account name in password managers current (Signal API): an
 * old passkey may still be filed under "Mac", or the names changed. The
 * browser passes it to whichever manager holds the passkey and ignores it
 * otherwise; there is no confirmation, so names are sent whenever they
 * differ from what this page last sent.
 */
function useWalletNames(
  data: { rpId: string; passkeys: AccountPasskey[] } | undefined
) {
  const me = useMe()
  const user = me.data?.user
  useEffect(() => {
    if (!data || !user) return
    const name = user.username ?? user.name
    const names = `${name}\n${user.name}`
    for (const p of data.passkeys) {
      if (!p.userHandle) continue
      const key = `${data.rpId}\n${p.userHandle}`
      if (sentNames.get(key) === names) continue
      sentNames.set(key, names)
      void passkeySignals.updateNames({
        rpId: data.rpId,
        userId: p.userHandle,
        name,
        displayName: user.name,
      })
    }
  }, [data, user])
}

function PasskeyRow({
  passkey: p,
  className,
  onRename,
  onRemove,
}: {
  passkey: AccountPasskey
  className?: string
  onRename: () => void
  onRemove: () => void
}) {
  const { t } = useI18n()
  const label = usePasskeyLabel()
  const devices = useDeviceNames()
  const { ago, day } = useAgo()
  const name = label(p)
  const where =
    p.provider.kind === "icloud"
      ? t("security.where.icloud")
      : p.provider.kind === "securityKey"
        ? t("security.where.securityKey")
        : p.provider.synced
          ? p.provider.name
            ? t("security.where.syncedWith", { name: p.provider.name })
            : t("security.where.synced")
          : t("security.where.device")
  const added = p.createdAt ? day(p.createdAt) : null

  return (
    <li className={cn("flex items-center gap-3 px-4 py-3.5", className)}>
      <PasskeyGlyph passkey={p} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[14px] font-medium">{name}</span>
          {p.name && p.provider.name && (
            <span className="hidden truncate text-[12.5px] text-muted-foreground sm:inline">
              {p.provider.name}
            </span>
          )}
        </div>
        <Meta>
          <span>{where}</span>
        </Meta>
        <Meta>
          {added && (
            <span>
              {p.createdOn
                ? t("security.addedOn", {
                    date: added,
                    device: devices.platform(p.createdOn),
                  })
                : t("security.added", { date: added })}
            </span>
          )}
          {added && <Dot />}
          <span>
            {p.lastUsedAt
              ? p.lastUsedOn
                ? t("security.lastUsedOn", {
                    when: ago(p.lastUsedAt),
                    device: devices.platform(p.lastUsedOn),
                  })
                : t("security.lastUsed", { when: ago(p.lastUsedAt) })
              : t("security.neverUsed")}
          </span>
        </Meta>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("security.optionsFor", { name })}
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={onRename}>
            <PencilIcon />
            {t("security.rename")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <Trash2Icon />
            {t("security.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

function RenameForm({
  passkey,
  fallback,
  onDone,
}: {
  passkey: AccountPasskey
  fallback: string
  onDone: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const [name, setName] = useState(passkey.name ?? "")
  const rename = useMutation({
    mutationFn: () => api.renamePasskey(passkey.id, name.trim() || null),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: PASSKEYS_KEY })
      toast.success(t("security.passkeyRenamed"))
      onDone()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        rename.mutate()
      }}
    >
      <Field>
        <FieldLabel htmlFor="passkey-name">
          {t("security.passkeyName")}
        </FieldLabel>
        <Input
          id="passkey-name"
          value={name}
          maxLength={60}
          placeholder={fallback}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <FieldDescription>
          {t("security.renameHint", { name: fallback })}
        </FieldDescription>
      </Field>
      <DialogActions>
        <Button type="button" variant="secondary" onClick={onDone}>
          {t("action.cancel")}
        </Button>
        <Button
          type="submit"
          disabled={rename.isPending || name.trim() === (passkey.name ?? "")}
        >
          {t("action.save")}
        </Button>
      </DialogActions>
    </form>
  )
}

/* -------------------------------- Password -------------------------------- */

function PasswordRow() {
  const { t } = useI18n()
  const me = useMe()
  const { ago } = useAgo()
  const [open, setOpen] = useState(false)
  const changedAt = me.data?.passwordChangedAt
  return (
    <li className="flex items-center gap-3 px-4 py-3.5">
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash"
      >
        <RectangleEllipsisIcon className="size-[18px]" strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{t("security.password")}</div>
        <Meta>
          {changedAt
            ? t("security.passwordChangedAt", { when: ago(changedAt) })
            : t("security.noPassword")}
        </Meta>
      </div>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t("security.change")}
      </Button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title={t("settings.changePassword")}
        description={t("security.changePasswordHint")}
      >
        <PasswordForm key={String(open)} onDone={() => setOpen(false)} />
      </ResponsiveDialog>
    </li>
  )
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const me = useMe()
  const client = useQueryClient()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [reveal, setReveal] = useState(false)
  const [signOutOthers, setSignOutOthers] = useState(true)
  const change = useMutation({
    mutationFn: () =>
      api.changePassword({
        currentPassword: current,
        newPassword: next,
        revokeOtherSessions: signOutOthers,
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.me }),
        client.invalidateQueries({ queryKey: SESSIONS_KEY }),
        ...(signOutOthers
          ? [
              client.invalidateQueries({ queryKey: keys.calendar }),
              client.invalidateQueries({ queryKey: keys.notifications }),
            ]
          : []),
      ])
      toast.success(
        signOutOthers
          ? t("settings.passwordChanged")
          : t("security.passwordChangedOnly")
      )
      onDone()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    change.mutate()
  }
  const short = next.length > 0 && next.length < 10
  return (
    <form onSubmit={submit}>
      {/* Lets password managers file the new password under this account. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={me.data?.user.username ?? ""}
        readOnly
        hidden
      />
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="cp-current">
            {t("settings.currentPassword")}
          </FieldLabel>
          <Input
            id="cp-current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field data-invalid={short || undefined}>
          <FieldLabel htmlFor="cp-next">{t("settings.newPassword")}</FieldLabel>
          <div className="relative">
            <Input
              id="cp-next"
              type={reveal ? "text" : "password"}
              autoComplete="new-password"
              minLength={10}
              maxLength={256}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              aria-invalid={short || undefined}
              aria-describedby="cp-next-hint"
              className="pr-10"
              required
            />
            {/* A toggle inside the field stays put: no press offset, and
                centered by flex rather than a translate. */}
            <span className="absolute inset-y-0 right-1 flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground active:translate-none!"
                aria-label={
                  reveal
                    ? t("security.hidePassword")
                    : t("security.showPassword")
                }
                aria-pressed={reveal}
                onClick={() => setReveal((r) => !r)}
              >
                {reveal ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
            </span>
          </div>
          <FieldDescription id="cp-next-hint">
            {short
              ? t("security.passwordShort", { count: 10 - next.length })
              : t("security.passwordRule")}
          </FieldDescription>
        </Field>
        <label className="flex items-start gap-2.5 text-[13.5px]">
          <Checkbox
            checked={signOutOthers}
            onCheckedChange={(v) => setSignOutOthers(v === true)}
            className="mt-0.5"
          />
          <span>
            {t("security.signOutOthersToo")}
            <span className="block text-[12.5px] text-muted-foreground">
              {t("security.signOutOthersTooHint")}
            </span>
          </span>
        </label>
      </FieldGroup>
      <DialogActions>
        <Button type="button" variant="secondary" onClick={onDone}>
          {t("action.cancel")}
        </Button>
        <Button
          type="submit"
          disabled={change.isPending || !current || next.length < 10}
        >
          {t("settings.changePassword")}
        </Button>
      </DialogActions>
    </form>
  )
}

/* --------------------------------- Devices -------------------------------- */

function Devices() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: api.sessions,
    refetchInterval: 60_000,
  })
  const passkeyList = usePasskeys()
  const [confirming, setConfirming] = useState(false)
  const list = sessions.data?.sessions ?? []
  const others = list.filter((s) => !s.current)
  const reveal = useReveal(list)
  const signOutOthers = useMutation({
    mutationFn: api.revokeOtherSessions,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: SESSIONS_KEY }),
        client.invalidateQueries({ queryKey: keys.calendar }),
        client.invalidateQueries({ queryKey: keys.notifications }),
      ])
      toast.success(t("security.signedOutOthers"))
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const passkeyById = useMemo(
    () => new Map((passkeyList.data?.passkeys ?? []).map((p) => [p.id, p])),
    [passkeyList.data?.passkeys]
  )

  return (
    <section>
      <SectionHead
        title={t("security.devices")}
        hint={t("security.devicesHint")}
        action={
          others.length > 0 && (
            <Button
              variant="outline"
              onClick={() => setConfirming(true)}
              disabled={signOutOthers.isPending}
            >
              <LogOutIcon />
              <span className="hidden sm:inline">
                {t("security.signOutOthers")}
              </span>
              <span className="sm:hidden">
                {t("security.signOutOthersShort")}
              </span>
            </Button>
          )
        }
      />
      <ul className="divide-y divide-foreground/8 rounded-2xl card-surface">
        {sessions.isPending && <li className="h-[68px]" />}
        {reveal.visible.map((s, i) => (
          <SessionRow
            key={s.id}
            session={s}
            passkey={s.passkeyId ? passkeyById.get(s.passkeyId) : undefined}
            className={freshRow(reveal, i)}
          />
        ))}
        <ShowMore reveal={reveal} />
      </ul>
      {sessions.data && others.length === 0 && (
        <p className="mt-2.5 text-[12.5px] text-muted-foreground">
          {t("security.onlyThisDevice")}
        </p>
      )}
      {sessions.data?.geo && (
        <p className="mt-2.5 text-[11.5px] text-muted-foreground">
          {t("security.placesApprox")}{" "}
          <a
            href={sessions.data.geo.url}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-border underline-offset-2 hover:text-foreground"
          >
            {sessions.data.geo.attribution}
          </a>
        </p>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("security.signOutOthersTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("security.signOutOthersHint", { count: others.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => signOutOthers.mutate()}
            >
              {t("security.signOutOthers")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function SessionRow({
  session: s,
  passkey,
  className,
}: {
  session: AccountSession
  passkey?: AccountPasskey
  className?: string
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const placeName = usePlaceName()
  const devices = useDeviceNames()
  const label = usePasskeyLabel()
  const when = useAgo()
  const { ago, day } = when
  const client = useQueryClient()
  const revoke = useMutation({
    mutationFn: () => api.revokeSession(s.id),
    onSuccess: () => {
      client.setQueryData<AccountSessions>(SESSIONS_KEY, (data) =>
        data
          ? { ...data, sessions: data.sessions.filter((x) => x.id !== s.id) }
          : data
      )
      toast.success(
        t("security.signedOut", { device: devices.platform(s.device) })
      )
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: SESSIONS_KEY })
      toast.error(errorText(error))
    },
  })
  const recent = when.recent(s.lastSeenAt)
  const method =
    s.method === "passkey"
      ? passkey
        ? t("security.method.passkeyNamed", { name: label(passkey) })
        : t("security.method.passkey")
      : s.method === "password"
        ? t("security.method.password")
        : null

  return (
    <li className={cn("flex items-center gap-3 px-4 py-3.5", className)}>
      <span
        aria-hidden
        className={cn(
          "relative flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash"
        )}
      >
        <DeviceIcon device={s.device} className="size-[18px]" />
        {(s.current || recent) && (
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card bg-positive" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[14px] font-medium">
            {devices.full(s.device)}
          </span>
          {s.current && (
            <span className="shrink-0 rounded-full bg-brand/12 px-2 py-px text-[11.5px] font-medium text-brand">
              {t("security.thisDevice")}
            </span>
          )}
        </div>
        <Meta>
          <span>
            {s.current || recent
              ? t("security.activeNow")
              : t("security.active", { when: ago(s.lastSeenAt) })}
          </span>
          <Dot />
          <span>
            {t("security.signedInOn", { date: day(s.createdAt) })}
            {method && ` ${method}`}
          </span>
        </Meta>
        {(s.place || s.ip) && (
          <Meta>
            <MapPinIcon className="size-3 shrink-0" aria-hidden />
            {s.place && <span>{placeName(s.place)}</span>}
            {s.place && s.ip && <Dot />}
            {s.ip && <span className="font-mono text-[11.5px]">{s.ip}</span>}
          </Meta>
        )}
      </div>
      {!s.current && (
        <Button
          variant="ghost"
          className="text-negative hover:text-negative"
          onClick={() => revoke.mutate()}
          disabled={revoke.isPending}
        >
          {t("security.signOut")}
        </Button>
      )}
    </li>
  )
}

/* -------------------------------- Recovery -------------------------------- */

function Recovery() {
  const { t } = useI18n()
  return (
    <section className="flex gap-3 text-[12.5px] text-muted-foreground">
      <LifeBuoyIcon className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} />
      <p className="max-w-xl">
        <span className="font-medium text-text-2">
          {t("security.recovery")}
        </span>{" "}
        {t("security.recoveryHint")}
      </p>
    </section>
  )
}
