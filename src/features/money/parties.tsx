import { useEffect, useRef, useState } from "react"
import { type Party, TEXT_MAX } from "@shared/domain"
import { COMMON_CURRENCIES } from "@shared/money"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { LanguageName } from "@/components/app/language-select"
import { isLocale, LANGUAGE_IDS, type Locale } from "@shared/locales"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { catalogQuery, useLookups, useWrite } from "@/lib/queries"
import { errorMessageKey } from "@/lib/errors"
import { workspaceSession } from "@/lib/workspace"

export function PartyDialog({
  open,
  party,
  onOpenChange,
}: {
  open: boolean
  party?: Party
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={party ? party.name : t("money.addParty")}
      description={t("money.partyDialogHint")}
    >
      {open && (
        <PartyForm
          key={party?.id ?? "new"}
          party={party}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

/** The select's value for "no language of its own". */
const AUTO = "auto"

/** The server's refusal of a payer name another payer holds. */
const nameTaken = (error: unknown) =>
  error instanceof ApiError && errorMessageKey(error) === "error.payerNameTaken"

export function PartyForm({
  party,
  onDone,
}: {
  party?: Party
  onDone: () => void
}) {
  const { t } = useI18n()
  const lookups = useLookups()
  const [name, setName] = useState(party?.name ?? "")
  const [currency, setCurrency] = useState(
    party?.currency ?? lookups.catalog?.settings.reportingCurrency ?? "USD"
  )
  const [locale, setLocale] = useState<Locale | null>(party?.locale ?? null)
  const [paymentDetails, setPaymentDetails] = useState(
    party?.paymentDetails ?? ""
  )
  const save = useWrite(
    (body: object) =>
      party ? api.updateParty(party.id, body) : api.createParty(body),
    {
      success: t("form.saved"),
      // A name taken meanwhile is said under the field, by whom.
      failed: (error) => (nameTaken(error) ? null : {}),
    }
  )
  const client = useQueryClient()
  // The name as typed now, for an answer that comes after an edit.
  const typed = useRef(name)
  // The list is being read again to name who holds the name.
  const [checking, setChecking] = useState(false)
  // A form closed meanwhile closes nothing: another may be open by then.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const restore = useWrite(
    (taken: Party) => api.updateParty(taken.id, { archived: false }),
    { success: (taken) => t("money.partyRestored", { name: taken.name }) }
  )
  // The payer who holds the name, by the pickers' rule: any letter case,
  // stricter than the server's (which folds only ASCII). The closest match
  // wins: the same name, then the server's rule, then any letter case.
  const [clash, setClash] = useState<{ archived: Party | null } | null>(null)
  const holder = (parties: Party[] | undefined, typed: string) => {
    const others = (parties ?? []).filter((p) => p.id !== party?.id)
    const name = typed.trim()
    const ascii = (text: string) =>
      text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
    return (
      others.find((p) => p.name === name) ??
      others.find((p) => ascii(p.name) === ascii(name)) ??
      others.find((p) => p.name.toLowerCase() === name.toLowerCase()) ??
      null
    )
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim()) return
        // A name kept as it was is not checked again: two payers may differ
        // in letter case the server tells apart.
        const renamed = name.trim() !== party?.name
        let taken: Party | null = null
        // Checked against the list as it is now: a payer may have been
        // added, archived, restored or renamed since it was read, and the
        // server itself tells apart names that differ in a non-ASCII
        // letter's case ("Тётя", "ТЁТЯ").
        if (renamed) {
          const sent = name
          const place = workspaceSession()
          setChecking(true)
          const fresh = await client
            .fetchQuery({ ...catalogQuery, staleTime: 0 })
            .catch(() => undefined)
            .finally(() => setChecking(false))
          // Closed, edited, or left for another workspace or session
          // meanwhile: nothing is saved for it.
          if (
            typed.current !== sent ||
            !alive.current ||
            workspaceSession() !== place
          )
            return
          taken = holder(fresh?.parties ?? lookups.catalog?.parties, sent)
        }
        if (taken)
          return setClash({ archived: taken.archivedAt ? taken : null })
        // The session the save was made in, for its answer.
        const saving = workspaceSession()
        try {
          await save.mutateAsync({ name, currency, locale, paymentDetails })
          if (alive.current) onDone()
        } catch (error) {
          if (!nameTaken(error)) return
          // Taken since the list was read: say by whom, from the list now,
          // unless the name was changed meanwhile.
          const sent = name
          const place = saving
          setChecking(true)
          const fresh = await client
            .fetchQuery({ ...catalogQuery, staleTime: 0 })
            .catch(() => undefined)
            .finally(() => setChecking(false))
          if (
            typed.current !== sent ||
            !alive.current ||
            workspaceSession() !== place
          )
            return
          const taken = holder(fresh?.parties ?? lookups.catalog?.parties, sent)
          setClash({ archived: taken?.archivedAt ? taken : null })
        }
      }}
    >
      <FieldGroup className="gap-4">
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field>
            <FieldLabel htmlFor="pt-name">{t("form.name")}</FieldLabel>
            <Input
              id="pt-name"
              maxLength={TEXT_MAX.payerName}
              value={name}
              aria-invalid={!!clash || undefined}
              aria-describedby={clash ? "pt-name-taken" : undefined}
              onChange={(e) => {
                setName(e.target.value)
                typed.current = e.target.value
                setClash(null)
              }}
              placeholder={t("money.partyNamePlaceholder")}
              autoFocus
              required
            />
          </Field>
          <Field>
            <FieldLabel>{t("form.currency")}</FieldLabel>
            <Select
              value={currency}
              onValueChange={(v) => setCurrency(v as string)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COMMON_CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {clash && (
          <FieldError
            id="pt-name-taken"
            className="-mt-2 [overflow-wrap:anywhere]"
          >
            {!clash.archived ? (
              t("error.payerNameTaken")
            ) : party ? (
              t("money.nameArchivedRename", { name: clash.archived.name })
            ) : (
              // Bringing them back is what someone adding them again wants.
              <>
                {t("money.nameArchived", { name: clash.archived.name })}{" "}
                <button
                  type="button"
                  className="font-medium underline underline-offset-2"
                  disabled={restore.isPending || save.isPending || checking}
                  onClick={() =>
                    void restore.mutateAsync(clash.archived!).then(
                      () => alive.current && onDone(),
                      () => undefined
                    )
                  }
                >
                  {t("action.unarchive")}
                </button>
              </>
            )}
          </FieldError>
        )}
        <Field>
          <FieldLabel>{t("money.partyLanguage")}</FieldLabel>
          <Select
            value={locale ?? AUTO}
            onValueChange={(v) => setLocale(isLocale(v) ? v : null)}
          >
            <SelectTrigger className="w-full">
              <SelectValue>
                {locale ? (
                  <LanguageName locale={locale} />
                ) : (
                  t("money.partyLanguageAuto")
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>
                {t("money.partyLanguageAuto")}
              </SelectItem>
              {LANGUAGE_IDS.map((l) => (
                <SelectItem key={l} value={l}>
                  <LanguageName locale={l} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="pt-details">
            {t("money.paymentDetails")}
          </FieldLabel>
          <Textarea
            id="pt-details"
            rows={2}
            maxLength={TEXT_MAX.paymentDetails}
            value={paymentDetails}
            onChange={(e) => setPaymentDetails(e.target.value)}
            placeholder={t("money.paymentDetailsPlaceholder")}
          />
          <FieldDescription>{t("money.paymentDetailsHint")}</FieldDescription>
        </Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onDone}>
            {t("action.cancel")}
          </Button>
          <Button
            type="submit"
            disabled={save.isPending || restore.isPending || checking}
          >
            {party ? t("action.saveChanges") : t("action.create")}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}
