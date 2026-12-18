import { generateKeyPairSync, sign } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  keyIdOf,
  RELEASE_KEYS,
  ReleaseError,
  signRelease,
  verifyRelease,
} from "../server/update/release"
import { compareVersions, parseVersion, type Release } from "../shared/update"

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32)
  const keyId = keyIdOf(raw)
  return {
    keyId,
    raw: raw.toString("base64"),
    signer: { keyId, sign: (m: Buffer) => sign(null, m, privateKey) },
  }
}

const release: Release = {
  schema: 1,
  version: "1.4.0",
  publishedAt: "2026-12-18T10:00:00Z",
  security: false,
  minUpgradeFrom: null,
  minNode: 24,
  notes: "- Faster statement imports",
  notesUrl: "https://github.com/example/dues/releases/tag/v1.4.0",
  image: {
    name: "ghcr.io/example/dues",
    digest: `sha256:${"a".repeat(64)}`,
  },
  tarballs: {
    "linux-x64": {
      url: "https://github.com/example/dues/releases/download/v1.4.0/dues-1.4.0-linux-x64.tar.gz",
      sha256: "b".repeat(64),
      size: 1234,
    },
  },
}

describe("signed releases", () => {
  it("accepts a release signed by a trusted key", () => {
    const k = keyPair()
    const signed = signRelease(release, [k.signer])
    expect(verifyRelease(signed, { [k.keyId]: k.raw })).toEqual(release)
  })

  it("accepts any one trusted signature among several", () => {
    const stranger = keyPair()
    const k = keyPair()
    const signed = signRelease(release, [stranger.signer, k.signer])
    expect(verifyRelease(signed, { [k.keyId]: k.raw }).version).toBe("1.4.0")
  })

  it("refuses a key it does not trust, a changed payload and a reused signature", () => {
    const k = keyPair()
    const other = keyPair()
    const signed = signRelease(release, [k.signer])
    expect(() => verifyRelease(signed, { [other.keyId]: other.raw })).toThrow(
      ReleaseError
    )
    const changed = {
      ...signed,
      payload: Buffer.from(
        JSON.stringify({ ...release, version: "9.0.0" })
      ).toString("base64"),
    }
    expect(() => verifyRelease(changed, { [k.keyId]: k.raw })).toThrow(
      /signature/
    )
    // The signature belongs to that key id only.
    const relabelled = {
      ...signed,
      signatures: [{ keyId: other.keyId, sig: signed.signatures[0].sig }],
    }
    expect(() =>
      verifyRelease(relabelled, { [other.keyId]: other.raw })
    ).toThrow(ReleaseError)
  })

  it("refuses a signed payload it cannot read", () => {
    const k = keyPair()
    const signed = signRelease(
      { ...release, version: "1.4.0-beta.1" } as Release,
      [k.signer]
    )
    expect(() => verifyRelease(signed, { [k.keyId]: k.raw })).toThrow(
      /not one this version reads/
    )
    const http = signRelease(
      { ...release, notesUrl: "http://example.com" } as Release,
      [k.signer]
    )
    expect(() => verifyRelease(http, { [k.keyId]: k.raw })).toThrow(
      ReleaseError
    )
  })

  it("refuses garbage without touching it", () => {
    for (const value of [null, 1, "x", {}, { payload: "", signatures: [] }])
      expect(() => verifyRelease(value)).toThrow(ReleaseError)
  })

  it("ships two trusted keys whose ids match their keys", () => {
    expect(Object.keys(RELEASE_KEYS)).toHaveLength(2)
    for (const [id, raw] of Object.entries(RELEASE_KEYS))
      expect(keyIdOf(Buffer.from(raw, "base64"))).toBe(id)
  })
})

describe("versions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0)
    expect(compareVersions("2.0.0", "10.0.0")).toBeLessThan(0)
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0)
  })

  it("reads only plain releases", () => {
    for (const v of ["1.2", "v1.2.3", "1.2.3-rc.1", "01.2.3", "1.2.3 "])
      expect(parseVersion(v)).toBeNull()
    expect(() => compareVersions("1.2.3-rc.1", "1.2.3")).toThrow()
  })
})
