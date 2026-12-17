import React from 'react';
import {useP2PCall} from '../state/P2PCallProvider';
import {Banner} from './Banner';

/** Shows the last native error, if any, with a dismiss action. */
export function ErrorBanner(): React.JSX.Element | null {
  const {state, actions} = useP2PCall();
  if (!state.lastError) {
    return null;
  }
  return (
    <Banner
      testID="error-banner"
      tone="danger"
      title="Something needs attention"
      message={state.lastError.message}
      actions={[{label: 'Dismiss', onPress: actions.clearError}]}
    />
  );
}
