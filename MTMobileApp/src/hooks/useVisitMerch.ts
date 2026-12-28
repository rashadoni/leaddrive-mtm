import { useEffect, useMemo } from "react"
import { getOfflineScope } from "../services/offline-scope"
import { isPartDone, newWork, partsFor } from "../services/visit-merch"
import { useMerchStore } from "../store/merch"

/**
 * «Merçendayzinq» of the pharmacy this visit is in: what there is to check, how
 * much is done, and what the company does not let a visit end without. No parts
 * — the visit shows no button at all.
 */
export function useVisitMerch(visit: { id: string; customer?: { id?: string } | null } | null) {
  const { scope, merch, work, refresh } = useMerchStore()
  const visitId = visit?.id ?? null
  const customerId = visit?.customer?.id ?? null
  // Asked before the first visit of the day too: the pharmacy itself may have no coverage.
  useEffect(() => { refresh().catch(() => {}) }, [refresh, visitId])
  return useMemo(() => {
    const parts = scope === getOfflineScope() ? partsFor(merch, customerId) : []
    const own = (visitId && work[visitId]) || newWork()
    const open = parts.filter((part) => !isPartDone(part, merch, customerId, own))
    return { parts, total: parts.length, done: parts.length - open.length, required: open.filter((part) => merch.levels[part] === "required") }
  }, [customerId, merch, scope, visitId, work])
}
