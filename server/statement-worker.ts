import { parentPort } from "node:worker_threads"
import { StatementError, TOO_MUCH_TO_READ } from "./importers/errors"
import { BUDGET_MB, capInflation } from "./importers/inflate-cap"
import { readPdfLines } from "./importers/pdf-text"

/**
 * Reads the text of one statement PDF off the server's own thread and heap
 * (see server/importers/pdf.ts); the thread ends after each file.
 */
parentPort?.once(
  "message",
  async (job: {
    bytes: Uint8Array
    maxPages?: number
    /** The most the file may inflate, in bytes (the budget by default). */
    inflateLimit?: number
  }) => {
    // The first answer is the one the server takes; it ends the thread on it.
    let answered = false
    const answer = (message: object) => {
      if (answered) return
      answered = true
      parentPort!.postMessage(message)
    }
    const limit = job.inflateLimit
    capInflation(
      typeof limit === "number" && limit > 0 ? limit : BUDGET_MB * 1024 * 1024,
      () => answer({ error: TOO_MUCH_TO_READ, statement: true })
    )
    try {
      answer({ lines: await readPdfLines(job.bytes, job.maxPages) })
    } catch (error) {
      answer({
        error: error instanceof Error ? error.message : String(error),
        // A chunk of the library that could not load is the server's fault.
        code: (error as NodeJS.ErrnoException | undefined)?.code,
        // Words for the file's owner, not a failure of the library.
        statement: error instanceof StatementError,
      })
    }
  }
)
