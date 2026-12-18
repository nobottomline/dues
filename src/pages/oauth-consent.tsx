import { useQuery } from "@tanstack/react-query"
import { ArrowUpRightIcon, ShieldAlertIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { AuthCard } from "@/components/app/auth-card"
import { ChoiceSelect } from "@/components/app/choice-select"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { ACCESS, ACCESS_ORDER, type Access } from "@/features/api/access"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, ApiError, type OAuthRequest } from "@/lib/api"
import { clearOAuthRequest, signedOAuthRequest } from "@/lib/oauth-request"
import { currentWorkspace } from "@/lib/workspace"

/**
 * An app asks to connect over OAuth (server/oauth.ts). The person picks the
 * one workspace it reaches and what it may do there, and sees where they
 * will be sent back: the app's name is its own claim, the address is not.
 * Sign-in happened before (the route sends a signed-out visitor through
 * /login and back here).
 */
export function OAuthConsentPage() {
  const { t } = useI18n()
  const params = new URLSearchParams(window.location.search)
  // Better Auth sends a request it could not hand back to the app here.
  const failed = params.get("error")
  // Read once: forgetting a spent or expired request must not swap the
  // page's question out from under it (the error says which it was).
  const [query] = useState(() => signedOAuthRequest() ?? "")
  const request = useQuery({
    queryKey: ["oauth-request", query],
    queryFn: async () => {
      try {
        return await api.oauthRequest(query)
      } catch (error) {
        // Expired or tampered with: it will never be answered.
        if (error instanceof ApiError && error.status === 400)
          clearOAuthRequest()
        throw error
      }
    },
    enabled: !failed && !!query,
    retry: false,
    staleTime: Infinity,
  })
  if (failed)
    return (
      <Problem
        text={t(
          failed === "access_denied" ? "oauth.denied" : "oauth.error.invalid"
        )}
      />
    )
  if (request.isError || !query)
    return (
      <Problem
        text={t(
          // No request at all is one already answered or long gone.
          !query ||
            (request.error instanceof ApiError && request.error.status === 400)
            ? "oauth.error.expired"
            : "oauth.error.unavailable"
        )}
      />
    )
  return (
    <AuthCard title={t("oauth.title")} subtitle={t("oauth.subtitle")} steady>
      {request.data ? (
        <Consent request={request.data} query={query} />
      ) : (
        <Placeholder />
      )}
    </AuthCard>
  )
}

/** The form's own size while the request loads: nothing moves when it lands. */
function Placeholder() {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      <div className="h-[76px] rounded-2xl bg-wash" />
      <div className="flex flex-col gap-4">
        <div className="h-[62px] rounded-xl bg-wash opacity-60" />
        <div className="h-[62px] rounded-xl bg-wash opacity-60" />
      </div>
      <div className="h-10 rounded-xl bg-wash opacity-60" />
    </div>
  )
}

function Problem({ text }: { text: string }) {
  const { t } = useI18n()
  return (
    <AuthCard title={t("oauth.error.title")} subtitle={text}>
      <Button
        variant="outline"
        className="h-10 w-full"
        render={<a href="/" />}
        nativeButton={false}
      >
        {t("oauth.openDues")}
      </Button>
    </AuthCard>
  )
}

/** The presets a workspace allows, of what the app asked for. */
const presetsFor = (allowed: readonly string[]) =>
  ACCESS_ORDER.filter((a) => ACCESS[a].every((s) => allowed.includes(s)))

