import { defineConfig } from "drizzle-kit"

// The control database (users, workspaces, memberships, invites, exchange
// rates). Ledgers use drizzle.config.ts.
export default defineConfig({
  dialect: "sqlite",
  schema: "./server/db/control-schema.ts",
  out: "./drizzle-control",
  casing: "snake_case",
})
