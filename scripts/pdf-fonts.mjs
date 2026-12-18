// Fonts for request PDFs (server/claim-pdf.tsx), fetched once into
// .cache/pdf-fonts and checked by SHA-256. The build copies them into the
// release, so a server never fetches a font itself. All are under the SIL
// Open Font License; each family's licence travels with it.
//
//   node scripts/pdf-fonts.mjs [target directory]
//
// Golos Text is the app's own face (Latin, Cyrillic). Noto Sans fills in
// what Golos lacks (₺, ₹, ₫, Greek…). Noto Sans JP and SC cover Japanese
// and Chinese; the PDF orders them by the document's language.
import { createHash, randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as fontkit from "fontkit"

const GOLOS = "googlefonts/golos-text/4675bc94a323a730ffe6d26748e84d4daccca7a0"
const NOTO =
  "notofonts/notofonts.github.io/1849072fd17c2f59a818adde39331cddbbf77bec"
const CJK = "notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c"

export const PDF_FONTS = [
  [
    `${GOLOS}/fonts/ttf/GolosText-Regular.ttf`,
    "8e4432515b22cba0d50ed8c4778d2ecd92f849679afc320e2750dd18f0522fbd",
  ],
  [
    `${GOLOS}/fonts/ttf/GolosText-Medium.ttf`,
    "7e99682c9af91fca5297dc754b3320705625ad8bccd94735986bbacf7acbe05e",
  ],
  [
    `${GOLOS}/fonts/ttf/GolosText-SemiBold.ttf`,
    "5f97e852a85def72cd4266cc88289cf0e61a141775973321b0a0821f29e13d51",
  ],
  [
    `${GOLOS}/OFL.txt`,
    "ff532f9e8789f09a9fdffc3c0954eedfb0a48be77b2e2eb90f5f82e4f347f50c",
    "GolosText-OFL.txt",
  ],
  [
    `${NOTO}/fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf`,
    "478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823",
  ],
  [
    `${NOTO}/fonts/LICENSE`,
    "f2095b08bed08b23a6fe26112fcd679a2bee3f002eef077eb05d215ed1051bd8",
    "NotoSans-OFL.txt",
  ],
  [
    `${CJK}/Sans/SubsetOTF/JP/NotoSansJP-Regular.otf`,
    "dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073",
  ],
  [
    `${CJK}/Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`,
    "faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9",
  ],
  [
    `${CJK}/Sans/LICENSE`,
    "6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2",
    "NotoSansCJK-OFL.txt",
  ],
].map(([path, sha256, name]) => ({
  url: `https://raw.githubusercontent.com/${path}`,
  sha256,
  name: name ?? path.split("/").at(-1),
}))

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
export const PDF_FONT_CACHE = join(root, ".cache", "pdf-fonts")

const digest = (data) => createHash("sha256").update(data).digest("hex")

/** Makes sure every font is in `dir`, fetching what is missing or wrong. */
export async function ensurePdfFonts(dir = PDF_FONT_CACHE) {
  mkdirSync(dir, { recursive: true })
  let changed = false
  for (const font of PDF_FONTS) {
    const file = join(dir, font.name)
    if (existsSync(file) && digest(readFileSync(file)) === font.sha256) continue
    // A stalled download fails with its name rather than hanging the build.
    const response = await fetch(font.url, {
      signal: AbortSignal.timeout(180_000),
    })
    if (!response.ok)
      throw new Error(`${font.name}: ${response.status} from ${font.url}`)
    const data = Buffer.from(await response.arrayBuffer())
    if (digest(data) !== font.sha256)
      throw new Error(`${font.name}: checksum does not match the pinned one`)
    // A name of its own: test runs may fetch into the same cache at once.
    const part = `${file}.${process.pid}.${randomUUID()}.part`
    writeFileSync(part, data)
    renameSync(part, file)
    changed = true
  }
  if (changed || !coverageOk(dir)) writeCoverage(dir)
  return dir
}

/**
 * Which characters each font draws, as code point ranges, so the server
 * never parses the large CJK faces just to ask (server/claim-pdf.tsx).
 */
function coverageOk(dir) {
  try {
    const known = JSON.parse(readFileSync(join(dir, "coverage.json"), "utf8"))
    // Ranges belong to the exact files they were read from.
    return PDF_FONTS.every(
      (f) => !/\.(ttf|otf)$/.test(f.name) || known.fonts?.[f.name] === f.sha256
    )
  } catch {
    return false
  }
}

function writeCoverage(dir) {
  const out = {}
  for (const font of PDF_FONTS.filter((f) => /\.(ttf|otf)$/.test(f.name))) {
    const points = [
      ...fontkit.openSync(join(dir, font.name)).characterSet,
    ].sort((a, b) => a - b)
    const ranges = []
    for (const p of points) {
      const last = ranges.at(-1)
      if (last && p === last[1] + 1) last[1] = p
      else ranges.push([p, p])
    }
    out[font.name] = ranges
  }
  out.fonts = Object.fromEntries(PDF_FONTS.map((f) => [f.name, f.sha256]))
  const file = join(dir, "coverage.json")
  const part = `${file}.${process.pid}.${randomUUID()}.part`
  writeFileSync(part, JSON.stringify(out))
  renameSync(part, file)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = await ensurePdfFonts(process.argv[2])
  console.log(`PDF fonts ready in ${dir}`)
}
