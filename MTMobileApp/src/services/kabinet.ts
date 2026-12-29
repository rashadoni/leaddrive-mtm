import { api } from "./api"
import { guardOfficeAttendance } from "./attendance-session-guard"

/**
 * «Kabinetim» in LeadDrive Time (owner, 2026-12-21: «Начинай шаг 4» of the approved mockup «панель при входе,
 * карточка сотрудника, подпись через SİMA»): the same panel and sections the employee opens on a computer at
 * /kabinet, read from the same server stores (leaddrive-v2 src/lib/mtm/kabinet), so the phone and the computer never
 * show two different figures. Nothing here decides who may see what: the server does, per route; the app only keeps
 * the fields it draws.
 */

export type KabinetDayStatus = "NONE" | "STARTED" | "PAUSED" | "COMPLETED"
export type KabinetLeave = {
  state: "READY" | "HIRE_DATE_MISSING" | "OPENING_MISSING"
  remainingDays: number | null
  entitledDays: number | null
  usedDays: number | null
  plannedDays: number | null
  workYear: { from: string; to: string } | null
  eligibleFrom: string | null
}
export type KabinetPanel = {
  person: { name: string; position: string | null; department: string | null; team: string | null; phone: string | null; role: string }
  company: { name: string }
  timezone: string
  today: { date: string; status: KabinetDayStatus; startedAt: string | null; completedAt: string | null; workedSeconds: number }
  leave: KabinetLeave | null
  documents: { turn: number; signed: number; first: { id: string; title: string } | null }
  requests: { pending: number }
  file: { percent: number; missing: number } | null
  /** «Şəxsi məlumatlarım»: what HR ask, or a change of one's own; how far it is, without a word of what is in it. */
  fileRequest: { state: "asked" | "returned" | "sent"; origin: "hr" | "self"; questions: number; answered: number; dueOn: string | null } | null
  month: { workedDays: number; lateCount: number } | null
  /** «Maaşım»: the newest month (`2027-01`) whose payslip is ready; the sum stays behind the tile. */
  pay: string | null
  /** «Arayışlar»: asked and not answered yet, and ready within a month. */
  certificates: { waiting: number; ready: number }
  colleagues: number
  lead: { pending: number | null; arrived: number | null; expected: number | null } | null
  /** «Elanlar və ad günləri»: the first announcements for the person and the coming birthdays; null when it did not read. */
  news: { announcements: KabinetAnnouncement[]; total: number; birthdaysShown: boolean; birthdays: KabinetBirthday[] } | null
}
export type KabinetAnnouncement = { id: string; title: string; body: string; pinned: boolean; department: string | null; showUntil: string | null; publishedAt: string; author: string | null }
/** A colleague's birthday: the day it falls on this year or next and how far — never the year of birth. */
export type KabinetBirthday = { agentId: string; name: string; position: string | null; department: string | null; date: string; inDays: number; me: boolean }
export type KabinetNews = { announcements: KabinetAnnouncement[]; total: number; birthdaysShown: boolean; birthdays: KabinetBirthday[]; myBirthday: { known: boolean; hidden: boolean } }
export type KabinetDocumentState = "turn" | "after_company" | "signed" | "declined" | "closed"
export type KabinetDocument = { id: string; title: string; sentAt: string | null; state: KabinetDocumentState; signedAt: string | null; expiresAt: string | null }
export type KabinetDocuments = { toSign: KabinetDocument[]; documents: KabinetDocument[] }

