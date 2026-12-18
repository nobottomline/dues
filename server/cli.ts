/**
 * Operator commands, run on the host next to the data directory:
 *
 *   dues-cli create-owner [name] [--username name]
 *                                        (first account, a server admin;
 *                                         password read from stdin)
 *   dues-cli reset-password [username]  (new password read from stdin;
 *                                         signs out every session, removes
 *                                         passkeys, and stops the account's
 *                                         automation tokens and pending
 *                                         links)
 *   dues-cli users | workspaces
 *   dues-cli invite [--days 7]           (a link that creates an account)
 *   dues-cli backup [--out <dir>] [--name <name>] [--offline]
 *                                        (consistent copies of every
 *                                         database in <data>/backups or the
 *                                         chosen directory, as dues-<day> or
 *                                         <name>; prints the set's path.
 *                                         --offline: with the server
 *                                         stopped, whole-file copies)
 *   dues-cli migrate                     (with the server stopped: migrates
 *                                         the control database and every
 *                                         ledger now, checking what changed)
 *   dues-cli restore <backup-dir> [--yes]
 *                                        (puts a backup in place of the
 *                                         databases, server stopped; the
 *                                         replaced ones move to
 *                                         <data>/update/replaced-<time>.
 *                                         Without --yes, only says what it
 *                                         would do)
 *
 * Ledger commands act on one workspace: the only one, or `--workspace
 * <id or name>`.
 *
 *   dues-cli import <file.json> [--apply]
 *   dues-cli export [file.json]
 *   dues-cli rematch                       (re-applies rules and matching)
 *   dues-cli statements <file>... [--rules rules.json] [--dry-run]
 *                                        (imports bank statements; rules are
 *                                         added first, `party:<name>` resolves
 *                                         a payer by name)
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { workspaces as workspaceTable } from "./db/control-schema"
import { AUTH_SECRET_FILE, backup, checkBackupName } from "./maintenance"
import { persistentSecret } from "./secrets"
import type { Server } from "./server"
import { ruleInput } from "../shared/spending"

const USAGE =
  "Commands: create-owner [name] [--username u] | reset-password [username] | users | workspaces | invite [--days n] | backup [--out dir] [--name name] [--offline] | migrate | restore <backup-dir> [--yes] | import <file> [--apply] | export [file] | statements <file>... [--rules file] | rematch   (ledger commands take --workspace <id or name>)"

const KNOWN_COMMANDS = new Set([
  "create-owner",
  "reset-password",
  "users",
  "workspaces",
  "invite",
  "backup",
  "migrate",
  "restore",
  "import",
  "export",
  "statements",
  "rematch",
])

/** Takes `--name value` out of the arguments. */
function option(args: string[], name: string): string | null {
  const at = args.indexOf(name)
  if (at < 0) return null
  const value = args[at + 1]
  if (!value) throw new Error(`${name} needs a value`)
  args.splice(at, 2)
  return value
}

const NO_WORKSPACES =
  "No workspaces in this data directory yet: create the owner with create-owner, which makes the first one"

function pickWorkspace(server: Server, wanted: string | null) {
  const all = server.db.select().from(workspaceTable).all()
  const found = wanted
    ? all.filter(
        (w) => w.id === wanted || w.name.toLowerCase() === wanted.toLowerCase()
      )
    : all
  if (all.length === 0) throw new Error(NO_WORKSPACES)
  if (found.length !== 1)
    throw new Error(
      `${wanted ? `No single workspace matches "${wanted}"` : "Several workspaces"}: use --workspace with one of\n` +
        all.map((w) => `  ${w.id}  ${w.name}`).join("\n")
    )
  return server.workspaces.ledger(found[0].id)
}

/**
 * `cli migrate`: the whole data directory to this process (a newer
 * version's migrations must not change the schema under a running older
 * server), SQLite's temporary files in the data directory rather than a
 * memory-backed /tmp.
 */
