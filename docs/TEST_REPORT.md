# Test report: what was verified, how, and what was not

Date of testing: 17 December 2026. Environment: macOS, JDK 17, Node 24, Android emulator (Pixel 6 profile, Android 14, arm64) started for this test only.

**Not done: a call between two physical phones, and the screen recording.** Everything below is what I could verify instead. Where a result is from an
emulator or a test peer, it says so. See [TEST_PLAN.md](TEST_PLAN.md) for the two-phone checklist.

## 1. Automated tests

| Suite | Count | Result | What it covers |
|---|---|---|---|
| Kotlin JVM tests (`./gradlew testDebugUnitTest`) | 27 (25 integration + 2 codec) | all pass | The whole Host/Client protocol on a **real WebSocket server and client on localhost** with a fake WebRTC engine: join, wrong room, second client (`ROOM_FULL`), unreachable host, port in use, call accept / reject / hang-up from either side, ring timeout, cancel while ringing, audio-only accept, mic and camera state relay, background pause, engine failure, socket drop and automatic reconnect with session resume, ICE restart after reconnect, short ICE blip, call ends when the network never returns, ICE failure before connecting, Host stop (no reconnect), clean leave frees the room, stale client does not block the room, **no resources left after repeated calls**, regression: ICE candidates flow in a new session after an earlier one died |
| TypeScript / Jest (`npx jest`) | 150 tests in 11 suites | all pass | Reducer and reconnect flows, one-subscription event hub (no duplicate listeners), error messages, permission logic (camera optional, microphone required), validation, every screen in its main states, app shell and back button |
| `npx tsc --noEmit` | strict mode | no errors | |
| `npx eslint . --ext .ts,.tsx` | `@react-native` config | 0 errors, 0 warnings | |

The Kotlin suite found **one real bug** that I fixed (see section 3), and one timing flake in a test (fixed). The integration suite was run repeatedly
(more than 15 full runs) to look for flakiness; see the note at the end of this report.

## 2. Emulator tests with an independent WebRTC peer

An emulator cannot call another emulator (each is behind its own virtual network), and I had no phones. So the app was tested against
**`aiortc`, an independent Python WebRTC implementation**, running on the Mac and following the signaling protocol (`tools/interop-peer/`).
This checks the Kotlin engine's SDP, ICE (local candidates only, no STUN or TURN), DTLS-SRTP audio and video against a different implementation.
Media measured = frames actually received by the peer.

| Test | Result |
|---|---|
| App launches in the **release** build, mode screen renders | Pass |
| Host: start server, room ID, addresses shown | Pass (room ID 6 characters, `10.0.2.16:8765 (wlan0)`) |
| Peer joins the room through `adb forward`, calls; Host shows **Incoming call** | Pass |
| **Permission denied**: camera and microphone denied | Pass. Explanation shown, call not accepted. Notification permission is optional and the app carries on |
| **Permission granted again** in Settings, then call accepted | Pass |
| **Camera denied, microphone allowed**: audio-only call | Pass. 1,006 audio frames in 20 s (the expected ~50/s). Peer was told "camera off". Host UI disables the camera buttons |
| **Full video call** (Host on emulator, peer on Mac) | Pass. ICE completed with local candidates only. Peer received 463 video + 1,596 audio frames. Remote video full-screen and the local preview were visible (screenshots 05 to 07) |
| 90-second call | Pass. 1,011 video frames, 4,514 audio frames. Steady ~50 audio frames/s the whole time |
| Mute / unmute, Stop video / Start video | Pass. Each change reached the peer as a `media-state` message and the UI showed "Camera off" |
| Flip camera | Pass. Preview switched between the emulator's front and back virtual cameras |
| End call from the Host / from the peer | Pass. The other side got the end message and showed the reason |
| **Counters after a call** (Debug panel) | Pass. Peer connections, capturers, sources, tracks all 0 |
| JS event listeners | 12 (one per event name). Did not grow across calls and screens |
| **App to background during a call** | Pass. Foreground service active (types microphone + dataSync). While in the background the peer's video frame count stopped (93 -> 93) while **audio kept arriving** (213 -> 1,113); video resumed on return (113 -> 180) |
| **Peer disappears abruptly** (process killed, no goodbye) | Pass. The Host shows **Reconnecting** (screenshot 08), keeps the session for the 30 s grace period, then ends the call: "The other phone left the room" (screenshot 09). Server and room stay available |
| **Signaling socket cut, then rejoin with the same client id** during a call | Pass after the fix. `joined resumed:true`, same call id returned, **media kept flowing through the drop and after the rejoin** (509 video / 2,264 audio frames) |
| **Audio interruption** (simulated phone call on the emulator) | Pass. The microphone was muted automatically (button shows Unmute), the peer was told, and it was restored when the call ended (screenshot 13) |
| **Client mode** against the test Host (`host_peer.py`) | Pass. Manual connect form (IP, port, room ID), Connected, Call, call accepted, ICE completed, remote video full-screen (screenshots 10 and 11) |
| End call from the Client | Pass. Back to "Connected", counters 0 |
| Host dies during a Client call | Pass. Client shows **Reconnecting**, retries with back-off, gives up after the 60 s budget, returns to the connect screen (message improved afterwards: plain sentence instead of a code) |
| Stop server | Pass. Server running no, foreground service no, NSD registered no, peer connections 0 |

