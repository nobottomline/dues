import { createHash, createPublicKey, verify } from "node:crypto"
import { z } from "zod"
import {
  RELEASE_SIGNING_CONTEXT,
  RELEASE_TARGETS,
  parseVersion,
  type Release,
  type SignedRelease,
} from "../../shared/update"

/**
 * Public halves of the keys that sign releases (raw Ed25519, base64). `ci`
 * lives as a secret of the release workflow; `offline` is kept off GitHub
 * and signs only if the first one is lost or leaks. Every install ever
 * shipped trusts exactly these, so a key is added here a release before it
 * signs anything and is never removed while installs may still depend on it.
 */
export const RELEASE_KEYS: Record<string, string> = {
  // ci: the release workflow's secret DUES_RELEASE_KEY.
  d050de2ea1b8512f: "0ekofsXvQH9zH+mVC/52P5OQsKUi0FGkSTna74xm+as=",
  // offline: kept by the maintainer, off GitHub.
  bd02c0dbd582e172: "uedu3YL9OBinowtXpZq8nSiZKfVbOVk88oo3YabPu6k=",
}

/** Key id: the first 8 bytes of SHA-256 of the raw public key, as hex. */
export function keyIdOf(rawPublicKey: Buffer): string {
  return createHash("sha256").update(rawPublicKey).digest("hex").slice(0, 16)
}

// SubjectPublicKeyInfo prefix of an Ed25519 key: lets a raw 32-byte key be
// imported without a dependency.
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex")

function publicKey(raw: string) {
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI, Buffer.from(raw, "base64")]),
    format: "der",
    type: "spki",
  })
}

const version = z.string().refine((v) => parseVersion(v) !== null, {
  message: "not a MAJOR.MINOR.PATCH version",
})
const sha256 = z.string().regex(/^[0-9a-f]{64}$/)
const https = z
  .string()
  .max(2048)
  .refine((v) => v.startsWith("https://"), { message: "not https" })

const releaseSchema = z.object({
  schema: z.literal(1),
  version,
  publishedAt: z.iso.datetime({ offset: true }),
  security: z.boolean(),
  minUpgradeFrom: version.nullable(),
  minNode: z.number().int().min(18).max(99),
  notes: z.string().max(64_000),
  notesUrl: https,
  image: z.object({
    name: z.string().regex(/^[a-z0-9.-]+(?::\d+)?(\/[a-z0-9._-]+)+$/),
    digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  }),
  tarballs: z.partialRecord(
    z.enum(RELEASE_TARGETS),
    z.object({
      url: https,
      sha256,
      size: z
        .number()
        .int()
        .positive()
        .max(1024 * 1024 * 1024),
    })
  ),
})

const envelopeSchema = z.object({
  payload: z.string().max(256_000),
  signatures: z
    .array(
      z.object({
        keyId: z.string().regex(/^[0-9a-f]{16}$/),
        sig: z.string().max(200),
      })
    )
    .min(1)
    .max(4),
})

export class ReleaseError extends Error {}

/**
 * The release a signed envelope describes, once a trusted key's signature
 * over its exact bytes checks out and the content is well formed. Throws
 * ReleaseError otherwise. Nothing in the payload is read before that.
 */
export function verifyRelease(
  envelope: unknown,
  keys: Record<string, string> = RELEASE_KEYS
): Release {
  const parsed = envelopeSchema.safeParse(envelope)
  if (!parsed.success) throw new ReleaseError("Malformed release file")
  const bytes = Buffer.from(parsed.data.payload, "base64")
  const message = Buffer.concat([Buffer.from(RELEASE_SIGNING_CONTEXT), bytes])
  const trusted = parsed.data.signatures.some(({ keyId, sig }) => {
    const raw = Object.hasOwn(keys, keyId) ? keys[keyId] : undefined
    if (!raw) return false
    try {
      return verify(null, message, publicKey(raw), Buffer.from(sig, "base64"))
    } catch {
      return false
    }
  })
  if (!trusted) throw new ReleaseError("Release signature does not verify")
  let json: unknown
  try {
    json = JSON.parse(bytes.toString("utf8"))
  } catch {
    throw new ReleaseError("Release description is not JSON")
  }
  const release = releaseSchema.safeParse(json)
  if (!release.success)
    throw new ReleaseError("Release description is not one this version reads")
  return release.data as Release
}

/** Signs a release description (the release workflow and tests). */
export function signRelease(
  release: Release,
  signers: { keyId: string; sign: (message: Buffer) => Buffer }[]
): SignedRelease {
  const bytes = Buffer.from(JSON.stringify(release), "utf8")
  const message = Buffer.concat([Buffer.from(RELEASE_SIGNING_CONTEXT), bytes])
  return {
    payload: bytes.toString("base64"),
    signatures: signers.map((s) => ({
      keyId: s.keyId,
      sig: s.sign(message).toString("base64"),
    })),
  }
}
