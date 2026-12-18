// Starts the built app on a throwaway database with a known owner, for the
// end-to-end tests. Never point this at real data.
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const port = process.env.E2E_PORT ?? "8899"
const dataDir = mkdtempSync(join(tmpdir(), "dues-e2e-"))
const cleanup = () => {
  try {
    rmSync(dataDir, { recursive: true, force: true })
  } catch {
    // Best-effort cleanup of the throwaway E2E data directory.
  }
}
process.on("exit", cleanup)
const env = {
  ...process.env,
  DUES_DATA_DIR: dataDir,
  DUES_PORT: port,
  DUES_HOST: "127.0.0.1",
  DUES_BASE_URL: `http://127.0.0.1:${port}`,
  DUES_FX_SYNC: "0",
  // Tests sign people in from loopback addresses of their own, sent as
  // X-Real-IP (trusted from loopback), so they do not share a rate limit.
  DUES_CLIENT_IP_HEADER: "x-real-ip",
  DUES_FETCH_ICONS: "0",
  DUES_CHANNELS: "1",
  DUES_AUTH_SECRET: "e2e-secret-0123456789abcdef0123456789abcdef",
}
const owner = spawnSync(
  process.execPath,
  ["dist/server/cli.mjs", "create-owner", "E2E"],
  { env, input: "e2e-password-123\n", encoding: "utf8" }
)
if (owner.status !== 0) {
  console.error(owner.stderr || owner.stdout)
  process.exit(1)
}
const server = spawn(process.execPath, ["dist/server/index.mjs"], {
  env,
  stdio: "inherit",
})
let stopping = false
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    if (stopping) {
      cleanup()
      process.exit(1)
    }
    stopping = true
    server.kill(signal)
  })
server.on("error", () => {
  cleanup()
  process.exit(1)
})
server.on("exit", (code) => {
  cleanup()
  process.exit(code ?? 0)
})
