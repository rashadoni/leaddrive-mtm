jest.mock("../../src/services/api", () => ({ api: { requestLegacy: jest.fn().mockResolvedValue({ success: true }) } }))

import { api } from "../../src/services/api"
import { managerApi } from "../../src/services/manager-api"
import {
  agentFirstName,
  agentTeamLine,
  agentVisitsOfDay,
  checkedInAway,
  feedMissingOnServer,
  isShortVisit,
  pagesShare,
  SHORT_VISIT_MINUTES,
  toManagerVisitDetail,
  toManagerVisitFeed,
  visitDoctorLine,
} from "../../src/services/manager-visits"

/**
 * The team's visits on the manager's phone (owner, 2026-12-02: «не видно
 * детальной информации кто какой визит сделал и что делал во время
 * визитов»). Rows as leaddrive-v2 #1869 sends them. Fictional people.
 */
const head = {
  id: "visit-1",
  status: "CHECKED_OUT",
  open: false,
  checkInAt: "2026-11-30T12:18:00.000Z",
  checkOutAt: "2026-11-30T12:19:00.000Z",
  minutes: 1,
  agent: { id: "agent-ceyhun", name: "Ceyhun Fictional" },
  customer: { id: "clinic-1", name: "Fictional Rayon Hospital" },
  contact: { id: "doctor-1", displayName: "Fictional Elçin", specialtyName: "Nevropatoloq" },
  onRoute: true,
  distanceMeters: 2_300,
  geofenceRadius: 150,
  atDoor: false,
  presentations: 5,
  photos: 0,
}
const open = {
  ...head,
  id: "visit-2",
  status: "CHECKED_IN",
  open: true,
  checkInAt: "2026-11-30T12:40:00.000Z",
  checkOutAt: null,
  minutes: 12,
  agent: { id: "agent-mirvari", name: "Mirvari Fictional" },
  contact: null,
  distanceMeters: null,
  atDoor: null,
}

describe("the day's visits of the team", () => {
  it("reads the feed and drops a row with no id, check-in or agent", () => {
    const feed = toManagerVisitFeed({ success: true, data: { date: "2026-11-30", timezone: "Asia/Baku", now: "x", visits: [open, head, { ...head, id: "" }, { ...head, agent: null }, null] } })
    expect(feed.date).toBe("2026-11-30")
    expect(feed.timezone).toBe("Asia/Baku")
    expect(feed.visits.map((visit) => visit.id)).toEqual(["visit-2", "visit-1"])
    expect(feed.visits[1]).toEqual(head)
    expect(feed.visits[0].contact).toBeNull()
    expect(feed.visits[0].atDoor).toBeNull()
    expect(toManagerVisitFeed(null)).toEqual({ date: "", timezone: null, visits: [] })
  })

  it("says a short visit, an open one and a check-in away from the door", () => {
    expect(SHORT_VISIT_MINUTES).toBe(3)
    expect(isShortVisit({ open: false, minutes: 2 })).toBe(true)
    expect(isShortVisit({ open: false, minutes: 3 })).toBe(false)
    // An open visit is still running: one minute in is not a short visit.
    expect(isShortVisit({ open: true, minutes: 1 })).toBe(false)
    expect(checkedInAway(head)).toBe(true)
    expect(checkedInAway({ atDoor: true, distanceMeters: 40 })).toBe(false)
    // Unknown is not a «no».
    expect(checkedInAway({ atDoor: null, distanceMeters: null })).toBe(false)
  })

  it("names the doctor with his specialty, the agent by his first name, and the agent's day from the feed", () => {
    expect(visitDoctorLine(head)).toBe("Fictional Elçin · Nevropatoloq")
    expect(visitDoctorLine({ contact: { id: "d", displayName: "Only Name", specialtyName: null } })).toBe("Only Name")
    expect(visitDoctorLine({ contact: null })).toBeNull()
    expect(agentFirstName("  Ceyhun Fictional ")).toBe("Ceyhun")
    expect(agentFirstName("")).toBe("—")
    const feed = toManagerVisitFeed({ data: { visits: [head, { ...head, id: "visit-3", checkInAt: "2026-11-30T13:05:00.000Z" }, open] } })
    const day = agentVisitsOfDay(feed, "agent-ceyhun")
    expect(day.count).toBe(2)
    expect(day.latest?.id).toBe("visit-3")
    expect(agentVisitsOfDay(null, "agent-ceyhun")).toEqual({ count: 0, latest: null })
  })

  it("reads the team line when the team route sends one", () => {
    expect(agentTeamLine({ team: { name: "Nevrologiya" }, manager: { name: "Anar Fictional" } })).toBe("Nevrologiya · Anar Fictional")
    expect(agentTeamLine({ teamName: "Nevrologiya" })).toBe("Nevrologiya")
    expect(agentTeamLine({ id: "x" })).toBeNull()
  })

  it("hides the section only when the server has no such route", () => {
    expect(feedMissingOnServer({ status: 404 })).toBe(true)
    expect(feedMissingOnServer({ status: 500 })).toBe(false)
    expect(feedMissingOnServer(new Error("Network request failed"))).toBe(false)
    expect(feedMissingOnServer(null)).toBe(false)
  })
})

