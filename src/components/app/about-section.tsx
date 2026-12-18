import { useQuery } from "@tanstack/react-query"
import { ArrowUpRightIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Row, Rows } from "@/components/app/settings-rows"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"

const LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html"

/** "github.com/owner/repo" for a source address: short, still exact. */
function shortUrl(url: string) {
  try {
    const { host, pathname } = new URL(url)
    return host + pathname.replace(/\/$/, "")
  } catch {
    return url
  }
}

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-[13.5px] font-medium hover:underline"
    >
      <span className="truncate">{children}</span>
      <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
    </a>
  )
}

/** Settings → About: what runs here, its licence and where its source is. */
export function AboutSection() {
  const { t } = useI18n()
  const about = useQuery({
    queryKey: ["about"],
    queryFn: api.about,
    staleTime: Infinity,
  })
  const source = about.data?.source
  return (
    <div className="flex flex-col gap-3">
      <Rows>
        <Row label={t("about.version")}>
          {/* Reserves its line while loading, so nothing below moves. */}
          <span className="block min-h-5 text-[13.5px] tabular-nums @lg:text-right">
            {about.data && (
              <>
                <span>{about.data.version}</span>
                <span className="ml-2 font-mono text-[12px] text-muted-foreground">
                  {about.data.build}
                </span>
              </>
            )}
          </span>
        </Row>
        <Row label={t("about.license")} hint={t("about.licenseHint")}>
          <OutLink href={LICENSE_URL}>AGPL-3.0</OutLink>
        </Row>
        <Row label={t("about.source")} hint={t("about.sourceHint")}>
          <span className="block min-h-5 min-w-0">
            {source && <OutLink href={source}>{shortUrl(source)}</OutLink>}
          </span>
        </Row>
        {/* The production build writes the notices; Vite's dev server has
            no such file. */}
        {!import.meta.env.DEV && (
          <Row label={t("about.notices")} hint={t("about.noticesHint")}>
            <OutLink href="/third-party-licenses.txt">
              {t("about.noticesLink")}
            </OutLink>
          </Row>
        )}
      </Rows>
      <p className="px-1 text-[11.5px] text-muted-foreground">
        {t("about.geonames")} {t("about.icons")}
      </p>
    </div>
  )
}
