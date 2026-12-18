import { describe, expect, it } from "vitest"
import {
  baseUrl,
  defaultBaseUrl,
  originHint,
  sourceUrl,
  UPSTREAM_SOURCE,
} from "../server/base-url"
import { releaseTag } from "../server/version"

describe("defaultBaseUrl", () => {
  it("points a production server at its own port", () => {
    expect(defaultBaseUrl(true, 8790)).toBe("http://localhost:8790")
    expect(defaultBaseUrl(true, 47812)).toBe("http://localhost:47812")
  })

  it("points development at Vite, which proxies the API", () => {
    expect(defaultBaseUrl(false, 8790)).toBe("http://localhost:5173")
  })
})

describe("originHint", () => {
  const setup = () => {
    let clock = 0
    const lines: Record<string, unknown>[] = []
    const hint = originHint({
      baseUrl: "http://localhost:8790/",
      intervalMs: 60_000,
      now: () => clock,
      warn: (fields) => lines.push(fields),
    })
    return { hint, lines, advance: (ms: number) => (clock += ms) }
  }

  it("names the refused origin and the configured one", () => {
    const { hint, lines } = setup()
    hint("POST", "http://192.168.1.20:8790", 403)
    expect(lines).toEqual([
      { origin: "http://192.168.1.20:8790", baseUrl: "http://localhost:8790" },
    ])
  })

  it("logs once per interval", () => {
    const { hint, lines, advance } = setup()
    hint("POST", "http://127.0.0.1:8790", 403)
    hint("PATCH", "http://127.0.0.1:8790", 403)
    advance(59_999)
    hint("POST", "http://127.0.0.1:8790", 403)
    expect(lines).toHaveLength(1)
    advance(1)
    hint("POST", "http://127.0.0.1:8790", 403)
    expect(lines).toHaveLength(2)
  })

  it("stays quiet for anything but a refused cross-origin write", () => {
    const { hint, lines } = setup()
    hint("POST", "http://localhost:8790", 403) // the right origin
    hint("POST", undefined, 403) // no Origin: not a browser page
    hint("POST", "null", 403) // the payer page's PDF form
    hint("GET", "http://127.0.0.1:8790", 403)
    hint("POST", "http://127.0.0.1:8790", 200) // let through (a token)
    hint("POST", "http://127.0.0.1:8790", 401)
    expect(lines).toEqual([])
  })
})

describe("sourceUrl", () => {
  it("defaults to the upstream repository", () => {
    expect(sourceUrl(undefined)).toBe(UPSTREAM_SOURCE)
    expect(sourceUrl("")).toBe(UPSTREAM_SOURCE)
  })

  it("takes a fork's own http(s) address", () => {
    expect(sourceUrl("https://git.example.org/anna/dues")).toBe(
      "https://git.example.org/anna/dues"
    )
  })

  it("refuses anything that is not a web address", () => {
    expect(() => sourceUrl("javascript:alert(1)")).toThrow(/DUES_SOURCE_URL/)
    expect(() => sourceUrl("github.com/anna/dues")).toThrow(/DUES_SOURCE_URL/)
    expect(() => sourceUrl("https://anna:token@git.example.org/dues")).toThrow(
      /DUES_SOURCE_URL: .* without a user name or password/
    )
    expect(() => sourceUrl("https://@git.example.org/dues")).toThrow(
      /DUES_SOURCE_URL/
    )
  })

  it("points a tagged release at the source of that release", () => {
    expect(sourceUrl(undefined, "v0.1.0")).toBe(
      `${UPSTREAM_SOURCE}/tree/v0.1.0`
    )
    expect(sourceUrl(undefined, null)).toBe(UPSTREAM_SOURCE)
    // What the admin set is used as it is.
    expect(sourceUrl("https://git.example.org/anna/dues", "v0.1.0")).toBe(
      "https://git.example.org/anna/dues"
    )
  })
})

describe("releaseTag", () => {
  it("is the tag only when the build was a release of this version", () => {
    expect(releaseTag("0.1.0", "v0.1.0")).toBe("v0.1.0")
    expect(releaseTag("0.1.0", "v0.0.9")).toBeNull()
    expect(releaseTag("0.1.0", "0.1.0")).toBeNull()
    expect(releaseTag("0.1.0", undefined)).toBeNull()
    expect(releaseTag("0.1.0", 1)).toBeNull()
  })
})

describe("baseUrl", () => {
  it("defaults to this server and keeps a valid address as written", () => {
    expect(baseUrl(undefined, true, 8790)).toBe("http://localhost:8790")
    expect(baseUrl("", true, 8790)).toBe("http://localhost:8790")
    expect(baseUrl("https://dues.example.com", true, 8790)).toBe(
      "https://dues.example.com"
    )
    expect(baseUrl(" https://dues.example.com/ ", true, 8790)).toBe(
      "https://dues.example.com"
    )
    // OAuth compares issuer and resource exactly, and clients lowercase
    // the scheme and host.
    expect(baseUrl("HTTPS://Dues.Example.COM/", true, 8790)).toBe(
      "https://dues.example.com"
    )
  })

  it("stops the server with the variable's name on a bad value", () => {
    for (const bad of [
      "dues.example.com",
      "ftp://dues.example.com",
      "https://admin:secret@dues.example.com",
      "https://",
      "not a url",
    ])
      expect(() => baseUrl(bad, true, 8790), bad).toThrow(/^DUES_BASE_URL: /)
  })
})
