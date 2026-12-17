"""Independent test Host for the Client role of the app. Follows docs/SIGNALING_PROTOCOL.md with aiortc as the WebRTC answerer.
Test tooling only; not part of the app."""
import asyncio, json, sys, time
import websockets
from aiortc import RTCPeerConnection, RTCConfiguration, RTCSessionDescription, VideoStreamTrack
from aiortc.mediastreams import AudioStreamTrack
from aiortc.sdp import candidate_from_sdp

PORT, ROOM = int(sys.argv[1]), sys.argv[2]
LOG = open("host_peer.log", "a")
def log(*a):
    line = f"{time.strftime('%H:%M:%S')} " + " ".join(str(x) for x in a); print(line, flush=True); LOG.write(line + "\n"); LOG.flush()
state = {"client": None, "pc": None, "video": 0, "audio": 0, "call": None, "remote_ice": 0}

async def handler(ws):
    async def send(o): await ws.send(json.dumps(o)); log("->", o["type"])
    async def count(track, key):
        try:
            while True: await track.recv(); state[key] += 1
        except Exception: pass
    async def ticker():
        while True:
            await asyncio.sleep(3); pc = state["pc"]
            if pc: log("COUNTERS video=%d audio=%d ice=%s" % (state["video"], state["audio"], pc.iceConnectionState))
    tk = asyncio.ensure_future(ticker())
    try:
        async for raw in ws:
            m = json.loads(raw); t = m["type"]; log("<-", t, m.get("reason", ""))
            if t == "join":
                if m["roomId"] != ROOM: await send({"type": "join-rejected", "reason": "WRONG_ROOM"}); continue
                state["client"] = m["clientId"]
                await send({"type": "joined", "roomId": ROOM, "hostName": "aiortc-test-host", "clientId": m["clientId"], "resumed": False, "activeCallId": None})
            elif t == "call-request":
                state["call"] = m["callId"]; await asyncio.sleep(1.5); await send({"type": "call-accepted", "callId": m["callId"]})
            elif t == "offer":
                if state["pc"] is None or not m.get("restart"):
                    pc = RTCPeerConnection(RTCConfiguration(iceServers=[])); state["pc"] = pc
                    pc.addTrack(AudioStreamTrack()); pc.addTrack(VideoStreamTrack())
                    @pc.on("track")
                    def on_track(track):
                        log("remote track:", track.kind); asyncio.ensure_future(count(track, "video" if track.kind == "video" else "audio"))
                    @pc.on("iceconnectionstatechange")
                    async def on_ice(): log("ICE:", pc.iceConnectionState)
                pc = state["pc"]
                await pc.setRemoteDescription(RTCSessionDescription(m["sdp"], "offer"))
                await pc.setLocalDescription(await pc.createAnswer())
                await send({"type": "answer", "callId": m["callId"], "sdp": pc.localDescription.sdp})
            elif t == "ice":
                state["remote_ice"] += 1
                if state["pc"]:
                    c = candidate_from_sdp(m["candidate"].split(":", 1)[1]); c.sdpMid = m["sdpMid"]; c.sdpMLineIndex = m["sdpMLineIndex"]
                    await state["pc"].addIceCandidate(c)
            elif t == "media-state": log("   media-state mic=%s camera=%s bg=%s" % (m["mic"], m["camera"], m["backgrounded"]))
            elif t == "call-end":
                log("CALL ENDED by client:", m.get("reason")); 
                if state["pc"]: await state["pc"].close(); state["pc"] = None
    finally:
        tk.cancel(); log("socket closed. video=%d audio=%d client_ice=%d" % (state["video"], state["audio"], state["remote_ice"]))

async def main():
    async with websockets.serve(handler, "0.0.0.0", PORT, ping_interval=None, max_size=None):
        log("test host listening on", PORT, "room", ROOM); await asyncio.Future()
asyncio.run(main())
