import { readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import {
  buildZones,
  fold,
  parseOffset,
  searchZones,
  seasonProbes,
  zoneDetail,
  zoneTitle,
  type CityData,
} from "../src/lib/time-zones"

const dir = "src/data/time-zones"
const read = (file: string) => readFileSync(`${dir}/${file}`, "utf8")
const cities = JSON.parse(read("cities.json")) as CityData
const names = (locale: string) =>
  JSON.parse(read(`names.${locale}.json`)) as string[]
const ids = Intl.supportedValuesOf("timeZone")

const zonesIn = (locale: string) =>
  buildZones({
    ids: [...ids, "UTC"],
    data: cities,
    names: locale === "en" ? null : names(locale),
    locale,
  })
const en = zonesIn("en")
const ru = zonesIn("ru")
const first = (zones: typeof en, query: string) => searchZones(zones, query)[0]

describe("time zone search", () => {
  it("finds cities that are not zone ids, in English and the UI language", () => {
    const cases: [string, string][] = [
      ["San Francisco", "America/Los_Angeles"],
      ["seattle", "America/Los_Angeles"],
      ["Munich", "Europe/Berlin"],
      ["Saint Petersburg", "Europe/Moscow"],
      ["Kazan", "Europe/Moscow"],
      ["Osaka", "Asia/Tokyo"],
    ]
    for (const [query, zone] of cases)
      expect(first(en, query)?.zone.id, query).toBe(zone)
    for (const [query, zone] of [
      ["Сан-Франциско", "America/Los_Angeles"],
      ["сан франциско", "America/Los_Angeles"],
      ["Сиэтл", "America/Los_Angeles"],
      ["Мюнхен", "Europe/Berlin"],
      ["Казань", "Europe/Moscow"],
      ["Осака", "Asia/Tokyo"],
      // English still works in another UI language.
      ["San Francisco", "America/Los_Angeles"],
    ])
      expect(first(ru, query)?.zone.id, query).toBe(zone)
  })

  it("shows the city it found next to the zone's own", () => {
    const match = first(ru, "Сан-Франциско")!
    expect(zoneTitle(match.zone, match.city)).toBe("Сан-Франциско")
    expect(zoneDetail(match.zone, match.city)).toBe(
      "Тихоокеанское время · Лос-Анджелес"
    )
    const la = ru.find((z) => z.id === "America/Los_Angeles")!
    expect(zoneTitle(la)).toBe("Лос-Анджелес")
    expect(zoneDetail(la)).toBe("Тихоокеанское время · Соединенные Штаты")
  })

  it("ranks the zone's namesake and big cities first", () => {
    expect(first(en, "london")?.zone.id).toBe("Europe/London")
    expect(first(en, "tokyo")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "new york")?.zone.id).toBe("America/New_York")
    // Every word must sit in one record: the Costa Rican San José.
    expect(first(en, "san jose costa rica")?.zone.id).toBe("America/Costa_Rica")
    expect(first(en, "san jose")?.zone.id).toBe("America/Los_Angeles")
  })

  it("finds zones by name, country, abbreviation, id and offset", () => {
    expect(first(en, "pacific time")?.zone.id).toBe("America/Los_Angeles")
    expect(first(ru, "германия")?.zone.id).toBe("Europe/Berlin")
    expect(first(en, "Europe/Berlin")?.zone.id).toBe("Europe/Berlin")
    const india = searchZones(en, "+5:30").map((m) => m.zone.id)
    expect(india.length).toBeGreaterThan(0)
    expect(india.every((id) => id.startsWith("Asia/"))).toBe(true)
  })

  it("treats renamed ids as one zone", () => {
    // Chrome lists Asia/Calcutta, Safari Asia/Kolkata: the same row either way.
    for (const id of ["Asia/Calcutta", "Asia/Kolkata"]) {
      const [zone] = buildZones({
        ids: [id],
        data: cities,
        names: null,
        locale: "en",
      })
      expect(zoneTitle(zone!)).toBe("Kolkata")
      expect(searchZones([zone!], "kolkata")).toHaveLength(1)
      expect(searchZones([zone!], "calcutta")).toHaveLength(1)
    }
    // A merge in tzdb is not a rename: Amsterdam keeps its own row.
    expect(cities.renamed["Europe/Amsterdam"]).toBeUndefined()
  })

  it("finds zones whose spelling differs between engines", () => {
    // Chrome lists Africa/Asmera and Pacific/Ponape; the data says Asmara, Pohnpei.
    expect(first(en, "asmara")?.zone.id).toMatch(/^Africa\/Asm[ae]ra$/)
    expect(first(en, "palikir")?.zone.id).toMatch(/^Pacific\/(Ponape|Pohnpei)$/)
  })

  it("keeps one row when the stored value is spelled the other way", () => {
    const zones = buildZones({
      ids: ["Asia/Kolkata", "UTC", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    const kolkata = zones.filter((z) => zoneTitle(z) === "Kolkata")
    expect(kolkata.map((z) => z.id)).toEqual(["Asia/Kolkata"])
  })

  it("finds abbreviations in winter and summer", () => {
    for (const abbr of ["PST", "PDT"])
      expect(first(en, abbr)?.zone.id, abbr).toBe("America/Los_Angeles")
    expect(first(en, "cet")?.zone.city?.population).toBeGreaterThan(1000)
    expect(first(en, "est")?.zone.id).toBe("America/New_York")
  })

  it("matches a city with its own country or other words around it", () => {
    expect(first(en, "hanoi vietnam")?.city?.en).toBe("Hanoi")
    expect(first(en, "germany munich")?.city?.en).toBe("Munich")
    expect(first(ru, "германия мюнхен")?.city?.en).toBe("Munich")
    expect(first(en, "pacific seattle")?.city?.en).toBe("Seattle")
  })

  it("ranks a zone's or country's own name above a word in a city", () => {
    expect(first(en, "central time")?.zone.id).toBe("America/Chicago")
    expect(first(ru, "eastern time")?.zone.id).toBe("America/New_York")
    expect(first(en, "east africa time")?.zone.id).toMatch(/^Africa\//)
    expect(first(en, "east africa time")?.city?.country).not.toBe("ZA")
    expect(first(en, "india")?.zone.id).toMatch(/^Asia\/(Kolkata|Calcutta)$/)
    expect(first(en, "uk")?.zone.id).toBe("Europe/London")
    expect(first(en, "new york city")?.city?.en).toBe("New York")
    expect(first(en, "köln")?.zone.id).toBe("Europe/Berlin")
  })

  it("keeps a city's words to its own country", () => {
    expect(searchZones(en, "hanoi thailand")).toEqual([])
    expect(first(en, "kosovo")?.city?.country).toBe("XK")
  })

  it("finds the abbreviations other regions use", () => {
    for (const [abbr, zone] of [
      ["JST", "Asia/Tokyo"],
      ["MSK", "Europe/Moscow"],
      ["AEST", "Australia/Sydney"],
      ["KST", "Asia/Seoul"],
    ])
      expect(first(en, abbr)?.zone.id, abbr).toBe(zone)
  })

  it("puts Saint Petersburg first for St Petersburg", () => {
    expect(first(en, "st petersburg")?.zone.id).toBe("Europe/Moscow")
  })

  it("folds Turkish and other undecomposed letters", () => {
    expect(first(en, "DİYARBAKIR")?.city?.country).toBe("TR")
    expect(first(en, "diyarbakir")?.city?.country).toBe("TR")
  })

  it("finds simplified Chinese names", () => {
    const zh = zonesIn("zh-Hans")
    expect(first(zh, "纽约")?.zone.id).toBe("America/New_York")
    expect(first(zh, "西雅图")?.zone.id).toBe("America/Los_Angeles")
  })

  it("lists UTC first for a zero offset", () => {
    expect(searchZones(en, "+0")[0]?.zone.id).toBe("UTC")
  })

  it("finds exact ids, seasonal names, offsets among words and countries", () => {
    expect(first(en, "Asia/Urumqi")?.zone.id).toBe("Asia/Urumqi")
    expect(first(en, "pacific standard time")?.zone.id).toBe(
      "America/Los_Angeles"
    )
    expect(first(en, "eastern daylight time")?.zone.id).toBe("America/New_York")
    expect(first(en, "tokyo utc+9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "tokyo +9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "ist")?.zone.id).toMatch(
      /^(Asia\/(Kolkata|Calcutta)|Europe\/Dublin)$/
    )
    expect(first(en, "kosovo cet")?.city?.country).toBe("XK")
    expect(first(ru, "сша")?.zone.city?.country).toBe("US")
    expect(first(en, "us")?.zone.city?.country).toBe("US")
    expect(first(en, "wib")?.zone.id).toBe("Asia/Jakarta")
    expect(first(en, "pkt")?.zone.id).toBe("Asia/Karachi")
    // "st" alone is still a prefix.
    expect(searchZones(en, "st").some((m) => m.city?.en === "Stockholm")).toBe(
      true
    )
    expect(parseOffset("+14:30")).toBeNull()
  })

  it("finds summer forms, local abbreviations and CJK names with suffixes", () => {
    expect(first(en, "cdt")?.zone.id).toBe("America/Chicago")
    expect(first(en, "central daylight time")?.zone.id).toBe("America/Chicago")
    expect(first(en, "chile standard time")?.zone.id).toBe("America/Santiago")
    expect(first(en, "chst")?.zone.id).toBe("Pacific/Guam")
    expect(first(en, "mesz")?.zone.city?.country).toBe("DE")
    expect(first(ru, "мск")?.zone.id).toBe("Europe/Moscow")
    expect(first(en, "kiribati +14")?.zone.id).toBe("Pacific/Kiritimati")
    expect(first(en, "tokyo utc + 9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "kolkata 5:30")?.zone.id).toMatch(
      /^Asia\/(Kolkata|Calcutta)$/
    )
    expect(first(en, "+9 utc")?.zone.offset).toBe(540)
    expect(first(en, "GMT 5:30")?.zone.offset).toBe(330)
    expect(first(en, "gmt+5:30")?.zone.offset).toBe(330)
    expect(first(en, "ee. uu.")?.zone.city?.country).toBe("US")
    const zh = zonesIn("zh-Hans")
    expect(first(zh, "纽约市")?.zone.id).toBe("America/New_York")
    const ja = zonesIn("ja")
    expect(first(ja, "東京都")?.zone.id).toBe("Asia/Tokyo")
    expect(first(ja, "京都")?.city?.en).toBe("Kyoto")
  })

  it("finds GMT, bracketed offsets, cityless zones and local seasonal names", () => {
    expect(first(en, "gmt")?.zone.id).toBe("Europe/London")
    expect(first(en, "london gmt")?.zone.id).toBe("Europe/London")
    expect(first(en, "Tokyo (UTC+9)")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "tokyo utc")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "utc")?.zone.id).toBe("UTC")
    expect(first(en, "hadt")?.zone.id).toBe("America/Adak")
    expect(first(en, "lord howe daylight time")?.zone.id).toBe(
      "Australia/Lord_Howe"
    )
    expect(first(ru, "тихоокеанское летнее время")?.zone.id).toBe(
      "America/Los_Angeles"
    )
    const de = zonesIn("de")
    expect(first(de, "mitteleuropäische sommerzeit")?.zone.city?.country).toBe(
      "DE"
    )
    const zh = zonesIn("zh-Hans")
    expect(first(zh, "纽约市 美国")?.zone.id).toBe("America/New_York")
    const ja = zonesIn("ja")
    expect(first(ja, "東京都 日本")?.zone.id).toBe("Asia/Tokyo")
  })

  it("keeps words around an offset as filters", () => {
    expect(first(en, "africa gmt")?.zone.abbr).toContain("gmt")
    // "gmt" outside the offset filters by the abbreviation, with or
    // without a space in the offset.
    for (const query of ["africa gmt utc+0", "africa gmt utc +0"]) {
      const matches = searchZones(en, query)
      expect(matches.length, query).toBeGreaterThan(0)
      for (const match of matches) expect(match.zone.abbr).toContain("gmt")
    }
    expect(searchZones(en, "africa gmt utc+1")).toEqual([])
    expect(first(en, "utc+9")?.zone.offset).toBe(540)
    expect(first(en, "utc 3")?.zone.offset).toBe(180)
    expect(first(en, "GMT 8")?.zone.offset).toBe(480)
    expect(first(en, "kolkata gmt 5:30")?.zone.id).toMatch(
      /^Asia\/(Kolkata|Calcutta)$/
    )
    // "gmt" apart from the offset is the abbreviation: Kolkata uses IST.
    for (const query of ["gmt utc+5:30", "gmt utc +5:30", "gmt utc 5:30"])
      expect(searchZones(en, query), query).toEqual([])
    // The offset is read once; what is left is words.
    expect(searchZones(en, "gmt utc +5:30 0530")).toEqual([])
    // The first run that reads as an offset wins: here "gmt 5:30".
    expect(first(en, "utc gmt 5:30")?.zone.offset).toBe(330)
    // Punctuation stuck to the offset.
    expect(first(en, "Tokyo UTC+9.")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "utc+9, Tokyo")?.zone.id).toBe("Asia/Tokyo")
    expect(first(ru, "«Токио»")?.zone.id).toBe("Asia/Tokyo")
    expect(first(zonesIn("ja"), "東京。")?.zone.id).toBe("Asia/Tokyo")
    expect(first(zonesIn("ja"), "東京、［ＵＴＣ＋９］")?.zone.id).toBe(
      "Asia/Tokyo"
    )
    // Standard time in New York, whatever day the tests run.
    const january = buildZones({
      ids: [...ids, "UTC"],
      data: cities,
      names: null,
      locale: "en",
      at: new Date("2027-01-15T12:00:00Z"),
    })
    expect(first(january, "new york -5.")?.zone.id).toBe("America/New_York")
    expect(first(january, "new york utc - 5")?.zone.id).toBe("America/New_York")
    // A sign written as its own word keeps its direction.
    expect(first(en, "utc - 5")?.zone.offset).toBe(-300)
    expect(first(en, "utc − 5")?.zone.offset).toBe(-300)
    expect(first(en, "gmt − 3")?.zone.offset).toBe(-180)
    expect(first(en, "- 5")?.zone.offset).toBe(-300)
    expect(first(en, "tokyo + 9")?.zone.id).toBe("Asia/Tokyo")
    // ...also stuck to utc/gmt, or as a dash.
    expect(first(en, "utc- 5")?.zone.offset).toBe(-300)
    expect(first(en, "gmt− 3")?.zone.offset).toBe(-180)
    expect(first(en, "utc – 5")?.zone.offset).toBe(-300)
    expect(first(en, "UTC–05:00")?.zone.offset).toBe(-300)
    expect(first(january, "new york utc- 5")?.zone.id).toBe("America/New_York")
    // Long dashes from smart punctuation are a minus too.
    expect(first(en, "utc — 5")?.zone.offset).toBe(-300)
    expect(first(en, "UTC—5")?.zone.offset).toBe(-300)
    // Two signs in a row after utc/gmt are no offset, and nothing else.
    expect(searchZones(en, "UTC−+5")).toEqual([])
    expect(searchZones(en, "UTC+-5")).toEqual([])
    for (const query of [
      "UTC+-5:30",
      "UTC−+5:30",
      "+-5",
      "-+5",
      "--5",
      "UTC+--5",
      "GMT+-5",
      "−+5",
      "UTC--+5",
    ])
      expect(searchZones(en, query), query).toEqual([])
    expect(first(en, "Tokyo -- +9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "UTC: — 05:00")?.zone.offset).toBe(-300)
    expect(first(en, "«UTC: — 05:00»")?.zone.offset).toBe(-300)
    expect(searchZones(en, "UTC + — 05:00")).toEqual([])
    expect(first(january, "London GMT — +0")?.zone.id).toBe("Europe/London")
    expect(first(january, "London GMT — –0")?.zone.id).toBe("Europe/London")
    expect(searchZones(en, "UTC – — 05:00")).toEqual([])
    expect(searchZones(en, "Karachi,UTC — 5")).toEqual([])
    // A long dash at the start is a minus, as "--" typed with smart dashes.
    expect(first(en, "— 5")?.zone.offset).toBe(-300)
    expect(searchZones(en, "—5").some((m) => m.zone.offset === 300)).toBe(false)
    expect(searchZones(en, "—+5")).toEqual([])
    expect(first(en, "UTC , — 05:00")?.zone.offset).toBe(-300)
    // A pasted page is no search (and is not cut into a different one).
    expect(searchZones(en, `${"x".repeat(195)} UTC+10`)).toEqual([])
    // Spaces around a query do not count towards that.
    expect(first(en, `${" ".repeat(195)}UTC+10`)?.zone.offset).toBe(600)
    for (const query of [
      `utc ${"—".repeat(16000)} 5`,
      `a${"!".repeat(64000)}a`,
    ]) {
      const started = performance.now()
      searchZones(en, query)
      expect(performance.now() - started).toBeLessThan(500)
    }
    // A long run of signs stays cheap.
    const started = performance.now()
    searchZones(en, `utc ${"+-".repeat(8000)} 5`)
    expect(performance.now() - started).toBeLessThan(500)
    // A sign or long dash between words only separates them.
    expect(first(en, "Tokyo - +09:00")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo — +9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo - GMT+9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo — GMT+9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo - UTC 9")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Kolkata — 5:30")?.zone.id).toMatch(
      /^Asia\/(Kolkata|Calcutta)$/
    )
    // Half-typed: a sign with nothing after it yet.
    expect(first(en, "utc -")?.zone.id).toBe("UTC")
    expect(first(en, "tokyo +")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo UTC-")?.zone.id).toBe("Asia/Tokyo")
    expect(first(en, "Tokyo + Japan")?.zone.id).toBe("Asia/Tokyo")
    // Hyphenated names still read as words.
    expect(first(en, "port-au-prince")?.zone.id).toBe("America/Port-au-Prince")
    for (const query of [
      "Tokyo UTC.",
      "utc, Tokyo",
      "tokyo!",
      "Tokyo;",
      "[UTC+9] tokyo",
    ])
      expect(first(en, query)?.zone.id, query).toBe("Asia/Tokyo")
    // One grammar for offsets alone and among words.
    for (const query of [
      "tokyo utc9",
      "tokyo utc0900",
      "tokyo utc 9",
      "utc 9 tokyo",
    ])
      expect(first(en, query)?.zone.id, query).toBe("Asia/Tokyo")
    expect(first(zonesIn("ja"), "東京（ＵＴＣ＋９）")?.zone.id).toBe(
      "Asia/Tokyo"
    )
    expect(first(en, "Tokyo（ＵＴＣ＋９）")?.zone.id).toBe("Asia/Tokyo")
    const zh = zonesIn("zh-Hans")
    expect(first(zh, "首尔特别市")?.zone.id).toBe("Asia/Seoul")
    // Mid-January and mid-July ahead, whatever day it is.
    for (const day of [
      "2027-03-20",
      "2027-04-15",
      "2027-10-01",
      "2027-12-31",
    ]) {
      const [winter, summer] = seasonProbes(Date.parse(day))
      expect(winter!.getUTCMonth()).toBe(0)
      expect(summer!.getUTCMonth()).toBe(6)
      expect(winter!.getTime()).toBeGreaterThanOrEqual(Date.parse(day))
    }
  })

  it("finds an Etc/GMT zone by its exact id, whose sign is reversed", () => {
    for (const id of ["Etc/GMT-5", "Etc/GMT+5"]) {
      const zones = buildZones({
        ids: [id, ...ids],
        data: cities,
        names: null,
        locale: "en",
      })
      expect(first(zones, id)?.zone.id).toBe(id)
      expect(first(zones, id.toLowerCase())?.zone.id).toBe(id)
    }
    for (const id of ["Etc/GMT+5", "etc/gmt+5."]) {
      const zones = buildZones({
        ids: ["Etc/GMT+5", ...ids],
        data: cities,
        names: null,
        locale: "en",
      })
      expect(first(zones, id)?.zone.id, id).toBe("Etc/GMT+5")
    }
    const listed = buildZones({
      ids: ["Etc/GMT+5", "Etc/GMT-5", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    expect(first(listed, "Etc/GMT +5")?.zone.id).toBe("Etc/GMT+5")
    expect(first(listed, "etc gmt+5")?.zone.id).toBe("Etc/GMT+5")
    expect(first(listed, "Etc/GMT+05")?.zone.id).toBe("Etc/GMT+5")
    expect(first(listed, "Etc/GMT — +5")?.zone.id).toBe("Etc/GMT+5")
    expect(first(listed, "Etc/GMT + 5")?.zone.id).toBe("Etc/GMT+5")
    expect(first(listed, "utc etc/gmt+5")?.zone.id).toBe("Etc/GMT+5")
    // A dash after Etc/GMT is its minus, and only the zone with that id.
    const onlyPlus = buildZones({
      ids: ["Etc/GMT+5", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    for (const query of ["Etc/GMT—5", "Etc/GMT — 5", "Etc/GMT--5"])
      expect(searchZones(onlyPlus, query), query).toEqual([])
    expect(searchZones(listed, "Etc/GMT—5").map((m) => m.zone.id)).toEqual([
      "Etc/GMT-5",
    ])
    // Stuck to GMT/UTC a long dash is a minus even before a sign: a run.
    expect(searchZones(listed, "Etc/GMT—+5")).toEqual([])
    expect(searchZones(en, "UTC—+5")).toEqual([])
    // ...while a spaced one before a sign only separates, and so does one
    // after a comma or stuck to an ordinary word.
    expect(first(listed, "Etc/GMT,—+5")?.zone.id).toBe("Etc/GMT+5")
    expect(first(en, "Tokyo—+9")?.zone.id).toBe("Asia/Tokyo")
    for (const query of ["Etc/GMT.—+5", "Etc/GMT:—+5", "«Etc/GMT»—+5"])
      expect(first(listed, query)?.zone.id, query).toBe("Etc/GMT+5")
    // Our dash placeholders typed by hand are dropped, not read as dashes.
    for (const query of ["Etc/GMT \uE001 +5", "Etc/GMT \uE000 +5"])
      expect(
        searchZones(listed, query).map((m) => m.zone.id),
        query
      ).toEqual(["Etc/GMT+5"])
    // ...so neither turns a bare 5 into Etc/GMT-5.
    for (const query of ["Etc/GMT \uE001 5", "Etc/GMT \uE000 5"])
      expect(searchZones(listed, query), query).toEqual([])
    // The same run rule after a zone id ending in /GMT.
    const july = buildZones({
      ids: [...ids, "UTC"],
      data: cities,
      names: null,
      locale: "en",
      at: new Date("2027-07-15T12:00:00Z"),
    })
    expect(
      searchZones(july, "Europe/London/GMT—+1").map((m) => m.zone.id)
    ).not.toContain("Europe/London")
    // A comma inside a number keeps it whole: no "+3" plus a "5".
    expect(searchZones(july, "UTC+3,5")).toEqual([])
    // Numbers with nothing to name find nothing: beside an offset, or where
    // a sign or utc/gmt made none.
    for (const query of [
      "UTC 5,5",
      "3 utc",
      "UTC 5/5",
      "UTC 5_5",
      "+5/5",
      "UTC+3 5/5",
      "UTC 3/ 5",
      "utc+3 6",
    ])
      expect(searchZones(july, query), query).toEqual([])
    expect(first(july, "Sector 3 utc")?.city?.en).toBe("Sector 3")
    expect(first(july, "Sector 5 UTC+3")?.city?.en).toBe("Sector 5")
    // The number is one piece.
    const twelve = buildZones({
      ids: ["Etc/GMT+12", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    for (const query of ["Etc/GMT+1 2", "Etc/GMT+1:2"])
      expect(searchZones(twelve, query), query).toEqual([])
    expect(first(twelve, "Etc/GMT+12")?.zone.id).toBe("Etc/GMT+12")
    for (const query of [
      "Etc/GMT+5:00",
      "Etc/GMT: +5",
      "Etc/GMT+1 2",
      "Etc/GMT+-5",
      "Etc/GMT+\n5:00",
      "Etc-GMT+5",
      "Etc_GMT+5",
      "etc. gmt +5",
      "Etc 5 GMT+5",
      "Etc/G.M.T.+5",
      "utc etc/gmt+5",
      "GMT Etc/GMT+5",
      "E.T.C./GMT+5",
      "gmt/etc/gmt+5",
      "5/etc/gmt+5",
      "étc/gmt+5",
      "+5",
      "etc gmt 5",
    ])
      expect(
        searchZones(listed, query).map((m) => m.zone.id),
        query
      ).not.toContain("Etc/GMT-5")
    expect(searchZones(listed, "Etc/GMT-").map((m) => m.zone.id)).toEqual([
      "Etc/GMT-5",
    ])
    const spaced = buildZones({
      ids: ["Etc/GMT-5", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    expect(searchZones(spaced, "Etc/GMT +5")).toEqual([])
    expect(searchZones(spaced, "etc gmt+5")).toEqual([])
    const minus = buildZones({
      ids: ["Etc/GMT-5", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    expect(first(minus, "Etc/GMT−5")?.zone.id).toBe("Etc/GMT-5")
    // Only the other one listed: no reversed reading of the sign.
    const plus = buildZones({
      ids: ["Etc/GMT+5", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    expect(searchZones(plus, "Etc/GMT-5")).toEqual([])
  })

  it("keeps other matches when a short id matches exactly", () => {
    const zones = buildZones({
      ids: ["EST", ...ids],
      data: cities,
      names: null,
      locale: "en",
    })
    const found = searchZones(zones, "est").map((m) => m.zone.id)
    expect(found).toContain("America/New_York")
  })
  it("works without city data", () => {
    const bare = buildZones({ ids, data: null, names: null, locale: "en" })
    expect(first(bare, "berlin")?.zone.id).toBe("Europe/Berlin")
    expect(searchZones(bare, "san francisco")).toEqual([])
  })
})

describe("query helpers", () => {
  it("folds what people type either way", () => {
    expect(fold("São_Paulo")).toBe("sao paulo")
    expect(fold("Кёльн")).toBe("кельн")
    expect(fold("Йошкар-Ола")).toBe("йошкар ола")
    expect(fold("St. John’s")).toBe("saint johns")
  })

  it("reads offsets", () => {
    expect(parseOffset("+3")).toBe(180)
    expect(parseOffset("UTC−5:30")).toBe(-330)
    expect(parseOffset("gmt+0530")).toBe(330)
    expect(parseOffset("5:30")).toBe(330)
    expect(parseOffset("utc")).toBeNull()
    expect(parseOffset("2024")).toBeNull()
    expect(parseOffset("3")).toBeNull()
    expect(parseOffset("utc 3")).toBe(180)
    expect(parseOffset("UTC–05:00")).toBe(-300)
    expect(parseOffset("utc‑5")).toBe(-300)
    expect(parseOffset("+4:90")).toBeNull()
    expect(parseOffset("+15")).toBeNull()
    expect(parseOffset("berlin")).toBeNull()
  })
})

describe("time zone data", () => {
  it("names only zones this runtime accepts", () => {
    for (const zone of cities.zones)
      expect(
        () => new Intl.DateTimeFormat("en", { timeZone: zone })
      ).not.toThrow()
  })

  it("stays small: the base and the largest language under 50 KiB gzip", () => {
    const size = (file: string) => gzipSync(read(file)).length
    const base = size("cities.json")
    const largest = Math.max(
      ...["ru", "uk", "ja", "zh-Hans", "de"].map((l) => size(`names.${l}.json`))
    )
    expect(base).toBeLessThan(35 * 1024)
    expect(base + largest).toBeLessThan(50 * 1024)
  })
})
