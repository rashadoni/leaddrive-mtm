#!/usr/bin/env python3
"""The screens of the short guides for field agents, one film per function (owner, 2026-12-21).

A demo agent of the film company does each thing for real, in the real app:
starts the day, visits a doctor, puts a clinic without a pin on the map, says a
doctor moved, asks for a new doctor, plans a route, does a task, ends the day.
Before every press the screen is kept as a picture together with the place of
the press (steps.json): the films are cut from these.

IT WRITES, so it refuses any company but the film one. The office prepares the
day first: a route for today, a clinic without a pin, a task. A film that
cannot go on is left where it stopped, and the next one starts from the tabs.

Usage: guide_films.py <apk>, with E2E_FILMS (names, comma separated; empty: all)
and what planogram_visit.py and emulator_signin.py read. The app is in
Azerbaijani: the words below are the app's own.
"""
import json
import os
import sys
import time

import emulator_signin as base
import planogram_visit as film
from emulator_signin import by_id, record, shell, tap

CLINIC = (49.8676, 40.4097)
NO_PIN = (49.8462, 40.3781)
WANTED = os.environ.get("E2E_FILMS") or "visit"
PLAN_DAY = os.environ.get("E2E_PLAN_DAY") or "24 dekabr"
DOCTOR_NAME = os.environ.get("E2E_DOCTOR_NAME") or "Samir Nuriyev"
STEPS = []
now = ""


def says(text, low=0, high=1600):
    """The lowest pressable or written node with these words, its middle between low and high."""
    def check(seen):
        hits = [n for n in seen if text in (n.get("text", "") + "\n" + n.get("content-desc", ""))
                and n["box"][3] > n["box"][1] and low <= (n["box"][1] + n["box"][3]) / 2 <= high]
        press = [n for n in hits if n.get("clickable") == "true"]
        return max(press or hits, key=lambda n: n["box"][1]) if hits else None
    return check


def the(test_id):
    return lambda seen: by_id(seen, test_id)


def any_of(*checks):
    return lambda seen: next((n for n in (check(seen) for check in checks) if n), None)


def keep(name, node=None, kind="tap", to=None):
    """This screen, and what is about to happen on it."""
    frame = f"{now}-{sum(1 for s in STEPS if s['film'] == now) + 1:02d}-{name}"
    film.frame(frame)
    STEPS.append({"film": now, "frame": frame, "kind": kind if node else "look", "box": node["box"] if node else None, "to": to})
    with open(f"{film.FRAMES}/steps.json", "w", encoding="utf-8") as file:
        json.dump(STEPS, file, ensure_ascii=False, indent=1)


def press(name, check, timeout=60, scroll=0, floor=1440, after=1.8):
    """Find it (scrolling if need be), keep the screen, press."""
    film.until(f"{now}: {name}", (lambda seen: seen and (check(seen) or (scroll and seen[0]))), timeout)
    node = check(film.dump())
    # A row cut by the tab bar or a panel is a thin strip: pressed there, nobody sees what was pressed.
    whole = lambda n: n and 130 < n["box"][1] and n["box"][3] < floor and n["box"][3] - n["box"][1] >= 44
    if scroll and not whole(node):
        node = film.scroll_to(lambda seen: (lambda n: n if whole(n) else None)(check(seen)), scroll, floor)
    record(bool(node), f"{now}: «{name}» can be pressed")
    if not node:
        film.frame(f"{now}-no-{name}")
        raise SystemExit(1)
    time.sleep(.6)
    node = check(film.dump()) or node
    keep(name, node)
    tap(node)
    time.sleep(after)
    return node


def write(name, check, text, scroll=0):
    press(name, check, scroll=scroll)
    base.type_text(text)
    time.sleep(2.5)
    keep(name + "-typed", kind="look")
    base.hide_keyboard()
    time.sleep(1)


def look(name, check=None, timeout=60, wait=1.5):
    if check:
        film.until(f"{now}: {name}", lambda seen: check(seen), timeout)
    time.sleep(wait)
    keep(name)


def tab(word):
    for _ in range(6):
        node = says(word, 1470)(film.dump())
        if node:
            return node
        shell("input keyevent 4")
        time.sleep(1.5)
    raise SystemExit(1)


def go(word, name):
    node = tab(word)
    keep(name, node)
    tap(node)
    time.sleep(4)


