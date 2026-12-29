jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("../../src/components/LightScreenStatusBar", () => () => null)
jest.mock("react-native-fs", () => ({ __esModule: true, default: { unlink: jest.fn() } }))
jest.mock("../../src/components/PhotoCaptureModal", () => ({ __esModule: true, default: () => null }))
jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"))
import React from "react"
import { Linking } from "react-native"
import TestRenderer, { act } from "react-test-renderer"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import ru from "../../src/i18n/locales/ru.json"
import en from "../../src/i18n/locales/en.json"
import az from "../../src/i18n/locales/az.json"
import { officeAgent, officeBootstrap } from "../../test-support/office-attendance"

// «Kabinetim» in Time (owner, 2026-12-21, step 4 of the approved mockup). Every name and number is made up.
const mockAuth = { agent: officeAgent }
const mockBootstrap = { data: officeBootstrap() }
const mockNavigate = jest.fn(), mockGoBack = jest.fn()
jest.mock("../../src/store/auth", () => ({ useAuthStore: (selector?: (value: unknown) => unknown) => selector ? selector(mockAuth) : mockAuth }))
jest.mock("../../src/store/bootstrap", () => ({ useBootstrapStore: (selector: (value: unknown) => unknown) => selector(mockBootstrap) }))
jest.mock("../../src/services/attendance-session-guard", () => ({ officeAttendanceScope: () => "org-fixture:office-fixture", guardOfficeAttendance: jest.fn() }))
jest.mock("../../src/services/attendance-requests", () => ({ attendanceAccessDenied: (error: { status?: number }) => [401, 403, 404].includes(error?.status ?? 0) }))
jest.mock("../../src/services/api", () => ({ api: {
  getKabinetPanel: jest.fn(), getKabinetDocuments: jest.fn(), openKabinetSigning: jest.fn(), openKabinetCopy: jest.fn(), getKabinetMyData: jest.fn(),
  getKabinetMonth: jest.fn(), getKabinetColleagues: jest.fn(), getKabinetTeamLeave: jest.fn(), getKabinetTeamToday: jest.fn(),
  getKabinetApprovals: jest.fn(), decideKabinetApproval: jest.fn(), getKabinetAnnouncements: jest.fn(), setKabinetBirthdayHidden: jest.fn(),
  getKabinetPay: jest.fn(), getKabinetCertificates: jest.fn(), askKabinetCertificate: jest.fn(), withdrawKabinetCertificate: jest.fn(),
} }))
const mockOpenFile = jest.fn(), mockForgetFiles = jest.fn()
jest.mock("../../src/services/kabinet-files", () => ({ openKabinetFile: (...args: unknown[]) => mockOpenFile(...args), forgetKabinetFiles: () => mockForgetFiles() }))
jest.mock("@react-navigation/native", () => ({ useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }) }))
jest.mock("../../src/hooks/useTabBarHeight", () => ({ useHeaderTop: () => 12, useTabBarPadding: () => 24 }))
// The screens load on focus: here, once, as the first focus would.
jest.mock("../../src/hooks/useAutoRefresh", () => ({ useAutoRefresh: (refresh: () => void) => { require("react").useEffect(() => { refresh() }, []) } }))
import KabinetScreen from "../../src/screens/attendance/KabinetScreen"
import KabinetSectionScreen from "../../src/screens/attendance/KabinetSectionScreen"
import { api } from "../../src/services/api"
import type { KabinetSection } from "../../src/services/kabinet"

const locale = i18next.createInstance(), roots: TestRenderer.ReactTestRenderer[] = []
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer
  await act(async () => { tree = TestRenderer.create(<I18nextProvider i18n={locale}>{element}</I18nextProvider>) })
  roots.push(tree); await settle(); await settle(); return tree
}
const node = (tree: TestRenderer.ReactTestRenderer, id: string) => tree.root.findAll(item => item.props.testID === id, { deep: false })[0]
const texts = (tree: TestRenderer.ReactTestRenderer) => tree.root.findAllByType("Text" as never).map(item => [item.props.children].flat().join("")).join("\n")
async function press(tree: TestRenderer.ReactTestRenderer, id: string) { await act(async () => { node(tree, id).props.onPress() }); await settle() }
async function type(tree: TestRenderer.ReactTestRenderer, id: string, value: string) { await act(async () => { node(tree, id).props.onChangeText(value) }) }
const section = (name: KabinetSection) => render(<KabinetSectionScreen route={{ params: { section: name } }} />)

