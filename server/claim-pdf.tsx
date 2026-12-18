/** @jsxRuntime automatic @jsxImportSource react */
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import * as fontkit from "fontkit"
import type { TextProps } from "@react-pdf/renderer"
import {
  Circle,
  Document,
  Ellipse,
  Font,
  Image,
  Line,
  Page,
  Path,
  Polygon,
  Polyline,
  Rect,
  Svg,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer"
import type { ReactNode } from "react"
import {
  documentFormat,
  type ClaimDocument,
  type DocumentMark,
} from "../shared/claim-document"
import type { IsoDate } from "../shared/dates"
import type { Locale } from "../shared/locales"
import { categoryGlyph, type Glyph } from "./pdf-icons"

/**
 * A payback request as an A4 PDF, rendered here so it is the same file on
 * every device (a phone cannot print a web page to PDF and send it on).
 * Fonts are bundled (scripts/pdf-fonts.mjs) and embedded as subsets.
 */

const INK = "#1E1A15"
const MUTED = "#6F675E"
const FAINT = "#A39A8F"
const RULE = "#E6E0D7"
// Neutral, not the app's warm paper: the document is plain white.
const SURFACE = "#F5F5F5"
const ACCENT = "#C8643A"
const POSITIVE = "#3D6B38"

/* --------------------------------- Fonts --------------------------------- */

const FONT_FILES = {
  regular: "GolosText-Regular.ttf",
  medium: "GolosText-Medium.ttf",
  semibold: "GolosText-SemiBold.ttf",
  noto: "NotoSans-Regular.ttf",
  jp: "NotoSansJP-Regular.otf",
  sc: "NotoSansSC-Regular.otf",
}

/** Where the fonts are: next to the bundle, or fetched into the checkout. */
function fontDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    process.env.DUES_PDF_FONTS,
    join(here, "fonts"),
    join(here, "..", ".cache", "pdf-fonts"),
  ].filter((d): d is string => !!d)
  const found = candidates.find(
    (d) =>
      existsSync(join(d, FONT_FILES.regular)) &&
      existsSync(join(d, "coverage.json"))
  )
  if (!found)
    throw new Error(
      "PDF fonts are missing: run `node scripts/pdf-fonts.mjs` (the build does)"
    )
  return found
}

let registered: string | null = null
function registerFonts() {
  if (registered) return registered
  const dir = fontDir()
  Font.register({
    family: "Golos",
    fonts: [
      { src: join(dir, FONT_FILES.regular), fontWeight: 400 },
      { src: join(dir, FONT_FILES.medium), fontWeight: 500 },
      { src: join(dir, FONT_FILES.semibold), fontWeight: 600 },
    ],
  })
  Font.register({ family: "NotoSans", src: join(dir, FONT_FILES.noto) })
  Font.register({ family: "NotoJP", src: join(dir, FONT_FILES.jp) })
  Font.register({ family: "NotoSC", src: join(dir, FONT_FILES.sc) })
  // Words are never hyphenated (names and amounts stay whole), but a run
  // longer than a line (a payment link, a card number without spaces) may
  // break anywhere, with no hyphen added, so it reads and copies intact.
  // The narrowest columns by default; wider ones say so where they are
  // drawn, so a word that fits there is not broken.
  Font.registerHyphenationCallback(breaker(FITS.party))
  registered = dir
  return dir
}

/**
 * The characters each font draws, as code point ranges: from coverage.json
 * written next to the fonts by scripts/pdf-fonts.mjs, so the large CJK
 * faces are never parsed twice. Read once.
 */
let coverage: Record<string, [number, number][]> | null = null
function covers(file: string, code: number): boolean {
  coverage ??= JSON.parse(
    readFileSync(join(registerFonts(), "coverage.json"), "utf8")
  ) as Record<string, [number, number][]>
  const ranges = coverage[file] ?? []
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (code < ranges[mid][0]) hi = mid - 1
    else if (code > ranges[mid][1]) lo = mid + 1
    else return true
  }
  return false
}

const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
/** A character with marks after it: those the NFC form writes as one. */
const JOINABLE = /\P{M}\p{M}+/gu
const EMOJI =
  /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3/gu

/**
 * The families a document's text needs, in order, and a cleaner that takes
 * out what none of them can draw (the renderer garbles such characters).
 */
