import { NativeModules, PermissionsAndroid, Platform } from "react-native"

/**
 * LeadDrive Time receives server notifications since 2026-11-03 (owner: an
 * explanation request from HR arrived without any notification, «надо
 * посмотреть, откроется ли та страница»). A tap leads to the screen the push
 * names; any other target simply opens the app where it was.
 */
// A decided request (owner, 2026-11-03) opens «Sorğular»; in the field app a
// new request on the manager's phone opens «Təsdiqlər» (tab `Approvals`). A
// navigator opens a route only if it has it.
const TIME_PUSH_ROUTES: Readonly<Record<string, string>> = { AttendanceExplanations: "OwnExplanations", AttendanceRequests: "OwnRequests", Approvals: "Approvals",
  // The office decided on an agent's order (owner, 2026-12-14).
  Orders: "AgentOrders",
  // HR's new announcement (2026-12-21, «Elanlar və ad günləri»): the first screen, where the block shows it.
  OwnKabinet: "OwnKabinet" }
/** What of «Kabinetim» a push is about: a payslip that became ready, HR's answer to a certificate (2026-12-26), HR's questions
 *  about the person's own file (`me`, 2026-12-29) — those open at the question itself. */
const KABINET_PUSH_SECTIONS = { pay: "pay", certificates: "certificates", me: "file" } as const

/** The native side says «target» or «target/section». */
export function timeRouteForPushTarget(target: unknown): string | null {
  const screen = typeof target === "string" ? target.split("/", 1)[0]! : null
  return screen !== null && Object.prototype.hasOwnProperty.call(TIME_PUSH_ROUTES, screen) ? TIME_PUSH_ROUTES[screen] : null
}

/** The section of «Kabinetim» the push names; any other push opens the screen alone. */
export function kabinetSectionForPushTarget(target: unknown): (typeof KABINET_PUSH_SECTIONS)[keyof typeof KABINET_PUSH_SECTIONS] | null {
  if (typeof target !== "string" || timeRouteForPushTarget(target) !== "OwnKabinet") return null
  const section = target.slice("OwnKabinet/".length)
  return Object.prototype.hasOwnProperty.call(KABINET_PUSH_SECTIONS, section) ? KABINET_PUSH_SECTIONS[section as keyof typeof KABINET_PUSH_SECTIONS] : null
}

/** The target of the notification that opened or resumed the app, read once. */
export async function consumeOpenedPushTarget(): Promise<string | null> {
  const native = NativeModules.FieldPush as { consumeOpenedTarget?: () => Promise<unknown> } | undefined
  if (typeof native?.consumeOpenedTarget !== "function") return null
  try {
    const target = await native.consumeOpenedTarget()
    return typeof target === "string" ? target : null
  } catch {
    return null
  }
}

/**
 * Android 13+ draws no notification of an app that was never granted
 * POST_NOTIFICATIONS. Asked once per launch after sign-in; a refusal changes
 * nothing else — the inbox still lists everything.
 */
export async function askTimeNotificationPermission(): Promise<void> {
  try {
    if (Platform.OS !== "android" || Number(Platform.Version) < 33) return
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    if (!permission) return
    if (await PermissionsAndroid.check(permission)) return
    await PermissionsAndroid.request(permission)
  } catch {
    // Notifications are optional.
  }
}
