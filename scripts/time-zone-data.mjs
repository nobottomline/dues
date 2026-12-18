#!/usr/bin/env node
// Generates the city search data for the time zone picker:
//   src/data/time-zones/cities.json        zones, cities, renamed ids
//   src/data/time-zones/names.<lang>.json  city names in one UI language
//
// Not part of the build: run it by hand when the data should be refreshed
// (cities rarely move; zones themselves come from the browser's Intl).
//
//   node scripts/time-zone-data.mjs                 # downloads the inputs
//   node scripts/time-zone-data.mjs --source DIR    # uses DIR/cities15000.zip,
//         alternateNamesV2.zip, backward and tzdata-latest.tar.gz
//
// Sources: GeoNames cities15000 + alternateNamesV2 (CC BY 4.0, see NOTICE)
// and the IANA tz database (public domain): `backward` for renamed zones,
// the zone files for abbreviations. Each GeoNames city already names its
// IANA zone, so no geography is computed here.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { promisify } from "node:util"
import { execFile } from "node:child_process"
import * as OpenCC from "opencc-js"

const OUT = "src/data/time-zones"
const SOURCES = {
  "cities15000.zip":
    "https://download.geonames.org/export/dump/cities15000.zip",
  "alternateNamesV2.zip":
    "https://download.geonames.org/export/dump/alternateNamesV2.zip",
  backward: "https://data.iana.org/time-zones/tzdb/backward",
  "tzdata-latest.tar.gz":
    "https://data.iana.org/time-zones/tzdata-latest.tar.gz",
}
/** UI languages and the GeoNames language codes to take names from, best first. */
const LANGUAGES = {
  ru: ["ru"],
  de: ["de"],
  es: ["es"],
  fr: ["fr"],
  ja: ["ja"],
  "pt-BR": ["pt-BR", "pt"],
  tr: ["tr"],
  uk: ["uk"],
  "zh-Hans": ["zh-CN", "zh-Hans", "zh"],
}
/** Languages whose city names must not be written in Latin letters. */
const NON_LATIN = new Set(["ru", "uk", "ja", "zh-Hans"])
/** Kept whatever their size: big enough to be searched for by name. */
const MIN_POPULATION = 250_000
/** Smaller cities kept per zone, so every zone can be found by a town in it. */
const PER_ZONE = 2

const args = process.argv.slice(2)
const sourceAt = args.indexOf("--source")
const dir =
  sourceAt >= 0
    ? args[sourceAt + 1]
    : await mkdtemp(join(tmpdir(), "dues-tz-data-"))

if (sourceAt < 0) {
  for (const [file, url] of Object.entries(SOURCES)) {
    console.error(`downloading ${url}`)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
    await writeFile(join(dir, file), Buffer.from(await response.arrayBuffer()))
  }
}

const provenance = {}
for (const file of Object.keys(SOURCES)) {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(join(dir, file)))
    hash.update(chunk)
  provenance[file] = hash.digest("hex")
}

/**
 * Lines of one file inside a zip, streamed (the names file is ~800 MB).
 * A broken archive must stop the run, not end the stream early and write
 * half a dataset.
 */
async function* zipLines(zip, entry) {
  const child = spawn("unzip", ["-p", join(dir, zip), entry], {
    stdio: ["ignore", "pipe", "inherit"],
  })
  const exited = new Promise((resolve, reject) => {
    child.on("error", reject)
    child.on("close", resolve)
  })
  yield* createInterface({ input: child.stdout, crlfDelay: Infinity })
  const code = await exited
  if (code !== 0) throw new Error(`unzip ${zip} ${entry}: exit code ${code}`)
}

// --- Renamed zones -------------------------------------------------------
// Engines spell some zones differently (Chrome: Asia/Calcutta, Africa/Asmera;
// Safari and GeoNames: Asia/Kolkata, Africa/Asmara). Names CLDR treats as one
// zone (through this Node's ICU) are one row in the picker, under the
// spelling the city data uses. `backward` supplies the old names; it also
// links distinct places IANA merged because their clocks agree since 1970
// (Europe/Amsterdam -> Europe/Brussels), which CLDR keeps apart, and so do we.
const canonical = (id) => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: id }).resolvedOptions()
      .timeZone
  } catch {
    return null
  }
}
const linkNames = new Set()
const knownNames = new Set()
for (const line of (await readFile(join(dir, "backward"), "utf8")).split(
  "\n"
)) {
  const match = /^Link\s+(\S+)\s+(\S+)/.exec(line)
  if (!match) continue
  const [, target, name] = match
  linkNames.add(name)
  for (const id of [target, name]) if (id.includes("/")) knownNames.add(id)
}

