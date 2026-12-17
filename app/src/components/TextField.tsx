import React from 'react';
import {StyleSheet, Text, TextInput, View} from 'react-native';
import type {TextInputProps} from 'react-native';
import {radius, spacing, useTheme} from '../theme';

interface Props extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
}

export function TextField({label, error, ...input}: Props): React.JSX.Element {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, {color: theme.text}]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={theme.textMuted}
        {...input}
        style={[
          styles.input,
          {
            color: theme.text,
            backgroundColor: theme.background,
            borderColor: error ? theme.danger : theme.border,
          },
        ]}
      />
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.error, {color: theme.danger}]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {gap: spacing.xs},
  label: {fontSize: 14, fontWeight: '600'},
  input: {
    minHeight: 48,
    borderWidth: 1.5,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  error: {fontSize: 13},
});
