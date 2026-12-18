import type { IsoDate } from "./dates"
import { LANGUAGES, type Locale } from "./locales"
import { formatMessage } from "./message-format"
import { formatMoney, type CurrencyCode } from "./money"

/**
 * A payback request as the person paying it back sees it: the share page,
 * the PDF and the message all read this one projection, so they say the
 * same thing. It carries nothing the payer should not see: no account
 * logins, cards or bank comments.
 */

/** How a line is marked: a brand glyph, an image, a monogram or a category. */
export type DocumentMark =
  | {
      kind: "brand"
      /** Simple Icons slug, served at /api/icons/<slug>.svg. */
      slug: string
      /** SVG path data (24×24), for the PDF. */
      path: string
      background: string
      glyph: string
    }
  | {
      kind: "image"
      /** A data URL of a small raster image (the service's own icon). */
      src: string
    }
  | { kind: "monogram"; text: string; background: string; glyph: string }
  | {
      kind: "category"
      /** A built-in category key (food, taxi…), or null when there is none. */
      key: string | null
    }

export type DocumentLine = {
  date: IsoDate | null
  title: string
  /** The plan of a subscription. */
  detail: string | null
  amountMinor: number
  /** What was charged, when it was in another currency. */
  original: { amountMinor: number; currency: CurrencyCode } | null
  mark: DocumentMark
}

export type ClaimStatus = "requested" | "partial" | "settled"

export type ClaimDocument = {
  number: number
  /** Who asks: the workspace's name. */
  from: string
  /** Who pays back. */
  to: string
  currency: CurrencyCode
  requestedOn: IsoDate
  status: ClaimStatus
  /** The day the last part was received, once paid back in full. */
  settledOn: IsoDate | null
  totalMinor: number
  receivedMinor: number
  outstandingMinor: number
  lines: DocumentLine[]
  payments: { date: IsoDate; amountMinor: number }[]
  /** Where to send money; null once paid back in full. */
  paymentDetails: string | null
  /** The payer's document language, when the owner set one. */
  locale: Locale | null
}

/** The share page's view: the document and how long its link works. */
export type SharedClaim = ClaimDocument & {
  /** null: while the request is open (and a while after it is paid back). */
  linkEndsOn: IsoDate | null
}

export type DocumentCopy = {
  title: string
  number: string
  from: string
  to: string
  requested: string
  asOf: string
  status: Record<ClaimStatus, string>
  settledOn: string
  item: string
  date: string
  amount: string
  charges: string
  total: string
  received: string
  outstanding: string
  payments: string
  howToPay: string
  page: string
  madeWith: string
  download: string
  language: string
  print: string
  validWhileOpen: string
  validUntil: string
  expired: string
  expiredHint: string
  failed: string
  retry: string
  busy: string
  original: string
  online: string
}

