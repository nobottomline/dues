/** What one statement PDF may take, in its thread and through the inflater. */
export const BUDGET_MB = 192

/**
 * Caps what this thread may inflate through `DecompressionStream`, in
 * bytes: `limit` across every stream, and half of it in any one stream,
 * because the PDF library copies a stream's chunks into one buffer when it
 * ends and so holds twice what the stream inflated. The library inflates
 * content streams, fonts and character maps there, in native code off the
 * JavaScript thread, as fast as the CPU allows. Each chunk is counted
 * before the library sees it; the chunk that would pass a cap is held
 * back instead, and `over` is called once.
 *
 * Held back, not failed: the library catches an error from
 * `DecompressionStream` and inflates the same stream again with its own
 * JavaScript inflater, which nothing here counts. A held-back chunk stops
 * the native inflater (it waits for its reader) and leaves the library
 * waiting too; the caller ends the thread. Once a cap is reached, every
 * later stream is stalled from the start, without an inflater.
 *
 * Only for the statement worker, which reads one file per thread: it
 * replaces the global for the rest of the thread's life.
 */
export function capInflation(limit: number, over: () => void) {
  const Native = globalThis.DecompressionStream
  const perStream = limit / 2
  let inflated = 0
  let tripped = false
  const stall = () => new Promise<void>(() => undefined)
  class CappedDecompressionStream {
    readonly readable
    readonly writable
    constructor(format: ConstructorParameters<typeof Native>[0]) {
      if (tripped) {
        this.readable = new ReadableStream({ pull: stall })
        this.writable = new WritableStream()
        return
      }
      const native = new Native(format)
      let own = 0
      this.writable = native.writable
      this.readable = native.readable.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            own += chunk.byteLength
            inflated += chunk.byteLength
            if (!tripped && own <= perStream && inflated <= limit)
              return controller.enqueue(chunk)
            if (!tripped) {
              tripped = true
              over()
            }
            return stall()
          },
        })
      )
    }
  }
  globalThis.DecompressionStream =
    CappedDecompressionStream as unknown as typeof DecompressionStream
}
