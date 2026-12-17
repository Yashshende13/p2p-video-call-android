import {useCallback, useEffect, useState} from 'react';
import {AppState, Linking, PermissionsAndroid, Platform} from 'react-native';
import type {Permission} from 'react-native';
import {toStatus} from './permissionHelpers';
import type {CallPermissions, PermissionStatus} from './permissionHelpers';

const {CAMERA, RECORD_AUDIO} = PermissionsAndroid.PERMISSIONS;

function notificationPermission(): Permission | null {
  // POST_NOTIFICATIONS only exists (and is only needed) on Android 13+.
  return Platform.OS === 'android' && Number(Platform.Version) >= 33
    ? PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    : null;
}

/**
 * Asks for whatever is still missing and reports the result. Never throws: any
 * failure is reported as "denied" so callers only deal with one shape.
 * The notification permission is requested in the same prompt but is optional
 * and not part of the result (it only makes the call notification visible).
 */
export async function ensureCallPermissions(): Promise<CallPermissions> {
  try {
    const wanted: Permission[] = [RECORD_AUDIO, CAMERA];
    const notifications = notificationPermission();
    if (notifications) {
      wanted.push(notifications);
    }
    const missing: Permission[] = [];
    const current: Partial<Record<Permission, PermissionStatus>> = {};
    for (const permission of wanted) {
      if (await PermissionsAndroid.check(permission)) {
        current[permission] = 'granted';
      } else {
        missing.push(permission);
      }
    }
    if (missing.length > 0) {
      const results = await PermissionsAndroid.requestMultiple(missing);
      for (const permission of missing) {
        current[permission] = toStatus(results[permission]);
      }
    }
    return {
      mic: current[RECORD_AUDIO] ?? 'denied',
      camera: current[CAMERA] ?? 'denied',
    };
  } catch {
    return {mic: 'denied', camera: 'denied'};
  }
}

export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Nothing else to try; the user can open Settings by hand.
  }
}

export interface UsePermissions {
  /** Last known result, or null before the first request/check. */
  permissions: CallPermissions | null;
  /** Requests what is missing, stores and returns the result. */
  ensureCallPermissions: () => Promise<CallPermissions>;
  openSettings: () => Promise<void>;
}

export function usePermissions(): UsePermissions {
  const [permissions, setPermissions] = useState<CallPermissions | null>(null);

  const ensure = useCallback(async () => {
    const result = await ensureCallPermissions();
    setPermissions(result);
    return result;
  }, []);

  // After the user comes back from Settings, drop a stale "denied" notice if
  // the permissions are now granted (a plain check never shows a prompt).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async next => {
      if (next !== 'active') {
        return;
      }
      try {
        const [mic, camera] = await Promise.all([
          PermissionsAndroid.check(RECORD_AUDIO),
          PermissionsAndroid.check(CAMERA),
        ]);
        setPermissions(prev =>
          prev === null
            ? prev
            : {
                mic: mic ? 'granted' : prev.mic,
                camera: camera ? 'granted' : prev.camera,
              },
        );
      } catch {
        // Keep the previous notice.
      }
    });
    return () => subscription.remove();
  }, []);

  return {
    permissions,
    ensureCallPermissions: ensure,
    openSettings: openAppSettings,
  };
}
