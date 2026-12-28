import { create } from "zustand"
import { api } from "../services/api"
import { getOfflineScope } from "../services/offline-scope"
import { NO_MERCH, keepMerch, keepMerchWork, newWork, readKeptMerch, readKeptMerchWork, toMerch, type Merch, type MerchPart, type MerchWork } from "../services/visit-merch"

const FRESH_MS = 10 * 60_000

interface MerchState {
  /** Whose list this is; a second agent on the same phone starts from his own. */
  scope: string | null
  merch: Merch
  work: Record<string, MerchWork>
  askedAt: number
  refresh: (force?: boolean) => Promise<void>
  /** `part` — what he changed: it has to be sent again. */
  change: (visitId: string, part: MerchPart, next: (work: MerchWork) => Partial<MerchWork>) => void
  markSent: (visitId: string, part: MerchPart, at: string) => void
}

let running: Promise<void> | null = null

export const useMerchStore = create<MerchState>((set, get) => {
  const save = (visitId: string, next: (work: MerchWork) => MerchWork) => {
    const work = { ...get().work, [visitId]: { ...next(get().work[visitId] ?? newWork()), touchedAt: new Date().toISOString() } }
    set({ work })
    keepMerchWork(work).catch(() => {})
  }
  return {
    scope: null,
    merch: NO_MERCH,
    work: {},
    askedAt: 0,

    refresh: (force = false) => {
      if (running) return running
      running = (async () => {
        const scope = getOfflineScope()
        if (!scope) return
        if (get().scope !== scope) {
          const [merch, work] = await Promise.all([readKeptMerch(), readKeptMerchWork()])
          if (getOfflineScope() !== scope) return
          set({ scope, merch, work, askedAt: 0 })
        }
        if (!force && Date.now() - get().askedAt < FRESH_MS) return
        const merch = toMerch(await api.getMerch())
        if (getOfflineScope() !== scope) return
        set({ merch, askedAt: Date.now() })
        await keepMerch(merch)
      })()
        // No coverage, or a server without the section: what is on the phone stays.
        .catch(() => {})
        .finally(() => { running = null })
      return running
    },

    change: (visitId, part, next) => save(visitId, (work) => ({ ...work, ...next(work), sent: { ...work.sent, [part]: null } })),
    markSent: (visitId, part, at) => save(visitId, (work) => ({ ...work, sent: { ...work.sent, [part]: at } })),
  }
})
