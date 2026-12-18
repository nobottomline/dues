import { memo, useState } from "react"
import type { Service } from "@shared/domain"
import { workspaceUrl } from "@/lib/workspace"
import { urlPath } from "@/lib/url-path"
import { cn } from "@/lib/utils"

type MarkService = Pick<
  Service,
  "id" | "name" | "color" | "icon" | "iconVersion"
> & { iconBg?: string | null }

const CACHE_LIMIT = 4096
const initialsCache = new Map<string, string>()
const lightnessCache = new Map<string, number>()

function initials(name: string): string {
  const hit = initialsCache.get(name)
  if (hit !== undefined) return hit
  const words = name
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .trim()
    .split(/\s+/)
  const out =
    words.length === 1
      ? words[0].slice(0, 2)
      : (words[0][0] + words[1][0]).toUpperCase()
  if (initialsCache.size >= CACHE_LIMIT) initialsCache.clear()
  initialsCache.set(name, out)
  return out
}

const SIZE = {
  xs: "size-4 text-[8px]",
  sm: "size-6 text-[10px]",
  md: "size-8 text-xs",
  lg: "size-11 text-sm",
} as const

/*
 * A squircle-ish tile with a hairline drawn above its content, so an image
 * or a near-white brand color still keeps its edge on a white card.
 */
const TILE =
  "rounded-[28%] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--glass-edge)] after:content-['']"

/** Relative luminance of #RRGGBB, to pick a readable glyph color. */
function lightness(hex: string): number {
  const hit = lightnessCache.get(hex)
  if (hit !== undefined) return hit
  const n = Number.parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  const out = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  if (lightnessCache.size >= CACHE_LIMIT) lightnessCache.clear()
  lightnessCache.set(hex, out)
  return out
}

function BrandOrMonogramTile({
  label,
  bg,
  brand,
  size,
  className,
}: {
  label: string
  bg: string
  brand: string | null
  size: keyof typeof SIZE
  className?: string
}) {
  const glyph = lightness(bg) > 0.5 ? "#0C0B0A" : "#FFFFFF"
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold tracking-tight select-none",
        TILE,
        SIZE[size],
        className
      )}
      style={{ background: bg, color: glyph }}
    >
      {brand ? (
        <span
          className="size-[60%]"
          style={{
            background: glyph,
            maskImage: `url(/api/icons/${brand}.svg)`,
            WebkitMaskImage: `url(/api/icons/${brand}.svg)`,
            maskSize: "contain",
            WebkitMaskSize: "contain",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
            maskPosition: "center",
            WebkitMaskPosition: "center",
          }}
        />
      ) : size === "xs" ? null : (
        initials(label)
      )}
    </span>
  )
}

function CustomServiceIcon({
  service,
  label,
  tone,
  size,
  className,
}: {
  service: MarkService
  label: string
  tone: string
  size: keyof typeof SIZE
  className?: string
}) {
  const [broken, setBroken] = useState(false)
  if (broken) {
    return (
      <BrandOrMonogramTile
        label={label}
        bg={tone}
        brand={null}
        size={size}
        className={className}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden bg-white",
        TILE,
        SIZE[size],
        className
      )}
    >
      <img
        src={workspaceUrl(
          urlPath`/api/v1/services/${service.id}/icon?v=${service.iconVersion ?? ""}`
        )}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(true)}
        className="size-full object-cover"
      />
    </span>
  )
}

/**
 * Service tile: a bundled brand glyph on the service color, an uploaded or
 * fetched image, or a monogram. Every image comes from this server.
 */
export const ServiceMark = memo(function ServiceMark({
  service,
  name,
  color,
  size = "md",
  className,
}: {
  service?: MarkService
  /** Fallbacks when no service object is at hand. */
  name?: string
  color?: string | null
  size?: keyof typeof SIZE
  className?: string
}) {
  const label = service?.name ?? name ?? "?"
  const tone = service?.color ?? color ?? "#8a8a8a"
  const icon = service?.icon ?? null

  if (icon === "custom" && service) {
    return (
      <CustomServiceIcon
        key={`${service.id}:${service.iconVersion ?? ""}`}
        service={service}
        label={label}
        tone={tone}
        size={size}
        className={className}
      />
    )
  }

  const brand = icon?.startsWith("si:") ? icon.slice(3) : null
  // Brand glyphs sit on the brand's own color; monograms use the service color.
  const bg = brand && service?.iconBg ? service.iconBg : tone
  return (
    <BrandOrMonogramTile
      label={label}
      bg={bg}
      brand={brand}
      size={size}
      className={className}
    />
  )
})

export const ColorDot = memo(function ColorDot({
  color,
  className,
}: {
  color: string | null
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", className)}
      style={{ background: color ?? "var(--muted-foreground)" }}
    />
  )
})