const panel = {
  person: { name: "Aylin Demo", position: "Mütəxəssis", department: "Marketinq", team: null, phone: "+994500000000", language: "az", role: "EMPLOYEE" },
  company: { name: "Nümunə MMC", slug: "numune" }, timezone: "Asia/Baku",
  today: { date: "2027-01-11", status: "STARTED", startedAt: "2027-01-11T05:02:00.000Z", completedAt: null, workedSeconds: 7200 },
  leave: { state: "READY", hireDate: "2024-03-03", workYear: { from: "2026-03-03", to: "2027-03-02" }, baseDays: 21, extraDays: 0, carryDays: 0, entitledDays: 21, usedDays: 7, plannedDays: 0, remainingDays: 14, eligibleFrom: null },
  documents: { turn: 1, signed: 1, first: { id: "cdocturn000000000000000001", title: "Məzuniyyət əmri № 47-M" } },
  requests: { pending: 0 }, file: { percent: 100, missing: 0 }, month: { workedDays: 7, lateCount: 1 }, colleagues: 3, lead: null, requestKinds: [], pay: "2026-12", certificates: { waiting: 1, ready: 0 },
}
const documents = {
  toSign: [
    { id: "cdocturn000000000000000001", title: "Məzuniyyət əmri № 47-M", source: "leave_order", sentAt: "2027-01-10T06:00:00.000Z", status: "waiting", state: "turn", signedAt: null, expiresAt: "2027-02-09T06:00:00.000Z" },
    { id: "cdocafter00000000000000001", title: "Əmək müqaviləsinə əlavə", source: "file", sentAt: "2027-01-10T06:00:00.000Z", status: "waiting", state: "after_company", signedAt: null, expiresAt: null },
  ],
  documents: [{ id: "cdocsigned0000000000000001", title: "Daxili qaydalar", source: "file", sentAt: "2027-01-02T06:00:00.000Z", status: "completed", state: "signed", signedAt: "2027-01-03T07:00:00.000Z", expiresAt: null }],
}

beforeAll(async () => { await locale.init({ lng: "az", fallbackLng: "az", resources: { ru: { translation: ru }, az: { translation: az }, en: { translation: en } }, interpolation: { escapeValue: false } }) })
beforeEach(() => {
  jest.clearAllMocks()
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: panel })
  ;(api.getKabinetDocuments as jest.Mock).mockResolvedValue({ success: true, data: documents })
  jest.spyOn(Linking, "openURL").mockResolvedValue(true)
})
afterEach(async () => { await act(async () => { roots.splice(0).forEach(root => root.unmount()) }); await settle() })

it("draws the kabinet as Time's first screen and opens a tab or a section from its tiles", async () => {
  const tree = await render(<KabinetScreen />)
  const shown = texts(tree)
  expect(shown).toContain("Kabinetim")
  expect(shown).toContain("Xoş gəldiniz, Aylin")
  expect(shown).toContain("İşdəsiniz · 09:02-dən")
  expect(shown).toContain("Məzuniyyət qalığı: 14 gün")
  expect(shown).toContain("Məzuniyyət əmri № 47-M")
  expect(shown).toContain("İş vaxtım")
  expect(shown).toContain("Sənədlər və məlumatlar")
  expect(node(tree, "kabinet-block-lead")).toBeUndefined()
  await press(tree, "kabinet-tile-day")
  expect(mockNavigate).toHaveBeenLastCalledWith("OwnWorkday")
  await press(tree, "kabinet-tile-toSign")
  expect(mockNavigate).toHaveBeenLastCalledWith("KabinetSection", { section: "sign" })
  await press(tree, "kabinet-tile-colleagues")
  expect(mockNavigate).toHaveBeenLastCalledWith("KabinetSection", { section: "colleagues" })
})

