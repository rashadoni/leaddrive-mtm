import AsyncStorage from "@react-native-async-storage/async-storage"
import { getOfflineScope, requireOfflineScope } from "./offline-scope"
import { retryDelayMs, type RetryableSyncError } from "./sync-retry"

/**
 * «Merçendayzinq» inside a visit to a pharmacy (owner, 2026-12-28): the stock
 * of the company's own products, the stands it gave, the vinyls on the window.
 * The server sends everything for all of the agent's pharmacies at once; the
 * phone keeps it and his answers, so it works with no coverage and goes to the
 * office when there is some.
 */

const LIST_KEY = "@mtm_merch_v1"
const WORK_KEY = "@mtm_merch_work_v1"
const REPORTS_KEY = "@mtm_merch_reports_v1"
/** What was typed in a visit is of no use to the phone after this. */
const WORK_DAYS = 7
/** An answer the server keeps refusing for a reason that will not pass is dropped. */
const MAX_REFUSALS = 8

export const MERCH_PARTS = ["stock", "stands", "vinyl"] as const
export type MerchPart = (typeof MERCH_PARTS)[number]
export type MerchLevel = "off" | "ask" | "required"
export type StandState = "OK" | "BROKEN" | "MISSING"
export type VinylCondition = "GOOD" | "WORN" | "REPLACE"
export const STAND_STATES: readonly StandState[] = ["OK", "BROKEN", "MISSING"]
export const VINYL_CONDITIONS: readonly VinylCondition[] = ["GOOD", "WORN", "REPLACE"]
export const MAX_VINYLS = 1000
export const MAX_QUANTITY = 100_000

export type MerchProduct = { id: string; name: string; brand: string }
export type MerchStand = { id: string; name: string; givenOn: string }
export type MerchStore = { id: string; stands: MerchStand[]; last: Record<string, number> }
export type Merch = { enabled: boolean; levels: Record<MerchPart, MerchLevel>; products: MerchProduct[]; stores: MerchStore[] }
export const NO_MERCH: Merch = { enabled: false, levels: { stock: "off", stands: "off", vinyl: "off" }, products: [], stores: [] }

export type StandAnswer = { state: StandState | null; clientPhotoId: string | null }
export type MerchWork = {
  stock: Record<string, number>
  stands: Record<string, StandAnswer>
  vinyl: { quantity: number | null; condition: VinylCondition | null; comment: string; clientPhotoId: string | null }
  /** When each part was last handed over to be sent; null — changed since, or not yet. */
  sent: Record<MerchPart, string | null>
  touchedAt: string
}
export const newWork = (): MerchWork => ({
  stock: {}, stands: {}, vinyl: { quantity: null, condition: null, comment: "", clientPhotoId: null },
  sent: { stock: null, stands: null, vinyl: null }, touchedAt: new Date().toISOString(),
})

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null)
const level = (value: unknown): MerchLevel => (value === "ask" || value === "required" ? value : "off")

export function toMerch(value: unknown): Merch {
  const data = (value as any)?.data
  if (data?.enabled !== true) return NO_MERCH
  const list = (rows: unknown): any[] => (Array.isArray(rows) ? rows : [])
  return {
    enabled: true,
    levels: { stock: level(data.levels?.stock), stands: level(data.levels?.stands), vinyl: level(data.levels?.vinyl) },
    products: list(data.products).flatMap((row) => {
      const id = text(row?.id), name = text(row?.name), brand = text(row?.brand)
      return id && name && brand ? [{ id, name, brand }] : []
    }),
    stores: list(data.stores).flatMap((row) => {
      const id = text(row?.id)
      if (!id) return []
      const last = Object.fromEntries(Object.entries(row.last ?? {}).filter(([, count]) => Number.isInteger(count) && (count as number) >= 0)) as Record<string, number>
      return [{ id, last, stands: list(row.stands).flatMap((stand) => {
        const standId = text(stand?.id), name = text(stand?.name)
        return standId && name ? [{ id: standId, name, givenOn: text(stand.givenOn) ?? "" }] : []
      }) }]
    }),
  }
}

/** What there is to check in this pharmacy: a part switched off, or with nothing to ask about, is not shown. */
export function partsFor(merch: Merch, storeId: string | null): MerchPart[] {
  const store = merch.stores.find((row) => row.id === storeId)
  if (!merch.enabled || !store) return []
  return MERCH_PARTS.filter((part) => merch.levels[part] !== "off" && (part !== "stock" || merch.products.length > 0) && (part !== "stands" || store.stands.length > 0))
}

export const countedProducts = (merch: Merch, work: MerchWork) => merch.products.filter((product) => work.stock[product.id] !== undefined).length
export const isStandAnswered = (answer: StandAnswer | undefined) => Boolean(answer?.state && answer.clientPhotoId)
/** Vinyls without a photo cannot be judged by the office; no vinyls at all needs none. */
export const isVinylAnswered = ({ vinyl }: Pick<MerchWork, "vinyl">) =>
  vinyl.quantity === 0 || (vinyl.quantity !== null && vinyl.condition !== null && vinyl.clientPhotoId !== null)

/** Everything asked is answered and handed over to be sent. */
export function isPartDone(part: MerchPart, merch: Merch, storeId: string | null, work: MerchWork): boolean {
  if (!work.sent[part]) return false
  if (part === "stock") return countedProducts(merch, work) === merch.products.length
  if (part === "stands") return (merch.stores.find((row) => row.id === storeId)?.stands ?? []).every((stand) => isStandAnswered(work.stands[stand.id]))
  return isVinylAnswered(work)
}

