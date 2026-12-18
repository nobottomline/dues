import { lazyComponent } from "@/lib/lazy-component"

/**
 * The update progress and "what's new" dialogs: their code loads only for
 * an admin who starts or watches an update (src/lib/update-watch.ts).
 */
export const UpdateCenter = lazyComponent(() =>
  import("./update-center").then((m) => m.UpdateCenter)
)
