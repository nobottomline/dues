import { FileUpIcon } from "lucide-react"
import { useEffect, useMemo, useState, type ChangeEvent, useRef } from "react"
import { toast } from "@/lib/toast"
import { MAX_STATEMENT_BYTES } from "@shared/limits"
import type { MoneyAccount } from "@shared/spending"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useWindowFileDrop } from "@/hooks/use-file-drop"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { api, type ImportPreview } from "@/lib/api"
import { useErrorText, type ErrorCopy } from "@/lib/errors"
import { useFormat } from "@/lib/format"
import { useSpendingCatalogScoped, useWrite } from "@/lib/queries"
import {
  fileToBase64,
  isStatementFile,
  oneStatement,
  STATEMENT_ACCEPT,
} from "./statement-files"

export { fileToBase64, isStatementFile, oneStatement }

/** A statement the server could not read, or a file the browser could not. */
const STATEMENT_ERRORS: ErrorCopy = {
  fallback: "error.unreadable",
  status: { 422: "error.notStatement" },
}

export function ImportFlow({
  onDone,
  initialFile,
}: {
  onDone: () => void
  /** A file dropped on the page before the dialog opened. */
  initialFile?: File
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const f = useFormat()
  const sp = useSpendingCatalogScoped()
  const { accountsById, accountsByCurrency } = useMemo(() => {
    const byId = new Map<string, MoneyAccount>()
    const byCurrency = new Map<string, MoneyAccount[]>()
    for (const a of sp.data?.accounts ?? []) {
      byId.set(a.id, a)
      let bucket = byCurrency.get(a.currency)
      if (!bucket) byCurrency.set(a.currency, (bucket = []))
      bucket.push(a)
    }
    return { accountsById: byId, accountsByCurrency: byCurrency }
  }, [sp.data?.accounts])
  const [file, setFile] = useState<{ name: string; data: string } | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [assign, setAssign] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  // Counts depend on the account a group goes to: ask again for the
  // choice. Only the answer to the latest choice counts, and importing
  // waits for it.
  const asked = useRef(0)
  const [checking, setChecking] = useState(false)
  // The counts on screen are for an older choice: no import until fresh.
  const [stale, setStale] = useState(false)
  const commit = useWrite(
    () =>
      api.importStatement({ fileName: file!.name, data: file!.data, assign }),
    {
      success: (r) => {
        const merged = r.batches.reduce((s, b) => s + b.rowsMerged, 0)
        const done = t("spending.imported", {
          rows: r.batches.reduce((s, b) => s + b.rowsNew, 0),
          transfers: r.transfersPaired,
          payments: r.paymentsMatched,
        })
        return merged
          ? `${done} · ${t("spending.importedMerged", { n: merged })}`
          : done
      },
      failed: STATEMENT_ERRORS,
    }
  )

  const intake = async (chosen: File) => {
    if (!isStatementFile(chosen)) {
      toast.error(t("spending.unsupportedFile", { name: chosen.name }))
      return
    }
    // Refused before reading: a large file would be encoded for nothing.
    if (chosen.size > MAX_STATEMENT_BYTES) {
      toast.error(
        t("spending.fileTooLarge", { mb: MAX_STATEMENT_BYTES / 1024 / 1024 })
      )
      return
    }
    // A new file replaces the previous preview; nothing can be confirmed until it is checked.
    asked.current += 1
    setChecking(false)
    setStale(false)
    setPreview(null)
    setFile(null)
    setBusy(true)
    try {
      const data = await fileToBase64(chosen)
      const result = await api.previewStatement({ fileName: chosen.name, data })
      setFile({ name: chosen.name, data })
      setPreview(result)
      setAssign(
        Object.fromEntries(
          result.groups.map((g) => [g.key, g.accountId ?? "new"])
        )
      )
    } catch (error) {
      toast.error(errorText(error, { ...STATEMENT_ERRORS, read: true }))
    } finally {
      setBusy(false)
    }
  }

  const take = (files: File[]) => {
    const one = oneStatement(files, t)
    if (one) void intake(one)
  }

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0]
    // Cleared so that choosing the same file again, after an error or a
    // change to it, is still a change.
    e.target.value = ""
    if (chosen) void intake(chosen)
  }

  // A new file can come while nothing is being read or imported.
  const accepting = !busy && !commit.isPending
  // While the dialog is open, a file dropped anywhere on it is the one to
  // import: the zone shows where, but missing it by a few pixels is no error.
  const dragging = useWindowFileDrop({
    enabled: true,
    accepts: () => accepting,
    onDrop: take,
  })

  const choose = (key: string, value: string) => {
    const next = { ...assign, [key]: value }
    setAssign(next)
    if (!file) return
    const ticket = ++asked.current
    setChecking(true)
    setStale(true)
    void api
      .previewStatement({ fileName: file.name, data: file.data, assign: next })
      .then((result) => {
        if (ticket !== asked.current) return
        setPreview(result)
        setStale(false)
      })
      .catch((error) => {
        if (ticket === asked.current)
          toast.error(errorText(error, { ...STATEMENT_ERRORS, read: true }))
      })
      .finally(() => {
        if (ticket === asked.current) setChecking(false)
      })
  }

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const started = useRef(false)
  useEffect(() => {
    if (started.current || !initialFile) return
    started.current = true
    void intake(initialFile)
    // Taken once, on opening; later files come through the picker or a drop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <label
        data-dragging={dragging ? "" : undefined}
        aria-busy={busy}
        className="group/zone flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-foreground/20 px-4 py-8 text-center text-[13px] text-muted-foreground transition-[color,background-color,border-color,box-shadow] duration-150 hover:bg-wash has-focus-visible:border-solid has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/25 has-disabled:cursor-default has-disabled:hover:bg-transparent data-dragging:border-brand data-dragging:bg-brand/5"
      >
        {busy ? (
          <Spinner className="size-5" />
        ) : (
          <FileUpIcon className="size-5 group-data-dragging/zone:text-brand" />
        )}
        <span className="text-foreground">
          {dragging
            ? t("spending.dropToImport")
            : (file?.name ?? t("spending.chooseFile"))}
        </span>
        <span className="text-[12px]">{t("spending.formats")}</span>
        <input
          type="file"
          accept={STATEMENT_ACCEPT}
          className="sr-only"
          onChange={pick}
          disabled={!accepting}
        />
      </label>
      {preview && (
        <ul className="flex flex-col gap-3">
          {preview.groups.map((g) => (
            <li key={g.key} className="rounded-lg bg-wash p-3 text-[13px]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{g.name}</span>
                <span className="text-[12px] text-muted-foreground">
                  {g.periodFrom && g.periodTo
                    ? `${f.date(g.periodFrom)} – ${f.date(g.periodTo)}`
                    : ""}
                </span>
              </div>
              <div className="mt-1 text-[12px] text-muted-foreground">
                {g.alreadyImported
                  ? t("spending.alreadyImported")
                  : [
                      t("spending.rows", { rows: g.rows }),
                      t("spending.rowsNew", { n: g.newRows }),
                      g.handRows > 0 &&
                        t("spending.rowsHand", { n: g.handRows }),
                      g.rows - g.newRows - g.handRows > 0 &&
                        t("spending.rowsKnown", {
                          n: g.rows - g.newRows - g.handRows,
                        }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </div>
              <div className="mt-2">
                <Select
                  value={assign[g.key] ?? "new"}
                  onValueChange={(v) => v && choose(g.key, v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {(v: string) =>
                        v === "new"
                          ? t("spending.newAccount", { name: g.name })
                          : (accountsById.get(v)?.name ?? v)
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">
                      {t("spending.newAccount", { name: g.name })}
                    </SelectItem>
                    {(accountsByCurrency.get(g.currency) ?? []).map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={onDone}>
          {t("action.cancel")}
        </Button>
        <Button
          disabled={
            busy ||
            checking ||
            stale ||
            !preview ||
            !file ||
            commit.isPending ||
            preview.groups.every((g) => g.alreadyImported)
          }
          onClick={() =>
            commit.mutateAsync(undefined).then(
              () => {
                // Closed while it was saving: by now a newer import may be
                // open.
                if (mounted.current) onDone()
              },
              // Said by useWrite; the import stays to try again.
              () => undefined
            )
          }
        >
          {t("spending.importNow")}
        </Button>
      </DialogFooter>
    </div>
  )
}
