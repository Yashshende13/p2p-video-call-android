import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {Tone} from '../state/selectors';
import {radius, spacing, useTheme} from '../theme';
import {toneColor} from './toneColor';

interface Props {
  label: string;
  tone?: Tone;
  testID?: string;
}

export function StatusChip({
  label,
  tone = 'neutral',
  testID,
}: Props): React.JSX.Element {
  const theme = useTheme();
  const color = toneColor(theme, tone);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Status: ${label}`}
      accessibilityLiveRegion="polite"
      style={[styles.chip, {borderColor: color, backgroundColor: theme.surface}]}>
      <View style={[styles.dot, {backgroundColor: color}]} />
      <Text style={[styles.text, {color: theme.text}]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  dot: {width: 10, height: 10, borderRadius: 5},
  text: {fontSize: 15, fontWeight: '600', flexShrink: 1},
});
