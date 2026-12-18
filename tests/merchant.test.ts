import { describe, expect, it } from "vitest"
import {
  effectiveMcc,
  merchantKey,
  parseCardDescriptor,
} from "../shared/merchant"
import {
  categoryFromBankOnly,
  classify,
  cleanDescription,
  entryTitle,
  recurringCharges,
  type Entry,
} from "../shared/spending"

// Invented descriptors in the shapes card networks and Russian banks use.
const name = (text: string, mcc: string | null = null) =>
  cleanDescription(text, mcc)

describe("card descriptors", () => {
  it("drops the place in front of the terminal name", () => {
    expect(name("TVER\\FRESHMARKET 28514K", "5411")).toBe("Freshmarket")
    expect(name("SANKT PETERBU\\BAKERY CORNER", "5462")).toBe("Bakery Corner")
    expect(name("g  Moskva\\shaurmaland", "5814")).toBe("Shaurmaland")
    expect(name("Mytishchi\\Bistro Park Mytishchi", "5814")).toBe(
      "Bistro Park Mytishchi"
    )
    expect(name("MOSCOW\\COFFEE CAFE 2093 4", "5411")).toBe("Coffee Cafe")
    expect(name("RU\\MOSCOW\\TEA HOUSE", "5812")).toBe("Tea House")
    expect(name("Тверь\\Чайная", "5812")).toBe("Чайная")
  })

  it("keeps numbers that are part of a name", () => {
    expect(name("MOSCOW\\T2 MOBILE", "4814")).toBe("T2 Mobile")
    expect(name("MOSCOW\\X5 CLUB", "5411")).toBe("X5 Club")
    expect(name("MOSCOW\\21 VEK", "5722")).toBe("21 Vek")
    expect(name("MOSCOW\\STUDIO 54", "7997")).toBe("Studio 54")
    expect(name("Kazan\\K274 artclub", "5818")).toBe("Artclub")
    expect(name("MOSCOW\\RK QZT7VXN", "5818")).toBe("QZT7VXN")
    expect(name("SANKT PETERBURG\\RK VDK9", "5818")).toBe("VDK9")
  })

  it("writes capitals as a person would", () => {
    expect(name("MOSCOW\\PIZZA PLANET", "5814")).toBe("Pizza Planet")
    expect(name("MOSCOW\\COCA-COLA STORE", "5499")).toBe("Coca-Cola Store")
    expect(name("MOSCOW\\KFC", "5814")).toBe("KFC")
    expect(name("MOSCOW\\H&M", "5651")).toBe("H&M")
    expect(name("TVER\\MARKET MM CENTRE", "5411")).toBe("Market MM Centre")
    expect(name("MOSCOW\\RK IP PETROV PETR P", "4816")).toBe("IP Petrov Petr P")
  })

  it("reads the real merchant code inside an aggregate one", () => {
    expect(name("MOSKVA\\YANDEX 7999 SCOOTERS", "3990")).toBe("Yandex Scooters")
    expect(name("Moscow\\YANDEX 4121 TAXI", "3990")).toBe("Yandex Taxi")
    expect(name("YANDEX 5814 EDA", "3990")).toBe("Yandex Eda")
    // Some exports leave the code out.
    expect(
      effectiveMcc({ description: "MOSKVA\\YANDEX 4121 GO", mcc: null })
    ).toBe("4121")
    expect(
      effectiveMcc({ description: "MOSKVA\\YANDEX 4121 GO", mcc: "3990" })
    ).toBe("4121")
    // A number inside another merchant's name is not a merchant code.
    expect(
      effectiveMcc({ description: "MOSKVA\\SHOP 4121 GO", mcc: null })
    ).toBe(null)
    expect(
      effectiveMcc({ description: "MOSKVA\\YANDEX 4121 GO", mcc: "5411" })
    ).toBe("5411")
  })

  it("reads a pending copy written with a forward slash, and only that", () => {
    expect(name("MOSKVA/YANDEX 4121 GO", "3990")).toBe("Yandex Go")
    expect(name("Netflix/Spotify bundle")).toBe("Netflix/Spotify bundle")
    expect(name("SPOTIFY/STOCKHOLM")).toBe("SPOTIFY/STOCKHOLM")
    expect(name("LONDON/GB")).toBe("LONDON/GB")
    expect(name("MOSKVA/FRESHMARKET 28514K", "5411")).toBe(
      "MOSKVA/FRESHMARKET 28514K"
    )
    expect(name("Bread / Coffee")).toBe("Bread / Coffee")
    expect(name("APPLE.COM/BILL")).toBe("APPLE.COM/BILL")
    expect(parseCardDescriptor("Оплата 1/2 заказа")).toBeNull()
  })

  it("drops facilitator prefixes and country codes", () => {
    expect(name("SANKT PETERBURG\\Y M AP SHOP", "7299")).toBe("Ap Shop")
    expect(name("MOSKVA\\YM market", "5300")).toBe("Market")
    expect(name("MOSCOW\\SKATEPARK RU", "7999")).toBe("Skatepark")
  })

  it("follows other alphabets and other banks' codes", () => {
    expect(name("MOSKVA\\ООО РОМАШКА")).toBe("ООО Ромашка")
    expect(name("MOSKVA\\ПЯТЁРОЧКА 1234")).toBe("Пятёрочка")
    expect(name("MOSKVA\\МТС")).toBe("МТС")
    expect(name("MOSKVA\\1000 МЕЛОЧЕЙ")).toBe("1000 Мелочей")
    expect(name("MOSKVA\\АЗС ЛУКОЙЛ", "5541")).toBe("АЗС Лукойл")
    expect(name("MOSKVA\\ОАО РЖД", "4112")).toBe("ОАО РЖД")
    expect(name("MOSCOW\\OZON.RU", "5300")).toBe("Ozon.ru")
    expect(name("MOSCOW\\MCDONALD'S", "5814")).toBe("Mcdonald's")
    expect(name("ISTANBUL\\A101 MAGAZACILIK", "5411")).toBe("A101 Magazacilik")
    // The bank's real code: the name still drops the one inside.
    expect(name("MOSKVA\\YANDEX 4121 GO", "4121")).toBe("Yandex Go")
    expect(
      effectiveMcc({ description: "MOSKVA\\YANDEX 4121 GO", mcc: "4121" })
    ).toBe("4121")
  })

  it("reads a facilitator's prefix before the platform's code", () => {
    expect(name("MOSKVA\\RK YANDEX 5411 LAVKA", "3990")).toBe("Yandex Lavka")
    expect(
      effectiveMcc({ description: "MOSKVA\\RK YANDEX 5411 LAVKA", mcc: "3990" })
    ).toBe("5411")
    expect(name("PARIS\\CAFE 365", "5812")).toBe("Cafe 365")
    expect(name("MOSKVA\\YANDEX\u00a04121 GO", "3990")).toBe("Yandex Go")
  })

  it("still masks long numbers in what it leaves", () => {
    expect(name("MOSCOW\\771234567890")).toBe("··7890")
  })

  it("leaves other banks' clean names and bank wording alone", () => {
    expect(name("Дикси", "5411")).toBe("Дикси")
    expect(name("Себе из другого банка")).toBe("Себе из другого банка")
    expect(name("Coffee House 123", "5814")).toBe("Coffee House 123")
    expect(name("YANDEX GO TAXI", "4121")).toBe("YANDEX GO TAXI")
  })

  it("names a line by its descriptor", () => {
    expect(
      entryTitle({
        payee: null,
        counterparty: null,
        description: "MOSKVA\\YANDEX 5814 EDA",
        mcc: "3990",
      })
    ).toBe("Yandex Eda")
  })
})

