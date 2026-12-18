import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { logger } from "./logger"

/**
 * Reads a secret from the data directory, creating it with 0600 permissions
 * on first use. Keeps self-hosting zero-config while never committing or
 * logging the value.
 */
export function persistentSecret(
  dataDir: string,
  name: string,
  bytes = 32
): string {
  const path = join(dataDir, name)
  if (existsSync(path)) return readFileSync(path, "utf8").trim()
  const value = randomBytes(bytes).toString("base64url")
  try {
    writeFileSync(path, value + "\n", { mode: 0o600, flag: "wx" })
  } catch (error) {
    // Another process (the CLI) created it first: use theirs.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    return readFileSync(path, "utf8").trim()
  }
  return value
}

/**
 * The first-run setup token: a one-time secret in the data directory that
 * gates the setup page, so a freshly exposed instance cannot be claimed by
 * whoever finds it first. Once an owner exists (setup, or `cli
 * create-owner` before a start) the file is deleted: a spent secret left
 * behind only ends up in backups and copies of the directory.
 */
export function setupToken(dataDir: string, ownerExists: boolean) {
  const file = join(dataDir, "setup-token")
  let token: string | null = null
  const spend = () => {
    token = null
    try {
      rmSync(file, { force: true })
    } catch (error) {
      logger.warn(
        { file, error: String(error) },
        "could not delete the used setup token"
      )
    }
  }
  if (ownerExists) spend()
  else token = persistentSecret(dataDir, "setup-token", 18)
  return { file, get: () => token, spend }
}
