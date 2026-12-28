import AsyncStorage from "@react-native-async-storage/async-storage"
import { getOfflineScope, requireOfflineScope } from "./offline-scope"
import { retryAfterMsFromError, retryDelayMs } from "./sync-retry"
import { forgetShelfPhoto } from "./visit-planograms"

const STORAGE_KEY = "@mtm_media_outbox_v1"

let storageQueue: Promise<void> = Promise.resolve()

export type MediaOutboxItem = {
  id: string
  filePath: string
  fileName?: string
  visitId?: string
  category?: string
  latitude?: number
  longitude?: number
  /** Of the shot itself, made when it was taken: see `photoIdentity`. */
  clientPhotoId?: string
  takenAt?: string
  /** A photo of a planogram's shelf: which one, and before or after it was set right. */
  planogramId?: string
  planogramStage?: string
  attempts: number
  nextAttemptAt: number
  scopeKey: string
}

/** The app's own copy of a shelf's, a stand's or a vinyl's photo: deleted once sent, and it does not hold the queue for ever. */
const isKeptCopy = (item: MediaOutboxItem) => Boolean(item.planogramId) || (item.category ?? "").startsWith("merch_")

async function read(): Promise<MediaOutboxItem[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

async function write(items: MediaOutboxItem[]) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items))
}

function serializeMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(operation)
  storageQueue = result.then(() => undefined, () => undefined)
  return result
}

/**
 * Which shot this is, and when it was taken. A shot kept for coverage reaches
 * the server after the check-out (the visit's own queue goes first): the server
 * takes it into the finished visit only when it is told both, and a shot whose
 * answer was lost does not become a second photo.
 */
export function photoIdentity(now = new Date()): { clientPhotoId: string; takenAt: string } {
  return { clientPhotoId: `photo-${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`, takenAt: now.toISOString() }
}

export async function enqueueMediaUpload(input: Omit<MediaOutboxItem, "id" | "attempts" | "nextAttemptAt" | "scopeKey">) {
  const item: MediaOutboxItem = { ...input, id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, attempts: 0, nextAttemptAt: 0, scopeKey: requireOfflineScope() }
  await serializeMutation(async () => {
    const items = await read()
    items.push(item)
    await write(items)
  })
  return item
}

export async function pendingMediaUploads(now = Date.now()) {
  const scope = getOfflineScope()
  return (await read()).filter((item) => Boolean(scope) && item.scopeKey === scope && item.nextAttemptAt <= now)
}

export async function allMediaUploads() {
  const scope = getOfflineScope()
  return (await read()).filter((item) => Boolean(scope) && item.scopeKey === scope)
}

/**
 * Ids of the photos still waiting for one visit, deferred ones included: they
 * are the visit's photos as much as the server's, and «Foto: N» counts them
 * (device report 2026-09-14, «Foto: 0» after a restart).
 */
export async function mediaUploadIdsForVisit(visitId: string): Promise<string[]> {
  return (await allMediaUploads()).filter((item) => item.visitId === visitId).map((item) => item.id)
}

export async function acknowledgeMediaUpload(id: string) {
  const scope = requireOfflineScope()
  await serializeMutation(async () => {
    await write((await read()).filter((item) => item.id !== id || item.scopeKey !== scope))
  })
}

export async function deferMediaUpload(
  id: string,
  now = Date.now(),
  retry?: { retryAfterMs?: number; jitter?: boolean; random?: () => number },
) {
  const scope = requireOfflineScope()
  let retryAt = now
  await serializeMutation(async () => {
    const items = await read()
    await write(items.map((item) => {
      if (item.id !== id || item.scopeKey !== scope) return item
      const attempts = item.attempts + 1
      retryAt = now + retryDelayMs({ attempts, ...retry })
      return { ...item, attempts, nextAttemptAt: retryAt }
    }))
  })
  return retryAt
}

export async function flushMediaOutbox(
  send: (item: MediaOutboxItem) => Promise<unknown>,
  options?: { now?: () => number; random?: () => number },
) {
  const pending = await pendingMediaUploads()
  let sent = 0
  let dropped = 0
  let earliestRetryAt: number | null = null
  let lastError: string | undefined
  for (const item of pending) {
    try { await send(item); await acknowledgeMediaUpload(item.id); sent += 1; if (isKeptCopy(item)) await forgetShelfPhoto(item.filePath) }
    catch (error) {
      // A shelf's photo the server will never take (the visit is long over, the shelf has enough) must not hold the queue.
      if (isKeptCopy(item) && item.attempts >= 7 && [400, 403, 409, 410, 413, 415, 422].includes(Number((error as { status?: number })?.status))) {
        await acknowledgeMediaUpload(item.id)
        await forgetShelfPhoto(item.filePath)
        dropped += 1
        continue
      }
      const now = options?.now?.() ?? Date.now()
      const retryAfterMs = retryAfterMsFromError(error)
      const retryAt = await deferMediaUpload(item.id, now, {
        retryAfterMs,
        // Media is a legacy v1 queue too. Do not change its ordinary retry
        // schedule; only a server-provided Retry-After gets fair jitter.
        jitter: retryAfterMs !== undefined,
        random: options?.random,
      })
      earliestRetryAt = earliestRetryAt === null ? retryAt : Math.min(earliestRetryAt, retryAt)
      lastError = error instanceof Error ? error.message : "SYNC_MEDIA_FAILED"
    }
  }
  return {
    sent,
    deferred: pending.length - sent - dropped,
    ...(lastError ? { error: lastError } : {}),
    ...(earliestRetryAt !== null ? { retryAfterMs: Math.max(0, earliestRetryAt - (options?.now?.() ?? Date.now())) } : {}),
  }
}
