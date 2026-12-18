import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useQueryClient } from "@tanstack/react-query"
import { dropFromPaymentPages, useWrite } from "@/lib/queries"

/** Confirms and deletes payments; `ids` null keeps it closed. */
export function DeletePaymentsDialog({
  ids,
  onClose,
  onDeleted,
}: {
  ids: string[] | null
  onClose: () => void
  onDeleted?: (ids: string[]) => void
}) {
  const { t } = useI18n()
  const client = useQueryClient()
  const remove = useWrite((ids: string[]) => api.deletePayments(ids), {
    success: (r) => t("payments.deleted", { count: r.deleted }),
    applied: (_, ids) => dropFromPaymentPages(client, ids),
  })
  return (
    <AlertDialog
      open={ids !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("action.delete")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("payments.deleteConfirm", { count: ids?.length ?? 0 })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={async () => {
              // A second click while the first delete is on its way.
              if (!ids || remove.isPending) return
              try {
                await remove.mutateAsync(ids)
              } catch {
                // Said by useWrite; the dialog stays open to try again.
                return
              }
              onDeleted?.(ids)
              onClose()
            }}
          >
            {t("action.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
