# Dependencies

The app has **no JavaScript runtime dependency except React and React Native**. Everything else (signaling, WebRTC, discovery, audio,
camera) is Kotlin code in this repository plus two Android libraries.

## Runtime

| Dependency | Version | Licence | Used for |
|---|---|---|---|
| `react` | 18.3.1 | MIT | UI |
| `react-native` | 0.77.3 | MIT | UI runtime, native module and view bridge (old architecture) |
| `org.java-websocket:Java-WebSocket` | 1.5.7 | MIT | The signaling WebSocket **server** (Host) and **client** (Client), inside the app |
| `io.getstream:stream-webrtc-android` | 1.3.10 | Apache-2.0 | WebRTC for Android (an open-source build of Google libwebrtc; `org.webrtc.*` classes): peer connection, Camera2 capturer, audio device, renderers |
| `androidx.core:core-ktx` | 1.13.1 | Apache-2.0 | `ServiceCompat`, `ContextCompat`, `NotificationCompat` |

Android platform APIs used (no extra library): `NsdManager` (device discovery), `ConnectivityManager` (network monitoring),
`AudioManager` (communication mode, focus, speaker), `Camera2` through the WebRTC capturer, foreground services, `WifiManager.MulticastLock`.

Not used, on purpose: Firebase, Supabase, any cloud or hosted signaling, STUN, TURN, any third-party calling service, any external
Node.js or Python server, `react-native-webrtc`, a navigation library.

## Build and test tooling

| Tool | Version | Used for |
|---|---|---|
| Node.js | 18 or newer (built with 24) | Metro, Jest, TypeScript, ESLint |
| JDK | 17 | Gradle and Kotlin |
| Android SDK | compileSdk 35, build-tools 35, targetSdk 34, minSdk 24 | Building the APK |
| NDK | 27.1.12297006 (selected by the React Native template) | Android build |
| Gradle | 8.10.2 (wrapper) | Build |
| Kotlin | 2.0.21 | Native code |
| TypeScript | 5.0.4 | Strict typing of the UI |
| Jest + react-test-renderer | 29.x / 18.3.1 | TypeScript tests |
| ESLint, Prettier | 8.x / 2.8.8 | Lint and format (`@react-native` config) |
| JUnit 4.13.2, `org.json:json` 20240303 (test only) | | Kotlin tests (the Android `org.json` is a stub in JVM tests) |

## Test tooling that is not part of the app

`tools/interop-peer/` uses `aiortc` (BSD) and `websockets` (BSD) in Python, only on a developer machine, as an independent WebRTC peer
to test the Host against a different WebRTC implementation. It is not shipped and not needed to build or run the app.
