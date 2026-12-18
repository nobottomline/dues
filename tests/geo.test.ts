import { expect, it, onTestFinished } from "vitest"
import { Geo } from "../server/geo"

// Without a readable database, public addresses get no answer (so they are
// looked up again later), private ones are known to have no place.
it("does not remember an address as unknown when the database is missing", async () => {
  const geo = new Geo({
    database: "/nonexistent/dues.mmdb",
    cloudflareHeaders: false,
  })
  const found = await geo.lookup(["77.88.8.8", "192.168.1.5", "::1"])
  expect(found.has("77.88.8.8")).toBe(false)
  expect(found.get("192.168.1.5")).toBeNull()
  expect(found.get("::1")).toBeNull()
  expect(await geo.source()).toBeNull()
})

it("trusts Cloudflare's location headers only when told to", () => {
  const headers = new Headers({ "cf-ipcountry": "de", "cf-ipcity": "Berlin" })
  expect(
    new Geo({ database: undefined, cloudflareHeaders: false }).fromHeaders(
      headers
    )
  ).toBeNull()
  expect(
    new Geo({ database: undefined, cloudflareHeaders: true }).fromHeaders(
      headers
    )
  ).toEqual({ country: "DE", city: { en: "Berlin" } })
})

it("names the licence from the database type, not from data that mentions it", async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const dir = mkdtempSync(join(tmpdir(), "dues-geo-"))
  // The dir goes away even when an assertion fails.
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const meta = (type: string) =>
    Buffer.concat([
      // Data that happens to contain another vendor's name.
      Buffer.from("city DBIP-City-Lite somewhere"),
      Buffer.from("\xab\xcd\xefMaxMind.com", "latin1"),
      Buffer.from([0xe1, 0x40 | 13]),
      Buffer.from("database_type"),
      Buffer.from([0x40 | type.length]),
      Buffer.from(type),
    ])
  const geolite = join(dir, "geolite.mmdb")
  writeFileSync(geolite, meta("GeoLite2-City"))
  const dbip = join(dir, "dbip.mmdb")
  writeFileSync(dbip, meta("DBIP-City-Lite"))
  const of = (database: string) =>
    new Geo({ database, cloudflareHeaders: false }).source()
  expect((await of(geolite))?.attribution).toMatch(/MaxMind/)
  expect((await of(dbip))?.attribution).toMatch(/DB-IP/)
})
