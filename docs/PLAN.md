# Plan: Local Peer-to-Peer Video Calling (Android only)

Written before the implementation. It turns the assignment PDF into decisions, a build order and a test strategy.

## 1. What the assignment asks (checked line by line)

| PDF section | Requirement | Where it is handled |
|---|---|---|
| 1, 2 | Two Android phones, same Wi-Fi or hotspot, one Host (server), one Client. Two-way video and audio. No cloud. | Whole app. Host runs the signaling server on the phone itself. |
| 3, Module 1 | Host/Client modes, start and stop a local server, unique room ID, connect by discovery or IP, connection status, failures, unexpected disconnects, reconnection | `signaling/`, `discovery/`, `CallCoordinator`, `ModeSelect/Host/Client` screens |
| 3, Module 2 | Client starts call, Host sees incoming call screen, accept/reject, two-way video and audio, local and remote preview, camera on/off, front/rear switch, mute, end call | `rtc/CallEngine`, `P2PVideoView`, `CallScreen`, `IncomingCallScreen` |
| 3, Module 3 | Real camera/audio/video work done in native Android (Kotlin) and exposed to React Native with methods and events (startLocalServer, connectToHost, startVideoCall, acceptCall, rejectCall, switchCamera, toggleMicrophone, toggleCamera, endCall) | `bridge/P2PCallModule` (native module), `bridge/P2PVideoViewManager` (native UI component) |
| 3, Module 4 | Network loss during a call, end from either side, background/foreground, permission denial, audio interruptions, release camera/audio/WebRTC, no duplicate listeners or leaks | `CallCoordinator`, `CallAudioManager`, `CallForegroundService`, `docs/LIFECYCLE.md`, debug resource counters |
| 4 | React Native + TypeScript UI, Kotlin, WebRTC, TCP/WebSocket, Android NSD, Camera2 capturer, WebRTC audio, native modules/events | See decisions below |
| 5 | Host runs a local signaling server. Offer, answer, ICE, accept/reject, end events over it. Then media flows directly (WebRTC). No STUN/TURN. Host ICE candidates only. Explain limits. | `docs/SIGNALING_PROTOCOL.md`, `docs/KNOWN_LIMITATIONS.md` |
| 6 | Android only. No Firebase/Supabase, no cloud, no external Node or Python server, no hosted signaling, no third-party calling service. | Kotlin WebSocket server inside the app. No such dependency is used. |
| 7 | Deliverables: source, Kotlin, README, diagram, dependency list, APK, screen recording, lifecycle explanation, known limitations, Git repository | See section 6 |
| 8 | Scenarios on two physical phones | `docs/TEST_PLAN.md` (checklist) |

## 2. Key decisions and why

