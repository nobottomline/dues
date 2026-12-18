// Packs a built dist/ into the release tarball a bare (systemd) install
// unpacks: `dues-<version>-<target>.tar.gz` holding `dues-<version>/…`.
//
//   node scripts/release-tarball.mjs --build [--out release]
//     builds the web app once and the server once per target
//     (RELEASE_TARGETS), packs each, and writes SHA256SUMS
//   node scripts/release-tarball.mjs --target linux-x64 [--out release]
//     packs the dist/ already built with DUES_PREBUILD_TARGET=linux-x64
//
// The archive is written here rather than by tar(1), whose flags differ
// between GNU and BSD: entries sorted by path, owner 0:0, modes 0755/0644,
// every mtime SOURCE_DATE_EPOCH (else the commit time), plain files and
// directories only. The same dist/ and epoch give the same bytes.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { gzipSync } from "node:zlib"
import { RELEASE_TARGETS } from "../shared/update.ts"

const BLOCK = 512
// What tar(1) pads an archive to; some readers expect whole records.
const RECORD = 20 * BLOCK

function octal(value, width) {
  const text = value.toString(8)
  if (text.length > width - 1) throw new Error(`tar: ${value} does not fit`)
  return text.padStart(width - 1, "0") + "\0"
}

function header(fields) {
  const block = Buffer.alloc(BLOCK)
  const put = (offset, width, value) => {
    const bytes = Buffer.from(value, "utf8")
    if (bytes.length > width) throw new Error(`tar: "${value}" is too long`)
    bytes.copy(block, offset)
  }
  put(0, 100, fields.name)
  put(100, 8, octal(fields.mode, 8))
  put(108, 8, octal(0, 8))
  put(116, 8, octal(0, 8))
  put(124, 12, octal(fields.size, 12))
  put(136, 12, octal(fields.mtime, 12))
  block.fill(0x20, 148, 156)
  put(156, 1, fields.type)
  put(257, 6, "ustar\0")
  put(263, 2, "00")
  put(345, 155, fields.prefix ?? "")
  let sum = 0
  for (const byte of block) sum += byte
  put(148, 8, sum.toString(8).padStart(6, "0") + "\0 ")
  return block
}

function padded(data) {
  const rest = data.length % BLOCK
  return rest ? Buffer.concat([data, Buffer.alloc(BLOCK - rest)]) : data
}

/** ustar keeps a path as prefix (155 bytes) + "/" + name (100 bytes). */
function splitPath(path) {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: "" }
  for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
    const prefix = path.slice(0, i)
    const name = path.slice(i + 1)
    // A directory's trailing slash cannot be the split: the name would be
    // empty.
    if (
      name &&
      name !== "/" &&
      Buffer.byteLength(prefix) <= 155 &&
      Buffer.byteLength(name) <= 100
    )
      return { name, prefix }
  }
  return null
}