def tidy():
    """Off film: what an earlier run left open — a visit, an old workday."""
    back = says("İşə qayıt")(film.dump())
    if back and "visit" in WANTED:
        tap(back)
        time.sleep(4)
        film.frame("tidy-back")
        sure = says("İşə qayıt", 900)(film.dump())
        if sure:
            tap(sure)
        film.until("The workday goes on", lambda seen: says("Günü bitir")(seen), 90)
    seen = film.dump()
    if says("Günü bağla")(seen) or says("Günü bitir")(seen):
        tap(tab("Marşrut"))
        time.sleep(5)
        if says("Ziyarəti aç")(film.dump()):
            tap(says("Ziyarəti aç")(film.dump()))
            time.sleep(4)
            finish = says("Ziyarəti bitir")(film.dump()) or film.scroll_to(says("Ziyarəti bitir"), 6, 1560)
            if finish:
                tap(finish)
                time.sleep(5)
                film.frame("tidy-visit")
                if says("Təsdiq et")(film.dump()):
                    tap(says("Təsdiq et")(film.dump()))
                    time.sleep(8)
                film.frame("tidy-visited")
                shell("input keyevent 4")
                time.sleep(2)
        tap(tab("Bu gün"))
        time.sleep(4)
    close = says("Günü bağla")(film.dump())
    if close:
        tap(close)
        time.sleep(3)
        film.frame("tidy-close")
        sure = says("İndi bağla")(film.dump())
        if sure:
            tap(sure)
        film.until("The old workday is closed", lambda seen: says("Günə başla")(seen), 90)
        time.sleep(3)


def day():
    look("today", any_of(says("Günə başla"), says("Günü bitir")))
    if not says("Günə başla")(film.dump()):
        return
    press("start", says("Günə başla"))
    film.until("day: runs", lambda seen: says("Günü bitir")(seen) or says("Fasilə")(seen), 150)
    look("runs", wait=6)
    press("break", says("Fasilə"), scroll=3)
    look("on-break", says("Davam et"), 60, 3)
    press("resume", says("Davam et"))
    look("again", says("Fasilə"), 60, 3)


def visit():
    film.PLACE = CLINIC
    go("Marşrut", "route-tab")
    film.until("visit: the route", says("Tural"), 90)
    press("stop", says("Tural"), scroll=4)
    time.sleep(2)
    press("arrive", any_of(says("Gəldim — ziyarətə başla"), says("Artıq buradayam")), scroll=5)
    press("open-visit", says("Ziyarəti aç"), 90)
    look("in-visit", says("Foto"), 60, 3)
    shell("input swipe 360 1100 360 600 500")
    look("in-visit-low", wait=2)
    press("finish", says("Ziyarəti bitir"), scroll=6)
    time.sleep(3)
    look("finishing")
    yes = any_of(says("Təsdiq et"), the("app-choice-confirm"), says("Bitir", 700), says("Yadda saxla", 700), says("Hazırdır", 700))
    node = yes(film.dump())
    if node:
        keep("confirm", node)
        tap(node)
    look("finished", wait=7)


def places():
    go("Müştərilər", "clients-tab")
    press("places", says("Məkanlar", 0, 420))
    time.sleep(3)


def people():
    """The clients' list: the tab opens on whichever of its two halves was seen last."""
    go("Müştərilər", "clients-tab")
    half = says("Müştərilər", 300, 420)(film.dump())
    if half and not says("Həkim əlavə et")(film.dump()):
        tap(half)
        time.sleep(4)


def pin():
    film.PLACE = NO_PIN
    places()
    press("clinic", says("Nümunə Poliklinikası"), scroll=4)
    look("card", says("Ünvan"), 60, 4)
    press("open-map", the("location-fix-open"), scroll=6)
    film.until("pin: the map", the("location-fix-map"), 90)
    look("map", wait=12)
    box = by_id(film.dump(), "location-fix-map")["box"]
    x, y = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
    keep("move-map", {"box": (x - 20, y - 20, x + 20, y + 20)}, "drag", [x - 60, y + 45])
    shell(f"input swipe {x} {y} {x - 60} {y + 45} 900")
    look("map-moved", wait=4)
    press("send", the("location-fix-send"), scroll=5, floor=1560)
    look("sent", says("Sorğu rəhbərə göndərildi"), 60)
    ok = any_of(says("Bağla", 500), says("OK", 500), says("Aydındır", 500), says("Hazırdır", 500))(film.dump())
    if ok:
        keep("ok", ok)
        tap(ok)
    look("waiting", wait=5)


def moved():
    people()
    press("doctor", says("Tural"), scroll=6)
    look("card", says("Dəyişiklik təklif et"), 60, 3)
    press("propose", says("Dəyişiklik təklif et"), scroll=6)
    press("move", the("contact-change-workplace-move"), scroll=4)
    film.until("moved: the form", the("workplace-move-doctor"), 60)
    look("form")
    press("from-list", says("Siyahıdan seç"), scroll=4)
    write("search", the("workplace-place-search"), "Deniz", scroll=4)
    press("pick", says("Dəniz Klinikası"), scroll=4)
    shell("input swipe 360 1100 360 600 500")
    look("picked", wait=2)
    press("send", the("workplace-move-submit"), scroll=6, floor=1560)
    look("sent", says("Təklif göndərildi"), 60)


