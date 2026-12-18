import type { TokenScope } from "@/lib/api"

/**
 * What a token or a connected app may do, as three understandable choices,
 * shared by the token dialog and the consent page.
 */
export type Access = "agent" | "read" | "statements"
export const ACCESS: Record<Access, TokenScope[]> = {
  agent: ["read", "write"],
  read: ["read"],
  statements: ["statements"],
}
/** The order pickers list them in: read only, the agent preset, the uploader. */
export const ACCESS_ORDER: Access[] = ["read", "agent", "statements"]
/** The preset a set of scopes matches exactly, or null for another mix. */
export const accessOf = (scopes: TokenScope[]): Access | null =>
  (Object.keys(ACCESS) as Access[]).find(
    (a) =>
      ACCESS[a].length === scopes.length &&
      ACCESS[a].every((s) => scopes.includes(s))
  ) ?? null
