import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { promisify } from "node:util"
import {
  brotliCompress,
  brotliCompressSync,
  constants as zlibConstants,
  gzip,
  gzipSync,
} from "node:zlib"
import { Hono, type Context } from "hono"
import { autoIcon, createApp, pickEncoding } from "./app"
import { etagMatches } from "./http"
import { loadBrandIcons, matchBrandIcon } from "./icons"
import { hasOwner } from "./auth"
import { env } from "./env"
import { logger } from "./logger"
import { persistentSecret, setupToken } from "./secrets"
import { Notifier } from "./notifications"
import { outbound, parseNetworks } from "./outbound"
import { loadVapid } from "./push"
import { NewerDatabaseError, optimize } from "./db/client"
import { openServer } from "./server"
import { UpdateService } from "./update/service"
import { BUILD, COMMIT, VERSION } from "./version"

/** API reads worth compressing: ledger & non-secret read data, never secrets. */
const COMPRESSED_READS =
  /^(?:\/api\/v1\/(?:ledger(?:\/summary)?|payments(?:\/lookup|\/duplicates)?|catalog|money(?:\/cards|\/owed)?|services\/[^/]+\/summary|accounts\/[^/]+\/hints|spending(?:\/operations|\/catalog|\/review)?|badges|templates|icons|me|admin\/users|openapi\.json)|\/api\/public\/claim)$/

const brotliCompressAsync = promisify(brotliCompress)
const gzipAsync = promisify(gzip)
const ASYNC_COMPRESS_THRESHOLD = 16_384

function ensureVaryAcceptEncoding(headers: Headers) {
  const existing = headers.get("vary")
  if (!existing) {
    headers.set("vary", "Accept-Encoding")
    return
  }
  const has = existing
    .split(",")
    .some((part) => part.trim().toLowerCase() === "accept-encoding")
  if (!has) headers.set("vary", `${existing}, Accept-Encoding`)
}

const FX_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ")

