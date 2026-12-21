jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 30, bottom: 16, left: 0, right: 0 }),
}))
let mockLanguage = "az"
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: mockLanguage } }),
}))
jest.mock("../../src/components/how-to/HowToFilmView", () => ({ __esModule: true, default: "HowToFilmView" }))

import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import { join } from "path"
import React, { useEffect, useState } from "react"
import { Modal, Platform, TextInput } from "react-native"
import TestRenderer, { act, type ReactTestRenderer } from "react-test-renderer"
import HowToButton from "../../src/components/how-to/HowToButton"
import { filmFrame, HOW_TO_FILMS, howToFilmsSpoken, workdayFilm } from "../../src/how-to/films"
import { mobileResources } from "../../src/i18n/mobile-resources"

/** «Necə edim?» (owner, 2026-12-21): the film lies over the screen and leaves it as it was. */

const APP = join(__dirname, "../..")
const RAW = join(APP, "android/app/src/field/res/raw")
const mounts = jest.fn()

/** A half-filled form with the button in its heading. */
function Form() {
  const [name, setName] = useState("")
  useEffect(() => { mounts() }, [])
  return (
    <>
      <HowToButton film="doctor" />
      <TextInput testID="name" value={name} onChangeText={setName} />
    </>
  )
}

let tree: ReactTestRenderer
const find = (testID: string) => tree.root.findAll((node) => node.props.testID === testID)[0]
const press = (testID: string) => act(() => { find(testID).props.onPress() })
const film = () => tree.root.findAll((node) => (node.type as unknown) === "HowToFilmView")[0]
const filmSays = (state: string) => act(() => { film().props.onFilmState({ nativeEvent: { state } }) })
const words = () => JSON.stringify(tree.toJSON())

function openFilm() {
  press("how-to-doctor")
  const room = tree.root.findAll((node) => typeof node.type === "string" && typeof node.props.onLayout === "function")[0]
  act(() => { room.props.onLayout({ nativeEvent: { layout: { width: 360, height: 560 } } }) })
}

beforeEach(() => {
  mockLanguage = "az"
  mounts.mockClear()
  Platform.OS = "android"
  act(() => { tree = TestRenderer.create(<Form />) })
})
afterEach(() => { act(() => { tree.unmount() }) })

describe("the film's window", () => {
  it("opens the film of this screen and closes it, the half-filled form untouched", () => {
    act(() => { find("name").props.onChangeText("Samir Nuriyev") })
    openFilm()
    expect(film().props).toMatchObject({ film: "how_to_doctor", playing: true })
    press("how-to-close")
    expect(film()).toBeUndefined()
    expect(find("name").props.value).toBe("Samir Nuriyev")
    expect(mounts).toHaveBeenCalledTimes(1)
  })

  it("Android's back closes the film, not the screen under it", () => {
    openFilm()
    act(() => { tree.root.findByType(Modal).props.onRequestClose() })
    expect(film()).toBeUndefined()
    expect(find("how-to-doctor")).toBeDefined()
  })

  it("stops, goes on, and starts again after its end", () => {
    openFilm()
    // While it plays there is only the film and the cross, as on the approved mockup.
    expect(find("how-to-play")).toBeUndefined()
    press("how-to-picture")
    expect(film().props.playing).toBe(false)
    expect(words()).toContain("howTo.resume")
    press("how-to-play")
    expect(film().props.playing).toBe(true)
    filmSays("ended")
    expect(film().props.playing).toBe(false)
    expect(words()).toContain("howTo.again")
    press("how-to-play")
    expect(film().props.playing).toBe(true)
  })

  it("waits when a call takes the sound, and says so when a film does not open", () => {
    openFilm()
    filmSays("paused")
    expect(words()).toContain("howTo.resume")
    filmSays("failed")
    expect(film()).toBeUndefined()
    expect(words()).toContain("howTo.failed")
    press("how-to-close")
    expect(words()).not.toContain("howTo.failed")
  })

  it.each(["ru", "en"])("has no button in %s: the films speak Azerbaijani", (language) => {
    mockLanguage = language
    act(() => { tree.unmount() })
    act(() => { tree = TestRenderer.create(<Form />) })
    expect(find("how-to-doctor")).toBeUndefined()
    expect(howToFilmsSpoken(language)).toBe(false)
  })
})

describe("which film «Bu gün» offers", () => {
  it("starting the day before it, ending it while it goes on, nothing after", () => {
    expect(workdayFilm({ hydrated: false, open: false, finishedToday: false })).toBeNull()
    expect(workdayFilm({ hydrated: true, open: false, finishedToday: false })).toBe("day")
    expect(workdayFilm({ hydrated: true, open: true, finishedToday: false })).toBe("end")
    expect(workdayFilm({ hydrated: true, open: false, finishedToday: true })).toBeNull()
  })
})

describe("the picture", () => {
  it("keeps 9:16 in a tall and in a wide window", () => {
    expect(filmFrame({ width: 360, height: 900 })).toEqual({ width: 360, height: 640 })
    expect(filmFrame({ width: 800, height: 320 })).toEqual({ width: 180, height: 320 })
    expect(filmFrame({ width: 0, height: 0 }).width).toBe(0)
  })
})

describe("the films in the app", () => {
  it("are all inside the APK, and stay small", () => {
    const files = readdirSync(RAW)
    expect(files.sort()).toEqual(Object.values(HOW_TO_FILMS).map((name) => `${name}.mp4`).sort())
    const bytes = files.reduce((sum, name) => sum + statSync(join(RAW, name)).size, 0)
    expect(bytes).toBeLessThan(5 * 1024 * 1024)
    // LeadDrive Time has none of these screens, so its APK carries none of the films.
    expect(existsSync(join(APP, "android/app/src/main/res/raw"))).toBe(false)
  })

  it("have a name in every language", () => {
    for (const words of Object.values(mobileResources) as Array<{ howTo: { films: object } }>) {
      expect(Object.keys(words.howTo.films).sort()).toEqual(Object.keys(HOW_TO_FILMS).sort())
    }
  })

  it.each([
    ["visit", "route/RouteScreen.tsx"],
    ["plan", "route/RouteScreen.tsx"],
    ["pin", "base/RouteOrganizationDetailScreen.android.tsx"],
    ["doctor", "base/DoctorCreateRequestScreen.tsx"],
    ["moved", "base/RouteContactWorkplaceMoveScreen.android.tsx"],
    ["task", "tasks/TasksScreen.tsx"],
  ])("«%s» has its button on %s", (name, screen) => {
    expect(readFileSync(join(APP, "src/screens", screen), "utf8")).toContain(`<HowToButton film="${name}"`)
  })
})