it("says the kabinet is not for this person when the server refuses", async () => {
  ;(api.getKabinetPanel as jest.Mock).mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403, code: "KABINET_NOT_FOR_YOU" }))
  const tree = await render(<KabinetScreen />)
  expect(node(tree, "kabinet-unavailable").props.children).toBe(az.kabinet.errors.KABINET_NOT_FOR_YOU)
})

it("opens the signing page of one's own turn, and says when the company signs first", async () => {
  ;(api.openKabinetSigning as jest.Mock).mockResolvedValue({ success: true, data: { url: "https://crm.example.test/sign/token-fixture" } })
  const tree = await section("sign")
  expect(texts(tree)).toContain(az.kabinet.sign.turn)
  expect(texts(tree)).toContain(az.kabinet.sign.afterCompany)
  expect(node(tree, "kabinet-sign-open-cdocafter00000000000000001")).toBeUndefined()
  await press(tree, "kabinet-sign-open-cdocturn000000000000000001")
  expect(api.openKabinetSigning).toHaveBeenCalledWith("cdocturn000000000000000001", expect.any(Function))
  expect(Linking.openURL).toHaveBeenCalledWith("https://crm.example.test/sign/token-fixture")
  // Back from the browser, the list is read again.
  expect(api.getKabinetDocuments).toHaveBeenCalledTimes(2)
})

it("says the server's reason when the document no longer waits", async () => {
  ;(api.openKabinetSigning as jest.Mock).mockRejectedValue(Object.assign(new Error("Conflict"), { status: 409, code: "KABINET_DOCUMENT_NOT_WAITING" }))
  const tree = await section("sign")
  await press(tree, "kabinet-sign-open-cdocturn000000000000000001")
  expect(Linking.openURL).not.toHaveBeenCalled()
  expect(node(tree, "kabinet-sign-problem").props.children).toBe(az.kabinet.errors.KABINET_DOCUMENT_NOT_WAITING)
})

it("opens the signed copy of one's own document", async () => {
  ;(api.openKabinetCopy as jest.Mock).mockResolvedValue({ success: true, data: { url: "https://crm.example.test/api/v1/sign/copy/copy-fixture" } })
  const tree = await section("docs")
  expect(texts(tree)).toContain("Daxili qaydalar")
  await press(tree, "kabinet-doc-copy-cdocsigned0000000000000001")
  expect(Linking.openURL).toHaveBeenCalledWith("https://crm.example.test/api/v1/sign/copy/copy-fixture")
})

it("shows the colleagues by department with their work phone, and dials it", async () => {
  ;(api.getKabinetColleagues as jest.Mock).mockResolvedValue({ success: true, data: { today: "2027-01-11", capped: false, people: [
    { id: "c1", name: "Aylin Demo", position: "Mütəxəssis", department: "Marketinq", team: null, workPhone: null, onLeaveUntil: null, me: true },
    { id: "c2", name: "Kamal Nümunə", position: "Rəhbər", department: "Marketinq", team: null, workPhone: "+994 12 555 10 10, daxili 105", onLeaveUntil: null, me: false },
    { id: "c3", name: "Rauf Sınaq", position: null, department: "Satış", team: null, workPhone: null, onLeaveUntil: "2027-01-20", me: false },
  ] } })
  const tree = await section("colleagues")
  const shown = texts(tree)
  expect(shown).toContain("Marketinq")
  expect(shown).toContain("+994 12 555 10 10, daxili 105")
  expect(shown).toContain("Məzuniyyətdə · 20 yanvar-dək")
  await press(tree, "kabinet-colleague-call-c2")
  expect(Linking.openURL).toHaveBeenCalledWith("tel:+994125551010")
  expect(node(tree, "kabinet-colleague-call-c1")).toBeUndefined()
  await type(tree, "kabinet-colleagues-search", "satis")
  expect(node(tree, "kabinet-colleague-c2")).toBeUndefined()
  expect(node(tree, "kabinet-colleague-c3")).toBeDefined()
})

