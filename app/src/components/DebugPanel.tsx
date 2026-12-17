import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {DebugStats} from '../native/types';
import {useP2PCall} from '../state/P2PCallProvider';
import {radius, spacing, useTheme} from '../theme';

export const DEBUG_POLL_MS = 2000;

export function formatDebugStats(
  stats: DebugStats,
): Array<{label: string; value: string}> {
  const yn = (v: boolean) => (v ? 'yes' : 'no');
  return [
    {label: 'Peer connections', value: String(stats.peerConnections)},
    {label: 'Video capturers', value: String(stats.videoCapturers)},
    {label: 'Video sources', value: String(stats.videoSources)},
    {label: 'Audio sources', value: String(stats.audioSources)},
    {label: 'Local video tracks', value: String(stats.localVideoTracks)},
    {label: 'Local audio tracks', value: String(stats.localAudioTracks)},
    {label: 'Remote video tracks', value: String(stats.remoteVideoTracks)},
    {label: 'Renderers', value: String(stats.renderers)},
    {label: 'Native event listeners', value: String(stats.nativeEventListeners)},
    {label: 'Socket open', value: yn(stats.socketOpen)},
    {label: 'Server running', value: yn(stats.serverRunning)},
    {label: 'Foreground service', value: yn(stats.foregroundService)},
    {label: 'Audio focus held', value: yn(stats.audioFocusHeld)},
    {label: 'Audio mode', value: stats.audioMode},
    {label: 'NSD registered', value: yn(stats.nsdRegistered)},
    {label: 'NSD discovering', value: yn(stats.nsdDiscovering)},
    {label: 'Multicast lock', value: yn(stats.multicastLock)},
    {label: 'Network callback', value: yn(stats.networkCallback)},
  ];
}

/**
 * Collapsible resource counters. Polls native only while expanded, so a closed
 * panel costs nothing. After a call ends every counter should be back to 0/no.
 */
export function DebugPanel(): React.JSX.Element {
  const {state, actions, listenerCount} = useP2PCall();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const {fetchDebugStats} = actions;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    fetchDebugStats();
    const id = setInterval(fetchDebugStats, DEBUG_POLL_MS);
    return () => clearInterval(id);
  }, [open, fetchDebugStats]);

  const rows = state.debugStats ? formatDebugStats(state.debugStats) : [];

  return (
    <View
      testID="debug-panel"
      style={[
        styles.panel,
        {backgroundColor: theme.surface, borderColor: theme.border},
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? 'Hide debug panel' : 'Show debug panel'}
        accessibilityState={{expanded: open}}
        onPress={() => setOpen(v => !v)}
        style={styles.header}>
        <Text style={[styles.title, {color: theme.text}]}>Debug</Text>
        <Text style={[styles.muted, {color: theme.textMuted}]}>
          {open ? 'Hide' : 'Show'}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.body}>
          <Row
            label="JS event listeners"
            value={String(listenerCount())}
            color={theme.text}
            muted={theme.textMuted}
          />
          {rows.length === 0 ? (
            <Text style={{color: theme.textMuted}}>Loading counters...</Text>
          ) : (
            rows.map(r => (
              <Row
                key={r.label}
                label={r.label}
                value={r.value}
                color={theme.text}
                muted={theme.textMuted}
              />
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

function Row({
  label,
  value,
  color,
  muted,
}: {
  label: string;
  value: string;
  color: string;
  muted: string;
}): React.JSX.Element {
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.rowLabel, {color: muted}]}>{label}</Text>
      <Text style={[styles.rowValue, {color}]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {borderWidth: 1, borderRadius: radius.md, overflow: 'hidden'},
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  title: {fontSize: 16, fontWeight: '700'},
  muted: {fontSize: 14},
  body: {paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: 4},
  row: {flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md},
  rowLabel: {fontSize: 13, flexShrink: 1},
  rowValue: {fontSize: 13, fontWeight: '700'},
});
