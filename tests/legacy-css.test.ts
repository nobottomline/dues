import postcss from "postcss"
import { describe, expect, it } from "vitest"
import {
  legacyAnimations,
  legacyColorMix,
  legacyMainContainer,
  withoutColorMix,
} from "../scripts/legacy-css"

const run = (css: string, plugin: postcss.AcceptedPlugin) =>
  postcss([plugin]).process(css, { from: undefined }).css.replace(/\s+/g, " ")

const MIX = "@supports (color:color-mix(in lab, red, red))"

describe("legacyColorMix", () => {
  it("gives Safari 15 the theme color with alpha before the color-mix() block", () => {
    const out = run(
      `:root{--brand:#a94f2a}.dark{--brand:#FFF}
       .a{background-color:var(--brand)}
       ${MIX}{.a{background-color:color-mix(in oklab, var(--brand) 15%, transparent)}}`,
      legacyColorMix()
    )
    expect(out).toContain(":root{--brand:#a94f2a;--brand-rgb:169 79 42}")
    expect(out).toContain(".dark{--brand:#FFF;--brand-rgb:255 255 255}")
    // Order: opaque fallback, the old browser's copy, the modern block.
    expect(out).toContain(
      ".a{background-color:var(--brand)} .a{background-color:rgb(var(--brand-rgb) / 15%)} @supports"
    )
  })

  it("leaves out what it cannot express or keep in step", () => {
    const out = run(
      `:root{--a:#000;--b:oklch(0.5 0.1 30);--c:#111}.x{--c:var(--b)}
       ${MIX}{.p{color:color-mix(in oklab, var(--b) 50%, transparent)}
         .q{color:color-mix(in oklab, var(--c) 50%, transparent)}
         .r{color:color-mix(in oklab, currentcolor 50%, transparent)}}
       @supports (color:color-mix(in lab, red, red)) and (display:grid){
         .s{color:color-mix(in oklab, var(--a) 50%, transparent)}}`,
      legacyColorMix()
    )
    expect(out).not.toContain("-rgb")
    expect(out).not.toContain("rgb(var(")
  })

  it("gives a variable set to another the other's channels", () => {
    const out = run(
      `:root{--card:#ffffff;--background:#f3f3f5}.inset{--background:var(--card)}
       ${MIX}{.p{color:color-mix(in oklab, var(--background) 50%, transparent)}}`,
      legacyColorMix()
    )
    expect(out).toContain(
      ":root{--card:#ffffff;--card-rgb:255 255 255;--background:#f3f3f5;--background-rgb:243 243 245}"
    )
    expect(out).toContain(
      ".inset{--background:var(--card);--background-rgb:var(--card-rgb)}"
    )
    expect(out).toContain(".p{color:rgb(var(--background-rgb) / 50%)}")
  })

  it("rewrites a mix with transparent and nothing else", () => {
    const channels = new Set(["--x"])
    expect(
      withoutColorMix(
        "color-mix(in oklab, var(--x) var(--tw-a), transparent)",
        channels
      )
    ).toBe("rgb(var(--x-rgb) / var(--tw-a))")
    expect(
      withoutColorMix("color-mix(in oklch, var(--x), var(--y) 5%)", channels)
    ).toBeNull()
  })
})

describe("legacyMainContainer", () => {
  it("copies a main query into media queries per sidebar state, scoped to <main>", () => {
    const out = run(
      `@container main (min-width:36rem){.p{display:grid}}`,
      legacyMainContainer()
    )
    expect(out).toContain("@supports not (container-type: inline-size)")
    expect(out).toContain(
      "@media (min-width: 38rem){@media not all and (min-width: 48rem) and (min-height: 30rem){:where(#main-content) .p{display:grid}"
    )
    expect(out).toContain(
      "@media (min-width: 55.5rem) and (min-height: 30rem){:where([data-slot=sidebar][data-state=expanded] ~ [data-slot=sidebar-inset] #main-content) .p{display:grid}"
    )
    expect(out).toContain(
      "@media (min-width: 48rem) and (min-height: 30rem){:where([data-slot=sidebar][data-state=collapsed] ~ [data-slot=sidebar-inset] #main-content) .p{display:grid}"
    )
  })

  it("keeps nested conditions, in the form the final build writes", () => {
    const out = run(
      `@container main (width>=48rem){.p{gap:1rem}@media (hover:hover){.q{opacity:0}}}`,
      legacyMainContainer()
    )
    const expanded =
      ":where([data-slot=sidebar][data-state=expanded] ~ [data-slot=sidebar-inset] #main-content)"
    expect(out).toContain(
      `@media (min-width: 67.5rem) and (min-height: 30rem){${expanded} .p{gap:1rem}@media (hover:hover){${expanded} .q{opacity:0}}}`
    )
  })

  it("serves the phone layout at any width, as a phone on its side has it", () => {
    const out = run(
      `@container main (width>=48rem){.p{gap:1rem}}`,
      legacyMainContainer()
    )
    expect(out).toContain(
      "@media (min-width: 50rem){@media not all and (min-width: 48rem) and (min-height: 30rem){:where(#main-content) .p{gap:1rem}"
    )
  })

  it("leaves other containers alone", () => {
    const css = `@container (min-width:32rem){.p{display:grid}}@container bar (width>=48rem){.q{display:grid}}`
    expect(run(css, legacyMainContainer())).toBe(css)
  })
})

describe("legacyAnimations", () => {
  it("strips unset blur filters from keyframes unconditionally", () => {
    const out = run(
      `@keyframes enter{from{opacity:var(--o,1);filter:blur(var(--tw-enter-blur,0))}}`,
      legacyAnimations()
    )
    expect(out).toBe("@keyframes enter{from{opacity:var(--o,1)}}")
  })
})
