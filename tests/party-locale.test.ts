import { describe, expect, it } from "vitest"
import type { Locale } from "../shared/locales"
import { savePartyLocale } from "../src/features/money/party-locale"

/** A server whose answers come when the test says. */
function server(initial: Locale | null) {
  const state = { locale: initial, sent: [] as Locale[] }
  const answers: (() => void)[] = []
  const save = (locale: Locale) => {
    state.sent.push(locale)
    return new Promise<void>((resolve, reject) =>
      answers.push(() => {
        if (locale === ("tr" as Locale)) return reject(new Error("offline"))
        state.locale = locale
        resolve()
      })
    )
  }
  /** Answers every save, including ones that start meanwhile. */
  const answerAll = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 0))
      answers.shift()?.()
    }
  }
  return { state, save, answerAll }
}

describe("savePartyLocale", () => {
  it("ends on the last pick when picks come faster than answers", async () => {
    const s = server("en")
    savePartyLocale("p1", "en", "de", s.save)
    // The payer as loaded still says en; the pick on its way says de.
    savePartyLocale("p1", "en", "en", s.save)
    await s.answerAll()
    expect(s.state.sent).toEqual(["de", "en"])
    expect(s.state.locale).toBe("en")
  })

  it("keeps the order across dialogs of the same payer", async () => {
    const s = server("en")
    // One request's dialog picks de then en; another one's, opened before
    // those saves were answered, picks fr.
    savePartyLocale("p2", "en", "de", s.save)
    savePartyLocale("p2", "en", "en", s.save)
    savePartyLocale("p2", "en", "fr", s.save)
    await s.answerAll()
    expect(s.state.sent).toEqual(["de", "en", "fr"])
    expect(s.state.locale).toBe("fr")
  })

  it("skips a pick that changes nothing and recovers from a failed save", async () => {
    const s = server("en")
    savePartyLocale("p3", "en", "en", s.save)
    expect(s.state.sent).toEqual([])
    savePartyLocale("p3", "en", "tr", s.save)
    await s.answerAll()
    expect(s.state.locale).toBe("en")
    // Failed and settled: compared with the payer as loaded again.
    savePartyLocale("p3", "en", "tr", s.save)
    await s.answerAll()
    expect(s.state.sent).toEqual(["tr", "tr"])
  })

  it("saves each pick with the save it was made with", async () => {
    const s = server("en")
    const used: string[] = []
    // A pick in workspace A, then one after switching to B, before answers.
    const inA = (locale: Locale) => (used.push(`A:${locale}`), s.save(locale))
    const inB = (locale: Locale) => (used.push(`B:${locale}`), s.save(locale))
    savePartyLocale("p4", "en", "de", inA)
    savePartyLocale("p4", "en", "fr", inA)
    savePartyLocale("p4", "en", "ja", inB)
    await s.answerAll()
    expect(used).toEqual(["A:de", "A:fr", "B:ja"])
  })
})
