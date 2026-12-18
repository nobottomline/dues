import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ensurePdfFonts } from "../scripts/pdf-fonts.mjs"

/**
 * Runs once, before any test file starts.
 *
 * Modules that read server/env.ts (through server/app.ts) make its data
 * directory, ./data unless DUES_DATA_DIR says otherwise. Tests open their
 * own directories; this one only keeps the repository clean.
 *
 * The request-PDF fonts are fetched here once per run. A fresh checkout
 * downloads about 13 MB; done in each file's beforeAll, two files fetched
 * the same fonts at once and a slow network ran past the hook's time limit,
 * failing every PDF test on the first run only.
 */
export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dues-vitest-"))
  process.env.DUES_DATA_DIR = dir
  await ensurePdfFonts()
  return () => rmSync(dir, { recursive: true, force: true })
}
