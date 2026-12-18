/**
 * Templates for popular services. Picking one creates a service with its
 * name, website, category and icon (a bundled Simple Icons glyph when one
 * exists, otherwise the website's own icon fetched by the server). Prices
 * are not included: they differ by region and change often.
 */

export type CatalogEntry = {
  id: string
  name: string
  website: string
  category: CatalogCategory
  /** Simple Icons slug, when the brand is in the bundled set. */
  icon?: string
  aliases?: string[]
}

export const CATALOG_CATEGORIES = [
  "ai",
  "video",
  "music",
  "cloud",
  "developer",
  "hosting",
  "design",
  "productivity",
  "security",
  "games",
  "social",
  "learning",
  "health",
] as const
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number]

export const CATALOG: CatalogEntry[] = [
  // AI
  {
    id: "chatgpt",
    name: "ChatGPT",
    website: "https://chatgpt.com",
    category: "ai",
    aliases: ["openai", "чатгпт"],
  },
  {
    id: "claude",
    name: "Claude",
    website: "https://claude.ai",
    category: "ai",
    icon: "claude",
    aliases: ["anthropic"],
  },
  {
    id: "gemini",
    name: "Google AI Pro",
    website: "https://gemini.google.com",
    category: "ai",
    icon: "googlegemini",
    aliases: ["gemini", "google one ai"],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    website: "https://perplexity.ai",
    category: "ai",
    icon: "perplexity",
  },
  {
    id: "grok",
    name: "X Premium",
    website: "https://x.com",
    category: "ai",
    icon: "x",
    aliases: ["grok", "twitter"],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    website: "https://deepseek.com",
    category: "ai",
    icon: "deepseek",
  },
  {
    id: "mistral",
    name: "Mistral Le Chat",
    website: "https://mistral.ai",
    category: "ai",
    icon: "mistralai",
  },
  {
    id: "zai",
    name: "Z.ai GLM Coding",
    website: "https://z.ai",
    category: "ai",
    icon: "zdotai",
    aliases: ["glm", "zhipu"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    website: "https://openrouter.ai",
    category: "ai",
    icon: "openrouter",
  },
  {
    id: "anthropic-api",
    name: "Anthropic API",
    website: "https://console.anthropic.com",
    category: "ai",
    icon: "anthropic",
  },
  {
    id: "openai-api",
    name: "OpenAI API",
    website: "https://platform.openai.com",
    category: "ai",
  },
  {
    id: "midjourney",
    name: "Midjourney",
    website: "https://midjourney.com",
    category: "ai",
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    website: "https://elevenlabs.io",
    category: "ai",
    icon: "elevenlabs",
  },
  {
    id: "suno",
    name: "Suno",
    website: "https://suno.com",
    category: "ai",
    icon: "suno",
  },
  {
    id: "higgsfield",
    name: "Higgsfield",
    website: "https://higgsfield.ai",
    category: "ai",
  },
  {
    id: "runway",
    name: "Runway",
    website: "https://runwayml.com",
    category: "ai",
  },

  // Developer
  {
    id: "cursor",
    name: "Cursor",
    website: "https://cursor.com",
    category: "developer",
    icon: "cursor",
  },
  {
    id: "copilot",
    name: "GitHub Copilot",
    website: "https://github.com/features/copilot",
    category: "developer",
    icon: "githubcopilot",
  },
  {
    id: "github",
    name: "GitHub Pro",
    website: "https://github.com",
    category: "developer",
    icon: "github",
  },
  {
    id: "windsurf",
    name: "Windsurf",
    website: "https://windsurf.com",
    category: "developer",
    icon: "windsurf",
  },
  {
    id: "jetbrains",
    name: "JetBrains",
    website: "https://jetbrains.com",
    category: "developer",
    icon: "jetbrains",
  },
  {
    id: "replit",
    name: "Replit",
    website: "https://replit.com",
    category: "developer",
    icon: "replit",
  },
  {
    id: "lovable",
    name: "Lovable",
    website: "https://lovable.dev",
    category: "developer",
  },
  {
    id: "raycast",
    name: "Raycast Pro",
    website: "https://raycast.com",
    category: "developer",
    icon: "raycast",
  },
  {
    id: "apple-developer",
    name: "Apple Developer Program",
    website: "https://developer.apple.com",
    category: "developer",
    icon: "apple",
  },
  {
    id: "google-play-console",
    name: "Google Play Console",
    website: "https://play.google.com/console",
    category: "developer",
    icon: "googleplay",
  },
  {
    id: "sentry",
    name: "Sentry",
    website: "https://sentry.io",
    category: "developer",
    icon: "sentry",
  },

  // Hosting
  {
    id: "vercel",
    name: "Vercel",
    website: "https://vercel.com",
    category: "hosting",
    icon: "vercel",
  },
  {
    id: "netlify",
    name: "Netlify",
    website: "https://netlify.com",
    category: "hosting",
    icon: "netlify",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    website: "https://cloudflare.com",
    category: "hosting",
    icon: "cloudflare",
  },
  {
    id: "digitalocean",
    name: "DigitalOcean",
    website: "https://digitalocean.com",
    category: "hosting",
    icon: "digitalocean",
  },
  {
    id: "hetzner",
    name: "Hetzner",
    website: "https://hetzner.com",
    category: "hosting",
    icon: "hetzner",
  },
  {
    id: "railway",
    name: "Railway",
    website: "https://railway.com",
    category: "hosting",
    icon: "railway",
  },
  {
    id: "flyio",
    name: "Fly.io",
    website: "https://fly.io",
    category: "hosting",
    icon: "flydotio",
  },
  {
    id: "render",
    name: "Render",
    website: "https://render.com",
    category: "hosting",
    icon: "render",
  },
  {
    id: "supabase",
    name: "Supabase",
    website: "https://supabase.com",
    category: "hosting",
    icon: "supabase",
  },
  {
    id: "neon",
    name: "Neon",
    website: "https://neon.tech",
    category: "hosting",
    icon: "neon",
  },
  {
    id: "namecheap",
    name: "Namecheap",
    website: "https://namecheap.com",
    category: "hosting",
    icon: "namecheap",
  },
  {
    id: "porkbun",
    name: "Porkbun",
    website: "https://porkbun.com",
    category: "hosting",
    icon: "porkbun",
  },

  // Video
  {
    id: "youtube-premium",
    name: "YouTube Premium",
    website: "https://youtube.com/premium",
    category: "video",
    icon: "youtube",
    aliases: ["ютуб"],
  },
  {
    id: "netflix",
    name: "Netflix",
    website: "https://netflix.com",
    category: "video",
    icon: "netflix",
  },
  {
    id: "apple-tv",
    name: "Apple TV+",
    website: "https://tv.apple.com",
    category: "video",
    icon: "appletv",
  },
  {
    id: "disney-plus",
    name: "Disney+",
    website: "https://disneyplus.com",
    category: "video",
  },
  {
    id: "hbo-max",
    name: "HBO Max",
    website: "https://hbomax.com",
    category: "video",
    icon: "hbomax",
  },
  {
    id: "prime-video",
    name: "Amazon Prime",
    website: "https://amazon.com/prime",
    category: "video",
    aliases: ["prime video"],
  },
  {
    id: "crunchyroll",
    name: "Crunchyroll",
    website: "https://crunchyroll.com",
    category: "video",
    icon: "crunchyroll",
  },
  {
    id: "twitch",
    name: "Twitch",
    website: "https://twitch.tv",
    category: "video",
    icon: "twitch",
  },
  {
    id: "kinopoisk",
    name: "Кинопоиск",
    website: "https://kinopoisk.ru",
    category: "video",
    icon: "kinopoisk",
    aliases: ["kinopoisk"],
  },
  {
    id: "yandex-plus",
    name: "Яндекс Плюс",
    website: "https://plus.yandex.ru",
    category: "video",
    aliases: ["yandex plus", "яндекс"],
  },
  { id: "okko", name: "Okko", website: "https://okko.tv", category: "video" },
  {
    id: "ivi",
    name: "Иви",
    website: "https://ivi.ru",
    category: "video",
    aliases: ["ivi"],
  },

  // Music
  {
    id: "spotify",
    name: "Spotify",
    website: "https://spotify.com",
    category: "music",
    icon: "spotify",
  },
  {
    id: "apple-music",
    name: "Apple Music",
    website: "https://music.apple.com",
    category: "music",
    icon: "applemusic",
  },
  {
    id: "youtube-music",
    name: "YouTube Music",
    website: "https://music.youtube.com",
    category: "music",
    icon: "youtubemusic",
  },
  {
    id: "deezer",
    name: "Deezer",
    website: "https://deezer.com",
    category: "music",
    icon: "deezer",
  },
  {
    id: "tidal",
    name: "Tidal",
    website: "https://tidal.com",
    category: "music",
    icon: "tidal",
  },
  {
    id: "soundcloud",
    name: "SoundCloud Go",
    website: "https://soundcloud.com",
    category: "music",
    icon: "soundcloud",
  },
  {
    id: "vk-music",
    name: "VK Музыка",
    website: "https://vk.com/music",
    category: "music",
    icon: "vk",
    aliases: ["vk", "вк"],
  },
  {
    id: "audible",
    name: "Audible",
    website: "https://audible.com",
    category: "music",
    icon: "audible",
  },

  // Cloud & storage
  {
    id: "icloud",
    name: "iCloud+",
    website: "https://icloud.com",
    category: "cloud",
    icon: "icloud",
  },
  {
    id: "apple-one",
    name: "Apple One",
    website: "https://apple.com/apple-one",
    category: "cloud",
    icon: "apple",
  },
  {
    id: "google-one",
    name: "Google One",
    website: "https://one.google.com",
    category: "cloud",
    icon: "googledrive",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    website: "https://dropbox.com",
    category: "cloud",
    icon: "dropbox",
  },
  {
    id: "microsoft-365",
    name: "Microsoft 365",
    website: "https://microsoft.com/microsoft-365",
    category: "cloud",
    aliases: ["office"],
  },
  {
    id: "backblaze",
    name: "Backblaze",
    website: "https://backblaze.com",
    category: "cloud",
    icon: "backblaze",
  },

  // Productivity & design
  {
    id: "notion",
    name: "Notion",
    website: "https://notion.so",
    category: "productivity",
    icon: "notion",
  },
  {
    id: "obsidian",
    name: "Obsidian Sync",
    website: "https://obsidian.md",
    category: "productivity",
    icon: "obsidian",
  },
  {
    id: "todoist",
    name: "Todoist",
    website: "https://todoist.com",
    category: "productivity",
    icon: "todoist",
  },
  {
    id: "linear",
    name: "Linear",
    website: "https://linear.app",
    category: "productivity",
    icon: "linear",
  },
  {
    id: "evernote",
    name: "Evernote",
    website: "https://evernote.com",
    category: "productivity",
    icon: "evernote",
  },
  {
    id: "grammarly",
    name: "Grammarly",
    website: "https://grammarly.com",
    category: "productivity",
    icon: "grammarly",
  },
  {
    id: "setapp",
    name: "Setapp",
    website: "https://setapp.com",
    category: "productivity",
    icon: "setapp",
  },
  {
    id: "zoom",
    name: "Zoom",
    website: "https://zoom.us",
    category: "productivity",
    icon: "zoom",
  },
  {
    id: "slack",
    name: "Slack",
    website: "https://slack.com",
    category: "productivity",
  },
  {
    id: "miro",
    name: "Miro",
    website: "https://miro.com",
    category: "productivity",
    icon: "miro",
  },
  {
    id: "figma",
    name: "Figma",
    website: "https://figma.com",
    category: "design",
    icon: "figma",
  },
  {
    id: "adobe-cc",
    name: "Adobe Creative Cloud",
    website: "https://adobe.com",
    category: "design",
    aliases: ["photoshop", "adobe"],
  },
  {
    id: "canva",
    name: "Canva",
    website: "https://canva.com",
    category: "design",
  },
  {
    id: "framer",
    name: "Framer",
    website: "https://framer.com",
    category: "design",
    icon: "framer",
  },
  {
    id: "sketch",
    name: "Sketch",
    website: "https://sketch.com",
    category: "design",
    icon: "sketch",
  },

  // Security & VPN
  {
    id: "1password",
    name: "1Password",
    website: "https://1password.com",
    category: "security",
    icon: "1password",
  },
  {
    id: "bitwarden",
    name: "Bitwarden",
    website: "https://bitwarden.com",
    category: "security",
    icon: "bitwarden",
  },
  {
    id: "proton",
    name: "Proton",
    website: "https://proton.me",
    category: "security",
    icon: "proton",
    aliases: ["proton mail", "proton vpn"],
  },
  {
    id: "nordvpn",
    name: "NordVPN",
    website: "https://nordvpn.com",
    category: "security",
    icon: "nordvpn",
  },
  {
    id: "expressvpn",
    name: "ExpressVPN",
    website: "https://expressvpn.com",
    category: "security",
    icon: "expressvpn",
  },
  {
    id: "surfshark",
    name: "Surfshark",
    website: "https://surfshark.com",
    category: "security",
    icon: "surfshark",
  },
  {
    id: "mullvad",
    name: "Mullvad VPN",
    website: "https://mullvad.net",
    category: "security",
    icon: "mullvad",
  },
  {
    id: "adguard",
    name: "AdGuard",
    website: "https://adguard.com",
    category: "security",
    icon: "adguard",
    aliases: ["adguard vpn"],
  },
  {
    id: "kaspersky",
    name: "Kaspersky",
    website: "https://kaspersky.com",
    category: "security",
    icon: "kaspersky",
  },

  // Games
  {
    id: "playstation-plus",
    name: "PlayStation Plus",
    website: "https://playstation.com",
    category: "games",
    icon: "playstation",
  },
  {
    id: "xbox-game-pass",
    name: "Xbox Game Pass",
    website: "https://xbox.com/game-pass",
    category: "games",
  },
  {
    id: "nintendo-online",
    name: "Nintendo Switch Online",
    website: "https://nintendo.com",
    category: "games",
  },
  {
    id: "ea-play",
    name: "EA Play",
    website: "https://ea.com/ea-play",
    category: "games",
    icon: "ea",
  },
  {
    id: "ubisoft-plus",
    name: "Ubisoft+",
    website: "https://ubisoft.com",
    category: "games",
    icon: "ubisoft",
  },
  {
    id: "chess-com",
    name: "Chess.com",
    website: "https://chess.com",
    category: "games",
    icon: "chessdotcom",
  },

  // Social & learning & health
  {
    id: "telegram-premium",
    name: "Telegram Premium",
    website: "https://telegram.org",
    category: "social",
    icon: "telegram",
    aliases: ["телеграм"],
  },
  {
    id: "discord-nitro",
    name: "Discord Nitro",
    website: "https://discord.com",
    category: "social",
    icon: "discord",
  },
  {
    id: "patreon",
    name: "Patreon",
    website: "https://patreon.com",
    category: "social",
    icon: "patreon",
  },
  {
    id: "boosty",
    name: "Boosty",
    website: "https://boosty.to",
    category: "social",
    icon: "boosty",
  },
  {
    id: "duolingo",
    name: "Duolingo Super",
    website: "https://duolingo.com",
    category: "learning",
    icon: "duolingo",
  },
  {
    id: "strava",
    name: "Strava",
    website: "https://strava.com",
    category: "health",
    icon: "strava",
  },
  {
    id: "headspace",
    name: "Headspace",
    website: "https://headspace.com",
    category: "health",
    icon: "headspace",
  },
]

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "")

export function searchCatalog(query: string, limit = 12): CatalogEntry[] {
  const q = norm(query)
  if (!q) return []
  const scored: [CatalogEntry, number][] = []
  for (const e of CATALOG) {
    const keys = [e.name, e.id, ...(e.aliases ?? [])].map(norm)
    let score = -1
    if (keys.some((k) => k === q)) score = 0
    else if (keys.some((k) => k.startsWith(q))) score = 1
    else if (keys.some((k) => k.includes(q))) score = 2
    if (score >= 0) scored.push([e, score])
  }
  return scored
    .sort((a, b) => a[1] - b[1] || a[0].name.length - b[0].name.length)
    .slice(0, limit)
    .map(([e]) => e)
}

export function catalogEntry(id: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.id === id)
}
