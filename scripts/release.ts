/**
 * Turns a published GitHub release into the signed `dues-release.json`
 * every install reads (docs/architecture.md, "Updates"). The CLI is
 * scripts/release-cli.ts; tests/release-manifest.test.ts covers this.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { isDeepStrictEqual } from "node:util"
import { join } from "node:path"
import {
  RELEASE_KEYS,
  keyIdOf,
  signRelease,
  verifyRelease,
} from "../server/update/release"
import {
  RELEASE_TARGETS,
  compareVersions,
  parseVersion,
  type Release,
  type ReleaseTarget,
  type SignedRelease,
} from "../shared/update"

/**
 * `dues-build.json`: what the tag built, before anyone wrote the notes.
 * The signing job takes it from the tag's release run (an artifact), not
 * from the release, whose assets anyone with write access can replace.
 */
export type BuildInfo = {
  schema: 1
  version: string
  /** Full commit hash the tag pointed at. */
  commit: string
  /** From the tag's package.json `engines.node`. */
  minNode: number
  image: { name: string; digest: string }
  tarballs: Partial<
    Record<ReleaseTarget, { name: string; sha256: string; size: number }>
  >
}

/** `gh release view --json tagName,body,publishedAt,url,isDraft,isPrerelease` */
export type GitHubRelease = {
  tagName: string
  body: string
  publishedAt: string | null
  url: string
  isDraft: boolean
  isPrerelease: boolean
}

export class ReleaseInputError extends Error {}

function fail(message: string): never {
  throw new ReleaseInputError(message)
}

const MARKER = /<!--\s*dues:([\w-]*)([^>\n]*?)\s*-->/g
const FENCE = /^ {0,3}(`{3,}|~{3,})/

/**
 * The maintainer's switches in the release notes, as HTML comments GitHub
 * does not render: `<!-- dues:security -->` and
 * `<!-- dues:min-upgrade-from 1.2.0 -->`. They come out of the notes the
 * app shows; anything else that starts with `dues:` is a typo and fails.
 * Inside a fenced code block they are text, not switches.
 */
export function readMarkers(body: string, version: string) {
  let security = false
  let minUpgradeFrom: string | null = null
  const seen = new Set<string>()
  const kept: string[] = []
  let fence: string | null = null
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const edge = FENCE.exec(line)?.[1]
    if (fence) {
      if (edge && edge[0] === fence[0] && edge.length >= fence.length)
        fence = null
      kept.push(line)
      continue
    }
    if (edge) {
      fence = edge
      kept.push(line)
      continue
    }
    const markers = [...line.matchAll(MARKER)]
    if (!markers.length) {
      kept.push(line)
      continue
    }
    const rest = line.replace(MARKER, "").trimEnd()
    // A line that held only markers goes with them.
    if (rest.trim()) kept.push(rest)
    for (const [, name, args] of markers) checkMarker(name, args.trim())
  }
  function checkMarker(name: string, arg: string) {
    if (seen.has(name)) fail(`The notes say dues:${name} twice`)
    seen.add(name)
    if (name === "security") {
      if (arg) fail(`dues:security takes nothing, got "${arg}"`)
      security = true
    } else if (name === "min-upgrade-from") {
      if (!parseVersion(arg))
        fail(`dues:min-upgrade-from needs a version like 1.2.0, got "${arg}"`)
      if (compareVersions(arg, version) >= 0)
        fail(`dues:min-upgrade-from ${arg} is not older than ${version}`)
      minUpgradeFrom = arg
    } else fail(`Unknown marker dues:${name} in the release notes`)
  }
  return { security, minUpgradeFrom, notes: kept.join("\n").trim() }
}

/** `>=24` (package.json `engines.node`) is 24. */
export function minNodeOf(engines: string | undefined): number {
  const m = /^>=\s*(\d+)(\.\d+){0,2}$/.exec(engines?.trim() ?? "")
  if (!m) fail(`engines.node "${engines}" is not ">=MAJOR"`)
  return Number(m[1])
}

/** What `dues-build.json` records about a build whose tarballs are in `dir`. */
export function buildInfoOf(input: {
  version: string
  commit: string
  engines: string | undefined
  image: string
  digest: string
  dir: string
}): BuildInfo {
  const { version, dir } = input
  if (!parseVersion(version)) fail(`"${version}" is not a release version`)
  if (!/^[0-9a-f]{40}$/.test(input.commit))
    fail("The commit must be a full hash")
  if (!/^sha256:[0-9a-f]{64}$/.test(input.digest))
    fail("The digest must be sha256:<64 hex>")
  const tarballs: BuildInfo["tarballs"] = {}
  for (const target of RELEASE_TARGETS) {
    const name = `dues-${version}-${target}.tar.gz`
    const bytes = readFileSync(join(dir, name))
    tarballs[target] = {
      name,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      size: bytes.length,
    }
  }
  return {
    schema: 1,
    version,
    commit: input.commit,
    minNode: minNodeOf(input.engines),
    image: { name: input.image.toLowerCase(), digest: input.digest },
    tarballs,
  }
}

/** The release description, from what was built and what was published. */
export function describeRelease(input: {
  build: BuildInfo
  github: GitHubRelease
  /** `owner/name`: where the tarballs are downloaded from. */
  repo: string
  /** The commit the tag points at now, resolved by the caller. */
  commit: string
}): Release {
  const { build, github, repo } = input
  const { version } = build
  if (build.schema !== 1) fail("dues-build.json is not one this script reads")
  if (!parseVersion(version)) fail(`"${version}" is not a release version`)
  if (github.tagName !== `v${version}`)
    fail(`The release is ${github.tagName}, the build is ${version}`)
  if (!/^[0-9a-f]{40}$/.test(input.commit) || build.commit !== input.commit)
    fail(`The build is of ${build.commit}, the tag points at ${input.commit}`)
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) fail(`Bad repository "${repo}"`)
  // The image comes from this repository's package and nowhere else.
  if (build.image.name !== `ghcr.io/${repo.toLowerCase()}`)
    fail(`The image ${build.image.name} is not this repository's`)
  if (github.isDraft) fail("The release is still a draft")
  if (github.isPrerelease) fail("Pre-releases are not announced to installs")
  if (!github.publishedAt || Number.isNaN(Date.parse(github.publishedAt)))
    fail("The release has no publication time")
  const tarballs: Release["tarballs"] = {}
  for (const target of RELEASE_TARGETS) {
    const t = build.tarballs[target]
    if (!t) fail(`The build has no ${target} tarball`)
    if (t.name !== `dues-${version}-${target}.tar.gz`)
      fail(`Unexpected tarball name ${t.name}`)
    tarballs[target] = {
      url: `https://github.com/${repo}/releases/download/v${version}/${t.name}`,
      sha256: t.sha256,
      size: t.size,
    }
  }
  const { security, minUpgradeFrom, notes } = readMarkers(github.body, version)
  return {
    schema: 1,
    version,
    publishedAt: new Date(github.publishedAt).toISOString(),
    security,
    minUpgradeFrom,
    minNode: build.minNode,
    notes,
    notesUrl: github.url,
    image: { name: build.image.name, digest: build.image.digest },
    tarballs,
  }
}

