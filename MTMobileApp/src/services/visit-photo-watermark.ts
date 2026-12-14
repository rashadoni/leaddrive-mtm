import type { WatermarkContext } from "../components/PhotoCaptureModal"
import { api } from "./api"
import { lastKnownPosition } from "./location"
import { readVisitPosition } from "./visit-position"

type VisitInProgress = { id: string; customer: { id: string; name: string } }

const readPosition: WatermarkContext["getLocation"] = () => readVisitPosition(10_000).catch(() => null)

/**
 * Who, where and when took a visit photo — written into the file itself, and
 * what the office checks it by. One for every screen with a visit camera:
 * «Marşrut», where most visits are run, opened its camera without it, so its
 * photos reached the office with no word of who took them or where.
 *
 * Undefined without a visit or an agent: nothing true to write.
 */
export function visitPhotoWatermark(
  visit: VisitInProgress | null,
  getLocation: WatermarkContext["getLocation"] = readPosition,
): WatermarkContext | undefined {
  const agent = api.currentAgent
  if (!agent || !visit) return undefined
  return {
    agent: { id: agent.id, name: agent.name, code: agent.code },
    visit: { id: visit.id },
    customer: visit.customer ? { id: visit.customer.id, name: visit.customer.name } : null,
    getLocation,
    getLastKnownLocation: () => lastKnownPosition
      ? {
          latitude: lastKnownPosition.latitude,
          longitude: lastKnownPosition.longitude,
          capturedAt: new Date(lastKnownPosition.timestamp),
        }
      : null,
  }
}
