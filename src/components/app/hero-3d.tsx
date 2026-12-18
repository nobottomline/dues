import { useSyncExternalStore } from "react"
import { useTheme } from "@/components/theme-provider"
import { cn } from "@/lib/utils"

/** One render per built-in theme; custom themes use their base's. */
const ART: Record<string, string> = {
  frost: "chalk",
  smoke: "onyx",
  graphite: "ink",
  porcelain: "paper",
  onyx: "onyx",
  chalk: "chalk",
}

const DESKTOP_ART_QUERY = "(min-width: 1024px)"

function subscribeDesktopArt(onChange: () => void) {
  const mql = window.matchMedia(DESKTOP_ART_QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

function getDesktopArtSnapshot() {
  return window.matchMedia(DESKTOP_ART_QUERY).matches
}

/**
 * The floating glass D. Pre-rendered (no 3D runtime), ~10 KB per theme,
 * blended into whatever is behind it and feathered at the edges.
 * Skipped below desktop width so phones never download hidden hero art.
 */
export function Hero3D({ className }: { className?: string }) {
  const { active, effects } = useTheme()
  const show = useSyncExternalStore(
    subscribeDesktopArt,
    getDesktopArtSnapshot,
    () => false
  )
  if (!show) return null
  const dark = active.kind === "dark"
  return (
    <img
      src={`/art/hero-${ART[active.base] ?? (dark ? "ink" : "paper")}.webp`}
      alt=""
      aria-hidden
      draggable={false}
      loading="lazy"
      decoding="async"
      className={cn(
        "aspect-[560/630] object-contain select-none",
        effects && "animate-float",
        className
      )}
      style={{
        mixBlendMode: dark ? "lighten" : "darken",
        maskImage: "radial-gradient(closest-side, black 72%, transparent 100%)",
        WebkitMaskImage:
          "radial-gradient(closest-side, black 72%, transparent 100%)",
      }}
    />
  )
}
