import {
  CreditCardIcon,
  LandmarkIcon,
  UserRoundIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react"
import type { MethodKind, Party, PaymentMethod } from "@shared/domain"
import { cn } from "@/lib/utils"

export const METHOD_ICON: Record<MethodKind, LucideIcon> = {
  card: CreditCardIcon,
  bank: LandmarkIcon,
  cash: WalletIcon,
  wallet: WalletIcon,
  crypto: WalletIcon,
  other: WalletIcon,
}

export function methodLabel(m: Pick<PaymentMethod, "label" | "last4">): string {
  return m.last4 ? `${m.label} ·· ${m.last4}` : m.label
}

export function MethodChip({
  method,
  className,
}: {
  method: PaymentMethod
  className?: string
}) {
  const Icon = METHOD_ICON[method.kind]
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1 text-[12px] text-muted-foreground",
        className
      )}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={1.8} />
      <span className="truncate">{methodLabel(method)}</span>
    </span>
  )
}

export function PartyChip({
  party,
  className,
}: {
  party: Party
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1 rounded-full bg-brand/12 px-2 py-px text-[11px] font-medium text-brand",
        className
      )}
    >
      <UserRoundIcon className="size-3 shrink-0" strokeWidth={2} />
      <span className="truncate">{party.name}</span>
    </span>
  )
}
