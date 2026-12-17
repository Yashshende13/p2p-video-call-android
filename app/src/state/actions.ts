import type {Dispatch} from 'react';
import type {
  DebugStats,
  ErrorCode,
  Facing,
  LocalAddress,
  P2PCallModule,
  ServerInfo,
} from '../native/types';
import type {CallAction} from './callReducer';
import {normalizeError} from './errors';
import type {AppError} from './errors';

export type ActionResult<T> =
  | {ok: true; value: T}
  | {ok: false; error: AppError};

export interface CallActions {
  startServer(options?: {
    port?: number;
    hostName?: string;
  }): Promise<ActionResult<ServerInfo>>;
  stopServer(): Promise<ActionResult<void>>;
  refreshAddresses(): Promise<ActionResult<LocalAddress[]>>;
  startDiscovery(): Promise<ActionResult<void>>;
  stopDiscovery(): Promise<ActionResult<void>>;
  connect(
    ip: string,
    port: number,
    roomId: string,
    clientName?: string,
  ): Promise<ActionResult<void>>;
  disconnect(): Promise<ActionResult<void>>;
  startCall(): Promise<ActionResult<{callId: string}>>;
  acceptCall(): Promise<ActionResult<void>>;
  rejectCall(reason?: string): Promise<ActionResult<void>>;
  endCall(): Promise<ActionResult<void>>;
  switchCamera(): Promise<ActionResult<{facing: Facing}>>;
  toggleMicrophone(): Promise<ActionResult<{enabled: boolean}>>;
  toggleCamera(): Promise<ActionResult<{enabled: boolean}>>;
  setSpeakerphone(on: boolean): Promise<ActionResult<boolean>>;
  /** Re-reads native state (mount, return to foreground). */
  resync(): Promise<ActionResult<void>>;
  fetchDebugStats(): Promise<DebugStats | null>;
  clearError(): void;
  dismissEndReason(): void;
  reportError(code: ErrorCode, detail?: string): void;
}

/**
 * Wraps every native method: a rejection becomes `{ok: false, error}` with a
 * user-facing sentence, is stored as `lastError`, and never throws to the UI.
 */
export function createActions(
  getNative: () => P2PCallModule,
  dispatch: Dispatch<CallAction>,
  now: () => number = Date.now,
): CallActions {
  async function run<T>(
    fn: (native: P2PCallModule) => Promise<T>,
    options: {clearError?: boolean} = {},
  ): Promise<ActionResult<T>> {
    if (options.clearError !== false) {
      dispatch({type: 'error/clear'});
    }
    try {
      const value = await fn(getNative());
      return {ok: true, value};
    } catch (e) {
      const error = normalizeError(e);
      dispatch({type: 'error/set', error});
      return {ok: false, error};
    }
  }

  const voidOf = (r: ActionResult<unknown>): ActionResult<void> =>
    r.ok ? {ok: true, value: undefined} : r;

  return {
    async startServer(options) {
      const result = await run(n => n.startLocalServer(options));
      if (result.ok) {
        dispatch({
          type: 'server/state',
          payload: {running: true, server: result.value},
        });
      }
      return result;
    },
    async stopServer() {
      const result = await run(n => n.stopLocalServer());
      if (result.ok) {
        dispatch({
          type: 'server/state',
          payload: {running: false, server: null},
        });
      }
      return result;
    },
    async refreshAddresses() {
      const result = await run(n => n.getLocalAddresses());
      if (result.ok) {
        dispatch({type: 'server/addresses', addresses: result.value});
      }
      return result;
    },
    async startDiscovery() {
      const result = voidOf(await run(n => n.startDiscovery()));
      if (result.ok) {
        dispatch({type: 'discovery/set', active: true});
      }
      return result;
    },
    async stopDiscovery() {
      const result = voidOf(await run(n => n.stopDiscovery()));
      // Stopping is always reflected locally, even if native reported an error.
      dispatch({type: 'discovery/set', active: false});
      return result;
    },
    async connect(ip, port, roomId, clientName) {
      dispatch({type: 'connection/state', payload: {state: 'connecting'}, at: now()});
      const result = voidOf(
        await run(n => n.connectToHost(ip, port, roomId, clientName), {
          clearError: true,
        }),
      );
      if (!result.ok) {
        dispatch({
          type: 'connection/state',
          payload: {state: 'failed', detail: result.error.message},
          at: now(),
        });
      }
      return result;
    },
    async disconnect() {
      const result = voidOf(await run(n => n.disconnect()));
      if (result.ok) {
        dispatch({
          type: 'connection/state',
          payload: {state: 'disconnected'},
          at: now(),
        });
      }
      return result;
    },
    startCall: () => run(n => n.startVideoCall()),
    async acceptCall() {
      return voidOf(await run(n => n.acceptCall()));
    },
    async rejectCall(reason) {
      return voidOf(await run(n => n.rejectCall(reason)));
    },
    async endCall() {
      return voidOf(await run(n => n.endCall()));
    },
    async switchCamera() {
      const result = await run(n => n.switchCamera());
      if (result.ok) {
        dispatch({type: 'media/local', patch: {facing: result.value.facing}});
      }
      return result;
    },
    async toggleMicrophone() {
      const result = await run(n => n.toggleMicrophone());
      if (result.ok) {
        dispatch({type: 'media/local', patch: {mic: result.value.enabled}});
      }
      return result;
    },
    async toggleCamera() {
      const result = await run(n => n.toggleCamera());
      if (result.ok) {
        dispatch({type: 'media/local', patch: {camera: result.value.enabled}});
      }
      return result;
    },
    async setSpeakerphone(on) {
      const result = await run(n => n.setSpeakerphone(on));
      if (result.ok) {
        dispatch({type: 'speaker/set', on: result.value});
      }
      return result;
    },
    async resync() {
      const result = await run(n => n.getState(), {clearError: false});
      if (result.ok) {
        dispatch({type: 'native/synced', snapshot: result.value, at: now()});
      }
      return voidOf(result);
    },
    async fetchDebugStats() {
      const result = await run(n => n.getDebugStats(), {clearError: false});
      if (result.ok) {
        dispatch({type: 'debug/stats', stats: result.value});
        return result.value;
      }
      return null;
    },
    clearError: () => dispatch({type: 'error/clear'}),
    dismissEndReason: () => dispatch({type: 'call/endDismissed'}),
    reportError: (code, detail) =>
      dispatch({
        type: 'error/set',
        error: normalizeError({code, message: detail}),
      }),
  };
}
