import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import { CLIENT_HEADER } from "../shared/devices"
import { LEAD_DAYS, NOTIFY_LOCALES, type NotifyLocale } from "../shared/notify"
import type { Control } from "./control"
import { AttemptWindow, idParam, rateLimit, tooMany, validate } from "./http"
import {
  MAX_PUSH_DEVICES,
  type Notifications,
  type Notifier,
} from "./notifications"
import { sessionWrite, type PeopleEnv } from "./people-api"
import { subscriptionProblem } from "./push"
import {
  CHANNEL_KINDS,
  MAX_CHANNELS,
  type ChannelKind,
} from "../shared/channels"
import {
  addressesOf,
  addressProblem,
  BOT_TOKEN,
  kindSchemas,
  newSigningSecret,
  type ChannelSecrets,
} from "./channels/kinds"
import { Secret } from "./channels/secret"
import { telegramLookup } from "./channels/send"
import type { Channels } from "./channels/store"
import type { Outbound } from "./outbound"
import type { Context } from "hono"

export type NotifyDeps = {
  notifications: Notifications
  notifier: Notifier
  /** Web Push's public key; null when push is off on this server. */
  publicKey: string | null
  /** Reminder channels; null when they are off on this server. */
  channels: { store: Channels; outbound: Outbound } | null
}

// Named zones only: offsets such as "+00:01" are valid to Intl but break
// the scheduler's quarter-hour arithmetic (digestSlot), and the picker
// never offers them.
const timeZone = z
  .string()
  .max(64)
  .refine((zone) => {
    try {
      // As Intl reads it: it also takes "−05:00" with a minus sign.
      const resolved = new Intl.DateTimeFormat("en", {
        timeZone: zone,
      }).resolvedOptions().timeZone
      return !/^[+-]/.test(resolved)
    } catch {
      return false
    }
  }, "Unknown time zone")

const prefsPatch = z
  .object({
    leadDays: z.union(LEAD_DAYS.map((n) => z.literal(n))),
    onTheDay: z.boolean(),
    overdue: z.boolean(),
    hour: z.number().int().min(0).max(23),
    timeZone,
    /** Back to following the browser (send its zone along). */
    timeZoneAuto: z.boolean(),
    locale: z.enum(NOTIFY_LOCALES),
    details: z.boolean(),
  })
  .partial()
  .strict()

const deviceInput = z
  .object({
    endpoint: z.string().max(2048),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
    // A zone this server's ICU does not know is no reason to refuse the
    // device: the setting simply stays as it was.
    timeZone: timeZone.optional().catch(undefined),
    locale: z.enum(NOTIFY_LOCALES).optional(),
    /**
     * Keep a device current (app start, the browser rotating keys) without
     * turning it on again: refused when it was turned off or removed.
     */
    refresh: z.boolean().optional(),
    /** The subscription this one replaces, when the browser rotated it. */
    replaces: z.string().max(2048).optional(),
    /** The device this browser was given (the app keeps it). */
    deviceId: z.uuid().optional(),
  })
  .strict()

/**
 * A request that waited on its body or DNS must not restore revoked
 * delivery: the account is not blocked (blocking comes before its sessions
 * end) and the session it came with is still this person's and unexpired.
 * The checks and the write are one transaction under the write lock.
 */
function deliveryWrite<T>(
  c: Context<PeopleEnv>,
  control: Control,
  write: () => T
): T {
  // Reminder rows live on the control connection: a transaction of its
  // own, never a savepoint inside one Better Auth holds open.
  return sessionWrite(c, control, write, "Account is blocked")
}

/**
 * The person's reminders: settings, which workspaces, and the browsers
 * that receive them. Session only (tokens never reach /me). Without `deps`
 * the server has push turned off (DUES_PUSH=0, or the public demo).
 */
