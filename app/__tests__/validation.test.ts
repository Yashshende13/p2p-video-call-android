import {
  isValidIPv4,
  isValidRoomId,
  normalizeRoomId,
  parsePort,
  validateConnectForm,
} from '../src/utils/validation';

describe('validation', () => {
  it('accepts valid IPv4 and rejects invalid forms', () => {
    ['192.168.1.20', '10.0.0.1', '0.0.0.0', '255.255.255.255', ' 172.16.0.9 '].forEach(
      ip => expect(isValidIPv4(ip)).toBe(true),
    );
    [
      '',
      '256.1.1.1',
      '1.2.3',
      '1.2.3.4.5',
      '01.2.3.4',
      'a.b.c.d',
      '192.168.1.-1',
      '192.168.1.1:8765',
      'localhost',
    ].forEach(ip => expect(isValidIPv4(ip)).toBe(false));
  });

  it('parses ports 1-65535 only', () => {
    expect(parsePort('8765')).toBe(8765);
    expect(parsePort(' 1 ')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    ['0', '65536', '-1', '', 'abc', '80.5', '123456', '1e3'].forEach(v =>
      expect(parsePort(v)).toBeNull(),
    );
  });

  it('room id: 6 uppercase letters or digits', () => {
    expect(isValidRoomId('ABC123')).toBe(true);
    ['abc123', 'ABC12', 'ABC1234', 'ABC 12', 'ABC-12', ''].forEach(v =>
      expect(isValidRoomId(v)).toBe(false),
    );
    expect(normalizeRoomId(' abc123 ')).toBe('ABC123');
  });

  it('form validation normalizes and reports every bad field', () => {
    const good = validateConnectForm({ip: ' 192.168.1.5 ', port: '8765', roomId: 'abc123'});
    expect(good).toEqual({
      ok: true,
      value: {ip: '192.168.1.5', port: 8765, roomId: 'ABC123'},
    });
    const bad = validateConnectForm({ip: '1.1.1', port: '0', roomId: 'xy'});
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(Object.keys(bad.errors).sort()).toEqual(['ip', 'port', 'roomId']);
    }
  });
});
