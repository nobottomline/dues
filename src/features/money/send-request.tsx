import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  DownloadIcon,
  FileTextIcon,
  LinkIcon,
  Loader2Icon,
  Share2Icon,
} from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "@/lib/toast"
import {
  documentFileName,
  documentFormat,
  documentMessage,
} from "@shared/claim-document"
import type { Claim, Party } from "@shared/domain"
import { LANGUAGES, type Locale } from "@shared/locales"
import { CopyButton, useCopyText } from "@/components/app/copy-button"
import { LinkText } from "@/components/app/link-text"
import { LanguageSelect } from "@/components/app/language-select"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { currentWorkspace } from "@/lib/workspace"
import { useCanEdit } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { useLinkToken, useRequestLinks } from "@/features/money/request-links"
import { useActivitySummary } from "@/features/money/request-activity"
import { savePartyLocale } from "@/features/money/party-locale"

/** A request as its payer reads it: fetched ahead by the request panel. */
export const claimDocumentQuery = (claimId: string) => ({
  // Under "money": every write refreshes it (a payer's details, a payback).
  queryKey: ["money", "claim-document", claimId],
  queryFn: () => api.claimDocument(claimId),
  // Writes refresh it at once; opening Send needs no fetch of its own.
  staleTime: 60_000,
})

/** The language a payer's requests are written in, or the app's. */
export function usePartyLocale(party: Party): Locale {
  const { locale } = useI18n()
  return party.locale ?? locale
}

/** Saves a payer's document language without a toast or a page refresh. */
function useRememberLocale(party: Party) {
  const client = useQueryClient()
  return (next: Locale) => {
    // The payer's workspace: the save may go out after a switch to another.
    const workspace = currentWorkspace() ?? undefined
    savePartyLocale(party.id, party.locale, next, (locale) =>
      api
        .updateParty(party.id, { locale }, workspace)
        .then(() => client.invalidateQueries({ queryKey: ["money"] }))
    )
  }
}

/** Phones can hand a file to another app (Telegram, Mail…). */
let shareFilesSupported: boolean | null = null
function canShareFiles() {
  if (shareFilesSupported !== null) return shareFilesSupported
  try {
    shareFilesSupported =
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({
        files: [new File([""], "x.pdf", { type: "application/pdf" })],
      })
  } catch {
    shareFilesSupported = false
  }
  return shareFilesSupported
}

/**
 * Everything about sending a request in one place: its link, a message to
 * paste into a chat, and the PDF, all in the payer's language.
 */
