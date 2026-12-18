export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && "PublicKeyCredential" in window
}

/**
 * The WebAuthn Signal API (Safari 26, Chrome 132): tells the password
 * manager on this device what changed, so it shows the right account name
 * and drops passkeys the server no longer accepts. Best-effort: browsers
 * without it skip, and nothing waits on it.
 */
type SignalApi = {
  signalCurrentUserDetails?: (o: {
    rpId: string
    userId: string
    name: string
    displayName: string
  }) => Promise<void>
  signalUnknownCredential?: (o: {
    rpId: string
    credentialId: string
  }) => Promise<void>
}

const signal = (): SignalApi =>
  passkeysSupported()
    ? (window.PublicKeyCredential as unknown as SignalApi)
    : {}

export const passkeySignals = {
  async updateNames(o: {
    rpId: string
    userId: string
    name: string
    displayName: string
  }) {
    try {
      await signal().signalCurrentUserDetails?.(o)
    } catch {
      /* best-effort */
    }
  },
  async unknown(rpId: string, credentialId: string) {
    try {
      await signal().signalUnknownCredential?.({ rpId, credentialId })
    } catch {
      /* best-effort */
    }
  },
}
