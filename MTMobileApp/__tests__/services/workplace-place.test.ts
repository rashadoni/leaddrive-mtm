import {
  candidateDistanceMeters,
  chosenNewPlace,
  currentWorkplace,
  doctorPlaceFields,
  EMPTY_WORKPLACE_PLACE_CHOICE,
  endsOldByDefault,
  HERE_POINT_MAX_AGE_MS,
  latestReading,
  requesterPointOf,
  toWorkplacePlaceCandidate,
  toWorkplacePlaceCandidates,
  workplaceMoveBody,
  workplaceMoveProblem,
  workplacePlaceProblem,
  workplaceRequestFailure,
  type WorkplacePlaceChoice,
} from "../../src/services/workplace-place"
import type { RouteContactDetail } from "../../src/services/route-contact-detail"

/**
 * «İş yerini dəyiş» and «Yeni həkim — harada işləyir» (owner 2026-12-02:
 * «там должен быть список, улица, локация тут или… выбор из существующих»).
 * What the agent may send and exactly what goes to the server.
 */
const NOW = Date.parse("2026-12-02T09:00:00.000Z")
const north = (latitude: number, meters: number) => latitude + meters / 111_195

const detail: RouteContactDetail = {
  id: "c1",
  name: "Kərimova Vüsalə",
  updatedAt: "2026-12-01T08:00:00.000Z",
  specialty: "Oftalmoloq",
  workplaces: [{ id: "w1", customerId: "k34", name: "34 saylı Şəhər Poliklinikası", isPrimary: true }],
}
const twoPlaces: RouteContactDetail = {
  ...detail,
  workplaces: [
    { id: "w2", customerId: "k7", name: "7 saylı Poliklinika", isPrimary: false },
    { id: "w1", customerId: "k34", name: "34 saylı Şəhər Poliklinikası", isPrimary: true },
  ],
}
const MILLI = { id: "k99", name: "Zərifə Əliyeva adına Milli Oftalmologiya Mərkəzi", area: "Binəqədi", address: "Cavadxan küç. 32/15", latitude: 40.42, longitude: 49.83 }
const fix = (over: Partial<{ latitude: number; longitude: number; accuracy: number; timestamp: number }> = {}) => ({
  latitude: 40.4093, longitude: 49.8671, accuracy: 8, timestamp: NOW - 20_000, ...over,
})
const choice = (over: Partial<WorkplacePlaceChoice>): WorkplacePlaceChoice => ({ ...EMPTY_WORKPLACE_PLACE_CHOICE, ...over })
const REASON = "Həkim yeni iş yerinə keçib"

describe("the clinics of the base the agent may pick", () => {
  it("keeps the name, the district, the street and the point — nothing of the broad organisation row", () => {
    const raw = {
      id: "k99", name: " Zərifə Əliyeva adına Milli Oftalmologiya Mərkəzi ", objectType: "CLINIC", cityDistrict: "Binəqədi",
      district: "Bakı", city: "Bakı", address: "Cavadxan küç. 32/15", latitude: 40.42, longitude: "49.83",
      managingManager: { name: "X" }, agentAssignments: [{ agent: { name: "Y" } }], phone: "+994",
    }
    expect(toWorkplacePlaceCandidate(raw)).toEqual(MILLI)
  })

  it("names the district, else the city", () => {
    expect(toWorkplacePlaceCandidate({ id: "a", name: "A", district: "Nəsimi", city: "Bakı" })?.area).toBe("Nəsimi")
    expect(toWorkplacePlaceCandidate({ id: "a", name: "A", city: "Gəncə" })?.area).toBe("Gəncə")
  })

  it("leaves out doctors, rows without a name, repeats, and a point at 0,0", () => {
    expect(toWorkplacePlaceCandidate({ id: "d", name: "Dr", objectType: "DOCTOR" })).toBeNull()
    expect(toWorkplacePlaceCandidate({ id: "x", name: "  " })).toBeNull()
    expect(toWorkplacePlaceCandidate({ id: "z", name: "Z", latitude: 0, longitude: 0 })).toEqual({ id: "z", name: "Z", area: undefined, address: undefined })
    expect(toWorkplacePlaceCandidates([{ id: "a", name: "A" }, { id: "a", name: "A again" }, null, { id: "b", name: "B" }]).map((row) => row.id)).toEqual(["a", "b"])
    expect(toWorkplacePlaceCandidates(undefined)).toEqual([])
  })

  it("says how far a clinic is only when both points are known", () => {
    const here = { latitude: 40.4, longitude: 49.83 }
    const near = { id: "n", name: "N", latitude: north(40.4, 1_200), longitude: 49.83 }
    expect(Math.round(candidateDistanceMeters(near, here)!)).toBe(1_200)
    expect(candidateDistanceMeters({ id: "n", name: "N" }, here)).toBeNull()
    expect(candidateDistanceMeters(near, null)).toBeNull()
  })
})

