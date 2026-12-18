import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { GlobeIcon, ImageUpIcon, LayoutGridIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "@/lib/toast"
import type { Service } from "@shared/domain"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useErrorText, type ErrorCopy } from "@/lib/errors"
import { useWrite } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { ServiceMark } from "./service-mark"

const MAX_BYTES = 300 * 1024

/** An image chosen before the service exists; uploaded right after it is created. */
export type PendingIcon = { mime: string; data: string }

async function fileToBase64(file: File): Promise<string> {
  const buffer = new Uint8Array(await file.arrayBuffer())
  const chunks: string[] = []
  const chunkSize = 0x8000
  for (let i = 0; i < buffer.length; i += chunkSize)
    chunks.push(String.fromCharCode(...buffer.subarray(i, i + chunkSize)))
  return btoa(chunks.join(""))
}

/** A website that gave no icon answers 422 with the fetcher's reason. */
const ICON_FETCH: ErrorCopy = { status: { 422: "icon.fetchFailed" } }

export function IconPicker({
  service,
  name,
  color,
  website,
  value,
  onChange,
  pending,
  onPending,
}: {
  service?: Service
  name: string
  color: string
  /** The website as currently typed in the form (not only the saved one). */
  website: string
  value: string | null
  onChange: (icon: string | null) => void
  pending: PendingIcon | null
  onPending: (icon: PendingIcon | null) => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [fetching, setFetching] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 150)
    return () => clearTimeout(timer)
  }, [query])
  const search = (query.trim() ? debouncedQuery.trim() : "") || name.trim()
  const results = useQuery({
    queryKey: ["icons", search],
    queryFn: () => api.searchIcons(search),
    enabled: open && search.length > 0,
    staleTime: Infinity,
    placeholderData: search.length > 0 ? keepPreviousData : undefined,
  })
  const icons = search.length > 0 ? (results.data ?? []) : []
  const uploadSaved = useWrite(
    (data: string) => api.uploadServiceIcon(service!.id, data),
    { success: t("icon.uploaded") }
  )
  const fetchSaved = useWrite(
    (url: string) => api.fetchServiceIcon(service!.id, url),
    { success: t("icon.fetched"), failed: ICON_FETCH }
  )

  const fromWebsite = async () => {
    const url = website.trim()
    if (!url) return
    setFetching(true)
    try {
      if (service) {
        await fetchSaved.mutateAsync(url)
        onPending(null)
      } else {
        const icon = await api.fetchIconPreview(url)
        onPending({ mime: icon.mime, data: icon.data })
        toast.success(t("icon.fetched"))
      }
      onChange("custom")
    } catch (error) {
      // A saved service's write says why on its own.
      // Only a preview: nothing was saved.
      if (!service) toast.error(errorText(error, { ...ICON_FETCH, read: true }))
    } finally {
      setFetching(false)
    }
  }

  const onFile = async (f: File) => {
    if (f.size > MAX_BYTES) {
      toast.error(t("icon.tooLarge"))
      return
    }
    const data = await fileToBase64(f)
    if (service) {
      try {
        await uploadSaved.mutateAsync(data)
      } catch {
        return // Said by useWrite; the icon stays as it was.
      }
      onPending(null)
    } else {
      onPending({ mime: f.type || "image/png", data })
    }
    onChange("custom")
  }

  const preview = {
    id: service?.id ?? "new",
    name: name || "?",
    color,
    icon: value === "custom" && !service && !pending ? null : value,
    iconVersion: service?.iconVersion ?? null,
    iconBg: null,
  }
  const busy = fetching || uploadSaved.isPending

  return (
    <div className="flex items-center gap-3">
      {pending && value === "custom" ? (
        <span className="inline-flex size-11 shrink-0 overflow-hidden rounded-[11px] bg-white ring-1 ring-black/8 ring-inset">
          <img
            src={`data:${pending.mime};base64,${pending.data}`}
            alt=""
            className="size-full object-cover"
          />
        </span>
      ) : (
        <ServiceMark service={preview} size="lg" />
      )}
      <div className="flex flex-wrap gap-1.5">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={<Button type="button" variant="outline" size="sm" />}
          >
            <LayoutGridIcon />
            {t("icon.catalog")}
          </PopoverTrigger>
          <PopoverContent className="w-80 gap-2 p-2" align="start">
            <Input
              autoFocus
              placeholder={t("icon.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8"
            />
            <div className="grid max-h-64 grid-cols-6 gap-1 overflow-y-auto">
              {results.isFetching && icons.length === 0 && (
                <div className="col-span-6 flex justify-center py-6">
                  <Spinner />
                </div>
              )}
              {!results.isFetching && icons.length === 0 && (
                <p className="col-span-6 py-6 text-center text-xs text-muted-foreground">
                  {t("command.empty")}
                </p>
              )}
              {icons.map((icon) => {
                const fg =
                  Number.parseInt(icon.hex, 16) > 0xbbbbbb
                    ? "#0C0B0A"
                    : "#FFFFFF"
                const path =
                  "path" in icon && typeof icon.path === "string"
                    ? icon.path
                    : undefined
                return (
                  <button
                    key={icon.slug}
                    type="button"
                    title={icon.title}
                    onClick={() => {
                      onPending(null)
                      onChange(`si:${icon.slug}`)
                      setOpen(false)
                    }}
                    className={cn(
                      "flex aspect-square items-center justify-center rounded-lg transition-colors outline-none ring-inset hover:bg-wash focus-visible:bg-wash focus-visible:ring-2 focus-visible:ring-ring/40",
                      value === `si:${icon.slug}` && "bg-wash ring-2 ring-ring"
                    )}
                  >
                    <span
                      className="flex size-7 items-center justify-center rounded-[7px]"
                      style={{ background: `#${icon.hex}`, color: fg }}
                    >
                      {path ? (
                        <svg
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          className="size-4 fill-current"
                        >
                          <path d={path} />
                        </svg>
                      ) : (
                        <span
                          className="size-[62%]"
                          style={{
                            background: fg,
                            maskImage: `url(/api/icons/${icon.slug}.svg)`,
                            WebkitMaskImage: `url(/api/icons/${icon.slug}.svg)`,
                            maskSize: "contain",
                            WebkitMaskSize: "contain",
                            maskRepeat: "no-repeat",
                            WebkitMaskRepeat: "no-repeat",
                          }}
                        />
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="px-1 text-[10.5px] text-muted-foreground">
              {t("icon.attribution")}
            </p>
          </PopoverContent>
        </Popover>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!website.trim() || busy}
          title={website.trim() ? undefined : t("icon.needsWebsite")}
          onClick={() => void fromWebsite()}
        >
          {fetching ? <Spinner /> : <GlobeIcon />}
          {t("icon.fromWebsite")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => file.current?.click()}
          disabled={busy}
        >
          {uploadSaved.isPending ? <Spinner /> : <ImageUpIcon />}
          {t("icon.upload")}
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon,.ico"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ""
            if (f) void onFile(f)
          }}
        />
        {value && value !== "none" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onPending(null)
              onChange("none")
            }}
          >
            <XIcon />
            {t("icon.monogram")}
          </Button>
        )}
      </div>
    </div>
  )
}