function typefaces(texts: string[], locale: Locale) {
  const all = texts.join("\n")
  const families = ["Golos", "NotoSans"]
  const files = [FONT_FILES.regular, FONT_FILES.noto]
  if (CJK.test(all)) {
    // Japanese and Chinese draw some shared characters differently: the
    // document's language goes first, kana makes it Japanese otherwise.
    const japanese = locale === "ja" || (locale !== "zh-Hans" && KANA.test(all))
    if (japanese) families.push("NotoJP", "NotoSC")
    else families.push("NotoSC", "NotoJP")
    files.push(FONT_FILES.jp, FONT_FILES.sc)
  }
  const clean = (text: string) =>
    // A letter and the marks after it become one character: the renderer
    // measures a combining mark as a letter of its own, which would push
    // text past the edge of its column. A character standing on its own
    // is left alone, so one that merely looks like another (K, Å) is not
    // swapped and a link stays the link it is.
    [...text.replace(JOINABLE, (m) => m.normalize("NFC")).replace(EMOJI, "")]
      .map((ch) => {
        const code = ch.codePointAt(0)!
        if (code < 0x20 && ch !== "\n") return " "
        return ch === "\n" || files.some((f) => covers(f, code)) ? ch : "?"
      })
      .join("")
      .replace(/ {2,}/g, " ")
  return { families, clean }
}

/** Written in ideographs: the renderer breaks those between characters. */
const IDEOGRAPHS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
type Metrics = {
  unitsPerEm: number
  hasGlyphForCodePoint(code: number): boolean
  layout(text: string): { advanceWidth: number }
}

const faces = new Map<string, Metrics>()
function face(file: string): Metrics {
  let font = faces.get(file)
  if (!font) {
    font = fontkit.openSync(join(registerFonts(), file)) as Metrics
    faces.set(file, font)
  }
  return font
}

/** The file a character is drawn from; the order the faces are tried in. */
const faceFor = new Map<number, string | null>()
function fileFor(code: number): string | null {
  let file = faceFor.get(code)
  if (file === undefined) {
    file =
      [FONT_FILES.medium, FONT_FILES.noto, FONT_FILES.jp, FONT_FILES.sc].find(
        (f) => face(f).hasGlyphForCodePoint(code)
      ) ?? null
    faceFor.set(code, file)
  }
  return file
}

/**
 * How wide text is at a font size, in the faces that draw it: each run of
 * one face is measured whole, so kerning counts. A character none of them
 * draws is not shown at all, and takes the room of a full-width one.
 *
 * The measure is in Medium, the heavier of the weights a document uses, so
 * text set in Regular is never found too wide for its column.
 */
function widthOf(text: string, size: number): number {
  let width = 0
  let run = ""
  let runFile: string | null | undefined
  const measure = () => {
    if (!run) return
    if (runFile) {
      const font = face(runFile)
      width += (font.layout(run).advanceWidth / font.unitsPerEm) * size
    } else width += [...run].length * size
    run = ""
  }
  for (const ch of text) {
    const file = fileFor(ch.codePointAt(0)!)
    if (file !== runFile) {
      measure()
      runFile = file
    }
    run += ch
  }
  measure()
  return width
}

/** Letters with their marks: a break never separates them. */
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/**
 * Where a word may break across lines, given the room its text has. A word
 * that fits stays whole (a name, an amount; an e-mail address moves to the
 * next line instead), while one too long for the column (a payment link,
 * an IBAN without spaces) breaks after its own separators, then between
 * letters, with a little room to spare for what joining them may add.
 *
 * `copy` is for text meant to be copied, not read: no break in it adds a
 * hyphen, not even where the writing system changes inside a word. Other
 * text keeps the hyphen, so a break reads as one; a word whose letters
 * come from two faces can still be broken there when it cannot follow its
 * neighbour, which is the renderer's own doing.
 */
