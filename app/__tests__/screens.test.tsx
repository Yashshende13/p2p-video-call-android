import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {HostScreen} from '../src/screens/HostScreen';
import {ClientScreen} from '../src/screens/ClientScreen';
import {IncomingCallScreen} from '../src/screens/IncomingCallScreen';
import {CallScreen} from '../src/screens/CallScreen';
import {ModeSelectScreen} from '../src/screens/ModeSelectScreen';
import {DebugPanel, formatDebugStats} from '../src/components/DebugPanel';
import {initialState} from '../src/state/callReducer';
import type {CallStoreState} from '../src/state/callReducer';
import {
  countByTestId,
  findByLabel,
  pressByLabel,
  pressByLabelAsync,
  renderWithState,
  textOf,
  unmountAll,
} from '../src/testing/render';
import {ZERO_DEBUG_STATS} from '../src/testing/fakeNative';
import {PermissionsAndroid} from 'react-native';

afterEach(() => {
  unmountAll();
  jest.restoreAllMocks();
});

const server = {
  roomId: 'K7Q2XM',
  port: 8765,
  hostName: 'Pixel',
  addresses: [
    {ip: '192.168.1.5', iface: 'wlan0'},
    {ip: '192.168.43.1', iface: 'wlan1'},
  ],
};
const call = (
  state: CallStoreState['call']['state'],
): CallStoreState['call'] => ({
  ...initialState.call,
  state,
  callId: 'c1',
  activeSince: state === 'active' ? Date.now() - 65000 : null,
});
const connection = (
  state: CallStoreState['connection']['state'],
  extra: Partial<CallStoreState['connection']> = {},
): CallStoreState['connection'] => ({
  ...initialState.connection,
  state,
  ...extra,
});

describe('HostScreen', () => {
  const noop = () => {};

  it('idle: offers Start server and shows no room', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />);
    const text = textOf(renderer);
    expect(text).toContain('Server stopped');
    expect(findByLabel(renderer, 'Start server').length).toBeGreaterThan(0);
    expect(countByTestId(renderer, 'room-id')).toBe(0);
  });

  it('start button calls startServer', async () => {
    const {renderer, actions} = renderWithState(<HostScreen onBack={noop} />);
    await pressByLabelAsync(renderer, 'Start server');
    expect(actions.startServer).toHaveBeenCalledTimes(1);
  });

  it('running: big selectable room id, port, every ip:port with interface', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />, {
      serverRunning: true,
      server,
      role: 'host',
    });
    const room = renderer.root.findByProps({testID: 'room-id'});
    expect(room.props.selectable).toBe(true);
    expect(room.props.accessibilityLabel).toBe('Room ID K 7 Q 2 X M');
    const text = textOf(renderer);
    expect(text).toContain('K7Q2XM');
    expect(text).toContain('192.168.1.5:8765 (wlan0)');
    expect(text).toContain('192.168.43.1:8765 (wlan1)');
    expect(text).toContain('Port 8765');
    expect(text).toContain('Waiting for a client');
    expect(findByLabel(renderer, 'Stop server').length).toBeGreaterThan(0);
  });

  it('with a client: shows the client name and status', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />, {
      serverRunning: true,
      server,
      peer: {name: 'Ravi', resumed: false},
    });
    const text = textOf(renderer);
    expect(text).toContain('Ravi is connected');
    expect(text).toContain('Client connected');
  });

  it('stop server asks the server to stop when no call is active', async () => {
    const {renderer, actions} = renderWithState(<HostScreen onBack={noop} />, {
      serverRunning: true,
      server,
    });
    await pressByLabelAsync(renderer, 'Stop server');
    expect(actions.stopServer).toHaveBeenCalledTimes(1);
  });

  it('shows PORT_IN_USE as a readable error with a way out', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />, {
      lastError: {
        code: 'PORT_IN_USE',
        message: 'That port is already used by another app.',
      },
    });
    expect(textOf(renderer)).toContain('already used by another app');
    pressByLabel(renderer, 'Dismiss');
  });

  it('shows a server error reported by onServerState', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />, {
      serverError: 'Network interface went down',
    });
    expect(textOf(renderer)).toContain('Network interface went down');
  });

  it('warns when the network is offline while hosting', () => {
    const {renderer} = renderWithState(<HostScreen onBack={noop} />, {
      serverRunning: true,
      server: {...server, addresses: []},
      online: false,
    });
    const text = textOf(renderer);
    expect(text).toContain('No network');
    expect(text).toContain('No network address found');
  });
});

