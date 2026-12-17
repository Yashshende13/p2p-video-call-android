"""Independent test peer (Client role) for the Host running on the emulator. Follows docs/SIGNALING_PROTOCOL.md with aiortc,
so it exercises the Kotlin WebRTC engine against a DIFFERENT WebRTC implementation. Test tooling only; not part of the app."""
import asyncio, json, sys, time, uuid
import websockets
from aiortc import RTCPeerConnection, RTCConfiguration, RTCSessionDescription, VideoStreamTrack, RTCIceCandidate
from aiortc.mediastreams import AudioStreamTrack
from aiortc.sdp import candidate_from_sdp

import os
URL, ROOM = sys.argv[1], sys.argv[2]
DROP_AT = float(os.environ.get("DROP_AT", 0)); REJOIN_AFTER = float(os.environ.get("REJOIN_AFTER", 6))
HOLD = float(sys.argv[3]) if len(sys.argv) > 3 else 20      # seconds to keep the call after it connects
LOG = open("peer.log", "a")
def log(*a):
    line = f"{time.strftime('%H:%M:%S')} " + " ".join(str(x) for x in a)
    print(line, flush=True); LOG.write(line + "\n"); LOG.flush()

async def main():
    result = {"joined": False, "accepted": False, "answer": False, "ice_connected": False,
              "remote_video_frames": 0, "remote_audio_frames": 0, "host_ice_candidates": 0, "end": None, "media_states": []}
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))  # no STUN, no TURN: local candidates only
    pc.addTrack(AudioStreamTrack()); pc.addTrack(VideoStreamTrack())
    cid, call_id = str(uuid.uuid4()), str(uuid.uuid4())
    pending, got_answer = [], asyncio.Event()
    async with websockets.connect(URL, max_size=None, ping_interval=None) as ws:
        cur = {"ws": ws}
        async def send(o): await cur["ws"].send(json.dumps(o)); log("->", o["type"])
        await send({"type": "join", "roomId": ROOM, "clientId": cid, "name": "aiortc-test-peer", "version": 1})
        done = asyncio.Event()
        async def count(track, key):
            try:
                while True:
                    await track.recv(); result[key] += 1
            except Exception: pass
        @pc.on("track")
        def on_track(track):
            log("remote track:", track.kind)
            asyncio.ensure_future(count(track, "remote_video_frames" if track.kind == "video" else "remote_audio_frames"))
        @pc.on("iceconnectionstatechange")
        async def on_ice():
            log("ICE:", pc.iceConnectionState)
            if pc.iceConnectionState in ("connected", "completed"): result["ice_connected"] = True
        async def reader(sock):
            async for raw in sock:
                m = json.loads(raw); t = m["type"]; log("<-", t, m.get("reason", ""))
                if t == "joined" and result.get("rejoined"): result["rejoin_resumed"] = m.get("resumed"); result["rejoin_activeCallId"] = m.get("activeCallId")
                elif t == "joined": result["joined"] = True; await send({"type": "call-request", "callId": call_id, "from": "aiortc-test-peer"})
                elif t == "join-rejected": result["end"] = "join-rejected:" + m["reason"]; done.set()
                elif t == "call-accepted":
                    result["accepted"] = True
                    await pc.setLocalDescription(await pc.createOffer())
                    await send({"type": "offer", "callId": call_id, "sdp": pc.localDescription.sdp, "restart": False})
                elif t == "call-rejected": result["end"] = "rejected:" + m["reason"]; done.set()
                elif t == "answer":
                    await pc.setRemoteDescription(RTCSessionDescription(m["sdp"], "answer")); result["answer"] = True; got_answer.set()
                    for c in pending: await pc.addIceCandidate(c)
                    pending.clear()
                elif t == "ice":
                    result["host_ice_candidates"] += 1
                    cand = candidate_from_sdp(m["candidate"].split(":", 1)[1]); cand.sdpMid = m["sdpMid"]; cand.sdpMLineIndex = m["sdpMLineIndex"]
                    if got_answer.is_set(): await pc.addIceCandidate(cand)
                    else: pending.append(cand)
                elif t == "media-state": result["media_states"].append({k: m[k] for k in ("mic", "camera", "backgrounded")})
                elif t == "call-end": result["end"] = "call-end:" + m.get("reason", ""); done.set()
                elif t == "host-closing": result["end"] = "host-closing"; done.set()
        async def ticker():
            while True:
                await asyncio.sleep(3)
                log("COUNTERS video=%d audio=%d ice=%s" % (result["remote_video_frames"], result["remote_audio_frames"], pc.iceConnectionState))
        tk = asyncio.ensure_future(ticker())
        rd = asyncio.ensure_future(reader(ws))
        dropped = False
        t0 = None
        try:
            while not done.is_set():
                await asyncio.sleep(0.5)
                if result["ice_connected"] and t0 is None: t0 = time.time(); log("CONNECTED: holding the call for", HOLD, "s")
                if DROP_AT and t0 and not dropped and time.time() - t0 > DROP_AT:
                    dropped = True; log("DROP: cutting the signaling socket without a goodbye")
                    cur["ws"].transport.abort(); rd.cancel()
                    await asyncio.sleep(REJOIN_AFTER)
                    cur["ws"] = await websockets.connect(URL, max_size=None, ping_interval=None)
                    rd = asyncio.ensure_future(reader(cur["ws"]))
                    await send({"type": "join", "roomId": ROOM, "clientId": cid, "name": "aiortc-test-peer", "version": 1})
                    result["rejoined"] = True; log("REJOIN sent with the same clientId")
                if t0 and time.time() - t0 > HOLD:
                    await send({"type": "call-end", "callId": call_id, "reason": "LOCAL_HANGUP"}); result["end"] = "client-hangup"; break
                if not result["accepted"] and time.time() > time.time() + 1: pass
        finally:
            rd.cancel(); tk.cancel(); await pc.close()
    log("RESULT", json.dumps(result)); open("peer-result.json", "w").write(json.dumps(result, indent=2))

asyncio.run(main())
