import { LANGUAGES, type Locale } from "@shared/locales"
import type {
  AccountPasskey,
  Browser,
  Device,
  Place,
  Platform,
} from "@shared/devices"
import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  SmartphoneIcon,
  TabletIcon,
  UsbIcon,
} from "lucide-react"
import { useMemo } from "react"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"

const PLATFORM: Record<Platform, string> = {
  mac: "Mac",
  iphone: "iPhone",
  ipad: "iPad",
  android: "Android",
  windows: "Windows",
  linux: "Linux",
  chromeos: "ChromeOS",
}

const BROWSER: Record<Browser, string> = {
  safari: "Safari",
  chrome: "Chrome",
  firefox: "Firefox",
  edge: "Edge",
  opera: "Opera",
  yandex: "Yandex Browser",
  samsung: "Samsung Internet",
  vivaldi: "Vivaldi",
}

const regionNamesCache = new Map<Locale, Intl.DisplayNames | null>()

function regionNamesFor(locale: Locale): Intl.DisplayNames | null {
  if (regionNamesCache.has(locale)) return regionNamesCache.get(locale)!
  let regions: Intl.DisplayNames | null = null
  try {
    regions = new Intl.DisplayNames([LANGUAGES[locale].intl], {
      type: "region",
    })
  } catch {
    /* very old browsers: show the code */
  }
  regionNamesCache.set(locale, regions)
  return regions
}

/**
 * "Moscow, Россия": the city as the database names it, the country in the
 * reader's language.
 */
export function usePlaceName() {
  const { locale } = useI18n()
  return useMemo(() => {
    const regions = regionNamesFor(locale)
    return (place: Place) => {
      const city = place.city?.[locale] ?? place.city?.en
      const country = regions?.of(place.country) ?? place.country
      return city ? `${city}, ${country}` : country
    }
  }, [locale])
}

/** "iPhone", "Mac": the device alone, for "on iPhone". */
export function useDeviceNames() {
  const { t } = useI18n()
  return useMemo(() => {
    const platform = (d: Device) =>
      d.platform ? PLATFORM[d.platform] : t("security.unknownDevice")
    const client = (d: Device) =>
      d.app ? t("security.app") : d.browser ? BROWSER[d.browser] : null
    return {
      platform,
      /** "Mac · Safari", "iPhone · Dues app". */
      full: (d: Device) => [platform(d), client(d)].filter(Boolean).join(" · "),
    }
  }, [t])
}

/** A phone, tablet or laptop glyph for the device. */
export function DeviceIcon({
  device,
  className,
}: {
  device: Device
  className?: string
}) {
  const props = { className, strokeWidth: 1.8 }
  if (device.kind === "phone") return <SmartphoneIcon {...props} />
  if (device.kind === "tablet") return <TabletIcon {...props} />
  return <LaptopIcon {...props} />
}

/** What the person calls a passkey: their own name, or its provider's. */
export function usePasskeyLabel() {
  const { t } = useI18n()
  return (p: Pick<AccountPasskey, "name" | "provider">) =>
    p.name ??
    p.provider.name ??
    t(
      p.provider.kind === "securityKey"
        ? "security.kind.securityKey"
        : p.provider.synced
          ? "security.kind.synced"
          : "security.kind.device"
    )
}

/** The provider's glyph (Apple, Google, 1Password…) or a generic one. */
export function PasskeyGlyph({
  passkey,
  className,
}: {
  passkey: Pick<AccountPasskey, "provider">
  className?: string
}) {
  const { icon, kind } = passkey.provider
  const Fallback =
    kind === "securityKey"
      ? UsbIcon
      : kind === "device"
        ? FingerprintIcon
        : KeyRoundIcon
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash",
        className
      )}
      aria-hidden
    >
      {icon ? (
        <span
          className="size-[18px] bg-foreground"
          style={{
            maskImage: `url(/api/icons/${icon}.svg)`,
            WebkitMaskImage: `url(/api/icons/${icon}.svg)`,
            maskSize: "contain",
            WebkitMaskSize: "contain",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
            maskPosition: "center",
            WebkitMaskPosition: "center",
          }}
        />
      ) : (
        <Fallback className="size-[18px] text-foreground" strokeWidth={1.8} />
      )}
    </span>
  )
}

type AgoFormatters = {
  rtf: Intl.RelativeTimeFormat
  date: Intl.DateTimeFormat
  dateYear: Intl.DateTimeFormat
}

const agoFormattersCache = new Map<Locale, AgoFormatters>()

function agoFormattersFor(locale: Locale): AgoFormatters {
  let cached = agoFormattersCache.get(locale)
  if (!cached) {
    const intl = LANGUAGES[locale].intl
    cached = {
      rtf: new Intl.RelativeTimeFormat(intl, {
        numeric: "auto",
        style: "short",
      }),
      date: new Intl.DateTimeFormat(intl, {
        day: "numeric",
        month: "short",
      }),
      dateYear: new Intl.DateTimeFormat(intl, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    }
    agoFormattersCache.set(locale, cached)
  }
  return cached
}

/** "just now", "5 min ago", "yesterday", then a date. */
export function useAgo() {
  const { locale, t } = useI18n()
  return useMemo(() => {
    const { rtf, date, dateYear } = agoFormattersFor(locale)
    const day = (iso: string) => {
      const d = new Date(iso)
      return d.getFullYear() === new Date().getFullYear()
        ? date.format(d)
        : dateYear.format(d)
    }
    return {
      day,
      /** Seen in the last two minutes: as good as "now". */
      recent: (iso: string) =>
        Date.now() - new Date(iso).getTime() < 2 * 60_000,
      ago: (iso: string) => {
        const seconds = (Date.now() - new Date(iso).getTime()) / 1000
        if (seconds < 60) return t("security.justNow")
        if (seconds < 3600)
          return rtf.format(-Math.round(seconds / 60), "minute")
        if (seconds < 86_400)
          return rtf.format(-Math.round(seconds / 3600), "hour")
        if (seconds < 7 * 86_400)
          return rtf.format(-Math.round(seconds / 86_400), "day")
        return day(iso)
      },
    }
  }, [locale, t])
}
