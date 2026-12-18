import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { ContentSkeleton, PageHeader } from "@/components/app/page"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useI18n } from "@/i18n"
import { lazyComponent } from "@/lib/lazy-component"
import { cardTotalsQuery, moneyQuery, summaryQuery } from "@/lib/queries"
import { toast } from "@/lib/toast"
import { isPage, moneySearch, type MoneySearch } from "@/router"
import { Reimbursements } from "@/features/money/reimbursements"

const Methods = lazyComponent(() =>
  import("@/features/money/methods").then((m) => m.Methods)
)

export function MoneyPage() {
  const { t } = useI18n()
  const client = useQueryClient()
  const search = useSearch({ from: "/app/money" })
  const navigate = useNavigate({ from: "/money" })
  // The tab switches at once; the address follows, and the router's search
  // only once a navigation (and its session check) completes. Every move
  // through history (a click here, back, forward, a link) brings its tab,
  // in order, so the last one wins.
  const router = useRouter()
  const [tab, setTab] = useState(search.tab ?? "reimbursements")
  useEffect(
    () =>
      router.history.subscribe(() => {
        const next = router.parseLocation(router.history.location)
        if (isPage(next.pathname, "/money"))
          setTab(moneySearch(next.search).tab ?? "reimbursements")
      }),
    [router]
  )
  const prefetchReimbursements = () => {
    void client.prefetchQuery({ ...moneyQuery, retry: false })
    void client.prefetchQuery({ ...summaryQuery, retry: false })
  }
  const prefetchMethods = () => {
    void Methods.preload().catch(() => undefined)
    void client.prefetchQuery({ ...cardTotalsQuery, retry: false })
  }
  return (
    <div>
      <PageHeader
        title={t("money.title")}
        subtitle={t("money.subtitle")}
        actions={
          <Tabs
            value={tab}
            onValueChange={(v) => {
              const next = v as NonNullable<MoneySearch["tab"]>
              if (next === "methods") prefetchMethods()
              else prefetchReimbursements()
              setTab(next)
              // The tabs stay where they are; only what is under them
              // changes.
              void navigate({ search: { tab: next }, resetScroll: false })
            }}
          >
            <TabsList>
              <TabsTrigger
                value="reimbursements"
                onPointerEnter={prefetchReimbursements}
                onFocus={prefetchReimbursements}
              >
                {t("money.tab.reimbursements")}
              </TabsTrigger>
              <TabsTrigger
                value="methods"
                onPointerEnter={prefetchMethods}
                onFocus={prefetchMethods}
              >
                {t("money.tab.methods")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {tab === "reimbursements" ? (
        <Reimbursements />
      ) : (
        <ChunkBoundary
          onError={() => {
            setTab("reimbursements")
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          }}
        >
          <Methods fallback={<ContentSkeleton />} />
        </ChunkBoundary>
      )}
    </div>
  )
}
