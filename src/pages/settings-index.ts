import {
  BellIcon,
  BotIcon,
  DatabaseIcon,
  GlobeIcon,
  InfoIcon,
  LandmarkIcon,
  type LucideIcon,
  PaletteIcon,
  ServerIcon,
  ShieldIcon,
  UsersIcon,
} from "lucide-react"
import type { MessageKey } from "@/i18n/en"
import { useMe, useServerInfo } from "@/lib/queries"
import type { SettingsSearch } from "@/router"

export type SettingsSectionId = NonNullable<SettingsSearch["section"]>

export type SettingsSectionEntry = {
  id: SettingsSectionId
  label: MessageKey
  hint: MessageKey
  icon: LucideIcon
}

/**
 * The settings sections in the order the page lists them. Search (⌘K)
 * offers the same list, so both read it from here.
 */
export const SETTINGS_SECTIONS: SettingsSectionEntry[] = [
  {
    id: "general",
    label: "settings.section.general",
    hint: "settings.section.generalHint",
    icon: GlobeIcon,
  },
  {
    id: "notifications",
    label: "settings.section.notifications",
    hint: "settings.section.notificationsHint",
    icon: BellIcon,
  },
  {
    id: "workspace",
    label: "settings.section.workspace",
    hint: "settings.section.workspaceHint",
    icon: UsersIcon,
  },
  {
    id: "server",
    label: "settings.section.server",
    hint: "settings.section.serverHint",
    icon: ServerIcon,
  },
  {
    id: "appearance",
    label: "settings.section.appearance",
    hint: "settings.section.appearanceHint",
    icon: PaletteIcon,
  },
  {
    id: "statements",
    label: "settings.section.statements",
    hint: "settings.section.statementsHint",
    icon: LandmarkIcon,
  },
  {
    id: "data",
    label: "settings.section.data",
    hint: "settings.section.dataHint",
    icon: DatabaseIcon,
  },
  {
    id: "api",
    label: "settings.section.api",
    hint: "settings.section.apiHint",
    icon: BotIcon,
  },
  {
    id: "security",
    label: "settings.section.security",
    hint: "settings.section.securityHint",
    icon: ShieldIcon,
  },
  {
    id: "about",
    label: "settings.section.about",
    hint: "settings.section.aboutHint",
    icon: InfoIcon,
  },
]

/** The sections this person sees here. */
export function useSettingsSections(): SettingsSectionEntry[] {
  const me = useMe()
  const demo = useServerInfo().data?.demo
  // Server administration is for server admins only; the shared demo
  // account has no credentials or server to manage.
  return SETTINGS_SECTIONS.filter((s) =>
    s.id === "server"
      ? me.data?.user.role === "admin" && !demo
      : !["security", "api", "notifications"].includes(s.id) || !demo
  )
}
