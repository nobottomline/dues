import * as badgePercent from "lucide-react/icons/badge-percent"
import * as banknote from "lucide-react/icons/banknote"
import * as bike from "lucide-react/icons/bike"
import * as briefcase from "lucide-react/icons/briefcase"
import * as car from "lucide-react/icons/car"
import * as carTaxiFront from "lucide-react/icons/car-taxi-front"
import * as circleDashed from "lucide-react/icons/circle-dashed"
import * as flower from "lucide-react/icons/flower"
import * as gift from "lucide-react/icons/gift"
import * as graduationCap from "lucide-react/icons/graduation-cap"
import * as handCoins from "lucide-react/icons/hand-coins"
import * as heartPulse from "lucide-react/icons/heart-pulse"
import * as house from "lucide-react/icons/house"
import * as laptop from "lucide-react/icons/laptop"
import * as packageIcon from "lucide-react/icons/package"
import * as percent from "lucide-react/icons/percent"
import * as plane from "lucide-react/icons/plane"
import * as plus from "lucide-react/icons/plus"
import * as receiptText from "lucide-react/icons/receipt-text"
import * as sandwich from "lucide-react/icons/sandwich"
import * as scissors from "lucide-react/icons/scissors"
import * as server from "lucide-react/icons/server"
import * as shirt from "lucide-react/icons/shirt"
import * as shoppingBag from "lucide-react/icons/shopping-bag"
import * as shoppingBasket from "lucide-react/icons/shopping-basket"
import * as smartphone from "lucide-react/icons/smartphone"
import * as sparkles from "lucide-react/icons/sparkles"
import * as ticket from "lucide-react/icons/ticket"
import * as trainFront from "lucide-react/icons/train-front"
import * as trendingUp from "lucide-react/icons/trending-up"
import * as users from "lucide-react/icons/users"
import * as utensils from "lucide-react/icons/utensils"
import * as zap from "lucide-react/icons/zap"
/** A Lucide glyph as data: SVG elements on a 24×24 stroked grid. */
export type Glyph = [string, Record<string, string | number>][]

/** Each icon module also exports its data (not in the published types). */
type IconModule = { __iconData: { node: Glyph } }

/** The same glyph per category as the app's spending pages show. */
const BY_CATEGORY: Record<string, unknown> = {
  food: utensils,
  groceries: shoppingBasket,
  restaurants: utensils,
  fast_food: sandwich,
  delivery: packageIcon,
  transport: trainFront,
  public_transport: trainFront,
  taxi: carTaxiFront,
  scooters: bike,
  car,
  shopping: shoppingBag,
  marketplaces: packageIcon,
  clothes: shirt,
  electronics: laptop,
  home: house,
  utilities: zap,
  digital: sparkles,
  digital_goods: sparkles,
  hosting: server,
  connectivity: smartphone,
  health: heartPulse,
  beauty: flower,
  fun: ticket,
  travel: plane,
  education: graduationCap,
  services: scissors,
  people: users,
  cash: banknote,
  fees: percent,
  other: circleDashed,
  allowance: handCoins,
  salary: briefcase,
  cashback: badgePercent,
  interest: trendingUp,
  gifts: gift,
  other_income: plus,
}

/** A statement line's glyph; a receipt when it has no category. */
export function categoryGlyph(key: string | null): Glyph {
  const icon = (key && BY_CATEGORY[key]) || receiptText
  return (icon as IconModule).__iconData.node
}
