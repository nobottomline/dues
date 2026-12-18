import { toast } from "@/lib/toast"
import type { useI18n } from "@/i18n"

export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export const STATEMENT_EXTENSIONS = [".csv", ".xlsx", ".pdf"]
export const STATEMENT_TYPES = [
  "text/csv",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]
export const STATEMENT_ACCEPT = [
  ...STATEMENT_EXTENSIONS,
  ...STATEMENT_TYPES,
].join(",")

/**
 * A file the importers can read, judged by its name first: Windows reports
 * CSV as an Excel type and some systems give no type at all. A dropped file
 * skips the picker's `accept` filter, so this is the only check before upload.
 * A dropped folder arrives as a nameless-type entry and fails here too.
 */
export function isStatementFile(file: File): boolean {
  const name = file.name.toLowerCase()
  return (
    file.size > 0 &&
    (STATEMENT_EXTENSIONS.some((ext) => name.endsWith(ext)) ||
      STATEMENT_TYPES.includes(file.type))
  )
}

/**
 * The one statement among dropped files, or null after saying why not.
 * Several at once would each need their own review, so none is taken
 * rather than guessing which one was meant.
 */
export function oneStatement(
  files: File[],
  t: ReturnType<typeof useI18n>["t"]
): File | null {
  if (files.length > 1) {
    toast.error(t("spending.oneFileAtATime"))
    return null
  }
  const file = files[0]
  if (!file) return null
  if (!isStatementFile(file)) {
    toast.error(t("spending.unsupportedFile", { name: file.name }))
    return null
  }
  return file
}
