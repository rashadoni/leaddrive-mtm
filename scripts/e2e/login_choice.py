#!/usr/bin/env python3
"""The way in by number or by email, as the agent sees it (owner, 2026-12-22).

The sign-in screen of the film company, in pictures: «İlk giriş», «Giriş» on the
number with Azerbaijan chosen, a number being typed and counted, a short number
refused before the server, the country list and its search, another country,
and the email. Nobody signs in and nothing is sent: the walk stops at the screen.

Usage: login_choice.py <apk>, with what planogram_visit.py reads.
"""
import sys
import time

import emulator_signin as base
import planogram_visit as film
from emulator_signin import record, tap


def the(test_id):
    return lambda seen: base.by_id(seen, test_id)


def look(picture):
    base.hide_keyboard()
    time.sleep(1)
    film.frame(picture)
    return film.dump()


def enter():
    """Up to the sign-in screen and through it in pictures; False, so no visit is walked."""
    film.until("First launch opens the company step", the("tenant-input"), 300)
    tap(base.by_id(film.dump(), "tenant-input"))
    base.type_text(film.FILM_COMPANY)
    base.hide_keyboard()
    tap(base.by_id(film.dump(), "tenant-continue"))
    film.until("The company opens the sign-in screen", the("login-tab-signin"), 120)
    time.sleep(2)
    seen = look("1-first-sign-in")
    record(bool(base.by_id(seen, "login-code-phone-country")), "«İlk giriş»: the country beside the number")

    tap(base.by_id(film.dump(), "login-tab-signin"))
    film.until("«Giriş» asks number or email", the("login-method-phone"), 30)
    seen = look("2-sign-in-on-the-number")
    chosen = base.by_id(seen, "login-method-phone")
    record(chosen is not None and chosen.get("selected") == "true", "«Giriş» opens on the number")
    record(base.has_text(seen, "+994"), "Azerbaijan is chosen: +994")

    tap(base.by_id(film.dump(), "login-phone"))
    base.type_text("05012345")
    seen = look("3-typing")
    record(base.has_text(seen, "50 123 45"), "«050…» loses its 0, the digits are grouped as the number is said")
    record(base.has_text(seen, "7/9"), "…and counted: 7 of 9")

    tap(base.by_id(film.dump(), "login-submit"))
    time.sleep(1)
    seen = look("4-short-number")
    problem = base.by_id(seen, "login-phone-problem")
    record(bool(problem) and "9 rəqəm" in problem.get("text", ""), "A short number is refused in words, right under the field, before the server")

    tap(base.by_id(film.dump(), "login-phone-country"))
    film.until("The country list opens", the("login-phone-country-list"), 20)
    seen = look("5-countries")
    record(bool(base.by_id(seen, "login-phone-country-AZ")) and bool(base.by_id(seen, "login-phone-country-TR")), "The list has the countries with their codes")

    tap(base.by_id(film.dump(), "login-phone-country-search"))
    base.type_text("90")
    seen = look("6-search")
    record(bool(base.by_id(seen, "login-phone-country-TR")) and not base.by_id(seen, "login-phone-country-AZ"), "Searching «90» finds Türkiyə alone")

    tap(base.by_id(film.dump(), "login-phone-country-TR"))
    time.sleep(1)
    seen = look("7-another-country")
    record(base.has_text(seen, "+90") and base.has_text(seen, "7/10"), "Türkiyə chosen: +90, its ten digits counted")

    tap(base.by_id(film.dump(), "login-method-email"))
    time.sleep(1)
    seen = look("8-email")
    record(bool(base.by_id(seen, "login-email")) and not base.by_id(seen, "login-phone"), "«E-poçt» shows the email field instead")
    return False


if __name__ == "__main__":
    if len(sys.argv) != 2 or film.LANG != "az":
        sys.exit(__doc__)
    film.enter, film.MISSING = enter, "-"
    sys.exit(film.main(sys.argv[1]))
