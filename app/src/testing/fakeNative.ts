// Test helpers only. Nothing in the app imports this file.
import type {EmitterLike, NativeSubscription} from '../native/events';
import type {
  DebugStats,
  NativeState,
  P2PCallModule,
  P2PEventMap,
  P2PEventName,
} from '../native/types';

export const IDLE_NATIVE_STATE: NativeState = {
  role: 'none',
  connection: 'idle',
  call: 'idle',
  callId: null,
  roomId: null,
  server: null,
  peerName: null,
  mic: true,
  camera: true,
  facing: 'front',
  speaker: false,
  cameraAvailable: true,
};

export const ZERO_DEBUG_STATS: DebugStats = {
  peerConnections: 0,
  videoCapturers: 0,
  videoSources: 0,
  audioSources: 0,
  localVideoTracks: 0,
  localAudioTracks: 0,
  remoteVideoTracks: 0,
  renderers: 0,
  nativeEventListeners: 0,
  socketOpen: false,
  serverRunning: false,
  foregroundService: false,
  audioFocusHeld: false,
  audioMode: 'NORMAL',
  nsdRegistered: false,
  nsdDiscovering: false,
  multicastLock: false,
  networkCallback: false,
};

export type FakeModule = {
  [K in keyof P2PCallModule]: jest.Mock;
};

/** A P2PCall module whose methods resolve with plausible values. */
export function createFakeModule(): FakeModule {
  return {
    startLocalServer: jest.fn().mockResolvedValue({
      roomId: 'ABC123',
      port: 8765,
      hostName: 'Pixel',
      addresses: [{ip: '192.168.1.5', iface: 'wlan0'}],
    }),
    stopLocalServer: jest.fn().mockResolvedValue(undefined),
    getLocalAddresses: jest
      .fn()
      .mockResolvedValue([{ip: '192.168.1.5', iface: 'wlan0'}]),
    startDiscovery: jest.fn().mockResolvedValue(undefined),
    stopDiscovery: jest.fn().mockResolvedValue(undefined),
    connectToHost: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    startVideoCall: jest.fn().mockResolvedValue({callId: 'call-1'}),
    acceptCall: jest.fn().mockResolvedValue(undefined),
    rejectCall: jest.fn().mockResolvedValue(undefined),
    endCall: jest.fn().mockResolvedValue(undefined),
    switchCamera: jest.fn().mockResolvedValue({facing: 'back'}),
    toggleMicrophone: jest.fn().mockResolvedValue({enabled: false}),
    toggleCamera: jest.fn().mockResolvedValue({enabled: false}),
    setSpeakerphone: jest.fn().mockImplementation(async (on: boolean) => on),
    hasPermissions: jest
      .fn()
      .mockResolvedValue({camera: true, microphone: true, notifications: true}),
    getState: jest.fn().mockResolvedValue(IDLE_NATIVE_STATE),
    getDebugStats: jest.fn().mockResolvedValue(ZERO_DEBUG_STATS),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  };
}

export interface FakeEmitter extends EmitterLike {
  emit<K extends P2PEventName>(event: K, payload: P2PEventMap[K]): void;
  /** Native listeners currently attached for one event (or all events). */
  activeCount(event?: string): number;
  /** How many times addListener was called in total. */
  addCalls(): number;
}

/** A NativeEventEmitter stand-in that tracks add/remove like the real one. */
export function createFakeEmitter(): FakeEmitter {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let adds = 0;
  return {
    addListener(eventName, listener): NativeSubscription {
      adds += 1;
      const set = listeners.get(eventName) ?? new Set();
      set.add(listener);
      listeners.set(eventName, set);
      return {
        remove: () => {
          set.delete(listener);
        },
      };
    },
    emit(event, payload) {
      [...(listeners.get(event) ?? [])].forEach(l => l(payload));
    },
    activeCount(event) {
      if (event) {
        return listeners.get(event)?.size ?? 0;
      }
      let total = 0;
      listeners.forEach(s => {
        total += s.size;
      });
      return total;
    },
    addCalls: () => adds,
  };
}
