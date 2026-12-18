/**
 * Links people store, a service's website and a payment's receipt, are
 * opened from the app, so only web addresses are kept: http or https, with
 * a real host and without a user name or password. The URL parser checks
 * them, but the address is stored as it was typed, so it stays readable:
 * `https://пример.рф/счёт` is not turned into punycode and
 * percent-escapes, which would also make a long receipt link several
 * times longer. Only the start is normalised: a lowercase `http://` or
 * `https://` (added as https when none was typed, as the icon fetcher always
 * did) and a lowercase host. A browser escapes the rest when the link is
 * opened, and resolves the host the same way the parser did here.
 */

/** A scheme, or a host and port ("example.com:8443"), before a colon. */
const SCHEME = /^([a-z][a-z0-9+.-]*):/i

/** A host as the parser writes one: labels, IPv4 or bracketed IPv6. */
const HOST = /^(?:\[[0-9a-f:.]+\]|[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?)$/i

/** Control characters the URL parser would drop or keep silently. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

/** A checked address, split where the stored form is rebuilt. */
function parse(value: string): { stored: string; url: URL } | null {
  const text = value.trim()
  // A leading slash would make the rest a host: `//evil.example`.
  if (!text || CONTROL.test(text) || /^[/\\]/.test(text)) return null
  const scheme = SCHEME.exec(text)?.[1].toLowerCase()
  let protocol = "https"
  let rest = text
  if (scheme === "http" || scheme === "https") {
    protocol = scheme
    // The parser takes `https:example.com` and `https:/\example.com` alike.
    rest = text.slice(scheme.length + 1).replace(/^[/\\]+/, "")
  } else if (
    scheme !== undefined &&
    !scheme.includes(".") &&
    scheme !== "localhost"
  ) {
    // Before a colon, a name with a dot (or localhost) is a host with a
    // port; anything else is a scheme: `tel:`, `mailto:`, `javascript:`.
    return null
  }
  // The authority ends where the parser ends it for http(s).
  const end = rest.search(/[/\\?#]/)
  const authority = end === -1 ? rest : rest.slice(0, end)
  // User info, an empty one too (`https://@example.com`), hides the host.
  // An escaped host (`ex%61mple.com`) would show one name and open another.
  if (!authority || /[@%]/.test(authority)) return null
  const host = authority.toLowerCase()
  const stored = `${protocol}://${host}${end === -1 ? "" : rest.slice(end)}`
  let url: URL
  try {
    url = new URL(stored)
  } catch {
    return null
  }
  if (url.protocol !== `${protocol}:` || url.username || url.password)
    return null
  // Browsers differ on what a host may hold: Chromium takes "some text"
  // and writes it as some%20text. A name, an IPv4 or a bracketed IPv6.
  if (!HOST.test(url.hostname)) return null
  return { stored, url }
}

/** The address to store for what was typed, or null when it is no web address. */
export function webUrl(value: string): string | null {
  return parse(value)?.stored ?? null
}

/**
 * A stored link ready to show and open, or null for one that is not a web
 * address (written before addresses were checked): show that as text.
 * `host` is what to show (see `displayHost`), `origin` the parser's, for
 * fetching.
 */
export function webLink(
  value: string | null | undefined
): { href: string; host: string; origin: string } | null {
  const address = value ? parse(value) : null
  if (!address) return null
  return {
    href: address.stored,
    host: displayHost(address.url),
    origin: address.url.origin,
  }
}

/**
 * The host as the browser will reach it, for people to read: the parser's
 * ASCII form (lowercase, punycode for an international name, no default
 * or empty port, an IPv4 address in dots). One exception, as many people
 * here use Russian names: a name made only of Cyrillic letters, ASCII
 * digits and hyphens, under a top-level domain itself all Cyrillic
 * (`пример.рф`), shows in its own letters. Nothing else does, not even a
 * combining mark: guessing which other names are safe to show is a game
 * a lookalike wins.
 */
function displayHost(url: URL): string {
  const labels = url.hostname.split(".")
  if (!labels.some((label) => label.startsWith("xn--"))) return url.host
  const decoded = labels.map((label) =>
    label.startsWith("xn--") ? punycodeLabel(label.slice(4)) : label
  )
  if (decoded.some((label) => label === null)) return url.host
  const name = decoded.join(".")
  // A fully qualified name ends in a dot: the domain is the label before.
  const tld = decoded[decoded.length - 1] || decoded[decoded.length - 2]
  if (!CYRILLIC_NAME.test(name) || !CYRILLIC_LABEL.test(tld ?? ""))
    return url.host
  // Only a name that leads back to this very host.
  try {
    if (new URL(`http://${name}/`).hostname !== url.hostname) return url.host
  } catch {
    return url.host
  }
  return url.port ? `${name}:${url.port}` : name
}

/** Cyrillic letters, ASCII digits, hyphens and dots, and nothing else. */
const CYRILLIC_NAME = /^(?:(?=\p{L})\p{Script=Cyrillic}|[0-9.-])+$/u
const CYRILLIC_LABEL = /^(?:(?=\p{L})\p{Script=Cyrillic})+$/u

/** One punycode label (RFC 3492, without its `xn--`) in its own letters, or null. */
export function punycodeLabel(input: string): string | null {
  // A label holds at most 63 characters, "xn--" included.
  if (input.length > 59) return null
  const MAX = 0x7fffffff
  const BASE = 36
  const T_MIN = 1
  const T_MAX = 26
  const adapt = (delta: number, points: number, first: boolean) => {
    delta = first ? Math.floor(delta / 700) : delta >> 1
    delta += Math.floor(delta / points)
    let k = 0
    while (delta > ((BASE - T_MIN) * T_MAX) >> 1) {
      delta = Math.floor(delta / (BASE - T_MIN))
      k += BASE
    }
    return k + Math.floor(((BASE - T_MIN + 1) * delta) / (delta + 38))
  }
  const digit = (code: number) =>
    code >= 48 && code <= 57
      ? code - 22
      : code >= 65 && code <= 90
        ? code - 65
        : code >= 97 && code <= 122
          ? code - 97
          : BASE
  const end = input.lastIndexOf("-")
  const output: number[] = []
  for (let j = 0; j < Math.max(0, end); j++) {
    const code = input.charCodeAt(j)
    if (code >= 0x80) return null
    output.push(code)
  }
  let n = 0x80
  let i = 0
  let bias = 72
  for (let at = end >= 0 ? end + 1 : 0; at < input.length;) {
    const before = i
    let weight = 1
    for (let k = BASE; ; k += BASE) {
      if (at >= input.length) return null
      const d = digit(input.charCodeAt(at++))
      if (d >= BASE || d > Math.floor((MAX - i) / weight)) return null
      i += d * weight
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias
      if (d < t) break
      if (weight > Math.floor(MAX / (BASE - t))) return null
      weight *= BASE - t
    }
    const points = output.length + 1
    bias = adapt(i - before, points, before === 0)
    n += Math.floor(i / points)
    i %= points
    // No code point past Unicode's, and no half of a surrogate pair.
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null
    output.splice(i, 0, n)
    i++
  }
  return String.fromCodePoint(...output)
}

/** Why a typed link cannot be stored, or null when it can (or is empty). */
export function webUrlProblem(
  value: string,
  max: number
): "invalid" | "tooLong" | null {
  const text = value.trim()
  if (!text) return null
  const url = webUrl(text)
  if (!url) return text.length > max ? "tooLong" : "invalid"
  return url.length > max ? "tooLong" : null
}
