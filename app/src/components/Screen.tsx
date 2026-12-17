import React from 'react';
import {SafeAreaView, ScrollView, StyleSheet, Text, View} from 'react-native';
import {spacing, useTheme} from '../theme';
import {Button} from './Button';

interface Props {
  title: string;
  children: React.ReactNode;
  onBack?: () => void;
  testID?: string;
}

/** Scrollable page with a header. Keyboard taps stay live inside forms. */
export function Screen({
  title,
  children,
  onBack,
  testID,
}: Props): React.JSX.Element {
  const theme = useTheme();
  return (
    <SafeAreaView
      testID={testID}
      style={[styles.safe, {backgroundColor: theme.background}]}>
      <View style={styles.header}>
        {onBack ? (
          <Button
            label="Back"
            variant="ghost"
            onPress={onBack}
            accessibilityHint="Return to the previous screen"
          />
        ) : null}
        <Text
          accessibilityRole="header"
          style={[styles.title, {color: theme.text}]}>
          {title}
        </Text>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  title: {fontSize: 26, fontWeight: '800', flexShrink: 1},
  content: {padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl},
});
