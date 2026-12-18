import { constants } from "node:fs"
import { chmod, mkdir, open, type FileHandle } from "node:fs/promises"
import { join } from "node:path"
import type { Readable } from "node:stream"

/**
 * A strict reader for the ustar/PAX archives releases ship as and Docker's
 * archive API returns. Node has no tar, and the system's differs between
 * GNU and BSD in exactly the flags that matter for safety, so the updater
 * reads archives itself and accepts only plain files and directories.
 */
export class TarError extends Error {}

export type TarEntry = {
  path: string
  type: "file" | "directory"
  mode: number
  size: number
}

const BLOCK = 512

function field(header: Buffer, offset: number, length: number): string {
  const raw = header.subarray(offset, offset + length)
  const end = raw.indexOf(0)
  return raw.subarray(0, end < 0 ? length : end).toString("utf8")
}

function octal(header: Buffer, offset: number, length: number): number {
  const raw = header.subarray(offset, offset + length)
  // GNU base-256 for sizes over 8 GB: far beyond anything a release holds.
  if (raw[0] & 0x80) throw new TarError("Archive entry is too large")
  const text = field(header, offset, length).trim()
  if (text === "") return 0
  if (!/^[0-7]+$/.test(text)) throw new TarError("Malformed archive header")
  return parseInt(text, 8)
}

function checksumOk(header: Buffer): boolean {
  let sum = 0
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i]
  return sum === octal(header, 148, 8)
}

/** PAX extended header records: `<length> <key>=<value>\n`. */
function paxRecords(data: Buffer): Record<string, string> {
  const records: Record<string, string> = {}
  let at = 0
  while (at < data.length) {
    const space = data.indexOf(0x20, at)
    if (space < 0) break
    const length = Number(data.subarray(at, space).toString("ascii"))
    if (!Number.isInteger(length) || length <= 0 || at + length > data.length)
      throw new TarError("Malformed archive header")
    const record = data.subarray(space + 1, at + length - 1).toString("utf8")
    const eq = record.indexOf("=")
    if (eq > 0) records[record.slice(0, eq)] = record.slice(eq + 1)
    at += length
  }
  return records
}

/**
 * A relative path inside the destination, or a TarError: no absolute
 * paths, no `..`, no empty or odd components, nothing a filesystem could
 * read differently from how it is checked here.
 */
export function safeEntryPath(raw: string): string {
  let path = raw
  while (path.startsWith("./")) path = path.slice(2)
  path = path.replace(/\/+$/, "")
  if (path === "" || path === ".") return ""
  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    /^[A-Za-z]:/.test(path)
  )
    throw new TarError(`Unsafe path in archive: ${raw}`)
  for (const part of path.split("/"))
    if (part === "" || part === "." || part === "..")
      throw new TarError(`Unsafe path in archive: ${raw}`)
  return path
}

type Limits = { maxBytes: number; maxEntries: number }

/**
 * Reads an uncompressed tar stream and calls `onEntry` for every file and
 * directory, with the file's content as one buffer per chunk through
 * `onData`. Links, devices, FIFOs and anything else end the read with a
 * TarError, as do paths that are not safe.
 */
