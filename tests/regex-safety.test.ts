import { describe, expect, it } from "vitest"
import {
  LEDGER_FORMAT,
  LEDGER_VERSION,
  ledgerDocument,
} from "../server/transfer"
import { isSafePattern, unsafePattern } from "../shared/regex-safety"
import {
  BUILTIN_RULES,
  RULE_TEXT_MAX,
  ruleInput,
  ruleMatches,
} from "../shared/spending"

describe("regex rule safety", () => {
  it.each([
    ["((a+))+$", "nested quantifier"],
    ["(a+)+", "nested quantifier"],
    ["(?:x(?:\\w+\\s?)*)+", "nested quantifier"],
    ["(\\d*x)*y", "nested quantifier"],
    ["(a{1,2})+", "nested quantifier"],
    ["(a|aa)+$", "overlapping alternatives"],
    ["(?:ab|ac)*z", "overlapping alternatives"],
    ["(?:Foo|fOX)+", "overlapping alternatives"],
    ["(a|)+", "repeat of an empty match"],
    [".*.*.*.*.*!", "adjacent wildcards"],
    ["\\d+\\d*", "adjacent wildcards"],
    [".*a?.*", "adjacent wildcards"],
    [".*a.*a.*a.*!", "chained wildcards"],
    ["(\\w+)\\s\\1", "backreference"],
    ["(?<w>a)\\k<w>", "backreference"],
    ["a{65}", "repeat limit too high"],
    ["a{1000000}", "repeat limit too high"],
    ["(a|a){50}", "overlapping alternatives"],
    ["(a+){30}", "nested quantifier"],
    ["(a?a)+", "nested quantifier"],
    [`${"a?".repeat(25)}${"a".repeat(25)}`, "too many optional repeats"],
    ["(a+|b+)(a+|c+)", "adjacent wildcards"],
    ["(a(a|))+b", "overlapping alternatives"],
    ["(a(a|)){30}b", "overlapping alternatives"],
    ["([\\u0100-\\u042f]|[\\u0430-\\u0700])+b", "overlapping alternatives"],
    ["a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+b", "chained wildcards"],
    ["(a|a|a|a|a|a|a|a|a|a|a)".repeat(8), "too many optional repeats"],
    // Tried at every position, these can start again inside the first
    // wildcard: cubic in a line's length.
    ["x.*a.*b", "chained wildcards"],
    [".*a.*b", "chained wildcards"],
    ["(x.*a.*b|z)", "chained wildcards"],
    ["(?:a|b)(x.*a.*b|z)", "chained wildcards"],
    ["(?=.*a.*b)", "chained wildcards"],
    // The last repeat is not the pattern's last item: it can still fail
    // after taking characters and give them back.
    ["yandex.*go.*taxi", "chained wildcards"],
    [".*a.*b.*", "chained wildcards"],
    ["x.*a(.*)b", "chained wildcards"],
    [".*a.*\\b", "chained wildcards"],
    // `.` stops at a line break, where `$` fails: `.*$` can give back.
    [".*a.*$", "chained wildcards"],
    ["(?=.*a.*)", "chained wildcards"],
    // Before `$`, a repeat that takes more than one character a step can
    // end short of the line's end and give back step by step.
    ["x.*a([\\s\\S]{2})+$", "chained wildcards"],
    ["x.*a(a[\\s\\S])+$", "chained wildcards"],
    ["x.*a(?:[\\s\\S][\\s\\S])*$", "chained wildcards"],
    ["x.*a[\\s\\S]{0,40}$", "chained wildcards"],
  ])("refuses %s (%s)", (pattern, reason) => {
    expect(unsafePattern(pattern)).toBe(reason)
    expect(isSafePattern(pattern)).toBe(false)
  })

  it.each([
    "^(себе из другого банка|между своими счетами)",
    "(a|b)+",
    "(?:ab|cd)*",
    "(\\d{3} )+",
    "\\d+\\s+\\d+",
    "foo.*bar",
    "^перевод .* по номеру .*",
    "[^a-z]*x[^a-z]*y",
    "x{2,}y{3}",
    "a{50}",
    "(a|b){10}",
    "\\*(1234|5678)\\b",
    "(?=spotify)spotify\\s+\\w+",
    "^[А-ЯЁ][а-яё]+ [А-ЯЁ]\\.$",
    // Pinned to the start, or one wildcard: at most quadratic, and rules
    // read a bounded text.
    "^x.*a.*b",
    "\\d+x",
    ".*netflix",
    // A repeat that ends the pattern never gives characters back: once it
    // is reached the match has succeeded (or fails at its first character),
    // so it adds no factor of a line's length. Rules written before the
    // restart check stay valid.
    ".*кофе.*",
    "оплата.*мтс.*",
    "перевод.*от.*",
    "tinkoff.+premium.+",
    "x.*a\\d{1,3}",
    "x.*a\\d+",
    "(?:.*кофе.*|.*чай.*)",
    "[\\s\\S]*a[\\s\\S]*$",
    "x.*a[\\s\\S]+$",
    "x.*a(?:[\\s\\S])*$",
    "x.*a(?:[^a]|a)*$",
  ])("allows %s", (pattern) => {
    expect(unsafePattern(pattern)).toBeNull()
  })

  it("allows every built-in rule", () => {
    const patterns = BUILTIN_RULES.filter((r) => r.op === "regex")
    expect(patterns.length).toBeGreaterThan(10)
    for (const rule of patterns) expect(unsafePattern(rule.value)).toBeNull()
  })

  it("keeps every allowed shape fast on its worst 256-character line", () => {
    const worst: [string, string][] = [
      [".*кофе.*", "кофе".repeat(64)],
      [".*a.*", `${"a".repeat(254)}\nb`],
      ["tinkoff.+premium.+", "tinkoff".repeat(18) + "premium".repeat(18)],
      [".*a.+", `${"a".repeat(254)}\n`],
      ["x.*a\\d+", "xa1".repeat(85)],
      ["[\\s\\S]*a[\\s\\S]*$", `${"a".repeat(254)}\nb`],
    ]
    for (const [pattern, text] of worst) {
      expect(unsafePattern(pattern), pattern).toBeNull()
      const re = new RegExp(pattern, "iu")
      const started = performance.now()
      for (let i = 0; i < 100; i++) re.test(text.slice(0, RULE_TEXT_MAX))
      // Quadratic at worst: well under a millisecond a line.
      expect((performance.now() - started) / 100, pattern).toBeLessThan(1)
    }
  })

  it("refuses invalid and overlong patterns", () => {
    expect(unsafePattern("(unclosed")).toBe("invalid")
    expect(unsafePattern("a".repeat(201))).toBe("too long")
  })

  it("finishes at once on the input that stalls an unsafe pattern", () => {
    const started = performance.now()
    for (const pattern of ["((a+))+$", "(a|aa)+$", ".*.*.*.*.*!"])
      expect(
        ruleMatches(
          { field: "text", op: "regex", value: pattern, direction: "any" },
          {
            amountMinor: -100,
            description: `${"a".repeat(40)}b`,
            counterparty: null,
            mcc: null,
            bankCategory: null,
          }
        )
      ).toBe(false)
    expect(performance.now() - started).toBeLessThan(500)
  })

  it("reads only the start of a long text", () => {
    const rule = {
      field: "text" as const,
      op: "regex" as const,
      value: "\\d+x",
      direction: "any" as const,
    }
    const line = (description: string) => ({
      amountMinor: -100,
      description,
      counterparty: null,
      mcc: null,
      bankCategory: null,
    })
    expect(RULE_TEXT_MAX).toBe(256)
    expect(ruleMatches(rule, line(`${"1".repeat(200)}x`))).toBe(true)
    // Rules look no further: not at a match past 256 characters, nor at
    // the rest of a long run of digits, which `\d+x` reads once per digit.
    expect(ruleMatches(rule, line(`${"a".repeat(300)}1x`))).toBe(false)
    const started = performance.now()
    for (let i = 0; i < 200; i++)
      expect(ruleMatches(rule, line("1".repeat(100_000)))).toBe(false)
    expect(performance.now() - started).toBeLessThan(500)
  })

  it("reads the whole text for contains and equals", () => {
    const tail = "оплата подписки"
    const description = `${"СБП перевод ".repeat(30)}${tail}`
    expect(description.length).toBeGreaterThan(RULE_TEXT_MAX)
    const line = {
      amountMinor: -100,
      description,
      counterparty: null,
      mcc: null,
      bankCategory: null,
    }
    const rule = (op: "contains" | "equals" | "regex", value: string) => ({
      field: "text" as const,
      op,
      value,
      direction: "any" as const,
    })
    expect(ruleMatches(rule("contains", tail), line)).toBe(true)
    expect(ruleMatches(rule("equals", description), line)).toBe(true)
    // Only a pattern is bounded.
    expect(ruleMatches(rule("regex", "подписки"), line)).toBe(false)
  })

  it("leaves the check to the writers, and a backup keeps a refused rule", () => {
    // The schema accepts it: createRule refuses it with its own 409, and a
    // backup restores it so the owner sees it in Settings (it never runs).
    expect(ruleInput.safeParse({ op: "regex", value: "(a+)+" }).success).toBe(
      true
    )
    expect(
      ledgerDocument.safeParse({
        format: LEDGER_FORMAT,
        version: LEDGER_VERSION,
        spending: {
          rules: [{ id: "old", op: "regex", value: "(a|aa)+$" }],
        },
      }).success
    ).toBe(true)
  })

  it("matches /iu Simple Case Folding for negated classes like [^ı] vs I", () => {
    // Under JS `/iu`, `I` does NOT fold to dotless `ı` (U+0131), so `[^ı]`
    // matches `I` and `(I|[^ı])+b` has overlapping alternatives.
    expect(new RegExp("[^\\u0131]", "iu").test("I")).toBe(true)
    expect(unsafePattern("(I|[^\\u0131])+b")).not.toBeNull()
    expect(unsafePattern("(i|[^\\u0130])+b")).not.toBeNull()
    // True `/iu` fold pair (Kelvin sign U+212A <-> K/k) is still caught.
    expect(unsafePattern("(k|\\u212a)+b")).not.toBeNull()
  })
})
