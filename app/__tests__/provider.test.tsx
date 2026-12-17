import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {AppState} from 'react-native';
import {createEventHub} from '../src/native/events';
import {P2P_EVENT_NAMES} from '../src/native/events';
import {
  P2PCallProvider,
  useForegroundResync,
  useP2PCall,
} from '../src/state/P2PCallProvider';
import type {P2PCallContextValue} from '../src/state/P2PCallProvider';
import {
  createFakeEmitter,
  createFakeModule,
} from '../src/testing/fakeNative';
import type {P2PCallModule} from '../src/native/types';

function Probe({onValue}: {onValue: (v: P2PCallContextValue) => void}) {
  onValue(useP2PCall());
  return null;
}

function mount() {
  const emitter = createFakeEmitter();
  const hub = createEventHub(() => emitter);
  const native = createFakeModule();
  let latest!: P2PCallContextValue;
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <P2PCallProvider native={native as unknown as P2PCallModule} hub={hub}>
        <Probe onValue={v => (latest = v)} />
      </P2PCallProvider>,
    );
  });
  return {emitter, hub, native, renderer, get: () => latest};
}

const flush = () => ReactTestRenderer.act(async () => {});

describe('P2PCallProvider', () => {
  it('subscribes once per event and reads native state on mount', async () => {
    const {emitter, hub, native, renderer} = mount();
    await flush();
    expect(hub.listenerCount()).toBe(P2P_EVENT_NAMES.length);
    expect(emitter.addCalls()).toBe(P2P_EVENT_NAMES.length);
    expect(native.getState).toHaveBeenCalledTimes(1);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('removes every native listener on unmount, with no duplicates after cycles', async () => {
    const emitter = createFakeEmitter();
    const hub = createEventHub(() => emitter);
    const native = createFakeModule() as unknown as P2PCallModule;
    for (let i = 0; i < 5; i += 1) {
      let renderer!: ReactTestRenderer.ReactTestRenderer;
      ReactTestRenderer.act(() => {
        renderer = ReactTestRenderer.create(
          <P2PCallProvider native={native} hub={hub}>
            <></>
          </P2PCallProvider>,
        );
      });
      await flush();
      expect(emitter.activeCount()).toBe(P2P_EVENT_NAMES.length);
      ReactTestRenderer.act(() => renderer.unmount());
      expect(emitter.activeCount()).toBe(0);
    }
  });

  it('mirrors native events into state', async () => {
    const {emitter, get, renderer} = mount();
    await flush();
    ReactTestRenderer.act(() => {
      emitter.emit('onServerState', {
        running: true,
        server: {roomId: 'ABC123', port: 8765, hostName: 'P', addresses: []},
      });
      emitter.emit('onIncomingCall', {callId: 'c1', from: 'Ravi'});
      emitter.emit('onCallState', {state: 'incoming_ringing', callId: 'c1'});
      emitter.emit('onNetworkState', {online: false});
      emitter.emit('onError', {code: 'BUSY', message: 'native text'});
    });
    const {state} = get();
    expect(state.role).toBe('host');
    expect(state.incoming?.from).toBe('Ravi');
    expect(state.online).toBe(false);
    expect(state.lastError?.code).toBe('BUSY');
    expect(state.lastError?.message).not.toBe('native text');
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('actions flow through to native and into state', async () => {
    const {get, native, renderer} = mount();
    await flush();
    await ReactTestRenderer.act(async () => {
      await get().actions.startServer();
    });
    expect(native.startLocalServer).toHaveBeenCalled();
    expect(get().state.serverRunning).toBe(true);
    expect(get().listenerCount()).toBe(P2P_EVENT_NAMES.length);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('shows an error instead of crashing when the native module is missing', async () => {
    const hub = createEventHub(() => {
      throw new Error('The native P2PCall module is not available.');
    });
    let latest!: P2PCallContextValue;
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <P2PCallProvider
          hub={hub}
          native={
            new Proxy({}, {
              get: () => () => Promise.reject(new Error('missing')),
            }) as unknown as P2PCallModule
          }>
          <Probe onValue={v => (latest = v)} />
        </P2PCallProvider>,
      );
    });
    await flush();
    expect(latest.state.lastError?.code).toBe('INTERNAL');
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('useP2PCall outside the provider throws a clear error', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      ReactTestRenderer.create(<Probe onValue={() => {}} />),
    ).toThrow(/P2PCallProvider/);
    spy.mockRestore();
  });
});

describe('useForegroundResync', () => {
  it('resyncs when the app becomes active and removes its listener', () => {
    const remove = jest.fn();
    let handler: (s: string) => void = () => {};
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(((_: string, h: (s: string) => void) => {
        handler = h;
        return {remove};
      }) as never);
    const resync = jest.fn(() => Promise.resolve());
    function C() {
      useForegroundResync(resync);
      return null;
    }
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<C />);
    });
    handler('background');
    expect(resync).not.toHaveBeenCalled();
    handler('active');
    expect(resync).toHaveBeenCalledTimes(1);
    ReactTestRenderer.act(() => renderer.unmount());
    expect(remove).toHaveBeenCalled();
    spy.mockRestore();
  });
});
