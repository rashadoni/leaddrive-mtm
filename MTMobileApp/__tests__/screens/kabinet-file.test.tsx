jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("../../src/components/LightScreenStatusBar", () => () => null)
jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"))
import React from "react"
import TestRenderer, { act } from "react-test-renderer"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import ru from "../../src/i18n/locales/ru.json"
import en from "../../src/i18n/locales/en.json"
import az from "../../src/i18n/locales/az.json"
import { officeAgent, officeBootstrap } from "../../test-support/office-attendance"

// «Şəxsi məlumatlarım» in Time (owner, 2026-12-29: «Давай, строй анкету»). Every name and number is made up. The server is a
// small one of our own: it keeps an answer, refuses a wrong one at its field and hides the numbers, as the real one does.
const mockAuth = { agent: officeAgent }, mockBootstrap = { data: officeBootstrap() }, mockNavigate = jest.fn(), mockGoBack = jest.fn(), mockUnlink = jest.fn()
jest.mock("../../src/store/auth", () => ({ useAuthStore: (selector?: (value: unknown) => unknown) => selector ? selector(mockAuth) : mockAuth }))
jest.mock("../../src/store/bootstrap", () => ({ useBootstrapStore: (selector: (value: unknown) => unknown) => selector(mockBootstrap) }))
jest.mock("../../src/services/attendance-session-guard", () => ({ officeAttendanceScope: () => "org-fixture:office-fixture", guardOfficeAttendance: jest.fn() }))
jest.mock("../../src/services/api", () => ({ api: { getKabinetPanel: jest.fn(), getKabinetMyData: jest.fn(), getKabinetFileRequest: jest.fn(), putKabinetFileAnswer: jest.fn(), postKabinetFileRequest: jest.fn(), uploadKabinetFilePhoto: jest.fn() } }))
jest.mock("../../src/services/kabinet-files", () => ({ openKabinetFile: jest.fn(), forgetKabinetFiles: jest.fn() }))
jest.mock("react-native-fs", () => ({ __esModule: true, default: { unlink: async (path: string) => { mockUnlink(path) } } }))
jest.mock("@react-navigation/native", () => ({ useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }) }))
jest.mock("../../src/hooks/useTabBarHeight", () => ({ useHeaderTop: () => 12, useTabBarPadding: () => 24 }))
jest.mock("../../src/hooks/useAutoRefresh", () => ({ useAutoRefresh: (refresh: () => void) => { require("react").useEffect(() => { refresh() }, []) } }))
// The camera of the phone: a tap hands over the picture it took.
jest.mock("../../src/components/PhotoCaptureModal", () => ({ __esModule: true, default: (props: { visible: boolean; onPhotoTaken: (path: string) => void }) => props.visible ? require("react").createElement("Camera", { testID: "camera", onPress: () => props.onPhotoTaken("/cache/shot.jpg") }) : null }))
import KabinetScreen from "../../src/screens/attendance/KabinetScreen"
import KabinetSectionScreen from "../../src/screens/attendance/KabinetSectionScreen"
import { api } from "../../src/services/api"
import type { FileTopic } from "../../src/services/kabinet-file"

const locale = i18next.createInstance(), roots: TestRenderer.ReactTestRenderer[] = []
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer
  await act(async () => { tree = TestRenderer.create(<I18nextProvider i18n={locale}>{element}</I18nextProvider>) })
  roots.push(tree); await settle(); await settle(); return tree
}
type Tree = TestRenderer.ReactTestRenderer
const node = (tree: Tree, id: string) => tree.root.findAll(item => item.props.testID === id, { deep: false })[0]
const texts = (tree: Tree) => tree.root.findAllByType("Text" as never).map(item => [item.props.children].flat().join("")).join("\n")
async function press(tree: Tree, id: string) { const at = node(tree, id); if (!at) throw new Error(`nothing to press: ${id}`); await act(async () => { at.props.onPress() }); await settle() }
async function type(tree: Tree, id: string, value: string) { const at = node(tree, id); if (!at) throw new Error(`no field: ${id}`); await act(async () => { at.props.onChangeText(value) }) }
const open = (topic?: FileTopic) => render(<KabinetSectionScreen route={{ params: { section: "file", topic } }} />)
const words = az.kabinet.file

const fresh = (over: Record<string, unknown> = {}) => ({ id: "r1", origin: "hr", state: "asked", dueOn: "2027-01-12", questions: ["photos", "numbers", "address", "family"], answered: [] as string[], returned: {}, values: {} as Record<string, unknown>,
  masked: { fin: null as string | null, docNumber: null as string | null, iban: null as string | null }, photos: { front: false, back: false }, docKind: "id_card", ...over })
let held: ReturnType<typeof fresh> | null
const answer = (data: unknown) => Promise.resolve({ success: true, data: JSON.parse(JSON.stringify(data)) })
const refuse = (problem: string) => Promise.reject(Object.assign(new Error("refused"), { status: 400, code: "MTM_ATTENDANCE_FILE_INVALID", problem }))
const mocked = api as unknown as Record<string, jest.Mock>

