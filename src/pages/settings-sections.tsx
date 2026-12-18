import { lazyComponent } from "@/lib/lazy-component"

/*
 * The settings sections whose code loads when first opened. The route
 * loader (src/router.tsx) fetches the section in the address before the
 * page shows, and the page fetches another before it moves there, so a
 * section never opens on a placeholder.
 */

export const NotificationsSections = lazyComponent(() =>
  Promise.all([
    import("@/features/notifications/notifications-section"),
    import("@/features/notifications/calendar-section"),
  ]).then(
    ([{ NotificationsSection }, { CalendarSection }]) =>
      function NotificationsSections() {
        return (
          <div className="flex flex-col gap-10">
            <NotificationsSection />
            <CalendarSection />
          </div>
        )
      }
  )
)
export const WorkspaceSection = lazyComponent(() =>
  import("@/components/app/people-section").then((m) => m.WorkspaceSection)
)
export const ServerSection = lazyComponent(() =>
  import("@/components/app/people-section").then((m) => m.ServerSection)
)
export const ThemeSection = lazyComponent(() =>
  import("@/components/app/theme-section").then((m) => m.ThemeSection)
)
export const StatementsSection = lazyComponent(() =>
  import("@/components/app/statements-section").then((m) => m.StatementsSection)
)
export const ApiSection = lazyComponent(() =>
  import("@/features/api/api-section").then((m) => m.ApiSection)
)
export const AccountSection = lazyComponent(() =>
  import("@/features/account/account-section").then((m) => m.AccountSection)
)
export const AboutSection = lazyComponent(() =>
  import("@/components/app/about-section").then((m) => m.AboutSection)
)

const BY_SECTION: Record<string, { preload: () => Promise<unknown> }> = {
  notifications: NotificationsSections,
  workspace: WorkspaceSection,
  server: ServerSection,
  appearance: ThemeSection,
  statements: StatementsSection,
  api: ApiSection,
  security: AccountSection,
  about: AboutSection,
}

/** Fetches a section's code; sections built into the page need none. */
export function loadSection(section: string | undefined): Promise<unknown> {
  return section && Object.hasOwn(BY_SECTION, section)
    ? BY_SECTION[section].preload()
    : Promise.resolve()
}
