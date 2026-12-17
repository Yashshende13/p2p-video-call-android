import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Banner} from '../components/Banner';
import {Button} from '../components/Button';
import {DebugPanel} from '../components/DebugPanel';
import {ErrorBanner} from '../components/ErrorBanner';
import {PermissionNotice} from '../components/PermissionNotice';
import {Screen} from '../components/Screen';
import {Section} from '../components/Section';
import {StatusChip} from '../components/StatusChip';
import {canStartCall} from '../permissions/permissionHelpers';
import {usePermissions} from '../permissions/usePermissions';
import {useP2PCall} from '../state/P2PCallProvider';
import {
  connectionStatus,
  describeConnectionFailure,
  isCallInProgress,
} from '../state/selectors';
import {spacing, useTheme} from '../theme';
import {confirmStopSession} from '../utils/confirm';
import {formatEndpoint, secondsUntil} from '../utils/format';
import {useNow} from '../utils/useNow';
import {DEFAULT_PORT, validateConnectForm} from '../utils/validation';
import type {ConnectFormErrors} from '../utils/validation';
import {TextField} from '../components/TextField';

interface Props {
  onBack: () => void;
}

// The Client screen is rebuilt when a call opens and closes. What the person typed is kept for the next time (memory only).
let rememberedForm = {ip: '', port: String(DEFAULT_PORT), roomId: ''};

export function ClientScreen({onBack}: Props): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const theme = useTheme();
  const {permissions, ensureCallPermissions, openSettings} = usePermissions();
  const [ip, setIp] = useState(rememberedForm.ip);
  const [port, setPort] = useState(rememberedForm.port);
  const [roomId, setRoomId] = useState(rememberedForm.roomId);
  const [errors, setErrors] = useState<ConnectFormErrors>({});
  const [calling, setCalling] = useState(false);

  const {connection} = state;
  const status = connectionStatus(state);
  const connected = connection.state === 'connected';
  const connecting = connection.state === 'connecting';
  const reconnecting = connection.state === 'reconnecting';
  const linked = connected || connecting || reconnecting;
  const now = useNow(reconnecting, 500);
  const retryIn = reconnecting
    ? secondsUntil(connection.nextRetryAt, now)
    : null;

  const connectTo = (host: string, hostPort: number, room: string) => {
    actions.connect(host, hostPort, room);
  };

  const submitManual = () => {
    const result = validateConnectForm({ip, port, roomId});
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setRoomId(result.value.roomId);
    rememberedForm = {ip: ip.trim(), port, roomId: result.value.roomId};
    connectTo(result.value.ip, result.value.port, result.value.roomId);
  };

  const call = async () => {
    setCalling(true);
    const granted = await ensureCallPermissions();
    if (canStartCall(granted)) {
      await actions.startCall();
    }
    setCalling(false);
  };

  const leave = () =>
    confirmStopSession(isCallInProgress(state.call.state), 'connection', () => {
      actions.disconnect();
    });

  return (
    <Screen title="Client" onBack={onBack} testID="screen-client">
      <StatusChip
        label={status.label}
        tone={status.tone}
        testID="client-status"
      />

      {reconnecting ? (
        <Banner
          testID="reconnect-banner"
          busy
          tone="warning"
          title="Connection lost"
          message={
            retryIn !== null
              ? `Trying again in ${retryIn} s. The app keeps retrying on its own.`
              : 'Trying to reconnect. The app keeps retrying on its own.'
          }
        />
      ) : null}
      {connection.state === 'failed' ? (
        <Banner
          testID="failed-banner"
          tone="danger"
          title="Could not connect"
          message={describeConnectionFailure(connection.detail)}
        />
      ) : null}

      <ErrorBanner />
      <PermissionNotice
        permissions={permissions}
        onRetry={call}
        onOpenSettings={openSettings}
      />

      {connected ? (
        <Section title="Connected">
          <Text style={{color: theme.text}}>
            {state.peerName
              ? `Connected to ${state.peerName}.`
              : 'Connected to the host.'}{' '}
            Start the call when you are ready.
          </Text>
          <Button
            label="Call"
            size="large"
            loading={calling}
            onPress={call}
            accessibilityHint="Rings the host phone"
          />
          <Button label="Disconnect" variant="secondary" onPress={leave} />
        </Section>
      ) : null}

      {linked && !connected ? (
        <Button label="Cancel" variant="secondary" onPress={leave} />
      ) : null}

      {!linked ? (
        <>
          <Section title="Find hosts nearby" testID="discovery-section">
            <Button
              label={state.discovering ? 'Stop searching' : 'Search for hosts'}
              variant={state.discovering ? 'secondary' : 'primary'}
              onPress={() =>
                state.discovering
                  ? actions.stopDiscovery()
                  : actions.startDiscovery()
              }
            />
            {state.discovering && state.hosts.length === 0 ? (
              <Text style={{color: theme.textMuted}}>
                Searching... If nothing appears, some networks block discovery.
                Use the manual form below.
              </Text>
            ) : null}
            {state.hosts.map(h => (
              <View
                key={h.roomId}
                style={[styles.host, {borderColor: theme.border}]}>
                <View style={styles.hostText}>
                  <Text style={[styles.hostName, {color: theme.text}]}>
                    {h.name}
                  </Text>
                  <Text style={{color: theme.textMuted}}>
                    {`Room ${h.roomId}`}
                  </Text>
                  <Text style={{color: theme.textMuted}}>
                    {formatEndpoint(h.host, h.port)}
                  </Text>
                </View>
                <Button
                  label={`Connect to ${h.name}`}
                  onPress={() => connectTo(h.host, h.port, h.roomId)}
                />
              </View>
            ))}
          </Section>

          <Section title="Connect manually" testID="manual-section">
            <TextField
              label="Host IP address"
              value={ip}
              onChangeText={setIp}
              error={errors.ip}
              placeholder="192.168.1.20"
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextField
              label="Port"
              value={port}
              onChangeText={setPort}
              error={errors.port}
              keyboardType="number-pad"
            />
            <TextField
              label="Room ID"
              value={roomId}
              onChangeText={t => setRoomId(t.toUpperCase())}
              error={errors.roomId}
              placeholder="ABC123"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={6}
            />
            <Button label="Connect" onPress={submitManual} />
          </Section>
        </>
      ) : null}

      <DebugPanel />
    </Screen>
  );
}

const styles = StyleSheet.create({
  host: {
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.md,
    gap: spacing.sm,
  },
  hostText: {gap: 2},
  hostName: {fontSize: 17, fontWeight: '700'},
});
