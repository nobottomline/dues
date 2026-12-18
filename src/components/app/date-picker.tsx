import { isIsoDate, today, type IsoDate } from "@shared/dates"
import { CalendarIcon } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import type { DayPickerLocale } from "react-day-picker"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useI18n } from "@/i18n"
import { useFormat } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * Month names, weekday initials, the first day of the week and the screen
 * reader labels of the calendar, per UI language. Loaded on demand: each
 * is a date-fns locale, and English is built in.
 */
const CALENDAR_LOCALES: Record<string, () => Promise<DayPickerLocale>> = {
  ru: () => import("react-day-picker/locale/ru").then((m) => m.ru),
  de: () => import("react-day-picker/locale/de").then((m) => m.de),
  es: () => import("react-day-picker/locale/es").then((m) => m.es),
  fr: () => import("react-day-picker/locale/fr").then((m) => m.fr),
  ja: () => import("react-day-picker/locale/ja").then((m) => m.ja),
  "pt-BR": () => import("react-day-picker/locale/pt-BR").then((m) => m.ptBR),
  tr: () => import("react-day-picker/locale/tr").then((m) => m.tr),
  uk: () => import("react-day-picker/locale/uk").then((m) => m.uk),
  "zh-Hans": () => import("react-day-picker/locale/zh-CN").then((m) => m.zhCN),
}

const loaded = new Map<string, DayPickerLocale>()

/** The calendar locale for the UI language; English until it has loaded. */
function useCalendarLocale(): DayPickerLocale | undefined {
  const { locale } = useI18n()
  const [, setReady] = useState<string>()
  useEffect(() => {
    const load = CALENDAR_LOCALES[locale]
    if (!load || loaded.has(locale)) return
    let live = true
    load().then(
      (value) => {
        loaded.set(locale, value)
        if (live) setReady(locale)
      },
      () => {
        // Offline with an evicted chunk: English names beat no calendar.
      }
    )
    return () => {
      live = false
    }
  }, [locale])
  return loaded.get(locale)
}

/** Midnight local time on the day, the way DayPicker counts days. */
function toDate(iso: IsoDate): Date {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(y!, m! - 1, d)
}

function toIso(date: Date): IsoDate {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** How far the year dropdown reaches around today and the chosen day. */
const YEARS_BACK = 30
const YEARS_AHEAD = 10

const TRIGGER =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border border-foreground/12 bg-card px-2.5 text-left text-base whitespace-nowrap transition-[color,background-color,border-color,box-shadow] outline-none select-none hover:border-foreground/18 focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive aria-invalid:data-popup-open:border-destructive data-popup-open:border-ring md:text-sm dark:border-foreground/10 dark:bg-wash dark:hover:bg-wash-strong"

/**
 * A calendar-date field: a trigger drawn like an input that opens a month
 * calendar. Values are plain ISO dates (`YYYY-MM-DD`), as everywhere in
 * Dues; an empty string means no date.
 */
export function DatePicker({
  value,
  onChange,
  id,
  placeholder,
  min,
  max,
  clearable = false,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  value: IsoDate | ""
  onChange: (value: IsoDate | "") => void
  id?: string
  /** Shown while there is no date. */
  placeholder?: string
  /** Days before this one cannot be chosen. */
  min?: IsoDate
  /** Days after this one cannot be chosen. */
  max?: IsoDate
  /** Offer a way back to no date. */
  clearable?: boolean
  disabled?: boolean
  className?: string
  "aria-label"?: string
}) {
  const { t } = useI18n()
  const fmt = useFormat()
  const calendarLocale = useCalendarLocale()
  const [open, setOpen] = useState(false)
  const selected = isIsoDate(value) ? toDate(value) : undefined
  const floor = min && isIsoDate(min) ? toDate(min) : undefined
  const ceiling = max && isIsoDate(max) ? toDate(max) : undefined
  const now = toDate(today())
  // The month on screen. Reset to the chosen day (or today) on every open,
  // so browsing away and closing does not leave the next open elsewhere.
  const [month, setMonth] = useState(() => selected ?? now)

  const reach = [now, selected, floor, ceiling].filter((d): d is Date => !!d)
  const years = reach.map((d) => d.getFullYear())
  const startMonth = new Date(Math.min(...years) - YEARS_BACK, 0)
  const endMonth = new Date(Math.max(...years) + YEARS_AHEAD, 11)

  const choose = (next: IsoDate | "") => {
    onChange(next)
    setOpen(false)
  }
  const todayAllowed = (!floor || now >= floor) && (!ceiling || now <= ceiling)
  const popup = useRef<HTMLDivElement>(null)
  // A label names the button; the date it shows must still be announced.
  const valueId = useId()

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setMonth(selected ?? (floor && floor > now ? floor : now))
        setOpen(next)
      }}
    >
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={selected ? valueId : undefined}
        className={cn(TRIGGER, className)}
      >
        <CalendarIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
        <span
          id={valueId}
          className={cn(
            "min-w-0 truncate",
            !selected && "text-muted-foreground"
          )}
        >
          {selected ? fmt.dateSmart(value) : (placeholder ?? "")}
        </span>
      </PopoverTrigger>
      <PopoverContent
        ref={popup}
        className="w-auto gap-0 p-0"
        align="start"
        // Start on the day itself (the chosen one, else today), so arrow
        // keys move through the month at once; the popup would otherwise
        // focus its first button, the previous-month arrow.
        initialFocus={() =>
          popup.current?.querySelector<HTMLElement>(
            "[data-slot=calendar] button[data-day][tabindex='0']"
          ) ?? true
        }
      >
        <Calendar
          mode="single"
          required
          selected={selected}
          onSelect={(day) => choose(toIso(day))}
          month={month}
          onMonthChange={setMonth}
          captionLayout="dropdown"
          startMonth={startMonth}
          endMonth={endMonth}
          disabled={[
            ...(floor ? [{ before: floor }] : []),
            ...(ceiling ? [{ after: ceiling }] : []),
          ]}
          locale={calendarLocale}
          // Compact, like a menu: rows close together, and cells sized
          // for a fingertip on phones and a pointer elsewhere.
          className="p-2 [--cell-size:--spacing(8.5)] md:[--cell-size:--spacing(7)]"
          // Always six weeks: a month of five would shrink the popup, and
          // the popup would flip sides while paging through the year.
          fixedWeeks
          classNames={{
            month: "flex w-full flex-col gap-2",
            week: "mt-0.5 flex w-full",
          }}
        />
        <div className="mx-2 flex items-center justify-between gap-2 border-t border-foreground/8 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!todayAllowed}
            onClick={() => choose(today())}
          >
            {t("common.today")}
          </Button>
          {clearable && selected && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              onClick={() => choose("")}
            >
              {t("action.clear")}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