export const DOCUMENT_COPY: Record<Locale, DocumentCopy> = {
  en: {
    title: "Payback request",
    number: "No. {number}",
    from: "From",
    to: "To",
    requested: "Requested",
    asOf: "As of {date}",
    status: {
      requested: "Awaiting payment",
      partial: "Partly paid back",
      settled: "Paid back",
    },
    settledOn: "Paid back in full on {date}",
    item: "Description",
    date: "Date",
    amount: "Amount",
    charges: "{count, plural, one {# charge} other {# charges}}",
    total: "Total",
    received: "Paid back",
    outstanding: "Still to pay",
    payments: "Payments received",
    howToPay: "How to pay back",
    page: "Page {page} of {pages}",
    madeWith: "Made with Dues",
    download: "Download PDF",
    language: "Language",
    print: "Print",
    validWhileOpen: "This link works while the request is open.",
    validUntil: "This link works until {date}.",
    expired: "This link has expired or was revoked.",
    expiredHint: "Ask the sender for a new link.",
    failed: "The request could not be loaded.",
    retry: "Try again",
    busy: "The PDF could not be made just now. Try again in a minute.",
    original: "charged {amount}",
    online: "Online, with a PDF: {url}",
  },
  ru: {
    title: "Запрос на возврат",
    number: "№ {number}",
    from: "От",
    to: "Кому",
    requested: "Дата запроса",
    asOf: "Состояние на {date}",
    status: {
      requested: "Ожидает оплаты",
      partial: "Возвращено частично",
      settled: "Возвращено",
    },
    settledOn: "Полностью возвращено {date}",
    item: "Описание",
    date: "Дата",
    amount: "Сумма",
    charges:
      "{count, plural, one {# платёж} few {# платежа} many {# платежей} other {# платежа}}",
    total: "Итого",
    received: "Возвращено",
    outstanding: "Осталось вернуть",
    payments: "Полученные платежи",
    howToPay: "Как вернуть",
    page: "Страница {page} из {pages}",
    madeWith: "Сделано в Dues",
    download: "Скачать PDF",
    language: "Язык",
    print: "Печать",
    validWhileOpen: "Ссылка работает, пока запрос не закрыт.",
    validUntil: "Ссылка работает до {date}.",
    expired: "Срок действия ссылки истёк, или её отозвали.",
    expiredHint: "Попросите отправителя прислать новую.",
    failed: "Не удалось загрузить запрос.",
    retry: "Повторить",
    busy: "Сейчас не получилось сделать PDF. Попробуйте через минуту.",
    original: "списано {amount}",
    online: "Онлайн-версия и PDF: {url}",
  },
  de: {
    title: "Rückzahlungsanfrage",
    number: "Nr. {number}",
    from: "Von",
    to: "An",
    requested: "Angefragt am",
    asOf: "Stand: {date}",
    status: {
      requested: "Zahlung ausstehend",
      partial: "Teilweise zurückgezahlt",
      settled: "Zurückgezahlt",
    },
    settledOn: "Am {date} vollständig zurückgezahlt",
    item: "Beschreibung",
    date: "Datum",
    amount: "Betrag",
    charges: "{count, plural, one {# Abbuchung} other {# Abbuchungen}}",
    total: "Summe",
    received: "Zurückgezahlt",
    outstanding: "Noch zu zahlen",
    payments: "Erhaltene Zahlungen",
    howToPay: "So zahlst du zurück",
    page: "Seite {page} von {pages}",
    madeWith: "Erstellt mit Dues",
    download: "PDF herunterladen",
    language: "Sprache",
    print: "Drucken",
    validWhileOpen: "Dieser Link funktioniert, solange die Anfrage offen ist.",
    validUntil: "Dieser Link funktioniert bis {date}.",
    expired: "Dieser Link ist abgelaufen oder wurde widerrufen.",
    expiredHint: "Bitte den Absender um einen neuen Link.",
    failed: "Die Anfrage konnte nicht geladen werden.",
    retry: "Erneut versuchen",
    busy: "Das PDF konnte gerade nicht erstellt werden. Versuch es in einer Minute erneut.",
    original: "abgebucht: {amount}",
    online: "Online-Version mit PDF: {url}",
  },
  es: {
    title: "Solicitud de reembolso",
    number: "N.º {number}",
    from: "De",
    to: "Para",
    requested: "Fecha de solicitud",
    asOf: "Estado al {date}",
    status: {
      requested: "Pendiente de pago",
      partial: "Reembolsada en parte",
      settled: "Reembolsada",
    },
    settledOn: "Reembolsada por completo el {date}",
    item: "Descripción",
    date: "Fecha",
    amount: "Importe",
    charges: "{count, plural, one {# cargo} other {# cargos}}",
    total: "Total",
    received: "Reembolsado",
    outstanding: "Pendiente de pago",
    payments: "Pagos recibidos",
    howToPay: "Cómo reembolsar",
    page: "Página {page} de {pages}",
    madeWith: "Hecho con Dues",
    download: "Descargar PDF",
    language: "Idioma",
    print: "Imprimir",
    validWhileOpen: "Este enlace funciona mientras la solicitud esté abierta.",
    validUntil: "Este enlace funciona hasta el {date}.",
    expired: "Este enlace ha caducado o se ha revocado.",
    expiredHint: "Pide al remitente un enlace nuevo.",
    failed: "No se pudo cargar la solicitud.",
    retry: "Reintentar",
    busy: "No se pudo crear el PDF ahora mismo. Inténtalo de nuevo en un minuto.",
    original: "cobrado: {amount}",
    online: "Versión en línea con PDF: {url}",
  },
  fr: {
    title: "Demande de remboursement",
    number: "N° {number}",
    from: "De",
    to: "À",
    requested: "Date de la demande",
    asOf: "État au {date}",
    status: {
      requested: "En attente de paiement",
      partial: "Remboursée en partie",
      settled: "Remboursée",
    },
    settledOn: "Remboursée intégralement le {date}",
    item: "Description",
    date: "Date",
    amount: "Montant",
    charges: "{count, plural, one {# prélèvement} other {# prélèvements}}",
    total: "Total",
    received: "Remboursé",
    outstanding: "Reste à payer",
    payments: "Paiements reçus",
    howToPay: "Comment rembourser",
    page: "Page {page} sur {pages}",
    madeWith: "Créé avec Dues",
    download: "Télécharger le PDF",
    language: "Langue",
    print: "Imprimer",
    validWhileOpen: "Ce lien fonctionne tant que la demande est ouverte.",
    validUntil: "Ce lien fonctionne jusqu’au {date}.",
    expired: "Ce lien a expiré ou a été révoqué.",
    expiredHint: "Demandez un nouveau lien à l’expéditeur.",
    failed: "Impossible de charger la demande.",
    retry: "Réessayer",
    busy: "Le PDF n’a pas pu être créé pour le moment. Réessayez dans une minute.",
    original: "prélevé : {amount}",
    online: "Version en ligne avec PDF : {url}",
  },
  ja: {
    title: "立替精算の依頼",
    number: "No. {number}",
    from: "依頼者",
    to: "宛先",
    requested: "依頼日",
    asOf: "{date}時点",
    status: {
      requested: "支払い待ち",
      partial: "一部精算済み",
      settled: "精算済み",
    },
    settledOn: "{date}に全額精算済み",
    item: "内容",
    date: "日付",
    amount: "金額",
    charges: "{count, plural, other {#件}}",
    total: "合計",
    received: "精算済み",
    outstanding: "未精算",
    payments: "受取履歴",
    howToPay: "お支払い方法",
    page: "{page} / {pages} ページ",
    madeWith: "Dues で作成",
    download: "PDF をダウンロード",
    language: "言語",
    print: "印刷",
    validWhileOpen: "このリンクは依頼が完了するまで有効です。",
    validUntil: "このリンクは{date}まで有効です。",
    expired: "このリンクは期限切れか、取り消されています。",
    expiredHint: "依頼者に新しいリンクを依頼してください。",
    failed: "依頼を読み込めませんでした。",
    retry: "再試行",
    busy: "今は PDF を作成できませんでした。1 分ほどしてからもう一度お試しください。",
    original: "請求額 {amount}",
    online: "オンライン版と PDF: {url}",
  },
  "pt-BR": {
    title: "Solicitação de reembolso",
    number: "Nº {number}",
    from: "De",
    to: "Para",
    requested: "Data da solicitação",
    asOf: "Situação em {date}",
    status: {
      requested: "Aguardando pagamento",
      partial: "Reembolsada em parte",
      settled: "Reembolsada",
    },
    settledOn: "Reembolsada integralmente em {date}",
    item: "Descrição",
    date: "Data",
    amount: "Valor",
    charges: "{count, plural, one {# cobrança} other {# cobranças}}",
    total: "Total",
    received: "Reembolsado",
    outstanding: "Ainda a pagar",
    payments: "Pagamentos recebidos",
    howToPay: "Como reembolsar",
    page: "Página {page} de {pages}",
    madeWith: "Feito com Dues",
    download: "Baixar PDF",
    language: "Idioma",
    print: "Imprimir",
    validWhileOpen: "Este link funciona enquanto a solicitação estiver aberta.",
    validUntil: "Este link funciona até {date}.",
    expired: "Este link expirou ou foi revogado.",
    expiredHint: "Peça um novo link a quem enviou.",
    failed: "Não foi possível carregar a solicitação.",
    retry: "Tentar de novo",
    busy: "Não foi possível gerar o PDF agora. Tente de novo em um minuto.",
    original: "cobrado: {amount}",
    online: "Versão on-line com PDF: {url}",
  },
  tr: {
    title: "Geri ödeme talebi",
    number: "No. {number}",
    from: "Kimden",
    to: "Kime",
    requested: "Talep tarihi",
    asOf: "{date} itibarıyla",
    status: {
      requested: "Ödeme bekleniyor",
      partial: "Kısmen geri ödendi",
      settled: "Geri ödendi",
    },
    settledOn: "{date} tarihinde tamamen geri ödendi",
    item: "Açıklama",
    date: "Tarih",
    amount: "Tutar",
    charges: "{count, plural, other {# tahsilat}}",
    total: "Toplam",
    received: "Geri ödenen",
    outstanding: "Kalan ödeme",
    payments: "Alınan ödemeler",
    howToPay: "Nasıl geri ödenir",
    page: "Sayfa {page}/{pages}",
    madeWith: "Dues ile oluşturuldu",
    download: "PDF indir",
    language: "Dil",
    print: "Yazdır",
    validWhileOpen: "Bu bağlantı talep açık olduğu sürece çalışır.",
    validUntil: "Bu bağlantı {date} tarihine kadar çalışır.",
    expired: "Bu bağlantının süresi doldu veya iptal edildi.",
    expiredHint: "Gönderenden yeni bir bağlantı isteyin.",
    failed: "Talep yüklenemedi.",
    retry: "Tekrar dene",
    busy: "PDF şu anda oluşturulamadı. Bir dakika sonra tekrar deneyin.",
    original: "tahsil edilen: {amount}",
    online: "Çevrim içi sürüm ve PDF: {url}",
  },
  uk: {
    title: "Запит на відшкодування",
    number: "№ {number}",
    from: "Від",
    to: "Кому",
    requested: "Дата запиту",
    asOf: "Стан на {date}",
    status: {
      requested: "Очікує оплати",
      partial: "Відшкодовано частково",
      settled: "Відшкодовано",
    },
    settledOn: "Повністю відшкодовано {date}",
    item: "Опис",
    date: "Дата",
    amount: "Сума",
    charges:
      "{count, plural, one {# платіж} few {# платежі} many {# платежів} other {# платежу}}",
    total: "Разом",
    received: "Відшкодовано",
    outstanding: "Залишилося сплатити",
    payments: "Отримані платежі",
    howToPay: "Як відшкодувати",
    page: "Сторінка {page} з {pages}",
    madeWith: "Зроблено в Dues",
    download: "Завантажити PDF",
    language: "Мова",
    print: "Друк",
    validWhileOpen: "Посилання працює, доки запит не закрито.",
    validUntil: "Посилання працює до {date}.",
    expired: "Термін дії посилання минув, або його відкликали.",
    expiredHint: "Попросіть відправника надіслати нове.",
    failed: "Не вдалося завантажити запит.",
    retry: "Повторити",
    busy: "Зараз не вдалося створити PDF. Спробуйте за хвилину.",
    original: "списано {amount}",
    online: "Онлайн-версія та PDF: {url}",
  },
  "zh-Hans": {
    title: "请款单",
    number: "编号 {number}",
    from: "请款人",
    to: "付款人",
    requested: "请款日期",
    asOf: "截至 {date}",
    status: {
      requested: "待付款",
      partial: "部分回款",
      settled: "已回款",
    },
    settledOn: "已于 {date} 全额回款",
    item: "项目",
    date: "日期",
    amount: "金额",
    charges: "{count, plural, other {# 笔扣款}}",
    total: "合计",
    received: "已回款",
    outstanding: "待支付",
    payments: "收款记录",
    howToPay: "付款方式",
    page: "第 {page} 页，共 {pages} 页",
    madeWith: "由 Dues 生成",
    download: "下载 PDF",
    language: "语言",
    print: "打印",
    validWhileOpen: "请款单结清前，此链接一直有效。",
    validUntil: "此链接有效期至 {date}。",
    expired: "此链接已过期或已被撤销。",
    expiredHint: "请向请款人索取新链接。",
    failed: "无法加载请款单。",
    retry: "重试",
    busy: "暂时无法生成 PDF，请稍后再试。",
    original: "实扣 {amount}",
    online: "在线查看和 PDF：{url}",
  },
}

