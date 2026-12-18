import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { en } from "../src/i18n/en"
import { ApiError, Unreachable } from "../src/lib/api"
import {
  CurrencyChanged,
  describeError,
  errorMessageKey,
  SERVER_MESSAGES,
  SERVER_PATTERNS,
} from "../src/lib/errors"

/** Every TypeScript file of the server, as one text. */
function serverSource(dir = join(__dirname, "../server")): string {
  return readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return serverSource(path)
      return /\.tsx?$/.test(entry.name) ? readFileSync(path, "utf8") : ""
    })
    .join("\n")
}

/** A template's text with each `${…}` filled by a sample value. */
const sample = (template: string) => template.replace(/\$\{[^}]*\}/g, "12")

/**
 * Refusals the server can send that have no words of their own here: the
 * web app's forms cannot reach them (they guard agents' writes or the first
 * run) and the general text for a refusal says enough.
 */
const UNWORDED = new Set([
  "A payment cannot link to itself",
  "Choose which account this payment belongs to",
  "The account belongs to a different service",
  "The plan belongs to a different service",
  "The plan belongs to a different service than the account",
  "Face value needs both an amount and a currency",
  "The credited amount needs both an amount and a currency",
  "Only a top-up adds credit to the balance",
  "Unknown catalog template",
  "Setup is not complete",
  "Built-in themes cannot be replaced",
])

/**
 * The string and template literals among a call's arguments, from `start`
 * (its opening parenthesis) to the one that closes it: every message a
 * ternary there may choose. Only sentences: keys and ids are left out.
 */
function argumentLiterals(source: string, start: number): string[] {
  const found: string[] = []
  let depth = 0
  let i = start
  const readQuoted = (quote: string) => {
    let text = ""
    i++
    while (i < source.length && source[i] !== quote) {
      if (source[i] === "\\") {
        text += source[i] + source[i + 1]
        i += 2
      } else if (quote === "`" && source.startsWith("${", i)) {
        // A value in the template: skipped to its closing brace.
        i++
        let braces = 0
        do {
          if (source[i] === "{") braces++
          if (source[i] === "}") braces--
          i++
        } while (braces > 0 && i < source.length)
        text += "12"
      } else text += source[i++]
    }
    i++
    return text
  }
  while (i < source.length) {
    const c = source[i]
    if (c === '"' || c === "`") {
      found.push(readQuoted(c))
      continue
    }
    if (c === "(") depth++
    if (c === ")" && --depth === 0) break
    i++
  }
  return found.filter((text) => text.includes(" "))
}

