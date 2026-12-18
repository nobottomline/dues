import {
  ArrowLeftRightIcon,
  BadgePercentIcon,
  BanknoteIcon,
  BikeIcon,
  BriefcaseIcon,
  CarIcon,
  CarTaxiFrontIcon,
  CircleDashedIcon,
  FlowerIcon,
  GiftIcon,
  GraduationCapIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HeartPulseIcon,
  HouseIcon,
  LaptopIcon,
  LayersIcon,
  type LucideIcon,
  PackageIcon,
  PercentIcon,
  PlaneIcon,
  PlusIcon,
  SandwichIcon,
  ScissorsIcon,
  ServerIcon,
  ShirtIcon,
  ShoppingBagIcon,
  ShoppingBasketIcon,
  SmartphoneIcon,
  SparklesIcon,
  TicketIcon,
  TrainFrontIcon,
  TrendingUpIcon,
  Undo2Icon,
  UsersIcon,
  UtensilsIcon,
  ZapIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { minorDigits } from "@shared/money"
import type { Category, Entry, SplitPurpose } from "@shared/spending"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"

export const CATEGORY_ICON: Record<string, LucideIcon> = {
  food: UtensilsIcon,
  groceries: ShoppingBasketIcon,
  restaurants: UtensilsIcon,
  fast_food: SandwichIcon,
  delivery: PackageIcon,
  transport: TrainFrontIcon,
  public_transport: TrainFrontIcon,
  taxi: CarTaxiFrontIcon,
  scooters: BikeIcon,
  car: CarIcon,
  shopping: ShoppingBagIcon,
  marketplaces: PackageIcon,
  clothes: ShirtIcon,
  electronics: LaptopIcon,
  home: HouseIcon,
  utilities: ZapIcon,
  digital: SparklesIcon,
  digital_goods: SparklesIcon,
  hosting: ServerIcon,
  connectivity: SmartphoneIcon,
  health: HeartPulseIcon,
  beauty: FlowerIcon,
  fun: TicketIcon,
  travel: PlaneIcon,
  education: GraduationCapIcon,
  services: ScissorsIcon,
  people: UsersIcon,
  cash: BanknoteIcon,
  fees: PercentIcon,
  other: CircleDashedIcon,
  allowance: HandCoinsIcon,
  salary: BriefcaseIcon,
  cashback: BadgePercentIcon,
  interest: TrendingUpIcon,
  gifts: GiftIcon,
  other_income: PlusIcon,
}

export const PURPOSE_ICON: Partial<Record<SplitPurpose, LucideIcon>> = {
  transfer: ArrowLeftRightIcon,
  subscription: LayersIcon,
  refund: Undo2Icon,
  receivable: HandshakeIcon,
  reimbursement: HandCoinsIcon,
  fee: PercentIcon,
}

/** Choices offered when the owner says what a line is. */
export const PURPOSE_CHOICES: SplitPurpose[] = [
  "spend",
  "subscription",
  "transfer",
  "income",
  "refund",
  "receivable",
  "reimbursement",
]

export type Filter =
  "all" | "spend" | "subscription" | "transfer" | "income" | "unsorted"

export function useCategoryLabel() {
  const { t } = useI18n()
  return (c: Pick<Category, "key" | "name"> | undefined) =>
    !c
      ? t("spending.uncategorized")
      : (c.name ?? (c.key ? t(`category.${c.key}` as MessageKey) : "?"))
}

export const mainSplit = (e: Entry) => e.splits[0]

/** The server counts matching lines up to this many. */
export const OPERATIONS_COUNT_CAP = 10_000

export function isUnsorted(e: Entry) {
  const s = mainSplit(e)
  return (
    e.state === "posted" &&
    !!s &&
    (s.purpose === "spend" || s.purpose === "income") &&
    !s.categoryId &&
    !s.paymentId
  )
}

/** The value, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

export function CategoryGlyph({ icon: Glyph }: { icon: LucideIcon }) {
  return <Glyph className="size-4 text-muted-foreground" />
}

export function SpendSplit({
  everyday,
  subscriptions,
}: {
  everyday: number
  subscriptions: number
}) {
  const { t } = useI18n()
  const total = Math.max(everyday, 0) + Math.max(subscriptions, 0)
  if (total <= 0) return null
  const share = Math.max(everyday, 0) / total
  return (
    <div className="mt-3 w-64 max-w-full">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-wash-strong">
        <span
          className="h-full bg-chart-1"
          style={{ width: `${share * 100}%` }}
        />
        <span
          className="h-full bg-chart-2"
          style={{ width: `${(1 - share) * 100}%` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[11.5px] text-muted-foreground">
        <span>
          {t("spending.everyday")} {Math.round(share * 100)}%
        </span>
        <span>
          {t("spending.subscriptions")} {Math.round((1 - share) * 100)}%
        </span>
      </div>
    </div>
  )
}

export function addDaysIso(day: string, n: number): string {
  if (!day) return ""
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Rounds to whole units of the currency (kopecks, cents; none for yen). */
export function wholeMinor(minor: number, currency: string): number {
  const unit = 10 ** minorDigits(currency)
  return Math.round(minor / unit) * unit
}
