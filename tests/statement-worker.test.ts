import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { deflateSync, inflateSync } from "node:zlib"
import { build } from "esbuild"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { StatementBusyError, StatementError } from "../server/importers"
import { capInflation } from "../server/importers/inflate-cap"
import { pdfReader, StatementReaderFault } from "../server/importers/pdf"

// The statement worker as a release runs it: built from
// server/statement-worker.ts, one thread per file. Synthetic PDFs only.

let dir = ""
let worker: URL

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "dues-statement-worker-"))
  const outfile = join(dir, "statement-worker.mjs")
  await build({
    entryPoints: ["server/statement-worker.ts"],
    outfile,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    banner: {
      js: "import { createRequire as __dues_createRequire } from 'node:module'; const require = __dues_createRequire(import.meta.url);",
    },
    logLevel: "warning",
  })
  worker = pathToFileURL(outfile)
}, 60_000)

afterAll(() => rmSync(dir, { recursive: true, force: true }))

type PdfObject = string | { dict: string; data: Buffer }

/** A PDF of `objects` (the first one the catalog), numbered from 1. */
function assemble(objects: PdfObject[]): Uint8Array {
  const parts = [Buffer.from("%PDF-1.4\n")]
  const offsets: number[] = []
  let length = parts[0].length
  objects.forEach((body, i) => {
    offsets.push(length)
    const part =
      typeof body === "string"
        ? Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`)
        : Buffer.concat([
            Buffer.from(
              `${i + 1} 0 obj\n<< /Length ${body.data.length} ${body.dict} >>\nstream\n`
            ),
            body.data,
            Buffer.from("\nendstream\nendobj\n"),
          ])
    parts.push(part)
    length += part.length
  })
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
        .join(
          ""
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`
    )
  )
  return new Uint8Array(Buffer.concat(parts))
}

/**
 * A one-page PDF whose content streams are `content`, deflated (with
 * `parms` as their decode parameters), in the standard Helvetica or in
 * a font whose program is `fontFile`.
 */
