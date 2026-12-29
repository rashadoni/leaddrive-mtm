import type { AttendanceCorrectionIntent } from '../services/attendance-correction-intent'

/** Shared own-attendance destinations: office tabs and the manager stack. */
export type OwnAttendanceParamList = {
  OwnRequests: { correction?: AttendanceCorrectionIntent } | undefined
  OwnExplanations: { answerIntent?: string } | undefined
  OwnInbox: undefined
  OwnProfile: undefined
}

/** «Kabinetim» in Time (owner, 2026-12-21): its tiles open Time's own tabs or one of its sections. */
export type KabinetParamList = {
  OwnWorkday: undefined
  OwnRequests: OwnAttendanceParamList["OwnRequests"]
  KabinetSection: { section: import('../services/kabinet').KabinetSection; /** Of «file»: what the person reports themselves. */ topic?: import('../services/kabinet-file').FileTopic }
  Main: { screen: "OwnRequests" | "OwnWorkday" } | undefined
}
