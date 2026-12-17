export type PermissionStatus = 'granted' | 'denied' | 'never_ask_again';

export interface CallPermissions {
  mic: PermissionStatus;
  camera: PermissionStatus;
}

/** Maps a PermissionsAndroid result (or anything unexpected) to a status. */
export function toStatus(result: unknown): PermissionStatus {
  if (result === 'granted') {
    return 'granted';
  }
  if (result === 'never_ask_again') {
    return 'never_ask_again';
  }
  return 'denied';
}

/** The microphone is required; without it no call can start or be accepted. */
export function canStartCall(p: CallPermissions): boolean {
  return p.mic === 'granted';
}

/** Camera denied but microphone granted: the call continues without video. */
export function isAudioOnly(p: CallPermissions): boolean {
  return p.mic === 'granted' && p.camera !== 'granted';
}

export interface PermissionIssue {
  severity: 'blocking' | 'notice';
  title: string;
  message: string;
  /** Show a "Try again" button (the system prompt can still appear). */
  canRetry: boolean;
  /** Only Settings can fix it ("Don't ask again" was chosen). */
  needsSettings: boolean;
}

export function describePermissionIssue(
  p: CallPermissions,
): PermissionIssue | null {
  if (p.mic !== 'granted') {
    const needsSettings = p.mic === 'never_ask_again';
    return {
      severity: 'blocking',
      title: 'Microphone access is required',
      message: needsSettings
        ? 'Calls need the microphone so the other person can hear you. Microphone access was turned off for this app. Open Settings, choose Permissions, and allow Microphone.'
        : 'Calls need the microphone so the other person can hear you. Allow microphone access to continue.',
      canRetry: !needsSettings,
      needsSettings,
    };
  }
  if (p.camera !== 'granted') {
    return {
      severity: 'notice',
      title: 'Audio-only call',
      message:
        'Camera access is off, so your video will not be sent. You can still talk, and you can allow the camera in Settings later.',
      canRetry: false,
      needsSettings: p.camera === 'never_ask_again',
    };
  }
  return null;
}
