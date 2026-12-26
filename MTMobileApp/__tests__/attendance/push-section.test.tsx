import React from "react"
import { act, create, type ReactTestRenderer } from "react-test-renderer"

const mockNavigate = jest.fn()
jest.mock("@react-navigation/native", () => {
  const { forwardRef, useEffect, useImperativeHandle } = require("react")
  return {
    NavigationContainer: forwardRef(({ children, onReady }: { children: React.ReactNode; onReady: () => void }, ref: React.Ref<unknown>) => {
      useImperativeHandle(ref, () => ({ isReady: () => true, navigate: mockNavigate }))
      useEffect(() => { onReady() }, [])
      return children
    }),
    DarkTheme: {}, DefaultTheme: {},
  }
})
jest.mock("@react-navigation/native-stack", () => ({ createNativeStackNavigator: () => ({ Navigator: () => null, Screen: () => null }) }))
jest.mock("@react-navigation/bottom-tabs", () => ({ createBottomTabNavigator: () => ({}) }))
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock("react-native-vector-icons/Ionicons", () => "Icon")
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock("../../src/store/auth", () => ({ useAuthStore: require("zustand").create(() => ({})) }))
jest.mock("../../src/store/bootstrap", () => ({ useBootstrapStore: require("zustand").create(() => ({})) }))
for (const screen of ["server/ServerScreen", "auth/LoginScreen", "auth/RouteFieldAccessScreen.android", "profile/ProfileScreen", "attendance/AttendanceWorkdayScreen", "attendance/AttendanceRequestsScreen",
  "attendance/AttendanceExplanationsScreen", "attendance/AttendanceInboxScreen", "attendance/KabinetScreen", "attendance/KabinetSectionScreen"]) jest.doMock(`../../src/screens/${screen}`, () => () => null)
const mockConsume = jest.fn()
jest.mock("../../src/attendance/push-open", () => ({ ...jest.requireActual("../../src/attendance/push-open"), consumeOpenedPushTarget: () => mockConsume() }))
import { officeAgent, officeBootstrap } from "../../test-support/office-attendance"

// «Your payslip is ready» leads to the payslip itself (owner, 2026-12-26); an announcement only to the wall.
const AttendanceNavigator = () => { const Navigator = require("../../src/attendance/AttendanceNavigator").default; return <Navigator /> }
let tree: ReactTestRenderer | undefined
beforeEach(() => {
  jest.clearAllMocks()
  require("../../src/store/auth").useAuthStore.setState({ isLoading: false, isLoggedIn: true, agent: officeAgent })
  require("../../src/store/bootstrap").useBootstrapStore.setState({ data: officeBootstrap(), routeFieldAccess: "enabled" })
})
afterEach(async () => { await act(async () => { tree?.unmount(); tree = undefined }) })
it.each([
  ["OwnKabinet/pay", [["Main", { screen: "OwnKabinet" }], ["KabinetSection", { section: "pay" }]]],
  ["OwnKabinet/certificates", [["Main", { screen: "OwnKabinet" }], ["KabinetSection", { section: "certificates" }]]],
  ["OwnKabinet", [["Main", { screen: "OwnKabinet" }]]],
  [null, []],
] as const)("a tapped push «%s» opens what it names", async (target, opened) => {
  mockConsume.mockResolvedValue(target)
  await act(async () => { tree = create(<AttendanceNavigator />) })
  expect(mockNavigate.mock.calls).toEqual(opened)
})
