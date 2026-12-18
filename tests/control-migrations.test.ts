import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { createControlDb, runControlMigrations } from "../server/db/client"

const migrations = join(process.cwd(), "drizzle-control")
const journal = JSON.parse(
  readFileSync(join(migrations, "meta", "_journal.json"), "utf8")
) as { entries: { tag: string; when: number }[] }

it.each(["0006_notify_zone_auto", "0007_calendar"])(
  "upgrades a control database from %s without losing settings or calendar links",
  (tag) => {
    const dir = mkdtempSync(join(tmpdir(), "dues-control-upgrade-"))
    const { db, sqlite } = createControlDb(":memory:")

    try {
      const last = journal.entries.findIndex((entry) => entry.tag === tag)
      expect(last).toBeGreaterThanOrEqual(0)
      const entries = journal.entries.slice(0, last + 1)
      mkdirSync(join(dir, "meta"))
      writeFileSync(
        join(dir, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries })
      )
      for (const { tag } of entries)
        copyFileSync(join(migrations, `${tag}.sql`), join(dir, `${tag}.sql`))
      runControlMigrations(db, dir)

      sqlite
        .prepare(
          "INSERT INTO notification_prefs (user_id, hour, time_zone, time_zone_auto) VALUES ('user', 23, 'Europe/Istanbul', 0)"
        )
        .run()
      if (tag === "0007_calendar") {
        sqlite.exec(`
          INSERT INTO workspaces (id, name) VALUES ('work', 'Test');
          INSERT INTO memberships (workspace_id, user_id, role) VALUES ('work', 'user', 'owner');
          INSERT INTO calendar_feeds (user_id, workspace_id, hash) VALUES ('user', 'work', 'feed-hash');
        `)
      }

      runControlMigrations(db, migrations)
      runControlMigrations(db, migrations)

      expect(
        sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE name IN ('calendar_feeds', 'notification_channels') ORDER BY name"
          )
          .pluck()
          .all()
      ).toEqual(["calendar_feeds", "notification_channels"])
      expect(
        sqlite
          .prepare(
            "SELECT hour, time_zone, time_zone_auto FROM notification_prefs WHERE user_id = 'user'"
          )
          .get()
      ).toEqual({ hour: 23, time_zone: "Europe/Istanbul", time_zone_auto: 0 })
      if (tag === "0007_calendar") {
        expect(
          sqlite.prepare("SELECT hash FROM calendar_feeds").pluck().get()
        ).toBe("feed-hash")
      }
      expect(
        sqlite
          .prepare("SELECT created_at FROM __control_migrations ORDER BY id")
          .pluck()
          .all()
      ).toEqual(journal.entries.map((entry) => entry.when))
    } finally {
      sqlite.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
)
