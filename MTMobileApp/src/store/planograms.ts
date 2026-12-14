import { create } from "zustand"
import { api } from "../services/api"
import { getOfflineScope } from "../services/offline-scope"
import {
  dropOldPictures,
  keepPlanograms,
  keepWork,
  planogramPicture,
  readKeptPlanograms,
  readKeptWork,
  toStorePlanograms,
  workKey,
  type PlanogramWork,
  type StorePlanogram,
} from "../services/visit-planograms"

/** The list changes when the office publishes: asking more often tells nothing new. */
const FRESH_MS = 10 * 60_000

interface PlanogramsState {
  /** Whose list this is; a second agent on the same phone starts from his own. */
  scope: string | null
  planograms: StorePlanogram[]
  work: Record<string, PlanogramWork>
  askedAt: number
  refresh: (force?: boolean) => Promise<void>
  saveWork: (visitId: string, planogramId: string, work: PlanogramWork) => void
}

let running: Promise<void> | null = null

export const usePlanogramStore = create<PlanogramsState>((set, get) => ({
  scope: null,
  planograms: [],
  work: {},
  askedAt: 0,

  refresh: (force = false) => {
    if (running) return running
    running = (async () => {
      const scope = getOfflineScope()
      if (!scope) return
      if (get().scope !== scope) {
        const [planograms, work] = await Promise.all([readKeptPlanograms(), readKeptWork()])
        if (getOfflineScope() !== scope) return
        set({ scope, planograms, work, askedAt: 0 })
      }
      if (!force && Date.now() - get().askedAt < FRESH_MS) return
      const planograms = toStorePlanograms(await api.getStorePlanograms())
      if (getOfflineScope() !== scope) return
      set({ planograms, askedAt: Date.now() })
      await keepPlanograms(planograms)
      await dropOldPictures(planograms)
      // While there is coverage: in the shop there may be none.
      for (const planogram of planograms) await planogramPicture(planogram, (url) => api.authorizedDocumentSource(url))
    })()
      // No coverage, or a server without planograms: what is on the phone stays.
      .catch(() => {})
      .finally(() => { running = null })
    return running
  },

  saveWork: (visitId, planogramId, work) => {
    const next = { ...get().work, [workKey(visitId, planogramId)]: { ...work, touchedAt: new Date().toISOString() } }
    set({ work: next })
    keepWork(next).catch(() => {})
  },
}))