export function documentCopy(locale: Locale): DocumentCopy {
  return DOCUMENT_COPY[locale] ?? DOCUMENT_COPY.en
}

function buildDocumentFormat(locale: Locale) {
  const copy = documentCopy(locale)
  const intl = LANGUAGES[locale].intl
  const dates = new Intl.DateTimeFormat(intl, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
  const dayMonth = new Intl.DateTimeFormat(intl, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
  const say = (template: string, params?: Record<string, string | number>) =>
    formatMessage(template, params, intl)
  return {
    copy,
    intl,
    say,
    date: (day: IsoDate) => dates.format(new Date(`${day}T00:00:00Z`)),
    dayMonth: (day: IsoDate) => dayMonth.format(new Date(`${day}T00:00:00Z`)),
    money: (minor: number, currency: CurrencyCode) =>
      formatMoney(minor, currency, { locale: intl, trimZeroFraction: false }),
    number: (n: number) => say(copy.number, { number: String(n) }),
  }
}

const documentFormats = new Map<
  Locale,
  ReturnType<typeof buildDocumentFormat>
>()

/** Words and figures of a document in one language. */
export function documentFormat(locale: Locale) {
  let fmt = documentFormats.get(locale)
  if (!fmt) {
    fmt = buildDocumentFormat(locale)
    documentFormats.set(locale, fmt)
  }
  return fmt
}

/**
 * The request as a message to paste into a chat: what it is, what it is
 * for, what is left to pay, how to pay and the link (when there is one).
 */
export function documentMessage(
  doc: ClaimDocument,
  locale: Locale,
  url?: string | null
): string {
  const f = documentFormat(locale)
  const { copy } = f
  const lines = [
    `${copy.title} ${f.number(doc.number)} · ${f.date(doc.requestedOn)}`,
    "",
    ...(doc.lines.length <= 12
      ? doc.lines.map(
          (l) =>
            `• ${l.title}${l.detail ? ` ${l.detail}` : ""}${l.date ? `, ${f.date(l.date)}` : ""} — ${f.money(l.amountMinor, doc.currency)}`
        )
      : [f.say(copy.charges, { count: doc.lines.length })]),
    "",
    `${copy.total}: ${f.money(doc.totalMinor, doc.currency)}`,
    ...(doc.receivedMinor > 0
      ? [
          `${copy.received}: ${f.money(doc.receivedMinor, doc.currency)}`,
          `${copy.outstanding}: ${f.money(doc.outstandingMinor, doc.currency)}`,
        ]
      : []),
    ...(doc.paymentDetails
      ? ["", `${copy.howToPay}:`, doc.paymentDetails]
      : []),
    ...(url ? ["", f.say(copy.online, { url })] : []),
  ]
  return lines.join("\n").trim()
}

/** The PDF's file name, in the document's language. */
export function documentFileName(doc: ClaimDocument, locale: Locale) {
  const f = documentFormat(locale)
  return {
    // Safe on every file system: no slashes, colons or control characters.
    name: `${f.copy.title} ${f.number(doc.number)}.pdf`.replace(
      /[\\/:*?"<>|\p{Cc}]+/gu,
      " "
    ),
    ascii: `payback-request-${doc.number}.pdf`,
  }
}
