import { Component, type ReactNode } from "react"
import { PageCodeError } from "@/lib/pwa"

type FallbackProps = { error: unknown; retry: () => void }

type Props = {
  children: ReactNode
  fallback?: ReactNode | ((props: FallbackProps) => ReactNode)
  onError?: (error: unknown) => void
  resetKey?: unknown
}

type State = { error: unknown; hasError: boolean }

/**
 * Isolates a lazy widget or dialog so a failed chunk load recovers locally
 * instead of crashing the surrounding page or shell.
 */
export class ChunkBoundary extends Component<Props, State> {
  state: State = { error: null, hasError: false }

  static getDerivedStateFromError(error: unknown): State {
    return { error, hasError: true }
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error)
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey)
      this.setState({ error: null, hasError: false })
  }

  retry = () => {
    if (this.state.error instanceof PageCodeError) {
      window.location.reload()
      return
    }
    this.setState({ error: null, hasError: false })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    const { fallback } = this.props
    if (typeof fallback === "function")
      return fallback({ error: this.state.error, retry: this.retry })
    return fallback ?? null
  }
}
