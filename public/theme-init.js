// Applies the cached theme before first paint to avoid a flash. Only the
// fixed theme variables are written, and only #RRGGBB values.
(function () {
  var ALLOWED = ["--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--primary", "--primary-foreground", "--secondary", "--secondary-foreground", "--muted", "--muted-foreground", "--accent", "--accent-foreground", "--destructive", "--border", "--input", "--ring", "--surface", "--raised", "--text-2", "--brand", "--brand-foreground", "--positive", "--negative", "--warning", "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", "--sidebar", "--sidebar-foreground", "--sidebar-primary", "--sidebar-primary-foreground", "--sidebar-accent", "--sidebar-accent-foreground", "--sidebar-border", "--sidebar-ring"]
  try {
    var mode = localStorage.getItem("dues.theme") || "system"
    var dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
    var root = document.documentElement
    root.classList.add(dark ? "dark" : "light")
    var cache = JSON.parse(localStorage.getItem("dues.theme.cache") || "null")
    // Caches written before the current built-in palettes are ignored.
    var entry = cache && cache.v === 3 && cache[dark ? "dark" : "light"]
    // The browser's bar takes the theme's tones before React starts: the
    // default theme's (shared/theme.ts) until one is cached, so a light page
    // never opens under a black bar. On a phone it is the page's (the
    // surface), from the desktop layout on the background around it.
    var DEFAULT_BAR = {
      dark: { page: "#17171A", chrome: "#0F0F11" },
      light: { page: "#FFFFFF", chrome: "#F3F3F5" },
    }
    var bar = DEFAULT_BAR[dark ? "dark" : "light"]
    var hex = /^#[0-9A-Fa-f]{6}$/
    if (entry && entry.vars && typeof entry.vars === "object") {
      var page = entry.vars["--card"]
      var chrome = entry.vars["--background"]
      bar = {
        page: typeof page === "string" && hex.test(page) ? page : bar.page,
        chrome: typeof chrome === "string" && hex.test(chrome) ? chrome : bar.chrome,
      }
      for (var i = 0; i < ALLOWED.length; i++) {
        var v = entry.vars[ALLOWED[i]]
        if (typeof v !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(v)) continue
        var n = parseInt(v.slice(1), 16)
        root.style.setProperty(ALLOWED[i], v)
        // Channels for translucent colors where color-mix() is missing.
        root.style.setProperty(ALLOWED[i] + "-rgb", (n >> 16 & 255) + " " + (n >> 8 & 255) + " " + (n & 255))
      }
    }
    var metas = document.querySelectorAll('meta[name="theme-color"]')
    for (var m = 0; m < metas.length; m++)
      metas[m].setAttribute("content", metas[m].getAttribute("data-tone") === "chrome" ? bar.chrome : bar.page)
  } catch {}
})()
