import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { persistentSecret } from "./secrets"

/**
 * Small values sealed with AES-256-GCM under a key that lives in its own
 * file next to the database. A copy of `dues.db` alone (a debug dump, a
 * `VACUUM INTO`, a backup moved somewhere without the key) carries no live
 * credentials. It is no defence against someone holding the whole data
 * directory: that is the same boundary as `auth-secret`.
 *
 * The additional data binds a value to its row, so a sealed value copied
 * into another row does not open there.
 */
export class SecretBox {
  private readonly key: Buffer

  constructor(key: Buffer) {
    if (key.length !== 32) throw new Error("The secret key must be 32 bytes")
    this.key = key
  }

  seal(plain: string, aad: string): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv("aes-256-gcm", this.key, iv)
    cipher.setAAD(Buffer.from(aad))
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
    return [
      "v1",
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      body.toString("base64url"),
    ].join(".")
  }

  /** The plain value, or null when the key or the row does not match. */
  open(sealed: string, aad: string): string | null {
    const parts = sealed.split(".")
    if (parts.length !== 4) return null
    const [version, ivText, tagText, body] = parts
    if (version !== "v1") return null
    const iv = Buffer.from(ivText, "base64url")
    const tag = Buffer.from(tagText, "base64url")
    // GCM accepts shorter tags, which are easier to forge: only ours open.
    if (iv.length !== 12 || tag.length !== 16) return null
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, iv, {
        authTagLength: 16,
      })
      decipher.setAAD(Buffer.from(aad))
      decipher.setAuthTag(tag)
      return Buffer.concat([
        decipher.update(Buffer.from(body, "base64url")),
        decipher.final(),
      ]).toString("utf8")
    } catch {
      return null
    }
  }
}

/** The key file's name in the data directory (the backup copies it). */
export const CHANNEL_KEY_FILE = "channels.key"

/**
 * The channel key: from DUES_CHANNELS_KEY (base64 of 32 bytes) when set,
 * otherwise from the data directory, created (0600) on first use.
 */
export function loadSecretBox(dataDir: string, fromEnv?: string): SecretBox {
  if (fromEnv) {
    const key = Buffer.from(fromEnv, "base64")
    if (key.length !== 32)
      throw new Error("DUES_CHANNELS_KEY must be 32 bytes, base64 encoded")
    return new SecretBox(key)
  }
  const key = Buffer.from(
    persistentSecret(dataDir, CHANNEL_KEY_FILE, 32),
    "base64url"
  )
  return new SecretBox(key)
}