export function notificationsApi(control: Control, deps: NotifyDeps | null) {
  const api = new Hono<PeopleEnv>()
  api.use("*", async (c, next) => {
    if (c.get("token"))
      throw new HTTPException(403, { message: "Not available to tokens" })
    if (!deps && c.req.method !== "GET")
      throw new HTTPException(409, {
        message: "Notifications are turned off on this server",
      })
    await next()
  })

  api.get("/", (c) => {
    const userId = c.get("userId")
    if (!deps) return c.json({ available: false as const })
    const { notifications } = deps
    return c.json({
      available: true as const,
      publicKey: deps.publicKey,
      prefs: notifications.prefs(userId),
      workspaces: notifications.workspaceChoices(control, userId),
      devices: deps.publicKey ? notifications.devices(userId) : [],
      channels: deps.channels ? deps.channels.store.list(userId) : null,
    })
  })

  api.patch("/", validate("json", prefsPatch), (c) => {
    const patch = c.req.valid("json")
    // A zone picked by hand stays put until "automatic" is picked again.
    if (patch.timeZone !== undefined && patch.timeZoneAuto === undefined)
      patch.timeZoneAuto = false
    const prefs = deliveryWrite(c, control, () =>
      deps!.notifications.setPrefs(c.get("userId"), patch)
    )
    return c.json(prefs)
  })

  api.put(
    "/workspaces/:id",
    validate("param", z.object({ id: z.uuid() })),
    validate("json", z.object({ enabled: z.boolean() }).strict()),
    (c) => {
      const userId = c.get("userId")
      const { id } = c.req.valid("param")
      deliveryWrite(c, control, () => {
        if (!control.roleIn(id, userId))
          throw new HTTPException(404, { message: "Workspace not found" })
        deps!.notifications.setWorkspace(
          userId,
          id,
          c.req.valid("json").enabled
        )
      })
      return c.body(null, 204)
    }
  )

  const pushOn = async (_c: Context, next: () => Promise<void>) => {
    if (!deps!.publicKey)
      throw new HTTPException(409, {
        message: "Push notifications are turned off on this server",
      })
    await next()
  }
  api.use("/devices", pushOn)
  api.use("/devices/*", pushOn)

  // Turning this browser on (a click), or keeping it current (`refresh`:
  // every start of the app, and the worker when the browser rotates it).
  api.post(
    "/devices",
    perPerson(60, 60_000),
    validate("json", deviceInput),
    (c) => {
      const userId = c.get("userId")
      const body = c.req.valid("json")
      const subscription = {
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
      }
      const problem = subscriptionProblem(subscription)
      if (problem) throw new HTTPException(400, { message: problem })
      const { notifications } = deps!
      const device = {
        userId,
        sessionId: c.get("sessionId") ?? null,
        subscription,
        userAgent: c.req.header("user-agent")?.slice(0, 400) ?? null,
        client: c.req.header(CLIENT_HEADER)?.slice(0, 200) ?? null,
      }
      const saveOrRefresh = () => {
        if (!body.refresh) {
          const saved = notifications.saveDevice(device)
          if (!saved)
            throw new HTTPException(400, {
              message: `At most ${MAX_PUSH_DEVICES} push devices. Remove a device to add another.`,
            })
          return saved
        }
        // By the id the app kept (survives a rotation the worker could not
        // report), else by the address it had, else by the one it has now.
        const known =
          (body.deviceId && notifications.hasDevice(userId, body.deviceId)
            ? body.deviceId
            : notifications.deviceByEndpoint(
                userId,
                body.replaces ?? body.endpoint
              )) ?? notifications.deviceByEndpoint(userId, body.endpoint)
        if (!known)
          throw new HTTPException(404, {
            message: "Reminders were turned off for this device",
          })
        const updated = notifications.updateDevice(known, device)
        if (!updated)
          throw new HTTPException(409, {
            message: "Someone else turned reminders on in this browser",
          })
        return updated
      }
      // The session check and every write in one transaction: a reset or
      // sign-out from another process cannot fall between them.
      const id = deliveryWrite(c, control, () => {
        const id = saveOrRefresh()
        // Where the person is: the browser they turned on or opened the app
        // in last, unless they picked a zone. The language follows the
        // app's, wherever it was changed last.
        const prefs = notifications.prefs(userId)
        const patch: { timeZone?: string; locale?: NotifyLocale } = {}
        if (
          body.timeZone &&
          prefs.timeZoneAuto &&
          prefs.timeZone !== body.timeZone
        )
          patch.timeZone = body.timeZone
        if (body.locale && prefs.locale !== body.locale)
          patch.locale = body.locale
        if (Object.keys(patch).length) notifications.setPrefs(userId, patch)
        return id
      })
      return c.json({ id })
    }
  )

  api.delete(
    "/devices/:id",
    perPerson(60, 60_000),
    validate("param", idParam),
    (c) => {
      const removed = deliveryWrite(c, control, () =>
        deps!.notifications.removeDevice(
          c.get("userId"),
          c.req.valid("param").id
        )
      )
      if (!removed)
        throw new HTTPException(404, { message: "Device not found" })
      return c.body(null, 204)
    }
  )

  api.post(
    "/devices/:id/test",
    rateLimit(6, 60_000),
    perPerson(6, 60_000),
    validate("param", idParam),
    async (c) => {
      deliveryWrite(c, control, () => {})
      const result = await deps!.notifier.test(
        c.get("userId"),
        c.req.valid("param").id
      )
      return c.json(
        result.ok
          ? { ok: true }
          : { ok: false, gone: result.gone, error: result.error }
      )
    }
  )

  // Where someone is who has channels but no browser with push: the app
  // says so when opened. Applied
  // only while their zone follows the device, they have an active channel
  // and no push device, checked at the moment of writing.
  api.post(
    "/zone",
    validate(
      "json",
      z
        .object({
          timeZone: timeZone.optional().catch(undefined),
          locale: z.enum(NOTIFY_LOCALES).optional(),
        })
        .strict()
    ),
    (c) => {
      const userId = c.get("userId")
      const body = c.req.valid("json")
      const { notifications, channels, publicKey } = deps!
      const changed = deliveryWrite(c, control, () => {
        if (
          !channels ||
          channels.store.active(userId).length === 0 ||
          // Browsers count only while push is on here.
          (publicKey && notifications.subscriptionsOf(userId).length > 0)
        )
          return false
        const prefs = notifications.prefs(userId)
        const patch: { timeZone?: string; locale?: NotifyLocale } = {}
        if (
          body.timeZone &&
          prefs.timeZoneAuto &&
          prefs.timeZone !== body.timeZone
        )
          patch.timeZone = body.timeZone
        if (body.locale && prefs.locale !== body.locale)
          patch.locale = body.locale
        if (!Object.keys(patch).length) return false
        notifications.setPrefs(userId, patch)
        return true
      })
      return c.json({ changed })
    }
  )

  if (deps) api.route("/", channelsApi(control, deps))
  return api
}

