import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import {
  LinkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  ShieldCheckIcon,
  UserMinusIcon,
  UserPlusIcon,
} from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import { ChoiceSelect } from "@/components/app/choice-select"
import { useCopyText } from "@/components/app/copy-button"
import { LinkList } from "@/components/app/link-list"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import {
  Dot,
  ListRow,
  ListRows,
  Meta,
  SectionHead,
} from "@/components/app/settings-list"
import {
  AvatarEditor,
  UserAvatar,
  WorkspaceAvatar,
} from "@/components/app/avatars"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { UpdatesBlock } from "@/features/update/updates-block"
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import {
  api,
  type PendingInvite,
  type ServerUser,
  type WorkspaceRole,
} from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useFormat } from "@/lib/format"
import { keys, useMe, useSwitchWorkspace } from "@/lib/queries"
import { ROLE_LABEL } from "@/lib/roles"
import { cn } from "@/lib/utils"

const ROLES: WorkspaceRole[] = ["owner", "editor", "viewer"]
const ROLE_HINT: Record<WorkspaceRole, MessageKey> = {
  owner: "workspace.role.ownerHint",
  editor: "workspace.role.editorHint",
  viewer: "workspace.role.viewerHint",
}

/** Mutations here change who sees what: refresh everything people-related. */
function usePeopleWrite<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  success?: string
) {
  const client = useQueryClient()
  const errorText = useErrorText()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (success) toast.success(success)
    },
    onError: (error) => toast.error(errorText(error)),
    onSettled: () =>
      client
        .invalidateQueries({ queryKey: ["people"] })
        .then(() => client.invalidateQueries({ queryKey: keys.me })),
  })
}

/** Invites and password resets live at their own addresses. */
const linkOf = (token: string, page: "invite" | "reset-password" = "invite") =>
  `${window.location.origin}/${page}#${token}`

