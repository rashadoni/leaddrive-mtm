import AsyncStorage from "@react-native-async-storage/async-storage"
import { getOfflineScope, requireOfflineScope } from "./offline-scope"
import { retryDelayMs, type RetryableSyncError } from "./sync-retry"

/**
 * «Sifariş» (owner, 2026-12-14): the agent writes a client's order on the
 * phone. Clients, products, prices and stock come from the server (the
 * company's 1C); the order goes to the office, a manager confirms it.
 *
 * The phone keeps the page the server sent and every client and product it has
 * shown, so an order can be written in a shop with no coverage; the order waits
 * here and goes by itself. It is money: an order the server refused stays on
 * the screen with the reason until the agent sends it again or deletes it.
 */

const PAGE_KEY = "@mtm_orders_page_v1"
const SEEN_KEY = "@mtm_orders_seen_v1"
const DRAFTS_KEY = "@mtm_orders_drafts_v1"
const QUEUE_KEY = "@mtm_orders_waiting_v1"
const SEEN_LIMIT = 300

export type OrderClient = { id: string; name: string; address: string | null }
export type OrderStock = { quantity: number; orMore: boolean }
export type OrderProduct = { id: string; name: string; price: string | null; per: string | null; stock: OrderStock | null }
export type OrderLine = { product: OrderProduct; quantity: number }
export type OrderStatus = "review" | "confirmed" | "written" | "rejected"

/** An order the office has. */
export type SentOrder = {
  id: string
  clientOrderId: string
  label: string
  status: OrderStatus
  rejectReason: string | null
  client: string
  visitId: string | null
  total: string
  currency: string
  takenAt: string
  lines: { name: string; quantity: number; unit: string; total: string | null }[]
}
/**
 * Why the office did not take an order; null — it has not been asked yet, or there was no coverage.
 * The last three are the company's order rules set to «Məcburi» (CRM «Sifariş qaydaları», 2026-12-24).
 */
export type OrderProblem = "disabled" | "client" | "other" | "notAtClient" | "notOnRoute" | "needsPhoto"
/** Where the phone stood when «Göndər» was pressed. */
export type OrderPoint = { latitude: number; longitude: number; accuracyMeters: number | null }
/** An order still on this phone. */
export type WaitingOrder = {
  clientOrderId: string
  client: OrderClient
  visitId: string | null
  takenAt: string
  lines: OrderLine[]
  problem: OrderProblem | null
  point?: OrderPoint | null
}
/**
 * «Sifariş qaydaları»: what the company wants of an order — «off» nothing, «ask» a reminder (the order goes
 * all the same), «required» the office refuses it without. The office decides; the phone only tells first.
 */
export type OrderRuleLevel = "off" | "ask" | "required"
export type OrderRules = { atClient: OrderRuleLevel; routeDay: OrderRuleLevel; shelfPhoto: OrderRuleLevel }
export const NO_RULES: OrderRules = { atClient: "off", routeDay: "off", shelfPhoto: "off" }
export type OrdersPage = {
  /** The agent's card has «Sifariş» on. */
  enabled: boolean
  orders: SentOrder[]
  /** Whom the last order from a store was written for, by the store's id. */
  storeClients: Record<string, OrderClient>
  /** What he writes most, at today's price. */
  products: OrderProduct[]
  rules: OrderRules
}
export const NO_ORDERS: OrdersPage = { enabled: false, orders: [], storeClients: {}, products: [], rules: NO_RULES }

/* ---- what the server sends ---- */

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null)
const money = (value: unknown): string | null => (typeof value === "string" && /^\d{1,12}(\.\d{1,4})?$/.test(value) ? value : null)
const list = <T>(value: unknown, read: (row: any) => T | null): T[] =>
  Array.isArray(value) ? value.flatMap((row) => { const item = read(row); return item ? [item] : [] }) : []