function breaker(
  room: number,
  { size = 9.5, copy = false } = {}
): NonNullable<TextProps["hyphenationCallback"]> {
  const whole = (word: string) =>
    copy ? [{ string: word, hyphen: null }] : [word]
  return (word, fallback) => {
    if (IDEOGRAPHS.test(word)) return fallback(word)
    if (widthOf(word, size) <= room) return whole(word)
    const fits = room * 0.96
    const pieces: string[] = []
    for (const part of word.split(/(?<=[/?&=.@_-])/u)) {
      let piece = ""
      for (const { segment } of graphemes.segment(part)) {
        if (piece && widthOf(piece + segment, size) > fits) {
          pieces.push(piece)
          piece = ""
        }
        piece += segment
      }
      if (piece) pieces.push(piece)
    }
    return pieces.map((string) => ({ string, hyphen: null }))
  }
}

/** How wide each column of text is, in points (A4 less its margins). */
const FITS = { party: 123, line: 280, details: 465 }

/* --------------------------------- Marks --------------------------------- */

function GlyphIcon({
  glyph,
  size,
  color,
}: {
  glyph: Glyph
  size: number
  color: string
}) {
  const stroke = {
    stroke: color,
    strokeWidth: 2,
    fill: "none",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  }
  return (
    <Svg viewBox="0 0 24 24" width={size} height={size}>
      {glyph.map(([tag, attrs], i) => {
        const a = attrs as Record<string, string | number>
        const n = (k: string) => Number(a[k] ?? 0)
        switch (tag) {
          case "path":
            return <Path key={i} d={String(a.d)} {...stroke} />
          case "circle":
            return (
              <Circle
                key={i}
                cx={n("cx")}
                cy={n("cy")}
                r={n("r")}
                {...stroke}
              />
            )
          case "ellipse":
            return (
              <Ellipse
                key={i}
                cx={n("cx")}
                cy={n("cy")}
                rx={n("rx")}
                ry={n("ry")}
                {...stroke}
              />
            )
          case "rect":
            return (
              <Rect
                key={i}
                x={n("x")}
                y={n("y")}
                width={n("width")}
                height={n("height")}
                rx={n("rx")}
                ry={n("ry") || n("rx")}
                {...stroke}
              />
            )
          case "line":
            return (
              <Line
                key={i}
                x1={n("x1")}
                y1={n("y1")}
                x2={n("x2")}
                y2={n("y2")}
                {...stroke}
              />
            )
          case "polyline":
            return <Polyline key={i} points={String(a.points)} {...stroke} />
          case "polygon":
            return <Polygon key={i} points={String(a.points)} {...stroke} />
          default:
            return null
        }
      })}
    </Svg>
  )
}

const TILE = 18

function Mark({
  mark,
  title,
  clean,
}: {
  mark: DocumentMark
  title: string
  clean: (text: string) => string
}) {
  const tile = {
    width: TILE,
    height: TILE,
    borderRadius: 5,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    overflow: "hidden" as const,
  }
  if (mark.kind === "brand")
    return (
      <View style={{ ...tile, backgroundColor: mark.background }}>
        <Svg viewBox="0 0 24 24" width={TILE * 0.6} height={TILE * 0.6}>
          <Path d={mark.path} fill={mark.glyph} />
        </Svg>
      </View>
    )
  if (mark.kind === "image" && /^data:image\/(png|jpeg);/.test(mark.src))
    return (
      <View
        style={{
          ...tile,
          backgroundColor: "#FFFFFF",
          borderWidth: 0.5,
          borderColor: RULE,
        }}
      >
        <Image
          src={mark.src}
          style={{ width: TILE, height: TILE, objectFit: "cover" }}
        />
      </View>
    )
  if (mark.kind === "monogram" || mark.kind === "image") {
    const background = mark.kind === "monogram" ? mark.background : SURFACE
    const color = mark.kind === "monogram" ? mark.glyph : MUTED
    const text = clean(
      mark.kind === "monogram" ? mark.text : ([...title][0] ?? "?")
    )
    return (
      <View style={{ ...tile, backgroundColor: background }}>
        <Text style={{ fontSize: 7, fontWeight: 600, color }}>{text}</Text>
      </View>
    )
  }
  return (
    <View style={{ ...tile, backgroundColor: SURFACE }}>
      <GlyphIcon glyph={categoryGlyph(mark.key)} size={11} color={MUTED} />
    </View>
  )
}

