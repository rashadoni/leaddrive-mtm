import {
  foldSpecialty,
  listedSpecialty,
  parseContactSpecialties,
  specialtySuggestions,
} from "../../src/services/doctor-specialty"

// Owner 2026-12-09, Saida at Zeytun: on «Yeni həkim» she typed «Ter» and no
// «Terapevt» came — the specialty was free text. It is chosen from the
// company's list now.
const LIST = ["Terapevt", "Pediatr", "Kardioloq", "Nevropatoloq", "Nevropatoloq-Rayon", "Ginekoloq", "Qastroenteroloq", "Endokrinoloq"]

describe("the company's specialties on «Yeni həkim»", () => {
  it("are read from the bootstrap: names only, once each, none from an older server", () => {
    expect(parseContactSpecialties(["Terapevt", " terapevt ", "", 7, "Pediatr"])).toEqual(["Terapevt", "Pediatr"])
    expect(parseContactSpecialties(undefined)).toBeUndefined()
    expect(parseContactSpecialties([])).toBeUndefined()
  })

  it("offer «Terapevt» for «Ter», names that begin with it first", () => {
    // «Qastroenteroloq» has «ter» inside: it comes after the one that begins with it.
    expect(specialtySuggestions(LIST, "Ter").shown).toEqual(["Terapevt", "Qastroenteroloq"])
    expect(specialtySuggestions(LIST, "nevro").shown).toEqual(["Nevropatoloq", "Nevropatoloq-Rayon"])
    // «loq» is inside several names: those come after any that begin with it.
    expect(specialtySuggestions(LIST, "loq").shown).toEqual(["Kardioloq", "Nevropatoloq", "Nevropatoloq-Rayon", "Ginekoloq", "Qastroenteroloq", "Endokrinoloq"])
  })

  it("show the list from the top when nothing is typed, and say how many more there are", () => {
    expect(specialtySuggestions(LIST, "", 3)).toEqual({ shown: ["Terapevt", "Pediatr", "Kardioloq"], more: 5 })
  })

  it("stop offering once a name of the list is in the field, in any case", () => {
    expect(specialtySuggestions(LIST, "terapevt")).toEqual({ shown: [], more: 0 })
    expect(listedSpecialty(LIST, "  TERAPEVT ")).toBe("Terapevt")
    expect(listedSpecialty(LIST, "Terap")).toBeNull()
  })

  it("read the Azerbaijani letters as people type them on a phone", () => {
    expect(foldSpecialty("Ümumi Cərrah")).toBe("umumi cerrah")
    expect(specialtySuggestions(["Ümumi Cərrah", "Uroloq"], "umumi c").shown).toEqual(["Ümumi Cərrah"])
  })
})
