import { fetch as undiciFetch } from "undici"
import { isIP } from "node:net"
import {
  imageSize,
  MAX_ICON_BYTES,
  MAX_ICON_DIMENSION,
  sniffImage,
  validIconDimensions,
} from "./image"
import { webLink, webUrl } from "../shared/web-url"
import { logger } from "./logger"
import {
  BlockedAddressError,
  isPublicAddress,
  publicOnly,
  resolveHost,
} from "./outbound"

export {
  imageSize,
  MAX_ICON_BYTES,
  MAX_ICON_DIMENSION,
  sniffImage,
  validIconDimensions,
}

/* ---------------------------- Bundled brand set --------------------------- */

export type BrandIcon = {
  slug: string
  title: string
  hex: string
  path: string
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "")

type IndexedBrandIcon = {
  icon: BrandIcon
  normalizedTitle: string
}

type BrandSet = {
  catalog: IndexedBrandIcon[]
  bySlug: Map<string, BrandIcon>
  byTitle: Map<string, BrandIcon>
}

/**
 * The brand set and its lookups, loaded lazily via dynamic import so CLI
 * commands and server startup never eagerly parse the 7 MB simple-icons bundle.
 */
let brands: BrandSet | null = null
let loadingBrands: Promise<BrandSet> | null = null

function buildBrandSet(mod: Record<string, unknown>): BrandSet {
  const catalog: IndexedBrandIcon[] = []
  const bySlug = new Map<string, BrandIcon>()
  const byTitle = new Map<string, BrandIcon>()
  for (const v of Object.values(mod)) {
    if (typeof v !== "object" || v === null || !("slug" in v) || !("path" in v))
      continue
    const raw = v as BrandIcon
    const icon: BrandIcon = {
      slug: raw.slug,
      title: raw.title,
      hex: raw.hex,
      path: raw.path,
    }
    const normalizedTitle = normalize(icon.title)
    catalog.push({ icon, normalizedTitle })
    bySlug.set(icon.slug, icon)
    byTitle.set(normalizedTitle, icon)
  }
  return { catalog, bySlug, byTitle }
}

/** Loads the bundled brand icon catalog once on demand. */
export async function loadBrandIcons(): Promise<BrandSet> {
  if (brands) return brands
  loadingBrands ??= import("simple-icons")
    .then((mod) => {
      brands = buildBrandSet(mod as Record<string, unknown>)
      return brands
    })
    .catch((error) => {
      loadingBrands = null
      throw error
    })
  return loadingBrands
}

export function brandIcon(slug: string): BrandIcon | undefined {
  return brands?.bySlug.get(slug)
}

export function brandSvg(icon: BrandIcon): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${icon.path}"/></svg>`
}

export function searchBrandIcons(query: string, limit = 48): BrandIcon[] {
  const full = rankBrandIcons(normalize(query), limit)
  if (full.length > 0) return full
  // "Z.ai GLM Coding" finds nothing as a whole; fall back to its words.
  const seen = new Set<string>()
  const out: BrandIcon[] = []
  for (const word of query
    .split(/[\s\-–—_/|·]+/)
    .map(normalize)
    .filter((w) => w.length >= 2)) {
    for (const icon of rankBrandIcons(word, limit)) {
      if (!seen.has(icon.slug)) {
        seen.add(icon.slug)
        out.push(icon)
      }
    }
  }
  return out.slice(0, limit)
}

function rankBrandIcons(q: string, limit: number): BrandIcon[] {
  if (!q || !brands) return []
  const scored: { icon: BrandIcon; score: number }[] = []
  for (const { icon, normalizedTitle: title } of brands.catalog) {
    let score = -1
    if (icon.slug === q || title === q) score = 0
    else if (title.startsWith(q) || icon.slug.startsWith(q)) score = 1
    else if (title.includes(q) || icon.slug.includes(q)) score = 2
    if (score >= 0) scored.push({ icon, score })
  }
  return scored
    .sort(
      (a, b) => a.score - b.score || a.icon.title.length - b.icon.title.length
    )
    .slice(0, limit)
    .map(({ icon }) => icon)
}

/**
 * Best-effort match of a service to a bundled brand: the full name, then
 * shorter word prefixes ("Apple Developer Program" → "Apple"), then the
 * website's registrable label ("cursor.com" → "cursor").
 */
export function matchBrandIcon(
  name: string,
  website?: string | null
): BrandIcon | undefined {
  if (!brands) return undefined
  const words = name
    .split(/[\s\-–—_/|·.]+/)
    .map(normalize)
    .filter(Boolean)
  const { bySlug, byTitle } = brands
  for (let n = words.length; n >= 1; n--) {
    const key = words.slice(0, n).join("")
    if (key.length < 3) continue
    const hit = bySlug.get(key) ?? byTitle.get(key)
    if (hit) return hit
  }
  // Read as the app reads it, so a website stored without a scheme counts.
  const link = webLink(website)
  if (link) {
    const host = new URL(link.href).hostname.replace(/^www\./, "")
    const label = normalize(host.split(".")[0] ?? "")
    if (label.length >= 3) return bySlug.get(label) ?? byTitle.get(label)
  }
  return undefined
}

