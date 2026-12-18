import { useEffect, useState, type ComponentType, type ReactNode } from "react"
import { PageCodeError } from "./pwa"

/**
 * A component whose code is fetched when it is first needed. Unlike
 * React.lazy, one whose code is already here (fetched ahead with
 * `preload`, as a route loader does) draws at once, without a frame of
 * its placeholder: pages open whole. Until the code arrives the
 * placeholder holds its place; a failed load goes to the error boundary
 * wrapped in PageCodeError so retrying reloads past cached failed modules.
 */
export function lazyComponent<P extends object>(
  load: () => Promise<ComponentType<P>>
) {
  let ready: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  const preload = () =>
    (pending ??= load().then(
      (component) => (ready = component),
      (error: unknown) => {
        // Asked again next time: the network may be back.
        pending = null
        throw error instanceof PageCodeError
          ? error
          : new PageCodeError(
              `This section could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
              { cause: error }
            )
      }
    ))

  function Lazy({ fallback = null, ...props }: P & { fallback?: ReactNode }) {
    const [state, setState] = useState<{
      component: ComponentType<P> | null
      error?: unknown
    }>(() => ({ component: ready }))
    const Component = state.component ?? ready
    useEffect(() => {
      if (Component) return
      let alive = true
      preload().then(
        (component) => alive && setState({ component }),
        (error: unknown) => alive && setState({ component: null, error })
      )
      return () => {
        alive = false
      }
    }, [Component])
    if (state.error) throw state.error
    return Component ? <Component {...(props as P)} /> : fallback
  }
  return Object.assign(Lazy, { preload })
}
