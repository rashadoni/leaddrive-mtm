import AsyncStorage from "@react-native-async-storage/async-storage"
import { getOfflineScope, requireOfflineScope } from "./offline-scope"
import { retryDelayMs, type RetryableSyncError } from "./sync-retry"

/**
 * «Planoqram» inside a visit (owner, 2026-12-13): the shelves of the store the
 * agent is in. The server sends every shelf of his stores at once; the phone
 * keeps the list, the pictures and what he marked, so all of it works in a shop
 * with no coverage and goes to the office when there is some.
 */

/** Read when a file is touched: the photo queue and the sync import this module, and neither needs the file system to start. */
const files = (): typeof import("react-native-fs") => require("react-native-fs")

const LIST_KEY = "@mtm_planograms_v1"
const WORK_KEY = "@mtm_planogram_work_v1"
const REPORTS_KEY = "@mtm_planogram_reports_v1"
/** A visit's marks are of no use to the phone after this. */
const WORK_DAYS = 7
/** An answer the server keeps refusing for a reason that will not pass is dropped. */
const MAX_REFUSALS = 8

export type PlanogramItem = { key: string; name: string; facings: number }
export type PlanogramShelf = {
  /** Where the shelf is on the picture, in shares of its height. */
  top: number
  bottom: number
  items: PlanogramItem[]
}
export type StorePlanogram = {
  id: string
  name: string
  /** Department or brand: how the agent finds the shelf in the store. */
  section: string | null
  versionId: string
  picture: { url: string; ratio: number }
  shelves: PlanogramShelf[]
  stores: string[]
}

/** Only what is not as planned: a place without a mark is in place. */
export type PlanogramMark = { type: "MISSING" | "FEW"; present: number }
export type PlanogramMarks = Record<string, PlanogramMark>
export type PhotoStage = "BEFORE" | "AFTER"

export type PlanogramWork = {
  versionId: string
  marks: PlanogramMarks
  photos: Record<PhotoStage, number>
  /** When «Hazırdır» was pressed; null while he is still at it. */
  sentAt: string | null
  touchedAt: string
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null)
const share = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1

function toShelf(value: any): PlanogramShelf | null {
  if (!value || !share(value.top) || !share(value.bottom) || value.bottom <= value.top || !Array.isArray(value.items)) return null
  const items = value.items.flatMap((item: any) => {
    const key = text(item?.key), name = text(item?.name)
    return key && name && Number.isInteger(item.facings) && item.facings > 0 ? [{ key, name, facings: item.facings }] : []
  })
  return items.length === value.items.length ? { top: value.top, bottom: value.bottom, items } : null
}

/** A shelf that did not arrive whole is left out: half a planogram would be a wrong one. */
export function toStorePlanograms(value: unknown): StorePlanogram[] {
  const rows = (value as any)?.data?.planograms
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: any) => {
    const id = text(row?.id), name = text(row?.name), versionId = text(row?.versionId), url = text(row?.picture?.url)
    const ratio = Number(row?.picture?.ratio)
    const shelves: (PlanogramShelf | null)[] = Array.isArray(row?.shelves) ? row.shelves.map(toShelf) : []
    const stores = Array.isArray(row?.stores) ? row.stores.filter((store: unknown) => text(store)) : []
    if (!id || !name || !versionId || !url || !(ratio > 0) || !shelves.length || shelves.includes(null) || !stores.length) return []
    return [{ id, name, section: text(row.section), versionId, picture: { url, ratio }, shelves: shelves as PlanogramShelf[], stores }]
  })
}

export function planogramScore(planogram: Pick<StorePlanogram, "shelves">, marks: PlanogramMarks) {
  const items = planogram.shelves.flatMap((shelf) => shelf.items)
  const expected = items.reduce((sum, item) => sum + item.facings, 0)
  const present = items.reduce((sum, item) => sum + (marks[item.key] ? Math.min(item.facings, marks[item.key].present) : item.facings), 0)
  const percent = expected > 0 ? (present === expected ? 100 : Math.min(99, Math.round((100 * present) / expected))) : 0
  return { expected, present, percent }
}

/** Marks of an older version of the shelf fall away: its places are not these places. */
export function workFor(planogram: StorePlanogram, work: PlanogramWork | undefined): PlanogramWork {
  if (!work) return { versionId: planogram.versionId, marks: {}, photos: { BEFORE: 0, AFTER: 0 }, sentAt: null, touchedAt: new Date().toISOString() }
  return work.versionId === planogram.versionId ? work : { ...work, versionId: planogram.versionId, marks: {}, sentAt: null }
}

export const workKey = (visitId: string, planogramId: string) => `${visitId}:${planogramId}`

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

type Scoped<T> = { scopeKey: string; value: T }

/** What the phone kept for whoever is signed in; another agent's shelves are never shown. */
export async function readKeptPlanograms(): Promise<StorePlanogram[]> {
  const kept = await readJson<Scoped<unknown> | null>(LIST_KEY, null)
  return kept && kept.scopeKey === getOfflineScope() ? toStorePlanograms({ data: { planograms: kept.value } }) : []
}
export async function keepPlanograms(planograms: StorePlanogram[]): Promise<void> {
  await AsyncStorage.setItem(LIST_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: planograms }))
}

export async function readKeptWork(now = Date.now()): Promise<Record<string, PlanogramWork>> {
  const kept = await readJson<Scoped<Record<string, PlanogramWork>> | null>(WORK_KEY, null)
  if (!kept || kept.scopeKey !== getOfflineScope() || !kept.value) return {}
  return Object.fromEntries(Object.entries(kept.value).filter(([, work]) => now - Date.parse(work?.touchedAt ?? "") < WORK_DAYS * 86_400_000))
}
export async function keepWork(work: Record<string, PlanogramWork>): Promise<void> {
  await AsyncStorage.setItem(WORK_KEY, JSON.stringify({ scopeKey: requireOfflineScope(), value: work }))
}