beforeAll(async () => { await locale.init({ lng: "az", fallbackLng: "az", resources: { ru: { translation: ru }, az: { translation: az }, en: { translation: en } }, interpolation: { escapeValue: false } }) })
beforeEach(() => {
  jest.clearAllMocks(); held = fresh()
  mocked.getKabinetFileRequest!.mockImplementation(() => answer({ today: "2026-12-29", request: held, changeable: held ? [] : ["document", "address", "family", "account"] }))
  mocked.uploadKabinetFilePhoto!.mockImplementation((side: "front" | "back") => { held!.photos[side] = true; return answer(held) })
  mocked.putKabinetFileAnswer!.mockImplementation(({ question, value }: { question: string; value: Record<string, string> }) => {
    if (question === "photos" && !(held!.photos.front && held!.photos.back)) return refuse(`photos.${held!.photos.front ? "back" : "front"}:PHOTO`)
    if (question === "numbers" && value.fin !== undefined && !/^[A-Z0-9]{7}$/i.test(value.fin)) return refuse("numbers.fin:FIN_INVALID")
    if (question === "address" && !value.registered) return refuse("address.registered:REQUIRED")
    if (question === "numbers") { if (value.fin) held!.masked.fin = `••••${value.fin.slice(-3)}`; held!.values.numbers = { docExpiresOn: value.docExpiresOn } } else held!.values[question] = value
    if (!held!.answered.includes(question)) held!.answered.push(question)
    return answer(held)
  })
  mocked.postKabinetFileRequest!.mockImplementation((input: { action: string; topic?: string }) => {
    if (input.action === "change") { held = fresh({ origin: "self", dueOn: null, questions: [input.topic], values: { address: { registered: "Nümunə küçəsi 1", same: true } } }); return answer(held) }
    if (input.action === "withdraw") { held = null; return answer({ withdrawn: true }) }
    held!.state = "sent"; return answer(held)
  })
})
afterEach(async () => { await act(async () => { roots.splice(0).forEach(root => root.unmount()) }); await settle() })

it("asks one question at a time, says what is wrong at its field, and sends the answers after a last look", async () => {
  const tree = await open()
  expect(texts(tree)).toContain(words.hotAsked)
  expect(texts(tree)).toContain("12 yanvar tarixinə qədər cavablandırın.")
  await press(tree, "kabinet-file-start")

  // Photographs: a side that is not taken is named; the picture does not stay on the phone.
  await press(tree, "kabinet-file-next")
  expect(texts(tree)).toContain(`${words.questions.sides.front}: ${words.questions.problems.PHOTO}`)
  for (const side of ["front", "back"] as const) { await press(tree, `kabinet-file-photo-${side}`); await press(tree, "camera") }
  expect(mocked.uploadKabinetFilePhoto!.mock.calls.map(call => call.slice(0, 2))).toEqual([["front", "/cache/shot.jpg"], ["back", "/cache/shot.jpg"]])
  expect(mockUnlink).toHaveBeenCalledTimes(2)
  await press(tree, "kabinet-file-next")

  await type(tree, "kabinet-file-fin", "7kx"); await press(tree, "kabinet-file-next")
  expect(node(tree, "kabinet-file-fin-problem").props.children).toBe(words.questions.problems.FIN_INVALID)
  await type(tree, "kabinet-file-fin", "7DEMO1P"); await type(tree, "kabinet-file-docNumber", "AA 0000001")
  await type(tree, "kabinet-file-docExpiresOn-day", "4"); await press(tree, "kabinet-file-docExpiresOn-month"); await press(tree, "kabinet-file-docExpiresOn-month-08"); await type(tree, "kabinet-file-docExpiresOn-year", "2031")
  await press(tree, "kabinet-file-next")
  expect(mocked.putKabinetFileAnswer!.mock.calls.at(-1)![0]).toEqual({ question: "numbers", value: { fin: "7DEMO1P", docNumber: "AA 0000001", docExpiresOn: "2031-08-04" } })

  await type(tree, "kabinet-file-registered", "Nümunə küçəsi 5"); await press(tree, "kabinet-file-same"); await type(tree, "kabinet-file-living", "Nümunə küçəsi 9"); await press(tree, "kabinet-file-next")
  expect(mocked.putKabinetFileAnswer!.mock.calls.at(-1)![0]).toEqual({ question: "address", value: { registered: "Nümunə küçəsi 5", same: false, living: "Nümunə küçəsi 9" } })
  await press(tree, "kabinet-file-maritalStatus-married"); await press(tree, "kabinet-file-add-child"); await type(tree, "kabinet-file-children.0.name", "Nümunə Uşaq"); await press(tree, "kabinet-file-next")
  expect(mocked.putKabinetFileAnswer!.mock.calls.at(-1)![0]).toEqual({ question: "family", value: { maritalStatus: "married", children: [{ name: "Nümunə Uşaq", birthDate: "" }] } })

  // The last look: the number is a mask, never what was typed.
  const look = texts(tree)
  expect(look).toContain("••••O1P, 4 avqust 2031"); expect(look).not.toContain("7DEMO1P")
  expect(look).toContain("Evli, 1 uşaq")
  await press(tree, "kabinet-file-send")
  expect(texts(tree)).toContain(words.sentTitle)
  await press(tree, "kabinet-file-close"); expect(mockGoBack).toHaveBeenCalledTimes(1)
})

