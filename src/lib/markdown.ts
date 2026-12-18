/**
 * Release notes, as written on a GitHub release, read into a small tree the
 * app renders with React: headings, paragraphs, lists, quotes, code, rules,
 * and inline bold, italic, code and links. Nothing else survives. HTML is
 * dropped rather than shown or rendered, images keep only their words, and
 * a link goes out only to an https address; anything else stays plain
 * text. The tree holds strings only, so no markup can reach the page.
 * Notes come signed, yet they are treated as untrusted: a leaked signing
 * key would put them in front of every admin.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] }

export type ListItem = { children: Inline[]; items: ListItem[] }

export type Block =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "quote"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "rule" }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }

/** Notes longer than this are cut: a release file is small, a page is not. */
const MAX_SOURCE = 64 * 1024
/** Nested lists deeper than this are flattened into the last level. */
const MAX_DEPTH = 3

/** The link targets a note may point at (https only); others are text. */
export function safeHref(raw: string): string | null {
  const href = raw.trim()
  // Control characters and spaces hide schemes ("java\tscript:").
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f]/.test(href)) return null
  try {
    const url = new URL(href)
    return url.protocol === "https:" ? url.href : null
  } catch {
    return null
  }
}

/**
 * Takes HTML out: comments, script and style elements with what they hold,
 * and every other tag (its text stays).
 */
function dropHtml(source: string): string {
  return source
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(
      /<(script|style|iframe|object|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi,
      ""
    )
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/gi, "")
}

const LIST_ITEM = /^( *)([-*+]|(\d{1,9})[.)])\s+(.*)$/
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

type OpenList = {
  ordered: boolean
  start: number
  items: ListItem[]
  /** The items still open, outermost first, with their indents. */
  open: { item: ListItem; indent: number }[]
}

export function parseMarkdown(source: string): Block[] {
  const clean = dropHtml(source.slice(0, MAX_SOURCE).replace(/\r\n?/g, "\n"))
  const lines = clean.split("\n")
  const blocks: Block[] = []
  const at: { paragraph: string[]; quote: string[]; list: OpenList | null } = {
    paragraph: [],
    quote: [],
    list: null,
  }

  const flushParagraph = () => {
    if (at.paragraph.length)
      blocks.push({
        type: "paragraph",
        children: parseInline(at.paragraph.join(" ")),
      })
    at.paragraph = []
  }
  const flushQuote = () => {
    if (at.quote.length)
      blocks.push({ type: "quote", children: parseInline(at.quote.join(" ")) })
    at.quote = []
  }
  const flushList = () => {
    const list = at.list
    if (list)
      blocks.push({
        type: "list",
        ordered: list.ordered,
        start: list.start,
        items: list.items,
      })
    at.list = null
  }
  const flush = () => {
    flushParagraph()
    flushQuote()
    flushList()
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = FENCE.exec(line)
    if (fence) {
      flush()
      const body: string[] = []
      const mark = fence[1]
      const close = new RegExp(`^ {0,3}\\${mark[0]}{${mark.length},}\\s*$`)
      for (i++; i < lines.length && !close.test(lines[i]); i++)
        body.push(lines[i])
      blocks.push({ type: "code", text: body.join("\n") })
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      flushQuote()
      // A blank line inside a list keeps it going if an item follows.
      const next = lines.slice(i + 1).find((l) => l.trim())
      if (!(next && LIST_ITEM.test(next))) flushList()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      flush()
      blocks.push({
        type: "heading",
        level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseInline(heading[2]),
      })
      continue
    }
    if (RULE.test(line)) {
      flush()
      blocks.push({ type: "rule" })
      continue
    }
    const quoted = /^ {0,3}>\s?(.*)$/.exec(line)
    if (quoted) {
      flushParagraph()
      flushList()
      at.quote.push(quoted[1])
      continue
    }
    const item = LIST_ITEM.exec(line)
    if (item) {
      flushParagraph()
      flushQuote()
      const indent = item[1].length
      const ordered = item[3] !== undefined
      const entry: ListItem = { children: parseInline(item[4]), items: [] }
      const open = at.list?.open ?? []
      // Up to the item this one sits in, if any.
      while (open.length && indent < open[open.length - 1].indent + 2)
        open.pop()
      if (open.length >= MAX_DEPTH) open.length = MAX_DEPTH - 1
      // Another kind of list at the top starts a list of its own.
      if (!at.list || (!open.length && at.list.ordered !== ordered)) {
        flushList()
        at.list = {
          ordered,
          start: ordered ? Number(item[3]) : 1,
          items: [],
          open: [],
        }
      }
      const list = at.list
      const parent = list.open[list.open.length - 1]
      ;(parent ? parent.item.items : list.items).push(entry)
      list.open.push({ item: entry, indent })
      continue
    }
    const list = at.list
    if (list?.open.length && /^\s+\S/.test(line)) {
      // An item's text that goes on to the next line.
      const open = list.open[list.open.length - 1].item
      open.children.push(text(" "), ...parseInline(line.trim()))
      continue
    }
    flushList()
    flushQuote()
    at.paragraph.push(line.trim())
  }
  flush()
  return blocks
}

