jest.mock("../../src/services/attendance-session-guard", () => ({ guardOfficeAttendance: jest.fn() }))
jest.mock("../../src/services/api", () => ({ api: {
  getKabinetPanel: jest.fn(), openKabinetSigning: jest.fn(), openKabinetCopy: jest.fn(), decideKabinetApproval: jest.fn(), getKabinetMyData: jest.fn(),
  getKabinetAnnouncements: jest.fn(), setKabinetBirthdayHidden: jest.fn(),
} }))
import az from "../../src/i18n/locales/az.json"
import en from "../../src/i18n/locales/en.json"
import ru from "../../src/i18n/locales/ru.json"
import { api } from "../../src/services/api"
import {
  decideKabinetApproval, dialNumber, kabinetWall, openKabinetSigning, readKabinetMyData, readKabinetNews, readKabinetPanel, setKabinetBirthdayHidden, type KabinetPanel,
} from "../../src/services/kabinet"

// «Kabinetim» in Time (owner, 2026-12-21): the kabinet's own panel, from the same server stores. Names are made up.
const panel = (patch: Partial<KabinetPanel> = {}): KabinetPanel => ({
  person: { name: "Aylin Demo", position: "Mütəxəssis", department: "Marketinq", team: null, phone: "+994500000000", role: "EMPLOYEE" },
  company: { name: "Nümunə MMC" }, timezone: "Asia/Baku",
  today: { date: "2027-01-11", status: "STARTED", startedAt: "2027-01-11T05:02:00.000Z", completedAt: null, workedSeconds: 7200 },
  leave: { state: "READY", remainingDays: 14, entitledDays: 21, usedDays: 7, plannedDays: 0, workYear: { from: "2026-03-03", to: "2027-03-02" }, eligibleFrom: null },
  documents: { turn: 1, signed: 3, first: { id: "cdocfixture000000000000001", title: "Məzuniyyət əmri № 47-M" } },
  requests: { pending: 1 }, file: { percent: 80, missing: 2 }, fileRequest: null, month: { workedDays: 7, lateCount: 1 }, pay: null, certificates: { waiting: 0, ready: 0 }, colleagues: 12, lead: null, news: null,
  ...patch,
})
const holiday = { id: "a1", title: "Yeni il tətili", body: "Ofis bağlıdır.", pinned: true, department: null, showUntil: null, publishedAt: "2026-12-20T09:00:00.000Z", author: "Kadrlar" }
const birthdays = () => [
  { agentId: "p1", name: "Leyla Demo", position: null, department: "Satış", date: "2027-01-11", inDays: 0, me: false },
  { agentId: "p2", name: "Orxan Demo", position: "Sürücü", department: null, date: "2027-01-12", inDays: 1, me: false },
  { agentId: "p3", name: "Aylin Demo", position: null, department: null, date: "2027-01-15", inDays: 4, me: true },
  { agentId: "p4", name: "Vüsal Demo", position: null, department: null, date: "2027-01-20", inDays: 9, me: false },
]
const tileIds = (blocks: ReturnType<typeof kabinetWall>) => blocks.map(block => `${block.id}: ${block.tiles.map(tile => tile.id).join(",")}`)

it("draws the kabinet's blocks for an employee, with the day and the document waiting first", () => {
  const blocks = kabinetWall(panel(), { requestsAllowed: true })
  expect(tileIds(blocks)).toEqual(["today: day,toSign", "work: leave,ask,tabel,pay", "papers: sign,docs,certificates,me,colleagues"])
  const [day, toSign] = blocks[0]!.tiles
  // The day is on the company's clock: 05:02 UTC is 09:02 in Baku.
  expect(day).toMatchObject({ title: { key: "kabinet.today.atWork", values: { time: "09:02" } }, go: { tab: "OwnWorkday" } })
  expect(toSign).toMatchObject({ hot: true, desc: { values: { text: "Məzuniyyət əmri № 47-M" } }, action: { key: "kabinet.today.signNow" }, go: { section: "sign" } })
  expect(blocks[1]!.tiles[0]).toMatchObject({ desc: { key: "kabinet.today.leaveLeft", values: { days: 14 } }, go: { section: "leave" } })
  expect(blocks[1]!.tiles[1]).toMatchObject({ desc: { key: "kabinet.tiles.pending", values: { count: 1 } }, go: { tab: "OwnRequests" } })
  expect(blocks[2]!.tiles[3]).toMatchObject({ desc: { key: "kabinet.tiles.fileMissing", values: { count: 2 } } })
})

