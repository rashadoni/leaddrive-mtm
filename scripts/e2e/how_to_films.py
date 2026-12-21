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


SHOPS = [(49.8671, 40.4093), (49.8403, 40.3818), (49.8472, 40.4115), (49.8705, 40.4021)]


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
    film.until(f"{picture}: it starts again", lambda seen: the("how-to-film")(seen) and not the("how-to-play")(seen), 20)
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


def arrive_somewhere():
    """A visit that goes on: one already open, or one more stop for the agent's own route of today."""
    if says("Ziyarəti aç")(film.dump()):
        return
    change = says("Planı dəyiş")(film.dump())
    if not change:
        return
    tap(change)
    film.until("visit: the plan can be changed", says("Dərc edilmiş planı dəyişirsiniz"), 60)
    time.sleep(3)
    film.frame("visit-plan-1")
    chip = find(says("Bütün müştərilər"), 6, 1330)
    record(bool(chip), "visit: a shop can be chosen")
    tap(chip)
    time.sleep(4)
    shop = find(says("Market"), 7, 1330)
    record(bool(shop), "visit: there is a shop to add")
    if shop:
        tap(shop)
        time.sleep(3)
    film.frame("visit-plan-3")
    save = any_of(says("yadda saxla", 1400), says("dərc et", 1400), says("Hazırdır", 1400))(film.dump())
    if save:
        tap(save)
        time.sleep(8)
    film.frame("visit-plan-4")
    for _ in range(4):
        if says("Növbəti müştəri")(film.dump()) or says("Planı dəyiş")(film.dump()):
            break
        shell("input keyevent 4")
        time.sleep(2)
    for _ in range(3):
        shell("input swipe 360 1000 360 500 400")
        time.sleep(1)
    stop = says("Market", 200, 1330)(film.dump())
    film.frame("visit-stop")
    if not stop:
        return
    tap(stop)
    time.sleep(3)
    # The shops stand where the planogram walk has its stops; the panel says how far the phone is.
    for place in SHOPS:
        film.PLACE = place
        time.sleep(14)
        far = next((n for n in film.dump() if "Nöqtəyə" in (n.get("text") or n.get("content-desc") or "")), None)
        words = far and (far.get("text") or far.get("content-desc"))
        print(f"--- {words}", flush=True)
        near = words and re.search(r"Nöqtəyə (\d+) m", words)
        if near and int(near.group(1)) < 120:
            break
    film.frame("visit-near")
    arrive = find(any_of(says("Gəldim — ziyarətə başla"), says("Artıq buradayam")), 4, 1560)
    if arrive:
        tap(arrive)
        time.sleep(10)
    film.frame("visit-arrived")


def visit():
    film.PLACE = guide.CLINIC
    guide.go("Marşrut", "route-tab")
    time.sleep(6)
    arrive_somewhere()
    if says("Ziyarəti aç")(film.dump()):
        tap(says("Ziyarəti aç")(film.dump()))
        time.sleep(4)
    film.until("visit: a visit goes on", says("Ziyarət davam edir"), 20)
    show("visit", back=True)
    finish = find(says("Ziyarəti bitir"), 6, 1560)
    record(bool(finish), "visit: the visit goes on after the film")
    if finish:  # off film: the next walk starts clean
        tap(finish)
        time.sleep(4)
        sure = says("Təsdiq et")(film.dump())
        if sure:
            tap(sure)
            time.sleep(8)


def plan():
    guide.go("Marşrut", "route-tab")
    time.sleep(4)
    show("plan")


def pin():
    guide.places()
    tap(find(says("Nümunə Poliklinikası"), 5))
    film.until("pin: the clinic's card", says("Əsas məlumatlar"), 60)
    show("pin")


def doctor():
    """A half-filled form, and no network at all: the film is inside the app."""
    guide.people()
    tap(find(says("Həkim əlavə et")))
    film.until("doctor: the form", says("Ad və soyad"), 60)
    field = next(n for n in film.dump() if n.get("class") == "android.widget.EditText")
    tap(field)
    base.type_text("Samir Nuriyev")
    base.hide_keyboard()
    shell("svc wifi disable; svc data disable", check=False)
    time.sleep(4)
    gone = shell("ping -c 1 -W 2 8.8.8.8", check=False)
    record(" 0% packet loss" not in gone, "doctor: the phone has no network")
    try:
        show("doctor", back=True)
        record(bool(says("Samir")(film.dump())), "doctor: the typed name is still there")
    finally:
        shell("svc wifi enable; svc data enable", check=False)
        time.sleep(12)


def moved():
    guide.people()
    tap(find(says("Tural"), 6))
    film.until("moved: the doctor's card", says("Əsas məlumatlar"), 60)
    time.sleep(3)
    tap(find(says("Dəyişiklik təklif et"), 6))
    time.sleep(2)
    tap(find(the("contact-change-workplace-move"), 4, 1560))
    film.until("moved: the form", the("workplace-move-doctor"), 60)
    show("moved")


def task():
    guide.go("Tapşırıqlar", "tasks-tab")
    film.until("task: the list", the("tasks-order"), 60)
    time.sleep(2)
    show("task")


def tomorrow():
    """The day not started yet, seen without waiting for midnight: today's day is ended, the phone's clock moved."""
    guide.go("Bu gün", "today-tab")
    if says("Günü bitir")(film.dump()):
        tap(says("Günü bitir")(film.dump()))
        film.until("tomorrow: the day is being ended", says("İş gününü bitirirsiniz?"), 40)
        tap(says("Günü bitir", 700)(film.dump()))
        film.until("tomorrow: the day is over", says("İşə qayıt"), 90)
        record(not the("how-to-day")(film.dump()) and not the("how-to-end")(film.dump()), "tomorrow: after the day there is no film")
    base.adb("root", check=False)
    time.sleep(6)
    base.adb("wait-for-device", check=False)
    shell("settings put global auto_time 0; date @$(( $(date +%s) + 86400 ))", check=False)
    shell(f"am force-stop {base.PKG}; monkey -p {base.PKG} -c android.intent.category.LAUNCHER 1", check=False)
    film.until("day: not started yet", says("Günə başla"), 120)
    time.sleep(5)
    show("day")
    record(bool(says("Günə başla")(film.dump())), "day: it still waits to be started")


SCREENS = {"today": today, "visit": visit, "plan": plan, "pin": pin, "doctor": doctor, "moved": moved, "task": task, "tomorrow": tomorrow}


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
