import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { sourceUrl } from "./base-url"
import { env } from "./env"

// `server/` in development, `dist/server/` in a release: either way the
// parent holds the package.json whose version this is (the release writes
// its own, see scripts/build-server.mjs).
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return null
  }
}

/** The version this code is, `MAJOR.MINOR.PATCH` from package.json. */
export const VERSION: string = (() => {
  const value = readJson(join(appRoot, "package.json"))?.version
  return typeof value === "string" ? value : "0.0.0"
})()

const buildJson = readJson(join(env.webDir, "build.json"))

/**
 * The web build's id (`<build time, base 36>-<commit or label>`, see
 * vite.config.ts), or "dev" when the web app is served by Vite.
 */
export const BUILD: string = (() => {
  const value = buildJson?.build
  return typeof value === "string" && /^[\w.-]{1,64}$/.test(value)
    ? value
    : "dev"
})()

/** The commit the build came from, when the build knew it. */
export const COMMIT: string | null = (() => {
  const label = BUILD.split("-").slice(1).join("-")
  return /^[0-9a-f]{7,40}$/.test(label) ? label : null
})()

/**
 * The release tag a build is (`v1.2.3`), when it was built from one: the
 * release workflow passes its tag (DUES_RELEASE_TAG, kept in build.json),
 * and it must name this very version.
 */
export function releaseTag(version: string, release: unknown): string | null {
  const tag = `v${version}`
  return release === tag ? tag : null
}

/**
 * Where the source of what runs here is (AGPL section 13), for Settings →
 * About: DUES_SOURCE_URL as set, else this release's tag upstream, else
 * the upstream repository.
 */
export const SOURCE_URL: string = sourceUrl(
  env.sourceUrl,
  releaseTag(VERSION, buildJson?.release)
)
