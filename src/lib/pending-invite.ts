/**
 * An invite to a workspace waiting for its person to sign in first: kept
 * for this tab (sessionStorage) while they do, and taken back to its page
 * with the token in the #fragment, where it stays across a reload and never
 * reaches a server log. Here rather than in the invite page, which the
 * router loads only when it is opened.
 */
export const PENDING_INVITE = "dues.pendingInvite"

export function keepPendingInvite(token: string) {
  try {
    sessionStorage.setItem(PENDING_INVITE, token)
  } catch {
    // Private mode: the visitor opens the link again after signing in.
  }
}

/** The token of an invite being accepted in this tab, if any. */
export function pendingInvite(): string | null {
  try {
    return sessionStorage.getItem(PENDING_INVITE) || null
  } catch {
    return null
  }
}

/** Back at the invite: its token is in the address again. */
export function dropPendingInvite() {
  try {
    sessionStorage.removeItem(PENDING_INVITE)
  } catch {
    // As above.
  }
}
