// Bundles the server, the CLI, the worker threads and the updater as ESM.
// Code they share (the ledger, simple-icons, better-auth) goes into chunks
// beside them once instead of into each entry. Only native packages stay
// external and are copied next to the bundle.
import { build } from "esbuild"
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { ensurePdfFonts, PDF_FONTS } from "./pdf-fonts.mjs"
import { packagesOf, renderNotice } from "./third-party-licenses.mjs"

const pkg = JSON.parse(readFileSync("package.json", "utf8"))
const external = ["better-sqlite3"]

rmSync("dist/server", { recursive: true, force: true })
mkdirSync("dist/server", { recursive: true })

const { metafile } = await build({
  // The workers are files of their own: server/pdf.ts and
  // server/importers/pdf.ts start them as threads.
  entryPoints: [
    "server/index.ts",
    "server/cli.ts",
    "server/pdf-worker.ts",
    "server/statement-worker.ts",
    // The self-updater: runs as root (systemd) or beside the Docker socket.
    "server/updater.ts",
  ],
  outdir: "dist/server",
  outExtension: { ".js": ".mjs" },
  // Chunks stay in dist/server: code resolves its fonts and the worker
  // relative to its own file (import.meta.url).
  splitting: true,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  minify: true,
  // Error and class names stay readable in logs.
  keepNames: true,
  // Maps keep stack traces at real file:line:col with --enable-source-maps
  // (deploy/dues.service); the sources themselves are in the repository.
  sourcemap: true,
  sourcesContent: false,
  // The bundle always ships the PDF worker, so rendering in process (and
  // the PDF libraries it would pull into the server) is left out of it.
  define: { "globalThis.__DUES_BUNDLED__": "true" },
  external,
  legalComments: "linked",
  // What went into the bundle, for THIRD_PARTY_LICENSES below.
  metafile: true,
  plugins: [
    {
      // unicode-properties (under the PDF renderer) reads a data file next
      // to itself on Node; its browser entry carries the same data inline.
      name: "inline-unicode-trie",
      setup(build) {
        build.onResolve({ filter: /^#binary-trie$/ }, (args) => ({
          path: `${args.resolveDir}/binaryTrie.browser.js`,
        }))
      },
    },
  ],
  // Some CommonJS dependencies call require(); provide it in ESM output.
  banner: {
    js: "import { createRequire as __dues_createRequire } from 'node:module'; const require = __dues_createRequire(import.meta.url);",
  },
  logLevel: "warning",
})

// Drizzle's runtime migrator reads only meta/_journal.json and the *.sql files;
// meta/*_snapshot.json are drizzle-kit diff artifacts.
const copyMigrations = (dir) => {
  rmSync(`dist/${dir}`, { recursive: true, force: true })
  cpSync(dir, `dist/${dir}`, {
    recursive: true,
    filter: (src) => !src.endsWith("_snapshot.json"),
  })
}
copyMigrations("drizzle")
// Request PDFs: the fonts with their licences, and the metrics of the
// standard font PDFKit opens before any other (it reads them from files
// beside its own code, which the bundle is now). Fonts are copied by name
// as plain files readable by all: the cache may hold links, or modes a
// strict umask gave them, but the server runs as another user (systemd's,
// Docker's).
const fonts = await ensurePdfFonts(process.env.DUES_PDF_FONTS || undefined)
mkdirSync("dist/server/fonts")
chmodSync("dist/server/fonts", 0o755)
for (const name of [...PDF_FONTS.map((f) => f.name), "coverage.json"]) {
  const to = join("dist/server/fonts", name)
  copyFileSync(join(fonts, name), to)
  chmodSync(to, 0o644)
}
cpSync("node_modules/pdfkit/js/standard-fonts", "dist/server/standard-fonts", {
  recursive: true,
})
// The release carries the licence and the third-party data notices, and
// the licences of every package in the server bundle, the native modules
// beside it and the web app (the list the web build leaves in
// third-party-licenses.json, when there is one), then NOTICE.
for (const file of ["LICENSE", "NOTICE"]) cpSync(file, `dist/${file}`)
const serverPackages = packagesOf([
  ...Object.keys(metafile.inputs),
  ...external.map((name) => `node_modules/${name}/`),
])
const webPackages = "dist/web/third-party-licenses.json"
writeFileSync(
  "dist/THIRD_PARTY_LICENSES",
  renderNotice(
    [
      { title: "Server", packages: serverPackages },
      ...(existsSync(webPackages)
        ? [
            {
              title: "Web app",
              packages: JSON.parse(readFileSync(webPackages, "utf8")),
            },
          ]
        : []),
    ],
    readFileSync("NOTICE", "utf8")
  )
)
// A bare install sets itself up from the unpacked release: the installer
// and the systemd units travel with it (deploy/install.sh).
rmSync("dist/deploy", { recursive: true, force: true })
mkdirSync("dist/deploy")
chmodSync("dist/deploy", 0o755)
for (const name of readdirSync("deploy")) {
  if (!/\.(service|timer|path|sh|example)$/.test(name)) continue
  copyFileSync(join("deploy", name), join("dist/deploy", name))
  chmodSync(join("dist/deploy", name), name.endsWith(".sh") ? 0o755 : 0o644)
}
copyMigrations("drizzle-control")

// better-sqlite3 ships N-API prebuilds for every platform inside the
// package, so the release carries it directly: no compiler or npm install
// is needed on the target host. DUES_PREBUILD_TARGET (`linux-x64`, or a
// comma-separated list) keeps only those, for an image of one platform;
// without it a release runs anywhere.
const targets = (process.env.DUES_PREBUILD_TARGET ?? "")
  .split(",")
  .map((t) => t.trim())
  .filter(Boolean)
for (const name of external) {
  const from = `node_modules/${name}`
  const to = `dist/node_modules/${name}`
  rmSync(to, { recursive: true, force: true })
  for (const part of ["package.json", "LICENSE", "lib"])
    cpSync(`${from}/${part}`, `${to}/${part}`, { recursive: true })
  const available = readdirSync(`${from}/prebuilds`)
  const wanted = targets.length
    ? targets.map((t) => `${t}.node`)
    : available.filter((f) => f.endsWith(".node"))
  for (const file of wanted) {
    if (!existsSync(`${from}/prebuilds/${file}`))
      throw new Error(
        `DUES_PREBUILD_TARGET: no ${name} prebuild ${file} (there are ${available.join(", ")})`
      )
    cpSync(`${from}/prebuilds/${file}`, `${to}/prebuilds/${file}`)
  }
}

writeFileSync(
  "dist/package.json",
  JSON.stringify(
    {
      name: "dues-runtime",
      version: pkg.version,
      private: true,
      type: "module",
      // deploy/install.sh installs this Node.js line.
      engines: pkg.engines,
      bundledDependencies: external,
    },
    null,
    2
  ) + "\n"
)
console.log("server bundle written to dist/server")
