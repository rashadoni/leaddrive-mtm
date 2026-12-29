import RNFS from "react-native-fs"
import { api } from "./api"
import { read } from "./kabinet"

/**
 * «Şəxsi məlumatlarım» (owner, 2026-12-29: «Давай, строй анкету»): what HR ask for the person's own file and what the person
 * reports themselves. The same questions, answers and refusals as in the browser at /kabinet (leaddrive-v2
 * src/lib/mtm/file-questions.ts, file-requests-store.ts): the server reads every answer and says what is wrong with it, at its
 * field. A FİN, the document's number and an account come back masked, never whole; photographs stay on the server.
 */
export const FILE_QUESTIONS = ["photos", "name", "numbers", "address", "emergency", "family", "education", "military", "account"] as const
export type FileQuestion = (typeof FILE_QUESTIONS)[number]
export const FILE_TOPICS = ["document", "address", "emergency", "family", "education", "account", "military"] as const
export type FileTopic = (typeof FILE_TOPICS)[number]
export const FILE_DOC_KINDS = ["id_card", "residence_permit", "passport"] as const
export type FileDocKind = (typeof FILE_DOC_KINDS)[number]
export type FilePhotoSide = "front" | "back"
export const FILE_CHILDREN_MAX = 20
export const photoSides = (kind: FileDocKind): readonly FilePhotoSide[] => kind === "passport" ? ["front"] : ["front", "back"]

export type FileAnswer = Record<string, unknown>
export type KabinetFileRequest = {
  origin: "hr" | "self"
  state: "asked" | "returned" | "sent"
  dueOn: string | null
  questions: FileQuestion[]
  answered: FileQuestion[]
  returned: Partial<Record<FileQuestion, { reason: string; note: string | null }>>
  values: Partial<Record<FileQuestion, FileAnswer>>
  masked: { fin: string | null; docNumber: string | null; iban: string | null }
  photos: { front: boolean; back: boolean }
  docKind: FileDocKind
}
export type KabinetFileQuestions = { request: KabinetFileRequest | null; changeable: FileTopic[] }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)
const words = (value: unknown) => typeof value === "string" && value ? value : null
const only = <T extends string>(list: readonly T[], value: unknown): T[] => Array.isArray(value) ? list.filter(one => value.includes(one)) : []
const invalid = () => Object.assign(new Error("KABINET_FILE_INVALID"), { code: "SERVER_INVALID_RESPONSE" })

function requestOf(value: unknown): KabinetFileRequest {
  if (!record(value) || !Array.isArray(value.questions) || (value.state !== "asked" && value.state !== "returned" && value.state !== "sent")) throw invalid()
  // In the server's own order. A question this version does not know yet cannot be asked here: the browser asks it.
  const questions = (value.questions as unknown[]).filter((one): one is FileQuestion => FILE_QUESTIONS.includes(one as FileQuestion))
  if (!questions.length) throw invalid()
  const values = record(value.values) ? value.values : {}, returned = record(value.returned) ? value.returned : {}, masked = record(value.masked) ? value.masked : {}, photos = record(value.photos) ? value.photos : {}
  return {
    origin: value.origin === "self" ? "self" : "hr", state: value.state, questions, answered: only(questions, value.answered),
    dueOn: typeof value.dueOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.dueOn) ? value.dueOn : null,
    returned: Object.fromEntries(questions.flatMap(question => { const why = returned[question]; return record(why) ? [[question, { reason: words(why.reason) ?? "other", note: words(why.note) }]] : [] })),
    values: Object.fromEntries(questions.flatMap(question => record(values[question]) ? [[question, values[question]]] : [])),
    masked: { fin: words(masked.fin), docNumber: words(masked.docNumber), iban: words(masked.iban) },
    photos: { front: !!photos.front, back: !!photos.back }, docKind: FILE_DOC_KINDS.find(kind => kind === value.docKind) ?? "id_card",
  }
}

export async function readKabinetFileQuestions(scope: string): Promise<KabinetFileQuestions> {
  const data = await read(scope, "FILE", guard => api.getKabinetFileRequest(guard))
  return { request: data.request ? requestOf(data.request) : null, changeable: only(FILE_TOPICS, data.changeable) }
}
/** One answer, kept as it is given: the person stops and goes on from the same place. */
export async function keepKabinetFileAnswer(scope: string, question: FileQuestion, value: FileAnswer): Promise<KabinetFileRequest> {
  return requestOf(await read(scope, "FILE", guard => api.putKabinetFileAnswer({ question, value }, guard)))
}
/** One side of the document. The picture goes to the server and does not stay on the phone, sent or not. */
export async function keepKabinetFilePhoto(scope: string, side: FilePhotoSide, path: string): Promise<KabinetFileRequest> {
  try {
    return requestOf(await read(scope, "FILE", guard => api.uploadKabinetFilePhoto(side, path, guard)))
  } finally { await RNFS.unlink(path.replace(/^file:\/\//, "")).catch(() => {}) }
}
export async function sendKabinetFile(scope: string): Promise<KabinetFileRequest> {
  return requestOf(await read(scope, "FILE", guard => api.postKabinetFileRequest({ action: "send" }, guard)))
}
/** «Nəsə dəyişib?»: the person reports it themselves. */
export async function startKabinetFileChange(scope: string, topic: FileTopic): Promise<KabinetFileRequest> {
  return requestOf(await read(scope, "FILE", guard => api.postKabinetFileRequest({ action: "change", topic }, guard)))
}
export async function withdrawKabinetFileChange(scope: string): Promise<void> {
  await read(scope, "FILE", guard => api.postKabinetFileRequest({ action: "withdraw" }, guard))
}

/** The field a refusal is about and why: `address.registered:REQUIRED`. */
export function fileProblem(failure: unknown): { question: string; field: string; why: string } | null {
  const problem = (failure as { problem?: unknown })?.problem
  const match = typeof problem === "string" ? /^([a-z]+)\.([a-zA-Z0-9.]+):([A-Z_]+)$/.exec(problem) : null
  return match ? { question: match[1]!, field: match[2]!, why: match[3]! } : null
}
