/**
 * «Sifariş» on the phone (owner, 2026-12-14): what the server sends, the sum
 * the agent sees, and the road of an order to the office — with the storage the
 * app uses, so an order written with no coverage is really kept.
 */
import AsyncStorage from "@react-native-async-storage/async-storage"

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
)

import {
  deleteWaitingOrder,
  enqueueOrder,
  findKept,
  flushOrders,
  keepDrafts,
  keepPage,
  newOrderId,
  orderMoney,
  orderReminder,
  orderTotal,
  overStock,
  readDrafts,
  readKeptPage,
  retryOrder,
  toOrdersPage,
  waitingOrders,
  withSeen,
  type OrderProduct,
} from "../../src/services/agent-orders"
import { setOfflineScope } from "../../src/services/offline-scope"

const product = (id: string, price: string | null = "3.40", stock: OrderProduct["stock"] = { quantity: 120, orMore: false }): OrderProduct => ({ id, name: `Məhsul ${id}`, price, per: "qutu", stock })
const client = { id: "company-1", name: "Aptek Şəfa", address: "Bakı" }
const order = (id: string, over: object = {}) => ({ clientOrderId: id, client, visitId: "visit-1", takenAt: "2026-12-14T09:00:00.000Z", lines: [{ product: product("p1"), quantity: 4 }], ...over })
const refusal = (status: number, code?: string) => Object.assign(new Error("refused"), { status, code })

beforeEach(async () => {
  await AsyncStorage.clear()
  setOfflineScope("org-1", "agent-1")
})

describe("what the server sends", () => {
  const page = {
    enabled: true, from1c: true, storeClients: { "store-1": client, "store-2": { name: "без id" } }, products: [product("p1"), { id: "p2" }],
    orders: [
      { id: "o1", clientOrderId: "c1", label: "TS-1001", status: "review", rejectReason: null, client: "Aptek Şəfa", visitId: null, total: "49.00", currency: "AZN", takenAt: "2026-12-14T09:00:00.000Z",
        lines: [{ name: "Krem", found: true, quantity: 2, unit: "qutu", price: "3.40", total: "6.80" }] },
      { id: "o2", clientOrderId: "c2", label: "TS-1002", status: "invented", total: "1.00", takenAt: "2026-12-14T09:00:00.000Z" },
    ],
  }

  it("takes whole rows only, and nothing at all for an agent whose card has no «Sifariş»", () => {
    const read = toOrdersPage({ data: page })
    expect(read.enabled).toBe(true)
    expect(read.orders.map((row) => row.label)).toEqual(["TS-1001"])
    expect(read.products.map((row) => row.id)).toEqual(["p1"])
    expect(Object.keys(read.storeClients)).toEqual(["store-1"])
    expect(toOrdersPage({ data: { ...page, enabled: false } })).toEqual({ enabled: false, orders: [], storeClients: {}, products: [], rules: { atClient: "off", routeDay: "off", shelfPhoto: "off" } })
    expect(toOrdersPage(null).enabled).toBe(false)
  })

  it("reads the company's order rules, and a server from before them as nothing asked", () => {
    expect(toOrdersPage({ data: page }).rules).toEqual({ atClient: "off", routeDay: "off", shelfPhoto: "off" })
    expect(toOrdersPage({ data: { ...page, rules: { atClient: "required", routeDay: "ask", shelfPhoto: "always" } } }).rules)
      .toEqual({ atClient: "required", routeDay: "ask", shelfPhoto: "off" })
  })

  it("keeps the page and the draft for its own agent only", async () => {
    await keepPage(toOrdersPage({ data: page }))
    await keepDrafts({ "visit-1": { client, lines: [{ product: product("p1"), quantity: 4 }] } })
    expect((await readKeptPage()).orders).toHaveLength(1)
    expect((await readDrafts())["visit-1"].lines[0].quantity).toBe(4)
    setOfflineScope("org-1", "agent-2")
    expect((await readKeptPage()).enabled).toBe(false)
    expect(await readDrafts()).toEqual({})
  })
})

describe("the sum and the stock", () => {
  it("counts whole kopecks, and a product without a price adds nothing", () => {
    expect(orderTotal([{ product: product("a", "3.40"), quantity: 4 }, { product: product("b", "5.90"), quantity: 6 }])).toBe("49.00")
    expect(orderTotal([{ product: product("a", "0.1"), quantity: 3 }, { product: product("b", null), quantity: 9 }])).toBe("0.30")
  })
  it("writes money as the CRM does", () => {
    expect(orderMoney("1240.5", "AZN", "az")).toBe("1 240,50 ₼")
    expect(orderMoney("49.00", null, "ru")).toBe("49,00 ₼")
    expect(orderMoney("1240.5", "USD", "en")).toBe("1,240.50 USD")
  })
  it("warns only when the stock is known and smaller", () => {
    expect(overStock({ product: product("a", "1", { quantity: 4, orMore: false }), quantity: 5 })).toBe(true)
    expect(overStock({ product: product("a", "1", { quantity: 100, orMore: true }), quantity: 500 })).toBe(false)
    expect(overStock({ product: product("a", "1", null), quantity: 500 })).toBe(false)
  })
})

it("finds what the phone kept without Azerbaijani letters, and refreshes a product met again", () => {
  expect(findKept([client, { name: "Market Ulduz", address: "Xətai" }], "sefa")).toEqual([client])
  expect(findKept([client, { name: "Market Ulduz", address: "Xətai" }], "ulduz XETAİ")).toHaveLength(1)
  expect(withSeen([product("a", "1.00"), product("b")], [product("a", "2.00")]).map((row) => `${row.id} ${row.price}`)).toEqual(["a 2.00", "b 3.40"])
})

