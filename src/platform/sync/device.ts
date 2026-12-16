// What this device says about itself in `devices/<id>.json` (r13-s1 requirement 2) – natively the kind of device; the S2 page
// lets the person rename it.

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { SyncDeviceDescription } from './types';

export function describeDevice(): SyncDeviceDescription {
  const name = Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : Platform.OS === 'android' ? 'Android' : Platform.OS;
  return { name, platform: Platform.OS, appVersion: Constants.expoConfig?.version ?? '' };
}
