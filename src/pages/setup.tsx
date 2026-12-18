import { COMMON_CURRENCIES } from "@shared/money"
import { USERNAME } from "@shared/people"
import { useNavigate } from "@tanstack/react-router"
import {
  ChevronDownIcon,
  CircleHelpIcon,
  EyeIcon,
  EyeOffIcon,
  GlobeIcon,
} from "lucide-react"
import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { toast } from "@/lib/toast"
import { AuthCard } from "@/components/app/auth-card"
import { CopyButton } from "@/components/app/copy-button"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { api, ApiError } from "@/lib/api"
import { errorMessageKey, useErrorText } from "@/lib/errors"
import { lazyComponent } from "@/lib/lazy-component"
import { browserTimeZone, offsetLabel, readableZone } from "@/lib/time-zones"
import { cn } from "@/lib/utils"

export { UsernameField } from "@/components/app/username-field"

const LazyTimeZonePicker = lazyComponent(() =>
  import("@/components/app/time-zone-picker").then((m) => m.TimeZonePicker)
)

const preloadTimeZonePicker = () => {
  void LazyTimeZonePicker.preload().catch(() => {})
}

/** Where the token lives, per way of running Dues. */
const TOKEN_COMMANDS = [
  {
    id: "docker",
    label: "Docker",
    command: "docker compose exec dues cat /data/setup-token",
  },
  { id: "node", label: "Node.js", command: "cat ./data/setup-token" },
] as const

/**
 * First run: claim the server with its one-time token and create the owner.
 * Only what has to be typed is open; the workspace defaults are detected and
 * fold into one line.
 */
