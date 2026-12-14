#!/usr/bin/env python3
"""«Sifariş» for real: the published APK and the production server (owner, 2026-12-14).

The demo agent of the film company opens «Daha çox» → «Sifarişlər», picks a
client, finds a product, sends the order and sees it in his list as the office
has it. Then the phone loses its connection: the second order stays in the
phone, says so, and leaves by itself when the connection is back.

IT WRITES two orders, so it refuses any company but the film one. The office
prepares it first: the orders section, «Sifariş» on the agent's card, a client
and a product. The way in, the pictures and the steps are planogram_visit.py's.

Usage: order_walk.py <apk>, with E2E_LANG, E2E_PRODUCT (what to search for, in
plain Latin letters) and what emulator_signin.py reads.
"""
import os
import re
import sys
import time

import emulator_signin as base
import planogram_visit as film
from emulator_signin import by_id, record, shell, tap

PRODUCT = os.environ.get("E2E_PRODUCT", "")
STATUS = {
    "az": {"sent": "Sifariş göndərildi", "kept": "Sifariş telefonda saxlanıldı", "review": "Yoxlanılır", "waiting": "Şəbəkə gözləyir", "more": "Daha çox"},
    "ru": {"sent": "Заказ отправлен", "kept": "Заказ сохранён в телефоне", "review": "Проверяется", "waiting": "Ждёт связи", "more": "Ещё"},
    "en": {"sent": "Order sent", "kept": "Order kept on the phone", "review": "Being checked", "waiting": "Waiting for a connection", "more": "More"},
}[film.LANG]


def first(found, prefix):
    return next((n for n in found if n.get("resource-id", "").startswith(prefix)), None)


def says(found, text):
    return next((n for n in found if text in (n.get("text", "") + n.get("content-desc", ""))), None)


def count(found, text):
    return sum(1 for n in found if n.get("text") == text)


def online(on):
    for radio in ("wifi", "data"):
        shell(f"svc {radio} {'enable' if on else 'disable'}", check=False)


def write(name, cut_off):
    """One order, from «Yeni sifariş» to «sent» or «kept»."""
    tap(film.until("«Sifarişlər» offers a new order", lambda seen: by_id(seen, "order-new"), 60))
    client = film.until("The clients are listed", lambda seen: first(seen, "order-client-company") or next((n for n in seen if re.match(r"order-client-(?!search)", n.get("resource-id", ""))), None), 60, f"{name}-client")
    tap(client)
    film.until("The order is open", lambda seen: by_id(seen, "order-send"), 40)
    tap(by_id(film.dump(), "order-product-search"))
    base.type_text(PRODUCT)
    film.until("The product is found", lambda seen: first(seen, "order-more-"), 60, f"{name}-found")
    base.hide_keyboard()
    for _ in range(3):
        tap(first(film.dump(), "order-more-"))
        time.sleep(0.8)
    total = by_id(film.dump(), "order-total")
    record(bool(total) and not re.match(r"^0[.,]00", total.get("text", "0,00")), "The sum is counted", (total or {}).get("text", ""))
    film.frame(f"{name}-order")
    if cut_off:
        online(False)
        time.sleep(4)
    tap(by_id(film.dump(), "order-send"))
    film.until("The phone says the order waits" if cut_off else "The order is sent", lambda seen: says(seen, STATUS["kept" if cut_off else "sent"]), 90, f"{name}-done")
    tap(by_id(film.dump(), "order-close"))


def walk():
    film.skip_the_guide()
    tap(film.until("The tabs are there", lambda seen: film.named(seen, STATUS["more"]), 90))
    film.until("«Daha çox» has «Sifarişlər»", lambda seen: by_id(seen, "more-action-AgentOrders"), 60, "more")
    def press(row_id, name):
        row = by_id(film.dump(), row_id)
        if row:
            tap(row)
            time.sleep(2.5)
        film.frame(name)
        print(name, "row" if row else "no row", [n.get("resource-id") or n.get("text") for n in film.dump()][2:8], flush=True)

    press("more-action-Notifications", "try-bell")
    shell("input keyevent 4")
    time.sleep(2)
    press("more-action-AgentOrders", "try-orders")
    print(shell("top -H -b -n 1 -m 12", check=False), flush=True)
    press("more-action-Notifications", "try-bell-again")
    print(base.adb("logcat", "-d", "-s", "ReactNativeJS:V", "ReactNative:V", "unknown:ReactNative:V", "AndroidRuntime:V", check=False)[-5000:], flush=True)
    film.until("«Sifarişlər» opens", lambda seen: by_id(seen, "order-new"), 60, "list-before")
    before = count(film.dump(), STATUS["review"])
    write("first", cut_off=False)
    film.until("The office has the order", lambda seen: count(seen, STATUS["review"]) > before and seen[0], 60, "list-sent")
    write("second", cut_off=True)
    film.until("Without a connection the order waits in the list", lambda seen: says(seen, STATUS["waiting"]), 60, "list-waiting")
    online(True)
    film.until("With the connection back it leaves by itself", lambda seen: not says(seen, STATUS["waiting"]) and count(seen, STATUS["review"]) > before + 1 and seen[0], 240, "list-after")


if __name__ == "__main__":
    if len(sys.argv) != 2 or not PRODUCT:
        sys.exit(__doc__)
    film.walk, film.MISSING = walk, "-"
    sys.exit(film.main(sys.argv[1]))
