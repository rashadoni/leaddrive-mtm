import { filterAgentsByName, foldAgentName, matchesAgentName } from "../../src/services/agent-search"

/**
 * «Agent axtar…» (owner, 2026-12-02: «через менеджеров там нет поиска
 * агентов»). A manager types on whatever keyboard his phone has; the
 * Azerbaijani letters and the case must not stand between him and the name.
 * Fictional people.
 */
describe("finding an agent by name", () => {
  it("folds the Azerbaijani letters and the case to plain Latin", () => {
    expect(foldAgentName("Ceyhun Məmmədov")).toBe("ceyhun memmedov")
    expect(foldAgentName("İSMAYILOV")).toBe("ismayilov")
    expect(foldAgentName("Şükür Çələbi Ağayev Öztürk")).toBe("sukur celebi agayev ozturk")
    expect(foldAgentName("  Mirvari   Mayılova ")).toBe("mirvari mayilova")
    expect(foldAgentName(null)).toBe("")
    expect(foldAgentName(undefined)).toBe("")
  })

  it("finds a name typed without the special letters, in any case", () => {
    expect(matchesAgentName("Ceyhun Məmmədov", "memmedov")).toBe(true)
    expect(matchesAgentName("Ceyhun Məmmədov", "MƏMMƏD")).toBe(true)
    expect(matchesAgentName("Rauf İsmayılov", "ismayil")).toBe(true)
    expect(matchesAgentName("Rauf İsmayılov", "İsmayıl")).toBe(true)
    expect(matchesAgentName("Şəhla Ağayeva", "sehla agay")).toBe(true)
    expect(matchesAgentName("Gülnar Çöləkova", "gulnar colek")).toBe(true)
  })

  it("wants every word typed, in any order", () => {
    expect(matchesAgentName("Ceyhun Məmmədov", "mem ceyhun")).toBe(true)
    expect(matchesAgentName("Ceyhun Məmmədov", "ceyhun rasim")).toBe(false)
    expect(matchesAgentName("Elnur Dostuyev", "rasim")).toBe(false)
  })

  it("lets everyone through an empty query, and reads Russian names as they are", () => {
    expect(matchesAgentName("Elnur Dostuyev", "")).toBe(true)
    expect(matchesAgentName("Elnur Dostuyev", "   ")).toBe(true)
    expect(matchesAgentName("Анар Гасанов", "гасан")).toBe(true)
    expect(matchesAgentName("Анар Гасанов", "ГАСАН")).toBe(true)
  })

  it("narrows a list in its own order and keeps the chosen one whatever is typed", () => {
    const team = [
      { id: "a", name: "Ceyhun Məmmədov" },
      { id: "b", name: "Mirvari Mayılova" },
      { id: "c", name: "Rasim Həsənov" },
    ]
    const name = (row: { name: string }) => row.name
    expect(filterAgentsByName(team, "", name)).toEqual(team)
    expect(filterAgentsByName(team, "", name)).not.toBe(team)
    expect(filterAgentsByName(team, "m", name).map((row) => row.id)).toEqual(["a", "b", "c"])
    expect(filterAgentsByName(team, "hesen", name).map((row) => row.id)).toEqual(["c"])
    expect(filterAgentsByName(team, "hesen", name, { id: "b", idOf: (row) => row.id }).map((row) => row.id)).toEqual(["b", "c"])
    expect(filterAgentsByName(team, "nobody", name)).toEqual([])
  })
})
