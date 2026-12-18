import { createECDH, randomBytes } from "node:crypto"
import { ReadableStream } from "node:stream/web"
import { fetch, Response } from "undici"
import { describe, expect, it, vi } from "vitest"
import { generateVAPIDKeys } from "web-push"
import { logger } from "../server/logger"
import { sendPush } from "../server/push"

vi.mock("undici", async (load) => ({
  ...(await load<typeof import("undici")>()),
  fetch: vi.fn(),
}))

const endpoint = "https://push.example.com/device"
const key = createECDH("prime256v1")
const subscription = {
  endpoint,
  p256dh: key.generateKeys().toString("base64url"),
  auth: randomBytes(16).toString("base64url"),
}
const vapid = { ...generateVAPIDKeys(), subject: "mailto:push@dues.invalid" }
const message = {
  title: "Title",
  body: "Body",
  url: "https://dues.example.com/",
  tag: "digest",
  lang: "en",
}

describe("Web Push responses", () => {
  it("cancels a large error response after reading only its prefix", async () => {
    const chunk = new TextEncoder().encode("x".repeat(1024))
    const cancel = vi.fn()
    let pulls = 0
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(chunk)
          if (++pulls === 4096) controller.close()
        },
        cancel,
      },
      { highWaterMark: 0 }
    )
    vi.mocked(fetch).mockResolvedValueOnce(new Response(body, { status: 500 }))
    const log = vi.spyOn(logger, "info").mockImplementation(() => {})

    // The person sees the status; what answered is for the log alone.
    expect(await sendPush(vapid, subscription, message)).toEqual({
      ok: false,
      gone: false,
      error: "push.example.com responded 500",
    })
    expect(log).toHaveBeenCalledWith(
      { host: "push.example.com", status: 500, body: "x".repeat(200) },
      "push refused"
    )
    log.mockRestore()
    expect(pulls).toBe(2)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it("uses the 410 status even if the diagnostic body is cut short", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("response interrupted"))
      },
    })
    vi.mocked(fetch).mockResolvedValueOnce(new Response(body, { status: 410 }))

    expect(await sendPush(vapid, subscription, message)).toEqual({
      ok: false,
      gone: true,
      error: "push.example.com responded 410",
    })
  })
})
