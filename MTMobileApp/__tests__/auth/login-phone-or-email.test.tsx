/**
 * The way in by number or by email, chosen (owner, 2026-12-22: «вход в
 * приложении нужно чтоб был выбор вход по емеилу или по номеру телефона, если по
 * номеру — то пусть будет списком стран с кодом выбора и потом только формат
 * номера, там 9 чисел бывает»). Rendered for real; only the network and the
 * store are stubbed.
 */
import React from "react"
import TestRenderer, { act } from "react-test-renderer"
import {
  formatNational,
  isPhoneComplete,
  nationalDigits,
  phoneCountry,
  phoneE164,
  phoneValueOf,
  searchCountries,
} from "../../src/lib/phone-countries"

const mockSaved = jest.fn()
const mockLogin = jest.fn()
const mockSave = jest.fn()

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
    i18n: { language: "az" },
  }),
}))
jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock("../../src/services/api", () => ({
  REVOKED_REASON: "REVOKED",
  api: {
    getSavedCredentials: () => mockSaved(),
    saveCredentials: (...args: unknown[]) => mockSave(...args),
    clearCredentials: jest.fn(),
    requestLoginCode: jest.fn(),
    verifyLoginCode: jest.fn(),
  },
}))
jest.mock("../../src/store/auth", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({
    login: (...args: unknown[]) => mockLogin(...args),
    loginWithCode: jest.fn(),
    revokedReason: null,
    clearRevokedReason: jest.fn(),
  }),
}))

import LoginScreen from "../../src/screens/auth/LoginScreen"

type Tree = TestRenderer.ReactTestRenderer
type Node = TestRenderer.ReactTestInstance
const all = (tree: Tree, testID: string) => tree.root.findAll((node) => node.props.testID === testID, { deep: false })
const byTestId = (tree: Tree, testID: string): Node => all(tree, testID)[0]
const has = (tree: Tree, testID: string) => all(tree, testID).length > 0
function texts(node: Node): string[] {
  return node.children.flatMap((child) => (typeof child === "string" ? [child] : texts(child)))
}
async function render() {
  let tree!: Tree
  await act(async () => {
    tree = TestRenderer.create(<LoginScreen serverDomain="fictional.leaddrivecrm.org" companyName="Fictional Company" onSwitchServer={jest.fn()} />)
  })
  return tree
}
async function press(tree: Tree, testID: string) {
  await act(async () => { byTestId(tree, testID).props.onPress() })
}
async function type(tree: Tree, testID: string, value: string) {
  await act(async () => { byTestId(tree, testID).props.onChangeText(value) })
}

beforeEach(() => {
  mockSaved.mockReset().mockResolvedValue({ email: "+994501112233" })
  mockLogin.mockReset().mockResolvedValue(undefined)
  mockSave.mockReset().mockResolvedValue(undefined)
})

describe("the number of the way in", () => {
  it("knows how many digits each country's numbers have, Azerbaijan nine", () => {
    expect(phoneCountry("AZ")).toMatchObject({ dial: "994", min: 9, max: 9 })
    expect(phoneCountry("TR")).toMatchObject({ dial: "90", min: 10, max: 10 })
    expect(isPhoneComplete({ iso: "AZ", digits: "50123456" })).toBe(false)
    expect(isPhoneComplete({ iso: "AZ", digits: "501234567" })).toBe(true)
  })

  it("takes the number as it is said at home, or with its code typed again", () => {
    const az = phoneCountry("AZ")
    expect(nationalDigits("050 123 45 67", az)).toBe("501234567")
    expect(nationalDigits("994 50 123 45 67", az)).toBe("501234567")
    expect(nationalDigits("50 123 45 67 89", az)).toBe("501234567")
    expect(formatNational("501234567", "AZ")).toBe("50 123 45 67")
    expect(formatNational("50123", "AZ")).toBe("50 123")
  })

  it("leaves to the server what it always took, and reads it back", () => {
    expect(phoneE164({ iso: "AZ", digits: "501234567" })).toBe("+994501234567")
    expect(phoneE164({ iso: "AZ", digits: "" })).toBe("")
    expect(phoneValueOf("+994501234567")).toEqual({ iso: "AZ", digits: "501234567" })
    expect(phoneValueOf("+905321234567")).toEqual({ iso: "TR", digits: "5321234567" })
    // A remembered number written the old way, at home.
    expect(phoneValueOf("050 123 45 67")).toEqual({ iso: "AZ", digits: "501234567" })
    expect(phoneValueOf("")).toEqual({ iso: "AZ", digits: "" })
  })

  it("finds a country by its name in the app's language, in English, or by its code", () => {
    expect(searchCountries("türk", "az").map((country) => country.iso)).toEqual(["TR", "TM"])
    expect(searchCountries("Турц", "ru").map((country) => country.iso)).toEqual(["TR"])
    expect(searchCountries("+90", "az").map((country) => country.iso)).toEqual(["TR"])
    expect(searchCountries("georgia", "az").map((country) => country.iso)).toEqual(["GE"])
    expect(searchCountries("", "az")[0].iso).toBe("AZ")
  })
})

