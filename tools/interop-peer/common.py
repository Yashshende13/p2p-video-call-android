import subprocess, time, ui
def waitfor(t, to=15):
    e = time.time() + to
    while time.time() < e:
        if any(t.lower() in x.lower() for x in ui.texts()): return True
        time.sleep(0.5)
    return False
def start_host():
    ui.sh("shell", "am force-stop com.p2pvideocall"); time.sleep(1)
    ui.sh("shell", "am start -n com.p2pvideocall/.MainActivity"); time.sleep(4)
    ui.tap("Be the host"); time.sleep(1); ui.tap("Start server"); time.sleep(2.5)
    room = next((x for x in ui.texts() if len(x) == 6 and x.isalnum() and x.isupper()), None)
    open("room.txt", "w").write(room or "")
    ui.sh("forward", "tcp:18765", "tcp:8765")
    return room
def start_peer(room, hold=20):
    subprocess.run(["rm", "-f", "peer.log", "peer-result.json"])
    return subprocess.Popen(["./venv/bin/python", "peer.py", "ws://127.0.0.1:18765", room, str(hold)], stdout=open("peer.out", "w"), stderr=subprocess.STDOUT)
