import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Worker } from "node:worker_threads"
import { logger } from "../logger"
import { StatementBusyError, StatementError, TOO_MUCH_TO_READ } from "./errors"
import { BUDGET_MB } from "./inflate-cap"

/**
 * Reading a PDF is the PDF library's work, and a small file can make it
 * inflate and parse far more than it holds: a 612 KB statement with one
 * compressed page took 1.3 GB here. In a release it runs in a worker thread
 * of its own, so such a file fails alone (as "too much to read") instead
 * of stalling or taking down the server:
 *
 * - what the library inflates natively (content streams, fonts, character
 *   maps) is counted chunk by chunk in the thread and stops at `BUDGET_MB`
 *   in total and half of it in one stream (./inflate-cap.ts), whatever the
 *   CPU's speed;
 * - the heap limit bounds what the library keeps as JavaScript objects;
 * - everything else it decodes (in JavaScript, interruptible) lands in the
 *   heap or in buffers outside it, so the thread's heap and buffers
 *   together are read from the moment the thread runs until it is gone,
 *   every `POLL_MS`, and the thread ends past `BUDGET_MB`. These readings
 *   are required, not a spare: much of a PDF never reaches the inflater;
 * - a deadline bounds the time.
 *
 * One file at a time, each in a fresh thread that is gone before the next
 * starts, behind a short queue. A request waits at most `MAX_WAIT_MS` for
 * its turn and then hears that the server is busy (503): with the deadline
 * that keeps it within a proxy's usual minute.
 *
 * Without the bundled worker (tests, `tsx` in development) it reads in
 * this process; the release bundle leaves that path out, so a missing
 * worker file is an error there, never a silent fallback.
 */

export type PdfReaderOptions = {
  /** The worker script (built from server/statement-worker.ts). */
  worker: URL
  memoryMb?: number
  deadlineMs?: number
  maxWaiting?: number
  maxWaitMs?: number
}

const HEAP_MB = 256
const DEADLINE_MS = 45_000
/** Files waiting behind the one being read before the server says busy. */
const MAX_WAITING = 4
const MAX_WAIT_MS = 10_000
const POLL_MS = 25

const tooMuch = () => new StatementError(TOO_MUCH_TO_READ)

/**
 * Codes of code that could not be loaded: a release missing a chunk of
 * the PDF library is the server's fault, never the file's.
 */
const LOAD_FAILURES = new Set([
  "ERR_MODULE_NOT_FOUND",
  "MODULE_NOT_FOUND",
  "ERR_UNSUPPORTED_DIR_IMPORT",
  "ERR_UNKNOWN_FILE_EXTENSION",
  "ERR_INVALID_MODULE_SPECIFIER",
])
const loadFailure = (code: string | undefined) =>
  !!code && LOAD_FAILURES.has(code)

/** The statement reader cannot run: a server fault (500), logged. */
export class StatementReaderFault extends Error {
  constructor(detail?: string) {
    super("The statement reader could not load its code")
    this.cause = detail
  }
}

function readerFault(detail: string | undefined) {
  logger.error(
    { error: detail },
    "the statement worker could not load: PDF statements cannot be read"
  )
  return new StatementReaderFault(detail)
}

type Read = (bytes: Uint8Array, maxPages?: number) => Promise<string[]>

