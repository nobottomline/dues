import { queryOptions, useQuery } from "@tanstack/react-query"
import type { UpdateOverview } from "@shared/update"
import { useI18n } from "@/i18n"
import { api, type Me } from "./api"
import { useMe, useServerInfo } from "./queries"

export const UPDATE_KEY = ["server-update"] as const

export const updateQuery = queryOptions({
  queryKey: UPDATE_KEY,
  queryFn: ({ signal }) => api.updateOverview(signal),
})

/** From the profile alone, for a route loader: a server admin, not the demo. */
export const isUpdateAdmin = (me: Me | undefined) =>
  me?.user.role === "admin" && me.demo !== true

/** Server admins outside the demo: the only ones the Updates screen is for. */
export function useIsUpdateAdmin() {
  const me = useMe()
  const demo = useServerInfo().data?.demo
  return me.data?.user.role === "admin" && demo === false
}

/**
 * What the server knows about updates. The navigation's dot reads it
 * rarely (an hour); the Updates block asks for a fresher one.
 */
export function useUpdateOverview(
  options: {
    staleTime?: number
    /** How often to read it again, by what it says now. */
    refetchInterval?: (data: UpdateOverview | undefined) => number | false
  } = {}
) {
  const every = options.refetchInterval
  const admin = useIsUpdateAdmin()
  return useQuery({
    ...updateQuery,
    enabled: admin,
    staleTime: options.staleTime ?? 60 * 60_000,
    refetchInterval: every ? (query) => every(query.state.data) : undefined,
  })
}

export type UpdateSignal = "update" | "security" | null

/** A newer release is out: quietly marked, louder for a security fix. */
export function signalOf(overview: UpdateOverview | undefined): UpdateSignal {
  const available = overview?.available
  if (!available) return null
  return available.security ? "security" : "update"
}

/** The signal, with what it means in words (for a title and screen readers). */
export function useUpdateSignal(): { signal: UpdateSignal; hint: string } {
  const { t } = useI18n()
  const { data } = useUpdateOverview()
  const signal = signalOf(data)
  const version = `v${data?.available?.version ?? ""}`
  return {
    signal,
    hint:
      signal === "security"
        ? t("update.signalSecurity", { version })
        : signal
          ? t("update.signal", { version })
          : "",
  }
}