function Confirm({
  open,
  onOpenChange,
  title,
  description,
  action,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: ReactNode
  action: string
  onConfirm: () => void
}) {
  const { t } = useI18n()
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Pending links as rows. A link made in this session can be copied again
 * (its token is in memory only); older ones can only be revoked.
 */
function PendingLinks({
  invites,
  fresh,
  describe,
}: {
  invites: PendingInvite[]
  fresh: Record<string, string>
  describe: (invite: PendingInvite) => string
}) {
  const { t } = useI18n()
  const f = useFormat()
  const revoke = usePeopleWrite(api.revokeInvite, t("people.revoked"))
  return (
    <LinkList
      className="mt-3"
      revoking={revoke.isPending}
      onRevoke={(id) => revoke.mutate(id)}
      rows={invites.map((i) => ({
        id: i.id,
        title: describe(i),
        meta: t("share.expires", { date: f.date(i.expiresAt.slice(0, 10)) }),
        url: fresh[i.id],
      }))}
    />
  )
}

/**
 * Makes a link and copies it in the same click (Safari allows the copy only
 * there); the link then shows up in the list with a copy button.
 */
function useMakeLink<T extends { id: string; token: string }>(
  make: (arg: string) => Promise<T>,
  copiedMessage: string,
  page: "invite" | "reset-password" = "invite"
) {
  const client = useQueryClient()
  const copy = useCopyText()
  const errorText = useErrorText()
  const [fresh, setFresh] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const run = (arg = "") => {
    setPending(true)
    const made = make(arg)
    const url = made.then((link) => linkOf(link.token, page))
    void copy(url).then((ok) => ok && toast.success(copiedMessage))
    made
      .then((link) =>
        setFresh((f) => ({ ...f, [link.id]: linkOf(link.token, page) }))
      )
      .catch((error) => toast.error(errorText(error)))
      .finally(() => {
        setPending(false)
        void client.invalidateQueries({ queryKey: ["people"] })
      })
  }
  return { run, pending, fresh }
}

/* ------------------------------- Workspace -------------------------------- */

export function WorkspaceSection() {
  const me = useMe()
  const ws = me.workspace
  if (!ws || !me.data) return null
  return <WorkspaceSettings key={ws.id} />
}

function WorkspaceSettings() {
  const { t } = useI18n()
  const me = useMe()
  const ws = me.workspace!
  const myId = me.data!.user.id
  const isAdmin = me.data!.user.role === "admin"
  const owner = ws.role === "owner"
  const switchTo = useSwitchWorkspace()
  const navigate = useNavigate()

  const members = useQuery({
    queryKey: ["people", "members", ws.id],
    queryFn: () => api.members(ws.id),
  })
  const invites = useQuery({
    queryKey: ["people", "invites", ws.id],
    queryFn: () => api.workspaceInvites(ws.id),
    enabled: owner,
  })

  const [name, setName] = useState(ws.name)
  const picture = usePeopleWrite(async (data: string | null) => {
    if (data === null) await api.removeWorkspaceAvatar(ws.id)
    else await api.setWorkspaceAvatar(ws.id, data)
  })
  const rename = usePeopleWrite(
    (value: string) => api.renameWorkspace(ws.id, value),
    t("form.saved")
  )
  const setRole = usePeopleWrite(
    (args: { userId: string; role: WorkspaceRole }) =>
      api.setMemberRole(ws.id, args.userId, args.role),
    t("form.saved")
  )
  const remove = usePeopleWrite((userId: string) =>
    api.removeMember(ws.id, userId)
  )
  const [renaming, setRenaming] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [role, setInviteRole] = useState<WorkspaceRole>("editor")
  const [newAccount, setNewAccount] = useState(false)
  const invite = useMakeLink(
    () => api.inviteToWorkspace(ws.id, { role, newAccount }),
    t("people.linkCopied", { days: 7 })
  )
  const [confirm, setConfirm] = useState<
    | { kind: "remove"; userId: string; name: string }
    | { kind: "leave" }
    | { kind: "delete" }
    | null
  >(null)
  const deleteWs = usePeopleWrite(() => api.deleteWorkspace(ws.id))

  const memberList = members.data ?? []
  const memberReveal = useReveal(memberList, { initial: 10, step: 20 })
  const others = (me.data?.workspaces ?? []).filter((w) => w.id !== ws.id)
  // The only owner cannot leave: someone else must be made an owner first.
  const lastOwner =
    owner && memberList.filter((m) => m.role === "owner").length <= 1
  const leaveTo = async () => {
    const next = others[0]
    if (next) {
      switchTo(next.id)
      await navigate({ to: "/" })
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex items-center gap-4 rounded-2xl card-surface px-4 py-4 sm:px-5">
        {owner ? (
          <AvatarEditor
            label={t("avatar.changeWorkspace")}
            hasPicture={!!ws.avatar}
            busy={picture.isPending}
            onUpload={(data) => picture.mutateAsync(data)}
            onRemove={() => picture.mutateAsync(null)}
          >
            <WorkspaceAvatar
              id={ws.id}
              name={ws.name}
              avatar={ws.avatar}
              className="size-14 text-[20px]"
            />
          </AvatarEditor>
        ) : (
          <WorkspaceAvatar
            id={ws.id}
            name={ws.name}
            avatar={ws.avatar}
            className="size-14 text-[20px]"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] font-semibold tracking-[-0.015em]">
            {ws.name}
          </div>
          <Meta>
            <span>{t(ROLE_LABEL[ws.role])}</span>
            <Dot />
            <span>
              {t("workspace.people", {
                count: members.data?.length ?? ws.members,
              })}
            </span>
          </Meta>
        </div>
        {owner && (
          <Button
            variant="outline"
            onClick={() => {
              setName(ws.name)
              setRenaming(true)
            }}
          >
            <PencilIcon />
            <span className="hidden sm:inline">{t("workspace.rename")}</span>
            <span className="sr-only sm:hidden">{t("workspace.rename")}</span>
          </Button>
        )}
        <ResponsiveDialog
          open={renaming}
          onOpenChange={setRenaming}
          title={t("workspace.rename")}
          description={t("workspace.nameHint")}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (name.trim() && name.trim() !== ws.name)
                try {
                  if (rename.isPending) return
                  await rename.mutateAsync(name)
                } catch {
                  return // Said by useWrite; the form stays open.
                }
              setRenaming(false)
            }}
          >
            <Field>
              <FieldLabel htmlFor="ws-name">{t("workspace.name")}</FieldLabel>
              <Input
                id="ws-name"
                value={name}
                maxLength={60}
                placeholder={t("workspace.namePlaceholder")}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </Field>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenaming(false)}
              >
                {t("action.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  rename.isPending || !name.trim() || name.trim() === ws.name
                }
              >
                {t("action.save")}
              </Button>
            </DialogFooter>
          </form>
        </ResponsiveDialog>
      </section>

      <section>
        <SectionHead
          title={t("workspace.members")}
          hint={t("workspace.membersHint")}
          action={
            owner && (
              <Button variant="outline" onClick={() => setInviting(true)}>
                <UserPlusIcon />
                {t("workspace.invite")}
              </Button>
            )
          }
        />
        <ListRows>
          {members.isPending && <li className="h-[64px]" />}
          {memberReveal.visible.map((m, i) => {
            const self = m.userId === myId
            return (
              <ListRow
                key={m.userId}
                className={freshRow(memberReveal, i)}
                icon={
                  <UserAvatar
                    id={m.userId}
                    name={m.name}
                    avatar={m.avatar}
                    className="size-9"
                  />
                }
                title={
                  <span className="truncate">
                    {m.name}
                    {self && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · {t("people.you")}
                      </span>
                    )}
                  </span>
                }
                trailing={
                  <div className="flex items-center gap-1">
                    <span className="text-[13px] text-muted-foreground">
                      {t(ROLE_LABEL[m.role])}
                    </span>
                    {owner && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("workspace.roleOf", {
                                name: m.name,
                              })}
                            />
                          }
                        >
                          <MoreHorizontalIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                          <DropdownMenuGroup>
                            <DropdownMenuLabel>
                              {t("workspace.roleLabel")}
                            </DropdownMenuLabel>
                            <DropdownMenuRadioGroup
                              value={m.role}
                              onValueChange={(v) =>
                                v !== m.role &&
                                setRole.mutate({
                                  userId: m.userId,
                                  role: v as WorkspaceRole,
                                })
                              }
                            >
                              {ROLES.map((r) => (
                                <DropdownMenuRadioItem
                                  key={r}
                                  value={r}
                                  description={t(ROLE_HINT[r])}
                                >
                                  {t(ROLE_LABEL[r])}
                                </DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuGroup>
                          {!self && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() =>
                                  setConfirm({
                                    kind: "remove",
                                    userId: m.userId,
                                    name: m.name,
                                  })
                                }
                              >
                                <UserMinusIcon />
                                {t("workspace.removeMember")}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                }
              >
                {m.username && <Meta>@{m.username}</Meta>}
              </ListRow>
            )
          })}
          <ShowMore reveal={memberReveal} />
        </ListRows>
        {owner && (invites.data ?? []).length > 0 && (
          <div className="mt-6">
            <SectionHead
              title={t("workspace.pending")}
              hint={t("workspace.pendingHint")}
            />
            <PendingLinks
              invites={invites.data ?? []}
              fresh={invite.fresh}
              describe={(i) =>
                `${t(i.kind === "account" ? "people.kind.account" : "people.kind.join")} · ${t(ROLE_LABEL[i.role ?? "editor"])}`
              }
            />
          </div>
        )}
        <ResponsiveDialog
          open={inviting}
          onOpenChange={setInviting}
          title={t("workspace.inviteTitle", { name: ws.name })}
          description={
            isAdmin ? t("workspace.inviteHintAdmin") : t("workspace.inviteHint")
          }
        >
          <FieldGroup className="gap-5">
            <Field>
              <FieldLabel htmlFor="invite-role">
                {t("workspace.inviteRole")}
              </FieldLabel>
              <ChoiceSelect
                id="invite-role"
                value={role}
                onChange={setInviteRole}
                choices={ROLES.map((r) => ({
                  value: r,
                  label: t(ROLE_LABEL[r]),
                  hint: t(ROLE_HINT[r]),
                }))}
              />
            </Field>
            {isAdmin && (
              <label className="flex items-start gap-2.5 text-[13.5px]">
                <Checkbox
                  checked={newAccount}
                  onCheckedChange={(v) => setNewAccount(v === true)}
                  className="mt-0.5"
                />
                <span>
                  {t("workspace.newAccount")}
                  <span className="block text-[12.5px] text-muted-foreground">
                    {t("workspace.newAccountHint")}
                  </span>
                </span>
              </label>
            )}
          </FieldGroup>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setInviting(false)}
            >
              {t("action.cancel")}
            </Button>
            <Button
              disabled={invite.pending}
              onClick={() => {
                // Copies in the same click: Safari allows it only here.
                invite.run()
                setInviting(false)
              }}
            >
              <LinkIcon />
              {t("workspace.makeLink")}
            </Button>
          </DialogFooter>
        </ResponsiveDialog>
      </section>

      <section>
        <SectionHead title={t("workspace.danger")} />
        <ListRows className="border-negative/25">
          {(members.data?.length ?? 0) > 1 && !lastOwner && (
            <ListRow
              title={t("workspace.leave")}
              trailing={
                <Button
                  variant="outline"
                  onClick={() => setConfirm({ kind: "leave" })}
                >
                  {t("workspace.leaveShort")}
                </Button>
              }
            >
              <Meta>{t("workspace.leaveHint")}</Meta>
            </ListRow>
          )}
          {owner && (
            <ListRow
              title={t("workspace.delete")}
              trailing={
                <Button
                  variant="outline"
                  className="text-negative hover:text-negative"
                  disabled={others.length === 0}
                  onClick={() => setConfirm({ kind: "delete" })}
                >
                  {t("action.delete")}
                </Button>
              }
            >
              <Meta>
                {others.length === 0
                  ? t("workspace.deleteOnly")
                  : t("workspace.deleteHint")}
              </Meta>
            </ListRow>
          )}
        </ListRows>
      </section>

      <Confirm
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm?.kind === "delete"
            ? t("workspace.delete")
            : confirm?.kind === "leave"
              ? t("workspace.leave")
              : t("workspace.remove")
        }
        description={
          confirm?.kind === "delete"
            ? t("workspace.deleteConfirm", { name: ws.name })
            : confirm?.kind === "leave"
              ? t("workspace.leaveConfirm", { name: ws.name })
              : t("workspace.removeConfirm", {
                  name: confirm?.kind === "remove" ? confirm.name : "",
                })
        }
        action={
          confirm?.kind === "delete"
            ? t("action.delete")
            : confirm?.kind === "leave"
              ? t("workspace.leave")
              : t("workspace.remove")
        }
        onConfirm={async () => {
          const what = confirm
          setConfirm(null)
          // A failure is said by useWrite and leaves the person where they
          // are.
          try {
            if (what?.kind === "remove") await remove.mutateAsync(what.userId)
            if (what?.kind === "leave") {
              await remove.mutateAsync(myId)
              await leaveTo()
            }
            if (what?.kind === "delete") {
              await deleteWs.mutateAsync(undefined)
              await leaveTo()
            }
          } catch {
            return
          }
        }}
      />
    </div>
  )
}

