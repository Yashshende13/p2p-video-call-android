import type {
  AudioInterruptionEvent,
  CallEndReason,
  CallState,
  CallStateEvent,
  ConnectionState,
  ConnectionStateEvent,
  DebugStats,
  HostFoundEvent,
  IncomingCallEvent,
  LocalAddress,
  LocalMedia,
  MediaStateEvent,
  NativeState,
  PeerStateEvent,
  RemoteMedia,
  Role,
  ServerInfo,
  ServerStateEvent,
} from '../native/types';
import type {AppError} from './errors';

export interface ConnectionInfo {
  state: ConnectionState;
  detail: string | null;
  attempt: number | null;
  maxAttempts: number | null;
  /** Epoch ms of the next retry (computed from nextRetryMs when received). */
  nextRetryAt: number | null;
}

export interface CallInfo {
  state: CallState;
  callId: string | null;
  endReason: CallEndReason | null;
  endDetail: string | null;
  /** Epoch ms when the call first became active (drives the call timer). */
  activeSince: number | null;
}

export type DiscoveredHost = HostFoundEvent;

export interface PeerInfo {
  name: string | null;
  resumed: boolean;
}

export interface CallStoreState {
  role: Role;
  roomId: string | null;
  server: ServerInfo | null;
  serverRunning: boolean;
  serverError: string | null;
  connection: ConnectionInfo;
  discovering: boolean;
  hosts: DiscoveredHost[];
  /** Host side: the connected client, or null while waiting. */
  peer: PeerInfo | null;
  /** Name of the other side, for display during a call. */
  peerName: string | null;
  incoming: IncomingCallEvent | null;
  call: CallInfo;
  media: {local: LocalMedia; remote: RemoteMedia};
  speaker: boolean;
  cameraAvailable: boolean;
  audioInterrupted: boolean;
  online: boolean;
  lastError: AppError | null;
  debugStats: DebugStats | null;
  /** True after the first successful getState(). */
  synced: boolean;
}

export const DEFAULT_LOCAL_MEDIA: LocalMedia = {
  mic: true,
  camera: true,
  facing: 'front',
};
export const DEFAULT_REMOTE_MEDIA: RemoteMedia = {
  mic: true,
  camera: true,
  backgrounded: false,
};

const IDLE_CONNECTION: ConnectionInfo = {
  state: 'idle',
  detail: null,
  attempt: null,
  maxAttempts: null,
  nextRetryAt: null,
};

export const initialState: CallStoreState = {
  role: 'none',
  roomId: null,
  server: null,
  serverRunning: false,
  serverError: null,
  connection: IDLE_CONNECTION,
  discovering: false,
  hosts: [],
  peer: null,
  peerName: null,
  incoming: null,
  call: {
    state: 'idle',
    callId: null,
    endReason: null,
    endDetail: null,
    activeSince: null,
  },
  media: {local: DEFAULT_LOCAL_MEDIA, remote: DEFAULT_REMOTE_MEDIA},
  speaker: false,
  cameraAvailable: true,
  audioInterrupted: false,
  online: true,
  lastError: null,
  debugStats: null,
  synced: false,
};

export type CallAction =
  | {type: 'native/synced'; snapshot: NativeState; at: number}
  | {type: 'server/state'; payload: ServerStateEvent}
  | {type: 'server/addresses'; addresses: LocalAddress[]}
  | {type: 'discovery/set'; active: boolean}
  | {type: 'host/found'; host: HostFoundEvent}
  | {type: 'host/lost'; roomId: string}
  | {type: 'connection/state'; payload: ConnectionStateEvent; at: number}
  | {type: 'peer/state'; payload: PeerStateEvent}
  | {type: 'call/incoming'; payload: IncomingCallEvent}
  | {type: 'call/state'; payload: CallStateEvent; at: number}
  | {type: 'media/state'; payload: MediaStateEvent}
  | {type: 'media/local'; patch: Partial<LocalMedia>}
  | {type: 'speaker/set'; on: boolean}
  | {type: 'audio/interruption'; payload: AudioInterruptionEvent}
  | {type: 'network/state'; online: boolean}
  | {type: 'error/set'; error: AppError}
  | {type: 'error/clear'}
  | {type: 'debug/stats'; stats: DebugStats}
  | {type: 'call/endDismissed'};