// --- Cities --------------------------------------------------------------
const all = []
for await (const line of zipLines("cities15000.zip", "cities15000.txt")) {
  const f = line.split("\t")
  const zone = f[17]
  if (!zone || !canonical(zone)) continue
  all.push({
    id: f[0],
    name: f[1],
    capital: f[7] === "PPLC",
    cc: f[8],
    population: Number(f[14]) || 0,
    zone,
  })
}
all.sort((a, b) => b.population - a.population)

// One spelling per CLDR zone for the data: a current IANA name (not an old
// link name) when the cities use one.
const spelling = new Map()
for (const zone of new Set(all.map((c) => c.zone))) {
  const key = canonical(zone)
  const had = spelling.get(key)
  if (!had || (linkNames.has(had) && !linkNames.has(zone)))
    spelling.set(key, zone)
}
for (const city of all) city.zone = spelling.get(canonical(city.zone))
const renamed = {}
for (const id of new Set([...knownNames, ...spelling.values()])) {
  const to = spelling.get(canonical(id))
  if (to && to !== id) renamed[id] = to
}

// The city a zone is named after (Los Angeles for America/Los_Angeles,
// "Heroica Matamoros" for America/Matamoros) is its face in the picker, so
// it stays whatever its size. Zones named after a country or region
// (Europe/Malta, America/Bahia) show their capital, else their biggest city.
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[_-]/g, " ")
const ownCity = new Map()
for (const city of all) {
  const zone = city.zone
  const named = fold(zone.slice(zone.lastIndexOf("/") + 1))
  const words = ` ${fold(city.name)} `
  if (ownCity.has(zone) || !words.includes(` ${named} `)) continue
  ownCity.set(zone, city)
}

const kept = new Map()
const perZone = new Map()
for (const city of ownCity.values()) {
  kept.set(city.id, city)
  perZone.set(city.zone, 1)
}
for (const city of all) {
  if (kept.has(city.id)) continue
  const count = perZone.get(city.zone) ?? 0
  if (city.population >= MIN_POPULATION || city.capital || count < PER_ZONE) {
    kept.set(city.id, city)
    perZone.set(city.zone, count + 1)
  }
}

// --- Names ---------------------------------------------------------------
// One name per city and language: the preferred one (GeoNames sometimes
// flags it short as well, as with Санкт-Петербург), else a plain one over
// short forms and abbreviations ("СПб", "L.A."); never historic or
// colloquial names.
const simplified = OpenCC.Converter({ from: "t", to: "cn" })
const codes = new Map()
for (const [lang, list] of Object.entries({ en: ["en"], ...LANGUAGES }))
  list.forEach((code, rank) => codes.set(code, { lang, rank }))
const best = new Map() // `${geonameId} ${lang}` -> { name, weight }
const forms = new Map() // `${geonameId} ${lang}` -> every name, for CJK
const CJK = new Set(["ja", "zh-Hans"])
const ADMINISTRATIVE = /(?:特別市|特别市|都|市|府)$/u
for await (const line of zipLines(
  "alternateNamesV2.zip",
  "alternateNamesV2.txt"
)) {
  const f = line.split("\t")
  if (!kept.has(f[1])) continue
  const code = codes.get(f[2])
  if (!code) continue
  const [preferred, short, colloquial, historic] = [f[4], f[5], f[6], f[7]]
  if (colloquial === "1" || historic === "1" || f[9]) continue
  // GeoNames often has Chinese names in traditional characters only (紐約);
  // Simplified Chinese gets them converted (纽约) before anything else.
  const name = code.lang === "zh-Hans" ? simplified(f[3]) : f[3]
  // Romanised forms ("Amusuterudamu") are no name in a non-Latin script.
  if (
    NON_LATIN.has(code.lang) &&
    !/[^\p{Script=Latin}\p{P}\p{Zs}\d]/u.test(name)
  )
    continue
  // Short alphabetic forms are abbreviations; short CJK names (東京) are not.
  const abbreviated =
    short === "1" ||
    name.includes(".") ||
    /^[\p{Script=Latin}\p{Script=Cyrillic}]{1,3}$/u.test(name)
  const weight = code.rank * 4 + (preferred === "1" ? 0 : abbreviated ? 3 : 1)
  const key = `${f[1]} ${code.lang}`
  const had = best.get(key)
  if (!had || weight < had.weight) best.set(key, { name, weight })
  if (CJK.has(code.lang)) {
    const all = forms.get(key) ?? new Set()
    forms.set(key, all.add(name))
  }
}
// Chinese and Japanese names come as administrative units too (東京都,
// ソウル特別市, 大阪市); people call the city 東京, ソウル, 大阪.
for (const [key, chosen] of best) {
  const all = forms.get(key)
  if (!all) continue
  const plain = chosen.name.replace(ADMINISTRATIVE, "")
  if (plain !== chosen.name && all.has(plain)) chosen.name = plain
}

