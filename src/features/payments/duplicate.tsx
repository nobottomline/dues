import { useQuery } from "@tanstack/react-query"
import type { LedgerRow } from "@shared/analytics"
import { Money } from "@/components/app/money"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { keys, useWrite } from "@/lib/queries"
import { type Lookups } from "@/features/payments/shared"

/** Links a record to the primary payment it duplicates (e.g. a USD invoice for a RUB reseller charge). */
export function DuplicateDialog({
  row,
  lookups,
  onClose,
}: {
  row: LedgerRow | null
  lookups: Lookups
  onClose: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const link = useWrite(
    (args: { id: string; primary: string }) =>
      api.updatePayment(args.id, { duplicateOfId: args.primary }),
    {
      success: t("form.saved"),
    }
  )
  // The same service within a month either way, closest first: the
  // server looks through the whole ledger for them.
  const found = useQuery({
    queryKey: [...keys.ledger, "duplicates", row?.id ?? ""],
    queryFn: ({ signal }) => api.paymentDuplicates(row!.id, signal),
    enabled: row !== null,
    // Closing keeps the list as it was while the dialog fades out; another
    // record never shows the last one's candidates while its own load.
    placeholderData: row === null ? (previous) => previous : undefined,
  })
  const candidates = found.data ?? []

  return (
    <ResponsiveDialog
      open={row !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t("payments.pickDuplicate")}
      description={t("payments.pickDuplicateHint")}
    >
      <ul className="-mx-1 flex flex-col">
        {found.isPending && (
          <li className="py-6 text-center text-sm text-muted-foreground">…</li>
        )}
        {found.isError && !found.data && (
          <li className="flex items-center justify-center gap-3 py-6 text-sm text-muted-foreground">
            {t("common.error")}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void found.refetch()}
            >
              {t("common.retry")}
            </Button>
          </li>
        )}
        {found.data?.length === 0 && (
          <li className="py-6 text-center text-sm text-muted-foreground">
            {t("command.empty")}
          </li>
        )}
        {candidates.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-wash"
              onClick={async () => {
                if (!row || link.isPending) return
                try {
                  await link.mutateAsync({ id: row.id, primary: c.id })
                } catch {
                  return // Said by useWrite.
                }
                onClose()
              }}
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{f.date(c.paidOn)}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {lookups.accounts.get(c.accountId)?.label} ·{" "}
                  {c.channel ?? t(`kind.${c.kind}`)}
                </div>
              </div>
              <Money
                minor={c.amountMinor}
                currency={c.currency}
                className="text-sm font-medium"
              />
            </button>
          </li>
        ))}
      </ul>
    </ResponsiveDialog>
  )
}
