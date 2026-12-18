import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  FileTextIcon,
  LandmarkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
  TriangleAlertIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react"
import { useMemo, useState, type FormEvent } from "react"
import { SPENDING_TEXT_MAX, type Rule } from "@shared/spending"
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
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import {
  useCanEdit,
  useCatalog,
  useSpendingCatalog,
  useWrite,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { useCategoryLabel } from "@/features/spending/shared"
import { ReadOnlyFieldset } from "./editable"
import { ResponsiveDialog } from "./responsive-dialog"
import { freshRow, ShowMore, useReveal } from "./show-more"
import {
  Dot,
  ListRow,
  ListRows,
  Meta,
  RowIcon,
  SectionHead,
} from "./settings-list"

/**
 * Settings → Statements: rules that stopped running (only when there are
 * any), own names, bank accounts and imported files.
 * Viewers read everything; only the editing controls are withheld, so the
 * lists still unfold for them.
 */
export function StatementsSection() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-10">
      <BrokenRules />
      <ReadOnlyFieldset>
        <section>
          <SectionHead
            title={t("statements.names")}
            hint={t("statements.namesHint")}
          />
          <OwnNames />
        </section>
      </ReadOnlyFieldset>
      <Accounts />
      <Imports />
      <p className="text-[13px] text-muted-foreground">
        {t("agents.statementsMoved")}{" "}
        <Link
          to="/settings"
          search={{ section: "api" }}
          className="font-medium text-foreground underline underline-offset-4"
        >
          {t("settings.section.api")}
        </Link>
      </p>
    </div>
  )
}

/**
 * Rules stored with a pattern the server no longer runs (a backup or an
 * older release wrote them): they match nothing, and nothing rewrites
 * them, so the owner sees each one, with what it looked at and what it
 * set, and deletes it.
 */
