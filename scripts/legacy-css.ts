import postcss, {
  type AtRule,
  type ChildNode,
  type Container,
  type Declaration,
  type Plugin,
} from "postcss"

/*
 * Translucent theme colors for browsers without color-mix() (Safari before
 * 16.2, so every iPad left on iOS 15).
 *
 * Tailwind writes an opacity modifier on a theme color (`bg-positive/15`,
 * `ring-foreground/10`) as color-mix() inside
 * `@supports (color: color-mix(...))`, with the plain color as the fallback.
 * The theme colors are CSS variables, so the fallback cannot carry the
 * alpha: an old Safari paints a 15% tint at full strength, text on it
 * vanishes and every hairline turns into a solid line.
 *
 * Every hex color variable gets a companion holding its channels
 * (`--brand: #a94f2a` adds `--brand-rgb: 169 79 42`), and every such
 * @supports block gets an unconditional copy placed just before it, with
 * `color-mix(in …, var(--x) P, transparent)` rewritten as
 * `rgb(var(--x-rgb) / P)`. Mixing with transparent keeps the color and
 * scales its alpha, so the copy draws the same color. A browser with
 * color-mix() still takes the original block, which comes later in the
 * cascade; an old one now takes the copy instead of the opaque fallback.
 * A variable may also be set to another one somewhere (an inset page's
 * `--background: var(--card)`); that declaration gets the other's channels
 * (`--background-rgb: var(--card-rgb)`), as long as that one has them.
 * Mixes the copy cannot express (two colors, currentcolor) are left out
 * of it. Theme switching writes the same companions at runtime
 * (themeCssVars in shared/theme.ts, public/theme-init.js).
 */

/** The test Tailwind wraps its color-mix() values in, whitespace removed. */
const COLOR_MIX_TEST = "(color:color-mix(inlab,red,red))"
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const ALIAS = /^var\(\s*(--[\w-]+)\s*\)$/
const ALPHA = String.raw`(?:var\([^()]*\)|calc\([^()]*\)|[^,()\s]+)`
const MIX = new RegExp(
  String.raw`color-mix\(\s*in\s+[a-z-]+\s*,\s*var\(\s*(--[\w-]+)\s*\)\s+(${ALPHA})\s*,\s*transparent\s*\)`,
  "gi"
)

/**
 * "#a94f2a" (or "#fff") as "169 79 42". The same as hexChannels() in
 * shared/theme.ts, which this build script cannot import under both of
 * the TypeScript configs that check it.
 */