describe('ClientScreen', () => {
  const noop = () => {};

  it('idle: search + manual form with default port', () => {
    const {renderer} = renderWithState(<ClientScreen onBack={noop} />);
    expect(textOf(renderer)).toContain('Not connected');
    expect(findByLabel(renderer, 'Search for hosts').length).toBeGreaterThan(0);
    const port = renderer.root.findAll(
      n =>
        n.props.accessibilityLabel === 'Port' &&
        typeof n.props.value === 'string',
    )[0];
    expect(port.props.value).toBe('8765');
  });

  it('discovering: lists hosts with name, room, ip:port and a Connect button', () => {
    const {renderer, actions} = renderWithState(
      <ClientScreen onBack={noop} />,
      {
        discovering: true,
        hosts: [
          {name: 'Pixel', host: '192.168.1.5', port: 8765, roomId: 'K7Q2XM'},
        ],
      },
    );
    const text = textOf(renderer);
    expect(text).toContain('Pixel');
    expect(text).toContain('Room K7Q2XM');
    expect(text).toContain('192.168.1.5:8765');
    expect(findByLabel(renderer, 'Stop searching').length).toBeGreaterThan(0);
    pressByLabel(renderer, 'Connect to Pixel');
    expect(actions.connect).toHaveBeenCalledWith('192.168.1.5', 8765, 'K7Q2XM');
  });

  it('manual form: invalid input shows errors and does not connect', () => {
    const {renderer, actions} = renderWithState(<ClientScreen onBack={noop} />);
    pressByLabel(renderer, 'Connect');
    const text = textOf(renderer);
    expect(text).toContain('Enter an IPv4 address');
    expect(text).toContain('Room ID must be 6');
    expect(actions.connect).not.toHaveBeenCalled();
  });

  it('manual form: valid input connects with normalized values', () => {
    const {renderer, actions} = renderWithState(<ClientScreen onBack={noop} />);
    const input = (label: string) =>
      renderer.root.findAll(
        n =>
          n.props.accessibilityLabel === label &&
          typeof n.props.onChangeText === 'function',
      )[0];
    ReactTestRenderer.act(() => {
      input('Host IP address').props.onChangeText('192.168.1.5');
      input('Room ID').props.onChangeText('k7q2xm');
    });
    pressByLabel(renderer, 'Connect');
    expect(actions.connect).toHaveBeenCalledWith('192.168.1.5', 8765, 'K7Q2XM');
  });

  it('connected: shows Call and Disconnect, hides discovery and manual form', () => {
    const {renderer, actions} = renderWithState(
      <ClientScreen onBack={noop} />,
      {
        role: 'client',
        connection: connection('connected'),
        peerName: 'Pixel',
      },
    );
    expect(textOf(renderer)).toContain('Connected to Pixel');
    expect(findByLabel(renderer, 'Call').length).toBeGreaterThan(0);
    expect(countByTestId(renderer, 'manual-section')).toBe(0);
    pressByLabel(renderer, 'Disconnect');
    expect(actions.disconnect).toHaveBeenCalledTimes(1);
  });

  it('Call asks for permissions then starts the call', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    const {renderer, actions} = renderWithState(
      <ClientScreen onBack={noop} />,
      {
        role: 'client',
        connection: connection('connected'),
      },
    );
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Call' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.startCall).toHaveBeenCalledTimes(1);
  });

  it('Call with the microphone denied does not start and explains why', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.RECORD_AUDIO': 'never_ask_again',
      'android.permission.CAMERA': 'granted',
    } as never);
    const {renderer, actions} = renderWithState(
      <ClientScreen onBack={noop} />,
      {
        role: 'client',
        connection: connection('connected'),
      },
    );
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Call' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.startCall).not.toHaveBeenCalled();
    const text = textOf(renderer);
    expect(text).toContain('Microphone access is required');
    expect(findByLabel(renderer, 'Open settings').length).toBeGreaterThan(0);
  });

  it('reconnecting: attempt counter and retry countdown', () => {
    jest.spyOn(Date, 'now').mockReturnValue(10000);
    const {renderer} = renderWithState(<ClientScreen onBack={noop} />, {
      role: 'client',
      connection: connection('reconnecting', {
        attempt: 2,
        maxAttempts: 6,
        nextRetryAt: 14000,
      }),
    });
    const text = textOf(renderer);
    expect(text).toContain('Reconnecting (attempt 2 of 6)');
    expect(text).toContain('Trying again in 4 s');
  });

  it('failed: explains and offers the connect options again', () => {
    const {renderer} = renderWithState(<ClientScreen onBack={noop} />, {
      role: 'client',
      connection: connection('failed', {detail: 'RECONNECT_FAILED'}),
    });
    const text = textOf(renderer);
    expect(text).toContain('Connection failed');
    expect(text).toContain('same Wi-Fi');
    expect(countByTestId(renderer, 'manual-section')).toBe(1);
  });

  it('shows HOST_UNREACHABLE style errors', () => {
    const {renderer} = renderWithState(<ClientScreen onBack={noop} />, {
      lastError: {
        code: 'HOST_UNREACHABLE',
        message: 'Could not reach the host.',
      },
    });
    expect(textOf(renderer)).toContain('Could not reach the host.');
  });
});

