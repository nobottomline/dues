/**
 * Telling devices and passkeys apart for the account page: which browser on
 * which device a session belongs to, and which password manager keeps a
 * passkey. Pure functions, shared by the server (which stores the raw
 * facts) and the client (which names them in the reader's language).
 */

export type Platform =
  "mac" | "iphone" | "ipad" | "android" | "windows" | "linux" | "chromeos"

export type Browser =
  | "safari"
  | "chrome"
  | "firefox"
  | "edge"
  | "opera"
  | "yandex"
  | "samsung"
  | "vivaldi"

export type DeviceKind = "desktop" | "phone" | "tablet"

export type Device = {
  platform: Platform | null
  browser: Browser | null
  kind: DeviceKind
  /** Opened as the installed app (home screen / dock), not a browser tab. */
  app: boolean
}

/**
 * What the browser knows and the user agent does not say: whether the page
 * runs as an installed app, and whether the screen is a touch screen (an
 * iPad reports itself as a Mac). Sent by the client on every request.
 */
export const CLIENT_HEADER = "x-dues-client"

export type ClientHints = { app: boolean; touch: boolean }

export function formatClientHints(hints: ClientHints): string {
  return [hints.app && "app", hints.touch && "touch"].filter(Boolean).join(" ")
}

/** Reads the header; anything unknown is ignored. */
export function parseClientHints(value: string | null | undefined) {
  const words = new Set((value ?? "").toLowerCase().split(/[\s,]+/))
  return { app: words.has("app"), touch: words.has("touch") }
}

const PLATFORMS: [RegExp, Platform][] = [
  [/iPhone|iPod/, "iphone"],
  [/iPad/, "ipad"],
  [/Android/, "android"],
  [/CrOS/, "chromeos"],
  [/Windows/, "windows"],
  [/Macintosh|Mac OS X/, "mac"],
  [/Linux|X11/, "linux"],
]