type Names = { az: string; ru: string; en: string }
export type KabinetMonthDay = {
  date: string
  kind: string
  dayKind: { names: Names } | null
  calendarName: string | null
  isWorkingDay: boolean
  startedAt: string | null
  completedAt: string | null
  workedSeconds: number | null
  lateSeconds: number
  earlyLeaveSeconds: number
  corrected: boolean
}
export type KabinetMonth = {
  month: string
  months: string[]
  today: string
  timezone: string
  closed: boolean
  days: KabinetMonthDay[]
  totals: { workedDays: number; workedSeconds: number; lateCount: number; lateSeconds: number; absentCount: number; leaveDays: number; sickDays: number }
}
export type KabinetColleague = { id: string; name: string; position: string | null; department: string | null; workPhone: string | null; onLeaveUntil: string | null; me: boolean }
export type KabinetColleagues = { people: KabinetColleague[]; capped: boolean }
export type KabinetTeamLeave = {
  today: string
  to: string
  unit: { kind: "department" | "team" | "company"; name: string | null }
  spans: Array<{ id: string; name: string; position: string | null; from: string; to: string; days: number; me: boolean }>
}
export type KabinetTeamStatus = "working" | "paused" | "left" | "absent" | "notYet" | "away" | "check"
export type KabinetTeamToday = {
  timezone: string
  expected: number
  arrived: number
  late: number
  absent: number
  away: number
  notYet: number
  people: Array<{ id: string; name: string; position: string | null; status: KabinetTeamStatus; since: string | null; late: boolean; lateSeconds: number; away: Names | null }>
}
export type KabinetApproval = {
  id: string
  version: string
  employeeName: string
  kind: string
  unit: "DAYS" | "HOURS"
  names: Names | null
  startDate: string
  endDate: string
  startTime: string | null
  endTime: string | null
  reason: string
  passesToHr: boolean
  attachments: number
}
export type KabinetApprovals = { items: KabinetApproval[]; more: boolean }
export type KabinetDecision = { decision: "APPROVED" | "REJECTED"; version: string; note: string | null }

/** The own file, read only: the three secret numbers come masked (`••••P7Q`), never whole. */
export type KabinetMyData = {
  dossier: {
    person: { legalName: string | null; birthDate: string | null; docKind: string | null; registeredAddress: string | null }
    family: { maritalStatus: string | null; members: Array<{ relation: string; name: string; birthDate: string | null }> }
    education: Array<{ level: string; institution: string | null; speciality: string | null; graduatedYear: number | null }>
    military: { status: string | null }
    contract: { number: string | null; signedOn: string | null; term: string | null; regime: string | null }
  }
  masked: { fin: string | null; docNumber: string | null }
  missing: string[]
}

export const invalid = (what: string) => new Error(`KABINET_${what}_INVALID`)
export const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
export const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null
export const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0
const maybeCount = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const day = (value: unknown) => typeof value === "string" && DAY.test(value) ? value : null
const names = (value: unknown): Names | null => record(value) && typeof value.az === "string" && typeof value.ru === "string" && typeof value.en === "string"
  ? { az: value.az, ru: value.ru, en: value.en } : null
/** What a section answers inside `{ success, data }`. */
export function dataOf(response: unknown, what: string): Record<string, unknown> {
  if (!record(response) || response.success !== true || !record(response.data)) throw invalid(what)
  return response.data
}
export async function read(scope: string, what: string, call: (guard: () => void) => Promise<unknown>) {
  const guard = () => guardOfficeAttendance(scope)
  guard(); const response = await call(guard); guard()
  return dataOf(response, what)
}