it("asks a manager for a reason before refusing, then sends the decision", async () => {
  const item = { id: "11111111-2222-4333-8444-555555555555", version: "2027-01-11T06:00:00.000Z", employeeName: "Aylin Demo", teamName: null, kind: "SICK_LEAVE", unit: "DAYS",
    names: { az: "Xəstəlik", ru: "Больничный", en: "Sick leave" }, startDate: "2027-01-12", endDate: "2027-01-13", startTime: null, endTime: null, reason: "Həkim tövsiyəsi",
    submittedAt: "2027-01-11T06:00:00.000Z", passesToHr: false, attachments: 0 }
  ;(api.getKabinetApprovals as jest.Mock).mockResolvedValue({ success: true, data: { items: [item], more: false } })
  ;(api.decideKabinetApproval as jest.Mock).mockResolvedValue({ success: true, data: { status: "REJECTED", passedToHr: false } })
  const tree = await section("approvals")
  expect(texts(tree)).toContain("Xəstəlik · 12 yanvar – 13 yanvar")
  await press(tree, `kabinet-approval-reject-${item.id}`)
  await press(tree, `kabinet-approval-reject-send-${item.id}`)
  expect(api.decideKabinetApproval).not.toHaveBeenCalled()
  expect(node(tree, "kabinet-approvals-notice").props.children).toBe(az.kabinet.errors.MTM_ATTENDANCE_DECISION_INVALID)
  await type(tree, `kabinet-approval-why-${item.id}`, "Həmin günlər planlaşdırılıb")
  await press(tree, `kabinet-approval-reject-send-${item.id}`)
  expect(api.decideKabinetApproval).toHaveBeenCalledWith(item.id, { decision: "REJECTED", version: item.version, note: "Həmin günlər planlaşdırılıb" }, expect.any(Function))
  expect(node(tree, "kabinet-approvals-notice").props.children).toBe("Aylin Demo — rədd edildi. Əməkdaş bildiriş alacaq.")
})

it("shows a manager's people today as the HR page counts them", async () => {
  ;(api.getKabinetTeamToday as jest.Mock).mockResolvedValue({ success: true, data: { today: "2027-01-11", timezone: "Asia/Baku", expected: 2, arrived: 1, late: 1, absent: 0, away: 0, notYet: 1, people: [
    { id: "p1", name: "Aylin Demo", position: null, department: "Marketinq", team: null, status: "working", since: "2027-01-11T05:20:00.000Z", late: true, lateSeconds: 1200, away: null },
    { id: "p2", name: "Rauf Sınaq", position: null, department: "Marketinq", team: null, status: "notYet", since: null, late: false, lateSeconds: 0, away: null },
  ] } })
  const tree = await section("team")
  const shown = texts(tree)
  expect(node(tree, "kabinet-team-arrived").props.children).toBe("Gəlib: 1 / 2")
  expect(shown).toContain("İşdədir · 09:20-dən")
  expect(shown).toContain("20 dəqiqə gecikib")
  expect(shown).toContain(az.kabinet.team.status.notYet)
})

