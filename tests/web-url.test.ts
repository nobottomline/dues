import { describe, expect, it } from "vitest"
import { createDb, runMigrations } from "../server/db/client"
import { Store } from "../server/store"
import { exportLedger, importLedger, ledgerDocument } from "../server/transfer"
import {
  accountInput,
  paymentInput,
  serviceInput,
  servicePatch,
} from "../shared/domain"
import { loadBrandIcons, matchBrandIcon } from "../server/icons"
import {
  punycodeLabel,
  webLink,
  webUrl,
  webUrlProblem,
} from "../shared/web-url"

// Links people store are opened from the app: only web addresses, from
// forms, agents and backups alike. Invented services only.

describe("web addresses", () => {
  it("takes http and https, and a bare domain as https", () => {
    expect(webUrl("https://example.com/plan")).toBe("https://example.com/plan")
    expect(webUrl("  http://example.com ")).toBe("http://example.com")
    expect(webUrl("example.com")).toBe("https://example.com")
    expect(webUrl("example.com:8443/billing")).toBe(
      "https://example.com:8443/billing"
    )
    expect(webUrl("localhost:3000")).toBe("https://localhost:3000")
    expect(webUrl("http://[2001:DB8::1]:8080/a")).toBe(
      "http://[2001:db8::1]:8080/a"
    )
  })

  it("stores the address as typed, normalising only its start", () => {
    expect(webUrl("HTTPS://Example.COM:443/Plan?a=1#top")).toBe(
      "https://example.com:443/Plan?a=1#top"
    )
    expect(webUrl("https:example.com")).toBe("https://example.com")
    expect(webUrl("https:/\\example.com/a")).toBe("https://example.com/a")
    expect(webUrl("example.com/a b")).toBe("https://example.com/a b")
    expect(webUrl("https://example.com/a%20b")).toBe(
      "https://example.com/a%20b"
    )
  })

  it("keeps an international address readable", () => {
    expect(webUrl("пример.рф")).toBe("https://пример.рф")
    expect(webUrl("https://ПРИМЕР.РФ/Счёт?номер=1")).toBe(
      "https://пример.рф/Счёт?номер=1"
    )
    expect(webLink("пример.рф/счёт")).toEqual({
      href: "https://пример.рф/счёт",
      host: "пример.рф",
      origin: "https://xn--e1afmkfd.xn--p1ai",
    })
    // A receipt link with a Cyrillic path: 266 characters typed, not the
    // 1331 its percent-escaped form would take, so it fits the 500 limit.
    const receipt = `https://receipts.example/${"квитанция-".repeat(24)}`
    expect(receipt.length).toBe(265)
    expect(webUrl(receipt)).toBe(receipt)
    expect(new URL(receipt).href.length).toBeGreaterThan(1000)
    expect(webUrlProblem(receipt, 500)).toBeNull()
  })

  it("refuses anything a click could run or send elsewhere", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)//",
      "data:text/html,<p>hi</p>",
      "vbscript:msgbox(1)",
      "mailto:someone@example.com",
      "tel:12345",
      "sms:12345",
      "ftp://example.com/file",
      "file:///etc/passwd",
      "https://user:secret@example.com",
      "https://@example.com",
      "https://:@example.com",
      "example.com@evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "https://exa\tmple.com",
      "https://ex%61mple.com",
      "https://example.com%2F@evil.example",
      "https://exa mple.com",
      "https://",
      "https://example.com/\npath",
      "java\u0000script:alert(1)",
      "example.com\u007f",
      "not a website",
      "",
    ])
      expect(webUrl(bad), JSON.stringify(bad)).toBeNull()
  })

  it("says why a typed link cannot be stored", () => {
    expect(webUrlProblem("", 20)).toBeNull()
    expect(webUrlProblem("example.com", 20)).toBeNull()
    expect(webUrlProblem("tel:12345", 20)).toBe("invalid")
    // 11 characters typed, 19 stored with "https://".
    expect(webUrlProblem("example.com", 18)).toBe("tooLong")
    expect(webUrlProblem("example.com", 19)).toBeNull()
    expect(webUrlProblem("not an address at all", 10)).toBe("tooLong")
    expect(webUrlProblem("a".repeat(30) + ".com", 20)).toBe("tooLong")
  })

  it("shows the host as the browser reaches it", () => {
    const host = (value: string) => webLink(value)?.host
    expect(host("https://Example.COM:/plan")).toBe("example.com")
    expect(host("https://example.com:00443/plan")).toBe("example.com")
    expect(host("http://example.com:8080")).toBe("example.com:8080")
    expect(host("http://2130706433/")).toBe("127.0.0.1")
  })

  it("decodes punycode within a name's limits", () => {
    expect(punycodeLabel("e1afmkfd")).toBe("пример")
    expect(punycodeLabel("bcher-kva")).toBe("bücher")
    // Longer than a label may be.
    expect(punycodeLabel("a".repeat(60))).toBeNull()
    // A delta past what a code point can hold.
    expect(punycodeLabel("99999999999")).toBeNull()
    // U+D800, half of a surrogate pair, is no character of a name.
    expect(punycodeLabel("ib9b")).toBeNull()
    expect(punycodeLabel("a!b")).toBeNull()
  })

  it("shows a name in Cyrillic letters only under a Cyrillic domain", () => {
    const host = (value: string) => webLink(value)?.host
    expect(host("https://пример.рф")).toBe("пример.рф")
    expect(host("https://xn--e1afmkfd.xn--p1ai/")).toBe("пример.рф")
    expect(host("https://аррӏе.рф")).toBe("аррӏе.рф")
    expect(host("https://сайт-2.москва:8443")).toBe("сайт-2.москва:8443")
    expect(host("https://пример.рф.")).toBe("пример.рф.")
    // Everything else in punycode, as the browser reaches it.
    for (const name of [
      "https://пример.com",
      "https://bücher.de",
      "https://例え.jp",
      "https://аррӏе.com",
      "https://\u0430pple.com",
      "https://pаypal.пример.рф",
      "https://аррӏе\u0323.com",
      "https://аррӏе\u0323.рф",
      "https://google.com\u0338evil.com",
      "https://google.com\u2044evil.com",
      "https://google.com\u2215evil.com",
      "https://example\ua789com.test",
      "https://g\u0131\u0307thub.com",
      "https://\u0251pple.com",
      "https://bank\u{1F600}.example",
      "https://банк\u{1F600}.рф",
    ]) {
      const shown = host(name)
      expect(shown, name).toBe(new URL(name).host)
      expect(shown, name).toMatch(/^[\x21-\x7e]+$/)
    }
  })

  it("shows a stored value only when it is a link", () => {
    // Saved before addresses were checked: the page used to crash on it.
    expect(webLink("example.com")).toEqual({
      href: "https://example.com",
      host: "example.com",
      origin: "https://example.com",
    })
    // Stored as the parser wrote it by an earlier version.
    expect(webLink("https://example.com:8443/")).toMatchObject({
      href: "https://example.com:8443/",
      host: "example.com:8443",
    })
    expect(webLink("javascript:alert(1)")).toBeNull()
    expect(webLink("just some text")).toBeNull()
    expect(webLink("tel:12345")).toBeNull()
    expect(webLink(null)).toBeNull()
  })
})

