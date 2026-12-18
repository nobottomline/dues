import { isDeepStrictEqual } from "node:util"
import { UPDATE_FAILED_MARKER, type Release } from "../../shared/update"
import { DockerApi, DockerError, demuxLines } from "./docker-api"
import { StepRefused } from "./errors"
import {
  checkDataSettled,
  checkDiskSpace,
  whileInUse,
  withRetries,
} from "./preflight"
import { Refusal } from "./request"
import {
  backupName,
  failedMarker,
  type Driver,
  type Log,
  type RunContext,
} from "./run"
import { readTarFile } from "./tar"

/**
 * The Docker driver: runs in the `updater` sidecar of the same Compose
 * project and drives the Engine API. It never touches the data itself:
 * backup, migrate and restore run in one-off containers of the app's own
 * image, user and mounts, without a network.
 */

type Labels = Record<string, string> | null
type EndpointSettings = {
  Aliases?: string[] | null
  IPAMConfig?: unknown
  Links?: string[] | null
  DriverOpts?: Record<string, string> | null
}
type ContainerConfig = Record<string, unknown> & {
  Image: string
  Env?: string[] | null
  Labels?: Labels
  Hostname?: string
  WorkingDir?: string
  User?: string
  Entrypoint?: string[] | null
}
export type ContainerInspect = {
  Id: string
  Name: string
  Image: string
  RestartCount?: number
  Config: ContainerConfig
  HostConfig: Record<string, unknown> & { NetworkMode?: string }
  NetworkSettings?: { Networks?: Record<string, EndpointSettings> | null }
  /** Every mount the container has, declared or not (anonymous volumes). */
  Mounts?: { Type?: string; Name?: string; Destination: string }[] | null
  State: { Running: boolean; StartedAt?: string; ExitCode?: number }
}
type ImageInspect = {
  Id: string
  Config?:
    (Record<string, unknown> & { Env?: string[]; Labels?: Labels }) | null
}

export type DockerTimings = {
  /** How long the new version may take to answer its health check. */
  healthTimeoutMs: number
  /** It must still be the same process this long after it first answered. */
  settleMs: number
  /** How often to ask for the first answer. */
  pollMs: number
  /** How often to look at the process while it settles. */
  settlePollMs: number
  /** How long a new updater container has to show it is alive. */
  handoverMs: number
  sleep: (ms: number) => Promise<void>
}

