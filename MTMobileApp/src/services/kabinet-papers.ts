import { formatLocalizedDate } from "../lib/format-localized-date"
import { api } from "./api"
import { guardOfficeAttendance } from "./attendance-session-guard"
import { dataOf, day, invalid, MONTH, read, record, text } from "./kabinet"

/**
 * «Maaşım» and «Arayışlar» of «Kabinetim» in Time (owner, 2026-12-26): the person's own approved payslips and the
 * certificates they ask HR for — the kabinet's own answers (leaddrive-v2 src/lib/mtm/payroll-store.ts and
 * certificates-store.ts). Sums are counted by the server; the phone only says them.
 */
export type PayslipSection = "paid" | "withheld" | "held" | "given" | "adjust"
/** `last` — the month's pay of the contract when the leave began; null — not one for all the leaves of the month. */
export type LeaveCompared = { average: number; floor: number; last: number | null; workDays: number; of: number }
/** How a line came out; every sum is in cents. A kind the app does not know yet is a line without its «how». */
export type PayslipHow =
  | { kind: "salary"; monthly: number; worked: number; of: number; changed: boolean }
  // Leave is paid by the average or, where that is more, by the salary for the same working days («leaveFloor»). `compared` — both sums, when the rule reached the leave.
  | { kind: "leave"; monthly: number; days: number; compared?: LeaveCompared }
  | { kind: "leaveFloor"; monthly: number; days: number; compared: LeaveCompared }
  | { kind: "trip"; earned: number; workDays: number; days: number }
  | { kind: "sick"; daily: number; days: number }
  | { kind: "overtime"; minutes: number; norm: number }
  | { kind: "offday"; within: number; over: number }
  | { kind: "night"; minutes: number; rate: number }
  | { kind: "tax"; base: number; relief: number }
  | { kind: "share"; percent: number; of: number }
  | { kind: "order"; number: string }
  | { kind: "on"; day: string }
  | { kind: "adjust"; gross: number; withheld: number }
export type PayslipLine = { key: string; section: PayslipSection; name: string | null; cents: number; how: PayslipHow | null; hand: boolean }
export type KabinetPayslip = { month: string; paidOn: string; currency: string; pay: number; lines: PayslipLine[] }

const SECTIONS: readonly PayslipSection[] = ["paid", "withheld", "held", "given", "adjust"]
/** What each kind is made of: a number that did not come makes the sentence false, so the line is said without it. */
const HOW: Record<PayslipHow["kind"], readonly string[]> = {
  salary: ["monthly", "worked", "of"], leave: ["monthly", "days"], leaveFloor: ["monthly", "days"], trip: ["earned", "workDays", "days"], sick: ["daily", "days"], overtime: ["minutes", "norm"],
  offday: ["within", "over"], night: ["minutes", "rate"], tax: ["base", "relief"], share: ["percent", "of"], order: [], on: [], adjust: ["gross", "withheld"],
}
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
function comparedOf(value: unknown): LeaveCompared | null {
  if (!record(value) || ![value.average, value.floor, value.workDays, value.of].every(number) || !(value.last === null || number(value.last))) return null
  return { average: value.average as number, floor: value.floor as number, last: value.last as number | null, workDays: value.workDays as number, of: value.of as number }
}
function howOf(value: unknown): PayslipHow | null {
  if (!record(value) || typeof value.kind !== "string" || !Object.prototype.hasOwnProperty.call(HOW, value.kind)) return null
  const kind = value.kind as PayslipHow["kind"]
  if (kind === "order") return text(value.number) ? { kind, number: value.number as string } : null
  if (kind === "on") return day(value.day) ? { kind, day: value.day as string } : null
  const numbers = HOW[kind].map(name => [name, value[name]] as const)
  if (numbers.some(([, one]) => !number(one))) return null
  if (kind === "leave" || kind === "leaveFloor") {
    const compared = comparedOf(value.compared)
    // Without the second sum the line of the larger one would be said by the formula of the smaller.
    if (kind === "leaveFloor" && !compared) return null
    return { kind, ...Object.fromEntries(numbers), ...(compared ? { compared } : {}) } as PayslipHow
  }
  return { kind, ...Object.fromEntries(numbers), ...(kind === "salary" ? { changed: value.changed === true } : {}) } as PayslipHow
}
function payslipOf(value: unknown): KabinetPayslip {
  const result = record(value) && record(value.result) ? value.result : null
  if (!record(value) || !result || typeof value.month !== "string" || !MONTH.test(value.month) || !day(value.paidOn) || typeof result.pay !== "number" || !Array.isArray(result.lines)) throw invalid("PAY")
  const lines = result.lines.map((line): PayslipLine => {
    // A line that is not read would leave a payslip whose lines do not add up.
    if (!record(line) || typeof line.key !== "string" || !SECTIONS.includes(line.section as PayslipSection) || typeof line.cents !== "number") throw invalid("PAY")
    return { key: line.key, section: line.section as PayslipSection, name: text(line.name), cents: line.cents, how: howOf(line.how), hand: line.hand === true }
  })
  return { month: value.month, paidOn: value.paidOn as string, currency: text(value.currency) ?? "AZN", pay: result.pay, lines }
}
/** The newest month first, as the server sends them. */
export async function readKabinetPay(scope: string): Promise<KabinetPayslip[]> {
  const data = await read(scope, "PAY", guard => api.getKabinetPay(guard))
  if (!Array.isArray(data.slips)) throw invalid("PAY")
  return data.slips.map(payslipOf)
}

