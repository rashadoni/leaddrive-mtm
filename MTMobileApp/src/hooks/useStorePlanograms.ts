import { useEffect, useMemo } from "react"
import { getOfflineScope } from "../services/offline-scope"
import { workFor, workKey } from "../services/visit-planograms"
import { usePlanogramStore } from "../store/planograms"

/**
 * The shelves of the store this visit is in, and how many of them are done.
 * Empty — no planogram for this store: the visit shows no button at all.
 */
export function useStorePlanograms(visit: { id: string; customer?: { id?: string } | null } | null) {
  const { scope, planograms, work, refresh } = usePlanogramStore()
  const visitId = visit?.id ?? null
  const customerId = visit?.customer?.id ?? null
  // Asked before the first visit of the day too: the shop itself may have no coverage.
  useEffect(() => { refresh().catch(() => {}) }, [refresh, visitId])
  return useMemo(() => {
    const here = customerId && scope === getOfflineScope() ? planograms.filter((planogram) => planogram.stores.includes(customerId)) : []
    const done = visitId ? here.filter((planogram) => workFor(planogram, work[workKey(visitId, planogram.id)]).sentAt).length : 0
    return { planograms: here, total: here.length, done }
  }, [customerId, planograms, scope, visitId, work])
}
