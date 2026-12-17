/**
 * @format
 */

import React from 'react';
import {DeviceEventEmitter, NativeModules} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import {eventHub} from '../src/native/events';
import {P2P_EVENT_NAMES} from '../src/native/events';
import {createFakeModule} from '../src/testing/fakeNative';
import {textOf} from '../src/testing/render';

const flush = () => ReactTestRenderer.act(async () => {});

describe('App', () => {
  const modules = NativeModules as Record<string, unknown>;

  afterEach(() => {
    delete modules.P2PCall;
  });

  it('renders correctly and releases every native listener on unmount', async () => {
    const fake = createFakeModule();
    modules.P2PCall = fake;
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
    });
    await flush();
    expect(textOf(renderer)).toContain('Local video call');
    expect(fake.getState).toHaveBeenCalledTimes(1);
    expect(eventHub.listenerCount()).toBe(P2P_EVENT_NAMES.length);

    // a real native event reaches the UI through the shared hub
    await ReactTestRenderer.act(async () => {
      DeviceEventEmitter.emit('onIncomingCall', {callId: 'c1', from: 'Ravi'});
      DeviceEventEmitter.emit('onCallState', {state: 'incoming_ringing', callId: 'c1'});
    });
    expect(textOf(renderer)).toContain('Incoming video call');
    expect(textOf(renderer)).toContain('Ravi');

    ReactTestRenderer.act(() => renderer.unmount());
    expect(eventHub.listenerCount()).toBe(0);
  });

  it('shows a readable error instead of crashing when the native module is missing', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
    });
    await flush();
    const text = textOf(renderer);
    expect(text).toContain('Local video call');
    expect(text).toContain('Something went wrong inside the app');
    ReactTestRenderer.act(() => renderer.unmount());
  });
});
