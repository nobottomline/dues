/**
 * Declares a zod schema in a module the browser also imports (for its
 * constants and helpers). The call is marked free of side effects, so a
 * bundle that never reads the schema drops it, and zod with it: the web
 * client ships no schema library (see vite.config.ts). The server builds
 * every schema when the module loads, as before.
 */
export const schema = /* @__NO_SIDE_EFFECTS__ */ <T>(build: () => T): T =>
  build()