describe("signing in by number or by email", () => {
  it("opens on the number with Azerbaijan chosen, and signs in with the whole number", async () => {
    mockSaved.mockResolvedValue(null)
    const tree = await render()
    await press(tree, "login-tab-signin")
    expect(byTestId(tree, "login-method-phone").props.accessibilityState).toEqual({ selected: true })
    expect(has(tree, "login-email")).toBe(false)
    expect(texts(byTestId(tree, "login-phone-country")).join("")).toContain("+994")
    // Empty, the example is the format: no «0/9» to cut it short.
    expect(has(tree, "login-phone-count")).toBe(false)
    await type(tree, "login-phone", "050 111 22 33")
    expect(byTestId(tree, "login-phone").props.value).toBe("50 111 22 33")
    expect(has(tree, "login-phone-complete")).toBe(true)
    await type(tree, "login-password", "Fictional-Pass-2026!")
    await press(tree, "login-submit")
    expect(mockLogin).toHaveBeenCalledWith("+994501112233", "Fictional-Pass-2026!")
  })

  it("counts the digits as they are typed, and refuses a short number before the server", async () => {
    const tree = await render()
    await type(tree, "login-phone", "50 111 22")
    expect(texts(byTestId(tree, "login-phone-count")).join("")).toBe("7/9")
    await type(tree, "login-password", "Fictional-Pass-2026!")
    await press(tree, "login-submit")
    expect(mockLogin).not.toHaveBeenCalled()
    // Right under the field: the box over the button would be pushed off a small screen.
    expect(texts(byTestId(tree, "login-phone-problem")).join("")).toBe('auth.phoneShort {"need":9,"have":7}')
    await type(tree, "login-phone", "50 111 22 3")
    expect(has(tree, "login-phone-problem")).toBe(false)
  })

  it("takes a backspace over the space between groups as the digit before it", async () => {
    const tree = await render()
    expect(byTestId(tree, "login-phone").props.value).toBe("50 111 22 33")
    await type(tree, "login-phone", "50 111 22")
    expect(byTestId(tree, "login-phone").props.value).toBe("50 111 22")
    // The space between «111» and «22» deleted: the digits alone would not change.
    await type(tree, "login-phone", "50 11122")
    expect(byTestId(tree, "login-phone").props.value).toBe("50 111 2")
  })

  it("opens the country list, finds a country, and keeps the digits that fit it", async () => {
    const tree = await render()
    await press(tree, "login-phone-country")
    expect(has(tree, "login-phone-country-list")).toBe(true)
    expect(byTestId(tree, "login-phone-country-AZ").props.accessibilityState).toEqual({ selected: true })
    await type(tree, "login-phone-country-search", "Türk")
    expect(has(tree, "login-phone-country-GE")).toBe(false)
    await press(tree, "login-phone-country-TR")
    expect(has(tree, "login-phone-country-list")).toBe(false)
    expect(texts(byTestId(tree, "login-phone-country")).join("")).toContain("+90")
    expect(texts(byTestId(tree, "login-phone-count")).join("")).toBe("9/10")
  })

  it("a whole number pasted with its «+» picks its own country", async () => {
    const tree = await render()
    await type(tree, "login-phone", "+90 532 123 45 67")
    expect(texts(byTestId(tree, "login-phone-country")).join("")).toContain("+90")
    expect(byTestId(tree, "login-phone").props.value).toBe("532 123 456 7")
    await type(tree, "login-password", "Fictional-Pass-2026!")
    await press(tree, "login-submit")
    expect(mockLogin).toHaveBeenCalledWith("+905321234567", "Fictional-Pass-2026!")
  })

  it("switches to the email, and signs in with it in small letters", async () => {
    const tree = await render()
    await press(tree, "login-method-email")
    expect(has(tree, "login-phone")).toBe(false)
    expect(byTestId(tree, "login-email").props.keyboardType).toBe("email-address")
    await type(tree, "login-email", " Agent@Fictional.AZ ")
    await type(tree, "login-password", "Fictional-Pass-2026!")
    await press(tree, "login-submit")
    expect(mockLogin).toHaveBeenCalledWith("agent@fictional.az", "Fictional-Pass-2026!")
  })

  it("opens a phone that remembers an email on the email", async () => {
    mockSaved.mockResolvedValue({ email: "agent@fictional.az" })
    const tree = await render()
    expect(byTestId(tree, "login-method-email").props.accessibilityState).toEqual({ selected: true })
    expect(byTestId(tree, "login-email").props.value).toBe("agent@fictional.az")
  })
})
