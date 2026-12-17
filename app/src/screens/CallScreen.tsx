import React from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {Banner} from '../components/Banner';
import {CallControlButton} from '../components/CallControlButton';
import {DebugPanel} from '../components/DebugPanel';
import {ErrorBanner} from '../components/ErrorBanner';
import {P2PVideoView} from '../native/P2PVideoView';
import {useP2PCall} from '../state/P2PCallProvider';
import {callStatusText} from '../state/selectors';
import {radius, spacing} from '../theme';
import {formatDuration} from '../utils/format';
import {useNow} from '../utils/useNow';

export function CallScreen(): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const {width} = useWindowDimensions();
  const {call, media, connection} = state;

  const peer = state.peerName ?? 'the other person';
  const inCall = call.state === 'active' || call.state === 'reconnecting';
  const reconnecting =
    call.state === 'reconnecting' || connection.state === 'reconnecting';
  const audioOnly = !state.cameraAvailable;
  const remoteCameraOff = inCall && !media.remote.camera;
  const remotePaused = inCall && media.remote.backgrounded;
  const remoteVideoVisible = inCall && !remoteCameraOff && !remotePaused;
  const localVideoVisible = state.cameraAvailable && media.local.camera;

  const now = useNow(inCall);
  const elapsed =
    call.activeSince !== null ? (now - call.activeSince) / 1000 : 0;
  const timer = formatDuration(elapsed);
  const statusText = callStatusText(call.state, peer);

  const previewWidth = Math.min(140, Math.round(width * 0.3));
  const previewHeight = Math.round(previewWidth * 1.4);

  return (
    <View testID="screen-call" style={styles.root}>
      <P2PVideoView
        kind="remote"
        objectFit="cover"
        style={StyleSheet.absoluteFill}
        importantForAccessibility="no"
      />
      {!remoteVideoVisible ? (
        <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
          <View
            style={styles.avatar}
            importantForAccessibility="no-hide-descendants">
            <Text style={styles.avatarText}>
              {peer.charAt(0).toUpperCase()}
            </Text>
          </View>
          {!inCall ? (
            <Text style={styles.placeholderText}>{statusText}</Text>
          ) : null}
        </View>
      ) : null}

      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <View style={styles.top} pointerEvents="box-none">
          <View style={styles.titleRow}>
            <Text
              accessibilityRole="header"
              style={styles.peerName}
              numberOfLines={1}>
              {state.peerName ?? 'Call'}
            </Text>
            {inCall ? (
              <Text
                testID="call-timer"
                accessibilityLabel={`Call time ${timer}`}
                style={styles.timer}>
                {timer}
              </Text>
            ) : null}
          </View>

          {reconnecting ? (
            <Banner
              testID="banner-reconnecting"
              onVideo
              busy
              tone="warning"
              title="Reconnecting"
              message="The connection dropped. Trying to restore the call."
            />
          ) : null}
          {!state.online ? (
            <Banner
              testID="banner-offline"
              onVideo
              tone="warning"
              message="This phone has no network. The call continues when it is back."
            />
          ) : null}
          {remotePaused ? (
            <Banner
              testID="banner-remote-background"
              onVideo
              message={`Camera paused: ${peer}'s app is in the background.`}
            />
          ) : null}
          {remoteCameraOff && !remotePaused ? (
            <Banner
              testID="banner-remote-camera-off"
              onVideo
              message={`${peer} turned their camera off.`}
            />
          ) : null}
          {state.audioInterrupted ? (
            <Banner
              testID="banner-audio-interrupted"
              onVideo
              tone="warning"
              title="Audio interrupted"
              message="Another app or a phone call is using the audio. Your microphone is paused until it ends."
            />
          ) : null}
          {audioOnly ? (
            <Banner
              testID="banner-audio-only"
              onVideo
              message="Audio-only call: this phone's camera is not available."
            />
          ) : null}
          <ErrorBanner />
          <ScrollView style={styles.debug}>
            <DebugPanel />
          </ScrollView>
        </View>

        <View style={styles.bottom} pointerEvents="box-none">
          <View
            style={[
              styles.previewSlot,
              {width: previewWidth, height: previewHeight},
            ]}>
            {localVideoVisible ? (
              <P2PVideoView
                kind="local"
                zOrderOverlay
                mirror={media.local.facing === 'front'}
                objectFit="cover"
                style={styles.preview}
                accessibilityLabel="Your camera preview"
              />
            ) : (
              <View
                testID="local-placeholder"
                accessible
                accessibilityLabel={
                  audioOnly ? 'Your camera is unavailable' : 'Your camera is off'
                }
                style={[styles.preview, styles.previewOff]}>
                <Text style={styles.previewOffText}>
                  {audioOnly ? 'No camera' : 'Camera off'}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.controls}>
            <CallControlButton
              testID="btn-mute"
              label={media.local.mic ? 'Mute' : 'Unmute'}
              active={!media.local.mic}
              disabled={!inCall}
              onPress={() => actions.toggleMicrophone()}
            />
            <CallControlButton
              testID="btn-camera"
              label={media.local.camera ? 'Stop video' : 'Start video'}
              active={!media.local.camera}
              disabled={!inCall || audioOnly}
              accessibilityHint={
                audioOnly ? 'Camera is not available on this call' : undefined
              }
              onPress={() => actions.toggleCamera()}
            />
            <CallControlButton
              testID="btn-switch"
              label="Flip camera"
              disabled={!inCall || audioOnly || !media.local.camera}
              onPress={() => actions.switchCamera()}
            />
            <CallControlButton
              testID="btn-speaker"
              label={state.speaker ? 'Speaker on' : 'Speaker off'}
              active={state.speaker}
              disabled={!inCall}
              onPress={() => actions.setSpeakerphone(!state.speaker)}
            />
            <CallControlButton
              testID="btn-end"
              label="End call"
              danger
              onPress={() => actions.endCall()}
            />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000000'},
  placeholder: {
    backgroundColor: '#10151F',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: '#2B3548',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {color: '#FFFFFF', fontSize: 48, fontWeight: '700'},
  placeholderText: {color: '#FFFFFF', fontSize: 18},
  overlay: {flex: 1, justifyContent: 'space-between'},
  top: {padding: spacing.md, gap: spacing.sm},
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  peerName: {color: '#FFFFFF', fontSize: 22, fontWeight: '800', flexShrink: 1},
  timer: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  debug: {maxHeight: 280},
  bottom: {padding: spacing.md, gap: spacing.md},
  previewSlot: {alignSelf: 'flex-end'},
  preview: {flex: 1, borderRadius: radius.md, overflow: 'hidden'},
  previewOff: {
    backgroundColor: '#1F2737',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewOffText: {color: '#FFFFFF', fontSize: 13},
  controls: {
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 64,
  },
});
