#!/usr/bin/env python3
"""«Planoqram» in a visit, for real: the published APK, Android's camera, the production server.

A demo agent of the film company starts his day, arrives at the first stop of
today's route, opens the shelf, photographs it, marks one product as missing,
photographs it again and sends. jest replaces the camera and the server; this
is the part it cannot see (owner, 2026-12-14: «с реальными тестами примерами»).
Every step is kept as a picture with the boxes of what is on it: the guide
about planograms is cut from these pictures.

The camera looks at a picture of a shelf (planogram-shelf/*.jpg, drawn, no real
brand) hung in the emulator's virtual room; the workflow hangs it.

IT WRITES: a workday, a visit, photos and one answer. So it refuses any company
but the film one. The office prepares the day first: a route for today whose
first stop has a published shelf.

Usage: planogram_visit.py <apk>, with E2E_LANG (az, ru, en), E2E_STOP (which stop
of the route: 1 to 4), E2E_MISSING (the
product to mark, as the planogram names it) and what emulator_signin.py reads.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time

import emulator_signin as base
import play_declaration_video as video
from emulator_signin import PKG, adb, by_id, record, shell, tap

FILM_COMPANY = "demo"
LANG = os.environ.get("E2E_LANG", "az")
MISSING = os.environ.get("E2E_MISSING", "")
STOP = int(os.environ.get("E2E_STOP", "1"))
# Where the stops of the prepared route stand.
PLACE = [(49.8671, 40.4093), (49.8403, 40.3818), (49.8472, 40.4115), (49.8705, 40.4021)][STOP - 1]
SHELF = os.path.abspath("scripts/e2e/planogram-shelf")
FRAMES = f"{base.OUT}/frames"
WORDS = {
    "az": {"start": "Günə başla", "go": "Davam et", "route": "Marşrut", "begin": "Marşruta başla", "arrived": "Gəldim — ziyarətə başla", "here": "Artıq buradayam", "shutter": "Foto çək", "keep": "Fotonu saxla", "missing": "Yoxdur", "visit": "Planoqram"},
    "ru": {"start": "Начать день", "go": "Продолжить", "route": "Маршрут", "begin": "Начать маршрут", "arrived": "Я приехал — начать визит", "here": "Я уже на месте", "shutter": "Сделать фото", "keep": "Сохранить фото", "missing": "Нет", "visit": "Планограмма"},
    "en": {"start": "Start day", "go": "Continue", "route": "Route", "begin": "Start route", "arrived": "I've arrived — start visit", "here": "I'm already here", "shutter": "Take photo", "keep": "Save photo", "missing": "Missing", "visit": "Planogram"},
}[LANG]


def dump():
    return video.dump()


def named(found, text):
    """The lowest node that says exactly this: a tab sits under a title of the same name."""
    hits = [n for n in found if text in (n.get("text"), n.get("content-desc"))]
    return max(hits, key=lambda n: n["box"][1]) if hits else None


def starts(found, text):
    """React Native reads a button as «icon, label»: the label is the last thing it says."""
    return named(found, text) or next((n for n in reversed(found) if re.search(rf"(^|, ){re.escape(text)}($|\. )", n.get("content-desc", ""))), None)


def frame(name):
    """The screen as a picture, and what stands where on it."""
    os.makedirs(FRAMES, exist_ok=True)
    with open(f"{FRAMES}/{name}.png", "wb") as file:
        file.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout)
    said = [{"text": n.get("text") or n.get("content-desc"), "id": n.get("resource-id", ""), "box": n["box"]} for n in dump() if n.get("text") or n.get("content-desc") or n.get("resource-id")]
    with open(f"{FRAMES}/{name}.json", "w", encoding="utf-8") as file:
        json.dump(said, file, ensure_ascii=False, indent=0)


def until(what, check, timeout=90, name=None):
    """Wait for the step; on the way answer what Android and the app ask once on a new phone."""
    started, found = time.time(), []
    while time.time() - started < timeout:
        found = dump()
        node = check(found)
        if node:
            record(True, what, f"{time.time() - started:.0f} s")
            time.sleep(1.2)
            if name:
                frame(name)
            return node
        ask = (by_id(found, "permission_allow_foreground_only_button") or by_id(found, "permission_allow_button")
               or by_id(found, "guide-skip") or by_id(found, "aerr_wait"))
        if not ask and any(n.get("resource-id", "").startswith("app-choice") for n in found):
            ask = named(found, WORDS["go"])
            if not ask:
                shell("input keyevent 4")
        if ask:
            tap(ask)
            time.sleep(1.5)
        crashed = base.crash_line()
        if crashed:
            record(False, what, f"the app crashed: {crashed}")
            raise SystemExit(base.finish())
        time.sleep(1.2)
    frame("stopped-here")
    record(False, what, f"not seen in {timeout} s")
    raise SystemExit(base.finish())


def scroll_to(check, swipes=14, floor=1420):
    for _ in range(swipes):
        node = check(dump())
        if node and 260 < node["box"][1] and node["box"][3] < floor:
            return node
        up = node and node["box"][1] <= 260
        shell("input swipe 360 600 360 1000 400" if up else "input swipe 360 1100 360 700 400")
        time.sleep(1)
    return None


def hang(picture):
    """Put this picture of a shelf in front of the camera."""
    answer = adb("emu", "virtualscene-image", "wall", f"{SHELF}/{picture}.jpg", check=False)
    print("camera: " + answer.strip()[:160], flush=True)


def stay_here(stop):
    while not stop.is_set():
        adb("emu", "geo", "fix", str(PLACE[0]), str(PLACE[1]), check=False)
        stop.wait(4)


def photograph(stage, picture):
    hang(picture)
    button = scroll_to(lambda seen: by_id(seen, f"planogram-photo-{stage}"))
    record(bool(button), f"The shelf asks for the photo «{stage}»")
    frame(f"{stage}-ask")
    tap(button)
    shutter = until(f"«{stage}»: the camera opens", lambda seen: named(seen, WORDS["shutter"]) if not by_id(seen, "planogram-send") else None, 90)
    time.sleep(4)
    frame(f"{stage}-camera")
    tap(shutter)
    keep = until(f"«{stage}»: the photo is taken", lambda seen: starts(seen, WORDS["keep"]), 120, f"{stage}-taken")
    tap(keep)
    until(f"«{stage}»: the photo is kept, the shelf is back", lambda seen: not starts(seen, WORDS["keep"]) and (by_id(seen, "planogram-back") or by_id(seen, "planogram-send") or by_id(seen, f"planogram-photo-{stage}")), 60)
    time.sleep(1.5)
    frame(f"{stage}-kept")


def stop_card(seen):
    """The card of our stop: the list reads it out as «Nöqtə 1. Name. Status»."""
    return next((n for n in seen if re.match(rf"\S+ {STOP}\. ", n.get("content-desc", ""))), None)


def skip_the_guide():
    """The first-run guide lies over «Today» a second after it opens: what is under it is seen, not pressed."""
    for _ in range(12):
        skip = by_id(dump(), "guide-skip")
        if skip:
            tap(skip)
            time.sleep(2)
            return
        time.sleep(1.5)


def close_old_day():
    """A day an earlier walk left open stands over «Today»; it is closed the way the agent would close it."""
    if not by_id(dump(), "today-stale-close-day"):
        return
    tap(by_id(dump(), "today-stale-close-day"))
    for _ in range(20):
        time.sleep(2)
        seen = dump()
        answers = [n for n in seen if n.get("resource-id", "").startswith("app-choice-button")]
        if answers:
            yes = [n for n in answers if re.search("bağla|bitir|Закр|Заверш|Close|End|Finish", n.get("text", "") + n.get("content-desc", ""))]
            tap((yes or answers)[0])
        elif not by_id(seen, "today-stale-close-day"):
            break
    frame("old-day")
    record(not by_id(dump(), "today-stale-close-day"), "The day left open by an earlier walk is closed")


def planogram_row(seen):
    """In a visit: the row «Planoqram», not the title of the shelf's own screen."""
    return next((n for n in seen if re.search(rf"(^|, ){WORDS['visit']}", n.get("content-desc", "")) and n["box"][1] > 200), None)


