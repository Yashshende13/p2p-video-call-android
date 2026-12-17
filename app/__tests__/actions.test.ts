import {createActions} from '../src/state/actions';
import {ERROR_MESSAGES} from '../src/state/errors';
import type {CallAction} from '../src/state/callReducer';
import {createFakeModule, IDLE_NATIVE_STATE} from '../src/testing/fakeNative';
import type {P2PCallModule} from '../src/native/types';

function setup() {
  const native = createFakeModule();
  const dispatched: CallAction[] = [];
  const actions = createActions(
    () => native as unknown as P2PCallModule,
    a => dispatched.push(a),
    () => 42,
  );
  return {native, dispatched, actions};
}

describe('native method wrappers', () => {
  it('rejected {code,message} becomes a user-facing error, stored and returned', async () => {
    const {native, dispatched, actions} = setup();
    native.connectToHost.mockRejectedValue({code: 'WRONG_ROOM', message: 'room mismatch'});
    const result = await actions.connect('192.168.1.5', 8765, 'ABC123');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe(ERROR_MESSAGES.WRONG_ROOM);
    }
    expect(dispatched).toContainEqual({
      type: 'error/set',
      error: expect.objectContaining({code: 'WRONG_ROOM'}),
    });
    // the connection attempt is shown as failed, with the readable sentence
    expect(dispatched).toContainEqual({
      type: 'connection/state',
      payload: {state: 'failed', detail: ERROR_MESSAGES.WRONG_ROOM},
      at: 42,
    });
  });

  it('never throws, even when the native module is missing', async () => {
    const dispatched: CallAction[] = [];
    const actions = createActions(
      () => {
        throw new Error('The native P2PCall module is not available.');
      },
      a => dispatched.push(a),
    );
    const result = await actions.startServer();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INTERNAL');
    }
  });

  it('startServer reports PORT_IN_USE clearly', async () => {
    const {native, actions} = setup();
    native.startLocalServer.mockRejectedValue({code: 'PORT_IN_USE', message: 'bind failed'});
    const result = await actions.startServer({port: 8765});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PORT_IN_USE');
    }
  });

  it('startServer success dispatches a running server state', async () => {
    const {dispatched, actions} = setup();
    const result = await actions.startServer();
    expect(result.ok).toBe(true);
    expect(dispatched).toContainEqual({
      type: 'server/state',
      payload: {
        running: true,
        server: expect.objectContaining({roomId: 'ABC123'}),
      },
    });
  });

  it('a new action clears the previous error first', async () => {
    const {dispatched, actions} = setup();
    await actions.endCall();
    expect(dispatched[0]).toEqual({type: 'error/clear'});
  });

  it('toggle / switch / speaker results update local media', async () => {
    const {dispatched, actions} = setup();
    await actions.toggleMicrophone();
    await actions.toggleCamera();
    await actions.switchCamera();
    await actions.setSpeakerphone(true);
    expect(dispatched).toEqual(
      expect.arrayContaining([
        {type: 'media/local', patch: {mic: false}},
        {type: 'media/local', patch: {camera: false}},
        {type: 'media/local', patch: {facing: 'back'}},
        {type: 'speaker/set', on: true},
      ]),
    );
  });

  it('stopDiscovery always clears discovery locally', async () => {
    const {native, dispatched, actions} = setup();
    native.stopDiscovery.mockRejectedValue({code: 'INTERNAL', message: 'x'});
    const result = await actions.stopDiscovery();
    expect(result.ok).toBe(false);
    expect(dispatched).toContainEqual({type: 'discovery/set', active: false});
  });

  it('resync mirrors getState and does not clear an existing error', async () => {
    const {dispatched, actions} = setup();
    await actions.resync();
    expect(dispatched).toEqual([
      {type: 'native/synced', snapshot: IDLE_NATIVE_STATE, at: 42},
    ]);
  });

  it('fetchDebugStats returns null on failure', async () => {
    const {native, actions} = setup();
    native.getDebugStats.mockRejectedValue({code: 'INTERNAL', message: 'x'});
    await expect(actions.fetchDebugStats()).resolves.toBeNull();
  });

  it('passes arguments through to the native methods', async () => {
    const {native, actions} = setup();
    await actions.connect('10.0.0.2', 9000, 'ZZZ999', 'Me');
    expect(native.connectToHost).toHaveBeenCalledWith('10.0.0.2', 9000, 'ZZZ999', 'Me');
    await actions.rejectCall('busy');
    expect(native.rejectCall).toHaveBeenCalledWith('busy');
  });
});
