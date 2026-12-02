/**
 * «Agent axtar…» — finding an agent by name in every list where a manager
 * picks or sees his team (owner, 2026-12-02: «через менеджеров там нет поиска
 * агентов»).
 *
 * A manager types on a phone whose keyboard may have no Azerbaijani letters:
 * «Memmedov» must find «Məmmədov», «ismayilov» «İsmayılov», «Seyidova»
 * «Şeyidova». Letters are folded to their plain Latin form and case is
 * ignored; every word typed must appear somewhere in the name, in any order
 * («ceyhun mem», «mem ceyhun»).
 *
 * Pure on purpose: no locale data — Hermes has none for az — and no
 * `normalize()`, which some engines lack.
 */

const FOLD: Record<string, string> = {
  "ə": "e", "Ə": "e",
  "ı": "i", "I": "i", "İ": "i",
  "ö": "o", "Ö": "o",
  "ü": "u", "Ü": "u",
  "ş": "s", "Ş": "s",
  "ç": "c", "Ç": "c",
  "ğ": "g", "Ğ": "g",
}

/** The combining dot above that «İ».toLowerCase() leaves behind. */
const COMBINING_DOT = /̇/g

/** A name or a query in the form they are compared in. */
export function foldAgentName(value: string | null | undefined): string {
  if (!value) return ""
  let out = ""
  for (const letter of String(value)) {
    const folded = FOLD[letter]
    out += folded ?? letter.toLowerCase()
  }
  return out.replace(COMBINING_DOT, "").replace(/\s+/g, " ").trim()
}

/** Whether the name answers the query; an empty query answers everyone. */
export function matchesAgentName(name: string | null | undefined, query: string | null | undefined): boolean {
  const words = foldAgentName(query).split(" ").filter(Boolean)
  if (words.length === 0) return true
  const folded = foldAgentName(name)
  return words.every((word) => folded.includes(word))
}

/**
 * The rows whose name answers the query, in their own order. `keepId` stays
 * in the list whatever is typed: an agent already chosen does not vanish from
 * under the manager's finger.
 */
export function filterAgentsByName<T>(
  rows: readonly T[],
  query: string | null | undefined,
  nameOf: (row: T) => string | null | undefined,
  keepId?: { id: string | null | undefined; idOf: (row: T) => string | null | undefined },
): T[] {
  if (foldAgentName(query) === "") return [...rows]
  return rows.filter((row) => (
    matchesAgentName(nameOf(row), query)
    || (keepId?.id != null && keepId.idOf(row) === keepId.id)
  ))
}