// --- Output --------------------------------------------------------------
const zones = [...new Set([...kept.values()].map((c) => c.zone))].sort()
const zoneIndex = new Map(zones.map((zone, i) => [zone, i]))
const cities = [...kept.values()].sort(
  (a, b) =>
    zoneIndex.get(a.zone) - zoneIndex.get(b.zone) || b.population - a.population
)
const english = (c) => best.get(`${c.id} en`)?.name ?? c.name

const exemplar = zones.map((zone) => {
  const own = ownCity.get(zone)
  if (own) return cities.indexOf(own)
  const capital = cities.findIndex((c) => c.zone === zone && c.capital)
  return capital >= 0 ? capital : cities.findIndex((c) => c.zone === zone)
})

// Abbreviations people type, in winter and in summer: PST and PDT from en,
// CET from en-GB (en says GMT+1), AEST, IST, JST, SGT from the regions that
// use them, and the tz database's own current names (MSK, KST, GMT/BST)
// where no locale has one. Longer patterns like "CE%sT" need rule letters;
// Intl covers those zones.
const tzdata = await mkdtemp(join(tmpdir(), "dues-tzdata-"))
await promisify(execFile)("tar", [
  "-xzf",
  join(dir, "tzdata-latest.tar.gz"),
  "-C",
  tzdata,
])
const tzdbNames = new Map()
for (const region of [
  "africa",
  "antarctica",
  "asia",
  "australasia",
  "europe",
  "northamerica",
  "southamerica",
]) {
  let zone = null
  let format = null
  const flush = () => {
    if (zone && format) tzdbNames.set(zone, format)
  }
  for (const line of (await readFile(join(tzdata, region), "utf8")).split(
    "\n"
  )) {
    const text = line.replace(/#.*/, "")
    // Comments and blank lines sit inside Zone blocks too; only the next
    // directive ends one.
    if (!text.trim()) continue
    const head = /^Zone\s+(\S+)\s+(.*)$/.exec(text)
    const fields = head
      ? head[2].trim().split(/\s+/)
      : /^\s+\S/.test(text)
        ? text.trim().split(/\s+/)
        : null
    if (head) {
      flush()
      zone = head[1]
    } else if (!fields) {
      flush()
      zone = null
      continue
    }
    if (zone && fields) format = fields[2] ?? null
  }
  flush()
}
// The next mid-January and mid-July: one deep in each season wherever the
// clocks change, never in the past (Vancouver keeps one time from 2026-11).
const now = Date.now()
const thisYear = new Date(now).getUTCFullYear()
const probes = [0, 6].map((month) => {
  const date = Date.UTC(thisYear, month, 15)
  return new Date(date >= now ? date : Date.UTC(thisYear + 1, month, 15))
})
const zoneName = (locale, zone, style, at) =>
  new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: style })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value
/** CST, MESZ, ChST, TSİ, GMT: letters, starting with a capital; not UTC. */
const isAbbreviation = (name) =>
  /^\p{Lu}[\p{Lu}\p{Ll}]{1,4}$/u.test(name) && name !== "UTC"
const changes = (zone) =>
  zoneName("en", zone, "shortOffset", probes[0]) !==
  zoneName("en", zone, "shortOffset", probes[1])

// Full English names in winter and summer ("Pacific Standard Time",
// "Pacific Daylight Time"): searched, never shown. Where one is just the
// zone's own name ("India Standard Time"), Intl gives it at run time.
function longNamesOf(zone) {
  const found = new Set()
  for (const at of probes) {
    const name = zoneName("en", zone, "long", at)
    if (
      name &&
      !/^GMT[+-]/.test(name) &&
      name !== zoneName("en", zone, "longGeneric", at)
    )
      found.add(name)
  }
  return [...found].join("|")
}

