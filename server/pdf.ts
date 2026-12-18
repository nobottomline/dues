import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Worker } from "node:worker_threads"
import type { ClaimDocument } from "../shared/claim-document"
import type { IsoDate } from "../shared/dates"
import type { Locale } from "../shared/locales"
import { Mutex } from "./http"
import { logger } from "./logger"

/**
 * Request PDFs for the server. The renderer takes tens of megabytes even
 * for a short document and keeps them, so it runs in a worker thread with
 * a heap limit that ends after a few idle minutes; a document too large
 * for the limit fails alone (503) instead of taking the server down. One
 * render at a time, a short queue, the same document asked for twice waits
 * for the first, and recent PDFs are kept by content.
 *
 * Without the bundled worker (tests, `tsx` in development) it renders in
 * this process.
 */

export class PdfBusyError extends Error {
  constructor(message = "The server is busy making PDFs: try again shortly") {
    super(message)
  }
}

const WORKER = new URL("./pdf-worker.mjs", import.meta.url)
/** Enough for a request of several hundred lines (measured ~300 MB RSS). */
const HEAP_MB = 160
const IDLE_MS = 2 * 60_000
const DEADLINE_MS = 60_000
/** Renders waiting behind the running one before 503. */
const MAX_WAITING = 4
const CACHE_BYTES = 8 * 1024 * 1024

const renders = new Mutex()
const cache = new Map<string, Buffer>()
const inFlight = new Map<string, Promise<Buffer>>()
let waiting = 0

type Job = { resolve: (pdf: Buffer) => void; reject: (error: Error) => void }
type Thread = { worker: Worker; jobs: Map<number, Job> }

let current: Thread | null = null
let idle: NodeJS.Timeout | null = null
let ids = 0

/** The live worker, started on demand. Each keeps its own jobs, so a thread
 * that ends late (after an idle stop) fails only what it was given. */
function thread(): Thread {
  if (current) return current
  const worker = new Worker(WORKER, {
    resourceLimits: {
      maxOldGenerationSizeMb: HEAP_MB,
      maxYoungGenerationSizeMb: 32,
    },
  })
  const made: Thread = { worker, jobs: new Map() }
  const fail = (error: Error) => {
    if (current === made) current = null
    for (const job of made.jobs.values()) job.reject(error)
    made.jobs.clear()
  }
  worker.on(
    "message",
    (m: { id: number; pdf?: Uint8Array; error?: string }) => {
      const job = made.jobs.get(m.id)
      if (!job) return
      made.jobs.delete(m.id)
      if (m.pdf)
        job.resolve(
          Buffer.from(m.pdf.buffer, m.pdf.byteOffset, m.pdf.byteLength)
        )
      else job.reject(new Error(m.error ?? "PDF failed"))
    }
  )
  worker.on("error", (error: Error & { code?: string }) => {
    logger.warn({ error: String(error) }, "pdf worker failed")
    fail(
      error.code === "ERR_WORKER_OUT_OF_MEMORY"
        ? new PdfBusyError("This request is too long for a PDF here")
        : error
    )
  })
  worker.on("exit", () => fail(new PdfBusyError()))
  worker.unref()
  current = made
  return made
}

async function inWorker(
  doc: ClaimDocument,
  locale: Locale,
  asOf: IsoDate
): Promise<Buffer> {
  if (idle) clearTimeout(idle)
  const { worker, jobs } = thread()
  const id = ++ids
  const result = new Promise<Buffer>((resolve, reject) =>
    jobs.set(id, { resolve, reject })
  )
  // A render that hangs ends its thread; the next one starts fresh.
  const deadline = setTimeout(() => {
    logger.warn(
      { locale, lines: doc.lines.length, payments: doc.payments.length },
      "pdf render timed out"
    )
    void worker.terminate()
  }, DEADLINE_MS)
  try {
    worker.postMessage({ id, doc, locale, asOf })
    return await result
  } finally {
    clearTimeout(deadline)
    jobs.delete(id)
    idle = setTimeout(() => {
      const ending = current
      current = null
      void ending?.worker.terminate()
    }, IDLE_MS)
    idle.unref()
  }
}

declare global {
  /** True in the release bundle (scripts/build-server.mjs defines it). */
  var __DUES_BUNDLED__: true | undefined
}

/**
 * Rendering on the server's own thread, for development (tsx, Vitest),
 * where there is no worker file. The release bundle always ships the
 * worker, and leaves this out so the PDF libraries are not in it twice.
 */
const inProcess = globalThis.__DUES_BUNDLED__
  ? null
  : async (doc: ClaimDocument, locale: Locale, asOf: IsoDate) => {
      const { renderPdf } = await import("./claim-pdf")
      return renderPdf(doc, locale, asOf)
    }

const bundled = existsSync(fileURLToPath(WORKER))
if (!bundled && (process.env.NODE_ENV === "production" || !inProcess))
  logger.warn(
    { worker: fileURLToPath(WORKER) },
    inProcess
      ? "pdf worker missing next to the server: rendering in process"
      : "pdf worker missing next to the server: request PDFs cannot be made"
  )

export async function renderClaimPdf(
  doc: ClaimDocument,
  locale: Locale,
  asOf: IsoDate
): Promise<Buffer> {
  const key = createHash("sha256")
    .update(JSON.stringify([doc, locale, asOf]))
    .digest("base64url")
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const running = inFlight.get(key)
  if (running) return running
  if (waiting >= MAX_WAITING) throw new PdfBusyError()
  const job = (async () => {
    waiting++
    const release = await renders.acquire()
    waiting--
    try {
      if (!bundled && !inProcess)
        throw new Error("The PDF worker is missing next to the server")
      const pdf = bundled
        ? await inWorker(doc, locale, asOf)
        : await inProcess!(doc, locale, asOf)
      cache.set(key, pdf)
      let bytes = 0
      for (const b of cache.values()) bytes += b.length
      for (const [k, b] of cache) {
        if (bytes <= CACHE_BYTES) break
        cache.delete(k)
        bytes -= b.length
      }
      return pdf
    } finally {
      release()
    }
  })()
  inFlight.set(key, job)
  try {
    return await job
  } finally {
    inFlight.delete(key)
  }
}