describe('IncomingCallScreen', () => {
  const incoming = {callId: 'c1', from: 'Ravi'};
  const base = {
    incoming,
    call: call('incoming_ringing'),
    role: 'host' as const,
  };

  it('shows the caller with big Accept and Reject buttons', () => {
    const {renderer} = renderWithState(<IncomingCallScreen />, base);
    expect(textOf(renderer)).toContain('Ravi');
    expect(findByLabel(renderer, 'Accept').length).toBeGreaterThan(0);
    expect(findByLabel(renderer, 'Reject').length).toBeGreaterThan(0);
  });

  it('Reject calls rejectCall', async () => {
    const {renderer, actions} = renderWithState(<IncomingCallScreen />, base);
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Reject' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.rejectCall).toHaveBeenCalledTimes(1);
  });

  it('Accept with permissions granted accepts the call', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    const {renderer, actions} = renderWithState(<IncomingCallScreen />, base);
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Accept' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.acceptCall).toHaveBeenCalledTimes(1);
  });

  it('Accept with camera denied still accepts (audio-only) and says so', async () => {
    jest
      .spyOn(PermissionsAndroid, 'check')
      .mockImplementation(async p => p === 'android.permission.RECORD_AUDIO');
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.CAMERA': 'denied',
    } as never);
    const {renderer, actions} = renderWithState(<IncomingCallScreen />, base);
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Accept' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.acceptCall).toHaveBeenCalledTimes(1);
    expect(textOf(renderer)).toContain('Audio-only call');
  });

  it('Accept with the microphone denied does not accept and offers retry', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.RECORD_AUDIO': 'denied',
      'android.permission.CAMERA': 'denied',
    } as never);
    const {renderer, actions} = renderWithState(<IncomingCallScreen />, base);
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n => n.props.accessibilityLabel === 'Accept' && n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.acceptCall).not.toHaveBeenCalled();
    expect(textOf(renderer)).toContain('Microphone access is required');
    expect(findByLabel(renderer, 'Try again').length).toBeGreaterThan(0);
  });
});

