# Interop test peer (developer tooling, not part of the app)

These scripts test the app against an **independent WebRTC implementation** (`aiortc`, Python) on a Mac, so the Kotlin engine is not only tested against itself.
They follow [docs/SIGNALING_PROTOCOL.md](../../docs/SIGNALING_PROTOCOL.md) exactly. Nothing here is shipped in the APK.

| File | What it does |
|---|---|
| `peer.py` | Acts as the **Client**: joins the Host app's room, calls, negotiates (offer, ICE), counts the audio and video frames it receives, logs every 3 s. `DROP_AT` / `REJOIN_AFTER` environment variables cut the signaling socket and rejoin with the same client id. |
| `host_peer.py` | Acts as the **Host**: a WebSocket server that accepts the room, accepts the call and answers (aiortc) so the app's **Client** mode can be tested. |
| `ui.py`, `common.py` | Small `adb` + `uiautomator` helpers to tap buttons by text (`uiautomator` cannot read a screen with moving video, use coordinates or screenshots during a call). |

```bash
python3 -m venv venv && ./venv/bin/pip install -r requirements.txt
export EMULATOR_SERIAL=emulator-5556                 # an emulator that YOU started
adb -s $EMULATOR_SERIAL forward tcp:18765 tcp:8765   # Mac port -> Host app port on the emulator
# Host app on the emulator: Be the host -> Start server -> note the room ID
./venv/bin/python peer.py ws://127.0.0.1:18765 ROOMID 30      # call it, hold the call 30 s, print the result
# Client app on the emulator: connect manually to 10.0.2.2, port 8766, room TESTRM
./venv/bin/python host_peer.py 8766 TESTRM
```

`10.0.2.2` is the emulator's alias for the Mac. Emulators sit behind their own virtual network, so two emulators cannot call each other
directly; this is why an independent peer on the Mac is used. Use an emulator you started yourself, never one that someone is using.
