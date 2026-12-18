/**
 * A small iCalendar (RFC 5545) writer: just what a published, read-only
 * calendar of all-day events needs. Lines end in CRLF and are folded at 75
 * octets without splitting a UTF-8 character; text values are escaped.
 */
import { addDays, type IsoDate } from "./dates"

const CRLF = "\r\n"
const MAX_OCTETS = 75

/**
 * TEXT value escaping (RFC 5545 §3.3.11). Control characters other than
 * tab and line breaks are not allowed in a value at all: they are dropped,
 * so a name can never start a property of its own.
 */
export function escapeText(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n")
  )
}

/**
 * Folds a content line (RFC 5545 §3.1): no line is longer than 75 octets,
 * the continuation's leading space included, and a multi-octet character
 * always stays whole.
 */
export function foldLine(line: string): string {
  const out: string[] = []
  let current = ""
  let octets = 0
  for (const char of line) {
    const size = utf8Length(char)
    if (octets + size > MAX_OCTETS) {
      out.push(current)
      current = " "
      octets = 1
    }
    current += char
    octets += size
  }
  out.push(current)
  return out.join(CRLF)
}

function utf8Length(char: string): number {
  const code = char.codePointAt(0)!
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

/** `20261128` */
export function icsDate(date: IsoDate): string {
  return date.replace(/-/g, "")
}

/** `20261128T093000Z`, always UTC. */
export function icsDateTime(at: Date | string): string {
  return new Date(at)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "")
}

export type IcsEvent = {
  uid: string
  /** The all-day event's date; it ends (exclusively) the next day. */
  date: IsoDate
  summary: string
  description?: string
  url?: string
  /** When the event's content was last changed. */
  lastModified: Date | string
  /** When this copy of the calendar was made (RFC 5545 §3.8.7.2). */
  stamp: Date | string
  sequence: number
}

export type IcsCalendar = {
  /** `-//Vendor//Product//EN` */
  prodId: string
  name: string
  description?: string
  /** How often clients should look again, as an ISO 8601 duration. */
  refresh: string
  events: IcsEvent[]
}

/**
 * A value that is not TEXT (a URI, an identifier, a duration) has no
 * escapes, so control characters other than tab are dropped: a line break
 * there would start a property of its own. Escaped TEXT has none left.
 */
export function plainValue(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\x00-\x08\x0A-\x1F\x7F]/g, "")
}

/** A content line; the value is already TEXT-escaped or plain. */
const line = (name: string, value: string) =>
  foldLine(`${name}:${plainValue(value)}`)

export function renderCalendar(calendar: IcsCalendar): string {
  const lines = [
    "BEGIN:VCALENDAR",
    line("VERSION", "2.0"),
    line("PRODID", calendar.prodId),
    line("CALSCALE", "GREGORIAN"),
    line("METHOD", "PUBLISH"),
    // RFC 7986 names, then the de facto ones Apple, Google and Outlook read.
    line("NAME", escapeText(calendar.name)),
    line("X-WR-CALNAME", escapeText(calendar.name)),
  ]
  if (calendar.description) {
    lines.push(line("DESCRIPTION", escapeText(calendar.description)))
    lines.push(line("X-WR-CALDESC", escapeText(calendar.description)))
  }
  lines.push(
    line("REFRESH-INTERVAL;VALUE=DURATION", calendar.refresh),
    line("X-PUBLISHED-TTL", calendar.refresh)
  )
  // A calendar needs at least one component (RFC 5545 §3.4): an empty one
  // carries a plain UTC zone, which every client accepts and none shows.
  if (calendar.events.length === 0)
    lines.push(
      "BEGIN:VTIMEZONE",
      "TZID:UTC",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0000",
      "TZOFFSETTO:+0000",
      "TZNAME:UTC",
      "END:STANDARD",
      "END:VTIMEZONE"
    )
  for (const e of calendar.events) {
    lines.push(
      "BEGIN:VEVENT",
      line("UID", escapeText(e.uid)),
      line("DTSTAMP", icsDateTime(e.stamp)),
      line("LAST-MODIFIED", icsDateTime(e.lastModified)),
      line("SEQUENCE", String(e.sequence)),
      line("DTSTART;VALUE=DATE", icsDate(e.date)),
      line("DTEND;VALUE=DATE", icsDate(addDays(e.date, 1))),
      line("SUMMARY", escapeText(e.summary))
    )
    if (e.description)
      lines.push(line("DESCRIPTION", escapeText(e.description)))
    // A URI is not TEXT: never escaped, only stripped of control characters.
    if (e.url) lines.push(line("URL;VALUE=URI", e.url))
    lines.push(
      // A renewal is a note on a day, never a busy block.
      line("TRANSP", "TRANSPARENT"),
      line("STATUS", "CONFIRMED"),
      "END:VEVENT"
    )
  }
  lines.push("END:VCALENDAR")
  return lines.join(CRLF) + CRLF
}
