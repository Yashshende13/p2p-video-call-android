# Connection handling and lifecycle management

This explains how the app behaves when things go wrong or change, in the order of the assignment's Module 1 and Module 4.
Timings are in `core/Model.kt` (`Config`) and listed in [SIGNALING_PROTOCOL.md](SIGNALING_PROTOCOL.md).

## 1. Connection states

| Role | States shown to the UI (`onConnectionState` / `onCallState`) |
|---|---|
| Client connection | `idle` -> `connecting` -> `connected` -> (`reconnecting` -> `connected`) or `failed` / `disconnected` |
| Call | `idle` -> `outgoing_ringing` / `incoming_ringing` -> `connecting` -> `active` -> (`reconnecting` -> `active`) -> `ended` (with a reason) -> `idle` |
| Host | server running or stopped, plus `onPeerState` (a Client is present, away or gone) |

Every call ends through one function (`CallLeg.finish`). It cancels all timers, releases the engine, reports `ended` with a reason, then `idle`.

## 2. Failures when connecting (Module 1, items 6 to 8)

| Situation | What happens |
|---|---|
| Wrong room ID | Host answers `join-rejected WRONG_ROOM`. The promise rejects with `WRONG_ROOM`. The UI says to check the code. |
| A second Client | `ROOM_FULL` |
| Host unreachable (wrong IP, other network, server off) | `HOST_UNREACHABLE` (or `TIMEOUT` after 8 s if the socket opens but nothing answers). No retry loop: the person fixes the address. |
| Port already used on the Host | `PORT_IN_USE`. When no port was chosen, the Host tries the default 8765 and then any free port. |
| Old app version | `BAD_VERSION` |
| Garbage frames | Ignored. They never throw. |

## 3. Unexpected disconnections and reconnection (Module 1 item 9, Module 4 item 1)

**Client side.** If the socket drops by accident, the Client enters `reconnecting` and tries again with back-off (1, 2, 4, 8, then every 10 s) for up to 60 s.
Each attempt sends `join` with the **same `clientId`**, so the Host knows it is the same phone. When the phone gets a network again
(Android network callback), the next attempt starts at once instead of waiting. After 60 s the state is `failed` and an active call ends with `NETWORK_LOST`.

**Host side.** If a Client's socket drops without a close frame, the Host marks the Client *away* and keeps its place and the call for 30 s (grace period).
If the same `clientId` returns, `joined {resumed:true}` is sent and everything continues. If not, the call ends with `PEER_LEFT` and the room is free again.
A clean leave (close code 1000) frees the room at once.

**The media path.** WebRTC media is independent of the signaling socket. If only the socket dropped, the call keeps going. If the media path also broke:

1. ICE `disconnected`: the call shows "Reconnecting". After 5 s (a short blip often heals alone) the Client restarts ICE with a new offer (`restart:true`) once signaling is back.
2. ICE `failed` after a working call: restart at once, and every 8 s until it works.
3. If nothing recovers within 30 s of the first problem: the call ends with `NETWORK_LOST`, the other side is told, and everything is released.
4. ICE `failed` before the call ever connected (client isolation, different subnet): the call ends at once with `NETWORK_LOST` / `NO_ROUTE`.

**Either side ends the call.** `endCall()` sends `call-end`, then both sides release resources. If the Host stops the server, the Client gets `call-end HOST_STOPPED` and
`host-closing` and does **not** try to reconnect.

## 4. App in the background and foreground (Module 4 item 3)

| Event | What happens |
|---|---|
| Host starts the server | A foreground service (`dataSync`) starts so the server and sockets keep running with the screen off. |
| A call starts or is accepted | The service type adds `microphone` (only if the microphone permission is granted). |
| App goes to the background during a call | The camera is **paused** (capture stopped, track disabled), the other side gets `media-state backgrounded:true` and shows "camera paused". **Audio and the socket go on.** |
| App comes back | Capture restarts (unless the person had turned the camera off), `media-state` is sent. The JavaScript side re-reads the native state (`getState`) so the screen matches. |
| App destroyed (`onHostDestroy` / `invalidate`) | Everything is released (see section 7). |

Not kept alive: a Client that is connected but not in a call (see KNOWN_LIMITATIONS.md).

## 5. Permissions (Module 4 item 4)

| Permission | Needed for | If denied |
|---|---|---|
| Microphone (`RECORD_AUDIO`) | A call | **Required.** The call is not accepted or started. The screen explains why and offers "Try again". If Android will not ask again ("never ask again") it explains how to allow it in Settings and offers "Open settings". After the person allows it, "Try again" continues. |
| Camera (`CAMERA`) | Sending video | **Optional.** The call goes ahead as **audio-only**. The camera and flip buttons are disabled with an explanation. The other side's video is still shown. |
| Notifications (`POST_NOTIFICATIONS`, Android 13+) | The foreground service notification | Optional. The service still runs. |

The native side checks the permissions again before starting a call, so the check cannot be skipped from JavaScript.

## 6. Audio interruptions (Module 4 item 5)

`CallAudioManager` sets communication mode and requests audio focus for voice communication. If focus is lost (another app starts playing, a phone call rings) the
microphone is muted and `onAudioInterruption {began}` reaches the UI ("Audio interrupted"). When focus returns, the microphone goes back to what it was before and the UI is told.
Mode, speaker and focus are restored to their earlier values when the call ends. A temporary "duck" request does not count as an interruption.

## 7. Releasing resources (Module 4 items 6 and 7)

Order in `WebRtcEngine.release()` (safe to call twice, runs after every call and when the app is destroyed):

1. Views let go of the tracks (`VideoSinks.setTrack(..., null)`), so no renderer keeps a dead track.
2. Camera capturer: `stopCapture()` and `dispose()`.
3. `PeerConnection`: `close()` and `dispose()`.
4. Local video track, video source, `SurfaceTextureHelper`.
5. Local audio track and audio source.
6. `PeerConnectionFactory.dispose()` and the audio device module `release()`.

Also released when the call ends: audio focus, communication mode and speaker route (`CallAudioManager.stop`); the foreground service goes back to "hosting" or stops.
When the Host stops: NSD registration, multicast lock, WebSocket server, network callback. When the app is destroyed: everything above, plus the scheduler threads.
Each renderer is released when React Native drops its view (`onDropViewInstance`).

**Duplicate listeners.** On the JavaScript side one hub (`src/native/events.ts`) subscribes to the native emitter **once per event name**, counts handlers, and removes the native
subscription when the last handler leaves. On the native side, `addListener` and `removeListeners` keep a counter that can never go below zero, and events are not sent when no one listens.
Native objects never accumulate: the coordinators own one engine each and one `Scheduler`.

**How to see it.** Every main screen has a collapsible **Debug panel** (`getDebugStats`) with live counters: peer connections, video capturers, sources, tracks, renderers, JS listeners,
socket, server, foreground service, audio focus and mode, NSD registered/discovering, multicast lock, network callback. After a call every media counter is back to 0.
The JVM test `noResourcesAreLeftAfterManyCalls` checks that every `prepare()` is matched by a `release()` over repeated calls.
