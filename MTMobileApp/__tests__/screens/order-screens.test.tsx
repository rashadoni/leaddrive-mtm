/**
 * «Sifariş» (owner, 2026-12-14), the real screens: in a visit the client of the
 * store is already chosen, the agent sees price, stock and sum, and what leaves
 * the phone is the order he wrote; without coverage it stays and says so. The
 * server and the sync are replaced.
 */
import React from "react"
import { Text } from "react-native"
import TestRenderer, { act } from "react-test-renderer"

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
)
const mockNavigation = { goBack: jest.fn(), navigate: jest.fn(), popTo: jest.fn() }
let mockParams: unknown
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockParams }),
  useFocusEffect: (effect: () => void | (() => void)) => require("react").useEffect(effect, [effect]),
}))
jest.mock("react-native-safe-area-context", () => {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 }
  return { useSafeAreaInsets: () => insets }
})
jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-i18next", () => {
  const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join(" ")}` : key)
  const translation = { i18n: { language: "az" }, t }
  return { useTranslation: () => translation }
})
jest.mock("../../src/components/LightScreenStatusBar", () => "LightScreenStatusBar")
jest.mock("../../src/components/ConfirmSheet", () => "ConfirmSheet")
jest.mock("../../src/services/app-feedback", () => ({ notify: jest.fn() }))
// Where the phone stands: a warm visit fix 6 m accurate, unless a test takes it away.
const mockFix = { current: { latitude: 40.4094, longitude: 49.8672, accuracy: 6, timestamp: Date.now() } as null | { latitude: number; longitude: number; accuracy: number; timestamp: number } }
jest.mock("../../src/services/visit-position", () => ({ recentVisitFix: () => mockFix.current }))
jest.mock("../../src/services/location-fix", () => ({ readRoughLocation: async () => null }))
const mockApi = {
  getAgentOrders: jest.fn(),
  findOrderClients: jest.fn(),
  findOrderProducts: jest.fn(),
  sendAgentOrder: jest.fn(),
}
// Read when it is used: the mock is made before the object above it.
jest.mock("../../src/services/api", () => ({ get api() { return mockApi } }))
jest.mock("../../src/services/sync-engine", () => ({
  runMobileSync: () => require("../../src/services/agent-orders").flushOrders((order: unknown) => mockApi.sendAgentOrder(order)),
}))

/* eslint-disable import/first */
import AgentOrdersScreen from "../../src/screens/orders/AgentOrdersScreen"
import OrderScreen from "../../src/screens/orders/OrderScreen"
import { setOfflineScope } from "../../src/services/offline-scope"
import { waitingOrders } from "../../src/services/agent-orders"
import { useOrdersStore } from "../../src/store/orders"

const vitamin = { id: "p1", name: "C vitamini №20", price: "3.40", per: "qutu", stock: { quantity: 120, orMore: false } }
const gel = { id: "p2", name: "Duş geli 400 ml", price: "5.90", per: "ədəd", stock: { quantity: 4, orMore: false } }
const client = { id: "company-1", name: "Aptek Şəfa", address: "Bakı" }

let tree: TestRenderer.ReactTestRenderer
const settle = () => act(async () => { for (let n = 0; n < 60; n += 1) await Promise.resolve() })
const words = () => tree.root.findAllByType(Text).map((text) => [text.props.children].flat(3).filter((part) => typeof part === "string" || typeof part === "number").join(""))
const node = (testID: string) => tree.root.findAll((item) => item.props.testID === testID)[0]
const press = async (testID: string) => { await act(async () => { node(testID).props.onPress() }); await settle() }
const type = async (testID: string, text: string) => {
  await act(async () => { tree.root.findAll((item) => item.props.testID === testID && typeof item.props.onChangeText === "function")[0].props.onChangeText(text) })
  await act(async () => { jest.advanceTimersByTime(400) })
  await settle()
}
const show = async (screen: React.ReactElement, params?: unknown) => {
  mockParams = params
  await act(async () => { tree = TestRenderer.create(screen) })
  await act(async () => { jest.advanceTimersByTime(10) })
  await settle()
}

beforeEach(async () => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  await require("@react-native-async-storage/async-storage").clear()
  setOfflineScope("org-1", "agent-1")
  useOrdersStore.setState({ scope: null, askedAt: 0 })
  mockApi.getAgentOrders.mockResolvedValue({ data: { enabled: true, orders: [], storeClients: { "store-1": client }, products: [vitamin] } })
  mockApi.findOrderClients.mockResolvedValue([client, { id: "company-2", name: "Market Ulduz", address: null }])
  mockApi.findOrderProducts.mockResolvedValue({ products: [gel], currency: "AZN" })
  mockApi.sendAgentOrder.mockResolvedValue({ success: true })
})
afterEach(() => {
  act(() => tree.unmount())
  jest.useRealTimers()
})

const visit = { visitId: "visit-1", customerId: "store-1", customerName: "Market Ulduz" }

it("in a visit the store's client is chosen: products, stock, sum, sent", async () => {
  await show(<OrderScreen />, visit)
  expect(words()).toEqual(expect.arrayContaining(["Aptek Şəfa", "C vitamini №20"]))
  for (let n = 0; n < 4; n += 1) await press("order-more-p1")
  await type("order-product-search", "dus")
  expect(words().join(" ")).toContain("orders.inStock 4")
  await type("order-quantity-p2", "6")
  expect(words().join(" ")).toContain("orders.onlyInStock 4")
  expect(words()).toContain("49,00 ₼")
  await press("order-send")
  expect(mockApi.sendAgentOrder).toHaveBeenCalledWith(expect.objectContaining({
    companyId: "company-1", visitId: "visit-1",
    lines: [{ externalId: "p1", name: "C vitamini №20", quantity: 4 }, { externalId: "p2", name: "Duş geli 400 ml", quantity: 6 }],
  }))
  expect(words()).toContain("orders.sentTitle")
  expect(await waitingOrders()).toEqual([])
  await press("order-close")
  expect(mockNavigation.goBack).toHaveBeenCalled()
})

it("without a visit the agent picks the client; without coverage the order waits and the phone says so", async () => {
  await show(<OrderScreen />)
  expect(words()).toContain("orders.who")
  await press("order-client-company-2")
  await press("order-more-p1")
  mockApi.sendAgentOrder.mockRejectedValue(new Error("Network request failed"))
  await press("order-send")
  expect(words()).toContain("orders.keptTitle")
  expect((await waitingOrders())[0]).toMatchObject({ client: { id: "company-2" }, visitId: null, problem: null })
  // A sent order leaves no draft behind: the next one starts empty.
  expect(useOrdersStore.getState().drafts).toEqual({})
})

it("what is typed survives leaving the screen", async () => {
  await show(<OrderScreen />, visit)
  await press("order-more-p1")
  act(() => tree.unmount())
  useOrdersStore.setState({ scope: null, drafts: {}, askedAt: 0 })
  await show(<OrderScreen />, visit)
  expect(words()).toContain("orders.products 1")
})

it("the list keeps a refused order with its reason, and the office's answers", async () => {
  mockApi.sendAgentOrder.mockRejectedValue(Object.assign(new Error("refused"), { status: 403 }))
  await show(<OrderScreen />, visit)
  await press("order-more-p1")
  await press("order-send")
  expect(words()).toEqual(expect.arrayContaining(["orders.problemTitle", "orders.problem.disabled"]))
  act(() => tree.unmount())
  mockApi.getAgentOrders.mockResolvedValue({ data: { enabled: true, storeClients: {}, products: [], orders: [
    { id: "o1", clientOrderId: "other", label: "TS-1001", status: "rejected", rejectReason: "Borcu var", client: "Market Günəş", visitId: null, total: "84.60", currency: "AZN", takenAt: "2026-12-14T09:00:00.000Z", lines: [{ name: "Krem", quantity: 2, unit: "qutu", total: "8.40" }] },
  ] } })
  useOrdersStore.setState({ askedAt: 0 })
  await show(<AgentOrdersScreen />)
  expect(words()).toEqual(expect.arrayContaining(["orders.status.problem", "orders.problem.disabled", "Market Günəş", "orders.status.rejected", "Borcu var"]))
  await press("order-TS-1001")
  expect(words()).toContain("Krem")
  await press("order-new")
  expect(mockNavigation.navigate).toHaveBeenCalledWith("Order")
})

describe("the company's order rules («Sifariş qaydaları»)", () => {
  const rules = (atClient: string, shelfPhoto: string) => mockApi.getAgentOrders.mockResolvedValue({ data: {
    enabled: true, orders: [], storeClients: { "store-1": client }, products: [vitamin], rules: { atClient, routeDay: "off", shelfPhoto } } })
  const sheet = () => tree.root.findAllByType("ConfirmSheet" as never)[0]
  const answer = async (button: "onConfirm" | "onCancel") => { await act(async () => { sheet().props[button]() }); await settle() }

  it("«Məcburi» at the client: the list has no «new order», only where it is written", async () => {
    rules("required", "off")
    await show(<AgentOrdersScreen />)
    expect(node("order-new")).toBeUndefined()
    expect(words()).toContain("orders.rules.inVisitOnly")
  })

  it("sends where the phone stood when the company wants orders at the client, and nothing of it when it does not", async () => {
    rules("ask", "off")
    await show(<OrderScreen />, { ...visit, photoCount: 1 })
    await press("order-more-p1")
    await press("order-send")
    expect(mockApi.sendAgentOrder).toHaveBeenCalledWith(expect.objectContaining({ visitId: "visit-1", point: { latitude: 40.4094, longitude: 49.8672, accuracyMeters: 6 } }))
    act(() => tree.unmount())
    rules("off", "off")
    useOrdersStore.setState({ scope: null, askedAt: 0 })
    mockApi.sendAgentOrder.mockClear()
    await show(<OrderScreen />, { ...visit, photoCount: 1 })
    await press("order-more-p1")
    await press("order-send")
    expect(mockApi.sendAgentOrder.mock.calls[0][0]).not.toHaveProperty("point")
  })

  it("«Məcburi» shelf photo: a visit with no photo sends nothing and takes the agent back to it", async () => {
    rules("off", "required")
    await show(<OrderScreen />, { ...visit, photoCount: 0 })
    await press("order-more-p1")
    await press("order-send")
    expect(sheet().props.visible).toBe(true)
    expect(sheet().props.title).toBe("orders.rules.photo.required.title")
    expect(mockApi.sendAgentOrder).not.toHaveBeenCalled()
    await answer("onConfirm")
    expect(mockNavigation.goBack).toHaveBeenCalled()
    expect(mockApi.sendAgentOrder).not.toHaveBeenCalled()
    // The order is still the draft it was.
    expect(Object.values(useOrdersStore.getState().drafts)).toHaveLength(1)
  })

  it("«Var» shelf photo: the agent may send without one", async () => {
    rules("off", "ask")
    await show(<OrderScreen />, { ...visit, photoCount: 0 })
    await press("order-more-p1")
    await press("order-send")
    expect(sheet().props.title).toBe("orders.rules.photo.ask.title")
    await answer("onConfirm")
    expect(mockApi.sendAgentOrder).toHaveBeenCalledTimes(1)
    expect(words()).toContain("orders.sentTitle")
  })

  it("names the rule the office refused an order for", async () => {
    rules("off", "off")
    mockApi.sendAgentOrder.mockRejectedValue(Object.assign(new Error("refused"), { status: 422, code: "MTM_ORDER_NOT_ON_ROUTE" }))
    await show(<OrderScreen />, visit)
    await press("order-more-p1")
    await press("order-send")
    expect(words()).toEqual(expect.arrayContaining(["orders.problemTitle", "orders.problem.notOnRoute"]))
  })
})
