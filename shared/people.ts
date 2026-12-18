/**
 * Usernames: 3-30 characters, lowercase letters and digits with single dots,
 * dashes or underscores between them (it also has to work as the local part
 * of the internal email Better Auth needs).
 */
export const USERNAME = /^(?=.{3,30}$)[a-z0-9]+(?:[._-][a-z0-9]+)*$/
