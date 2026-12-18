/**
 * Caps what this thread may inflate through `DecompressionStream`, in
 * bytes, across every stream: the PDF library inflates content streams,
 * fonts and character maps there, in native code off the JavaScript thread,
 * as fast as the CPU allows. Each chunk is counted before the library sees
 * it; the chunk that would pass `limit` is held back instead, which stops
 * the inflater (it waits for its reader), and `over` is called once. The
 * stream stays stalled: the caller ends the thread.
 *
 * Only for the statement worker, which reads one file per thread: it
 * replaces the global for the rest of the thread's life.
 */
export function capInflation(limit: number, over: () => void) {
  const Native = globalThis.DecompressionStream
  let inflated = 0
  let tripped = false
  class CappedDecompressionStream {
    readonly readable
    readonly writable
    constructor(format: ConstructorParameters<typeof Native>[0]) {
      const native = new Native(format)
      this.writable = native.writable
      this.readable = native.readable.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            inflated += chunk.byteLength
            if (inflated <= limit) return controller.enqueue(chunk)
            if (!tripped) {
              tripped = true
              over()
            }
            return new Promise<void>(() => undefined)
          },
        })
      )
    }
  }
  globalThis.DecompressionStream =
    CappedDecompressionStream as unknown as typeof DecompressionStream
}