const DAY_STATUSES: readonly KabinetDayStatus[] = ["NONE", "STARTED", "PAUSED", "COMPLETED"]
function leaveOf(value: unknown): KabinetLeave | null {
  if (!record(value) || (value.state !== "READY" && value.state !== "HIRE_DATE_MISSING" && value.state !== "OPENING_MISSING")) return null
  const year = record(value.workYear) && day(value.workYear.from) && day(value.workYear.to) ? { from: value.workYear.from as string, to: value.workYear.to as string } : null
  return { state: value.state, remainingDays: maybeCount(value.remainingDays), entitledDays: maybeCount(value.entitledDays), usedDays: maybeCount(value.usedDays),
    plannedDays: maybeCount(value.plannedDays), workYear: year, eligibleFrom: day(value.eligibleFrom) }
}
function announcementOf(value: unknown): KabinetAnnouncement | null {
  if (!record(value) || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.publishedAt !== "string") return null
  return { id: value.id, title: value.title, body: typeof value.body === "string" ? value.body : "", pinned: value.pinned === true,
    department: record(value.department) && typeof value.department.name === "string" ? value.department.name : null,
    showUntil: day(value.showUntil), publishedAt: value.publishedAt, author: text(value.author) }
}
function birthdayOf(value: unknown): KabinetBirthday | null {
  if (!record(value) || typeof value.agentId !== "string" || typeof value.name !== "string" || !day(value.date)) return null
  return { agentId: value.agentId, name: value.name, position: text(value.position), department: text(value.department), date: value.date as string,
    inDays: count(value.inDays), me: value.me === true }
}
function newsOf(value: unknown): KabinetPanel["news"] {
  if (!record(value) || !Array.isArray(value.announcements) || !Array.isArray(value.birthdays)) return null
  return {
    announcements: value.announcements.map(announcementOf).filter((one): one is KabinetAnnouncement => one !== null),
    total: count(value.total), birthdaysShown: value.birthdaysShown !== false,
    birthdays: value.birthdays.map(birthdayOf).filter((one): one is KabinetBirthday => one !== null),
  }
}
function panelOf(data: Record<string, unknown>): KabinetPanel {
  const person = data.person, today = data.today, documents = data.documents
  if (!record(person) || typeof person.name !== "string" || !record(today) || !day(today.date) || !DAY_STATUSES.includes(today.status as KabinetDayStatus)
    || !record(documents) || !record(data.company) || typeof data.timezone !== "string") throw invalid("PANEL")
  const first = record(documents.first) && typeof documents.first.id === "string" && typeof documents.first.title === "string"
    ? { id: documents.first.id, title: documents.first.title } : null
  const file = record(data.file) ? { percent: count(data.file.percent), missing: count(data.file.missing) } : null
  const asked = data.fileRequest
  const fileRequest: KabinetPanel["fileRequest"] = record(asked) && (asked.state === "asked" || asked.state === "returned" || asked.state === "sent")
    ? { state: asked.state, origin: asked.origin === "self" ? "self" : "hr", questions: count(asked.questions), answered: count(asked.answered), dueOn: day(asked.dueOn) } : null
  const month = record(data.month) ? { workedDays: count(data.month.workedDays), lateCount: count(data.month.lateCount) } : null
  const certificates = record(data.certificates) ? { waiting: count(data.certificates.waiting), ready: count(data.certificates.ready) } : { waiting: 0, ready: 0 }
  const lead = record(data.lead) ? { pending: maybeCount(data.lead.pending), arrived: maybeCount(data.lead.arrived), expected: maybeCount(data.lead.expected) } : null
  return {
    person: { name: person.name, position: text(person.position), department: text(person.department), team: text(person.team), phone: text(person.phone), role: String(person.role ?? "") },
    company: { name: String(data.company.name ?? "") },
    timezone: data.timezone,
    today: { date: today.date as string, status: today.status as KabinetDayStatus, startedAt: text(today.startedAt), completedAt: text(today.completedAt), workedSeconds: count(today.workedSeconds) },
    leave: leaveOf(data.leave),
    documents: { turn: count(documents.turn), signed: count(documents.signed), first },
    requests: { pending: record(data.requests) ? count(data.requests.pending) : 0 },
    file, fileRequest, month, pay: typeof data.pay === "string" && MONTH.test(data.pay) ? data.pay : null, certificates, colleagues: count(data.colleagues), lead, news: newsOf(data.news),
  }
}

const DOCUMENT_STATES: readonly KabinetDocumentState[] = ["turn", "after_company", "signed", "declined", "closed"]
function documentOf(value: unknown): KabinetDocument {
  if (!record(value) || typeof value.id !== "string" || typeof value.title !== "string" || !DOCUMENT_STATES.includes(value.state as KabinetDocumentState)) throw invalid("DOCUMENTS")
  return { id: value.id, title: value.title, sentAt: text(value.sentAt), state: value.state as KabinetDocumentState, signedAt: text(value.signedAt), expiresAt: text(value.expiresAt) }
}
/** A link the phone's browser may open: the server's own address, never a scheme the app would hand to another app. */
function linkOf(response: unknown, what: string): string {
  const data = dataOf(response, what)
  if (typeof data.url !== "string" || !/^https?:\/\/[^\s/]+\/\S+$/.test(data.url)) throw invalid(what)
  return data.url
}

