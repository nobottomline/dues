/**
 * Whether a passkey sign-in failed because the server does not know the
 * credential (it was removed here). Only then may the password manager be
 * told to drop it; an expired challenge or a cancelled sheet must never
 * hide a working passkey.
 */
export function isUnknownPasskey(error: object | null | undefined) {
  return !!error && "code" in error && error.code === "PASSKEY_NOT_FOUND"
}
