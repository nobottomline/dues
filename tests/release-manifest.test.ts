import { execFileSync } from "node:child_process"
import { generateKeyPairSync } from "node:crypto"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import { afterEach, describe, expect, it } from "vitest"
import {
  buildInfoOf,
  checkAssets,
  describeRelease,
  minNodeOf,
  readMarkers,
  ReleaseInputError,
  signChecked,
  signerOf,
  type BuildInfo,
  type GitHubRelease,
} from "../scripts/release"
import { packTarball, sha256 } from "../scripts/release-tarball.mjs"
import { verifyRelease } from "../server/update/release"

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function tempDir() {
  const d = mkdtempSync(join(tmpdir(), "dues-release-"))
  dirs.push(d)
  return d
}

function pem() {
  return generateKeyPairSync("ed25519")
    .privateKey.export({ format: "pem", type: "pkcs8" })
    .toString()
}

const build: BuildInfo = {
  schema: 1,
  version: "1.4.0",
  commit: "0123456789abcdef0123456789abcdef01234567",
  minNode: 24,
  image: { name: "ghcr.io/example/dues", digest: `sha256:${"c".repeat(64)}` },
  tarballs: {
    "linux-x64": {
      name: "dues-1.4.0-linux-x64.tar.gz",
      sha256: "a".repeat(64),
      size: 100,
    },
    "linux-arm64": {
      name: "dues-1.4.0-linux-arm64.tar.gz",
      sha256: "b".repeat(64),
      size: 200,
    },
  },
}

const github: GitHubRelease = {
  tagName: "v1.4.0",
  body: "## What's Changed\r\n- Faster imports\r\n",
  publishedAt: "2026-12-18T10:00:00Z",
  url: "https://github.com/example/dues/releases/tag/v1.4.0",
  isDraft: false,
  isPrerelease: false,
}

const describe_ = (
  over: Partial<GitHubRelease> = {},
  b = build,
  at = { repo: "example/dues", commit: build.commit }
) => describeRelease({ build: b, github: { ...github, ...over }, ...at })

