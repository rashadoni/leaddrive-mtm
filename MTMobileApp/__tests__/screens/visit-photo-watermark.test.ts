/**
 * A visit photo says who took it, where and for whom, whichever screen the
 * agent runs the visit from. «Marşrut» opened the camera without that context,
 * so the photos of most visits carried nothing of it.
 */
import fs from "fs"
import path from "path"

jest.mock("../../src/services/api", () => ({ api: { currentAgent: null } }))
jest.mock("../../src/services/location", () => ({ lastKnownPosition: null }))
jest.mock("../../src/services/visit-position", () => ({ readVisitPosition: jest.fn() }))

import { visitPhotoWatermark } from "../../src/services/visit-photo-watermark"

const mockApi = jest.requireMock("../../src/services/api").api
const mockLocation = jest.requireMock("../../src/services/location")
const mockRead: jest.Mock = jest.requireMock("../../src/services/visit-position").readVisitPosition

const tsxUnder = (folder: string): string[] => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(folder, entry.name)
  return entry.isDirectory() ? tsxUnder(full) : full.endsWith(".tsx") ? [full] : []
})
/** Every camera in the app's screens: the file and its props, up to the end of the tag. */
const cameras = tsxUnder(path.resolve(__dirname, "../../src/screens")).flatMap((file) =>
  fs.readFileSync(file, "utf8").split("<PhotoCaptureModal").slice(1)
    .map((rest) => ({ file: path.basename(file), props: rest.split("/>")[0] })))

describe("every visit camera is given the context", () => {
  it.each([["RouteScreen.tsx", 2], ["VisitScreen.tsx", 1], ["VisitPlanogramsScreen.tsx", 1]])("%s", (file, count) => {
    const own = cameras.filter((camera) => camera.file === file)
    expect(own).toHaveLength(count as number)
    for (const camera of own) expect(camera.props).toContain("watermark={visitPhotoWatermark(")
  })

  it("leaves out only the document cameras, which must not record a place", () => {
    const without = cameras.filter((camera) => !camera.props.includes("watermark=")).map((camera) => camera.file)
    expect(without.sort()).toEqual(["AttendanceRequestsScreen.tsx", "KabinetFileBody.tsx"])
  })
})

describe("the context", () => {
  const visit = { id: "visit-1", customer: { id: "store-1", name: "Market", address: "Street 1" } }

  beforeEach(() => {
    mockApi.currentAgent = { id: "agent-1", name: "Elvin", code: "A7", role: "AGENT" }
    mockLocation.lastKnownPosition = null
    mockRead.mockReset()
  })

  it("names the agent, the visit, the client and the place", async () => {
    mockRead.mockResolvedValue({ latitude: 40.4, longitude: 49.8 })
    const context = visitPhotoWatermark(visit)!
    expect(context).toMatchObject({
      agent: { id: "agent-1", name: "Elvin", code: "A7" },
      visit: { id: "visit-1" },
      customer: { id: "store-1", name: "Market" },
    })
    await expect(context.getLocation()).resolves.toEqual({ latitude: 40.4, longitude: 49.8 })
  })

  it("does not lose the photo without a fix, and offers the last position as read at the shot", async () => {
    mockRead.mockRejectedValue(new Error("timeout"))
    const context = visitPhotoWatermark(visit)!
    await expect(context.getLocation()).resolves.toBeNull()
    expect(context.getLastKnownLocation!()).toBeNull()
    mockLocation.lastKnownPosition = { latitude: 40.1, longitude: 49.9, accuracy: 20, timestamp: 1_000 }
    expect(context.getLastKnownLocation!()).toEqual({ latitude: 40.1, longitude: 49.9, capturedAt: new Date(1_000) })
  })

  it("keeps a screen's own way of reading the position", () => {
    const own = jest.fn()
    expect(visitPhotoWatermark(visit, own)!.getLocation).toBe(own)
  })

  it("writes nothing without a visit or an agent", () => {
    expect(visitPhotoWatermark(null)).toBeUndefined()
    mockApi.currentAgent = null
    expect(visitPhotoWatermark(visit)).toBeUndefined()
  })
})
