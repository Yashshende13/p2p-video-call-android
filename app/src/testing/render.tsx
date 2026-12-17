// Test helpers only. Nothing in the app imports this file.
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import type {ReactTestRenderer as Renderer} from 'react-test-renderer';
import {initialState} from '../state/callReducer';
import type {CallStoreState} from '../state/callReducer';
import {P2PCallContext} from '../state/P2PCallProvider';
import type {CallActions} from '../state/actions';

const mounted: Renderer[] = [];

export function ok<T>(value: T) {
  return Promise.resolve({ok: true as const, value});
}

export type FakeActions = {[K in keyof CallActions]: jest.Mock};

export function createFakeActions(): FakeActions {
  return {
    startServer: jest.fn(() =>
      ok({roomId: 'ABC123', port: 8765, hostName: 'Pixel', addresses: []}),
    ),
    stopServer: jest.fn(() => ok(undefined)),
    refreshAddresses: jest.fn(() => ok([])),
    startDiscovery: jest.fn(() => ok(undefined)),
    stopDiscovery: jest.fn(() => ok(undefined)),
    connect: jest.fn(() => ok(undefined)),
    disconnect: jest.fn(() => ok(undefined)),
    startCall: jest.fn(() => ok({callId: 'c1'})),
    acceptCall: jest.fn(() => ok(undefined)),
    rejectCall: jest.fn(() => ok(undefined)),
    endCall: jest.fn(() => ok(undefined)),
    switchCamera: jest.fn(() => ok({facing: 'back' as const})),
    toggleMicrophone: jest.fn(() => ok({enabled: false})),
    toggleCamera: jest.fn(() => ok({enabled: false})),
    setSpeakerphone: jest.fn((on: boolean) => ok(on)),
    resync: jest.fn(() => ok(undefined)),
    fetchDebugStats: jest.fn(() => Promise.resolve(null)),
    clearError: jest.fn(),
    dismissEndReason: jest.fn(),
    reportError: jest.fn(),
  };
}

export type StateOverrides = Partial<CallStoreState>;

export function makeState(overrides: StateOverrides = {}): CallStoreState {
  return {...initialState, ...overrides};
}

/** Renders `ui` inside a fixed context value (no native module needed). */
export function renderWithState(
  ui: React.ReactElement,
  overrides: StateOverrides = {},
  actions: FakeActions = createFakeActions(),
): {renderer: Renderer; actions: FakeActions} {
  let renderer!: Renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <P2PCallContext.Provider
        value={{
          state: makeState(overrides),
          actions: actions as CallActions,
          listenerCount: () => 3,
        }}>
        {ui}
      </P2PCallContext.Provider>,
    );
  });
  mounted.push(renderer);
  return {renderer, actions};
}

export function unmountAll(): void {
  mounted.splice(0).forEach(r => {
    ReactTestRenderer.act(() => r.unmount());
  });
}

/** All visible text in the tree, joined, for simple assertions. */
export function textOf(renderer: Renderer): string {
  const out: string[] = [];
  const walk = (node: ReactTestRenderer.ReactTestInstance | string) => {
    if (typeof node === 'string') {
      out.push(node);
      return;
    }
    node.children.forEach(walk);
  };
  walk(renderer.root);
  return out.join(' ');
}

export function findByLabel(renderer: Renderer, label: string) {
  return renderer.root.findAll(
    n => n.props.accessibilityLabel === label && typeof n.type === 'string',
  );
}

export function pressByLabel(renderer: Renderer, label: string): void {
  const nodes = renderer.root.findAll(
    n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function',
  );
  if (nodes.length === 0) {
    throw new Error(`No pressable with label "${label}"`);
  }
  ReactTestRenderer.act(() => {
    nodes[0].props.onPress();
  });
}

/** Number of rendered (host) elements carrying this testID. */
export function countByTestId(renderer: Renderer, testID: string): number {
  return renderer.root.findAll(
    n => n.props.testID === testID && typeof n.type === 'string',
  ).length;
}

/** Like pressByLabel, but waits for the async handler to settle. */
export async function pressByLabelAsync(
  renderer: Renderer,
  label: string,
): Promise<void> {
  const nodes = renderer.root.findAll(
    n =>
      n.props.accessibilityLabel === label &&
      typeof n.props.onPress === 'function',
  );
  if (nodes.length === 0) {
    throw new Error(`No pressable with label "${label}"`);
  }
  await ReactTestRenderer.act(async () => {
    nodes[0].props.onPress();
  });
}
