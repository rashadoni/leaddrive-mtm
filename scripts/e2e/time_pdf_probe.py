"""A one-off probe, never merged: «PDF-i aç» of LeadDrive Time hands a file to another app on a real Android."""
import os, re, subprocess, sys, time
OUT = "probe-out"; os.makedirs(OUT, exist_ok=True)
PKG = "com.leaddrive.attendance"
def adb(*a, check=False, **k): return subprocess.run(["adb", *a], check=check, capture_output=True, **k)
def shell(cmd): return adb("shell", cmd).stdout.decode("utf8", "replace")
def shot(name): open(f"{OUT}/{name}.png", "wb").write(adb("exec-out", "screencap", "-p").stdout)
def screen():
    for _ in range(4):
        shell("uiautomator dump /sdcard/w.xml >/dev/null 2>&1"); xml = adb("exec-out", "cat", "/sdcard/w.xml").stdout.decode("utf8", "replace")
        if "<node" in xml: return xml
        time.sleep(1)
    return ""
def find(attr, value):
    for node in re.findall(r"<node [^>]*>", screen()):
        if re.search(rf'{attr}="{re.escape(value)}"', node):
            x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups()); return (x1 + x2) // 2, (y1 + y2) // 2
def tap(attr, value, seconds=40):
    until = time.time() + seconds
    while time.time() < until:
        at = find(attr, value)
        if at: shell(f"input tap {at[0]} {at[1]}"); return
        shell("input swipe 360 1200 360 700 200"); time.sleep(1)
    shot("not-found"); sys.exit(f"::error::{value} is not on the screen\n{screen()[:4000]}")
top = lambda: re.search(r"(?:topResumedActivity|mResumedActivity)[=:].*", shell("dumpsys activity activities")).group(0)
print(adb("install", "-r", sys.argv[1]).stdout, adb("install", "-r", sys.argv[2]).stdout)
shell("wm size 720x1600; wm density 320"); adb("logcat", "-c")
shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1"); time.sleep(12); shot("1-wall")
ok = True
for tile, button, name, reader in (("kabinet-tile-pay", "kabinet-pay-file", "2-pay", "Drive"), ("kabinet-tile-certificates", "kabinet-certificate-file-cert-file", "3-certificates", "MuPDF")):
    tap("resource-id", tile); time.sleep(3); shot(name)
    tap("resource-id", button); time.sleep(9); shot(f"{name}-pdf"); now = top(); print(name, "->", now)
    files = shell(f"run-as {PKG} ls -la cache/presentations/kabinet 2>&1"); print(files.strip())
    if PKG in now and "Chooser" not in now and "Resolver" not in now: ok = False
    at = next((find("text", label) for label in (reader, f"{reader} mini", f"{reader}&#10;mini") if find("text", label)), None); print("reader", reader, at)
    if at: shell(f"input tap {at[0]} {at[1] - 40}"); time.sleep(12)
    shot(f"{name}-read"); print(name, "read ->", top()); ok = ok and PKG not in top() and "Chooser" not in top()
    for _ in range(4):
        if PKG in top(): break
        shell("input keyevent BACK"); time.sleep(2)
    shot(f"{name}-back"); shell("input keyevent BACK"); time.sleep(2)
    if PKG not in top(): shell(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1"); time.sleep(5)
# A tapped push the system drew carries its data as extras: the section opens, and only once.
for section, title in (("pay", "Maaşım"), ("certificates", "Arayışlar")):
    shell(f"am force-stop {PKG}"); print(shell(f"am start -n {PKG}/com.mtmobileapp.MainActivity --es target OwnKabinet --es section {section}").strip()); time.sleep(10)
    seen = find("text", title) and find("resource-id", "kabinet-section-title"); print("push", section, "->", bool(seen)); shot(f"4-push-{section}"); ok = ok and bool(seen)
open(f"{OUT}/logcat.txt", "w").write(adb("logcat", "-d", "-v", "brief", "*:W").stdout.decode("utf8", "replace")[-200000:])
sys.exit(0 if ok else "::error::the PDF did not leave the app, or a push did not open its section")