describe("stored links", () => {
  it("are checked for services and payments", () => {
    expect(
      serviceInput.parse({ name: "Notes", website: "notes.example" }).website
    ).toBe("https://notes.example")
    expect(serviceInput.parse({ name: "Notes", website: "" }).website).toBe(
      null
    )
    const refused = serviceInput.safeParse({
      name: "Notes",
      website: "javascript:alert(1)",
    })
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]).toMatchObject({
      path: ["website"],
      message: "Use an http or https address",
    })
    expect(
      servicePatch.safeParse({ website: "data:text/html,x" }).success
    ).toBe(false)
    expect(servicePatch.safeParse({ website: "tel:12345" }).success).toBe(false)
    // Counted as stored: 197 characters typed become 205.
    const long = serviceInput.safeParse({
      name: "Notes",
      website: `${"a".repeat(193)}.com`,
    })
    expect(long.error?.issues[0]).toMatchObject({
      path: ["website"],
      message: "Use an address of at most 200 characters",
    })
    const payment = {
      accountId: "a",
      amountMinor: 100,
      currency: "USD",
      paidOn: "2026-12-01",
    }
    expect(
      paymentInput.parse({ ...payment, sourceUrl: "receipts.example/42" })
        .sourceUrl
    ).toBe("https://receipts.example/42")
    expect(
      paymentInput.safeParse({
        ...payment,
        sourceUrl: "https://@receipts.example",
      }).success
    ).toBe(false)
    expect(
      paymentInput.safeParse({ ...payment, sourceUrl: "javascript:alert(1)" })
        .success
    ).toBe(false)
  })

  it("from a backup are kept as the live ledger keeps them", () => {
    const fresh = () => {
      const { db } = createDb(":memory:")
      runMigrations(db, "drizzle")
      return new Store(db)
    }
    const store = fresh()
    const service = store.createService(serviceInput.parse({ name: "Notes" }))
    const account = store.createAccount(
      accountInput.parse({ serviceId: service.id, label: "Main" })
    )
    store.createPayment(
      paymentInput.parse({
        accountId: account.id,
        amountMinor: 500,
        currency: "USD",
        paidOn: "2026-12-01",
      })
    )
    const doc = JSON.parse(JSON.stringify(exportLedger(store)))
    // What an older version stored as typed: shown as text, never opened.
    doc.services[0].website = "notes.example"
    doc.payments[0].sourceUrl = "Ask the front desk for the billing page"
    let parsed = ledgerDocument.parse(doc)
    expect(parsed.services[0].website).toBe("https://notes.example")
    expect(parsed.payments[0].sourceUrl).toBe(
      "Ask the front desk for the billing page"
    )
    const copy = fresh()
    expect(importLedger(copy, parsed, { dryRun: false }).errors).toEqual([])
    expect(copy.listServices()[0].website).toBe("https://notes.example")
    expect(copy.listPayments()[0].sourceUrl).toBe(
      "Ask the front desk for the billing page"
    )

    // A long Cyrillic receipt link and an unsafe value are kept as well;
    // the client renders only a web address as a link.
    const receipt = `https://receipts.example/${"квитанция-".repeat(24)}`
    doc.services[0].website = "javascript:alert(1)"
    doc.payments[0].sourceUrl = receipt
    parsed = ledgerDocument.parse(doc)
    expect(parsed.services[0].website).toBe("javascript:alert(1)")
    expect(webLink(parsed.services[0].website)).toBeNull()
    expect(parsed.payments[0].sourceUrl).toBe(receipt)
    doc.services[0].website = "   "
    expect(ledgerDocument.parse(doc).services[0].website).toBeNull()
  })

  it("leave other edits of a service with an older website alone", () => {
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const doc = JSON.parse(JSON.stringify(exportLedger(store)))
    doc.services = [
      {
        id: "svc_desk",
        name: "Front Desk",
        website: "Ask the front desk for the billing page",
        icon: null,
      },
    ]
    importLedger(store, ledgerDocument.parse(doc), { dryRun: false })
    // The form leaves an unchanged website out of the patch.
    const renamed = store.updateService(
      "svc_desk",
      servicePatch.parse({ name: "Front Desk Notes" })
    )
    expect(renamed).toMatchObject({
      name: "Front Desk Notes",
      website: "Ask the front desk for the billing page",
    })
  })

  it("match brand icons by a website stored without a scheme", async () => {
    await loadBrandIcons()
    expect(matchBrandIcon("My streaming", "netflix.com")?.slug).toBe("netflix")
    expect(matchBrandIcon("My streaming", "https://netflix.com")?.slug).toBe(
      "netflix"
    )
    expect(matchBrandIcon("My streaming", "not a website")).toBeUndefined()
  })
})
