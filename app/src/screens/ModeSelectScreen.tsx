import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Button} from '../components/Button';
import {DebugPanel} from '../components/DebugPanel';
import {ErrorBanner} from '../components/ErrorBanner';
import {Screen} from '../components/Screen';
import {Section} from '../components/Section';
import {StatusChip} from '../components/StatusChip';
import {useP2PCall} from '../state/P2PCallProvider';
import {connectionStatus, isCallInProgress} from '../state/selectors';
import {spacing, useTheme} from '../theme';
import {confirmStopSession} from '../utils/confirm';

interface Props {
  onSelectHost: () => void;
  onSelectClient: () => void;
}

export function ModeSelectScreen({
  onSelectHost,
  onSelectClient,
}: Props): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const theme = useTheme();
  const hosting = state.role === 'host';
  const joined = state.role === 'client';
  const callActive = isCallInProgress(state.call.state);

  const stopSession = () =>
    confirmStopSession(callActive, hosting ? 'server' : 'connection', () => {
      if (hosting) {
        actions.stopServer();
      } else {
        actions.disconnect();
      }
    });

  return (
    <Screen title="Local video call" testID="screen-mode">
      <Text style={[styles.intro, {color: theme.textMuted}]}>
        Call another phone on the same Wi-Fi or hotspot. No internet or account
        is needed. One phone hosts, the other joins as a client.
      </Text>

      <ErrorBanner />

      {hosting || joined ? (
        <Section title="Session in progress" testID="session-card">
          {hosting ? (
            <Text style={{color: theme.text}}>
              {`Hosting room ${state.roomId ?? ''}`}
            </Text>
          ) : (
            <StatusChip
              label={connectionStatus(state).label}
              tone={connectionStatus(state).tone}
            />
          )}
          <View style={styles.row}>
            <Button
              label="Return to session"
              onPress={hosting ? onSelectHost : onSelectClient}
              style={styles.flex}
            />
            <Button
              label={hosting ? 'Stop server' : 'Disconnect'}
              variant="secondary"
              onPress={stopSession}
              style={styles.flex}
            />
          </View>
        </Section>
      ) : null}

      <Section title="Host">
        <Text style={{color: theme.textMuted}}>
          This phone starts a small server and shows a room ID. Choose this on
          the phone that will receive the call.
        </Text>
        <Button
          label="Be the host"
          size="large"
          onPress={onSelectHost}
          disabled={joined}
          accessibilityHint={
            joined ? 'Disconnect from the host first' : undefined
          }
        />
      </Section>

      <Section title="Client">
        <Text style={{color: theme.textMuted}}>
          This phone finds the host on the network (or you type its address) and
          places the call.
        </Text>
        <Button
          label="Join as client"
          size="large"
          variant="secondary"
          onPress={onSelectClient}
          disabled={hosting}
          accessibilityHint={hosting ? 'Stop the server first' : undefined}
        />
      </Section>

      <DebugPanel />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {fontSize: 16, lineHeight: 23},
  row: {flexDirection: 'row', gap: spacing.sm},
  flex: {flex: 1},
});
