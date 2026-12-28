jest.mock("../../src/services/attendance-session-guard", () => ({ guardOfficeAttendance: jest.fn() }))
jest.mock("../../src/services/api", () => ({ api: { getKabinetPay: jest.fn(), getKabinetCertificates: jest.fn(), askKabinetCertificate: jest.fn(), withdrawKabinetCertificate: jest.fn() } }))
import i18next from "i18next"
import az from "../../src/i18n/locales/az.json"
import en from "../../src/i18n/locales/en.json"
import ru from "../../src/i18n/locales/ru.json"
import { api } from "../../src/services/api"
import { moneyText, monthTitle, payslipWords, readKabinetCertificates, readKabinetPay, sumText, withdrawKabinetCertificate, type PayslipHow, type PayslipLine } from "../../src/services/kabinet-papers"

// «Maaşım» and «Arayışlar» in Time (owner, 2026-12-26). Every sum is made up.
const locale = i18next.createInstance()
beforeAll(async () => { await locale.init({ lng: "az", fallbackLng: false, resources: { ru: { translation: ru }, az: { translation: az }, en: { translation: en } }, interpolation: { escapeValue: false } }) })
const line = (patch: Partial<PayslipLine>): PayslipLine => ({ key: "salary", section: "paid", name: null, cents: 100, how: null, hand: false, ...patch })
const words = (language: "az" | "ru" | "en") => payslipWords((key, values) => String(locale.t(key, { ...values, lng: language })), language)

const HOWS: PayslipHow[] = [
  { kind: "salary", monthly: 130_000, worked: 21, of: 21, changed: false }, { kind: "salary", monthly: 130_000, worked: 20, of: 22, changed: false }, { kind: "salary", monthly: 130_000, worked: 22, of: 22, changed: true },
  { kind: "leave", monthly: 130_000, days: 5 }, { kind: "trip", earned: 250_000, workDays: 42, days: 2 }, { kind: "sick", daily: 4_100, days: 3 }, { kind: "overtime", minutes: 150, norm: 9_960 },
  { kind: "offday", within: 240, over: 0 }, { kind: "offday", within: 0, over: 240 }, { kind: "offday", within: 60, over: 180 }, { kind: "night", minutes: 480, rate: 20 },
  { kind: "tax", base: 98_200, relief: 20_000 }, { kind: "tax", base: 98_200, relief: 0 }, { kind: "share", percent: 0.5, of: 98_200 }, { kind: "order", number: "4-M" }, { kind: "on", day: "2026-12-15" },
  { kind: "adjust", gross: 1_500, withheld: 300 },
  { kind: "leave", monthly: 121_600, days: 7, compared: { average: 28_000, floor: 25_000, last: 100_000, workDays: 5, of: 20 } }, { kind: "leaveFloor", monthly: 100_000, days: 21, compared: { average: 69_079, floor: 75_000, last: 100_000, workDays: 15, of: 20 } },
  { kind: "leaveFloor", monthly: 100_000, days: 21, compared: { average: 69_079, floor: 75_000, last: null, workDays: 15, of: 20 } },
]
const KEYS = ["salary", "addition", "trip", "leave", "sick", "other", "overtime", "offday", "night", "bonus.0", "incomeTax", "social", "unemployment", "medical", "leavePaid", "advance", "adjust.2026-11"]

it("says every line and every way it can come out in all three languages, with nothing left unfilled", () => {
  for (const language of ["az", "ru", "en"] as const) {
    const said = [...KEYS.map(key => words(language).name(line({ key }))), ...HOWS.map(how => words(language).how(line({ how }), "AZN"))]
    for (const sentence of said) { expect(sentence).toBeTruthy(); expect(sentence).not.toMatch(/kabinet\.|\{\{|undefined|NaN/) }
  }
})

it("counts in the language's own forms", () => {
  expect(words("ru").how(line({ how: HOWS[0]! }), "AZN")).toBe("Отработан весь 21 рабочий день")
  expect(words("ru").how(line({ how: HOWS[6]! }), "AZN")).toBe("2 часа 30 минут, вдвойне. Норма месяца 166 часов")
  expect(words("en").how(line({ how: HOWS[13]! }), "AZN")).toBe("0.5% of 982.00\u00a0₼")
  expect(words("az").name(line({ key: "extra.0", name: "Yol pulu" }))).toBe("Yol pulu")
  // A tax somebody wrote over the count says so; a sum HR wrote themselves needs no excuse.
  expect(words("az").how(line({ key: "incomeTax", section: "withheld", hand: true }), "AZN")).toBe(az.kabinet.payslip.byHand)
  expect(words("az").how(line({ key: "extra.0", hand: true }), "AZN")).toBeNull()
})

it("writes a sum and a month as the CRM does", () => {
  expect(moneyText(123_456_789, "AZN", "az")).toBe("1\u00a0234\u00a0567,89\u00a0₼")
  expect(moneyText(123_456, "USD", "en")).toBe("1,234.56\u00a0$")
  expect(moneyText(5, "KZT", "ru")).toBe("0,05\u00a0KZT")
  expect(sumText(-1_200, "az")).toBe("12,00")
  expect(monthTitle("2026-06", "az")).toBe("İyun 2026")
  expect(monthTitle("2026-06", "ru")).toBe("Июнь 2026")
})

it("keeps the line and drops a «how» it cannot say; refuses a payslip it cannot read whole", async () => {
  const slip = (lines: unknown[]) => ({ month: "2026-12", paidOn: "2026-12-28", currency: "AZN", result: { pay: 100, lines } })
  const answer = (lines: unknown[]) => (api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [slip(lines)] } })
  answer([line({ how: { kind: "dividend", of: 3 } as never }), line({ how: { kind: "leave", monthly: null, days: 5 } as never }), line({ how: { kind: "toString" } as never })])
  expect((await readKabinetPay("org:me"))[0]!.lines.map(one => one.how)).toEqual([null, null, null])
  // Lines that do not add up to the sum are worse than no payslip.
  answer([line({}), { key: "x", section: "unknown", cents: 5 }])
  await expect(readKabinetPay("org:me")).rejects.toThrow("KABINET_PAY_INVALID")
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [{ ...slip([]), month: "2026-13" }] } })
  await expect(readKabinetPay("org:me")).rejects.toThrow("KABINET_PAY_INVALID")
})