const SYMBOLS: Record<string, string> = { AZN: "₼", USD: "$", EUR: "€", GBP: "£", RUB: "₽", TRY: "₺" }
/** «1 400,50», «1,400.50» in English — as the CRM writes it. */
export function sumText(cents: number, language: string): string {
  const english = language.toLowerCase().startsWith("en"), [whole, rest] = (Math.abs(cents) / 100).toFixed(2).split(".")
  return `${whole!.replace(/\B(?=(\d{3})+$)/g, english ? "," : "\u00a0")}${english ? "." : ","}${rest}`
}
export const moneyText = (cents: number, currency: string, language: string) => `${sumText(cents, language)}\u00a0${SYMBOLS[currency] ?? currency}`
const capital = (value: string, language: string) => value ? (language.toLowerCase().startsWith("az") && value[0] === "i" ? "İ" : value[0]!.toUpperCase()) + value.slice(1) : value
/** «Yanvar 2027», «Январь 2027»: a month that opens a sentence. */
export function monthTitle(month: string, language: string): string {
  return `${capital(formatLocalizedDate(`${month}-15T12:00:00.000Z`, language, { month: "long", timeZone: "UTC" }), language)} ${month.slice(0, 4)}`
}

type Say = (key: string, values?: Record<string, string | number>) => string
/**
 * A payslip in the words of whoever reads it — the same sentences HR and the kabinet show
 * (src/components/mtm/payslip-words.ts in leaddrive-v2).
 */