/** Each tarball in `dir` is the one the build recorded, byte for byte. */
export function checkAssets(build: BuildInfo, dir: string) {
  for (const target of RELEASE_TARGETS) {
    const t = build.tarballs[target]
    if (!t) fail(`The build has no ${target} tarball`)
    const path = join(dir, t.name)
    const size = statSync(path).size
    const sha256 = createHash("sha256").update(readFileSync(path)).digest("hex")
    if (size !== t.size || sha256 !== t.sha256)
      fail(`${t.name} on the release is not the file that was built`)
  }
}

export type Signer = { keyId: string; raw: string; sign: (m: Buffer) => Buffer }

/** An Ed25519 private key (PKCS#8 PEM) and the id installs know it by. */
export function signerOf(pem: string): Signer {
  let key
  try {
    key = createPrivateKey(pem)
  } catch {
    fail("The signing key is not a PEM private key")
  }
  if (key.asymmetricKeyType !== "ed25519")
    fail(`The signing key is ${key.asymmetricKeyType}, not Ed25519`)
  const raw = createPublicKey(key)
    .export({ format: "der", type: "spki" })
    .subarray(-32)
  return {
    keyId: keyIdOf(raw),
    raw: raw.toString("base64"),
    sign: (m) => sign(null, m, key),
  }
}

/**
 * Signs with every key, refusing one installs do not trust, and returns the
 * file only once it verifies against `trusted` to the same release.
 */
export function signChecked(
  release: Release,
  signers: Signer[],
  trusted: Record<string, string> = RELEASE_KEYS
): SignedRelease {
  if (!signers.length) fail("No signing key")
  for (const s of signers)
    if (!Object.hasOwn(trusted, s.keyId) || trusted[s.keyId] !== s.raw)
      fail(
        `Key ${s.keyId} is not one installs trust (server/update/release.ts)`
      )
  const signed = signRelease(release, signers)
  const back = verifyRelease(signed, trusted)
  if (!isDeepStrictEqual(back, release))
    fail("The signed release does not read back as written")
  return signed
}
