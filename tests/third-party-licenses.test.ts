import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { packagesOf } from "../scripts/third-party-licenses.mjs"

// The licence notice lists bundled packages the same way every time,
// whatever order the bundler met their files in. Invented packages only.

const root = mkdtempSync(join(tmpdir(), "dues-licenses-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** A package at `dir` (inside node_modules) with one file the bundle took. */
function pkg(dir: string, name: string, version: string) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name, version, license: "MIT" })
  )
  writeFileSync(join(dir, "index.js"), "")
  return join(dir, "index.js")
}

describe("the third-party licence list", () => {
  it("sorts packages by name, then by version", () => {
    const nm = join(root, "node_modules")
    const files = [
      pkg(join(nm, "zeta-lib"), "zeta-lib", "1.0.0"),
      pkg(join(nm, "alpha-lib"), "alpha-lib", "1.10.0"),
      pkg(join(nm, "zeta-lib/node_modules/alpha-lib"), "alpha-lib", "1.9.2"),
      pkg(join(nm, "beta-lib/node_modules/alpha-lib"), "alpha-lib", "1.2.0"),
    ]
    const order = (list: string[]) =>
      (packagesOf(list) as { name: string; version: string }[]).map(
        (p) => `${p.name}@${p.version}`
      )
    const expected = [
      "alpha-lib@1.2.0",
      "alpha-lib@1.9.2",
      "alpha-lib@1.10.0",
      "zeta-lib@1.0.0",
    ]
    expect(order(files)).toEqual(expected)
    expect(order([...files].reverse())).toEqual(expected)
  })
})