export function SendRequestDialog({
  claim,
  party,
  open,
  onOpenChange,
}: {
  claim: Claim
  party: Party
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const initial = usePartyLocale(party)
  // The owner's pick holds while the dialog is open; it opens on the
  // payer's language.
  const [picked, setPicked] = useState<Locale | null>(null)
  const lang = picked ?? initial
  const fmt = documentFormat(lang)
  const close = (next: boolean) => {
    if (!next) setPicked(null)
    onOpenChange(next)
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={t("request.sendTitle", { number: fmt.number(claim.number) })}
      description={
        claim.status === "settled"
          ? t("request.sendSettled", { name: party.name })
          : t("request.sendHint", {
              name: party.name,
              amount: f.money(claim.outstandingMinor, claim.currency),
            })
      }
      className="sm:max-w-xl"
    >
      {open && (
        <SendRequestBody
          claim={claim}
          party={party}
          lang={lang}
          onPick={setPicked}
        />
      )}
    </ResponsiveDialog>
  )
}

function SendRequestBody({
  claim,
  party,
  lang,
  onPick,
}: {
  claim: Claim
  party: Party
  lang: Locale
  onPick: (next: Locale) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const canEdit = useCanEdit()
  const remember = useRememberLocale(party)
  const doc = useQuery(claimDocumentQuery(claim.id))
  // Copy and share only what is current: after a write the cached document
  // shows while it refreshes, but its amounts may be the old ones.
  const current =
    !!doc.data && !doc.isFetching && !doc.isPaused && !doc.isRefetchError
  const links = useRequestLinks(claim.id, true)
  // Shows the address of the link there is; this never makes one.
  const link = useLinkToken(claim.id, links.live, canEdit)
  const summary = useActivitySummary()
  const [withLink, setWithLink] = useState(true)
  const copy = useCopyText()

  const url = link.url
  const fmt = documentFormat(lang)
  const message = doc.data
    ? documentMessage(doc.data, lang, withLink ? url : null)
    : ""
  const file = doc.data ? documentFileName(doc.data, lang).name : ""
  const pdfUrl = api.claimPdfUrl(claim.id, lang)

  // A PDF fetched ahead, so a phone's share sheet opens on the tap itself
  // (Safari refuses to share once the tap is a moment in the past).
  const shareable = canShareFiles()
  const pdf = useQuery({
    queryKey: ["money", "claim-pdf", claim.id, lang, doc.dataUpdatedAt],
    queryFn: async () => {
      const response = await fetch(pdfUrl, { credentials: "same-origin" })
      if (!response.ok) throw new Error(response.statusText)
      return new File([await response.blob()], file || "request.pdf", {
        type: "application/pdf",
      })
    },
    enabled: shareable && !!doc.data,
    staleTime: 5 * 60_000,
  })

  const choose = (next: Locale) => {
    onPick(next)
    if (canEdit) remember(next)
  }
  // The message with the link: made on this explicit step when needed.
  const fullMessage = async () => {
    if (!doc.data) return ""
    if (!withLink || !canEdit) return message
    return documentMessage(doc.data, lang, await link.ensure())
  }

  const title = `${fmt.copy.title} ${fmt.number(claim.number)}`
  // A live link whose address is still on its way holds the field's place.
  const linkPending =
    !url && canEdit && (links.links.isPending || (!!links.live && !link.failed))
  // Until when the link works and who opened it: known before its address.
  const linkMeta = links.live ? (
    <div className="flex items-baseline justify-between gap-3 text-[12px] text-muted-foreground">
      <span className="min-w-0">
        {[
          links.live.endsAt
            ? t("request.linkUntil", {
                date: f.date(links.live.endsAt.slice(0, 10)),
              })
            : t("request.linkLive"),
          summary(links),
        ].join(" · ")}
      </span>
      {canEdit && (
        <button
          type="button"
          className="-my-1 shrink-0 rounded-sm py-1 font-medium transition-colors outline-none hover:text-negative focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
          disabled={link.revoke.isPending}
          onClick={() =>
            link.revoke.mutate(links.live!.id, {
              onSuccess: () => toast.success(t("request.linkRevoked")),
            })
          }
        >
          {t("request.revokeLink")}
        </button>
      )}
    </div>
  ) : null
  return (
    <div className="flex min-w-0 flex-col gap-6 pt-1">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <Label>{t("request.language")}</Label>
          {/* Picking one is saved for the payer: say so, quietly. */}
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
            {canEdit
              ? t("request.languageHint", { name: party.name })
              : t("request.languageViewer")}
          </p>
        </div>
        <LanguageSelect
          value={lang}
          onChange={choose}
          label={t("request.language")}
          className="w-40 shrink-0"
        />
      </div>

      {/* The link */}
      <section className="flex flex-col gap-2">
        <Label>{t("request.link")}</Label>
        {url ? (
          <>
            <Field>
              <LinkText url={url} className="flex-1 text-[12px]" />
              <CopyButton
                value={link.ensure}
                now={url}
                label={t("request.copyLink")}
                className="text-muted-foreground pointer-coarse:size-9"
              />
            </Field>
            {linkMeta}
          </>
        ) : linkPending ? (
          <>
            <Field busy>
              <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
              <span className="sr-only">{t("common.loading")}</span>
            </Field>
            {/* The line under the address needs no address: it is in
                  place before the address arrives, so nothing moves. */}
            {linkMeta ?? (
              <div aria-hidden className="text-[12px]">
                {"\u00a0"}
              </div>
            )}
          </>
        ) : canEdit && linkMeta ? (
          // The link is live but its address did not come: it can still
          // be revoked, and the address asked for again.
          <>
            <Field>
              <span role="alert" className="flex-1 text-[12px] text-negative">
                {t("common.error")}
              </span>
              <Button
                size="xs"
                variant="ghost"
                disabled={link.retrying}
                onClick={link.retry}
              >
                {t("common.retry")}
              </Button>
            </Field>
            {linkMeta}
          </>
        ) : canEdit ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <Button
              variant="outline"
              className="h-9 shrink-0 self-start"
              disabled={link.make.isPending}
              onClick={async () => {
                // The copy starts on the click itself (Safari needs that);
                // the address arrives when the link is made.
                if (await copy(link.ensure()))
                  toast.success(t("request.linkCopied"))
              }}
            >
              {link.make.isPending ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <LinkIcon />
              )}
              {t("request.createLink")}
            </Button>
            <p className="text-[12px] leading-snug text-muted-foreground">
              {t("request.linkHint")}
            </p>
          </div>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">
            {t("request.linkEditorsOnly")}
          </p>
        )}
        {links.legacy.length > 0 && (
          <div className="flex items-baseline justify-between gap-3 text-[12px] text-muted-foreground">
            <span className="min-w-0">
              {t("request.oldLinks", { count: links.legacy.length })}
            </span>
            {canEdit && (
              <button
                type="button"
                className="-my-1 shrink-0 rounded-sm py-1 font-medium transition-colors outline-none hover:text-negative focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
                disabled={link.revoke.isPending}
                onClick={() => {
                  for (const l of links.legacy) link.revoke.mutate(l.id)
                }}
              >
                {t("request.revokeOld")}
              </button>
            )}
          </div>
        )}
      </section>

      {/* The message */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label>{t("request.message")}</Label>
          {canEdit && (
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted-foreground">
              {t("request.includeLink")}
              <Switch
                size="sm"
                checked={withLink}
                onCheckedChange={setWithLink}
              />
            </label>
          )}
        </div>
        <div className="relative rounded-lg border border-foreground/12 bg-card dark:bg-wash">
          <div
            lang={lang}
            className={cn(
              // Stops short of the copy button, so no line runs under it.
              "max-h-56 min-h-24 overflow-y-auto py-3 pr-12 pl-3.5 text-[12.5px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap",
              !doc.data && !doc.isError && "animate-pulse"
            )}
          >
            {message}
            {withLink && canEdit && !url && doc.data && (
              <span className="text-muted-foreground">
                {"\n\n"}
                {t("request.linkAdded")}
              </span>
            )}
          </div>
          <CopyButton
            disabled={!current}
            value={fullMessage}
            // A link still to be made is not in the message yet.
            now={withLink && canEdit && !url ? null : message}
            label={t("request.copyMessage")}
            className="absolute top-1.5 right-1.5 text-muted-foreground pointer-coarse:size-9"
          />
        </div>
        {/* The amounts could not be brought up to date: nothing goes out
              until they are. */}
        {doc.isError && (
          <p
            role="alert"
            className="flex items-baseline gap-2 text-[12px] text-negative"
          >
            {t("common.error")}
            <button
              type="button"
              className="-my-1 rounded-sm py-1 font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
              disabled={doc.isFetching}
              onClick={() => void doc.refetch()}
            >
              {t("common.retry")}
            </button>
          </p>
        )}
        {"share" in navigator && (
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              className="h-9 shrink-0"
              // The share sheet opens only on the tap itself, so the link
              // in the message is the one checked when the dialog opened
              // (copying checks it again; sharing cannot wait for that).
              disabled={!current || (withLink && canEdit && !url)}
              onClick={() =>
                void navigator.share({ title, text: message }).catch(() => {})
              }
            >
              <Share2Icon /> {t("request.shareMessage")}
            </Button>
            {withLink && canEdit && !url && (
              <p className="text-[12px] leading-snug text-muted-foreground">
                {t("request.shareNeedsLink")}
              </p>
            )}
          </div>
        )}
      </section>

      {/* The PDF */}
      <section className="flex flex-wrap items-center gap-x-3 gap-y-3 border-t border-foreground/8 pt-5">
        <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium" title={file}>
            {file || "PDF"}
          </div>
          <div className="text-[12px] text-muted-foreground">
            {t("request.pdfHint", { language: LANGUAGES[lang].label })}
          </div>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Button
            variant="outline"
            className={cn("h-9", !shareable && "col-span-2")}
            render={<a href={pdfUrl} download={file || true} />}
          >
            <DownloadIcon /> {t("request.downloadPdf")}
          </Button>
          {shareable && (
            <Button
              variant="outline"
              className="h-9"
              disabled={!current || !pdf.data}
              onClick={() => {
                if (pdf.data)
                  void navigator
                    .share({ files: [pdf.data], title })
                    .catch(() => {})
              }}
            >
              {pdf.isFetching ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <Share2Icon />
              )}
              {t("request.sharePdf")}
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}

function Label({ children }: { children: ReactNode }) {
  return <h3 className="text-[13px] font-medium">{children}</h3>
}

/** A read-only line in a field's frame, the height of an input. */
function Field({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <div
      aria-busy={busy || undefined}
      className="flex h-9 items-center gap-1 rounded-lg border border-foreground/12 bg-card pr-1 pl-3 dark:bg-wash"
    >
      {children}
    </div>
  )
}
