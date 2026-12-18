import { DownloadIcon } from "lucide-react"
import { toast } from "@/lib/toast"
import { Row } from "@/components/app/settings-rows"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import { useInstall } from "@/lib/install"

/** Settings → General: a way to install, where the browser has one. */
export function InstallRow() {
  const { t } = useI18n()
  const install = useInstall()
  if (install.way === "installed" || install.way === "none") return null
  const hint =
    install.way === "ios"
      ? t("install.ios")
      : install.way === "mac-safari"
        ? t("install.macSafari")
        : install.way === "menu"
          ? t("install.menu")
          : t("install.hint")
  return (
    <Row label={t("install.title")} hint={hint}>
      {install.way === "prompt" && (
        <Button
          variant="outline"
          onClick={async () => {
            if (await install.prompt()) toast.success(t("install.done"))
          }}
        >
          <DownloadIcon /> {t("install.action")}
        </Button>
      )}
    </Row>
  )
}
