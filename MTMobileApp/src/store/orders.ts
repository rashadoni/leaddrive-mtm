import { create } from "zustand"
import {
  keepDrafts,
  keepPage,
  keepSeen,
  NO_ORDERS,
  onWaitingOrdersChanged,
  readDrafts,
  readKeptPage,
  readSeen,
  toOrdersPage,
  waitingOrders,
  withSeen,
  type OrderDraft,
  type OrdersPage,
  type SeenRows,
  type WaitingOrder,
} from "../services/agent-orders"
import { api } from "../services/api"
import { getOfflineScope } from "../services/offline-scope"

/** The office's answer comes with a notification; the list itself is asked again no oftener than this. */
const FRESH_MS = 2 * 60_000

interface OrdersState {
  /** Whose orders these are; a second agent on the same phone starts from his own. */
  scope: string | null
  page: OrdersPage
  waiting: WaitingOrder[]
  seen: SeenRows
  drafts: Record<string, OrderDraft>
  askedAt: number
  refresh: (force?: boolean) => Promise<void>
  readWaiting: () => Promise<void>
  remember: (fresh: Partial<SeenRows>) => void
  setDraft: (key: string, draft: OrderDraft | null) => void
}

let running: Promise<void> | null = null

export const useOrdersStore = create<OrdersState>((set, get) => ({
  scope: null,
  page: NO_ORDERS,
  waiting: [],
  seen: { clients: [], products: [], currency: null },
  drafts: {},
  askedAt: 0,

  refresh: (force = false) => {
    if (running) return force ? running.then(() => get().refresh(true)) : running
    running = (async () => {
      const scope = getOfflineScope()
      if (!scope) return
      if (get().scope !== scope) {
        const [page, waiting, seen, drafts] = await Promise.all([readKeptPage(), waitingOrders(), readSeen(), readDrafts()])
        if (getOfflineScope() !== scope) return
        set({ scope, page, waiting, seen, drafts, askedAt: 0 })
      }
      if (!force && Date.now() - get().askedAt < FRESH_MS) return
      const page = toOrdersPage(await api.getAgentOrders())
      if (getOfflineScope() !== scope) return
      set({ page, askedAt: Date.now() })
      await keepPage(page)
      if (!page.enabled) return
      // While there is coverage: the first clients of the list, for the shop where there is none.
      if (!get().seen.clients.length) await api.findOrderClients("").then((clients) => get().remember({ clients }))
      if (page.products.length) get().remember({ products: page.products })
    })()
      // No coverage, or a server without orders: what is on the phone stays.
      .catch(() => {})
      .finally(() => { running = null })
    return running
  },

  readWaiting: async () => {
    const scope = getOfflineScope()
    const waiting = await waitingOrders()
    if (getOfflineScope() !== scope || get().scope !== scope) return
    const left = waiting.length < get().waiting.length
    set({ waiting })
    // One has gone: the office's list has it now.
    if (left) get().refresh(true).catch(() => {})
  },

  remember: (fresh) => {
    if (get().scope !== getOfflineScope()) return
    const seen = { clients: withSeen(get().seen.clients, fresh.clients ?? []), products: withSeen(get().seen.products, fresh.products ?? []),
      currency: fresh.currency ?? get().seen.currency }
    set({ seen })
    keepSeen(seen).catch(() => {})
  },

  setDraft: (key, draft) => {
    const { [key]: _old, ...rest } = get().drafts
    const drafts = draft ? { ...rest, [key]: draft } : rest
    set({ drafts })
    keepDrafts(drafts).catch(() => {})
  },
}))

onWaitingOrdersChanged(() => { useOrdersStore.getState().readWaiting().catch(() => {}) })

/** Nobody's orders show until the phone has read whose they are. */
export const ordersOfMine = (state: OrdersState): boolean => state.scope !== null && state.scope === getOfflineScope()
