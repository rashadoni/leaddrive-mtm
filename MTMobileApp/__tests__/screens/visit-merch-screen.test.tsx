/**
 * «Merçendayzinq» in a visit (owner, 2026-12-28), the real screen: this
 * pharmacy's own products and stands, a number that is not written is not a
 * zero, nothing typed is lost, and what leaves the phone is tied to this visit
 * and to the photo by the phone's own id. The camera, the server and the sync
 * are replaced.
 */
import React from "react"
import { Text } from "react-native"
import TestRenderer, { act } from "react-test-renderer"

jest.mock("@react-native-async-storage/async-storage", () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"))
const mockGoBack = jest.fn()
jest.mock("@react-navigation/native", () => {
  const navigation = { goBack: () => mockGoBack() }
  const route = { params: { visitId: "visit-1", customerId: "pharmacy-1", customerName: "Aptek Nümunə" } }
  return { useNavigation: () => navigation, useRoute: () => route }
})
jest.mock("react-native-safe-area-context", () => {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 }
  return { useSafeAreaInsets: () => insets }
})
jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-i18next", () => {
  const translation = { i18n: { language: "az" }, t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join("/")}` : key) }
  return { useTranslation: () => translation }
})
jest.mock("react-native-fs", () => ({ DocumentDirectoryPath: "/files", exists: jest.fn(async () => true), mkdir: jest.fn(async () => undefined), copyFile: jest.fn(async () => undefined), unlink: jest.fn(async () => undefined), readDir: jest.fn(async () => []) }))
jest.mock("../../src/components/PhotoCaptureModal", () => "PhotoCaptureModal")
jest.mock("../../src/components/LightScreenStatusBar", () => "LightScreenStatusBar")
jest.mock("../../src/services/location", () => ({ lastKnownPosition: null }))
jest.mock("../../src/services/visit-position", () => ({ readVisitPosition: jest.fn(async () => ({ latitude: 40.4, longitude: 49.8 })) }))
jest.mock("../../src/services/sync-engine", () => ({ runMobileSync: jest.fn(async () => ({ success: true })) }))
jest.mock("../../src/services/app-feedback", () => ({ notify: jest.fn() }))
jest.mock("../../src/services/api", () => ({
  api: {
    currentAgent: { id: "agent-1", name: "Elvin", code: "7", role: "AGENT" },
    getMerch: jest.fn(async () => ({ data: {
      enabled: true, levels: { stock: "required", stands: "required", vinyl: "ask" },
      products: [{ id: "c", name: "Vitarel C", brand: "Vitarel" }, { id: "d", name: "Vitarel D3", brand: "Vitarel" }, { id: "k", name: "Dermavia krem", brand: "Dermavia" }],
      stores: [{ id: "pharmacy-1", last: { c: 12 }, stands: [{ id: "floor", name: "Döşəmə stendi", givenOn: "2026-10-12" }] }, { id: "pharmacy-2", last: {}, stands: [{ id: "other", name: "Özgə stend", givenOn: "2026-10-12" }] }],
    } })),
  },
}))

/* eslint-disable import/first */
import VisitMerchScreen from "../../src/screens/visit/VisitMerchScreen"
import { allMediaUploads } from "../../src/services/media-outbox"
import { setOfflineScope } from "../../src/services/offline-scope"
import { isPartDone, pendingMerchReports } from "../../src/services/visit-merch"
import { useMerchStore } from "../../src/store/merch"

let tree: TestRenderer.ReactTestRenderer
const settle = () => act(async () => { for (let n = 0; n < 40; n += 1) await Promise.resolve() })
const words = () => tree.root.findAllByType(Text).map((text) => [text.props.children].flat(3).join(""))
const press = async (match: (props: any) => boolean) => {
  const button = tree.root.findAll((node) => typeof node.props.onPress === "function" && match(node.props))[0]
  if (!button) throw new Error(`no such button among: ${words().join(" | ")}`)
  await act(async () => { button.props.onPress() })
  await settle()
}
const tap = (testID: string) => press((props) => props.testID === testID)
const say = (label: string) => press((props) => props.accessibilityLabel === label)
const type = async (testID: string, value: string) => {
  await act(async () => { tree.root.findAll((node) => node.props.testID === testID && typeof node.props.onChangeText === "function")[0].props.onChangeText(value) })
}
const takePhoto = async () => {
  await act(async () => { tree.root.findAll((node) => (node.type as unknown) === "PhotoCaptureModal")[0].props.onPhotoTaken("/cache/shot.jpg") })
  await settle()
}
const report = async (part: string) => (await pendingMerchReports()).find((row) => row.part === part)
const done = (part: "stock" | "stands" | "vinyl") => isPartDone(part, useMerchStore.getState().merch, "pharmacy-1", useMerchStore.getState().work["visit-1"])

describe("merchandising of the pharmacy a visit is in", () => {
  beforeAll(async () => {
    setOfflineScope("org-1", "agent-1")
    await act(async () => { tree = TestRenderer.create(<VisitMerchScreen />) })
    await settle()
  })
  afterAll(() => act(() => tree.unmount()))

  it("shows a widget for each thing to check, and what is not counted as «?»", () => {
    expect(words()).toEqual(expect.arrayContaining(["merch.left 3", "merch.counted 0/3", "merch.standsDone 0/1", "merch.vinylHint", "?"]))
    expect(words().filter((word) => word === "merch.required")).toHaveLength(2)
  })

  it("keeps and sends a half-counted stock even when «save» was forgotten, but does not call it done", async () => {
    await tap("merch-open-stock")
    expect(words()).toContain("merch.before 12")
    await type("merch-count-c", "9")
    await say("Vitarel D3: merch.none")
    await tap("merch-back")
    expect(await report("stock")).toMatchObject({ visitId: "visit-1", items: [{ productId: "c", quantity: 9 }, { productId: "d", quantity: 0 }] })
    expect(done("stock")).toBe(false)
    expect(words()).toContain("merch.counted 2/3, merch.ranOut 1")
  })

  it("opens at the brand that is left, and an emptied number is «not checked» again", async () => {
    await tap("merch-open-stock")
    expect(words()).toContain("Dermavia krem")
    await tap("merch-more-k")
    await type("merch-count-k", "")
    expect(useMerchStore.getState().work["visit-1"].stock).toEqual({ c: 9, d: 0 })
    await type("merch-count-k", "6")
    await tap("merch-save")
    expect((await report("stock") as { items: unknown[] }).items).toHaveLength(3)
    expect(done("stock")).toBe(true)
  })

  it("asks an answer and a photo of its own stands only, and ties the photo by the phone's id", async () => {
    await tap("merch-open-stands")
    expect(words()).not.toContain("Özgə stend")
    await say("Döşəmə stendi: merch.BROKEN")
    await tap("merch-save")
    expect(await report("stands")).toBeUndefined()
    await say("Döşəmə stendi: merch.takePhoto")
    await takePhoto()
    await tap("merch-save")
    const [photo] = await allMediaUploads()
    expect(photo).toMatchObject({ visitId: "visit-1", category: "merch_stand", clientPhotoId: expect.any(String), takenAt: expect.any(String) })
    expect(await report("stands")).toMatchObject({ items: [{ standId: "floor", state: "BROKEN", clientPhotoId: photo.clientPhotoId }] })
    expect(done("stands")).toBe(true)
  })

  it("needs the number, condition and photo of the vinyls; none at all needs nothing more", async () => {
    await tap("merch-open-vinyl")
    await tap("merch-more-vinyl")
    await tap("merch-save")
    expect(words()).toContain("merch.needVinyl")
    await say("merch.WORN")
    await say("merch.takePhoto")
    await takePhoto()
    await type("merch-comment", " Künc qopub ")
    await tap("merch-save")
    expect(await report("vinyl")).toMatchObject({ quantity: 1, condition: "WORN", comment: "Künc qopub", clientPhotoId: expect.any(String) })
    expect(words()).toContain("merch.allDone")

    await tap("merch-open-vinyl")
    await say("merch.vinyl: merch.none")
    await tap("merch-save")
    expect(await report("vinyl")).toMatchObject({ quantity: 0, condition: null })
  })
})
