import { currentWorkspace } from "./workspace"

/*
 * The currency this browser last looked at a workspace's spending in. A way
 * of looking, not a setting: it never changes what anyone else sees, so it
 * stays in the browser, one per workspace. The route loader reads it too,
 * so the page opens on it without a figure in another currency first.
 */
const key = () => `dues.spendingCurrency.${currentWorkspace() ?? ""}`

export function rememberedSpendingCurrency(): string | undefined {
  try {
    return localStorage.getItem(key()) ?? undefined
  } catch {
    return undefined
  }
}

/** Undefined goes back to the workspace's default. */
export function rememberSpendingCurrency(code: string | undefined) {
  try {
    if (code) localStorage.setItem(key(), code)
    else localStorage.removeItem(key())
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}
