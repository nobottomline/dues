import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlugIcon } from "lucide-react"
import { useState } from "react"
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
import { useAgo } from "@/features/account/labels"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, type OAuthGrant } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useMe } from "@/lib/queries"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { accessOf } from "./access"

const GRANTS_KEY = ["oauth-grants"] as const

/**
 * Apps connected to this workspace over OAuth: claude.ai, ChatGPT, Claude
 * Code and other MCP clients someone signed in to. Each acts as the person
 * who connected it; anyone who may edit here, and that person, can
 * disconnect it.
 */
export function ConnectedApps() {
  const { t } = useI18n()
  const workspace = useMe().workspace
  return (
    <section>
      <SectionHead
        title={t("api.apps")}
        hint={t("api.appsHint", { workspace: workspace?.name ?? "" })}
      />
      {/* Apps belong to a workspace: switching shows that one's. */}
      <AppList key={workspace?.id} />
    </section>
  )
}

function AppList() {
  const { t } = useI18n()
  const { ago } = useAgo()
  const errorText = useErrorText()
  const client = useQueryClient()
  const list = useQuery({ queryKey: GRANTS_KEY, queryFn: api.oauthGrants })
  const me = useMe()
  const [target, setTarget] = useState<{
    open: boolean
    grant: OAuthGrant
  } | null>(null)
  const revoke = useMutation({
    mutationFn: ({ id }: { id: string; name: string }) =>
      api.revokeOAuthGrant(id),
    onSuccess: async (_, { name }) => {
      await client.invalidateQueries({ queryKey: GRANTS_KEY })
      toast.success(t("api.appRevoked", { name }))
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const grants = list.data ?? []
  const reveal = useReveal(grants)
  const nameOf = (grant: OAuthGrant) =>
    grant.clientName?.trim() || t("api.appUnnamed")

  if (list.isPending)
    return <div className="h-[68px] rounded-2xl card-surface" />
  if (grants.length === 0)
    return (
      <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed px-4 py-8 text-center">
        <PlugIcon
          className="mb-1 size-5 text-muted-foreground"
          strokeWidth={1.8}
        />
        <p className="text-[13.5px] font-medium">{t("api.appsNone")}</p>
        <p className="text-[12.5px] text-muted-foreground">
          {t("api.appsNoneHint")}
        </p>
      </div>
    )
  return (
    <>
      <div className="@container overflow-hidden rounded-2xl card-surface fold-hold">
        <ul className="fold-hold-content divide-y divide-foreground/8">
          {reveal.visible.map((grant, i) => {
            const preset = accessOf(grant.scopes)
            const access = preset
              ? t(`api.access.${preset}` as MessageKey)
              : grant.scopes
                  .map((s) => t(`api.scope.${s}` as MessageKey))
                  .join(" + ")
            const mine = grant.connectedBy.id === me.data?.user.id
            return (
              <li
                key={grant.id}
                className={cn(
                  "flex items-center gap-3 py-3 pr-2 pl-4",
                  freshRow(reveal, i)
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-medium">
                      {nameOf(grant)}
                    </span>
                    <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11.5px] text-muted-foreground">
                      {access}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                    <span className="font-mono">
                      {grant.clientHost ?? grant.redirectHost}
                    </span>
                    {" · "}
                    {mine
                      ? t("api.appByYou")
                      : t("api.appBy", {
                          name: grant.connectedBy.name ?? "",
                        })}
                    {" · "}
                    {grant.lastUsedAt
                      ? t("api.lastUsed", { when: ago(grant.lastUsedAt) })
                      : t("api.neverUsed")}
                  </div>
                </div>
                {grant.canRevoke && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    aria-label={t("api.appRevokeFor", { name: nameOf(grant) })}
                    onClick={() => setTarget({ open: true, grant })}
                  >
                    {t("api.appRevoke")}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
        <ShowMore
          reveal={reveal}
          as="div"
          className="border-t border-foreground/8"
        />
      </div>
      <AlertDialog
        open={!!target?.open}
        onOpenChange={(open) =>
          !open && setTarget((d) => (d ? { ...d, open: false } : null))
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {t("api.appRevokeTitle", {
                name: target ? nameOf(target.grant) : "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("api.appRevokeHint")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const grant = target?.grant
                setTarget((d) => (d ? { ...d, open: false } : null))
                if (grant) revoke.mutate({ id: grant.id, name: nameOf(grant) })
              }}
            >
              {t("api.appRevoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