it("goes on from the first question without an answer, and keeps the number given before", async () => {
  held = fresh({ questions: ["address", "numbers"], answered: ["address"], masked: { fin: "••••P7Q", docNumber: "••••001", iban: null } })
  const tree = await open()
  expect(node(tree, "kabinet-file-numbers")).toBeTruthy()
  expect(texts(tree)).toContain("Yazılıb: ••••P7Q.")
  await press(tree, "kabinet-file-next")
  // Untouched: neither number is sent, the server keeps its own.
  expect(mocked.putKabinetFileAnswer!.mock.calls.at(-1)![0]).toEqual({ question: "numbers", value: {} })
})

it("says why HR sent an answer back", async () => {
  held = fresh({ state: "returned", questions: ["address"], returned: { address: { reason: "incomplete", note: null } }, values: { address: { registered: "Bakı", same: true } } })
  const tree = await open()
  expect(node(tree, "kabinet-file-why").props.children).toBe(`Kadrlar şöbəsi yazır: ${words.questions.reasons.incomplete}`)
  expect(node(tree, "kabinet-file-registered").props.value).toBe("Bakı")
})

it("draws no tick on a photograph HR could not read, until it is taken again", async () => {
  held = fresh({ state: "returned", questions: ["photos"], returned: { photos: { reason: "blurred", note: null } }, photos: { front: true, back: true } })
  const tree = await open(), icon = (side: string) => node(tree, `kabinet-file-photo-${side}`).findAllByType("Icon" as never)[0]!.props.name
  expect([icon("front"), icon("back")]).toEqual(["camera-outline", "camera-outline"])
  await press(tree, "kabinet-file-photo-front"); await press(tree, "camera")
  expect([icon("front"), icon("back")]).toEqual(["checkmark-circle", "camera-outline"])
})

it("keeps an answer left halfway only when it is one", async () => {
  held = fresh({ questions: ["address", "family"], answered: ["family"] })
  const tree = await open()
  await type(tree, "kabinet-file-registered", "Nümunə küçəsi 7"); await press(tree, "kabinet-file-later")
  expect(held!.values.address).toEqual({ registered: "Nümunə küçəsi 7" }); expect(mockGoBack).toHaveBeenCalledTimes(1)
})

it("lets the person report a change, and take it back", async () => {
  held = null
  const tree = await open()
  expect(texts(tree)).toContain(words.nothingAsked)
  await press(tree, "kabinet-file-change-address")
  expect(mocked.postKabinetFileRequest!.mock.calls[0]![0]).toEqual({ action: "change", topic: "address" })
  expect(node(tree, "kabinet-file-registered").props.value).toBe("Nümunə küçəsi 1")
  await type(tree, "kabinet-file-registered", "Nümunə küçəsi 48"); await press(tree, "kabinet-file-next"); await press(tree, "kabinet-file-withdraw")
  expect(held).toBeNull(); expect(mockGoBack).toHaveBeenCalledTimes(1)
})

it("puts what HR ask first on the wall, and says it is being checked once sent", async () => {
  const panel = {
    person: { name: "Aylin Demo", position: null, department: null, team: null, phone: "+994500000000", role: "EMPLOYEE" }, company: { name: "Nümunə MMC" }, timezone: "Asia/Baku",
    today: { date: "2026-12-29", status: "NONE", startedAt: null, completedAt: null, workedSeconds: 0 }, leave: null, documents: { turn: 0, signed: 0, first: null }, requests: { pending: 0 }, file: { percent: 40, missing: 5 },
    fileRequest: { state: "asked", origin: "hr", questions: 4, answered: 1, dueOn: "2027-01-12" }, month: null, colleagues: 3, lead: null,
  }
  mocked.getKabinetPanel!.mockImplementation(() => answer(panel))
  const tree = await render(<KabinetScreen />)
  expect(texts(tree)).toContain("1 / 4 cavab hazırdır, son gün 12 yanvar")
  await press(tree, "kabinet-tile-file"); expect(mockNavigate).toHaveBeenLastCalledWith("KabinetSection", { section: "file" })
  panel.fileRequest.state = "sent"
  const later = await render(<KabinetScreen />)
  expect(node(later, "kabinet-tile-file")).toBeUndefined(); expect(texts(later)).toContain(words.checkingDesc)
})
