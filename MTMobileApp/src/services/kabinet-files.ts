import RNFS from "react-native-fs"
import { api } from "./api"
import { guardOfficeAttendance } from "./attendance-session-guard"
import { openExternalPresentation } from "./presentation-file"

/** A payslip of a month, or a certificate with the company's signature and stamp. `name` is what the phone's own app shows. */
export type KabinetFile = { kind: "pay"; month: string; name: string } | { kind: "certificate"; id: string; name: string }

/** Inside `presentations/`: the only folder the native module opens a file from (PresentationFilesModule.kt). */
const folder = () => `${RNFS.CachesDirectoryPath}/presentations/kabinet`

/**
 * The salary of one person must not stay on a phone somebody else signs in to: the folder is emptied when «Kabinetim» is
 * opened, when its owner signs out and before every new file. An app that already shows the file keeps showing it.
 */
export async function forgetKabinetFiles(): Promise<void> {
  try {
    if (await RNFS.exists(folder())) await RNFS.unlink(folder())
  } catch {}
}

const refused = (status: number, file: KabinetFile) => Object.assign(new Error(`KABINET_FILE_HTTP_${status}`),
  { status, code: status === 404 && file.kind === "certificate" ? "MTM_ATTENDANCE_CERTIFICATE_NOT_FOUND" : undefined })
const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Kabinet"}.pdf`

/**
 * «PDF-i aç»: the file is read with the person's own sign-in — no link to a salary ever exists — and handed to the phone's
 * PDF app, where it can be saved or sent on.
 */
export async function openKabinetFile(scope: string, file: KabinetFile): Promise<void> {
  const guard = () => guardOfficeAttendance(scope)
  guard()
  const source = api.kabinetFileSource(file)
  if (!source) throw refused(401, file)
  await forgetKabinetFiles()
  await RNFS.mkdir(folder())
  const path = `${folder()}/${fileName(file.name)}`
  try {
    const result = await RNFS.downloadFile({ fromUrl: source.uri, toFile: path, headers: source.headers, background: false, discretionary: false, connectionTimeout: 20_000, readTimeout: 30_000 }).promise
    guard()
    if (result.statusCode < 200 || result.statusCode >= 300) throw refused(result.statusCode, file)
    // A Wi-Fi sign-in page answers 200 with a page of its own.
    if (await RNFS.read(path, 5, 0, "ascii") !== "%PDF-") throw new Error("KABINET_FILE_NOT_PDF")
    await openExternalPresentation(path, "application/pdf")
  } catch (error) {
    await forgetKabinetFiles()
    throw error
  }
}
