import {NativeModules} from 'react-native';
import type {P2PCallModule} from './types';

/**
 * Typed access to the Kotlin `P2PCall` module. Looked up on every call (not at
 * import time) so a missing module produces a readable error instead of a
 * crash while the bundle loads.
 */
export function getP2PCall(): P2PCallModule {
  const module = NativeModules.P2PCall as P2PCallModule | undefined;
  if (!module) {
    throw new Error(
      'The native P2PCall module is not available. This app only runs on Android builds that include the Kotlin P2PCall package.',
    );
  }
  return module;
}
