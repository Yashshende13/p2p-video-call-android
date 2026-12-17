import React from 'react';
import {BackHandler} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {AppShell} from '../src/AppShell';
import {createEventHub} from '../src/native/events';
import type {P2PCallModule} from '../src/native/types';
import {P2PCallProvider} from '../src/state/P2PCallProvider';
import {
  createFakeEmitter,
  createFakeModule,
  IDLE_NATIVE_STATE,
} from '../src/testing/fakeNative';
import type {FakeEmitter} from '../src/testing/fakeNative';
import {pressByLabelAsync, textOf} from '../src/testing/render';

type Renderer = ReactTestRenderer.ReactTestRenderer;

let backHandlers: Array<() => boolean> = [];

beforeEach(() => {
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((
    _: string,
    h: () => boolean,
  ) => {
    backHandlers.push(h);
    return {
      remove: () => {
        backHandlers = backHandlers.filter(x => x !== h);
      },
    };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

async function mountShell(
  snapshot = IDLE_NATIVE_STATE,
): Promise<{renderer: Renderer; emitter: FakeEmitter}> {
  const emitter = createFakeEmitter();
  const hub = createEventHub(() => emitter);
  const native = createFakeModule();
  native.getState.mockResolvedValue(snapshot);
  let renderer!: Renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <P2PCallProvider native={native as unknown as P2PCallModule} hub={hub}>
        <AppShell />
      </P2PCallProvider>,
    );
  });
  return {renderer, emitter};
}

const emit = (fn: () => void) => ReactTestRenderer.act(async () => fn());
const pressBack = () => backHandlers[backHandlers.length - 1]();

describe('AppShell navigation', () => {
  it('walks ModeSelect -> Client -> back', async () => {
    const {renderer} = await mountShell();
    expect(textOf(renderer)).toContain('Local video call');
    await pressByLabelAsync(renderer, 'Join as client');
    expect(textOf(renderer)).toContain('Find hosts nearby');
    let handled = false;
    await ReactTestRenderer.act(async () => {
      handled = pressBack();
    });
    expect(handled).toBe(true);
    expect(textOf(renderer)).toContain('Local video call');
    // on the first screen back is left to Android
    expect(pressBack()).toBe(false);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('shows the incoming call over any screen, then returns with the end reason', async () => {
    const {renderer, emitter} = await mountShell();
    await pressByLabelAsync(renderer, 'Be the host');
    await emit(() => {
      emitter.emit('onIncomingCall', {callId: 'c1', from: 'Ravi'});
      emitter.emit('onCallState', {state: 'incoming_ringing', callId: 'c1'});
    });
    expect(textOf(renderer)).toContain('Incoming video call');
    // back must not silently dismiss a ringing call
    await ReactTestRenderer.act(async () => {
      expect(pressBack()).toBe(true);
    });
    expect(textOf(renderer)).toContain('Accept or reject the call first');

    await emit(() => {
      emitter.emit('onCallState', {state: 'connecting', callId: 'c1'});
      emitter.emit('onCallState', {state: 'active', callId: 'c1'});
    });
    expect(textOf(renderer)).toContain('End call');

    await emit(() => {
      emitter.emit('onCallState', {
        state: 'ended',
        callId: 'c1',
        reason: 'REMOTE_HANGUP',
      });
      emitter.emit('onCallState', {state: 'idle', callId: null});
    });
    const text = textOf(renderer);
    expect(text).toContain('Host'); // back on the Host screen, not a dead end
    expect(text).toContain('The other person ended the call.');
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('end-reason notice disappears after a while', async () => {
    jest.useFakeTimers();
    const {renderer, emitter} = await mountShell();
    await emit(() => {
      emitter.emit('onCallState', {
        state: 'ended',
        callId: 'c1',
        reason: 'NETWORK_LOST',
      });
      emitter.emit('onCallState', {state: 'idle', callId: null});
    });
    expect(textOf(renderer)).toContain('network connection was lost');
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(7000);
    });
    expect(textOf(renderer)).not.toContain('network connection was lost');
    ReactTestRenderer.act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it('call in progress takes over and back does not leave it', async () => {
    const {renderer} = await mountShell({
      ...IDLE_NATIVE_STATE,
      role: 'client',
      connection: 'connected',
      call: 'active',
      callId: 'c1',
      peerName: 'Pixel',
    });
    expect(textOf(renderer)).toContain('End call');
    await ReactTestRenderer.act(async () => {
      expect(pressBack()).toBe(true);
    });
    expect(textOf(renderer)).toContain('Use End call to hang up');
    ReactTestRenderer.act(() => renderer.unmount());
  });

  it('a session found by the first resync can be resumed from the mode screen', async () => {
    const {renderer} = await mountShell({
      ...IDLE_NATIVE_STATE,
      role: 'client',
      connection: 'connected',
    });
    await pressByLabelAsync(renderer, 'Return to session');
    expect(textOf(renderer)).toContain('Client');
    ReactTestRenderer.act(() => renderer.unmount());
  });
});