type Rule = {
  re: RegExp
  make: (m: RegExpExecArray) => Inline | Inline[]
}

const INLINE: Rule[] = [
  { re: /\\([\\`*_[\]()#+\-.!<>~|])/, make: (m) => text(m[1]) },
  { re: /(`+)([\s\S]*?[^`])\1(?!`)/, make: (m) => code(m[2].trim()) },
  // An image keeps its words only.
  { re: /!\[([^\]]*)\]\([^)]*\)/, make: (m) => parseInline(m[1]) },
  {
    re: /\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^()\s<>]*(?:\([^()\s]*\)[^()\s<>]*)*)>?(?:\s+["'][^"']*["'])?\s*\)/,
    make: (m) => {
      const href = safeHref(m[2])
      const children = parseInline(m[1])
      return href ? { type: "link", href, children } : children
    },
  },
  {
    re: /<(https?:\/\/[^\s<>]+)>/,
    make: (m) => autolink(m[1]),
  },
  {
    re: /(\*\*|__)(?=\S)([\s\S]*?\S)\1/,
    make: (m) => ({ type: "strong", children: parseInline(m[2]) }),
  },
  {
    // Not inside a word (snake_case stays as it is). The character before
    // is matched and given back: Safari before 16.4 has no lookbehind.
    re: /(^|[^\w*])(\*|_)(?=[^\s*_])([\s\S]*?[^\s\\])\2(?![\w*])/,
    make: (m) => [text(m[1]), { type: "em", children: parseInline(m[3]) }],
  },
  {
    // GitHub's generated notes link pull requests by bare address.
    re: /\bhttps?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/,
    make: (m) => autolink(m[0]),
  },
]

const text = (value: string): Inline => ({ type: "text", text: value })
const code = (value: string): Inline => ({ type: "code", text: value })
function autolink(raw: string): Inline {
  const href = safeHref(raw)
  return href ? { type: "link", href, children: [text(raw)] } : text(raw)
}

export function parseInline(source: string): Inline[] {
  const out: Inline[] = []
  let rest = source
  while (rest) {
    let best: { index: number; m: RegExpExecArray; rule: Rule } | null = null
    for (const rule of INLINE) {
      const m = rule.re.exec(rest)
      if (m && (!best || m.index < best.index))
        best = { index: m.index, m, rule }
    }
    if (!best) {
      push(out, text(rest))
      break
    }
    if (best.index > 0) push(out, text(rest.slice(0, best.index)))
    const made = best.rule.make(best.m)
    for (const node of Array.isArray(made) ? made : [made]) push(out, node)
    rest = rest.slice(best.index + best.m[0].length)
  }
  return out
}

/** Joins neighbouring text, so the tree stays small. */
function push(out: Inline[], node: Inline) {
  const last = out.at(-1)
  if (node.type === "text" && last?.type === "text") last.text += node.text
  else if (node.type !== "text" || node.text) out.push(node)
}

/** The words of an inline run, as a screen reader or a title would say them. */
export function plainText(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      n.type === "text" || n.type === "code" ? n.text : plainText(n.children)
    )
    .join("")
}
