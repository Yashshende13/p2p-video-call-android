import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {radius, spacing, useTheme} from '../theme';

interface Props {
  title: string;
  children: React.ReactNode;
  testID?: string;
}

export function Section({title, children, testID}: Props): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={[
        styles.section,
        {backgroundColor: theme.surface, borderColor: theme.border},
      ]}>
      <Text accessibilityRole="header" style={[styles.title, {color: theme.text}]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  title: {fontSize: 18, fontWeight: '700'},
});