1. **WebRTC library: `io.getstream:stream-webrtc-android`** (an open-source, Apache-2.0 build of Google's libwebrtc, on Maven Central, same `org.webrtc` classes). Google's own `org.webrtc:google-webrtc` is no longer maintained. I do not use `react-native-webrtc`, because the assignment wants the WebRTC and camera work done natively in Kotlin and exposed through my own native module.
2. **Signaling transport: WebSocket**, using `org.java-websocket:Java-WebSocket` for both server (Host) and client (Client). It is small, pure Java, runs inside the app, and has built-in connection-lost detection. The server runs on the Host phone. No external server of any kind.
3. **Discovery: Android `NsdManager`** (service type `_p2pcall._tcp`) plus manual entry of IP, port and room ID as the fallback (some routers and hotspots block multicast).
4. **Local ICE only.** `iceServers` is empty, so only host candidates are gathered. This works on the same subnet and fails across NAT, which is what the assignment expects (documented in limitations).
5. **Native layer is split so the logic can be tested without phones.** `CallCoordinator` (state machine: connection, call, reconnection, grace period) depends only on small interfaces (`SignalingTransport`, `RtcEngine`). The real WebRTC/Camera2 engine and the fakes both implement `RtcEngine`. JVM unit tests run the coordinator with a real loopback WebSocket server and client, and with fake engines.
6. **Old architecture (bridge) of React Native 0.77.3** (`newArchEnabled=false`). A classic `ReactContextBaseJavaModule` and `SimpleViewManager` are the proven path for a native module plus a native video view. Same React Native version as the company app, so the toolchain is known to build here. Trade-off is written in the README.
7. **Navigation without extra libraries** (a tiny state-based stack). Fewer dependencies to explain.
8. **Mic is required, camera is optional.** If the camera permission is denied the call continues audio-only, and the camera button explains why it is off. If the mic is denied the call cannot start and the screen explains how to fix it (re-request, or open Settings when "never ask again").
9. **Client is the offerer, Host is the answerer.** One rule for everyone, so ICE restarts always have a single owner (the Client).
10. **One call at a time, one Client per Host** (1:1, as in the PDF). A second Client gets `ROOM_FULL`.

## 3. Reconnection and lifecycle rules (summary; details in docs/LIFECYCLE.md)

- Client socket drops: state `reconnecting`, exponential back-off (1, 2, 4, 8, 10 s...) for up to 60 s, then `failed`. Rejoin sends the same `clientId` so the Host resumes the session.
- Host keeps a dropped Client's session for a 30 s grace period. During a call, WebRTC media may survive on its own. If ICE does not recover, the Client restarts ICE with a new offer once signaling is back. Otherwise the call ends with `NETWORK_LOST`.
- App to background during a call: a foreground service (microphone) keeps audio and the socket alive, video capture is paused (privacy and Android camera rules) and the other side is told. On return video resumes.
- Audio focus loss (phone call, other app): microphone is muted, UI shows "Audio interrupted". On focus gain it returns to the previous state.
- Everything is released when the call ends: capturer, sources, tracks, peer connection, renderers, audio mode and focus, foreground service, network callback, multicast lock. A debug panel shows live counters to prove it.
- One event subscription per event name on the JS side, one listener on the native side, with counters shown in the debug panel.

## 4. Build order

1. Scaffold React Native 0.77.3 + TypeScript in `app/` (done). Turn off the new architecture, add dependencies and permissions.
2. Kotlin core: protocol, signaling server and client, coordinator, with JVM tests.
3. Kotlin Android layer: NSD, audio manager, foreground service, WebRTC engine, native module, native video view.
4. TypeScript: typed native wrapper, call hook, screens, permission handling, Jest tests.
5. Build a debug APK and a release APK. Run lint, TypeScript check, Jest, JVM tests.
6. Smoke test on an Android emulator (install, UI, host server starts, NSD registers, signaling test client over adb forward, permission flows).
7. Write README, architecture and signaling diagrams, dependency list, test plan, known limitations.

## 5. What I can and cannot verify here

- **Can:** compile, unit tests (JVM and Jest), TypeScript, lint, build the APK, run on an emulator, test the signaling server with a real WebSocket client.
- **Cannot:** a real two-phone call with live camera and microphone, and the screen recording. The assignment requires these on two physical phones. `docs/TEST_PLAN.md` is the exact checklist, and the final report says clearly which items were not run.

## 6. Deliverables map

| Deliverable | Location |
|---|---|
| Source (React Native, TypeScript) | `app/src`, `app/App.tsx` |
| Native Kotlin | `app/android/app/src/main/java/com/p2pvideocall/p2pcall/` |
| README with setup | `README.md` |
| Architecture and signaling diagram | `docs/ARCHITECTURE.md` (Mermaid diagrams) |
| Dependencies | `docs/DEPENDENCIES.md` |
| APK | `dist/` |
| Screen recording | Not produced by me (needs two physical phones); steps in `docs/TEST_PLAN.md` |
| Connection handling and lifecycle | `docs/LIFECYCLE.md` |
| Known limitations | `docs/KNOWN_LIMITATIONS.md` |
