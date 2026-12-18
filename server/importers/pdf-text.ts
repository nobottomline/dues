import { getDocumentProxy } from "unpdf"
import { clipText } from "../../shared/limits"
import { StatementError } from "./errors"

/**
 * The longest line kept. A statement line is a fraction of this; the cap
 * keeps what the parsers do per line small whatever a file holds.
 */
const MAX_LINE = 2_000
/** The most text a file may yield, in characters. */
const MAX_TEXT = 20_000_000

/**
 * Text lines of a PDF statement, page by page, in reading order. Text items
 * on (almost) the same baseline join into one line; a wide horizontal gap
 * becomes a double space so columns stay apart. Pages beyond the cap are not
 * read, and lines are cut at `MAX_LINE` characters. Runs in the statement
 * worker in a release (`pdfLines` in ./pdf.ts).
 */
export async function readPdfLines(
  bytes: Uint8Array,
  maxPages = 400
): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes)
  const lines: string[] = []
  let size = 0
  try {
    if (pdf.numPages > maxPages)
      throw new StatementError(
        `The PDF has more than ${maxPages} pages; export a shorter period`
      )
    const pages = pdf.numPages
    for (let n = 1; n <= pages; n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      const items = (
        content.items as {
          str?: string
          transform?: number[]
          width?: number
        }[]
      )
        .filter(
          (i) =>
            typeof i.str === "string" &&
            i.str.trim() &&
            Array.isArray(i.transform)
        )
        .map((i) => ({
          text: i.str!,
          x: i.transform![4],
          y: i.transform![5],
          w: i.width ?? 0,
        }))
      // Top to bottom, then left to right (strict weak order; flush() sorts each line by x).
      items.sort((a, b) => b.y - a.y || a.x - b.x)
      let current: typeof items = []
      const flush = () => {
        if (!current.length) return
        current.sort((a, b) => a.x - b.x)
        let line = ""
        let end = -Infinity
        for (const item of current) {
          const gap = item.x - end
          line += line ? (gap > 12 ? "  " : gap > 1 ? " " : "") : ""
          line += item.text
          end = item.x + item.w
          // The rest of the baseline is past the cut.
          if (line.length >= MAX_LINE) break
        }
        line = clipText(line, MAX_LINE).trimEnd()
        size += line.length
        if (size > MAX_TEXT)
          throw new StatementError("The PDF has too much text")
        lines.push(line)
        current = []
      }
      for (const item of items) {
        if (current.length && Math.abs(current[0].y - item.y) > 2) flush()
        current.push(item)
      }
      flush()
      page.cleanup()
    }
  } finally {
    await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.()
  }
  return lines
}