it("leaves requests out when the company closed them, and the manager's block only to a manager", () => {
  expect(tileIds(kabinetWall(panel(), { requestsAllowed: false }))[1]).toBe("work: leave,tabel,pay")
  const lead = kabinetWall(panel({ lead: { pending: 2, arrived: 4, expected: 6 } }), { requestsAllowed: true })
  expect(tileIds(lead).at(-1)).toBe("lead: approvals,team")
  expect(lead.at(-1)!.tiles[1]).toMatchObject({ desc: { key: "kabinet.team.arrived", values: { arrived: 4, expected: 6 } }, go: { section: "team" } })
  // A login the CRM lets only read his people: the team, no queue.
  expect(tileIds(kabinetWall(panel({ lead: { pending: null, arrived: 1, expected: 2 } }), { requestsAllowed: true })).at(-1)).toBe("lead: team")
})

it("says on the tile which payslip is ready — never the sum — and whether a certificate waits or can be taken", () => {
  const tile = (patch: Partial<KabinetPanel>, id: string) => kabinetWall(panel(patch), { requestsAllowed: true }).flatMap(block => block.tiles).find(one => one.id === id)
  expect(tile({}, "pay")).toMatchObject({ desc: { key: "kabinet.tiles.payDesc" }, go: { section: "pay" } })
  expect(tile({ pay: "2026-12" }, "pay")).toMatchObject({ desc: { key: "kabinet.tiles.payReady", values: { month: "2026-12" } } })
  expect(tile({}, "certificates")).toMatchObject({ desc: { key: "kabinet.tiles.certificatesDesc" }, go: { section: "certificates" } })
  expect(tile({ certificates: { waiting: 1, ready: 2 } }, "certificates")).toMatchObject({ desc: { key: "kabinet.tiles.pending", values: { count: 1 } } })
  expect(tile({ certificates: { waiting: 0, ready: 2 } }, "certificates")).toMatchObject({ desc: { key: "kabinet.tiles.certificatesReady", values: { count: 2 } } })
})

it("says each state of the day, and nothing to sign is not a hot tile", () => {
  const day = (status: KabinetPanel["today"]["status"], completedAt: string | null = null) =>
    kabinetWall(panel({ today: { date: "2027-01-11", status, startedAt: status === "NONE" ? null : "2027-01-11T05:02:00.000Z", completedAt, workedSeconds: 0 }, documents: { turn: 0, signed: 0, first: null } }), { requestsAllowed: true })[0]!.tiles
  expect(day("NONE")[0]).toMatchObject({ title: { key: "kabinet.today.notStarted" }, action: { key: "kabinet.app.dayOpen" } })
  expect(day("PAUSED")[0]).toMatchObject({ title: { key: "kabinet.today.onBreak" }, desc: { values: { time: "09:02" } } })
  expect(day("COMPLETED", "2027-01-11T14:10:00.000Z")[0]).toMatchObject({ title: { key: "kabinet.today.done", values: { from: "09:02", to: "18:10" } } })
  expect(day("NONE")[1]).toMatchObject({ title: { key: "kabinet.today.nothingToSign" } })
  expect(day("NONE")[1]!.hot).toBeUndefined()
})

it("puts what HR ask about the person's own file beside the day, until it is sent (2026-12-29)", () => {
  const wall = (fileRequest: KabinetPanel["fileRequest"]) => kabinetWall(panel({ fileRequest }), { requestsAllowed: true })
  const asked = wall({ state: "asked", origin: "hr", questions: 8, answered: 3, dueOn: "2027-01-15" })
  expect(tileIds(asked)[0]).toBe("today: day,file,toSign")
  expect(asked[0]!.tiles[1]).toMatchObject({ hot: true, title: { key: "kabinet.file.hotAsked" }, desc: { key: "kabinet.file.hotAskedUntil", values: { answered: 3, total: 8, date: "2027-01-15" } }, action: { key: "kabinet.file.continue" }, go: { section: "file" } })
  expect(wall({ state: "returned", origin: "hr", questions: 1, answered: 0, dueOn: null })[0]!.tiles[1]).toMatchObject({ title: { key: "kabinet.file.hotReturned", values: { count: 1 } }, action: { key: "kabinet.file.answer" } })
  const sent = wall({ state: "sent", origin: "hr", questions: 8, answered: 8, dueOn: null })
  expect(tileIds(sent)[0]).toBe("today: day,toSign"); expect(sent[2]!.tiles[3]).toMatchObject({ id: "me", desc: { key: "kabinet.file.checkingDesc" } })
})

