import { open as fsOpen } from "node:fs/promises"
import { isIP } from "node:net"
import { open, type CityResponse, type Reader } from "maxmind"
import type { Place } from "../shared/devices"
import { logger } from "./logger"

/**
 * Where an IP address is, roughly (city and country), for the list of
 * signed-in devices. Answered on this server from an offline database
 * (DB-IP Lite or MaxMind GeoLite2, .mmdb, set with DUES_GEOIP_DB): no
 * address ever leaves the server. Behind Cloudflare, its own visitor
 * location headers can be used instead (DUES_GEO_HEADERS=cloudflare).
 *
 * The city database is large (~130 MB), and it is only needed when a
 * session shows up from a new address, so it is opened on demand and
 * closed again after a few idle minutes.
 */

export type { Place }

export type GeoSource = {
  /** Shown under the list, as the free databases' licences require. */
  attribution: string
  url: string
}

const IDLE_MS = 3 * 60_000
const RETRY_MS = 10 * 60_000
const LANGUAGES = ["en", "ru"]

export class Geo {
  private reader: Promise<Reader<CityResponse> | null> | null = null
  private idle: NodeJS.Timeout | null = null
  /** When opening last failed; tried again after a while (a new download). */
  private failedAt = 0
  private sourceOf: {
    path: string
    source: Promise<GeoSource | null>
  } | null = null

  constructor(
    private readonly options: {
      database: string | undefined
      cloudflareHeaders: boolean
    }
  ) {}

  get enabled() {
    return !!this.options.database || this.options.cloudflareHeaders
  }

  /** Cloudflare's own idea of where the visitor is, when trusted. */
  fromHeaders(headers: Headers | undefined): Place | null {
    if (!this.options.cloudflareHeaders || !headers) return null
    const country = headers.get("cf-ipcountry")?.toUpperCase()
    if (!country || !/^[A-Z]{2}$/.test(country) || country === "XX") return null
    const city = headers.get("cf-ipcity")?.trim()
    return { country, city: city ? { en: city.slice(0, 80) } : null }
  }

  /**
   * Looks addresses up. Private ones answer null without the database;
   * when the database cannot be opened, public ones get no answer at all
   * (so they are asked again later rather than remembered as unknown).
   */
  async lookup(ips: string[]): Promise<Map<string, Place | null>> {
    const found = new Map<string, Place | null>()
    const open = ips.filter(isPublic)
    for (const ip of ips) if (!isPublic(ip)) found.set(ip, null)
    const reader = open.length ? await this.open() : null
    if (reader) for (const ip of open) found.set(ip, placeOf(reader.get(ip)))
    return found
  }

  /**
   * The licence line for the database in use, if any. Read from the
   * file's metadata section at its end, so the database itself stays
   * closed.
   */
  async source(): Promise<GeoSource | null> {
    const path = this.options.database
    if (!path) return null
    if (this.sourceOf?.path !== path) {
      const entry = {
        path,
        // A file that cannot be read now (being replaced, say) is read
        // again next time; only a readable answer is kept.
        source: readSource(path).catch(() => {
          if (this.sourceOf === entry) this.sourceOf = null
          return null
        }),
      }
      this.sourceOf = entry
    }
    return this.sourceOf.source
  }

  private open(): Promise<Reader<CityResponse> | null> {
    if (
      !this.options.database ||
      (this.failedAt && Date.now() - this.failedAt < RETRY_MS)
    )
      return Promise.resolve(null)
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      this.reader = null
      this.idle = null
    }, IDLE_MS)
    this.idle.unref()
    this.reader ??= open<CityResponse>(this.options.database).catch(
      (error: unknown) => {
        // A missing or broken file turns places off for a while, loudly.
        this.failedAt = Date.now()
        this.reader = null
        logger.warn(
          { error: String(error), path: this.options.database },
          "the IP location database could not be opened"
        )
        return null
      }
    )
    return this.reader
  }
}

/** The licences of the free databases, by their `database_type`. */
const LICENCES: [RegExp, GeoSource][] = [
  [
    /^DBIP-/i,
    { attribution: "IP geolocation by DB-IP", url: "https://db-ip.com" },
  ],
  [
    /^GeoLite2-/i,
    {
      attribution: "GeoLite2 data created by MaxMind",
      url: "https://www.maxmind.com",
    },
  ],
]

const METADATA_MARKER = Buffer.from("\xab\xcd\xefMaxMind.com", "latin1")
const TYPE_KEY = Buffer.from("database_type")

/**
 * Reads `database_type` from the metadata at the end of an .mmdb file
 * (MaxMind DB spec: a map after the last marker; the key and its value
 * are short UTF-8 strings, control byte 0b010 + length). Throws when the
 * file cannot be read, so the caller tries again later.
 */
async function readSource(path: string): Promise<GeoSource | null> {
  const file = await fsOpen(path, "r")
  try {
    const { size } = await file.stat()
    const length = Math.min(size, 128 * 1024)
    const tail = Buffer.alloc(length)
    const { bytesRead } = await file.read(tail, 0, length, size - length)
    // Replaced while being read: try again later rather than remember null.
    if (bytesRead !== length) throw new Error("The database changed while read")
    const start = tail.lastIndexOf(METADATA_MARKER)
    if (start < 0) return null
    const meta = tail.subarray(start + METADATA_MARKER.length)
    const key = meta.indexOf(
      Buffer.concat([Buffer.from([0x40 | TYPE_KEY.length]), TYPE_KEY])
    )
    if (key < 0) return null
    const control = meta[key + 1 + TYPE_KEY.length]
    if (control === undefined || control >> 5 !== 2) return null
    const size5 = control & 0x1f
    if (size5 >= 29) return null
    const at = key + 2 + TYPE_KEY.length
    const type = meta.subarray(at, at + size5).toString("utf8")
    return LICENCES.find(([re]) => re.test(type))?.[1] ?? null
  } finally {
    await file.close()
  }
}

function placeOf(record: CityResponse | null): Place | null {
  const country =
    record?.country?.iso_code ?? record?.registered_country?.iso_code
  if (!country) return null
  const names = record?.city?.names as Record<string, string> | undefined
  let city: Record<string, string> | null = null
  for (const language of LANGUAGES) {
    // DB-IP names districts as "Moscow (Tsentralnyy administrativnyy okrug)".
    const name = names?.[language]?.replace(/\s*\(.*\)\s*$/, "").trim()
    if (name) (city ??= {})[language] = name
  }
  return { country, city }
}

function isPublic(ip: string) {
  const version = isIP(ip)
  if (version === 4) {
    const [a, b] = ip.split(".").map(Number)
    return !(
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  if (version === 6) {
    const lower = ip.toLowerCase()
    if (lower.startsWith("::ffff:")) return isPublic(lower.slice(7))
    return !(
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80")
    )
  }
  return false
}
