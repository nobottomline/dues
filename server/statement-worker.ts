import { parentPort } from "node:worker_threads"
import { StatementError } from "./importers/errors"
import { readPdfLines } from "./importers/pdf-text"

/**
 * Reads the text of one statement PDF off the server's own thread and heap
 * (see server/importers/pdf.ts); the thread ends after each file.
 */
parentPort?.once(
  "message",
  async (job: { bytes: Uint8Array; maxPages?: number }) => {
    try {
      parentPort!.postMessage({
        lines: await readPdfLines(job.bytes, job.maxPages),
      })
    } catch (error) {
      parentPort!.postMessage({
        error: error instanceof Error ? error.message : String(error),
        // A chunk of the library that could not load is the server's fault.
        code: (error as NodeJS.ErrnoException | undefined)?.code,
        // Words for the file's owner, not a failure of the library.
        statement: error instanceof StatementError,
      })
    }
  }
)
