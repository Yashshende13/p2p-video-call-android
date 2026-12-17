export const DEFAULT_PORT = 8765;
export const ROOM_ID_LENGTH = 6;

const IPV4 =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
// Assumption: room IDs use A-Z and 0-9 (the contract only says 6 characters).
const ROOM_ID = /^[A-Z0-9]{6}$/;

export function isValidIPv4(value: string): boolean {
  return IPV4.test(value.trim());
}

/** Returns the port number, or null when the text is not an integer 1-65535. */
export function parsePort(value: string): number | null {
  const text = value.trim();
  if (!/^\d{1,5}$/.test(text)) {
    return null;
  }
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : null;
}

export function normalizeRoomId(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidRoomId(value: string): boolean {
  return ROOM_ID.test(value);
}

export interface ConnectForm {
  ip: string;
  port: string;
  roomId: string;
}

export interface ConnectFormErrors {
  ip?: string;
  port?: string;
  roomId?: string;
}

export interface ValidatedConnect {
  ip: string;
  port: number;
  roomId: string;
}

export function validateConnectForm(
  form: ConnectForm,
): {ok: true; value: ValidatedConnect} | {ok: false; errors: ConnectFormErrors} {
  const errors: ConnectFormErrors = {};
  const ip = form.ip.trim();
  const port = parsePort(form.port);
  const roomId = normalizeRoomId(form.roomId);
  if (!isValidIPv4(ip)) {
    errors.ip = 'Enter an IPv4 address like 192.168.1.20.';
  }
  if (port === null) {
    errors.port = 'Enter a port between 1 and 65535.';
  }
  if (!isValidRoomId(roomId)) {
    errors.roomId = `Room ID must be ${ROOM_ID_LENGTH} letters or digits.`;
  }
  if (errors.ip || errors.port || errors.roomId || port === null) {
    return {ok: false, errors};
  }
  return {ok: true, value: {ip, port, roomId}};
}
