/**
 * A same-origin URL with every interpolated value percent-encoded:
 * urlPath`/api/v1/payments/${id}`. Ids may hold any character (an
 * imported ledger keeps its own), and a raw `/`, `?` or `#` would send the
 * request to another route. A URLSearchParams value is a ready query
 * string and goes in as it is.
 */
export function urlPath(
  parts: TemplateStringsArray,
  ...values: (string | number | boolean | URLSearchParams)[]
): string {
  let out = parts[0]
  values.forEach((value, i) => {
    out +=
      value instanceof URLSearchParams
        ? value.toString()
        : encodeURIComponent(String(value))
    out += parts[i + 1]
  })
  return out
}