function hexChannels(hex: string): string {
  const digits = hex.length === 4 ? hex.replace(/\w/g, "$&$&") : hex
  const n = Number.parseInt(digits.slice(1), 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}

/** The value with every mix it can express rewritten, or null if none or not all. */
export function withoutColorMix(
  value: string,
  channels: Set<string>
): string | null {
  const out = value.replace(MIX, (mix, name: string, alpha: string) =>
    channels.has(name) ? `rgb(var(${name}-rgb) / ${alpha})` : mix
  )
  return out === value || out.includes("color-mix(") ? null : out
}

function isEmpty(node: Container): boolean {
  return !node.nodes?.some((child) =>
    child.type === "decl"
      ? true
      : "nodes" in child
        ? !isEmpty(child as Container)
        : false
  )
}

export function legacyColorMix(): Plugin {
  return {
    postcssPlugin: "dues-legacy-color-mix",
    OnceExit(root) {
      const blocks: AtRule[] = []
      root.walkAtRules("supports", (rule) => {
        if (rule.params.replace(/\s+/g, "") === COLOR_MIX_TEST)
          blocks.push(rule)
      })

      // Channels only for the variables these mixes read, and only where
      // every declaration of one is a hex color or names a variable that
      // has channels itself: a channel that could fall out of step with
      // its color is worse than the opaque fallback.
      const mixed = new Set<string>()
      for (const block of blocks)
        block.walkDecls((decl) => {
          for (const [, name] of decl.value.matchAll(MIX)) mixed.add(name!)
        })
      const declared = new Map<string, Declaration[]>()
      root.walkDecls(/^--/, (decl) => {
        declared.set(decl.prop, [...(declared.get(decl.prop) ?? []), decl])
      })
      const verdicts = new Map<string, boolean>()
      const hasChannels = (name: string): boolean => {
        const known = verdicts.get(name)
        if (known !== undefined) return known
        verdicts.set(name, false) // a cycle has none
        const decls = declared.get(name) ?? []
        const ok =
          decls.length > 0 &&
          decls.every((decl) => {
            const value = decl.value.trim()
            const alias = value.match(ALIAS)?.[1]
            return HEX.test(value) || (!!alias && hasChannels(alias))
          })
        verdicts.set(name, ok)
        return ok
      }
      const channels = new Set<string>()
      const give = (name: string) => {
        if (channels.has(name) || !hasChannels(name)) return
        channels.add(name)
        for (const decl of declared.get(name)!) {
          const value = decl.value.trim()
          const alias = value.match(ALIAS)?.[1]
          if (alias) give(alias)
          decl.cloneAfter({
            prop: `${name}-rgb`,
            value: alias ? `var(${alias}-rgb)` : hexChannels(value),
          })
        }
      }
      for (const name of mixed) give(name)

      for (const block of blocks) {
        const copy = block.clone()
        copy.walkDecls((decl) => {
          const value = withoutColorMix(decl.value, channels)
          if (value === null) decl.remove()
          else decl.value = value
        })
        copy.walk((node) => {
          if ("nodes" in node && isEmpty(node as Container)) node.remove()
        })
        if (!isEmpty(copy)) block.before(copy.nodes)
      }
    },
  }
}
legacyColorMix.postcss = true as const

/*
 * The page's main column for browsers without container queries (Safari
 * before 16, so iPadOS 15).
 *
 * Without them every `@container` rule is dropped and a tablet gets the
 * phone layout of each page: the settings list instead of its two columns,
 * the payments list without its table. Only the `main` container (the
 * <main> of src/components/app/app-shell.tsx) gets a fallback, because its
 * width follows from the viewport: the viewport minus what sits beside the
 * page minus its padding (2rem, 4rem from md). Beside it on desktop are the
 * sidebar (15rem open, off-canvas folded) and the inset page's gutters
 * (0.5rem each side, only the right one beside the open sidebar); below md
 * nothing. Each `@container main (width >= X)` block is copied, behind
 * `@supports not (container-type: inline-size)`, into one media query per
 * sidebar state, its selectors scoped to <main> in that state with
 * :where() so they keep their specificity. The copy sits right after the original, in the
 * same layer and order. Nested containers (cards, field groups, the bulk
 * bar) keep their narrow layout there: their width is not the viewport's.
 */

// Tailwind's own pass writes `(min-width: X)`; unoptimized output `(width >= X)`.
const MAIN_QUERY =
  /^main\s*\(\s*(?:min-width\s*:|width\s*>=)\s*([\d.]+)rem\s*\)$/
const DESKTOP = 48
/** The desktop layout is also at least this tall (src/hooks/use-mobile.ts). */
const DESKTOP_HEIGHT = 30
const desktop = (width: number) =>
  `(min-width: ${width}rem) and (min-height: ${DESKTOP_HEIGHT}rem)`
/** Beside the page: the sidebar and the gutters of its inset (src/index.css). */
const SIDEBAR = { expanded: 15 + 0.5, collapsed: 0.5 + 0.5 }
const PADDING = { phone: 2, desktop: 4 }
// Scoped to <main>, as the container is: a dialog's portal is outside it.
// The sidebar and the inset holding <main> are siblings.
const MAIN = "#main-content"
const scope = (state?: keyof typeof SIDEBAR) =>
  state
    ? `:where([data-slot=sidebar][data-state=${state}] ~ [data-slot=sidebar-inset] ${MAIN})`
    : `:where(${MAIN})`
/** The query's contents, nested at-rules included, scoped to <main>. */
const scoped = (query: AtRule, state?: keyof typeof SIDEBAR): ChildNode[] => {
  const copy = query.clone()
  copy.walkRules((rule) => {
    if (
      rule.parent?.type === "atrule" &&
      /keyframes$/i.test((rule.parent as AtRule).name)
    )
      return
    rule.selectors = rule.selectors.map((s) => `${scope(state)} ${s}`)
  })
  return copy.nodes ?? []
}

export function legacyMainContainer(): Plugin {
  return {
    postcssPlugin: "dues-legacy-main-container",
    OnceExit(root) {
      const queries: AtRule[] = []
      root.walkAtRules("container", (rule) => {
        if (MAIN_QUERY.test(rule.params)) queries.push(rule)
      })
      for (const query of queries) {
        // Nested (unbundled dev) CSS has declarations right here; Safari 15
        // cannot read that CSS anyway.
        if (
          !query.nodes?.length ||
          query.nodes.some((node) => node.type === "decl")
        )
          continue
        const width = Number(query.params.match(MAIN_QUERY)![1])
        const fallback = postcss.atRule({
          name: "supports",
          params: "not (container-type: inline-size)",
        })
        // The phone layout can be wider than DESKTOP: a phone on its side.
        // Its notch padding (env(), which a media query cannot read) is not
        // counted, so a notched phone on iOS 15 may take a wider layout a
        // little early.
        const phone = width + PADDING.phone
        fallback.append(
          postcss
            .atRule({ name: "media", params: `(min-width: ${phone}rem)` })
            .append(
              // The exact opposite of the desktop query, as useIsMobile has.
              postcss
                .atRule({
                  name: "media",
                  params: `not all and ${desktop(DESKTOP)}`,
                })
                .append(scoped(query))
            )
        )
        for (const state of ["expanded", "collapsed"] as const) {
          const min = Math.max(
            DESKTOP,
            width + SIDEBAR[state] + PADDING.desktop
          )
          fallback.append(
            postcss
              .atRule({ name: "media", params: desktop(min) })
              .append(scoped(query, state))
          )
        }
        query.after(fallback)
      }
    },
  }
}
legacyMainContainer.postcss = true as const

/*
 * The shared enter and exit animations (tw-animate-css) animate
 * `filter: blur(var(--tw-enter-blur, 0))` on every popup, even with no blur
 * set, and nothing here sets one. Animating `filter` forces a filtered layer
 * redraw on every animation frame (especially costly on Safari 15 and mobile
 * GPUs), so strip the unset blur declaration unconditionally from @keyframes.
 */
const UNSET_BLUR =
  /^blur\(\s*var\(\s*--tw-(?:enter|exit)-blur\s*,\s*0\s*\)\s*\)$/

export function legacyAnimations(): Plugin {
  return {
    postcssPlugin: "dues-legacy-animations",
    OnceExit(root) {
      root.walkAtRules("keyframes", (rule) => {
        rule.walkDecls("filter", (decl) => {
          if (UNSET_BLUR.test(decl.value.trim())) decl.remove()
        })
      })
    },
  }
}
legacyAnimations.postcss = true as const
