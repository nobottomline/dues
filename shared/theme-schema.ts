import { z } from "zod"
import { BUILTIN_THEMES, THEME_ID, THEME_ROLES, type ThemeRole } from "./theme"

/*
 * The server's schema for a custom theme file. The browser reads the same
 * files with `parseCustomTheme` (shared/theme.ts), which carries no schema
 * library; tests/theme.test.ts checks that the two accept the same values.
 */
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Use #RRGGBB colors")

export const customThemeSchema = z
  .object({
    version: z.literal(1),
    id: z.string().regex(THEME_ID).optional(),
    name: z.string().trim().min(1).max(40),
    base: z.enum(BUILTIN_THEMES.map((t) => t.id) as [string, ...string[]]),
    tokens: z
      .object(
        Object.fromEntries(
          THEME_ROLES.map((r) => [r, hex.optional()])
        ) as Record<ThemeRole, z.ZodOptional<typeof hex>>
      )
      .strict(),
  })
  .strict()
