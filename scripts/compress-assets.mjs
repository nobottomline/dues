// Writes Brotli and gzip copies next to the web build's text files, so the
// server sends them compressed without compressing on every request
// (serveStatic `precompressed`, server/index.ts).
//   node scripts/compress-assets.mjs dist/web
import { readdir, readFile, stat, writeFile } from "node:fs/promises"
import { extname, join } from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants, gzip } from "node:zlib"

const root = process.argv[2] ?? "dist/web"
const TEXT = new Set([
  ".js",
  ".mjs",
  ".css",
  ".html",
  ".svg",
  ".json",
  ".webmanifest",
  ".txt",
  ".xml",
  ".wasm",
])
const MIN_BYTES = 1024
const br = promisify(brotliCompress)
const gz = promisify(gzip)

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else if (TEXT.has(extname(entry.name))) yield path
  }
}

let before = 0
let after = 0
const jobs = []
for await (const path of files(root)) {
  if ((await stat(path)).size < MIN_BYTES) continue
  jobs.push(
    (async () => {
      const data = await readFile(path)
      const [brotli, gzipped] = await Promise.all([
        br(data, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 11,
            [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
          },
        }),
        gz(data, { level: 9 }),
      ])
      // A copy that saves nothing is not worth a second file.
      if (brotli.length < data.length) await writeFile(`${path}.br`, brotli)
      if (gzipped.length < data.length) await writeFile(`${path}.gz`, gzipped)
      before += data.length
      after += Math.min(brotli.length, data.length)
    })()
  )
}
await Promise.all(jobs)
console.log(
  `compressed ${jobs.length} files: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB (brotli)`
)
