import subprocess, re, sys, time, xml.etree.ElementTree as ET
import os
ADB = [os.path.expanduser("~/Library/Android/sdk/platform-tools/adb"), "-s", os.environ.get("EMULATOR_SERIAL", "emulator-5554")]
def sh(*a, **k): return subprocess.run(ADB + list(a), capture_output=True, text=True, **k).stdout
def dump():
    sh("shell", "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1")
    x = sh("shell", "cat /sdcard/ui.xml")
    try: return ET.fromstring(x)
    except Exception: return None
def nodes():
    r = dump()
    out = []
    if r is None: return out
    for n in r.iter("node"):
        b = re.findall(r"\d+", n.get("bounds", ""))
        if len(b) == 4:
            b = list(map(int, b))
            out.append(dict(text=n.get("text", ""), desc=n.get("content-desc", ""), clickable=n.get("clickable") == "true",
                            enabled=n.get("enabled") == "true", box=b, cx=(b[0]+b[2])//2, cy=(b[1]+b[3])//2))
    return out
def texts(): return [n["text"] or n["desc"] for n in nodes() if (n["text"] or n["desc"])]
def tap(label, exact=False, wait=0.6):
    for n in nodes():
        t = n["text"] or n["desc"]
        if t and ((t == label) if exact else (label.lower() in t.lower())):
            sh("shell", f"input tap {n['cx']} {n['cy']}"); time.sleep(wait); return True
    return False
def shot(name): open(name, "wb").write(subprocess.run(ADB + ["exec-out", "screencap", "-p"], capture_output=True).stdout)
if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "texts": print("\n".join(texts()))
    elif cmd == "tap": print(tap(sys.argv[2]))
    elif cmd == "shot": shot(sys.argv[2])