async function migrate() {
  const [{ env }, { openServer }, dataDir, maintenance] = await Promise.all([
    import("./env"),
    import("./server"),
    import("./data-dir"),
    import("./maintenance"),
  ])
  let tempDir: string | null = null
  if (!process.env.SQLITE_TMPDIR) {
    tempDir = join(env.dataDir, "update", "tmp")
    mkdirSync(tempDir, { recursive: true, mode: 0o700 })
    process.env.SQLITE_TMPDIR = tempDir
  }
  try {
    await dataDir.withDataLock(env.dataDir, async () => {
      dataDir.assertOpenable(env.dataDir)
      dataDir.assertAlone(env.dataDir)
      const before = maintenance.controlMigrationMark(env.dataDir)
      const server = await openServer({
        dataDir: env.dataDir,
        migrationsDir: env.migrationsDir,
        controlMigrationsDir: env.controlMigrationsDir,
        authSecret:
          env.authSecret ?? persistentSecret(env.dataDir, AUTH_SECRET_FILE),
        channelsKey: env.channelsKey,
      })
      try {
        const { ledgers, migrated } = maintenance.migrateAll(
          server,
          before,
          (line) => console.error(line)
        )
        console.log(
          `Every database is current: ${migrated} of ${plural(ledgers, "ledger")} migrated.`
        )
      } finally {
        server.close()
      }
    })
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  }
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

async function readSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const chunks: Buffer[] = []
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks).toString("utf8").trim()
  }
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  })
  const muted = rl as unknown as { _writeToOutput: (s: string) => void }
  process.stdout.write(prompt)
  muted._writeToOutput = () => {}
  const answer = await new Promise<string>((resolve) =>
    rl.question("", resolve)
  )
  rl.close()
  process.stdout.write("\n")
  return answer.trim()
}

/** The first active admin, whom server commands act as. */
function firstAdmin(server: Server) {
  const admin = server.sqlite
    .prepare(
      `select id from auth_users where role = 'admin' and "disabledAt" is null order by "createdAt" limit 1`
    )
    .get() as { id: string } | undefined
  if (!admin) throw new Error("No active admin yet")
  return admin
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (
    !command ||
    command === "--help" ||
    command === "-h" ||
    command === "help"
  ) {
    console.log(USAGE)
    return
  }
  if (!KNOWN_COMMANDS.has(command)) {
    console.log(USAGE)
    process.exitCode = 1
    return
  }
  const wanted = option(args, "--workspace")

  if (command === "backup") {
    const outDir = option(args, "--out")
    const name = option(args, "--name")
    const offline = args.includes("--offline")
    if (name) checkBackupName(name)
    const dataDir = resolve(process.env.DUES_DATA_DIR ?? "./data")
    // The path alone, as the last line: the updater reads it.
    console.log(await backup(dataDir, { outDir, name, offline }))
    return
  }

  if (command === "migrate") {
    await migrate()
    return
  }

  if (command === "restore") {
    const apply = args.includes("--yes")
    const [backupDir, ...extra] = args.filter((a) => a !== "--yes")
    if (!backupDir || extra.length)
      throw new Error("Usage: restore <backup-dir> [--yes]")
    const [{ env }, { planRestore, restore }] = await Promise.all([
      import("./env"),
      import("./maintenance"),
    ])
    const plan = planRestore(env.dataDir, backupDir, env)
    const what = `dues.db and ${plural(plan.workspaces.length, "ledger")}`
    if (!apply) {
      console.log(
        [
          `Would restore ${what} from ${plan.source} into ${env.dataDir}.`,
          plan.replaces.length
            ? `The current ${plan.replaces.map((e) => (e === "workspaces" ? "workspaces/" : e)).join(", ")} would move to ${resolve(env.dataDir, "update")}/replaced-<time>.`
            : "The data directory has no databases to replace.",
          ...plan.keys.map(
            (key) => `${key} would be copied from the backup (it is missing).`
          ),
          "Nothing changed. Stop the server and run again with --yes to restore.",
        ].join("\n")
      )
      return
    }
    const replaced = await restore(env.dataDir, plan, (line) =>
      console.error(line)
    )
    console.error(`restored ${what} from ${plan.source}`)
    console.log(replaced)
    return
  }

  // Validate command arguments before opening/creating the data directory.
  let inviteDays: number | undefined
  let createUsername: string | undefined
  let statementsDryRun = false
  let statementsRulesFile: string | null = null
  let statementsFiles: string[] = []
  if (command === "create-owner") {
    createUsername = option(args, "--username") ?? undefined
  } else if (command === "invite") {
    inviteDays = Number(option(args, "--days") ?? 7)
    if (!Number.isInteger(inviteDays) || inviteDays < 1 || inviteDays > 30)
      throw new Error("--days must be a whole number from 1 to 30")
  } else if (command === "import") {
    if (!args[0]) throw new Error("Usage: import <file.json> [--apply]")
  } else if (command === "statements") {
    statementsDryRun = args.includes("--dry-run")
    const rest = args.filter((a) => a !== "--dry-run")
    statementsRulesFile = option(rest, "--rules")
    statementsFiles = rest
    if (!statementsFiles.length)
      throw new Error(
        "Usage: statements <file>... [--rules rules.json] [--dry-run]"
      )
  }

  const [{ env }, { openServer }] = await Promise.all([
    import("./env"),
    import("./server"),
  ])
  const server = await openServer({
    dataDir: env.dataDir,
    migrationsDir: env.migrationsDir,
    controlMigrationsDir: env.controlMigrationsDir,
    authSecret:
      env.authSecret ?? persistentSecret(env.dataDir, AUTH_SECRET_FILE),
    channelsKey: env.channelsKey,
  })
  try {
    await run(server, command, args, wanted, {
      baseUrl: env.baseUrl,
      inviteDays,
      createUsername,
      statementsDryRun,
      statementsRulesFile,
      statementsFiles,
    })
  } finally {
    // Also when a command fails: the databases close cleanly.
    server.close()
  }
}

