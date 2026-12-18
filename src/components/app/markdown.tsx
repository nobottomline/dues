import { Fragment, type ReactNode } from "react"
import {
  parseMarkdown,
  type Block,
  type Inline,
  type ListItem,
} from "@/lib/markdown"
import { cn } from "@/lib/utils"

/**
 * Release notes on screen. Built from the tree `parseMarkdown` makes, with
 * React elements only: no HTML string is ever set.
 */

/**
 * One piece a long text folds by: a block, or a single item of a top-level
 * list, so "Show all" can cut a long list after any item.
 */
export type NoteUnit =
  | { kind: "block"; block: Block }
  | {
      kind: "item"
      /** Which list it belongs to, so neighbours render as one. */
      list: number
      ordered: boolean
      number: number
      item: ListItem
    }

export function noteUnits(source: string): NoteUnit[] {
  const units: NoteUnit[] = []
  parseMarkdown(source).forEach((block, index) => {
    if (block.type !== "list") units.push({ kind: "block", block })
    else
      block.items.forEach((item, i) =>
        units.push({
          kind: "item",
          list: index,
          ordered: block.ordered,
          number: block.start + i,
          item,
        })
      )
  })
  return units
}

/** Units in order, with a list's items back in one list. */
export function Notes({
  units,
  className,
}: {
  units: NoteUnit[]
  className?: string
}) {
  const out: ReactNode[] = []
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]
    if (unit.kind === "block") {
      out.push(<BlockView key={i} block={unit.block} />)
      continue
    }
    const items: ListItem[] = [unit.item]
    while (
      units[i + 1]?.kind === "item" &&
      (units[i + 1] as { list: number }).list === unit.list
    )
      items.push((units[++i] as { item: ListItem }).item)
    out.push(
      <BlockView
        key={i}
        block={{
          type: "list",
          ordered: unit.ordered,
          start: unit.number,
          items,
        }}
      />
    )
  }
  return (
    <div
      className={cn(
        "flex flex-col gap-2 text-[13px] leading-relaxed [overflow-wrap:anywhere] text-text-2",
        className
      )}
    >
      {out}
    </div>
  )
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "heading":
      return (
        <p
          role="heading"
          aria-level={Math.min(6, block.level + 3)}
          className={cn(
            "font-semibold text-foreground",
            block.level <= 2 ? "mt-1 text-[13.5px]" : "text-[13px]"
          )}
        >
          <InlineView nodes={block.children} />
        </p>
      )
    case "paragraph":
      return (
        <p>
          <InlineView nodes={block.children} />
        </p>
      )
    case "quote":
      return (
        <blockquote className="border-l-2 border-foreground/12 pl-3 text-muted-foreground">
          <InlineView nodes={block.children} />
        </blockquote>
      )
    case "code":
      return (
        <pre className="overflow-x-auto rounded-lg bg-wash px-3 py-2 font-mono text-[12px] leading-relaxed">
          {block.text}
        </pre>
      )
    case "rule":
      return <hr className="my-1 border-foreground/8" />
    case "list":
      return <ListView block={block} />
  }
}

function ListView({
  block,
}: {
  block: { ordered: boolean; start: number; items: ListItem[] }
}) {
  const Tag = block.ordered ? "ol" : "ul"
  return (
    <Tag
      start={block.ordered && block.start !== 1 ? block.start : undefined}
      className={cn(
        "flex flex-col gap-1 pl-5",
        block.ordered
          ? "list-decimal marker:text-muted-foreground"
          : "list-disc marker:text-foreground/30"
      )}
    >
      {block.items.map((item, i) => (
        <li key={i} className="pl-0.5">
          <InlineView nodes={item.children} />
          {item.items.length > 0 && (
            <div className="mt-1">
              <ListView
                block={{ ordered: false, start: 1, items: item.items }}
              />
            </div>
          )}
        </li>
      ))}
    </Tag>
  )
}

function InlineView({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, i) => {
        switch (node.type) {
          case "text":
            return <Fragment key={i}>{node.text}</Fragment>
          case "code":
            return (
              <code
                key={i}
                className="rounded-[5px] bg-wash px-1 py-px font-mono text-[0.92em] text-foreground"
              >
                {node.text}
              </code>
            )
          case "strong":
            return (
              <strong key={i} className="font-semibold text-foreground">
                <InlineView nodes={node.children} />
              </strong>
            )
          case "em":
            return (
              <em key={i}>
                <InlineView nodes={node.children} />
              </em>
            )
          case "link":
            return (
              <a
                key={i}
                href={node.href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline decoration-foreground/25 underline-offset-2 transition-colors hover:decoration-foreground"
              >
                <InlineView nodes={node.children} />
              </a>
            )
        }
      })}
    </>
  )
}
