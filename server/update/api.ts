import { Hono, type MiddlewareHandler } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import { parseVersion } from "../../shared/update"
import type { Control } from "../control"
import { validate } from "../http"
import { sessionWrite, type PeopleEnv } from "../people-api"
import { UpdateRefused, type UpdateService } from "./service"

/**
 * The Updates screen: server admins, signed in (tokens never reach /admin;
 * the demo blocks it). Mounted on the /api/v1 router.
 */
export function updateApi(control: Control, updates: UpdateService) {
  const api = new Hono<PeopleEnv>()
  const adminOnly: MiddlewareHandler<PeopleEnv> = async (c, next) => {
    if (c.get("token") || !control.isAdmin(c.get("userId")))
      throw new HTTPException(403, {
        message: "Only a server admin can do this",
      })
    await next()
  }
  api.use("/admin/update", adminOnly)
  api.use("/admin/update/*", adminOnly)

  api.get("/admin/update", (c) => c.json(updates.overview()))

  api.post("/admin/update/check", async (c) => {
    try {
      await updates.checkNow()
    } catch (error) {
      if (error instanceof UpdateRefused)
        throw new HTTPException(error.status, { message: error.message })
      throw error
    }
    return c.json(updates.overview())
  })

  api.post(
    "/admin/update",
    validate(
      "json",
      z.object({
        version: z.string().refine((v) => parseVersion(v) !== null),
      })
    ),
    (c) => {
      try {
        sessionWrite(c, control, () => {
          // Still an admin now that the body is read (a demotion may have
          // landed in between).
          if (!control.isAdmin(c.get("userId")))
            throw new HTTPException(403, {
              message: "Only a server admin can do this",
            })
          return updates.request(c.get("userId"), c.req.valid("json").version)
        })
      } catch (error) {
        if (error instanceof UpdateRefused)
          throw new HTTPException(error.status, { message: error.message })
        throw error
      }
      return c.json(updates.overview(), 202)
    }
  )
  return api
}
