import { describe, expect, it, vi } from "vitest"

// A release whose statement worker cannot load its code: the file is not
// at fault, so it is no "Unreadable PDF" (422) but a server error.

vi.mock("../server/importers/pdf", async (load) => {
  const real = await load<typeof import("../server/importers/pdf")>()
  return {
    ...real,
    pdfLines: () =>
      Promise.reject(new real.StatementReaderFault("no-such-chunk.mjs")),
  }
})

describe("a statement reader that cannot load", () => {
  it("is the server's fault, not the file's", async () => {
    const { parseStatement, StatementError } =
      await import("../server/importers")
    const { StatementReaderFault } = await import("../server/importers/pdf")
    const failure = await parseStatement(
      new TextEncoder().encode("%PDF-1.4\n%%EOF\n")
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StatementReaderFault)
    expect(failure).not.toBeInstanceOf(StatementError)
  })
})
