// The release description: what a tag built, and the signed file every
// install reads to learn about it (docs/architecture.md, "Updates").
// Locally: node scripts/release-manifest.mjs <command>. The publish
// workflow bundles this file with esbuild, so the job that holds the key
// installs no packages.
//
//   build-info --image ghcr.io/o/dues --digest sha256:… --commit <full sha>
//              --assets release --out release/dues-build.json
//       records the image, the tarballs in release/ and the Node floor
//       from ./package.json
//
//   sign --build dues-build.json --github-release release.json
//        --commit <sha the tag points at> --assets dir
//        [--repo nobottomline/dues] [--key-file k.pem]... --out dues-release.json
//       release.json: gh release view <tag> --json tagName,body,publishedAt,url,isDraft,isPrerelease
//       Keys: DUES_RELEASE_KEY and any --key-file (PKCS#8 PEM, Ed25519),
//       each one installs trust (server/update/release.ts).
//       --trust-test-key trusts the given keys instead, for a local dry run
//       with a throwaway key; installs reject what it writes.
//
//   verify dues-release.json
//       prints the release a file describes, if a trusted key signed it
import { readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { verifyRelease } from "../server/update/release"
import {
  buildInfoOf,
  checkAssets,
  describeRelease,
  signChecked,
  signerOf,
  type BuildInfo,
  type GitHubRelease,
} from "./release"

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"))
const writeJson = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n")

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      image: { type: "string" },
      digest: { type: "string" },
      commit: { type: "string" },
      assets: { type: "string" },
      build: { type: "string" },
      "github-release": { type: "string" },
      repo: { type: "string", default: "nobottomline/dues" },
      "key-file": { type: "string", multiple: true },
      "trust-test-key": { type: "boolean", default: false },
      out: { type: "string" },
    },
  })
  const [command, file] = positionals
  const need = (name: keyof typeof values): string => {
    const value = values[name]
    if (typeof value !== "string" || !value)
      throw new Error(`${command} needs --${name}`)
    return value
  }

  if (command === "build-info") {
    const pkg = readJson("package.json")
    const info = buildInfoOf({
      version: pkg.version,
      engines: pkg.engines?.node,
      commit: need("commit"),
      image: need("image"),
      digest: need("digest"),
      dir: need("assets"),
    })
    writeJson(need("out"), info)
    console.log(
      `${values.out}: ${info.version}, ${info.image.name}@${info.image.digest}`
    )
  } else if (command === "sign") {
    const build: BuildInfo = readJson(need("build"))
    const github: GitHubRelease = readJson(need("github-release"))
    checkAssets(build, need("assets"))
    const release = describeRelease({
      build,
      github,
      repo: need("repo"),
      commit: need("commit"),
    })
    const pems: string[] = []
    if (process.env.DUES_RELEASE_KEY) pems.push(process.env.DUES_RELEASE_KEY)
    for (const path of values["key-file"] ?? [])
      pems.push(readFileSync(path, "utf8"))
    const signers = pems.map(signerOf)
    let trusted: Record<string, string> | undefined
    if (values["trust-test-key"]) {
      if (process.env.GITHUB_ACTIONS)
        throw new Error("--trust-test-key is for local dry runs only")
      console.warn(
        "Trusting the given keys for this run: installs will reject this file."
      )
      trusted = Object.fromEntries(signers.map((s) => [s.keyId, s.raw]))
    }
    const signed = signChecked(release, signers, trusted)
    writeJson(need("out"), signed)
    console.log(
      `${values.out}: ${release.version}, signed by ${signers.map((s) => s.keyId).join(", ")}` +
        `${release.security ? ", security" : ""}` +
        `${release.minUpgradeFrom ? `, from ${release.minUpgradeFrom} up` : ""}`
    )
  } else if (command === "verify" && file) {
    console.log(JSON.stringify(verifyRelease(readJson(file)), null, 2))
  } else {
    throw new Error("Usage: build-info | sign | verify <file>")
  }
}

try {
  main()
} catch (error) {
  console.error(`release: ${error instanceof Error ? error.message : error}`)
  process.exit(1)
}
