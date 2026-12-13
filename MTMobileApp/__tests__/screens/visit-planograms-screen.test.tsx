/**
 * «Planoqram» in a visit (owner, 2026-12-13), the real screen: the agent picks
 * the shelf, cannot say «done» without a photo, marks what the store does not
 * have, and what leaves the phone is tied to this visit, this shelf and this
 * version. The camera, the server and the sync are replaced.
 */
import React from "react"
import { Text } from "react-native"
import TestRenderer, { act } from "react-test-renderer"

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
)
const mockGoBack = jest.fn()
jest.mock("@react-navigation/native", () => {
  const navigation = { goBack: () => mockGoBack() }
  const route = { params: { visitId: "visit-1", customerId: "store-1", customerName: "Market" } }
  return { useNavigation: () => navigation, useRoute: () => route }
})
jest.mock("react-native-safe-area-context", () => {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 }
  return { useSafeAreaInsets: () => insets }
})
jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-i18next", () => {
  const translation = { i18n: { language: "az" }, t: (key: string) => key }
  return { useTranslation: () => translation }
})
jest.mock("react-native-fs", () => ({
  DocumentDirectoryPath: "/files",
  exists: jest.fn(async () => true),
  mkdir: jest.fn(async () => undefined),
  copyFile: jest.fn(async () => undefined),
  unlink: jest.fn(async () => undefined),
  readDir: jest.fn(async () => []),
}))
jest.mock("../../src/components/PhotoCaptureModal", () => "PhotoCaptureModal")
jest.mock("../../src/components/LightScreenStatusBar", () => "LightScreenStatusBar")
jest.mock("../../src/services/location", () => ({ lastKnownPosition: null }))
jest.mock("../../src/services/visit-position", () => ({ readVisitPosition: jest.fn(async () => ({ latitude: 40.4, longitude: 49.8 })) }))
jest.mock("../../src/services/sync-engine", () => ({ runMobileSync: jest.fn(async () => ({ success: true })) }))
jest.mock("../../src/services/app-feedback", () => ({ notify: jest.fn() }))
jest.mock("../../src/services/api", () => ({
  api: {
    currentAgent: { id: "agent-1", name: "Elvin", code: "7", role: "AGENT" },
    authorizedDocumentSource: () => ({ uri: "https://example.test/picture", headers: {} }),
    getStorePlanograms: jest.fn(async () => {
      const planogram = (id: string, section: string, stores: string[]) => ({
        id, name: `${section} rəfi`, section, versionId: `${id}-v1`, picture: { url: "/picture", ratio: 1.5 }, stores,
        shelves: [{ top: 0, bottom: 1, items: [{ key: "0:0", name: "Sabun", facings: 3 }, { key: "0:1", name: "Krem", facings: 1 }] }],
      })
      return { success: true, data: { planograms: [planogram("plan-1", "Baxım", ["store-1"]), planogram("plan-2", "Vitamin", ["store-1"]), planogram("plan-3", "Uşaq", ["store-2"])] } }
    }),
  },
}))

/* eslint-disable import/first */
import VisitPlanogramsScreen from "../../src/screens/visit/VisitPlanogramsScreen"
import { allMediaUploads } from "../../src/services/media-outbox"
import { notify } from "../../src/services/app-feedback"
import { setOfflineScope } from "../../src/services/offline-scope"
import { pendingPlanogramReports } from "../../src/services/visit-planograms"

let tree: TestRenderer.ReactTestRenderer
const settle = () => act(async () => { for (let n = 0; n < 30; n += 1) await Promise.resolve() })
const words = () => tree.root.findAllByType(Text).map((text) => [text.props.children].flat().join(""))
const press = async (match: (props: any) => boolean) => {
  const button = tree.root.findAll((node) => typeof node.props.onPress === "function" && match(node.props))[0]
  await act(async () => { button.props.onPress() })
  await settle()
}

describe("the shelves of the store a visit is in", () => {
  beforeAll(async () => {
    setOfflineScope("org-1", "agent-1")
    await act(async () => { tree = TestRenderer.create(<VisitPlanogramsScreen />) })
    await settle()
  })
  afterAll(() => act(() => tree.unmount()))

  it("offers this store's shelves by department, and no other store's", () => {
    expect(words()).toEqual(expect.arrayContaining(["Baxım", "Vitamin"]))
    expect(words()).not.toContain("Uşaq")
  })

  it("asks for a photo before «done», then sends what is marked for this very shelf", async () => {
    await press((props) => props.accessibilityRole === "button" && tree.root.findAllByProps(props).some((node) => node.findAllByType(Text).some((text) => text.props.children === "Baxım")))
    expect(words()).toContain("Sabun")
    await press((props) => props.testID === "planogram-send")
    expect(words()).toContain("planogram.needPhoto")
    expect(await pendingPlanogramReports()).toEqual([])

    await press((props) => props.testID === "planogram-photo-before")
    const camera = tree.root.find((node) => (node.type as unknown) === "PhotoCaptureModal")
    // Provenance goes into the file: the office judges the shelf by this photo.
    expect(camera.props.watermark).toMatchObject({ visit: { id: "visit-1" }, customer: { id: "store-1" }, agent: { id: "agent-1" } })
    await act(async () => { camera.props.onPhotoTaken("/cache/shot.jpg") })
    await settle()
    const [photo, ...others] = await allMediaUploads()
    expect(others).toEqual([])
    expect(photo).toMatchObject({ visitId: "visit-1", planogramId: "plan-1", planogramStage: "BEFORE", latitude: 40.4 })
    expect(photo.clientPhotoId).toBeTruthy()
    expect(Date.parse(photo.takenAt!)).not.toBeNaN()
    // The camera's cache may be emptied before there is coverage.
    expect(photo.filePath.startsWith("/files/")).toBe(true)

    await press((props) => props.accessibilityLabel === "Krem: planogram.missing")
    await press((props) => props.accessibilityLabel === "Sabun: planogram.few")
    await press((props) => props.accessibilityLabel === "Sabun: planogram.less")
    await press((props) => props.testID === "planogram-send")
    expect(await pendingPlanogramReports()).toMatchObject([{ visitId: "visit-1", planogramId: "plan-1", versionId: "plan-1-v1", marks: { "0:1": { type: "MISSING", present: 0 }, "0:0": { type: "FEW", present: 1 } } }])
    // The sync here sends nothing: the agent hears that it waits on the phone, not that the office has it.
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "planogram.keptTitle" }))
    // Back to the list: the other shelf is still to do.
    expect(words()).toEqual(expect.arrayContaining(["planogram.pick", "planogram.ready"]))
    expect(mockGoBack).not.toHaveBeenCalled()
  })
})