// Abbreviations people type, in winter and in summer: PST and PDT from en,
// CET from en-GB (en says GMT+1), AEST, IST, JST, SGT, MEZ, BRT, TSİ from
// the regions and languages that use them.
const LOCALES = [
  "en",
  "en-GB",
  "en-AU",
  "en-IN",
  "en-NZ",
  "en-SG",
  "en-ZA",
  "en-HK",
  "ja",
  "de",
  "es",
  "pt-BR",
  "tr",
]
/** Names no locale gives: Moscow time is МСК in Russian too. */
const ALSO = { MSK: ["МСК"] }
function abbreviationsOf(zone) {
  const found = new Set()
  for (const locale of LOCALES)
    for (const at of probes) {
      const name = zoneName(locale, zone, "short", at)
      if (name && isAbbreviation(name)) found.add(name)
    }
  // Then the tz database's own current name, for zones no locale names:
  // MSK, KST, PKT, GMT/BST. A pattern like "K%sT" takes its standard
  // letter (S after a one-letter stem, nothing after a longer one), plus
  // the summer form only if the clocks still change; any doubt is left
  // to the locales above.
  const key = canonical(zone)
  const format = [...tzdbNames].find(([name]) => canonical(name) === key)?.[1]
  if (format) {
    const pattern = /^([A-Z]+)%s([A-Z]*)$/.exec(format)
    if (!pattern) {
      for (const name of format.split("/"))
        if (isAbbreviation(name)) found.add(name)
    } else if (found.size === 0) {
      const [stem, tail] = [pattern[1], pattern[2]]
      const letters = stem.length === 1 ? ["S", "D"] : ["", "S"]
      for (const letter of changes(zone) ? letters : letters.slice(0, 1))
        found.add(stem + letter + tail)
    }
  }
  for (const name of Array.from(found))
    for (const also of ALSO[name] ?? []) found.add(also)
  return [...found].join(" ")
}
const abbreviations = zones.map(abbreviationsOf)
const longNames = zones.map(longNamesOf)

// Zones with no city in the data (Pacific/Kiritimati, America/Adak) still
// get their country (from the tz database's zone.tab), abbreviations and
// full names, under every spelling of them.
const zoneExtras = {}
for (const line of (await readFile(join(tzdata, "zone.tab"), "utf8")).split(
  "\n"
)) {
  const [cc, , zone] = line.split("\t")
  if (!zone || line.startsWith("#") || spelling.get(canonical(zone))) continue
  const key = canonical(zone)
  if (!key) continue
  const extra = [cc, abbreviationsOf(zone), longNamesOf(zone)]
  for (const name of new Set([...knownNames, zone]))
    if (canonical(name) === key) zoneExtras[name] = extra
}

await mkdir(OUT, { recursive: true })
const base = {
  source: {
    attribution:
      "City data from GeoNames (https://www.geonames.org/), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); filtered and reshaped by Dues. Renamed zones from the IANA tz database (public domain).",
    generator: "scripts/time-zone-data.mjs",
    generated: new Date().toISOString().slice(0, 10),
    sha256: provenance,
  },
  renamed,
  zones,
  exemplar,
  abbreviations,
  longNames,
  zoneExtras,
  // [English name, zone index, country, population in thousands, and the
  // GeoNames name when it differs: "New York City", "Köln"; searched only]
  cities: cities.map((c) => {
    const row = [
      english(c),
      zoneIndex.get(c.zone),
      c.cc,
      Math.max(1, Math.round(c.population / 1000)),
    ]
    if (c.name !== english(c)) row.push(c.name)
    return row
  }),
}
await writeFile(join(OUT, "cities.json"), JSON.stringify(base) + "\n")
for (const lang of Object.keys(LANGUAGES)) {
  const names = cities.map((c) => {
    const name = best.get(`${c.id} ${lang}`)?.name
    return name && name !== english(c) ? name : ""
  })
  await writeFile(join(OUT, `names.${lang}.json`), JSON.stringify(names) + "\n")
}
console.error(
  `${cities.length} cities in ${zones.length} zones, ${Object.keys(renamed).length} renamed ids`
)
