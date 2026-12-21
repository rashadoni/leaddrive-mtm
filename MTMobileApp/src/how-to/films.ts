/**
 * «Necə edim?»: one film per function, shown on the screen the function lives
 * on (owner, 2026-12-21). The files are android/app/src/field/res/raw/how_to_*.mp4 —
 * inside the APK, because the question comes up in a clinic with no connection.
 */
export const HOW_TO_FILMS = {
  day: "how_to_day",
  visit: "how_to_visit",
  plan: "how_to_plan",
  pin: "how_to_pin",
  doctor: "how_to_doctor",
  moved: "how_to_moved",
  task: "how_to_task",
  end: "how_to_end",
} as const

export type HowToFilm = keyof typeof HOW_TO_FILMS

/** The films speak Azerbaijani and show the Azerbaijani app: under another language there is no button. */
export function howToFilmsSpoken(language: string | undefined): boolean {
  return (language ?? "").toLowerCase().startsWith("az")
}

/** «Bu gün»: how to start the day until it is started, how to end it while it goes on, nothing after. */
export function workdayFilm(day: { hydrated: boolean; open: boolean; finishedToday: boolean }): HowToFilm | null {
  if (!day.hydrated) return null
  if (day.open) return "end"
  return day.finishedToday ? null : "day"
}

/** The largest 9:16 picture the window leaves room for. */
export function filmFrame(room: { width: number; height: number }): { width: number; height: number } {
  const width = Math.max(0, Math.min(room.width, (room.height * 9) / 16))
  return { width: Math.round(width), height: Math.round((width * 16) / 9) }
}
