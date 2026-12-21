#!/usr/bin/env python3
"""«Necə edim?» on every screen that has it, in the real app (owner, 2026-12-21).

On each screen: the button is there, its film plays to the end, starts again,
closes - and the screen under it says word for word what it said before, a
half-typed form and a running visit included. Pictures of all of it are kept:
the owner looks at them before the version goes out.

IT WRITES as little as it can (the film company's agent only): the workday, and
a visit when today's route still has a stop. No form is sent.

Usage: how_to_films.py <apk>, with E2E_FILMS (names, comma separated; empty: all)
and what guide_films.py reads.
"""
import os
import re
import sys
import time

import emulator_signin as base
import guide_films as guide
import planogram_visit as film
from emulator_signin import record, shell, tap
from guide_films import any_of, says, the

# What changes by itself while a film plays: the clock, minutes, metres, the sync chip.
MOVES = re.compile(r"\d|Sinxron|Göndəril|Yenilə|GPS|dəq|saniyə")


def said(seen):
    return [w for w in ((n.get("text") or n.get("content-desc") or "").strip() for n in seen) if w and not MOVES.search(w)]


def find(check, scroll=8, floor=1440):
    return check(film.dump()) or film.scroll_to(check, scroll, floor)


def show(name, picture=None, back=False):
    """The button of this screen, its film to the end, and the screen again."""
    picture = picture or name
    button = find(the(f"how-to-{name}"))
    record(bool(button), f"{picture}: «Necə edim?» is on the screen")
    if not button:
        film.frame(f"{picture}-no-button")
        return
    record("Necə edim?" in str(button) or bool(says("Necə edim?")(film.dump())), f"{picture}: the button says it in words")
    before = said(film.dump())
    film.frame(f"{picture}-1-button")
    tap(button)
    film.until(f"{picture}: the film opens", the("how-to-film"), 20)
    time.sleep(2.2)
    film.frame(f"{picture}-2-film")
    record(not says("Video açılmadı")(film.dump()), f"{picture}: the film plays")
    ended = says("Yenidən bax")
    film.until(f"{picture}: the film comes to its end", ended, 60)
    film.frame(f"{picture}-3-ended")
    tap(the("how-to-play")(film.dump()))
    film.until(f"{picture}: it starts again", says("Dayandır"), 20)
    if back:
        shell("input keyevent 4")
    else:
        tap(the("how-to-close")(film.dump()))
    time.sleep(2)
    seen = film.dump()
    record(not the("how-to-film")(seen) and bool(the(f"how-to-{name}")(seen)), f"{picture}: the film is closed, the same screen is back")
    after = said(seen)
    lost = [w for w in before if w not in after]
    record(not lost, f"{picture}: the screen says what it said", "; ".join(lost)[:160])
    film.frame(f"{picture}-4-after")


def today():
    guide.go("Bu gün", "today-tab")
    seen = film.dump()
    back = says("İşə qayıt")(seen)
    if back:
        record(not the("how-to-day")(seen), "today: after the day is over there is no film")
        tap(back)
        time.sleep(4)
        sure = says("İşə qayıt", 900)(film.dump())
        if sure:
            tap(sure)
    elif says("Günə başla")(seen):
        show("day")
        tap(says("Günə başla")(film.dump()))
    film.until("The workday runs", says("Günü bitir"), 150)
    time.sleep(4)
    show("end")
    record(bool(says("Günü bitir")(film.dump())), "end: the workday goes on")


