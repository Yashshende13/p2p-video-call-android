# Requirements checklist (every line of the assignment PDF)

**Legend**
- **DONE (verified)** = implemented, and I ran it (automated test, or two app instances on emulators with a shared virtual Wi-Fi, or an independent WebRTC peer).
- **DONE (not on phones)** = implemented, but only a real two-phone run can confirm it.
- **NOT DONE** = could not be done here.

"Two emulators" below means two instances of this app on two Android emulators joined by a shared virtual Wi-Fi (`-wifi-server-port` / `-wifi-client-port`), so
they have a real local network between them (10.0.2.17 and 10.0.2.18, about 1 ms apart). This is **not** the same as two physical phones.

## 2. Application workflow

| Requirement | Status | Where / evidence |
|---|---|---|
| Host: start a local communication server | DONE (verified) | `WsHostTransport`, `HostCoordinator.start`; two emulators |
| Host: generate a unique room ID | DONE (verified) | `net/RoomIds.kt` (6 characters, `SecureRandom`, no confusing characters); a new one per server start |
| Host: display connection details | DONE (verified) | Host screen: room ID, every `IP:port (interface)`, status (screenshot 02) |
| Host: wait for incoming connections | DONE (verified) | "Waiting for a client" |
| Host: receive incoming video call requests | DONE (verified) | `IncomingCallScreen` (screenshots, recording) |
| Host: accept or reject calls | DONE (verified) | Accept and Reject both run on two emulators (screenshot 20) |
| Host: exchange video/audio with the Client | DONE (verified) | Two emulators, plus 90 s call against an independent peer (4,514 audio, 1,011 video frames) |
| Client: discover the Host or enter its IP | DONE (verified) | NSD found the Host in 3 s on two emulators (screenshot 14); manual form also tested |
| Client: connect, join the room | DONE (verified) | `joined` message; wrong room refused (JVM tests) |
| Client: initiate a video call | DONE (verified) | `startVideoCall` |
| Client: receive acceptance or rejection | DONE (verified) | "The call was declined." shown (screenshot 20) |
| Client: exchange video/audio | DONE (verified) | Two emulators (screenshots 15, 16, recording) |

## 3. Functional requirements

### Module 1: Host and Client connection

| # | Requirement | Status | Where / evidence |
|---|---|---|---|
| 1 | Host and Client modes | DONE (verified) | `ModeSelectScreen`; one app, two roles |
| 2 | Host starts and stops a local server | DONE (verified) | `startLocalServer` / `stopLocalServer`; after stop: server, service, NSD all off (Debug panel) |
| 3 | Unique room ID | DONE (verified) | see above |
| 4 | Client discovers or connects by IP | DONE (verified) | NSD + manual IP/port/room form |
| 5 | Local connection between devices | DONE (verified) | WebSocket on the local network |
| 6 | Display connection status | DONE (verified) | Status chips on both screens; connection and call states |
| 7 | Handle connection failures | DONE (verified) | `WRONG_ROOM`, `ROOM_FULL`, `HOST_UNREACHABLE`, `TIMEOUT`, `PORT_IN_USE`, `BAD_VERSION`: JVM tests, plain-language messages |
| 8 | Handle unexpected disconnections | DONE (verified) | Wi-Fi switched off on one emulator mid-call: both show "Reconnecting" (recording, screenshots 17 to 19); peer killed abruptly; socket cut |
| 9 | Reconnection | DONE (verified) | Back-off 1, 2, 4, 8, 10 s for 60 s, same client id resumes the session; Wi-Fi back on: the call recovered by itself |

### Module 2: Video calling