export function toOrderClient(row: any): OrderClient | null {
  const id = text(row?.id), name = text(row?.name)
  return id && name ? { id, name, address: text(row.address) } : null
}
export function toOrderProduct(row: any): OrderProduct | null {
  const id = text(row?.id), name = text(row?.name)
  if (!id || !name) return null
  const left = row.stock?.quantity
  return { id, name, price: money(row.price), per: text(row.per),
    stock: Number.isInteger(left) && left >= 0 ? { quantity: left, orMore: row.stock.orMore === true } : null }
}
const STATUSES = new Set<OrderStatus>(["review", "confirmed", "written", "rejected"])
function toSentOrder(row: any): SentOrder | null {
  const id = text(row?.id), clientOrderId = text(row?.clientOrderId), label = text(row?.label), total = money(row?.total), takenAt = text(row?.takenAt)
  if (!id || !clientOrderId || !label || !total || !takenAt || !STATUSES.has(row.status)) return null
  return { id, clientOrderId, label, status: row.status, rejectReason: text(row.rejectReason), client: text(row.client) ?? "", visitId: text(row.visitId),
    total, currency: text(row.currency) ?? "AZN", takenAt,
    lines: list(row.lines, (line) => (text(line?.name) && Number.isInteger(line.quantity)
      ? { name: text(line.name)!, quantity: line.quantity, unit: text(line.unit) ?? "", total: money(line.total) } : null)) }
}
export const toOrderClients = (response: unknown): OrderClient[] => list((response as any)?.data?.clients, toOrderClient)
export const toOrderProducts = (response: unknown): { products: OrderProduct[]; currency: string | null } =>
  ({ products: list((response as any)?.data?.products, toOrderProduct), currency: text((response as any)?.data?.currency) })
export function toOrdersPage(value: unknown): OrdersPage {
  const data = (value as any)?.data
  if (!data || data.enabled !== true) return NO_ORDERS
  const stores = Object.entries(data.storeClients ?? {}).flatMap(([store, row]) => { const client = toOrderClient(row); return client ? [[store, client] as const] : [] })
  return { enabled: true, orders: list(data.orders, toSentOrder), storeClients: Object.fromEntries(stores), products: list(data.products, toOrderProduct), rules: toOrderRules(data.rules) }
}

const LEVELS: readonly OrderRuleLevel[] = ["off", "ask", "required"]
const level = (value: unknown): OrderRuleLevel => (LEVELS.includes(value as OrderRuleLevel) ? value as OrderRuleLevel : "off")
/** A server from before the rules sends none: nothing is asked. */
export function toOrderRules(value: unknown): OrderRules {
  const row = (value ?? {}) as Record<string, unknown>
  return { atClient: level(row.atClient), routeDay: level(row.routeDay), shelfPhoto: level(row.shelfPhoto) }
}

/* ---- money and search ---- */

/** «3.40» → 34000: the catalog's price has up to four decimals, a line is rounded to the kopeck as the office does. */
const tenThousandths = (price: string) => Math.round(Number(price) * 10_000)
const lineKopecks = (line: OrderLine) => (line.product.price ? Math.round((tenThousandths(line.product.price) * line.quantity) / 100) : 0)
/** What the agent sees before sending; the office counts again at the price of that moment. */
export const orderTotal = (lines: readonly OrderLine[]): string => (lines.reduce((sum, line) => sum + lineKopecks(line), 0) / 100).toFixed(2)
export const overStock = (line: OrderLine): boolean => Boolean(line.product.stock && !line.product.stock.orMore && line.quantity > line.product.stock.quantity)

/** «1 240,50 ₼» — as the CRM writes it: a comma in Azerbaijani and Russian, a point in English. */
export function orderMoney(amount: string, currency: string | null, language: string): string {
  const english = language.toLowerCase().startsWith("en")
  const [whole, part = "00"] = Number(amount).toFixed(2).split(".")
  return `${whole.replace(/\B(?=(\d{3})+$)/g, english ? "," : "\u00a0")}${english ? "." : ","}${part}\u00a0${!currency || currency === "AZN" ? "₼" : currency}`
}

const LETTERS: Record<string, string> = { "ə": "e", "ı": "i", "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g" }
/** «Duş» and «dus», «XƏTAİ» and «xetai» read the same. */
export const foldLetters = (value: string) =>
  value.replace(/[İI]/g, "i").toLowerCase().replace(/[əıöüşçğ]/g, (letter) => LETTERS[letter]).replace(/\s+/g, " ").trim()
