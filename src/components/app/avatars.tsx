import { CameraIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useRef, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useI18n } from "@/i18n"
import { urlPath } from "@/lib/url-path"
import { cn } from "@/lib/utils"

/** A steady hue per id, so initials read at a glance. */
const HUES = [24, 200, 145, 280, 340, 50, 175, 230]
function hueOf(id: string) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return HUES[h % HUES.length]
}

const pictureUrl = (kind: "user" | "workspace", id: string, v: string) =>
  urlPath`/api/v1/avatars/${kind}/${id}?v=${v}`

function Picture({
  kind,
  id,
  name,
  avatar,
  className,
}: {
  kind: "user" | "workspace"
  id: string
  name: string
  avatar?: string | null
  className?: string
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const hue = hueOf(id)
  const shape = kind === "user" ? "rounded-full" : "rounded-[28%]"
  if (avatar && broken !== avatar)
    return (
      <img
        src={pictureUrl(kind, id, avatar)}
        alt=""
        aria-hidden
        draggable={false}
        loading="lazy"
        decoding="async"
        onError={() => setBroken(avatar)}
        className={cn("size-7 shrink-0 object-cover", shape, className)}
      />
    )
  return (
    <span
      aria-hidden
      className={cn(
        // text-white! : menu items recolour their children on hover.
        "grid size-7 shrink-0 place-items-center text-[13px] font-semibold text-white! uppercase select-none",
        shape,
        className
      )}
      style={{
        background: `linear-gradient(140deg, oklch(0.68 0.13 ${hue}), oklch(0.5 0.13 ${hue + 25}))`,
      }}
    >
      {[...name.trim()][0] ?? "·"}
    </span>
  )
}

export function UserAvatar(props: {
  id: string
  name: string
  avatar?: string | null
  className?: string
}) {
  return <Picture kind="user" {...props} />
}

export function WorkspaceAvatar(props: {
  id: string
  name: string
  avatar?: string | null
  className?: string
}) {
  return <Picture kind="workspace" {...props} />
}

/**
 * Any picture the browser can open, cropped to the centre square and
 * resized to 256 px WebP (or PNG where WebP encoding is missing), as base64.
 */
export async function squarePicture(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas is not available")
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size
  )
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.9)
  )
  if (!blob) throw new Error("Could not encode the picture")
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * An avatar that can be changed: a click opens "Upload" / "Remove", with a
 * small camera badge as the hint.
 */
export function AvatarEditor({
  children,
  hasPicture,
  onUpload,
  onRemove,
  busy,
  label,
}: {
  children: React.ReactNode
  hasPicture: boolean
  onUpload: (base64: string) => Promise<unknown>
  onRemove: () => Promise<unknown>
  busy?: boolean
  label: string
}) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={label}
              title={label}
              disabled={busy}
              className="group relative shrink-0 rounded-full focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-60"
            />
          }
        >
          {children}
          <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground shadow-sm transition-colors group-hover:text-foreground">
            <CameraIcon className="size-3" />
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuItem onClick={() => input.current?.click()}>
            <UploadIcon /> {t("avatar.upload")}
          </DropdownMenuItem>
          {hasPicture && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => void onRemove()}
            >
              <Trash2Icon /> {t("avatar.remove")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (!file) return
          // A failed upload is said by the write that makes it.
          await squarePicture(file)
            .then(onUpload)
            .catch(() => undefined)
        }}
      />
    </>
  )
}
