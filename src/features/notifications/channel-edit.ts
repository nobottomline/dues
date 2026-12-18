import type { ChannelConfig, ChannelKind, ChannelView } from "@shared/channels"

export type ChannelEdit = {
  revision: number
  name?: string
  enabled?: true
  /** A value replaces, null removes, a field left out stays. */
  config?: { [K in keyof ChannelConfig]?: ChannelConfig[K] | null }
  secrets?: Record<string, string | null>
}

/**
 * What saving the edit form sends: only what changed (the same settings
 * saved again change nothing), on the revision the form was opened with,
 * so another tab's edit is not undone. Saving never lifts a pause, unless
 * the form was opened to turn the channel on (`turnOn`): its switch asks
 * for credentials that no longer open, and saving them is that turning on.
 */
export function channelEdit(
  editing: Pick<ChannelView, "revision" | "name" | "config" | "unreadable">,
  form: {
    kind: ChannelKind
    name: string
    config: Record<string, unknown>
    /** Only what was typed: an empty credential keeps the saved one. */
    secrets: Record<string, string | null>
  },
  turnOn = false
): ChannelEdit {
  const before: Record<string, unknown> = editing.config
  // Only the fields this form changed (an emptied one as null).
  const diff: Record<string, unknown> = {}
  for (const key of new Set([
    ...Object.keys(before),
    ...Object.keys(form.config),
  ]))
    if ((form.config[key] ?? null) !== (before[key] ?? null))
      diff[key] = form.config[key] ?? null
  // Credentials that no longer open are entered again as a whole (an ntfy
  // channel may have none).
  const sendSecrets =
    Object.keys(form.secrets).length > 0 ||
    (editing.unreadable && form.kind === "ntfy")
  return {
    revision: editing.revision,
    ...(form.name !== editing.name ? { name: form.name } : {}),
    ...(Object.keys(diff).length > 0
      ? { config: diff as ChannelEdit["config"] }
      : {}),
    ...(sendSecrets ? { secrets: form.secrets } : {}),
    ...(turnOn ? { enabled: true as const } : {}),
  }
}
