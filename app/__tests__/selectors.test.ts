import {resolveScreen} from '../src/navigation';
import {initialState} from '../src/state/callReducer';
import type {CallStoreState} from '../src/state/callReducer';
import {
  callStatusText,
  connectionStatus,
  describeConnectionFailure,
  describeEndReason,
  hostStatus,
  isCallInProgress,
} from '../src/state/selectors';
import type {CallEndReason} from '../src/native/types';
import {
  describeAddress,
  formatDuration,
  secondsUntil,
} from '../src/utils/format';

const withState = (p: Partial<CallStoreState>): CallStoreState => ({
  ...initialState,
  ...p,
});

describe('selectors', () => {
  it('isCallInProgress', () => {
    expect(isCallInProgress('active')).toBe(true);
    expect(isCallInProgress('reconnecting')).toBe(true);
    expect(isCallInProgress('outgoing_ringing')).toBe(true);
    expect(isCallInProgress('idle')).toBe(false);
    expect(isCallInProgress('ended')).toBe(false);
    expect(isCallInProgress('incoming_ringing')).toBe(false);
  });

  it('connection status labels with attempt counter', () => {
    expect(connectionStatus(withState({})).label).toBe('Not connected');
    const re = connectionStatus(
      withState({
        connection: {
          state: 'reconnecting',
          detail: null,
          attempt: 2,
          maxAttempts: 6,
          nextRetryAt: null,
        },
      }),
    );
    expect(re).toEqual({
      label: 'Reconnecting (attempt 2 of 6)',
      tone: 'warning',
    });
    expect(
      connectionStatus(
        withState({connection: {...initialState.connection, state: 'failed'}}),
      ).tone,
    ).toBe('danger');
  });

  it('host status', () => {
    expect(hostStatus(withState({})).label).toBe('Server stopped');
    expect(hostStatus(withState({serverRunning: true})).label).toBe(
      'Waiting for a client',
    );
    expect(
      hostStatus(
        withState({serverRunning: true, peer: {name: 'A', resumed: false}}),
      ).label,
    ).toBe('Client connected');
    expect(
      hostStatus(
        withState({
          serverRunning: true,
          call: {...initialState.call, state: 'active'},
        }),
      ).label,
    ).toBe('In a call');
  });

  it('call status text', () => {
    expect(callStatusText('outgoing_ringing', 'Anu')).toBe('Calling Anu...');
    expect(callStatusText('active', 'Anu')).toBe('');
  });

  it('every end reason has a plain-words message', () => {
    const reasons: CallEndReason[] = [
      'LOCAL_HANGUP',
      'REMOTE_HANGUP',
      'REJECTED',
      'NETWORK_LOST',
      'PEER_LEFT',
      'HOST_STOPPED',
      'PERMISSION_DENIED',
      'ERROR',
    ];
    const messages = reasons.map(r => describeEndReason(r).message);
    expect(new Set(messages).size).toBe(reasons.length);
    messages.forEach(m => expect(m).not.toMatch(/[A-Z]{4,}_[A-Z]/));
    expect(describeEndReason('ERROR', 'camera busy').message).toContain(
      'camera busy',
    );
  });
});

describe('formatting', () => {
  it('formatDuration', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(75.9)).toBe('01:15');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(-5)).toBe('00:00');
  });
  it('secondsUntil rounds up and never goes negative', () => {
    expect(secondsUntil(null, 0)).toBeNull();
    expect(secondsUntil(2500, 1000)).toBe(2);
    expect(secondsUntil(1001, 1000)).toBe(1);
    expect(secondsUntil(500, 1000)).toBe(0);
  });
  it('describeAddress shows ip:port and the interface', () => {
    expect(describeAddress({ip: '192.168.43.1', iface: 'wlan1'}, 8765)).toBe(
      '192.168.43.1:8765 (wlan1)',
    );
  });
});

describe('resolveScreen', () => {
  it('shows the stack top when idle', () => {
    expect(resolveScreen(withState({}), 'client')).toBe('client');
  });
  it('an incoming call wins over any screen', () => {
    const s = withState({
      incoming: {callId: 'c', from: 'R'},
      call: {...initialState.call, state: 'incoming_ringing'},
    });
    expect(resolveScreen(s, 'mode')).toBe('incoming');
    expect(resolveScreen(s, 'host')).toBe('incoming');
  });
  it('shows the call screen for every in-call state and goes back after it ends', () => {
    (
      ['outgoing_ringing', 'connecting', 'active', 'reconnecting'] as const
    ).forEach(c => {
      const s = withState({call: {...initialState.call, state: c}});
      expect(resolveScreen(s, 'client')).toBe('call');
    });
    const ended = withState({call: {...initialState.call, state: 'ended'}});
    expect(resolveScreen(ended, 'client')).toBe('client');
  });
  it('a stale incoming call after the call ended does not trap the user', () => {
    const s = withState({
      incoming: {callId: 'c', from: 'R'},
      call: {...initialState.call, state: 'ended'},
    });
    expect(resolveScreen(s, 'host')).toBe('host');
  });
});

describe('plain-language text for new situations', () => {
  it('says "not answered" for a call nobody picked up, "declined" for a real rejection', () => {
    expect(describeEndReason('REJECTED', 'NO_ANSWER').message).toBe(
      'The call was not answered.',
    );
    expect(describeEndReason('REJECTED').message).toBe(
      'The call was declined.',
    );
  });

  it('turns native failure codes into sentences, never a raw code', () => {
    for (const code of [
      'RECONNECT_FAILED',
      'REJOIN_REFUSED',
      'HOST_UNREACHABLE',
      'TIMEOUT',
      'WRONG_ROOM',
      'ROOM_FULL',
      'SOMETHING_NEW',
      undefined,
    ]) {
      const text = describeConnectionFailure(code);
      expect(text.length).toBeGreaterThan(30);
      expect(text).not.toMatch(/^[A-Z_]+$/);
    }
    expect(describeConnectionFailure('RECONNECT_FAILED')).toContain(
      'same Wi-Fi',
    );
  });
});
