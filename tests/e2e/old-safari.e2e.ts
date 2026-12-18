import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import postcss, { type AtRule, type Declaration, type Rule } from "postcss"

// The build must keep Safari 15.4 (iPadOS 15) working; see "Safari 15.4 is
// the oldest browser that keeps working" in docs/architecture.md. These
// read the built files, since the final CSS pass is where it can break.

const ASSETS = "dist/web/assets"
const files = readdirSync(ASSETS)
const read = (name: string) => readFileSync(join(ASSETS, name), "utf8")
const css = postcss.parse(
  files
    .filter((name) => name.endsWith(".css"))
    .map(read)
    .join("\n")
)

/** A value or condition without the whitespace that means nothing. */
const norm = (text: string) =>
  text
    .replace(/\s*([:(),/])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
/** A selector likewise, its descendant combinators kept. */
const normSelector = (text: string) =>
  text
    .replace(/\s*([>~+,])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
const ancestors = (node: postcss.Node) => {
  const list: AtRule[] = []
  for (let p = node.parent; p && p.type !== "root"; p = p.parent)
    if (p.type === "atrule") list.unshift(p as AtRule)
  return list
}
const conditions = (chain: AtRule[]) =>
  chain.map((at) => norm(`@${at.name} ${at.params}`)).join(" & ")
const offset = (node: postcss.Node) => node.source!.start!.offset
/** "#a94f2a" or "#fff" as "169 79 42". */
const channelsOf = (hex: string) => {
  const digits = hex.length === 4 ? hex.replace(/\w/g, "$&$&") : hex
  const n = Number.parseInt(digits.slice(1), 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}
const isColorMixTest = (at: AtRule) =>
  at.name === "supports" && at.params.includes("color-mix(")
const isLegacy = (at: AtRule) =>
  at.name === "supports" &&
  norm(at.params) === "not(container-type:inline-size)"
const isMain = (at: AtRule) =>
  at.name === "container" && /^main(?![\w-])/.test(at.params)
const body = (rule: Rule) =>
  rule.nodes
    .filter((node): node is Declaration => node.type === "decl")
    .map((decl) => norm(`${decl.prop}:${decl.value}`))
    .join(";")

// The alpha the plugin accepts: a number or percentage, var() or calc().
const ALPHA = String.raw`(?:var\([^()]*\)|calc\([^()]*\)|[^,()\s]+)`
const MIX = new RegExp(
  String.raw`^color-mix\(in [a-z-]+,\s*var\((--[\w-]+)\)\s+(${ALPHA})\s*,\s*transparent\)$`
)
const MIXES = /color-mix\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g

// Only one project needs to read the files.
test.skip(({ browserName }) => browserName !== "chromium")

test("scripts hold no regex lookbehind", () => {
  for (const name of files.filter((name) => name.endsWith(".js")))
    expect(read(name), name).not.toMatch(/\(\?<[=!]/)
})

test("media queries use the form Safari 15 reads", () => {
  css.walkAtRules("media", (at) => {
    expect(at.params, at.params).not.toMatch(/[<>]=?/)
  })
})

test("every translucent theme color has a copy without color-mix()", () => {
  // Declarations outside the color-mix() test, by conditions, selector and
  // property, in source order.
  const plain = new Map<string, Declaration[]>()
  const key = (decl: Declaration, selector: string) =>
    `${conditions(ancestors(decl).filter((at) => !isColorMixTest(at)))} | ${normSelector(selector)} | ${decl.prop}`
  css.walkDecls((decl) => {
    if (decl.parent?.type !== "rule") return
    if (ancestors(decl).some(isColorMixTest)) return
    for (const selector of (decl.parent as Rule).selectors) {
      const k = key(decl, selector)
      plain.set(k, [...(plain.get(k) ?? []), decl])
    }
  })

  const mixed = new Set<string>()
  let checked = 0
  css.walkDecls((decl) => {
    if (decl.parent?.type !== "rule") return
    if (!ancestors(decl).some(isColorMixTest)) return
    // The value with every mix of a variable with transparent rewritten.
    // Mixes of two colors or of currentcolor have no copy, by design, and a
    // value holding one gets none at all.
    const copy = decl.value.replace(MIXES, (mix) => {
      if (!/^color-mix\(in [a-z-]+,\s*var\(/.test(mix)) return mix
      if (!/,\s*transparent\)$/.test(mix)) return mix
      const parts = mix.match(MIX)
      expect(parts, `the plugin reads ${mix}`).not.toBeNull()
      mixed.add(parts![1]!)
      return `rgb(var(${parts![1]}-rgb) / ${parts![2]})`
    })
    if (copy.includes("color-mix(")) return
    for (const selector of (decl.parent as Rule).selectors) {
      // The last value an old browser reads before this mix is the copy,
      // after the opaque fallback.
      const k = key(decl, selector)
      const last = (plain.get(k) ?? [])
        .filter((other) => offset(other) < offset(decl))
        .at(-1)
      expect(last && norm(last.value), k).toBe(norm(copy))
    }
    checked++
  })
  expect(checked).toBeGreaterThan(50)

  // Each declaration of a mixed color is followed by its channels, or the
  // copy is invalid there and draws nothing.
  const declared = new Set<string>()
  const aliases = new Set<string>()
  css.walkDecls((decl) => {
    if (!mixed.has(decl.prop)) return
    const next = decl.next()
    expect(next?.type === "decl" && next.prop, decl.prop).toBe(
      `${decl.prop}-rgb`
    )
    const channels = (next as Declaration).value
    // Set to another variable (an inset page's --background), it takes
    // that one's channels, which it must have.
    const alias = decl.value.match(/^var\((--[\w-]+)\)$/)?.[1]
    // The final pass may write a hex as a name (#ff0000 as red).
    if (alias) {
      expect(norm(channels), decl.prop).toBe(`var(${alias}-rgb)`)
      aliases.add(alias)
    } else if (/^#(?:[0-9a-f]{3}){1,2}$/i.test(decl.value))
      expect(channels, `${decl.prop}: ${decl.value}`).toBe(
        channelsOf(decl.value)
      )
    else expect(channels, decl.prop).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/)
    declared.add(decl.prop)
  })
  for (const name of mixed) expect(declared, name).toContain(name)
  const channelled = new Set<string>()
  css.walkDecls((decl) => {
    if (decl.prop.endsWith("-rgb")) channelled.add(decl.prop.slice(0, -4))
  })
  for (const name of aliases) expect(channelled, name).toContain(name)
})

test("every rule of the main container is restated for each sidebar state", () => {
  const scope = (state: string) =>
    `:where([data-slot=sidebar][data-state=${state}] ~ [data-slot=sidebar-inset] #main-content)`
  const media = (params: string) => postcss.atRule({ name: "media", params })
  // Conditions within a block, selector, body.
  const keyOf = (within: AtRule[], selector: string, rule: Rule) =>
    `${conditions(within)} | ${normSelector(selector)} | ${body(rule)}`
  const between = (node: postcss.Node, top: AtRule) => {
    const chain = ancestors(node)
    return chain.slice(chain.indexOf(top) + 1)
  }
  let checked = 0
  css.walkAtRules("container", (query) => {
    if (!isMain(query)) return
    // Its own fallback comes right after it, so it keeps its place in the
    // cascade.
    const fallback = query.next()
    expect(
      fallback?.type === "atrule" && isLegacy(fallback as AtRule),
      query.params
    ).toBe(true)
    const copies = new Set<string>()
    ;(fallback as AtRule).walkRules((rule) => {
      for (const selector of rule.selectors)
        copies.add(keyOf(between(rule, fallback as AtRule), selector, rule))
    })
    const width = Number(query.params.match(/([\d.]+)rem/)![1])
    // scripts/legacy-css.ts: beside the page the sidebar, 15rem open and
    // off-canvas folded, and the inset's 0.5rem gutters (one beside the open
    // sidebar, two folded); padding 2rem in the phone layout, 4rem in the
    // desktop one (48rem wide and 30rem tall); the phone layout at any width.
    const bands: [AtRule[], string][] = [
      [
        [
          media(
            `(min-width:${Math.max(48, width + 15.5 + 4)}rem) and (min-height:30rem)`
          ),
        ],
        scope("expanded"),
      ],
      [
        [
          media(
            `(min-width:${Math.max(48, width + 1 + 4)}rem) and (min-height:30rem)`
          ),
        ],
        scope("collapsed"),
      ],
    ]
    bands.push([
      [
        media(`(min-width:${width + 2}rem)`),
        media("not all and (min-width:48rem) and (min-height:30rem)"),
      ],
      ":where(#main-content)",
    ])
    query.walkRules((rule) => {
      for (const selector of rule.selectors)
        for (const [band, prefix] of bands) {
          const key = keyOf(
            [...band, ...between(rule, query)],
            `${prefix} ${selector}`,
            rule
          )
          expect(copies.has(key), key).toBe(true)
          checked++
        }
    })
  })
  expect(checked).toBeGreaterThan(60)
})

test("shared animations strip their unset blur filter", () => {
  const UNSET_BLUR = /^blur\(var\(--tw-(?:enter|exit)-blur,\s*0\)\)$/
  let shared = 0
  css.walkAtRules("keyframes", (frames) => {
    if (frames.params === "enter" || frames.params === "exit") shared++
    frames.walkDecls("filter", (decl) => {
      expect(UNSET_BLUR.test(decl.value), frames.params).toBe(false)
    })
  })
  expect(shared).toBeGreaterThanOrEqual(2)
})
