import { Combobox } from "@base-ui/react/combobox"
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import { XIcon } from "lucide-react"
import { useMemo, useState, type KeyboardEvent } from "react"
import { LANGUAGES } from "@shared/locales"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import {
  PickerButton,
  PickerCheck,
  PickerField,
  PickerItem,
  PickerPopup,
  PickerSheet,
  usePickerOpen,
  usePickerPlacement,
} from "./combobox-field"

/**
 * Currencies the server can convert into; the same for every workspace. A
 * list still missing a source is asked for again on the next opening, and
 * every few seconds while the server is reading that source.
 */
export const fxCurrenciesQuery = queryOptions({
  queryKey: ["fx", "currencies"],
  queryFn: api.fxCurrencies,
  staleTime: (query) => (query.state.data?.complete ? 60 * 60_000 : 0),
})

/** "EUR" → "Euro", in the reader's language; the code when unknown. */
function useCurrencyNames() {
  const { locale } = useI18n()
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null
    let english: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([LANGUAGES[locale].intl], {
        type: "currency",
      })
      english = new Intl.DisplayNames(["en"], { type: "currency" })
    } catch {
      /* very old browsers: codes alone */
    }
    const of = (code: string, display: Intl.DisplayNames | null) => {
      try {
        return display?.of(code) ?? code
      } catch {
        return code
      }
    }
    return {
      name: (code: string) => of(code, names),
      /** Search finds a currency by its code, its name here, or in English. */
      matches: (code: string, query: string) => {
        const q = query.trim().toLocaleLowerCase()
        if (!q) return true
        return [code, of(code, names), of(code, english)].some((s) =>
          s.toLocaleLowerCase().includes(q)
        )
      },
    }
  }, [locale])
}

type Section = { id: string; label?: string; items: string[] }

/**
 * The currency a page's totals are shown in. One compact field whatever
 * the number of currencies, searched in place like the app's other
 * pickers, over a list with the workspace's currencies first. People who
 * may change the workspace also find every currency the server can convert
 * into, and adding one keeps its rates downloaded from then on; the ones
 * added that way can be taken off again. The list is short (some fifty
 * currencies at most), so it is not virtualized. On phones a bottom sheet.
 */