function connectionFrom(
  payload: ConnectionStateEvent,
  at: number,
): ConnectionInfo {
  const reconnecting = payload.state === 'reconnecting';
  return {
    state: payload.state,
    detail: payload.detail ?? null,
    attempt: reconnecting ? payload.attempt ?? null : null,
    maxAttempts: reconnecting ? payload.maxAttempts ?? null : null,
    nextRetryAt:
      reconnecting && payload.nextRetryMs !== undefined
        ? at + payload.nextRetryMs
        : null,
  };
}

function upsertHost(
  hosts: DiscoveredHost[],
  host: DiscoveredHost,
): DiscoveredHost[] {
  const index = hosts.findIndex(h => h.roomId === host.roomId);
  if (index === -1) {
    return [...hosts, host];
  }
  const next = hosts.slice();
  next[index] = host;
  return next;
}

function reduceCall(
  state: CallStoreState,
  payload: CallStateEvent,
  at: number,
): CallStoreState {
  const {state: callState, callId, reason, detail} = payload;
  const base = {
    ...state,
    call: {...state.call, state: callState, callId},
  };
  switch (callState) {
    case 'ended':
      return {
        ...base,
        incoming: null,
        audioInterrupted: false,
        media: {...state.media, remote: DEFAULT_REMOTE_MEDIA},
        call: {
          state: 'ended',
          callId,
          // The contract promises a reason; fall back so the UI never shows none.
          endReason: reason ?? 'ERROR',
          endDetail: detail ?? null,
          activeSince: null,
        },
      };
    case 'idle':
      return {
        ...base,
        incoming: null,
        audioInterrupted: false,
        media: {...state.media, remote: DEFAULT_REMOTE_MEDIA},
        // endReason is kept so the app can still explain why the call ended.
        call: {...state.call, state: 'idle', callId: null, activeSince: null},
      };
    case 'active':
      return {
        ...base,
        incoming: null,
        call: {
          state: 'active',
          callId,
          endReason: null,
          endDetail: null,
          activeSince:
            state.call.activeSince !== null && state.call.callId === callId
              ? state.call.activeSince
              : at,
        },
      };
    case 'reconnecting':
      return {...base, incoming: null};
    case 'incoming_ringing':
      return {
        ...base,
        call: {
          state: 'incoming_ringing',
          callId,
          endReason: null,
          endDetail: null,
          activeSince: null,
        },
      };
    default:
      // outgoing_ringing, connecting
      return {
        ...base,
        incoming: null,
        call: {
          state: callState,
          callId,
          endReason: null,
          endDetail: null,
          activeSince: null,
        },
      };
  }
}