export function SetupPage() {
  const { t, locale } = useI18n()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const [token, setToken] = useState("")
  // The latest typed token, to tell whether a rejection is still about it.
  const typed = useRef("")
  const [name, setName] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [reveal, setReveal] = useState(false)
  const [currency, setCurrency] = useState(locale === "ru" ? "RUB" : "USD")
  const [timeZone, setTimeZone] = useState(browserTimeZone)
  const [error, setError] = useState<string | null>(null)
  const [badToken, setBadToken] = useState(false)
  const [pending, setPending] = useState(false)

  const usernameValid = !username || USERNAME.test(username.toLowerCase())

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    setError(null)
    setBadToken(false)
    const sent = token
    try {
      await api.setup({
        token: sent.trim(),
        name,
        username: username.trim().toLowerCase() || undefined,
        password,
        reportingCurrency: currency,
        timeZone,
      })
      toast.success(t("setup.done"))
      await navigate({ to: "/login" })
    } catch (err) {
      // A 403 also means a cross-origin request; only this one is the token.
      if (
        err instanceof ApiError &&
        errorMessageKey(err) === "error.setupToken"
      ) {
        if (typed.current !== sent) return
        setBadToken(true)
      }
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthCard steady title={t("setup.title")} subtitle={t("setup.subtitle")}>
      <form onSubmit={submit}>
        <FieldGroup className="gap-4">
          <Field data-invalid={badToken || undefined}>
            <div className="flex items-baseline justify-between gap-2">
              <FieldLabel htmlFor="token">{t("setup.token")}</FieldLabel>
              <TokenTip />
            </div>
            <Input
              id="token"
              value={token}
              onChange={(e) => {
                typed.current = e.target.value
                setToken(e.target.value)
                setBadToken(false)
                setError(null)
              }}
              required
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={badToken || undefined}
              className="h-10 font-mono"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="name">{t("setup.name")}</FieldLabel>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder={t("setup.optional")}
                className="h-10"
              />
            </Field>
            <Field data-invalid={!usernameValid || undefined}>
              <FieldLabel htmlFor="username">{t("auth.username")}</FieldLabel>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
                maxLength={30}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="owner"
                aria-invalid={!usernameValid || undefined}
                className="h-10 font-mono"
              />
            </Field>
          </div>
          {!usernameValid && <FieldError>{t("auth.usernameHint")}</FieldError>}

          <Field>
            <FieldLabel htmlFor="password">{t("auth.password")}</FieldLabel>
            <div className="relative">
              <Input
                id="password"
                type={reveal ? "text" : "password"}
                minLength={10}
                maxLength={256}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="new-password"
                placeholder={t("setup.passwordHint")}
                className="h-10 pr-10"
              />
              {/* A toggle inside the field stays put: no press offset, and
                  centered by flex rather than a translate. */}
              <span className="absolute inset-y-0 right-1.5 flex items-center">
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
          </Field>

          <WorkspaceDefaults
            currency={currency}
            timeZone={timeZone}
            onPreload={preloadTimeZonePicker}
          >
            {(open) => (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3">
                <Field>
                  <FieldLabel htmlFor="currency">
                    {t("setup.currency")}
                  </FieldLabel>
                  <Select
                    value={currency}
                    onValueChange={(v) => setCurrency(v as string)}
                  >
                    <SelectTrigger id="currency" className="h-10! w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COMMON_CURRENCIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="time-zone">
                    {t("settings.timeZone")}
                  </FieldLabel>
                  {open ? (
                    <LazyTimeZonePicker
                      id="time-zone"
                      className="h-10"
                      value={timeZone}
                      onChange={setTimeZone}
                      fallback={
                        <div className="h-10 rounded-lg border border-foreground/12 bg-card dark:bg-wash" />
                      }
                    />
                  ) : (
                    <div className="h-10" />
                  )}
                </Field>
              </div>
            )}
          </WorkspaceDefaults>

          {error && <FieldError>{error}</FieldError>}
          <Button
            type="submit"
            className="h-10"
            disabled={pending || password.length < 10 || !token.trim()}
          >
            {t("setup.create")}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}

/** "Where is it?": the commands that print the token, on hover or tap. */
function TokenTip() {
  const { t } = useI18n()
  const [kind, setKind] = useState<string>(TOKEN_COMMANDS[0].id)
  const current = TOKEN_COMMANDS.find((k) => k.id === kind) ?? TOKEN_COMMANDS[0]
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={120}
        closeDelay={180}
        className="flex items-center gap-1 rounded-full text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 data-[popup-open]:text-foreground"
      >
        <CircleHelpIcon className="size-3.5" />
        {t("setup.tokenWhere")}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-2rem))] gap-3 p-3.5"
      >
        <div>
          <p className="text-[13.5px] font-semibold tracking-[-0.01em]">
            {t("setup.tokenTipTitle")}
          </p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
            {t("setup.tokenTipLead")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex gap-1 text-[12px] font-medium text-muted-foreground">
            {TOKEN_COMMANDS.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={k.id === kind}
                onClick={() => setKind(k.id)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 transition-colors outline-none hover:bg-wash hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40",
                  k.id === kind && "bg-wash-strong text-foreground"
                )}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-wash py-1 pr-1 pl-3">
            <code className="min-w-0 flex-1 py-1 font-mono text-[12.5px] leading-snug break-words">
              <span className="opacity-50 select-none">$ </span>
              {current.command}
            </code>
            <CopyButton
              value={current.command}
              label={t("setup.copyCommand")}
              className="shrink-0"
            />
          </div>
          <p className="text-[12px] text-muted-foreground">
            {t("setup.tokenLogHint")}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Detected defaults as one quiet line that unfolds in place. Height animates
 * through grid rows (0fr to 1fr), so nothing is measured; the summary and the
 * open-state caption cross-fade in the same spot.
 */
function WorkspaceDefaults({
  currency,
  timeZone,
  onPreload,
  children,
}: {
  currency: string
  timeZone: string
  onPreload?: () => void
  children: (open: boolean) => ReactNode
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const id = useId()
  const offset = useMemo(() => offsetLabel(timeZone, new Date()), [timeZone])
  const ease =
    "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"

  return (
    <div
      className={cn(
        "rounded-2xl border border-foreground/8 transition-colors",
        ease,
        open ? "bg-card dark:bg-wash" : "bg-wash hover:bg-wash-strong"
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onPointerEnter={onPreload}
        onFocus={onPreload}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        <GlobeIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="grid min-w-0 flex-1">
          <span className="text-[12px] leading-tight text-muted-foreground">
            {t("setup.workspace")}
          </span>
          <span className="grid">
            <span
              aria-hidden={open}
              className={cn(
                "flex min-w-0 items-center gap-1.5 text-[13.5px] transition-[opacity,translate] [grid-area:1/1]",
                ease,
                open && "-translate-y-1 opacity-0"
              )}
            >
              <span className="font-medium tabular-nums">{currency}</span>
              <span className="text-muted-foreground/60">·</span>
              <span className="truncate" title={readableZone(timeZone)}>
                {readableZone(timeZone.slice(timeZone.lastIndexOf("/") + 1))}
              </span>
              <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
                {offset}
              </span>
            </span>
            <span
              aria-hidden={!open}
              className={cn(
                "truncate text-[13.5px] transition-[opacity,translate] [grid-area:1/1]",
                ease,
                !open && "translate-y-1 opacity-0"
              )}
            >
              {t("setup.workspaceShared")}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-muted-foreground">
          {open ? t("setup.doneEditing") : t("setup.change")}
          <ChevronDownIcon
            className={cn(
              "size-3.5 transition-transform",
              ease,
              open && "rotate-180"
            )}
          />
        </span>
      </button>
      <div
        id={id}
        inert={!open}
        aria-hidden={!open || undefined}
        className={cn(
          "grid transition-[grid-template-rows,opacity]",
          ease,
          open
            ? "grid-rows-[1fr] opacity-100"
            : "pointer-events-none invisible grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-2 px-3 pt-1 pb-3">
            {children(open)}
            <FieldDescription className="text-[12.5px]">
              {t("setup.timeZoneHint")}
            </FieldDescription>
          </div>
        </div>
      </div>
    </div>
  )
}