def doctor():
    """3.18.0 (CRM 2026-12-29): the doctor goes into the agent's list at once, marked «Yoxlanılır»;
    a doctor of the base with the same name is shown first («Bu həkim deyil?»). The film company
    has a Samir Nuriyev, a cardiologist nobody visits, so the question comes up; the agent's is a
    therapist — another man. (`input text` types no Azerbaijani letters: the name is plain Latin.)"""
    people()
    press("add", says("Həkim əlavə et"))
    look("form", says("Ad və soyad"), 60)
    write("name", lambda seen: next((n for n in seen if n.get("class") == "android.widget.EditText"), None), DOCTOR_NAME)
    write("specialty", the("doctor-create-specialty"), "Ter", scroll=4)
    press("specialty-pick", says("Terapevt"), scroll=3)
    press("from-list", says("Siyahıdan seç"), scroll=6)
    write("search", the("workplace-place-search"), "Bahar", scroll=5)
    press("pick", says("Bahar Klinikası"), scroll=4)
    press("send", says("Həkimi əlavə et", 900), scroll=8, floor=1560)
    film.until("doctor: the question", any_of(the("doctor-create-similar"), says("Həkim əlavə olundu")), 60)
    if the("doctor-create-similar")(film.dump()):
        film.scroll_to(the("doctor-create-similar"), 6, 1560)
        look("similar", wait=2)
        press("not-them", says("Yox, yeni həkimdir"), scroll=6, floor=1560)
    look("added", says("Həkim əlavə olundu"), 60)
    ok = any_of(says("OK", 500), says("Bağla", 500))(film.dump())
    if ok:
        keep("ok", ok)
        tap(ok)
    time.sleep(4)
    # The doctor's own row (marked «Yoxlanılır»), not the request above the list that names him too.
    waiting = lambda seen: next((n for n in seen if "route-contact-waiting-" in n.get("resource-id", "")), None)
    film.scroll_to(waiting, 12, 1300)
    look("in-list", wait=2)


def plan():
    go("Marşrut", "route-tab")
    press("plan", the("route-section-plan"))
    look("who", says("Kimə baş çəkəcəksiniz?"), 60, 4)
    press("doctors", says("Həkimlər", 250, 420))
    press("first", says("Tural"), scroll=7, floor=1190)
    press("second", says("Aysel"), scroll=7, floor=1190)
    # A published route cannot be taken back, so every take plans another day: E2E_PLAN_DAY.
    press("other-day", the("mtm-mobile-self-plan-day-other"))
    press("date", lambda seen: next((n for n in seen if f", {PLAN_DAY} " in f", {n.get('content-desc', '')} "), None))
    look("chosen", wait=4)
    press("save", says("Marşrutu yadda saxla"), scroll=6, floor=1590)
    look("saved", any_of(says("Marşrut yadda saxlanıldı"), says("Marşrut menecerə göndərildi")), 60)


def tasks():
    go("Tapşırıqlar", "tasks-tab")
    look("list", says("Həkimə yeni"), 60, 3)
    press("open", says("Həkimə yeni"), scroll=5)
    press("start", the("task-detail-primary"), scroll=5, floor=1590)
    film.until("tasks: started", says("Tapşırığı tamamla"), 60)
    press("complete", the("task-detail-primary"), scroll=3, floor=1590)
    look("how", says("Yadda saxla və tamamla"), 40)
    press("save", says("Yadda saxla və tamamla"))
    look("done", wait=6)


def end():
    go("Bu gün", "today-tab")
    press("end", says("Günü bitir"), scroll=5)
    look("sure", says("İş gününü bitirirsiniz?"), 40)
    node = says("Günü bitir", 700)(film.dump())
    if node:
        keep("yes", node)
        tap(node)
    look("ended", wait=9)


FILMS = {"day": day, "visit": visit, "pin": pin, "moved": moved, "doctor": doctor, "plan": plan, "tasks": tasks, "end": end}


def walk():
    global now
    film.skip_the_guide()
    film.until("The tabs are there", says("Daha çox", 1470), 90)
    try:
        tidy()
    except SystemExit:
        print("--- tidy stopped", flush=True)
    wanted = [name for name in os.environ.get("E2E_FILMS", "").replace(" ", "").split(",") if name] or list(FILMS)
    for name in wanted:
        now = name
        try:
            FILMS[name]()
        except SystemExit:
            print(f"--- «{name}» stopped", flush=True)
        # Back to the tabs, whatever the film left on screen.
        for _ in range(7):
            seen = film.dump()
            if says("Daha çox", 1470)(seen) and says("Bu gün", 1470)(seen):
                break
            if not any(n.get("package") == base.PKG for n in seen):
                shell(f"monkey -p {base.PKG} -c android.intent.category.LAUNCHER 1")
                time.sleep(3)
            base.hide_keyboard() or shell("input keyevent 4")
            time.sleep(1.8)


if __name__ == "__main__":
    if len(sys.argv) != 2 or film.LANG != "az":
        sys.exit(__doc__)
    film.walk, film.MISSING = walk, "-"
    sys.exit(film.main(sys.argv[1]))
