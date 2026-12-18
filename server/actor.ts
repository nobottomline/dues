import { AsyncLocalStorage } from "node:async_hooks"

/**
 * Who is making the current request (a user id, or `token:<id>`), so the
 * audit log can say who changed what without threading it through every
 * store method.
 */
export const actor = new AsyncLocalStorage<string>()