/** Without coverage: what this phone has shown before, every typed word somewhere in it. */
export function findKept<T extends { name: string; address?: string | null }>(rows: readonly T[], query: string): T[] {
  const words = foldLetters(query).split(" ").filter(Boolean)
  return rows.filter((row) => { const own = foldLetters(`${row.name} ${row.address ?? ""}`); return words.every((word) => own.includes(word)) })
}

/* ---- kept on the phone ---- */

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
type Scoped<T> = { scopeKey: string; value: T }
async function readScoped<T>(key: string): Promise<T | null> {
  const kept = await readJson<Scoped<T> | null>(key, null)
  return kept && kept.scopeKey === getOfflineScope() ? kept.value : null
}

/** Another agent's orders are never shown. */
export const readKeptPage = async (): Promise<OrdersPage> => toOrdersPage({ data: await readScoped<unknown>(PAGE_KEY) })
export const keepPage = (page: OrdersPage): Promise<void> => AsyncStorage.setItem(PAGE_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: page }))

/** What the phone has shown of the company's lists, and the currency of their prices. */
export type SeenRows = { clients: OrderClient[]; products: OrderProduct[]; currency: string | null }
export async function readSeen(): Promise<SeenRows> {
  const kept = await readScoped<SeenRows>(SEEN_KEY)
  return { clients: list(kept?.clients, toOrderClient), products: list(kept?.products, toOrderProduct), currency: text(kept?.currency) }
}
export const keepSeen = (seen: SeenRows): Promise<void> => AsyncStorage.setItem(SEEN_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: seen }))
/** The freshest first; a row met again brings its new price. */
export function withSeen<T extends { id: string }>(before: readonly T[], fresh: readonly T[]): T[] {
  const ids = new Set(fresh.map((row) => row.id))
  return [...fresh, ...before.filter((row) => !ids.has(row.id))].slice(0, SEEN_LIMIT)
}

/** An order being written: a call or a camera in between, or a closed app, loses nothing of it. */
export type OrderDraft = { client: OrderClient | null; lines: OrderLine[] }
/** One draft per visit, and one for an order without a visit. */
export const draftKey = (visitId?: string | null) => visitId ?? "no-visit"
export const readDrafts = async (): Promise<Record<string, OrderDraft>> => (await readScoped<Record<string, OrderDraft>>(DRAFTS_KEY)) ?? {}
export const keepDrafts = (drafts: Record<string, OrderDraft>): Promise<void> => AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: drafts }))

/* ---- orders on their way to the office ---- */

type QueuedOrder = WaitingOrder & { scopeKey: string; attempts: number; nextAttemptAt: number }

const listeners = new Set<() => void>()
/** Told after every change of what waits: an order may leave while its screen is open. */
export function onWaitingOrdersChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

let queue: Promise<unknown> = Promise.resolve()
function changeQueue(change: (rows: QueuedOrder[]) => QueuedOrder[]): Promise<void> {
  const done = queue.then(async () => {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(change(await readJson<QueuedOrder[]>(QUEUE_KEY, []))))
    listeners.forEach((listener) => listener())
  })
  queue = done.catch(() => {})
  return done
}
const own = (row: QueuedOrder, clientOrderId: string) => row.clientOrderId === clientOrderId && row.scopeKey === getOfflineScope()

export function newOrderId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (place) => {
    const random = Math.floor(Math.random() * 16)
    return (place === "x" ? random : (random % 4) + 8).toString(16)
  })
}

export async function enqueueOrder(order: Omit<WaitingOrder, "problem">): Promise<void> {
  const row: QueuedOrder = { ...order, problem: null, scopeKey: requireOfflineScope(), attempts: 0, nextAttemptAt: 0 }
  await changeQueue((rows) => [...rows.filter((other) => !own(other, row.clientOrderId)), row])
}
export async function waitingOrders(): Promise<WaitingOrder[]> {
  const scope = getOfflineScope()
  await queue
  return (await readJson<QueuedOrder[]>(QUEUE_KEY, [])).filter((row) => row.scopeKey === scope)
    .map(({ clientOrderId, client, visitId, takenAt, lines, problem, point }) => ({ clientOrderId, client, visitId, takenAt, lines, problem, point: point ?? null }))
}
/** «Yenidən göndər»: the reason may have passed — the office switched him on again. */
export const retryOrder = (clientOrderId: string) =>
  changeQueue((rows) => rows.map((row) => (own(row, clientOrderId) ? { ...row, problem: null, attempts: 0, nextAttemptAt: 0 } : row)))
