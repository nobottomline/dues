/**
 * Owner rules may be regular expressions, and every rule runs over every
 * statement line, so a pattern that backtracks catastrophically would stall
 * the server on one long description. This reads a pattern the way the
 * engine would (Unicode, case-insensitive: the flags rules compile with)
 * and refuses the shapes that make backtracking blow up:
 *
 * - a repeat inside a repeat, at any depth, when either is unbounded:
 *   `(a+)+`, `((a+))+`, `(\d*x)*`;
 * - an unbounded repeat of a group whose alternatives can start with the
 *   same character (`(a|aa)+`), or of something that can match nothing;
 * - two unbounded repeats that can take the same characters with only
 *   optional items between them (`.*.*`, `\d+\d*`), or three or more
 *   chained through text the first one also takes (`.*a.*a.*`);
 * - two chained that way when the pattern can also start again inside
 *   what the first one takes (`x.*a.*b`, not `^x.*a.*b`): a rule is tried
 *   at every position of a line, which costs one more factor of its length.
 *   A repeat that ends the whole pattern is no link of such a chain
 *   (`.*кофе.*`): once it is reached the match has succeeded, or fails at
 *   its first characters, so it never gives back what it took. `$` after
 *   it keeps that true only for an unbounded repeat of any one character:
 *   `.` stops at a line break, where `$` fails and `.*$` gives back one by
 *   one, and `([\s\S]{2})+$` can end a character short;
 * - backreferences, which no linear analysis can bound.
 *
 * What is left can still take time growing with the square of a line's
 * length (`\d+x` on a long run of digits), so rules read only the start of
 * each text (`RULE_TEXT_MAX` in shared/spending.ts).
 *
 * It errs on the side of refusing: a rule can always be written as a few
 * simpler ones. Every built-in rule passes.
 */

/** The longest pattern a rule may hold (the rule form's own limit). */
export const MAX_PATTERN_LENGTH = 200

/** Repeats bounded above this many times count as unbounded. */
const LARGE = 64

/** Maximum finite upper bound allowed in a `{m,n}` quantifier. */
const MAX_FINITE_REPEAT = 50

/** Maximum optional/variable branching points allowed in a single sequence. */
const MAX_SEQUENCE_BRANCHES = 8

/** Code-point ranges, sorted and disjoint, inclusive at both ends. */
type CharSet = [number, number][]

type Node =
  | { kind: "chars"; set: CharSet }
  /**
   * Matches no characters; `start` for `^`, which pins a match to the
   * start, `end` for `$`.
   */
  | { kind: "empty"; start?: true; end?: true }
  | { kind: "group"; alternatives: Node[][] }
  | { kind: "repeat"; min: number; max: number; body: Node }

const MAX_CODE_POINT = 0x10ffff

function normalize(ranges: CharSet): CharSet {
  const sorted = ranges
    .filter(([lo, hi]) => lo <= hi)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: CharSet = []
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1]
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi)
    else out.push([lo, hi])
  }
  return out
}

function complement(set: CharSet): CharSet {
  const out: CharSet = []
  let next = 0
  for (const [lo, hi] of normalize(set)) {
    if (lo > next) out.push([next, lo - 1])
    next = hi + 1
  }
  if (next <= MAX_CODE_POINT) out.push([next, MAX_CODE_POINT])
  return out
}

const union = (...sets: CharSet[]): CharSet => normalize(sets.flat())

function overlaps(a: CharSet, b: CharSet): boolean {
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i][1] < b[j][0]) i++
    else if (b[j][1] < a[i][0]) j++
    else return true
  }
  return false
}

/**
 * Lazy-cached Unicode case-fold equivalence pairs `[from, to]`, sorted by
 * `from`, covering BMP and supplementary cased blocks so wide character
 * ranges are always case-folded under `/iu` without per-call scans.
 */
let caseFolds: readonly [number, number][] | null = null