describe("release description", () => {
  it("pins the image and both tarballs to the tag's downloads", () => {
    const release = describe_()
    expect(release).toEqual({
      schema: 1,
      version: "1.4.0",
      publishedAt: "2026-12-18T10:00:00.000Z",
      security: false,
      minUpgradeFrom: null,
      minNode: 24,
      notes: "## What's Changed\n- Faster imports",
      notesUrl: github.url,
      image: build.image,
      tarballs: {
        "linux-x64": {
          url: "https://github.com/example/dues/releases/download/v1.4.0/dues-1.4.0-linux-x64.tar.gz",
          sha256: "a".repeat(64),
          size: 100,
        },
        "linux-arm64": {
          url: "https://github.com/example/dues/releases/download/v1.4.0/dues-1.4.0-linux-arm64.tar.gz",
          sha256: "b".repeat(64),
          size: 200,
        },
      },
    })
  })

  it("reads the markers and keeps them out of the notes", () => {
    const body =
      "<!-- dues:security -->\nFixes a session leak.\n\n<!--dues:min-upgrade-from 1.2.0-->\n"
    expect(readMarkers(body, "1.4.0")).toEqual({
      security: true,
      minUpgradeFrom: "1.2.0",
      notes: "Fixes a session leak.",
    })
    const release = describe_({ body })
    expect(release.security).toBe(true)
    expect(release.minUpgradeFrom).toBe("1.2.0")
  })

  it("refuses a misspelt, repeated or impossible marker", () => {
    for (const body of [
      "<!-- dues:secuirty -->",
      "<!-- dues:security --><!-- dues:security -->",
      "<!-- dues:security now -->",
      "<!-- dues:min-upgrade-from 1.2 -->",
      "<!-- dues:min-upgrade-from 1.4.0 -->",
      "<!-- dues:min-upgrade-from 2.0.0 -->",
    ])
      expect(() => readMarkers(body, "1.4.0"), body).toThrow(ReleaseInputError)
    // Other comments are the author's business.
    expect(readMarkers("<!-- todo -->", "1.4.0").notes).toBe("<!-- todo -->")
  })

  it("reads markers in Windows line endings and leaves code blocks alone", () => {
    const body = [
      "Sessions <!-- dues:security -->expire sooner.",
      "",
      "```html",
      "<!-- dues:min-upgrade-from 1.0.0 -->",
      "<!-- dues:anything -->",
      "```",
      "~~~~",
      "<!-- dues:security -->",
      "~~~~",
    ].join("\r\n")
    expect(readMarkers(body, "1.4.0")).toEqual({
      security: true,
      minUpgradeFrom: null,
      notes: [
        "Sessions expire sooner.",
        "",
        "```html",
        "<!-- dues:min-upgrade-from 1.0.0 -->",
        "<!-- dues:anything -->",
        "```",
        "~~~~",
        "<!-- dues:security -->",
        "~~~~",
      ].join("\n"),
    })
  })

  it("signs only what this repository built from the tag", () => {
    // The release assets are writable by anyone who can push: a build
    // pointing elsewhere is refused even when everything else matches.
    expect(() =>
      describe_(
        {},
        { ...build, image: { ...build.image, name: "docker.io/evil/dues" } }
      )
    ).toThrow(/not this repository's/)
    expect(() =>
      describe_({}, build, { repo: "Example/Dues", commit: build.commit })
    ).not.toThrow()
    expect(() =>
      describe_({}, build, { repo: "example/dues", commit: "f".repeat(40) })
    ).toThrow(/tag points at/)
    expect(() =>
      describe_(
        {},
        { ...build, commit: "0123456" },
        {
          repo: "example/dues",
          commit: "0123456",
        }
      )
    ).toThrow(/tag points at/)
  })

  it("records the build with the tag's Node floor", () => {
    const dir = tempDir()
    writeFileSync(join(dir, "dues-1.4.0-linux-x64.tar.gz"), "x")
    writeFileSync(join(dir, "dues-1.4.0-linux-arm64.tar.gz"), "yy")
    const info = buildInfoOf({
      version: "1.4.0",
      commit: build.commit,
      engines: ">=26",
      image: "ghcr.io/Example/Dues",
      digest: build.image.digest,
      dir,
    })
    expect(info.minNode).toBe(26)
    expect(info.image.name).toBe("ghcr.io/example/dues")
    expect(info.tarballs["linux-arm64"]).toEqual({
      name: "dues-1.4.0-linux-arm64.tar.gz",
      sha256: sha256(Buffer.from("yy")),
      size: 2,
    })
    expect(describe_({}, info).minNode).toBe(26)
    expect(() =>
      buildInfoOf({
        ...info,
        version: "1.4.0",
        engines: ">=24",
        image: "x",
        digest: "sha256:1",
        dir,
      })
    ).toThrow(ReleaseInputError)
  })

  it("announces only the published stable release the tag built", () => {
    expect(() => describe_({ tagName: "v1.4.1" })).toThrow(/build is 1.4.0/)
    expect(() => describe_({ isDraft: true })).toThrow(/draft/)
    expect(() => describe_({ isPrerelease: true })).toThrow(/Pre-release/)
    expect(() => describe_({ publishedAt: null })).toThrow(/publication/)
    expect(() =>
      describe_(
        {},
        { ...build, tarballs: { "linux-x64": build.tarballs["linux-x64"] } }
      )
    ).toThrow(/linux-arm64/)
  })

  it("reads the Node floor from engines", () => {
    expect(minNodeOf(">=24")).toBe(24)
    expect(minNodeOf(">= 26.1.0")).toBe(26)
    for (const v of [undefined, "^24", "24", ">=24 <27"])
      expect(() => minNodeOf(v)).toThrow(ReleaseInputError)
  })
})

describe("signing", () => {
  it("signs with a trusted key and reads back the same release", () => {
    const signer = signerOf(pem())
    const release = describe_()
    const signed = signChecked(release, [signer], {
      [signer.keyId]: signer.raw,
    })
    expect(verifyRelease(signed, { [signer.keyId]: signer.raw })).toEqual(
      release
    )
  })

  it("refuses a key installs do not trust", () => {
    // The default list is the shipped keys, and a fresh key is not one.
    expect(() => signChecked(describe_(), [signerOf(pem())])).toThrow(
      /not one installs trust/
    )
    const signer = signerOf(pem())
    const other = signerOf(pem())
    // Same id with another key is still not trusted.
    expect(() =>
      signChecked(describe_(), [signer], { [signer.keyId]: other.raw })
    ).toThrow(/not one installs trust/)
    expect(() => signChecked(describe_(), [])).toThrow(/No signing key/)
  })

  it("refuses a release the installs could not read", () => {
    const signer = signerOf(pem())
    const keys = { [signer.keyId]: signer.raw }
    const bad = { ...describe_(), notesUrl: "http://example.com" }
    expect(() => signChecked(bad, [signer], keys)).toThrow()
  })

  it("takes Ed25519 PEM keys only", () => {
    expect(() => signerOf("nope")).toThrow(/not a PEM/)
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ format: "pem", type: "pkcs8" })
      .toString()
    expect(() => signerOf(rsa)).toThrow(/not Ed25519/)
  })

  it("checks the assets on the release against the build", () => {
    const dir = tempDir()
    const x64 = Buffer.from("x64 bytes")
    const arm = Buffer.from("arm64 bytes")
    writeFileSync(join(dir, "dues-1.4.0-linux-x64.tar.gz"), x64)
    writeFileSync(join(dir, "dues-1.4.0-linux-arm64.tar.gz"), arm)
    const info: BuildInfo = {
      ...build,
      tarballs: {
        "linux-x64": {
          name: "dues-1.4.0-linux-x64.tar.gz",
          sha256: sha256(x64),
          size: x64.length,
        },
        "linux-arm64": {
          name: "dues-1.4.0-linux-arm64.tar.gz",
          sha256: sha256(arm),
          size: arm.length,
        },
      },
    }
    expect(() => checkAssets(info, dir)).not.toThrow()
    writeFileSync(join(dir, "dues-1.4.0-linux-arm64.tar.gz"), "other bytes")
    expect(() => checkAssets(info, dir)).toThrow(/not the file that was built/)
  })
})

