import { SpendBars as DirectSpendBars } from "./spend-bars"

/**
 * Re-exported directly with a no-op preload so callers that pre-warmed the
 * former lazy wrapper keep working without a lazy-mount delay.
 */
export const SpendBars = Object.assign(DirectSpendBars, {
  preload: () => Promise.resolve(DirectSpendBars),
})