/* -------------------------------- Server --------------------------------- */

export function ServerSection() {
  const { t } = useI18n()
  const f = useFormat()
  const me = useMe()
  const myId = me.data?.user.id
  const users = useQuery({
    queryKey: ["people", "users"],
    queryFn: api.serverUsers,
  })
  const invites = useQuery({
    queryKey: ["people", "server-invites"],
    queryFn: api.serverInvites,
  })
  const invite = useMakeLink(
    () => api.inviteToServer({ days: 7 }),
    t("people.linkCopied", { days: 7 })
  )
  const reset = useMakeLink(
    (userId) => api.resetLink(userId),
    t("server.resetCopied"),
    "reset-password"
  )
  const update = usePeopleWrite(
    (args: { id: string; role?: "admin" | "member"; disabled?: boolean }) =>
      api.updateServerUser(args.id, {
        role: args.role,
        disabled: args.disabled,
      }),
    t("form.saved")
  )
  const remove = usePeopleWrite(api.deleteServerUser, t("server.deleted"))
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(
    null
  )
  const userList = users.data ?? []
  const userReveal = useReveal(userList, { initial: 10, step: 20 })
  const usersById = useMemo(
    () => new Map<string, ServerUser>((users.data ?? []).map((u) => [u.id, u])),
    [users.data]
  )
  const pendingInvites = useMemo(
    () => (invites.data ?? []).filter((i) => i.kind !== "join"),
    [invites.data]
  )

  return (
    <div className="flex flex-col gap-8">
      <UpdatesBlock />
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold">{t("server.people")}</h3>
            <p className="text-[12.5px] text-muted-foreground">
              {t("server.peopleHint")}
            </p>
          </div>
          <Button disabled={invite.pending} onClick={() => invite.run()}>
            <UserPlusIcon /> {t("server.invite")}
          </Button>
        </div>
        <ul className="mt-3 divide-y rounded-2xl card-surface">
          {userReveal.visible.map((u, i) => {
            const self = u.id === myId
            return (
              <li
                key={u.id}
                className={cn(
                  "flex items-center gap-3 px-4 py-3",
                  freshRow(userReveal, i)
                )}
              >
                <UserAvatar
                  id={u.id}
                  name={u.name}
                  avatar={u.avatar}
                  className="size-8"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-[14px] font-medium">
                    {u.name}
                    {u.role === "admin" && (
                      <ShieldCheckIcon
                        className="size-3.5 text-brand"
                        aria-label={t("server.admin")}
                      />
                    )}
                    {self && (
                      <span className="font-normal text-muted-foreground">
                        · {t("people.you")}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {u.username ? `@${u.username}` : ""}
                    {" · "}
                    {u.disabled
                      ? t("server.blocked")
                      : u.lastActiveAt
                        ? t("server.active", {
                            date: f.date(u.lastActiveAt.slice(0, 10)),
                          })
                        : t("server.neverActive")}
                    {" · "}
                    {t("server.workspaces", { count: u.workspaces })}
                  </span>
                </span>
                {!self && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("server.actionsFor", { name: u.name })}
                        />
                      }
                    >
                      <MoreHorizontalIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuItem
                        onClick={() =>
                          update.mutate({
                            id: u.id,
                            role: u.role === "admin" ? "member" : "admin",
                          })
                        }
                      >
                        {u.role === "admin"
                          ? t("server.removeAdmin")
                          : t("server.makeAdmin")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => reset.run(u.id)}>
                        {t("server.resetLink")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          update.mutate({ id: u.id, disabled: !u.disabled })
                        }
                      >
                        {u.disabled ? t("server.unblock") : t("server.block")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setConfirm({ id: u.id, name: u.name })}
                      >
                        {t("server.delete")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            )
          })}
          <ShowMore reveal={userReveal} />
        </ul>
        <PendingLinks
          invites={pendingInvites}
          fresh={{ ...invite.fresh, ...reset.fresh }}
          describe={(i) =>
            i.kind === "reset"
              ? `${t("people.kind.reset")} · @${
                  (i.userId && usersById.get(i.userId)?.username) || "?"
                }`
              : t("people.kind.account")
          }
        />
      </section>
      <Confirm
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("server.delete")}
        description={t("server.deleteConfirm", { name: confirm?.name ?? "" })}
        action={t("action.delete")}
        onConfirm={() => {
          if (confirm) remove.mutate(confirm.id)
          setConfirm(null)
        }}
      />
    </div>
  )
}