/** The entries of a gzipped ustar/pax archive, as any reader sees them. */
function readTar(gz: Buffer) {
  const tar = gunzipSync(gz)
  const out: {
    path: string
    /** The ustar name field, which readers without pax rely on. */
    name: string
    mode: number
    uid: number
    gid: number
    mtime: number
  }[] = []
  const text = (at: number, len: number) =>
    tar.toString("utf8", at, at + len).replace(/\0.*$/s, "")
  const num = (at: number, len: number) => parseInt(text(at, len), 8)
  let pax: string | null = null
  for (let at = 0; at + 512 <= tar.length;) {
    if (tar.subarray(at, at + 512).every((b) => b === 0)) break
    const size = num(at + 124, 12)
    const type = text(at + 156, 1)
    const body = at + 512
    if (type === "x") {
      pax = /path=(.*)\n/.exec(tar.toString("utf8", body, body + size))![1]
    } else {
      const prefix = text(at + 345, 155)
      const name = text(at, 100)
      out.push({
        path: pax ?? (prefix ? `${prefix}/${name}` : name),
        name,
        mode: num(at + 100, 8),
        uid: num(at + 108, 8),
        gid: num(at + 116, 8),
        mtime: num(at + 136, 12),
      })
      pax = null
    }
    at = body + Math.ceil(size / 512) * 512
  }
  return out
}

describe("release tarball", () => {
  function tree() {
    const dir = tempDir()
    mkdirSync(join(dir, "server/fonts"), { recursive: true })
    writeFileSync(join(dir, "package.json"), "{}\n")
    writeFileSync(join(dir, "server/index.mjs"), "export {}\n")
    chmodSync(join(dir, "server/index.mjs"), 0o700)
    writeFileSync(join(dir, "server/fonts/a.ttf"), Buffer.alloc(1500, 7))
    const deep = join(dir, "web", "x".repeat(90), "y".repeat(90))
    mkdirSync(deep, { recursive: true })
    writeFileSync(join(deep, `${"z".repeat(60)}.js`), "long\n")
    // 101-155 bytes with its slash: ustar cannot split it, pax carries it.
    mkdirSync(join(dir, "q".repeat(110)))
    return dir
  }

  it("packs under one top directory, sorted, owned by root, at one time", () => {
    const dir = tree()
    const out = tempDir()
    const file = join(out, "t.tar.gz")
    writeFileSync(file, packTarball(dir, "dues-1.4.0", 1_700_000_000))
    const entries = readTar(readFileSync(file))
    expect(entries.map((e) => e.path)).toEqual([
      "dues-1.4.0/",
      "dues-1.4.0/package.json",
      `dues-1.4.0/${"q".repeat(110)}/`,
      "dues-1.4.0/server/",
      "dues-1.4.0/server/fonts/",
      "dues-1.4.0/server/fonts/a.ttf",
      "dues-1.4.0/server/index.mjs",
      "dues-1.4.0/web/",
      `dues-1.4.0/web/${"x".repeat(90)}/`,
      `dues-1.4.0/web/${"x".repeat(90)}/${"y".repeat(90)}/`,
      `dues-1.4.0/web/${"x".repeat(90)}/${"y".repeat(90)}/${"z".repeat(60)}.js`,
    ])
    for (const e of entries) {
      expect([e.uid, e.gid, e.mtime]).toEqual([0, 0, 1_700_000_000])
      expect(e.mode).toBe(
        e.path.endsWith("/") || e.path.endsWith("index.mjs") ? 0o755 : 0o644
      )
    }
    // Extracts to the same files.
    const x = tempDir()
    execFileSync("tar", ["-xzf", file, "-C", x])
    expect(entries.every((e) => e.name !== "")).toBe(true)
    expect(statSync(join(x, "dues-1.4.0", "q".repeat(110))).isDirectory()).toBe(
      true
    )
    expect(
      readFileSync(
        join(
          x,
          "dues-1.4.0/web",
          "x".repeat(90),
          "y".repeat(90),
          `${"z".repeat(60)}.js`
        ),
        "utf8"
      )
    ).toBe("long\n")
    expect(readFileSync(join(x, "dues-1.4.0/server/fonts/a.ttf"))).toEqual(
      Buffer.alloc(1500, 7)
    )
  })

  it("gives the same bytes for the same tree and time", () => {
    const dir = tree()
    expect(sha256(packTarball(dir, "dues-1.4.0", 1))).toBe(
      sha256(packTarball(dir, "dues-1.4.0", 1))
    )
    expect(sha256(packTarball(dir, "dues-1.4.0", 1))).not.toBe(
      sha256(packTarball(dir, "dues-1.4.0", 2))
    )
  })

  it("refuses links", () => {
    const dir = tree()
    symlinkSync("/etc/passwd", join(dir, "server/link"))
    expect(() => packTarball(dir, "dues-1.4.0", 1)).toThrow(/is a link/)
  })
})
