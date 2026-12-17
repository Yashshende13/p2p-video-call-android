import type {ErrorCode} from '../native/types';

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  PERMISSION_DENIED:
    'Microphone permission is needed for calls. Allow it in the permission prompt or in the app settings, then try again.',
  NOT_CONNECTED:
    'You are not connected to a host. Connect to a host first, then start the call.',
  WRONG_ROOM:
    'That room ID does not match the host. Check the 6-character code shown on the host phone.',
  ROOM_FULL:
    'This host already has a client connected. Ask the host to disconnect the other client first.',
  HOST_UNREACHABLE:
    'Could not reach the host. Make sure both phones are on the same Wi-Fi or hotspot and that the IP address and port are correct.',
  TIMEOUT:
    'The other phone did not answer in time. Check the connection and try again.',
  ALREADY_RUNNING: 'The server is already running.',
  PORT_IN_USE:
    'That port is already used by another app. Stop the other app or restart the phone network, then try again.',
  NO_CALL: 'There is no call to answer. It may have already ended.',
  BUSY: 'A call is already in progress.',
  BAD_STATE:
    'That action is not available right now. For the camera, check that camera permission is allowed.',
  INTERNAL: 'Something went wrong inside the app. Please try again.',
};

export interface AppError {
  code: ErrorCode;
  /** Plain-language sentence for the user. */
  message: string;
  /** Original native message, kept for logs and the debug panel only. */
  detail?: string;
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, value)
  );
}

export function userMessageFor(code: ErrorCode): string {
  return ERROR_MESSAGES[code];
}

/** Converts a rejected native promise (`{code, message}`) or any thrown value. */
export function normalizeError(error: unknown): AppError {
  if (typeof error === 'object' && error !== null) {
    const {code, message} = error as {code?: unknown; message?: unknown};
    const detail = typeof message === 'string' ? message : undefined;
    if (isErrorCode(code)) {
      return {code, message: userMessageFor(code), detail};
    }
    return {code: 'INTERNAL', message: userMessageFor('INTERNAL'), detail};
  }
  return {
    code: 'INTERNAL',
    message: userMessageFor('INTERNAL'),
    detail: typeof error === 'string' ? error : undefined,
  };
}
