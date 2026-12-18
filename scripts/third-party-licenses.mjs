// Lists the third-party packages a bundle carries, with their licence
// texts. The input is the bundler's own record of the files that went in
// (Vite's module ids and asset sources, esbuild's metafile), so the list
// matches what ships rather than everything in package.json.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.\-_].*)?$/i
/** Code that happens to be named like a licence (`notice.js`). */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|map|json|d\.ts)$/i

/**
 * Licence files anywhere in a package, its own first: a package that
 * bundles others' code ships their licences beside it (unpdf carries
 * PDF.js, OpenJPEG and JBIG2 under dist/licenses). Nested node_modules
 * are packages of their own.
 */
function licenseFiles(dir) {
  const found = []
  const walk = (at) => {
    const entries = readdirSync(at, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )
    for (const entry of entries) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && !entry.name.startsWith("."))
          walk(path)
      } else if (
        entry.isFile() &&
        LICENSE_FILE.test(entry.name) &&
        !CODE_FILE.test(entry.name)
      )
        found.push(relative(dir, path).replaceAll("\\", "/"))
    }
  }
  walk(dir)
  const depth = (path) => path.split("/").length
  return found.sort(
    (a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0)
  )
}

/** The package directory a bundled file came from, or null for our code. */
export function packageDir(file) {
  const path = file.replace(/^\0/, "").split("?")[0].replaceAll("\\", "/")
  const marker = "/node_modules/"
  const at = path.lastIndexOf(marker)
  if (at < 0) return null
  const parts = path.slice(at + marker.length).split("/")
  const depth = parts[0].startsWith("@") ? 2 : 1
  if (parts.length < depth) return null
  return path.slice(0, at + marker.length) + parts.slice(0, depth).join("/")
}

function readPackage(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
  const license =
    typeof manifest.license === "string"
      ? manifest.license
      : Array.isArray(manifest.licenses)
        ? manifest.licenses.map((l) => l.type ?? l).join(" OR ")
        : (manifest.license?.type ?? "UNKNOWN")
  const repository =
    typeof manifest.repository === "string"
      ? manifest.repository
      : manifest.repository?.url
  const texts = licenseFiles(dir).map((path) => ({
    path,
    text: readFileSync(join(dir, path), "utf8").trim(),
  }))
  const author =
    typeof manifest.author === "string"
      ? manifest.author
      : manifest.author?.name
  return {
    name: manifest.name,
    version: manifest.version,
    license,
    author: author ?? null,
    homepage: manifest.homepage ?? repository ?? null,
    texts,
  }
}

/** Versions in release order: numeric parts as numbers (`1.10.0` after `1.9.0`). */
function compareVersions(a, b) {
  const pa = String(a).split(/[.+-]/)
  const pb = String(b).split(/[.+-]/)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? ""
    const y = pb[i] ?? ""
    if (x === y) continue
    const nx = /^\d+$/.test(x) ? Number(x) : NaN
    const ny = /^\d+$/.test(y) ? Number(y) : NaN
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) return nx - ny
    return x < y ? -1 : 1
  }
  return 0
}

/**
 * The packages behind a list of bundled files (absolute or relative to
 * `root`), one entry per name and version, sorted by name and version, so
 * the notice does not depend on the order the bundler met the files in.
 */
export function packagesOf(files, root = process.cwd()) {
  const found = new Map()
  for (const file of files) {
    const dir = packageDir(file.startsWith("/") ? file : join(root, file))
    if (!dir || found.has(dir) || !existsSync(join(dir, "package.json")))
      continue
    found.set(dir, readPackage(dir))
  }
  const unique = new Map()
  for (const pkg of found.values())
    if (pkg.name !== "dues") unique.set(`${pkg.name}@${pkg.version}`, pkg)
  return [...unique.values()].sort(
    (a, b) =>
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      compareVersions(a.version, b.version)
  )
}

/** A plain-text notice for one group of packages. */
export function renderLicenses(title, packages) {
  const rule = "-".repeat(72)
  const out = [title, "=".repeat(title.length), ""]
  for (const pkg of packages) {
    out.push(rule, `${pkg.name} ${pkg.version}`, `License: ${pkg.license}`)
    if (pkg.homepage) out.push(`Source: ${pkg.homepage}`)
    out.push("")
    if (pkg.texts.length)
      out.push(
        pkg.texts
          .map(({ path, text }) =>
            // The package's own licence as it is; bundled ones by their file.
            path.includes("/") ? `${path}:\n\n${text}` : text
          )
          .join("\n\n"),
        ""
      )
    else
      out.push(
        `The package ships no licence file. It is distributed under ${pkg.license}` +
          (/^[\w.+-]+$/.test(pkg.license)
            ? ` (https://spdx.org/licenses/${pkg.license}.html)`
            : "") +
          (pkg.author ? `, copyright ${pkg.author}.` : "."),
        ""
      )
  }
  return out.join("\n")
}

/**
 * The whole notice: the header, each group of packages, then NOTICE (the
 * data, fonts and icons that are not npm packages).
 */
export function renderNotice(sections, notice) {
  return [
    HEADER,
    ...sections.map((section) =>
      renderLicenses(section.title, section.packages)
    ),
    "-".repeat(72),
    notice,
  ].join("\n")
}

export const HEADER = `Dues is free software under the GNU Affero General Public License,
version 3 only (see LICENSE). Its builds include the third-party software
listed below, each under its own licence. Data, fonts and icons that are
not npm packages are listed in NOTICE, repeated at the end of this file.
`
