import React, {useCallback, useEffect, useState} from 'react';
import {BackHandler, StatusBar, StyleSheet, View} from 'react-native';
import {Banner} from './components/Banner';
import {resolveScreen} from './navigation';
import type {Route} from './navigation';
import {CallScreen} from './screens/CallScreen';
import {ClientScreen} from './screens/ClientScreen';
import {HostScreen} from './screens/HostScreen';
import {IncomingCallScreen} from './screens/IncomingCallScreen';
import {ModeSelectScreen} from './screens/ModeSelectScreen';
import {useForegroundResync, useP2PCall} from './state/P2PCallProvider';
import {describeEndReason} from './state/selectors';
import {spacing, useTheme} from './theme';

const END_NOTICE_MS = 6000;

/** The tiny navigator: a stack of routes plus screens derived from call state. */
export function AppShell(): React.JSX.Element {
  const {state, actions} = useP2PCall();
  const theme = useTheme();
  const [stack, setStack] = useState<Route[]>(['mode']);
  const [hint, setHint] = useState<string | null>(null);
  const top = stack[stack.length - 1];
  const screen = resolveScreen(state, top);

  useForegroundResync(actions.resync);

  const {clearError} = actions;
  const push = useCallback(
    (route: Route) => {
      clearError();
      setStack(s => [...s, route]);
    },
    [clearError],
  );
  const pop = useCallback(() => {
    clearError();
    setStack(s => (s.length > 1 ? s.slice(0, -1) : s));
  }, [clearError]);

  // Hardware back: pop the stack; never leave a call or incoming call by accident.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (screen === 'call' || screen === 'incoming') {
          setHint(
            screen === 'call'
              ? 'Use End call to hang up.'
              : 'Accept or reject the call first.',
          );
          return true;
        }
        if (stack.length > 1) {
          pop();
          return true;
        }
        return false;
      },
    );
    return () => subscription.remove();
  }, [screen, stack.length, pop]);

  // Explain why the last call ended, then let the notice go away by itself.
  const endReason = state.call.endReason;
  const endDetail = state.call.endDetail;
  const {dismissEndReason} = actions;
  useEffect(() => {
    if (!endReason || screen === 'call') {
      return undefined;
    }
    const id = setTimeout(dismissEndReason, END_NOTICE_MS);
    return () => clearTimeout(id);
  }, [endReason, screen, dismissEndReason]);

  useEffect(() => {
    if (!hint) {
      return undefined;
    }
    const id = setTimeout(() => setHint(null), 3000);
    return () => clearTimeout(id);
  }, [hint]);

  // Stop showing the hint once the screen it applied to is gone.
  useEffect(() => {
    if (screen !== 'call' && screen !== 'incoming') {
      setHint(null);
    }
  }, [screen]);

  let content: React.JSX.Element;
  switch (screen) {
    case 'call':
      content = <CallScreen />;
      break;
    case 'incoming':
      content = <IncomingCallScreen />;
      break;
    case 'host':
      content = <HostScreen onBack={pop} />;
      break;
    case 'client':
      content = <ClientScreen onBack={pop} />;
      break;
    default:
      content = (
        <ModeSelectScreen
          onSelectHost={() => push('host')}
          onSelectClient={() => push('client')}
        />
      );
  }

  const ended =
    endReason && screen !== 'call' ? describeEndReason(endReason, endDetail) : null;

  return (
    <View style={[styles.root, {backgroundColor: theme.background}]}>
      <StatusBar
        barStyle={screen === 'call' || theme.dark ? 'light-content' : 'dark-content'}
        backgroundColor={screen === 'call' ? '#000000' : theme.background}
      />
      {content}
      {ended || hint ? (
        <View style={styles.toast} pointerEvents="box-none">
          <Banner
            testID="toast"
            tone={ended ? ended.tone : 'info'}
            message={ended ? ended.message : hint ?? ''}
            actions={
              ended ? [{label: 'Dismiss', onPress: dismissEndReason}] : undefined
            }
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  toast: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.lg,
  },
});