export function CurrencyPicker({
  value,
  available,
  extras,
  canEdit,
  onPick,
  onAdd,
  onRemove,
  saving = false,
}: {
  /** The currency the figures on screen are in. */
  value: string
  /** What can be chosen now, in the order shown. */
  available: string[]
  /** Those of `available` that were added to look at, and can be removed. */
  extras: string[]
  canEdit: boolean
  onPick: (code: string) => void
  /** Adds a currency; resolves once it can be shown. */
  onAdd: (code: string) => Promise<unknown>
  onRemove: (code: string) => void
  /**
   * The list is being saved: each change writes the whole list, so a
   * second one waits for the first rather than overwrite it.
   */
  saving?: boolean
}) {
  const { t } = useI18n()
  const mobile = useIsMobile()
  const names = useCurrencyNames()
  const placement = usePickerPlacement()
  const client = useQueryClient()
  // The list of every currency is asked for as the pointer reaches the
  // field, so it is usually there when the list opens.
  const warm = canEdit
    ? () => void client.prefetchQuery(fxCurrenciesQuery)
    : undefined
  const picker = usePickerOpen()
  const open = picker.open
  const [query, setQuery] = useState("")
  const [highlighted, setHighlighted] = useState<string>()
  // Each opening starts from the whole list. The search is cleared then,
  // not on closing, so a closing list fades out as it was; an opening by
  // typing keeps what was typed.
  const setOpen = (next: boolean, typed = false) => {
    if (next && !open && !typed) setQuery("")
    picker.setOpen(next, typed)
  }
  // Kept here, not in the list: closing and opening the list again while
  // a currency is being added must not offer a second add beside it.
  const [adding, setAdding] = useState<string | null>(null)
  const busy = saving || adding !== null
  const add = (code: string) => {
    if (busy) return
    setAdding(code)
    void onAdd(code)
      .then(
        () => {
          onPick(code)
          // Through Base UI, which closes as for a pick of its own.
          picker.actionsRef.current?.close()
        },
        () => undefined
      )
      .finally(() => setAdding(null))
  }

  // Only people who may add a currency need the list of all of them. It
  // is read on each opening while it may still grow, and every few seconds
  // while the server is reading a source.
  const all = useQuery({
    ...fxCurrenciesQuery,
    enabled: canEdit && open,
    refetchInterval: (query) => (query.state.data?.reading ? 2_000 : false),
  })
  const loading = canEdit && all.isPending
  const others = useMemo(
    () =>
      (all.data?.currencies ?? [])
        .filter((code) => !available.includes(code))
        .map((code) => ({ code, name: names.name(code) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [all.data, available, names]
  )
  const sectionsFor = (search: string): Section[] =>
    [
      {
        id: "yours",
        label: canEdit ? t("currency.yours") : undefined,
        items: available.filter((code) => names.matches(code, search)),
      },
      {
        id: "add",
        label: t("currency.add"),
        items: canEdit
          ? others
              .filter(({ code }) => names.matches(code, search))
              .map(({ code }) => code)
          : [],
      },
    ].filter((section) => section.items.length > 0)
  const sections = sectionsFor(query)

  const root = {
    items: picker.indexed(sections, sectionsFor("")),
    filter: null,
    value,
    open,
    actionsRef: picker.actionsRef,
    onOpenChangeComplete: picker.onOpenChangeComplete,
    onOpenChange: (
      next: boolean,
      details: Combobox.Root.OpenChangeEventDetails
    ) => {
      if (next) warm?.()
      setOpen(next, details.reason === "input-change")
    },
    onInputValueChange: (
      next: string,
      details: Combobox.Root.ChangeEventDetails
    ) => {
      if (details.reason === "input-change" || details.reason === "input-clear")
        setQuery(next)
    },
    onValueChange: (
      code: string | null,
      details: Combobox.Root.ChangeEventDetails
    ) => {
      if (!code) return
      if (available.includes(code)) {
        if (code !== value) onPick(code)
        setOpen(false)
        return
      }
      // A currency to add: the list stays open, showing the add under way,
      // and closes on the new currency once it can be shown.
      details.cancel()
      add(code)
    },
    onItemHighlighted: (code: string | undefined) => setHighlighted(code),
    autoHighlight: true,
  }
  // The row buttons are out of the keyboard's reach (focus stays in the
  // search), so Shift+Delete takes the highlighted currency off the list,
  // as in a browser's address bar. Keyboards without a forward Delete
  // (a Mac's) use Shift+Backspace, while the search is empty: with text in
  // it, Backspace edits the search.
  const removable = canEdit ? extras : []
  const removeHighlighted = (event: KeyboardEvent<HTMLElement>) => {
    // A list scrolled out of sight with its field takes no keys.
    if (!open || !event.shiftKey || placement.anchorHidden()) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const input = event.target as HTMLInputElement
    const key =
      event.key === "Delete" || (event.key === "Backspace" && !input.value)
    if (!key || !highlighted || !removable.includes(highlighted)) return
    // Selected text is the search's to cut, and composition the input
    // method's.
    if (
      event.nativeEvent.isComposing ||
      input.selectionStart !== input.selectionEnd
    )
      return
    event.preventDefault()
    if (!busy) onRemove(highlighted)
  }

  const label = t("currency.label")
  const list = (
    <CurrencyList
      sections={sections}
      names={names}
      extras={removable}
      onRemove={onRemove}
      adding={adding}
      busy={busy}
      loading={loading}
      fixed={canEdit}
    />
  )

  if (mobile)
    return (
      <Combobox.Root {...root} inline inputValue={query}>
        {/* Keys from the sheet's search reach here through the portal. */}
        <div className="contents" onKeyDown={removeHighlighted}>
          <PickerButton
            label={`${label}: ${value}`}
            open={open}
            onOpen={() => setOpen(true)}
            onPointerDown={warm}
            className="w-20 shrink-0"
          >
            <span className="font-figure">{value}</span>
          </PickerButton>
          <PickerSheet
            open={open}
            onOpenChange={(next) => setOpen(next)}
            onOpenChangeComplete={picker.onOpenChangeComplete}
            title={label}
            search={canEdit ? t("currency.search") : undefined}
            className="[--currency-list:55svh]"
          >
            {list}
          </PickerSheet>
        </div>
      </Combobox.Root>
    )

  return (
    <Combobox.Root {...root} inputValue={open ? query : value}>
      <div
        // The code reads as in the list's rows.
        className="w-20 shrink-0 font-figure"
        onPointerEnter={warm}
        onFocus={warm}
        onKeyDown={removeHighlighted}
      >
        <PickerField
          label={label}
          open={open}
          onOpen={() => setOpen(true)}
          placeholder={value}
          anchorHidden={placement.anchorHidden}
        />
      </div>
      <PickerPopup
        positionerRef={placement.positionerRef}
        className="w-[max(var(--anchor-width),16rem)]"
      >
        {list}
      </PickerPopup>
    </Combobox.Root>
  )
}

function CurrencyList({
  sections,
  names,
  extras,
  onRemove,
  adding,
  busy,
  loading,
  fixed,
}: {
  sections: Section[]
  names: ReturnType<typeof useCurrencyNames>
  /** Currencies that can be taken off the list. */
  extras: string[]
  onRemove: (code: string) => void
  /** The currency being added, if any. */
  adding: string | null
  /** A change to the list is being saved: no other until it is. */
  busy: boolean
  /** The currencies that can be added are on their way. */
  loading: boolean
  /**
   * The list keeps one height: currencies to add arriving, or a search
   * narrowing them down to none, never resize the popup or the sheet.
   */
  fixed: boolean
}) {
  const { t } = useI18n()
  return (
    <div
      className={cn(
        "flex flex-col",
        fixed &&
          "h-[min(var(--currency-list,17rem),var(--available-height,100svh))]"
      )}
    >
      <Combobox.Empty className="px-3 py-5 text-center text-sm text-muted-foreground empty:p-0">
        {!loading && t("currency.empty")}
      </Combobox.Empty>
      <Combobox.List className="no-scrollbar max-h-[min(var(--currency-list,17rem),var(--available-height,100svh))] min-h-0 scroll-py-1.5 overflow-y-auto overscroll-contain p-1.5 outline-none data-empty:p-0">
        {sections.map((section) => (
          <Combobox.Group
            key={section.id}
            items={section.items}
            className="not-first:mt-1.5 not-first:border-t not-first:border-foreground/8 not-first:pt-1.5"
          >
            {section.label && (
              <Combobox.GroupLabel className={GROUP_LABEL}>
                {section.label}
              </Combobox.GroupLabel>
            )}
            <Combobox.Collection>
              {(code: string) => (
                <PickerItem
                  key={code}
                  value={code}
                  // Choosing waits for an add under way; adding waits for
                  // any change to the list.
                  disabled={
                    section.id === "yours"
                      ? adding !== null
                      : busy && adding !== code
                  }
                  aria-keyshortcuts={
                    extras.includes(code)
                      ? "Shift+Delete Shift+Backspace"
                      : undefined
                  }
                  className="h-8"
                >
                  <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
                    <span className="w-9 shrink-0 font-figure font-medium tabular-nums">
                      {code}
                    </span>
                    {names.name(code) !== code && (
                      <span className="truncate text-muted-foreground">
                        {names.name(code)}
                      </span>
                    )}
                  </span>
                  {extras.includes(code) && (
                    <RemoveButton
                      label={t("currency.remove", { code })}
                      disabled={busy}
                      onRemove={() => onRemove(code)}
                    />
                  )}
                  {adding === code ? (
                    <Spinner className="size-4" />
                  ) : (
                    <PickerCheck />
                  )}
                </PickerItem>
              )}
            </Combobox.Collection>
          </Combobox.Group>
        ))}
      </Combobox.List>
      {loading && (
        <div
          className={cn(
            "mx-1.5",
            sections.length > 0 && "border-t border-foreground/8 pt-1.5"
          )}
        >
          <div className={GROUP_LABEL}>{t("currency.add")}</div>
          <div className="flex h-8 items-center px-2.5">
            <Spinner className="size-3.5 text-muted-foreground" />
          </div>
        </div>
      )}
    </div>
  )
}

const GROUP_LABEL =
  "px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground"

/**
 * Takes an added currency off the list. A button in the row: a press on
 * it must not choose the row, and focus stays in the search.
 */
function RemoveButton({
  label,
  disabled,
  onRemove,
}: {
  label: string
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      tabIndex={-1}
      className="-my-1 grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-wash-strong hover:text-foreground disabled:opacity-50 [&_svg]:size-3.5"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onMouseUp={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onRemove()
      }}
    >
      <XIcon />
    </button>
  )
}
