import { Combobox } from "@base-ui/react/combobox"
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
  type Virtualizer,
} from "@tanstack/react-virtual"
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
  type RefObject,
} from "react"
import { flushSync } from "react-dom"
import { useIsMobile } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import { useTimeZoneData, type TimeZoneData } from "@/lib/time-zone-data"
import {
  browserTimeZone,
  buildZones,
  offsetLabel,
  readableZone,
  searchZones,
  sortZones,
  zoneDetail,
  zoneTitle,
  withOffsetAt,
  type Zone,
} from "@/lib/time-zones"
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

export { browserTimeZone, offsetLabel, readableZone }

function supportedZones(): string[] {
  try {
    return (
      Intl as unknown as { supportedValuesOf(key: string): string[] }
    ).supportedValuesOf("timeZone")
  } catch {
    return []
  }
}

/**
 * An "automatic" choice on top of the list: the value then follows a zone
 * the picker does not own (the device's), shown next to the label.
 */
export type AutomaticZone = {
  active: boolean
  /** The zone automatic stands for right now, when known. */
  zone?: string
  /** Not choosable yet (what it would mean is still being found out). */
  disabled?: boolean
  onPick: () => void
}

const AUTOMATIC = "automatic"

/** One zone's row data, for the trigger and the automatic choice. */
function useZone(zone: string | undefined, data: TimeZoneData | null) {
  const { locale } = useI18n()
  return useMemo(
    () =>
      zone
        ? buildZones({
            ids: [zone],
            data: data?.cities ?? null,
            names: data?.names ?? null,
            locale,
          })[0]
        : undefined,
    [zone, data, locale]
  )
}

let listed: {
  key: string
  data: TimeZoneData | null
  zones: Zone[]
  at: number
} | null = null

/**
 * The whole list, kept between openings and rebuilt when the value, the
 * city data or the language changes. Offsets follow daylight saving: a
 * list built in an earlier minute reads them again, from the cached
 * formatters.
 */
function listedZones(
  value: string,
  data: TimeZoneData | null,
  locale: string,
  now = new Date()
): Zone[] {
  const key = `${value} ${locale}`
  if (listed?.key !== key || listed.data !== data)
    listed = {
      key,
      data,
      at: now.getTime(),
      zones: buildZones({
        ids: [value, "UTC", ...supportedZones()],
        data: data?.cities ?? null,
        names: data?.names ?? null,
        locale,
        at: now,
      }),
    }
  // Clocks change on a minute's boundary.
  else if (
    Math.floor(now.getTime() / 60_000) !== Math.floor(listed.at / 60_000)
  )
    listed = {
      ...listed,
      at: now.getTime(),
      zones: listed.zones.map((zone) => withOffsetAt(zone, now)),
    }
  return listed.zones
}

/**
 * Builds the zone list once the user signals intent (hover, focus, open)
 * while the page is idle, so the formatters and names it needs are cached
 * before opening without holding up initial page paint.
 */
function useWarmZones(
  value: string,
  data: TimeZoneData | null,
  locale: string,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return
    const warm = () => listedZones(value, data, locale)
    // Safari 15 has no requestIdleCallback.
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(warm, { timeout: 2000 })
      return () => cancelIdleCallback(handle)
    }
    const handle = setTimeout(warm, 50)
    return () => clearTimeout(handle)
  }, [value, data, locale, enabled])
}

/** A row's height: the city, and under it the zone's name and country. */
const ROW = 44
/** The automatic choice also carries the rule under it. */
const AUTOMATIC_ROW = ROW + 9

type ZoneEntry = {
  key: string
  title: string
  detail: string
  offset: string
  disabled?: boolean
}

/**
 * Searchable IANA time zone select. Rows show the city a zone is known by,
 * its name and country, and its offset now. Search also finds the cities a
 * zone does not carry in its id: San Francisco is America/Los_Angeles, and
 * that is what gets stored. On desktop the field becomes the search, as in
 * the app's other pickers; on phones a bottom sheet with its own search,
 * because a long list anchored in a scrolling page fights the on-screen
 * keyboard. The list is virtualized: some 420 zones would otherwise take
 * the opening animation's time to render.
 */
