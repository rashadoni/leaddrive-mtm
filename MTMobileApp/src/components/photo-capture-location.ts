type Place = { latitude: number; longitude: number }

/**
 * How long the shutter waits for a new GPS reading beyond the photo itself.
 *
 * Zeytun, 2026-12-30 (a video from the office): after «Foto çək» the shutter
 * span for about ten seconds. It was not the camera: the shot waited for a new
 * satellite fix for the watermark, up to 10 s, and indoors — a clinic, a
 * pharmacy hall — the phone is slow to give one. A fix the phone already has
 * is still taken at once (visit-position.ts); without one the photo is shown
 * after this wait and the watermark takes the position the tracking service
 * read in the last five minutes, or says the GPS was unavailable
 * (photo-watermark-pipeline.ts) — as it did when the reading timed out.
 */
export const SHUTTER_GPS_WAIT_MS = 1_500

/** The position for one shot: the reading if it comes in time, otherwise null. Never rejects. */
export function locationForShot(
  getLocation: () => Promise<Place | null>,
  waitMs: number = SHUTTER_GPS_WAIT_MS,
): Promise<Place | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (place: Place | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(place)
    }
    const timer = setTimeout(() => finish(null), waitMs)
    let reading: Promise<Place | null>
    try {
      reading = getLocation()
    } catch {
      finish(null)
      return
    }
    reading.then((place) => finish(place ?? null), () => finish(null))
  })
}

/**
 * Asks for the position as soon as the camera opens, so that by the time the
 * agent has aimed and pressed, a reading is usually there to take at once
 * (visit-position.ts keeps it). The answer itself is not used here.
 */
export function readPositionAhead(getLocation: (() => Promise<Place | null>) | undefined): void {
  if (!getLocation) return
  try {
    void getLocation().catch(() => null)
  } catch {
    // No location module (tests, a broken build): the shot simply has none.
  }
}
