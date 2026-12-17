import {callReducer, initialState} from '../src/state/callReducer';
import type {CallAction, CallStoreState} from '../src/state/callReducer';
import {IDLE_NATIVE_STATE, ZERO_DEBUG_STATS} from '../src/testing/fakeNative';
import type {ServerInfo} from '../src/native/types';

const server: ServerInfo = {
  roomId: 'ABC123',
  port: 8765,
  hostName: 'Pixel',
  addresses: [{ip: '192.168.1.5', iface: 'wlan0'}],
};

function run(actions: CallAction[], from = initialState): CallStoreState {
  return actions.reduce(callReducer, from);
}

describe('callReducer: server and host side', () => {
  it('server running makes this phone the host', () => {
    const s = run([{type: 'server/state', payload: {running: true, server}}]);
    expect(s.role).toBe('host');
    expect(s.serverRunning).toBe(true);
    expect(s.roomId).toBe('ABC123');
    expect(s.server).toEqual(server);
  });

  it('server stopped clears server, peer and role, and keeps the error', () => {
    const s = run([
      {type: 'server/state', payload: {running: true, server}},
      {type: 'peer/state', payload: {connected: true, name: 'Anu'}},
      {
        type: 'server/state',
        payload: {running: false, server: null, error: 'PORT_IN_USE'},
      },
    ]);
    expect(s.role).toBe('none');
    expect(s.serverRunning).toBe(false);
    expect(s.server).toBeNull();
    expect(s.peer).toBeNull();
    expect(s.roomId).toBeNull();
    expect(s.serverError).toBe('PORT_IN_USE');
  });

  it('a new successful start clears the previous server error', () => {
    const s = run([
      {type: 'server/state', payload: {running: false, server: null, error: 'x'}},
      {type: 'server/state', payload: {running: true, server}},
    ]);
    expect(s.serverError).toBeNull();
  });

  it('addresses change updates the running server only', () => {
    const addresses = [{ip: '10.0.0.2', iface: 'wlan1'}];
    const running = run([
      {type: 'server/state', payload: {running: true, server}},
      {type: 'server/addresses', addresses},
    ]);
    expect(running.server?.addresses).toEqual(addresses);
    const stopped = run([{type: 'server/addresses', addresses}]);
    expect(stopped.server).toBeNull();
  });

  it('peer connected / disconnected', () => {
    const joined = run([
      {type: 'peer/state', payload: {connected: true, name: 'Anu', resumed: true}},
    ]);
    expect(joined.peer).toEqual({name: 'Anu', resumed: true});
    expect(joined.peerName).toBe('Anu');
    const left = callReducer(joined, {
      type: 'peer/state',
      payload: {connected: false, name: null},
    });
    expect(left.peer).toBeNull();
    expect(left.peerName).toBeNull();
  });
});

describe('callReducer: discovery', () => {
  const found = {name: 'Pixel', host: '192.168.1.5', port: 8765, roomId: 'ABC123'};

  it('adds, updates and removes hosts by room id', () => {
    let s = run([{type: 'host/found', host: found}]);
    expect(s.hosts).toEqual([found]);
    s = callReducer(s, {
      type: 'host/found',
      host: {...found, host: '192.168.1.9'},
    });
    expect(s.hosts).toHaveLength(1);
    expect(s.hosts[0].host).toBe('192.168.1.9');
    s = callReducer(s, {
      type: 'host/found',
      host: {...found, roomId: 'ZZZ999', name: 'Other'},
    });
    expect(s.hosts).toHaveLength(2);
    s = callReducer(s, {type: 'host/lost', roomId: 'ABC123'});
    expect(s.hosts.map(h => h.roomId)).toEqual(['ZZZ999']);
  });

  it('stopping discovery clears the list; starting keeps it', () => {
    let s = run([
      {type: 'discovery/set', active: true},
      {type: 'host/found', host: found},
    ]);
    expect(s.discovering).toBe(true);
    expect(s.hosts).toHaveLength(1);
    s = callReducer(s, {type: 'discovery/set', active: false});
    expect(s.discovering).toBe(false);
    expect(s.hosts).toEqual([]);
  });
});