it("shows the own file with the secret numbers masked and HR's gaps by name", async () => {
  ;(api.getKabinetMyData as jest.Mock).mockResolvedValue({ success: true, data: {
    version: 3, dossier: { person: { legalName: "Demo Aylin", birthDate: "1990-04-02", docKind: "id_card", registeredAddress: "Bakı, Nümunə küç. 1" },
      family: { maritalStatus: null, members: [] }, education: [], military: { status: null }, contract: { number: "12", signedOn: "2024-03-03", term: null, regime: null } },
    masked: { fin: "••••P7Q", docNumber: null, ssn: null }, completeness: { percent: 80, missing: ["maritalStatus", "education"] }, childrenUnder14: 0, updatedAt: null, editable: false,
  } })
  const tree = await section("me")
  const shown = texts(tree)
  expect(shown).toContain("Mütəxəssis")
  expect(shown).toContain("Demo Aylin")
  expect(shown).toContain(az.kabinet.me.hidden.replace("{{value}}", "••••P7Q"))
  expect(shown).toContain(az.kabinet.dossier.docKinds.id_card)
  expect(node(tree, "kabinet-my-data-missing").props.children).toBe("Boş qalanlar: ailə vəziyyəti, təhsil")
  // A birthday and the day of a contract with their year (until 2026-12-29 the app said «2 aprel»).
  expect(shown.split("\n")).toEqual(expect.arrayContaining(["2 aprel 1990", "3 mart 2024"]))
  // Something changed: the person says so from here.
  await press(tree, "kabinet-my-data-file")
  expect(mockNavigate).toHaveBeenLastCalledWith("KabinetSection", { section: "file" })
})

it("shows the month as the timesheet counts it and moves between the months the server offers", async () => {
  const month = (key: string) => ({ month: key, months: ["2027-01", "2026-12"], today: "2027-01-11", timezone: "Asia/Baku", closed: false,
    days: [{ date: `${key}-04`, kind: "WORKED", dayKind: null, calendarName: null, isWorkingDay: true, startedAt: `${key}-04T05:10:00.000Z`, completedAt: `${key}-04T14:00:00.000Z`,
      workedSeconds: 30_600, expectedSeconds: 28_800, lateSeconds: 600, earlyLeaveSeconds: 0, corrected: false }],
    totals: { workedDays: 1, workedSeconds: 30_600, lateCount: 1, lateSeconds: 600, earlyLeaveCount: 0, absentCount: 0, leaveDays: 0, sickDays: 0, isComplete: true } })
  ;(api.getKabinetMonth as jest.Mock).mockImplementation(async (key: string | null) => ({ success: true, data: month(key ?? "2027-01") }))
  const tree = await section("tabel")
  expect(node(tree, "kabinet-tabel-month").props.children).toBe("yanvar 2027")
  expect(texts(tree)).toContain("09:10 – 18:00")
  expect(texts(tree)).toContain("10 dəqiqə gecikmə")
  await press(tree, "kabinet-tabel-older")
  expect(api.getKabinetMonth).toHaveBeenLastCalledWith("2026-12", expect.any(Function))
  expect(node(tree, "kabinet-tabel-month").props.children).toBe("dekabr 2026")
})

it("shows «Elanlar və ad günləri» on the wall and every announcement with its text; hides one's own birthday", async () => {
  const announcement = { id: "ann-1", title: "Yeni il tətili", body: "Ofis bağlıdır.", pinned: true, department: null, showUntil: null, publishedAt: "2026-12-20T09:00:00.000Z", author: "Kadrlar", updatedAt: "x", notified: true }
  const birthday = { agentId: "p1", name: "Leyla Demo", position: null, department: "Satış", date: "2027-01-14", inDays: 3, me: false }
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: { ...panel, news: { announcements: [announcement], total: 1, birthdaysShown: true, birthdays: [birthday] } } })
  const wall = await render(<KabinetScreen />)
  expect(node(wall, "kabinet-block-news")).toBeTruthy()
  expect(texts(wall)).toContain("Elanlar və ad günləri")
  expect(texts(wall)).toContain("Yeni il tətili")
  expect(texts(wall)).toContain("Ad günü · 14 yanvar")
  await press(wall, "kabinet-tile-birthday-p1")
  expect(mockNavigate).toHaveBeenCalledWith("KabinetSection", { section: "news" })

  ;(api.getKabinetAnnouncements as jest.Mock).mockResolvedValue({ success: true, data: { today: "2027-01-11", announcements: [announcement], total: 1, birthdaysShown: true, birthdays: [birthday], myBirthday: { known: true, hidden: false } } })
  ;(api.setKabinetBirthdayHidden as jest.Mock).mockResolvedValue({ success: true, data: { hidden: true } })
  const tree = await section("news")
  expect(texts(tree)).toContain("Ofis bağlıdır.")
  expect(texts(tree)).toContain("Leyla Demo")
  expect(texts(tree)).toContain("həmkarlara görünür")
  ;(api.getKabinetAnnouncements as jest.Mock).mockResolvedValue({ success: true, data: { today: "2027-01-11", announcements: [announcement], total: 1, birthdaysShown: true, birthdays: [birthday], myBirthday: { known: true, hidden: true } } })
  await press(tree, "kabinet-own-birthday-toggle")
  expect(api.setKabinetBirthdayHidden).toHaveBeenCalledWith(true, expect.any(Function))
  expect(texts(tree)).toContain("gizlədilib")
})

