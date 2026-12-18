import {
  MutationObserver as QueryMutationObserver,
  useQueryClient,
} from "@tanstack/react-query"
import { UserRoundIcon, type LucideIcon } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { toast } from "@/lib/toast"
import {
  TEXT_MAX,
  type MethodKind,
  type Party,
  type PaymentMethod,
} from "@shared/domain"
import { useI18n } from "@/i18n"
import { api, ApiError, type Catalog } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { keys, useLookups } from "@/lib/queries"
import { workspaceSession } from "@/lib/workspace"
import {
  EntityPicker,
  type PickerOption,
  type PickerValue,
} from "./entity-picker"
import { METHOD_ICON, methodLabel } from "./money-chips"

export { METHOD_ICON, methodLabel, MethodChip, PartyChip } from "./money-chips"

const METHOD_LEADING = Object.fromEntries(
  (Object.entries(METHOD_ICON) as [MethodKind, LucideIcon][]).map(
    ([kind, Icon]) => [kind, <Icon className="size-4 text-muted-foreground" />]
  )
) as Record<MethodKind, ReactNode>

const PARTY_LEADING = <UserRoundIcon className="size-4 text-muted-foreground" />

/**
 * Folds a name as SQLite's lower() does (ASCII letters only): the rule that
 * keeps payer names unique, so the one to match a refused name by.
 */
const foldName = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

type Entry = { id: string; archivedAt: string | null }

/** Where a picker's entries live in the catalog. */
type Kind<T extends Entry> = {
  key: string
  list: (catalog: Catalog) => T[]
  withList: (catalog: Catalog, list: T[]) => Catalog
  nameOf: (entry: T) => string
  /** Names are unique: a refused name belongs to an entry already there. */
  uniqueNames?: boolean
}

const METHODS: Kind<PaymentMethod> = {
  key: "method",
  list: (catalog) => catalog.methods,
  withList: (catalog, methods) => ({ ...catalog, methods }),
  nameOf: (method) => method.label,
}

const PARTIES: Kind<Party> = {
  key: "party",
  list: (catalog) => catalog.parties,
  withList: (catalog, parties) => ({ ...catalog, parties }),
  nameOf: (party) => party.name,
  uniqueNames: true,
}

/** The catalog with an entry in it once, where the server sorts it. */
function withEntry<T extends Entry>(kind: Kind<T>, catalog: Catalog, entry: T) {
  const sortName = (e: T) => foldName(kind.nameOf(e))
  const list = [
    ...kind.list(catalog).filter((e) => e.id !== entry.id),
    entry,
  ].sort((a, b) =>
    sortName(a) < sortName(b) ? -1 : sortName(a) > sortName(b) ? 1 : 0
  )
  return kind.withList(catalog, list)
}

type Added =
  | { id: string }
  | { archived: string }
  | { error: unknown }
  /** Answered after the tab moved to another workspace or session. */
  | { gone: true }

/**
 * Entries being added, by workspace session, kind and name. Shared by
 * every picker so that a name picked again, from this form or one opened
 * since, waits for the request already sent instead of adding another.
 */
const inFlight = new Map<string, Promise<Added>>()

/**
 * The "Add" row of a picker that creates its entry at once, not when the
 * form is saved. The field shows the name while it is being added, and the
 * latest pick wins, whatever finishes first. A picker that has gone (the
 * form closed, the field hidden) picks nothing when the request ends.
 */
