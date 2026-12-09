/**
 * «İxtisas» on «Yeni həkim» (owner 2026-12-09, Saida at Zeytun: she typed
 * «Ter» and no «Terapevt» came). The specialty is chosen from the company's
 * own list — `policies.contactSpecialties` of the bootstrap, the list the web
 * card offers. A server that does not send it leaves the field as free text.
 */

/** The list as the server sent it, or `undefined` when there is none to offer. */
export function parseContactSpecialties(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const seen = new Set<string>()
  const list: string[] = []
  for (const value of raw) {
    if (typeof value !== "string") continue
    const name = value.trim()
    const key = foldSpecialty(name)
    if (!key || seen.has(key) || name.length > 160) continue
    seen.add(key)
    list.push(name)
  }
  return list.length > 0 ? list : undefined
}

const FOLD_FROM = "İIıƏəÖöÜüŞşÇçĞğ"
const FOLD_TO = "iiieeoouussccgg"

/** As people type on a phone: «terapevt», «Terapevt» and «TERAPEVT» are one; ə reads as e. */
export function foldSpecialty(value: string): string {
  let out = ""
  for (const char of value) {
    const at = FOLD_FROM.indexOf(char)
    out += at >= 0 ? FOLD_TO[at] : char
  }
  return out.toLowerCase().replace(/\s+/g, " ").trim()
}

/** The company's name for what was typed, when it is exactly one of the list. */
export function listedSpecialty(list: readonly string[], typed: string): string | null {
  const key = foldSpecialty(typed)
  if (!key) return null
  return list.find((name) => foldSpecialty(name) === key) ?? null
}

export const SPECIALTY_SUGGESTIONS = 12

/**
 * What to offer under the field: names that begin with what was typed first,
 * then names that contain it; nothing typed — the list from the top. The
 * chosen one is not offered again.
 */
export function specialtySuggestions(
  list: readonly string[],
  typed: string,
  max = SPECIALTY_SUGGESTIONS,
): { shown: string[]; more: number } {
  const key = foldSpecialty(typed)
  if (listedSpecialty(list, typed)) return { shown: [], more: 0 }
  const starts: string[] = []
  const contains: string[] = []
  for (const name of list) {
    const folded = foldSpecialty(name)
    if (!key || folded.startsWith(key)) starts.push(name)
    else if (folded.includes(key)) contains.push(name)
  }
  const all = [...starts, ...contains]
  return { shown: all.slice(0, max), more: Math.max(0, all.length - max) }
}