describe('callReducer: connection and reconnect flow', () => {
  it('connecting then connected makes this phone a client', () => {
    const s = run([
      {type: 'connection/state', payload: {state: 'connecting'}, at: 1},
      {type: 'connection/state', payload: {state: 'connected'}, at: 2},
    ]);
    expect(s.role).toBe('client');
    expect(s.connection.state).toBe('connected');
  });

  it('reconnecting stores attempt info and an absolute retry time', () => {
    const s = run([
      {type: 'connection/state', payload: {state: 'connected'}, at: 1000},
      {
        type: 'connection/state',
        payload: {
          state: 'reconnecting',
          attempt: 2,
          maxAttempts: 6,
          nextRetryMs: 4000,
          detail: 'socket closed',
        },
        at: 5000,
      },
    ]);
    expect(s.connection).toEqual({
      state: 'reconnecting',
      detail: 'socket closed',
      attempt: 2,
      maxAttempts: 6,
      nextRetryAt: 9000,
    });
    expect(s.role).toBe('client');
  });

  it('reconnecting ends in connected: attempt info is cleared', () => {
    const s = run([
      {
        type: 'connection/state',
        payload: {state: 'reconnecting', attempt: 1, maxAttempts: 6, nextRetryMs: 1000},
        at: 0,
      },
      {type: 'connection/state', payload: {state: 'connected'}, at: 1000},
    ]);
    expect(s.connection.attempt).toBeNull();
    expect(s.connection.nextRetryAt).toBeNull();
    expect(s.connection.state).toBe('connected');
  });

  it('reconnecting ends in failed and the client keeps its role to retry', () => {
    const s = run([
      {
        type: 'connection/state',
        payload: {state: 'reconnecting', attempt: 6, maxAttempts: 6, nextRetryMs: 1},
        at: 0,
      },
      {type: 'connection/state', payload: {state: 'failed', detail: 'gave up'}, at: 9},
    ]);
    expect(s.connection.state).toBe('failed');
    expect(s.connection.detail).toBe('gave up');
    expect(s.connection.attempt).toBeNull();
    expect(s.role).toBe('client');
  });

  it('disconnected returns a client to role none', () => {
    const s = run([
      {type: 'connection/state', payload: {state: 'connected'}, at: 0},
      {type: 'connection/state', payload: {state: 'disconnected'}, at: 1},
    ]);
    expect(s.role).toBe('none');
  });

  it('connection events do not turn a host into a client', () => {
    const s = run([
      {type: 'server/state', payload: {running: true, server}},
      {type: 'connection/state', payload: {state: 'connected'}, at: 0},
      {type: 'connection/state', payload: {state: 'disconnected'}, at: 1},
    ]);
    expect(s.role).toBe('host');
  });
});

