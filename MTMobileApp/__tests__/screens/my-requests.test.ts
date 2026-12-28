/**
 * «Sorğularım» (owner 2026-12-28): the server's rows read defensively and the
 * line under each request, in the app's words.
 */
import { myRequestCopy, myRequestLine, toMyRequest } from "../../src/screens/more/my-requests"

const row = {
  id: "ch-1", kind: "workplace", source: "contact-change", subkind: "WORKPLACE_UPSERT", subject: "Rəna Misalova",
  specialty: "Nevroloq", place: null, from: "Köhnə Klinika", to: "Yeni Klinika", note: "Klinikanı dəyişib",
  routeDate: null, submittedAt: "2026-12-19T09:00:00.000Z", status: "REJECTED", reviewedAt: "2026-12-20T09:00:00.000Z",
  decisionComment: "Belə klinika yoxdur",
}

describe("«Sorğularım»", () => {
  it("reads a request and names what it asks", () => {
    const request = toMyRequest(row)!
    expect(request.decisionComment).toBe("Belə klinika yoxdur")
    expect(myRequestLine(request, myRequestCopy("az"))).toBe("Köhnə Klinika → Yeni Klinika")
    expect(myRequestLine({ ...request, subkind: "WORKPLACE_END" }, myRequestCopy("ru"))).toBe("Врач ушёл с этого места работы")
    expect(myRequestLine({ ...request, kind: "doctor", place: "Nümunə Klinikası" }, myRequestCopy("az"))).toBe("Nevroloq · Nümunə Klinikası")
  })

  it("drops a row it cannot read instead of drawing it half", () => {
    expect(toMyRequest({ ...row, kind: "SOMETHING" })).toBeNull()
    expect(toMyRequest({ ...row, id: "" })).toBeNull()
    expect(toMyRequest(null)).toBeNull()
  })

  it("speaks the three languages, Azerbaijani when the language is unknown", () => {
    expect(myRequestCopy("az").title).toBe("Sorğularım")
    expect(myRequestCopy("ru-RU").title).toBe("Мои запросы")
    expect(myRequestCopy("en").status.APPROVED).toBe("Approved")
    expect(myRequestCopy(undefined).title).toBe("Sorğularım")
  })
})