/** A reader of statement PDFs in worker threads, one file at a time. */
export function pdfReader(options: PdfReaderOptions): Read {
  const memory = (options.memoryMb ?? BUDGET_MB) * 1024 * 1024
  const deadlineMs = options.deadlineMs ?? DEADLINE_MS
  const maxWaiting = options.maxWaiting ?? MAX_WAITING
  const maxWaitMs = options.maxWaitMs ?? MAX_WAIT_MS
  let reading = false
  const waiting: (() => void)[] = []

  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else reading = false
  }
  /** Resolves when it is this file's turn; refuses when the wait is too long. */
  const turn = () =>
    new Promise<void>((resolve, reject) => {
      if (!reading) {
        reading = true
        return resolve()
      }
      if (waiting.length >= maxWaiting) return reject(new StatementBusyError())
      const start = () => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        const at = waiting.indexOf(start)
        if (at >= 0) waiting.splice(at, 1)
        reject(new StatementBusyError())
      }, maxWaitMs)
      timer.unref()
      waiting.push(start)
    })

  const inWorker = (bytes: Uint8Array, maxPages?: number) =>
    new Promise<string[]>((resolve, reject) => {
      // The thread keeps the process alive while it reads (the CLI awaits
      // it with nothing else running); the deadline ends it.
      const worker = new Worker(options.worker, {
        resourceLimits: {
          maxOldGenerationSizeMb: HEAP_MB,
          maxYoungGenerationSizeMb: 32,
        },
      })
      let done = false
      let poll: NodeJS.Timeout | undefined
      // Settles only once the thread is gone, so the next file's thread
      // never runs beside it.
      const finish = (settle: () => void) => {
        if (done) return
        done = true
        clearTimeout(deadline)
        clearTimeout(poll)
        worker.terminate().then(settle, settle)
      }
      const deadline = setTimeout(
        () => finish(() => reject(tooMuch())),
        deadlineMs
      )
      deadline.unref()
      // The first reading is asked for as soon as the thread runs (before
      // that there is nothing to read), each next one `POLL_MS` after the
      // last one answered, so a thread too busy to answer at once never has
      // several pending. A reading the thread could not give (it is
      // starting or stopping) is simply asked for again, never the end of
      // the watch.
      const measure = (wait = POLL_MS) => {
        poll = setTimeout(() => {
          worker.getHeapStatistics().then(
            (heap) => {
              if (heap.used_heap_size + heap.external_memory > memory)
                finish(() => reject(tooMuch()))
              else if (!done) measure()
            },
            () => {
              if (!done) measure()
            }
          )
        }, wait)
        poll.unref()
      }
      worker.once("online", () => {
        if (!done) measure(0)
      })
      worker.once(
        "message",
        (m: {
          lines?: string[]
          error?: string
          code?: string
          statement?: boolean
        }) =>
          finish(() =>
            m.lines
              ? resolve(m.lines)
              : reject(
                  m.statement
                    ? new StatementError(m.error)
                    : loadFailure(m.code)
                      ? readerFault(m.error)
                      : new Error(m.error ?? "PDF failed")
                )
          )
      )
      // Every error is heard, not only the first: one left unheard would end
      // the server. `finish` settles once.
      worker.on("error", (error: Error & { code?: string }) =>
        finish(() =>
          reject(
            error.code === "ERR_WORKER_OUT_OF_MEMORY"
              ? tooMuch()
              : loadFailure(error.code)
                ? readerFault(error.message)
                : error
          )
        )
      )
      worker.once("exit", () => finish(() => reject(new Error("PDF failed"))))
      worker.postMessage({ bytes, maxPages, inflateLimit: memory })
    })

  return async (bytes, maxPages) => {
    await turn()
    try {
      return await inWorker(bytes, maxPages)
    } finally {
      release()
    }
  }
}

const WORKER = new URL("./statement-worker.mjs", import.meta.url)

/**
 * Reading in this process, for development (tsx, Vitest), where there is
 * no worker file. Left out of the release bundle with the PDF library.
 */
const inProcess: Read | null = globalThis.__DUES_BUNDLED__
  ? null
  : async (bytes, maxPages) =>
      (await import("./pdf-text")).readPdfLines(bytes, maxPages)

/** A release without its worker file: no statement PDF can be read. */
export class StatementWorkerMissing extends Error {
  constructor() {
    super("The statement worker is missing next to the server")
  }
}

const read: Read | null = existsSync(fileURLToPath(WORKER))
  ? pdfReader({ worker: WORKER })
  : inProcess
if (!read)
  logger.error(
    { worker: fileURLToPath(WORKER) },
    "statement worker missing next to the server: PDF statements cannot be read"
  )

/** The text lines of a statement PDF (see `readPdfLines` in ./pdf-text.ts). */
export function pdfLines(
  bytes: Uint8Array,
  maxPages?: number
): Promise<string[]> {
  return read
    ? read(bytes, maxPages)
    : Promise.reject(new StatementWorkerMissing())
}
