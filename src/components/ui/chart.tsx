import * as React from "react"
import { cn } from "cn"

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode
    icon?: React.ComponentType
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<"light" | "dark", string> }
  )
>

type ChartContextProps = {
  config: ChartConfig
}

const ChartContext = React.createContext<ChartContextProps | null>(null)

function ChartContainer({
  id,
  className,
  children,
  config,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig
  children: React.ReactNode
}) {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`
  const contextValue = React.useMemo(() => ({ config }), [config])
  const mergedStyle = React.useMemo(() => {
    const vars: Record<string, string> = {}
    for (const [key, itemConfig] of Object.entries(config)) {
      const color = itemConfig.color ?? itemConfig.theme?.light
      if (color) vars[`--color-${key}`] = color
    }
    return { ...vars, ...style } as React.CSSProperties
  }, [config, style])

  return (
    <ChartContext.Provider value={contextValue}>
      <div
        data-slot="chart"
        data-chart={chartId}
        style={mergedStyle}
        className={cn(
          "relative flex aspect-video w-full min-w-0 justify-center text-xs select-none",
          className
        )}
        {...props}
      >
        {children}
      </div>
    </ChartContext.Provider>
  )
}

function niceScale(
  maxVal: number,
  targetSteps = 4
): { max: number; ticks: number[] } {
  if (maxVal <= 0 || !Number.isFinite(maxVal)) return { max: 1, ticks: [0] }
  const rough = maxVal / targetSteps
  const exp = Math.pow(10, Math.floor(Math.log10(rough)))
  const frac = rough / exp
  let niceFrac: number
  if (frac <= 1) niceFrac = 1
  else if (frac <= 2) niceFrac = 2
  else if (frac <= 2.5) niceFrac = 2.5
  else if (frac <= 5) niceFrac = 5
  else niceFrac = 10
  const step = niceFrac * exp
  const max = Math.ceil(maxVal / step) * step
  const count = Math.round(max / step)
  const ticks: number[] = []
  for (let k = 0; k <= count; k++) {
    const v = k * step
    // Avoid v * 1e6 overflow on trillion-scale numbers when step >= 1.
    ticks.push(
      step >= 1
        ? Number.isInteger(step)
          ? Math.round(v)
          : Math.round(v * 10) / 10
        : Math.round(v * 1e6) / 1e6
    )
  }
  return { max, ticks }
}

function roundedTopRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): string {
  const cr = Math.min(r, w / 2, h)
  if (cr <= 0) return `M${x},${y}h${w}v${h}h${-w}Z`
  return `M${x},${y + cr}A${cr},${cr} 0 0 1 ${x + cr},${y}H${x + w - cr}A${cr},${cr} 0 0 1 ${x + w},${y + cr}V${y + h}H${x}Z`
}

/**
 * Estimates the rendered pixel width of a chart axis label at 11px font size,
 * accounting for wider CJK / fullwidth glyphs (~1.85× Latin/mono width).
 */
export function estimateLabelWidth(label: string, charWidth = 7): number {
  let units = 0
  for (const ch of label) {
    const cp = ch.codePointAt(0) ?? 0
    const wide =
      (cp >= 0x1100 && cp <= 0x11ff) ||
      (cp >= 0x2e80 && cp <= 0x9fff) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x2fa1f)
    units += wide ? 1.85 : 1
  }
  return Math.ceil(units * charWidth)
}

/** Computes a left margin wide enough for every formatted Y-axis tick label. */
export function computeYAxisWidth(yLabels: string[], minWidth = 64): number {
  let maxPx = 0
  for (const label of yLabels) {
    const px = estimateLabelWidth(label, 7)
    if (px > maxPx) maxPx = px
  }
  // 8px gap between label and plot area + 4px left safety padding.
  return Math.max(minWidth, maxPx + 12)
}

/** Computes bar slot width and clamped bar width (never wider than its slot). */
export function computeBarGeometry(
  n: number,
  plotWidth: number,
  barCategoryGap: number
): { slotW: number; barW: number } {
  if (n <= 0 || plotWidth <= 0) return { slotW: 0, barW: 0 }
  const slotW = plotWidth / n
  const preferred = Math.min(slotW * (1 - barCategoryGap), 72)
  const minBar = Math.min(2, slotW)
  const barW = Math.min(slotW, Math.max(minBar, preferred))
  return { slotW, barW }
}

export type XAxisTick = {
  index: number
  label: string
  x: number
  textAnchor: "start" | "middle" | "end"
}

/** Computes non-overlapping, unclipped X-axis ticks within `[2, width - 2]`. */
export function computeXAxisTicks(
  xLabels: string[],
  marginLeft: number,
  plotWidth: number,
  width: number
): XAxisTick[] {
  const n = xLabels.length
  if (n === 0 || plotWidth <= 0 || width <= 0) return []
  const slotW = plotWidth / n
  const widths = xLabels.map((l) => estimateLabelWidth(l, 6.8))
  const maxLabelW = widths.reduce((m, w) => Math.max(m, w), 24)
  const minSlotForLabel = Math.max(36, maxLabelW + 10)
  const tickStep = Math.max(1, Math.ceil(minSlotForLabel / slotW))

  const out: XAxisTick[] = []
  let prevRight = -Infinity
  for (let i = 0; i < n; i += tickStep) {
    const label = xLabels[i]
    const w = widths[i]
    const cx = marginLeft + (i + 0.5) * slotW
    let x = cx
    let textAnchor: XAxisTick["textAnchor"] = "middle"
    let left = cx - w / 2
    let right = cx + w / 2

    if (right > width - 2) {
      textAnchor = "end"
      x = width - 2
      left = x - w
      right = x
    } else if (left < 2) {
      textAnchor = "start"
      x = 2
      left = x
      right = x + w
    }

    if (out.length > 0 && left < prevRight + 6) continue
    out.push({ index: i, label, x, textAnchor })
    prevRight = right
  }
  return out
}

function computeXAxisTicksLazy(
  n: number,
  formatAt: (index: number) => string,
  marginLeft: number,
  plotWidth: number,
  width: number
): XAxisTick[] {
  if (n === 0 || plotWidth <= 0 || width <= 0) return []
  const slotW = plotWidth / n
  const cache = new Map<number, { label: string; width: number }>()
  const get = (i: number) => {
    let entry = cache.get(i)
    if (!entry) {
      const label = formatAt(i)
      entry = { label, width: estimateLabelWidth(label, 6.8) }
      cache.set(i, entry)
    }
    return entry
  }
  let maxLabelW = 24
  if (n <= 24) {
    for (let i = 0; i < n; i++) {
      const w = get(i).width
      if (w > maxLabelW) maxLabelW = w
    }
  } else {
    const w0 = get(0).width
    if (w0 > maxLabelW) maxLabelW = w0
    for (let i = n - 12; i < n; i++) {
      const w = get(i).width
      if (w > maxLabelW) maxLabelW = w
    }
  }
  const minSlotForLabel = Math.max(36, maxLabelW + 10)
  const tickStep = Math.max(1, Math.ceil(minSlotForLabel / slotW))

  const out: XAxisTick[] = []
  let prevRight = -Infinity
  for (let i = 0; i < n; i += tickStep) {
    const { label, width: w } = get(i)
    const cx = marginLeft + (i + 0.5) * slotW
    let x = cx
    let textAnchor: XAxisTick["textAnchor"] = "middle"
    let left = cx - w / 2
    let right = cx + w / 2

    if (right > width - 2) {
      textAnchor = "end"
      x = width - 2
      left = x - w
      right = x
    } else if (left < 2) {
      textAnchor = "start"
      x = 2
      left = x
      right = x + w
    }

    if (out.length > 0 && left < prevRight + 6) continue
    out.push({ index: i, label, x, textAnchor })
    prevRight = right
  }
  return out
}

export type StackedBarRow = Record<string, number | string | null | undefined>

const ChartGridAndYAxis = React.memo(function ChartGridAndYAxis({
  ticks,
  yLabels,
  domainMax,
  marginTop,
  marginLeft,
  marginRight,
  plotHeight,
  width,
}: {
  ticks: number[]
  yLabels: string[]
  domainMax: number
  marginTop: number
  marginLeft: number
  marginRight: number
  plotHeight: number
  width: number
}) {
  return (
    <g>
      {ticks.map((tick, idx) => {
        const y = marginTop + plotHeight - (tick / domainMax) * plotHeight
        const crispY = Math.round(y) + 0.5
        return (
          <g key={tick}>
            <line
              x1={marginLeft}
              x2={width - marginRight}
              y1={crispY}
              y2={crispY}
              strokeWidth={1}
              className="stroke-foreground/8"
            />
            <text
              x={marginLeft - 8}
              y={y}
              dy="0.32em"
              textAnchor="end"
              className="fill-muted-foreground font-figure text-[11px]"
            >
              {yLabels[idx]}
            </text>
          </g>
        )
      })}
    </g>
  )
})

const ChartBarsAndXAxis = React.memo(function ChartBarsAndXAxis({
  data,
  xKey,
  series,
  domainMax,
  marginTop,
  marginLeft,
  plotHeight,
  slotW,
  barW,
  xTicks,
}: {
  data: StackedBarRow[]
  xKey: string
  series: string[]
  domainMax: number
  marginTop: number
  marginLeft: number
  plotHeight: number
  slotW: number
  barW: number
  xTicks: XAxisTick[]
}) {
  const roundTop = barW >= 4
  return (
    <>
      {/* Stacked bars */}
      <g>
        {data.map((row, i) => {
          const segments: { key: string; value: number }[] = []
          for (const key of series) {
            const v = row[key]
            if (typeof v === "number" && v > 0) segments.push({ key, value: v })
          }
          if (segments.length === 0) return null
          const barX = marginLeft + i * slotW + (slotW - barW) / 2
          let cursorY = marginTop + plotHeight
          return (
            <g key={String(row[xKey] ?? i)}>
              {segments.map((seg, segIdx) => {
                const segH = (seg.value / domainMax) * plotHeight
                const y = cursorY - segH
                cursorY = y
                const isTop = segIdx === segments.length - 1
                const fill = `var(--color-${seg.key})`
                return isTop && roundTop ? (
                  <path
                    key={seg.key}
                    d={roundedTopRect(barX, y, barW, segH, 3)}
                    fill={fill}
                  />
                ) : (
                  <rect
                    key={seg.key}
                    x={barX}
                    y={y}
                    width={barW}
                    height={segH}
                    fill={fill}
                  />
                )
              })}
            </g>
          )
        })}
      </g>

      {/* X-axis ticks */}
      <g>
        {xTicks.map((tick) => (
          <text
            key={String(data[tick.index]?.[xKey] ?? tick.index)}
            x={tick.x}
            y={marginTop + plotHeight + 16}
            textAnchor={tick.textAnchor}
            className="fill-muted-foreground text-[11px]"
          >
            {tick.label}
          </text>
        ))}
      </g>
    </>
  )
})

export function StackedBarChart<T extends StackedBarRow>({
  data,
  xKey,
  series,
  formatX,
  formatY,
  renderTooltip,
  onPick,
  yAxisWidth = 64,
  barCategoryGap = 0.28,
  ariaLabel,
  formatAriaItem,
}: {
  data: T[]
  xKey: keyof T & string
  series: string[]
  formatX: (value: string) => string
  formatY: (value: number) => string
  renderTooltip: (row: T, index: number) => React.ReactNode
  onPick?: (row: T, index: number) => void
  yAxisWidth?: number
  barCategoryGap?: number
  ariaLabel?: string
  formatAriaItem?: (row: T) => string
}) {
  const boxRef = React.useRef<HTMLDivElement>(null)
  const boxLeftRef = React.useRef<number | null>(null)
  const tooltipRef = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  })
  const [active, setActive] = React.useState<{
    index: number
    source: "pointer" | "keyboard" | "touch"
  } | null>(null)
  const pointerDownRef = React.useRef(false)
  const touchStartRef = React.useRef<{ x: number; y: number } | null>(null)
  const [tooltipW, setTooltipW] = React.useState(216)

  React.useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const update = (w: number, h: number) => {
      const rw = Math.floor(w)
      const rh = Math.floor(h)
      setSize((prev) =>
        prev.width === rw && prev.height === rh
          ? prev
          : { width: rw, height: rh }
      )
    }
    const rect = el.getBoundingClientRect()
    boxLeftRef.current = rect.left
    update(rect.width, rect.height)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) {
        update(entry.contentRect.width, entry.contentRect.height)
        boxLeftRef.current = null
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Dismiss touch tooltip when tapping outside the chart.
  React.useEffect(() => {
    if (active?.source !== "touch") return
    const onDown = (event: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node))
        setActive(null)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [active?.source])

  // Clamp active index if data shrinks.
  const activeIndex =
    active !== null && active.index >= 0 && active.index < data.length
      ? active.index
      : null

  React.useLayoutEffect(() => {
    if (activeIndex === null || !tooltipRef.current) return
    const measured = tooltipRef.current.offsetWidth
    if (measured > 0 && measured !== tooltipW) setTooltipW(measured)
  }, [activeIndex, tooltipW, data])

  const { max: domainMax, ticks } = React.useMemo(() => {
    let maxVal = 0
    for (const row of data) {
      let sum = 0
      for (const key of series) {
        const v = row[key]
        if (typeof v === "number" && v > 0) sum += v
      }
      if (sum > maxVal) maxVal = sum
    }
    return niceScale(maxVal)
  }, [data, series])

  const yLabels = React.useMemo(
    () => ticks.map((tick) => formatY(tick)),
    [ticks, formatY]
  )

  const { width, height } = size
  const marginTop = 8
  const marginRight = 4
  const marginBottom = 26
  const marginLeft = React.useMemo(
    () => computeYAxisWidth(yLabels, yAxisWidth),
    [yLabels, yAxisWidth]
  )
  const plotWidth = Math.max(0, width - marginLeft - marginRight)
  const plotHeight = Math.max(0, height - marginTop - marginBottom)

  const n = data.length
  const { slotW, barW } = computeBarGeometry(n, plotWidth, barCategoryGap)

  const xTicks = React.useMemo(
    () =>
      computeXAxisTicksLazy(
        n,
        (i) => formatX(String(data[i]?.[xKey] ?? "")),
        marginLeft,
        plotWidth,
        width
      ),
    [n, data, xKey, formatX, marginLeft, plotWidth, width]
  )

  const refreshBoxLeft = () => {
    const el = boxRef.current
    if (el) boxLeftRef.current = el.getBoundingClientRect().left
  }

  const indexFromClientX = (clientX: number): number | null => {
    const el = boxRef.current
    if (!el || slotW <= 0 || n === 0) return null
    const left = boxLeftRef.current ?? el.getBoundingClientRect().left
    boxLeftRef.current = left
    const relX = clientX - left - marginLeft
    if (relX < 0 || relX > plotWidth) return null
    const col = Math.floor(relX / slotW)
    return col >= 0 && col < n ? col : null
  }

  const handlePointerEnter = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") return
    refreshBoxLeft()
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") return
    const col = indexFromClientX(e.clientX)
    if (col === null) {
      if (active?.source === "pointer") setActive(null)
      return
    }
    if (active?.index !== col || active.source !== "pointer")
      setActive({ index: col, source: "pointer" })
  }

  const handlePointerLeave = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") return
    boxLeftRef.current = null
    if (active?.source === "pointer") setActive(null)
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    refreshBoxLeft()
    if (e.pointerType === "touch")
      touchStartRef.current = { x: e.clientX, y: e.clientY }
  }

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "touch") return
    const start = touchStartRef.current
    touchStartRef.current = null
    if (onPick) return
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8)
      return
    const col = indexFromClientX(e.clientX)
    if (col === null) return
    setActive((prev) =>
      prev?.source === "touch" && prev.index === col
        ? null
        : { index: col, source: "touch" }
    )
  }

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick) return
    const col = indexFromClientX(e.clientX)
    if (col !== null) onPick(data[col], col)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return
    const current = activeIndex ?? n - 1
    if (e.key === "ArrowRight") {
      e.preventDefault()
      setActive({ index: Math.min(n - 1, current + 1), source: "keyboard" })
    } else if (e.key === "ArrowLeft") {
      e.preventDefault()
      setActive({ index: Math.max(0, current - 1), source: "keyboard" })
    } else if (e.key === "Home") {
      e.preventDefault()
      setActive({ index: 0, source: "keyboard" })
    } else if (e.key === "End") {
      e.preventDefault()
      setActive({ index: n - 1, source: "keyboard" })
    } else if ((e.key === "Enter" || e.key === " ") && onPick) {
      if (activeIndex === null) return
      e.preventDefault()
      onPick(data[activeIndex], activeIndex)
    } else if (e.key === "Escape") {
      setActive(null)
    }
  }

  const tooltipLeft = (() => {
    if (activeIndex === null || width <= 0) return 4
    const centerX = marginLeft + (activeIndex + 0.5) * slotW
    const gap = 10
    const raw =
      centerX <= width / 2
        ? centerX + barW / 2 + gap
        : centerX - barW / 2 - gap - tooltipW
    return Math.max(4, Math.min(raw, Math.max(4, width - tooltipW - 4)))
  })()

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label={ariaLabel}
      tabIndex={n > 0 ? 0 : undefined}
      onPointerDown={() => {
        pointerDownRef.current = true
      }}
      onFocus={() => {
        const fromPointer = pointerDownRef.current
        pointerDownRef.current = false
        if (!fromPointer && activeIndex === null && n > 0)
          setActive({ index: n - 1, source: "keyboard" })
      }}
      onBlur={() => {
        pointerDownRef.current = false
        if (active?.source === "keyboard") setActive(null)
      }}
      onKeyDown={handleKeyDown}
      className="relative size-full min-w-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      {width > 0 && height > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
          onPointerEnter={handlePointerEnter}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onPointerUp={handlePointerUp}
          onClick={handleClick}
          className={cn(
            "block size-full overflow-hidden",
            onPick && "cursor-pointer"
          )}
        >
          <ChartGridAndYAxis
            ticks={ticks}
            yLabels={yLabels}
            domainMax={domainMax}
            marginTop={marginTop}
            marginLeft={marginLeft}
            marginRight={marginRight}
            plotHeight={plotHeight}
            width={width}
          />

          {/* Active column hover/focus highlight */}
          {activeIndex !== null && slotW > 0 && (
            <rect
              x={marginLeft + activeIndex * slotW + (slotW > 2 ? 1 : 0)}
              y={marginTop}
              width={slotW > 2 ? slotW - 2 : slotW}
              height={plotHeight}
              rx={slotW > 4 ? 4 : 0}
              fill="var(--wash)"
            />
          )}

          <ChartBarsAndXAxis
            data={data}
            xKey={xKey}
            series={series}
            domainMax={domainMax}
            marginTop={marginTop}
            marginLeft={marginLeft}
            plotHeight={plotHeight}
            slotW={slotW}
            barW={barW}
            xTicks={xTicks}
          />
        </svg>
      )}

      {activeIndex !== null && (
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute top-2 z-20 max-w-[calc(100%-8px)]"
          style={{ left: tooltipLeft }}
        >
          {renderTooltip(data[activeIndex], activeIndex)}
        </div>
      )}

      {formatAriaItem && (
        <div className="sr-only" aria-live="polite">
          {active?.source === "keyboard" && activeIndex !== null
            ? formatAriaItem(data[activeIndex])
            : ""}
        </div>
      )}
    </div>
  )
}

export { ChartContainer }