| # | Requirement | Status | Where / evidence |
|---|---|---|---|
| 1 | Initiate a video call from Client to Host | DONE (verified) | `startVideoCall` |
| 2 | Incoming call screen on Host | DONE (verified) | `IncomingCallScreen` |
| 3 | Accept and reject | DONE (verified) | both tested |
| 4 | Two-way video streaming | DONE (verified) | two emulators; independent peer received 463 to 1,011 video frames per call |
| 5 | Two-way audio communication | DONE (verified, by frame count) | independent peer received about 50 audio frames/s for the whole call. **Nobody listened to it** (no audio on headless emulators) |
| 6 | Local and remote video previews | DONE (verified) | full-screen remote + small local preview (`P2PVideoView`) |
| 7 | Enable / disable camera | DONE (verified) | "Stop video" shows a "Camera off" placeholder, the other side is told |
| 8 | Switch front / rear camera | DONE (verified) | Flip camera: preview changed (screenshots 06, 16) |
| 9 | Mute / unmute microphone | DONE (verified) | media-state reaches the other side; button changes |
| 10 | End the call | DONE (verified) | from the Host, from the Client; the other side gets the reason |

### Module 3: Native Android integration

| Requirement | Status | Where / evidence |
|---|---|---|
| Camera, audio and video done natively | DONE (verified) | Camera2 capturer, `JavaAudioDeviceModule`, `PeerConnection` in `rtc/WebRtcEngine.kt` |
| Kotlin | DONE | 100% of native code is Kotlin (`app/android/.../p2pcall/`) |
| WebRTC | DONE (verified) | `stream-webrtc-android` (`org.webrtc`) |
| Native Modules / Native UI Components | DONE (verified) | `P2PCallModule` (native module) and `P2PVideoView` (native view) |
| Methods: `startLocalServer`, `stopLocalServer`, `connectToHost`, `startVideoCall`, `acceptCall`, `rejectCall`, `switchCamera`, `toggleMicrophone`, `toggleCamera`, `endCall` | DONE (verified) | all exist with exactly these names (`docs/NATIVE_API.md`). `connectToHost` takes `(ip, port, roomId)`: the room ID is needed to join the room, the PDF example shows only `(ip, port)` |
| Native events to React Native | DONE (verified) | `onServerState`, `onHostFound`, `onConnectionState`, `onPeerState`, `onIncomingCall`, `onCallState`, `onMediaState`, `onAudioInterruption`, `onNetworkState`, `onAddressesChanged`, `onError` |

### Module 4: Connection and lifecycle management

| # | Requirement | Status | Where / evidence |
|---|---|---|---|
| 1 | Network disconnection during calls | DONE (verified) | see Module 1 item 8, 9; `docs/LIFECYCLE.md` section 3 |
| 2 | Call termination from either device | DONE (verified) | both tested |
| 3 | App background and foreground | DONE (verified, single emulator + independent peer) | video paused, audio continued (video frames 93 -> 93 while audio 213 -> 1,113), foreground service running, video resumed on return |
| 4 | Camera and microphone permission denial | DONE (verified) | mic denied: explanation + Try again + Open settings; camera denied: audio-only call; granted again: continues |
| 5 | Audio interruptions | DONE (verified, single emulator) | simulated phone call: microphone muted automatically, restored after |
| 6 | Release camera, audio and WebRTC resources | DONE (verified) | Debug panel counters 0 after every call (both emulators); JVM test: every `prepare` has a `release` over repeated calls |
| 7 | Prevent duplicate listeners and leaks | DONE (verified) | one native subscription per event name (12 listeners, constant across calls); Jest tests for the event hub |

## 4. Technical requirements

| Area | Required | Status | Used |
|---|---|---|---|
| UI | React Native | DONE | RN 0.77.3 |
| Language | TypeScript | DONE | strict mode, 150 tests, `tsc` and ESLint clean |
| Native Android | Kotlin | DONE | |
| Video/Audio | WebRTC | DONE | |
| Local networking | TCP / WebSocket | DONE | Java-WebSocket 1.5.7 (server on the Host) |
| Device discovery | Android NSD | DONE (verified) | `NsdManager` + multicast lock |
| Camera | WebRTC Camera Capturer / Camera2 | DONE | `Camera2Enumerator` + `CameraVideoCapturer` |
| Audio | WebRTC audio APIs | DONE | `JavaAudioDeviceModule`, plus `AudioManager` for mode, focus, speaker |
| Native integration | Native Modules / Events | DONE | |
| Alternatives explained | | DONE | `docs/ARCHITECTURE.md` (why each choice) |

## 5. Architecture requirements

