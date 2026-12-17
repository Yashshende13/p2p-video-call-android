import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text} from 'react-native';
import type {StyleProp, ViewStyle} from 'react-native';
import {radius, spacing, useTheme} from '../theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface Props {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'regular' | 'large';
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'regular',
  disabled = false,
  loading = false,
  accessibilityHint,
  testID,
  style,
}: Props): React.JSX.Element {
  const theme = useTheme();
  const inactive = disabled || loading;
  const palette = {
    primary: {bg: theme.primary, fg: theme.onPrimary, border: theme.primary},
    secondary: {bg: theme.surface, fg: theme.text, border: theme.border},
    danger: {bg: theme.danger, fg: theme.onDanger, border: theme.danger},
    ghost: {bg: 'transparent', fg: theme.primary, border: 'transparent'},
  }[variant];

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{disabled: inactive, busy: loading}}
      disabled={inactive}
      onPress={onPress}
      style={({pressed}) => [
        styles.base,
        size === 'large' && styles.large,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: inactive ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <Text
          style={[
            styles.label,
            size === 'large' && styles.labelLarge,
            {color: palette.fg},
          ]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  large: {minHeight: 64, borderRadius: radius.lg},
  label: {fontSize: 16, fontWeight: '600', textAlign: 'center'},
  labelLarge: {fontSize: 20},
});