/* ---- pictures ---- */

const pictureFolder = () => `${files().DocumentDirectoryPath}/planograms`
export const planogramPicturePath = (versionId: string) => `${pictureFolder()}/${versionId.replace(/[^a-zA-Z0-9_-]/g, "")}.jpg`

/** The version's picture on this phone; a published version never changes, so it is taken once. */
export async function planogramPicture(planogram: StorePlanogram, source: (url: string) => { uri: string; headers: Record<string, string> } | null): Promise<string | null> {
  const path = planogramPicturePath(planogram.versionId)
  if (await files().exists(path)) return path
  const from = source(planogram.picture.url)
  if (!from) return null
  await files().mkdir(pictureFolder())
  const partial = `${path}.${Date.now()}.part`
  try {
    const result = await files().downloadFile({ fromUrl: from.uri, toFile: partial, headers: from.headers }).promise
    if (result.statusCode !== 200 || result.bytesWritten <= 0) throw new Error(`PLANOGRAM_PICTURE_HTTP_${result.statusCode}`)
    await files().moveFile(partial, path)
    return path
  } catch {
    await files().unlink(partial).catch(() => {})
    return null
  }
}

/** Pictures of shelves replaced by a newer version, or no longer his. */
export async function dropOldPictures(planograms: StorePlanogram[]): Promise<void> {
  try {
    if (!(await files().exists(pictureFolder()))) return
    const wanted = new Set(planograms.map((planogram) => planogramPicturePath(planogram.versionId)))
    for (const file of await files().readDir(pictureFolder())) if (!wanted.has(file.path)) await files().unlink(file.path).catch(() => {})
  } catch {}
}

/* ---- photos ---- */

const photoFolder = () => `${files().DocumentDirectoryPath}/planogram-photos`

/** The camera leaves its file in the cache, which the phone may empty before there is coverage. */
export async function keepShelfPhoto(path: string): Promise<string> {
  try {
    await files().mkdir(photoFolder())
    const kept = `${photoFolder()}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
    await files().copyFile(path.replace(/^file:\/\//, ""), kept)
    return kept
  } catch {
    return path
  }
}
/** Never throws: a file that stays behind must not stop the photos after it. */
export async function forgetShelfPhoto(path: string): Promise<void> {
  try {
    if (path.startsWith(photoFolder())) await files().unlink(path)
  } catch {}
}

/* ---- answers on their way to the office ---- */

export type PlanogramReport = { visitId: string; planogramId: string; versionId: string; marks: PlanogramMarks; madeAt: string }
type QueuedReport = PlanogramReport & { scopeKey: string; attempts: number; refusals: number; nextAttemptAt: number }

let reportsQueue: Promise<unknown> = Promise.resolve()
function changeReports(change: (rows: QueuedReport[]) => QueuedReport[]): Promise<void> {
  const done = reportsQueue.then(async () => {
    await AsyncStorage.setItem(REPORTS_KEY, JSON.stringify(change(await readJson<QueuedReport[]>(REPORTS_KEY, []))))
  })
  reportsQueue = done.catch(() => {})
  return done
}

const sameShelf = (a: PlanogramReport & { scopeKey: string }, b: PlanogramReport & { scopeKey: string }) =>
  a.scopeKey === b.scopeKey && a.visitId === b.visitId && a.planogramId === b.planogramId

/** A newer answer about the same shelf of the same visit replaces the one still waiting. */
export async function enqueuePlanogramReport(report: PlanogramReport): Promise<void> {
  const row: QueuedReport = { ...report, scopeKey: requireOfflineScope(), attempts: 0, refusals: 0, nextAttemptAt: 0 }
  await changeReports((rows) => [...rows.filter((other) => !sameShelf(other, row)), row])
}

export async function pendingPlanogramReports(): Promise<PlanogramReport[]> {
  const scope = getOfflineScope()
  await reportsQueue
  return (await readJson<QueuedReport[]>(REPORTS_KEY, [])).filter((row) => row.scopeKey === scope)
}

/** 404 — the server has not got the visit yet, it travels in another queue; the rest will not pass by waiting. */
const REFUSED = new Set([400, 403, 409, 410, 422])

export async function flushPlanogramReports(send: (report: PlanogramReport) => Promise<unknown>, now = Date.now()): Promise<{ sent: number; waiting: number }> {
  const scope = getOfflineScope()
  await reportsQueue
  const rows = (await readJson<QueuedReport[]>(REPORTS_KEY, [])).filter((row) => scope && row.scopeKey === scope && row.nextAttemptAt <= now)
  let sent = 0
  for (const row of rows) {
    // An answer given while this one was travelling has its own madeAt and stays.
    const isRow = (other: QueuedReport) => sameShelf(other, row) && other.madeAt === row.madeAt
    const { visitId, planogramId, versionId, marks, madeAt } = row
    try {
      await send({ visitId, planogramId, versionId, marks, madeAt })
      await changeReports((all) => all.filter((other) => !isRow(other)))
      sent += 1
    } catch (error) {
      const { status, message } = error as RetryableSyncError
      if (message === "SESSION_EXPIRED") break
      const refusals = row.refusals + (status && REFUSED.has(status) ? 1 : 0)
      await changeReports((all) => all.flatMap((other) => {
        if (!isRow(other)) return [other]
        if (refusals >= MAX_REFUSALS) return []
        const attempts = other.attempts + 1
        return [{ ...other, attempts, refusals, nextAttemptAt: now + retryDelayMs({ attempts }) }]
      }))
    }
  }
  return { sent, waiting: rows.length - sent }
}
