import { Combobox } from "@base-ui/react/combobox"
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react"
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { useCollisionBounds } from "@/components/ui/overlay-boundary"
import { cn } from "@/lib/utils"

/*
 * The pieces every searchable picker shares (cards, payers, services, time
 * zones, currencies): a field drawn like the app's select triggers that
 * turns into its own search when opened, and a list under it that opens
 * with the same motion as every other menu. A long list on a phone opens
 * in a bottom sheet with a search of its own instead: anchored in a
 * scrolling page, it would fight the on-screen keyboard.
 */

/** Rows and their highlight, as in the app's selects and menus. */
export const PICKER_ITEM =
  "group/item flex cursor-default items-center gap-2.5 rounded-lg px-2.5 outline-none select-none data-highlighted:bg-wash data-highlighted:text-foreground data-disabled:opacity-50 [&_svg]:shrink-0"

/**
 * A row of a picker's list. It commits on click only: mobile WebKit can
 * drop the tap's click when pointer-down is canceled, and a tap can also
 * synthesize a mouseup that would pick a second time.
 */
export function PickerItem({
  className,
  ...props
}: Omit<Combobox.Item.Props, "className"> & { className?: string }) {
  return (
    <Combobox.Item
      {...props}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "touch") event.preventBaseUIHandler()
      }}
      onMouseUp={(event) => event.preventBaseUIHandler()}
      className={cn(PICKER_ITEM, className)}
    />
  )
}

/** A right-hand code (a currency) or figure (an offset), muted. */
export function PickerMeta({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "shrink-0 font-figure text-[11.5px] leading-none text-muted-foreground tabular-nums",
        className
      )}
    >
      {children}
    </span>
  )
}

/** The chosen row's check; it keeps its column on every other row. */
export function PickerCheck() {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center opacity-0 group-aria-selected/item:opacity-100">
      <CheckIcon className="size-4" />
    </span>
  )
}

/**
 * Hides an open list (and its Enter) when the field scrolls out of view.
 * The list keeps inside the dialog or sheet its field sits in on its own:
 * see PickerPopup.
 */
export function usePickerPlacement() {
  const positionerRef = useRef<HTMLDivElement>(null)
  const anchorHidden = () =>
    positionerRef.current?.hasAttribute("data-anchor-hidden") ?? false
  return { positionerRef, anchorHidden }
}

/**
 * Opens and closes a picker's list, and says which list Base UI indexes.
 * Base UI finds the chosen row's index while the list is closed, and keeps
 * the highlighted row through an opening that cuts the closing fade short.
 * Read from a list a search had narrowed, either points at another row of
 * the whole list an opening shows, and Enter would take it. So once the
 * fade has ended Base UI indexes the whole list, and an opening during the
 * fade ends it first. Until then the list fades out as it was. Pass
 * `actionsRef`, `onOpenChangeComplete` and `indexed(...)` as `items` to
 * `Combobox.Root`, and close it through `actionsRef` from outside its
 * events.
 */
export function usePickerOpen() {
  const actionsRef = useRef<Combobox.Root.Actions>(null)
  const [open, setOpenState] = useState(false)
  // From a close until its fade has ended.
  const [fading, setFading] = useState(false)
  const setOpen = (next: boolean, typed = false) => {
    if (next === open) return
    // An opening by typing keeps the narrowed list it types into, with its
    // best row highlighted; ending the fade would clear what was typed.
    if (next && fading && !typed) actionsRef.current?.unmount()
    setFading(!next)
    setOpenState(next)
  }
  const onOpenChangeComplete = (done: boolean) => {
    if (!done) setFading(false)
  }
  const indexed = <T,>(shown: T, whole: T) => (open || fading ? shown : whole)
  return { open, fading, setOpen, actionsRef, onOpenChangeComplete, indexed }
}

/**
 * The closed field shows the choice; opened, its text becomes the
 * placeholder and what is typed searches. Nothing in it moves on opening:
 * the leading icon and the text keep their places.
 */