export async function readKabinetPanel(scope: string): Promise<KabinetPanel> {
  return panelOf(await read(scope, "PANEL", guard => api.getKabinetPanel(guard)))
}
export async function readKabinetDocuments(scope: string): Promise<KabinetDocuments> {
  const data = await read(scope, "DOCUMENTS", guard => api.getKabinetDocuments(guard))
  if (!Array.isArray(data.toSign) || !Array.isArray(data.documents) || data.toSign.length > 200 || data.documents.length > 200) throw invalid("DOCUMENTS")
  return { toSign: data.toSign.map(documentOf), documents: data.documents.map(documentOf) }
}
/** «İmzala»: a fresh link to the signing page; the WhatsApp link stops working after it. */
export async function openKabinetSigning(scope: string, documentId: string): Promise<string> {
  const guard = () => guardOfficeAttendance(scope)
  guard(); const response = await api.openKabinetSigning(documentId, guard); guard()
  return linkOf(response, "SIGNING")
}
/** The signed copy of the person's own part. */
export async function openKabinetCopy(scope: string, documentId: string): Promise<string> {
  const guard = () => guardOfficeAttendance(scope)
  guard(); const response = await api.openKabinetCopy(documentId, guard); guard()
  return linkOf(response, "COPY")
}

export async function readKabinetMyData(scope: string): Promise<KabinetMyData> {
  const data = await read(scope, "MY_DATA", guard => api.getKabinetMyData(guard))
  const dossier = data.dossier, masked = data.masked
  if (!record(dossier) || !record(dossier.person) || !record(dossier.family) || !Array.isArray(dossier.education) || !record(dossier.military)
    || !record(dossier.contract) || !record(masked)) throw invalid("MY_DATA")
  const { person, family, military, contract } = dossier as Record<string, Record<string, unknown>>
  const completeness = record(data.completeness) && Array.isArray(data.completeness.missing) ? data.completeness.missing : []
  return {
    dossier: {
      person: { legalName: text(person.legalName), birthDate: day(person.birthDate), docKind: text(person.docKind), registeredAddress: text(person.registeredAddress) },
      family: { maritalStatus: text(family.maritalStatus), members: (Array.isArray(family.members) ? family.members : []).filter(record)
        .map(member => ({ relation: String(member.relation ?? ""), name: String(member.name ?? ""), birthDate: day(member.birthDate) })) },
      education: (dossier.education as unknown[]).filter(record).map(item => ({ level: String(item.level ?? ""), institution: text(item.institution), speciality: text(item.speciality),
        graduatedYear: typeof item.graduatedYear === "number" ? item.graduatedYear : null })),
      military: { status: text(military.status) },
      contract: { number: text(contract.number), signedOn: day(contract.signedOn), term: text(contract.term), regime: text(contract.regime) },
    },
    masked: { fin: text(masked.fin), docNumber: text(masked.docNumber) },
    missing: completeness.filter((gap): gap is string => typeof gap === "string"),
  }
}

export async function readKabinetMonth(scope: string, month: string | null): Promise<KabinetMonth> {
  if (month !== null && !MONTH.test(month)) throw invalid("MONTH")
  const data = await read(scope, "MONTH", guard => api.getKabinetMonth(month, guard))
  if (typeof data.month !== "string" || !Array.isArray(data.months) || !Array.isArray(data.days) || !record(data.totals) || !day(data.today)) throw invalid("MONTH")
  const totals = data.totals
  return {
    month: data.month, months: data.months.filter((value): value is string => typeof value === "string" && MONTH.test(value)), today: data.today as string,
    timezone: String(data.timezone ?? ""), closed: data.closed === true,
    days: data.days.filter(record).filter(row => day(row.date)).map(row => ({
      date: row.date as string, kind: String(row.kind ?? ""), dayKind: record(row.dayKind) && names(row.dayKind.names) ? { names: names(row.dayKind.names)! } : null,
      calendarName: text(row.calendarName), isWorkingDay: row.isWorkingDay === true, startedAt: text(row.startedAt), completedAt: text(row.completedAt),
      workedSeconds: maybeCount(row.workedSeconds), lateSeconds: count(row.lateSeconds), earlyLeaveSeconds: count(row.earlyLeaveSeconds), corrected: row.corrected === true,
    })),
    totals: { workedDays: count(totals.workedDays), workedSeconds: count(totals.workedSeconds), lateCount: count(totals.lateCount), lateSeconds: count(totals.lateSeconds),
      absentCount: count(totals.absentCount), leaveDays: count(totals.leaveDays), sickDays: count(totals.sickDays) },
  }
}

