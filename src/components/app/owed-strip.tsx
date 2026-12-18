import { Link } from "@tanstack/react-router"
import { ArrowRightIcon, UserRoundIcon } from "lucide-react"
import { Fragment, useMemo } from "react"
import { useI18n } from "@/i18n"
import { useMoneyOwed, useOverviewSummary } from "@/lib/queries"
import { Money } from "./money"

/** Cap rows on Overview so large payer lists never bloat initial DOM. */
const MAX_ROWS = 5
/** Cap per-row currency chips to prevent horizontal overflow on phones. */
const MAX_CURRENCIES = 2

type CurrencyAmount = [currency: string, minor: number]

function CurrencyList({
  items,
  className,
}: {
  items: CurrencyAmount[]
  className?: string
}) {
  const shown = items.slice(0, MAX_CURRENCIES)
  const extra = items.length - shown.length
  return (
    <>
      {shown.map(([cur, v], i) => (
        <Fragment key={cur}>
          {i > 0 && " + "}
          <Money whole minor={v} currency={cur} className={className} />
        </Fragment>
      ))}
      {extra > 0 && (
        <span className="ml-1 font-sans text-[12px] font-normal text-muted-foreground tabular-nums">
          +{extra}
        </span>
      )}
    </>
  )
}

/** Overview summary: top owing payers, per currency. */
export function OwedStrip() {
  const { t } = useI18n()
  const { data } = useMoneyOwed()
  const ledger = useOverviewSummary()
  const defaultCurrency = ledger.data?.reportingCurrency ?? "USD"

  const rows = useMemo(() => {
    if (!data) return []
    const out: {
      id: string
      name: string
      currency: string
      requested: CurrencyAmount[]
      unrequested: CurrencyAmount[]
      hasUnrequested: boolean
      total: CurrencyAmount[]
      weight: number
    }[] = []
    for (const p of data.parties) {
      const currency = p.currency ?? defaultCurrency
      const requested: CurrencyAmount[] = []
      const unrequested: CurrencyAmount[] = []
      const totalMap = new Map<string, number>()
      for (const [cur, v] of Object.entries(p.requested)) {
        if (v !== 0) {
          requested.push([cur, v])
          totalMap.set(cur, (totalMap.get(cur) ?? 0) + v)
        }
      }
      let hasUnrequested = false
      for (const [cur, v] of Object.entries(p.unrequested)) {
        if (v !== 0) {
          unrequested.push([cur, v])
          if (v > 0) hasUnrequested = true
          totalMap.set(cur, (totalMap.get(cur) ?? 0) + v)
        }
      }
      const total: CurrencyAmount[] = []
      let hasPositive = false
      let weight = 0
      for (const [cur, v] of totalMap) {
        if (v !== 0) {
          total.push([cur, v])
          if (v > 0) {
            hasPositive = true
            weight += v
          }
        }
      }
      if (!hasPositive) continue
      out.push({
        id: p.id,
        name: p.name,
        currency,
        requested,
        unrequested,
        hasUnrequested,
        total,
        weight,
      })
    }
    out.sort((a, b) => b.weight - a.weight)
    return out
  }, [data, defaultCurrency])

  if (rows.length === 0) return null
  const visible = rows.slice(0, MAX_ROWS)
  const remaining = rows.length - visible.length

  return (
    <section className="-mt-2 divide-y border-y">
      {visible.map(
        ({
          id,
          name,
          currency,
          requested,
          unrequested,
          hasUnrequested,
          total,
        }) => (
          <div key={id}>
            <Link
              to="/money"
              className="-mx-2 flex items-center gap-3 overflow-hidden rounded-lg px-2 py-3 transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/12">
                <UserRoundIcon className="size-4 text-brand" />
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 basis-36">
                  <span className="block truncate text-[14px] font-medium">
                    {t("money.owesYou", { name })}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {t("money.requestedShort")}{" "}
                    {requested.length ? (
                      <CurrencyList items={requested} />
                    ) : (
                      <Money whole minor={0} currency={currency} />
                    )}{" "}
                    · {t("money.toRequestShort")}{" "}
                    {unrequested.length ? (
                      <CurrencyList
                        items={unrequested}
                        className={hasUnrequested ? "text-warning" : undefined}
                      />
                    ) : (
                      <Money whole minor={0} currency={currency} />
                    )}
                  </span>
                </span>
                <span className="max-w-full shrink-0 truncate font-display text-[18px] leading-tight sm:text-[20px]">
                  <CurrencyList items={total} />
                </span>
              </span>
              <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </div>
        )
      )}
      {remaining > 0 && (
        <div>
          <Link
            to="/money"
            className="-mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-[13px] text-muted-foreground transition-colors outline-none hover:bg-wash hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <span className="truncate font-medium">
              +{remaining} · {t("nav.money")}
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-[12px] tabular-nums">
              {t("list.count", { shown: visible.length, total: rows.length })}
              <ArrowRightIcon className="size-3.5" />
            </span>
          </Link>
        </div>
      )}
    </section>
  )
}
