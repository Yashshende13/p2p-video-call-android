import React from 'react';
import {AppShell} from './src/AppShell';
import {P2PCallProvider} from './src/state/P2PCallProvider';

function App(): React.JSX.Element {
  return (
    <P2PCallProvider>
      <AppShell />
    </P2PCallProvider>
  );
}

export default App;
