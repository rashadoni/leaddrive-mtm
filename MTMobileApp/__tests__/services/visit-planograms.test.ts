/**
 * «Planoqram» on the phone (owner, 2026-12-13): the shelves of the store, what
 * the agent marked, and the road of both to the office — with the storage the
 * app uses, so an answer given in a shop with no coverage is really kept.
 */
import AsyncStorage from "@react-native-async-storage/async-storage"

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
)

import { enqueueMediaUpload, flushMediaOutbox, photoIdentity } from "../../src/services/media-outbox"
import { clearOfflineScope, setOfflineScope } from "../../src/services/offline-scope"
import {
  enqueuePlanogramReport,
  flushPlanogramReports,
  keepPlanograms,
  keepWork,
  pendingPlanogramReports,
  planogramScore,
  readKeptPlanograms,
  readKeptWork,
  toStorePlanograms,
  workFor,
} from "../../src/services/visit-planograms"

const row = (over: Record<string, unknown> = {}) => ({
  id: "plan-1", name: "Baxım bloku", section: "Baxım", versionId: "version-1", number: 1,
  picture: { url: "/api/v1/mtm/mobile/planograms/pictures/version-1", ratio: 1.2 },
  shelves: [
    { top: 0.02, bottom: 0.5, items: [{ key: "0:0", name: "Maye sabun", facings: 3 }] },
    { top: 0.5, bottom: 0.96, items: [{ key: "1:0", name: "Əl kremi", facings: 2 }, { key: "1:1", name: "Maye sabun", facings: 1 }] },
  ],
  stores: ["store-1"],
  ...over,
})
const read = (...rows: unknown[]) => toStorePlanograms({ success: true, data: { planograms: rows } })
const refusal = (status: number) => Object.assign(new Error("refused"), { status })

describe("the shelves the server sends", () => {
  it("are read whole or not at all, and an older server sends none", () => {
    expect(read(row())).toHaveLength(1)
    expect(read(row({ shelves: [{ top: 0, bottom: 0.5, items: [{ key: "0:0", name: "", facings: 3 }] }] }))).toEqual([])
    expect(read(row({ stores: [] }), row({ versionId: null }), null)).toEqual([])
    expect(toStorePlanograms({ error: "Not found" })).toEqual([])
    expect(toStorePlanograms(undefined)).toEqual([])
  })

  it("count what is not there", () => {
    const [planogram] = read(row())
    expect(planogramScore(planogram, {}).percent).toBe(100)
    expect(planogramScore(planogram, { "1:0": { type: "MISSING", present: 0 }, "0:0": { type: "FEW", present: 2 } })).toEqual({ expected: 6, present: 3, percent: 50 })
  })

  it("drop the marks of a shelf that was laid out anew, not the photos taken", () => {
    const [planogram] = read(row({ versionId: "version-2" }))
    const old = { versionId: "version-1", marks: { "9:9": { type: "MISSING" as const, present: 0 } }, photos: { BEFORE: 1, AFTER: 0 }, sentAt: "2026-12-13T10:00:00.000Z", touchedAt: "2026-12-13T10:00:00.000Z" }
    expect(workFor(planogram, old)).toMatchObject({ versionId: "version-2", marks: {}, sentAt: null, photos: { BEFORE: 1, AFTER: 0 } })
  })
})

describe("what the phone keeps", () => {
  beforeEach(async () => {
    await AsyncStorage.clear()
    setOfflineScope("org-1", "agent-1")
  })
  afterAll(() => clearOfflineScope())

  it("belongs to the agent who is signed in", async () => {
    const planograms = read(row())
    await keepPlanograms(planograms)
    await keepWork({ "visit-1:plan-1": { ...workFor(planograms[0], undefined), sentAt: null } })
    expect(await readKeptPlanograms()).toEqual(planograms)
    expect(Object.keys(await readKeptWork())).toEqual(["visit-1:plan-1"])
    expect(await readKeptWork(Date.now() + 8 * 86_400_000)).toEqual({})
    setOfflineScope("org-1", "agent-2")
    expect(await readKeptPlanograms()).toEqual([])
    expect(await readKeptWork()).toEqual({})
  })

  const report = (madeAt: string, marks = {}) => ({ visitId: "visit-1", planogramId: "plan-1", versionId: "version-1", marks, madeAt })

  it("sends the last answer about a shelf, once", async () => {
    await enqueuePlanogramReport(report("2026-12-13T10:00:00.000Z"))
    await enqueuePlanogramReport(report("2026-12-13T10:05:00.000Z", { "1:0": { type: "MISSING", present: 0 } }))
    const send = jest.fn(async () => ({ success: true }))
    expect(await flushPlanogramReports(send)).toEqual({ sent: 1, waiting: 0 })
    expect(send).toHaveBeenCalledTimes(1)
    // Exactly the body the server reads: nothing of the queue's own travels.
    expect(send).toHaveBeenCalledWith(report("2026-12-13T10:05:00.000Z", { "1:0": { type: "MISSING", present: 0 } }))
    expect(await pendingPlanogramReports()).toEqual([])
  })

  it("keeps an answer given while the previous one was travelling", async () => {
    await enqueuePlanogramReport(report("2026-12-13T10:00:00.000Z"))
    await flushPlanogramReports(async () => { await enqueuePlanogramReport(report("2026-12-13T10:01:00.000Z")) })
    expect((await pendingPlanogramReports()).map((row) => row.madeAt)).toEqual(["2026-12-13T10:01:00.000Z"])
  })

  it("waits for the visit to arrive however long, and gives up what the server will never take", async () => {
    let now = Date.now()
    const tries = async (status: number, times: number) => {
      for (let n = 0; n < times; n += 1) {
        await flushPlanogramReports(() => Promise.reject(refusal(status)), now)
        now += 60 * 60_000
      }
      return (await pendingPlanogramReports()).length
    }
    await enqueuePlanogramReport(report("2026-12-13T10:00:00.000Z"))
    expect(await tries(404, 20)).toBe(1)
    expect(await tries(409, 7)).toBe(1)
    expect(await tries(409, 1)).toBe(0)
  })

  it("does not let a shelf's photo the server refuses hold the other photos", async () => {
    await enqueueMediaUpload({ filePath: "/cache/shelf.jpg", visitId: "visit-1", planogramId: "plan-1", planogramStage: "AFTER", ...photoIdentity() })
    await enqueueMediaUpload({ filePath: "/cache/door.jpg", visitId: "visit-1", ...photoIdentity() })
    const left: string[] = []
    let now = Date.now()
    const real = jest.spyOn(Date, "now").mockImplementation(() => now)
    for (let n = 0; n < 8; n += 1) {
      await flushMediaOutbox((item) => { left.push(item.filePath); return Promise.reject(refusal(409)) })
      now += 60 * 60_000
    }
    left.length = 0
    expect((await flushMediaOutbox((item) => { left.push(item.filePath); return Promise.resolve() }))).toMatchObject({ sent: 1, deferred: 0 })
    real.mockRestore()
    expect(left).toEqual(["/cache/door.jpg"])
  })
})