## 2b. Two app instances on two emulators with a shared virtual Wi-Fi

Later I found that the Android emulator can join two emulators on one virtual Wi-Fi (`-wifi-server-port` / `-wifi-client-port`). They got `10.0.2.17` and `10.0.2.18` on the same subnet
(ping about 1 ms). This allowed a real **Host app instance and Client app instance** to talk to each other over a real local network, with real NSD. It is still not two physical phones.

| Test | Result |
|---|---|
| **NSD discovery** (no address typed): Client taps *Search for hosts* | Pass. The Host appeared in about 3 s with its room ID and `10.0.2.17:8765` (screenshot 14) |
| Connect, Call, Host Accept | Pass. Both screens show the other's camera full-screen and their own preview (screenshots 15, 16) |
| Flip camera (Client), Stop video (Host) | Pass |
| **Network loss: Wi-Fi switched off on the Client during the call** | Pass. **Both phones showed "Reconnecting"** with the last frame (screenshots 17, 18) |
| **Network back: Wi-Fi switched on again** | Pass. The call recovered by itself, the banner disappeared and video continued (screenshot 19) |
| Host ends the call | Pass. Both back to their idle screens. Counters on both: peer connections 0, capturers 0, sources 0, tracks 0, foreground service no, audio focus no |
| **Host rejects** a call | Pass. Client shows "The call was declined." and stays connected (screenshot 20). Host stays "Client connected" |
| **Host stops the server** while the Client is connected | Pass. Client shows "Disconnected" and does **not** keep reconnecting (checked again 12 s later) |
| Screen recording of both emulators | `dist/emulator-demo/P2P-Video-Call-DEMO-on-emulators.mp4` (emulator demo, not the two-phone recording) |

## 3. Bug found by testing, and fixed

**Symptom.** In a session after an earlier session had died, the Host sent **no ICE candidates** to the new Client (peer received 0), and the media stalled
6 seconds into the call. **Cause.** After a Client vanished, the Host marked signaling "down" and a brand-new client's join never marked it "up" again, so candidates
were silently dropped. The Client had the same flaw after a failed reconnect followed by a manual reconnect. **Fix.** Every successful join now marks signaling "up"
(`CallLeg.markSignalingUp`). **Proof.** A new JVM regression test (`iceCandidatesFlowOnANewSessionAfterAnEarlierOneDied`), which failed before the fix, and the emulator
run above (the Host now sends its candidates and media survives a socket cut).

Other things changed after testing: a failure to even create the socket now counts as a refused connection (before it could stop the retry loop silently); the connect
promise is rejected after the failed state is emitted; the app shows "The call was not answered" for a missed call and plain sentences for connection failures; the Client form
remembers what was typed.

## 4. Not verified (be aware)

| Not verified | Why | How to check |
|---|---|---|
| A call between **two physical phones**: real cameras, microphones, speakers, a real Wi-Fi router or hotspot | No phones available | TEST_PLAN.md |
| **Screen recording** of that call | Needs the two phones. An emulator recording exists, clearly labelled | TEST_PLAN.md ("Recording") |
| **Sound**: audio was verified by frames received (about 50 per second), nobody heard it | The emulators were headless, without audio | Listen with headphones on the phones |
| NSD on **real routers and hotspots** (some block multicast) | Only the emulators' virtual Wi-Fi was available | TEST_PLAN.md rows 1 and 2. The manual IP form is the fallback |
| Foreground notification **text** | Notification permission was denied on the test image; the service itself ran (`isForeground=true`) | Allow notifications and look at the shade |
| Background/foreground and audio interruption were tested on one emulator against the independent peer, not on the two-emulator pair | Time | |
| TalkBack, large fonts, tablets, older Android versions (below 14), the armeabi-v7a build | Only an Android 14 arm64 emulator was used | |
| Battery, calls longer than a few minutes | The longest call was 90 s | |
| iOS | Out of scope (Android only) | |

## 5. Flakiness check of the Kotlin suite

The 25 integration tests use real sockets and timers. Two timing flakes showed up early (a test that read an event before it was emitted, and one that did not wait
for an event); both were fixed in the code or the test. After the fixes the whole Kotlin suite (27 tests) was run **25 times in a row with a forced re-run, with 0 failures**,
and Jest and the TypeScript checks were run again on the final code. Timing-based tests can still fail on a very slow or overloaded machine (the grace period in the tests is
0.7 s); that would be a timing assumption in a test, not an app defect.
