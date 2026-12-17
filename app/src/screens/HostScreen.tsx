import React, {useState} from 'react';
import {StyleSheet, Text} from 'react-native';
import {Banner} from '../components/Banner';
import {Button} from '../components/Button';
import {DebugPanel} from '../components/DebugPanel';
import {ErrorBanner} from '../components/ErrorBanner';
import {Screen} from '../components/Screen';
import {Section} from '../components/Section';
import {StatusChip} from '../components/StatusChip';
import {useP2PCall} from '../state/P2PCallProvider';
import {hostStatus, isCallInProgress} from '../state/selectors';
import {spacing, useTheme} from '../theme';
import {confirmStopSession} from '../utils/confirm';
import {describeAddress} from '../utils/format';

interface Props {
  onBack: () => void;
}

export function HostScreen({onBack}: Props): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const status = hostStatus(state);
  const {server} = state;

  const toggleServer = async () => {
    if (state.serverRunning) {
      confirmStopSession(isCallInProgress(state.call.state), 'server', () => {
        setBusy(true);
        actions.stopServer().finally(() => setBusy(false));
      });
      return;
    }
    setBusy(true);
    await actions.startServer();
    setBusy(false);
  };

  return (
    <Screen title="Host" onBack={onBack} testID="screen-host">
      <StatusChip label={status.label} tone={status.tone} testID="host-status" />

      <ErrorBanner />
      {state.serverError ? (
        <Banner
          testID="server-error"
          tone="danger"
          title="The server stopped"
          message={state.serverError}
        />
      ) : null}
      {state.serverRunning && !state.online ? (
        <Banner
          tone="warning"
          title="No network"
          message="This phone is not on a network right now. Connect to Wi-Fi or turn on the hotspot so the other phone can reach you."
        />
      ) : null}

      <Button
        label={state.serverRunning ? 'Stop server' : 'Start server'}
        variant={state.serverRunning ? 'danger' : 'primary'}
        size="large"
        loading={busy}
        onPress={toggleServer}
      />

      {state.serverRunning && server ? (
        <>
          <Section title="Room ID" testID="room-section">
            <Text
              selectable
              testID="room-id"
              accessibilityLabel={`Room ID ${server.roomId.split('').join(' ')}`}
              style={[styles.roomId, {color: theme.text}]}>
              {server.roomId}
            </Text>
            <Text style={{color: theme.textMuted}}>
              Tell the other person this code. Touch and hold it to copy.
            </Text>
          </Section>

          <Section title="Addresses to connect to" testID="address-section">
            {server.addresses.length === 0 ? (
              <Text style={{color: theme.textMuted}}>
                No network address found. Join a Wi-Fi network or turn on the
                hotspot.
              </Text>
            ) : (
              server.addresses.map(a => (
                <Text
                  selectable
                  key={`${a.iface}-${a.ip}`}
                  style={[styles.address, {color: theme.text}]}>
                  {describeAddress(a, server.port)}
                </Text>
              ))
            )}
            <Text style={{color: theme.textMuted}}>
              {`Port ${server.port}. Both phones must be on the same network.`}
            </Text>
          </Section>

          <Section title="Client">
            <Text testID="peer-text" style={[styles.peer, {color: theme.text}]}>
              {state.peer
                ? `${state.peer.name ?? 'A client'} is connected`
                : 'Waiting for a client'}
            </Text>
          </Section>
        </>
      ) : null}

      <DebugPanel />
    </Screen>
  );
}

const styles = StyleSheet.create({
  roomId: {
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: spacing.sm,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  address: {fontSize: 17, fontWeight: '600'},
  peer: {fontSize: 17},
});
