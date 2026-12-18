import { today } from "@shared/dates"
import { COMMON_CURRENCIES, parseAmount } from "@shared/money"
import { SPENDING_TEXT_MAX, type MoneyAccount } from "@shared/spending"
import { useQueryClient } from "@tanstack/react-query"
import { SearchIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { ChargedField, useCardCharge } from "@/components/app/charged-field"
import { METHOD_ICON, methodLabel } from "@/components/app/money-pickers"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/app/date-picker"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useI18n } from "@/i18n"
import { api, ApiError } from "@/lib/api"
import {
  catalogQuery,
  spendingCatalogQuery,
  spendingCatalogScopedQuery,
  useLookups,
  useSpendingCatalogScoped,
  useWrite,
} from "@/lib/queries"
import { cn, randomKey } from "@/lib/utils"
import { workspaceSession } from "@/lib/workspace"
import {
  AbandonedWrite,
  CurrencyChanged,
  describeError,
  errorMessageKey,
} from "@/lib/errors"
import { useCategoryLabel } from "@/features/spending/shared"
import {
  BudgetSelect,
  type BudgetChoice,
} from "@/features/budgets/budget-select"

/** Where the money left: a card, an account, or a cash wallet to make. */
type Source =
  | {
      kind: "card"
      id: string
      currency: string | null
      accountId: string | null
    }
  | { kind: "account"; id: string; currency: string }
  | { kind: "new-cash"; currency: string }

/**
 * Cash wallets being made, and made, by workspace session and currency: a
 * form opened again, while one is on its way or after its entry failed,
 * uses that wallet even when the list could not be read again.
 */
const makingCash = new Map<string, Promise<MoneyAccount>>()
const madeCash = new Map<string, { account: MoneyAccount; at: number }>()
/**
 * The request that makes each of those wallets, with its Idempotency-Key.
 * One whose outcome is unknown (its answer lost, or the server may still
 * finish it) is sent again as it was, and the server answers with the
 * wallet it made rather than make another. It is dropped once the wallet
 * is known (made, or in a list read since), when an answer to its first
 * attempt says nothing was made, or when the server says nothing was
 * written under the key or that its first attempt never finished (the list
 * is read first then, so a wallet it made after all is the one used).
 */
const cashRequests = new Map<
  string,
  { key: string; body: object; uncertain: boolean }
>()

/**
 * The wallet's request may have been written, or still be: no answer was
 * read, the server failed after it may have written (not its own busy
 * answer, which it gives only when nothing was), or its first attempt is
 * still running.
 */
function unsettled(error: unknown) {
  if (!(error instanceof ApiError) || error.status < 400) return true
  const said = errorMessageKey(error)
  return (
    said === "error.stillSaving" ||
    (error.status >= 500 && said !== "error.busy")
  )
}

const CATEGORY_PILL_CAP = 24

export function AddEntryForm({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const client = useQueryClient()
  const sp = useSpendingCatalogScoped()
  const lookups = useLookups()
  const catalog = lookups.catalog
  const label = useCategoryLabel()
  const reporting = catalog?.settings.reportingCurrency ?? "USD"
  const allAccounts = useMemo(
    () => sp.data?.accounts ?? [],
    [sp.data?.accounts]
  )
  const allCards = useMemo(() => catalog?.methods ?? [], [catalog?.methods])
  const accountCurrency = useMemo(
    () => new Map(allAccounts.map((a) => [a.id, a.currency])),
    [allAccounts]
  )
  // A card on an account is charged in the account's currency.
  const cardCurrency = (m: (typeof allCards)[number]) =>
    (m.accountId ? accountCurrency.get(m.accountId) : undefined) ?? m.currency
  // A card account is picked through its card: listing both repeats it,
  // unless the account itself is the one chosen.
  const listableOf = (
    accounts: typeof allAccounts,
    cards: typeof allCards,
    chosen?: string
  ) => {
    const cardAccountIds = new Set<string>()
    for (const m of cards) if (m.accountId) cardAccountIds.add(m.accountId)
    return accounts.filter(
      (a) =>
        chosen === `account:${a.id}` ||
        !(a.kind === "card" && cardAccountIds.has(a.id))
    )
  }
  const [sourceKey, setSourceKey] = useState<string>(() => {
    const accounts = allAccounts.filter((a) => !a.archivedAt)
    const cards = allCards.filter((m) => !m.archivedAt)
    const cash = accounts.find((a) => a.kind === "cash")
    if (cash) return `account:${cash.id}`
    const card = cards.find((m) => cardCurrency(m))
    if (card) return `card:${card.id}`
    const listable = listableOf(accounts, cards)
    return listable[0] ? `account:${listable[0].id}` : "new-cash"
  })
  // The wallet the "new wallet" row stands for once it exists: the one a
  // save here made before its entry failed, or one another form made while
  // this row was chosen. It stays that row, under its name, rather than
  // joining the list: a select whose rows shift under its value falls back
  // to its first value (Base UI), here a card. Saving uses it.
  const [madeHere, setMadeHere] = useState<MoneyAccount | null>(null)
  // Its own wallet on its way: the row shows no other one meanwhile.
  const [makingWallet, setMakingWallet] = useState(false)
  // The source chosen now, for answers that come back after a change.
  const chosenKey = useRef(sourceKey)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // Archived cards and accounts are not offered; the chosen one stays,
  // in sight, if it is archived meanwhile, and so does the wallet the "new
  // wallet" row stands for. Its row leaving the list would move the select
  // to another on its own, under what was typed.
  const accounts = useMemo(
    () =>
      allAccounts.filter(
        (a) =>
          !a.archivedAt ||
          sourceKey === `account:${a.id}` ||
          (sourceKey === "new-cash" && a.id === madeHere?.id)
      ),
    [allAccounts, sourceKey, madeHere?.id]
  )
  const accountsById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  )
  const cards = useMemo(
    () => allCards.filter((m) => !m.archivedAt || sourceKey === `card:${m.id}`),
    [allCards, sourceKey]
  )
  const listable = listableOf(accounts, cards, sourceKey)
  // As the list has it now (its currency may have changed). Once the list,
  // read since, no longer has it (deleted), the row stands for nothing:
  // it says so, and nothing is saved to another wallet in its place.
  const made =
    madeHere && (accountsById.get(madeHere.id) ?? (sp.data ? null : madeHere))
  const madeGone = sourceKey === "new-cash" && !!madeHere && !made
  const wallet =
    made ??
    (sourceKey === "new-cash" && !madeGone && !makingWallet
      ? (accounts.find((a) => a.kind === "cash" && a.currency === reporting) ??
        null)
      : null)
  const listed = listable.filter((a) => a.id !== wallet?.id)
  const sources = new Map<string, Source>([
    ...cards.map((m): [string, Source] => [
      `card:${m.id}`,
      {
        kind: "card",
        id: m.id,
        currency: cardCurrency(m),
        accountId: m.accountId,
      },
    ]),
    ...listed.map((a): [string, Source] => [
      `account:${a.id}`,
      { kind: "account", id: a.id, currency: a.currency },
    ]),
  ])
  if (
    !madeGone &&
    (wallet ||
      sourceKey === "new-cash" ||
      !accounts.some((a) => a.kind === "cash"))
  )
    sources.set("new-cash", {
      kind: "new-cash",
      currency: wallet?.currency ?? reporting,
    })
  const source = sources.get(sourceKey)
  const sourceCurrency = source?.currency ?? reporting
  // The chosen card or account's currency as the person saw it: what the
  // form shows until something is typed, then the one it showed, and again
  // when they choose one or a change was said. A list read (again) after
  // something was typed may change it under the amount or the charged
  // figure: the save then says so and writes nothing.
  const [seen, setSeen] = useState({ key: sourceKey, currency: sourceCurrency })
  const [direction, setDirection] = useState<"out" | "in">("out")
  const [amount, setAmount] = useState("")
  // Null follows the card or account; a picked one stays when they change.
  const [picked, setPicked] = useState<string | null>(null)
  const currency = picked ?? sourceCurrency
  const [charged, setCharged] = useState<string | null>(null)
  if (
    !amount &&
    !charged &&
    (seen.key !== sourceKey || seen.currency !== sourceCurrency)
  )
    setSeen({ key: sourceKey, currency: sourceCurrency })
  // The figure would be saved in another currency than it was typed for,
  // whichever way the source or its currency changed.
  const moved = seen.currency !== sourceCurrency
  const [date, setDate] = useState(today)
  const [description, setDescription] = useState("")
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [reimburseById, setReimburseById] = useState<string | null>(null)
  // The last payer chosen here: the field stays after "nobody" is chosen.
  const [lastPayer, setLastPayer] = useState<string | null>(null)
  const [budget, setBudget] = useState<BudgetChoice>({
    budgetId: null,
    offBudget: false,
  })
  const [touched, setTouched] = useState(false)
  const foreign = currency !== sourceCurrency ? sourceCurrency : null
  const priceMinor = parseAmount(amount, currency)
  const charge = useCardCharge({
    price: { minor: priceMinor, currency },
    cardCurrency: foreign,
    day: date,
    value: charged,
  })
  // What left (or reached) the card or account, in its currency.
  const minor = foreign ? charge.minor : priceMinor
  const chargedError =
    foreign && !(charge.minor !== null && charge.minor > 0)
      ? t("form.chargedRequired")
      : null
  const save = useWrite(
    async () => {
      // Changed since the person saw it: said, and the next save is for
      // the currency shown now.
      if (moved) {
        setSeen({ key: sourceKey, currency: sourceCurrency })
        throw new CurrencyChanged(sourceCurrency)
      }
      const sign = direction === "out" ? -1 : 1
      let accountId: string | undefined
      if (source?.kind === "account") accountId = source.id
      if (source?.kind === "new-cash") {
        let cash = wallet
        // The list shows the wallet: a request whose answer was lost is
        // settled by it, and the next one is a new wallet.
        if (cash) cashRequests.delete(`${workspaceSession()}:${cash.currency}`)
        if (!cash) {
          const place = workspaceSession()
          // A form closed and opened again while its wallet was being made
          // waits for that one, and one opened after uses it, unless the
          // list, read since, no longer has it (deleted or archived).
          const key = `${place}:${source.currency}`
          // A list read before it was made cannot know it; one read since
          // must still have it, in the same currency.
          const known = madeCash.get(key)
          const now = sp.data?.accounts.find((a) => a.id === known?.account.id)
          const kept =
            known &&
            (!sp.data ||
              sp.dataUpdatedAt < known.at ||
              (now && !now.archivedAt && now.currency === source.currency))
          const currency = source.currency
          const make = () => {
            const sent = cashRequests.get(key) ?? {
              key: randomKey(),
              body: {
                name: t("spending.cash"),
                kind: "cash",
                currency,
                identifiers: [],
              },
              uncertain: false,
            }
            cashRequests.set(key, sent)
            const making = api
              .createMoneyAccount(sent.body, sent.key)
              .then(
                (made) => {
                  cashRequests.delete(key)
                  madeCash.set(key, { account: made, at: Date.now() })
                  return made
                },
                async (error: unknown) => {
                  const said = errorMessageKey(error)
                  if (unsettled(error)) sent.uncertain = true
                  else if (said === "error.unclearSave") {
                    // Its first attempt never finished: a list read from
                    // now on decides (a wallet it made after all is used
                    // from there), so the key goes once one has come.
                    // Until then the next save asks the same again.
                    const { queryKey } = spendingCatalogScopedQuery
                    await client.cancelQueries({ queryKey })
                    const read = await client
                      .fetchQuery({
                        ...spendingCatalogScopedQuery,
                        staleTime: 0,
                      })
                      .then(
                        () => true,
                        () => false
                      )
                    if (read) cashRequests.delete(key)
                  } else if (
                    !sent.uncertain ||
                    said === "error.nothingSavedReopen"
                  )
                    // Nothing was made: the next save asks anew. A refusal
                    // of a repeat (a busy server) says nothing of the first.
                    cashRequests.delete(key)
                  throw error
                }
              )
              .finally(() => makingCash.delete(key))
            makingCash.set(key, making)
            return making
          }
          const making = kept
            ? Promise.resolve(known.account)
            : (makingCash.get(key) ?? make())
          if (alive.current) setMakingWallet(true)
          try {
            cash = await making
            // Answered in another workspace or session: the entry is not
            // written there under someone else's name.
            if (workspaceSession() !== place) throw new AbandonedWrite()
            // The wallet a lost answer made, archived since, as the list
            // read meanwhile shows: this save was for a new wallet, so it
            // makes one.
            const listed = client
              .getQueryData(spendingCatalogScopedQuery.queryKey)
              ?.accounts.find((a) => a.id === cash!.id)
            if (listed?.archivedAt) {
              madeCash.delete(key)
              cash = await (makingCash.get(key) ?? make())
              if (workspaceSession() !== place) throw new AbandonedWrite()
            }
            // The wallet stays even if the entry then fails, and a form opened
            // next, before the list is read again, starts on it. A list that
            // already has it (read since, maybe with a newer currency) keeps
            // its own row.
            const made = cash
            await client.cancelQueries({
              queryKey: spendingCatalogQuery.queryKey,
            })
            if (workspaceSession() !== place) throw new AbandonedWrite()
            client.setQueryData(
              spendingCatalogScopedQuery.queryKey,
              (catalog) =>
                !catalog || catalog.accounts.some((a) => a.id === made.id)
                  ? catalog
                  : { ...catalog, accounts: [...catalog.accounts, made] }
            )
            client.setQueryData(spendingCatalogQuery.queryKey, (catalog) =>
              !catalog || catalog.accounts.some((a) => a.id === made.id)
                ? catalog
                : { ...catalog, accounts: [...catalog.accounts, made] }
            )
            // As the list has it (read since, maybe in another currency: then
            // the server refuses the amount below), after the list has it, so
            // the row never blinks back to "new".
            const inList: MoneyAccount =
              client
                .getQueryData(spendingCatalogScopedQuery.queryKey)
                ?.accounts.find((a) => a.id === made.id) ?? made
            // Unless another source was chosen meanwhile.
            if (alive.current && chosenKey.current === "new-cash")
              setMadeHere(inList)
          } finally {
            if (alive.current) setMakingWallet(false)
          }
        }
        accountId = cash.id
      }
      return api
        .addEntry({
          accountId,
          methodId: source?.kind === "card" ? source.id : undefined,
          // The currency of the figure, as the list here knows the account's
          // (or the card's: a card without an account takes one in its
          // currency, in the same transaction); refused if it changed since.
          currency: sourceCurrency,
          occurredOn: date,
          amountMinor: sign * minor!,
          merchantMinor: foreign ? priceMinor : null,
          merchantCurrency: foreign ? currency : null,
          description,
          categoryId,
          reimburseById: direction === "out" ? reimburseById : null,
          ...(direction === "out" && !reimburseById ? budget : {}),
        })
        .catch(async (error: unknown) => {
          // Refused for what the lists here showed (a currency changed
          // meanwhile): the form shows them as they are now, keeps what was
          // typed, and the next save is for the currency shown by then.
          if (error instanceof ApiError && error.status === 409) {
            const said = describeError(error)
            const now =
              said.key === "error.accountCurrency"
                ? said.params?.currency
                : undefined
            const key = sourceKey
            const asked = Date.now()
            const lists = [spendingCatalogQuery.queryKey, catalogQuery.queryKey]
            await Promise.all(
              lists.map((queryKey) => client.invalidateQueries({ queryKey }))
            )
            // Said once the lists show it: read again, and the same card or
            // account still chosen. Otherwise the next save asks the server
            // again, which says the same.
            const checked = [
              spendingCatalogScopedQuery.queryKey,
              catalogQuery.queryKey,
            ]
            const shown = checked.every(
              (queryKey) =>
                (client.getQueryState(queryKey)?.dataUpdatedAt ?? 0) >= asked
            )
            if (now && shown && alive.current)
              setSeen((was) => (was.key === key ? { key, currency: now } : was))
          }
          throw error
        })
    },
    { success: t("form.saved") }
  )
  // A wallet the row has shown is the one it stands for from then on; not
  // one shown while its own wallet is being made, which the save then uses.
  if (sourceKey === "new-cash" && wallet && !madeHere && !save.isPending)
    setMadeHere(wallet)
  // Archived payers are not offered for new charges; one chosen before it
  // was archived stays, in sight, while chosen. The field stays once a
  // payer was chosen here, even if none is left to offer.
  const payers = useMemo(
    () =>
      (catalog?.parties ?? []).filter(
        (p) => !p.archivedAt || p.id === reimburseById
      ),
    [catalog?.parties, reimburseById]
  )
  const kind = direction === "in" ? "income" : "expense"
  const [catSearch, setCatSearch] = useState("")
  const [showAllCats, setShowAllCats] = useState(false)
  const [prevKind, setPrevKind] = useState(kind)
  if (prevKind !== kind) {
    setPrevKind(kind)
    setCatSearch("")
    setShowAllCats(false)
  }
  const options = useMemo(() => {
    const all = sp.data?.categories ?? []
    const parentIds = new Set<string>()
    for (const c of all) if (c.parentId) parentIds.add(c.parentId)
    return all.filter((c) => c.kind === kind && !parentIds.has(c.id))
  }, [sp.data?.categories, kind])
  const needsSearch = options.length > CATEGORY_PILL_CAP
  const { visibleOptions, hiddenOptions } = useMemo(() => {
    const q = catSearch.trim().toLowerCase()
    const filtered = q
      ? options.filter((c) => label(c).toLowerCase().includes(q))
      : options
    if (showAllCats || !needsSearch || filtered.length <= CATEGORY_PILL_CAP)
      return { visibleOptions: filtered, hiddenOptions: 0 }
    const slice = filtered.slice(0, CATEGORY_PILL_CAP)
    const selectedRest =
      categoryId && !slice.some((c) => c.id === categoryId)
        ? filtered.find((c) => c.id === categoryId)
        : undefined
    const list = selectedRest ? [...slice, selectedRest] : slice
    return {
      visibleOptions: list,
      hiddenOptions: filtered.length - list.length,
    }
  }, [options, catSearch, showAllCats, needsSearch, categoryId, label])
  const currencies = [
    ...new Set([currency, sourceCurrency, reporting, ...COMMON_CURRENCIES]),
  ]
  const sourceName = (key: string) => {
    const s = sources.get(key)
    if (!s) return t("spending.sourceGone")
    if (s.kind === "new-cash")
      return wallet ? wallet.name : t("spending.newCash")
    if (s.kind === "account")
      return accountsById.get(s.id)?.name ?? t("spending.sourceGone")
    const card = lookups.methods.get(s.id)
    return card ? methodLabel(card) : t("spending.sourceGone")
  }
  const valid =
    !!source?.currency &&
    priceMinor !== null &&
    priceMinor > 0 &&
    !chargedError &&
    !!description.trim()
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        value={[direction]}
        onValueChange={(v) => v[0] && setDirection(v[0] as "out" | "in")}
        variant="outline"
      >
        <ToggleGroupItem value="out">{t("spending.expense")}</ToggleGroupItem>
        <ToggleGroupItem value="in">{t("spending.incomeOne")}</ToggleGroupItem>
      </ToggleGroup>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="me-amount">
            {foreign ? t("form.price") : t("form.amount")}
          </Label>
          <Input
            id="me-amount"
            inputMode="decimal"
            placeholder="0"
            autoComplete="off"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
            }}
            className="h-11 font-figure text-lg"
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>{t("form.currency")}</Label>
          <Select
            value={currency}
            onValueChange={(v) => {
              setPicked(v === sourceCurrency ? null : (v as string))
              setCharged(null)
            }}
          >
            <SelectTrigger className="h-11! w-full font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="me-what">{t("spending.whatFor")}</Label>
        <Input
          id="me-what"
          maxLength={SPENDING_TEXT_MAX.description}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("spending.whatForHint")}
        />
      </div>
      <div className="grid grid-cols-[1fr_9rem] gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label>{t("spending.paidFrom")}</Label>
          <Select
            value={sourceKey}
            onValueChange={(v, details) => {
              // The chosen one deleted meanwhile: the select falls back on
              // its own; the form stays on it, saying so, rather than move
              // what was typed to another one.
              if (details.reason === "none" && !sources.has(sourceKey)) return
              if (!v) return
              chosenKey.current = v as string
              setSourceKey(v as string)
              setCharged(null)
              // Left: the "new wallet" row finds its wallet anew if chosen
              // again.
              if (v !== "new-cash") setMadeHere(null)
              const chosen = sources.get(v as string)
              setSeen({
                key: v as string,
                currency: chosen?.currency ?? reporting,
              })
            }}
          >
            <SelectTrigger className="h-10! w-full">
              <SelectValue>{(v: string) => sourceName(v)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {cards.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{t("spending.cards")}</SelectLabel>
                  {cards.map((m) => {
                    const Icon = METHOD_ICON[m.kind]
                    const s = sources.get(`card:${m.id}`)
                    return (
                      <SelectItem
                        key={m.id}
                        value={`card:${m.id}`}
                        disabled={!s?.currency}
                      >
                        <Icon className="size-4 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">
                          {methodLabel(m)}
                        </span>
                        <span className="font-figure text-[11.5px] text-muted-foreground">
                          {s?.currency ?? t("money.currencyUnset")}
                        </span>
                      </SelectItem>
                    )
                  })}
                </SelectGroup>
              )}
              <SelectGroup>
                <SelectLabel>{t("spending.accounts")}</SelectLabel>
                {listed.map((a) => (
                  <SelectItem key={a.id} value={`account:${a.id}`}>
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    <span className="font-figure text-[11.5px] text-muted-foreground">
                      {a.currency}
                    </span>
                  </SelectItem>
                ))}
                {sources.has("new-cash") && (
                  <SelectItem value="new-cash">
                    <span className="min-w-0 flex-1 truncate">
                      {sourceName("new-cash")}
                    </span>
                    <span className="font-figure text-[11.5px] text-muted-foreground">
                      {sources.get("new-cash")?.currency}
                    </span>
                  </SelectItem>
                )}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="me-date">{t("form.date")}</Label>
          <DatePicker
            id="me-date"
            value={date}
            onChange={(next) => next && setDate(next)}
            className="h-10"
          />
        </div>
      </div>
      {foreign && (
        <ChargedField
          id="me-charged"
          label={t(
            direction === "out" ? "spending.chargedFrom" : "spending.creditedTo"
          )}
          currency={foreign}
          charge={charge}
          onChange={setCharged}
          price={{ minor: priceMinor, currency }}
          error={touched ? chargedError : null}
        />
      )}
      <div className="flex flex-col gap-2">
        {needsSearch && (
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder={t("picker.search")}
              className="h-9 pl-8 text-[13px]"
            />
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {visibleOptions.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryId(c.id)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-[12.5px] transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                categoryId === c.id
                  ? "border-brand/60 bg-brand/10 text-foreground"
                  : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
              )}
            >
              {label(c)}
            </button>
          ))}
        </div>
        {needsSearch && (hiddenOptions > 0 || showAllCats) && (
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 text-muted-foreground hover:text-foreground"
              onClick={() => setShowAllCats((v) => !v)}
            >
              {showAllCats ? t("list.less") : t("list.all")}
            </Button>
          </div>
        )}
      </div>
      {direction === "out" && (payers.length > 0 || lastPayer) && (
        <div className="flex flex-col gap-1.5">
          <Label>{t("spending.reimburseBy")}</Label>
          <Select
            value={reimburseById ?? "none"}
            onValueChange={(v) => {
              if (reimburseById) setLastPayer(reimburseById)
              setReimburseById(v === "none" ? null : v)
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue>
                {(v: string) =>
                  lookups.parties.get(v)?.name ?? t("spending.nobodyPays")
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("spending.nobodyPays")}</SelectItem>
              {payers.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {direction === "out" &&
        !reimburseById &&
        (catalog?.budgets.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ae-budget">{t("budget.field")}</Label>
            <BudgetSelect
              id="ae-budget"
              className="w-full"
              value={budget}
              onChange={setBudget}
              charge={{
                day: date,
                // Budgets count the money in the currency it left in.
                currency: sourceCurrency,
                kind: "everyday",
              }}
            />
          </div>
        )}
      <DialogFooter>
        <Button variant="secondary" onClick={onDone}>
          {t("action.cancel")}
        </Button>
        <Button
          disabled={
            save.isPending ||
            !source?.currency ||
            // A currency changed under the amount: the save says so, even
            // when the amount no longer reads as one in it.
            (!moved &&
              (!(priceMinor !== null && priceMinor > 0) || !description.trim()))
          }
          onClick={() => {
            setTouched(true)
            // A failed write says why in a toast and keeps the form.
            if (valid || moved)
              void save
                .mutateAsync(undefined)
                // A form closed meanwhile closes nothing (another may be open).
                .then(() => alive.current && onDone())
                .catch(() => {})
          }}
        >
          {t("action.save")}
        </Button>
      </DialogFooter>
    </div>
  )
}