export const DEFAULT_TIMINGS: DockerTimings = {
  healthTimeoutMs: 120_000,
  settleMs: 8_000,
  pollMs: 250,
  settlePollMs: 1_000,
  handoverMs: 90_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

const PREVIOUS = "-previous"
const ONE_OFF_LABEL = "dev.dues.updater.run"
const ONE_OFF_PROJECT = "dev.dues.updater.project"
/** Config fields the image supplies unless the container overrode them. */
const IMAGE_DEFAULTS = [
  "Cmd",
  "Entrypoint",
  "WorkingDir",
  "User",
  "Healthcheck",
  "StopSignal",
  "ExposedPorts",
  "Volumes",
  "Shell",
  "OnBuild",
  "ArgsEscaped",
] as const
/** Config fields of the container that carry over as they are. */
const CONTAINER_FIELDS = [
  "Hostname",
  "Domainname",
  "Tty",
  "OpenStdin",
  "StdinOnce",
  "AttachStdin",
  "AttachStdout",
  "AttachStderr",
  "StopTimeout",
  "NetworkDisabled",
] as const
/** HostConfig fields a one-off data container takes from the app. */
const ONE_OFF_HOST_FIELDS = [
  "Binds",
  "Mounts",
  "Tmpfs",
  "VolumesFrom",
  "ReadonlyRootfs",
  "CapAdd",
  "CapDrop",
  "SecurityOpt",
  "Memory",
  "PidsLimit",
  "Init",
  "UsernsMode",
  "GroupAdd",
  "ShmSize",
  "Ulimits",
  "Runtime",
  "CgroupParent",
] as const

/**
 * The script `docker exec` runs in the app container to check it: exit 0
 * healthy, 3 the wrong version, 1 not answering. The server shows its
 * version only to a request from its own machine (loopback peer and Host,
 * no proxy headers), which this is when it listens on all addresses or a
 * loopback one (`localhost` and `127.x` are asked as they are). Bound to one other address, it is asked `/api/build` instead,
 * whose build id must be the one in this image's `web/build.json`.
 */
export const HEALTH_SCRIPT = [
  "const want=process.argv[1],loose=process.argv[2]==='loose',p=process.env.DUES_PORT||8790;",
  "const h=(process.env.DUES_HOST||'').replace(/^\\[|\\]$/g,'');",
  "const lo=!h||h==='0.0.0.0'?'127.0.0.1':h==='::'||h==='::1'?'[::1]':h==='localhost'||/^127\\./.test(h)?h:null;",
  "const o={signal:AbortSignal.timeout(4000)},end=c=>process.exit(c);",
  "const ask=(u,f)=>fetch(u,o).then(async r=>{if(!r.ok)end(1);end(f(await r.json().catch(()=>({}))))}).catch(()=>end(1));",
  "if(lo)ask('http://'+lo+':'+p+'/api/health?detail=1',b=>b.version===want||(loose&&b.version===undefined)?0:3);",
  "else{let mine=null;try{mine=JSON.parse(require('fs').readFileSync('web/build.json','utf8')).build}catch{}",
  "ask('http://'+(h.includes(':')?'['+h+']':h)+':'+p+'/api/build',b=>loose||(mine&&b.build===mine)?0:3)}",
].join("")

/**
 * The container's own Config with whatever it only inherited from its
 * image left out, so the new image's defaults apply to the new container.
 */
export function ownConfig(
  container: ContainerInspect,
  image: ImageInspect | null
): Record<string, unknown> {
  const config = container.Config
  const base = image?.Config ?? {}
  const own: Record<string, unknown> = {}
  for (const key of IMAGE_DEFAULTS)
    if (
      config[key] !== undefined &&
      !isDeepStrictEqual(config[key] ?? null, base[key] ?? null)
    )
      own[key] = config[key]
  for (const key of CONTAINER_FIELDS)
    if (config[key] !== undefined) own[key] = config[key]
  // Docker names a container's host after its short id unless told otherwise.
  if (own.Hostname === container.Id.slice(0, 12)) delete own.Hostname
  const baseEnv = new Set(base.Env ?? [])
  own.Env = (config.Env ?? []).filter((e) => !baseEnv.has(e))
  const baseLabels = base.Labels ?? {}
  own.Labels = Object.fromEntries(
    Object.entries(config.Labels ?? {}).filter(
      ([key, value]) => baseLabels[key] !== value
    )
  )
  return own
}

function endpointCopy(endpoint: EndpointSettings, oldId: string) {
  return {
    // Before API 1.44 Docker lists the short container id as an alias.
    Aliases: (endpoint.Aliases ?? []).filter((a) => a !== oldId.slice(0, 12)),
    IPAMConfig: endpoint.IPAMConfig ?? undefined,
    Links: endpoint.Links ?? undefined,
    DriverOpts: endpoint.DriverOpts ?? undefined,
  }
}

function nameOf(container: { Name?: string; Names?: string[] }) {
  return (container.Name ?? container.Names?.[0] ?? "").replace(/^\//, "")
}

/**
 * Whether a tag follows releases on its own, as the release workflow moves
 * them (`latest`, and `X.Y` within its line), and so may be moved to
 * `version`. An exact version, a digest or a tag of one's own is a choice
 * not to move, and the updater does not override it.
 */
export function floatingTagFits(tag: string, version: string): boolean {
  if (tag === "latest") return true
  const [major, minor] = version.split(".")
  return tag === `${major}.${minor}`
}

/** `repo:tag` a container was created from, or null for a digest or an id. */
export function taggedRef(ref: string): { repo: string; tag: string } | null {
  if (ref.includes("@") || /^(sha256:)?[0-9a-f]{64}$/.test(ref)) return null
  const slash = ref.lastIndexOf("/")
  const colon = ref.lastIndexOf(":")
  return colon > slash
    ? { repo: ref.slice(0, colon), tag: ref.slice(colon + 1) }
    : { repo: ref, tag: "latest" }
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

/** What a one-off data container is made of, saved before anything stops. */
type OneOffSpec = {
  name: string
  project: string
  Env: string[]
  User?: string
  HostConfig: Record<string, unknown>
}

/** Raised when a handover cannot be undone: the process must restart. */
export class HandoverError extends Error {}

export class DockerDriver implements Driver {
  readonly kind = "docker" as const
  readonly retryLater = "the updater keeps trying, every minute"
  readonly system = "Docker"

  /** What a person does about a tidy-up the updater gave up on. */
  tidyHelp(run: RunContext): string {
    const name = str(run.journal.driver.name) ?? "the app container"
    const policy = (this.originalPolicy(run) as { Name?: string }).Name ?? ""
    const remove = `Remove the old container with "docker rm ${name}${PREVIOUS}" if it is still there`
    // No policy (or "no"): nothing to put back.
    return policy === "" || policy === "no"
      ? remove
      : `${remove}, and run "docker update --restart ${policy} ${name}" so the server starts again after a reboot`
  }
  private project: string | null

  constructor(
    private readonly api: DockerApi,
    private readonly options: {
      /** The sidecar's own container (its hostname, by default). */
      self: string
      /** Compose project; found from the sidecar's labels when not given. */
      project?: string
      service: string
      log: Log
      timings?: DockerTimings
      /** The data directory as mounted here (read-only), for the disk check. */
      dataDir?: string
    }
  ) {
    this.project = options.project ?? null
  }

  private get timings() {
    return this.options.timings ?? DEFAULT_TIMINGS
  }

  private async projectName(): Promise<string> {
    if (this.project) return this.project
    let self: ContainerInspect
    try {
      self = await this.inspect(this.options.self)
    } catch (error) {
      throw new Error(
        `The updater cannot find its own container (${this.options.self}): ${(error as Error).message}. Set DUES_UPDATER_PROJECT.`,
        { cause: error }
      )
    }
    const project = self.Config.Labels?.["com.docker.compose.project"]
    if (!project)
      throw new Error(
        "The updater does not run under Docker Compose; set DUES_UPDATER_PROJECT"
      )
    this.project = project
    return project
  }

  private inspect(id: string) {
    return this.api.call<ContainerInspect>(
      "GET",
      `/containers/${encodeURIComponent(id)}/json`
    )
  }

  private async inspectMaybe(id: string): Promise<ContainerInspect | null> {
    try {
      return await this.inspect(id)
    } catch (error) {
      if (error instanceof DockerError && error.status === 404) return null
      throw error
    }
  }

  private async imageMaybe(ref: string): Promise<ImageInspect | null> {
    try {
      return await this.api.call<ImageInspect>(
        "GET",
        `/images/${encodeURIComponent(ref)}/json`
      )
    } catch (error) {
      if (error instanceof DockerError && error.status === 404) return null
      throw error
    }
  }

  /** The app container of this Compose project (not one kept aside). */
  async findApp(): Promise<ContainerInspect> {
    const project = await this.projectName()
    const list = await this.api.call<{ Id: string; Names?: string[] }[]>(
      "GET",
      "/containers/json",
      {
        query: {
          all: 1,
          filters: JSON.stringify({
            label: [
              `com.docker.compose.project=${project}`,
              `com.docker.compose.service=${this.options.service}`,
            ],
          }),
        },
      }
    )
    const current = list.filter((c) => !nameOf(c).endsWith(PREVIOUS))
    if (current.length !== 1)
      throw new Error(
        current.length
          ? `Several "${this.options.service}" containers in project ${project}`
          : `No "${this.options.service}" container in project ${project}`
      )
    return this.inspect(current[0].Id)
  }

  async runningVersion(): Promise<string> {
    const app = await this.findApp()
    const dir = (app.Config.WorkingDir || "/app").replace(/\/$/, "")
    const archive = await this.api.stream(
      "GET",
      `/containers/${app.Id}/archive`,
      { query: { path: `${dir}/package.json` } }
    )
    const json = JSON.parse(
      (await readTarFile(archive, 64 * 1024)).toString("utf8")
    ) as { version?: unknown }
    if (typeof json.version !== "string")
      throw new Error("The app container does not say which version it is")
    return json.version
  }

  /**
   * Refuses, before anything stops, what this updater cannot carry over
   * faithfully: an image pinned to one version, data in an anonymous
   * volume a new container would not get, a network it cannot clone, or a
   * disk too full for the backup.
   */
  async check(release: Release | null) {
    if (!release) throw new Refusal("Docker installs update from a release")
    const app = await this.findApp()
    const ref = app.Config.Image
    const tagged = taggedRef(ref)
    if (!tagged || !floatingTagFits(tagged.tag, release.version))
      throw new Refusal(
        `The app runs ${ref}, which the updater does not move; to update, change its image to ${release.image.name}:latest (or :${release.version.split(".").slice(0, 2).join(".")}) and recreate it`
      )
    // A volume the configuration names (a Compose volume, `-v name:/path`)
    // follows the container; one Docker made up for an image's VOLUME or
    // a bare `-v /path` does not, and a new container would start empty.
    const named = new Set<string>()
    for (const mount of (app.HostConfig.Mounts as
      { Type?: string; Source?: string }[] | null) ?? [])
      if (mount.Type === "volume" && mount.Source) named.add(mount.Source)
    for (const bind of (app.HostConfig.Binds as string[] | null) ?? []) {
      const source = bind.split(":")[0]
      if (source && !source.startsWith("/")) named.add(source)
    }
    for (const mount of app.Mounts ?? [])
      if (mount.Type === "volume" && !named.has(mount.Name ?? ""))
        throw new Refusal(
          `The app keeps ${mount.Destination} in an anonymous volume, which a new container would not get; mount it from a named volume or a host directory, or update by hand`
        )
    if ((app.HostConfig.NetworkMode ?? "").startsWith("container:"))
      throw new Refusal(
        "The app uses another container's network namespace (network_mode: container:…), which the updater cannot recreate; update by hand"
      )
    if (this.options.dataDir) {
      checkDataSettled(this.options.dataDir)
      checkDiskSpace(this.options.dataDir)
    }
  }

  async download(run: RunContext) {
    const { release } = run.journal
    if (!release) throw new Error("no release to install")
    const app = await this.findApp()
    const own = ownConfig(app, await this.imageMaybe(app.Image))
    // json-file whatever the daemon's default (syslog or none would leave
    // no logs to read the backup's path from).
    const hostConfig: Record<string, unknown> = {
      NetworkMode: "none",
      LogConfig: { Type: "json-file", Config: {} },
    }
    for (const key of ONE_OFF_HOST_FIELDS)
      if (app.HostConfig[key] !== undefined)
        hostConfig[key] = app.HostConfig[key]
    const spec: OneOffSpec = {
      name: nameOf(app),
      project: await this.projectName(),
      Env: own.Env as string[],
      ...(own.User !== undefined ? { User: own.User as string } : {}),
      HostConfig: hostConfig,
    }
    // Everything a rollback needs, saved before anything changes: the
    // previous container may be gone by the time it runs.
    Object.assign(run.journal.driver, {
      app: app.Id,
      name: nameOf(app),
      oldImage: app.Image,
      ref: app.Config.Image,
      restartPolicy: JSON.stringify(
        app.HostConfig.RestartPolicy ?? { Name: "no" }
      ),
      oneOff: JSON.stringify(spec),
      // The app container as it was, to recreate it from should it be gone
      // by the time a rollback needs it.
      appSpec: JSON.stringify({
        Id: app.Id,
        Name: app.Name,
        Image: app.Image,
        Config: app.Config,
        HostConfig: app.HostConfig,
        NetworkSettings: { Networks: app.NetworkSettings?.Networks ?? {} },
        State: { Running: false },
      } satisfies ContainerInspect),
    })
    run.save()
    await withRetries(() => this.pull(release), {
      sleep: this.timings.sleep,
      log: run.log,
      what: "The pull",
    })
    const image = await this.imageMaybe(
      `${release.image.name}@${release.image.digest}`
    )
    if (!image) throw new Error("The pulled image is not there")
    run.journal.driver.newImage = image.Id
    run.save()
    run.log(`pulled ${release.image.name}@${release.image.digest}`)
  }

  private async pull(release: Release) {
    const response = await this.api.stream("POST", "/images/create", {
      query: { fromImage: release.image.name, tag: release.image.digest },
      timeoutMs: 10 * 60_000,
    })
    // Progress is newline-delimited JSON; a failure arrives as an `error`
    // inside a 200 answer.
    let pending = ""
    let failure: string | null = null
    for await (const chunk of response as AsyncIterable<Buffer>) {
      pending += chunk.toString("utf8")
      const lines = pending.split("\n")
      pending = lines.pop() ?? ""
      for (const line of lines) failure ??= pullError(line)
    }
    failure ??= pullError(pending)
    if (failure) throw new Error(failure)
  }

  /**
   * Stops the app with its restart policy off first: a host that reboots
   * mid-update must not bring the old server back on half-migrated data
   * (or start the old and new containers side by side). The policy comes
   * back on whichever container ends up running.
   */
  async stop(run: RunContext) {
    const app = str(run.journal.driver.app)!
    run.journal.driver.stopped = true
    run.save()
    await this.setRestartPolicy(app, { Name: "no" })
    await this.stopContainer(app)
  }

  private setRestartPolicy(id: string, policy: unknown) {
    return this.api.call("POST", `/containers/${id}/update`, {
      body: { RestartPolicy: policy },
    })
  }

  private async stopContainer(id: string) {
    await this.api.call("POST", `/containers/${id}/stop`, {
      query: { t: 15 },
      timeoutMs: 60_000,
    })
  }

  async backup(run: RunContext): Promise<string> {
    // Offline: the app is stopped, so the CLI may copy the files whole.
    const { stdout } = await this.dataStep(run, "backup", "oldImage", [
      "backup",
      "--offline",
      "--name",
      backupName(run.journal),
    ])
    const dir = stdout.trim().split("\n").at(-1)?.trim() ?? ""
    if (!dir.startsWith("/"))
      throw new Error("The backup did not say where it went")
    return dir
  }

  async migrate(run: RunContext) {
    run.journal.driver.dataTouched = true
    run.save()
    await this.dataStep(run, "migrate", "newImage", ["migrate"])
  }

  /** `node server/cli.mjs …` in a one-off container, once the data is free. */
  private dataStep(
    run: RunContext,
    label: string,
    which: "oldImage" | "newImage",
    args: string[]
  ) {
    return whileInUse(
      () => this.oneOff(run, label, which, ["node", "server/cli.mjs", ...args]),
      { sleep: this.timings.sleep, log: run.log }
    )
  }

  /** The one-off spec saved at download (or, for an old journal, now). */
  private async spec(run: RunContext): Promise<OneOffSpec> {
    const saved = str(run.journal.driver.oneOff)
    if (saved) return JSON.parse(saved) as OneOffSpec
    const app = await this.inspect(str(run.journal.driver.app)!)
    const own = ownConfig(app, await this.imageMaybe(app.Image))
    // json-file whatever the daemon's default (syslog or none would leave
    // no logs to read the backup's path from).
    const hostConfig: Record<string, unknown> = {
      NetworkMode: "none",
      LogConfig: { Type: "json-file", Config: {} },
    }
    for (const key of ONE_OFF_HOST_FIELDS)
      if (app.HostConfig[key] !== undefined)
        hostConfig[key] = app.HostConfig[key]
    return {
      name: nameOf(app),
      project: await this.projectName(),
      Env: own.Env as string[],
      ...(own.User !== undefined ? { User: own.User as string } : {}),
      HostConfig: hostConfig,
    }
  }

  /**
   * A container of the app's image (old or new), user, environment and
   * mounts, but no network, ports, restart policy or entrypoint override,
   * that runs one command and is removed. A non-zero exit is the
   * command's refusal (StepRefused), with its last line.
   */
  private async oneOff(
    run: RunContext,
    label: string,
    which: "oldImage" | "newImage",
    cmd: string[]
  ): Promise<{ stdout: string; stderr: string }> {
    const spec = await this.spec(run)
    const image = str(run.journal.driver[which])!
    const name = `${spec.name}-update-${label}`
    await this.removeIfThere(name)
    const created = await this.api.call<{ Id: string }>(
      "POST",
      "/containers/create",
      {
        query: { name },
        body: {
          Image: image,
          Cmd: cmd,
          Env: spec.Env,
          ...(spec.User !== undefined ? { User: spec.User } : {}),
          Labels: {
            [ONE_OFF_LABEL]: run.journal.id,
            [ONE_OFF_PROJECT]: spec.project,
          },
          HostConfig: spec.HostConfig,
        },
      }
    )
    try {
      await this.api.call("POST", `/containers/${created.Id}/start`)
      // Its output as it comes, so `docker logs -f` of the updater follows
      // a long migration; the stream ends when the container does.
      const logs = await demuxLines(
        await this.api.stream("GET", `/containers/${created.Id}/logs`, {
          query: { stdout: 1, stderr: 1, follow: 1 },
          timeoutMs: 2 * 60 * 60_000,
        }),
        (line) => run.log(`${label}: ${line}`)
      )
      const result = await this.api.call<{ StatusCode: number }>(
        "POST",
        `/containers/${created.Id}/wait`,
        { timeoutMs: 2 * 60 * 60_000 }
      )
      if (result.StatusCode !== 0) {
        const last =
          logs.stderr.trim().split("\n").at(-1) ||
          logs.stdout.trim().split("\n").at(-1) ||
          `exit code ${result.StatusCode}`
        throw new StepRefused(last)
      }
      return logs
    } finally {
      await this.removeIfThere(created.Id)
    }
  }

  private async removeIfThere(id: string) {
    try {
      await this.api.call("DELETE", `/containers/${encodeURIComponent(id)}`, {
        query: { force: true, v: false },
      })
    } catch (error) {
      if (!(error instanceof DockerError && error.status === 404)) throw error
    }
  }

  async start(run: RunContext) {
    const d = run.journal.driver
    const appId = str(d.app)!
    const name = str(d.name)!
    const newImage = str(d.newImage)!
    const release = run.journal.release!
    const old = await this.inspect(appId)
    // The container keeps the reference it was created with (Compose's
    // `image:`), now pointing at the new image, so `docker compose up`
    // later keeps this version.
    const tagged = taggedRef(str(d.ref) ?? "")
    let image = `${release.image.name}@${release.image.digest}`
    if (tagged) {
      d.tagged = true
      run.save()
      await this.api.call("POST", `/images/${newImage}/tag`, {
        query: { repo: tagged.repo, tag: tagged.tag },
      })
      image = `${tagged.repo}:${tagged.tag}`
    }
    if (nameOf(old) === name) {
      // A `-previous` an earlier update could not remove (its tidy-up gave
      // up) holds the name this one needs; it is an old, stopped app.
      const leftover = await this.inspectMaybe(`${name}${PREVIOUS}`)
      if (leftover && leftover.Id !== appId) {
        run.log(`removing ${name}${PREVIOUS}, left by an earlier update`)
        await this.removeIfThere(leftover.Id)
      }
      d.renamed = true
      run.save()
      await this.api.call("POST", `/containers/${appId}/rename`, {
        query: { name: `${name}${PREVIOUS}` },
      })
    }
    // A new container left by an interrupted attempt; never the old one.
    const stale = await this.inspectMaybe(name)
    if (stale && stale.Id !== appId) await this.removeIfThere(stale.Id)
    // Created with the restart policy still off (it was turned off on the
    // old one, whose HostConfig this copies); commit turns it back on.
    const created = await this.recreate(old, { name, image, imageId: newImage })
    d.newContainer = created
    run.save()
    await this.api.call("POST", `/containers/${created}/start`)
  }

  /**
   * A new container from `source`'s own configuration (Config without what
   * it inherited from its image, HostConfig, networks with their aliases)
   * with only the image changed. Returns its id; it is not started.
   */
  private async recreate(
    source: ContainerInspect,
    target: { name: string; image: string; imageId: string }
  ): Promise<string> {
    const own = ownConfig(source, await this.imageMaybe(source.Image))
    const labels = own.Labels as Record<string, string>
    if ("com.docker.compose.image" in labels)
      labels["com.docker.compose.image"] = target.imageId
    const mode = source.HostConfig.NetworkMode || "default"
    // The network Docker attaches at create on its own: the named one, or
    // `bridge` for the default mode. Host, none and another container's
    // namespace take no endpoints at all.
    const attached =
      mode === "default" || mode === "bridge"
        ? "bridge"
        : mode === "host" || mode === "none" || mode.startsWith("container:")
          ? null
          : mode
    const networks = Object.entries(source.NetworkSettings?.Networks ?? {})
    const primary =
      attached && attached !== "bridge"
        ? networks.find(([net]) => net === attached)
        : undefined
    const created = await this.api.call<{ Id: string }>(
      "POST",
      "/containers/create",
      {
        query: { name: target.name },
        body: {
          ...own,
          Image: target.image,
          HostConfig: source.HostConfig,
          NetworkingConfig: primary
            ? {
                EndpointsConfig: {
                  [primary[0]]: endpointCopy(primary[1], source.Id),
                },
              }
            : undefined,
        },
      }
    )
    // One network at create works on every API version; the rest join after.
    if (attached)
      for (const [net, endpoint] of networks) {
        if (net === attached || net === "host" || net === "none") continue
        await this.api.call(
          "POST",
          `/networks/${encodeURIComponent(net)}/connect`,
          {
            body: {
              Container: created.Id,
              EndpointConfig: endpointCopy(endpoint, source.Id),
            },
          }
        )
      }
    return created.Id
  }

  /** Runs the health script in a container: 0 healthy, 3 wrong version. */
  private async probe(
    container: string,
    version: string,
    loose: boolean
  ): Promise<number> {
    try {
      return await this.probeOnce(container, version, loose)
    } catch (error) {
      // Not running (yet, or any more): the caller looks at the state.
      if (error instanceof DockerError && error.status === 409) return 1
      throw error
    }
  }

  private async probeOnce(container: string, version: string, loose: boolean) {
    const exec = await this.api.call<{ Id: string }>(
      "POST",
      `/containers/${container}/exec`,
      {
        body: {
          Cmd: [
            "node",
            "-e",
            HEALTH_SCRIPT,
            version,
            ...(loose ? ["loose"] : []),
          ],
          AttachStdout: false,
          AttachStderr: false,
        },
      }
    )
    await this.api.call("POST", `/exec/${exec.Id}/start`, {
      body: { Detach: true, Tty: false },
    })
    for (let i = 0; i < 20; i++) {
      const info = await this.api.call<{
        Running: boolean
        ExitCode: number | null
      }>("GET", `/exec/${exec.Id}/json`)
      if (!info.Running && info.ExitCode !== null) return info.ExitCode
      await this.timings.sleep(500)
    }
    return 1
  }

  /**
   * Waits until the container answers its health check with `version`
   * (asking every `pollMs`), then watches it for `settleMs`: the same
   * process, never restarted, and answering again at the end.
   */
  private async waitHealthy(
    container: string,
    version: string,
    /**
     * The previous version after a rollback: it may predate the version in
     * the health answer, so an answer without one is enough.
     */
    loose = false
  ) {
    const { healthTimeoutMs, settleMs, pollMs, settlePollMs, sleep } =
      this.timings
    const deadline = Date.now() + healthTimeoutMs
    let first: ContainerInspect
    for (;;) {
      const info = await this.inspect(container)
      if (!info.State.Running)
        throw new Error(
          `the server stopped (exit code ${info.State.ExitCode ?? "unknown"})`
        )
      const code = await this.probe(container, version, loose)
      if (code === 3)
        throw new Error(`the server does not report version ${version}`)
      if (code === 0) {
        first = info
        break
      }
      if (Date.now() > deadline)
        throw new Error("the server did not answer in time")
      await sleep(pollMs)
    }
    for (let waited = 0; waited < settleMs; waited += settlePollMs) {
      await sleep(settlePollMs)
      const later = await this.inspect(container)
      if (
        !later.State.Running ||
        later.State.StartedAt !== first.State.StartedAt ||
        (later.RestartCount ?? 0) !== (first.RestartCount ?? 0)
      )
        throw new Error("the server restarted after it first answered")
    }
    if ((await this.probe(container, version, loose)) !== 0)
      throw new Error("the server stopped answering")
  }

  async health(run: RunContext) {
    const id = str(run.journal.driver.newContainer)!
    const info = await this.inspect(id)
    if (info.Image !== run.journal.driver.newImage)
      throw new Error("the new container does not run the new image")
    await this.waitHealthy(id, run.journal.to)
  }

  /** The image the last update installed, for the updater's own handover. */
  updatedImage: string | null = null

  async commit(run: RunContext) {
    const d = run.journal.driver
    const newContainer = str(d.newContainer)
    if (newContainer)
      await this.setRestartPolicy(newContainer, this.originalPolicy(run))
    const appId = str(d.app)
    if (appId) await this.removeIfThere(appId)
    this.updatedImage = str(d.newImage)
  }

  private originalPolicy(run: RunContext): unknown {
    const saved = str(run.journal.driver.restartPolicy)
    return saved ? JSON.parse(saved) : { Name: "unless-stopped" }
  }

  /** This run's data containers an interrupted updater left, running or not. */
  private async removeOneOffs(run: RunContext) {
    const list = await this.api.call<{ Id: string }[]>(
      "GET",
      "/containers/json",
      {
        query: {
          all: 1,
          filters: JSON.stringify({
            label: [`${ONE_OFF_LABEL}=${run.journal.id}`],
          }),
        },
      }
    )
    for (const { Id } of list) await this.removeIfThere(Id)
  }

  /**
   * Puts the previous version back, in an order that leaves something a
   * person (or `docker compose up`) can work with at every point: the new
   * container goes, the image reference and the old container's name come
   * back first, then the data, and only then the restart policy and the
   * start. A restore that fails leaves the old container under its own
   * name, stopped, its restart policy off.
   */
  async rollback(run: RunContext) {
    const d = run.journal.driver
    const appId = str(d.app)
    // Nothing was touched before the app was known (a failed pull).
    if (!appId) return
    const name = str(d.name)!
    const oldImage = str(d.oldImage)!
    const newImage = str(d.newImage)
    // 0. A backup or migration still running (the updater died during it)
    // must not write while the data is put back.
    await this.removeOneOffs(run)
    // 1. The new version's container goes, whatever id it got. A container
    // someone made by hand meanwhile (`docker compose up`) runs the old
    // image; it is left alone.
    let holder = await this.inspectMaybe(name)
    if (
      holder &&
      holder.Id !== appId &&
      (holder.Id === d.newContainer || holder.Image === newImage)
    ) {
      await this.removeIfThere(holder.Id)
      holder = null
    }
    if (str(d.newContainer) && d.newContainer !== holder?.Id)
      await this.removeIfThere(str(d.newContainer)!)
    // 2. The image reference goes back to the old image.
    const tagged = taggedRef(str(d.ref) ?? "")
    if (d.tagged && tagged)
      await this.api.call("POST", `/images/${oldImage}/tag`, {
        query: { repo: tagged.repo, tag: tagged.tag },
      })
    // 3. Which container will run the old version: ours, or one made by
    // hand in its place.
    const old = await this.inspectMaybe(appId)
    let target: string | null = old?.Id ?? null
    if (old && holder && holder.Id !== appId) {
      // Ours is still there: the one made by hand goes.
      await this.removeIfThere(holder.Id)
      holder = null
    }
    if (!old && holder) {
      if (holder.Image !== oldImage) {
        // Not ours to start, nor to leave serving half-migrated data.
        await this.setRestartPolicy(holder.Id, { Name: "no" })
        if (holder.State.Running) await this.stopContainer(holder.Id)
        throw new Error(
          `a container of another image took the app's name (${name}) during the rollback; the updater stopped it and does not start it on the app's data`
        )
      }
      target = holder.Id
      run.journal.note =
        "The previous container had been replaced outside the updater; the server runs again in the one that replaced it"
      run.save()
    }
    // 4. Stopped (a reboot or a person may have started it), under its own
    // name, before the data goes back.
    if (target) {
      const info = await this.inspect(target)
      if (info.State.Running && (d.stopped || target !== appId)) {
        if (target !== appId)
          await this.setRestartPolicy(target, { Name: "no" })
        await this.stopContainer(target)
      }
      if (nameOf(info) !== name)
        await this.api.call("POST", `/containers/${target}/rename`, {
          query: { name },
        })
    }
    // 5. The data from the backup, by the old version's own CLI.
    if (d.dataTouched && !d.restored) {
      const backup = run.journal.backup
      if (!backup) throw new Error("no backup to restore the data from")
      const { stdout } = await this.dataStep(run, "restore", "oldImage", [
        "restore",
        backup,
        "--yes",
      ])
      run.journal.replaced = stdout.trim().split("\n").at(-1)?.trim() || null
      d.restored = true
      run.save()
    }
    // 6. No container at all: one from the configuration saved before the
    // update began.
    if (!target) {
      const saved = str(d.appSpec)
      if (!saved) throw new Error("the previous container is gone")
      const spec = JSON.parse(saved) as ContainerInspect
      target = await this.recreate(
        {
          ...spec,
          HostConfig: { ...spec.HostConfig, RestartPolicy: { Name: "no" } },
        },
        { name, image: str(d.ref) ?? oldImage, imageId: oldImage }
      )
      run.journal.note =
        "The previous container had been removed; the updater made it again from its configuration"
      run.save()
    }
    // 7. Its restart policy back, running, answering.
    if (d.stopped || target !== appId) {
      await this.setRestartPolicy(target, this.originalPolicy(run))
      const info = await this.inspect(target)
      if (!info.State.Running)
        await this.api.call("POST", `/containers/${target}/start`)
      await this.waitHealthy(target, run.journal.from, true)
    }
  }

  /** Nothing to release after a failed run: the containers stay for a person. */
  async afterFailure(_run: RunContext) {}

  /**
   * Leaves `.update-failed` in the data directory, written by a one-off
   * container of the old image as the app's user (this sidecar only reads
   * the data). The app container stays stopped, its restart policy off.
   */
  async markFailed(run: RunContext, message: string) {
    if (!str(run.journal.driver.app)) return
    const script =
      "require('fs').writeFileSync(require('path').join(process.env.DUES_DATA_DIR||'/data',process.argv[1]),process.argv[2],{mode:0o600})"
    await this.oneOff(run, "mark-failed", "oldImage", [
      "node",
      "-e",
      script,
      UPDATE_FAILED_MARKER,
      failedMarker(run.journal, message),
    ])
  }

  /**
   * After an update, replaces this updater with one of the new image, so
   * new keys and protocol fixes reach Docker installs too. This container
   * is renamed `<name>-previous`, a new one is created from its own
   * configuration and started, and the lock is handed over. The new one
   * has `handoverMs` to show it is alive (`ready`, from its updater.json),
   * then removes this one. If it does not, whoever holds the lock at the
   * deadline has won: the new one, or this one, which then removes it and
   * takes its name back. Returns true when the new one took over: this
   * process should then do nothing but watch it. Throws HandoverError when
   * it cannot put things back: the process should exit, and Docker's
   * restart brings it to `settleHandover`.
   */
  async handOver(options: {
    newImage: string
    unlock: () => void
    tryLock: () => boolean
    ready: (since: number) => boolean
  }): Promise<boolean> {
    const { log } = this.options
    const self = await this.inspect(this.options.self)
    if (self.Image === options.newImage) return false
    const ref = self.Config.Image
    const current = await this.imageMaybe(ref)
    if (current?.Id !== options.newImage) {
      log(`${ref} is not the new version; the updater keeps its own`)
      return false
    }
    const name = nameOf(self)
    const putBack = async (successor: string | null) => {
      try {
        if (successor) await this.removeIfThere(successor)
        await this.api.call("POST", `/containers/${self.Id}/rename`, {
          query: { name },
        })
      } catch (error) {
        throw new HandoverError(
          `could not take the updater back after a failed handover: ${(error as Error).message}`,
          { cause: error }
        )
      }
    }
    const stale = await this.inspectMaybe(`${name}${PREVIOUS}`)
    if (stale && stale.Id !== self.Id) await this.removeIfThere(stale.Id)
    await this.api.call("POST", `/containers/${self.Id}/rename`, {
      query: { name: `${name}${PREVIOUS}` },
    })
    let successor: string | null = null
    try {
      successor = await this.recreate(self, {
        name,
        image: ref,
        imageId: options.newImage,
      })
    } catch (error) {
      log(`could not create the new updater: ${(error as Error).message}`)
      await putBack(successor)
      return false
    }
    const since = Date.now()
    options.unlock()
    try {
      await this.api.call("POST", `/containers/${successor}/start`)
      const deadline = since + this.timings.handoverMs
      while (Date.now() <= deadline) {
        if (options.ready(since)) {
          log("the updater of the new version took over")
          return true
        }
        const info = await this.inspectMaybe(successor)
        if (!info?.State.Running) break
        await this.timings.sleep(2_000)
      }
    } catch (error) {
      log(`could not start the new updater: ${(error as Error).message}`)
    }
    // Whoever holds the lock now has won; a new updater that took it is
    // working and must not be killed.
    if (!options.tryLock()) {
      log("the updater of the new version holds the lock; it took over")
      return true
    }
    log("the updater of the new version did not start; keeping this one")
    await putBack(successor)
    return false
  }

  /** Whether the updater that took over from this one is still running. */
  async successorRunning(): Promise<boolean> {
    const self = await this.inspect(this.options.self)
    const base = nameOf(self).replace(new RegExp(`${PREVIOUS}$`), "")
    const successor = await this.inspectMaybe(base)
    return !!successor && successor.Id !== self.Id && successor.State.Running
  }

  /**
   * On start, before taking the lock: an old updater left as `-previous`
   * waits while its successor runs (false: do nothing until removed), or
   * takes its name back when there is none.
   */
  async settleHandover(): Promise<boolean> {
    const self = await this.inspect(this.options.self)
    const name = nameOf(self)
    if (!name.endsWith(PREVIOUS)) return true
    const base = name.slice(0, -PREVIOUS.length)
    const successor = await this.inspectMaybe(base)
    if (successor?.State.Running) return false
    if (successor) await this.removeIfThere(successor.Id)
    await this.api.call("POST", `/containers/${self.Id}/rename`, {
      query: { name: base },
    })
    return true
  }

  /**
   * Once this updater holds the lock and has announced itself: removes the
   * one it replaced, which until then could still take over again.
   */
  async removePredecessor() {
    const self = await this.inspect(this.options.self)
    const previous = await this.inspectMaybe(`${nameOf(self)}${PREVIOUS}`)
    const label = "com.docker.compose.service"
    if (
      previous &&
      previous.Id !== self.Id &&
      previous.Config.Labels?.[label] === self.Config.Labels?.[label]
    ) {
      this.options.log("removing the updater this one replaced")
      await this.removeIfThere(previous.Id)
    }
  }
}

function pullError(line: string): string | null {
  if (!line.trim()) return null
  try {
    const event = JSON.parse(line) as {
      error?: string
      errorDetail?: { message?: string }
    }
    return event.error ?? event.errorDetail?.message ?? null
  } catch {
    return null
  }
}
