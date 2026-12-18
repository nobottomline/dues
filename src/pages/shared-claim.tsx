import { useQuery } from "@tanstack/react-query"
import {
  CheckIcon,
  DownloadIcon,
  ChevronDownIcon,
  GlobeIcon,
  Loader2Icon,
  ReceiptTextIcon,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"
import {
  documentFormat,
  type DocumentLine,
  type DocumentMark,
  type SharedClaim,
} from "@shared/claim-document"
import type { IsoDate } from "@shared/dates"
import { isLocale, LANGUAGES, LANGUAGE_IDS, type Locale } from "@shared/locales"
import { CopyGlyph, useCopied } from "@/components/app/copy-button"
import { Logo } from "@/components/app/logo"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { CATEGORY_ICON } from "@/features/spending/shared"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { urlPath } from "@/lib/url-path"
import { copyText } from "@/lib/clipboard"
import { cn, randomKey } from "@/lib/utils"

/**
 * A payback request as the payer sees it from a share link: no sign-in,
 * read-only, in the reader's language (the browser's, or the one they
 * pick), with the same document as a PDF to keep.
 */
export function SharedClaimPage() {
  // The token lives in the #fragment so it never reaches a server log.
  const [token, setToken] = useState(() => window.location.hash.slice(1))
  useEffect(() => {
    const read = () => setToken(window.location.hash.slice(1))
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])
  // The reader's language: the browser's to begin with, then their pick on
  // this page only (the app's own language setting stays as it is).
  const { locale: initial } = useI18n()
  const [locale, setLocale] = useState<Locale>(initial)
  const f = useMemo(() => documentFormat(locale), [locale])
  const { copy } = f
  const claim = useQuery({
    queryKey: ["shared-claim", token],
    queryFn: () => api.publicClaim(token),
    retry: 1,
    // A revoked or expired link should stop showing the request soon, even
    // in a tab left open.
    staleTime: 0,
    refetchInterval: 60_000,
  })
  const data = claim.data

  // One visit per page load and link, told once the request has shown.
  const told = useRef<string | null>(null)
  useEffect(() => {
    if (!data || told.current === token) return
    told.current = token
    void api.publicOpened(token, randomKey(), locale)
  }, [data, token, locale])

  useEffect(() => {
    // Keep the page out of search engines even if the link leaks.
    const meta = document.createElement("meta")
    meta.name = "robots"
    meta.content = "noindex, nofollow"
    document.head.append(meta)
    return () => meta.remove()
  }, [])
  useEffect(() => {
    if (data) document.title = `${copy.title} ${f.number(data.number)} · Dues`
  }, [data, copy.title, f])

  return (
    <div className="min-h-svh bg-white text-[#1E1A15] [color-scheme:light]">
      <div className="mx-auto max-w-[44rem] px-5 pt-4 pb-12 sm:px-8 sm:pt-6 print:max-w-none print:p-0">
        <header className="flex items-center gap-3 border-b border-black/8 pb-4 print:hidden">
          <span className="flex items-center gap-2.5">
            <Logo className="size-7" />
            <span className="text-[15px] font-semibold tracking-[-0.02em]">
              Dues
            </span>
          </span>
          <span className="ml-auto flex items-center gap-2">
            <LanguageMenu
              value={locale}
              onChange={setLocale}
              label={copy.language}
            />
            {data && (
              <PdfButton token={token} locale={locale} label={copy.download} />
            )}
          </span>
        </header>

        {claim.isPending ? (
          <Paper>
            <div className="flex flex-col gap-4 pt-8">
              <div className="h-4 w-40 animate-pulse rounded bg-black/6" />
              <div className="h-9 w-64 animate-pulse rounded bg-black/6" />
              <div className="h-24 animate-pulse rounded-xl bg-black/4" />
            </div>
          </Paper>
        ) : !data ? (
          <Paper>
            <div className="py-16 text-center">
              <ReceiptTextIcon className="mx-auto mb-4 size-7 text-black/30" />
              <p className="text-[16px] font-medium">
                {claim.isError ? copy.failed : copy.expired}
              </p>
              <p className="mt-1 text-[14px] text-black/55">
                {claim.isError ? null : copy.expiredHint}
              </p>
              {claim.isError && (
                <button
                  type="button"
                  className="mt-5 rounded-lg border border-black/12 px-4 py-2 text-[14px] font-medium hover:bg-black/4"
                  onClick={() => void claim.refetch()}
                >
                  {copy.retry}
                </button>
              )}
            </div>
          </Paper>
        ) : (
          <Document data={data} locale={locale} f={f} />
        )}

        {data && (
          <footer className="mt-10 space-y-1 border-t border-black/8 pt-4 text-[12.5px] leading-relaxed text-black/50 print:hidden">
            <p>
              {data.linkEndsOn
                ? f.say(copy.validUntil, { date: f.date(data.linkEndsOn) })
                : copy.validWhileOpen}
            </p>
            <p>{copy.madeWith}</p>
          </footer>
        )}
      </div>
    </div>
  )
}

function Paper({ children }: { children: ReactNode }) {
  return <main>{children}</main>
}

function Document({
  data,
  locale,
  f,
}: {
  data: SharedClaim
  locale: Locale
  f: ReturnType<typeof documentFormat>
}) {
  const { copy } = f
  const money = (minor: number, currency = data.currency) =>
    f.money(minor, currency)
  const settled = data.status === "settled"
  const share =
    data.totalMinor > 0 ? Math.min(data.receivedMinor / data.totalMinor, 1) : 0
  const partial = !settled && share > 0 && share < 1
  const lineDate = (day: IsoDate) =>
    day.slice(0, 4) === data.requestedOn.slice(0, 4)
      ? f.dayMonth(day)
      : f.date(day)
  const lines = useReveal(data.lines, {
    initial: 30,
    step: 50,
    reset: data.number,
  })
  const revealAll = useRef(lines.all)
  useEffect(() => {
    revealAll.current = lines.all
  }, [lines.all])
  useEffect(() => {
    const onBeforePrint = () => {
      flushSync(() => {
        revealAll.current()
      })
    }
    window.addEventListener("beforeprint", onBeforePrint)
    return () => window.removeEventListener("beforeprint", onBeforePrint)
  }, [])

  return (
    <Paper>
      <div lang={locale} dir={LANGUAGES[locale].dir}>
        {/* Title and who asks whom */}
        <div className="pt-7 pb-6 sm:pt-9">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium tracking-[0.06em] text-black/45 uppercase">
                {copy.title} · {f.number(data.number)}
              </div>
              <h1 className="mt-1.5 text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
                {data.to}
              </h1>
            </div>
            <StatusPill status={data.status} label={copy.status[data.status]} />
          </div>
          <dl className="mt-5 grid max-w-md grid-cols-2 gap-x-6 gap-y-3 text-[13.5px]">
            <div className="min-w-0">
              <dt className="text-[12px] text-black/45">{copy.from}</dt>
              <dd className="truncate font-medium">{data.from}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-black/45">{copy.requested}</dt>
              <dd className="font-medium">{f.date(data.requestedOn)}</dd>
            </div>
          </dl>
        </div>

        {/* What is left: open on the white page, under a rule. */}
        <div className="border-t border-black/8 py-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="max-w-full min-w-0">
              <div
                className={cn(
                  "flex items-center gap-1.5 text-[13px]",
                  settled ? "text-[#3D6B38]" : "text-black/55"
                )}
              >
                {settled && <CheckIcon className="size-4" />}
                {settled
                  ? data.settledOn
                    ? f.say(copy.settledOn, { date: f.date(data.settledOn) })
                    : copy.received
                  : copy.outstanding}
              </div>
              <div
                className={cn(
                  "mt-1.5 text-[clamp(1.625rem,8vw,2.5rem)] leading-tight font-semibold tracking-[-0.03em] break-words tabular-nums",
                  settled && "text-[#3D6B38]"
                )}
              >
                {money(settled ? data.receivedMinor : data.outstandingMinor)}
              </div>
            </div>
            {partial && (
              <div className="max-w-full min-w-0 text-right text-[13px]">
                <div className="text-black/55">{copy.received}</div>
                <div className="font-medium break-words text-[#3D6B38] tabular-nums">
                  {money(data.receivedMinor)}
                </div>
              </div>
            )}
          </div>
          {/* Only a part paid back has a share worth drawing. */}
          {partial && (
            <div className="mt-4 h-1 overflow-hidden rounded-full bg-black/8">
              <div
                className="h-full rounded-full bg-[#3D6B38]"
                style={{ width: `${Math.round(share * 100)}%` }}
              />
            </div>
          )}
        </div>

        {/* How to pay */}
        {data.paymentDetails && !settled && (
          <PaymentDetails text={data.paymentDetails} label={copy.howToPay} />
        )}

        {/* The lines */}
        <div className="pt-6">
          <div className="flex items-baseline justify-between border-b border-black/10 pb-2 text-[12px] font-medium tracking-[0.06em] text-black/45 uppercase">
            <span>{copy.item}</span>
            <span>{copy.amount}</span>
          </div>
          <ul className="divide-y divide-black/6">
            {lines.visible.map((l, i) => (
              <Line
                key={i}
                className={freshRow(lines, i)}
                line={l}
                date={l.date ? lineDate(l.date) : null}
                amount={money(l.amountMinor)}
                original={
                  l.original
                    ? f.say(copy.original, {
                        amount: money(
                          l.original.amountMinor,
                          l.original.currency
                        ),
                      })
                    : null
                }
              />
            ))}
            <ShowMore
              reveal={lines}
              flush
              className="text-black/55 print:hidden [&_button]:text-black/60 [&_button:hover]:bg-black/5 [&_button:hover]:text-black [&_span]:text-black/50"
            />
          </ul>
          <dl className="ml-auto max-w-72 border-t border-black/10 pt-3 pb-1 text-[14px]">
            <div className="flex justify-between gap-4 py-1">
              <dt className="shrink-0 text-black/55">{copy.total}</dt>
              <dd className="min-w-0 text-right break-words tabular-nums">
                {money(data.totalMinor)}
              </dd>
            </div>
            {data.receivedMinor > 0 && (
              <div className="flex justify-between gap-4 py-1">
                <dt className="shrink-0 text-black/55">{copy.received}</dt>
                <dd className="min-w-0 text-right break-words text-[#3D6B38] tabular-nums">
                  −{money(data.receivedMinor)}
                </dd>
              </div>
            )}
            <div className="mt-1 flex justify-between gap-4 border-t border-black/80 pt-2 text-[15px] font-semibold">
              <dt className="shrink-0">{copy.outstanding}</dt>
              <dd className="min-w-0 text-right break-words tabular-nums">
                {money(data.outstandingMinor)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Payments received */}
        {data.payments.length > 0 && (
          <section className="pt-8">
            <h2 className="mb-1.5 text-[12px] font-medium tracking-[0.06em] text-black/45 uppercase">
              {copy.payments}
            </h2>
            <ul className="text-[14px]">
              {data.payments.map((p, i) => (
                <li key={i} className="flex justify-between gap-4 py-1">
                  <span className="shrink-0 text-black/65">
                    {f.date(p.date)}
                  </span>
                  <span className="min-w-0 text-right break-words text-[#3D6B38] tabular-nums">
                    {money(p.amountMinor)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Paper>
  )
}

function StatusPill({
  status,
  label,
}: {
  status: SharedClaim["status"]
  label: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium",
        status === "settled"
          ? "bg-[#3D6B38]/10 text-[#3D6B38]"
          : "bg-[#C8643A]/10 text-[#A84E28]"
      )}
    >
      {status === "settled" ? (
        <CheckIcon className="size-3.5" />
      ) : (
        <span className="size-1.5 rounded-full bg-current" />
      )}
      {label}
    </span>
  )
}

function PaymentDetails({ text, label }: { text: string; label: string }) {
  const { copied, flash } = useCopied()
  return (
    <section className="flex items-start gap-3 border-t border-black/8 py-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-[12px] font-medium tracking-[0.06em] text-black/45 uppercase">
          {label}
        </h2>
        <p className="mt-1 text-[15px] font-medium [overflow-wrap:anywhere] whitespace-pre-line">
          {text}
        </p>
      </div>
      <button
        type="button"
        aria-label={label}
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg text-black/55 transition-colors hover:bg-black/5 hover:text-black/80 print:hidden",
          copied && "text-[#3D6B38] hover:text-[#3D6B38]"
        )}
        onClick={async () => {
          if (await copyText(text)) flash()
        }}
      >
        <CopyGlyph copied={copied} tone="current" />
      </button>
    </section>
  )
}

function Line({
  line,
  date,
  amount,
  original,
  className,
}: {
  line: DocumentLine
  date: string | null
  amount: string
  original: string | null
  className?: string
}) {
  return (
    <li className={cn("flex items-center gap-3 py-3", className)}>
      <Mark mark={line.mark} title={line.title} />
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] leading-snug font-medium break-words">
          {line.title}
          {line.detail && (
            <span className="font-normal text-black/55"> {line.detail}</span>
          )}
        </div>
        {date && <div className="text-[12.5px] text-black/50">{date}</div>}
      </div>
      <div className="max-w-[45%] min-w-0 shrink-0 text-right sm:max-w-[50%]">
        <div className="text-[14.5px] break-words tabular-nums">{amount}</div>
        {original && (
          <div className="text-[12px] break-words text-black/45 tabular-nums">
            {original}
          </div>
        )}
      </div>
    </li>
  )
}

/** The same marks the app shows: brand glyph, image, monogram or category. */
function Mark({ mark, title }: { mark: DocumentMark; title: string }) {
  const tile =
    "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[9px]"
  if (mark.kind === "brand")
    return (
      <span
        aria-hidden
        className={tile}
        style={{ background: mark.background }}
      >
        <span
          className="size-[56%]"
          style={{
            background: mark.glyph,
            maskImage: `url(/api/icons/${mark.slug}.svg)`,
            WebkitMaskImage: `url(/api/icons/${mark.slug}.svg)`,
            maskSize: "contain",
            WebkitMaskSize: "contain",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
            maskPosition: "center",
            WebkitMaskPosition: "center",
          }}
        />
      </span>
    )
  if (mark.kind === "image")
    return (
      <span
        aria-hidden
        className={cn(tile, "bg-white ring-1 ring-black/8 ring-inset")}
      >
        <img
          src={mark.src}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      </span>
    )
  if (mark.kind === "monogram")
    return (
      <span
        aria-hidden
        className={cn(tile, "text-[12px] font-semibold")}
        style={{ background: mark.background, color: mark.glyph }}
      >
        {mark.text}
      </span>
    )
  const Glyph = (mark.key && CATEGORY_ICON[mark.key]) || ReceiptTextIcon
  return (
    <span aria-hidden className={cn(tile, "bg-black/[0.04]")} title={title}>
      <Glyph className="size-[18px] text-black/55" strokeWidth={1.8} />
    </span>
  )
}

/** One frame for both header controls, so they match to the pixel. */
const control =
  "flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13.5px] font-medium transition-colors"

function LanguageMenu({
  value,
  onChange,
  label,
}: {
  value: Locale
  onChange: (locale: Locale) => void
  label: string
}) {
  return (
    <label
      className={cn(
        control,
        "relative border-black/12 bg-white transition-[color,background-color,border-color,box-shadow] hover:bg-black/[0.03] has-focus-visible:border-[#1E1A15] has-focus-visible:ring-1 has-focus-visible:ring-[#1E1A15]"
      )}
    >
      <GlobeIcon className="size-4 text-black/50" />
      <span className="max-sm:hidden">{LANGUAGES[value].label}</span>
      <span className="sm:hidden">{value.slice(0, 2).toUpperCase()}</span>
      <ChevronDownIcon className="-mr-0.5 size-3.5 text-black/45" />
      {/* A native select: the system picker in every in-app browser, with no
          popup to fight the webview over focus and scrolling. */}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => isLocale(e.target.value) && onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {LANGUAGE_IDS.map((l) => (
          <option key={l} value={l} lang={l}>
            {LANGUAGES[l].label}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * The PDF in the page's language, by a plain form post: the token stays out
 * of the URL, and it downloads in every browser, including the ones inside
 * Telegram and other apps.
 */
function PdfButton({
  token,
  locale,
  label,
}: {
  token: string
  locale: Locale
  label: string
}) {
  const [busy, setBusy] = useState(false)
  return (
    <form
      method="post"
      // The language is in the address as well, so an answer that cannot
      // read the form (too many requests) still speaks it.
      action={urlPath`/api/public/claim/pdf?lang=${locale}`}
      onSubmit={() => {
        setBusy(true)
        setTimeout(() => setBusy(false), 2500)
      }}
    >
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="lang" value={locale} />
      <button
        type="submit"
        aria-label={label}
        className={cn(
          control,
          "border-transparent bg-[#1E1A15] text-white hover:bg-black focus-visible:ring-3 focus-visible:ring-black/25 focus-visible:outline-none"
        )}
      >
        {busy ? (
          <Loader2Icon className="size-4 animate-spin" />
        ) : (
          <DownloadIcon className="size-4" />
        )}
        {/* "PDF" on a phone, beside the language's two letters. */}
        <span className="max-sm:hidden">{label}</span>
        <span className="sm:hidden">PDF</span>
      </button>
    </form>
  )
}