export async function readTar(
  input: Readable | AsyncIterable<Buffer>,
  handlers: {
    onEntry(entry: TarEntry): Promise<void>
    onData(chunk: Buffer): Promise<void>
    onEnd(): Promise<void>
  },
  limits: Limits = { maxBytes: 2 * 1024 ** 3, maxEntries: 50_000 }
) {
  let buffer: Buffer = Buffer.alloc(0)
  let total = 0
  let entries = 0
  let pax: Record<string, string> = {}
  let longName: string | null = null
  // The entry being read: what is left of its data and of its padding.
  let remaining = 0
  let padding = 0
  let meta: "file" | "pax" | "longname" | "skip" | null = null
  let metaBuffer: Buffer[] = []
  let ended = false

  const finishMeta = async () => {
    if (meta === "file") await handlers.onEnd()
    else if (meta === "pax") {
      const records = paxRecords(Buffer.concat(metaBuffer))
      pax = { ...pax, ...records }
    } else if (meta === "longname")
      longName = field(Buffer.concat(metaBuffer), 0, Infinity)
    meta = null
    metaBuffer = []
  }

  for await (const chunk of input as AsyncIterable<Buffer>) {
    total += chunk.length
    if (total > limits.maxBytes) throw new TarError("Archive is too large")
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    while (!ended) {
      if (remaining > 0) {
        if (buffer.length === 0) break
        const take = buffer.subarray(0, Math.min(remaining, buffer.length))
        buffer = buffer.subarray(take.length)
        remaining -= take.length
        if (meta === "file") await handlers.onData(take)
        else if (meta === "pax" || meta === "longname") metaBuffer.push(take)
        if (remaining > 0) break
      }
      if (padding > 0) {
        const skip = Math.min(padding, buffer.length)
        buffer = buffer.subarray(skip)
        padding -= skip
        if (padding > 0) break
      }
      if (meta) await finishMeta()
      if (buffer.length < BLOCK) break
      const header = buffer.subarray(0, BLOCK)
      buffer = buffer.subarray(BLOCK)
      if (header.every((b) => b === 0)) {
        ended = true
        break
      }
      if (!checksumOk(header)) throw new TarError("Malformed archive header")
      const type = String.fromCharCode(header[156] || 0x30)
      const size = octal(header, 124, 12)
      remaining = size
      padding = (BLOCK - (size % BLOCK)) % BLOCK
      if (type === "x") {
        if (size > 1024 * 1024) throw new TarError("Archive header too large")
        meta = "pax"
      } else if (type === "g") {
        meta = "skip"
      } else if (type === "L") {
        if (size > 64 * 1024) throw new TarError("Archive header too large")
        meta = "longname"
      } else if (type === "0" || type === "5" || type === "7") {
        if (pax.size !== undefined && Number(pax.size) !== size)
          throw new TarError("Archive entry is too large")
        const prefix = field(header, 345, 155)
        const name = field(header, 0, 100)
        const rawPath =
          pax.path ?? longName ?? (prefix ? `${prefix}/${name}` : name)
        pax = {}
        longName = null
        const path = safeEntryPath(rawPath)
        if (++entries > limits.maxEntries)
          throw new TarError("Archive has too many entries")
        const directory = type === "5"
        if (directory && size !== 0)
          throw new TarError("Malformed archive header")
        const entry: TarEntry = {
          path,
          type: directory ? "directory" : "file",
          mode: octal(header, 100, 8) & 0o7777,
          size,
        }
        if (path !== "" || !directory) {
          if (path === "") throw new TarError("Archive file without a name")
          await handlers.onEntry(entry)
        }
        meta = directory || path === "" ? "skip" : "file"
        if (meta === "file" && size === 0) {
          await handlers.onEnd()
          meta = null
        }
      } else {
        const what =
          type === "1"
            ? "hard link"
            : type === "2"
              ? "symbolic link"
              : type === "3" || type === "4"
                ? "device"
                : type === "6"
                  ? "FIFO"
                  : `entry of type ${JSON.stringify(type)}`
        throw new TarError(`Archive contains a ${what}: not allowed`)
      }
    }
    if (ended) break
  }
  if (!ended && (remaining > 0 || padding > 0 || meta))
    throw new TarError("Archive is truncated")
}

/**
 * Unpacks a tar stream into `dest`, which must be a new, empty directory.
 * Files are created exclusively (a repeated name fails) and never through
 * a link, with modes reduced to 0644/0755; owners come from the process.
 */
export async function extractTar(
  input: Readable | AsyncIterable<Buffer>,
  dest: string,
  options: {
    limits?: Limits
    /**
     * The one top-level directory every entry must be in (a release's
     * `dues-<version>`); it is stripped, so its content lands in `dest`.
     */
    root?: string
  } = {}
) {
  const { limits, root } = options
  const current: { file: FileHandle | null } = { file: null }
  const made = new Set<string>()
  const ensureParents = async (path: string) => {
    const parts = path.split("/").slice(0, -1)
    for (let i = 1; i <= parts.length; i++) {
      const dir = join(dest, ...parts.slice(0, i))
      if (made.has(dir)) continue
      await mkdir(dir, { recursive: true, mode: 0o755 })
      await chmod(dir, 0o755)
      made.add(dir)
    }
  }
  try {
    await readTar(
      input,
      {
        async onEntry(raw) {
          let entry = raw
          if (root !== undefined) {
            if (entry.path === root && entry.type === "directory") return
            if (!entry.path.startsWith(`${root}/`))
              throw new TarError(
                `Archive entry outside ${root}/: ${entry.path}`
              )
            entry = { ...entry, path: entry.path.slice(root.length + 1) }
          }
          await ensureParents(entry.path)
          const target = join(dest, entry.path)
          if (entry.type === "directory") {
            await mkdir(target, { recursive: true, mode: 0o755 })
            await chmod(target, 0o755)
            return
          }
          current.file = await open(
            target,
            constants.O_WRONLY |
              constants.O_CREAT |
              constants.O_EXCL |
              constants.O_NOFOLLOW,
            entry.mode & 0o111 ? 0o755 : 0o644
          )
          // Explicitly, whatever the umask: the service user reads these.
          await current.file.chmod(entry.mode & 0o111 ? 0o755 : 0o644)
        },
        async onData(chunk) {
          await current.file!.write(chunk)
        },
        async onEnd() {
          await current.file!.close()
          current.file = null
        },
      },
      limits
    )
  } finally {
    await current.file?.close().catch(() => {})
  }
}

/** The content of one file in a tar stream (Docker's archive API). */
export async function readTarFile(
  input: Readable | AsyncIterable<Buffer>,
  maxBytes = 1024 * 1024
): Promise<Buffer> {
  const parts: Buffer[] = []
  let files = 0
  await readTar(
    input,
    {
      async onEntry(entry) {
        if (entry.type === "file") files++
      },
      async onData(chunk) {
        parts.push(chunk)
      },
      async onEnd() {},
    },
    { maxBytes: maxBytes + 64 * 1024, maxEntries: 4 }
  )
  if (files !== 1) throw new TarError("Expected exactly one file")
  return Buffer.concat(parts)
}