describe('callReducer: calls, incoming and end reasons', () => {
  it('incoming call stores the caller; call state keeps it while ringing', () => {
    const s = run([
      {type: 'call/incoming', payload: {callId: 'c1', from: 'Ravi'}},
      {
        type: 'call/state',
        payload: {state: 'incoming_ringing', callId: 'c1'},
        at: 1,
      },
    ]);
    expect(s.incoming).toEqual({callId: 'c1', from: 'Ravi'});
    expect(s.peerName).toBe('Ravi');
    expect(s.call.state).toBe('incoming_ringing');
  });

  it('accepting: connecting then active sets the start time once', () => {
    let s = run([
      {type: 'call/incoming', payload: {callId: 'c1', from: 'Ravi'}},
      {type: 'call/state', payload: {state: 'incoming_ringing', callId: 'c1'}, at: 1},
      {type: 'call/state', payload: {state: 'connecting', callId: 'c1'}, at: 2},
    ]);
    expect(s.incoming).toBeNull();
    s = callReducer(s, {
      type: 'call/state',
      payload: {state: 'active', callId: 'c1'},
      at: 3000,
    });
    expect(s.call.activeSince).toBe(3000);
    s = callReducer(s, {
      type: 'call/state',
      payload: {state: 'reconnecting', callId: 'c1'},
      at: 4000,
    });
    expect(s.call.activeSince).toBe(3000);
    s = callReducer(s, {
      type: 'call/state',
      payload: {state: 'active', callId: 'c1'},
      at: 9000,
    });
    expect(s.call.activeSince).toBe(3000);
  });

  it('call reconnecting ends in ended with NETWORK_LOST, then idle keeps the reason', () => {
    let s = run([
      {type: 'call/state', payload: {state: 'active', callId: 'c1'}, at: 1},
      {type: 'call/state', payload: {state: 'reconnecting', callId: 'c1'}, at: 2},
      {
        type: 'call/state',
        payload: {state: 'ended', callId: 'c1', reason: 'NETWORK_LOST'},
        at: 3,
      },
    ]);
    expect(s.call.state).toBe('ended');
    expect(s.call.endReason).toBe('NETWORK_LOST');
    expect(s.call.activeSince).toBeNull();
    s = callReducer(s, {
      type: 'call/state',
      payload: {state: 'idle', callId: null},
      at: 4,
    });
    expect(s.call.state).toBe('idle');
    expect(s.call.callId).toBeNull();
    expect(s.call.endReason).toBe('NETWORK_LOST');
  });

  it('ended without a reason falls back to ERROR (never shows none)', () => {
    const s = run([
      {type: 'call/state', payload: {state: 'ended', callId: 'c1'}, at: 1},
    ]);
    expect(s.call.endReason).toBe('ERROR');
  });

  it('a rejected incoming call ends and clears the incoming call', () => {
    const s = run([
      {type: 'call/incoming', payload: {callId: 'c1', from: 'Ravi'}},
      {
        type: 'call/state',
        payload: {state: 'ended', callId: 'c1', reason: 'REJECTED', detail: 'no'},
        at: 1,
      },
    ]);
    expect(s.incoming).toBeNull();
    expect(s.call.endReason).toBe('REJECTED');
    expect(s.call.endDetail).toBe('no');
  });

  it('starting a new call clears the previous end reason', () => {
    const s = run([
      {type: 'call/state', payload: {state: 'ended', callId: 'c1', reason: 'REMOTE_HANGUP'}, at: 1},
      {type: 'call/state', payload: {state: 'idle', callId: null}, at: 2},
      {type: 'call/state', payload: {state: 'outgoing_ringing', callId: 'c2'}, at: 3},
    ]);
    expect(s.call.endReason).toBeNull();
    expect(s.call.callId).toBe('c2');
  });

  it('ending resets remote media and the audio interruption flag', () => {
    const s = run([
      {
        type: 'media/state',
        payload: {
          local: {mic: false, camera: true, facing: 'front'},
          remote: {mic: true, camera: false, backgrounded: true},
        },
      },
      {type: 'audio/interruption', payload: {state: 'began', reason: 'call'}},
      {type: 'call/state', payload: {state: 'ended', callId: 'c', reason: 'LOCAL_HANGUP'}, at: 1},
    ]);
    expect(s.media.remote).toEqual({mic: true, camera: true, backgrounded: false});
    expect(s.media.local.mic).toBe(false);
    expect(s.audioInterrupted).toBe(false);
  });

  it('dismissing the end reason clears it only', () => {
    const ended = run([
      {type: 'call/state', payload: {state: 'ended', callId: 'c', reason: 'PEER_LEFT'}, at: 1},
    ]);
    const s = callReducer(ended, {type: 'call/endDismissed'});
    expect(s.call.endReason).toBeNull();
    expect(s.call.state).toBe('ended');
  });
});