// Order matters: most Chromium browsers also say "Chrome" and "Safari".
const BROWSERS: [RegExp, Browser][] = [
  [/YaBrowser\//, "yandex"],
  [/SamsungBrowser\//, "samsung"],
  [/Edg(e|A|iOS)?\//, "edge"],
  [/OPR\/|OPiOS\/|Opera/, "opera"],
  [/Vivaldi\//, "vivaldi"],
  [/Firefox\/|FxiOS\//, "firefox"],
  [/Chrome\/|CriOS\/|Chromium\//, "chrome"],
  [/AppleWebKit\//, "safari"],
]

export function parseDevice(
  userAgent: string | null | undefined,
  hints: ClientHints = { app: false, touch: false }
): Device {
  const ua = userAgent ?? ""
  let platform = PLATFORMS.find(([re]) => re.test(ua))?.[1] ?? null
  // iPadOS asks for desktop sites and says "Macintosh"; Macs have no
  // touch screen.
  if (platform === "mac" && hints.touch) platform = "ipad"
  let browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null
  // Anything WebKit that is not a known browser is Safari only on Apple
  // devices (elsewhere it is some embedded view).
  if (
    browser === "safari" &&
    platform !== "mac" &&
    platform !== "iphone" &&
    platform !== "ipad"
  )
    browser = null
  const kind: DeviceKind =
    platform === "iphone" || (platform === "android" && /Mobile/.test(ua))
      ? "phone"
      : platform === "ipad" || platform === "android"
        ? "tablet"
        : "desktop"
  return { platform, browser, kind, app: hints.app }
}

/**
 * Apps that open links in their own browser, by the marker they add to the
 * user agent. Seeing one says how a link reached the reader.
 */
export type InAppBrowser =
  | "telegram"
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "messenger"
  | "vk"
  | "wechat"
  | "line"
  | "tiktok"
  | "snapchat"
  | "linkedin"
  | "google"
  | "yandex"

const IN_APP: [RegExp, InAppBrowser][] = [
  [/Telegram/i, "telegram"],
  [/WhatsApp/i, "whatsapp"],
  [/Instagram/, "instagram"],
  [/FB_IAB\/MESSENGER|FBAN\/Messenger|MessengerForiOS/, "messenger"],
  [/FBAN|FBAV|FB_IAB/, "facebook"],
  [/VKAndroidApp|com\.vkontakte|VKClient/i, "vk"],
  [/MicroMessenger/, "wechat"],
  [/\bLine\//, "line"],
  [/musical_ly|BytedanceWebview|TikTok/i, "tiktok"],
  [/Snapchat/, "snapchat"],
  [/LinkedInApp/, "linkedin"],
  [/\bGSA\//, "google"],
  [/YaApp_|YaSearchBrowser|YandexSearch/, "yandex"],
]

/** A device as seen from one visit: the device, its system's version, the app. */
export type Visit = Device & {
  /** iOS, iPadOS or Android version, when the user agent tells it. */
  osVersion: string | null
  inApp: InAppBrowser | null
}

export function parseVisit(
  userAgent: string | null | undefined,
  hints?: ClientHints
): Visit {
  const ua = userAgent ?? ""
  const device = parseDevice(ua, hints)
  const ios = /(?:iPhone|CPU) OS (\d+)[_.](\d+)/.exec(ua)
  const android = /Android (\d+(?:\.\d+)?)/.exec(ua)
  const osVersion = ios
    ? `${ios[1]}.${ios[2]}`
    : android && device.platform === "android"
      ? android[1]
      : null
  return {
    ...device,
    osVersion,
    inApp: IN_APP.find(([re]) => re.test(ua))?.[1] ?? null,
  }
}

/* -------------------------------- Passkeys -------------------------------- */

/**
 * Where a passkey lives. `known`: a password manager or key named by its
 * AAGUID. The rest are inferred when the authenticator does not say:
 * `icloud` for a synced passkey made on an Apple device (Apple sends an
 * all-zero AAGUID), `synced` for another synced one, `device` for one
 * bound to a single device, `securityKey` for a hardware key.
 */
export type PasskeyProviderKind =
  "known" | "icloud" | "synced" | "device" | "securityKey"

export type PasskeyProvider = {
  kind: PasskeyProviderKind
  /** The product's own name (not translated); null for inferred kinds. */
  name: string | null
  /** A bundled brand glyph (Simple Icons slug), when one fits. */
  icon: string | null
  /** Copies itself to the person's other devices. */
  synced: boolean
}

/**
 * AAGUIDs of common providers, as listed by the community registry
 * (github.com/passkeydeveloper/passkey-authenticator-aaguids).
 */
const AAGUIDS: Record<
  string,
  { name: string; icon: string | null; hardware?: boolean }
> = {
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": {
    name: "iCloud Keychain",
    icon: "apple",
  },
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": {
    name: "iCloud Keychain",
    icon: "apple",
  },
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": {
    name: "Google Password Manager",
    icon: "google",
  },
  "adce0002-35bc-c60a-648b-0b25f1f05503": {
    name: "Chrome on Mac",
    icon: "googlechrome",
  },
  "08987058-cadc-4b81-b6e1-30de50dcbe96": {
    name: "Windows Hello",
    icon: null,
  },
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": {
    name: "Windows Hello",
    icon: null,
  },
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": {
    name: "Windows Hello",
    icon: null,
  },
  "bada5566-a7aa-401f-bd96-45619a55120d": {
    name: "1Password",
    icon: "1password",
  },
  "d548826e-79b4-db40-a3d8-11116f7e8349": {
    name: "Bitwarden",
    icon: "bitwarden",
  },
  "531126d6-e717-415c-9320-3d9aa6981239": {
    name: "Dashlane",
    icon: "dashlane",
  },
  "b78a0a55-6ef8-d246-a042-ba0f6d55050c": {
    name: "LastPass",
    icon: "lastpass",
  },
  "b84e4048-15dc-4dd0-8640-f4f60813c8af": { name: "NordPass", icon: null },
  "50726f74-6f6e-5061-7373-50726f746f6e": {
    name: "Proton Pass",
    icon: "proton",
  },
  "0ea242b4-43c4-4a1b-8b17-dd6d0b6baec6": { name: "Keeper", icon: "keeper" },
  "53414d53-554e-4700-0000-000000000000": {
    name: "Samsung Pass",
    icon: "samsung",
  },
  "cb69481e-8ff7-4039-93ec-0a2729a154a8": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
  "ee882879-721c-4913-9775-3dfcce97072a": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
  "fa2b99dc-9e39-4257-8f92-4a30d23c4118": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
  "2fc0579f-8113-47ea-b116-bb5a8db9202a": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
  "c5ef55ff-ad9a-4b9f-b580-adebafe026d0": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
  "73bb0cd4-e502-49b8-9c6f-b59445bf720b": {
    name: "YubiKey",
    icon: "yubico",
    hardware: true,
  },
}

const APPLE: (Platform | null)[] = ["mac", "iphone", "ipad"]

export function passkeyProvider(passkey: {
  aaguid: string | null | undefined
  backedUp: boolean
  transports: string | null | undefined
  /** Where it was made, when known (passkeys from before this was kept are not). */
  createdOn: Platform | null
}): PasskeyProvider {
  const known = AAGUIDS[(passkey.aaguid ?? "").trim().toLowerCase()]
  if (known)
    return {
      kind: known.hardware
        ? "securityKey"
        : known.icon === "apple"
          ? "icloud"
          : "known",
      name: known.name,
      icon: known.icon,
      synced: passkey.backedUp,
    }
  const transports = new Set(
    (passkey.transports ?? "").split(",").map((t) => t.trim())
  )
  if (passkey.backedUp) {
    // Apple hides the provider (all-zero AAGUID) under "no attestation".
    // A synced passkey made on an Apple device, or one that offers the
    // internal + phone-as-key pair Apple's keychain offers, is iCloud's.
    const apple =
      APPLE.includes(passkey.createdOn) ||
      (passkey.createdOn === null &&
        transports.has("internal") &&
        transports.has("hybrid"))
    return apple
      ? { kind: "icloud", name: "iCloud Keychain", icon: "apple", synced: true }
      : { kind: "synced", name: null, icon: null, synced: true }
  }
  if (
    !transports.has("internal") &&
    (transports.has("usb") || transports.has("nfc") || transports.has("ble"))
  )
    return { kind: "securityKey", name: null, icon: null, synced: false }
  return { kind: "device", name: null, icon: null, synced: false }
}

/**
 * Names the old client gave passkeys by itself, from the device it was on.
 * They are misleading for a synced passkey, so they are dropped in favour
 * of the provider's name.
 */
export const LEGACY_PASSKEY_NAMES = [
  "Mac",
  "iPhone",
  "iPad",
  "Android",
  "Windows",
  "Passkey",
]

/* ------------------------------ Account page ------------------------------ */

/** Roughly where an address is (see server/geo.ts). */
export type Place = {
  /** ISO 3166-1 alpha-2, e.g. "RU"; named in the reader's language. */
  country: string
  /** City names by language ("en", "ru"), when known. */
  city: Record<string, string> | null
}

/** A signed-in session, as GET /api/v1/me/sessions lists it. */
export type AccountSession = {
  id: string
  current: boolean
  device: Device
  method: "password" | "passkey" | null
  passkeyId: string | null
  ip: string | null
  /** Where that address is, when the server has a location database. */
  place: Place | null
  createdAt: string
  lastSeenAt: string
}

export type AccountSessions = {
  sessions: AccountSession[]
  /** The location database's licence line, when places are shown. */
  geo: { attribution: string; url: string } | null
}

/** A passkey, as GET /api/v1/me/passkeys lists it. */
export type AccountPasskey = {
  id: string
  /** The WebAuthn credential id (base64url), for the Signal API. */
  credentialId: string
  /** A name the person gave it; null shows the provider's. */
  name: string | null
  provider: PasskeyProvider
  createdAt: string | null
  createdOn: Device | null
  lastUsedAt: string | null
  lastUsedOn: Device | null
  /** WebAuthn user handle when known (base64url), for the Signal API. */
  userHandle: string | null
}
