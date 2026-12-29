import fs from "fs"
import path from "path"

const screen = fs.readFileSync(path.resolve(__dirname, "../../src/screens/base/DoctorCreateRequestScreen.tsx"), "utf8")
const contacts = fs.readFileSync(path.resolve(__dirname, "../../src/screens/base/RouteContactsList.android.tsx"), "utf8")
const api = fs.readFileSync(path.resolve(__dirname, "../../src/services/api.ts"), "utf8")

describe("mobile new doctor request", () => {
  it("collects the required doctor and clinic fields without creating a record directly", () => {
    for (const field of ["displayName", "specialtyName", "phone", "notes"]) {
      expect(screen).toContain(field)
    }
    expect(screen).toContain("submitDoctorCreateRequest")
  })

  // Zeytun via the owner, 2026-12-29: the doctor works from the moment he is sent; the manager checks him later.
  it("tells the agent the doctor is in his list at once, and asks first whether he is a doctor of the base", () => {
    expect(screen).toContain("Врач сразу появится в вашем списке")
    expect(screen).toContain("Həkim dərhal siyahınıza düşəcək")
    expect(screen).toContain("doctor.waiting === false ? copy.workingExisting : copy.working")
    expect(screen).toContain("if (similar === null && !existingContactId) {")
    expect(screen).toContain("onPress={() => void submit(doctor.id)}")
    expect(screen).toContain("...(existingContactId ? { existingContactId } : {}),")
    expect(api).toContain('this.request("/mobile/route-field/contact-create-requests/similar"')
    // Another name is another question.
    expect(screen).toContain('if (key === "displayName" || key === "phone" || key === "specialtyName") setSimilar(null)')
  })

  // Owner 2026-12-02: the clinic was free text, hence «7 pol» / «7 Pol» / «7 Nömrəli».
  it("asks where the doctor works the three ways, not as free text", () => {
    expect(screen).toContain("<WorkplacePlacePicker choice={place} onChange={setPlace} rough={rough} />")
    expect(screen).toContain("...doctorPlaceFields(place, sentRequester.current),")
    expect(screen).not.toContain('set("clinicName")')
    expect(screen).not.toContain('set("address")')
    expect(screen).toContain("workplacePlaceProblem(place, now)")
    expect(api).toContain("customerId?: string")
    expect(api).toContain("placeLatitude?: number")
    expect(api).toContain("requesterLatitude?: number")
  })

  // Owner 2026-12-09, Saida: typed «Ter», no «Terapevt» came.
  it("picks the specialty from the company's list, free text only without one", () => {
    expect(screen).toContain("state.data?.policies?.contactSpecialties")
    expect(screen).toContain("{specialtyList.length > 0 ? (")
    expect(screen).toContain("specialtySuggestions(list, value)")
    expect(screen).toContain("listedSpecialty(specialtyList, form.specialtyName) ?? (form.specialtyName.trim() || null)")
  })

  it("tells the agent in words when the clinic is outside his scope", () => {
    expect(screen).toContain('const message = failure === "invalidPlace" ? copy.invalidPlace : failure === "keyReused" ? copy.keyReused : raw')
    expect(screen).toContain("Эта клиника вам недоступна.")
  })

  it("is reachable from the scoped contact catalog", () => {
    expect(contacts).toContain('navigation.navigate("DoctorCreateRequest")')
    expect(contacts).toContain("Добавить врача")
  })

  it("uses the v2 Route Field boundary", () => {
    expect(api).toContain('this.request("/mobile/route-field/contact-create-requests"')
    expect(api).toContain("}, 20_000, 2)")
  })
})

describe("new doctor request — what the agent is told when it fails", () => {
  it("never prints a machine code where a person reads it", () => {
    expect(screen).toContain("/^[A-Z][A-Z0-9_]*$/.test(message)")
    expect(screen).toContain("technical ? copy.failed : message")
  })
})
