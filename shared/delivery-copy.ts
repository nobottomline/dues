import { ADDITIONAL_DELIVERY_COPY } from "./delivery-locales"
import type { Locale } from "./locales"
import { formatMessage } from "./message-format"

const en = {
  reminder: {
    today: "today",
    tomorrow: "tomorrow",
    inDays: "{n, plural, one {in # day} other {in # days}}",
    overdue: "renewal not recorded",
    renewsAuto: "Renews automatically: {money}",
    renewManual: "Time to renew: {money}",
    ended:
      "The period ended on {day}. Record the payment, or turn renewal off.",
    soon: "{n, plural, one {# renewal soon} other {# renewals soon}}",
    attention:
      "{n, plural, one {# subscription needs attention} other {# subscriptions need attention}}",
    more: "and {n} more",
    late: "overdue",
    test: "Notifications work",
    testBody: "This device will get renewal reminders from Dues.",
    channelTest: "Dues is connected",
    channelTestBody: "Renewal reminders will come here.",
    open: "Open Dues",
    auto: "renews automatically",
    manual: "renew by hand",
  },
  calendar: {
    about: "Subscription renewals from Dues",
    renews: "{name} renews",
    renew: "Renew {name}",
    overdue: "{name}: renewal not recorded",
    renewed: "{name} renewed",
    auto: "Renews automatically.",
    manual: "Renews by hand: record the payment in Dues when you pay.",
    paid: "Renewed on {day}.",
    plan: "Plan: {name}",
    amount: "Amount: {money}",
    open: "Open in Dues: {url}",
  },
}

export type DeliveryCopy = {
  [Surface in keyof typeof en]: Record<keyof (typeof en)[Surface], string>
}

const ru: DeliveryCopy = {
  reminder: {
    today: "сегодня",
    tomorrow: "завтра",
    inDays:
      "{n, plural, one {через # день} few {через # дня} many {через # дней} other {через # дня}}",
    overdue: "продление не записано",
    renewsAuto: "Продлится автоматически: {money}",
    renewManual: "Пора продлить: {money}",
    ended: "Период закончился {day}. Запишите оплату или выключите продление.",
    soon: "{n, plural, one {# продление скоро} few {# продления скоро} many {# продлений скоро} other {# продления скоро}}",
    attention:
      "{n, plural, one {# подписка требует внимания} few {# подписки требуют внимания} many {# подписок требуют внимания} other {# подписки требуют внимания}}",
    more: "и ещё {n}",
    late: "просрочено",
    test: "Уведомления работают",
    testBody: "На это устройство будут приходить напоминания о продлениях.",
    channelTest: "Dues подключён",
    channelTestBody: "Сюда будут приходить напоминания о продлениях.",
    open: "Открыть Dues",
    auto: "продлится автоматически",
    manual: "продлить вручную",
  },
  calendar: {
    about: "Продления подписок из Dues",
    renews: "{name}: автопродление",
    renew: "Продлить {name}",
    overdue: "{name}: продление не записано",
    renewed: "{name}: продлено",
    auto: "Продлится автоматически.",
    manual: "Продлевается вручную: запишите оплату в Dues, когда заплатите.",
    paid: "Продлено {day}.",
    plan: "Тариф: {name}",
    amount: "Сумма: {money}",
    open: "Открыть в Dues: {url}",
  },
}

export const DELIVERY_COPY: Record<Locale, DeliveryCopy> = {
  en,
  ru,
  ...ADDITIONAL_DELIVERY_COPY,
}

export function deliveryCopy<Surface extends keyof DeliveryCopy>(
  locale: Locale,
  surface: Surface
) {
  return (
    key: keyof DeliveryCopy[Surface],
    params?: Record<string, string | number>
  ) => {
    const own = DELIVERY_COPY[locale][surface][key]
    return own !== undefined
      ? formatMessage(own as string, params, locale)
      : formatMessage(en[surface][key] as string, params, "en")
  }
}
