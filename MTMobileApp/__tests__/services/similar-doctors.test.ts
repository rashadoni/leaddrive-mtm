import { similarDoctors } from "../../src/services/similar-doctors"

describe("«Bu həkim deyil?» — the similar doctors the phone shows", () => {
  it("keeps the name, specialty, clinics and whether he is already the agent's", () => {
    expect(similarDoctors([
      { id: "d-1", displayName: " Gülnarə Bazova ", specialtyName: "Nevroloq", clinics: ["Mərkəz", "", 7], mine: true, phone: "+994 must-not-project" },
      { id: "d-2", displayName: "Səbinə Özgəova", specialtyName: "  ", clinics: null, mine: "yes" },
    ])).toEqual([
      { id: "d-1", displayName: "Gülnarə Bazova", specialtyName: "Nevroloq", clinics: ["Mərkəz"], mine: true },
      { id: "d-2", displayName: "Səbinə Özgəova", specialtyName: null, clinics: [], mine: false },
    ])
  })

  it("leaves out what is not a doctor, and reads nothing from an older server", () => {
    expect(similarDoctors([{ id: "", displayName: "x" }, { id: "d", displayName: "" }, null])).toEqual([])
    expect(similarDoctors(undefined)).toEqual([])
  })
})
