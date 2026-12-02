import type { RouteContactDetail, RouteContactWorkplace } from "./route-contact-detail"
import {
  LOCATION_FIX_MAX_ACCURACY_METERS,
  locationFixDistanceMeters,
  type LocationFixPoint,
  type LocationFixReading,
} from "../screens/base/organization-location-fix-model"

/**
 * Where a doctor works, as the agent names it (owner 2026-12-02: «при выборе
 * врача нет момента если например врач ушёл с какого-то места работы на
 * другую… Там должен быть список, улица, локация тут или… а ещё выбор из
 * существующих»; mockup approved). Three ways, the same for a doctor who moved
 * and for a new doctor:
 *
 *  - «Siyahıdan seç» — a clinic of the base the agent can see;
 *  - «Yeni yer — ünvanla» — a name and a street; the manager adds the place;
 *  - «Buradayam» — a name and the point where the phone stands now.
 *
 * Nothing here changes the base: an agent files a request and a manager
 * approves it. The rules and the request bodies are kept free of React Native
 * so they are tested on their own.
 */

export type WorkplacePlaceOption = "list" | "address" | "here"
export const WORKPLACE_PLACE_OPTIONS: readonly WorkplacePlaceOption[] = ["list", "address", "here"]

/** The server's limits (leaddrive-v2 `ContactNewPlaceSchema`, new-doctor `clinicName`). */
export const PLACE_NAME_MIN = 2
export const PLACE_NAME_MAX = 200
export const PLACE_ADDRESS_MIN = 3
export const PLACE_ADDRESS_MAX = 500
/** The server's minimum for the agent's explanation of a change request. */
export const WORKPLACE_MOVE_REASON_MIN = 3
export const WORKPLACE_MOVE_REASON_MAX = 1000
/**
 * How old a fix may be and still say where the agent stands. «Buradayam» puts
 * the new place there, so it is read when the agent picks it; the agent's own
 * point beside any request is only for the manager's eyes.
 */
export const HERE_POINT_MAX_AGE_MS = 10 * 60 * 1000
export const REQUESTER_POINT_MAX_AGE_MS = 10 * 60 * 1000

/** A clinic of the base the agent may pick. */
export interface WorkplacePlaceCandidate {
  id: string
  name: string
  /** District, or the city when the base names no district. */
  area?: string
  address?: string
  latitude?: number
  longitude?: number
}

function text(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  const trimmed = String(value).trim()
  return trimmed || undefined
}

function coordinate(value: unknown, limit: number): number | undefined {
  if (value === null || value === undefined || value === "") return undefined
  const number = Number(value)
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : undefined
}

/**
 * One row of the organisation search, narrowed to what the list shows. A
 * doctor is not a workplace (the server refuses it), and a row without a
 * name or an id is nothing to pick.
 */
export function toWorkplacePlaceCandidate(raw: any): WorkplacePlaceCandidate | null {
  const id = text(raw?.id)
  const name = text(raw?.name)
  if (!id || !name) return null
  if (text(raw?.objectType)?.toUpperCase() === "DOCTOR") return null
  const latitude = coordinate(raw?.latitude, 90)
  const longitude = coordinate(raw?.longitude, 180)
  const located = latitude !== undefined && longitude !== undefined && !(latitude === 0 && longitude === 0)
  return {
    id,
    name,
    area: text(raw?.cityDistrict) ?? text(raw?.district) ?? text(raw?.city),
    address: text(raw?.address),
    ...(located ? { latitude, longitude } : {}),
  }
}

export function toWorkplacePlaceCandidates(rows: unknown): WorkplacePlaceCandidate[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  const out: WorkplacePlaceCandidate[] = []
  for (const row of rows) {
    const candidate = toWorkplacePlaceCandidate(row)
    if (candidate && !seen.has(candidate.id)) {
      seen.add(candidate.id)
      out.push(candidate)
    }
  }
  return out
}

/** How far the clinic is from the phone; null when either point is unknown. */
export function candidateDistanceMeters(candidate: WorkplacePlaceCandidate, here: LocationFixPoint | null): number | null {
  if (!here || candidate.latitude === undefined || candidate.longitude === undefined) return null
  return locationFixDistanceMeters(here, { latitude: candidate.latitude, longitude: candidate.longitude })
}

/** What the agent chose so far, on any of the three options. */
export interface WorkplacePlaceChoice {
  option: WorkplacePlaceOption | null
  /** «Siyahıdan seç» */
  picked: WorkplacePlaceCandidate | null
  /** «Yeni yer — ünvanla» */
  name: string
  address: string
  /** «Buradayam» */
  hereName: string
  herePoint: LocationFixReading | null
}

