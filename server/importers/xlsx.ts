import { strFromU8, Unzip, UnzipInflate } from "fflate"

/**
 * A minimal XLSX reader for bank statements: the first worksheet as rows of
 * strings (numbers as their text). No formulas, styles or dates beyond what
 * statements need, and no dependency besides an unzipper. Archives are
 * size-capped by the caller before they get here.
 */

const MAX_UNZIPPED_BYTES = 40 * 1024 * 1024
/** The longest cell text, as for a CSV field: statements hold short texts. */
const MAX_CELL = 10_000
/**
 * Text the sheet may yield in all. A shared string is stored once and may
 * be named by every cell, so a small file could otherwise stand for
 * gigabytes of cell text.
 */
const MAX_SHEET_TEXT = MAX_UNZIPPED_BYTES

function decodeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (_, code: string) => {
      const lower = code.toLowerCase()
      if (lower === "amp") return "&"
      if (lower === "lt") return "<"
      if (lower === "gt") return ">"
      if (lower === "quot") return '"'
      if (lower === "apos") return "'"
      const n = lower.startsWith("#x")
        ? Number.parseInt(lower.slice(2), 16)
        : Number.parseInt(lower.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000
        ? String.fromCodePoint(n)
        : ""
    }
  )
}

function isTagBoundary(ch: string | undefined): boolean {
  return (
    ch === ">" ||
    ch === "/" ||
    ch === " " ||
    ch === "\t" ||
    ch === "\n" ||
    ch === "\r"
  )
}

/**
 * Linear O(n) scanner for non-nested XML elements (`<tag ...>body</tag>` and
 * optionally self-closing `<tag .../>`). Exits immediately if a closing tag
 * is missing so malformed input can never cause quadratic backtracking.
 */
function scanElements(
  xml: string,
  tag: string,
  onElement: (attrs: string, body: string) => void,
  allowSelfClosing = false
) {
  const open = `<${tag}`
  const close = `</${tag}>`
  let pos = 0
  while (pos < xml.length) {
    const start = xml.indexOf(open, pos)
    if (start === -1) break
    const afterName = start + open.length
    if (!isTagBoundary(xml[afterName])) {
      pos = afterName
      continue
    }
    const gt = xml.indexOf(">", afterName)
    if (gt === -1) break
    if (xml[gt - 1] === "/") {
      if (allowSelfClosing) onElement(xml.slice(afterName, gt - 1), "")
      pos = gt + 1
      continue
    }
    const end = xml.indexOf(close, gt + 1)
    if (end === -1) break
    onElement(xml.slice(afterName, gt), xml.slice(gt + 1, end))
    pos = end + close.length
  }
}

/** Body of the first `<tag>...</tag>` element, or null if absent/unclosed. */
function firstElementBody(xml: string, tag: string): string | null {
  let found: string | null = null
  const open = `<${tag}`
  const close = `</${tag}>`
  let pos = 0
  while (pos < xml.length) {
    const start = xml.indexOf(open, pos)
    if (start === -1) break
    const afterName = start + open.length
    if (!isTagBoundary(xml[afterName])) {
      pos = afterName
      continue
    }
    const gt = xml.indexOf(">", afterName)
    if (gt === -1) break
    if (xml[gt - 1] === "/") {
      pos = gt + 1
      continue
    }
    const end = xml.indexOf(close, gt + 1)
    if (end === -1) break
    found = xml.slice(gt + 1, end)
    break
  }
  return found
}

/** Text of every <t> run inside a fragment, joined. */
function runs(fragment: string): string {
  let out = ""
  scanElements(fragment, "t", (_attrs, body) => {
    out += decodeXml(body)
  })
  return out
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A"
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export function isXlsx(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  )
}

const MAX_ROWS = 60_000
const MAX_COLUMNS = 200

const SHEET_NAME = /^xl\/worksheets\/sheet(\d+)\.xml$/

/**
 * Scans ZIP entry headers without decompressing any bytes to find the
 * lowest-numbered worksheet, so multi-sheet workbooks never inflate unused
 * sheets against MAX_UNZIPPED_BYTES.
 */
function findFirstSheet(bytes: Uint8Array): string | null {
  let bestName: string | null = null
  let bestNum = Infinity
  const scan = new Unzip()
  scan.onfile = (file) => {
    const m = SHEET_NAME.exec(file.name)
    if (!m) return
    const num = Number(m[1])
    if (num < bestNum) {
      bestNum = num
      bestName = file.name
    }
  }
  scan.push(bytes, true)
  return bestName
}

/**
 * Inflates only the parts we read, counting the bytes actually produced
 * (sizes declared in the archive can lie), and stops past the cap.
 */
function inflate(
  bytes: Uint8Array,
  sheetName: string
): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {}
  let total = 0
  const unzip = new Unzip()
  unzip.register(UnzipInflate)
  unzip.onfile = (file) => {
    if (file.name !== "xl/sharedStrings.xml" && file.name !== sheetName) return
    const chunks: Uint8Array[] = []
    file.ondata = (error, chunk, final) => {
      if (error) throw error
      total += chunk.length
      if (total > MAX_UNZIPPED_BYTES)
        throw new Error("The spreadsheet is too large")
      chunks.push(chunk)
      if (final) {
        const joined = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
        let at = 0
        for (const c of chunks) {
          joined.set(c, at)
          at += c.length
        }
        out[file.name] = joined
      }
    }
    file.start()
  }
  unzip.push(bytes, true)
  return out
}

/** A cell's text, refused when no statement would hold one that long. */
function cellText(text: string): string {
  if (text.length > MAX_CELL)
    throw new Error("The file does not look like a statement")
  return text
}

export function readFirstSheet(bytes: Uint8Array): string[][] {
  const sheetName = findFirstSheet(bytes)
  if (!sheetName) throw new Error("The spreadsheet has no worksheet")
  const files = inflate(bytes, sheetName)
  const shared: string[] = []
  const sst = files["xl/sharedStrings.xml"]
  if (sst)
    scanElements(strFromU8(sst), "si", (_attrs, body) => {
      shared.push(cellText(runs(body)))
    })

  const sheetBytes = files[sheetName]
  if (!sheetBytes) throw new Error("The spreadsheet has no worksheet")
  const xml = strFromU8(sheetBytes)

  const rows: string[][] = []
  let text = 0
  scanElements(xml, "row", (_rowAttrs, rowBody) => {
    const cells: string[] = []
    scanElements(
      rowBody,
      "c",
      (attrs, body) => {
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1]
        const type = /\bt="([a-zA-Z]+)"/.exec(attrs)?.[1]
        const index = ref ? columnIndex(ref) : cells.length
        // Statements are narrow; ignore far-away cells instead of allocating for them.
        if (index >= MAX_COLUMNS) return
        const rawValue = firstElementBody(body, "v")
        const value = cellText(
          type === "s"
            ? rawValue !== null && rawValue.trim() !== ""
              ? (shared[Number(rawValue)] ?? "")
              : ""
            : type === "inlineStr"
              ? runs(body)
              : decodeXml(rawValue ?? "")
        )
        text += value.length
        if (text > MAX_SHEET_TEXT)
          throw new Error("The spreadsheet is too large")
        while (cells.length < index) cells.push("")
        cells[index] = value
      },
      true
    )
    rows.push(cells)
    if (rows.length > MAX_ROWS)
      throw new Error("The spreadsheet has too many rows")
  })
  return rows
}
