import { FingerprintIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import { passkeysSupported } from "@/lib/passkey-support"
import { useAddPasskey, usePasskeys, useServerInfo } from "@/lib/queries"

const DISMISS_KEY = "dues.passkeyNudge"

/**
 * Suggests a passkey once, on devices that support it, until one exists.
 * Not in the public demo: its account is shared and has no credentials.
 */
export function PasskeyNudge() {
  const demo = useServerInfo().data?.demo
  return demo === false ? <Nudge /> : null
}

function Nudge() {
  const { t } = useI18n()
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1"
    } catch {
      return false
    }
  })
  const supported = passkeysSupported()
  const list = usePasskeys({ enabled: !dismissed && supported })
  const add = useAddPasskey()
  if (!supported || dismissed || !list.data || list.data.passkeys.length > 0)
    return null
  return (
    // Narrow: the action goes under the text, the close button stays top right.
    <div className="-mt-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-2xl card-surface px-4 py-3 text-[13px] @xl/main:flex">
      <FingerprintIcon className="mt-0.5 size-4 shrink-0 self-start text-brand @xl/main:mt-0 @xl/main:self-center" />
      <span className="min-w-0 flex-1">{t("security.nudge")}</span>
      <Button
        size="sm"
        className="col-start-2 row-start-2 justify-self-start"
        onClick={() => add.mutate()}
        disabled={add.isPending}
      >
        {t("security.nudgeAction")}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="col-start-3 row-start-1 -my-1 self-start @xl/main:my-0 @xl/main:self-center"
        aria-label={t("action.close")}
        onClick={() => {
          setDismissed(true)
          try {
            localStorage.setItem(DISMISS_KEY, "1")
          } catch {
            /* ignore */
          }
        }}
      >
        <XIcon />
      </Button>
    </div>
  )
}
