import { hexChannels } from "@shared/theme"

export { cn } from "cn"

const COLOR_MIX =
  typeof CSS !== "undefined" &&
  CSS.supports("color", "color-mix(in oklab, red, red)")

/**
 * A #RGB or #RRGGBB color at `strength` over the card color. Safari before 16.2 has
 * no color-mix(); there the color is drawn translucent over what the
 * element sits on, a card, which comes close.
 */
export function cardTint(hex: string, strength: number): string {
  const percent = Math.round(strength * 100)
  const mix = `color-mix(in oklab, ${hex} ${percent}%, var(--card))`
  if (COLOR_MIX || !/^#(?:[0-9a-f]{3}){1,2}$/i.test(hex)) return mix
  return `rgb(${hexChannels(hex)} / ${percent}%)`
}

/**
 * A random key (an Idempotency-Key, a visit id); works on plain HTTP too,
 * where crypto.randomUUID is missing.
 */
export function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}