it("names every key the wall says in all three languages", () => {
  const keys = new Set<string>()
  const lead = panel({ lead: { pending: 0, arrived: 0, expected: 0 }, leave: null, file: null, month: null })
  const withNews = panel({ news: { announcements: [holiday, { ...holiday, id: "a2", pinned: false }], total: 2, birthdaysShown: true, birthdays: birthdays() } })
  const papers = panel({ pay: "2026-12", certificates: { waiting: 1, ready: 0 } }), taken = panel({ certificates: { waiting: 0, ready: 1 } })
  const asked = (["asked", "returned", "sent"] as const).flatMap(state => (["hr", "self"] as const).flatMap(origin => [0, 2].map(answered => panel({ fileRequest: { state, origin, questions: 4, answered, dueOn: answered ? "2027-01-12" : null } }))))
  const newsOff = panel({ news: { announcements: [holiday], total: 1, birthdaysShown: false, birthdays: [] } })
  for (const status of ["NONE", "STARTED", "PAUSED", "COMPLETED"] as const)
    for (const each of [panel({ today: { ...panel().today, status } }), lead, withNews, newsOff, papers, taken, ...asked])
      for (const block of kabinetWall(each, { requestsAllowed: true })) {
        keys.add(block.title.key)
        for (const tile of block.tiles) for (const words of [tile.title, tile.desc, tile.action]) if (words) keys.add(words.key)
      }
  const read = (dictionary: Record<string, unknown>, key: string) => key.split(".").reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], dictionary)
  for (const dictionary of [az, ru, en]) for (const key of keys) expect([key, typeof read(dictionary, key)]).toEqual([key, "string"])
})

it("keeps the kabinet's words in the same shape in all three languages", () => {
  const shape = (value: unknown, path = ""): string[] => typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, inner]) => shape(inner, `${path}.${key}`)) : [path]
  expect(shape(az.kabinet).sort()).toEqual(shape(ru.kabinet).sort())
  expect(shape(az.kabinet).sort()).toEqual(shape(en.kabinet).sort())
})

it("reads the panel and keeps only what it draws", async () => {
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: { ...panel(), person: { ...panel().person, language: "az", secret: "x" }, company: { name: "Nümunə MMC", slug: "numune" }, requestKinds: [] } })
  const read = await readKabinetPanel("org:me")
  expect(read.person).toEqual(panel().person)
  expect(read.company).toEqual({ name: "Nümunə MMC" })
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: { person: {} } })
  await expect(readKabinetPanel("org:me")).rejects.toThrow("KABINET_PANEL_INVALID")
  // A server without payroll yet, or an answer that is not a month: the wall still opens.
  const { pay: _pay, certificates: _certificates, fileRequest: _fileRequest, ...older } = panel()
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: older })
  await expect(readKabinetPanel("org:me")).resolves.toMatchObject({ pay: null, certificates: { waiting: 0, ready: 0 }, fileRequest: null })
  ;(api.getKabinetPanel as jest.Mock).mockResolvedValue({ success: true, data: { ...panel(), pay: "2026-13" } })
  await expect(readKabinetPanel("org:me")).resolves.toMatchObject({ pay: null })
})

it("opens only an address of the server, never another scheme", async () => {
  ;(api.openKabinetSigning as jest.Mock).mockResolvedValue({ success: true, data: { url: "https://crm.example.test/sign/token-fixture" } })
  await expect(openKabinetSigning("org:me", "cdocfixture000000000000001")).resolves.toBe("https://crm.example.test/sign/token-fixture")
  expect(api.openKabinetSigning).toHaveBeenCalledWith("cdocfixture000000000000001", expect.any(Function))
  for (const url of ["intent://evil", "javascript:alert(1)", "/sign/relative", "https://crm.example.test"]) {
    ;(api.openKabinetSigning as jest.Mock).mockResolvedValue({ success: true, data: { url } })
    await expect(openKabinetSigning("org:me", "cdocfixture000000000000001")).rejects.toThrow("KABINET_SIGNING_INVALID")
  }
})

it("asks for a reason before refusing, and sends the decision as read", async () => {
  await expect(decideKabinetApproval("org:me", "id-fixture", { decision: "REJECTED", version: "v1", note: " no " })).rejects.toMatchObject({ code: "MTM_ATTENDANCE_DECISION_INVALID" })
  expect(api.decideKabinetApproval).not.toHaveBeenCalled()
  ;(api.decideKabinetApproval as jest.Mock).mockResolvedValue({ success: true, data: { status: "REJECTED", passedToHr: false } })
  await expect(decideKabinetApproval("org:me", "id-fixture", { decision: "REJECTED", version: "v1", note: "  Planlaşdırılıb  " })).resolves.toEqual({ status: "REJECTED", passedToHr: false })
  expect(api.decideKabinetApproval).toHaveBeenCalledWith("id-fixture", { decision: "REJECTED", version: "v1", note: "Planlaşdırılıb" }, expect.any(Function))
})

