import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import type {Tone} from '../state/selectors';
import {radius, spacing, useTheme} from '../theme';
import {Button} from './Button';
import {toneColor} from './toneColor';

export interface BannerAction {
  label: string;
  onPress: () => void;
}

interface Props {
  message: string;
  title?: string;
  tone?: Tone;
  /** Shows a spinner (used while reconnecting). */
  busy?: boolean;
  actions?: BannerAction[];
  /** Renders on dark video: uses the translucent overlay palette. */
  onVideo?: boolean;
  testID?: string;
}

export function Banner({
  message,
  title,
  tone = 'info',
  busy = false,
  actions,
  onVideo = false,
  testID,
}: Props): React.JSX.Element {
  const theme = useTheme();
  const color = toneColor(theme, tone);
  const textColor = onVideo ? theme.onOverlay : theme.text;
  return (
    <View
      testID={testID}
      accessible={!actions?.length}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={title ? `${title}. ${message}` : message}
      style={[
        styles.banner,
        {
          backgroundColor: onVideo ? theme.overlay : theme.surface,
          borderColor: color,
        },
      ]}>
      <View style={styles.row}>
        {busy ? <ActivityIndicator color={color} /> : null}
        <View style={styles.texts}>
          {title ? (
            <Text style={[styles.title, {color: textColor}]}>{title}</Text>
          ) : null}
          <Text style={[styles.message, {color: textColor}]}>{message}</Text>
        </View>
      </View>
      {actions?.length ? (
        <View style={styles.actions}>
          {actions.map(a => (
            <Button
              key={a.label}
              label={a.label}
              variant="secondary"
              onPress={a.onPress}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  row: {flexDirection: 'row', alignItems: 'center', gap: spacing.md},
  texts: {flex: 1, gap: 2},
  title: {fontSize: 16, fontWeight: '700'},
  message: {fontSize: 15, lineHeight: 21},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm},
});
