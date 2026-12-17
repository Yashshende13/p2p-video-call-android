import {PermissionsAndroid, Platform} from 'react-native';
import {
  canStartCall,
  describePermissionIssue,
  isAudioOnly,
  toStatus,
} from '../src/permissions/permissionHelpers';
import type {CallPermissions} from '../src/permissions/permissionHelpers';
import {ensureCallPermissions} from '../src/permissions/usePermissions';

const P = PermissionsAndroid.PERMISSIONS;

describe('permission helpers (pure)', () => {
  it('maps results to a status', () => {
    expect(toStatus('granted')).toBe('granted');
    expect(toStatus('denied')).toBe('denied');
    expect(toStatus('never_ask_again')).toBe('never_ask_again');
    expect(toStatus(undefined)).toBe('denied');
    expect(toStatus('weird')).toBe('denied');
  });

  const cases: Array<[string, CallPermissions, boolean, boolean]> = [
    ['all granted', {mic: 'granted', camera: 'granted'}, true, false],
    ['camera denied => audio-only allowed', {mic: 'granted', camera: 'denied'}, true, true],
    ['camera never ask => audio-only allowed', {mic: 'granted', camera: 'never_ask_again'}, true, true],
    ['mic denied => blocked', {mic: 'denied', camera: 'granted'}, false, false],
    ['mic never ask => blocked', {mic: 'never_ask_again', camera: 'denied'}, false, false],
  ];
  it.each(cases)('%s', (_name, p, start, audioOnly) => {
    expect(canStartCall(p)).toBe(start);
    expect(isAudioOnly(p)).toBe(audioOnly);
  });

  it('explains a denied microphone as blocking with retry', () => {
    const issue = describePermissionIssue({mic: 'denied', camera: 'granted'});
    expect(issue?.severity).toBe('blocking');
    expect(issue?.canRetry).toBe(true);
    expect(issue?.needsSettings).toBe(false);
    expect(issue?.message).toMatch(/microphone/i);
  });

  it('sends a permanently denied microphone to Settings, without retry', () => {
    const issue = describePermissionIssue({mic: 'never_ask_again', camera: 'granted'});
    expect(issue?.canRetry).toBe(false);
    expect(issue?.needsSettings).toBe(true);
  });

  it('camera denied is only a notice about audio-only', () => {
    const issue = describePermissionIssue({mic: 'granted', camera: 'denied'});
    expect(issue?.severity).toBe('notice');
    expect(issue?.title).toMatch(/audio-only/i);
    expect(describePermissionIssue({mic: 'granted', camera: 'granted'})).toBeNull();
  });
});

describe('ensureCallPermissions', () => {
  const originalVersion = Platform.Version;
  const originalOS = Platform.OS;
  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(Platform, 'Version', {value: originalVersion, configurable: true});
    Object.defineProperty(Platform, 'OS', {value: originalOS, configurable: true});
  });

  function mockPlatform(version: number) {
    Object.defineProperty(Platform, 'Version', {value: version, configurable: true});
    Object.defineProperty(Platform, 'OS', {value: 'android', configurable: true});
  }

  it('does not prompt when everything is already granted', async () => {
    mockPlatform(30);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    const request = jest.spyOn(PermissionsAndroid, 'requestMultiple');
    await expect(ensureCallPermissions()).resolves.toEqual({
      mic: 'granted',
      camera: 'granted',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('requests only the missing ones and reports granted / denied', async () => {
    mockPlatform(30);
    jest
      .spyOn(PermissionsAndroid, 'check')
      .mockImplementation(async p => p === P.RECORD_AUDIO);
    const request = jest
      .spyOn(PermissionsAndroid, 'requestMultiple')
      .mockResolvedValue({[P.CAMERA]: 'denied'} as never);
    const result = await ensureCallPermissions();
    expect(request).toHaveBeenCalledWith([P.CAMERA]);
    expect(result).toEqual({mic: 'granted', camera: 'denied'});
  });

  it('reports never_ask_again for the microphone', async () => {
    mockPlatform(30);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [P.RECORD_AUDIO]: 'never_ask_again',
      [P.CAMERA]: 'granted',
    } as never);
    const result = await ensureCallPermissions();
    expect(result).toEqual({mic: 'never_ask_again', camera: 'granted'});
    expect(canStartCall(result)).toBe(false);
  });

  it('asks for POST_NOTIFICATIONS on Android 13+ but never reports it as a blocker', async () => {
    mockPlatform(34);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [P.RECORD_AUDIO]: 'granted',
      [P.CAMERA]: 'granted',
      [P.POST_NOTIFICATIONS]: 'denied',
    } as never);
    const result = await ensureCallPermissions();
    expect(request.mock.calls[0][0]).toContain(P.POST_NOTIFICATIONS);
    expect(result).toEqual({mic: 'granted', camera: 'granted'});
  });

  it('does not ask for POST_NOTIFICATIONS below Android 13', async () => {
    mockPlatform(32);
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [P.RECORD_AUDIO]: 'granted',
      [P.CAMERA]: 'granted',
    } as never);
    await ensureCallPermissions();
    expect(request.mock.calls[0][0]).not.toContain(P.POST_NOTIFICATIONS);
  });

  it('never throws: a failing request means denied', async () => {
    mockPlatform(30);
    jest.spyOn(PermissionsAndroid, 'check').mockRejectedValue(new Error('boom'));
    await expect(ensureCallPermissions()).resolves.toEqual({
      mic: 'denied',
      camera: 'denied',
    });
  });
});
