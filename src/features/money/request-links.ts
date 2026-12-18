import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "@/lib/toast"
import { api, type ShareLink } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { keys } from "@/lib/queries"

// Under "money": every write refreshes a request's links and activity (a
// payback settles it, a removed request takes its links along). The
// address itself is not: it changes only by the owner's step here.
export const linksKey = (claimId: string) =>
  [...keys.money, "claim-shares", claimId] as const
export const tokenKey = (claimId: string) => ["claim-link", claimId] as const
export const activityKey = (claimId: string) =>
  [...keys.money, "claim-activity", claimId] as const

export const shareUrl = (token: string) =>
  `${window.location.origin}/s#${token}`

/** A link's address, known for this page only, and which link it opens. */
type Known = { linkId: string; token: string }

/** A request's links: the live copyable one, older ones still working, totals. */
export function useRequestLinks(claimId: string, enabled = true) {
  const links = useQuery({
    queryKey: linksKey(claimId),
    queryFn: () => api.claimShares(claimId),
    enabled,
  })
  const all: ShareLink[] = links.data ?? []
  const live = all.find((l) => l.live && l.copyable) ?? null
  const legacy = all.filter((l) => l.live && !l.copyable)
  const opens = all.reduce((sum, l) => sum + l.opens, 0)
  const downloads = all.reduce((sum, l) => sum + l.downloads, 0)
  const lastOpenedAt =
    all
      .map((l) => l.lastOpenedAt)
      .filter((d): d is string => !!d)
      .sort()
      .at(-1) ?? null
  return { links, all, live, legacy, opens, downloads, lastOpenedAt }
}

/**
 * The live link's address. With `reveal`, the address of the link there is
 * is read in the background: one request per link, shared by every place
 * that shows it. `ensure` checks it again, or makes a link when there is
 * none, so it runs only on the owner's explicit step (copy, share, create).
 */
export function useLinkToken(
  claimId: string,
  live: ShareLink | null,
  reveal = false
) {
  const client = useQueryClient()
  const errorText = useErrorText()
  const key = (linkId: string) => [...tokenKey(claimId), linkId] as const
  const refresh = () => {
    void client.invalidateQueries({ queryKey: linksKey(claimId) })
    void client.invalidateQueries({ queryKey: activityKey(claimId) })
  }
  // Kept in memory only, for as long as the page is open.
  const known = useQuery<Known>({
    queryKey: key(live?.id ?? ""),
    queryFn: async () => {
      const linkId = live!.id
      try {
        return { linkId, token: (await api.shareToken(linkId)).token }
      } catch (error) {
        // Revoked or no longer derivable: the list will say so.
        refresh()
        throw error
      }
    },
    enabled: reveal && !!live,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  })
  const token = live && known.data?.linkId === live.id ? known.data.token : null
  const remember = (linkId: string, value: string) =>
    client.setQueryData<Known>(key(linkId), { linkId, token: value })
  const check = useMutation({
    mutationFn: (linkId: string) => api.shareToken(linkId),
    onSuccess: ({ token: value }, linkId) => remember(linkId, value),
    onError: refresh,
  })
  const make = useMutation({
    mutationFn: () => api.shareLink(claimId),
    onSuccess: (link) => {
      remember(link.id, link.token)
      refresh()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeShare(id),
    onSuccess: (_, id) => {
      client.removeQueries({ queryKey: key(id) })
      refresh()
    },
    onError: (error) => toast.error(errorText(error)),
  })
  /**
   * The address, checked with the server at the moment it is copied (the
   * link may have been revoked elsewhere), made when there is none: for an
   * explicit copy or share only.
   */
  const ensure = async () => {
    if (live) {
      try {
        const { token: value } = await check.mutateAsync(live.id)
        return shareUrl(value)
      } catch {
        // Revoked or no longer derivable: a new link below.
      }
    }
    return shareUrl((await make.mutateAsync()).token)
  }
  return {
    token,
    /** The live link's address, once read. */
    url: token ? shareUrl(token) : null,
    /** The live link's address could not be read. */
    failed: !!live && !token && known.isError,
    /** Reads the live link's address again after a failure. */
    retry: () => void known.refetch(),
    retrying: known.isFetching,
    make,
    revoke,
    ensure,
  }
}
