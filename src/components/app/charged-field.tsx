import { useQuery } from "@tanstack/react-query"
import { minorToNumber, parseAmount, toDecimalString } from "@shared/money"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { useDebounced } from "@/features/spending/shared"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { cn } from "@/lib/utils"

type Quote = {
  amountMinor: number | null
  source: string | null
  rateDay: string | null
}

export type CardCharge = {
  /** What the field shows: the owner's figure, else the rate's. */
  text: string
  minor: number | null
  /** No figure was typed: the field holds the reference rate's estimate. */
  estimated: boolean
  /** The rate's answer; undefined while asked, null when none applies. */
  quote: Quote | null | undefined
}

/**
 * What left a card charged in another currency than the price: the owner's
 * figure (`value`) once typed, until then the day's reference rate applied
 * to the price. The reference rate is a starting point; banks use their own.
 */
export function useCardCharge({
  price,
  cardCurrency,
  day,
  value,
  enabled = true,
}: {
  price: { minor: number | null; currency: string }
  /** Null when the card is charged in the price's currency. */
  cardCurrency: string | null
  day: string
  value: string | null
  enabled?: boolean
}): CardCharge {
  const wanted =
    cardCurrency && price.minor !== null && price.minor > 0
      ? { minor: price.minor, from: price.currency, to: cardCurrency, day }
      : null
  const asked = useDebounced(wanted, 300)
  const query = useQuery({
    queryKey: ["fx-quote", asked],
    queryFn: ({ signal }) =>
      api.fxQuote(asked!.minor, asked!.from, asked!.to, asked!.day, signal),
    enabled: asked !== null && enabled && value === null,
    // A rate never changes once published; a missing one may arrive.
    staleTime: (q) => (q.state.data?.amountMinor == null ? 0 : Infinity),
    retry: false,
  })
  const current =
    !!wanted &&
    !!asked &&
    asked.minor === wanted.minor &&
    asked.from === wanted.from &&
    asked.to === wanted.to &&
    asked.day === wanted.day
  const quote: Quote | null | undefined = !wanted
    ? null
    : current && query.data
      ? query.data
      : current && query.isError
        ? null
        : undefined
  const text =
    value ??
    (quote?.amountMinor != null && cardCurrency
      ? toDecimalString(quote.amountMinor, cardCurrency)
      : "")
  return {
    text,
    minor: cardCurrency && text ? parseAmount(text, cardCurrency) : null,
    estimated: value === null,
    quote,
  }
}

const rateFormatters = new Map<string, Intl.NumberFormat>()

function rateFormatter(intl: string): Intl.NumberFormat {
  let formatter = rateFormatters.get(intl)
  if (!formatter) {
    formatter = new Intl.NumberFormat(intl, { maximumSignificantDigits: 5 })
    rateFormatters.set(intl, formatter)
  }
  return formatter
}

/**
 * The card's charge beside a price in another currency. An estimate reads
 * as one (muted, "≈", the rate's source and day); the bank's own figure
 * shows the rate it implies.
 */
export function ChargedField({
  id,
  label,
  currency,
  charge,
  onChange,
  price,
  error,
}: {
  id: string
  label: string
  currency: string
  charge: CardCharge
  onChange: (value: string) => void
  price: { minor: number | null; currency: string }
  error: string | null
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { quote, estimated } = charge
  const rate =
    !estimated && charge.minor && price.minor
      ? minorToNumber(charge.minor, currency) /
        minorToNumber(price.minor, price.currency)
      : null
  const hint = !price.minor
    ? null
    : estimated
      ? quote === undefined
        ? t("form.chargedLooking")
        : quote?.amountMinor != null
          ? t("form.chargedEstimate", {
              source: t(
                quote.source === "cbr" ? "fx.source.cbr" : "fx.source.ecb"
              ),
              date: f.dateSmart(quote.rateDay ?? ""),
            })
          : t("form.chargedNoRate")
      : rate
        ? t("form.chargedRate", {
            from: price.currency,
            to: currency,
            rate: rateFormatter(f.intl).format(rate),
          })
        : null
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup className="h-10">
        <InputGroupInput
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder={estimated && quote === undefined ? "…" : "0"}
          value={charge.text}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={`${id}-hint`}
          className={cn(
            "font-figure text-[15px]",
            estimated && charge.text && "text-muted-foreground"
          )}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText className="font-figure font-medium">
            {estimated && charge.text ? "≈ " : ""}
            {currency}
          </InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : (
        hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      )}
    </Field>
  )
}