describe("what stops the place from being sent", () => {
  it("asks for a way first, then what that way needs", () => {
    expect(workplacePlaceProblem(EMPTY_WORKPLACE_PLACE_CHOICE, NOW)).toBe("option")
    expect(workplacePlaceProblem(choice({ option: "list" }), NOW)).toBe("pick")
    expect(workplacePlaceProblem(choice({ option: "list", picked: MILLI }), NOW)).toBeNull()
    expect(workplacePlaceProblem(choice({ option: "address", name: "G", address: "Nizami 41" }), NOW)).toBe("name")
    expect(workplacePlaceProblem(choice({ option: "address", name: "Göz Mərkəzi", address: "  " }), NOW)).toBe("address")
    expect(workplacePlaceProblem(choice({ option: "address", name: "Göz Mərkəzi", address: "Nizami 41" }), NOW)).toBeNull()
  })

  it("puts «Buradayam» only at a fresh and precise point", () => {
    expect(workplacePlaceProblem(choice({ option: "here", hereName: "Göz Mərkəzi «Nur»" }), NOW)).toBe("herePoint")
    expect(workplacePlaceProblem(choice({ option: "here", hereName: "Nur", herePoint: fix({ timestamp: NOW - HERE_POINT_MAX_AGE_MS - 1 }) }), NOW)).toBe("herePoint")
    expect(workplacePlaceProblem(choice({ option: "here", hereName: "Nur", herePoint: fix({ accuracy: 450 }) }), NOW)).toBe("herePointRough")
    expect(workplacePlaceProblem(choice({ option: "here", hereName: "N", herePoint: fix() }), NOW)).toBe("name")
    expect(workplacePlaceProblem(choice({ option: "here", hereName: "Nur", herePoint: fix() }), NOW)).toBeNull()
  })

  it("is the new place as the request names it", () => {
    expect(chosenNewPlace(choice({ option: "address", name: " Göz Mərkəzi ", address: " Nizami 41 " }))).toEqual({ name: "Göz Mərkəzi", address: "Nizami 41" })
    expect(chosenNewPlace(choice({ option: "here", hereName: "Nur", herePoint: fix() }))).toEqual({ name: "Nur", latitude: 40.4093, longitude: 49.8671 })
    expect(chosenNewPlace(choice({ option: "list", picked: MILLI }))).toBeNull()
  })
})

describe("the agent's own point beside the request", () => {
  it("goes only from a recent fix, with its accuracy in whole metres", () => {
    expect(requesterPointOf(fix({ accuracy: 8.4 }), NOW)).toEqual({ latitude: 40.4093, longitude: 49.8671, accuracy: 8 })
    expect(requesterPointOf(fix({ timestamp: NOW - 11 * 60 * 1000 }), NOW)).toBeNull()
    expect(requesterPointOf(fix({ latitude: 0, longitude: 0 }), NOW)).toBeNull()
    expect(requesterPointOf(null, NOW)).toBeNull()
    const { accuracy: _dropped, ...noAccuracy } = fix()
    expect(requesterPointOf(noAccuracy as any, NOW)).toEqual({ latitude: 40.4093, longitude: 49.8671 })
  })

  it("is the newest reading the phone has", () => {
    const older = fix({ timestamp: NOW - 90_000, latitude: 40.1 })
    const newer = fix({ timestamp: NOW - 5_000, latitude: 40.2 })
    expect(latestReading(older, newer)?.latitude).toBe(40.2)
    expect(latestReading(null, older)?.latitude).toBe(40.1)
    expect(latestReading(null, undefined)).toBeNull()
  })
})