it("reads the certificates and passes the server's refusal on", async () => {
  ;(api.getKabinetCertificates as jest.Mock).mockResolvedValue({ success: true, data: { certificates: [{ id: "c1", kind: "pay", state: "ready", addressee: "Bank", askedAt: "2027-01-10T06:00:00.000Z", number: "5-A", issuedOn: "2027-01-11", delivery: "file", declineReason: null, note: "x" }] } })
  await expect(readKabinetCertificates("org:me")).resolves.toEqual([{ id: "c1", kind: "pay", state: "ready", addressee: "Bank", askedAt: "2027-01-10T06:00:00.000Z", number: "5-A", issuedOn: "2027-01-11", delivery: "file", declineReason: null }])
  const decided = Object.assign(new Error("Conflict"), { status: 409, code: "MTM_ATTENDANCE_CERTIFICATE_DECIDED" })
  ;(api.withdrawKabinetCertificate as jest.Mock).mockRejectedValue(decided)
  await expect(withdrawKabinetCertificate("org:me", "c1")).rejects.toBe(decided)
})

// Leave pay is not less than the salary for the same working days (owner, 2026-12-28; the accountant's example).
it("says both sums of a leave and what was added, as the CRM does", () => {
  const said = (language: "az" | "ru" | "en", how: PayslipHow, cents: number) => words(language).how(line({ key: "leave", cents, how }), "AZN")!.replace(/\u00a0/g, " ").split("\n")
  const floor: PayslipHow = { kind: "leaveFloor", monthly: 100_000, days: 21, compared: { average: 69_079, floor: 75_000, last: 100_000, workDays: 15, of: 20 } }
  expect(said("az", floor, 75_000)).toEqual(["21 gün. Orta aylıq 1 000,00 ₼ : 30,4 × 21 = 690,79 ₼", "Maaşla: 1 000,00 ₼ : 20 iş günü × 15 = 750,00 ₼", "Məzuniyyət pulu maaşdan az olmur, fərq 59,21 ₼"])
  expect(said("ru", floor, 75_000)[2]).toBe("Отпускные не меньше оклада, доплата 59,21 ₼")
  // The average is more: nothing was added.
  expect(said("ru", { kind: "leave", monthly: 121_600, days: 7, compared: { average: 28_000, floor: 25_000, last: 100_000, workDays: 5, of: 20 } }, 28_000)).toEqual(["7 дней. Средний месяц 1 216,00 ₼ : 30,4 × 7 = 280,00 ₼", "По окладу: 1 000,00 ₼ : 20 рабочих дней × 5 = 250,00 ₼", "Платится большее"])
  // Two leaves of one month, begun by different salaries: the days and the sum, without one formula for both.
  expect(said("ru", { ...floor, compared: { ...floor.compared!, last: null, workDays: 2 } } as PayslipHow, 75_000)[1]).toBe("По окладу: 2 рабочих дня = 750,00 ₼")
  // A payslip approved before the rule has one sum.
  expect(said("az", { kind: "leave", monthly: 130_000, days: 5 }, 21_382)).toEqual(["5 gün. Orta aylıq 1 300,00 ₼ : 30,4 × 5"])
})

it("does not say the larger sum by the formula of the smaller", async () => {
  const compared = { average: 69_079, floor: 75_000, last: 100_000, workDays: 15, of: 20 }, leave = (patch: Record<string, unknown>) => line({ key: "leave", how: { kind: "leaveFloor", monthly: 100_000, days: 21, compared, ...patch } as never })
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [{ month: "2027-02", paidOn: "2027-03-05", currency: "AZN", result: { pay: 100, lines: [leave({}), leave({ compared: undefined }), leave({ compared: { ...compared, floor: "750" } }), leave({ kind: "leave", compared: { average: 1 } })] } }] } })
  expect((await readKabinetPay("org:me"))[0]!.lines.map(one => one.how)).toEqual([{ kind: "leaveFloor", monthly: 100_000, days: 21, compared }, null, null, { kind: "leave", monthly: 100_000, days: 21 }])
})
