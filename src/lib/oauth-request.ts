/**
 * The authorization request the consent page was opened with, exactly as
 * Better Auth signed it. The router reads a query string as JSON values and
 * may write it back canonicalized, which would break the signature, so the
 * raw string is kept here before the router starts (main.tsx imports this
 * module first) and for the tab's way through sign-in and back.
 */
const KEY = "dues.oauth-request"
export const CONSENT_PATH = "/oauth/consent"

let kept: string | null = null
if (
  typeof window !== "undefined" &&
  window.location.pathname === CONSENT_PATH
) {
  const fromUrl = window.location.search.slice(1)
  const sig = new URLSearchParams(fromUrl).get("sig")
  if (sig) {
    // A reload after signing in finds the address the router wrote back
    // (canonicalized, no longer matching its signature); the copy kept on
    // the way in is the request as signed, so it wins when it is the same
    // request.
    let stored: string | null = null
    try {
      stored = sessionStorage.getItem(KEY)
    } catch {
      // Private mode: only the address is left.
    }
    kept =
      stored && new URLSearchParams(stored).get("sig") === sig
        ? stored
        : fromUrl
    try {
      sessionStorage.setItem(KEY, kept)
    } catch {
      // Private mode: kept in memory, which lasts while the tab does not reload.
    }
  } else {
    // Opened afresh without a request (an error Better Auth sent here, a
    // bookmark): whatever this tab kept from before is not for this visit.
    // The way back from signing in is a navigation in the page, not a load.
    clearOAuthRequest()
  }
}

/** Forgets the request once it is answered: it is spent. */
export function clearOAuthRequest() {
  kept = null
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing was kept there.
  }
}

export function signedOAuthRequest(): string | null {
  if (kept) return kept
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}