describe("purchase categories", () => {
  const line = (
    description: string,
    mcc: string | null,
    bankCategory: string | null = null
  ) =>
    classify(
      {
        amountMinor: -10_00,
        description,
        counterparty: null,
        mcc,
        bankCategory,
      },
      []
    ).categoryId

  it("classifies by the code inside an aggregate, not the aggregate", () => {
    expect(line("MOSKVA\\YANDEX 5411 LAVKA", "3990")).toBe("cat-groceries")
    expect(line("MOSKVA\\YANDEX 5815 PLATFORM", "3990")).toBe(
      "cat-digital_goods"
    )
    expect(line("MOSKVA\\YANDEX 7299 RUNCHARGE", "3990")).toBe("cat-services")
    expect(line("YANDEX*5411*LAVKA", "3990")).toBe("cat-groceries")
    // Without a code inside, the platform's own code is all there is.
    expect(line("YANDEX.PLUS", "3990")).toBe("cat-digital_goods")
  })

  it("files new kinds of purchases", () => {
    expect(line("TVER\\BURGER STAND", "5814")).toBe("cat-fast_food")
    expect(line("TVER\\FUEL STATION 12", "5541")).toBe("cat-car")
    expect(line("TVER\\GADGET STORE", "5732")).toBe("cat-electronics")
    expect(line("TVER\\HARDWARE STORE", "5200")).toBe("cat-home")
    expect(line("City water", "4900")).toBe("cat-utilities")
    expect(line("TVER\\HAIR STUDIO", "7230")).toBe("cat-beauty")
    expect(line("SOME AIRLINE", "3010")).toBe("cat-travel")
    expect(line("SOME HOTEL", "3600")).toBe("cat-travel")
    expect(line("SBER PRIME", "3991")).toBe(null)
  })

  it("falls back to the bank's category for what was bought", () => {
    expect(line("Оплата по QR", null, "Дом и ремонт")).toBe("cat-home")
    expect(line("Покупка", null, "Связь, интернет и ТВ")).toBe(
      "cat-connectivity"
    )
    expect(line("Покупка", null, "Гаджеты и техника")).toBe("cat-electronics")
    // The merchant code wins over the bank's coarser name.
    expect(line("TVER\\TAXI CO", "4121", "Транспорт")).toBe("cat-taxi")
    // Names of money movements or of nothing in particular are not purchases.
    expect(line("Покупка", null, "Прочие расходы")).toBe(null)
    expect(line("Покупка", null, "Финансовые операции")).toBe(null)
  })

  it("never lets the bank's category decide what a line is", () => {
    const c = classify(
      {
        amountMinor: 500_00,
        description: "Пополнение",
        counterparty: null,
        mcc: null,
        bankCategory: "Супермаркеты",
      },
      []
    )
    expect(c).toMatchObject({ purpose: "income", categoryId: null })
  })
})