/** The Dues mark (src/components/app/logo.tsx), seam drawn over the D. */
function Logo({ size }: { size: number }) {
  return (
    <Svg viewBox="0 0 64 64" width={size} height={size}>
      <Rect width={64} height={64} rx={14} fill="#0C0B0A" />
      <Path
        fill="#EC9468"
        fillRule="evenodd"
        d="M14 12H33a20 20 0 0 1 0 40H14Z M23.5 21.5H33a10.5 10.5 0 0 1 0 21H23.5Z"
      />
      <Path d="M6 43.2 L58 22.4" stroke="#0C0B0A" strokeWidth={3.6} />
    </Svg>
  )
}

/* -------------------------------- Document ------------------------------- */

function Label({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        fontSize: 7.5,
        color: FAINT,
        letterSpacing: 0.4,
        textTransform: "uppercase",
        marginBottom: 3,
      }}
    >
      {children}
    </Text>
  )
}

function ClaimPdf({
  doc,
  locale,
  asOf,
}: {
  doc: ClaimDocument
  locale: Locale
  asOf: IsoDate
}) {
  const f = documentFormat(locale)
  const { copy } = f
  const texts = [
    doc.from,
    doc.to,
    doc.paymentDetails ?? "",
    ...doc.lines.flatMap((l) => [l.title, l.detail ?? ""]),
    ...Object.values(copy).flatMap((v) =>
      typeof v === "string" ? [v] : Object.values(v)
    ),
  ]
  const { families, clean } = typefaces(texts, locale)
  const money = (minor: number, currency = doc.currency) =>
    f.money(minor, currency)
  const statusColor =
    doc.status === "settled"
      ? POSITIVE
      : doc.status === "partial"
        ? ACCENT
        : INK
  const share =
    doc.totalMinor > 0 ? Math.min(doc.receivedMinor / doc.totalMinor, 1) : 0
  const title = `${copy.title} ${f.number(doc.number)}`
  // Lines from the request's own year need no year.
  const lineDate = (day: IsoDate) =>
    day.slice(0, 4) === doc.requestedOn.slice(0, 4)
      ? f.dayMonth(day)
      : f.date(day)

  return (
    <Document
      title={clean(title)}
      author={clean(doc.from)}
      subject={clean(`${copy.title} · ${doc.to}`)}
      creator="Dues"
      producer="Dues"
      language={f.intl}
    >
      <Page
        size="A4"
        style={{
          fontFamily: families,
          fontSize: 9.5,
          color: INK,
          paddingTop: 44,
          paddingBottom: 64,
          paddingHorizontal: 48,
        }}
      >
        <View>
          {/* Masthead */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "flex-start",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Logo size={22} />
              <Text
                style={{
                  marginLeft: 7,
                  fontSize: 12,
                  fontWeight: 600,
                  letterSpacing: -0.2,
                }}
              >
                Dues
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text
                style={{ fontSize: 17, fontWeight: 600, letterSpacing: -0.3 }}
              >
                {clean(copy.title)}
              </Text>
              <Text style={{ marginTop: 5, fontSize: 9.5, color: MUTED }}>
                {clean(f.number(doc.number))}
              </Text>
            </View>
          </View>

          {/* Parties and dates */}
          <View
            style={{
              flexDirection: "row",
              marginTop: 26,
              paddingTop: 14,
              borderTopWidth: 0.75,
              borderTopColor: RULE,
            }}
          >
            <View style={{ flex: 1.3, paddingRight: 12 }}>
              <Label>{clean(copy.from)}</Label>
              <Text style={{ fontWeight: 500 }}>{clean(doc.from)}</Text>
            </View>
            <View style={{ flex: 1.3, paddingRight: 12 }}>
              <Label>{clean(copy.to)}</Label>
              <Text style={{ fontWeight: 500 }}>{clean(doc.to)}</Text>
            </View>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Label>{clean(copy.requested)}</Label>
              <Text>{clean(f.date(doc.requestedOn))}</Text>
            </View>
            <View style={{ flex: 1.2 }}>
              <Label>{clean(f.say(copy.asOf, { date: f.date(asOf) }))}</Label>
              <Text style={{ fontWeight: 500, color: statusColor }}>
                {clean(copy.status[doc.status])}
              </Text>
            </View>
          </View>

          {/* Summary */}
          <View
            style={{
              // Open on the white page, under a rule, as on the web page.
              marginTop: 18,
              paddingTop: 14,
              borderTopWidth: 0.75,
              borderTopColor: RULE,
              flexDirection: "row",
              alignItems: "flex-end",
            }}
            wrap={false}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 8.5,
                  color: doc.status === "settled" ? POSITIVE : MUTED,
                }}
              >
                {clean(
                  doc.status === "settled"
                    ? doc.settledOn
                      ? f.say(copy.settledOn, { date: f.date(doc.settledOn) })
                      : copy.received
                    : copy.outstanding
                )}
              </Text>
              <Text
                style={{
                  marginTop: 4,
                  fontSize: 24,
                  lineHeight: 1.15,
                  fontWeight: 600,
                  letterSpacing: -0.5,
                  color: doc.status === "settled" ? POSITIVE : INK,
                }}
              >
                {clean(
                  money(
                    doc.status === "settled"
                      ? doc.receivedMinor
                      : doc.outstandingMinor
                  )
                )}
              </Text>
              {/* Only a part paid back has a share worth drawing. */}
              {doc.status !== "settled" && share > 0 && share < 1 && (
                <View
                  style={{
                    marginTop: 12,
                    height: 3,
                    width: 180,
                    borderRadius: 2,
                    backgroundColor: RULE,
                  }}
                >
                  <View
                    style={{
                      height: 3,
                      width: 180 * share,
                      borderRadius: 2,
                      backgroundColor: POSITIVE,
                    }}
                  />
                </View>
              )}
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ fontSize: 8.5, color: MUTED }}>
                {clean(copy.total)}
              </Text>
              <Text style={{ marginTop: 2, fontWeight: 500 }}>
                {clean(money(doc.totalMinor))}
              </Text>
              {doc.receivedMinor > 0 && doc.status !== "settled" && (
                <>
                  <Text style={{ marginTop: 6, fontSize: 8.5, color: MUTED }}>
                    {clean(copy.received)}
                  </Text>
                  <Text
                    style={{ marginTop: 2, fontWeight: 500, color: POSITIVE }}
                  >
                    {clean(money(doc.receivedMinor))}
                  </Text>
                </>
              )}
            </View>
          </View>

          {/* How to pay back: right under what is left to pay. */}
          {doc.paymentDetails && doc.status !== "settled" && (
            // Several lines may run onto the next page; the heading stays
            // with the first of them.
            <View
              style={{
                marginTop: 10,
                paddingVertical: 11,
                paddingHorizontal: 16,
                borderRadius: 8,
                borderWidth: 0.75,
                borderColor: RULE,
              }}
            >
              <View minPresenceAhead={30}>
                <Label>{clean(copy.howToPay)}</Label>
              </View>
              <Text
                hyphenationCallback={breaker(FITS.details, { copy: true })}
                style={{ fontWeight: 500 }}
              >
                {clean(doc.paymentDetails)}
              </Text>
            </View>
          )}

          {/* Lines */}
          <View style={{ marginTop: 22 }}>
            <View
              fixed
              style={{
                flexDirection: "row",
                paddingBottom: 6,
                borderBottomWidth: 0.75,
                borderBottomColor: RULE,
              }}
            >
              <Text
                style={{
                  width: 70,
                  fontSize: 7.5,
                  color: FAINT,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {clean(copy.date)}
              </Text>
              <Text
                style={{
                  flex: 1,
                  fontSize: 7.5,
                  color: FAINT,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {clean(copy.item)}
              </Text>
              <Text
                style={{
                  width: 110,
                  textAlign: "right",
                  fontSize: 7.5,
                  color: FAINT,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {clean(copy.amount)}
              </Text>
            </View>
            {doc.lines.map((l, i) => (
              <View
                key={i}
                wrap={false}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 7,
                  borderBottomWidth: 0.5,
                  borderBottomColor: RULE,
                }}
              >
                <Text style={{ width: 70, color: MUTED }}>
                  {l.date ? clean(lineDate(l.date)) : ""}
                </Text>
                <View
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    paddingRight: 10,
                  }}
                >
                  <Mark mark={l.mark} title={l.title} clean={clean} />
                  <Text
                    hyphenationCallback={breaker(FITS.line)}
                    style={{ marginLeft: 8, flex: 1 }}
                  >
                    <Text style={{ fontWeight: 500 }}>{clean(l.title)}</Text>
                    {l.detail ? (
                      <Text style={{ color: MUTED }}> {clean(l.detail)}</Text>
                    ) : null}
                  </Text>
                </View>
                <View style={{ width: 110, alignItems: "flex-end" }}>
                  <Text>{clean(money(l.amountMinor))}</Text>
                  {l.original && (
                    <Text style={{ fontSize: 7.5, color: FAINT, marginTop: 1 }}>
                      {clean(
                        f.say(copy.original, {
                          amount: money(
                            l.original.amountMinor,
                            l.original.currency
                          ),
                        })
                      )}
                    </Text>
                  )}
                </View>
              </View>
            ))}

            {/* Totals */}
            <View
              style={{ marginTop: 10, marginLeft: "auto", width: 230 }}
              wrap={false}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingVertical: 3,
                }}
              >
                <Text style={{ color: MUTED }}>{clean(copy.total)}</Text>
                <Text style={{ fontWeight: 500 }}>
                  {clean(money(doc.totalMinor))}
                </Text>
              </View>
              {doc.receivedMinor > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    paddingVertical: 3,
                  }}
                >
                  <Text style={{ color: MUTED }}>{clean(copy.received)}</Text>
                  <Text style={{ color: POSITIVE }}>
                    −{clean(money(doc.receivedMinor))}
                  </Text>
                </View>
              )}
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  marginTop: 4,
                  paddingTop: 7,
                  borderTopWidth: 0.75,
                  borderTopColor: INK,
                }}
              >
                <Text style={{ fontWeight: 600 }}>
                  {clean(copy.outstanding)}
                </Text>
                <Text style={{ fontWeight: 600 }}>
                  {clean(money(doc.outstandingMinor))}
                </Text>
              </View>
            </View>
          </View>

          {/* Payments received */}
          {doc.payments.length > 0 && (
            // Long lists run onto the next page; each row stays whole, and
            // the heading keeps its first row with it.
            <View style={{ marginTop: 22 }}>
              <View minPresenceAhead={24}>
                <Label>{clean(copy.payments)}</Label>
              </View>
              {doc.payments.map((p, i) => (
                <View
                  key={i}
                  wrap={false}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    paddingVertical: 4,
                    borderBottomWidth: i === doc.payments.length - 1 ? 0 : 0.5,
                    borderBottomColor: RULE,
                  }}
                >
                  <Text style={{ color: MUTED }}>{clean(f.date(p.date))}</Text>
                  <Text style={{ color: POSITIVE }}>
                    {clean(money(p.amountMinor))}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Footer on every page */}
        <View
          fixed
          style={{
            position: "absolute",
            bottom: 26,
            left: 48,
            right: 48,
            // A set height: the page number is drawn in a second pass, and
            // without one the whole footer can be dropped.
            height: 24,
            flexDirection: "row",
            justifyContent: "space-between",
            paddingTop: 8,
            borderTopWidth: 0.5,
            borderTopColor: RULE,
          }}
        >
          <Text style={{ fontSize: 7.5, color: FAINT }}>
            {clean(
              `${copy.madeWith} · ${title} · ${f.say(copy.asOf, { date: f.date(asOf) })}`
            )}
          </Text>
          <Text
            // Drawn in a second pass at the width the first one gave it.
            style={{
              width: 120,
              textAlign: "right",
              fontSize: 7.5,
              color: FAINT,
            }}
            render={({ pageNumber, totalPages }) =>
              clean(
                f.say(copy.page, {
                  page: String(pageNumber),
                  pages: String(totalPages),
                })
              )
            }
          />
        </View>
      </Page>
    </Document>
  )
}

/* -------------------------------- Rendering ------------------------------ */

/**
 * The request as a PDF in one language, as of a day. Runs in the PDF
 * worker (server/pdf.ts decides where); fonts stay loaded while it lives.
 */
export async function renderPdf(
  doc: ClaimDocument,
  locale: Locale,
  asOf: IsoDate
): Promise<Buffer> {
  registerFonts()
  return renderToBuffer(<ClaimPdf doc={doc} locale={locale} asOf={asOf} />)
}