describe("the road to the office", () => {
  it("waits without coverage, then goes once with what the server needs", async () => {
    await enqueueOrder(order("c1"))
    await flushOrders(async () => { throw new Error("Network request failed") }, 1_000)
    expect((await waitingOrders()).map((row) => row.problem)).toEqual([null])
    const send = jest.fn(async (_order: unknown) => undefined)
    expect((await flushOrders(send, 1_001)).sent).toBe(0)
    expect((await flushOrders(send, Date.now() + 3_600_000)).sent).toBe(1)
    expect(send).toHaveBeenCalledWith({ clientOrderId: "c1", companyId: "company-1", visitId: "visit-1", takenAt: "2026-12-14T09:00:00.000Z", lines: [{ externalId: "p1", name: "Məhsul p1", quantity: 4 }] })
    expect(await waitingOrders()).toEqual([])
  })

  it("keeps a refused order with the reason until the agent decides, and lets the next ones through", async () => {
    await enqueueOrder(order("c1"))
    await enqueueOrder(order("c2"))
    await flushOrders(async (row) => { if (row.clientOrderId === "c1") throw refusal(409) })
    expect((await waitingOrders()).map((row) => [row.clientOrderId, row.problem])).toEqual([["c1", "client"]])
    const send = jest.fn(async (_order: unknown) => undefined)
    await flushOrders(send, Date.now() + 86_400_000)
    expect(send).not.toHaveBeenCalled()
    await retryOrder("c1")
    expect((await flushOrders(send)).sent).toBe(1)
    await enqueueOrder(order("c3"))
    await deleteWaitingOrder("c3")
    expect(await waitingOrders()).toEqual([])
  })

  it("sends where the phone stood, and names the rule the office refused it for", async () => {
    const point = { latitude: 40.4094, longitude: 49.8672, accuracyMeters: 6 }
    await enqueueOrder(order("c1", { point }))
    await enqueueOrder(order("c2"))
    const sent: unknown[] = []
    await flushOrders(async (row) => {
      sent.push(row)
      throw refusal(422, row.clientOrderId === "c1" ? "MTM_ORDER_NOT_AT_CLIENT" : "MTM_ORDER_NOT_ON_ROUTE")
    })
    expect(sent[0]).toMatchObject({ clientOrderId: "c1", point })
    expect(sent[1]).not.toHaveProperty("point")
    expect((await waitingOrders()).map((row) => [row.clientOrderId, row.problem])).toEqual([["c1", "notAtClient"], ["c2", "notOnRoute"]])
  })

  it("sends again by itself an order refused only for its shelf photo, a few times", async () => {
    await enqueueOrder(order("c1"))
    const send = jest.fn(async (_order: unknown) => { throw refusal(422, "MTM_ORDER_SHELF_PHOTO_REQUIRED") })
    for (let step = 0; step < 10; step++) await flushOrders(send, Date.now() + (step + 1) * 86_400_000)
    expect(send).toHaveBeenCalledTimes(6)
    expect((await waitingOrders())[0].problem).toBe("needsPhoto")
  })

  it("waits with its visit: a visit the server has not heard of is not a refusal", async () => {
    await enqueueOrder(order("c1"))
    await flushOrders(async () => { throw refusal(404) })
    expect((await waitingOrders())[0].problem).toBeNull()
  })

  it("never shows or sends another agent's order", async () => {
    await enqueueOrder(order("c1"))
    setOfflineScope("org-1", "agent-2")
    const send = jest.fn(async (_order: unknown) => undefined)
    await flushOrders(send)
    expect(send).not.toHaveBeenCalled()
    expect(await waitingOrders()).toEqual([])
    setOfflineScope("org-1", "agent-1")
    expect(await waitingOrders()).toHaveLength(1)
  })

  it("names every order with an id the server accepts", () => {
    expect(newOrderId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(newOrderId()).not.toBe(newOrderId())
  })
})

describe("what the phone tells before «Göndər»", () => {
  const off = { atClient: "off", routeDay: "off", shelfPhoto: "off" } as const
  it("nothing when the company asks nothing, and nothing it cannot know", () => {
    expect(orderReminder(off, { inVisit: false, photoCount: null }, new Set())).toBeNull()
    expect(orderReminder({ ...off, shelfPhoto: "required" }, { inVisit: true, photoCount: null }, new Set())).toBeNull()
    expect(orderReminder({ ...off, routeDay: "required" }, { inVisit: true, photoCount: 0 }, new Set())).toBeNull()
  })
  it("an order outside a visit, then a visit with no photo; a reminder passed is not repeated", () => {
    const rules = { atClient: "ask", routeDay: "off", shelfPhoto: "required" } as const
    expect(orderReminder(rules, { inVisit: false, photoCount: null }, new Set())).toEqual({ kind: "noVisit", blocking: false })
    expect(orderReminder(rules, { inVisit: false, photoCount: null }, new Set(["noVisit"] as const))).toBeNull()
    expect(orderReminder(rules, { inVisit: true, photoCount: 0 }, new Set())).toEqual({ kind: "photo", blocking: true })
    expect(orderReminder(rules, { inVisit: true, photoCount: 2 }, new Set())).toBeNull()
  })
})