/** A pax record: "<length> path=<value>\n", the length counting itself. */
function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`
  let length = Buffer.byteLength(body)
  while (String(length).length + Buffer.byteLength(body) !== length)
    length = String(length).length + Buffer.byteLength(body)
  return Buffer.from(`${length}${body}`, "utf8")
}

function entry(path, type, mode, mtime, data = Buffer.alloc(0)) {
  const parts = []
  let split = splitPath(path)
  if (!split) {
    // Longer than ustar holds: a pax header carries the full path.
    const record = paxRecord("path", path)
    parts.push(
      header({
        name: "PaxHeader",
        mode: 0o644,
        size: record.length,
        mtime,
        type: "x",
      }),
      padded(record)
    )
    // Readers that know pax take the path from it; this is for the rest.
    split = { name: `pax-path-${sha256(path).slice(0, 16)}`, prefix: "" }
  }
  parts.push(header({ ...split, mode, size: data.length, mtime, type }))
  if (data.length) parts.push(padded(data))
  return parts
}

/** Paths under `dir`, parents first, siblings in byte order. */
function walk(dir, at = "") {
  const out = []
  const names = readdirSync(join(dir, at)).sort((a, b) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b))
  )
  for (const name of names) {
    const rel = at ? `${at}/${name}` : name
    const stat = lstatSync(join(dir, rel))
    if (stat.isSymbolicLink())
      throw new Error(`${join(dir, rel)} is a link; a release holds none`)
    if (stat.isDirectory()) out.push({ rel, dir: true }, ...walk(dir, rel))
    else if (stat.isFile())
      out.push({ rel, dir: false, exec: (stat.mode & 0o111) !== 0 })
    else throw new Error(`${join(dir, rel)} is not a file or a directory`)
  }
  return out
}

/**
 * The gzipped tar of everything in `dir`, under `root/`. Returns the bytes
 * so a caller can hash them before they land anywhere.
 */
export function packTarball(dir, root, mtime) {
  if (!/^[\w.-]+$/.test(root)) throw new Error(`Bad top directory "${root}"`)
  const parts = [...entry(`${root}/`, "5", 0o755, mtime)]
  for (const item of walk(dir)) {
    const path = `${root}/${item.rel}`
    if (item.dir) parts.push(...entry(`${path}/`, "5", 0o755, mtime))
    else
      parts.push(
        ...entry(
          path,
          "0",
          item.exec ? 0o755 : 0o644,
          mtime,
          readFileSync(join(dir, item.rel))
        )
      )
  }
  parts.push(Buffer.alloc(2 * BLOCK))
  let tar = Buffer.concat(parts)
  const rest = tar.length % RECORD
  if (rest) tar = Buffer.concat([tar, Buffer.alloc(RECORD - rest)])
  const gz = gzipSync(tar, { level: 9 })
  // The gzip header names the OS that wrote it; say Unix on every platform.
  gz[9] = 3
  return gz
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

/** `sha256sum` format, one line per tarball in `dir`, sorted by name. */
export function writeSums(dir) {
  const names = readdirSync(dir)
    .filter((n) => n.endsWith(".tar.gz"))
    .sort()
  const lines = names.map(
    (n) => `${sha256(readFileSync(join(dir, n)))}  ${n}\n`
  )
  writeFileSync(join(dir, "SHA256SUMS"), lines.join(""))
  return names
}

function sourceEpoch() {
  const raw =
    process.env.SOURCE_DATE_EPOCH ||
    execFileSync("git", ["log", "-1", "--format=%ct"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim()
  if (!/^\d+$/.test(raw)) throw new Error(`Bad SOURCE_DATE_EPOCH "${raw}"`)
  return Number(raw)
}

/** The dist/ was built for this target and only this one. */
function checkTarget(dist, target) {
  const dir = join(dist, "node_modules/better-sqlite3/prebuilds")
  const found = existsSync(dir) ? readdirSync(dir).sort() : []
  if (found.length !== 1 || found[0] !== `${target}.node`)
    throw new Error(
      `${dist} holds SQLite builds for [${found.join(", ")}], not just ${target}: ` +
        `build it with DUES_PREBUILD_TARGET=${target}`
    )
  for (const file of ["package.json", "server/index.mjs", "web/index.html"])
    if (!existsSync(join(dist, file)))
      throw new Error(`${dist} has no ${file}: build it first`)
}

function npm(script, env = {}) {
  execFileSync("npm", ["run", script], {
    stdio: "inherit",
    env: { ...process.env, ...env },
  })
}

function main() {
  const { values } = parseArgs({
    options: {
      build: { type: "boolean", default: false },
      target: { type: "string", multiple: true },
      out: { type: "string", default: "release" },
      dist: { type: "string", default: "dist" },
    },
  })
  const version = JSON.parse(readFileSync("package.json", "utf8")).version
  const targets = values.target ?? (values.build ? [...RELEASE_TARGETS] : [])
  if (!targets.length) throw new Error("Pass --build or --target <target>")
  for (const t of targets)
    if (!RELEASE_TARGETS.includes(t))
      throw new Error(`Unknown target ${t} (${RELEASE_TARGETS.join(", ")})`)
  if (values.build && values.dist !== "dist")
    throw new Error("--build writes dist/; it takes no --dist")
  if (!values.build && targets.length > 1)
    throw new Error("A built dist/ holds one target; pass --build for more")

  const mtime = sourceEpoch()
  const out = resolve(values.out)
  mkdirSync(out, { recursive: true })
  if (values.build) {
    rmSync("dist", { recursive: true, force: true })
    npm("build:web")
  }
  for (const target of targets) {
    if (values.build) {
      npm("build:server", { DUES_PREBUILD_TARGET: target })
      // The bare install runs Node with --enable-source-maps, so the server's
      // maps stay (deploy/dues.service); the image drops them.
    }
    checkTarget(values.dist, target)
    const built = JSON.parse(
      readFileSync(join(values.dist, "package.json"), "utf8")
    ).version
    if (built !== version)
      throw new Error(`${values.dist} is version ${built}, not ${version}`)
    const name = `dues-${version}-${target}.tar.gz`
    const bytes = packTarball(values.dist, `dues-${version}`, mtime)
    writeFileSync(join(out, name), bytes)
    console.log(`${name}  ${bytes.length} bytes  ${sha256(bytes)}`)
  }
  writeSums(out)
  console.log(`SHA256SUMS written to ${out}`)
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`release-tarball: ${error.message}`)
    process.exit(1)
  }
}
