import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { noteUnits, Notes } from "../src/components/app/markdown"
import { parseInline, parseMarkdown, safeHref } from "../src/lib/markdown"

// Release notes are shown to server admins as they come in a signed release
// file. Signed is not trusted: whatever they hold, no markup and no link
// other than https reaches the page.

const html = (source: string) =>
  renderToStaticMarkup(createElement(Notes, { units: noteUnits(source) }))

describe("release notes on screen", () => {
  it("renders headings, lists, emphasis, code and links", () => {
    const out = html(
      [
        "## What's changed",
        "",
        "- **Faster** statement imports",
        "- Fixed *rounding* in `formatMoney`",
        "  - nested detail",
        "",
        "1. First",
        "2. Second",
        "",
        "See [the guide](https://example.com/guide).",
      ].join("\n")
    )
    expect(out).toContain('role="heading"')
    expect(out).toContain("<strong")
    expect(out).toContain("<em>rounding</em>")
    expect(out).toContain(">formatMoney</code>")
    expect(out).toMatch(/<ul[^>]*>.*nested detail/)
    expect(out).toContain("<ol")
    expect(out).toContain(
      'href="https://example.com/guide" target="_blank" rel="noopener noreferrer"'
    )
  })

  it("never renders HTML from the notes", () => {
    const out = html(
      [
        "<script>alert(1)</script>",
        '<img src=x onerror="alert(2)">',
        '<a href="javascript:alert(3)">click</a>',
        "<!-- hidden --> <b>bold</b> <iframe src=https://evil.example></iframe>",
        "<details><summary>More</summary>inside</details>",
        "&lt;script&gt;",
      ].join("\n\n")
    )
    expect(out).not.toMatch(/<(script|img|iframe|b|details|summary|a)\b/)
    expect(out).not.toContain("alert(1)")
    expect(out).not.toContain("onerror")
    expect(out).not.toContain("hidden")
    // Text that only looks like markup is shown as text, escaped.
    expect(out).toContain("&amp;lt;script&amp;gt;")
    expect(out).toContain("click")
    expect(out).toContain("inside")
  })

  it("keeps an unclosed script out too", () => {
    expect(html("before\n\n<script>alert(1)\n\nafter")).not.toContain("alert")
  })

  it("lets only https links out", () => {
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\tscript:alert(1)",
      " javascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
      "vbscript:msgbox(1)",
      "http://example.com/plain",
      "mailto:someone@example.com",
      "//evil.example/path",
      "/relative",
    ]) {
      expect(safeHref(href), href).toBeNull()
      const out = html(`[label](${href})`)
      expect(out, href).not.toContain("<a")
      expect(out, href).toContain("label")
    }
    expect(safeHref("https://example.com/a?b=1")).toBe(
      "https://example.com/a?b=1"
    )
  })

  it("keeps an image's words only", () => {
    const out = html("![a chart](https://example.com/x.png) and text")
    expect(out).not.toContain("<img")
    expect(out).not.toContain("x.png")
    expect(out).toContain("a chart and text")
  })

  it("links the bare addresses GitHub writes into generated notes", () => {
    const nodes = parseInline(
      "* Fix the importer by @someone in https://github.com/example/dues/pull/12."
    )
    const link = nodes.find((n) => n.type === "link")
    expect(link).toMatchObject({
      type: "link",
      href: "https://github.com/example/dues/pull/12",
    })
    // The full stop after it is not part of the address.
    expect(nodes.at(-1)).toEqual({ type: "text", text: "." })
  })

  it("leaves snake_case and lone markers alone", () => {
    expect(parseInline("set dues_update_check to 0, a * b")).toEqual([
      { type: "text", text: "set dues_update_check to 0, a * b" },
    ])
  })

  it("reads fences, quotes and rules", () => {
    expect(
      parseMarkdown("```sh\n<b>docker</b> compose pull\n```\n\n> Note\n\n---")
    ).toEqual([
      { type: "code", text: "docker compose pull" },
      { type: "quote", children: [{ type: "text", text: "Note" }] },
      { type: "rule" },
    ])
  })

  it("folds a long list after any item, and renders it back as one list", () => {
    const source = [
      "## Fixes",
      ...Array.from({ length: 9 }, (_, i) => `- fix ${i + 1}`),
    ].join("\n")
    const units = noteUnits(source)
    expect(units).toHaveLength(10)
    const first = renderToStaticMarkup(
      createElement(Notes, { units: units.slice(0, 4) })
    )
    expect(first.match(/<ul/g)).toHaveLength(1)
    expect(first.match(/<li/g)).toHaveLength(3)
  })
})
