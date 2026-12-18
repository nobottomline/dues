import { useNavigate, useRouter } from "@tanstack/react-router"
import {
  CheckIcon,
  ChevronsUpDownIcon,
  PlusIcon,
  Settings2Icon,
} from "lucide-react"
import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { lazyComponent } from "@/lib/lazy-component"
import { useCatalog, useMe, useSwitchWorkspace, useWrite } from "@/lib/queries"
import { ROLE_LABEL } from "@/lib/roles"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { WorkspaceAvatar } from "./avatars"
import { ChunkBoundary } from "./chunk-boundary"

export { ROLE_LABEL } from "@/lib/roles"
export { WorkspaceAvatar } from "./avatars"

const ResponsiveDialog = lazyComponent(() =>
  import("@/components/app/responsive-dialog").then((m) => m.ResponsiveDialog)
)

/** Pages that show one record of a workspace make no sense in another. */
export function pathAfterSwitch(path: string) {
  return path.startsWith("/services/") ? "/" : path
}

/**
 * The workspace in use and the others this person can open, in the place
 * where the app name used to be. Collapsed, it is just the avatar.
 */
export function WorkspaceSwitcher({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const me = useMe()
  const switchTo = useSwitchWorkspace()
  const navigate = useNavigate()
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [creatingUsed, setCreatingUsed] = useState(false)
  const current = me.workspace
  if (!current) return <div className="h-9" />

  const open = (id: string) => {
    if (!switchTo(id)) return
    void navigate({
      to: pathAfterSwitch(router.state.location.pathname) as "/",
    })
  }

  const openCreate = () => {
    setCreatingUsed(true)
    setCreating(true)
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={t("workspace.switch", { name: current.name })}
              className={cn(
                "flex min-w-0 items-center gap-2.5 rounded-lg text-left transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40 data-popup-open:bg-wash",
                compact
                  ? "w-full p-1.5"
                  : "-mx-1.5 w-[calc(100%+0.75rem)] p-1.5"
              )}
            />
          }
        >
          <WorkspaceAvatar
            id={current.id}
            name={current.name}
            avatar={current.avatar}
          />
          <span className="min-w-0 flex-1 whitespace-nowrap transition-opacity duration-200 group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0">
            <span className="block truncate text-[14px] leading-tight font-semibold tracking-[-0.01em]">
              {current.name}
            </span>
            <span className="block truncate text-[11.5px] leading-tight text-muted-foreground">
              {t(ROLE_LABEL[current.role])}
              {current.members > 1 &&
                ` · ${t("workspace.people", { count: current.members })}`}
            </span>
          </span>
          <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-opacity duration-200 group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("workspace.title")}</DropdownMenuLabel>
            {(me.data?.workspaces ?? []).map((w) => (
              <DropdownMenuItem
                key={w.id}
                onClick={() => open(w.id)}
                className="gap-2.5"
              >
                <WorkspaceAvatar
                  id={w.id}
                  name={w.name}
                  avatar={w.avatar}
                  className="size-6 rounded-[7px] text-[11.5px]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{w.name}</span>
                  <span className="block text-[11.5px] text-muted-foreground">
                    {t(ROLE_LABEL[w.role])}
                  </span>
                </span>
                {w.id === current.id && <CheckIcon className="size-4" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() =>
              void navigate({
                to: "/settings",
                search: { section: "workspace" },
              })
            }
          >
            <Settings2Icon />
            {t("workspace.settings")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onPointerEnter={() =>
              void ResponsiveDialog.preload().catch(() => undefined)
            }
            onFocus={() =>
              void ResponsiveDialog.preload().catch(() => undefined)
            }
            onClick={openCreate}
          >
            <PlusIcon />
            {t("workspace.create")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {creatingUsed && (
        <ChunkBoundary
          onError={() => {
            setCreating(false)
            setCreatingUsed(false)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          }}
        >
          <CreateWorkspaceDialog
            open={creating}
            onOpenChange={setCreating}
            onCreated={open}
          />
        </ChunkBoundary>
      )}
    </>
  )
}

function CreateWorkspaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("workspace.create")}
      description={t("workspace.createHint")}
    >
      {open && (
        <CreateWorkspaceForm
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />
      )}
    </ResponsiveDialog>
  )
}

function CreateWorkspaceForm({
  onOpenChange,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void
  onCreated: (id: string) => void
}) {
  const { t } = useI18n()
  const { data: catalog } = useCatalog()
  const [name, setName] = useState("")
  const create = useWrite(api.createWorkspace, {
    success: t("workspace.created"),
  })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (create.isPending) return
    let made
    try {
      made = await create.mutateAsync({
        name,
        reportingCurrency: catalog?.settings.reportingCurrency,
      })
    } catch {
      return // Said by useWrite; the name stays to try again.
    }
    setName("")
    onOpenChange(false)
    onCreated(made.id)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ws-name">{t("workspace.name")}</Label>
        <Input
          id="ws-name"
          value={name}
          maxLength={60}
          autoFocus
          placeholder={t("workspace.namePlaceholder")}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={!name.trim() || create.isPending}>
        {t("workspace.createAction")}
      </Button>
    </form>
  )
}