async function run(
  server: Server,
  command: string,
  args: string[],
  wanted: string | null,
  parsed: {
    baseUrl: string
    inviteDays?: number
    createUsername?: string
    statementsDryRun: boolean
    statementsRulesFile: string | null
    statementsFiles: string[]
  }
) {
  const { auth, control } = server
  const ledger = () => pickWorkspace(server, wanted)

  switch (command) {
    case "reset-password": {
      const { userToReset } = await import("./auth")
      const password = await readSecret("New password: ")
      await control.resetPassword(
        await userToReset(auth, args[0] ?? null),
        password
      )
      console.log(
        [
          "Password updated.",
          "All sessions are signed out and passkeys removed.",
          "Automation tokens and pending links the account made are revoked.",
          "Browser reminders are stopped, reminder channels paused and calendar links revoked.",
        ].join(" ")
      )
      break
    }
    case "create-owner": {
      const { createOwner } = await import("./auth")
      const [name = ""] = args
      const user = await createOwner(auth, {
        name,
        username: parsed.createUsername,
        password: await readSecret("Password: "),
      })
      if (control.adoptOrphans(user.id).length === 0)
        control.createWorkspace(user.id, name || user.name)
      console.log(`Admin "${user.username}" created with a workspace.`)
      break
    }
    case "users": {
      for (const u of control.users(firstAdmin(server).id))
        console.log(
          `${u.username ?? "-"}\t${u.name}\t${u.role}${u.disabled ? " (blocked)" : ""}\t${u.workspaces} workspace(s)`
        )
      break
    }
    case "workspaces": {
      const all = server.db.select().from(workspaceTable).all()
      // Said on stderr: the listing itself stays empty for scripts.
      if (!all.length) console.error(NO_WORKSPACES)
      for (const w of all)
        console.log(
          `${w.id}\t${w.name}\t${control
            .membersOf(w.id)
            .map((m) => `${m.username}:${m.role}`)
            .join(", ")}`
        )
      break
    }
    case "invite": {
      const admin = firstAdmin(server)
      // A link lives up to 30 days, as one made in the app.
      const invite = control.createInvite(admin.id, {
        kind: "account",
        days: parsed.inviteDays ?? 7,
      })
      console.log(
        `${parsed.baseUrl}/invite#${invite.token}\n(expires ${invite.expiresAt})`
      )
      break
    }
    case "import": {
      const { importLedger, ledgerDocument } = await import("./transfer")
      const [file, flag] = args
      const doc = ledgerDocument.parse(JSON.parse(readFileSync(file, "utf8")))
      const report = importLedger(ledger().store, doc, {
        dryRun: flag !== "--apply",
      })
      console.log(JSON.stringify(report, null, 2))
      if (report.errors.length) process.exitCode = 1
      else if (report.dryRun)
        console.log("Dry run only. Re-run with --apply to write.")
      break
    }
    case "export": {
      const { exportLedger } = await import("./transfer")
      const json = JSON.stringify(exportLedger(ledger().store), null, 2)
      if (args[0]) writeFileSync(args[0], json, { mode: 0o600 })
      else process.stdout.write(json + "\n")
      break
    }
    case "statements": {
      const { store, spending } = ledger()
      // What each file would do, without writing anything.
      if (parsed.statementsDryRun) {
        const accounts = new Map(
          spending.listAccounts().map((a) => [a.id, a.name])
        )
        for (const file of parsed.statementsFiles) {
          const preview = await spending.previewImport(
            new Uint8Array(readFileSync(file))
          )
          console.log(`${file.split("/").pop()} (${preview.format})`)
          for (const g of preview.groups)
            console.log(
              `  ${g.name} -> ${g.accountId ? accounts.get(g.accountId) : "new account"}: ${g.rows} lines, ${g.newRows} new, ${g.handRows} join hand lines, ${g.rows - g.newRows - g.handRows} already here${g.alreadyImported ? " (file already imported)" : ""}`
            )
        }
        break
      }
      if (parsed.statementsRulesFile) {
        const existing = new Set(
          spending
            .listRules()
            .map((r) => `${r.field}|${r.op}|${r.value}|${r.direction}`)
        )
        for (const raw of JSON.parse(
          readFileSync(parsed.statementsRulesFile, "utf8")
        ) as Record<string, unknown>[]) {
          const partyName =
            typeof raw.partyId === "string" && raw.partyId.startsWith("party:")
              ? raw.partyId.slice(6)
              : null
          const party = partyName
            ? store
                .listParties()
                .find((p) => p.name.toLowerCase() === partyName.toLowerCase())
            : undefined
          if (partyName && !party)
            throw new Error(`Unknown payer: ${partyName}`)
          const rule = ruleInput.parse({
            ...raw,
            partyId: party ? party.id : (raw.partyId ?? null),
          })
          if (
            existing.has(
              `${rule.field}|${rule.op}|${rule.value}|${rule.direction}`
            )
          )
            continue
          spending.createRule(rule, false)
        }
        spending.reclassify()
      }
      for (const file of parsed.statementsFiles) {
        const result = await spending.commitImport(
          new Uint8Array(readFileSync(file)),
          file.split("/").pop() ?? null,
          {}
        )
        const added = result.batches.reduce((sum, b) => sum + b.rowsNew, 0)
        console.log(
          `${file}: ${added} new lines, ${result.transfersPaired} transfers paired, ${result.paymentsMatched} subscription charges matched`
        )
      }
      break
    }
    case "rematch": {
      // Re-applies rules and matching to every statement line (after an upgrade).
      const result = ledger().spending.match()
      console.log(
        `${result.transfersPaired} transfers paired, ${result.paymentsMatched} subscription charges matched`
      )
      break
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
