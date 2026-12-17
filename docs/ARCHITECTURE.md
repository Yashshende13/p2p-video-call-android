# Architecture

## Overview

One React Native app (TypeScript UI) with all camera, audio, WebRTC and networking work done in **native Kotlin**, exposed through a
native module (`P2PCall`) and a native view (`P2PVideoView`). The same app can be the **Host** (runs the signaling server) or the **Client**.
No cloud, no Firebase, no external signaling or TURN/STUN server, no separate Node or Python server.

![Architecture diagram](diagrams/architecture.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
flowchart TB
  subgraph RN["React Native (TypeScript)"]
    UI["Screens: ModeSelect, Host, Client, IncomingCall, Call"]
    ST["State: reducer + P2PCallProvider"]
    HUB["Event hub (one native subscription per event)"]
    PERM["Permissions (PermissionsAndroid)"]
    UI --> ST --> HUB
    UI --> PERM
  end
  subgraph BR["Bridge (Kotlin)"]
    MOD["P2PCallModule (methods + events)"]
    VIEW["P2PVideoViewManager / P2PVideoView"]
  end
  subgraph CORE["Core logic (pure Kotlin, JVM-testable)"]
    HC["HostCoordinator"]
    CC["ClientCoordinator"]
    LEG["CallLeg: ringing, offer/answer/ICE, recovery, clean-up"]
    SCH["Scheduler: one serial thread for all state changes"]
    HC --> LEG
    CC --> LEG
  end
  subgraph PLAT["Android platform layer"]
    WS["WsHostTransport / WsClientTransport (Java-WebSocket)"]
    NSD["NsdDiscovery (NsdManager + multicast lock)"]
    RTC["WebRtcEngine (PeerConnection, Camera2 capturer, audio device)"]
    AUD["CallAudioManager (mode, focus, speaker)"]
    SVC["CallForegroundService"]
    NET["NetworkMonitor"]
    SINK["VideoSinks / SurfaceViewRenderer"]
  end
  HUB <-->|"methods + events"| MOD
  UI --- VIEW
  MOD --> HC
  MOD --> CC
  MOD --> NSD
  MOD --> AUD
  MOD --> SVC
  MOD --> NET
  HC --> WS
  CC --> WS
  LEG --> RTC
  RTC --> SINK
  VIEW --> SINK
```

</details>

## Why it is built this way

| Decision | Reason |
|---|---|
| **WebRTC from `stream-webrtc-android`** (Google libwebrtc, `org.webrtc.*`) used directly from Kotlin | The assignment wants the camera, audio and WebRTC work in native Android code. `react-native-webrtc` would hide that behind a JavaScript API. Google's own `org.webrtc:google-webrtc` is no longer maintained. |
| **WebSocket signaling with Java-WebSocket**, server and client | Small, pure Java, no native code, same library on both ends, built-in lost-connection detection. The server is an object inside the Host app. |
| **NSD discovery + manual IP/port/room entry** | NSD is the required discovery method. Some routers and hotspots block multicast, so typing the address always works. |
| **Empty ICE server list** | Required by the assignment: no STUN/TURN. Only host candidates are gathered. Works on the same subnet. Does not work across NAT (see limitations). |
| **State machine separated from Android classes** (`core/` has no Android imports except `org.json`) | The Host/Client protocol, reconnection and call recovery run in JVM unit tests with a real WebSocket on localhost and a fake WebRTC engine. No phone is needed to test the logic. |
| **One serial scheduler thread** for all state changes | Socket threads, WebRTC threads and React Native threads only post work to it, so the state machines cannot race with themselves. |
| **Client is always the offerer** | One owner for ICE restarts. The Host only answers. |
| **React Native 0.77.3, old architecture (bridge), `newArchEnabled=false`** | A classic `ReactContextBaseJavaModule` and `SimpleViewManager` are the proven path for a native module plus a native video view. Same RN version as a known-good toolchain. Moving to a TurboModule/Fabric component is possible later. |
| **No navigation library** | The app has five screens. A tiny state-based stack means fewer dependencies to explain. |
| **Camera optional, microphone required** | A denied camera still allows an audio-only call. A denied microphone cannot work. |
| **Video paused in the background, audio kept** | Android restricts background camera use, and pausing video protects privacy. A foreground service of type microphone keeps audio and the socket alive. |

## Threading

| Thread | What runs there |
|---|---|
| React Native JS thread | UI, reducer, event hub |
| `p2pcall-signal` (single thread, `SerialScheduler`) | Every state change: join, call, ICE handling, timers, reconnect |
| `p2pcall-io` | Blocking server start (binding the port) |
| Java-WebSocket threads | Socket callbacks. They only post to the scheduler. |
| WebRTC threads | Peer connection callbacks. `CallLeg` re-posts them to the scheduler. |
| Main thread | Network callback debounce, view creation |

## Native API

See [NATIVE_API.md](NATIVE_API.md). Methods: `startLocalServer`, `stopLocalServer`, `connectToHost`, `startVideoCall`, `acceptCall`,
`rejectCall`, `switchCamera`, `toggleMicrophone`, `toggleCamera`, `endCall`, plus discovery, speaker, permissions and debug methods.
Events: `onServerState`, `onHostFound`, `onConnectionState`, `onPeerState`, `onIncomingCall`, `onCallState`, `onMediaState`,
`onAudioInterruption`, `onNetworkState`, `onAddressesChanged`, `onError`.

## Source map

| Area | Files |
|---|---|
| Kotlin core | `core/Model.kt`, `Signal.kt`, `Scheduler.kt`, `Transports.kt`, `RtcEngine.kt`, `CoordinatorEvents.kt`, `CallLeg.kt`, `HostCoordinator.kt`, `ClientCoordinator.kt` |
| Kotlin platform | `net/WsHostTransport.kt`, `WsClientTransport.kt`, `NetworkUtils.kt`, `NetworkMonitor.kt`; `discovery/NsdDiscovery.kt`; `rtc/RtcRuntime.kt`, `WebRtcEngine.kt`; `audio/CallAudioManager.kt`; `service/CallForegroundService.kt` |
| Bridge | `bridge/P2PCallModule.kt`, `P2PVideoView.kt` (view + manager), `P2PCallPackage.kt` |
| TypeScript | `app/App.tsx`, `app/src/AppShell.tsx`, `src/native/*`, `src/state/*`, `src/permissions/*`, `src/screens/*`, `src/components/*` |
| Kotlin tests | `app/android/app/src/test/java/com/p2pvideocall/p2pcall/*` |
| TypeScript tests | `app/__tests__/*` |

(Kotlin paths are under `app/android/app/src/main/java/com/p2pvideocall/p2pcall/`.)
