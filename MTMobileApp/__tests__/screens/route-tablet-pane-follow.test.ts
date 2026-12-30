import { paneFollow, paneOffset } from "../../src/screens/route/tablet-pane-follow"

// A pad in portrait: columns start 600 dp down the page, 20 stops make the list
// 2000 dp, the card is 300 dp and the screen shows 1100 dp of the page.
const pad = { columnsTop: 600, listHeight: 2000, paneHeight: 300, viewportHeight: 1100, gap: 16 }

describe("the chosen stop's card on a tablet", () => {
  it("stands still while the columns' top is on the screen", () => {
    expect(paneOffset(pad, 0)).toBe(0)
    expect(paneOffset(pad, 584)).toBe(0)
  })

  it("keeps the card on the screen as the agent goes down the list", () => {
    for (const scrollY of [700, 1200, 1800, 2200]) {
      const top = pad.columnsTop + paneOffset(pad, scrollY)
      expect(top).toBeGreaterThanOrEqual(scrollY)
      expect(top + pad.paneHeight).toBeLessThanOrEqual(scrollY + pad.viewportHeight)
    }
  })

  it("stops where the list ends, never past it", () => {
    expect(paneOffset(pad, 99999)).toBe(pad.listHeight - pad.paneHeight)
  })

  it("stays put when the list is no longer than the card", () => {
    expect(paneFollow({ ...pad, listHeight: 280 })).toBeNull()
  })

  it("stays put when the card is taller than the screen, so its lower buttons can still be reached", () => {
    // Landscape on a Redmi Pad SE leaves little height; a visit's card is tall.
    expect(paneFollow({ ...pad, viewportHeight: 500, paneHeight: 520 })).toBeNull()
  })

  it("stays put before the sizes are known", () => {
    expect(paneFollow({ columnsTop: 0, listHeight: 0, paneHeight: 0, viewportHeight: 0, gap: 16 })).toBeNull()
    expect(paneFollow({ ...pad, listHeight: Number.NaN })).toBeNull()
  })
})
