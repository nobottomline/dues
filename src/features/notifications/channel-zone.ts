import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import type { NotifyLocale } from "@shared/notify"
import { api } from "@/lib/api"
import { keys } from "@/lib/queries"

/** This browser's time zone. */
export const browserZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * Someone who gets reminders only through channels has no browser that
 * reports where they are: the app says so whenever it is opened. The
 * server applies it only while their zone follows the device, they have
 * an active channel and no push device.
 */
export function useChannelZone(options: {
  userId: string | undefined
  demo: boolean | undefined
  locale: NotifyLocale
}) {
  const client = useQueryClient()
  const { userId, demo, locale } = options
  useEffect(() => {
    if (!userId || demo !== false) return
    void api
      .syncChannelZone({ timeZone: browserZone(), locale })
      .then(async ({ changed }) => {
        if (!changed) return
        if (client.isMutating({ mutationKey: keys.notificationPrefs })) return
        await client.cancelQueries({ queryKey: keys.notifications })
        await client.invalidateQueries({ queryKey: keys.notifications })
      })
      .catch(() => undefined)
  }, [userId, demo, locale, client])
}