/* ---- answers on their way to the office ---- */

export type MerchReport = { visitId: string; madeAt: string } & (
  | { part: "stock"; items: { productId: string; quantity: number }[] }
  | { part: "stands"; items: { standId: string; state: StandState; clientPhotoId: string | null }[] }
  | { part: "vinyl"; quantity: number; condition: VinylCondition | null; comment: string | null; clientPhotoId: string | null }
)

/** The part as it stands now; null — there is nothing yet the office could read. */
export function reportOf(part: MerchPart, visitId: string, work: MerchWork, madeAt: string): MerchReport | null {
  if (part === "stock") {
    const items = Object.entries(work.stock).map(([productId, quantity]) => ({ productId, quantity }))
    return items.length || work.sent.stock ? { part, visitId, madeAt, items } : null
  }
  if (part === "stands") {
    const items = Object.entries(work.stands).flatMap(([standId, answer]) => (answer.state ? [{ standId, state: answer.state, clientPhotoId: answer.clientPhotoId }] : []))
    return items.length ? { part, visitId, madeAt, items } : null
  }
  const { quantity, condition, comment, clientPhotoId } = work.vinyl
  return isVinylAnswered(work) ? { part, visitId, madeAt, quantity: quantity!, condition: quantity ? condition : null, comment: comment.trim() || null, clientPhotoId } : null
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
type Scoped<T> = { scopeKey: string; value: T }

/** What the phone kept for whoever is signed in; another agent's pharmacies are never shown. */
export async function readKeptMerch(): Promise<Merch> {
  const kept = await readJson<Scoped<unknown> | null>(LIST_KEY, null)
  return kept && kept.scopeKey === getOfflineScope() ? toMerch({ data: kept.value }) : NO_MERCH
}
export async function keepMerch(merch: Merch): Promise<void> {
  await AsyncStorage.setItem(LIST_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: merch }))
}
export async function readKeptMerchWork(now = Date.now()): Promise<Record<string, MerchWork>> {
  const kept = await readJson<Scoped<Record<string, MerchWork>> | null>(WORK_KEY, null)
  if (!kept || kept.scopeKey !== getOfflineScope() || !kept.value) return {}
  return Object.fromEntries(Object.entries(kept.value).filter(([, work]) => now - Date.parse(work?.touchedAt ?? "") < WORK_DAYS * 86_400_000))
}
export async function keepMerchWork(work: Record<string, MerchWork>): Promise<void> {
  await AsyncStorage.setItem(WORK_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: work }))
}

type Queued = { report: MerchReport; scopeKey: string; attempts: number; refusals: number; nextAttemptAt: number }
let reportsQueue: Promise<unknown> = Promise.resolve()
function changeReports(change: (rows: Queued[]) => Queued[]): Promise<void> {
  const done = reportsQueue.then(async () => {
    await AsyncStorage.setItem(REPORTS_KEY, JSON.stringify(change(await readJson<Queued[]>(REPORTS_KEY, []))))
  })
  reportsQueue = done.catch(() => {})
  return done
}
const samePart = (a: Queued, b: Queued) => a.scopeKey === b.scopeKey && a.report.visitId === b.report.visitId && a.report.part === b.report.part

/** A newer answer about the same part of the same visit replaces the one still waiting. */
export async function enqueueMerchReport(report: MerchReport): Promise<void> {
  const row: Queued = { report, scopeKey: requireOfflineScope(), attempts: 0, refusals: 0, nextAttemptAt: 0 }
  await changeReports((rows) => [...rows.filter((other) => !samePart(other, row)), row])
}
export async function pendingMerchReports(): Promise<MerchReport[]> {
  const scope = getOfflineScope()
  await reportsQueue
  return (await readJson<Queued[]>(REPORTS_KEY, [])).filter((row) => row.scopeKey === scope).map((row) => row.report)
}

/** 404 — the server has not got the visit yet, it travels in another queue; the rest will not pass by waiting. */
const REFUSED = new Set([400, 403, 409, 410, 422])

export async function flushMerchReports(send: (report: MerchReport) => Promise<unknown>, now = Date.now()): Promise<{ sent: number; waiting: number }> {
  const scope = getOfflineScope()
  await reportsQueue
  const rows = (await readJson<Queued[]>(REPORTS_KEY, [])).filter((row) => scope && row.scopeKey === scope && row.nextAttemptAt <= now)
  let sent = 0
  for (const row of rows) {
    // An answer given while this one was travelling has its own madeAt and stays.
    const isRow = (other: Queued) => samePart(other, row) && other.report.madeAt === row.report.madeAt
    try {
      await send(row.report)
      await changeReports((all) => all.filter((other) => !isRow(other)))
      sent += 1
    } catch (error) {
      const { status, message } = error as RetryableSyncError
      if (message === "SESSION_EXPIRED") break
      const refusals = row.refusals + (status && REFUSED.has(status) ? 1 : 0)
      await changeReports((all) => all.flatMap((other) => {
        if (!isRow(other)) return [other]
        if (refusals >= MAX_REFUSALS) return []
        const attempts = other.attempts + 1
        return [{ ...other, attempts, refusals, nextAttemptAt: now + retryDelayMs({ attempts }) }]
      }))
    }
  }
  return { sent, waiting: rows.length - sent }
}
