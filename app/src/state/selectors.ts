import type {CallEndReason, CallState} from '../native/types';
import type {CallStoreState} from './callReducer';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface Status {
  label: string;
  tone: Tone;
}

const IN_CALL: readonly CallState[] = [
  'outgoing_ringing',
  'connecting',
  'active',
  'reconnecting',
];

/** True from the moment a call is placed or answered until it ends. */
export function isCallInProgress(state: CallState): boolean {
  return IN_CALL.includes(state);
}

export function connectionStatus(state: CallStoreState): Status {
  const {connection} = state;
  switch (connection.state) {
    case 'connecting':
      return {label: 'Connecting...', tone: 'info'};
    case 'connected':
      return {label: 'Connected', tone: 'success'};
    case 'reconnecting': {
      const attempt =
        connection.attempt !== null
          ? ` (attempt ${connection.attempt}${
              connection.maxAttempts !== null
                ? ` of ${connection.maxAttempts}`
                : ''
            })`
          : '';
      return {label: `Reconnecting${attempt}`, tone: 'warning'};
    }
    case 'disconnected':
      return {label: 'Disconnected', tone: 'neutral'};
    case 'failed':
      return {label: 'Connection failed', tone: 'danger'};
    default:
      return {label: 'Not connected', tone: 'neutral'};
  }
}

export function hostStatus(state: CallStoreState): Status {
  if (!state.serverRunning) {
    return {label: 'Server stopped', tone: 'neutral'};
  }
  if (isCallInProgress(state.call.state)) {
    return {label: 'In a call', tone: 'success'};
  }
  if (state.call.state === 'incoming_ringing') {
    return {label: 'Incoming call', tone: 'info'};
  }
  if (state.peer) {
    return {label: 'Client connected', tone: 'success'};
  }
  return {label: 'Waiting for a client', tone: 'info'};
}

export function callStatusText(state: CallState, peer: string): string {
  switch (state) {
    case 'outgoing_ringing':
      return `Calling ${peer}...`;
    case 'incoming_ringing':
      return `${peer} is calling...`;
    case 'connecting':
      return 'Connecting the call...';
    case 'reconnecting':
      return 'Reconnecting...';
    default:
      return '';
  }
}

/** Plain sentence for the `detail` of a failed connection (the native side sends short codes). */
export function describeConnectionFailure(detail?: string | null): string {
  switch (detail) {
    case 'RECONNECT_FAILED':
      return 'The connection was lost and could not be restored. Check that both phones are on the same Wi-Fi and that the host app is still open, then connect again.';
    case 'REJOIN_REFUSED':
      return 'The host no longer accepts this phone in the room. Ask the host for the current room ID and connect again.';
    case 'HOST_UNREACHABLE':
      return 'Could not reach the host. Make sure both phones are on the same Wi-Fi or hotspot and that the IP address and port are correct.';
    case 'TIMEOUT':
      return 'The host did not answer in time. Check the address and try again.';
    case 'WRONG_ROOM':
      return 'That room ID does not match the host. Check the 6-character code shown on the host phone.';
    case 'ROOM_FULL':
      return 'This host already has a client connected.';
    default:
      return 'The connection could not be restored. Check the Wi-Fi and connect again.';
  }
}

export function describeEndReason(
  reason: CallEndReason,
  detail?: string | null,
): {message: string; tone: Tone} {
  switch (reason) {
    case 'LOCAL_HANGUP':
      return {message: 'You ended the call.', tone: 'info'};
    case 'REMOTE_HANGUP':
      return {message: 'The other person ended the call.', tone: 'info'};
    case 'REJECTED':
      if (detail === 'NO_ANSWER') {
        return {message: 'The call was not answered.', tone: 'warning'};
      }
      return {message: 'The call was declined.', tone: 'warning'};
    case 'NETWORK_LOST':
      return {
        message:
          'The call ended because the network connection was lost. Check the Wi-Fi and try again.',
        tone: 'warning',
      };
    case 'PEER_LEFT':
      return {
        message: 'The other phone left the room, so the call ended.',
        tone: 'warning',
      };
    case 'HOST_STOPPED':
      return {
        message: 'The host stopped the server, so the call ended.',
        tone: 'warning',
      };
    case 'PERMISSION_DENIED':
      return {
        message:
          'The call could not start because microphone permission was denied.',
        tone: 'danger',
      };
    default:
      return {
        message: detail
          ? `The call ended because of an error: ${detail}`
          : 'The call ended because of an error.',
        tone: 'danger',
      };
  }
}
