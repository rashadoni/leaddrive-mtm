/**
 * «Bu həkim deyil?» (CRM 2026-12-29). A new doctor works from the moment the
 * agent sends him, so a doctor the base already has would come in twice; the
 * phone asks first which doctors of the base are alike and lets the agent take
 * that one («Bu odur»). The server gives names, specialty and clinics only —
 * never another doctor's number, nor which colleague has him.
 */
export type SimilarDoctor = { id: string; displayName: string; specialtyName: string | null; clinics: string[]; mine: boolean }

/** The server's list as the screen draws it; anything malformed is left out. */
export function similarDoctors(raw: unknown): SimilarDoctor[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item: any) => {
    const id = typeof item?.id === "string" ? item.id : ""
    const displayName = typeof item?.displayName === "string" ? item.displayName.trim() : ""
    if (!id || !displayName) return []
    return [{
      id,
      displayName,
      specialtyName: typeof item?.specialtyName === "string" && item.specialtyName.trim() ? item.specialtyName.trim() : null,
      clinics: Array.isArray(item?.clinics) ? item.clinics.filter((name: unknown): name is string => typeof name === "string" && name.trim().length > 0) : [],
      mine: item?.mine === true,
    }]
  })
}
