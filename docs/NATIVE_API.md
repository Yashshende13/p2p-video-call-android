# Native API contract (Kotlin <-> TypeScript)

Single native module `P2PCall` (`NativeModules.P2PCall`) and one native view `P2PVideoView`.
All methods return a Promise. Errors reject with `{code, message}` where `code` is one of the `ErrorCode` values.

```ts
export type ErrorCode =
  | 'PERMISSION_DENIED' | 'NOT_CONNECTED' | 'WRONG_ROOM' | 'ROOM_FULL' | 'HOST_UNREACHABLE'
  | 'TIMEOUT' | 'ALREADY_RUNNING' | 'PORT_IN_USE' | 'NO_CALL' | 'BUSY' | 'BAD_STATE' | 'INTERNAL';

export interface LocalAddress { ip: string; iface: string }          // e.g. {ip:'192.168.43.1', iface:'wlan1'}
export interface ServerInfo { roomId: string; port: number; hostName: string; addresses: LocalAddress[] }

export type Role = 'none' | 'host' | 'client';
export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';
export type CallState =
  | 'idle' | 'outgoing_ringing' | 'incoming_ringing' | 'connecting' | 'active' | 'reconnecting' | 'ended';
export type CallEndReason =
  | 'LOCAL_HANGUP' | 'REMOTE_HANGUP' | 'REJECTED' | 'NETWORK_LOST' | 'PEER_LEFT' | 'HOST_STOPPED'
  | 'PERMISSION_DENIED' | 'ERROR';
export type Facing = 'front' | 'back';

export interface NativeState {
  role: Role; connection: ConnectionState; call: CallState; callId: string | null;
  roomId: string | null; server: ServerInfo | null; peerName: string | null;
  mic: boolean; camera: boolean; facing: Facing; speaker: boolean; cameraAvailable: boolean;
}

export interface Permissions { camera: boolean; microphone: boolean; notifications: boolean }

export interface DebugStats {
  peerConnections: number; videoCapturers: number; videoSources: number; audioSources: number;
  localVideoTracks: number; localAudioTracks: number; remoteVideoTracks: number;
  renderers: number; nativeEventListeners: number; socketOpen: boolean; serverRunning: boolean;
  foregroundService: boolean; audioFocusHeld: boolean; audioMode: string;
  nsdRegistered: boolean; nsdDiscovering: boolean; multicastLock: boolean; networkCallback: boolean;
}

export interface P2PCallModule {
  // Module 1: Host and Client connection
  startLocalServer(options?: { port?: number; hostName?: string }): Promise<ServerInfo>; // rejects PORT_IN_USE, ALREADY_RUNNING
  stopLocalServer(): Promise<void>;
  getLocalAddresses(): Promise<LocalAddress[]>;
  startDiscovery(): Promise<void>;                       // emits onHostFound / onHostLost
  stopDiscovery(): Promise<void>;
  connectToHost(ip: string, port: number, roomId: string, clientName?: string): Promise<void>;
     // resolves after the Host accepted the join; rejects WRONG_ROOM | ROOM_FULL | HOST_UNREACHABLE | TIMEOUT
  disconnect(): Promise<void>;                           // Client leaves the room (no reconnect)
  // Module 2: Video calling
  startVideoCall(): Promise<{ callId: string }>;         // Client only. rejects PERMISSION_DENIED (mic), NOT_CONNECTED, BUSY
  acceptCall(): Promise<void>;                           // Host only. rejects PERMISSION_DENIED (mic), NO_CALL
  rejectCall(reason?: string): Promise<void>;            // Host only
  endCall(): Promise<void>;                              // either side
  switchCamera(): Promise<{ facing: Facing }>;
  toggleMicrophone(): Promise<{ enabled: boolean }>;
  toggleCamera(): Promise<{ enabled: boolean }>;         // rejects BAD_STATE when no camera permission
  setSpeakerphone(on: boolean): Promise<boolean>;
  // Support
  hasPermissions(): Promise<Permissions>;                // native check only. JS requests with PermissionsAndroid
  getState(): Promise<NativeState>;
  getDebugStats(): Promise<DebugStats>;
  // Required by NativeEventEmitter
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}
```

## Events (`new NativeEventEmitter(NativeModules.P2PCall)`)

| Event | Payload |
|---|---|
| `onServerState` | `{ running: boolean; server: ServerInfo \| null; error?: string }` |
| `onAddressesChanged` | `{ addresses: LocalAddress[] }` (network changed while hosting) |
| `onHostFound` | `{ name: string; host: string; port: number; roomId: string }` |
| `onHostLost` | `{ name: string; roomId: string }` |
| `onConnectionState` | `{ state: ConnectionState; detail?: string; attempt?: number; maxAttempts?: number; nextRetryMs?: number }` |
| `onPeerState` | Host side: `{ connected: boolean; name: string \| null; resumed?: boolean }` |
| `onIncomingCall` | Host side: `{ callId: string; from: string }` |
| `onCallState` | `{ state: CallState; callId: string \| null; reason?: CallEndReason; detail?: string }` |
| `onMediaState` | `{ local: { mic: boolean; camera: boolean; facing: Facing }; remote: { mic: boolean; camera: boolean; backgrounded: boolean } }` |
| `onAudioInterruption` | `{ state: 'began' \| 'ended'; reason: string }` |
| `onNetworkState` | `{ online: boolean }` |
| `onError` | `{ code: ErrorCode; message: string }` |

Rules: after `connectToHost` resolves, state changes arrive only as events. `onCallState` with `state: 'ended'` always carries a `reason`
and is followed by `idle`. `reconnecting` (connection or call) always ends in `connected`/`active` or `failed`/`ended`.

## Native view `P2PVideoView` (`requireNativeComponent('P2PVideoView')`)

Props: `kind: 'local' | 'remote'` (required), `mirror?: boolean` (default: true for `local`), `objectFit?: 'cover' | 'contain'`
(default `cover`), `zOrderOverlay?: boolean` (true for the small preview drawn over the remote view), plus `style`.
The view attaches itself to the current track of its `kind` and re-attaches when the track changes. It renders black when there is no track.