/* ------------------------------- Channels -------------------------------- */

const channelName = z.string().trim().min(1).max(60)

const channelInput = z.discriminatedUnion(
  "kind",
  CHANNEL_KINDS.map((kind) =>
    z
      .object({
        kind: z.literal(kind),
        name: channelName,
        config: z.preprocess(
          (value) => value ?? {},
          kindSchemas[kind].config as z.ZodType
        ),
        secrets: kindSchemas[kind].secrets,
        timeZone: timeZone.optional().catch(undefined),
        locale: z.enum(NOTIFY_LOCALES).optional(),
      })
      .strict()
  ) as never as [z.ZodObject, ...z.ZodObject[]]
)

const channelPatch = z
  .object({
    name: channelName,
    enabled: z.boolean(),
    /** The revision the edit was made on (another tab may have changed it). */
    revision: z.number().int().positive(),
    // A value replaces, null removes an optional one, and what is left out
    // stays as it is.
    config: z.record(z.string(), z.unknown()),
    secrets: z.record(z.string(), z.string().max(4096).nullable()),
  })
  .partial()
  .strict()

const lookupInput = z.union([
  z.object({ token: z.string().trim().regex(BOT_TOKEN) }).strict(),
  z.object({ channelId: z.uuid() }).strict(),
])

function origin(value: unknown) {
  try {
    return new URL(String(value ?? "https://ntfy.sh")).origin
  } catch {
    return null
  }
}

/** At most `max` calls a window per person (on top of the per-address limit). */
function perPerson(max: number, windowMs: number) {
  const window = new AttemptWindow(max, windowMs)
  return async (c: Context<PeopleEnv>, next: () => Promise<void>) => {
    const wait = window.hit(c.get("userId"))
    if (wait !== null)
      throw tooMany(c, wait, "Too many attempts, wait a minute")
    await next()
  }
}