function useCreateOnPick<T extends Entry>({
  kind,
  onChange,
  onBusyChange,
  create,
}: {
  kind: Kind<T>
  onChange: (id: string | null) => void
  onBusyChange?: (busy: boolean) => void
  create: (name: string) => Promise<T>
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  const latest = useRef(0)
  // The form's handlers as they are when the request ends: its amounts
  // may have changed while the entry was being added.
  const handlers = useRef({ onChange, onBusyChange })
  useLayoutEffect(() => {
    handlers.current = { onChange, onBusyChange }
  })
  useEffect(
    () => () => {
      latest.current++
    },
    []
  )
  const [adding, setAdding] = useState<string | null>(null)

  const remember = (entry: T) => {
    // The catalog in the cache is the current workspace's.
    client.setQueryData<Catalog>(
      keys.catalog,
      (catalog) => catalog && withEntry(kind, catalog, entry)
    )
    void client.invalidateQueries({ queryKey: keys.catalog })
    void client.invalidateQueries({ queryKey: keys.money })
  }

  /** Adds in `place`, the workspace session the pick was made in. */
  const add = async (name: string, place: string): Promise<Added> => {
    const moved = () => workspaceSession() !== place
    try {
      const created = await create(name)
      if (moved()) return { gone: true }
      remember(created)
      return { id: created.id }
    } catch (error) {
      if (moved()) return { gone: true }
      // Added meanwhile elsewhere (another tab, an agent): pick that one,
      // unless it is archived, which a person picks knowingly.
      if (
        kind.uniqueNames &&
        error instanceof ApiError &&
        error.status === 409
      ) {
        const catalog = await api.catalog().catch(() => undefined)
        if (moved()) return { gone: true }
        const taken =
          catalog &&
          kind
            .list(catalog)
            .find((e) => foldName(kind.nameOf(e)) === foldName(name))
        if (taken) {
          remember(taken)
          return taken.archivedAt
            ? { archived: kind.nameOf(taken) }
            : { id: taken.id }
        }
      }
      return { error }
    }
  }

  const pick = async (next: PickerValue) => {
    const token = ++latest.current
    if (!next || "id" in next) {
      setAdding(null)
      handlers.current.onChange(next ? next.id : null)
      return
    }
    const name = next.create
    const place = workspaceSession()
    // Joined by the picker's own rule for one name (any letter case), which
    // is wider than the server's: "Ира" and "ира" are one payer here.
    const key = `${place}:${kind.key}:${name.toLowerCase()}`
    let request = inFlight.get(key)
    if (!request) {
      // A write as the app's others are: switching workspace waits for it.
      // Sent at once even when the browser thinks it is offline: a paused
      // add would block the form, then add what was abandoned meanwhile.
      const observer = new QueryMutationObserver(client, {
        mutationFn: () => add(name, place),
        networkMode: "always",
      })
      request = observer.mutate().finally(() => {
        inFlight.delete(key)
        observer.reset()
      })
      inFlight.set(key, request)
    }
    setAdding(name)
    handlers.current.onBusyChange?.(true)
    let result: Added
    try {
      result = await request
    } catch (error) {
      result = { error }
    } finally {
      // Busy is counted by the form, once per pick, even after this picker
      // has gone: the form may still be open.
      handlers.current.onBusyChange?.(false)
    }
    if (token !== latest.current) return
    setAdding(null)
    if ("gone" in result) return
    if ("id" in result) handlers.current.onChange(result.id)
    else if ("archived" in result)
      toast.error(t("money.partyArchived", { name: result.archived }))
    else toast.error(errorText(result.error))
  }

  return {
    pick,
    /** What the field shows: the name being added, or the chosen entry. */
    shown: (value: string | null): PickerValue =>
      adding !== null ? { create: adding } : value ? { id: value } : null,
  }
}

/** Card / account picker; typing a new name creates it on the spot. */
export function MethodPicker({
  value,
  onChange,
  id,
  onBusyChange,
}: {
  value: string | null
  onChange: (id: string | null) => void
  id?: string
  /** Lets a form block submission while a new entry is being created. */
  onBusyChange?: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const { methods: methodMap, catalog: data } = useLookups()
  const created = useCreateOnPick({
    kind: METHODS,
    onChange,
    onBusyChange,
    create: (label) => api.createMethod({ label, kind: "card" }),
  })
  // Only include an archived method when it is the current value, so switching
  // between active methods keeps the option array reference identical.
  const selectedArchivedId =
    value && methodMap.get(value)?.archivedAt ? value : null
  const methodsList = data?.methods
  const options = useMemo<PickerOption[]>(() => {
    if (!methodsList) return []
    const out: PickerOption[] = []
    for (const m of methodsList) {
      if (m.archivedAt && m.id !== selectedArchivedId) continue
      out.push({
        id: m.id,
        label: methodLabel(m),
        hint: m.institution ?? undefined,
        meta: m.currency ?? undefined,
        leading: METHOD_LEADING[m.kind],
      })
    }
    return out
  }, [methodsList, selectedArchivedId])
  return (
    <EntityPicker
      id={id}
      options={options}
      value={created.shown(value)}
      onChange={created.pick}
      placeholder={t("money.methodPlaceholder")}
      createLabel={(name) => t("money.createMethod", { name })}
      maxLength={TEXT_MAX.methodLabel}
      emptyLabel={t("command.empty")}
      noneLabel={t("money.noMethod")}
    />
  )
}

/** Who pays this charge back; typing a new name creates the payer. */
export function PartyPicker({
  value,
  onChange,
  id,
  onBusyChange,
}: {
  value: string | null
  onChange: (id: string | null) => void
  id?: string
  /** Lets a form block submission while a new entry is being created. */
  onBusyChange?: (busy: boolean) => void
}) {
  const { t } = useI18n()
  const { parties: partyMap, catalog: data } = useLookups()
  const created = useCreateOnPick({
    kind: PARTIES,
    onChange,
    onBusyChange,
    create: (name) =>
      api.createParty({ name, currency: data?.settings.reportingCurrency }),
  })
  const selectedArchivedId =
    value && partyMap.get(value)?.archivedAt ? value : null
  const partiesList = data?.parties
  const { options, suggestions } = useMemo(() => {
    if (!partiesList)
      return {
        options: [] as PickerOption[],
        suggestions: [] as PickerOption[],
      }
    const active: PickerOption[] = []
    const archived: PickerOption[] = []
    for (const p of partiesList) {
      const option: PickerOption = {
        id: p.id,
        label: p.name,
        meta: p.currency ?? undefined,
        leading: PARTY_LEADING,
      }
      if (!p.archivedAt || p.id === selectedArchivedId) active.push(option)
      else archived.push(option)
    }
    return { options: active, suggestions: archived }
  }, [partiesList, selectedArchivedId])
  return (
    <EntityPicker
      id={id}
      options={options}
      // Archived payers turn up in a search, marked as such: their names
      // stay taken, so they are picked, not added again.
      suggestions={suggestions}
      suggestionsLabel={t("money.archivedParties")}
      suggestionsTakeNames
      value={created.shown(value)}
      onChange={created.pick}
      placeholder={t("money.partyPlaceholder")}
      createLabel={(name) => t("money.createParty", { name })}
      maxLength={TEXT_MAX.payerName}
      emptyLabel={t("command.empty")}
      noneLabel={t("money.noParty")}
    />
  )
}
