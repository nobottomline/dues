import { Link } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Logo } from "@/components/app/logo"

export function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 text-center">
      <Logo className="size-10 opacity-80" />
      <p className="font-display text-5xl tracking-[-0.02em]">404</p>
      <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
        ←
      </Button>
    </div>
  )
}
