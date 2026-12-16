// The app is in the foreground (r13-s3a A10: the change query runs only then): natively AppState „active“.

import { AppState } from 'react-native';

export function isForeground(): boolean {
  return AppState.currentState === 'active';
}