async function main() {
  const secret = env.authSecret ?? persistentSecret(env.dataDir, "auth-secret")
  const server = await openServer({
    dataDir: env.dataDir,
    migrationsDir: env.migrationsDir,
    controlMigrationsDir: env.controlMigrationsDir,
    authSecret: secret,
    channelsKey: env.channelsKey,
  })
  const { auth, workspaces, control, fx, notifications, channels } = server

  // Renewal reminders, by Web Push and by channels. Never in the public
  // demo: nobody should get the shared account's sample renewals, and
  // visitors must not make the server send anywhere.
  let notify = null
  if ((env.push || env.channels) && !env.demo) {
    const vapid = env.push
      ? loadVapid({
          dataDir: env.dataDir,
          baseUrl: env.baseUrl,
          publicKey: env.vapidPublicKey,
          privateKey: env.vapidPrivateKey,
          subject: env.vapidSubject,
        })
      : null
    const out = env.channels
      ? outbound(parseNetworks(env.channelPrivateNetworks))
      : null
    // A wrong DUES_CHANNELS_KEY should stop the start, not the first send.
    if (out) channels.loadKey()
    const notifier = new Notifier({
      notifications,
      control,
      workspaces,
      fx,
      vapid,
      channels: out ? { store: channels, outbound: out } : null,
      origin: new URL(env.baseUrl).origin,
    })
    notifier.start()
    notify = {
      notifications,
      notifier,
      publicKey: vapid?.publicKey ?? null,
      channels: out ? { store: channels, outbound: out } : null,
    }
  }

  const setup = setupToken(env.dataDir, await hasOwner(auth))
  if (setup.get())
    logger.info(
      { file: setup.file },
      "no owner yet: open the app and enter the setup token stored in this file"
    )

  const root = new Hono()
  root.use("*", async (c, next) => {
    await next()
    c.header("x-content-type-options", "nosniff")
    c.header("referrer-policy", "no-referrer")
    c.header("x-frame-options", "DENY")
    c.header(
      "permissions-policy",
      "camera=(), microphone=(), geolocation=(), payment=()"
    )
    c.header("cross-origin-opener-policy", "same-origin")
    if (!c.req.path.startsWith("/api/"))
      c.header("content-security-policy", CONTENT_SECURITY_POLICY)
    // Shared request pages are for one person, never for search engines.
    if (
      ["/s", "/invite", "/reset-password"].includes(c.req.path) ||
      c.req.path.startsWith("/s/")
    )
      c.header("x-robots-tag", "noindex, nofollow")
  })
  // Non-secret API reads go out Brotli- or gzip-compressed via native node:zlib.
  // Nothing that carries a secret (sign-in, tokens, share-link issuance) is
  // compressed, so its length never leaks what it holds (BREACH). Responses
  // already served from pre-compressed caches (Content-Encoding set) pass through.
  root.use("/api/*", async (c, next) => {
    if (c.req.method !== "GET" || !COMPRESSED_READS.test(c.req.path))
      return next()
    await next()
    const res = c.res
    if (
      !res ||
      res.status < 200 ||
      res.status >= 300 ||
      res.status === 204 ||
      res.headers.has("content-encoding")
    )
      return
    ensureVaryAcceptEncoding(res.headers)
    const encoding = pickEncoding(c.req.header("accept-encoding"))
    if (!encoding || !res.body) return
    const raw = Buffer.from(await res.arrayBuffer())
    if (raw.byteLength === 0) {
      c.res = new Response(null, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      })
      return
    }
    let compressed: Buffer
    if (encoding === "br") {
      const options = {
        params: {
          [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
        },
      }
      compressed =
        raw.byteLength >= ASYNC_COMPRESS_THRESHOLD
          ? await brotliCompressAsync(raw, options)
          : brotliCompressSync(raw, options)
    } else {
      const options = { level: 6 }
      compressed =
        raw.byteLength >= ASYNC_COMPRESS_THRESHOLD
          ? await gzipAsync(raw, options)
          : gzipSync(raw, options)
    }
    const headers = new Headers(res.headers)
    headers.set("content-encoding", encoding)
    headers.set("content-length", String(compressed.byteLength))
    ensureVaryAcceptEncoding(headers)
    c.res = new Response(new Uint8Array(compressed), {
      status: res.status,
      statusText: res.statusText,
      headers,
    })
  })
  // Never in the demo: nobody there administers the server.
  const updates = new UpdateService({
    dataDir: env.dataDir,
    stateDir: env.updateStateDir,
    url: env.updateUrl,
    enabled: env.updateCheck && !env.demo,
    version: VERSION,
    build: BUILD,
    commit: COMMIT,
  })
  root.route(
    "/",
    createApp({
      updates,
      control,
      workspaces,
      fx,
      auth,
      setupToken: setup.get,
      setupDone: setup.spend,
      demo: env.demo
        ? { username: env.demoUsername, password: env.demoPassword }
        : undefined,
      notify,
    })
  )

  if (existsSync(env.webDir)) {
    const webRoot = relative(process.cwd(), env.webDir) || "."
    const indexPath = join(env.webDir, "index.html")
    const indexBuf = readFileSync(indexPath)
    const indexBr = existsSync(`${indexPath}.br`)
      ? readFileSync(`${indexPath}.br`)
      : brotliCompressSync(indexBuf, {
          params: {
            [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
            [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
            [zlibConstants.BROTLI_PARAM_SIZE_HINT]: indexBuf.byteLength,
          },
        })
    const indexGz = existsSync(`${indexPath}.gz`)
      ? readFileSync(`${indexPath}.gz`)
      : gzipSync(indexBuf, { level: 9 })
    const indexEtag = `"${createHash("sha256").update(indexBuf).digest("base64url").slice(0, 22)}"`
    // Text files go out as the Brotli or gzip copy the build wrote next to
    // them (scripts/compress-assets.mjs), when the browser takes it. Caches
    // keep the copies apart by Accept-Encoding, the plain one too.
    const compressedCopy = /\.(?:br|gz|zst)$/
    const compressible =
      /\.(?:m?js|css|html|svg|json|webmanifest|txt|xml|wasm)$/
    const varies = (path: string, c: Context) => {
      if (!compressedCopy.test(path) && compressible.test(path))
        c.header("vary", "Accept-Encoding", { append: true })
    }
    root.use(
      "/assets/*",
      serveStatic({
        root: webRoot,
        precompressed: true,
        onFound: (path, c) => {
          varies(path, c)
          c.header("cache-control", "public, max-age=31536000, immutable")
        },
      })
    )
    // A hashed asset that is gone (a tab from before a release asking for
    // its old files) is a 404, never the app's HTML: a cache would keep that
    // page under the asset's address.
    root.get("/assets/*", (c) => c.notFound())
    // The service worker, its registration and the manifest must always be
    // revalidated, otherwise clients keep running an old release.
    root.use(
      "*",
      serveStatic({
        root: webRoot,
        precompressed: true,
        onFound: (path, c) => {
          varies(path, c)
          if (
            /(?:^|\/)(sw\.js|push-sw\.js|workbox-[^/]+\.js|manifest\.webmanifest|index\.html|theme-init\.js|build\.json|third-party-licenses\.txt)$/.test(
              path.replace(compressedCopy, "")
            )
          ) {
            c.header("cache-control", "no-cache")
          }
        },
      })
    )
    // SPA fallback: client-side routes resolve to precompressed index.html.
    root.get("*", (c) => {
      c.header("cache-control", "no-cache")
      c.header("vary", "Accept-Encoding")
      c.header("etag", indexEtag)
      const ifNoneMatch = c.req.header("if-none-match")
      if (ifNoneMatch !== undefined && etagMatches(ifNoneMatch, indexEtag))
        return c.body(null, 304)
      c.header("content-type", "text/html; charset=UTF-8")
      const encoding = pickEncoding(c.req.header("accept-encoding"))
      if (encoding === "br") {
        c.header("content-encoding", "br")
        c.header("content-length", String(indexBr.byteLength))
        return c.body(new Uint8Array(indexBr))
      }
      if (encoding === "gzip") {
        c.header("content-encoding", "gzip")
        c.header("content-length", String(indexGz.byteLength))
        return c.body(new Uint8Array(indexGz))
      }
      c.header("content-length", String(indexBuf.byteLength))
      return c.body(new Uint8Array(indexBuf))
    })
  } else {
    logger.warn({ webDir: env.webDir }, "web build not found; serving API only")
  }

  if (env.production && !env.baseUrlSet)
    logger.warn(
      { baseUrl: env.baseUrl },
      `DUES_BASE_URL is not set, so Dues assumes people open it at ${env.baseUrl}. ` +
        "Set DUES_BASE_URL to the address in the browser (https://dues.example.com); " +
        "sign-in and every change from any other address are refused."
    )

  const http = serve(
    { fetch: root.fetch, hostname: env.host, port: env.port },
    (info) => {
      logger.info(
        { host: info.address, port: info.port, baseUrl: env.baseUrl },
        "dues listening"
      )
    }
  )

  let shuttingDown = false
  updates.start()

  // Give services without a decided icon a brand glyph, or their site icon.
  // Skipped in the public demo, and avoids loading the 5 MiB simple-icons
  // catalog when no workspace has services waiting for an icon.
  let iconTimer: NodeJS.Timeout | undefined
  if (!env.demo) {
    iconTimer = setTimeout(async () => {
      if (shuttingDown) return
      try {
        const pending = workspaces
          .all()
          .map((w) => ({
            id: w.id,
            services: w.store.servicesWithoutIcon(),
          }))
          .filter((w) => w.services.length > 0)
        if (pending.length === 0) return
        await loadBrandIcons()
        for (const { id, services } of pending) {
          if (shuttingDown) return
          for (const service of services) {
            if (shuttingDown) return
            // Looked up again each time: a workspace can be deleted while a
            // site icon downloads.
            const store = workspaces.find(id)?.store
            if (!store) break
            const match = matchBrandIcon(service.name, service.website)
            if (match)
              store.updateService(service.id, { icon: `si:${match.slug}` })
            else if (service.website && env.fetchIcons)
              await autoIcon(store, service.id, service.website)
          }
        }
      } catch (error) {
        logger.warn({ error: String(error) }, "background icon pass stopped")
      }
    }, 1_000)
  }

  let fxTimer: NodeJS.Timeout | undefined
  let fxInterval: NodeJS.Timeout | undefined
  if (env.fxSync && !env.demo) {
    const run = () => {
      if (shuttingDown) return
      // Demand covers every workspace; the argument only seeds the set.
      const first = workspaces.all()[0]
      fx.sync(first?.store.getSettings().reportingCurrency ?? "USD").catch(
        (error) => logger.warn({ error: String(error) }, "fx sync crashed")
      )
    }
    fxTimer = setTimeout(run, 2_000)
    fxInterval = setInterval(run, FX_SYNC_INTERVAL_MS)
    fxInterval.unref()
  }
  // Fresh query planner statistics as ledgers and the control DB grow.
  const optimizeInterval = setInterval(() => {
    try {
      optimize(server.sqlite)
    } catch (error) {
      logger.warn({ error: String(error) }, "control optimize failed")
    }
    for (const ledger of workspaces.all())
      try {
        optimize(ledger.sqlite)
      } catch (error) {
        logger.warn(
          { error: String(error), workspace: ledger.id },
          "ledger optimize failed"
        )
      }
  }, FX_SYNC_INTERVAL_MS)
  optimizeInterval.unref()
  // Visitors' addresses on share links are kept 30 days only, whether or
  // not anyone visits or reads the history.
  const forget = () => {
    for (const ledger of workspaces.all())
      try {
        ledger.shares.forgetAddresses()
      } catch (error) {
        logger.warn(
          { error: String(error), workspace: ledger.id },
          "share link addresses not cleared"
        )
      }
  }
  // A rule stored with a pattern the safety check refuses matches nothing
  // (shared/regex-safety.ts); Settings → Statements lists it, and the log
  // says where to look. Nothing rewrites it.
  const rulesTimer = setTimeout(() => {
    for (const ledger of workspaces.all())
      try {
        const count = ledger.spending.unsafeRuleCount()
        if (count)
          logger.warn(
            { workspace: ledger.id, rules: count },
            "rules with a pattern that is no longer allowed match nothing: replace them in Settings → Statements"
          )
      } catch (error) {
        logger.warn(
          { error: String(error), workspace: ledger.id },
          "rules not checked"
        )
      }
  }, 1_000)
  rulesTimer.unref()
  const forgetTimer = setTimeout(forget, 60_000)
  forgetTimer.unref()
  const forgetInterval = setInterval(forget, 6 * 3_600_000)
  forgetInterval.unref()
  // Connected apps: dead connections, registrations nobody used, old tokens.
  const oauthInterval = setInterval(() => {
    try {
      server.control.oauth.prune()
    } catch (error) {
      logger.warn({ error: String(error) }, "OAuth prune failed")
    }
  }, 3_600_000)
  oauthInterval.unref()

  const shutdown = (signal: string, exitCode = 0) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, "shutting down")
    if (iconTimer) clearTimeout(iconTimer)
    if (fxTimer) clearTimeout(fxTimer)
    if (fxInterval) clearInterval(fxInterval)
    clearInterval(optimizeInterval)
    updates.stop()
    clearTimeout(forgetTimer)
    clearTimeout(rulesTimer)
    clearInterval(oauthInterval)
    clearInterval(forgetInterval)

    // Close idle keep-alive sockets immediately so http.close() can finish.
    if ("closeIdleConnections" in http) http.closeIdleConnections()

    // Keep the event loop alive while draining; force-close remaining sockets
    // at 8s and hard-exit at 12s if anything hangs.
    const forceCloseTimer = setTimeout(() => {
      logger.warn({ signal }, "closing remaining HTTP connections")
      if ("closeAllConnections" in http) http.closeAllConnections()
    }, 8_000)
    const hardExitTimer = setTimeout(() => {
      logger.error({ signal }, "shutdown timed out; forcing exit")
      process.exit(1)
    }, 12_000)

    let notifyTimeout: NodeJS.Timeout | undefined
    // Stop accepting requests and wait for any active reminder pass to finish
    // recording deliveries before closing the SQLite connections.
    const drained = Promise.all([
      new Promise<void>((resolve) => http.close(() => resolve())),
      Promise.race([
        notify?.notifier.stop() ?? Promise.resolve(),
        new Promise<void>((resolve) => {
          notifyTimeout = setTimeout(resolve, 8_000)
        }),
      ]).finally(() => {
        if (notifyTimeout) clearTimeout(notifyTimeout)
      }),
    ])
    void drained.then(() => {
      // close() logs what failed to close; exit without a crash.
      let code = exitCode
      try {
        server.close()
      } catch {
        code = 1
      }
      clearTimeout(forceCloseTimer)
      clearTimeout(hardExitTimer)
      process.exit(code)
    })
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"))
  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("unhandledRejection", (reason) => {
    logger.error(
      { error: reason instanceof Error ? reason.stack : String(reason) },
      "unhandled rejection"
    )
  })
  process.on("uncaughtException", (error) => {
    logger.error(
      { error: error instanceof Error ? error.stack : String(error) },
      "uncaught exception"
    )
    shutdown("uncaughtException", 1)
  })
}

main().catch((error) => {
  // A database from a newer version is an operator's problem, not a bug:
  // the plain sentence says what to do, a stack would only bury it.
  if (error instanceof NewerDatabaseError)
    logger.error({ database: error.database }, error.message)
  else
    logger.error(
      { error: error instanceof Error ? error.stack : String(error) },
      "fatal"
    )
  process.exit(1)
})
