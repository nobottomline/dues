import { cn } from "@/lib/utils"

/**
 * A link on one line, cut short to fit and shown without its scheme. Only
 * the start of it is visible, so a press selects it whole, and copied by
 * hand it is the whole address, scheme included. For links that can be
 * copied again at any time; a secret shown once is `SecretText`, in full.
 */
export function LinkText({
  url,
  className,
}: {
  url: string
  className?: string
}) {
  const shown = url.replace(/^https?:\/\//, "")
  return (
    <span
      className={cn("min-w-0 truncate font-mono select-all", className)}
      title={url}
      onCopy={(e) => {
        // Only when nothing around the link is selected with it. A part of
        // it (a long press in Safari on iOS may take one) copies it whole.
        const selection = window.getSelection()
        if (
          !selection?.rangeCount ||
          !e.currentTarget.contains(
            selection.getRangeAt(0).commonAncestorContainer
          )
        )
          return
        e.preventDefault()
        e.clipboardData.setData("text/plain", url)
      }}
    >
      {shown}
    </span>
  )
}