it("reads the own file with the secret numbers masked only", async () => {
  ;(api.getKabinetMyData as jest.Mock).mockResolvedValue({ success: true, data: {
    dossier: { person: { legalName: "Demo Aylin", birthDate: "1990-04-02", docKind: "id_card", registeredAddress: "Bakı", fin: null }, family: { maritalStatus: "married", members: [{ relation: "child", name: "Demo Kənan", birthDate: "2020-01-01" }] },
      education: [{ level: "bachelor", institution: "Universitet", speciality: null, graduatedYear: 2012 }], military: { status: "not_liable" }, contract: { number: "12", signedOn: "2024-03-03", term: "indefinite", regime: "full_time" } },
    masked: { fin: "••••P7Q", docNumber: null, ssn: "••••001" }, completeness: { percent: 90, missing: ["emergency"] },
  } })
  const mine = await readKabinetMyData("org:me")
  expect(mine.masked).toEqual({ fin: "••••P7Q", docNumber: null })
  expect(mine.dossier.family.members).toEqual([{ relation: "child", name: "Demo Kənan", birthDate: "2020-01-01" }])
  expect(mine.missing).toEqual(["emergency"])
})

it("dials the first number of a work phone as HR wrote it", () => {
  expect(dialNumber("+994 12 555 10 10, daxili 105")).toBe("+994125551010")
  expect(dialNumber("(012) 555-10-10")).toBe("0125551010")
  expect(dialNumber("daxili 105")).toBeNull()
  expect(dialNumber(null)).toBeNull()
})

it("draws «Elanlar və ad günləri» last, only when there is something to say, three birthdays at most", () => {
  expect(tileIds(kabinetWall(panel({ news: { announcements: [], total: 0, birthdaysShown: true, birthdays: [] } }), { requestsAllowed: true })).at(-1)).toBe("papers: sign,docs,certificates,me,colleagues")
  const blocks = kabinetWall(panel({ news: { announcements: [holiday], total: 3, birthdaysShown: true, birthdays: birthdays() } }), { requestsAllowed: true })
  expect(tileIds(blocks).at(-1)).toBe("news: news-a1,birthday-p1,birthday-p2,birthday-p3")
  const news = blocks.at(-1)!
  expect(news.title.key).toBe("kabinet.news.title")
  expect(news.tiles[0]).toMatchObject({ icon: "pin-outline", title: { values: { text: "Yeni il tətili" } }, desc: { key: "kabinet.news.pinned" }, go: { section: "news" } })
  expect(news.tiles[1]).toMatchObject({ hot: true, desc: { key: "kabinet.news.birthdayToday" } })
  expect(news.tiles[2]).toMatchObject({ desc: { key: "kabinet.news.birthdayTomorrow" } })
  expect(news.tiles[3]).toMatchObject({ title: { key: "kabinet.news.you", values: { name: "Aylin Demo" } }, desc: { key: "kabinet.news.birthdayOn", values: { date: "2027-01-15" } } })
  // Birthdays turned off by the company: the announcements alone, under their own title.
  const off = kabinetWall(panel({ news: { announcements: [holiday], total: 1, birthdaysShown: false, birthdays: birthdays() } }), { requestsAllowed: true }).at(-1)!
  expect(off.title.key).toBe("kabinet.news.titleNoBirthdays")
  expect(off.tiles.map(tile => tile.id)).toEqual(["news-a1"])
})

it("reads the announcements and the person's own birthday switch, and keeps only what it draws", async () => {
  ;(api.getKabinetAnnouncements as jest.Mock).mockResolvedValue({ success: true, data: { today: "2027-01-11", total: 1, birthdaysShown: true, myBirthday: { known: true, hidden: false },
    announcements: [{ ...holiday, department: { id: "d1", name: "Satış" }, updatedAt: "x", notified: true }, { id: 7 }], birthdays: [...birthdays(), { name: "no id" }] } })
  const news = await readKabinetNews("org:me")
  expect(news.announcements).toEqual([{ ...holiday, department: "Satış" }])
  expect(news.birthdays).toHaveLength(4)
  expect(news.myBirthday).toEqual({ known: true, hidden: false })
  ;(api.setKabinetBirthdayHidden as jest.Mock).mockResolvedValue({ success: true, data: { hidden: true } })
  await expect(setKabinetBirthdayHidden("org:me", true)).resolves.toEqual({ hidden: true })
  expect(api.setKabinetBirthdayHidden).toHaveBeenCalledWith(true, expect.any(Function))
  ;(api.getKabinetAnnouncements as jest.Mock).mockResolvedValue({ success: true, data: { announcements: "x" } })
  await expect(readKabinetNews("org:me")).rejects.toThrow("KABINET_NEWS_INVALID")
})