describe("interest", () => {
  it("reads a deposit's shortened interest line", () => {
    const c = classify(
      {
        amountMinor: 103_40,
        description: "Выплата проц по деп.№ TEST0001 от 01.01.2026",
        counterparty: null,
        mcc: null,
        bankCategory: "Накопления",
      },
      []
    )
    expect(c).toMatchObject({ purpose: "income", categoryId: "cat-interest" })
  })
})

describe("round-two shapes", () => {
  it("reads starred facilitators and web addresses", () => {
    expect(cleanDescription("MOSKVA\\YM*OZON", "5300")).toBe("Ozon")
    expect(cleanDescription("MOSKVA\\WWW.SHOP.RU", "5399")).toBe("Shop.ru")
    expect(cleanDescription("MOSKVA/Y M YANDEX*5411*LAVKA", "3990")).toBe(
      "Yandex Lavka"
    )
    expect(cleanDescription("ISTANBUL\\A101 Magazacilik", "5411")).toBe(
      "A101 Magazacilik"
    )
  })

  it("keeps contracts apart and cities together when grouping", () => {
    expect(merchantKey("MOSKVA\\HOSTING 12345678")).not.toBe(
      merchantKey("MOSKVA\\HOSTING 98765432")
    )
    expect(merchantKey("MOSKVA\\YANDEX 5815 PLUS")).toBe(
      merchantKey("Moscow\\YANDEX 5815 PLUS")
    )
    expect(merchantKey("MOSKVA\\HOSTING Ru")).toBe(
      merchantKey("MOSKVA\\HOSTING")
    )
    expect(merchantKey("MOSKVA\\HOSTING RU")).toBe(
      merchantKey("MOSKVA\\HOSTING")
    )
    expect(merchantKey("MOSKVA\\YANDEX*5815*PLUS*")).toBe(
      merchantKey("MOSKVA\\YANDEX 5815 PLUS")
    )
    expect(merchantKey("MOSKVA\\YANDEX*5815*PLUS")).toBe(
      merchantKey("MOSKVA\\YANDEX 5815 PLUS")
    )
  })
})

describe("a category only the bank's label gave", () => {
  const entry = {
    description: "Оплата по QR",
    mcc: null,
    bankCategory: "ЖКХ",
  }
  const split = { manual: false, categoryId: "cat-utilities", ruleId: null }
  const names = (id: string) => id === "rule-with-category"

  it("is weak unless something else backs it", () => {
    expect(categoryFromBankOnly(split, entry, names)).toBe(true)
    // A rule that only renames the merchant adds nothing.
    expect(
      categoryFromBankOnly({ ...split, ruleId: "rule-rename" }, entry, names)
    ).toBe(true)
    expect(
      categoryFromBankOnly(
        { ...split, ruleId: "rule-with-category" },
        entry,
        names
      )
    ).toBe(false)
    expect(categoryFromBankOnly({ ...split, manual: true }, entry, names)).toBe(
      false
    )
    expect(categoryFromBankOnly(split, { ...entry, mcc: "4900" }, names)).toBe(
      false
    )
  })
})

describe("charges that look like subscriptions", () => {
  const charge = (description: string, occurredOn: string) =>
    ({
      id: crypto.randomUUID(),
      occurredOn,
      state: "posted",
      amountMinor: -500_00,
      currency: "RUB",
      description,
      mcc: "4816",
      payee: null,
      splits: [
        { purpose: "spend", categoryId: "cat-hosting", paymentId: null },
      ],
    }) as unknown as Entry

  it("groups one merchant across formats and keeps contracts apart", () => {
    const lines = [
      charge("MOSKVA\\HOSTING 12345678", "2026-01-05"),
      charge("Moscow\\HOSTING 12345678", "2026-02-05"),
      charge("MOSKVA\\HOSTING 98765432", "2026-01-07"),
      charge("MOSKVA\\HOSTING 98765432", "2026-02-07"),
    ]
    const found = recurringCharges(lines)
    expect(found).toHaveLength(2)
    expect(new Set(found.map((r) => r.key)).size).toBe(2)
    // A newer charge, or the same lines in another order, keep the id.
    const again = recurringCharges([
      charge("MOSKVA\\HOSTING 12345678", "2026-03-05"),
      ...lines.slice().reverse(),
    ])
    expect(new Set(again.map((r) => r.key))).toEqual(
      new Set(found.map((r) => r.key))
    )
    // The id says nothing about the contract behind it.
    for (const r of found) expect(r.key).not.toMatch(/12345678|98765432/)
  })
})
