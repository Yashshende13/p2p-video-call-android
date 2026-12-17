import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {radius, spacing, useTheme} from '../theme';

interface Props {
  label: string;
  onPress: () => void;
  /** Visually highlighted (for example "muted" is on). */
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  testID?: string;
}

export function CallControlButton({
  label,
  onPress,
  active = false,
  danger = false,
  disabled = false,
  accessibilityHint,
  testID,
}: Props): React.JSX.Element {
  const theme = useTheme();
  const bg = danger ? theme.danger : active ? '#FFFFFF' : 'rgba(255,255,255,0.18)';
  const fg = danger ? theme.onDanger : active ? '#10151F' : '#FFFFFF';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{disabled, selected: active}}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, {backgroundColor: bg}, disabled && styles.disabled]}>
      <Text style={[styles.label, {color: fg}]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flex: 1,
    minHeight: 56,
    minWidth: 56,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {opacity: 0.4},
  label: {fontSize: 13, fontWeight: '700', textAlign: 'center'},
});
