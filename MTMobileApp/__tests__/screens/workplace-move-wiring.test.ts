import fs from "fs"
import path from "path"
import { buildPlacesMapDocument, drawablePlacesMapPoints } from "../../src/screens/maps/places-map"
import { canProposeWorkplaceMove, toRouteContactChangeOffer } from "../../src/services/route-contact-change"
import { mobileResources } from "../../src/i18n/mobile-resources"

/**
 * «İş yerini dəyiş», «Yeni həkim — harada işləyir» and the manager's
 * «Köhnə → Yeni» card (owner 2026-12-02, mockup approved), wired into the
 * Route Field app.
 */
const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../src", file), "utf8")
const api = read("services/api.ts")
const navigator = read("navigation/AppNavigatorAndroidV2.tsx")
const moveScreen = read("screens/base/RouteContactWorkplaceMoveScreen.android.tsx")
const changeScreen = read("screens/base/RouteContactChangeRequestScreen.android.tsx")
const card = read("screens/base/RouteContactDetailScreen.android.tsx")
const picker = read("components/WorkplacePlacePicker.tsx")
const placesMap = read("components/PlacesMap.tsx")
const workspace = read("screens/manager/ManagerWorkspaceScreen.android.tsx")
const approvalCard = read("screens/manager/ApprovalPlaceCard.tsx")

describe("the agent's way to «İş yerini dəyiş»", () => {
  it("is offered while the organization allows change requests, even with a request about the card waiting", () => {
    const offer = toRouteContactChangeOffer({ allowed: true, fields: ["category"], latest: { id: "r1", status: "SUBMITTED" } })
    expect(offer.workplaceAllowed).toBe(true)
    expect(canProposeWorkplaceMove(offer, { id: "c1", name: "X", updatedAt: "2026-12-01T08:00:00.000Z", workplaces: [] })).toBe(true)
    // An organization that offers no field of the card still lets the agent say the doctor moved.
    expect(toRouteContactChangeOffer({ allowed: true, fields: [] }).workplaceAllowed).toBe(true)
    expect(toRouteContactChangeOffer({ allowed: false, fields: ["category"] }).workplaceAllowed).toBe(false)
    expect(toRouteContactChangeOffer(undefined).workplaceAllowed).toBe(false)
    expect(canProposeWorkplaceMove(offer, { id: "c1", name: "X", workplaces: [] })).toBe(false)
    expect(canProposeWorkplaceMove(null, null)).toBe(false)
  })

  it("opens from «Dəyişiklik təklif et», and from the card when that form is not offered", () => {
    expect(changeScreen).toContain('navigation.navigate("ContactWorkplaceMove", { id, name: detail.name || name })')
    expect(changeScreen).toContain("const movePart = canProposeWorkplaceMove(offer, detail)")
    expect(changeScreen).toContain('moveWorkplace: "İş yerini dəyiş"')
    expect(card).toContain("const canMoveOnly = !canPropose && canProposeWorkplaceMove(offer, detail)")
    expect(card).toContain('navigation.navigate("ContactWorkplaceMove", { id, name: detail.name })')
  })

  it("is a screen of both places the client card lives, redrawn with the phone's theme", () => {
    expect(navigator.split('name="ContactWorkplaceMove" component={withFieldColorScheme(RouteContactWorkplaceMoveScreen)}').length - 1).toBe(2)
    expect(navigator.split("ContactWorkplaceMove: { id: string; name?: string }").length - 1).toBe(2)
  })
})

describe("the request it sends", () => {
  it("goes to the v1 door that takes the field app's token, as WORKPLACE_UPSERT", () => {
    expect(api).toContain("async submitContactWorkplaceRequest(contactId: string, data: WorkplaceMoveBody)")
    expect(api).toContain("return this.request(`/contacts/${encodeURIComponent(contactId)}/change-requests`, {")
    expect(moveScreen).toContain("api.submitContactWorkplaceRequest(id, workplaceMoveBody({")
    expect(moveScreen).not.toContain("requestLegacy")
    expect(moveScreen).not.toContain("managerApi")
  })

  it("is built against the card as read when the screen opened", () => {
    expect(moveScreen).toContain("api.getRouteContactDetail(id)")
    expect(moveScreen).toContain("setEndOld(endsOldByDefault(loaded))")
    expect(moveScreen).toContain('t("workplaceMove.defaultReason")')
  })

  it("carries the phone's recent point, whatever way the place was named", () => {
    expect(moveScreen).toContain("readRoughLocation()")
    expect(moveScreen).toContain('latestReading(choice.option === "here" ? choice.herePoint : null, rough)')
    expect(moveScreen).toContain("requesterPointOf(reading, now)")
  })

  it("repeats a request whose answer was lost under the same key, and starts a new key after a refusal", () => {
    expect(moveScreen).toContain('if (failure !== "offline") {')
    expect(moveScreen).toContain("idempotencyKey.current = newKey()")
    expect(moveScreen).toContain("t(`workplaceMove.failures.${failure}`)")
  })
})

