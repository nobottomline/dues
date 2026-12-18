import { generateKeyPairSync, randomUUID, sign } from "node:crypto"
import { gzipSync } from "node:zlib"
import { keyIdOf, signRelease } from "../server/update/release"
import {
  UPDATE_PROTOCOL,
  type Release,
  type UpdateRequest,
} from "../shared/update"

/** A signing key the tests trust instead of the real ones. */
export function testKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32)
  const keyId = keyIdOf(raw)
  return {
    keys: { [keyId]: raw.toString("base64") },
    signer: { keyId, sign: (m: Buffer) => sign(null, m, privateKey) },
  }
}

export function release(overrides: Partial<Release> = {}): Release {
  const version = overrides.version ?? "1.5.0"
  return {
    schema: 1,
    version,
    publishedAt: "2026-12-18T10:00:00Z",
    security: false,
    minUpgradeFrom: null,
    minNode: 24,
    notes: "- Faster imports",
    notesUrl: `https://example.com/dues/releases/v${version}`,
    image: { name: "ghcr.io/example/dues", digest: `sha256:${"d".repeat(64)}` },
    tarballs: {
      "linux-x64": {
        url: `https://downloads.example.com/dues-${version}-linux-x64.tar.gz`,
        sha256: "0".repeat(64),
        size: 1,
      },
    },
    ...overrides,
  }
}

export function requestBytes(
  key: ReturnType<typeof testKey>,
  rel: Release,
  overrides: Partial<UpdateRequest> = {},
  now = Date.now()
): Buffer {
  const request: UpdateRequest = {
    protocol: UPDATE_PROTOCOL,
    id: randomUUID(),
    from: "1.4.0",
    to: rel.version,
    requestedAt: new Date(now).toISOString(),
    requestedBy: "acct_test",
    release: signRelease(rel, [key.signer]),
    ...overrides,
  }
  return Buffer.from(JSON.stringify(request))
}

export type TarInput = {
  path: string
  type?: "file" | "dir" | "symlink" | "hardlink" | "fifo" | "char"
  content?: string | Buffer
  mode?: number
  link?: string
}

function header(
  name: string,
  type: string,
  size: number,
  mode: number,
  link = ""
) {
  const h = Buffer.alloc(512)
  h.write(name, 0, 100, "utf8")
  h.write(mode.toString(8).padStart(7, "0") + "\0", 100, "ascii")
  h.write("0000000\0", 108, "ascii")
  h.write("0000000\0", 116, "ascii")
  h.write(size.toString(8).padStart(11, "0") + "\0", 124, "ascii")
  h.write("00000000000\0", 136, "ascii")
  h.write("        ", 148, "ascii")
  h.write(type, 156, "ascii")
  h.write(link, 157, 100, "utf8")
  h.write("ustar\0", 257, "ascii")
  h.write("00", 263, "ascii")
  let sum = 0
  for (const b of h) sum += b
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii")
  return h
}

function pad(data: Buffer) {
  const rest = data.length % 512
  return rest ? Buffer.concat([data, Buffer.alloc(512 - rest)]) : data
}

/** A tar archive as releases and Docker produce, long names through PAX. */
export function tar(entries: TarInput[]): Buffer {
  const parts: Buffer[] = []
  for (const e of entries) {
    const type = {
      file: "0",
      dir: "5",
      symlink: "2",
      hardlink: "1",
      fifo: "6",
      char: "3",
    }[e.type ?? "file"]
    const content = Buffer.from(e.content ?? "")
    let name = e.path
    if (Buffer.byteLength(name) > 99) {
      const record = ` path=${name}\n`
      let length = record.length + 2
      length = record.length + String(length).length
      const pax = Buffer.from(`${length}${record}`)
      parts.push(header("PaxHeader", "x", pax.length, 0o644), pad(pax))
      name = name.slice(-90)
    }
    const size = type === "0" ? content.length : 0
    parts.push(
      header(name, type, size, e.mode ?? (type === "5" ? 0o755 : 0o644), e.link)
    )
    if (size) parts.push(pad(content))
  }
  parts.push(Buffer.alloc(1024))
  return Buffer.concat(parts)
}

export function tarGz(entries: TarInput[]): Buffer {
  return gzipSync(tar(entries))
}

/**
 * The files of a release, enough for the updater's checks, under the one
 * top-level directory release tarballs have (`dues-<version>/`).
 */
export function releaseFiles(
  version: string,
  root: string | null = `dues-${version}`
): TarInput[] {
  const at = (path: string) => (root ? `${root}/${path}` : path)
  return [
    ...(root ? [{ path: `${root}/`, type: "dir" as const }] : []),
    { path: at("package.json"), content: JSON.stringify({ version }) },
    { path: at("server/"), type: "dir" },
    { path: at("server/index.mjs"), content: "// server" },
    { path: at("server/cli.mjs"), content: "// cli", mode: 0o755 },
    { path: at("server/updater.mjs"), content: "// updater" },
    {
      path: at("web/build.json"),
      content: JSON.stringify({ build: `b-${version}` }),
    },
  ]
}

export const quiet = () => {}