def visit():
    film.PLACE = guide.CLINIC
    guide.go("Marşrut", "route-tab")
    time.sleep(4)
    if says("Ziyarəti aç")(film.dump()):
        tap(says("Ziyarəti aç")(film.dump()))
        time.sleep(4)
    else:
        film.frame("visit-route")
        for who in ("Leyla", "Tural", "Aysel"):
            stop = find(says(who), 4)
            if not stop:
                continue
            tap(stop)
            time.sleep(3)
            if the("how-to-visit")(film.dump()):
                break
            shell("input keyevent 4")
            time.sleep(2)
        else:
            record(None, "visit: every stop of today is done", "no visit to look at")
            return
        show("visit", "visit-before")
        arrive = find(any_of(says("Gəldim — ziyarətə başla"), says("Artıq buradayam")), 5, 1560)
        if not arrive:
            return
        tap(arrive)
        time.sleep(9)
        film.frame("visit-arrived")
        if says("Ziyarəti aç")(film.dump()):
            tap(says("Ziyarəti aç")(film.dump()))
            time.sleep(4)
    if not says("Ziyarət davam edir")(film.dump()):
        record(None, "visit: it did not start here", "too far, or waiting for the server")
        return
    show("visit", "visit-during", back=True)
    record(bool(find(says("Ziyarəti bitir"), 6, 1560)), "visit: the visit goes on after the film")


def plan():
    guide.go("Marşrut", "route-tab")
    tap(find(the("route-section-plan")))
    film.until("plan: whom to visit", says("Kimə baş çəkəcəksiniz?"), 60)
    time.sleep(4)
    chosen = find(says("Tural"), 7, 1190)
    if chosen:
        tap(chosen)
        time.sleep(1.5)
        for _ in range(8):
            if the("how-to-plan")(film.dump()):
                break
            shell("input swipe 360 600 360 1100 400")
            time.sleep(.8)
    picked = says("müştəri seçilib")(film.dump())
    show("plan")
    record(bool(picked) == bool(says("müştəri seçilib")(film.dump())), "plan: the chosen client is still chosen")


def pin():
    guide.places()
    for clinic in ("Bahar Klinikası", "Dəniz Klinikası", "Nümunə Poliklinikası"):
        row = find(says(clinic), 5)
        if not row:
            continue
        tap(row)
        time.sleep(5)
        way = find(any_of(the("location-fix-open"), the("location-fix-ask")), 6)
        if way:
            tap(way)
            film.until("pin: the map", the("location-fix-map"), 90)
            time.sleep(9)
            show("pin")
            return
        shell("input keyevent 4")
        time.sleep(2)
    record(False, "pin: a clinic whose place can be changed")


def doctor():
    guide.people()
    tap(find(says("Həkim əlavə et")))
    film.until("doctor: the form", says("Ad və soyad"), 60)
    field = next(n for n in film.dump() if n.get("class") == "android.widget.EditText")
    tap(field)
    base.type_text("Samir Nuriyev")
    base.hide_keyboard()
    time.sleep(1)
    show("doctor", back=True)
    record(bool(says("Samir")(film.dump())), "doctor: the typed name is still there")


def moved():
    guide.people()
    tap(find(says("Tural"), 6))
    film.until("moved: the doctor's card", says("Həkim"), 60)
    time.sleep(3)
    tap(find(says("Dəyişiklik təklif et"), 6))
    time.sleep(2)
    tap(find(the("contact-change-workplace-move"), 4, 1560))
    film.until("moved: the form", the("workplace-move-doctor"), 60)
    show("moved")


def task():
    guide.go("Tapşırıqlar", "tasks-tab")
    film.until("task: the list", says("Həkimə yeni"), 60)
    tap(find(says("Həkimə yeni"), 5))
    time.sleep(4)
    show("task")


SCREENS = {"today": today, "visit": visit, "plan": plan, "pin": pin, "doctor": doctor, "moved": moved, "task": task}


def walk():
    film.skip_the_guide()
    film.until("The tabs are there", says("Daha çox", 1470), 90)
    guide.now = "how-to"
    wanted = [name for name in os.environ.get("E2E_FILMS", "").replace(" ", "").split(",") if name] or list(SCREENS)
    for name in wanted:
        try:
            SCREENS[name]()
        except (SystemExit, TypeError, StopIteration) as stopped:
            film.frame(f"{name}-stopped")
            record(False, f"{name}: walked to its end", repr(stopped))
        for _ in range(7):
            seen = film.dump()
            if says("Daha çox", 1470)(seen) and says("Bu gün", 1470)(seen) and not the("how-to-film")(seen):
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
