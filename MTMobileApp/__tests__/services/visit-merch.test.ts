jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"))
import { setOfflineScope } from "../../src/services/offline-scope"
import { enqueueMerchReport, flushMerchReports, partsFor, pendingMerchReports, toMerch, type MerchReport } from "../../src/services/visit-merch"

const vinyl = (madeAt: string, quantity = 0): MerchReport => ({ part: "vinyl", visitId: "v1", madeAt, quantity, condition: null, comment: null, clientPhotoId: null })
const refused = (status: number) => async () => { throw Object.assign(new Error("HTTP"), { status }) }

describe("merchandising answers on their way", () => {
  beforeEach(() => setOfflineScope("org-1", "agent-1"))

  it("is nothing at all for a server without the section, or while it is off", () => {
    expect(toMerch({ data: { enabled: false, products: [{ id: "a", name: "A", brand: "B" }] } })).toMatchObject({ enabled: false, products: [] })
    expect(toMerch(undefined).enabled).toBe(false)
  })

  it("asks only what this pharmacy has", () => {
    const merch = toMerch({ data: { enabled: true, levels: { stock: "ask", stands: "required", vinyl: "off" }, products: [{ id: "a", name: "A", brand: "B" }], stores: [{ id: "p1", stands: [], last: { a: 3, b: -1 } }] } })
    expect(partsFor(merch, "p1")).toEqual(["stock"])
    expect(merch.stores[0].last).toEqual({ a: 3 })
    expect(partsFor(merch, "clinic")).toEqual([])
  })

  it("replaces an older answer, waits for a visit still on its way, and drops what will never be taken", async () => {
    await enqueueMerchReport(vinyl("2026-12-28T10:00:00.000Z", 1))
    await enqueueMerchReport(vinyl("2026-12-28T10:05:00.000Z", 2))
    expect(await pendingMerchReports()).toEqual([vinyl("2026-12-28T10:05:00.000Z", 2)])
    let now = Date.now()
    for (let n = 0; n < 10; n += 1) { now += 86_400_000; await flushMerchReports(refused(404), now) }
    expect(await pendingMerchReports()).toHaveLength(1)
    for (let n = 0; n < 8; n += 1) { now += 86_400_000; await flushMerchReports(refused(409), now) }
    expect(await pendingMerchReports()).toEqual([])
  })

  it("does not send another agent's answers from the same phone", async () => {
    await enqueueMerchReport(vinyl("2026-12-28T11:00:00.000Z"))
    setOfflineScope("org-1", "agent-2")
    const send = jest.fn(async () => undefined)
    await flushMerchReports(send)
    expect(send).not.toHaveBeenCalled()
    setOfflineScope("org-1", "agent-1")
    expect(await flushMerchReports(send)).toEqual({ sent: 1, waiting: 0 })
  })
})
