jest.mock("react-native-fs", () => ({ __esModule: true, default: {
  CachesDirectoryPath: "/cache", exists: jest.fn(), unlink: jest.fn(), mkdir: jest.fn(), read: jest.fn(), downloadFile: jest.fn(),
} }))
const mockGuard = jest.fn()
jest.mock("../../src/services/attendance-session-guard", () => ({ guardOfficeAttendance: (scope: string) => mockGuard(scope) }))
jest.mock("../../src/services/api", () => ({ api: { kabinetFileSource: jest.fn() } }))
const mockOpen = jest.fn()
jest.mock("../../src/services/presentation-file", () => ({ openExternalPresentation: (...args: unknown[]) => mockOpen(...args) }))
import fs from "fs"
import path from "path"
import RNFS from "react-native-fs"
import { api } from "../../src/services/api"
import { forgetKabinetFiles, openKabinetFile } from "../../src/services/kabinet-files"

// A payslip and a certificate in Time (owner, 2026-12-26): read with the person's own sign-in, never by a link.
const FOLDER = "/cache/presentations/kabinet"
const answer = (statusCode: number) => (RNFS.downloadFile as jest.Mock).mockReturnValue({ promise: Promise.resolve({ statusCode, bytesWritten: 2_048 }) })
beforeEach(() => {
  jest.clearAllMocks()
  mockGuard.mockReset(); mockOpen.mockResolvedValue(undefined)
  ;(api.kabinetFileSource as jest.Mock).mockReturnValue({ uri: "https://crm.example.test/api/v2/file", headers: { Authorization: "Bearer token-fixture" } })
  ;(RNFS.exists as jest.Mock).mockResolvedValue(true)
  ;(RNFS.read as jest.Mock).mockResolvedValue("%PDF-")
  answer(200)
})

it("empties the folder, reads the file with the sign-in and hands it to the phone's PDF app", async () => {
  await openKabinetFile("org:me", { kind: "pay", month: "2026-12", name: "Maaşım 2026-12" })
  expect(api.kabinetFileSource).toHaveBeenCalledWith({ kind: "pay", month: "2026-12", name: "Maaşım 2026-12" })
  expect(RNFS.unlink).toHaveBeenCalledWith(FOLDER)
  expect(RNFS.downloadFile).toHaveBeenCalledWith(expect.objectContaining({ fromUrl: "https://crm.example.test/api/v2/file", toFile: `${FOLDER}/Maaşım 2026-12.pdf`, headers: { Authorization: "Bearer token-fixture" } }))
  expect(mockOpen).toHaveBeenCalledWith(`${FOLDER}/Maaşım 2026-12.pdf`, "application/pdf")
})

it("never lets a name lead out of the folder", async () => {
  await openKabinetFile("org:me", { kind: "certificate", id: "c1", name: "../../Arayış 5/A" })
  expect((RNFS.downloadFile as jest.Mock).mock.calls[0][0].toFile).toBe(`${FOLDER}/..-..-Arayış 5-A.pdf`)
})

it("opens nothing and leaves nothing behind when the server refuses, a Wi-Fi page answers, or the person changed", async () => {
  answer(404)
  await expect(openKabinetFile("org:me", { kind: "certificate", id: "c1", name: "A" })).rejects.toMatchObject({ status: 404, code: "MTM_ATTENDANCE_CERTIFICATE_NOT_FOUND" })
  answer(200); (RNFS.read as jest.Mock).mockResolvedValue("<html")
  await expect(openKabinetFile("org:me", { kind: "pay", month: "2026-12", name: "A" })).rejects.toThrow("KABINET_FILE_NOT_PDF")
  ;(RNFS.read as jest.Mock).mockResolvedValue("%PDF-")
  mockGuard.mockImplementationOnce(() => undefined).mockImplementationOnce(() => { throw new Error("ATTENDANCE_SCOPE_CHANGED") })
  await expect(openKabinetFile("org:me", { kind: "pay", month: "2026-12", name: "A" })).rejects.toThrow("ATTENDANCE_SCOPE_CHANGED")
  expect(mockOpen).not.toHaveBeenCalled()
  // Before each file and after each failure.
  expect(RNFS.unlink).toHaveBeenCalledTimes(6)
})

it("forgets the files quietly when there are none", async () => {
  ;(RNFS.exists as jest.Mock).mockResolvedValue(false)
  await forgetKabinetFiles()
  expect(RNFS.unlink).not.toHaveBeenCalled()
  ;(RNFS.exists as jest.Mock).mockRejectedValue(new Error("no storage"))
  await expect(forgetKabinetFiles()).resolves.toBeUndefined()
})

// What only a build on a phone would show missing: LeadDrive Time has its own application and manifest.
it("gives LeadDrive Time the native module, the provider and the PDF type the opening needs", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../android/app/src", file), "utf8")
  expect(read("attendance/java/com/mtmobileapp/AttendanceApplication.kt")).toContain("PresentationFilesModule(context)")
  const manifest = read("attendance/AndroidManifest.xml")
  expect(manifest).toContain('android:name="com.mtmobileapp.PresentationFileProvider" android:authorities="${applicationId}.presentation-files"')
  expect(manifest).toMatch(/PresentationFileProvider"[\s\S]*?android:exported="false" android:grantUriPermissions="true"/)
  const module = read("main/java/com/mtmobileapp/PresentationFilesModule.kt")
  expect(module).toContain('"${reactContext.packageName}.presentation-files"')
  // Only a file of this folder: a presentation's PDF still opens inside the app alone.
  expect(module).toContain('mimeType == "application/pdf" && file.parentFile == File(presentationCache(), "kabinet")')
  expect(module).toContain("require(normalizedMimeType in allowedExternalMimeTypes || isKabinetPaper(input, normalizedMimeType))")
  expect(read("main/res/xml/presentation_file_paths.xml")).toContain('path="presentations/"')
  // A push names the section beside the screen, whether the app or the system drew it.
  expect(read("main/java/com/mtmobileapp/FieldPushService.kt")).toContain('intent?.getStringExtra(FieldNotificationReceiver.EXTRA_PUSH_SECTION) ?: intent?.getStringExtra("section")')
})
