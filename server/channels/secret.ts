import { inspect } from "node:util"

/**
 * A credential in memory. It prints as "[secret]" however it is logged or
 * serialised; only `reveal()` gives the value, at the one place a request
 * is built.
 */
export class Secret {
  readonly #value: string
  constructor(value: string) {
    this.#value = value
  }
  reveal() {
    return this.#value
  }
  toJSON() {
    return "[secret]"
  }
  toString() {
    return "[secret]"
  }
  [inspect.custom]() {
    return "[secret]"
  }
}

/**
 * Removes credentials from a text before it is stored, logged or shown:
 * each value (also URL-encoded), and anything shaped like a Telegram bot
 * token. Cut to length only afterwards, so no secret survives in pieces.
 */
export function redact(
  text: string,
  secrets: (Secret | string | null | undefined)[],
  max = 200
) {
  let out = text
  for (const s of secrets) {
    const value = s instanceof Secret ? s.reveal() : s
    if (!value || value.length < 4) continue
    // As sent, in a URL, and base64 (basic auth).
    for (const form of new Set([
      value,
      encodeURIComponent(value),
      Buffer.from(value).toString("base64"),
      Buffer.from(value).toString("base64").replace(/=+$/, ""),
    ]))
      out = out.split(form).join("[secret]")
  }
  out = out.replace(/\d{5,}:[A-Za-z0-9_-]{30,}/g, "[secret]")
  return out.length > max ? `${out.slice(0, max - 1)}…` : out
}