// ── «Maaşım» and «Arayışlar» (owner, 2026-12-26) ────────────────────────────────────────────────────────────

const slip = (month: string, pay: number, lines: unknown[]) => ({ month, paidOn: `${month}-28`, currency: "AZN", result: { lines, gross: 0, withheld: 0, held: 0, given: 0, adjust: 0, pay, employer: null, complete: true, notes: [] } })
const december = slip("2026-12", 74_350, [
  { key: "salary", section: "paid", name: null, cents: 118_182, how: { kind: "salary", monthly: 130_000, worked: 20, of: 22, changed: false }, hand: false },
  { key: "leave", section: "paid", name: null, cents: 21_382, how: { kind: "leave", monthly: 130_000, days: 5 }, hand: false },
  { key: "bonus.0", section: "paid", name: null, cents: 10_000, how: { kind: "order", number: "4-M" }, hand: false },
  { key: "extra.0", section: "paid", name: "Yol pulu", cents: 2_000, how: null, hand: true },
  { key: "incomeTax", section: "withheld", name: null, cents: 2_346, how: { kind: "tax", base: 98_200, relief: 20_000 }, hand: false },
  { key: "unemployment", section: "withheld", name: null, cents: 758, how: { kind: "share", percent: 0.5, of: 151_564 }, hand: false },
  { key: "advance", section: "given", name: null, cents: 50_000, how: { kind: "on", day: "2026-12-15" }, hand: false },
  { key: "adjust.2026-11", section: "adjust", name: null, cents: -1_200, how: { kind: "adjust", gross: -1_500, withheld: -300 }, hand: false },
])
const november = slip("2026-11", 110_000, [{ key: "salary", section: "paid", name: null, cents: 130_000, how: { kind: "salary", monthly: 130_000, worked: 21, of: 21, changed: false }, hand: false }])

it("says on the wall which month's payslip is ready and opens «Maaşım»; the sum is not on the wall", async () => {
  const tree = await render(<KabinetScreen />)
  expect(node(tree, "kabinet-tile-pay-desc").props.children).toBe("Dekabr 2026 hazırdır")
  expect(node(tree, "kabinet-tile-certificates-desc").props.children).toBe("1 baxılır")
  await press(tree, "kabinet-tile-pay")
  expect(mockNavigate).toHaveBeenLastCalledWith("KabinetSection", { section: "pay" })
  // A payslip the person before opened does not stay on the phone.
  expect(mockForgetFiles).toHaveBeenCalled()
})