describe("«İş yerini dəyiş» — the request the manager approves", () => {
  it("starts with «Köhnə yerdə artıq işləmir» ticked only for a doctor of one place", () => {
    expect(endsOldByDefault(detail)).toBe(true)
    expect(endsOldByDefault(twoPlaces)).toBe(false)
    expect(endsOldByDefault({ workplaces: [] })).toBe(false)
    expect(currentWorkplace(twoPlaces)?.id).toBe("w1")
    expect(currentWorkplace({ workplaces: [] })).toBeNull()
  })

  it("sends a clinic of the base by id, closes the old workplace and keeps the new one primary", () => {
    expect(workplaceMoveBody({
      idempotencyKey: "workplace-move-1",
      detail,
      choice: choice({ option: "list", picked: MILLI }),
      endOld: true,
      reason: ` ${REASON} `,
      requester: { latitude: 40.4093, longitude: 49.8671, accuracy: 8 },
    })).toEqual({
      kind: "WORKPLACE_UPSERT",
      idempotencyKey: "workplace-move-1",
      reason: REASON,
      expectedContactUpdatedAt: "2026-12-01T08:00:00.000Z",
      payload: {
        customerId: "k99",
        endWorkplaceId: "w1",
        isPrimary: true,
        requesterPoint: { latitude: 40.4093, longitude: 49.8671, accuracy: 8 },
      },
    })
  })

  it("sends a new place by its street, and closes nothing when the doctor still works at the old one", () => {
    expect(workplaceMoveBody({
      idempotencyKey: "workplace-move-2",
      detail,
      choice: choice({ option: "address", name: "Göz Mərkəzi «Nur»", address: "Nizami küç. 41" }),
      endOld: false,
      reason: REASON,
      requester: null,
    }).payload).toEqual({ newPlace: { name: "Göz Mərkəzi «Nur»", address: "Nizami küç. 41" } })
  })

  it("sends «Buradayam» as the point of the new place, with the agent's point beside it", () => {
    const body = workplaceMoveBody({
      idempotencyKey: "workplace-move-3",
      detail: twoPlaces,
      choice: choice({ option: "here", hereName: "Nur", herePoint: fix() }),
      endOld: true,
      reason: REASON,
      requester: { latitude: 40.4093, longitude: 49.8671, accuracy: 8 },
    })
    expect(body.payload).toEqual({
      newPlace: { name: "Nur", latitude: 40.4093, longitude: 49.8671 },
      endWorkplaceId: "w1",
      isPrimary: true,
      requesterPoint: { latitude: 40.4093, longitude: 49.8671, accuracy: 8 },
    })
    // Exactly one of a clinic of the base and a new place, always.
    expect("customerId" in body.payload).toBe(false)
  })

  it("does not make the new place primary when another workplace stays primary", () => {
    const payload = workplaceMoveBody({
      idempotencyKey: "k", detail: twoPlaces, choice: choice({ option: "list", picked: MILLI }), endOld: false, reason: REASON, requester: null,
    }).payload
    expect(payload).toEqual({ customerId: "k99" })
  })

  it("makes the place primary for a doctor who had no workplace", () => {
    const payload = workplaceMoveBody({
      idempotencyKey: "k", detail: { ...detail, workplaces: [] }, choice: choice({ option: "list", picked: MILLI }), endOld: true, reason: REASON, requester: null,
    }).payload
    expect(payload).toEqual({ customerId: "k99", isPrimary: true })
  })

  it("names what stops it: the place, a place he already works at, the reason, a card the server never stamped", () => {
    expect(workplaceMoveProblem(detail, EMPTY_WORKPLACE_PLACE_CHOICE, REASON, NOW)).toBe("option")
    expect(workplaceMoveProblem(detail, choice({ option: "list", picked: { id: "k34", name: "34 saylı" } }), REASON, NOW)).toBe("samePlace")
    expect(workplaceMoveProblem(detail, choice({ option: "list", picked: MILLI }), " ok ", NOW)).toBe("reason")
    expect(workplaceMoveProblem({ ...detail, updatedAt: undefined }, choice({ option: "list", picked: MILLI }), REASON, NOW)).toBe("notStored")
    expect(workplaceMoveProblem(detail, choice({ option: "list", picked: MILLI }), REASON, NOW)).toBeNull()
  })
})

