import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { isIP } from "node:net"
import { join } from "node:path"
import { fetch as undiciFetch, type Response } from "undici"
import { generateRequestDetails, generateVAPIDKeys } from "web-push"
import { logger } from "./logger"
import { publicOnly } from "./outbound"

/**
 * Web Push (RFC 8030/8291/8292): the server encrypts each message for one
 * browser and hands it to that browser's push service (Apple, Google,
 * Mozilla, Microsoft), which delivers it. No account with any of them is
 * needed; the server identifies itself with its own VAPID key pair.
 */

export type Vapid = { publicKey: string; privateKey: string; subject: string }

/**
 * The server's VAPID keys: from DUES_VAPID_PUBLIC_KEY/PRIVATE_KEY when set
 * (several servers behind one address must share them), otherwise created
 * once in the data directory. Browsers subscribe to this public key: a new
 * key pair, or a new address, means turning notifications on again.
 */
export function loadVapid(options: {
  dataDir: string
  baseUrl: string
  publicKey?: string
  privateKey?: string
  subject?: string
}): Vapid {
  let keys: { publicKey: string; privateKey: string }
  if (options.publicKey && options.privateKey)
    keys = { publicKey: options.publicKey, privateKey: options.privateKey }
  else {
    const path = join(options.dataDir, "vapid.json")
    if (existsSync(path)) keys = JSON.parse(readFileSync(path, "utf8"))
    else {
      const fresh = generateVAPIDKeys()
      keys = { publicKey: fresh.publicKey, privateKey: fresh.privateKey }
      try {
        writeFileSync(path, JSON.stringify(keys) + "\n", {
          mode: 0o600,
          flag: "wx",
        })
      } catch {
        // Another process (the CLI) created it first: use theirs.
        keys = JSON.parse(readFileSync(path, "utf8"))
      }
    }
  }
  return { ...keys, subject: options.subject || subjectFor(options.baseUrl) }
}

/**
 * Push services want a way to reach the sender: an https: address or a
 * mailto:. The server's own public address is the natural one; Apple
 * refuses localhost, which only matters during development.
 */
function subjectFor(baseUrl: string) {
  const url = new URL(baseUrl)
  return url.protocol === "https:" && url.hostname !== "localhost"
    ? url.origin
    : "mailto:push@dues.invalid"
}

const KEY = /^[A-Za-z0-9_-]+$/
const decodedLength = (value: string) =>
  KEY.test(value) ? Buffer.from(value, "base64url").length : -1

export type Subscription = { endpoint: string; p256dh: string; auth: string }

/**
 * A browser's subscription as the server will accept it: an https push
 * service on the public internet (the connection itself also refuses
 * private addresses) and well-formed keys.
 */
export function subscriptionProblem(sub: Subscription): string | null {
  let url: URL
  try {
    url = new URL(sub.endpoint)
  } catch {
    return "The push address is not a URL"
  }
  if (url.protocol !== "https:" || url.username || url.password)
    return "The push address must be https"
  // Push services are named hosts. An address given as an IP skips the
  // lookup that checks every address on connect (server/outbound.ts), so
  // none is accepted.
  if (isIP(url.hostname.replace(/^\[|\]$/g, "")))
    return "The push address must name a host"
  if (sub.endpoint.length > 2048) return "The push address is too long"
  // An uncompressed P-256 point and a 16-byte secret (RFC 8291).
  if (decodedLength(sub.p256dh) !== 65 || decodedLength(sub.auth) !== 16)
    return "The push keys are not valid"
  return null
}

export type PushMessage = {
  title: string
  body: string
  /** Absolute address a tap opens. */
  url: string
  /** Messages with one tag replace each other on the device. */
  tag: string
  lang: string
}

/**
 * Declarative Web Push: Safari 18.4+ shows it even if the service worker
 * fails; other browsers hand it to public/push-sw.js, which reads the same
 * fields.
 */
function payload(message: PushMessage) {
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: message.title,
      body: message.body,
      navigate: message.url,
      tag: message.tag,
      lang: message.lang,
    },
  })
}

export type PushResult =
  | { ok: true }
  | {
      ok: false
      /** The subscription no longer exists: forget the device. */
      gone: boolean
      error: string
    }

export type PushSender = (
  vapid: Vapid,
  to: Subscription,
  message: PushMessage,
  options?: { ttl?: number; topic?: string }
) => Promise<PushResult>

const TIMEOUT_MS = 15_000
const MAX_ERROR_BYTES = 2 * 1024

async function errorPrefix(body: Response["body"]) {
  if (!body) return ""
  const reader = body.getReader()
  const bytes = new Uint8Array(MAX_ERROR_BYTES)
  let size = 0
  try {
    while (size < bytes.length) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, bytes.length - size)
      bytes.set(chunk, size)
      size += chunk.length
    }
  } catch {
    // The status is known even if the error body times out or is cut short.
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return new TextDecoder().decode(bytes.subarray(0, size)).slice(0, 200)
}

export const sendPush: PushSender = async (vapid, to, message, options) => {
  const problem = subscriptionProblem(to)
  if (problem) return { ok: false, gone: true, error: problem }
  let request: {
    endpoint: string
    headers: Record<string, string>
    body: Buffer
  }
  try {
    request = generateRequestDetails(
      { endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } },
      payload(message),
      {
        vapidDetails: vapid,
        // A reminder that could not be shown within a day is stale.
        TTL: options?.ttl ?? 24 * 60 * 60,
        urgency: "normal",
        topic: options?.topic,
      }
    )
  } catch (error) {
    return { ok: false, gone: true, error: String(error) }
  }
  try {
    const response = await undiciFetch(request.endpoint, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      redirect: "error",
      dispatcher: publicOnly,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.ok) {
      await response.body?.cancel().catch(() => {})
      return { ok: true }
    }
    const host = new URL(request.endpoint).host
    // The push service's own words are for the log only: the person sees
    // the status. Whatever answers at a push address must not be able to
    // send its pages back through the server.
    const text = await errorPrefix(response.body)
    logger.info({ host, status: response.status, body: text }, "push refused")
    // 404/410: the browser dropped the subscription (app removed,
    // permission revoked). Everything else may pass.
    const gone = response.status === 404 || response.status === 410
    return { ok: false, gone, error: `${host} responded ${response.status}` }
  } catch (error) {
    // undici says "fetch failed"; the reason is in `cause`. It may name an
    // address or how a connection failed: the log has it, not the person.
    logger.info(
      {
        host: new URL(request.endpoint).host,
        error:
          error instanceof Error
            ? error.cause instanceof Error
              ? `${error.message}: ${error.cause.message}`
              : error.message
            : String(error),
      },
      "push not delivered"
    )
    return {
      ok: false,
      gone: false,
      error: "The push service could not be reached",
    }
  }
}
