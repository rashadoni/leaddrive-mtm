import fs from "fs"
import path from "path"
import { mobileResources } from "../../src/i18n/mobile-resources"
import {
  buildManagerLiveMapDocument,
  buildManagerLiveMapModel,
  managerPinLabel,
} from "../../src/screens/manager/manager-live-map"

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../src", file), "utf8")
const workspace = read("screens/manager/ManagerWorkspaceScreen.android.tsx")
const navigator = read("navigation/AppNavigatorAndroidV2.tsx")
const visits = read("screens/manager/ManagerTeamVisits.android.tsx")
const visitScreen = read("screens/manager/ManagerVisitScreen.android.tsx")
const liveMap = read("screens/manager/ManagerLiveMap.android.tsx")
const employee = read("screens/manager/ManagerEmployeeScreen.android.tsx")
const message = read("screens/manager/ManagerTeamMessageScreen.android.tsx")
const managerApi = read("services/manager-api.ts")

/**
 * The manager's Route Field, owner-approved mockup of 2026-12-02 (screens
 * 1–3): «нет поиска агентов; не видно детальной информации кто какой визит
 * сделал и что делал во время визитов; нет показа на карте где кто
 * находится».
 */
describe("«Agent axtar…» wherever a manager sees or picks his team", () => {
  const SCREENS: Array<[string, string]> = [
    ["screens/manager/ManagerWorkspaceScreen.android.tsx", "manager-agent-search"],
    ["screens/manager/ManagerTeamMessageScreen.android.tsx", "team-message-search"],
    ["screens/manager/ManagerJointVisitPlanScreen.android.tsx", "joint-plan-agent-search"],
    ["screens/planning/PlanningWorkspaceCore.android.tsx", "planning-agent-search"],
    ["screens/manager/ManagerPlanningCalendarScreen.android.tsx", "planning-agent-picker-search"],
    ["screens/manager/ManagerPlanningCalendarScreen.android.tsx", "planning-grid-agent-search"],
    ["screens/manager/ContactTransferScreen.android.tsx", "contact-transfer-source-search"],
    ["screens/manager/ContactTransferScreen.android.tsx", "contact-transfer-target-search"],
  ]

  it.each(SCREENS)("%s has the field (%s) and narrows with the one matcher", (file, testID) => {
    const source = read(file)
    expect(source).toContain('import AgentSearchField')
    expect(source).toContain(`testID="${testID}"`)
    expect(source).toContain('import { filterAgentsByName } from "../../services/agent-search"')
    expect(source).toContain("filterAgentsByName(")
  })

  it("keeps «Marşrut yarat»'s agents on the page, not in a frame of their own", () => {
    const planner = read("screens/planning/PlanningWorkspaceCore.android.tsx")
    expect(planner).not.toContain("styles.agentListScroller")
  })

  it.each(["ru", "en", "az"] as const)("says it in %s", (locale) => {
    const copy = mobileResources[locale].agentSearch as Record<string, string>
    for (const key of ["placeholder", "label", "noMatch"]) expect(copy[key]?.trim()).toBeTruthy()
  })

  it("reads «Agent axtar…», «Найти агента…», «Search agent…»", () => {
    expect(mobileResources.az.agentSearch.placeholder).toBe("Agent axtar…")
    expect(mobileResources.ru.agentSearch.placeholder).toBe("Найти агента…")
    expect(mobileResources.en.agentSearch.placeholder).toBe("Search agent…")
  })
})

