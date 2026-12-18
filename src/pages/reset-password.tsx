import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useState, type FormEvent } from "react"
import { toast } from "@/lib/toast"
import { AuthCard } from "@/components/app/auth-card"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useHashToken } from "@/lib/hash-token"

/**
 * Where a password-reset link from a server admin lands. The token sits in
 * the #fragment, so it never reaches a server log; it is sent in a header
 * or the request body.
 */
export function ResetPasswordPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const token = useHashToken()
  const link = useQuery({
    queryKey: ["reset-link", token],
    queryFn: () => api.inspectInvite(token),
    enabled: !!token,
    retry: false,
  })
  if (token && link.isPending)
    return (
      <AuthCard title="…" subtitle="">
        {null}
      </AuthCard>
    )
  if (!link.data || link.data.kind !== "reset")
    return (
      <AuthCard title={t("invite.gone")} subtitle={t("invite.goneHint")}>
        <Button variant="outline" onClick={() => navigate({ to: "/login" })}>
          {t("invite.home")}
        </Button>
      </AuthCard>
    )
  const username = link.data.username ?? ""
  return (
    <AuthCard
      title={t("invite.resetTitle")}
      subtitle={t("invite.resetHint", { username })}
    >
      <ResetForm token={token} username={username} />
    </AuthCard>
  )
}

function ResetForm({ token, username }: { token: string; username: string }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== again) return setError(t("invite.mismatch"))
    setPending(true)
    setError(null)
    try {
      await api.resetWithInvite(token, password)
      toast.success(t("invite.passwordSet", { username }))
      await navigate({ to: "/login" })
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
          <FieldLabel htmlFor="new-password">
            {t("settings.newPassword")}
          </FieldLabel>
          <Input
            id="new-password"
            type="password"
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
            className="h-10"
          />
        </Field>
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor="again">{t("invite.again")}</FieldLabel>
          <Input
            id="again"
            type="password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            autoComplete="new-password"
            required
            className="h-10"
          />
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <Button
          type="submit"
          className="h-10"
          disabled={pending || password.length < 10}
        >
          {t("invite.setPassword")}
        </Button>
      </FieldGroup>
    </form>
  )
}