it("shows the newest payslip with how each line came out, and the earlier month by the arrow", async () => {
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [december, november] } })
  const tree = await section("pay")
  expect(node(tree, "kabinet-pay-sum").props.children).toBe("743,50\u00a0₼")
  const shown = texts(tree)
  expect(node(tree, "kabinet-pay-month").props.children).toBe("Dekabr 2026")
  expect(shown).toContain("Ödəniş günü: 28 dekabr")
  expect(shown).toContain("1\u00a0300,00\u00a0₼ : 22 iş günü × 20 gün")
  expect(shown).toContain("5 gün. Orta aylıq 1\u00a0300,00\u00a0₼ : 30,4 × 5")
  expect(shown).toContain("Əmr № 4-M")
  expect(shown).toContain("Yol pulu")
  expect(shown).toContain("982,00\u00a0₼ gəlirdən 200,00\u00a0₼ güzəşt çıxılıb")
  expect(shown).toContain("1\u00a0515,64\u00a0₼ məbləğin 0,5 %-i")
  expect(shown).toContain("Fərq: noyabr")
  // What is held back and what was paid already are taken off; a difference against the person is a minus too.
  for (const sum of ["1\u00a0181,82", "−23,46", "−500,00", "−12,00"]) expect(shown.split("\n")).toContain(sum)
  await press(tree, "kabinet-pay-older")
  expect(node(tree, "kabinet-pay-month").props.children).toBe("Noyabr 2026")
  expect(node(tree, "kabinet-pay-sum").props.children).toBe("1\u00a0100,00\u00a0₼")
  expect(texts(tree)).toContain("Bütün 21 iş günü işlənib")
  expect(node(tree, "kabinet-pay-part-withheld")).toBeUndefined()
  await press(tree, "kabinet-pay-file")
  expect(mockOpenFile).toHaveBeenCalledWith("org-fixture:office-fixture", { kind: "pay", month: "2026-11", name: "Maaşım 2026-11" })
})

it("shows both sums of a leave paid by the salary, each on its line", async () => {
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [slip("2027-02", 84_900, [
    { key: "leave", section: "paid", name: null, cents: 75_000, how: { kind: "leaveFloor", monthly: 100_000, days: 21, compared: { average: 69_079, floor: 75_000, last: 100_000, workDays: 15, of: 20 } }, hand: false },
  ])] } })
  const shown = texts(await section("pay")).replace(/\u00a0/g, " ")
  expect(shown.split("\n")).toEqual(expect.arrayContaining(["750,00", "21 gün. Orta aylıq 1 000,00 ₼ : 30,4 × 21 = 690,79 ₼", "Maaşla: 1 000,00 ₼ : 20 iş günü × 15 = 750,00 ₼", "Məzuniyyət pulu maaşdan az olmur, fərq 59,21 ₼"]))
})

it("says there is no payslip yet, and that a file did not open", async () => {
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [] } })
  expect(texts(await section("pay"))).toContain(az.kabinet.pay.none)
  ;(api.getKabinetPay as jest.Mock).mockResolvedValue({ success: true, data: { slips: [november] } })
  mockOpenFile.mockRejectedValueOnce(new Error("offline"))
  const tree = await section("pay")
  // One month has no arrows: the card names it.
  expect(node(tree, "kabinet-pay-older")).toBeUndefined()
  expect(texts(tree)).toContain("Noyabr 2026. Ödəniş günü: 28 noyabr")
  await press(tree, "kabinet-pay-file")
  expect(node(tree, "kabinet-pay-problem").props.children).toBe(az.kabinet.app.noFile)
})

const certificate = (id: string, patch: Record<string, unknown> = {}) => ({ id, kind: "work", state: "asked", addressee: "Bank", askedAt: "2027-01-10T06:00:00.000Z", number: null, issuedOn: null, delivery: null, declineReason: null, ...patch })
const certificates = [
  certificate("cert-asked"),
  certificate("cert-file", { kind: "pay", state: "ready", addressee: "Səfirlik", number: "5-A", issuedOn: "2027-01-08", delivery: "file" }),
  certificate("cert-paper", { state: "ready", addressee: "", number: "4-A", issuedOn: "2027-01-05", delivery: "paper" }),
  certificate("cert-declined", { state: "declined", declineReason: "Sınaq müddəti" }),
]

