/** Minimal structured logger: one JSON object per line on stdout/stderr. */
type Fields = Record<string, unknown>
type Level = "debug" | "info" | "warn" | "error"

const threshold: Record<Level, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}
const minLevel =
  threshold[(process.env.DUES_LOG_LEVEL as Level) ?? "info"] ?? 20

function safeStringify(value: unknown): string {
  const stack: object[] = []
  return JSON.stringify(value, function (_key, v) {
    if (typeof v === "bigint") return v.toString()
    if (typeof v === "object" && v !== null) {
      const parentIdx = stack.indexOf(this as object)
      if (parentIdx >= 0) stack.length = parentIdx + 1
      if (stack.includes(v)) return "[Circular]"
      stack.push(v)
    }
    return v
  })
}

function write(level: Level, fields: Fields, msg: string) {
  if (threshold[level] < minLevel) return
  const base = { t: new Date().toISOString(), level, msg }
  let line: string
  try {
    line = safeStringify({ ...base, ...fields })
  } catch (error) {
    line = JSON.stringify({ ...base, logError: String(error) })
  }
  if (level === "error" || level === "warn") process.stderr.write(line + "\n")
  else process.stdout.write(line + "\n")
}

export const logger = {
  debug: (fields: Fields, msg: string) => write("debug", fields, msg),
  info: (fields: Fields, msg: string) => write("info", fields, msg),
  warn: (fields: Fields, msg: string) => write("warn", fields, msg),
  error: (fields: Fields, msg: string) => write("error", fields, msg),
}
