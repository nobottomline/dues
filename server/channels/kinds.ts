import { randomBytes } from "node:crypto"
import { isIP } from "node:net"
import { z } from "zod"
import type { ChannelConfig, ChannelKind } from "../../shared/channels"
import { LOOKUP_MS, type Outbound } from "../outbound"

/**
 * What each kind of channel needs, how it is checked when saved, and how
 * it is shown without its credentials.
 */

/** The credentials of a channel, as stored sealed. */
export type ChannelSecrets = {
  /** webhook, homeassistant: the address (it often embeds a token). */
  url?: string
  /** webhook: Standard Webhooks signing secret (whsec_…). */
  signingSecret?: string
  /** ntfy: access token (tk_…) or user:password. */
  token?: string
  /** telegram: the bot's token. */
  botToken?: string
}

export const BOT_TOKEN = /^\d{5,16}:[A-Za-z0-9_-]{30,64}$/
const CHAT_ID = /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{3,31})$/
const TOPIC = /^[-_A-Za-z0-9]{1,64}$/
const SIGNING_SECRET = /^whsec_[A-Za-z0-9+/]+={0,2}$/
/** Printable ASCII: a header value undici can send. */
const HEADER_SAFE = /^[\x20-\x7e]+$/

/** The address, or null when it is not one this module accepts. */
function httpAddress(value: string): URL | null {
  try {
    const url = new URL(value)
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
      ? url
      : null
  } catch {
    return null
  }
}

/** An http(s) address, plus a further rule on the parsed URL. */
const httpUrl = (rule?: { test: (url: URL) => boolean; message: string }) =>
  z
    .string()
    .trim()
    .max(2048)
    .superRefine((value, ctx) => {
      const url = httpAddress(value)
      if (!url)
        ctx.addIssue({
          code: "custom",
          message:
            "Enter an http or https address without a user name or password",
        })
      else if (rule && !rule.test(url))
        ctx.addIssue({ code: "custom", message: rule.message })
    })

const signingSecret = z
  .string()
  .trim()
  .regex(SIGNING_SECRET, "A signing secret starts with whsec_")
  .refine((value) => {
    const bytes = Buffer.from(value.slice(6), "base64").length
    return bytes >= 24 && bytes <= 64
  }, "A signing secret holds 24 to 64 bytes")

export const kindSchemas = {
  webhook: {
    config: z.object({}).strict(),
    secrets: z
      .object({ url: httpUrl(), signingSecret: signingSecret.optional() })
      .strict(),
  },
  homeassistant: {
    config: z.object({}).strict(),
    secrets: z
      .object({
        url: httpUrl({
          test: (url) =>
            url.pathname.includes("/api/webhook/") ||
            url.hostname === "hooks.nabu.casa",
          message:
            "Use the webhook address: …/api/webhook/<id>, or a Nabu Casa cloudhook",
        }),
      })
      .strict(),
  },
  ntfy: {
    config: z
      .object({
        server: httpUrl({
          test: (url) => !url.search && !url.hash,
          message: "The server address has no query",
        }).default("https://ntfy.sh"),
        topic: z.string().trim().regex(TOPIC, "Letters, digits, - and _ only"),
        priority: z
          .union([
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
            z.literal(5),
          ])
          .default(3),
        markdown: z.boolean().default(false),
      })
      .strict(),
    secrets: z
      .object({
        token: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .regex(HEADER_SAFE, "A token is plain ASCII")
          .optional(),
      })
      .strict(),
  },
  telegram: {
    config: z
      .object({
        chatId: z
          .string()
          .trim()
          .regex(CHAT_ID, "A chat id is a number or @name"),
        threadId: z
          .number()
          .int()
          .positive()
          .max(2 ** 31)
          .optional(),
      })
      .strict(),
    secrets: z
      .object({
        botToken: z
          .string()
          .trim()
          .regex(
            BOT_TOKEN,
            "This does not look like a bot token from @BotFather"
          ),
      })
      .strict(),
  },
} as const satisfies Record<
  ChannelKind,
  { config: z.ZodType<ChannelConfig>; secrets: z.ZodType<ChannelSecrets> }
>

/** A fresh Standard Webhooks signing secret. */
export function newSigningSecret() {
  return `whsec_${randomBytes(24).toString("base64")}`
}

/** Which secrets a kind keeps, for "set" flags in the API. */
export const SECRET_NAMES: Record<ChannelKind, (keyof ChannelSecrets)[]> = {
  webhook: ["url", "signingSecret"],
  homeassistant: ["url"],
  ntfy: ["token"],
  telegram: ["botToken"],
}

/** Every address the channel will send to. */
export function addressesOf(
  kind: ChannelKind,
  config: ChannelConfig,
  secrets: ChannelSecrets
): URL[] {
  if (kind === "webhook" || kind === "homeassistant")
    return secrets.url ? [new URL(secrets.url)] : []
  if (kind === "ntfy") return [new URL(config.server ?? "https://ntfy.sh")]
  return []
}

/**
 * A problem known before sending: an address the server may not reach,
 * written as an IP or resolving to one now. The connection checks again
 * when sending (a name may resolve differently later); this is for a clear
 * answer when the channel is saved.
 */
export async function addressProblem(
  out: Outbound,
  kind: ChannelKind,
  config: ChannelConfig,
  secrets: ChannelSecrets
): Promise<string | null> {
  for (const url of addressesOf(kind, config, secrets)) {
    const host = url.hostname.replace(/^\[|\]$/g, "")
    const port = url.port
      ? Number(url.port)
      : url.protocol === "https:"
        ? 443
        : 80
    let addresses = [host]
    if (!isIP(host))
      try {
        // At most LOOKUP_MS of the request's time: lookups end by then
        // (server/outbound.ts), and a system lookup that has not started
        // by then never starts.
        let timer: NodeJS.Timeout | undefined
        addresses = await Promise.race([
          out.resolve(host),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), LOOKUP_MS)
          }),
        ]).finally(() => clearTimeout(timer))
      } catch {
        // Not resolvable now: the test after saving says so.
        continue
      }
    for (const address of addresses) {
      const refused = out.check(address, port, url.protocol)
      if (refused)
        return refused.reason === "insecure"
          ? "Use https for an address on the internet"
          : "This address is on a private network. The server's admin can allow it with DUES_CHANNEL_PRIVATE_NETWORKS."
    }
  }
  return null
}

/** Where a channel goes, without any credential. */
export function targetOf(
  kind: ChannelKind,
  config: ChannelConfig,
  secrets: ChannelSecrets | null
): string {
  if (kind === "telegram") return config.chatId ?? ""
  if (kind === "ntfy") {
    const server = new URL(config.server ?? "https://ntfy.sh")
    const path = server.pathname.replace(/\/+$/, "")
    return `${server.host}${path}/${config.topic ?? ""}`
  }
  if (!secrets?.url) return ""
  const url = new URL(secrets.url)
  // The path and query of a webhook often are its token.
  return url.pathname === "/" && !url.search ? url.host : `${url.host}/…`
}
