import { NativeModules } from "react-native"
import { consumeOpenedPushTarget, kabinetSectionForPushTarget, timeRouteForPushTarget } from "../../src/attendance/push-open"

// Owner, 2026-11-03: an explanation request from HR arrived in Time without a
// notification, «надо посмотреть, откроется ли та страница».
describe("Time notification taps", () => {
  afterEach(() => { delete (NativeModules as Record<string, unknown>).FieldPush })

  it("leads an explanation request and a decided request to their tabs and nothing else anywhere", () => {
    expect(timeRouteForPushTarget("AttendanceExplanations")).toBe("OwnExplanations")
    expect(timeRouteForPushTarget("AttendanceRequests")).toBe("OwnRequests")
    expect(timeRouteForPushTarget("Approvals")).toBe("Approvals")
    expect(timeRouteForPushTarget("Orders")).toBe("AgentOrders")
    // HR's new announcement opens «Kabinet», where the block shows it.
    expect(timeRouteForPushTarget("OwnKabinet")).toBe("OwnKabinet")
    for (const target of ["Messages", "Route", "Tasks", "toString", "__proto__", "", null, undefined, 7])
      expect(timeRouteForPushTarget(target)).toBeNull()
  })

  it("leads a ready payslip and an answered certificate into their own section of «Kabinet»", () => {
    expect(timeRouteForPushTarget("OwnKabinet/pay")).toBe("OwnKabinet")
    expect(kabinetSectionForPushTarget("OwnKabinet/pay")).toBe("pay")
    expect(kabinetSectionForPushTarget("OwnKabinet/certificates")).toBe("certificates")
    // HR ask about the person's own file: the question itself, not the page about the file.
    expect(kabinetSectionForPushTarget("OwnKabinet/me")).toBe("file")
    // A section this version does not know opens the wall, which names what is new.
    expect(timeRouteForPushTarget("OwnKabinet/bonus")).toBe("OwnKabinet")
    for (const target of ["OwnKabinet", "OwnKabinet/bonus", "OwnKabinet/pay/x", "AttendanceRequests/pay", "pay", "", null, 7])
      expect(kabinetSectionForPushTarget(target)).toBeNull()
  })

  it("reads the opening notification's target once from the native module", async () => {
    const consumeOpenedTarget = jest.fn().mockResolvedValueOnce("AttendanceExplanations").mockResolvedValueOnce(null)
    ;(NativeModules as Record<string, unknown>).FieldPush = { consumeOpenedTarget }
    await expect(consumeOpenedPushTarget()).resolves.toBe("AttendanceExplanations")
    await expect(consumeOpenedPushTarget()).resolves.toBeNull()
    expect(consumeOpenedTarget).toHaveBeenCalledTimes(2)
  })

  it("is silent where the native side is missing or fails", async () => {
    await expect(consumeOpenedPushTarget()).resolves.toBeNull()
    ;(NativeModules as Record<string, unknown>).FieldPush = { consumeOpenedTarget: jest.fn().mockRejectedValue(new Error("no activity")) }
    await expect(consumeOpenedPushTarget()).resolves.toBeNull()
    ;(NativeModules as Record<string, unknown>).FieldPush = { consumeOpenedTarget: jest.fn().mockResolvedValue(42) }
    await expect(consumeOpenedPushTarget()).resolves.toBeNull()
  })
})