export const deleteWaitingOrder = (clientOrderId: string) => changeQueue((rows) => rows.filter((row) => !own(row, clientOrderId)))

export type OrderBody = {
  clientOrderId: string; companyId: string; visitId: string | null; takenAt: string
  lines: { externalId: string; name: string; quantity: number }[]
  point?: OrderPoint | null
}
/** 404 — the server has not got the visit yet, it travels in another queue: the order waits with it. */
const PROBLEMS: Record<number, OrderProblem> = { 400: "other", 403: "disabled", 409: "client", 410: "other", 422: "other" }
/** A 422 of the company's order rules names the rule. */
const RULE_PROBLEMS: Record<string, OrderProblem> = {
  MTM_ORDER_NOT_AT_CLIENT: "notAtClient", MTM_ORDER_NOT_ON_ROUTE: "notOnRoute", MTM_ORDER_SHELF_PHOTO_REQUIRED: "needsPhoto",
}
/**
 * The shelf photo may be on its way in the photo queue when the order arrives first: an order refused only for
 * it is sent again by itself a few times, the reason on its screen meanwhile.
 */
export const PHOTO_RESENDS = 6
const waitsForPhoto = (row: QueuedOrder) => row.problem === "needsPhoto" && row.attempts < PHOTO_RESENDS

export async function flushOrders(send: (order: OrderBody) => Promise<unknown>, now = Date.now()): Promise<{ sent: number }> {
  const scope = getOfflineScope()
  await queue
  const rows = (await readJson<QueuedOrder[]>(QUEUE_KEY, [])).filter((row) => scope && row.scopeKey === scope && (!row.problem || waitsForPhoto(row)) && row.nextAttemptAt <= now)
  let sent = 0
  for (const row of rows) {
    try {
      await send({ clientOrderId: row.clientOrderId, companyId: row.client.id, visitId: row.visitId, takenAt: row.takenAt,
        lines: row.lines.map((line) => ({ externalId: line.product.id, name: line.product.name, quantity: line.quantity })),
        ...(row.point ? { point: row.point } : {}) })
      await changeQueue((all) => all.filter((other) => !own(other, row.clientOrderId)))
      sent += 1
    } catch (error) {
      const { status, message, code } = error as RetryableSyncError
      if (message === "SESSION_EXPIRED") break
      const problem = (code && RULE_PROBLEMS[code]) || (status && PROBLEMS[status]) || null
      await changeQueue((all) => all.map((other) => (own(other, row.clientOrderId)
        ? { ...other, problem, attempts: other.attempts + 1, nextAttemptAt: now + retryDelayMs({ attempts: other.attempts + 1 }) }
        : other)))
    }
  }
  return { sent }
}

/* ---- the company's order rules, told before «Göndər» ---- */

export type OrderReminder = { kind: "noVisit" | "photo"; blocking: boolean }

/**
 * What to tell the agent before the order goes: written outside a visit while the company wants it at the
 * client, or a visit with no photo while it wants a shelf photo. «ask» is a reminder he may pass, «required»
 * one the office would refuse anyway. The route day the phone cannot judge: the office does. A visit whose
 * photos the phone does not know (`photoCount` null) is left to the office too.
 */
export function orderReminder(rules: OrderRules, at: { inVisit: boolean; photoCount: number | null }, passed: ReadonlySet<OrderReminder["kind"]>): OrderReminder | null {
  if (!at.inVisit && rules.atClient !== "off" && !passed.has("noVisit")) return { kind: "noVisit", blocking: rules.atClient === "required" }
  if (at.inVisit && rules.shelfPhoto !== "off" && at.photoCount === 0 && !passed.has("photo")) return { kind: "photo", blocking: rules.shelfPhoto === "required" }
  return null
}