export async function readKabinetColleagues(scope: string): Promise<KabinetColleagues> {
  const data = await read(scope, "COLLEAGUES", guard => api.getKabinetColleagues(guard))
  if (!Array.isArray(data.people)) throw invalid("COLLEAGUES")
  return {
    people: data.people.filter(record).filter(person => typeof person.id === "string" && typeof person.name === "string").map(person => ({
      id: person.id as string, name: person.name as string, position: text(person.position), department: text(person.department), workPhone: text(person.workPhone),
      onLeaveUntil: day(person.onLeaveUntil), me: person.me === true,
    })),
    capped: data.capped === true,
  }
}

export async function readKabinetTeamLeave(scope: string): Promise<KabinetTeamLeave> {
  const data = await read(scope, "TEAM_LEAVE", guard => api.getKabinetTeamLeave(guard))
  const unit = data.unit
  if (!day(data.today) || !day(data.to) || !record(unit) || !["department", "team", "company"].includes(unit.kind as string) || !Array.isArray(data.spans)) throw invalid("TEAM_LEAVE")
  return {
    today: data.today as string, to: data.to as string, unit: { kind: unit.kind as KabinetTeamLeave["unit"]["kind"], name: text(unit.name) },
    spans: data.spans.filter(record).filter(span => typeof span.id === "string" && day(span.from) && day(span.to)).map(span => ({
      id: span.id as string, name: String(span.name ?? ""), position: text(span.position), from: span.from as string, to: span.to as string, days: count(span.days), me: span.me === true,
    })),
  }
}

const TEAM_STATUSES: readonly KabinetTeamStatus[] = ["working", "paused", "left", "absent", "notYet", "away", "check"]
export async function readKabinetTeamToday(scope: string): Promise<KabinetTeamToday> {
  const data = await read(scope, "TEAM", guard => api.getKabinetTeamToday(guard))
  if (!Array.isArray(data.people)) throw invalid("TEAM")
  return {
    timezone: String(data.timezone ?? ""), expected: count(data.expected), arrived: count(data.arrived), late: count(data.late), absent: count(data.absent),
    away: count(data.away), notYet: count(data.notYet),
    people: data.people.filter(record).filter(person => typeof person.id === "string").map(person => ({
      id: person.id as string, name: String(person.name ?? ""), position: text(person.position),
      status: TEAM_STATUSES.includes(person.status as KabinetTeamStatus) ? person.status as KabinetTeamStatus : "check",
      since: text(person.since), late: person.late === true, lateSeconds: count(person.lateSeconds), away: names(person.away),
    })),
  }
}

export async function readKabinetApprovals(scope: string): Promise<KabinetApprovals> {
  const data = await read(scope, "APPROVALS", guard => api.getKabinetApprovals(guard))
  if (!Array.isArray(data.items)) throw invalid("APPROVALS")
  return {
    items: data.items.filter(record).filter(item => typeof item.id === "string" && typeof item.version === "string" && day(item.startDate) && day(item.endDate)).map(item => ({
      id: item.id as string, version: item.version as string, employeeName: String(item.employeeName ?? ""), kind: String(item.kind ?? ""),
      unit: item.unit === "HOURS" ? "HOURS" : "DAYS", names: names(item.names), startDate: item.startDate as string, endDate: item.endDate as string,
      startTime: text(item.startTime), endTime: text(item.endTime), reason: String(item.reason ?? ""), passesToHr: item.passesToHr === true, attachments: count(item.attachments),
    })),
    more: data.more === true,
  }
}
/** «Təsdiqlə» / «Rədd et»: refusing needs a reason the employee will read. */
export async function decideKabinetApproval(scope: string, id: string, input: KabinetDecision): Promise<{ status: string; passedToHr: boolean }> {
  const note = input.note?.trim() || null
  if (input.decision === "REJECTED" && (note?.length ?? 0) < 3) throw Object.assign(new Error("KABINET_DECISION_NOTE"), { code: "MTM_ATTENDANCE_DECISION_INVALID" })
  const guard = () => guardOfficeAttendance(scope)
  guard(); const response = await api.decideKabinetApproval(id, { ...input, note }, guard); guard()
  const data = dataOf(response, "DECISION")
  return { status: String(data.status ?? ""), passedToHr: data.passedToHr === true }
}

