import fs from "fs"
import path from "path"
import { SHUTTER_GPS_WAIT_MS, locationForShot, readPositionAhead } from "../../src/components/photo-capture-location"

/**
 * Zeytun, 2026-12-30: after «Foto çək» the shutter span for about ten seconds
 * in the office. The shot waited for a new GPS fix for the watermark, up to
 * 10 s; indoors the phone is slow to give one.
 */
describe("the position a visit photo waits for", () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it("takes a reading that comes in time", async () => {
    const shot = locationForShot(() => Promise.resolve({ latitude: 40.4, longitude: 49.8 }))
    await expect(shot).resolves.toEqual({ latitude: 40.4, longitude: 49.8 })
  })

  it("does not keep the photo waiting for the satellites: a moment, then none", async () => {
    let settled = false
    const shot = locationForShot(() => new Promise(() => {})).then((place) => { settled = true; return place })
    jest.advanceTimersByTime(SHUTTER_GPS_WAIT_MS - 1)
    await Promise.resolve()
    expect(settled).toBe(false)
    jest.advanceTimersByTime(1)
    await expect(shot).resolves.toBeNull()
    expect(SHUTTER_GPS_WAIT_MS).toBeLessThanOrEqual(2_000)
  })

  it("never fails the shot when the reading fails", async () => {
    await expect(locationForShot(() => Promise.reject(new Error("no fix")))).resolves.toBeNull()
    await expect(locationForShot(() => { throw new Error("no module") })).resolves.toBeNull()
  })

  it("asks for the position as soon as the camera opens, and never throws", () => {
    const getLocation = jest.fn(() => Promise.resolve(null))
    readPositionAhead(getLocation)
    expect(getLocation).toHaveBeenCalledTimes(1)
    expect(() => readPositionAhead(() => { throw new Error("no module") })).not.toThrow()
    expect(() => readPositionAhead(undefined)).not.toThrow()
  })
})

describe("the camera screen", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../../src/components/PhotoCaptureModal.tsx"), "utf8")

  it("waits for the position only as long as locationForShot allows", () => {
    expect(source).toContain("watermark ? locationForShot(watermark.getLocation) : Promise.resolve(null)")
    expect(source).not.toContain("watermark?.getLocation() ??")
  })

  it("starts finding the position when it opens", () => {
    expect(source).toContain("readPositionAhead(watermark?.getLocation)")
  })
})
