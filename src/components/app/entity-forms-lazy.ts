import {
  createElement,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react"
import { lazyComponent } from "@/lib/lazy-component"
import type { AccountDialog, PlanDialog, ServiceDialog } from "./entity-forms"

const loadEntityForms = () => import("./entity-forms")

/**
 * Wraps a lazy dialog so rendering it closed (`open={false}`) does not fetch
 * the `./entity-forms` chunk until the dialog is first opened or `preload()`
 * is called. Once opened, it stays mounted across closes so `<ResponsiveDialog>`
 * preserves its exit animation.
 */
function lazyDialog<P extends { open: boolean }>(
  load: () => Promise<ComponentType<P>>
) {
  const Lazy = lazyComponent(load)
  function Gated(props: P & { fallback?: ReactNode }) {
    const [everOpened, setEverOpened] = useState(props.open)
    if (props.open && !everOpened) setEverOpened(true)
    if (!everOpened) return null
    return createElement(Lazy, props)
  }
  return Object.assign(Gated, { preload: Lazy.preload })
}

export const LazyServiceDialog = lazyDialog<
  ComponentProps<typeof ServiceDialog>
>(() => loadEntityForms().then((m) => m.ServiceDialog))

export const LazyAccountDialog = lazyDialog<
  ComponentProps<typeof AccountDialog>
>(() => loadEntityForms().then((m) => m.AccountDialog))

export const LazyPlanDialog = lazyDialog<ComponentProps<typeof PlanDialog>>(
  () => loadEntityForms().then((m) => m.PlanDialog)
)