function pdf(
  content: Buffer | Buffer[],
  {
    width = 300,
    parms = "",
    fontFile,
    header,
  }: {
    width?: number
    parms?: string
    fontFile?: PdfObject
    /** The two zlib header bytes, in place of the usual ones. */
    header?: [number, number]
  } = {}
): Uint8Array {
  const streams = (Array.isArray(content) ? content : [content]).map(
    (c): PdfObject => ({
      dict: `/Filter /FlateDecode${parms && ` /DecodeParms ${parms}`}`,
      data: ((data) =>
        header ? Buffer.concat([Buffer.from(header), data.subarray(2)]) : data)(
        deflateSync(c, { level: 9 })
      ),
    })
  )
  const first = fontFile ? 7 : 5
  return assemble([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} 200] /Contents [${streams
      .map((_, i) => `${i + first} 0 R`)
      .join(" ")}] /Resources << /Font << /F1 4 0 R >> >> >>`,
    ...(fontFile
      ? [
          "<< /Type /Font /Subtype /Type1 /BaseFont /Test /FirstChar 32 /LastChar 126 /Widths [] /FontDescriptor 5 0 R >>",
          "<< /Type /FontDescriptor /FontName /Test /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile 6 0 R >>",
          fontFile,
        ]
      : ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]),
    ...streams,
  ])
}

/**
 * A 156-byte baseline JPEG that claims 20 000 × 20 000 gray pixels: one
 * quantization table, one-code Huffman tables (every block empty), a few
 * bytes of scan. Decoding it takes 800 MB.
 */
function hugeJpeg() {
  const segment = (marker: number, body: number[]) => [
    0xff,
    marker,
    (body.length + 2) >> 8,
    (body.length + 2) & 0xff,
    ...body,
  ]
  const side = [20_000 >> 8, 20_000 & 0xff]
  const oneCode = (table: number) => [table, 1, ...Array<number>(16).fill(0)]
  return Buffer.from([
    0xff,
    0xd8,
    ...segment(0xdb, [0, ...Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, ...side, ...side, 1, 1, 0x11, 0]),
    ...segment(0xc4, oneCode(0x00)),
    ...segment(0xc4, oneCode(0x10)),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...Array<number>(16).fill(0),
    0xff,
    0xd9,
  ])
}

const text = (lines: string[]) =>
  Buffer.from(
    `BT /F1 12 Tf 20 150 Td ${lines.map((l) => `(${l}) Tj 0 -20 Td`).join(" ")} ET`
  )

const spaces = (mb: number) => Buffer.alloc(mb * 1024 * 1024, 0x20)

/**
 * 612 KB that inflate to 600 MB of spaces around one word: the library
 * keeps every inflated byte in buffers outside the JavaScript heap.
 */
const inflating = () => pdf(Buffer.concat([text(["x"]), spaces(600)]))

/**
 * The same 600 MB behind a PNG predictor (each 1 000-byte row tagged
 * "none"), which the library decodes in JavaScript rather than through the
 * native inflater: only the memory readings can end it.
 */
const predicted = () => {
  const row = (bytes: Buffer) => Buffer.concat([Buffer.from([0]), bytes])
  const head = row(Buffer.from(text(["x"]).toString().padEnd(1_000, " ")))
  const blank = row(Buffer.alloc(1_000, 0x20))
  return pdf(Buffer.concat([head, ...Array<Buffer>(600 * 1024).fill(blank)]), {
    parms: "<< /Predictor 12 /Columns 1000 >>",
  })
}

/**
 * The 600 MB again, with a zlib header that claims a 64 KB window (CINFO
 * 8, past the format's 7). The native inflater refuses it at the first
 * byte; the library, which does not check the window, inflates it in
 * JavaScript instead.
 */
const wideWindow = (mb = 600) =>
  pdf(Buffer.concat([text(["x"]), spaces(mb)]), { header: [0x88, 0x1c] })

/** A thread that takes its file and never answers, for the guard alone. */
const silent = () => {
  const file = join(dir, "silent.mjs")
  writeFileSync(
    file,
    [
      'import { parentPort } from "node:worker_threads"',
      "parentPort.once('message', () => setInterval(() => undefined, 1_000))",
    ].join("\n")
  )
  return pathToFileURL(file)
}

type Reading = Awaited<
  ReturnType<import("node:worker_threads").Worker["getHeapStatistics"]>
>
/** Memory readings answered by `answer` (the n-th, from 1) instead. */
async function readings<T>(
  answer: (n: number) => Promise<Partial<Reading>>,
  run: () => Promise<T>
) {
  const { Worker } = await import("node:worker_threads")
  const real = Worker.prototype.getHeapStatistics
  let asked = 0
  Worker.prototype.getHeapStatistics = () =>
    answer(++asked).then((r) => ({
      used_heap_size: 0,
      external_memory: 0,
      ...r,
    })) as Promise<Reading>
  try {
    return await run()
  } finally {
    Worker.prototype.getHeapStatistics = real
  }
}

const MB = 1024 * 1024
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("statement text", () => {
  it("cuts a long baseline as it builds it", async () => {
    const { readPdfLines } = await import("../server/importers/pdf-text")
    // 40 000 pieces on one baseline, then a line of its own.
    const content = Buffer.from(
      `BT /F1 12 Tf 20 150 Td ${"(abcd) Tj ".repeat(40_000)} 0 -20 Td (next) Tj ET`
    )
    const lines = await readPdfLines(pdf(content, { width: 2_000_000 }))
    expect(lines[0]).toHaveLength(2_000)
    expect(lines[0].startsWith("abcdabcd")).toBe(true)
    expect(lines[1]).toBe("next")
  })
})

describe("inflation cap", () => {
  const native = globalThis.DecompressionStream
  afterEach(() => {
    globalThis.DecompressionStream = native
  })

  /** Inflates `size` bytes through the global; resolves with what came out. */
  const inflate = async (size: number) => {
    const stream = new DecompressionStream("deflate")
    const writer = stream.writable.getWriter()
    void writer
      .write(deflateSync(Buffer.alloc(size)))
      .then(() => writer.close())
      .catch(() => undefined)
    let out = 0
    for await (const chunk of stream.readable) out += chunk.byteLength
    return out
  }
  const pending = <T>(promise: Promise<T>) =>
    Promise.race([promise, Promise.resolve("pending" as const)])

  it("holds back one stream past half the budget", async () => {
    const tripped = Promise.withResolvers<void>()
    capInflation(1_000, tripped.resolve)
    expect(await inflate(400)).toBe(400)
    // 1 000 in all, within the budget, but 600 in one stream.
    const held = inflate(600)
    await tripped.promise
    expect(await pending(held)).toBe("pending")
  })

  it("starts no inflater once the budget is spent", async () => {
    let made = 0
    globalThis.DecompressionStream = class extends native {
      constructor(format: ConstructorParameters<typeof native>[0]) {
        super(format)
        made++
      }
    }
    const tripped = Promise.withResolvers<void>()
    capInflation(1_000, tripped.resolve)
    const held = inflate(800)
    await tripped.promise
    expect(made).toBe(1)
    const after = inflate(10)
    await delay(50)
    expect(made).toBe(1)
    expect(await pending(held)).toBe("pending")
    expect(await pending(after)).toBe("pending")
  })
})

describe("statement worker", () => {
  it("reads a statement's lines in a thread of its own", async () => {
    const read = pdfReader({ worker })
    expect(
      await read(pdf(text(["05.11.2026 09:15 Test +1,00 2,00", "Second"])))
    ).toEqual(["05.11.2026 09:15 Test +1,00 2,00", "Second"])
  })

  it("ends a file whose inflated streams outgrow the budget", async () => {
    const bytes = inflating()
    expect(bytes.length).toBeLessThan(700_000)
    const read = pdfReader({ worker })
    const started = performance.now()
    const rss = process.memoryUsage().rss
    await expect(read(bytes)).rejects.toThrow(
      new StatementError("The PDF has too much to read")
    )
    // Ended near the 192 MB budget, not after the whole 600 MB.
    expect(process.memoryUsage().rss - rss).toBeLessThan(450 * MB)
    expect(performance.now() - started).toBeLessThan(10_000)
    // The next file reads as usual.
    expect(await read(pdf(text(["after"])))).toEqual(["after"])
  })

  it("stops inflating at the budget without a single memory reading", async () => {
    // Readings that see nothing: the thread itself counts what it inflates,
    // however fast the CPU, in one stream or across several.
    const read = pdfReader({ worker })
    const blind = () => Promise.resolve({})
    const many = pdf(
      ["a", "b", "c", "d"].map((l) => Buffer.concat([text([l]), spaces(60)]))
    )
    for (const bytes of [inflating(), many]) {
      const rss = process.memoryUsage().rss
      await expect(readings(blind, () => read(bytes))).rejects.toThrow(
        new StatementError("The PDF has too much to read")
      )
      expect(process.memoryUsage().rss - rss).toBeLessThan(450 * MB)
    }
    // One stream may have half: the library copies its chunks into one
    // buffer at the end, so it holds twice what the stream inflated.
    const single = pdf(Buffer.concat([text(["x"]), spaces(120)]))
    await expect(readings(blind, () => read(single))).rejects.toThrow(
      new StatementError("The PDF has too much to read")
    )
    // Under the budget, every stream is read.
    const few = pdf(
      ["a", "b"].map((l) => Buffer.concat([text([l]), spaces(1)]))
    )
    expect(await readings(blind, () => read(few))).toEqual(["ab"])
  })

  it("ends a file the library decodes in JavaScript by its memory", async () => {
    const bytes = predicted()
    expect(bytes.length).toBeLessThan(1_500_000)
    const read = pdfReader({ worker })
    const rss = process.memoryUsage().rss
    await expect(read(bytes)).rejects.toThrow(
      new StatementError("The PDF has too much to read")
    )
    expect(process.memoryUsage().rss - rss).toBeLessThan(450 * MB)
  })

  it("ends a file the native inflater refuses by its memory", async () => {
    // Node's inflater (behind DecompressionStream) refuses the header...
    const zlibStream = Buffer.concat([
      Buffer.from([0x88, 0x1c]),
      deflateSync(spaces(1)).subarray(2),
    ])
    expect(() => inflateSync(zlibStream)).toThrow(/window size/)
    // ...so the library reads it in JavaScript, past the cap.
    const read = pdfReader({ worker })
    expect(
      await readings(
        () => Promise.resolve({}),
        () => read(wideWindow(1))
      )
    ).toEqual(["x"])
    const bytes = wideWindow()
    expect(bytes.length).toBeLessThan(700_000)
    const rss = process.memoryUsage().rss
    await expect(read(bytes)).rejects.toThrow(
      new StatementError("The PDF has too much to read")
    )
    expect(process.memoryUsage().rss - rss).toBeLessThan(450 * MB)
  })

  it("ends a file whose font program is a huge image by its memory", async () => {
    // A font or character map may be any stream, an image too: the library
    // decodes it to read the text, and a few bytes claim 800 MB.
    const jpeg = hugeJpeg()
    expect(jpeg.length).toBe(156)
    const read = pdfReader({ worker })
    const rss = process.memoryUsage().rss
    await expect(
      read(
        pdf(text(["x"]), {
          fontFile: { dict: "/Filter /DCTDecode", data: jpeg },
        })
      )
    ).rejects.toThrow(new StatementError("The PDF has too much to read"))
    expect(process.memoryUsage().rss - rss).toBeLessThan(450 * MB)
  })

  it("keeps watching a thread that could not give a reading", async () => {
    // A thread still starting (or busy stopping) answers "not running";
    // that once ended the watch, and a large file then read unchecked.
    const notRunning = Object.assign(new Error("Worker instance not running"), {
      code: "ERR_WORKER_NOT_RUNNING",
    })
    const read = pdfReader({ worker: silent() })
    let asked = 0
    await expect(
      readings(
        (n) => {
          asked = n
          return n === 1
            ? Promise.reject(notRunning)
            : Promise.resolve({ external_memory: 193 * MB })
        },
        () => read(pdf(text(["x"])))
      )
    ).rejects.toThrow(new StatementError("The PDF has too much to read"))
    expect(asked).toBe(2)
  })

  it("says the server is busy rather than keep a request waiting", async () => {
    // The first file holds the reader (its thread never answers) until its
    // memory reading goes over the budget, after the others have their say.
    let over = false
    const read = pdfReader({ worker: silent(), maxWaiting: 1, maxWaitMs: 50 })
    await readings(
      () => Promise.resolve({ used_heap_size: over ? 193 * MB : MB }),
      async () => {
        const bytes = pdf(text(["x"]))
        const first = read(bytes)
        // One may wait; it gives up after 50 ms rather than outlive a proxy.
        const second = read(bytes)
        // The queue is full: refused at once.
        const third = read(bytes)
        await expect(third).rejects.toBeInstanceOf(StatementBusyError)
        await expect(second).rejects.toBeInstanceOf(StatementBusyError)
        over = true
        await expect(first).rejects.toThrow(
          new StatementError("The PDF has too much to read")
        )
      }
    )
  })

  it("reads one file at a time, each thread gone before the next", async () => {
    const read = pdfReader({ worker })
    const { Worker } = await import("node:worker_threads")
    const live = new Set<number>()
    let most = 0
    const start = Worker.prototype.postMessage
    const watch = (w: InstanceType<typeof Worker>) => {
      // A thread's id reads -1 once it has ended.
      const id = w.threadId
      live.add(id)
      most = Math.max(most, live.size)
      w.once("exit", () => live.delete(id))
    }
    Worker.prototype.postMessage = function (
      this: InstanceType<typeof Worker>,
      ...args
    ) {
      watch(this)
      return start.apply(this, args as Parameters<typeof start>)
    }
    try {
      const files = ["one", "two", "three"].map((l) => pdf(text([l])))
      expect(await Promise.all(files.map((f) => read(f)))).toEqual([
        ["one"],
        ["two"],
        ["three"],
      ])
    } finally {
      Worker.prototype.postMessage = start
    }
    expect(most).toBe(1)
  })

  it("never has two memory readings of a thread pending at once", async () => {
    // A thread busy with a large file answers late: 100 ms against a
    // reading every 25 ms. The third reading is over the budget.
    let pending = 0
    let most = 0
    let asked = 0
    const read = pdfReader({ worker: silent() })
    await expect(
      readings(
        async (n) => {
          asked = n
          most = Math.max(most, ++pending)
          await delay(100)
          pending--
          return { used_heap_size: n === 3 ? 193 * MB : MB }
        },
        () => read(pdf(text(["x"])))
      )
    ).rejects.toThrow(new StatementError("The PDF has too much to read"))
    expect(asked).toBe(3)
    expect(most).toBe(1)
  })

  it("caps inflation at the budget when a job names no limit", async () => {
    const { Worker } = await import("node:worker_threads")
    const answer = (bytes: Uint8Array) => {
      const thread = new Worker(worker)
      thread.postMessage({ bytes })
      return new Promise<unknown>((resolve, reject) => {
        thread.once("message", resolve)
        thread.once("error", reject)
      }).finally(() => thread.terminate())
    }
    expect(await answer(pdf(text(["x"])))).toEqual({ lines: ["x"] })
    expect(await answer(inflating())).toEqual({
      error: "The PDF has too much to read",
      statement: true,
    })
  })

  it("calls a worker whose code cannot load a server fault, not a bad file", async () => {
    // A release missing a chunk: the worker fails as it loads, or when the
    // PDF library it imports on demand is not there.
    const atStart = join(dir, "missing-at-start.mjs")
    writeFileSync(atStart, 'import "./no-such-chunk.mjs"\n')
    const onDemand = join(dir, "missing-on-demand.mjs")
    writeFileSync(
      onDemand,
      [
        'import { parentPort } from "node:worker_threads"',
        "parentPort.once('message', async () => {",
        "  try { await import('./no-such-chunk.mjs') } catch (error) {",
        "    parentPort.postMessage({ error: error.message, code: error.code, statement: false })",
        "  }",
        "})",
      ].join("\n")
    )
    for (const file of [atStart, onDemand]) {
      const read = pdfReader({ worker: pathToFileURL(file) })
      const failure = await read(pdf(text(["x"]))).catch((e: unknown) => e)
      expect(failure, file).toBeInstanceOf(StatementReaderFault)
      expect(failure).not.toBeInstanceOf(StatementError)
    }
  })
})