describe("error copy", () => {
  const source = serverSource()
  const literals = [...source.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map(
    (m) => m[1]
  )
  // Messages built from a template: an error's argument or its `message`.
  const templates = [
    ...source.matchAll(/(?:Error\(|message:)\s*`([^`]*)`/g),
  ].map((m) => sample(m[1]))
  const calls = /new ConflictError\(|new HTTPException\((?:409|500),/g
  const refusals = [...source.matchAll(calls)].flatMap((m) =>
    argumentLiterals(source, source.indexOf("(", m.index))
  )
  const words = (text: string) =>
    Object.hasOwn(SERVER_MESSAGES, text) ||
    SERVER_PATTERNS.some(([pattern]) => pattern.test(text))

  // A message reworded on the server would quietly fall back to the
  // status's general text: this says which one moved.
  it("lists only messages the server still sends", () => {
    const sent = new Set(literals)
    expect(Object.keys(SERVER_MESSAGES).filter((m) => !sent.has(m))).toEqual([])
    const unmatched = SERVER_PATTERNS.filter(
      ([pattern]) =>
        ![...literals, ...templates, ...refusals].some((m) => pattern.test(m))
    ).map(([pattern]) => String(pattern))
    expect(unmatched).toEqual([])
  })

  // A new refusal, or a write the server applied without answering, gets
  // words of its own, or a line above saying why it needs none.
  it("has words for every refusal the server sends", () => {
    expect(refusals.length).toBeGreaterThan(60)
    expect(refusals.filter((m) => !words(m) && !UNWORDED.has(m))).toEqual([])
    expect([...UNWORDED].filter((m) => !refusals.includes(m))).toEqual([])
  })

  // What a statement file can be refused for reaches its owner in their
  // language: every message the importers send, and the PDF reader's.
  it("has words for every reason a statement file is refused", () => {
    const importers = serverSource(join(__dirname, "../server/importers"))
    const reasons = [
      ...importers.matchAll(/new (?:Statement)?Error\(/g),
    ].flatMap((m) =>
      argumentLiterals(importers, importers.indexOf("(", m.index)).map(sample)
    )
    expect(reasons.length).toBeGreaterThan(20)
    expect(
      reasons.filter(
        (m) =>
          !words(m) &&
          // The reader's own failures: the owner hears "Unreadable PDF",
          // or a server error when a release lacks its worker.
          ![
            "PDF failed",
            "The statement worker is missing next to the server",
          ].includes(m)
      )
    ).toEqual([])
  })

  it("says a listed message in the reader's words", () => {
    const taken = new ApiError(409, "A payer with this name already exists")
    expect(errorMessageKey(taken)).toBe("error.payerNameTaken")
    const contrast = new ApiError(422, "Not enough contrast: text on surface")
    expect(errorMessageKey(contrast)).toBe("error.contrast")
    for (const key of Object.values(SERVER_MESSAGES))
      expect(en[key]).toBeTruthy()
    for (const [, key] of SERVER_PATTERNS) expect(en[key]).toBeTruthy()
  })

  it("tells a Sber operation without an opening balance from an unread one", () => {
    const line = "Could not read the Sber operation of 2026-01-01 on line 5"
    expect(describeError(new ApiError(422, line))).toMatchObject({
      key: "error.sberOperation",
      params: { day: "2026-01-01", line: "5" },
    })
    expect(
      describeError(
        new ApiError(
          422,
          `${line}: the statement's opening balance or totals were not found or do not match`
        )
      )
    ).toMatchObject({
      key: "error.sberOpening",
      params: { day: "2026-01-01", line: "5" },
    })
  })

  it("keeps the values a message names", () => {
    expect(
      describeError(
        new ApiError(409, "No exchange rate for EUR/USD on 2026-03-01")
      )
    ).toEqual({
      key: "error.noRate",
      params: { currency: "EUR/USD", day: "2026-03-01" },
    })
    expect(
      describeError(
        new ApiError(409, "This card draws on Joint account, which is in EUR")
      )
    ).toEqual({
      key: "error.cardDrawsOn",
      params: { name: "Joint account", currency: "EUR" },
    })
  })

  it("never asks to repeat a write the server applied", () => {
    for (const message of [
      "The write was applied, but the answer was not confirmed; check the ledger to confirm it, and do not repeat the write",
      "The write was applied but its answer could not be stored; check the ledger to confirm it, and do not repeat the write",
    ])
      expect(errorMessageKey(new ApiError(500, message))).toBe("error.applied")
  })

  it("says anything else by its status", () => {
    const unlisted = (status: number) =>
      errorMessageKey(new ApiError(status, "Some new server sentence"))
    expect(unlisted(400)).toBe("error.invalid")
    expect(unlisted(401)).toBe("error.signedOut")
    expect(unlisted(404)).toBe("error.notFound")
    expect(unlisted(409)).toBe("error.conflict")
    expect(unlisted(429)).toBe("error.tooMany")
    // A 503 Dues did not word (a proxy's) may follow a write.
    expect(unlisted(503)).toBe("error.server")
    expect(unlisted(500)).toBe("error.server")
    // A screen can say what a status means there.
    expect(
      errorMessageKey(new ApiError(422, "fetch failed"), {
        status: { 422: "icon.fetchFailed" },
      })
    ).toBe("icon.fetchFailed")
  })

  it("asks to look before repeating a write whose outcome is unknown", () => {
    const key = (error: unknown, read?: boolean) =>
      errorMessageKey(error, { read })
    // An answer that came but could not be read.
    expect(key(new ApiError(200, "Unexpected response"))).toBe(
      "error.unclearSave"
    )
    expect(key(new ApiError(200, "Unexpected response"), true)).toBe(
      "error.serverRead"
    )
    expect(key(new ApiError(502, "Bad gateway"))).toBe("error.server")
    expect(key(new ApiError(502, "Bad gateway"), true)).toBe("error.serverRead")
    // Dues' own busy answer means nothing was written: trying again is safe.
    expect(key(new ApiError(503, "The workspace is busy: try again"))).toBe(
      "error.busy"
    )
    // An answer cut off while read, with a refusal's status: nothing saved,
    // and the status's words would name the wrong cause.
    expect(key(new ApiError(400, "Unexpected response"))).toBe(
      "error.unexpected"
    )
    // These say what happened by their status alone.
    expect(key(new ApiError(401, "Unexpected response"))).toBe(
      "error.signedOut"
    )
    expect(key(new ApiError(403, "Unexpected response"))).toBe(
      "error.forbidden"
    )
    expect(key(new ApiError(429, "Unexpected response"))).toBe("error.tooMany")
    // Nor the screen's own words for the status (a bad file).
    expect(
      errorMessageKey(new ApiError(422, "Unexpected response"), {
        status: { 422: "error.notStatement" },
      })
    ).toBe("error.unexpected")
    // An account whose currency changed under the form names it.
    expect(
      describeError(
        new ApiError(409, "The account is in JPY now: check the amount")
      )
    ).toEqual({ key: "error.accountCurrency", params: { currency: "JPY" } })
    // The same, seen in the form before anything was sent.
    expect(describeError(new CurrencyChanged("EUR"))).toEqual({
      key: "error.accountCurrency",
      params: { currency: "EUR" },
    })
    // Cut off with a 5xx, a write may have been taken.
    expect(key(new ApiError(502, "Unexpected response"))).toBe("error.server")
    expect(key(new TypeError("Failed to fetch"))).toBe("error.network")
    // Ours say so by their class, whatever the words (Safari may pass the
    // system's, in its language).
    expect(key(new Unreachable("La connexion réseau a été perdue."))).toBe(
      "error.network"
    )
    expect(key(new TypeError("Failed to fetch"), true)).toBe(
      "error.networkRead"
    )
  })

  it("reads Better Auth's codes before its English", () => {
    const wrong = new ApiError(
      400,
      "Invalid password",
      undefined,
      "INVALID_PASSWORD"
    )
    expect(errorMessageKey(wrong)).toBe("error.wrongPassword")
    // Its own origin check: the app is open at another address.
    for (const code of ["INVALID_ORIGIN", "MISSING_OR_NULL_ORIGIN"])
      expect(
        errorMessageKey(new ApiError(403, "Invalid origin", undefined, code))
      ).toBe("error.crossOrigin")
  })

  it("tells a request that never arrived from a bug", () => {
    expect(errorMessageKey(new TypeError("Failed to fetch"))).toBe(
      "error.network"
    )
    expect(errorMessageKey(new TypeError("Load failed"))).toBe("error.network")
    expect(errorMessageKey(new TypeError("x is undefined"))).toBe(
      "error.unexpected"
    )
    // A file that would not parse is not the connection's fault.
    expect(
      errorMessageKey(new SyntaxError("Unexpected token"), {
        fallback: "error.unreadable",
      })
    ).toBe("error.unreadable")
    expect(
      errorMessageKey(new Error("NotAllowedError"), {
        fallback: "security.passkeyAddFailed",
      })
    ).toBe("security.passkeyAddFailed")
  })
})