function getCaseFolds(): readonly [number, number][] {
  if (caseFolds) return caseFolds
  const adj = new Map<number, Set<number>>()
  const link = (a: number, b: number) => {
    if (a === b) return
    let sa = adj.get(a)
    if (!sa) adj.set(a, (sa = new Set()))
    sa.add(b)
    let sb = adj.get(b)
    if (!sb) adj.set(b, (sb = new Set()))
    sb.add(a)
  }
  const casedBlocks: readonly [number, number][] = [
    [0x0000, 0xffff],
    [0x10400, 0x104ff],
    [0x10c80, 0x10cff],
    [0x118a0, 0x118df],
    [0x16e40, 0x16e7f],
    [0x1e900, 0x1e943],
  ]
  for (const [lo, hi] of casedBlocks) {
    for (let c = lo; c <= hi; c++) {
      // Skip UTF-16 surrogates.
      if (c >= 0xd800 && c <= 0xdfff) continue
      const ch = String.fromCodePoint(c)
      for (const other of [ch.toLowerCase(), ch.toUpperCase()]) {
        const code = other.codePointAt(0)!
        if (
          code !== c &&
          other.length === (code > 0xffff ? 2 : 1) &&
          // Verify actual JS `/iu` Unicode Simple Case Folding equivalence so
          // mappings like `ı` (U+0131) -> `I` or `İ` (U+0130) -> `i` do not
          // falsely shrink negated classes like `[^ı]`.
          new RegExp(`^[\\u{${c.toString(16)}}]$`, "iu").test(other)
        )
          link(c, code)
      }
    }
  }
  const visited = new Set<number>()
  const pairs: [number, number][] = []
  for (const start of adj.keys()) {
    if (visited.has(start)) continue
    const comp: number[] = []
    const stack = [start]
    visited.add(start)
    while (stack.length > 0) {
      const u = stack.pop()!
      comp.push(u)
      for (const v of adj.get(u)!) {
        if (!visited.has(v)) {
          visited.add(v)
          stack.push(v)
        }
      }
    }
    for (const a of comp) for (const b of comp) if (a !== b) pairs.push([a, b])
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  caseFolds = pairs
  return pairs
}

/** Adds every case-equivalent code point of every character in `set` (`i` flag). */
function folded(set: CharSet): CharSet {
  if (set.length === 1 && set[0][0] === 0 && set[0][1] === MAX_CODE_POINT)
    return set
  const folds = getCaseFolds()
  const extra: CharSet = []
  for (const [lo, hi] of set) {
    // Binary search for the first fold entry with from >= lo.
    let left = 0
    let right = folds.length
    while (left < right) {
      const mid = (left + right) >>> 1
      if (folds[mid][0] < lo) left = mid + 1
      else right = mid
    }
    for (let i = left; i < folds.length && folds[i][0] <= hi; i++) {
      const target = folds[i][1]
      extra.push([target, target])
    }
  }
  return extra.length ? union(set, extra) : set
}

const DIGITS: CharSet = [[0x30, 0x39]]
const WORD: CharSet = normalize([
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
])
const SPACE: CharSet = normalize([
  [0x09, 0x0d],
  [0x20, 0x20],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
  [0xfeff, 0xfeff],
])
const LINE_ENDS: CharSet = normalize([
  [0x0a, 0x0a],
  [0x0d, 0x0d],
  [0x2028, 0x2029],
])
const ANY: CharSet = [[0, MAX_CODE_POINT]]

class Unsafe extends Error {}

/** Reads a pattern into the few shapes the checks need. */
class Reader {
  private i = 0
  private readonly source: string

  constructor(source: string) {
    this.source = source
  }

  read(): Node {
    const node = this.alternation()
    if (this.i < this.source.length) throw new Unsafe("unbalanced )")
    return node
  }

  private take(): number {
    const code = this.source.codePointAt(this.i)
    if (code === undefined) throw new Unsafe("unexpected end")
    this.i += code > 0xffff ? 2 : 1
    return code
  }

  private char(c: string) {
    return this.source[this.i] === c
  }

  private alternation(): Node {
    const alternatives: Node[][] = [this.sequence()]
    while (this.char("|")) {
      this.i++
      alternatives.push(this.sequence())
    }
    return alternatives.length === 1 && alternatives[0].length === 1
      ? alternatives[0][0]
      : { kind: "group", alternatives }
  }

  private sequence(): Node[] {
    const items: Node[] = []
    while (this.i < this.source.length && !this.char("|") && !this.char(")"))
      items.push(this.quantified(this.atom()))
    return items
  }

  private quantified(atom: Node): Node {
    let node = atom
    for (;;) {
      const c = this.source[this.i]
      let min: number
      let max: number
      if (c === "*") [min, max] = [0, Infinity]
      else if (c === "+") [min, max] = [1, Infinity]
      else if (c === "?") [min, max] = [0, 1]
      else if (c === "{") {
        const match = /^\{(\d+)(,(\d*))?\}/.exec(this.source.slice(this.i))
        if (!match) return node
        min = Number(match[1])
        max =
          match[2] === undefined ? min : match[3] ? Number(match[3]) : Infinity
        this.i += match[0].length - 1
      } else return node
      this.i++
      if (this.char("?")) this.i++
      if (node.kind === "repeat") throw new Unsafe("repeated quantifier")
      if (
        min > MAX_FINITE_REPEAT ||
        (max !== Infinity && max > MAX_FINITE_REPEAT)
      )
        throw new Unsafe("repeat limit too high")
      node = {
        kind: "repeat",
        min,
        max: max > LARGE ? Infinity : max,
        body: node,
      }
    }
  }

  private atom(): Node {
    const c = this.source[this.i]
    if (c === "(") return this.group()
    if (c === "[") return { kind: "chars", set: folded(this.charClass()) }
    if (c === "^" || c === "$") {
      this.i++
      return c === "^"
        ? { kind: "empty", start: true }
        : { kind: "empty", end: true }
    }
    if (c === ".") {
      this.i++
      return { kind: "chars", set: complement(LINE_ENDS) }
    }
    if (c === "\\") {
      const escaped = this.escape(false)
      return escaped === "boundary"
        ? { kind: "empty" }
        : { kind: "chars", set: folded(escaped) }
    }
    if (c === "*" || c === "+" || c === "?")
      throw new Unsafe("nothing to repeat")
    const code = this.take()
    return { kind: "chars", set: folded([[code, code]]) }
  }

  private group(): Node {
    this.i++
    let lookaround = false
    if (this.char("?")) {
      const rest = this.source.slice(this.i, this.i + 3)
      if (rest.startsWith("?:")) this.i += 2
      else if (rest.startsWith("?=") || rest.startsWith("?!")) {
        this.i += 2
        lookaround = true
      } else if (rest === "?<=" || rest === "?<!") {
        this.i += 3
        lookaround = true
      } else if (rest.startsWith("?<")) {
        const end = this.source.indexOf(">", this.i)
        if (end < 0) throw new Unsafe("unnamed group")
        this.i = end + 1
      } else throw new Unsafe("unknown group")
    }
    const inner = this.alternation()
    if (!this.char(")")) throw new Unsafe("unclosed group")
    this.i++
    // A lookaround takes no characters; its own body is checked alone, as
    // a pattern tried at every position.
    if (lookaround) {
      check(inner, undefined, [])
      return { kind: "empty" }
    }
    return inner.kind === "group"
      ? inner
      : { kind: "group", alternatives: [[inner]] }
  }

  /** A character class's characters, the leading `[` not yet read. */
  private charClass(): CharSet {
    this.i++
    const negated = this.char("^")
    if (negated) this.i++
    const ranges: CharSet = []
    while (!this.char("]")) {
      if (this.i >= this.source.length) throw new Unsafe("unclosed class")
      const from = this.classAtom()
      if (
        this.char("-") &&
        this.source[this.i + 1] !== "]" &&
        this.i + 1 < this.source.length &&
        typeof from === "number"
      ) {
        this.i++
        const to = this.classAtom()
        if (typeof to !== "number") throw new Unsafe("bad range")
        ranges.push([from, to])
      } else if (typeof from === "number") ranges.push([from, from])
      else ranges.push(...from)
    }
    this.i++
    const set = normalize(ranges)
    return negated ? complement(folded(set)) : set
  }

  private classAtom(): number | CharSet {
    if (!this.char("\\")) return this.take()
    const escaped = this.escape(true)
    if (escaped === "boundary") return 0x08
    return escaped.length === 1 && escaped[0][0] === escaped[0][1]
      ? escaped[0][0]
      : escaped
  }

  /** An escape's characters; `\b` outside a class is a boundary. */
  private escape(inClass: boolean): CharSet | "boundary" {
    this.i++
    const c = this.source[this.i]
    if (c === undefined) throw new Unsafe("trailing backslash")
    this.i++
    switch (c) {
      case "d":
        return DIGITS
      case "D":
        return complement(DIGITS)
      case "w":
        return WORD
      case "W":
        return complement(WORD)
      case "s":
        return SPACE
      case "S":
        return complement(SPACE)
      case "b":
        return inClass ? [[0x08, 0x08]] : "boundary"
      case "B":
        if (inClass) throw new Unsafe("bad escape")
        return "boundary"
      case "k":
        throw new Unsafe("backreference")
      case "p":
      case "P": {
        const end = this.source.indexOf("}", this.i)
        if (!this.char("{") || end < 0) throw new Unsafe("bad property")
        this.i = end + 1
        // Which characters a property names is not worth tabulating here.
        return ANY
      }
      case "n":
        return [[0x0a, 0x0a]]
      case "r":
        return [[0x0d, 0x0d]]
      case "t":
        return [[0x09, 0x09]]
      case "f":
        return [[0x0c, 0x0c]]
      case "v":
        return [[0x0b, 0x0b]]
      case "0":
        return [[0, 0]]
      case "c": {
        const letter = this.take()
        return [[letter % 32, letter % 32]]
      }
      case "x": {
        const hex = /^[0-9a-fA-F]{2}/.exec(this.source.slice(this.i))
        if (!hex) throw new Unsafe("bad escape")
        this.i += 2
        const code = parseInt(hex[0], 16)
        return [[code, code]]
      }
      case "u": {
        const hex = /^(?:\{([0-9a-fA-F]{1,6})\}|([0-9a-fA-F]{4}))/.exec(
          this.source.slice(this.i)
        )
        if (!hex) throw new Unsafe("bad escape")
        this.i += hex[0].length
        const code = parseInt(hex[1] ?? hex[2], 16)
        return [[code, code]]
      }
      default: {
        if (/[1-9]/.test(c)) throw new Unsafe("backreference")
        const code = c.codePointAt(0)!
        return [[code, code]]
      }
    }
  }
}

const unbounded = (node: Node) =>
  node.kind === "repeat" && node.max === Infinity
const repeats = (node: Node) => node.kind === "repeat" && node.max > 1

function nullable(node: Node): boolean {
  switch (node.kind) {
    case "chars":
      return false
    case "empty":
      return true
    case "repeat":
      return node.min === 0 || nullable(node.body)
    case "group":
      return node.alternatives.some((seq) => seq.every(nullable))
  }
}

/** Every character the node can take. */
function charsOf(node: Node): CharSet {
  switch (node.kind) {
    case "chars":
      return node.set
    case "empty":
      return []
    case "repeat":
      return charsOf(node.body)
    case "group":
      return union(...node.alternatives.flat().map(charsOf))
  }
}

/** The characters a match of the sequence can start with. */
function firstOf(items: Node[]): CharSet {
  const sets: CharSet[] = []
  for (const item of items) {
    sets.push(firstOfNode(item))
    if (!nullable(item)) break
  }
  return union(...sets)
}

function firstOfNode(node: Node): CharSet {
  switch (node.kind) {
    case "chars":
      return node.set
    case "empty":
      return []
    case "repeat":
      return firstOfNode(node.body)
    case "group":
      return union(...node.alternatives.map(firstOf))
  }
}

/** A sequence with single-alternative groups opened up. */
function flatten(items: Node[]): Node[] {
  return items.flatMap((item) =>
    item.kind === "group" && item.alternatives.length === 1
      ? flatten(item.alternatives[0])
      : [item]
  )
}

const isVariableRepeat = (node: Node) =>
  node.kind === "repeat" && node.max > 1 && node.min !== node.max

function hasOverlappingFirsts(alternatives: Node[][]): boolean {
  const firsts = alternatives.map(firstOf)
  for (let a = 0; a < firsts.length; a++)
    for (let b = a + 1; b < firsts.length; b++)
      if (overlaps(firsts[a], firsts[b])) return true
  return false
}

/** Whether at least one path through `node` can match characters in `outer`. */
function somePathWithin(node: Node, outer: CharSet): boolean {
  switch (node.kind) {
    case "chars":
      return overlaps(node.set, outer)
    case "empty":
      return true
    case "repeat":
      return node.min === 0 || somePathWithin(node.body, outer)
    case "group":
      return node.alternatives.some((seq) =>
        seq.every((item) => somePathWithin(item, outer))
      )
  }
}

type BoundaryRepeat = {
  chars: CharSet
  unbounded: boolean
  atBoundary: boolean
}

/** Variable repeats inside `node` whose suffix stays within their own characters. */
function exitingVariables(node: Node): BoundaryRepeat[] {
  switch (node.kind) {
    case "chars":
    case "empty":
      return []
    case "repeat":
      if (isVariableRepeat(node))
        return [
          {
            chars: charsOf(node),
            unbounded: unbounded(node),
            atBoundary: true,
          },
        ]
      return exitingVariables(node.body)
    case "group": {
      const out: BoundaryRepeat[] = []
      for (const alt of node.alternatives) {
        const flat = flatten(alt)
        for (let i = 0; i < flat.length; i++) {
          for (const v of exitingVariables(flat[i])) {
            let canExit = true
            let allOptional = v.atBoundary
            for (let j = i + 1; j < flat.length; j++) {
              if (!somePathWithin(flat[j], v.chars)) {
                canExit = false
                break
              }
              if (!nullable(flat[j])) allOptional = false
            }
            if (canExit)
              out.push({
                chars: v.chars,
                unbounded: v.unbounded,
                atBoundary: allOptional,
              })
          }
        }
      }
      return out
    }
  }
}

/** Variable repeats inside `node` whose prefix stays within their own characters. */
function enteringVariables(node: Node): BoundaryRepeat[] {
  switch (node.kind) {
    case "chars":
    case "empty":
      return []
    case "repeat":
      if (isVariableRepeat(node))
        return [
          {
            chars: charsOf(node),
            unbounded: unbounded(node),
            atBoundary: true,
          },
        ]
      return enteringVariables(node.body)
    case "group": {
      const out: BoundaryRepeat[] = []
      for (const alt of node.alternatives) {
        const flat = flatten(alt)
        for (let i = 0; i < flat.length; i++) {
          for (const v of enteringVariables(flat[i])) {
            let canEnter = true
            let allOptional = v.atBoundary
            for (let j = 0; j < i; j++) {
              if (!somePathWithin(flat[j], v.chars)) {
                canEnter = false
                break
              }
              if (!nullable(flat[j])) allOptional = false
            }
            if (canEnter)
              out.push({
                chars: v.chars,
                unbounded: v.unbounded,
                atBoundary: allOptional,
              })
          }
        }
      }
      return out
    }
  }
}

/** Counts optional/variable choice points along the worst path through `node`. */
function branchCount(node: Node): number {
  switch (node.kind) {
    case "chars":
    case "empty":
      return 0
    case "repeat":
      return (node.min !== node.max ? 1 : 0) + branchCount(node.body)
    case "group": {
      let worst = 0
      for (const seq of node.alternatives) {
        let sum = 0
        for (const item of seq) sum += branchCount(item)
        if (sum > worst) worst = sum
      }
      const ambiguous =
        node.alternatives.length > 1 &&
        (nullable(node) || hasOverlappingFirsts(node.alternatives))
      return (
        worst + (ambiguous ? Math.ceil(Math.log2(node.alternatives.length)) : 0)
      )
    }
  }
}

/**
 * The index of a repeat that ends the whole pattern and so never gives
 * characters back (see the header), or -1. `atEnd`: nothing follows the
 * sequence in the pattern.
 */
function terminalRepeat(flat: Node[], atEnd: boolean): number {
  if (!atEnd) return -1
  let last = flat.length - 1
  let dollar = false
  while (last >= 0 && flat[last].kind === "empty" && "end" in flat[last]) {
    dollar = true
    last--
  }
  const item = flat[last]
  if (!item || !isVariableRepeat(item)) return -1
  if (dollar) {
    // Only one character at a time, any character, as far as it goes: then
    // it reaches the end and `$` holds. A body of two characters
    // (`([\s\S]{2})+$`) or of a sequence (`(a[\s\S])+$`) can end a
    // character short and give back one step at a time.
    if (item.kind !== "repeat" || !unbounded(item) || !oneChar(item.body))
      return -1
    const chars = charsOf(item)
    if (chars.length !== 1 || chars[0][0] !== 0 || chars[0][1] < MAX_CODE_POINT)
      return -1
  }
  return last
}

/** Whether every match of `node` is exactly one character. */
function oneChar(node: Node): boolean {
  if (node.kind === "chars") return true
  if (node.kind !== "group") return false
  return node.alternatives.every((alt) => {
    const flat = flatten(alt)
    return flat.length === 1 && oneChar(flat[0])
  })
}

/**
 * Throws Unsafe for a shape that can backtrack without bound. `prefix` is
 * what a match takes before `node` when the pattern is tried at every
 * position (null when it is pinned to the start, or inside a repeat);
 * `atEnd`, that nothing follows `node` in the pattern.
 */
function check(
  node: Node,
  outer?: { unbounded: boolean },
  prefix: Node[] | null = null,
  atEnd = false
) {
  switch (node.kind) {
    case "chars":
    case "empty":
      return
    case "group":
      if (
        outer &&
        node.alternatives.length > 1 &&
        (nullable(node) || hasOverlappingFirsts(node.alternatives))
      )
        throw new Unsafe("overlapping alternatives")
      for (const seq of node.alternatives)
        checkSequence(seq, outer, outer ? null : prefix, !outer && atEnd)
      return
    case "repeat": {
      if (
        node.min > MAX_FINITE_REPEAT ||
        (node.max !== Infinity && node.max > MAX_FINITE_REPEAT)
      )
        throw new Unsafe("repeat limit too high")
      // A fixed count (`\d{3}`) has no choice of its own, though repeating a
      // body more than once still amplifies choices inside it.
      const varies = node.min !== node.max
      if (varies && outer) throw new Unsafe("nested quantifier")
      if (repeats(node) && nullable(node.body))
        throw new Unsafe("repeat of an empty match")
      check(
        node.body,
        repeats(node) || outer
          ? { unbounded: unbounded(node) || !!outer?.unbounded }
          : undefined
      )
    }
  }
}

function checkSequence(
  items: Node[],
  outer?: { unbounded: boolean },
  prefix: Node[] | null = null,
  atEnd = false
) {
  const flat = flatten(items)
  const terminal = terminalRepeat(flat, atEnd)
  const first = flat[0]
  // `^` first in the whole pattern: it is tried at one position only.
  const free =
    prefix && !(prefix.length === 0 && first?.kind === "empty" && first.start)
      ? prefix
      : null
  flat.forEach((item, i) =>
    check(
      item,
      outer,
      free && [...free, ...flat.slice(0, i)],
      atEnd && i === flat.length - 1
    )
  )
  // Variable repeats along the sequence (including across multi-alternative
  // groups) that can trade characters.
  for (let a = 0; a < flat.length; a++) {
    const starts = exitingVariables(flat[a])
    for (const start of starts) {
      const own = start.chars
      // Tried at every position, a match can start again inside what this
      // repeat takes: that counts as one more repeat in the chain.
      const restarts =
        free !== null &&
        [...free, ...flat.slice(0, a)].every((item) =>
          somePathWithin(item, own)
        ) &&
        enteringVariables(flat[a]).some((v) => overlaps(v.chars, own))
      let chain = restarts ? 2 : 1
      let onlyOptional = start.atBoundary
      for (let b = a + 1; b < flat.length; b++) {
        const item = flat[b]
        const ends = enteringVariables(item)
        let matched = false
        for (const end of ends) {
          if (!overlaps(own, end.chars)) continue
          if (
            onlyOptional &&
            end.atBoundary &&
            (start.unbounded || end.unbounded)
          )
            throw new Unsafe("adjacent wildcards")
          if (b === terminal) continue
          if (!matched) {
            matched = true
            if (++chain >= 3) throw new Unsafe("chained wildcards")
          }
        }
        if (matched) {
          if (!isVariableRepeat(item)) {
            if (!nullable(item)) onlyOptional = false
            if (!somePathWithin(item, own)) break
          }
          continue
        }
        if (!nullable(item)) onlyOptional = false
        // Text the first repeat could take too keeps the chain going.
        if (!somePathWithin(item, own)) break
      }
    }
  }
  let branches = 0
  for (const item of flat) {
    branches += branchCount(item)
    if (branches > MAX_SEQUENCE_BRANCHES)
      throw new Unsafe("too many optional repeats")
  }
}

/** Why a pattern is refused, or null when it is safe to run. */
export function unsafePattern(source: string): string | null {
  if (source.length > MAX_PATTERN_LENGTH) return "too long"
  try {
    new RegExp(source, "iu")
  } catch {
    return "invalid"
  }
  try {
    check(new Reader(source).read(), undefined, [], true)
    return null
  } catch (error) {
    if (error instanceof Unsafe) return error.message
    throw error
  }
}

/** A pattern owner rules may use: valid, short and free of the shapes above. */
export const isSafePattern = (source: string) => unsafePattern(source) === null
