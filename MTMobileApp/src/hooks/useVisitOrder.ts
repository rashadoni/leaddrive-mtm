import { useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { orderMoney, orderTotal } from "../services/agent-orders"
import { ordersOfMine, useOrdersStore } from "../store/orders"

type VisitHere = { id: string; customer?: { id?: string; name?: string } | null } | null

/**
 * The «Sifariş» button of a visit: what this visit has ordered so far. Null —
 * the agent's card has no «Sifariş»: the visit shows no button at all.
 */
export function useVisitOrder(visit: VisitHere, customerName?: string) {
  const { t, i18n } = useTranslation()
  const mine = useOrdersStore(ordersOfMine)
  const { page, waiting, seen, refresh } = useOrdersStore()
  const visitId = visit?.id ?? null
  const customerId = visit?.customer?.id ?? null
  const name = customerName || visit?.customer?.name
  // Asked before the first visit of the day too: the shop itself may have no coverage.
  useEffect(() => { refresh().catch(() => {}) }, [refresh, visitId])
  return useMemo(() => {
    if (!mine || !page.enabled || !visitId || !customerId) return null
    const kept = waiting.filter((order) => order.visitId === visitId)
    const sent = page.orders.filter((order) => order.visitId === visitId && order.status !== "rejected")
    const total = kept.reduce((sum, order) => sum + Number(orderTotal(order.lines)), sent.reduce((sum, order) => sum + Number(order.total), 0))
    const state = kept.some((order) => order.problem) ? "orders.notTaken" : kept.length ? "orders.onPhone" : "orders.inOffice"
    return {
      detail: kept.length || sent.length ? t(state, { total: orderMoney(total.toFixed(2), sent[0]?.currency ?? seen.currency, i18n.language) }) : t("orders.none"),
      done: sent.length > 0 && !kept.length,
      params: { visitId, customerId, customerName: name },
    }
  }, [customerId, i18n.language, mine, name, page, seen.currency, t, visitId, waiting])
}