/* ------------------------- Fetching a site's icon ------------------------- */

const USER_AGENT = "Mozilla/5.0 (compatible; Dues icon fetcher)"
const TIMEOUT_MS = 8_000
const MAX_HTML_BYTES = 1024 * 1024
const MAX_REDIRECTS = 5
const MAX_CANDIDATES = 6
const TOTAL_BUDGET_MS = 20_000

/**
 * Refuses URLs that are not public http(s) endpoints (no SSRF into the
 * host, its own public address or the LAN). The connector checks again on
 * connect (`publicOnly`); this answers before anything is sent.
 */
async function assertPublicUrl(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("Only http(s) URLs are allowed")
  if (url.username || url.password)
    throw new Error("Credentials in URLs are not allowed")
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const addresses = isIP(host)
    ? [host]
    : (await resolveHost(host)).map((r) => r.address)
  const refused = addresses.find((a) => !isPublicAddress(a))
  if (addresses.length === 0 || refused !== undefined)
    throw new BlockedAddressError(refused ?? host)
}

async function fetchPublic(
  url: URL,
  maxBytes: number,
  deadline: number
): Promise<{ url: URL; type: string; body: Buffer }> {
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current)
    const left = deadline - Date.now()
    if (left <= 0) throw new Error("Timed out")
    const response = await undiciFetch(current, {
      redirect: "manual",
      dispatcher: publicOnly,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,image/*;q=0.9,*/*;q=0.5",
      },
      signal: AbortSignal.timeout(Math.min(left, TIMEOUT_MS)),
    })
    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get("location")
    ) {
      await response.body?.cancel()
      current = new URL(response.headers.get("location")!, current)
      continue
    }
    if (!response.ok || !response.body) {
      // An unread body keeps its connection busy until it is collected.
      await response.body?.cancel()
      throw new Error(`${current.host} responded ${response.status}`)
    }
    const declared = Number(response.headers.get("content-length") ?? 0)
    if (declared > maxBytes) {
      await response.body.cancel()
      throw new Error("Response is too large")
    }
    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > maxBytes) throw new Error("Response is too large")
        chunks.push(Buffer.from(chunk))
      }
    } finally {
      // Leaving the loop early (too large, a timeout) releases the stream
      // and its connection instead of leaving them to the collector.
      await response.body.cancel().catch(() => {})
    }
    return {
      url: current,
      type: response.headers.get("content-type") ?? "",
      body: Buffer.concat(chunks),
    }
  }
  throw new Error("Too many redirects")
}

type Candidate = { href: string; score: number }

function iconCandidates(html: string): Candidate[] {
  const out: Candidate[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel =
      /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? ""
    const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]
    if (
      !href ||
      !/(^|\s)(icon|apple-touch-icon|apple-touch-icon-precomposed)(\s|$)/.test(
        rel
      )
    )
      continue
    const sizes = /\bsizes\s*=\s*["']?(\d+)x\d+/i.exec(tag)?.[1]
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1] ?? ""
    let score = sizes ? Math.min(Number(sizes), 256) : 32
    if (rel.includes("apple-touch-icon")) score = Math.max(score, 180) + 20
    if (type.includes("svg") || href.endsWith(".svg")) score = 150
    out.push({ href: href.replace(/&amp;/g, "&"), score })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Downloads the best icon a website advertises (apple-touch-icon, SVG, PNG, favicon.ico). */
export async function fetchSiteIcon(
  website: string
): Promise<{ mime: string; data: Buffer; source: string }> {
  const address = webUrl(website)
  if (!address) throw new Error("Only http(s) URLs are allowed")
  const start = new URL(address)
  // Refuse non-public targets outright, before any fallback is tried.
  await assertPublicUrl(start)
  // One budget for the whole search, however many candidates a page lists.
  const deadline = Date.now() + TOTAL_BUDGET_MS
  let base = start
  let candidates: Candidate[] = []
  try {
    const page = await fetchPublic(start, MAX_HTML_BYTES, deadline)
    base = page.url
    if (page.type.includes("html"))
      candidates = iconCandidates(page.body.toString("utf8"))
  } catch (error) {
    // Bot protection often blocks the page but not the well-known icon paths.
    logger.debug(
      { website, error: String(error) },
      "website page unavailable, trying well-known icon paths"
    )
  }
  candidates.push(
    { href: "/apple-touch-icon.png", score: 1 },
    { href: "/favicon.ico", score: 0 }
  )
  const seen = new Set<string>()
  let tried = 0
  for (const candidate of candidates) {
    if (tried >= MAX_CANDIDATES || Date.now() > deadline) break
    let url: URL
    try {
      url = new URL(candidate.href, base)
    } catch {
      continue
    }
    if (seen.has(url.href)) continue
    seen.add(url.href)
    tried++
    try {
      const image = await fetchPublic(url, MAX_ICON_BYTES, deadline)
      const mime = sniffImage(image.body)
      if (mime && validIconDimensions(image.body, mime))
        return { mime, data: image.body, source: url.toString() }
    } catch (error) {
      logger.debug(
        { href: candidate.href, error: String(error) },
        "icon candidate rejected"
      )
    }
  }
  throw new Error("No usable icon found on the website")
}