describe("«Komanda»: «Siyahı / Xəritə» and «Bu gün · vizitlər»", () => {
  it("reads the day's visits with the team, and hides them on a server without the route", () => {
    expect(managerApi).toContain("return api.requestLegacy(`/mobile/manager/visits${qs}`, { signal })")
    expect(managerApi).toContain("return api.requestLegacy(`/mobile/manager/visits/${encodeURIComponent(visitId)}`, { signal })")
    expect(workspace).toContain("return { feed: toManagerVisitFeed(await managerApi.getTeamVisits()) }")
    expect(workspace).toContain("return feedMissingOnServer(error) ? { missing: true } : null")
    expect(workspace).toContain("if (visits?.missing) setFeed(null)")
    expect(workspace).toContain("{feed ? <TeamVisitFeed feed={feed} query={agentQuery}")
  })

  it("switches between the list and the map, the map at the top of its view", () => {
    expect(workspace).toContain('{(["list", "map"] as const).map((view) => (')
    expect(workspace).toContain('t(view === "list" ? "teamVisits.viewList" : "teamVisits.viewMap")')
    const mapView = workspace.slice(workspace.indexOf('{teamView === "map" && teamRows.length > 0 ? ('), workspace.indexOf("{/* «Bu gün · vizitlər»"))
    expect(mapView.indexOf("<ManagerLiveMap")).toBeGreaterThan(-1)
    expect(mapView.indexOf("<ManagerLiveMap")).toBeLessThan(mapView.indexOf("<MapAgentCard"))
    expect(mapView).toContain("onSelectAgent={setMapAgentId}")
    expect(mapView).toContain("compact")
    // The list view: the day's visits, then the team.
    const listView = workspace.slice(workspace.indexOf("{/* «Bu gün · vizitlər»"))
    expect(listView.indexOf("<TeamVisitFeed")).toBeLessThan(listView.indexOf('t("managerShell.teamNow")'))
    // Only one map on the screen: not under the list any more.
    expect(workspace.match(/<ManagerLiveMap/g)).toHaveLength(1)
  })

  it("opens a visit, the employee's day and «Komandaya yaz» on one agent from the map card", () => {
    expect(workspace).toContain('const openVisit = (visit: ManagerVisitHead) => navigation.navigate("ManagerVisit", { visitId: visit.id })')
    expect(workspace).toContain('onWrite={() => navigation.navigate("ManagerTeamMessage", { agentId: mapRow.agent.id })}')
    expect(workspace).toContain("onOpenDay={() => openEmployee(mapRow)}")
    expect(message).toContain('useRoute<RouteProp<RootStackParamList, "ManagerTeamMessage">>().params?.agentId ?? null')
    expect(message).toContain('useState<"TEAM" | "AGENT">(preselected ? "AGENT" : "TEAM")')
    expect(visits).toContain('t("teamVisits.openDay")')
    expect(visits).toContain('t("teamVisits.write")')
  })

  it("says a short visit in coral and a check-in away from the clinic with its distance", () => {
    expect(visits).toContain("<Text style={short ? styles.shortMinutes : styles.rowMeta}>")
    expect(visits).toContain("shortMinutes: { color: fieldTheme.color.coral,")
    expect(visits).toContain('t("teamVisits.awayFromClinic", { distance: away })')
    expect(visits).toContain('t("teamVisits.openVisit", { value: visit.minutes })')
  })

  it("narrows the feed, the team and the map by the one query", () => {
    expect(visits).toContain("feed.visits.filter((visit) => matchesAgentName(visit.agent.name, query))")
    expect(workspace).toContain("rows={shownRows}")
    expect(workspace).toContain("{shownRows.map(({ agent, truth }) => (")
  })
})

describe("the team map names its pins and leaves the detail to the card", () => {
  const marker = (name: string, status: "CURRENT" | "LAST_KNOWN" | "STALE", recordedAt: string | null) => ({ name, status, recordedAt })

  it("puts the first name on a pin, and the time of a point that is not current", () => {
    const clock = () => "10:53"
    expect(managerPinLabel(marker("Ceyhun Fictional", "CURRENT", "2026-12-02T12:00:00.000Z"), clock)).toBe("Ceyhun")
    expect(managerPinLabel(marker("Elnur Fictional", "LAST_KNOWN", "2026-12-02T06:53:00.000Z"), clock)).toBe("Elnur · 10:53")
    expect(managerPinLabel(marker("Rasim Fictional", "STALE", null), clock)).toBe("Rasim")
    expect(liveMap).toContain("pinLabel: managerPinLabel(marker, (iso) => formatGpsPointTime(iso, i18n.language, timezone)),")
  })

  it("writes the label as text and keeps its popup shut when the screen shows a card", () => {
    const [model] = [buildManagerLiveMapModel([{
      agent: { id: "a", name: "Ceyhun Fictional", role: "AGENT", isOnline: true, workday: null },
      truth: { isOnline: true, lastSeenAt: null, location: { agentId: "a", latitude: 40.4, longitude: 49.8, accuracy: 5, battery: 80, recordedAt: "2026-12-02T12:00:00.000Z", lastSeenAt: null, isOnline: true }, gpsFreshness: "FRESH", locationAgeMs: 1_000 },
    } as any])]
    const labels = { languageCode: "az", accessibilityLabel: "x", tapHint: "x", zoomIn: "+", zoomOut: "-", fit: "o", mapLoading: "…", mapUnavailable: "x", mapAttribution: "©" }
    const documentMarker = { ...model.markers[0], statusLabel: "now", ageLabel: "now", pinLabel: "<b>Ceyhun</b>" }
    const withCard = buildManagerLiveMapDocument([documentMarker], labels, {}, { nativeCard: true })
    expect(withCard).toContain("var nativeCard = true;")
    expect(withCard).toContain("popup.hidden = nativeCard;")
    expect(withCard).toContain("label.textContent = marker.pinLabel;")
    expect(withCard).toContain("window.__clearManagerMarker")
    expect(withCard).not.toContain("<b>Ceyhun</b>")
    expect(buildManagerLiveMapDocument([documentMarker], labels)).toContain("var nativeCard = false;")
  })
})

