import type { MessageKey } from "@/i18n/en"
import type { WorkspaceRole } from "@/lib/api"

export const ROLE_LABEL: Record<WorkspaceRole, MessageKey> = {
  owner: "workspace.role.owner",
  editor: "workspace.role.editor",
  viewer: "workspace.role.viewer",
}