describe('CallScreen', () => {
  const active = {
    role: 'client' as const,
    peerName: 'Pixel',
    call: call('active'),
    connection: connection('connected'),
  };
  // The Pressable is the first node with this testID that has accessibility state.
  const control = (
    renderer: ReactTestRenderer.ReactTestRenderer,
    id: string,
  ) => ({
    disabled: Boolean(
      renderer.root.findAll(
        n => n.props.testID === id && n.props.accessibilityState,
      )[0].props.accessibilityState.disabled,
    ),
  });

  it('active: remote and local views, timer, all controls enabled', () => {
    const {renderer} = renderWithState(<CallScreen />, active);
    const kinds = renderer.root
      .findAll(n => n.props.kind === 'remote' || n.props.kind === 'local')
      .map(n => n.props.kind);
    expect(new Set(kinds)).toEqual(new Set(['remote', 'local']));
    const local = renderer.root.findAll(n => n.props.kind === 'local')[0];
    expect(local.props.zOrderOverlay).toBe(true);
    expect(textOf(renderer)).toMatch(/01:0[5-9]/);
    ['btn-mute', 'btn-camera', 'btn-switch', 'btn-speaker', 'btn-end'].forEach(
      id => expect(control(renderer, id).disabled).toBe(false),
    );
    expect(countByTestId(renderer, 'banner-reconnecting')).toBe(0);
  });

  it('controls call the right actions', () => {
    const {renderer, actions} = renderWithState(<CallScreen />, active);
    pressByLabel(renderer, 'Mute');
    pressByLabel(renderer, 'Stop video');
    pressByLabel(renderer, 'Flip camera');
    pressByLabel(renderer, 'Speaker off');
    pressByLabel(renderer, 'End call');
    expect(actions.toggleMicrophone).toHaveBeenCalled();
    expect(actions.toggleCamera).toHaveBeenCalled();
    expect(actions.switchCamera).toHaveBeenCalled();
    expect(actions.setSpeakerphone).toHaveBeenCalledWith(true);
    expect(actions.endCall).toHaveBeenCalled();
  });

  it('reflects muted / camera off / speaker on in labels and placeholder', () => {
    const {renderer} = renderWithState(<CallScreen />, {
      ...active,
      speaker: true,
      media: {
        local: {mic: false, camera: false, facing: 'front'},
        remote: {mic: true, camera: true, backgrounded: false},
      },
    });
    expect(findByLabel(renderer, 'Unmute').length).toBeGreaterThan(0);
    expect(findByLabel(renderer, 'Start video').length).toBeGreaterThan(0);
    expect(findByLabel(renderer, 'Speaker on').length).toBeGreaterThan(0);
    expect(countByTestId(renderer, 'local-placeholder')).toBe(1);
    expect(renderer.root.findAll(n => n.props.kind === 'local')).toHaveLength(
      0,
    );
    expect(control(renderer, 'btn-switch').disabled).toBe(true);
  });

  it('reconnecting: banner with spinner, offline note, end still enabled', () => {
    const {renderer} = renderWithState(<CallScreen />, {
      ...active,
      call: call('reconnecting'),
      online: false,
    });
    expect(countByTestId(renderer, 'banner-reconnecting')).toBeGreaterThan(0);
    expect(countByTestId(renderer, 'banner-offline')).toBeGreaterThan(0);
    expect(control(renderer, 'btn-end').disabled).toBe(false);
  });

  it('remote camera off and remote app in background banners', () => {
    const off = renderWithState(<CallScreen />, {
      ...active,
      media: {
        local: {mic: true, camera: true, facing: 'front'},
        remote: {mic: true, camera: false, backgrounded: false},
      },
    });
    expect(textOf(off.renderer)).toContain('turned their camera off');
    const bg = renderWithState(<CallScreen />, {
      ...active,
      media: {
        local: {mic: true, camera: true, facing: 'front'},
        remote: {mic: true, camera: true, backgrounded: true},
      },
    });
    expect(textOf(bg.renderer)).toContain(
      "Camera paused: Pixel's app is in the background",
    );
  });

  it('audio interrupted banner', () => {
    const {renderer} = renderWithState(<CallScreen />, {
      ...active,
      audioInterrupted: true,
    });
    expect(textOf(renderer)).toContain('Audio interrupted');
  });

  it('audio-only mode: banner, camera controls disabled, mute still works', () => {
    const {renderer} = renderWithState(<CallScreen />, {
      ...active,
      cameraAvailable: false,
    });
    expect(textOf(renderer)).toContain('Audio-only call');
    expect(control(renderer, 'btn-camera').disabled).toBe(true);
    expect(control(renderer, 'btn-switch').disabled).toBe(true);
    expect(control(renderer, 'btn-mute').disabled).toBe(false);
  });

  it('while ringing only End call is enabled and the status is shown', () => {
    const {renderer} = renderWithState(<CallScreen />, {
      ...active,
      call: call('outgoing_ringing'),
    });
    expect(textOf(renderer)).toContain('Calling Pixel...');
    expect(control(renderer, 'btn-mute').disabled).toBe(true);
    expect(control(renderer, 'btn-end').disabled).toBe(false);
    expect(countByTestId(renderer, 'call-timer')).toBe(0);
  });
});