| Requirement | Status | Where / evidence |
|---|---|---|
| Host runs a local signaling server | DONE (verified) | WebSocket server inside the app |
| Signaling carries SDP offer, SDP answer, ICE candidates, accept/reject events, termination events | DONE (verified) | `offer`, `answer`, `ice`, `call-accepted`, `call-rejected`, `call-end` (`docs/SIGNALING_PROTOCOL.md`) |
| After signaling, media goes directly device to device | DONE (verified) | WebRTC SRTP; no media passes through the server |
| No cloud signaling, STUN or TURN | DONE (verified) | `iceServers` is an empty list; no internet is needed |
| Use local host ICE candidates and explain limitations | DONE | `docs/KNOWN_LIMITATIONS.md` items 1 to 3 (same subnet only, client isolation, NAT) |

## 6. Restrictions

| Restriction | Status |
|---|---|
| Android only | DONE (iOS folder removed) |
| No Firebase or Supabase | DONE (not used anywhere) |
| No cloud backend | DONE |
| No external Node.js or Python server | DONE. The app has none. `tools/interop-peer/` is Python **test tooling** that is not shipped or needed to run the app (stated in its README) |
| No hosted signaling service | DONE |
| No third-party video calling service | DONE (the WebRTC library is an open-source engine, not a service) |
| Devices communicate over the local network | DONE |
| One Host, one Client | DONE (a second Client gets `ROOM_FULL`) |
| Native Android integration in Kotlin | DONE |

## 7. Deliverables

| # | Deliverable | Status | Where |
|---|---|---|---|
| 1 | Complete React Native source code | DONE | `app/` |
| 2 | Native Android Kotlin implementation | DONE | `app/android/app/src/main/java/com/p2pvideocall/p2pcall/` |
| 3 | README with setup instructions | DONE | `README.md` |
| 4 | Architecture and signaling flow diagram | DONE | `docs/ARCHITECTURE.md`, `docs/SIGNALING_PROTOCOL.md`, PNG images in `docs/diagrams/` |
| 5 | List of dependencies | DONE | `docs/DEPENDENCIES.md` |
| 6 | APK for testing | DONE | `dist/p2p-call-release.apk` (42 MB, debug-signed) |
| 7 | **Screen recording of a successful two-device video call** | **NOT DONE for two physical phones.** An emulator recording of the same scenario (two app instances, shared virtual Wi-Fi, including the Wi-Fi outage) is in `dist/emulator-demo/`. It is clearly labelled and is **not** a substitute for the requested recording | `docs/TEST_PLAN.md` explains how to record the real one |
| 8 | Explanation of connection handling and lifecycle | DONE | `docs/LIFECYCLE.md` |
| 9 | Known limitations and unresolved issues | DONE | `docs/KNOWN_LIMITATIONS.md` |
| - | Git repository | Prepared (no `git init`, commit or push by me, as asked). `.gitignore` is in place | |

## 8. Testing scenarios (the PDF says: two physical Android devices)

| Scenario | Two emulators (shared Wi-Fi) | Two physical phones |
|---|---|---|
| Host starts the local server | Pass | **Not done** |
| Client discovers and connects | Pass (NSD, 3 s) | **Not done** |
| Client initiates a video call | Pass | **Not done** |
| Host accepts / rejects | Pass / Pass | **Not done** |
| Both devices receive live video and audio | Video pass (seen). Audio pass by frame count only | **Not done** |
| Camera switching | Pass | **Not done** |
| Microphone mute / unmute | Pass | **Not done** |
| Camera enable / disable | Pass | **Not done** |
| Either device can terminate | Pass (Host and Client) | **Not done** |
| Network disconnects during a call | Pass (Wi-Fi switched off on one emulator) | **Not done** |
| Network reconnects | Pass (call recovered by itself) | **Not done** |
| App to background and foreground | Pass (single emulator with independent peer) | **Not done** |
| Permissions denied and granted again | Pass | **Not done** |
| Resources released after ending the call | Pass (all counters 0) | **Not done** |

**Bottom line:** every functional and technical requirement is implemented and was exercised. The two things the PDF asks for that I cannot provide are the
**run on two physical phones** and the **screen recording of that run**. `docs/TEST_PLAN.md` is the checklist for doing it in about 15 minutes.