def open_visit():
    """From «Today» to the visit of our stop; what comes back is the row WORDS["visit"] in it."""
    skip_the_guide()
    close_old_day()
    start = until("«Today» is open", lambda seen: starts(seen, WORDS["start"]) or (named(seen, WORDS["route"]) and by_id(seen, "guide-spot-today.workday")), 90, "today")
    if starts(dump(), WORDS["start"]):
        tap(start)
        time.sleep(4)
        until("The workday runs", lambda seen: named(seen, WORDS["route"]) and not starts(seen, WORDS["start"]) and not any(n.get("resource-id", "").startswith("app-choice") for n in seen) and seen[0], 150, "day")
    tap(named(dump(), WORDS["route"]))
    arrival = lambda seen: planogram_row(seen) or starts(seen, WORDS["arrived"]) or starts(seen, WORDS["here"])
    until("The route of the day is open", lambda seen: starts(seen, WORDS["begin"]) or stop_card(seen) or arrival(seen), 120, "route")
    if starts(dump(), WORDS["begin"]):
        tap(starts(dump(), WORDS["begin"]))
        until("The route runs", lambda seen: not starts(seen, WORDS["begin"]) and by_id(seen, "guide-spot-tab.Route"), 90, "route-runs")
    first = stop_card(dump())
    if first and not arrival(dump()):
        tap(first)
        time.sleep(3)
    arrive = arrival(dump()) or scroll_to(arrival, 6)
    frame("arrive")
    record(bool(arrive), "The stop offers to arrive")
    if not arrive:
        raise SystemExit(base.finish())
    if not planogram_row(dump()):
        tap(arrive)
        time.sleep(8)
        frame("arrived")
        running = stop_card(dump())
        if running and not planogram_row(dump()):
            tap(running)
            time.sleep(3)
    for _ in range(20):
        if planogram_row(dump()):
            break
        allow = by_id(dump(), "permission_allow_foreground_only_button") or by_id(dump(), "permission_allow_button")
        if allow:
            tap(allow)
        elif scroll_to(planogram_row, 5):
            break
        time.sleep(3)
    return until(f"In the visit there is «{WORDS['visit']}»", planogram_row, 30, "visit")


