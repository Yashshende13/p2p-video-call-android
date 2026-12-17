import React from 'react';
import {requireNativeComponent} from 'react-native';
import type {StyleProp, ViewStyle} from 'react-native';

export interface P2PVideoViewProps {
  kind: 'local' | 'remote';
  /** Default: true for `local`, false for `remote`. */
  mirror?: boolean;
  /** Default: `cover`. */
  objectFit?: 'cover' | 'contain';
  /** Set on the small preview that is drawn over the remote view. */
  zOrderOverlay?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  importantForAccessibility?: 'auto' | 'yes' | 'no' | 'no-hide-descendants';
  testID?: string;
}

const NativeP2PVideoView =
  requireNativeComponent<P2PVideoViewProps>('P2PVideoView');

export function P2PVideoView(props: P2PVideoViewProps): React.JSX.Element {
  return <NativeP2PVideoView {...props} />;
}