export const EMPTY_WORKPLACE_PLACE_CHOICE: WorkplacePlaceChoice = {
  option: null,
  picked: null,
  name: "",
  address: "",
  hereName: "",
  herePoint: null,
}

export type WorkplacePlaceProblem =
  | "option"
  | "pick"
  | "name"
  | "address"
  | "herePoint"
  | "herePointRough"

function fresh(reading: { timestamp: number } | null, now: number, maxAgeMs: number): boolean {
  return !!reading && Number.isFinite(reading.timestamp) && now - reading.timestamp <= maxAgeMs && reading.timestamp - now <= 60_000
}

/** What keeps the place from being sent, most useful first; null when it can go. */
export function workplacePlaceProblem(choice: WorkplacePlaceChoice, now: number): WorkplacePlaceProblem | null {
  if (!choice.option) return "option"
  if (choice.option === "list") return choice.picked ? null : "pick"
  if (choice.option === "address") {
    if (choice.name.trim().length < PLACE_NAME_MIN) return "name"
    if (choice.address.trim().length < PLACE_ADDRESS_MIN) return "address"
    return null
  }
  if (choice.hereName.trim().length < PLACE_NAME_MIN) return "name"
  if (!choice.herePoint || !fresh(choice.herePoint, now, HERE_POINT_MAX_AGE_MS)) return "herePoint"
  if (typeof choice.herePoint.accuracy === "number" && choice.herePoint.accuracy > LOCATION_FIX_MAX_ACCURACY_METERS) return "herePointRough"
  return null
}

export interface RequesterPoint {
  latitude: number
  longitude: number
  accuracy?: number
}

/**
 * Where the phone stood when the agent sent the request — for the manager,
 * who sees how far it was from the new place. Only a recent fix: an hour-old
 * point says where the agent was, not where he is.
 */
export function requesterPointOf(reading: LocationFixReading | null, now: number): RequesterPoint | null {
  if (!reading || !fresh(reading, now, REQUESTER_POINT_MAX_AGE_MS)) return null
  if (!Number.isFinite(reading.latitude) || !Number.isFinite(reading.longitude)) return null
  if (Math.abs(reading.latitude) > 90 || Math.abs(reading.longitude) > 180) return null
  if (reading.latitude === 0 && reading.longitude === 0) return null
  const accuracy = typeof reading.accuracy === "number" && Number.isFinite(reading.accuracy) && reading.accuracy >= 0 && reading.accuracy <= 100_000
    ? Math.round(reading.accuracy)
    : undefined
  return { latitude: reading.latitude, longitude: reading.longitude, ...(accuracy !== undefined ? { accuracy } : {}) }
}

/** The newest of the phone's readings, so a «Buradayam» fix also serves as the agent's point. */
export function latestReading(...readings: Array<LocationFixReading | null | undefined>): LocationFixReading | null {
  return readings.reduce<LocationFixReading | null>((best, reading) => (
    reading && (!best || reading.timestamp > best.timestamp) ? reading : best
  ), null)
}

export interface WorkplaceNewPlace {
  name: string
  address?: string
  latitude?: number
  longitude?: number
}

/** The place that is not in the base yet, as the request names it; null for a clinic of the base. */
export function chosenNewPlace(choice: WorkplacePlaceChoice): WorkplaceNewPlace | null {
  if (choice.option === "address") {
    return { name: choice.name.trim().slice(0, PLACE_NAME_MAX), address: choice.address.trim().slice(0, PLACE_ADDRESS_MAX) }
  }
  if (choice.option === "here" && choice.herePoint) {
    return { name: choice.hereName.trim().slice(0, PLACE_NAME_MAX), latitude: choice.herePoint.latitude, longitude: choice.herePoint.longitude }
  }
  return null
}

// --- The doctor moved: WORKPLACE_UPSERT -------------------------------------

/** Where the doctor works now: the primary workplace, or the first one. */
export function currentWorkplace(detail: Pick<RouteContactDetail, "workplaces">): RouteContactWorkplace | null {
  return detail.workplaces.find((workplace) => workplace.isPrimary) ?? detail.workplaces[0] ?? null
}

/** «Köhnə yerdə artıq işləmir» starts ticked when the doctor works at one place only. */
export function endsOldByDefault(detail: Pick<RouteContactDetail, "workplaces">): boolean {
  return detail.workplaces.length === 1
}

export type WorkplaceMoveProblem = WorkplacePlaceProblem | "samePlace" | "reason" | "notStored"

export function workplaceMoveProblem(
  detail: Pick<RouteContactDetail, "workplaces" | "updatedAt">,
  choice: WorkplacePlaceChoice,
  reason: string,
  now: number,
): WorkplaceMoveProblem | null {
  if (!detail.updatedAt) return "notStored"
  const place = workplacePlaceProblem(choice, now)
  if (place) return place
  if (choice.option === "list" && choice.picked
    && detail.workplaces.some((workplace) => workplace.customerId === choice.picked?.id)) return "samePlace"
  if (reason.trim().length < WORKPLACE_MOVE_REASON_MIN) return "reason"
  return null
}

