/**
 * What a manager's phone shows of his team's visits (owner, 2026-12-02: «не
 * видно детальной информации кто какой визит сделал и что делал во время
 * визитов»; mockup approved with «Давай»).
 *
 *  - GET /mobile/manager/visits?date — the day's visits of his line, the open
 *    ones first: «Komanda» → «Bu gün · vizitlər»;
 *  - GET /mobile/manager/visits/:id — one visit: times, how far from the
 *    clinic the check-in was, the presentations opened, the result.
 *
 * leaddrive-v2 `src/lib/mtm/manager-visits.ts` is the other half. Nothing
 * here guesses: a value the server did not send stays empty and the screen
 * says so in words.
 */

/** A visit this short is said in the danger colour (mockup: «1 dəq», «2 dəq»). */
export const SHORT_VISIT_MINUTES = 3

/** How many rows of the day's feed stand on «Komanda» before «Hamısı». */
export const FEED_PREVIEW_ROWS = 5

export interface ManagerVisitHead {
  id: string
  status: string
  open: boolean
  checkInAt: string
  checkOutAt: string | null
  minutes: number
  agent: { id: string; name: string }
  customer: { id: string; name: string }
  contact: { id: string; displayName: string | null; specialtyName: string | null } | null
  onRoute: boolean
  distanceMeters: number | null
  geofenceRadius: number | null
  /** Inside the clinic's radius at check-in; null when either point is unknown — not a «no». */
  atDoor: boolean | null
  presentations: number
  photos: number
}

export interface ManagerVisitFeed {
  date: string
  timezone: string | null
  visits: ManagerVisitHead[]
}

export interface ManagerVisitPresentation {
  id: string
  name: string
  openedAt: string | null
  seconds: number
  pagesSeen: number
  pageCount: number | null
}

export interface ManagerVisitDetail extends ManagerVisitHead {
  routeStop: number | null
  joint: boolean
  presentationSeconds: number
  presentationList: ManagerVisitPresentation[]
  outcome: string | null
  potential: string | null
  notes: string | null
  resultNotes: string | null
  nextActionDueAt: string | null
  tasks: { done: number; total: number }
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null)
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
const numberOrNull = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)

function toHead(raw: any): ManagerVisitHead | null {
  const id = text(raw?.id)
  const checkInAt = text(raw?.checkInAt)
  const agentId = text(raw?.agent?.id)
  if (!id || !checkInAt || !agentId) return null
  const contactId = text(raw?.contact?.id)
  return {
    id,
    status: text(raw?.status) ?? "",
    open: raw?.open === true,
    checkInAt,
    checkOutAt: text(raw?.checkOutAt),
    minutes: count(raw?.minutes),
    agent: { id: agentId, name: text(raw?.agent?.name) ?? "—" },
    customer: { id: text(raw?.customer?.id) ?? "", name: text(raw?.customer?.name) ?? "—" },
    contact: contactId
      ? { id: contactId, displayName: text(raw?.contact?.displayName), specialtyName: text(raw?.contact?.specialtyName) }
      : null,
    onRoute: raw?.onRoute === true,
    distanceMeters: numberOrNull(raw?.distanceMeters),
    geofenceRadius: numberOrNull(raw?.geofenceRadius),
    atDoor: typeof raw?.atDoor === "boolean" ? raw.atDoor : null,
    presentations: count(raw?.presentations),
    photos: count(raw?.photos),
  }
}

/** The `data` of GET /mobile/manager/visits, rows without an id, a check-in or an agent dropped. */
export function toManagerVisitFeed(raw: any): ManagerVisitFeed {
  const data = raw?.data ?? raw
  const visits = Array.isArray(data?.visits) ? data.visits : []
  return {
    date: text(data?.date) ?? "",
    timezone: text(data?.timezone),
    visits: visits.map(toHead).filter((visit: ManagerVisitHead | null): visit is ManagerVisitHead => visit !== null),
  }
}