it("lists every certificate by what became of it, and opens the ready file", async () => {
  ;(api.getKabinetCertificates as jest.Mock).mockResolvedValue({ success: true, data: { certificates } })
  const tree = await section("certificates")
  const shown = texts(tree)
  // Where it is taken to is said as that, never as who gives it.
  expect(shown).toContain("Bank üçün")
  expect(shown).not.toContain("· Bank")
  expect(shown).toContain("Səfirlik üçün")
  expect(shown).toContain("10 yanvar istəmisiniz")
  expect(shown).toContain("№ 5-A, 8 yanvar")
  expect(shown).toContain("№ 4-A, 5 yanvar. Kağızda hazırdır, kadrlar şöbəsindən götürün")
  expect(shown).toContain("Verilməyib: Sınaq müddəti")
  // A printed one is not a file, and only a request HR have not answered can be taken back.
  expect(node(tree, "kabinet-certificate-file-cert-paper")).toBeUndefined()
  expect(node(tree, "kabinet-certificate-withdraw-cert-file")).toBeUndefined()
  await press(tree, "kabinet-certificate-file-cert-file")
  expect(mockOpenFile).toHaveBeenCalledWith("org-fixture:office-fixture", { kind: "certificate", id: "cert-file", name: "Maaş barədə arayış 5-A" })
})

it("asks for the certificate the person tapped, and takes a waiting one back", async () => {
  ;(api.getKabinetCertificates as jest.Mock).mockResolvedValue({ success: true, data: { certificates: [] } })
  ;(api.askKabinetCertificate as jest.Mock).mockResolvedValue({ success: true, data: certificate("cert-new", { kind: "pay" }) })
  const tree = await section("certificates")
  expect(texts(tree)).toContain(az.kabinet.certificates.none)
  expect(node(tree, "kabinet-certificate-form")).toBeUndefined()
  await press(tree, "kabinet-certificate-kind-pay")
  await type(tree, "kabinet-certificate-where", " Bank ")
  ;(api.getKabinetCertificates as jest.Mock).mockResolvedValue({ success: true, data: { certificates: [certificate("cert-new", { kind: "pay" })] } })
  await press(tree, "kabinet-certificate-ask")
  expect(api.askKabinetCertificate).toHaveBeenCalledWith({ kind: "pay", addressee: "Bank", note: "" }, expect.any(Function))
  expect(node(tree, "kabinet-certificates-notice").props.children).toBe(az.kabinet.certificates.sent)
  expect(node(tree, "kabinet-certificate-form")).toBeUndefined()
  ;(api.withdrawKabinetCertificate as jest.Mock).mockResolvedValue({ success: true, data: { id: "cert-new" } })
  // Taking one back leaves what is being typed for another.
  await press(tree, "kabinet-certificate-kind-work")
  await type(tree, "kabinet-certificate-where", "Bağça")
  await press(tree, "kabinet-certificate-withdraw-cert-new")
  expect(node(tree, "kabinet-certificate-where").props.value).toBe("Bağça")
  expect(api.withdrawKabinetCertificate).toHaveBeenCalledWith("cert-new", expect.any(Function))
  expect(node(tree, "kabinet-certificates-notice").props.children).toBe(az.kabinet.certificates.withdrawn)
})

it("says the same certificate already waits, keeps what was typed and reads the list again", async () => {
  ;(api.getKabinetCertificates as jest.Mock).mockResolvedValue({ success: true, data: { certificates: [] } })
  ;(api.askKabinetCertificate as jest.Mock).mockRejectedValue(Object.assign(new Error("Conflict"), { status: 409, code: "MTM_ATTENDANCE_CERTIFICATE_ASKED" }))
  const tree = await section("certificates")
  await press(tree, "kabinet-certificate-kind-work")
  await type(tree, "kabinet-certificate-where", "Bağça")
  await press(tree, "kabinet-certificate-ask")
  expect(node(tree, "kabinet-certificates-notice").props.children).toBe(az.kabinet.errors.MTM_ATTENDANCE_CERTIFICATE_ASKED)
  expect(node(tree, "kabinet-certificate-where").props.value).toBe("Bağça")
  expect(api.getKabinetCertificates).toHaveBeenCalledTimes(2)
})