export function payslipWords(say: Say, language: string) {
  const dayOf = (value: string) => formatLocalizedDate(`${value}T12:00:00.000Z`, language, { day: "numeric", month: "long", timeZone: "UTC" })
  const hours = (minutes: number) => {
    const whole = Math.floor(minutes / 60), rest = minutes % 60
    return [whole || !rest ? say("kabinet.payslip.hours", { count: whole }) : "", rest ? say("kabinet.payslip.minutes", { count: rest }) : ""].filter(Boolean).join(" ")
  }
  const name = (line: PayslipLine) => {
    if (line.name) return line.name
    const [root, rest] = line.key.split(".")
    if (root === "adjust") return say("kabinet.payslip.lines.adjust", { month: rest && MONTH.test(rest) ? formatLocalizedDate(`${rest}-15T12:00:00.000Z`, language, { month: "long", timeZone: "UTC" }) : "" })
    return say(`kabinet.payslip.lines.${root}`)
  }
  const how = (line: PayslipLine, currency: string): string | null => {
    const about = line.how, money = (cents: number) => moneyText(cents, currency, language), tell = (key: string, values?: Record<string, string | number>) => say(`kabinet.payslip.how.${key}`, values)
    if (!about) return line.hand && line.section === "withheld" ? say("kabinet.payslip.byHand") : null
    switch (about.kind) {
      case "salary": return about.worked === about.of && !about.changed ? tell("salaryFull", { count: about.of }) : tell(about.changed ? "salaryChanged" : "salary", { monthly: money(about.monthly), of: about.of, worked: about.worked })
      case "leave": case "leaveFloor": {
        const mean = tell("leave", { monthly: money(about.monthly), count: about.days }), by = about.compared
        if (!by) return mean
        const own = by.last === null ? tell("leaveSalarySum", { count: by.workDays, sum: money(by.floor) }) : tell("leaveSalary", { monthly: money(by.last), of: by.of, worked: by.workDays, sum: money(by.floor) })
        // A row too long for the phone breaks before «×» or «=», never between the sign and its number.
        return `${mean} = ${money(by.average)}\n${own}`.replace(/ ([×=:]) /g, " $1\u00a0") + `\n${about.kind === "leaveFloor" ? tell("leaveTopUp", { sum: money(line.cents - by.average) }) : tell("leaveMore")}`
      }
      case "trip": return tell("trip", { earned: money(about.earned), of: about.workDays, count: about.days })
      case "sick": return tell("sick", { daily: money(about.daily), count: about.days })
      case "overtime": return tell("overtime", { hours: hours(about.minutes), norm: hours(about.norm) })
      case "offday": return about.within && about.over ? tell("offdayBoth", { within: hours(about.within), over: hours(about.over) }) : tell(about.over ? "offdayOver" : "offdayWithin", { hours: hours(about.within + about.over) })
      case "night": return tell("night", { hours: hours(about.minutes), rate: about.rate })
      case "tax": return about.relief ? tell("tax", { base: money(about.base), relief: money(about.relief) }) : tell("taxPlain", { base: money(about.base) })
      case "share": return tell("share", { percent: String(about.percent).replace(".", language.startsWith("en") ? "." : ","), of: money(about.of) })
      case "order": return tell("order", { number: about.number })
      case "on": return dayOf(about.day)
      case "adjust": return tell("adjust", { gross: money(about.gross), withheld: money(about.withheld) })
    }
  }
  return { name, how }
}

// ── Arayışlar ───────────────────────────────────────────────────────────────────────────────────────────────

export const CERTIFICATE_KINDS = ["work", "pay"] as const
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number]
export type CertificateState = "asked" | "ready" | "declined" | "withdrawn"
export type KabinetCertificate = {
  id: string; kind: CertificateKind; state: CertificateState; addressee: string; askedAt: string
  number: string | null; issuedOn: string | null
  /** A file with the company's signature and stamp, or a sheet HR hands over. */
  delivery: "file" | "paper" | null
  declineReason: string | null
}
export type KabinetCertificateAsk = { kind: CertificateKind; addressee: string; note: string }
export const CERTIFICATE_ADDRESSEE_MAX = 150
export const CERTIFICATE_NOTE_MAX = 300

const STATES: readonly CertificateState[] = ["asked", "ready", "declined", "withdrawn"]
function certificateOf(value: unknown): KabinetCertificate {
  if (!record(value) || typeof value.id !== "string" || !CERTIFICATE_KINDS.includes(value.kind as CertificateKind) || !STATES.includes(value.state as CertificateState) || typeof value.askedAt !== "string") throw invalid("CERTIFICATES")
  return { id: value.id, kind: value.kind as CertificateKind, state: value.state as CertificateState, addressee: typeof value.addressee === "string" ? value.addressee : "", askedAt: value.askedAt,
    number: text(value.number), issuedOn: day(value.issuedOn), delivery: value.delivery === "file" || value.delivery === "paper" ? value.delivery : null, declineReason: text(value.declineReason) }
}
export async function readKabinetCertificates(scope: string): Promise<KabinetCertificate[]> {
  const data = await read(scope, "CERTIFICATES", guard => api.getKabinetCertificates(guard))
  if (!Array.isArray(data.certificates)) throw invalid("CERTIFICATES")
  return data.certificates.map(certificateOf)
}
export async function askKabinetCertificate(scope: string, input: KabinetCertificateAsk): Promise<KabinetCertificate> {
  return certificateOf(await read(scope, "CERTIFICATES", guard => api.askKabinetCertificate({ kind: input.kind, addressee: input.addressee.trim(), note: input.note.trim() }, guard)))
}
/** The person takes their own request back while HR have not answered. */
export async function withdrawKabinetCertificate(scope: string, id: string): Promise<void> {
  const guard = () => guardOfficeAttendance(scope)
  guard(); const response = await api.withdrawKabinetCertificate(id, guard); guard()
  dataOf(response, "CERTIFICATES")
}
