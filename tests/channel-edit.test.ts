import { describe, expect, it } from "vitest"
import { channelEdit } from "../src/features/notifications/channel-edit"

// What saving the channel form sends: the switch of a channel whose
// credentials no longer open turns it on with them; Edit never does.

const telegram = {
  revision: 4,
  name: "Group",
  config: { chatId: "-42" },
  unreadable: false,
}

describe("the channel form", () => {
  it("sends only what changed, on the revision it was opened with", () => {
    expect(
      channelEdit(telegram, {
        kind: "telegram",
        name: "Group",
        config: { chatId: "-42" },
        secrets: {},
      })
    ).toEqual({ revision: 4 })
    expect(
      channelEdit(telegram, {
        kind: "telegram",
        name: "Team",
        config: { chatId: "-42", threadId: 7 },
        secrets: { botToken: "123:abc" },
      })
    ).toEqual({
      revision: 4,
      name: "Team",
      config: { threadId: 7 },
      secrets: { botToken: "123:abc" },
    })
  })

  it("clears a field that was emptied", () => {
    expect(
      channelEdit(
        { ...telegram, config: { chatId: "-42", threadId: 7 } },
        {
          kind: "telegram",
          name: "Group",
          config: { chatId: "-42" },
          secrets: {},
        }
      )
    ).toEqual({ revision: 4, config: { threadId: null } })
  })

  it("turns the channel on only when its switch opened the form", () => {
    const locked = {
      revision: 9,
      name: "Hook",
      config: {},
      unreadable: true,
    }
    const form = {
      kind: "webhook" as const,
      name: "Hook",
      config: {},
      secrets: { url: "https://hooks.example.com/dues" },
    }
    expect(channelEdit(locked, form, true)).toEqual({
      revision: 9,
      secrets: { url: "https://hooks.example.com/dues" },
      enabled: true,
    })
    // From Edit: the credentials are saved, a pause stays.
    expect(channelEdit(locked, form)).not.toHaveProperty("enabled")
  })

  it("enters an unreadable ntfy channel's credentials again as a whole", () => {
    expect(
      channelEdit(
        {
          revision: 2,
          name: "ntfy",
          config: { server: "https://ntfy.sh" },
          unreadable: true,
        },
        {
          kind: "ntfy",
          name: "ntfy",
          config: { server: "https://ntfy.sh", topic: "dues-new" },
          secrets: {},
        },
        true
      )
    ).toEqual({
      revision: 2,
      config: { topic: "dues-new" },
      secrets: {},
      enabled: true,
    })
    // From Edit: the same credentials, and the channel stays as it was.
    expect(
      channelEdit(
        {
          revision: 2,
          name: "ntfy",
          config: { server: "https://ntfy.sh" },
          unreadable: true,
        },
        {
          kind: "ntfy",
          name: "ntfy",
          config: { server: "https://ntfy.sh", topic: "dues-new" },
          secrets: {},
        }
      )
    ).toEqual({ revision: 2, config: { topic: "dues-new" }, secrets: {} })
  })
})
