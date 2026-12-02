import {
  APPROVAL_NEAR_PLACE_METERS,
  approvalDistanceTone,
  toApprovals,
  toDoctorRequestApprovals,
} from "../../src/services/manager-approvals"
import { mobileResources } from "../../src/i18n/mobile-resources"

/**
 * «Təsdiqlər — было → стало» (owner-approved mockup 2026-12-02): the manager
 * sees where the doctor was, where he goes, and how far the agent's phone was
 * from the new place. An older server sends none of it, and the card is the
 * one it always was.
 */
const workplaceRow = (workplace: unknown) => ({
  id: "cc1",
  kind: "WORKPLACE_UPSERT",
  reason: "Həkim yeni iş yerinə keçib",
  submittedAt: "2026-12-02T07:05:00.000Z",
  payload: { customerId: "k99", endWorkplaceId: "w1" },
  contact: { displayName: "Kərimova Vüsalə" },
  requestedByAgent: { name: "Elnur Dostuyev" },
  ...(workplace === undefined ? {} : { workplace }),
})

describe("a doctor's workplace request", () => {
  it("reads «Köhnə → Yeni», the agent's point and the distance", () => {
    const [item] = toApprovals({
      contactChanges: [workplaceRow({
        from: { name: "34 saylı Şəhər Poliklinikası", address: null, latitude: 40.39, longitude: 49.84, isNew: false },
        to: { name: "Zərifə Əliyeva adına Milli Oftalmologiya Mərkəzi", address: "Cavadxan küç. 32/15", latitude: 40.42, longitude: 49.83, isNew: false },
        requester: { latitude: 40.4202, longitude: 49.8301, accuracy: 8 },
        requesterToNewMeters: 30,
      })],
    }).contactChanges
    expect(item).toMatchObject({
      id: "cc1",
      agentName: "Elnur Dostuyev",
      subject: "Kərimova Vüsalə",
      submittedAt: "2026-12-02T07:05:00.000Z",
      move: {
        kind: "workplace",
        from: { name: "34 saylı Şəhər Poliklinikası", address: null, latitude: 40.39, longitude: 49.84, isNew: false },
        to: { name: "Zərifə Əliyeva adına Milli Oftalmologiya Mərkəzi", address: "Cavadxan küç. 32/15", isNew: false },
        requester: { latitude: 40.4202, longitude: 49.8301, accuracy: 8 },
        requesterMeters: 30,
      },
    })
  })

  it("marks a new place, and keeps a place without a point off the map", () => {
    const [item] = toApprovals({
      contactChanges: [workplaceRow({
        from: null,
        to: { name: "Göz Mərkəzi «Nur»", address: "Nizami küç. 41", latitude: null, longitude: null, isNew: true },
        requester: null,
        requesterToNewMeters: null,
      })],
    }).contactChanges
    expect(item.move).toEqual({
      kind: "workplace",
      from: null,
      to: { name: "Göz Mərkəzi «Nur»", address: "Nizami küç. 41", latitude: null, longitude: null, isNew: true },
      requester: null,
      requesterMeters: null,
    })
  })

  it("is the card it always was from a server that sends no view", () => {
    const [item] = toApprovals({ contactChanges: [workplaceRow(undefined)] }).contactChanges
    expect(item.move).toBeUndefined()
    expect(item.subject).toBeUndefined()
    expect(item.primary).toBe("Kərimova Vüsalə · WORKPLACE_UPSERT")
    // Nor does a view on another kind of request change its card.
    const [other] = toApprovals({ contactChanges: [{ ...workplaceRow({ to: { name: "X" } }), kind: "CONTACT_UPDATE" }] }).contactChanges
    expect(other.move).toBeUndefined()
  })
})

describe("a new doctor's place", () => {
  const request = (over: Record<string, unknown>) => ({
    id: "d1", status: "SUBMITTED", displayName: "Əliyeva Nərmin", specialtyName: "Oftalmoloq", clinicName: "Göz Mərkəzi «Nur»",
    submittedAt: "2026-12-02T07:20:00.000Z", requestedByAgent: { name: "Güllü Məmmədli" }, ...over,
  })

  it("reads the place and how far the agent was from it", () => {
    const [item] = toDoctorRequestApprovals({
      requests: [request({
        place: { name: "Göz Mərkəzi «Nur»", address: null, latitude: 40.4093, longitude: 49.8671, isNew: true },
        requesterLatitude: 40.4094, requesterLongitude: 49.8671, requesterToPlaceMeters: 11.4,
      })],
    })
    expect(item.move).toEqual({
      kind: "newDoctor",
      to: { name: "Göz Mərkəzi «Nur»", address: null, latitude: 40.4093, longitude: 49.8671, isNew: true },
      from: null,
      requester: { latitude: 40.4094, longitude: 49.8671, accuracy: null },
      requesterMeters: 11,
    })
  })

  it("reads a clinic of the base as not new", () => {
    const [item] = toDoctorRequestApprovals({
      requests: [request({ place: { name: "Milli Oftalmologiya Mərkəzi", address: "Cavadxan küç. 32/15", latitude: 40.42, longitude: 49.83, isNew: false }, requesterToPlaceMeters: null })],
    })
    expect(item.move?.to?.isNew).toBe(false)
    expect(item.move?.requesterMeters).toBeNull()
  })

  it("is the card it always was from an older server", () => {
    const [item] = toDoctorRequestApprovals({ requests: [request({})] })
    expect(item.move).toBeUndefined()
  })
})

describe("the distance line", () => {
  it("is green up to the near limit and amber beyond", () => {
    expect(APPROVAL_NEAR_PLACE_METERS).toBe(300)
    expect(approvalDistanceTone(30)).toBe("near")
    expect(approvalDistanceTone(300)).toBe("near")
    expect(approvalDistanceTone(301)).toBe("far")
  })
})

describe("the words of the cards", () => {
  it.each([["en"], ["ru"], ["az"]])("exist in %s", (lang) => {
    const resources = (mobileResources as Record<string, Record<string, Record<string, unknown>>>)[lang]
    for (const key of ["moveTitle", "newDoctorTitle", "old", "new", "closes", "newPlace", "newPlaceLine", "basePlaceLine", "byPoint", "distance", "mapOld", "mapNew", "mapAgent", "mapAgentPlain", "unitM", "unitKm"]) {
      expect(typeof resources.workplaceApproval[key]).toBe("string")
    }
    expect(resources.workplaceApproval.distance as string).toContain("{{distance}}")
  })

  it("say the mockup's words in Azerbaijani", () => {
    const az = (mobileResources as any).az.workplaceApproval
    expect(az.moveTitle).toBe("Həkim iş yerini dəyişir")
    expect(az.old).toBe("Köhnə")
    expect(az.closes).toBe("bağlanacaq")
    expect(az.distance).toBe("Təklif göndəriləndə agent yeni yerdən {{distance}} məsafədə idi.")
  })
})