describe("the server's refusal, in what the agent can do", () => {
  const refusal = (code?: string, status?: number) => Object.assign(new Error("refused"), { code, status })
  it("says each one", () => {
    expect(workplaceRequestFailure(refusal("MTM_WORKPLACE_REFERENCE_INVALID", 400))).toBe("invalidPlace")
    expect(workplaceRequestFailure(refusal("MTM_CONTACT_CONFLICT", 409))).toBe("stale")
    expect(workplaceRequestFailure(refusal("MTM_AGENT_PERMISSION_DISABLED", 403))).toBe("disabled")
    expect(workplaceRequestFailure(refusal(undefined, 403))).toBe("disabled")
    expect(workplaceRequestFailure(refusal("MTM_IDEMPOTENCY_CONFLICT", 409))).toBe("keyReused")
    expect(workplaceRequestFailure(refusal("MTM_CONTACT_CREATE_IDEMPOTENCY_MISMATCH", 409))).toBe("keyReused")
    expect(workplaceRequestFailure(new Error("REQUEST_TIMEOUT"))).toBe("offline")
    expect(workplaceRequestFailure(new Error("Network request failed"))).toBe("offline")
    expect(workplaceRequestFailure(new Error("SERVER_INVALID_RESPONSE_500"))).toBe("failed")
    expect(workplaceRequestFailure(undefined)).toBe("failed")
  })
})

describe("«Yeni həkim» — where the new doctor works", () => {
  const agent = { latitude: 40.4093, longitude: 49.8671, accuracy: 8 }

  it("sends a clinic of the base by id, with its own name for a server that reads only the name", () => {
    expect(doctorPlaceFields(choice({ option: "list", picked: MILLI }), agent)).toEqual({
      clinicName: MILLI.name,
      address: "Cavadxan küç. 32/15",
      customerId: "k99",
      requesterLatitude: 40.4093,
      requesterLongitude: 49.8671,
    })
  })

  it("never sends a place point with a clinic of the base: it has its own", () => {
    const fields = doctorPlaceFields(choice({ option: "list", picked: MILLI, herePoint: fix() }), null)
    expect(fields).toEqual({ clinicName: MILLI.name, address: "Cavadxan küç. 32/15", customerId: "k99" })
  })

  it("sends a new place by its street", () => {
    expect(doctorPlaceFields(choice({ option: "address", name: "Göz Mərkəzi", address: "Nizami küç. 41" }), null))
      .toEqual({ clinicName: "Göz Mərkəzi", address: "Nizami küç. 41" })
  })

  it("sends «Buradayam» as the place's point, both coordinates together", () => {
    expect(doctorPlaceFields(choice({ option: "here", hereName: "Göz Mərkəzi «Nur»", herePoint: fix() }), agent)).toEqual({
      clinicName: "Göz Mərkəzi «Nur»",
      address: null,
      placeLatitude: 40.4093,
      placeLongitude: 49.8671,
      requesterLatitude: 40.4093,
      requesterLongitude: 49.8671,
    })
  })
})
