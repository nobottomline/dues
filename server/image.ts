/**
 * Pure image byte inspection helpers (sniffing magic bytes and reading raster
 * dimensions from headers). Kept free of `simple-icons` and network clients so
 * callers that only validate uploads or avatars do not pull in the icon catalog.
 */

export const MAX_ICON_BYTES = 300 * 1024
export const MAX_ICON_DIMENSION = 2048

const RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
])

/** Detects the image type from its bytes; the declared type is not trusted. */
export function sniffImage(data: Buffer): string | null {
  if (
    data.length >= 8 &&
    data
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png"
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  )
    return "image/jpeg"
  if (
    data.length >= 12 &&
    data.toString("ascii", 0, 4) === "RIFF" &&
    data.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp"
  if (
    data.length >= 6 &&
    (data.toString("ascii", 0, 6) === "GIF87a" ||
      data.toString("ascii", 0, 6) === "GIF89a")
  )
    return "image/gif"
  if (
    data.length >= 4 &&
    data[0] === 0 &&
    data[1] === 0 &&
    data[2] === 1 &&
    data[3] === 0
  )
    return "image/x-icon"
  const head = data.subarray(0, 512).toString("utf8").trimStart().toLowerCase()
  if (
    head.startsWith("<svg") ||
    (head.startsWith("<?xml") && head.includes("<svg"))
  )
    return "image/svg+xml"
  return null
}

/**
 * Pixel size of a PNG, JPEG, WebP or GIF from its header, or null when it
 * cannot be read. Bytes alone do not bound memory: a small file can decode
 * into a huge bitmap in every browser that shows it.
 */
export function imageSize(
  data: Buffer,
  mime: string
): { width: number; height: number } | null {
  try {
    if (mime === "image/png" && data.length >= 24)
      return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
    if (mime === "image/gif" && data.length >= 10)
      return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) }
    if (mime === "image/webp" && data.length >= 30) {
      const chunk = data.toString("ascii", 12, 16)
      if (chunk === "VP8 ")
        return {
          width: data.readUInt16LE(26) & 0x3fff,
          height: data.readUInt16LE(28) & 0x3fff,
        }
      if (chunk === "VP8L") {
        const bits = data.readUInt32LE(21)
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
        }
      }
      if (chunk === "VP8X")
        return {
          width: data.readUIntLE(24, 3) + 1,
          height: data.readUIntLE(27, 3) + 1,
        }
      return null
    }
    if (mime === "image/jpeg") {
      let at = 2
      while (at + 9 < data.length) {
        if (data[at] !== 0xff) return null
        const marker = data[at + 1]
        const length = data.readUInt16BE(at + 2)
        const isFrame =
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc
        if (isFrame)
          return {
            height: data.readUInt16BE(at + 5),
            width: data.readUInt16BE(at + 7),
          }
        at += 2 + length
      }
    }
  } catch {
    return null
  }
  return null
}

/** Whether a service icon's raster dimensions are readable and within bounds. */
export function validIconDimensions(
  data: Buffer,
  mime: string,
  max = MAX_ICON_DIMENSION
): boolean {
  if (!RASTER_MIMES.has(mime)) return true
  const size = imageSize(data, mime)
  return (
    !!size &&
    size.width > 0 &&
    size.height > 0 &&
    size.width <= max &&
    size.height <= max
  )
}