function channelsApi(control: Control, deps: NotifyDeps) {
  const api = new Hono<PeopleEnv>()
  const channelsOn = async (_c: Context, next: () => Promise<void>) => {
    if (!deps.channels)
      throw new HTTPException(409, {
        message: "Reminder channels are turned off on this server",
      })
    await next()
  }
  for (const path of ["/channels", "/channels/*", "/telegram/*"])
    api.use(path, channelsOn)
  const store = () => deps.channels!.store
  const out = () => deps.channels!.outbound
  const noStore = (c: Context) => c.header("cache-control", "no-store")

  /** Refuses an address the server may not reach (skipped when unchanged). */
  const checkAddress = async (
    kind: ChannelKind,
    config: Record<string, unknown>,
    secrets: ChannelSecrets,
    before: URL[] = []
  ) => {
    const after = addressesOf(kind, config, secrets)
    if (
      before.length === after.length &&
      before.every((url, i) => url.href === after[i].href)
    )
      return
    const problem = await addressProblem(out(), kind, config, secrets)
    if (problem) throw new HTTPException(400, { message: problem })
  }
  /** The first problem in the person's words (validate() says only "Invalid input"). */
  const parsed = <T>(result: z.ZodSafeParseResult<T>, fallback: string): T => {
    if (result.success) return result.data
    throw new HTTPException(400, {
      message: result.error.issues[0]?.message ?? fallback,
    })
  }

  api.post("/channels", perPerson(60, 60_000), async (c) => {
    const userId = c.get("userId")
    const body = parsed(
      channelInput.safeParse(await c.req.json().catch(() => null)),
      "Invalid channel"
    ) as {
      kind: ChannelKind
      name: string
      config: Record<string, unknown>
      secrets: ChannelSecrets
      timeZone?: string
      locale?: NotifyLocale
    }
    await checkAddress(body.kind, body.config, body.secrets)
    const created = deliveryWrite(c, control, () => {
      const made = store().create(
        userId,
        {
          kind: body.kind,
          name: body.name,
          config: body.config,
          secrets: body.secrets,
        },
        MAX_CHANNELS
      )
      if (!made) return null
      // As when a browser is turned on: where the person is (unless they
      // picked a zone), and the language of the app.
      const { notifications } = deps
      const prefs = notifications.prefs(userId)
      const where: { timeZone?: string; locale?: NotifyLocale } = {}
      if (
        body.timeZone &&
        prefs.timeZoneAuto &&
        prefs.timeZone !== body.timeZone
      )
        where.timeZone = body.timeZone
      if (body.locale && prefs.locale !== body.locale)
        where.locale = body.locale
      if (Object.keys(where).length) notifications.setPrefs(userId, where)
      return made
    })
    if (!created)
      throw new HTTPException(409, {
        message: `At most ${MAX_CHANNELS} channels`,
      })
    noStore(c)
    return c.json(created, 201)
  })

  api.patch(
    "/channels/:id",
    perPerson(60, 60_000),
    validate("param", idParam),
    async (c) => {
      const userId = c.get("userId")
      const { id } = c.req.valid("param")
      const patch = parsed(
        channelPatch.safeParse(await c.req.json().catch(() => null)),
        "Invalid change"
      )
      const current = store().get(userId, id)
      if (!current)
        throw new HTTPException(404, { message: "Channel not found" })
      // An edit made on another revision is refused before it is read
      // against this one (the form reloads on a conflict).
      if (patch.revision !== undefined && patch.revision !== current.revision)
        throw new HTTPException(409, {
          message: "The channel changed meanwhile: try again",
        })
      const schemas = kindSchemas[current.kind] as {
        config: z.ZodType<Record<string, unknown>>
        secrets: z.ZodType<ChannelSecrets>
      }
      const stored = store().secretsOf(userId, id)
      let config: Record<string, unknown> | undefined
      let secrets: ChannelSecrets | undefined
      let signingSecret: string | undefined
      // A value replaces, null removes, and what is left out stays.
      const merge = (
        base: Record<string, unknown>,
        change: Record<string, unknown>
      ) => {
        const out = { ...base }
        for (const [name, value] of Object.entries(change))
          if (value === null) delete out[name]
          else out[name] = value
        return out
      }
      if (patch.config !== undefined)
        config = parsed(
          schemas.config.safeParse(merge(current.config, patch.config)),
          "Invalid settings"
        ) as Record<string, unknown>
      if (patch.secrets !== undefined) {
        secrets = parsed(
          schemas.secrets.safeParse(merge({ ...stored }, patch.secrets)),
          "Invalid credentials"
        )
        // A webhook is always signed: one whose secret could not be read
        // gets a new one, shown once.
        if (current.kind === "webhook" && !secrets.signingSecret)
          secrets.signingSecret = signingSecret = newSigningSecret()
      }
      // Turning on cannot vouch for credentials that no longer open: they
      // are entered again first (as the switch in the app asks).
      if (patch.enabled === true && !stored && !secrets)
        throw new HTTPException(400, {
          message: "The saved credentials cannot be read: enter them again",
        })
      const destination = config ?? secrets
      // Credentials that no longer open must be entered again, and with
      // them what was sealed alongside (an ntfy topic).
      if (
        destination &&
        !stored &&
        (!secrets || (current.kind === "ntfy" && !config))
      )
        throw new HTTPException(400, {
          message: "The saved credentials cannot be read: enter them again",
        })
      // A token must not follow its channel to another server unasked.
      if (
        current.kind === "ntfy" &&
        config &&
        stored?.token &&
        patch.secrets?.token === undefined &&
        origin(config.server) !== origin(current.config.server)
      )
        throw new HTTPException(400, {
          message: "Enter the access token again for the new server",
        })
      if (destination)
        await checkAddress(
          current.kind,
          config ?? current.config,
          secrets ?? stored ?? {},
          addressesOf(current.kind, current.config, stored ?? {})
        )
      // The check may have waited on DNS: the session must still be there
      // (signing out everywhere pauses channels; this must not undo it).
      const updated = deliveryWrite(c, control, () =>
        store().update(
          userId,
          id,
          {
            name: patch.name,
            enabled: patch.enabled,
            config,
            secrets: secrets ?? (config ? (stored ?? undefined) : undefined),
          },
          // The revision `current` was read on (a given one was checked
          // against it): a new revision since is a conflict, not merged over.
          current.revision
        )
      )
      if (updated === "conflict")
        throw new HTTPException(409, {
          message: "The channel changed meanwhile: try again",
        })
      if (updated === "unreadable")
        throw new HTTPException(400, {
          message: "The saved credentials cannot be read: enter them again",
        })
      if (!updated)
        throw new HTTPException(404, { message: "Channel not found" })
      noStore(c)
      return c.json(signingSecret ? { ...updated, signingSecret } : updated)
    }
  )

  api.delete("/channels/:id", validate("param", idParam), (c) => {
    const removed = deliveryWrite(c, control, () =>
      store().remove(c.get("userId"), c.req.valid("param").id)
    )
    if (!removed) throw new HTTPException(404, { message: "Channel not found" })
    return c.body(null, 204)
  })

  api.post(
    "/channels/:id/test",
    rateLimit(6, 60_000),
    perPerson(10, 60_000),
    validate("param", idParam),
    async (c) => {
      deliveryWrite(c, control, () => {})
      const result = await deps.notifier.testChannel(
        c.get("userId"),
        c.req.valid("param").id
      )
      if (!result)
        throw new HTTPException(404, { message: "Channel not found" })
      return c.json(
        result.ok
          ? { ok: true as const }
          : {
              ok: false as const,
              permanent: result.permanent,
              error: result.error,
            }
      )
    }
  )

  api.post("/channels/:id/rotate", validate("param", idParam), (c) => {
    // The new secret outlives the session that asked for it.
    const result = deliveryWrite(c, control, () =>
      store().rotate(c.get("userId"), c.req.valid("param").id)
    )
    if ("error" in result)
      throw result.error === "missing"
        ? new HTTPException(404, { message: "Channel not found" })
        : result.error === "conflict"
          ? new HTTPException(409, {
              message: "The channel changed meanwhile: try again",
            })
          : new HTTPException(409, {
              message: "The saved address cannot be read: enter it again",
            })
    noStore(c)
    return c.json(result)
  })

  // Finding the chat for a bot: by a token being typed in, or by a saved
  // channel's (which never leaves the server).
  api.post(
    "/telegram/lookup",
    rateLimit(6, 60_000),
    perPerson(10, 60_000),
    validate("json", lookupInput),
    async (c) => {
      const body = c.req.valid("json")
      const token = deliveryWrite(c, control, () => {
        if ("token" in body) return body.token
        const channel = store().get(c.get("userId"), body.channelId)
        if (!channel || channel.kind !== "telegram")
          throw new HTTPException(404, { message: "Channel not found" })
        return store().secretsOf(c.get("userId"), body.channelId)?.botToken
      })
      if (!token)
        return c.json({
          ok: false as const,
          error: { code: "secrets_unreadable" as const },
        })
      noStore(c)
      return c.json(await telegramLookup(out(), new Secret(token)))
    }
  )

  return api
}