export function TimeZonePicker({
  value,
  onChange,
  automatic,
  id,
  disabled,
  className,
}: {
  value: string
  onChange: (zone: string) => void
  automatic?: AutomaticZone
  id?: string
  disabled?: boolean
  className?: string
}) {
  const { t, locale } = useI18n()
  const mobile = useIsMobile()
  const picker = usePickerOpen()
  const open = picker.open
  // The list lives from an opening until its closing animation ends, so it
  // fades out as it was; each opening starts afresh.
  const [live, setLive] = useState(false)
  const [opening, setOpening] = useState(0)
  const [query, setQuery] = useState("")
  const placement = usePickerPlacement()
  const virtualizer = useRef<Virtualizer<HTMLDivElement, Element>>(null)
  // User intent (hover, focus, press, open) fetches data and warms the full
  // 420-zone list. Without intent, only the lightweight city JSON fetches
  // after initial paint is idle (so closed triggers still localize their
  // single city label in <1ms without warming all 420 zones).
  const [intent, setIntent] = useState(false)
  const [idleReady, setIdleReady] = useState(false)
  useEffect(() => {
    if (intent || open || idleReady) return
    const ready = () => setIdleReady(true)
    // Safari 15 has no requestIdleCallback.
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(ready, { timeout: 1000 })
      return () => cancelIdleCallback(handle)
    }
    const handle = setTimeout(ready, 200)
    return () => clearTimeout(handle)
  }, [intent, open, idleReady])
  const warmIntent = () => setIntent(true)
  const data = useTimeZoneData(open, intent || open || idleReady)
  useWarmZones(value, data, locale, intent || open)
  const zone = useZone(value, data)

  // City data arriving with the list open would reorder it under the
  // pointer and leave the highlight on a row that is no longer the best,
  // or no longer the chosen zone (Enter would take it: Base UI keeps a
  // highlight by its index). So a search with results keeps the data it
  // started with until the next keystroke, which also highlights the new
  // first row, and the whole list keeps it while a row is highlighted;
  // otherwise (nothing highlighted, or nothing found yet) the data applies
  // at once.
  const [listData, setListData] = useState(data)
  // The highlighted row stays rendered wherever the list is scrolled: Enter
  // takes it by its element, and screen readers are pointed at it.
  const [highlighted, setHighlighted] = useState(-1)
  // When an arrow key on the closed field is about to open the list: the
  // list Base UI indexes then, and the one the opening shows, are read for
  // that moment from the same data (see `beforeArrowOpen`).
  const [arrowAt, setArrowAt] = useState(0)
  if (!open && arrowAt && listData !== data) setListData(data)
  const searching = query.trim() !== ""
  // Read on each opening: offsets at that moment follow daylight saving.
  // The stored value and UTC are always choosable, even where the runtime
  // spells or lists them otherwise.
  const zones = useMemo(
    () =>
      live
        ? listedZones(
            value,
            listData,
            locale,
            arrowAt ? new Date(arrowAt) : undefined
          )
        : [],
    // `opening` reads the offsets again on each opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, opening, arrowAt, value, listData, locale]
  )
  const sorted = useMemo(() => sortZones(zones, locale), [zones, locale])
  const shown = useMemo(
    () =>
      searching
        ? searchZones(zones, query)
        : sorted.map((zone) => ({ zone, city: zone.city })),
    [zones, sorted, query, searching]
  )
  // A closing list fades out as it was: data waits for the next opening,
  // or for the arrow key that is about to make it.
  if (
    open &&
    listData !== data &&
    (searching ? shown.length === 0 : highlighted < 0)
  )
    setListData(data)

  // Read from the list's data, so the row stays as it was while closing.
  const autoZone = useZone(automatic?.zone, listData)
  const withAutomatic = !!automatic && !searching
  const automaticDisabled = automatic?.disabled
  // Kept between renders: a highlight moving under the pointer re-renders
  // the picker, and the list is some 420 rows.
  const entries = useMemo<ZoneEntry[]>(
    () => [
      ...(withAutomatic
        ? [
            {
              key: AUTOMATIC,
              title: t("timeZone.automatic"),
              detail: autoZone ? zoneTitle(autoZone) : "",
              offset: autoZone?.offsetLabel ?? "",
              disabled: automaticDisabled,
            },
          ]
        : []),
      ...shown.map(({ zone, city }) => ({
        key: zone.id,
        title: zoneTitle(zone, city),
        detail: zoneDetail(zone, city),
        offset: zone.offsetLabel,
      })),
    ],
    [withAutomatic, automaticDisabled, autoZone, t, shown]
  )
  const byKey = useMemo(
    () => new Map(entries.map((entry) => [entry.key, entry])),
    [entries]
  )
  const keys = useMemo(() => entries.map((entry) => entry.key), [entries])
  const chosen = automatic?.active ? AUTOMATIC : value
  // Closed, Base UI indexes the whole list, so that an arrow key opens it
  // on the chosen zone (see `usePickerOpen`). Building that list in every
  // closed render would hold up the page, so it is built for the arrow key
  // alone, in the order the opening shows. It goes once a list has gone, so
  // nothing opens on an index read earlier.
  const hasAutomatic = !!automatic
  const whole = useMemo(
    () =>
      arrowAt && !live
        ? [
            ...(hasAutomatic ? [AUTOMATIC] : []),
            ...sortZones(
              listedZones(value, data, locale, new Date(arrowAt)),
              locale
            ).map((zone) => zone.id),
          ]
        : [],
    [arrowAt, live, value, data, locale, hasAutomatic]
  )
  const title = zone ? zoneTitle(zone) : readableZone(value)

  const openList = (next: boolean, typed = false, byArrow = false) => {
    // First: an opening during the fade ends it, which reports the close
    // complete (the list is no longer live) before this one revives it.
    picker.setOpen(next, typed)
    if (next && !open) {
      // An opening by typing keeps what was typed.
      if (!typed) setQuery("")
      setListData(data)
      setLive(true)
      setOpening((n) => n + 1)
      // An arrow key's moment, which ending the fade has just cleared:
      // Base UI indexed the list read for it. Other openings read now.
      setArrowAt(byArrow ? arrowAt : 0)
    }
  }
  const closed = (next: boolean) => {
    picker.onOpenChangeComplete(next)
    if (!next) {
      setLive(false)
      setArrowAt(0)
    }
  }
  const root = {
    items: picker.indexed(keys, whole),
    filter: null,
    virtualized: true,
    value: chosen,
    open,
    onOpenChange: (
      next: boolean,
      details: Combobox.Root.OpenChangeEventDetails
    ) =>
      openList(
        next,
        details.reason === "input-change",
        details.reason === "list-navigation"
      ),
    onOpenChangeComplete: closed,
    actionsRef: picker.actionsRef,
    autoHighlight: searching,
    disabled,
    onInputValueChange: (
      next: string,
      details: Combobox.Root.ChangeEventDetails
    ) => {
      if (details.reason !== "input-change" && details.reason !== "input-clear")
        return
      setQuery(next)
      setListData(data)
      // New results start from their best match, not from wherever the
      // full list was scrolled.
      virtualizer.current?.scrollToOffset(0)
    },
    onValueChange: (key: string | null) => {
      if (!key) return
      // The chosen row again changes nothing, and saves nothing.
      if (key === chosen) {
        openList(false)
        return
      }
      if (key === AUTOMATIC) automatic?.onPick()
      else onChange(key)
      openList(false)
    },
    onItemHighlighted: (
      key: string | undefined,
      details: Combobox.Root.HighlightEventDetails
    ) => {
      setHighlighted(key === undefined ? -1 : details.index)
      // Rows the keyboard reaches come into view; the pointer only
      // highlights what is already there, so the list stays where the
      // wheel left it.
      if (key !== undefined && details.reason === "keyboard")
        virtualizer.current?.scrollToIndex(details.index, { align: "auto" })
    },
  }

  const list = (
    <ZoneOptions
      entries={entries}
      byKey={byKey}
      withAutomatic={withAutomatic}
      open={live}
      highlighted={highlighted}
      virtualizerRef={virtualizer}
      // On opening, and again when the data lands without a search, the
      // list centres on the chosen row.
      centerIndex={
        searching ? -1 : entries.findIndex((entry) => entry.key === chosen)
      }
      centerOn={listData}
      opening={opening}
      emptyLabel={t("timeZone.empty")}
    />
  )

  const trailing = (
    <>
      {zone?.offsetLabel && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {zone.offsetLabel}
        </span>
      )}
      {automatic?.active && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {t("timeZone.autoTag")}
        </span>
      )}
    </>
  )

  if (mobile)
    return (
      <Combobox.Root {...root} inline inputValue={query}>
        <div
          className="contents"
          onPointerOver={warmIntent}
          onFocus={warmIntent}
        >
          <PickerButton
            id={id}
            label={id ? undefined : t("settings.timeZone")}
            open={open}
            disabled={disabled}
            onPointerDown={warmIntent}
            onOpen={() => {
              setIntent(true)
              openList(true)
            }}
            trailing={trailing}
            className={className}
          >
            {title}
          </PickerButton>
        </div>
        <PickerSheet
          open={open}
          onOpenChange={(next) => openList(next)}
          onOpenChangeComplete={closed}
          title={t("settings.timeZone")}
          search={t("timeZone.search")}
          className="[--zone-list-max:60svh]"
        >
          {live && list}
        </PickerSheet>
      </Combobox.Root>
    )

  return (
    <Combobox.Root {...root} inputValue={open ? query : title}>
      <div
        className="contents"
        onPointerOver={warmIntent}
        onFocus={warmIntent}
        onPointerDown={warmIntent}
      >
        <PickerField
          id={id}
          label={id ? undefined : t("settings.timeZone")}
          open={open}
          onOpen={() => {
            setIntent(true)
            openList(true)
          }}
          // Synchronously: Base UI reads its index right after.
          beforeArrowOpen={() =>
            flushSync(() => {
              setIntent(true)
              setArrowAt(Date.now())
            })
          }
          disabled={disabled}
          placeholder={title}
          trailing={trailing}
          anchorHidden={placement.anchorHidden}
          className={className}
        />
      </div>
      <PickerPopup
        positionerRef={placement.positionerRef}
        className="w-[max(var(--anchor-width),22rem)]"
      >
        {list}
      </PickerPopup>
    </Combobox.Root>
  )
}