function BrokenRules() {
  const { t } = useI18n()
  const sp = useSpendingCatalog()
  const canEdit = useCanEdit()
  const categoryLabel = useCategoryLabel()
  const [deleting, setDeleting] = useState<Rule | null>(null)
  const remove = useWrite((id: string) => api.deleteRule(id), {
    success: t("statements.ruleDeleted"),
  })
  const rules = useMemo(
    () => (sp.data?.rules ?? []).filter((r) => r.problem === "unsafe"),
    [sp.data?.rules]
  )
  const categories = useMemo(
    () => new Map((sp.data?.categories ?? []).map((c) => [c.id, c])),
    [sp.data?.categories]
  )
  const reveal = useReveal(rules)
  if (!rules.length) return null
  const outcome = (r: Rule) =>
    [
      r.purpose ? t(`purpose.${r.purpose}`) : null,
      r.categoryId ? categoryLabel(categories.get(r.categoryId)) : null,
      r.payee,
    ]
      .filter(Boolean)
      .join(" · ")
  const scope = (r: Rule) =>
    [
      t(`statements.ruleField.${r.field}`),
      r.direction === "any"
        ? null
        : t(`statements.ruleDirection.${r.direction}`),
    ]
      .filter(Boolean)
      .join(" · ")
  return (
    <section>
      <SectionHead
        title={t("statements.brokenRules")}
        hint={t(
          canEdit
            ? "statements.brokenRulesHint"
            : "statements.brokenRulesHintViewer"
        )}
      />
      <ListRows>
        {reveal.visible.map((r, i) => (
          <ListRow
            key={r.id}
            className={freshRow(reveal, i)}
            icon={
              <RowIcon className="text-warning">
                <TriangleAlertIcon strokeWidth={1.8} />
              </RowIcon>
            }
            title={
              // The whole pattern: it is what the owner has to rewrite.
              <span
                className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]"
                dir="ltr"
              >
                {r.value}
              </span>
            }
            trailing={
              canEdit && (
                <Button
                  variant="ghost"
                  aria-label={`${t("action.delete")} ${r.value}`}
                  onClick={() => setDeleting(r)}
                >
                  <Trash2Icon />
                  <span className="hidden sm:inline">{t("action.delete")}</span>
                </Button>
              )
            }
          >
            <Meta>{scope(r)}</Meta>
            {outcome(r) && <Meta>{outcome(r)}</Meta>}
          </ListRow>
        ))}
        <ShowMore reveal={reveal} />
      </ListRows>
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("statements.deleteRuleTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("statements.deleteRuleHint")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                deleting &&
                remove.mutateAsync(deleting.id).then(
                  () => setDeleting(null),
                  () => undefined
                )
              }
            >
              {t("action.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function OwnNames() {
  const { t } = useI18n()
  const { data: catalog } = useCatalog()
  const names = catalog?.settings.ownNames ?? []
  const [draft, setDraft] = useState("")
  const save = useWrite(
    (next: string[]) => api.updateSettings({ ownNames: next }),
    { success: t("form.saved") }
  )
  const add = async (e: FormEvent) => {
    e.preventDefault()
    const value = draft.trim()
    if (value.length < 2 || names.includes(value)) return
    try {
      await save.mutateAsync([...names, value])
    } catch {
      return // Said by useWrite; the name stays to try again.
    }
    setDraft("")
  }
  return (
    <div className="flex flex-col gap-2">
      {names.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {names.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-1 rounded-full bg-wash py-[3px] pr-1 pl-2.5 text-[12.5px]"
            >
              {name}
              <button
                type="button"
                aria-label={`${t("action.delete")} ${name}`}
                className="rounded-full p-0.5 text-muted-foreground transition-colors outline-none hover:bg-wash-strong hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
                onClick={() => save.mutate(names.filter((n) => n !== name))}
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <form onSubmit={add} className="flex gap-2">
        <Input
          value={draft}
          maxLength={SPENDING_TEXT_MAX.ownName}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("statements.namePlaceholder")}
          className="max-w-sm"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={draft.trim().length < 2 || save.isPending}
        >
          {t("statements.addName")}
        </Button>
      </form>
    </div>
  )
}

function Accounts() {
  const { t } = useI18n()
  const f = useFormat()
  const sp = useSpendingCatalog()
  const canEdit = useCanEdit()
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null
  )
  const update = useWrite(
    ({ id, body }: { id: string; body: object }) =>
      api.updateMoneyAccount(id, body),
    { success: t("form.saved") }
  )
  // Archived accounts go last, so the short list shows the ones in use.
  const accounts = useMemo(
    () =>
      [...(sp.data?.accounts ?? [])].sort(
        (a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt)
      ),
    [sp.data?.accounts]
  )
  const reveal = useReveal(accounts)
  return (
    <section>
      <SectionHead
        title={t("statements.accounts")}
        hint={t("statements.accountsHint")}
      />
      <ListRows>
        {accounts.length === 0 && (
          <ListRow
            icon={
              <RowIcon>
                <LandmarkIcon strokeWidth={1.8} />
              </RowIcon>
            }
            title={t("statements.noAccounts")}
          />
        )}
        {reveal.visible.map((a, i) => (
          <ListRow
            key={a.id}
            className={freshRow(reveal, i)}
            icon={
              <RowIcon className={cn(a.archivedAt && "opacity-60")}>
                <LandmarkIcon strokeWidth={1.8} />
              </RowIcon>
            }
            title={
              <>
                <span className={cn("truncate", a.archivedAt && "text-text-2")}>
                  {a.name}
                </span>
                {a.archivedAt && (
                  <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11.5px] font-normal text-muted-foreground">
                    {t("statements.archived")}
                  </span>
                )}
              </>
            }
            trailing={
              canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("statements.optionsFor", {
                          name: a.name,
                        })}
                      />
                    }
                  >
                    <MoreHorizontalIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      onClick={() => setRenaming({ id: a.id, name: a.name })}
                    >
                      <PencilIcon />
                      {t("statements.rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        update.mutate({
                          id: a.id,
                          body: { archived: !a.archivedAt },
                        })
                      }
                    >
                      {a.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                      {a.archivedAt
                        ? t("statements.unarchive")
                        : t("statements.archive")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            }
          >
            <Meta>
              {[a.institution, a.currency].filter(Boolean).join(" · ")}
            </Meta>
            <Meta>
              <span>{t("statements.lines", { count: a.entryCount })}</span>
              {a.firstOn && a.lastOn && (
                <>
                  <Dot />
                  <span>
                    {f.date(a.firstOn)} – {f.date(a.lastOn)}
                  </span>
                </>
              )}
            </Meta>
          </ListRow>
        ))}
        <ShowMore reveal={reveal} />
      </ListRows>
      <ResponsiveDialog
        open={!!renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
        title={t("statements.rename")}
      >
        {renaming && (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!renaming.name.trim() || update.isPending) return
              try {
                await update.mutateAsync({
                  id: renaming.id,
                  body: { name: renaming.name.trim() },
                })
              } catch {
                return // Said by useWrite; the form stays open.
              }
              setRenaming(null)
            }}
          >
            <Field>
              <FieldLabel htmlFor="account-name">
                {t("statements.accountName")}
              </FieldLabel>
              <Input
                id="account-name"
                autoFocus
                value={renaming.name}
                maxLength={SPENDING_TEXT_MAX.accountName}
                onChange={(e) =>
                  setRenaming({ id: renaming.id, name: e.target.value })
                }
              />
            </Field>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenaming(null)}
              >
                {t("action.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={update.isPending || !renaming.name.trim()}
              >
                {t("action.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </ResponsiveDialog>
    </section>
  )
}

function Imports() {
  const { t } = useI18n()
  const f = useFormat()
  const sp = useSpendingCatalog()
  const canEdit = useCanEdit()
  const [undoing, setUndoing] = useState<{ id: string; name: string } | null>(
    null
  )
  const imports = sp.data?.imports ?? []
  const reveal = useReveal(imports)
  const accounts = useMemo(
    () => new Map((sp.data?.accounts ?? []).map((a) => [a.id, a.name])),
    [sp.data?.accounts]
  )
  return (
    <section>
      <SectionHead
        title={t("statements.imports")}
        hint={t("statements.importsHint")}
      />
      <ListRows>
        {imports.length === 0 && (
          <ListRow
            icon={
              <RowIcon>
                <FileTextIcon strokeWidth={1.8} />
              </RowIcon>
            }
            title={t("statements.noImports")}
          />
        )}
        {reveal.visible.map((b, i) => (
          <ListRow
            key={b.id}
            className={freshRow(reveal, i)}
            icon={
              <RowIcon>
                <FileTextIcon strokeWidth={1.8} />
              </RowIcon>
            }
            title={<span className="truncate">{b.fileName ?? b.format}</span>}
            trailing={
              canEdit && (
                <Button
                  variant="ghost"
                  aria-label={t("statements.undo")}
                  onClick={() =>
                    setUndoing({ id: b.id, name: b.fileName ?? b.format })
                  }
                >
                  <Undo2Icon />
                  <span className="hidden sm:inline">
                    {t("statements.undo")}
                  </span>
                </Button>
              )
            }
          >
            <Meta>
              {[
                accounts.get(b.accountId ?? ""),
                f.date(b.createdAt.slice(0, 10)),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Meta>
            <Meta>
              {[
                t("spending.rows", { rows: b.rowsTotal, fresh: b.rowsNew }),
                b.periodFrom && b.periodTo
                  ? `${f.date(b.periodFrom)} – ${f.date(b.periodTo)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Meta>
          </ListRow>
        ))}
        <ShowMore reveal={reveal} />
      </ListRows>
      <UndoImportDialog import={undoing} onClose={() => setUndoing(null)} />
    </section>
  )
}

/**
 * Undoing an import says what goes, and keeps lines edited by hand unless
 * asked otherwise: an undo never silently loses work.
 */
function UndoImportDialog({
  import: target,
  onClose,
}: {
  import: { id: string; name: string } | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const impact = useQuery({
    queryKey: ["import-impact", target?.id],
    queryFn: () => api.importImpact(target!.id),
    enabled: !!target,
  })
  const [dropEdited, setDropEdited] = useState(false)
  const undo = useWrite(
    (args: { id: string; keepEdited: boolean }) =>
      api.undoImport(args.id, args.keepEdited),
    {
      success: (r) =>
        r.kept
          ? t("statements.undoneKept", { count: r.removed, kept: r.kept })
          : t("statements.undone", { count: r.removed }),
    }
  )
  const edited = impact.data?.edited ?? 0
  return (
    <AlertDialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("statements.undoTitle", { name: target?.name ?? "" })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {impact.data
              ? t("statements.undoImpact", { count: impact.data.lines })
              : "…"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {edited > 0 && (
          <label className="flex items-start gap-2 text-[13px]">
            <Checkbox
              checked={dropEdited}
              onCheckedChange={(v) => setDropEdited(v === true)}
              className="mt-0.5"
            />
            <span>{t("statements.undoEdited", { count: edited })}</span>
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!impact.data || undo.isPending}
            onClick={() =>
              target &&
              undo
                .mutateAsync({ id: target.id, keepEdited: !dropEdited })
                .then(onClose, () => undefined)
            }
          >
            {t("statements.undo")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
