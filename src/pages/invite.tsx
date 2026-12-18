import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState, type FormEvent } from "react"
import { toast } from "@/lib/toast"
import { AuthCard } from "@/components/app/auth-card"
import { UsernameField } from "@/components/app/username-field"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { api, ApiError } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useHashToken } from "@/lib/hash-token"
import { dropPendingInvite, keepPendingInvite } from "@/lib/pending-invite"
import { keys } from "@/lib/queries"
import { ROLE_LABEL } from "@/lib/roles"
import {
  announceSession,
  announceSignOut,
  forgetPerson,
  forgetWorkspace,
  rememberWorkspace,
  takeDestination,
} from "@/lib/workspace"

/**
 * Where an invite or a password-reset link lands. The token sits in the
 * #fragment, so it never reaches a server log; it is sent in a header. The
 * way back after signing in to accept one carries it there too, so a reload
 * (or React mounting the page again in development) still has it.
 */
export function InvitePage() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const client = useQueryClient()
  const token = useHashToken()
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api.inspectInvite(token),
    enabled: !!token,
    retry: false,
  })
  const session = useQuery({
    queryKey: keys.session,
    queryFn: api.session,
    enabled: !!token,
  })

  // Back at the invite, its token in the address: no longer waiting.
  useEffect(dropPendingInvite, [])

  const enter = async (workspaceId: string, who?: string) => {
    rememberWorkspace(workspaceId)
    // Signed up just now: this tab holds the new person's data from here,
    // and tabs holding someone else's load afresh.
    if (who) {
      forgetPerson()
      announceSession(who)
      // Nor a page kept for after someone's sign-in: not this person's.
      takeDestination()
    }
    await client.resetQueries()
    await navigate({ to: "/" })
  }

  if (token && (invite.isPending || session.isPending))
    return (
      <AuthCard title="…" subtitle="">
        {null}
      </AuthCard>
    )
  const view = invite.data
  if (!view)
    return (
      <AuthCard title={t("invite.gone")} subtitle={t("invite.goneHint")}>
        <Button variant="outline" onClick={() => navigate({ to: "/" })}>
          {t("invite.home")}
        </Button>
      </AuthCard>
    )

  // A reset link opened at the invite address (older links): send it on.
  if (view.kind === "reset") {
    window.location.replace(`/reset-password#${token}`)
    return null
  }

  const signedIn = !!session.data
  const joinTitle = view.workspace
    ? t("invite.joinTitle", { workspace: view.workspace })
    : t("invite.accountTitle")
  const joinHint = view.workspace
    ? t("invite.joinHint", {
        name: view.invitedBy,
        role: t(ROLE_LABEL[view.role ?? "editor"]),
      })
    : t("invite.accountHint", { name: view.invitedBy })

  if (signedIn) {
    if (!view.workspace)
      return (
        <AuthCard
          title={joinTitle}
          subtitle={t("invite.signedInAs", { name: session.data!.user.name })}
        >
          <SignOutToContinue token={token} />
        </AuthCard>
      )
    return (
      <AuthCard title={joinTitle} subtitle={joinHint}>
        <div className="flex flex-col gap-3">
          <Button
            className="h-10"
            onClick={async () => {
              try {
                // For the person the page names: someone else signed in
                // meanwhile (in another tab) is refused, and the page reads
                // who it is.
                const { workspaceId } = await api.acceptInvite(
                  token,
                  session.data!.user.id
                )
                toast.success(
                  t("invite.joined", { workspace: view.workspace! })
                )
                await enter(workspaceId)
              } catch (error) {
                toast.error(errorText(error))
                // No one is signed in now: the page says so at once, then
                // checks. Someone else signed in: it reads who.
                if (error instanceof ApiError && error.status === 401)
                  client.setQueryData(keys.session, null)
                if (
                  error instanceof ApiError &&
                  (error.status === 409 || error.status === 401)
                )
                  void session.refetch()
              }
            }}
          >
            {t("invite.join")}
          </Button>
          <p className="text-center text-[12.5px] text-muted-foreground">
            {t("invite.signedInAs", { name: session.data!.user.name })}
          </p>
        </div>
      </AuthCard>
    )
  }

  if (view.kind === "join")
    return (
      <AuthCard title={joinTitle} subtitle={joinHint}>
        <Button
          className="h-10 w-full"
          onClick={() => {
            keepPendingInvite(token)
            void navigate({ to: "/login" })
          }}
        >
          {t("invite.signInToJoin")}
        </Button>
      </AuthCard>
    )

  return (
    <AuthCard title={joinTitle} subtitle={joinHint}>
      <SignUpForm token={token} onDone={enter} />
    </AuthCard>
  )
}

function SignOutToContinue({ token }: { token: string }) {
  const { t } = useI18n()
  const client = useQueryClient()
  const errorText = useErrorText()
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-foreground">
        {t("invite.signOutHint")}
      </p>
      <Button
        variant="outline"
        className="h-10"
        onClick={async () => {
          try {
            await api.signOut()
          } catch (error) {
            // Still signed in: nothing changed, and the button stays.
            toast.error(errorText(error))
            return
          }
          forgetWorkspace()
          announceSignOut()
          client.clear()
          window.location.replace(`/invite#${token}`)
          window.location.reload()
        }}
      >
        {t("action.signOut")}
      </Button>
    </div>
  )
}

function SignUpForm({
  token,
  onDone,
}: {
  token: string
  onDone: (workspaceId: string, who?: string) => Promise<void>
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    setError(null)
    try {
      const made = await api.signUpWithInvite({
        token,
        name: name.trim(),
        username: username.trim().toLowerCase(),
        password,
      })
      if (!made.signedIn) {
        // The account exists; signing in right away did not work out (too
        // many sign-ins, say). A page kept for after someone's sign-in is
        // not this person's, at the sign-in they make next either.
        takeDestination()
        toast.success(t("invite.createdSignIn"))
        await navigate({ to: "/login" })
        return
      }
      await onDone(made.workspaceId, made.userId)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="name">{t("setup.name")}</FieldLabel>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
            className="h-10"
          />
        </Field>
        <UsernameField value={username} onChange={setUsername} required />
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor="password">{t("auth.password")}</FieldLabel>
          <Input
            id="password"
            type="password"
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            className="h-10"
          />
          <FieldDescription>{t("setup.passwordHint")}</FieldDescription>
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <Button
          type="submit"
          className="h-10"
          disabled={
            pending ||
            !name.trim() ||
            username.length < 3 ||
            password.length < 10
          }
        >
          {t("invite.create")}
        </Button>
      </FieldGroup>
    </form>
  )
}
