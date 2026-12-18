import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { FingerprintIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { AuthCard } from "@/components/app/auth-card"
import { Logo } from "@/components/app/logo"
import { Silk } from "@/components/app/silk"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { api, ApiError, clearSignOut, lastSignOut, UNREADABLE } from "@/lib/api"
import { errorMessageKey } from "@/lib/errors"
import { passkeysSupported } from "@/lib/passkey-support"
import { pendingInvite } from "@/lib/pending-invite"
import { keys, useServerInfo } from "@/lib/queries"
import { announceSession, forgetPerson, takeDestination } from "@/lib/workspace"

export function LoginPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const client = useQueryClient()
  const info = useServerInfo()
  const [login, setLogin] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<"passkey" | "password" | null>(null)

  // What went wrong besides the credentials: too many attempts, a request
  // refused before they were checked (the app opened at another address),
  // or a server (or network) that did not answer, which is not a wrong
  // password.
  const failure = (err: unknown) =>
    err instanceof ApiError && err.status === 429
      ? t("auth.tooMany")
      : !(err instanceof ApiError) ||
          err.status >= 500 ||
          // An answer that could not be read (a proxy's page): not the
          // server's.
          err.message === UNREADABLE
        ? t("auth.unavailable")
        : err.status === 403 && errorMessageKey(err) === "error.crossOrigin"
          ? t("error.crossOrigin")
          : null

  // `stay` says whether the visitor is still on this page once signed in.
  // `who` is the person signed in, when the sign-in said so.
  const done = async (who: string | null, stay: () => boolean = () => true) => {
    // The browser's session is this person's now: tabs holding someone
    // else's data, or a gone session's, load afresh. Not known whose (the
    // demo), every tab holding data does and reads who it is. Said either
    // way, the visitor still here or not.
    announceSession(who)
    // Taken either way too: a page kept for after signing in is not kept
    // for a later sign-in in this tab.
    const kept = takeDestination()
    if (!stay()) {
      // Gone elsewhere meanwhile (back to an invite, say): that page reads
      // who is signed in again, and the page this tab held stays held, so
      // one of theirs opened again is checked against the new session.
      void client.invalidateQueries({ queryKey: keys.session })
      return
    }
    // Whoever signed in before in this tab may have been someone else:
    // nothing they read is shown to whoever signs in now.
    client.removeQueries({
      predicate: (query) => query.queryKey[0] !== "server-info",
    })
    forgetPerson()
    // Signing in to accept an invite: back to it, its token in the address.
    const invite = pendingInvite()
    if (invite) await navigate({ to: "/invite", hash: invite })
    else if (kept) await navigate({ href: kept })
    else await navigate({ to: "/" })
  }

  const preloadPasskeys = () => {
    void import("@/lib/auth-client").catch(() => {})
  }

  const withPasskey = async () => {
    setPending("passkey")
    setError(null)
    try {
      const { passkeys } = await import("@/lib/auth-client")
      await done(await passkeys.signIn())
    } catch (err) {
      // Too many attempts, a server that did not answer, or a request
      // refused before the passkey was checked: not the passkey itself.
      // (A browser that declined the passkey throws its own error.)
      const known = err instanceof ApiError || err instanceof TypeError
      setError((known && failure(err)) || t("auth.passkeyFailed"))
    } finally {
      setPending(null)
    }
  }

  const withPassword = async (e: FormEvent) => {
    e.preventDefault()
    setPending("password")
    setError(null)
    try {
      const signed = await api.signInPassword(
        password,
        login.trim() || undefined
      )
      await done(
        (signed as { user?: { id?: string } } | null)?.user?.id ?? null
      )
    } catch (err) {
      setError(
        failure(err) ??
          (login.trim() ? t("auth.failed") : t("auth.failedNoUsername"))
      )
    } finally {
      setPending(null)
    }
  }

  // Until it is known whether this is the public demo, nothing is drawn:
  // no sign-in form flashing before the demo opens.
  if (!info.data) return <div className="min-h-svh" />
  if (info.data.demo) return <DemoEntry onEnter={(stay) => done(null, stay)} />

  return (
    <AuthCard title={t("auth.welcome")} subtitle={t("auth.welcomeHint")}>
      <div className="flex flex-col gap-4">
        {passkeysSupported() && (
          <>
            <Button
              size="lg"
              className="h-11 w-full gap-2 text-[14px]"
              onClick={withPasskey}
              onPointerEnter={preloadPasskeys}
              onFocus={preloadPasskeys}
              disabled={pending !== null}
            >
              <FingerprintIcon className="size-[18px]" />
              {t("auth.withPasskey")}
            </Button>
            <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
              <span className="h-px flex-1 bg-foreground/8" />
              {t("auth.or")}
              <span className="h-px flex-1 bg-foreground/8" />
            </div>
          </>
        )}
        <form onSubmit={withPassword}>
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="login">{t("auth.username")}</FieldLabel>
              <Input
                id="login"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                autoComplete="username"
                placeholder={t("auth.usernamePlaceholder")}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="h-10"
              />
            </Field>
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="password">{t("auth.password")}</FieldLabel>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder={t("auth.passwordPlaceholder")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-invalid={!!error || undefined}
                className="h-10"
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <Button
              type="submit"
              variant="outline"
              className="h-10"
              disabled={pending !== null || !password}
            >
              {t("auth.withPassword")}
            </Button>
          </FieldGroup>
        </form>
      </div>
    </AuthCard>
  )
}

/** After signing out of the demo, no tab signs back in by itself for a while. */
const LEFT_FOR_MS = 30 * 60 * 1000
const leftAt = lastSignOut

/**
 * The public demo opens by itself: a visitor who clicked "Live demo" lands
 * in the app, with a short branded moment while the session is made. A
 * button appears only if that fails.
 */
function DemoEntry({
  onEnter,
}: {
  onEnter: (stay: () => boolean) => Promise<void>
}) {
  const { t } = useI18n()
  // Someone who just signed out of the demo is not signed straight back in.
  const [left] = useState(() => Date.now() - leftAt() < LEFT_FOR_MS)
  const [state, setState] = useState<"opening" | "failed" | "left">(
    left ? "left" : "opening"
  )
  const [problem, setProblem] = useState<string | null>(null)
  const started = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const enter = useCallback(
    async (auto = false) => {
      // Only the visitor's own click lifts the sign-out mark.
      if (!auto) clearSignOut()
      // Any sign-out from now on is caught after the sign-in.
      const startedAt = Date.now()
      // Signed out in another tab since this page was drawn: stay out.
      if (auto && Date.now() - leftAt() < LEFT_FOR_MS) return setState("left")
      setState("opening")
      try {
        await api.demoSession()
        // Signed out in another tab while this sign-in was on its way: the
        // session it just made is shared by every tab, so it goes too.
        if (leftAt() >= startedAt) {
          const out = await api.signOut().then(
            () => true,
            () => false
          )
          // Could not end it: the visitor is in after all, so say so honestly.
          if (out) {
            if (live.current) setState("left")
            return
          }
        }
        // Gone back or elsewhere meanwhile: the visitor is not pulled in,
        // but the session made is said, as any sign-in is.
        await onEnter(() => live.current)
      } catch (err) {
        if (!live.current) return
        setProblem(
          err instanceof ApiError && err.status === 429
            ? t("auth.tooMany")
            : t("auth.unavailable")
        )
        setState("failed")
      }
    },
    [onEnter, t]
  )
  useEffect(() => {
    // Once, even when React runs effects twice in development.
    if (started.current || left) return
    started.current = true
    void enter(true)
  }, [enter, left])
  const failed = state === "failed"
  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden px-6">
      <Silk className="opacity-90" />
      <div
        className="relative flex flex-col items-center text-center"
        role="status"
        aria-live="polite"
      >
        <div className="relative">
          {state === "opening" && (
            <span
              aria-hidden
              className="absolute inset-[-10px] rounded-[22px] border border-brand/40 motion-safe:animate-ping motion-safe:[animation-duration:1.6s]"
            />
          )}
          <Logo className="relative size-14" />
        </div>
        <p className="mt-7 text-[20px] font-semibold tracking-[-0.02em]">
          {failed
            ? t("demo.failed")
            : state === "left"
              ? t("demo.left")
              : t("demo.opening")}
        </p>
        <p className="mt-1.5 max-w-xs text-[14px] text-muted-foreground">
          {failed ? problem : t("demo.hint")}
        </p>
        {state !== "opening" ? (
          <Button className="mt-6" onClick={() => void enter()}>
            {failed ? t("demo.retry") : t("demo.again")}
          </Button>
        ) : (
          <div
            aria-hidden
            className="mt-7 h-[3px] w-40 overflow-hidden rounded-full bg-wash-strong"
          >
            <div className="h-full w-1/3 rounded-full bg-brand motion-safe:animate-[demo-progress_1.1s_ease-in-out_infinite]" />
          </div>
        )}
      </div>
    </div>
  )
}