describe('callReducer: media, audio, network, errors, stats', () => {
  it('media/state replaces local and remote', () => {
    const s = run([
      {
        type: 'media/state',
        payload: {
          local: {mic: true, camera: false, facing: 'back'},
          remote: {mic: false, camera: true, backgrounded: false},
        },
      },
    ]);
    expect(s.media.local).toEqual({mic: true, camera: false, facing: 'back'});
    expect(s.media.remote.mic).toBe(false);
  });

  it('media/local patches only given fields; speaker/set sets speaker', () => {
    const s = run([
      {type: 'media/local', patch: {mic: false}},
      {type: 'media/local', patch: {facing: 'back'}},
      {type: 'speaker/set', on: true},
    ]);
    expect(s.media.local).toEqual({mic: false, camera: true, facing: 'back'});
    expect(s.speaker).toBe(true);
  });

  it('audio interruption began / ended', () => {
    const began = run([
      {type: 'audio/interruption', payload: {state: 'began', reason: 'focus'}},
    ]);
    expect(began.audioInterrupted).toBe(true);
    const ended = callReducer(began, {
      type: 'audio/interruption',
      payload: {state: 'ended', reason: 'focus'},
    });
    expect(ended.audioInterrupted).toBe(false);
  });

  it('network state', () => {
    const s = run([{type: 'network/state', online: false}]);
    expect(s.online).toBe(false);
  });

  it('error set and clear (clear without error keeps the same state object)', () => {
    const err = {code: 'BUSY' as const, message: 'busy'};
    const set = run([{type: 'error/set', error: err}]);
    expect(set.lastError).toEqual(err);
    const cleared = callReducer(set, {type: 'error/clear'});
    expect(cleared.lastError).toBeNull();
    expect(callReducer(cleared, {type: 'error/clear'})).toBe(cleared);
  });

  it('debug stats', () => {
    const s = run([{type: 'debug/stats', stats: ZERO_DEBUG_STATS}]);
    expect(s.debugStats).toEqual(ZERO_DEBUG_STATS);
  });
});

describe('callReducer: native/synced', () => {
  it('mirrors a snapshot of an active host call', () => {
    const s = run([
      {
        type: 'native/synced',
        at: 100,
        snapshot: {
          ...IDLE_NATIVE_STATE,
          role: 'host',
          call: 'active',
          callId: 'c1',
          roomId: 'ABC123',
          server,
          peerName: 'Ravi',
          mic: false,
          facing: 'back',
          speaker: true,
          cameraAvailable: false,
        },
      },
    ]);
    expect(s.role).toBe('host');
    expect(s.serverRunning).toBe(true);
    expect(s.peer).toEqual({name: 'Ravi', resumed: false});
    expect(s.call.state).toBe('active');
    expect(s.call.activeSince).toBe(100);
    expect(s.media.local).toEqual({mic: false, camera: true, facing: 'back'});
    expect(s.speaker).toBe(true);
    expect(s.cameraAvailable).toBe(false);
    expect(s.synced).toBe(true);
  });

  it('rebuilds the incoming call after the app was in the background', () => {
    const s = run([
      {
        type: 'native/synced',
        at: 1,
        snapshot: {
          ...IDLE_NATIVE_STATE,
          role: 'host',
          call: 'incoming_ringing',
          callId: 'c9',
          peerName: 'Ravi',
          server,
        },
      },
    ]);
    expect(s.incoming).toEqual({callId: 'c9', from: 'Ravi'});
  });

  it('clears a stale incoming call and the call timer when native is idle', () => {
    const s = run([
      {type: 'call/incoming', payload: {callId: 'c1', from: 'Ravi'}},
      {type: 'native/synced', at: 1, snapshot: IDLE_NATIVE_STATE},
    ]);
    expect(s.incoming).toBeNull();
    expect(s.call.activeSince).toBeNull();
  });

  it('keeps reconnect info when the connection state did not change', () => {
    const s = run([
      {
        type: 'connection/state',
        payload: {state: 'reconnecting', attempt: 3, maxAttempts: 6, nextRetryMs: 2000},
        at: 0,
      },
      {
        type: 'native/synced',
        at: 1,
        snapshot: {...IDLE_NATIVE_STATE, role: 'client', connection: 'reconnecting'},
      },
    ]);
    expect(s.connection.attempt).toBe(3);
  });
});
