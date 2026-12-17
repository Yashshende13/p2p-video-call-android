import type {CallStoreState} from './state/callReducer';
import {isCallInProgress} from './state/selectors';

export type Route = 'mode' | 'host' | 'client';
export type Screen = Route | 'incoming' | 'call';

/**
 * The visible screen is derived from native state, so the user can never be
 * stranded: an incoming call or a call in progress always wins over whatever
 * screen was on top of the stack, and when it ends the stack top shows again.
 */
export function resolveScreen(state: CallStoreState, top: Route): Screen {
  const callState = state.call.state;
  if (isCallInProgress(callState)) {
    return 'call';
  }
  if (
    state.incoming !== null &&
    (callState === 'incoming_ringing' || callState === 'idle')
  ) {
    return 'incoming';
  }
  return top;
}