describe("the visit screen", () => {
  it("is a screen of the manager's stack only", () => {
    const managerBlock = navigator.slice(navigator.indexOf("{managerShell ? ("), navigator.indexOf(") : hasServer ? ("))
    expect(managerBlock).toContain('<Stack.Screen name="ManagerVisit" component={withFieldColorScheme(ManagerVisitScreen)} />')
    expect(navigator.match(/name="ManagerVisit"/g)).toHaveLength(1)
    expect(navigator).toContain("ManagerVisit: { visitId: string }")
  })

  it("is one scrolling page that reads the visit and says what is missing in words", () => {
    expect(visitScreen).toContain("await managerApi.getTeamVisit(visitId)")
    expect(visitScreen).toContain("if (error?.status === 404) {")
    expect(visitScreen.match(/<ScrollView/g)).toHaveLength(1)
    expect(visitScreen).not.toContain("FlatList")
    for (const key of ["managerVisit.noNote", "managerVisit.none", "managerVisit.notSet", "managerVisit.joint", "managerVisit.atDoor", "managerVisit.notAtDoor", "managerVisit.cameLeft", "managerVisit.onPresentations"]) {
      expect(visitScreen).toContain(`"${key}"`)
    }
    expect(visitScreen).toContain('tone={short ? "coral" : "plain"}')
    expect(visitScreen).toContain('const distance = visit.atDoor === null ? null : formatDistance(visit.distanceMeters, language)')
  })

  it("opens from a visited stop and from a visit off the route of the employee's day", () => {
    expect(employee).toContain('onPress={() => { if (stop.visit?.id) navigation.navigate("ManagerVisit", { visitId: stop.visit.id }) }}')
    expect(employee).toContain('onPress={() => { const visitId = visitIdOf(visit.id); if (visitId) navigation.navigate("ManagerVisit", { visitId }) }}')
  })

  it("says every word the screens ask for in all three languages, the same keys in each", () => {
    for (const namespace of ["teamVisits", "managerVisit", "agentSearch"] as const) {
      const keys = Object.keys(mobileResources.az[namespace]).sort()
      for (const locale of ["ru", "en", "az"] as const) {
        const copy = mobileResources[locale][namespace] as Record<string, string>
        expect(Object.keys(copy).sort()).toEqual(keys)
        for (const key of keys) expect(copy[key]?.trim()).toBeTruthy()
      }
      for (const source of [workspace, visits, visitScreen, liveMap]) {
        for (const [, key] of source.matchAll(new RegExp(`t\\("${namespace}\\.(\\w+)"`, "g"))) expect(keys).toContain(key)
      }
    }
    expect(mobileResources.az.teamVisits.viewList).toBe("Siyahı")
    expect(mobileResources.az.teamVisits.viewMap).toBe("Xəritə")
    expect(mobileResources.az.teamVisits.feedTitle).toBe("Bu gün · vizitlər")
    expect(mobileResources.az.teamVisits.openDay).toBe("Günü aç")
    expect(mobileResources.az.teamVisits.write).toBe("Yaz")
  })
})
