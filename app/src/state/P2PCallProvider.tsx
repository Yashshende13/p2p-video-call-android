import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
} from 'react';
import {AppState} from 'react-native';
import {eventHub} from '../native/events';
import type {EventHub} from '../native/events';
import {getP2PCall} from '../native/P2PCall';
import type {P2PCallModule} from '../native/types';
import {createActions} from './actions';
import type {CallActions} from './actions';
import {callReducer, initialState} from './callReducer';
import type {CallStoreState} from './callReducer';
import {normalizeError} from './errors';

export interface P2PCallContextValue {
  state: CallStoreState;
  actions: CallActions;
  /** Live native subscriptions held by the JS event hub (debug panel). */
  listenerCount: () => number;
}

export const P2PCallContext = createContext<P2PCallContextValue | null>(null);

interface ProviderProps {
  children: React.ReactNode;
  /** Injection points for tests. Default to the real module and hub. */
  native?: P2PCallModule;
  hub?: EventHub;
}

export function P2PCallProvider({
  children,
  native,
  hub = eventHub,
}: ProviderProps): React.JSX.Element {
  const [state, dispatch] = useReducer(callReducer, initialState);
  const actions = useMemo(
    () => createActions(() => native ?? getP2PCall(), dispatch),
    [native],
  );

  useEffect(() => {
    const now = Date.now;
    let offs: Array<() => void> = [];
    try {
      offs = [
        hub.on('onServerState', payload =>
          dispatch({type: 'server/state', payload}),
        ),
        hub.on('onAddressesChanged', ({addresses}) =>
          dispatch({type: 'server/addresses', addresses}),
        ),
        hub.on('onHostFound', host => dispatch({type: 'host/found', host})),
        hub.on('onHostLost', ({roomId}) =>
          dispatch({type: 'host/lost', roomId}),
        ),
        hub.on('onConnectionState', payload =>
          dispatch({type: 'connection/state', payload, at: now()}),
        ),
        hub.on('onPeerState', payload =>
          dispatch({type: 'peer/state', payload}),
        ),
        hub.on('onIncomingCall', payload =>
          dispatch({type: 'call/incoming', payload}),
        ),
        hub.on('onCallState', payload =>
          dispatch({type: 'call/state', payload, at: now()}),
        ),
        hub.on('onMediaState', payload =>
          dispatch({type: 'media/state', payload}),
        ),
        hub.on('onAudioInterruption', payload =>
          dispatch({type: 'audio/interruption', payload}),
        ),
        hub.on('onNetworkState', ({online}) =>
          dispatch({type: 'network/state', online}),
        ),
        hub.on('onError', ({code, message}) =>
          dispatch({
            type: 'error/set',
            error: normalizeError({code, message}),
          }),
        ),
      ];
    } catch (e) {
      // Native module missing: show the reason instead of crashing.
      dispatch({type: 'error/set', error: normalizeError(e)});
    }
    // Subscribe first, then read the snapshot, so no event is missed.
    actions.resync();
    return () => {
      offs.forEach(off => off());
    };
  }, [actions, hub]);

  const value = useMemo<P2PCallContextValue>(
    () => ({state, actions, listenerCount: hub.listenerCount}),
    [state, actions, hub],
  );

  return (
    <P2PCallContext.Provider value={value}>{children}</P2PCallContext.Provider>
  );
}

export function useP2PCall(): P2PCallContextValue {
  const value = useContext(P2PCallContext);
  if (!value) {
    throw new Error('useP2PCall must be used inside <P2PCallProvider>.');
  }
  return value;
}

/** Re-reads native state whenever the app returns to the foreground. */
export function useForegroundResync(resync: () => Promise<unknown>): void {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') {
        resync();
      }
    });
    return () => subscription.remove();
  }, [resync]);
}
