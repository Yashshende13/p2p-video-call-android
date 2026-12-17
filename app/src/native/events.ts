import {NativeEventEmitter} from 'react-native';
import {getP2PCall} from './P2PCall';
import type {P2PEventMap, P2PEventName} from './types';

export const P2P_EVENT_NAMES: readonly P2PEventName[] = [
  'onServerState',
  'onAddressesChanged',
  'onHostFound',
  'onHostLost',
  'onConnectionState',
  'onPeerState',
  'onIncomingCall',
  'onCallState',
  'onMediaState',
  'onAudioInterruption',
  'onNetworkState',
  'onError',
];

export interface NativeSubscription {
  remove(): void;
}

/** The small part of NativeEventEmitter the hub needs (easy to fake in tests). */
export interface EmitterLike {
  addListener(
    eventName: string,
    listener: (payload: unknown) => void,
  ): NativeSubscription;
}

export type Unsubscribe = () => void;

export interface EventHub {
  /** Registers a handler. Call the returned function to remove it. */
  on<K extends P2PEventName>(
    event: K,
    handler: (payload: P2PEventMap[K]) => void,
  ): Unsubscribe;
  /** Number of live native subscriptions (at most one per event name). */
  listenerCount(): number;
  /** Number of JS handlers registered across all events. */
  handlerCount(): number;
  /** Removes every handler and native subscription. */
  dispose(): void;
}

type Handler = (payload: unknown) => void;

/**
 * One shared hub in front of the NativeEventEmitter. It subscribes to the
 * native side once per event name no matter how many components listen, and
 * drops the native subscription when the last handler leaves. This is what
 * prevents duplicate listeners after screens mount and unmount.
 */
export function createEventHub(createEmitter: () => EmitterLike): EventHub {
  const handlers = new Map<string, Set<{fn: Handler}>>();
  const subscriptions = new Map<string, NativeSubscription>();
  let emitter: EmitterLike | null = null;

  const deliver = (event: string, payload: unknown) => {
    const entries = handlers.get(event);
    if (!entries) {
      return;
    }
    // Copy so a handler that unsubscribes does not disturb the loop.
    for (const entry of [...entries]) {
      try {
        entry.fn(payload);
      } catch (error) {
        // One broken handler must not stop the others from seeing the event.
        console.warn(`P2PCall event handler for ${event} threw`, error);
      }
    }
  };

  const on: EventHub['on'] = (event, handler) => {
    if (!subscriptions.has(event)) {
      // May throw if the native module is missing: nothing is registered yet.
      emitter = emitter ?? createEmitter();
      subscriptions.set(
        event,
        emitter.addListener(event, payload => deliver(event, payload)),
      );
    }
    let entries = handlers.get(event);
    if (!entries) {
      entries = new Set();
      handlers.set(event, entries);
    }
    const entry = {fn: handler as Handler};
    entries.add(entry);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      const current = handlers.get(event);
      current?.delete(entry);
      if (current && current.size === 0) {
        handlers.delete(event);
        subscriptions.get(event)?.remove();
        subscriptions.delete(event);
      }
    };
  };

  return {
    on,
    listenerCount: () => subscriptions.size,
    handlerCount: () => {
      let total = 0;
      handlers.forEach(set => {
        total += set.size;
      });
      return total;
    },
    dispose: () => {
      subscriptions.forEach(sub => sub.remove());
      subscriptions.clear();
      handlers.clear();
      emitter = null;
    },
  };
}

/** The app-wide hub, backed by the real NativeEventEmitter (created lazily). */
export const eventHub: EventHub = createEventHub(() => {
  const nativeEmitter = new NativeEventEmitter(getP2PCall());
  return {
    addListener: (eventName, listener) =>
      nativeEmitter.addListener(eventName, listener),
  };
});
