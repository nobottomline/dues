import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/client"
import { api, ApiError } from "./api"
import { clientHints } from "./client-hints"
import { isUnknownPasskey } from "./passkey-errors"
import { passkeySignals, passkeysSupported } from "./passkey-support"

export { passkeySignals }

/** Better Auth browser client, used for the WebAuthn ceremonies. */
export const authClient = createAuthClient({
  baseURL:
    typeof window === "undefined"
      ? undefined
      : `${window.location.origin}/api/auth`,
  plugins: [passkeyClient()],
  fetchOptions: {
    // Lets the server name the device a passkey was made or used on.
    headers: { "x-dues-client": clientHints() },
  },
})

export const passkeys = {
  supported: passkeysSupported,
  /** Signs in with a passkey; resolves with who signed in, when said. */
  async signIn(): Promise<string | null> {
    const result = await authClient.signIn.passkey({
      returnWebAuthnResponse: true,
    })
    const credential = (
      result as {
        webauthn?: {
          response: { id: string; response: { userHandle?: string } }
        }
      }
    ).webauthn?.response
    if (result?.error) {
      // A passkey this server no longer knows: the manager can drop it.
      if (credential && isUnknownPasskey(result.error))
        void passkeySignals.unknown(location.hostname, credential.id)
      throw new ApiError(
        result.error.status ?? 400,
        result.error.message ?? "Passkey sign-in failed",
        undefined,
        "code" in result.error ? result.error.code : undefined
      )
    }
    // Older passkeys were filed under the device name ("Mac"): give the
    // manager that just used this one the account's names.
    const handle = credential?.response.userHandle
    if (handle)
      void api
        .me()
        .then(({ user }) =>
          passkeySignals.updateNames({
            rpId: location.hostname,
            userId: handle,
            name: user.username ?? user.name,
            displayName: user.name,
          })
        )
        .catch(() => undefined)
    return (
      (result as { data?: { user?: { id?: string } } }).data?.user?.id ?? null
    )
  },
  /** Registers a passkey; the server names the account it belongs to. */
  async add() {
    const result = await authClient.passkey.addPasskey()
    if (result?.error)
      throw new Error(result.error.message ?? "Could not add the passkey")
  },
  /** An empty name goes back to the provider's name. */
  rename: (id: string, name: string) => api.renamePasskey(id, name || null),
  async remove(id: string) {
    const result = await authClient.passkey.deletePasskey({ id })
    if (result?.error)
      throw new Error(result.error.message ?? "Could not delete the passkey")
  },
}