export function PickerField({
  id,
  open,
  onOpen,
  beforeArrowOpen,
  beforePointerOpen,
  onBlur,
  disabled,
  invalid,
  placeholder,
  label,
  leading,
  trailing,
  anchorHidden,
  fieldRef,
  className,
  maxLength,
}: {
  id?: string
  open: boolean
  onOpen: () => void
  /**
   * An arrow key in the closed field, before Base UI opens the list on the
   * row its index names: a list that indexes late brings its rows in here.
   */
  beforeArrowOpen?: () => void
  /**
   * A pointer press in the closed field, before Base UI opens the list: a
   * list that indexes late brings its rows in here so selection index syncs.
   */
  beforePointerOpen?: () => void
  onBlur?: () => void
  disabled?: boolean
  invalid?: boolean
  placeholder: string
  /** Names the field when no visible label points at it. */
  label?: string
  leading?: ReactNode
  /** Shown while closed, before the chevron: a currency, an offset. */
  trailing?: ReactNode
  anchorHidden: () => boolean
  fieldRef?: Ref<HTMLDivElement>
  className?: string
  /** The longest name the field can add, when typing adds one. */
  maxLength?: number
}) {
  // Focus reached by keyboard gets the focus ring. A click opens the list,
  // and the field only marks itself as the one being edited, as a select
  // does; after a pick it rests like the selects beside it.
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  // A pick leaves the caret after the chosen name, and WebKit scrolls a
  // long one to show its end ("rd ·· 4242"). The closed field reads from
  // the start, as the selects around it.
  const inputRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input || open) return
    if (document.activeElement === input) input.setSelectionRange(0, 0)
    input.scrollLeft = 0
  }, [open, placeholder])
  return (
    <Combobox.InputGroup
      ref={fieldRef}
      aria-invalid={invalid || undefined}
      data-open={open || undefined}
      data-focus-ring={keyboardFocus || undefined}
      onPointerDown={() => {
        setKeyboardFocus(false)
        if (!open && !disabled) beforePointerOpen?.()
      }}
      className={cn(
        "flex h-8 w-full min-w-0 cursor-text items-center gap-2 rounded-lg border border-foreground/12 bg-card pr-2 pl-2.5 text-sm transition-[border-color,box-shadow] has-disabled:cursor-not-allowed has-disabled:opacity-50 aria-invalid:border-destructive data-focus-ring:border-ring data-focus-ring:ring-1 data-focus-ring:ring-ring aria-invalid:data-focus-ring:border-destructive aria-invalid:data-focus-ring:ring-destructive dark:bg-wash data-open:border-ring",
        className
      )}
    >
      {leading && (
        <span
          aria-hidden
          className="pointer-events-none flex size-4 shrink-0 items-center justify-center"
        >
          {leading}
        </span>
      )}
      <Combobox.Input
        ref={inputRef}
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        onClick={() => {
          // A touch click can focus the input without a mouse-down event.
          if (!disabled) onOpen()
        }}
        onKeyUp={(event) => {
          if (event.key === "Tab") setKeyboardFocus(true)
        }}
        onBlur={() => {
          setKeyboardFocus(false)
          onBlur?.()
        }}
        onPaste={(event) => {
          // Pasted text starts a new search too.
          if (!open) event.currentTarget.select()
        }}
        onKeyDown={(event) => {
          // The closed field holds the chosen name; typing there starts a
          // new search instead of editing the name, and deleting opens the
          // whole list.
          if (!open && !event.ctrlKey && !event.metaKey && !event.altKey) {
            const erase = event.key === "Backspace" || event.key === "Delete"
            if (erase || event.key.length === 1) event.currentTarget.select()
            if (erase && !disabled) onOpen()
            const arrow = event.key === "ArrowDown" || event.key === "ArrowUp"
            if (arrow && !event.shiftKey && !disabled) beforeArrowOpen?.()
          }
          if (event.key !== "Enter") return
          if (event.nativeEvent.isComposing || event.which === 229) {
            // Let the input method handle Enter without picking a row.
            event.preventBaseUIHandler()
            return
          }
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
            return
          // Enter belongs to the picker, even with no row to pick: it never
          // submits the form around it.
          event.preventDefault()
          if (!open || anchorHidden()) {
            event.preventBaseUIHandler()
            if (!open) onOpen()
          }
        }}
        className={cn(
          "h-full min-w-0 flex-1 truncate bg-transparent text-base outline-hidden placeholder:text-muted-foreground md:text-sm",
          // Closed, the field keeps focus for the keys but is not being
          // edited: typing replaces the whole name. A caret before the
          // name would say otherwise.
          !open && "caret-transparent"
        )}
      />
      {!open && trailing}
      <Combobox.Trigger
        aria-label={label ?? placeholder}
        className="-mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none"
      >
        <ChevronDownIcon className="pointer-events-none size-4" />
      </Combobox.Trigger>
    </Combobox.InputGroup>
  )
}