/** The `data` of GET /mobile/manager/visits/:id; null when it is not a visit. */
export function toManagerVisitDetail(raw: any): ManagerVisitDetail | null {
  const data = raw?.data ?? raw
  const head = toHead(data)
  if (!head) return null
  const list = Array.isArray(data?.presentationList) ? data.presentationList : []
  const presentationList: ManagerVisitPresentation[] = list
    .map((item: any, index: number) => ({
      id: text(item?.id) ?? `presentation-${index}`,
      name: text(item?.name) ?? "—",
      openedAt: text(item?.openedAt),
      seconds: count(item?.seconds),
      pagesSeen: count(item?.pagesSeen),
      pageCount: count(item?.pageCount) || null,
    }))
  const reported = numberOrNull(data?.presentationSeconds)
  return {
    ...head,
    routeStop: count(data?.routeStop) || null,
    joint: data?.joint === true,
    presentationSeconds: reported != null && reported >= 0
      ? Math.floor(reported)
      : presentationList.reduce((sum, item) => sum + item.seconds, 0),
    presentationList,
    outcome: text(data?.outcome),
    potential: text(data?.potential),
    notes: text(data?.notes),
    resultNotes: text(data?.resultNotes),
    nextActionDueAt: text(data?.nextActionDueAt),
    tasks: { done: count(data?.tasks?.done), total: count(data?.tasks?.total) },
  }
}

/**
 * Whether the day's feed is on the server at all. A server before
 * leaddrive-v2 #1869 answers 404 for the route: the section is not shown,
 * and no error says so. Any other failure keeps what was on screen.
 */
export function feedMissingOnServer(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status
  return status === 404
}

export function isShortVisit(visit: Pick<ManagerVisitHead, "open" | "minutes">): boolean {
  return !visit.open && visit.minutes < SHORT_VISIT_MINUTES
}

/** Whether the distance is worth a warning: the check-in was not at the door. */
export function checkedInAway(visit: Pick<ManagerVisitHead, "atDoor" | "distanceMeters">): boolean {
  return visit.atDoor === false && visit.distanceMeters != null
}

/** «Ceyhun» of «Ceyhun Məmmədov»: what the pin on the team map says. */
export function agentFirstName(name: string | null | undefined): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean)
  return words[0] ?? "—"
}

/** Today's visits of one agent from the feed, and his latest one. */
export function agentVisitsOfDay(feed: ManagerVisitFeed | null, agentId: string): { count: number; latest: ManagerVisitHead | null } {
  const own = (feed?.visits ?? []).filter((visit) => visit.agent.id === agentId)
  const latest = own.reduce<ManagerVisitHead | null>((best, visit) => (
    !best || Date.parse(visit.checkInAt) > Date.parse(best.checkInAt) ? visit : best
  ), null)
  return { count: own.length, latest }
}

/** Whom the visit was with: «Mahmudova Ülkər · Nevropatoloq», or the clinic alone. */
export function visitDoctorLine(visit: Pick<ManagerVisitHead, "contact">): string | null {
  const name = visit.contact?.displayName ?? null
  if (!name) return null
  return [name, visit.contact?.specialtyName].filter(Boolean).join(" · ")
}

/** Share of the presentation's pages seen, 0..1, for its bar; 0 without a page count. */
export function pagesShare(item: Pick<ManagerVisitPresentation, "pagesSeen" | "pageCount">): number {
  if (!item.pageCount || item.pageCount <= 0) return 0
  return Math.max(0, Math.min(1, item.pagesSeen / item.pageCount))
}

/** Team line of an employee as the team route sends it, when it does: «Nevrologiya · Anar Həsənov». */
export function agentTeamLine(agent: unknown): string | null {
  const raw = agent as { team?: { name?: unknown } | null; teamName?: unknown; manager?: { name?: unknown } | null; managerName?: unknown } | null
  const team = text(raw?.team?.name) ?? text(raw?.teamName)
  const manager = text(raw?.manager?.name) ?? text(raw?.managerName)
  const line = [team, manager].filter(Boolean).join(" · ")
  return line || null
}