describe("the three ways to name the place", () => {
  it("searches the clinics of the base with a dedicated call of the app's own client", () => {
    expect(api).toContain("async searchWorkplacePlaces(search: string, signal?: AbortSignal)")
    expect(api).toContain("return this.request(`/organizations?${query.toString()}`, { signal }, 20_000)")
    expect(picker).toContain("api.searchWorkplacePlaces(term, controller.signal)")
    expect(picker).toContain("toWorkplacePlaceCandidates(response?.data?.organizations)")
  })

  it("keeps the results part of the page — no frame scrolling of its own", () => {
    expect(picker).not.toMatch(/<(ScrollView|FlatList|SectionList)\b/)
    expect(picker).toContain(".slice(0, SHOWN_RESULTS)")
  })

  it("reads «Buradayam» from the GPS and shows it on the app's map", () => {
    expect(picker).toContain("const reading = await readLocationFix()")
    expect(picker).toContain('<PlacesMap')
    expect(placesMap).toContain('pointerEvents="none"')
    expect(placesMap).toContain('onShouldStartLoadWithRequest={(request) => request.url === "about:blank"}')
  })
})

describe("the manager's «Təsdiqlər» card", () => {
  it("draws a request that names its place with its own card, and every other one as before", () => {
    expect(workspace).toContain("{items.map((it, index) => it.move ? (")
    expect(workspace).toContain("<ApprovalPlaceCard key={it.id} item={it} move={it.move}")
    expect(workspace).toContain("...(request.move ? { move: request.move, submittedAt: request.submittedAt } : {}),")
  })

  it("keeps the manager screens' weights", () => {
    const styles = approvalCard.slice(approvalCard.indexOf("StyleSheet.create("))
    expect(styles.split("\n").filter((line) => /fontWeight: "(800|900)"/.test(line))).toEqual([])
    expect(styles).not.toMatch(/olor\s*:\s*"(#|rgb)/)
  })
})

describe("the small map of places", () => {
  const labels = { language: "az", accessibilityLabel: "Xəritədə yerlər", loading: "…", unavailable: "—", attribution: "© CARTO" }
  const colors = { ground: "g", grid: "r", surface: "s", ink: "i", onColor: "o", old: "b", new: "n", agent: "a" }

  it("draws only the points it can", () => {
    expect(drawablePlacesMapPoints([
      { latitude: 40.4, longitude: 49.8, label: "yeni", tone: "new" },
      null,
      { latitude: 0, longitude: 0, label: "x", tone: "old" },
      { latitude: Number.NaN, longitude: 49.8, label: "y", tone: "agent" },
    ]).map((point) => point.label)).toEqual(["yeni"])
  })

  it("is a page with no remote script, its labels unable to close the script", () => {
    const html = buildPlacesMapDocument([{ latitude: 40.4, longitude: 49.8, label: "</script><b>agent · 30 m", tone: "agent" }], labels, colors)
    expect(html).toContain("script-src 'unsafe-inline'")
    expect(html).not.toMatch(/<script[^>]+src=/)
    expect(html).not.toContain("</script><b>")
    expect(html).toContain("\\u003c/script>\\u003cb>agent · 30 m")
  })
})

describe("the words", () => {
  const keysOf = (value: unknown, prefix = ""): string[] => (value && typeof value === "object"
    ? Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => keysOf(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)])

  it.each([["workplacePlace"], ["workplaceMove"], ["workplaceApproval"]])("of %s exist in all three languages alike", (name) => {
    const resources = mobileResources as Record<string, Record<string, unknown>>
    const ru = keysOf(resources.ru[name]).sort()
    expect(ru.length).toBeGreaterThan(10)
    expect(keysOf(resources.az[name]).sort()).toEqual(ru)
    expect(keysOf(resources.en[name]).sort()).toEqual(ru)
  })

  it("say the mockup's words in Azerbaijani", () => {
    const az = mobileResources.az as any
    expect(az.workplaceMove.title).toBe("İş yerini dəyiş")
    expect(az.workplaceMove.endOld).toBe("Köhnə yerdə artıq işləmir")
    expect(az.workplaceMove.submit).toBe("Təklifi göndər")
    expect(az.workplacePlace.listTitle).toBe("Siyahıdan seç")
    expect(az.workplacePlace.addressTitle).toBe("Yeni yer — ünvanla")
    expect(az.workplacePlace.hereTitle).toBe("Buradayam")
    expect(az.workplacePlace.hereHint).toBe("Yeni yer — indiki GPS nöqtəm")
  })

  it("has a sentence for every problem and refusal the screens can name", () => {
    for (const lang of ["ru", "en", "az"]) {
      const resources = (mobileResources as any)[lang]
      for (const key of ["option", "pick", "name", "address", "herePoint", "herePointRough"]) expect(typeof resources.workplacePlace.problems[key]).toBe("string")
      for (const key of ["samePlace", "reason", "notStored"]) expect(typeof resources.workplaceMove.problems[key]).toBe("string")
      for (const key of ["invalidPlace", "stale", "disabled", "keyReused", "offline", "failed"]) expect(typeof resources.workplaceMove.failures[key]).toBe("string")
    }
  })
})