describe('ModeSelectScreen', () => {
  it('offers both modes when there is no session', () => {
    const onHost = jest.fn();
    const onClient = jest.fn();
    const {renderer} = renderWithState(
      <ModeSelectScreen onSelectHost={onHost} onSelectClient={onClient} />,
    );
    expect(countByTestId(renderer, 'session-card')).toBe(0);
    pressByLabel(renderer, 'Be the host');
    pressByLabel(renderer, 'Join as client');
    expect(onHost).toHaveBeenCalled();
    expect(onClient).toHaveBeenCalled();
  });

  it('shows the existing session and blocks the other mode', () => {
    const onHost = jest.fn();
    const {renderer, actions} = renderWithState(
      <ModeSelectScreen onSelectHost={onHost} onSelectClient={jest.fn()} />,
      {role: 'host', serverRunning: true, server, roomId: 'K7Q2XM'},
    );
    expect(textOf(renderer)).toContain('Hosting room K7Q2XM');
    const clientBtn = renderer.root.findAll(
      n =>
        n.props.accessibilityLabel === 'Join as client' &&
        n.props.accessibilityRole === 'button',
    )[0];
    expect(clientBtn.props.disabled).toBe(true);
    pressByLabel(renderer, 'Return to session');
    expect(onHost).toHaveBeenCalled();
    pressByLabel(renderer, 'Stop server');
    expect(actions.stopServer).toHaveBeenCalled();
  });
});

describe('DebugPanel', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('is collapsed by default and does not poll', () => {
    const {actions} = renderWithState(<DebugPanel />);
    jest.advanceTimersByTime(10000);
    expect(actions.fetchDebugStats).not.toHaveBeenCalled();
  });

  it('polls every 2 s while open, shows the JS listener count, stops when closed', async () => {
    const {renderer, actions} = renderWithState(<DebugPanel />, {
      debugStats: ZERO_DEBUG_STATS,
    });
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n =>
            n.props.accessibilityLabel === 'Show debug panel' &&
            n.props.onPress,
        )[0]
        .props.onPress();
    });
    expect(actions.fetchDebugStats).toHaveBeenCalledTimes(1);
    ReactTestRenderer.act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(actions.fetchDebugStats).toHaveBeenCalledTimes(3);
    expect(textOf(renderer)).toContain('JS event listeners');
    expect(
      findByLabel(renderer, 'JS event listeners: 3').length,
    ).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findAll(
          n =>
            n.props.accessibilityLabel === 'Hide debug panel' &&
            n.props.onPress,
        )[0]
        .props.onPress();
    });
    ReactTestRenderer.act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(actions.fetchDebugStats).toHaveBeenCalledTimes(3);
  });

  it('formats every counter', () => {
    const rows = formatDebugStats({
      ...ZERO_DEBUG_STATS,
      peerConnections: 1,
      socketOpen: true,
    });
    expect(rows).toHaveLength(18);
    expect(rows[0]).toEqual({label: 'Peer connections', value: '1'});
    expect(rows.find(r => r.label === 'Socket open')?.value).toBe('yes');
  });
});
