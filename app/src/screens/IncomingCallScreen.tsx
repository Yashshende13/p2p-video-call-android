import React, {useState} from 'react';
import {SafeAreaView, StyleSheet, Text, View} from 'react-native';
import {Button} from '../components/Button';
import {ErrorBanner} from '../components/ErrorBanner';
import {PermissionNotice} from '../components/PermissionNotice';
import {canStartCall} from '../permissions/permissionHelpers';
import {usePermissions} from '../permissions/usePermissions';
import {useP2PCall} from '../state/P2PCallProvider';
import {spacing, useTheme} from '../theme';

export function IncomingCallScreen(): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const theme = useTheme();
  const {permissions, ensureCallPermissions, openSettings} = usePermissions();
  const [busy, setBusy] = useState(false);
  const caller = state.incoming?.from ?? 'Someone';

  const accept = async () => {
    setBusy(true);
    const granted = await ensureCallPermissions();
    // Without the microphone the call must not be accepted at all.
    if (canStartCall(granted)) {
      await actions.acceptCall();
    }
    setBusy(false);
  };

  const reject = async () => {
    setBusy(true);
    await actions.rejectCall();
    setBusy(false);
  };

  return (
    <SafeAreaView
      testID="screen-incoming"
      style={[styles.safe, {backgroundColor: theme.background}]}>
      <View style={styles.top}>
        <Text style={[styles.kicker, {color: theme.textMuted}]}>
          Incoming video call
        </Text>
        <Text
          accessibilityRole="header"
          style={[styles.caller, {color: theme.text}]}>
          {caller}
        </Text>
      </View>
      <View style={styles.middle}>
        <ErrorBanner />
        <PermissionNotice
          permissions={permissions}
          onRetry={accept}
          onOpenSettings={openSettings}
        />
      </View>
      <View style={styles.buttons}>
        <Button
          label="Reject"
          variant="danger"
          size="large"
          disabled={busy}
          onPress={reject}
          style={styles.flex}
          accessibilityHint={`Decline the call from ${caller}`}
        />
        <Button
          label="Accept"
          size="large"
          loading={busy}
          onPress={accept}
          style={styles.flex}
          accessibilityHint={`Answer the call from ${caller}`}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, padding: spacing.lg, justifyContent: 'space-between'},
  top: {alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl},
  kicker: {fontSize: 16},
  caller: {fontSize: 36, fontWeight: '800', textAlign: 'center'},
  middle: {gap: spacing.md},
  buttons: {flexDirection: 'row', gap: spacing.md, paddingBottom: spacing.md},
  flex: {flex: 1},
});
