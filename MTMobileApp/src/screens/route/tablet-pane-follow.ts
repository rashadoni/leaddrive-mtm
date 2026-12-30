// On a tablet the stops and the chosen stop's card stand side by side on one
// page that scrolls (two panes scrolling on their own left a pad held in
// landscape about 170 dp each, 2026-09-14). The card used to scroll away with
// the page: an agent who went down the list to the twelfth doctor and tapped
// her found «Artıq buradayam» back at the top and scrolled up for it (Zeytun,
// 2026-12-30). So the card follows the page down, inside its own column, and
// stops where the list ends.

export type PaneFollowInput = {
  /** Where the two columns start, in the scrolled page. */
  columnsTop: number
  /** Height of the list of stops. */
  listHeight: number
  /** Height of the card. */
  paneHeight: number
  /** Height of the part of the page on the screen. */
  viewportHeight: number
  /** Room kept above the card while it follows. */
  gap: number
}

/**
 * How far the card moves for a given scroll, as a range for Animated's
 * interpolate (clamped at both ends), or null when it should stay put: the
 * list is no longer than the card, or the card is taller than the screen —
 * held at the top, its lower buttons could not be reached.
 */
export function paneFollow(input: PaneFollowInput): { inputRange: [number, number]; outputRange: [number, number] } | null {
  const { columnsTop, listHeight, paneHeight, viewportHeight, gap } = input
  if (![columnsTop, listHeight, paneHeight, viewportHeight, gap].every(Number.isFinite)) return null
  if (paneHeight <= 0 || viewportHeight <= 0) return null
  if (paneHeight + gap * 2 > viewportHeight) return null
  const room = listHeight - paneHeight
  if (room <= 1) return null
  const start = Math.max(0, columnsTop - gap)
  return { inputRange: [start, start + room], outputRange: [0, room] }
}

/** Where the card stands for one scroll position (what interpolate draws). */
export function paneOffset(input: PaneFollowInput, scrollY: number): number {
  const follow = paneFollow(input)
  if (!follow) return 0
  const [from, to] = follow.inputRange
  const [, most] = follow.outputRange
  if (scrollY <= from) return 0
  if (scrollY >= to) return most
  return scrollY - from
}
