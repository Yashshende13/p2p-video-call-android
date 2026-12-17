# Local peer-to-peer video calling (Android)

Two Android phones on the same Wi-Fi or hotspot make a two-way video and audio call **directly**, with **no cloud, no Firebase or Supabase, no external server and no STUN/TURN**.
One phone is the **Host** (it runs the signaling server inside the app). The other is the **Client** (it finds the Host, joins its room and places the call).

**Stack:** React Native 0.77.3 + TypeScript (UI) | Kotlin (native module, native video view, WebRTC, WebSocket signaling, NSD, audio, foreground service) | WebRTC via `stream-webrtc-android`.

> **Honest status.** Every requirement of the assignment is implemented ([docs/REQUIREMENTS_CHECKLIST.md](docs/REQUIREMENTS_CHECKLIST.md) goes through the PDF line by line).
> 27 Kotlin and 150 TypeScript tests pass. The app was run as **a real Host and Client on two Android emulators joined by a shared virtual Wi-Fi** (NSD discovery, call, camera
> and microphone controls, a real Wi-Fi outage and recovery, reject, stop server) and against an independent WebRTC peer (permissions, background, audio interruption).
> **Not done: a run on two physical phones and the screen recording of it.** Those need real devices: [docs/TEST_PLAN.md](docs/TEST_PLAN.md) is the checklist and
> [docs/TEST_REPORT.md](docs/TEST_REPORT.md) lists exactly what was and was not verified. An emulator demo video is in `dist/emulator-demo/` (labelled, not the required recording).

## Screens

| Mode select | Host running | Call (video) | Reconnecting |
|---|---|---|---|
| ![](docs/screenshots/01-mode-select.png) | ![](docs/screenshots/02-host-running.png) | ![](docs/screenshots/05-video-call-active.png) | ![](docs/screenshots/08-reconnecting-banner.png) |

(All screenshots are in `docs/screenshots/`. The green remote video is a test pattern from the test peer, the small preview is the emulator's virtual camera.)

## Requirements

- Node.js 18 or newer, npm
- JDK 17
- Android SDK with platform 35 and build-tools 35, `ANDROID_HOME` set (the NDK `27.1.12297006` is installed by Android Studio or `sdkmanager`)
- Two Android phones (Android 7.0 / API 24 or newer) on the same Wi-Fi or hotspot, with camera and microphone, for the real test

## Build and install

```bash
cd app
npm install

# 1. Release APK (JavaScript bundled inside, no Metro needed) -> app/android/app/build/outputs/apk/release/app-release.apk
cd android && ./gradlew assembleRelease && cd ..
adb install -r android/app/build/outputs/apk/release/app-release.apk      # for each phone: adb -s <serial> install -r ...

# 2. Debug build (needs Metro for the JavaScript)
npm run start            # terminal 1
npm run android          # terminal 2 (uses the connected device)
```

A ready-made release APK is in `dist/p2p-call-release.apk` (arm64-v8a and armeabi-v7a, signed with the debug key, **for testing only**).
For an x86_64 emulator build with `./gradlew assembleDebug -PappAbis=x86_64`.

## How to use

1. **Phone A (Host):** open the app, **Be the host**, **Start server**. Note the **room ID** and the address (for example `192.168.43.1:8765`).
2. **Phone B (Client):** **Join as client**. Either **Search for hosts** and tap the Host, or fill in **IP, port and room ID** under *Connect manually*.
3. Phone B taps **Call**. Phone A sees the incoming call and taps **Accept** (or **Reject**). Allow camera and microphone when asked (the camera is optional).
4. In the call: **Mute**, **Stop video**, **Flip camera**, **Speaker**, **End call**. Either phone can end the call.
5. Each screen has a collapsible **Debug** panel with live counters of native resources (peer connections, capturers, tracks, listeners, service, audio focus...) to see that everything is released.

## Tests

```bash
cd app
npx tsc --noEmit && npx eslint . --ext .ts,.tsx && npx jest         # TypeScript: 150 tests
cd android && ./gradlew testDebugUnitTest                           # Kotlin: 27 tests (real WebSocket on localhost + fake WebRTC engine)
```

## Documents

| Document | Content |
|---|---|
| [docs/REQUIREMENTS_CHECKLIST.md](docs/REQUIREMENTS_CHECKLIST.md) | **Every line of the PDF, with its status and evidence** |
| [docs/PLAN.md](docs/PLAN.md) | Requirements analysis and implementation plan (written first) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture diagram (also as [PNG](docs/diagrams/architecture.png)), decisions and why, threading, source map |
| [docs/SIGNALING_PROTOCOL.md](docs/SIGNALING_PROTOCOL.md) | Message list, sequence diagrams (join, call, reconnect; PNG in `docs/diagrams/`), timings |
| [docs/LIFECYCLE.md](docs/LIFECYCLE.md) | Connection handling, reconnection, background/foreground, permissions, audio interruptions, resource release |
| [docs/NATIVE_API.md](docs/NATIVE_API.md) | The native module and view contract (Kotlin to TypeScript) |
| [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) | Every dependency with version and licence |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | The two-phone test checklist and how to record the screen |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | What was verified, how, and what was not |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | Known limitations and unresolved issues |
| [tools/interop-peer/](tools/interop-peer/README.md) | Test tooling: an independent `aiortc` peer used to test the app on an emulator |

## Folder structure

```
app/                      React Native project (TypeScript) + Android (Kotlin)
  App.tsx, src/           UI: screens, state, permissions, native wrappers
  android/app/src/main/java/com/p2pvideocall/p2pcall/
    core/                 Signaling messages, state machines (Host, Client, call), scheduler (no Android classes)
    net/                  WebSocket server/client, network monitor, address lookup
    discovery/            NSD (mDNS) register and discover
    rtc/                  WebRTC engine, shared EGL, video sinks
    audio/ service/       Audio mode and focus, foreground service
    bridge/               React Native native module and native video view
  android/app/src/test/   Kotlin JVM tests
  __tests__/              Jest tests
docs/                     Documents and screenshots
tools/interop-peer/       Test tooling (not part of the app)
dist/                     APKs and the emulator demo video
```

## Key decisions (details in docs/ARCHITECTURE.md)

- WebRTC is used **directly from Kotlin**, not through a React Native WebRTC wrapper, as the assignment asks for native integration.
- The signaling server is a **WebSocket server inside the Host app** (Java-WebSocket). Discovery uses **Android NSD**, with manual entry as the fallback.
- **No ICE servers**: only local host candidates, so it works on one subnet and not across NAT (see limitations).
- Logic is separated from Android classes so the protocol, reconnection and call recovery run in plain JVM tests.
- React Native's **old architecture** (bridge) is used for the native module and view. Explained in the architecture document.
