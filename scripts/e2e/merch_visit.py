#!/usr/bin/env python3
"""«Merçendayzinq» in a visit, for real: the published APK, Android's camera, the production server.

The demo agent of the film company opens the visit to a pharmacy, writes the
stock, photographs a stand and the vinyls and sends each. jest replaces the
camera and the server, the films run the application in a browser: this is
Android itself (owner, 2026-12-28: «выпускай 3.17.0 после мержа»).

IT WRITES: a workday, a visit, two photos and three answers, in the film company
only. The office prepares the day first: a route for today whose stop is a
pharmacy with a stand, and products to count.

Usage: merch_visit.py <apk>, with what planogram_visit.py reads.
"""
import sys
import time

import emulator_signin as base
import planogram_visit as visit
from emulator_signin import by_id, record, tap

SAY = {
    "az": {"visit": "Merçendayzinq", "good": "Yerindədir", "take": "Şəkil çək", "worn": "Köhnəlib"},
    "ru": {"visit": "Мерчендайзинг", "good": "На месте", "take": "Сделать фото", "worn": "Износились"},
    "en": {"visit": "Merchandising", "good": "In place", "take": "Take a photo", "worn": "Worn"},
}[visit.LANG]
visit.WORDS["visit"] = SAY["visit"]


def fields(seen, prefix):
    return [node for node in seen if node.get("resource-id", "").split("/")[-1].startswith(prefix)]


def press(what, check, name=None):
    node = visit.scroll_to(check, 8, 1545)
    record(bool(node), what)
    if name:
        visit.frame(name)
    if not node:
        raise SystemExit(base.finish())
    tap(node)
    time.sleep(1.2)


def ends(seen, text):
    """A choice of one stand is read out as «Its name: the answer»."""
    return next((node for node in seen if node.get("content-desc", "").endswith(text) and node["box"][1] > 200), None)


def photograph(what, picture):
    visit.hang(picture)
    press(f"{what}: asks for a photo", lambda seen: ends(seen, SAY["take"]))
    shutter = visit.until(f"{what}: the camera opens", lambda seen: visit.named(seen, visit.WORDS["shutter"]) if not by_id(seen, "merch-save") else None, 90)
    time.sleep(4)
    tap(shutter)
    tap(visit.until(f"{what}: the photo is taken", lambda seen: visit.starts(seen, visit.WORDS["keep"]), 120, f"{picture}-taken"))
    visit.until(f"{what}: the photo is kept", lambda seen: by_id(seen, "merch-back") and not visit.starts(seen, visit.WORDS["keep"]) and seen[0], 60, f"{picture}-kept")


def save(what, name):
    press(f"{what} is saved", lambda seen: by_id(seen, "merch-save"))
    visit.until(f"{what}: the widgets are back", lambda seen: fields(seen, "merch-open-"), 60, name)


def walk():
    tap(visit.open_visit())
    visit.until("The widgets stand over the visit, not under it", lambda seen: by_id(seen, "merch-open-stock"), 60, "widgets")

    press("Stock opens", lambda seen: by_id(seen, "merch-open-stock"))
    for _ in range(6):
        for more in fields(visit.dump(), "merch-more-"):
            tap(more)
            time.sleep(0.4)
        following = visit.scroll_to(lambda seen: by_id(seen, "merch-next-brand"), 3, 1545)
        if not following:
            break
        tap(following)
        time.sleep(1)
    visit.frame("stock")
    save("Stock", "stock-saved")

    press("Stands open", lambda seen: by_id(seen, "merch-open-stands"))
    press("The stand is answered", lambda seen: ends(seen, f": {SAY['good']}"))
    photograph("The stand", "merch-stand")
    save("Stands", "stands-saved")

    press("Vinyls open", lambda seen: by_id(seen, "merch-open-vinyl"))
    photograph("Vinyls", "merch-window")
    press("The number of vinyls", lambda seen: by_id(seen, "merch-more-vinyl"))
    press("Their condition", lambda seen: visit.named(seen, SAY["worn"]), "vinyl")
    save("Vinyls", "all-done")

    press("Everything is checked: back to the visit", lambda seen: by_id(seen, "merch-next"))
    visit.until("The visit says 3 of 3", lambda seen: next((n for n in seen if "3\u00a0/\u00a03" in (n.get("content-desc", "") + n.get("text", ""))), None), 60, "visit-after")
    time.sleep(25)  # the photos leave the phone


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    visit.walk = walk
    sys.exit(visit.main(sys.argv[1]))
