# Signaling protocol

The Host phone runs a WebSocket server (Java-WebSocket, inside the app). The Client connects to `ws://<host-ip>:<port>`.
Every message is one JSON text frame with a `"type"` field. After signaling, audio and video go **directly** between the phones
over WebRTC (SRTP). No STUN or TURN server is used: only local "host" ICE candidates are exchanged.

Code: `app/android/app/src/main/java/com/p2pvideocall/p2pcall/core/Signal.kt` (messages and codec),
`net/WsHostTransport.kt`, `net/WsClientTransport.kt` (sockets). A frame that is not valid JSON or has an unknown type is ignored, never fatal.

## Messages

| Type | Direction | Fields | Meaning |
|---|---|---|---|
| `join` | Client → Host | `roomId`, `clientId`, `name`, `version` | First message after connecting. `clientId` is random and stays the same for reconnects. |
| `joined` | Host → Client | `roomId`, `hostName`, `clientId`, `resumed`, `activeCallId` | Join accepted. `resumed` is true when the Host recognised the same `clientId`. `activeCallId` tells the Client whether the Host still has the call. |
| `join-rejected` | Host → Client | `reason` = `WRONG_ROOM` / `ROOM_FULL` / `BAD_VERSION` | Join refused. The Host closes the socket. |
| `call-request` | Client → Host | `callId`, `from` | The Client wants to call. The Host shows the incoming call screen. |
| `call-accepted` | Host → Client | `callId` | The Host accepted. The Client now creates the offer. |
| `call-rejected` | Host → Client | `callId`, `reason` | Declined, busy or not answered. |
| `offer` | Client → Host | `callId`, `sdp`, `restart` | WebRTC SDP offer. `restart=true` is an ICE restart. |
| `answer` | Host → Client | `callId`, `sdp` | WebRTC SDP answer. |
| `ice` | both | `callId`, `sdpMid`, `sdpMLineIndex`, `candidate` | One ICE candidate (trickle). Only local host candidates exist. |
| `media-state` | both | `callId`, `mic`, `camera`, `backgrounded` | Mute, camera on/off, app in background. Lets the other side show "Camera off". |
| `call-end` | both | `callId`, `reason` | Hang-up or failure (`LOCAL_HANGUP`, `NETWORK_LOST`, `HOST_STOPPED`, `NO_ANSWER`, `ERROR`). |
| `host-closing` | Host → Client | (none) | The Host is stopping the server on purpose. The Client must not reconnect. |

Rules: one Client per room (a second one gets `ROOM_FULL`); one call at a time; the Client is always the offerer and the only side
that restarts ICE; messages for another `callId` are ignored.

## Sequence: join

![signaling-join](diagrams/signaling-join.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
sequenceDiagram
    participant C as Client phone
    participant H as Host phone (WebSocket server)
    H->>H: startLocalServer(): bind port, make room ID, register NSD "_p2pcall._tcp"
    C->>C: discover (NSD) or type IP, port, room ID
    C->>H: WebSocket connect
    C->>H: join {roomId, clientId, name, version}
    alt room and version are right, room is free
        H-->>C: joined {resumed:false, activeCallId:null}
    else wrong room / second client / old app
        H-->>C: join-rejected {WRONG_ROOM | ROOM_FULL | BAD_VERSION}
        H--xC: close
    end
```

</details>

## Sequence: a call

![signaling-call](diagrams/signaling-call.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Host
    C->>H: call-request {callId}
    Note over H: incoming call screen (rings up to 45 s)
    alt Host accepts
        H-->>C: call-accepted
        Note over C: create PeerConnection, camera + mic tracks
        Note over H: create PeerConnection, camera + mic tracks
        C->>H: offer {sdp}
        H-->>C: answer {sdp}
        C-->>H: ice {candidate} (trickle)
        H-->>C: ice {candidate} (trickle)
        Note over C,H: ICE connects with local candidates only. Audio and video now flow directly phone to phone (WebRTC)
        C->>H: media-state {mic, camera, backgrounded}
        H->>C: media-state {mic, camera, backgrounded}
        C->>H: call-end {LOCAL_HANGUP}
        Note over C,H: both release camera, microphone, tracks, PeerConnection
    else Host rejects
        H-->>C: call-rejected {REJECTED}
    else nobody answers
        Note over C: ring timeout: call-end {NO_ANSWER}
    end
```

</details>

## Sequence: connection lost and recovered

![signaling-reconnect](diagrams/signaling-reconnect.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Host
    Note over C,H: a call is running
    C--xH: socket drops (Wi-Fi lost, no close frame, code 1006)
    Note over H: peer state: away. Grace timer 30 s. The call is kept
    Note over C: state: reconnecting. Back-off 1, 2, 4, 8, 10 s ... for up to 60 s
    C->>H: WebSocket connect + join {same clientId}
    H-->>C: joined {resumed:true, activeCallId}
    alt media path is also broken
        Note over C: ICE disconnected/failed: wait 5 s, then restart
        C->>H: offer {restart:true}
        H-->>C: answer
        Note over C,H: ICE reconnects. The call goes on
    else media path never broke
        Note over C,H: nothing more to do. The call goes on
    end
    Note over H: no rejoin within 30 s: call ends with PEER_LEFT. Client budget over: call ends with NETWORK_LOST
```

</details>

## Close codes and failure detection

| Code | Used for |
|---|---|
| 1000 | Clean leave (Client `disconnect()`, refused join). The Host forgets the Client at once. |
| 1001 | Host closes on purpose (`stopLocalServer`, replaced socket). |
| 1006 | Connection lost (no close frame). Starts the grace period on the Host and the reconnect loop on the Client. |

Dead peers are found by WebSocket ping/pong (`connectionLostTimeout` = 10 s on both sides), so a phone that silently left the Wi-Fi is noticed in 10 to 20 s.

## Timings (`core/Model.kt`, `Config`)

| Setting | Value | What it controls |
|---|---|---|
| `joinTimeoutMs` | 8 s | Client waits this long for `joined`; Host closes a socket that never sends `join` |
| `ringTimeoutMs` | 45 s | An unanswered call stops ringing on both sides |
| `graceMs` | 30 s | Host keeps a Client that dropped without saying goodbye |
| `iceDisconnectWaitMs` | 5 s | Wait before restarting ICE (a short blip often heals) |
| `iceRestartIntervalMs` | 8 s | Pause between ICE restart attempts |
| `callRecoveryMs` | 30 s | A call that has not recovered after this long ends with `NETWORK_LOST`. Also the limit for the first ICE connection |
| `reconnectBackoffMs` | 1, 2, 4, 8, 10 s | Client reconnect steps (the last one repeats) |
| `reconnectBudgetMs` | 60 s | Total time the Client keeps trying |