/** «Bütün elanlar»: every announcement for the person today, the coming birthdays and their own switch. */
export async function readKabinetNews(scope: string): Promise<KabinetNews> {
  const data = await read(scope, "NEWS", guard => api.getKabinetAnnouncements(guard))
  const news = newsOf(data)
  if (!news) throw invalid("NEWS")
  const mine = record(data.myBirthday) ? data.myBirthday : {}
  return { ...news, myBirthday: { known: mine.known === true, hidden: mine.hidden === true } }
}

export async function setKabinetBirthdayHidden(scope: string, hidden: boolean): Promise<{ hidden: boolean }> {
  const data = await read(scope, "BIRTHDAY", guard => api.setKabinetBirthdayHidden(hidden, guard))
  return { hidden: data.hidden === true }
}

// ── The wall ────────────────────────────────────────────────────────────────────────────────────────────────

/** Where a tile leads: a tab of Time, or one of the kabinet's sections. */
export type KabinetSection = "sign" | "docs" | "certificates" | "me" | "file" | "tabel" | "pay" | "leave" | "colleagues" | "approvals" | "team" | "news"
export type KabinetTarget = { tab: "OwnWorkday" | "OwnRequests" } | { section: KabinetSection }
export type KabinetWords = { key: string; values?: Record<string, string | number> }
export type KabinetTile = { id: string; icon: string; title: KabinetWords; desc: KabinetWords; hot?: boolean; action?: KabinetWords; go: KabinetTarget }
export type KabinetBlock = { id: "today" | "work" | "papers" | "lead" | "news"; title: KabinetWords; tiles: KabinetTile[] }

/** «09:02» of a moment, on the company's clock. */
export const hhmm = (iso: string | null, timezone: string) => {
  if (!iso) return ""
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone || undefined }).format(new Date(iso))
  } catch {
    return iso.slice(11, 16)
  }
}

/**
 * The panel as the kabinet draws it (src/components/kabinet/kabinet-panel.tsx in leaddrive-v2): «Bu gün», «İş vaxtım»,
 * «Sənədlər və məlumatlar» and, for a manager the CRM lets review or read their people, «Rəhbərlər üçün». The day is
 * marked in Time's own «Gün» tab and a request is written in «Sorğular», so those tiles open the tabs.
 */