function Consent({ request, query }: { request: OAuthRequest; query: string }) {
  const { t } = useI18n()
  // A workspace is usable when at least one whole preset fits in it: an app
  // that asked for writing alone, or for no Dues access at all, fits none.
  const usable = request.workspaces.filter(
    (w) => presetsFor(w.allowed).length > 0
  )
  /** Whether what the app asked for makes any preset, whatever the role. */
  const askable = presetsFor(request.requested).length > 0
  const [workspaceId, setWorkspaceId] = useState(() => {
    const here = currentWorkspace()
    return usable.find((w) => w.id === here)?.id ?? usable[0]?.id ?? ""
  })
  const workspace = usable.find((w) => w.id === workspaceId) ?? null
  const presets = useMemo(
    () => presetsFor(workspace?.allowed ?? []),
    [workspace]
  )
  const [picked, setPicked] = useState<Access | null>(null)
  // The agent preset when it is on offer: an MCP client is an agent.
  const access: Access | null =
    picked && presets.includes(picked)
      ? picked
      : presets.includes("agent")
        ? "agent"
        : (presets[0] ?? null)
  const [state, setState] = useState<
    | "idle"
    | "allowing"
    | "denying"
    | "leaving"
    | "failed"
    | "switched"
    | "expired"
  >("idle")
  const name = request.client.name?.trim() || t("oauth.unnamed")

  const answer = async (accept: boolean) => {
    if (accept && (!workspace || !access)) return
    setState(accept ? "allowing" : "denying")
    try {
      const { url } = await api.oauthConsent(
        accept
          ? {
              accept: true,
              query,
              asUserId: request.user.id,
              workspaceId: workspace!.id,
              scopes: ACCESS[access!],
            }
          : { accept: false, query, asUserId: request.user.id }
      )
      // Answered: a later visit to this page must not offer it again.
      clearOAuthRequest()
      setState("leaving")
      window.location.assign(url)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0
      // Someone else signed in to this browser since the page opened, or
      // the request expired: either way it can no longer be answered.
      if (status === 409 || status === 400) clearOAuthRequest()
      setState(
        status === 409 ? "switched" : status === 400 ? "expired" : "failed"
      )
    }
  }

  const busy = state !== "idle" && state !== "failed"
  if (state === "switched" || state === "expired")
    return (
      <p role="alert" className="text-[14px] leading-relaxed">
        {t(
          state === "switched" ? "oauth.error.switched" : "oauth.error.expired"
        )}
      </p>
    )
  if (state === "leaving")
    return (
      <p role="status" className="text-[14px] leading-relaxed">
        {t("oauth.returning", { host: request.redirectHost })}
      </p>
    )
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-wash px-4 py-3">
        {/* The whole name, wrapped (at most three lines): it is what the
            person recognises, and the mark after it says it is a claim. */}
        <p className="line-clamp-3 text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]">
          {name}{" "}
          <span className="relative -top-px ml-0.5 inline-block rounded-full bg-background px-2 py-0.5 align-middle text-[11px] leading-tight font-normal whitespace-nowrap text-muted-foreground">
            {t("oauth.unverified")}
          </span>
        </p>
        {request.client.host && (
          <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
            {t("oauth.publishedAt", { host: request.client.host })}
          </div>
        )}
        <div className="mt-2 flex min-w-0 items-center gap-1.5 text-[13px]">
          <ArrowUpRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="shrink-0 text-muted-foreground">
            {t("oauth.returnsTo")}
          </span>
          <span
            className="min-w-0 truncate font-mono text-[12.5px] font-medium"
            title={request.redirectUri}
          >
            {request.redirectHost}
          </span>
        </div>
      </div>

      {usable.length === 0 ? (
        <p className="flex gap-2 text-[13.5px] text-muted-foreground">
          <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t(
            request.workspaces.length === 0
              ? "oauth.noWorkspace"
              : !askable
                ? "oauth.noScopes"
                : "oauth.noAccess"
          )}
        </p>
      ) : (
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="oauth-workspace">
              {t("oauth.workspace")}
            </FieldLabel>
            <ChoiceSelect
              id="oauth-workspace"
              value={workspaceId}
              onChange={setWorkspaceId}
              disabled={busy}
              className="h-10"
              choices={usable.map((w) => ({
                value: w.id,
                label: w.name,
                hint:
                  w.role === "viewer"
                    ? t("oauth.viewerOnly")
                    : t(`workspace.role.${w.role}` as MessageKey),
              }))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="oauth-access">{t("api.access")}</FieldLabel>
            <ChoiceSelect
              id="oauth-access"
              value={access ?? "read"}
              onChange={setPicked}
              disabled={busy || presets.length < 2}
              describedBy={
                workspace?.role === "viewer" ? "oauth-viewer" : undefined
              }
              className="h-10"
              choices={presets.map((a) => ({
                value: a,
                label: t(`api.access.${a}` as MessageKey),
                hint: t(`api.access.${a}Hint` as MessageKey),
              }))}
            />
            {/* The hints live in the open lists, as everywhere else: a line
                under the field would change the form's height with the
                choice. Why a viewer's access is fixed is read out here. */}
            {workspace?.role === "viewer" && (
              <span id="oauth-viewer" className="sr-only">
                {t("oauth.viewerOnly")}
              </span>
            )}
          </Field>
        </FieldGroup>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          className="h-10"
          disabled={busy}
          onClick={() => void answer(false)}
        >
          {t("oauth.deny")}
        </Button>
        <Button
          className="h-10"
          disabled={busy || !workspace || !access}
          onClick={() => void answer(true)}
        >
          {t("oauth.allow")}
        </Button>
      </div>
      <p
        role={state === "failed" ? "alert" : undefined}
        className="text-[12.5px] leading-relaxed text-muted-foreground"
      >
        {state === "failed"
          ? t("oauth.error.failed")
          : t("oauth.signedInAs", { name: request.user.name })}
      </p>
    </div>
  )
}