def walk():
    tap(open_visit())
    until("The shelf opens", lambda seen: by_id(seen, "planogram-back") and (by_id(seen, "planogram-photo-before") or seen[0]), 60, "shelf")
    photograph("before", "before")

    label = f"{MISSING}: {WORDS['missing']}"
    mark = scroll_to(lambda seen: named(seen, label))
    record(bool(mark), "The missing product can be marked")
    frame("mark-ask")
    tap(mark)
    time.sleep(1.2)
    frame("marked")
    photograph("after", "after")

    send = scroll_to(lambda seen: by_id(seen, "planogram-send"), 8, 1545)
    record(bool(send), "The shelf can be sent")
    frame("send-ask")
    tap(send)
    time.sleep(2)
    frame("sending")
    until("The shelf is sent and the visit is back", lambda seen: not by_id(seen, "planogram-send") and seen and seen[0], 60, "sent")
    time.sleep(25)  # the photos and the answer leave the phone
    frame("after-sync")


def main(apk):
    if base.AGENT_COMPANY != FILM_COMPANY or not base.AGENT_EMAIL or not base.AGENT_PASSWORD or not MISSING:
        print("Refused: not the film company's agent, or no product to mark — nothing installed, nothing written.", flush=True)
        return 2
    video.DEMO_COMPANY = FILM_COMPANY
    os.makedirs(base.OUT, exist_ok=True)
    shell("settings put global hide_error_dialogs 1", check=False)
    size, _, density = os.environ.get("E2E_SCREEN", "720x1600@320").partition("@")
    shell(f"wm size {size}")
    shell(f"wm density {density}")
    time.sleep(8)
    abis = shell("getprop ro.product.cpu.abilist").strip()
    installed = adb("install", "-r", "-g", apk, timeout=600, check=False)
    record("Success" in installed, "The published APK installs", installed.strip().splitlines()[-1][:120])
    unpacked = base.unpack_handset_code(apk, abis)
    if "Success" not in installed or (unpacked and "unpacked" not in unpacked):
        record(False, "Handset (ARM) code made loadable", unpacked or "")
        return base.finish()
    shell(f"appops set {PKG} android:access_background_location allow; pm grant {PKG} android.permission.ACCESS_BACKGROUND_LOCATION", check=False)
    shell(f"cmd locale set-app-locales {PKG} --user 0 --locales {LANG}", check=False)
    shell(f"dumpsys deviceidle whitelist +{PKG}", check=False)  # or a card about the battery covers the route
    # A clean status bar: the clock of the film does not jump between pictures.
    shell("settings put global sysui_demo_allowed 1; am broadcast -a com.android.systemui.demo -e command enter; am broadcast -a com.android.systemui.demo -e command clock -e hhmm $(date +%H%M); am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false; am broadcast -a com.android.systemui.demo -e command notifications -e visible false; am broadcast -a com.android.systemui.demo -e command network -e wifi show -e level 4 -e mobile hide", check=False)
    stop = threading.Event()
    threading.Thread(target=stay_here, args=(stop,), daemon=True).start()
    time.sleep(10)
    print("cameras: " + "; ".join(re.findall(r"Number of camera devices: \d+|Facing: \w+|Device \d+ maps[^\n]*", shell("dumpsys media.camera", check=False))), flush=True)
    adb("logcat", "-c", check=False)
    shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")
    try:
        if enter():
            walk()
    finally:
        stop.set()
        log = adb("logcat", "-d", "-s", "ReactNativeJS:W", "CameraX:W", "Camera2CameraImpl:W", check=False)
        with open(f"{base.OUT}/app-log.txt", "w", encoding="utf-8") as file:
            file.write(base.redact(log)[-60000:])
    return base.finish()


def enter():
    """The way in, never kept as a picture."""
    until("First launch opens the company step", lambda seen: by_id(seen, "tenant-input"), 300)
    base.private = True
    tap(by_id(dump(), "tenant-input"))
    base.type_text(FILM_COMPANY)
    base.hide_keyboard()
    tap(by_id(dump(), "tenant-continue"))
    until("The company opens the sign-in screen", lambda seen: by_id(seen, "login-tab-signin") or by_id(seen, "login-email"), 120)
    tab = by_id(dump(), "login-tab-signin")
    if tab:
        tap(tab)
    until("The e-mail form", base.email_form_shown, 40)
    for field, value in (("login-email", base.AGENT_EMAIL), ("login-password", base.AGENT_PASSWORD)):
        tap(by_id(dump(), field))
        base.type_text(value)
        base.hide_keyboard()
    tap(by_id(dump(), "login-submit"))
    return until("The agent signs in", lambda seen: not by_id(seen, "login-email") and named(seen, WORDS["route"]), 180)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))