function reduceSynced(
  state: CallStoreState,
  snapshot: NativeState,
  at: number,
): CallStoreState {
  const sameConnection = state.connection.state === snapshot.connection;
  const callActive =
    snapshot.call === 'active' || snapshot.call === 'reconnecting';
  const hostPeer =
    snapshot.role === 'host' && snapshot.peerName !== null
      ? {name: snapshot.peerName, resumed: false}
      : null;
  let incoming = state.incoming;
  if (snapshot.call === 'incoming_ringing') {
    incoming =
      incoming ??
      (snapshot.callId
        ? {callId: snapshot.callId, from: snapshot.peerName ?? 'Unknown'}
        : null);
  } else {
    incoming = null;
  }
  const isEndedOrIdle = snapshot.call === 'idle' || snapshot.call === 'ended';
  return {
    ...state,
    role: snapshot.role,
    roomId: snapshot.roomId,
    server: snapshot.server,
    serverRunning: snapshot.server !== null,
    connection: sameConnection
      ? state.connection
      : {...IDLE_CONNECTION, state: snapshot.connection},
    peer: hostPeer,
    peerName: snapshot.peerName,
    incoming,
    call: {
      ...state.call,
      state: snapshot.call,
      callId: snapshot.callId,
      endReason: isEndedOrIdle ? state.call.endReason : null,
      activeSince: callActive ? state.call.activeSince ?? at : null,
    },
    media: {
      local: {
        mic: snapshot.mic,
        camera: snapshot.camera,
        facing: snapshot.facing,
      },
      remote: isEndedOrIdle ? DEFAULT_REMOTE_MEDIA : state.media.remote,
    },
    speaker: snapshot.speaker,
    cameraAvailable: snapshot.cameraAvailable,
    audioInterrupted: isEndedOrIdle ? false : state.audioInterrupted,
    synced: true,
  };
}

export function callReducer(
  state: CallStoreState,
  action: CallAction,
): CallStoreState {
  switch (action.type) {
    case 'native/synced':
      return reduceSynced(state, action.snapshot, action.at);

    case 'server/state': {
      const {running, server, error} = action.payload;
      if (running && server) {
        return {
          ...state,
          role: 'host',
          serverRunning: true,
          server,
          roomId: server.roomId,
          serverError: null,
        };
      }
      return {
        ...state,
        role: state.role === 'host' ? 'none' : state.role,
        serverRunning: false,
        server: null,
        roomId: state.role === 'host' ? null : state.roomId,
        peer: null,
        serverError: error ?? null,
      };
    }

    case 'server/addresses':
      return state.server
        ? {...state, server: {...state.server, addresses: action.addresses}}
        : state;

    case 'discovery/set':
      return {
        ...state,
        discovering: action.active,
        hosts: action.active ? state.hosts : [],
      };

    case 'host/found':
      return {...state, hosts: upsertHost(state.hosts, action.host)};

    case 'host/lost':
      return {
        ...state,
        hosts: state.hosts.filter(h => h.roomId !== action.roomId),
      };

    case 'connection/state': {
      const {state: next} = action.payload;
      let role = state.role;
      if (role !== 'host') {
        if (next === 'connecting' || next === 'connected' || next === 'reconnecting') {
          role = 'client';
        } else if (next === 'idle' || next === 'disconnected') {
          role = 'none';
        }
      }
      return {
        ...state,
        role,
        connection: connectionFrom(action.payload, action.at),
        peerName:
          next === 'disconnected' && role === 'none' ? null : state.peerName,
      };
    }

    case 'peer/state': {
      const {connected, name, resumed} = action.payload;
      return {
        ...state,
        peer: connected ? {name, resumed: resumed ?? false} : null,
        peerName: connected ? name : null,
      };
    }

    case 'call/incoming':
      return {
        ...state,
        incoming: action.payload,
        peerName: action.payload.from,
      };

    case 'call/state':
      return reduceCall(state, action.payload, action.at);

    case 'media/state':
      return {
        ...state,
        media: {local: action.payload.local, remote: action.payload.remote},
      };

    case 'media/local':
      return {
        ...state,
        media: {
          ...state.media,
          local: {...state.media.local, ...action.patch},
        },
      };

    case 'speaker/set':
      return {...state, speaker: action.on};

    case 'audio/interruption':
      return {...state, audioInterrupted: action.payload.state === 'began'};

    case 'network/state':
      return {...state, online: action.online};

    case 'error/set':
      return {...state, lastError: action.error};

    case 'error/clear':
      return state.lastError ? {...state, lastError: null} : state;

    case 'debug/stats':
      return {...state, debugStats: action.stats};

    case 'call/endDismissed':
      return state.call.endReason
        ? {...state, call: {...state.call, endReason: null, endDetail: null}}
        : state;

    default:
      return state;
  }
}
