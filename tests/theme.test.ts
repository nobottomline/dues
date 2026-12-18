import { describe, expect, it } from "vitest"
import {
  BUILTIN_THEMES,
  DEFAULT_THEME_IDS,
  normalizeCustomThemes,
  parseCustomTheme,
  resolveTheme,
  themeCssVars,
  themeProblems,
} from "../shared/theme"
import { customThemeSchema as customTheme } from "../shared/theme-schema"
import { CATALOG } from "../shared/catalog"
import { existsSync } from "node:fs"

describe("themes", () => {
  it("ships built-in themes that pass the contrast checks", () => {
    for (const theme of BUILTIN_THEMES)
      expect(themeProblems(theme.tokens), theme.id).toEqual([])
  })

  it("accepts only known roles with hex values", () => {
    expect(
      customTheme.safeParse({
        version: 1,
        name: "Pine",
        base: "graphite",
        tokens: { accent: "#C2E4A6" },
      }).success
    ).toBe(true)
    expect(
      customTheme.safeParse({
        version: 1,
        name: "X",
        base: "graphite",
        tokens: { accent: "red; background:url(x)" },
      }).success
    ).toBe(false)
    expect(
      customTheme.safeParse({
        version: 1,
        name: "X",
        base: "graphite",
        tokens: { evil: "#000000" },
      }).success
    ).toBe(false)
    expect(
      customTheme.safeParse({
        version: 2,
        name: "X",
        base: "graphite",
        tokens: {},
      }).success
    ).toBe(false)
  })

  it("reads theme files in the browser exactly as the server does", () => {
    const cases: unknown[] = [
      { version: 1, name: "Pine", base: "graphite", tokens: {} },
      { version: 1, name: "  Pine  ", base: "graphite", tokens: {} },
      { version: 1, name: "   ", base: "graphite", tokens: {} },
      { version: 1, name: "x".repeat(40), base: "porcelain", tokens: {} },
      { version: 1, name: "x".repeat(41), base: "porcelain", tokens: {} },
      { version: 1, id: "pine-2", name: "P", base: "graphite", tokens: {} },
      { version: 1, id: "Pine", name: "P", base: "graphite", tokens: {} },
      { version: 1, id: "-pine", name: "P", base: "graphite", tokens: {} },
      { version: 1, id: undefined, name: "P", base: "graphite", tokens: {} },
      { version: 1, id: 7, name: "P", base: "graphite", tokens: {} },
      { version: 1, name: "P", base: "nope", tokens: {} },
      { version: 1, name: "P", base: "graphite" },
      { version: 1, name: "P", base: "graphite", tokens: [] },
      { version: 1, name: "P", base: "graphite", tokens: null },
      { version: 1, name: 5, base: "graphite", tokens: {} },
      { version: "1", name: "P", base: "graphite", tokens: {} },
      { version: 1, name: "P", base: "graphite", tokens: {}, extra: 1 },
      {
        version: 1,
        name: "P",
        base: "graphite",
        tokens: { accent: "#c2e4a6", text: "#FFFFFF" },
      },
      {
        version: 1,
        name: "P",
        base: "graphite",
        tokens: { accent: undefined },
      },
      { version: 1, name: "P", base: "graphite", tokens: { accent: "#fff" } },
      { version: 1, name: "P", base: "graphite", tokens: { accent: 1 } },
      { version: 1, name: "P", base: "graphite", tokens: { accent: null } },
      { version: 1, name: "P", base: "graphite", tokens: { evil: "#000000" } },
      null,
      [],
      "theme",
    ]
    for (const value of cases) {
      const schema = customTheme.safeParse(value)
      const read = parseCustomTheme(value)
      expect(read !== null, JSON.stringify(value)).toBe(schema.success)
      if (schema.success)
        expect(JSON.parse(JSON.stringify(read))).toEqual(
          JSON.parse(JSON.stringify(schema.data))
        )
    }
  })

  it("resolves overrides on top of the base and emits fixed variables", () => {
    const resolved = resolveTheme({
      version: 1,
      id: "pine",
      name: "Pine",
      base: "graphite",
      tokens: { accent: "#c2e4a6" },
    })
    expect(resolved.kind).toBe("dark")
    expect(resolved.tokens.accent).toBe("#C2E4A6")
    const vars = themeCssVars(resolved.tokens)
    expect(Object.keys(vars).every((k) => /^--[a-z0-9-]+$/.test(k))).toBe(true)
    expect(vars["--brand"]).toBe("#C2E4A6")
    expect(vars["--brand-rgb"]).toBe("194 228 166")
    expect(vars["--primary"]).toBe(
      BUILTIN_THEMES.find((t) => t.id === "graphite")!.tokens.primary
    )
  })
})

describe("catalog", () => {
  it("has unique ids and only bundled icon slugs", () => {
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length)
    for (const e of CATALOG)
      if (e.icon)
        expect(
          existsSync(`node_modules/simple-icons/icons/${e.icon}.svg`),
          e.id
        ).toBe(true)
  })
})

describe("theme-init.js", () => {
  it("allows exactly the variables the theme engine writes", async () => {
    const { readFileSync } = await import("node:fs")
    const js = readFileSync("public/theme-init.js", "utf8")
    const allowed = JSON.parse(js.match(/var ALLOWED = (\[[^\]]*\])/)![1])
    expect(allowed.sort()).toEqual(
      Object.keys(themeCssVars(BUILTIN_THEMES[0].tokens))
        .filter((name) => !name.endsWith("-rgb"))
        .sort()
    )
  })
})

describe("theme-init.js defaults", () => {
  it("paints the browser bar with the default themes' page and chrome", async () => {
    const { readFileSync } = await import("node:fs")
    const js = readFileSync("public/theme-init.js", "utf8")
    const html = readFileSync("index.html", "utf8")
    const tones = (kind: "dark" | "light") => {
      const [, page, chrome] = js.match(
        new RegExp(
          `${kind}: \\{ page: "(#[0-9A-F]{6})", chrome: "(#[0-9A-F]{6})" \\}`
        )
      )!
      return { page, chrome }
    }
    const theme = (id: string) => BUILTIN_THEMES.find((t) => t.id === id)!
    for (const kind of ["dark", "light"] as const) {
      const { tokens } = theme(DEFAULT_THEME_IDS[kind])
      // The page is the surface; around it on desktop, the background.
      expect(tones(kind)).toEqual({
        page: tokens.surface,
        chrome: tokens.background,
      })
    }
    // index.html, before the script runs: the dark default's.
    const dark = tones("dark")
    expect(html).toContain(
      `data-tone="page" media="not all and (min-width: 48rem) and (min-height: 30rem)" content="${dark.page}"`
    )
    expect(html).toContain(
      `data-tone="chrome" media="(min-width: 48rem) and (min-height: 30rem)" content="${dark.chrome}"`
    )
  })
})

describe("theme compatibility", () => {
  it("renames custom themes whose id a newer built-in took", () => {
    const list = normalizeCustomThemes([
      { id: "onyx", name: "Mine" },
      { id: "onyx-2", name: "Other" },
      { id: "pine", name: "Pine" },
    ])
    expect(list.map((t) => t.id)).toEqual(["onyx-3", "onyx-2", "pine"])
  })
})
