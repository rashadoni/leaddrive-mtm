/** Mobile mirror of the narrow attendance API. No withdrawn HRM surface. */
export const ATTENDANCE_KINDS = ["ANNUAL_LEAVE", "SICK_LEAVE", "TIME_OFF", "HOURLY_ABSENCE", "BUSINESS_TRIP", "REMOTE_WORK", "OVERTIME", "TIME_CORRECTION"] as const
export type AttendanceKind = typeof ATTENDANCE_KINDS[number]
export type AttendanceInput = {
  clientRequestId: string; kind: AttendanceKind; unit: "DAYS" | "HOURS"
  startDate: string; endDate: string; startTime?: string; endTime?: string
  reason: string; attachmentIds: string[]
}
export type AttendanceDayKindSnapshot = { code: string; names: Record<"az" | "ru" | "en", string> }
export type AttendanceRequest = {
  id: string; clientRequestId: string; status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED"
  startDate: string; endDate: string; reason: string; submittedAt: string
  decisionNote: string | null; decidedAt: string | null; cancelledAt: string | null; version: string
  details: { kind: AttendanceKind | "HR_RECORD"; dayKind?: AttendanceDayKindSnapshot; unit: "DAYS" | "HOURS"; startTime: string | null; endTime: string | null; timezone: string; attachmentIds: string[] }
}
/** Who will decide the employee's requests (server 2026-11-02): managers by name, HR as a role. Absent from an older server. */
export type AttendanceApprovalRoute = { twoStep: boolean; managers: string[] }
export type AttendanceQuota = {
  month: string; limits: { version: string | null; monthlyMinutes: number; monthlyRequests: number }
  usedMinutes: number; usedRequests: number; remainingMinutes: number; remainingRequests: number
  approval?: AttendanceApprovalRoute
}
/** The employee's own annual leave (leaddrive-v2 `leave-store.ts` `readOwnLeave`); days are null while HR has not recorded the hire date. */
export type AttendanceLeave = {
  balance: { remainingDays: number | null }
  preview: { days: number; holidays: string[]; before: number | null; after: number | null } | null
}
/** Calendar days a whole-day request covers, both ends counted; null while a date is incomplete or the end comes first. */
export function attendanceCalendarDays(startDate: string, endDate: string): number | null {
  if (!attendanceDate(startDate) || !attendanceDate(endDate) || endDate < startDate) return null
  return Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1
}
/**
 * The sentence the request form says about who decides (owner, 2026-11-02, from
 * the HRSS clip: the form shows its approval chain before it is sent).
 */
export function attendanceApprovalSentence(route: AttendanceApprovalRoute): { key: string; names: string } {
  const names = route.managers.join(", ")
  if (route.twoStep) return { key: route.managers.length ? "attendanceRequests.approvalTwoStep" : "attendanceRequests.approvalNoManager", names }
  return { key: route.managers.length ? "attendanceRequests.approvalOneStep" : "attendanceRequests.approvalHrOnly", names }
}
export type AttendanceDocument = { clientAttachmentId: string; path: string; scopeKey: string; uploadedId?: string }
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
/** Opaque deduplication identity, not an authentication secret. Persist before sending. */
export function attendanceUuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16)
    return (char === "x" ? value : (value & 3) | 8).toString(16)
  })
}
export function attendanceDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
export function attendanceNeedsHours(kind: AttendanceKind): boolean {
  return ["HOURLY_ABSENCE", "OVERTIME", "TIME_CORRECTION"].includes(kind)
}
export function validAttendanceInput(input: AttendanceInput): boolean {
  if (!UUID_PATTERN.test(input.clientRequestId) || !ATTENDANCE_KINDS.includes(input.kind)
    || !attendanceDate(input.startDate) || !attendanceDate(input.endDate) || input.endDate < input.startDate
    || new Date(`${input.endDate}T00:00Z`).getTime() - new Date(`${input.startDate}T00:00Z`).getTime() > 365 * 86_400_000
    || input.reason.trim().length < 3 || input.reason.trim().length > 1000
    || input.attachmentIds.length > 3 || input.attachmentIds.some(id => !UUID_PATTERN.test(id)) || new Set(input.attachmentIds).size !== input.attachmentIds.length) return false
  if (input.unit === "HOURS") {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.startTime ?? "")
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.endTime ?? "")) return false
    if (input.startDate === input.endDate) return input.endTime! > input.startTime!
    // Only a full time correction may cross midnight. These are civil dates;
    // the server resolves its frozen timezone and rejects DST gaps/folds or
    // an actual elapsed interval longer than 24 hours.
    return input.kind === "TIME_CORRECTION" && input.endTime! <= input.startTime!
      && new Date(`${input.endDate}T00:00Z`).getTime() - new Date(`${input.startDate}T00:00Z`).getTime() === 86_400_000
  }
  return input.unit === "DAYS" && !input.startTime && !input.endTime && !attendanceNeedsHours(input.kind)
}
export function attendanceErrorKey(error: unknown): string {
  const code = typeof error === "string" ? error : (error as { code?: string })?.code
  if (code?.includes("MINUTES_LIMIT") || code?.includes("COUNT_LIMIT")) return "attendanceRequests.quotaExceeded"
  if (code?.includes("OVERLAP")) return "attendanceRequests.overlap"
  if (code?.includes("ALREADY_DECIDED") || code?.includes("CHANGED")) return "attendanceRequests.changed"
  if (code?.includes("LOCAL_TIME_INVALID")) return "attendanceRequests.localTimeInvalid"
  if (code?.includes("CORRECTION_OUTSIDE_MARKS")) return "attendanceRequests.correctionOutsideMarks"
  if (code?.includes("CORRECTION")) return "attendanceRequests.correctionFailed"
  if (code?.includes("DOCUMENT")) return "attendanceRequests.documentFailed"
  if (code?.includes("DISABLED") || code?.includes("SELF_REQUIRED")) return "attendanceRequests.unavailable"
  return "attendanceRequests.failed"
}