/**
 * The list's popup, under the field and no wider than it needs to be. It
 * stays inside the dialog, sheet or drawer the field sits in: it flips
 * above the field when there is more room there, and its list shrinks to
 * the room left (`--available-height`) and scrolls.
 */
export function PickerPopup({
  positionerRef,
  className,
  children,
}: {
  positionerRef: Ref<HTMLDivElement>
  className?: string
  children: ReactNode
}) {
  const bounds = useCollisionBounds()
  return (
    <Combobox.Portal>
      <Combobox.Positioner
        ref={positionerRef}
        className="isolate z-50 data-[anchor-hidden]:invisible"
        sideOffset={4}
        align="start"
        {...bounds}
        collisionAvoidance={{ fallbackAxisSide: "none" }}
      >
        <Combobox.Popup
          className={cn(
            "max-w-(--available-width) origin-(--transform-origin) overflow-hidden rounded-2xl glass text-sm text-popover-foreground outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className
          )}
        >
          {children}
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  )
}

/** A phone's field: drawn like the desktop one, it opens the sheet. */
export function PickerButton({
  id,
  label,
  open,
  disabled,
  onOpen,
  onPointerDown,
  trailing,
  className,
  children,
}: {
  id?: string
  /** Names the button when no visible label points at it. */
  label?: string
  open: boolean
  disabled?: boolean
  onOpen: () => void
  /** Before the press opens the sheet: time to fetch what it shows. */
  onPointerDown?: () => void
  /** After the choice, before the chevron: a currency, an offset. */
  trailing?: ReactNode
  className?: string
  /** The choice. */
  children: ReactNode
}) {
  return (
    <button
      type="button"
      id={id}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={disabled}
      onPointerDown={onPointerDown}
      onClick={onOpen}
      className={cn(
        "flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border border-foreground/12 bg-card pr-2 pl-2.5 text-left text-sm whitespace-nowrap transition-[color,background-color,border-color,box-shadow] outline-none select-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:border-ring dark:bg-wash",
        className
      )}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
      <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * A phone's list: a bottom sheet with its title, a search when the list is
 * long enough to need one, and the list. Render it inside an inline
 * `Combobox.Root` whose input value is the search.
 */
export function PickerSheet({
  open,
  onOpenChange,
  onOpenChangeComplete,
  title,
  search,
  className,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  title: string
  /** The search's placeholder; no search without one. */
  search?: string
  /** Sizes the list's container. */
  className?: string
  children: ReactNode
}) {
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      showSwipeHandle
    >
      <DrawerContent className="max-h-[85svh]">
        <DrawerHeader className="text-left">
          <DrawerTitle>{title}</DrawerTitle>
        </DrawerHeader>
        {/* A closing sheet takes no more taps (with Safari 15.4 fallback). */}
        <div
          inert={!open}
          aria-hidden={!open || undefined}
          className={cn(
            "flex min-h-0 flex-col gap-2 px-5 pb-2 safe-bottom",
            !open && "pointer-events-none"
          )}
        >
          {search !== undefined && (
            <Combobox.InputGroup className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-foreground/12 bg-card px-2.5 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-1 focus-within:ring-ring dark:bg-wash">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
              <Combobox.Input
                aria-label={title}
                placeholder={search}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && event.nativeEvent.isComposing)
                    event.preventBaseUIHandler()
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground"
              />
            </Combobox.InputGroup>
          )}
          <div className={cn("-mx-3 min-h-0", className)}>{children}</div>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