describe("one visit in detail", () => {
  const detail = {
    ...head,
    routeStop: 3,
    joint: true,
    presentationSeconds: 22,
    presentationList: [
      { id: "p1", name: "Fictional Dezira", openedAt: "2026-11-30T12:18:10.000Z", seconds: 8, pagesSeen: 6, pageCount: 7 },
      { id: "p2", name: "Fictional Sertralin", openedAt: "2026-11-30T12:18:30.000Z", seconds: 4, pagesSeen: 3, pageCount: null },
    ],
    outcome: null,
    potential: null,
    notes: null,
    resultNotes: "  ",
    nextActionDueAt: null,
    tasks: { done: 1, total: 2 },
  }

  it("reads times, distance, presentations and the result as sent", () => {
    const visit = toManagerVisitDetail({ success: true, data: detail })!
    expect(visit.routeStop).toBe(3)
    expect(visit.joint).toBe(true)
    expect(visit.presentationSeconds).toBe(22)
    expect(visit.presentationList).toEqual([
      { id: "p1", name: "Fictional Dezira", openedAt: "2026-11-30T12:18:10.000Z", seconds: 8, pagesSeen: 6, pageCount: 7 },
      { id: "p2", name: "Fictional Sertralin", openedAt: "2026-11-30T12:18:30.000Z", seconds: 4, pagesSeen: 3, pageCount: null },
    ])
    // Blank words are no words: the screen says «qeyd yoxdur».
    expect(visit.resultNotes).toBeNull()
    expect(visit.outcome).toBeNull()
    expect(visit.tasks).toEqual({ done: 1, total: 2 })
    expect(toManagerVisitDetail({ data: { id: "x" } })).toBeNull()
  })

  it("adds the seconds up itself when the server did not", () => {
    const { presentationSeconds: _omitted, ...rest } = detail
    expect(toManagerVisitDetail({ data: rest })!.presentationSeconds).toBe(12)
  })

  it("fills a presentation's bar by the pages seen", () => {
    expect(pagesShare({ pagesSeen: 6, pageCount: 7 })).toBeCloseTo(6 / 7)
    expect(pagesShare({ pagesSeen: 9, pageCount: 7 })).toBe(1)
    expect(pagesShare({ pagesSeen: 3, pageCount: null })).toBe(0)
  })
})

describe("the manager's transport", () => {
  it("asks the visits of his line, and one visit by its id", async () => {
    const request = api.requestLegacy as jest.Mock
    await managerApi.getTeamVisits()
    await managerApi.getTeamVisits("2026-11-30")
    await managerApi.getTeamVisit("visit/1")
    expect(request.mock.calls[0][0]).toBe("/mobile/manager/visits")
    expect(request.mock.calls[1][0]).toBe("/mobile/manager/visits?date=2026-11-30")
    expect(request.mock.calls[2][0]).toBe("/mobile/manager/visits/visit%2F1")
  })
})
