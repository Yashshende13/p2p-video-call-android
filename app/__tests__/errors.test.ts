import {
  ERROR_MESSAGES,
  isErrorCode,
  normalizeError,
} from '../src/state/errors';
import type {ErrorCode} from '../src/native/types';

const ALL_CODES: ErrorCode[] = [
  'PERMISSION_DENIED',
  'NOT_CONNECTED',
  'WRONG_ROOM',
  'ROOM_FULL',
  'HOST_UNREACHABLE',
  'TIMEOUT',
  'ALREADY_RUNNING',
  'PORT_IN_USE',
  'NO_CALL',
  'BUSY',
  'BAD_STATE',
  'INTERNAL',
];

describe('error mapping', () => {
  it('has a clear sentence for every ErrorCode', () => {
    expect(Object.keys(ERROR_MESSAGES).sort()).toEqual([...ALL_CODES].sort());
    ALL_CODES.forEach(code => {
      const text = ERROR_MESSAGES[code];
      expect(text.length).toBeGreaterThan(15);
      expect(text).toMatch(/[.]$/);
      expect(text).not.toContain(code);
    });
  });

  it.each(ALL_CODES)('maps a rejected {code: %s, message}', code => {
    const result = normalizeError({code, message: 'native text'});
    expect(result.code).toBe(code);
    expect(result.message).toBe(ERROR_MESSAGES[code]);
    expect(result.detail).toBe('native text');
  });

  it('unknown code, Error instances, strings and nullish become INTERNAL', () => {
    expect(normalizeError({code: 'WAT', message: 'm'}).code).toBe('INTERNAL');
    const fromError = normalizeError(new Error('bridge down'));
    expect(fromError.code).toBe('INTERNAL');
    expect(fromError.detail).toBe('bridge down');
    expect(normalizeError('oops').detail).toBe('oops');
    expect(normalizeError(undefined).code).toBe('INTERNAL');
    expect(normalizeError(null).code).toBe('INTERNAL');
  });

  it('isErrorCode rejects inherited property names', () => {
    expect(isErrorCode('BUSY')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});