/**
 * The virtualizer behind the zone list: only the rows in view render, and
 * the highlighted one wherever it is. Opening on the chosen zone, the list
 * renders from its top until the scroll to that zone lands.
 */
function useZoneRows({
  open,
  count,
  withAutomatic,
  highlighted,
  scrollRef,
}: {
  open: boolean
  count: number
  withAutomatic: boolean
  highlighted: number
  scrollRef: RefObject<HTMLDivElement | null>
}) {
  const rangeExtractor = useCallback(
    (range: Range) => {
      const rows = defaultRangeExtractor(range)
      if (highlighted < 0 || highlighted >= range.count) return rows
      if (rows.includes(highlighted)) return rows
      return [...rows, highlighted].sort((a, b) => a - b)
    },
    [highlighted]
  )
  // The compiler leaves this hook unmemoized, which is what TanStack
  // Virtual needs: its instance changes in place as the list scrolls.
  // eslint-disable-next-line react-hooks/incompatible-library
  return useVirtualizer({
    enabled: open,
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      withAutomatic && index === 0 ? AUTOMATIC_ROW : ROW,
    overscan: 8,
    paddingStart: 4,
    paddingEnd: 4,
    scrollPaddingStart: 4,
    scrollPaddingEnd: 4,
    rangeExtractor,
  })
}

