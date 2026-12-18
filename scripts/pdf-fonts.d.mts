export const PDF_FONTS: { url: string; sha256: string; name: string }[]
export const PDF_FONT_CACHE: string
export function ensurePdfFonts(dir?: string): Promise<string>