export function kabinetWall(panel: KabinetPanel, options: { requestsAllowed: boolean }): KabinetBlock[] {
  const { today, timezone } = panel
  const dayTile: KabinetTile = today.status === "STARTED"
    ? { id: "day", icon: "time-outline", title: { key: "kabinet.today.atWork", values: { time: hhmm(today.startedAt, timezone) } }, desc: { key: "kabinet.today.markedInTime" }, go: { tab: "OwnWorkday" } }
    : today.status === "PAUSED"
      ? { id: "day", icon: "cafe-outline", title: { key: "kabinet.today.onBreak" }, desc: { key: "kabinet.today.onBreakDesc", values: { time: hhmm(today.startedAt, timezone) } }, go: { tab: "OwnWorkday" } }
      : today.status === "COMPLETED"
        ? { id: "day", icon: "checkmark-done-outline", title: { key: "kabinet.today.done", values: { from: hhmm(today.startedAt, timezone), to: hhmm(today.completedAt, timezone) } },
          desc: { key: "kabinet.today.markedInTime" }, go: { tab: "OwnWorkday" } }
        : { id: "day", icon: "time-outline", title: { key: "kabinet.today.notStarted" }, desc: { key: "kabinet.today.markedInTime" }, action: { key: "kabinet.app.dayOpen" }, go: { tab: "OwnWorkday" } }
  const signTile: KabinetTile = panel.documents.turn > 0
    ? { id: "toSign", icon: "create-outline", hot: true, title: { key: "kabinet.today.toSign", values: { count: panel.documents.turn } },
      desc: panel.documents.first ? { key: "kabinet.app.plain", values: { text: panel.documents.first.title } } : { key: "kabinet.tiles.signDesc" },
      action: { key: "kabinet.today.signNow" }, go: { section: "sign" } }
    : { id: "toSign", icon: "create-outline", title: { key: "kabinet.today.nothingToSign" }, desc: { key: "kabinet.today.nothingToSignDesc" }, go: { section: "sign" } }

  // What HR ask for the person's own file waits here until it is sent (owner, 2026-12-29).
  const asked = panel.fileRequest && panel.fileRequest.state !== "sent" ? panel.fileRequest : null
  const fileTile: KabinetTile[] = !asked ? [] : [{ id: "file", icon: "person-circle-outline", hot: true,
    title: asked.state === "returned" ? { key: "kabinet.file.hotReturned", values: { count: asked.questions } } : asked.origin === "self" ? { key: "kabinet.file.hotSelf" } : { key: "kabinet.file.hotAsked" },
    desc: asked.state === "returned" ? { key: "kabinet.file.hotReturnedText" } : asked.dueOn ? { key: "kabinet.file.hotAskedUntil", values: { answered: asked.answered, total: asked.questions, date: asked.dueOn } }
      : { key: "kabinet.file.waitingDesc", values: { answered: asked.answered, total: asked.questions } },
    action: { key: asked.state === "asked" && asked.answered > 0 ? "kabinet.file.continue" : "kabinet.file.answer" }, go: { section: "file" } }]

  const leave = panel.leave
  const leaveDesc: KabinetWords = leave?.state === "READY" && leave.remainingDays !== null
    ? { key: "kabinet.today.leaveLeft", values: { days: leave.remainingDays } }
    : leave?.eligibleFrom ? { key: "kabinet.today.leaveFrom", values: { date: leave.eligibleFrom } } : { key: "kabinet.today.leaveUnknown" }
  const work: KabinetTile[] = [
    { id: "leave", icon: "airplane-outline", title: { key: "kabinet.tiles.leave" }, desc: leaveDesc, go: { section: "leave" } },
    ...(options.requestsAllowed ? [{ id: "ask", icon: "chatbubbles-outline", title: { key: "kabinet.tiles.ask" },
      desc: panel.requests.pending > 0 ? { key: "kabinet.tiles.pending", values: { count: panel.requests.pending } } : { key: "kabinet.tiles.askDesc" },
      go: { tab: "OwnRequests" as const } }] : []),
    { id: "tabel", icon: "calendar-outline", title: { key: "kabinet.tiles.tabel" },
      desc: panel.month ? { key: "kabinet.tiles.tabelDays", values: { count: panel.month.workedDays } } : { key: "kabinet.tiles.tabelDesc" }, go: { section: "tabel" } },
    { id: "pay", icon: "wallet-outline", title: { key: "kabinet.tiles.pay" },
      desc: panel.pay ? { key: "kabinet.tiles.payReady", values: { month: panel.pay } } : { key: "kabinet.tiles.payDesc" }, go: { section: "pay" } },
  ]
  const papers: KabinetTile[] = [
    { id: "sign", icon: "create-outline", title: { key: "kabinet.tiles.sign" },
      desc: panel.documents.turn > 0 ? { key: "kabinet.tiles.documents", values: { count: panel.documents.turn } } : { key: "kabinet.tiles.signDesc" }, hot: panel.documents.turn > 0, go: { section: "sign" } },
    { id: "docs", icon: "folder-open-outline", title: { key: "kabinet.tiles.docs" },
      desc: panel.documents.signed > 0 ? { key: "kabinet.tiles.documents", values: { count: panel.documents.signed } } : { key: "kabinet.tiles.docsDesc" }, go: { section: "docs" } },
    { id: "certificates", icon: "ribbon-outline", title: { key: "kabinet.tiles.certificates" },
      desc: panel.certificates.waiting > 0 ? { key: "kabinet.tiles.pending", values: { count: panel.certificates.waiting } }
        : panel.certificates.ready > 0 ? { key: "kabinet.tiles.certificatesReady", values: { count: panel.certificates.ready } } : { key: "kabinet.tiles.certificatesDesc" },
      go: { section: "certificates" } },
    { id: "me", icon: "person-circle-outline", title: { key: "kabinet.tiles.me" },
      desc: panel.fileRequest?.state === "sent" ? { key: "kabinet.file.checkingDesc" } : panel.file && panel.file.missing > 0 ? { key: "kabinet.tiles.fileMissing", values: { count: panel.file.missing } } : panel.file ? { key: "kabinet.tiles.fileFull" } : { key: "kabinet.tiles.meDesc" },
      go: { section: "me" } },
    { id: "colleagues", icon: "people-outline", title: { key: "kabinet.tiles.colleagues" },
      desc: panel.colleagues > 0 ? { key: "kabinet.tiles.people", values: { count: panel.colleagues } } : { key: "kabinet.tiles.colleaguesDesc" }, go: { section: "colleagues" } },
  ]
  const lead = panel.lead
  const leadTiles: KabinetTile[] = !lead ? [] : [
    ...(lead.pending !== null ? [{ id: "approvals", icon: "checkmark-circle-outline", title: { key: "kabinet.tiles.approvals" },
      desc: lead.pending > 0 ? { key: "kabinet.tiles.pending", values: { count: lead.pending } } : { key: "kabinet.tiles.approvalsDesc" }, hot: lead.pending > 0,
      go: { section: "approvals" as const } }] : []),
    ...(lead.arrived !== null ? [{ id: "team", icon: "people-circle-outline", title: { key: "kabinet.tiles.team" },
      desc: lead.expected ? { key: "kabinet.team.arrived", values: { arrived: lead.arrived, expected: lead.expected } } : { key: "kabinet.tiles.teamDesc" },
      go: { section: "team" as const } }] : []),
  ]
  // «Elanlar və ad günləri»: the first announcements, then the nearest birthdays; drawn only when there is something to say.
  const news = panel.news
  const newsTiles: KabinetTile[] = !news ? [] : [
    ...news.announcements.map((one): KabinetTile => ({ id: `news-${one.id}`, icon: one.pinned ? "pin-outline" : "megaphone-outline",
      title: { key: "kabinet.app.plain", values: { text: one.title } },
      desc: one.pinned ? { key: "kabinet.news.pinned" } : { key: "kabinet.app.plain", values: { text: one.author ?? "" } }, go: { section: "news" } })),
    ...(news.birthdaysShown ? news.birthdays.slice(0, 3).map((person): KabinetTile => ({ id: `birthday-${person.agentId}`, icon: "gift-outline", hot: person.inDays === 0,
      title: person.me ? { key: "kabinet.news.you", values: { name: person.name } } : { key: "kabinet.app.plain", values: { text: person.name } },
      desc: person.inDays === 0 ? { key: "kabinet.news.birthdayToday" } : person.inDays === 1 ? { key: "kabinet.news.birthdayTomorrow" }
        : { key: "kabinet.news.birthdayOn", values: { date: person.date } }, go: { section: "news" } })) : []),
  ]
  return [
    { id: "today", title: { key: "kabinet.today.title" }, tiles: [dayTile, ...fileTile, signTile] },
    { id: "work", title: { key: "kabinet.blocks.work" }, tiles: work },
    { id: "papers", title: { key: "kabinet.blocks.papers" }, tiles: papers },
    ...(leadTiles.length ? [{ id: "lead" as const, title: { key: "kabinet.blocks.lead" }, tiles: leadTiles }] : []),
    ...(newsTiles.length ? [{ id: "news" as const, title: { key: news?.birthdaysShown ? "kabinet.news.title" : "kabinet.news.titleNoBirthdays" }, tiles: newsTiles }] : []),
  ]
}

/** The first number of a work phone as HR wrote it («+994 12 555 10 10, daxili 105»), for the dialler. */
export function dialNumber(workPhone: string | null): string | null {
  const head = workPhone?.match(/^[\s+\d()-]+/)?.[0] ?? ""
  const digits = head.replace(/[^\d+]/g, "")
  return /^\+?\d{5,15}$/.test(digits) ? digits : null
}