function ZoneOptions({
  entries,
  byKey,
  withAutomatic,
  open,
  highlighted,
  virtualizerRef,
  centerIndex,
  centerOn,
  opening,
  emptyLabel,
}: {
  entries: ZoneEntry[]
  byKey: Map<string, ZoneEntry>
  withAutomatic: boolean
  open: boolean
  highlighted: number
  virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>
  centerIndex: number
  centerOn: unknown
  /**
   * Counts openings: one that cuts the closing fade short keeps this list
   * mounted, scrolled where a search left it.
   */
  opening: number
  emptyLabel: string
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const virtualizer = useZoneRows({
    open,
    count: entries.length,
    withAutomatic,
    highlighted,
    scrollRef,
  })
  useImperativeHandle(virtualizerRef, () => virtualizer, [virtualizer])
  // Row sizes depend on whether the automatic row leads the list.
  useLayoutEffect(() => virtualizer.measure(), [virtualizer, withAutomatic])
  useLayoutEffect(() => {
    if (centerIndex >= 0)
      virtualizer.scrollToIndex(centerIndex, { align: "center" })
    // On opening and when the data lands, not on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerOn, opening])
  const total = virtualizer.getTotalSize()

  return (
    <>
      <Combobox.Empty className="px-3 py-5 text-center text-sm text-muted-foreground empty:p-0">
        {emptyLabel}
      </Combobox.Empty>
      <Combobox.List
        ref={scrollRef}
        className="no-scrollbar h-[min(var(--total),var(--zone-list-max,20rem),var(--available-height,100svh))] overflow-y-auto overscroll-contain outline-none data-empty:hidden"
        style={{ "--total": `${total}px` } as CSSProperties}
      >
        <div role="presentation" className="relative" style={{ height: total }}>
          {virtualizer.getVirtualItems().map((row) => {
            const entry = byKey.get(entries[row.index]?.key ?? "")
            if (!entry) return null
            const lead = entry.key === AUTOMATIC
            return (
              <div
                key={entry.key}
                role="presentation"
                className="absolute inset-x-0 top-0 px-1.5"
                style={{ transform: `translateY(${row.start}px)` }}
              >
                <PickerItem
                  index={row.index}
                  value={entry.key}
                  disabled={entry.disabled}
                  aria-setsize={entries.length}
                  aria-posinset={row.index + 1}
                  className="h-11 gap-3"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{entry.title}</span>
                    {entry.detail && (
                      <span className="truncate text-xs text-muted-foreground">
                        {entry.detail}
                      </span>
                    )}
                  </span>
                  {entry.offset && (
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {entry.offset}
                    </span>
                  )}
                  <PickerCheck />
                </PickerItem>
                {lead && <div className="mx-1 my-1 h-px bg-foreground/8" />}
              </div>
            )
          })}
        </div>
      </Combobox.List>
    </>
  )
}
