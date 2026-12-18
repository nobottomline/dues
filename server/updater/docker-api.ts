import { request as httpRequest, type IncomingMessage } from "node:http"
import { Unavailable } from "./errors"

/**
 * The Docker Engine API over its unix socket, with node:http and nothing
 * else. Every call names the API version negotiated once with the daemon.
 */
export class DockerError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

/** The newest API this code was written against; older daemons get theirs. */
const MAX_API = [1, 47] as const
/** Docker 20.10: what Debian and older Ubuntu releases still package. */
const MIN_API = [1, 41] as const

function apiVersion(text: unknown): [number, number] | null {
  const m = typeof text === "string" ? /^(\d+)\.(\d+)$/.exec(text) : null
  return m ? [Number(m[1]), Number(m[2])] : null
}

function older(a: readonly [number, number], b: readonly [number, number]) {
  return a[0] - b[0] || a[1] - b[1]
}

type Query = Record<string, string | number | boolean | undefined>

export class DockerApi {
  private prefix: string | null = null

  constructor(readonly socketPath: string) {}

  /** Picks the API version both sides speak. */
  async negotiate(): Promise<string> {
    if (this.prefix) return this.prefix.slice(2)
    const response = await this.raw("GET", "/version", {}, undefined, 10_000)
    const body = await readBody(response, 64 * 1024)
    if ((response.statusCode ?? 500) >= 400)
      throw new DockerError(response.statusCode ?? 500, "Docker did not answer")
    const info = JSON.parse(body.toString("utf8")) as { ApiVersion?: string }
    const server = apiVersion(info.ApiVersion)
    if (!server) throw new Error("Docker did not report its API version")
    if (older(server, MIN_API) < 0)
      throw new Error(
        `Docker API ${info.ApiVersion} is too old; Docker 20.10 or newer is needed`
      )
    const use = older(server, MAX_API) < 0 ? server : MAX_API
    this.prefix = `/v${use[0]}.${use[1]}`
    return `${use[0]}.${use[1]}`
  }

  private raw(
    method: string,
    path: string,
    query: Query,
    body: unknown,
    timeoutMs: number
  ): Promise<IncomingMessage> {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) search.set(key, String(value))
    const qs = search.size ? `?${search}` : ""
    const payload = body === undefined ? undefined : JSON.stringify(body)
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          socketPath: this.socketPath,
          method,
          path: `${this.prefix ?? ""}${path}${qs}`,
          headers: {
            Host: "docker",
            ...(payload
              ? {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                }
              : {}),
          },
          timeout: timeoutMs,
        },
        resolve
      )
      req.on("timeout", () =>
        req.destroy(
          new Unavailable(`Docker did not answer ${method} ${path} in time`)
        )
      )
      req.on("error", (error: NodeJS.ErrnoException) =>
        reject(
          error instanceof Unavailable
            ? error
            : new Unavailable(`Docker is not reachable: ${error.message}`, {
                cause: error,
              })
        )
      )
      req.end(payload)
    })
  }

  /** A call whose answer is JSON (or nothing); errors become DockerError. */
  async call<T = unknown>(
    method: string,
    path: string,
    options: { query?: Query; body?: unknown; timeoutMs?: number } = {}
  ): Promise<T> {
    await this.negotiate()
    const response = await this.raw(
      method,
      path,
      options.query ?? {},
      options.body,
      options.timeoutMs ?? 60_000
    )
    const body = await readBody(response, 16 * 1024 * 1024)
    const status = response.statusCode ?? 500
    const text = body.toString("utf8")
    if (status >= 400) {
      let message = text.trim()
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? message
      } catch {
        // Not JSON: keep the text.
      }
      throw new DockerError(status, message || `Docker answered ${status}`)
    }
    if (!text.trim()) return undefined as T
    return JSON.parse(text) as T
  }

  /** A call whose answer is a stream (pulls, logs, archives). */
  async stream(
    method: string,
    path: string,
    options: { query?: Query; timeoutMs?: number } = {}
  ): Promise<IncomingMessage> {
    await this.negotiate()
    const response = await this.raw(
      method,
      path,
      options.query ?? {},
      undefined,
      options.timeoutMs ?? 60_000
    )
    const status = response.statusCode ?? 500
    if (status >= 400) {
      const text = (await readBody(response, 64 * 1024)).toString("utf8")
      let message = text.trim()
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? message
      } catch {
        // Not JSON: keep the text.
      }
      throw new DockerError(status, message || `Docker answered ${status}`)
    }
    return response
  }
}

async function readBody(response: IncomingMessage, max: number) {
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > max) {
      response.destroy()
      throw new Error("Docker's answer is too large")
    }
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

/**
 * Reads Docker's multiplexed log stream as it comes, calling `onLine` for
 * every complete line of either output, and returns the last 4 MB of each.
 */
export async function demuxLines(
  response: AsyncIterable<Buffer>,
  onLine: (line: string, stream: "stdout" | "stderr") => void
): Promise<{ stdout: string; stderr: string }> {
  const max = 4 * 1024 * 1024
  let pending: Buffer = Buffer.alloc(0)
  const text = { stdout: "", stderr: "" }
  const partial = { stdout: "", stderr: "" }
  const add = (stream: "stdout" | "stderr", chunk: string) => {
    text[stream] += chunk
    if (text[stream].length > max) text[stream] = text[stream].slice(-max)
    const lines = (partial[stream] + chunk).split("\n")
    partial[stream] = lines.pop() ?? ""
    for (const line of lines) if (line.trim()) onLine(line, stream)
  }
  for await (const chunk of response) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    while (pending.length >= 8) {
      const size = pending.readUInt32BE(4)
      if (pending.length < 8 + size) break
      const stream = pending[0] === 2 ? "stderr" : "stdout"
      add(stream, pending.subarray(8, 8 + size).toString("utf8"))
      pending = pending.subarray(8 + size)
    }
  }
  for (const stream of ["stdout", "stderr"] as const)
    if (partial[stream].trim()) onLine(partial[stream], stream)
  return text
}
