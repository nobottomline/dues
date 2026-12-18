import { useEffect, useMemo, useState } from "react"
import citiesUrl from "@/data/time-zones/cities.json?url"
import { useI18n } from "@/i18n"
import type { CityData } from "./time-zones"

// Fetched, not imported: as hashed JSON assets they stay out of the
// precache of every install (see vite.config.ts), load when a picker first
// shows up and are cached for offline use from then on.
const nameUrls = import.meta.glob<string>("/src/data/time-zones/names.*.json", {
  query: "?url",
  import: "default",
  eager: true,
})
const namesUrl = (locale: string) =>
  nameUrls[`/src/data/time-zones/names.${locale}.json`]

export type TimeZoneData = { cities: CityData; names: string[] | null }

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return (await response.json()) as T
}

/**
 * One request per file at a time; a failed one is forgotten, so the next
 * attempt (offline now, online later) fetches again.
 */
function cache<T>() {
  const pending = new Map<string, Promise<T>>()
  const done = new Map<string, T>()
  return {
    get: (url: string) => done.get(url),
    load(url: string): Promise<T> {
      let promise = pending.get(url)
      if (!promise) {
        promise = fetchJson<T>(url).then(
          (value) => {
            done.set(url, value)
            return value
          },
          (error: unknown) => {
            pending.delete(url)
            throw error
          }
        )
        pending.set(url, promise)
      }
      return promise
    },
  }
}

const citiesCache = cache<CityData>()
const namesCache = cache<string[]>()

/**
 * City data for the UI language, null until the cities arrive or if they
 * cannot be fetched: the picker then still finds zones by id and offset.
 * The cities work on their own, under English names, if the language's
 * names fail. Waits for both `cities.json` and `names.<locale>.json` to
 * settle before updating state once, avoiding intermediate rebuilds; when
 * `enabled` is false, fetching waits until intent or idle.
 */
export function useTimeZoneData(
  open = false,
  enabled = true
): TimeZoneData | null {
  const { locale } = useI18n()
  const [, setLoaded] = useState(0)
  const url = namesUrl(locale)
  const cities = citiesCache.get(citiesUrl)
  const names = (url && namesCache.get(url)) || null
  const complete = Boolean(cities && (!url || names))

  useEffect(() => {
    if (!enabled || complete) return
    let live = true
    const loads: Promise<unknown>[] = [citiesCache.load(citiesUrl)]
    if (url) loads.push(namesCache.load(url))
    // Re-renders once after both settle (including when a fetch settled
    // between the render and this effect).
    void Promise.allSettled(loads).then(() => {
      if (!live) return
      const nextCities = citiesCache.get(citiesUrl)
      const nextNames = (url && namesCache.get(url)) || null
      if (nextCities !== cities || nextNames !== names) setLoaded((n) => n + 1)
    })
    return () => {
      live = false
    }
  }, [enabled, complete, url, open, cities, names])

  return useMemo(() => (cities ? { cities, names } : null), [cities, names])
}
