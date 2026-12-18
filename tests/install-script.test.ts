import { spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const SCRIPT = resolve("deploy/install.sh")
const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function tempDir() {
  const d = mkdtempSync(join(tmpdir(), "dues-install-"))
  dirs.push(d)
  return d
}

function runHelper(snippet: string, env: Record<string, string> = {}) {
  return spawnSync("bash", ["-c", `source "$INSTALL_SCRIPT"\n${snippet}`], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      ...env,
      INSTALL_SCRIPT: SCRIPT,
    },
  })
}

function writeStub(dir: string, name: string, body: string) {
  const path = join(dir, name)
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}

describe("deploy/install.sh helpers", () => {
  it("passes bash syntax check", () => {
    const res = spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" })
    expect(res.status).toBe(0)
    expect(res.stderr).toBe("")
  })

  it("appends /usr/sbin and /sbin to PATH without duplicating", () => {
    const missing = runHelper(
      'PATH="/usr/bin:/bin"; ensure_sbin_path; printf "%s" "$PATH"'
    )
    expect(missing.status).toBe(0)
    expect(missing.stdout).toBe("/usr/bin:/bin:/usr/sbin:/sbin")

    const present = runHelper(
      'PATH="/usr/sbin:/usr/bin:/sbin:/bin"; ensure_sbin_path; printf "%s" "$PATH"'
    )
    expect(present.status).toBe(0)
    expect(present.stdout).toBe("/usr/sbin:/usr/bin:/sbin:/bin")
  })

  it("normalizes trailing slashes in data directory paths", () => {
    const res = runHelper(
      'normalize_data_dir "/var/lib/dues/"\nnormalize_data_dir "/srv/dues///"\nnormalize_data_dir "/"'
    )
    expect(res.status).toBe(0)
    expect(res.stdout).toBe("/var/lib/dues\n/srv/dues\n/\n")
  })

  it("accepts valid DUES_DATA_DIR locations outside protected home paths", () => {
    for (const dir of [
      "/var/lib/dues",
      "/var/lib/dues/",
      "/srv/dues",
      "/mnt/data/dues",
      "/home-data/dues",
      "/root-data/dues",
    ]) {
      const res = runHelper(`validate_data_dir ${JSON.stringify(dir)}`)
      expect(res.status, dir).toBe(0)
    }
  })

  it("rejects DUES_DATA_DIR under /home, /root, /run/user, relative paths, / and ..", () => {
    for (const dir of [
      "/home",
      "/home/alice/dues",
      "/root",
      "/root/dues",
      "/run/user/1000/dues",
    ]) {
      const res = runHelper(`validate_data_dir ${JSON.stringify(dir)}`)
      expect(res.status, dir).toBe(1)
      expect(res.stderr, dir).toContain("ProtectHome=true")
    }

    for (const bad of ["relative/dues", "/", "/srv/../home/alice/dues"]) {
      const res = runHelper(`validate_data_dir ${JSON.stringify(bad)}`)
      expect(res.status, bad).toBe(1)
    }
  })

  it("picks the first existing executable nologin shell", () => {
    const dir = tempDir()
    const nonExec = join(dir, "nologin-noexec")
    writeFileSync(nonExec, "#!/bin/sh\n")
    chmodSync(nonExec, 0o644)
    const execShell = writeStub(dir, "nologin-ok", "exit 1")

    const res = runHelper(
      `pick_nologin_shell "${join(dir, "missing")}" "${nonExec}" "${execShell}" "/bin/false"`
    )
    expect(res.status).toBe(0)
    expect(res.stdout.trim()).toBe(execShell)

    const fallback = runHelper(
      `pick_nologin_shell "${join(dir, "missing")}" "${nonExec}"`
    )
    expect(fallback.status).toBe(0)
    expect(fallback.stdout.trim()).toBe("/bin/false")
  })

  it("creates missing group and user with -g dues, and handles an existing dues group", () => {
    const dir = tempDir()
    const bin = join(dir, "bin")
    const log = join(dir, "calls.log")
    mkdirSync(bin)

    writeStub(bin, "id", "exit 1")
    writeStub(bin, "groupadd", `echo "groupadd $*" >> "${log}"`)
    writeStub(bin, "useradd", `echo "useradd $*" >> "${log}"`)

    // Neither group nor user exists
    writeStub(bin, "getent", "exit 2")
    const bothMissing = runHelper('ensure_service_user "/var/lib/dues"', {
      PATH: `${bin}:/usr/bin:/bin`,
    })
    expect(bothMissing.status).toBe(0)
    const firstLines = readFileSync(log, "utf8").trim().split("\n")
    expect(firstLines[0]).toBe("groupadd --system dues")
    expect(firstLines[1]).toMatch(
      /^useradd --system -g dues --home-dir \/var\/lib\/dues --shell \S+ dues$/
    )
    expect(firstLines[1]).not.toContain("--user-group")

    // Group exists, user does not
    writeFileSync(log, "")
    writeStub(bin, "getent", "exit 0")
    const groupExists = runHelper('ensure_service_user "/srv/dues"', {
      PATH: `${bin}:/usr/bin:/bin`,
    })
    expect(groupExists.status).toBe(0)
    const secondLines = readFileSync(log, "utf8").trim().split("\n")
    expect(secondLines).toHaveLength(1)
    expect(secondLines[0]).toMatch(
      /^useradd --system -g dues --home-dir \/srv\/dues --shell \S+ dues$/
    )
  })

  it("anchors Node tarball matching at end of line and handles no match without set -e exit", () => {
    const dir = tempDir()
    const sums = join(dir, "SHASUMS256.txt")
    writeFileSync(
      sums,
      [
        "aaa  node-v24.1.0-linux-x64.tar.xz.asc",
        "bbb  node-v24.1.0-linux-x64.tar.xz",
        "ccc  node-v24.1.0-linux-arm64.tar.xz",
      ].join("\n") + "\n"
    )

    const x64 = runHelper(`node_tarball x64 "${sums}"`)
    expect(x64.status).toBe(0)
    expect(x64.stdout.trim()).toBe("node-v24.1.0-linux-x64.tar.xz")

    const arm64 = runHelper(`node_tarball arm64 "${sums}"`)
    expect(arm64.status).toBe(0)
    expect(arm64.stdout.trim()).toBe("node-v24.1.0-linux-arm64.tar.xz")

    const onlyAsc = join(dir, "SHASUMS256-asc.txt")
    writeFileSync(onlyAsc, "aaa  node-v24.1.0-linux-x64.tar.xz.asc\n")
    const noMatch = runHelper(
      `file=$(node_tarball x64 "${onlyAsc}"); printf "file=<%s>" "$file"`
    )
    expect(noMatch.status).toBe(0)
    expect(noMatch.stdout).toBe("file=<>")
  })

  it("runs restorecon -R only when SELinux is enabled", () => {
    const dir = tempDir()
    const bin = join(dir, "bin")
    const log = join(dir, "restorecon.log")
    mkdirSync(bin)

    writeStub(bin, "restorecon", `echo "restorecon $*" >> "${log}"`)
    writeStub(bin, "selinuxenabled", "exit 0")
    const enabled = runHelper('restore_selinux_context "/opt/dues"', {
      PATH: `${bin}:/usr/bin:/bin`,
    })
    expect(enabled.status).toBe(0)
    expect(readFileSync(log, "utf8").trim()).toBe("restorecon -R /opt/dues")

    writeFileSync(log, "")
    writeStub(bin, "selinuxenabled", "exit 1")
    const disabled = runHelper('restore_selinux_context "/opt/dues"', {
      PATH: `${bin}:/usr/bin:/bin`,
    })
    expect(disabled.status).toBe(0)
    expect(readFileSync(log, "utf8")).toBe("")
  })
})
