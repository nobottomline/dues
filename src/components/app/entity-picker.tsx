import { Combobox } from "@base-ui/react/combobox"
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
  type Virtualizer,
} from "@tanstack/react-virtual"
import { PlusIcon } from "lucide-react"
import {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react"
import { flushSync } from "react-dom"
import { cn } from "@/lib/utils"
import {
  PickerCheck,
  PickerField,
  PickerItem,
  PickerMeta,
  PickerPopup,
  usePickerOpen,
  usePickerPlacement,
} from "./combobox-field"

export type PickerOption = {
  id: string
  label: string
  /** Secondary text: the bank, a login. */
  hint?: string
  /** A short code shown apart on the right: the currency. */
  meta?: string
  leading?: ReactNode
}

/** Value is either an existing option id or the name of an entry to create. */
export type PickerValue = { id: string } | { create: string } | null

type Props = {
  options: PickerOption[]
  value: PickerValue
  onChange: (value: PickerValue) => void
  placeholder: string
  /** When set, offers a row to add a typed name that matches nothing. */
  createLabel?: (name: string) => string
  emptyLabel: string
  /** When set, offers an explicit "none" choice. */
  noneLabel?: string
  disabled?: boolean
  id?: string
  /** Names the field when no visible label points at it. */
  label?: string
  invalid?: boolean
  /** Extra choices shown while typing (e.g. popular-service templates). */
  suggestions?: PickerOption[]
  suggestionsLabel?: string
  /**
   * A suggestion is an entry whose name is taken (an archived one), so its
   * name is not offered to add again.
   */
  suggestionsTakeNames?: boolean
  /** The longest name the server accepts for a new entry. */
  maxLength?: number
  className?: string
}

type Entry =
  | { key: string; kind: "none" }
  | { key: string; kind: "option" | "suggestion"; option: PickerOption }
  | { key: string; kind: "create"; name: string }

type Section = { id: string; label?: string; items: string[] }

type IndexedOption = {
  option: PickerOption
  labelLower: string
  haystack: string
}

type VisualRow =
  | { kind: "separator"; id: string }
  | { kind: "label"; id: string; label: string }
  | { kind: "entry"; entry: Entry; itemIndex: number }

const NONE = "__none__"
const CREATE = "__create__"

/** Lists longer than this virtualize so opening and typing stay instant. */
const VIRTUALIZE_THRESHOLD = 40
/** Row heights matching the Tailwind classes used in both list modes. */
const ROW_HEIGHT = 32
const SEPARATOR_HEIGHT = 13
const LABEL_HEIGHT = 26
const LIST_PADDING = 6

const EMPTY_SECTIONS: Section[] = []
const EMPTY_ENTRY_MAP = new Map<string, Entry>()
const EMPTY_INDEX_MAP = new Map<string, number>()
const EMPTY_VISUAL_ROWS: VisualRow[] = []
const EMPTY_NUMBERS: number[] = []

/**
 * A select whose field turns into its own search: one click opens the list
 * under it, typing narrows it, and a name nothing matches can be added.
 * Reports a selected ID, null for the "none" choice, or a name to create
 * (the form submits it and the server creates the entry with the record).
 */
export function EntityPicker(p: Props) {
  const [query, setQuery] = useState("")
  const picker = usePickerOpen()
  const open = picker.open
  const live = open || picker.fading
  // Hydrated right before an arrow or pointer press opens the closed list,
  // so Base UI resolves the chosen row's index synchronously without paying
  // O(N) on every closed render.
  const [hydrated, setHydrated] = useState(false)
  const [opening, setOpening] = useState(0)
  const [highlighted, setHighlighted] = useState(-1)
  const virtualizerRef = useRef<Virtualizer<HTMLDivElement, Element>>(null)
  const placement = usePickerPlacement()

  const hydrate = () => {
    if (!open && !picker.fading && !hydrated) flushSync(() => setHydrated(true))
  }

  // Each opening starts from the whole list. The search is cleared then,
  // not on closing, so a closing list fades out as it was; an opening by
  // typing keeps what was typed.
  const setOpen = (next: boolean, typed = false) => {
    // First: an opening during the fade ends it, which reports the close
    // complete before this opening sets up its fresh state.
    picker.setOpen(next, typed)
    if (next && !open) {
      if (!typed) setQuery("")
      setOpening((n) => n + 1)
    }
  }

  const onOpenChangeComplete = (done: boolean) => {
    picker.onOpenChangeComplete(done)
    if (!done) {
      setHydrated(false)
      setHighlighted(-1)
    }
  }

  const selectedId = p.value && "id" in p.value ? p.value.id : undefined
  // Closed with nothing selected: zero iteration over options or suggestions.
  const needsLookup = selectedId !== undefined || live || hydrated
  const optionById = useMemo(() => {
    if (!needsLookup) return null
    const map = new Map<string, PickerOption>()
    if (p.suggestions) {
      for (const option of p.suggestions) map.set(option.id, option)
    }
    for (const option of p.options) map.set(option.id, option)
    return map
  }, [needsLookup, p.options, p.suggestions])
  const selected = selectedId ? optionById?.get(selectedId) : undefined

  const typed = query.trim()
  const searching = live && typed !== ""
  // Pre-lowercased haystacks and exact-name set are built once per options
  // reference only when a search is active, never while closed or idle.
  const searchIndex = useMemo(() => {
    if (!searching) return null
    const indexList = (list: PickerOption[]): IndexedOption[] =>
      list.map((option) => {
        const labelLower = option.label.toLowerCase()
        const haystack =
          option.hint || option.meta
            ? `${labelLower} ${(option.hint ?? "").toLowerCase()} ${(option.meta ?? "").toLowerCase()}`
            : labelLower
        return { option, labelLower, haystack }
      })
    const options = indexList(p.options)
    const suggestions = p.suggestions ? indexList(p.suggestions) : []
    const exactNames = new Set<string>()
    for (const item of options) exactNames.add(item.labelLower)
    if (p.suggestionsTakeNames) {
      for (const item of suggestions) exactNames.add(item.labelLower)
    }
    return { options, suggestions, exactNames }
  }, [searching, p.options, p.suggestions, p.suggestionsTakeNames])

  const hasCreate = Boolean(p.createLabel)
  const shown = useMemo(() => {
    if (!live) {
      return {
        sections: EMPTY_SECTIONS,
        byKey: EMPTY_ENTRY_MAP,
        indexByKey: EMPTY_INDEX_MAP,
        totalEntries: 0,
        withIcons: false,
        visualRows: EMPTY_VISUAL_ROWS,
        itemToVisualIndex: EMPTY_NUMBERS,
      }
    }
    const folded = typed.toLowerCase()
    const main: Entry[] = []
    if (p.noneLabel && !typed) main.push({ key: NONE, kind: "none" })
    if (searchIndex) {
      for (const item of searchIndex.options) {
        if (item.haystack.includes(folded)) {
          main.push({
            key: item.option.id,
            kind: "option",
            option: item.option,
          })
        }
      }
    } else {
      for (const option of p.options) {
        main.push({ key: option.id, kind: "option", option })
      }
    }

    const suggested: Entry[] = []
    if (searchIndex) {
      for (const item of searchIndex.suggestions) {
        if (item.haystack.includes(folded)) {
          suggested.push({
            key: `s:${item.option.id}`,
            kind: "suggestion",
            option: item.option,
          })
        }
      }
    }

    const create: Entry[] =
      typed && hasCreate && !(searchIndex?.exactNames.has(folded) ?? false)
        ? [{ key: CREATE, kind: "create", name: typed }]
        : []

    const byKey = new Map<string, Entry>()
    const indexByKey = new Map<string, number>()
    const rawSections: { id: string; label?: string; entries: Entry[] }[] = [
      { id: "main", entries: main },
      { id: "suggestions", label: p.suggestionsLabel, entries: suggested },
      { id: "create", entries: create },
    ].filter((section) => section.entries.length > 0)

    const sections: Section[] = []
    const visualRows: VisualRow[] = []
    const itemToVisualIndex: number[] = []
    let itemIndex = 0

    for (let sIdx = 0; sIdx < rawSections.length; sIdx++) {
      const section = rawSections[sIdx]
      const items: string[] = []
      if (sIdx > 0) {
        visualRows.push({ kind: "separator", id: `sep:${section.id}` })
      }
      if (section.label) {
        visualRows.push({
          kind: "label",
          id: `lbl:${section.id}`,
          label: section.label,
        })
      }
      for (const entry of section.entries) {
        items.push(entry.key)
        byKey.set(entry.key, entry)
        indexByKey.set(entry.key, itemIndex)
        itemToVisualIndex.push(visualRows.length)
        visualRows.push({ kind: "entry", entry, itemIndex })
        itemIndex++
      }
      sections.push({ id: section.id, label: section.label, items })
    }

    const withIcons = p.options.some((o) => o.leading)
    return {
      sections,
      byKey,
      indexByKey,
      totalEntries: itemIndex,
      withIcons,
      visualRows,
      itemToVisualIndex,
    }
  }, [
    live,
    typed,
    searchIndex,
    p.options,
    p.noneLabel,
    p.suggestionsLabel,
    hasCreate,
  ])

  // What an opening without a search shows (see usePickerOpen): only built
  // when hydrated right before opening so closed renders stay O(1).
  const whole = useMemo<Section[]>(() => {
    if (!hydrated || live) return EMPTY_SECTIONS
    const items: string[] = []
    if (p.noneLabel) items.push(NONE)
    for (const option of p.options) items.push(option.id)
    return items.length > 0 ? [{ id: "main", items }] : EMPTY_SECTIONS
  }, [hydrated, live, p.noneLabel, p.options])

  const selectedKey = selected
    ? selected.id
    : p.value === null && p.noneLabel
      ? NONE
      : null
  const closedText = selected
    ? selected.label
    : p.value && "create" in p.value
      ? p.value.create
      : ""
  const placeholder =
    closedText || (p.value === null && p.noneLabel) || p.placeholder
  // The chosen entry's icon stays while its name becomes the placeholder.
  const leading =
    selected?.leading ??
    (p.value && "create" in p.value ? (
      <PlusIcon className="size-3.5 text-ink" />
    ) : null)

  const wholeCount = p.options.length + (p.noneLabel ? 1 : 0)
  const isVirtualized = live && shown.totalEntries > VIRTUALIZE_THRESHOLD
  const rootVirtualized = live
    ? isVirtualized
    : wholeCount > VIRTUALIZE_THRESHOLD
  const centerVisualIndex =
    !typed && selectedKey !== null
      ? (shown.itemToVisualIndex[shown.indexByKey.get(selectedKey) ?? -1] ?? -1)
      : -1

  return (
    <Combobox.Root
      items={picker.indexed(shown.sections, whole)}
      filter={null}
      virtualized={rootVirtualized}
      value={selectedKey}
      open={open}
      onOpenChange={(next, details) =>
        setOpen(next, details.reason === "input-change")
      }
      onOpenChangeComplete={onOpenChangeComplete}
      actionsRef={picker.actionsRef}
      inputValue={open ? query : closedText}
      onInputValueChange={(next, details) => {
        if (
          details.reason === "input-change" ||
          details.reason === "input-clear"
        ) {
          setQuery(next)
          virtualizerRef.current?.scrollToOffset(0)
        }
      }}
      onValueChange={(key) => {
        if (!key) return
        const strKey = key as string
        const entry = shown.byKey.get(strKey)
        if (entry) {
          if (entry.kind === "none") p.onChange(null)
          else if (entry.kind === "create") p.onChange({ create: entry.name })
          else p.onChange({ id: entry.option.id })
          setOpen(false)
          return
        }
        if (strKey === NONE) {
          p.onChange(null)
          setOpen(false)
          return
        }
        const id = strKey.startsWith("s:") ? strKey.slice(2) : strKey
        if (optionById?.has(id)) {
          p.onChange({ id })
          setOpen(false)
        }
      }}
      onItemHighlighted={(key, details) => {
        const next = key === undefined ? -1 : details.index
        setHighlighted((prev) => (prev === next ? prev : next))
        if (key !== undefined && details.reason === "keyboard") {
          const visualIndex = shown.itemToVisualIndex[details.index]
          if (visualIndex !== undefined)
            virtualizerRef.current?.scrollToIndex(visualIndex, {
              align: "auto",
            })
        }
      }}
      autoHighlight
      disabled={p.disabled}
    >
      <PickerField
        id={p.id}
        label={p.label}
        open={open}
        onOpen={() => {
          hydrate()
          setOpen(true)
        }}
        beforeArrowOpen={hydrate}
        beforePointerOpen={hydrate}
        onBlur={() => {
          if (!open && !picker.fading && hydrated) setHydrated(false)
        }}
        disabled={p.disabled}
        invalid={p.invalid}
        placeholder={placeholder}
        leading={leading}
        trailing={selected?.meta && <PickerMeta>{selected.meta}</PickerMeta>}
        anchorHidden={placement.anchorHidden}
        className={cn("h-10", p.className)}
        maxLength={p.maxLength}
      />
      {/* As wide as the field; a narrow one (two to a row on a phone)
          still leaves room for a card's name and currency. */}
      <PickerPopup
        positionerRef={placement.positionerRef}
        className="w-[max(var(--anchor-width),14rem)]"
      >
        <Combobox.Empty className="px-3 py-5 text-center text-sm text-muted-foreground empty:p-0">
          {p.emptyLabel}
        </Combobox.Empty>
        {isVirtualized ? (
          <VirtualizedEntityList
            open={live}
            visualRows={shown.visualRows}
            itemToVisualIndex={shown.itemToVisualIndex}
            totalEntries={shown.totalEntries}
            withIcons={shown.withIcons}
            noneLabel={p.noneLabel}
            createLabel={p.createLabel}
            highlighted={highlighted}
            centerVisualIndex={centerVisualIndex}
            opening={opening}
            virtualizerRef={virtualizerRef}
          />
        ) : (
          <Combobox.List className="no-scrollbar max-h-[min(17rem,var(--available-height))] scroll-py-1.5 overflow-y-auto p-1.5 outline-none data-empty:p-0">
            {(section: Section) => (
              <Combobox.Group
                key={section.id}
                items={section.items}
                className="not-first:before:mx-2.5 not-first:before:my-1.5 not-first:before:block not-first:before:h-px not-first:before:bg-foreground/8"
              >
                {section.label && (
                  <Combobox.GroupLabel className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                    {section.label}
                  </Combobox.GroupLabel>
                )}
                <Combobox.Collection>
                  {(key: string) => {
                    const entry = shown.byKey.get(key)
                    if (!entry) return null
                    return (
                      <PickerItem
                        key={key}
                        index={shown.indexByKey.get(key)}
                        value={key}
                        className="h-8"
                      >
                        <Row
                          entry={entry}
                          withIcons={shown.withIcons}
                          noneLabel={p.noneLabel}
                          createLabel={p.createLabel}
                        />
                        <PickerCheck />
                      </PickerItem>
                    )
                  }}
                </Combobox.Collection>
              </Combobox.Group>
            )}
          </Combobox.List>
        )}
      </PickerPopup>
    </Combobox.Root>
  )
}

function VirtualizedEntityList({
  open,
  visualRows,
  itemToVisualIndex,
  totalEntries,
  withIcons,
  noneLabel,
  createLabel,
  highlighted,
  centerVisualIndex,
  opening,
  virtualizerRef,
}: {
  open: boolean
  visualRows: VisualRow[]
  itemToVisualIndex: number[]
  totalEntries: number
  withIcons: boolean
  noneLabel?: string
  createLabel?: (name: string) => string
  highlighted: number
  centerVisualIndex: number
  opening: number
  virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>
}) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const highlightedVisual =
    highlighted >= 0 && highlighted < itemToVisualIndex.length
      ? itemToVisualIndex[highlighted]
      : -1
  // Keep the highlighted row mounted wherever the list is scrolled so Enter
  // selects it immediately and screen readers stay pointed at it.
  const rangeExtractor = useCallback(
    (range: Range) => {
      const rows = defaultRangeExtractor(range)
      if (highlightedVisual < 0 || highlightedVisual >= range.count) return rows
      if (rows.includes(highlightedVisual)) return rows
      return [...rows, highlightedVisual].sort((a, b) => a - b)
    },
    [highlightedVisual]
  )
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    enabled: open,
    count: visualRows.length,
    getScrollElement: () => scrollEl,
    estimateSize: (index) => {
      const row = visualRows[index]
      if (!row || row.kind === "entry") return ROW_HEIGHT
      return row.kind === "separator" ? SEPARATOR_HEIGHT : LABEL_HEIGHT
    },
    overscan: 8,
    paddingStart: LIST_PADDING,
    paddingEnd: LIST_PADDING,
    scrollPaddingStart: LIST_PADDING,
    scrollPaddingEnd: LIST_PADDING,
    rangeExtractor,
  })
  useImperativeHandle(virtualizerRef, () => virtualizer, [virtualizer])
  useLayoutEffect(() => virtualizer.measure(), [virtualizer, visualRows])
  useLayoutEffect(() => {
    if (!scrollEl) return
    if (centerVisualIndex >= 0) {
      virtualizer.scrollToIndex(centerVisualIndex, { align: "center" })
    } else {
      virtualizer.scrollToOffset(0)
    }
    // Only on each opening (or list mount), never while scrolling or hovering.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, scrollEl])
  const total = virtualizer.getTotalSize()

  return (
    <Combobox.List
      ref={setScrollEl}
      className="no-scrollbar h-[min(var(--total),17rem,var(--available-height,100svh))] overflow-y-auto overscroll-contain outline-none data-empty:hidden"
      style={{ "--total": `${total}px` } as CSSProperties}
    >
      <div role="presentation" className="relative" style={{ height: total }}>
        {virtualizer.getVirtualItems().map((vRow) => {
          const row = visualRows[vRow.index]
          if (!row) return null
          if (row.kind === "separator") {
            return (
              <div
                key={row.id}
                role="presentation"
                className="absolute inset-x-0 top-0 px-1.5"
                style={{ transform: `translateY(${vRow.start}px)` }}
              >
                <div className="mx-2.5 my-1.5 h-px bg-foreground/8" />
              </div>
            )
          }
          if (row.kind === "label") {
            return (
              <div
                key={row.id}
                role="presentation"
                className="absolute inset-x-0 top-0 px-1.5"
                style={{ transform: `translateY(${vRow.start}px)` }}
              >
                <div className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                  {row.label}
                </div>
              </div>
            )
          }
          return (
            <div
              key={row.entry.key}
              role="presentation"
              className="absolute inset-x-0 top-0 px-1.5"
              style={{ transform: `translateY(${vRow.start}px)` }}
            >
              <PickerItem
                index={row.itemIndex}
                value={row.entry.key}
                aria-setsize={totalEntries}
                aria-posinset={row.itemIndex + 1}
                className="h-8"
              >
                <Row
                  entry={row.entry}
                  withIcons={withIcons}
                  noneLabel={noneLabel}
                  createLabel={createLabel}
                />
                <PickerCheck />
              </PickerItem>
            </div>
          )
        })}
      </div>
    </Combobox.List>
  )
}

function Row({
  entry,
  withIcons,
  noneLabel,
  createLabel,
}: {
  entry: Entry
  withIcons: boolean
  noneLabel?: string
  createLabel?: (name: string) => string
}) {
  // Rows keep one icon column so names line up, with or without an icon.
  const spacer = withIcons && <span className="size-4 shrink-0" />
  if (entry.kind === "none")
    return (
      <>
        {spacer}
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {noneLabel}
        </span>
      </>
    )
  if (entry.kind === "create")
    return (
      <>
        <PlusIcon className="size-4 text-ink" />
        <span className="min-w-0 flex-1 truncate">
          {createLabel ? createLabel(entry.name) : entry.name}
        </span>
      </>
    )
  const { option } = entry
  return (
    <>
      {option.leading ?? spacer}
      {/* The name keeps its width and the bank takes what is left. When
          too little is left to read, the bank wraps onto a second line that
          is clipped, rather than showing as a stray letter. */}
      <span className="flex h-5 min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 overflow-hidden">
        <span className="max-w-full shrink-0 truncate">{option.label}</span>
        {option.hint && (
          <span className="min-w-12 flex-1 truncate text-xs text-muted-foreground">
            {option.hint}
          </span>
        )}
      </span>
      {option.meta && <PickerMeta>{option.meta}</PickerMeta>}
    </>
  )
}
