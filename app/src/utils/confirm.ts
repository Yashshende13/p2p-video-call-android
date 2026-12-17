import {Alert} from 'react-native';

/** Asks before stopping a session that has a call in progress. */
export function confirmStopSession(
  callInProgress: boolean,
  what: 'server' | 'connection',
  onConfirm: () => void,
): void {
  if (!callInProgress) {
    onConfirm();
    return;
  }
  Alert.alert(
    what === 'server' ? 'Stop server?' : 'Disconnect?',
    'A call is in progress. Stopping now will end it for both people.',
    [
      {text: 'Keep going', style: 'cancel'},
      {
        text: what === 'server' ? 'Stop server' : 'Disconnect',
        style: 'destructive',
        onPress: onConfirm,
      },
    ],
  );
}
