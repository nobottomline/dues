import { useEffect, useRef, useState } from "react"

/** True for a drag that carries files from outside the page. */
function carriesFiles(e: DragEvent): boolean {
  return e.dataTransfer?.types.includes("Files") ?? false
}

/**
 * Takes files dragged in from the system anywhere over the window.
 *
 * While it is on, a file dropped anywhere on the page lands here and the
 * browser never navigates away to open it. `accepts` is asked as the drag
 * moves: when it says no, the cursor shows the drop is refused and the drop
 * does nothing. Drags of text, links or elements inside the page are left
 * alone.
 *
 * Returns true while files that would be accepted are held over the window.
 */
export function useWindowFileDrop({
  enabled,
  accepts = () => true,
  onDrop,
}: {
  enabled: boolean
  accepts?: () => boolean
  onDrop: (files: File[]) => void
}): boolean {
  const [over, setOver] = useState(false)
  // Read by the listeners, so they are attached once per `enabled`.
  const latest = useRef({ accepts, onDrop })
  useEffect(() => {
    latest.current = { accepts, onDrop }
  })

  useEffect(() => {
    if (!enabled) return
    // Enter and leave fire for every element crossed; the drag has left the
    // window when they balance out.
    let depth = 0
    // A drag that ends outside the page (Escape, a drop on another window)
    // may never send the final leave. A held drag keeps sending dragover, so
    // silence means it is gone.
    let watchdog: ReturnType<typeof setTimeout> | undefined
    const reset = () => {
      depth = 0
      clearTimeout(watchdog)
      setOver(false)
    }
    const hold = (e: DragEvent) => {
      e.preventDefault()
      const ok = latest.current.accepts()
      e.dataTransfer!.dropEffect = ok ? "copy" : "none"
      setOver(ok)
      clearTimeout(watchdog)
      watchdog = setTimeout(reset, 1000)
    }

    const enter = (e: DragEvent) => {
      if (!carriesFiles(e)) return
      depth += 1
      hold(e)
    }
    const move = (e: DragEvent) => {
      if (carriesFiles(e)) hold(e)
    }
    const leave = (e: DragEvent) => {
      if (!carriesFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) reset()
    }
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return
      e.preventDefault()
      reset()
      if (!latest.current.accepts()) return
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length > 0) latest.current.onDrop(files)
    }

    window.addEventListener("dragenter", enter)
    window.addEventListener("dragover", move)
    window.addEventListener("dragleave", leave)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("dragenter", enter)
      window.removeEventListener("dragover", move)
      window.removeEventListener("dragleave", leave)
      window.removeEventListener("drop", drop)
      reset()
    }
  }, [enabled])

  return enabled && over
}
