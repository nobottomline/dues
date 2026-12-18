import { parentPort } from "node:worker_threads"
import type { ClaimDocument } from "../shared/claim-document"
import type { IsoDate } from "../shared/dates"
import type { Locale } from "../shared/locales"
import { renderPdf } from "./claim-pdf"

/**
 * Renders request PDFs off the server's own heap (see server/pdf.ts): the
 * renderer's memory goes when this thread ends, and a document too large
 * for its limit ends only this thread.
 */
parentPort?.on(
  "message",
  async (job: {
    id: number
    doc: ClaimDocument
    locale: Locale
    asOf: IsoDate
  }) => {
    try {
      const pdf = await renderPdf(job.doc, job.locale, job.asOf)
      const bytes = new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength)
      parentPort!.postMessage({ id: job.id, pdf: bytes })
    } catch (error) {
      parentPort!.postMessage({ id: job.id, error: String(error) })
    }
  }
)
