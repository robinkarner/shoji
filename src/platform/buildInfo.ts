// Version, build number and state of this build for the account menu's version line (r13-k4, Auftrag runde13-kleinpaket Paket
// K4 requirements 1 and 2) – natively. Same base name and exports as buildInfo.web.ts.
// The build number is the binary's: iOS CFBundleVersion (`Constants.platform.ios.buildNumber`, null in Expo Go), Android the
// version code of app.json. No expo-application (a new dependency).
// The state comes from the build's environment: EXPO_PUBLIC_COMMIT (and EXPO_PUBLIC_BUILD_DATE) are set by the IPA workflow
// (patch ios-ipa-0.2.0.patch in docs/nachweise/runde13/r13-k4/, applied with the build 0.2.0 on Robin's word); babel-preset-expo
// writes them into the bundle, so they are spelled out in full here. Without them: „Stand unbekannt“.

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { type BuildStand, buildNumberText, standFromEnv } from '@/core/domain/versionLine';

/** app.json `version`. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '';

/** The binary's build number; undefined in Expo Go and without a value. */
export function appBuildNumber(): string | undefined {
  if (Platform.OS === 'ios') return buildNumberText(Constants.platform?.ios?.buildNumber);
  if (Platform.OS === 'android') return buildNumberText(Constants.expoConfig?.android?.versionCode);
  return undefined;
}

const STAND: BuildStand = standFromEnv(process.env.EXPO_PUBLIC_COMMIT, process.env.EXPO_PUBLIC_BUILD_DATE);

/** The state when it is known without asking (natively always). */
export function peekBuildStand(): BuildStand | null {
  return STAND;
}

/** The state of this build. */
export function loadBuildStand(): Promise<BuildStand> {
  return Promise.resolve(STAND);
}