export interface WorkplaceMovePayload {
  customerId?: string
  newPlace?: WorkplaceNewPlace
  endWorkplaceId?: string
  isPrimary?: boolean
  requesterPoint?: RequesterPoint
}

export interface WorkplaceMoveBody {
  kind: "WORKPLACE_UPSERT"
  idempotencyKey: string
  reason: string
  expectedContactUpdatedAt: string
  payload: WorkplaceMovePayload
}

/**
 * The request to `POST /api/v1/mtm/contacts/:id/change-requests`: exactly one
 * of a clinic of the base or a new place; the old workplace closed by the same
 * decision when the agent says the doctor left it; the new place primary when
 * it takes the primary one's place or is the only one left.
 */
export function workplaceMoveBody(input: {
  idempotencyKey: string
  detail: Pick<RouteContactDetail, "workplaces" | "updatedAt">
  choice: WorkplacePlaceChoice
  endOld: boolean
  reason: string
  requester: RequesterPoint | null
}): WorkplaceMoveBody {
  const { detail, choice } = input
  const old = currentWorkplace(detail)
  const ending = input.endOld && old?.id ? old : null
  const remaining = detail.workplaces.length - (ending ? 1 : 0)
  const isPrimary = remaining === 0 || (ending?.isPrimary ?? false)
  const newPlace = chosenNewPlace(choice)
  const payload: WorkplaceMovePayload = {
    ...(choice.option === "list" && choice.picked ? { customerId: choice.picked.id } : {}),
    ...(choice.option !== "list" && newPlace ? { newPlace } : {}),
    ...(ending ? { endWorkplaceId: ending.id } : {}),
    ...(isPrimary ? { isPrimary: true } : {}),
    ...(input.requester ? { requesterPoint: input.requester } : {}),
  }
  return {
    kind: "WORKPLACE_UPSERT",
    idempotencyKey: input.idempotencyKey,
    reason: input.reason.trim().slice(0, WORKPLACE_MOVE_REASON_MAX),
    expectedContactUpdatedAt: detail.updatedAt ?? "",
    payload,
  }
}

export type WorkplaceRequestFailure = "invalidPlace" | "stale" | "disabled" | "keyReused" | "offline" | "failed"

/** The server's refusal, as the thing the agent can do about it. */
export function workplaceRequestFailure(error: unknown): WorkplaceRequestFailure {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined
  const status = error && typeof error === "object" ? (error as { status?: unknown }).status : undefined
  if (code === "MTM_WORKPLACE_REFERENCE_INVALID") return "invalidPlace"
  if (code === "MTM_CONTACT_CONFLICT") return "stale"
  if (code === "MTM_AGENT_PERMISSION_DISABLED") return "disabled"
  if (code === "MTM_IDEMPOTENCY_CONFLICT" || code === "MTM_CONTACT_CREATE_IDEMPOTENCY_MISMATCH") return "keyReused"
  if (status === 403) return "disabled"
  const message = error instanceof Error ? error.message : ""
  if (message === "REQUEST_TIMEOUT" || message === "Network request failed" || message === "ABORTED") return "offline"
  return "failed"
}

// --- A new doctor: contact-create-requests ----------------------------------

export interface DoctorPlaceFields {
  /** Always sent: a server before 3.12 reads only this and `address`. */
  clinicName: string
  address: string | null
  customerId?: string
  placeLatitude?: number
  placeLongitude?: number
  requesterLatitude?: number
  requesterLongitude?: number
}

/**
 * Where the new doctor works, as the fields of `POST
 * /api/v2/mtm/mobile/route-field/contact-create-requests`. A clinic of the base
 * goes by id (its own name rides along for older servers, and the server puts
 * the base's name and street in the request); a clinic of the base has its own
 * point, so no place point is sent with it.
 */
export function doctorPlaceFields(choice: WorkplacePlaceChoice, requester: RequesterPoint | null): DoctorPlaceFields {
  const agent = requester ? { requesterLatitude: requester.latitude, requesterLongitude: requester.longitude } : {}
  if (choice.option === "list" && choice.picked) {
    return { clinicName: choice.picked.name.slice(0, PLACE_NAME_MAX), address: choice.picked.address ?? null, customerId: choice.picked.id, ...agent }
  }
  const place = chosenNewPlace(choice)
  return {
    clinicName: place?.name ?? "",
    address: place?.address || null,
    ...(place?.latitude !== undefined && place.longitude !== undefined ? { placeLatitude: place.latitude, placeLongitude: place.longitude } : {}),
    ...agent,
  }
}
