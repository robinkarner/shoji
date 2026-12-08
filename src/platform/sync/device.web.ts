// What this device says about itself in `devices/<id>.json` (r13-s1 requirement 2) – browser: browser and system from the
// user agent, e.g. „Chrome · Windows“; the S2 page lets the person rename the device.

import Constants from 'expo-constants';

import type { SyncDeviceDescription } from './types';

export function describeDevice(): SyncDeviceDescription {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : /iPhone|iPad/.test(ua) ? 'iOS' : '';
  return { name: system ? `${browser} · ${system}` : browser, platform: 'web', appVersion: Constants.expoConfig?.version ?? '' };
}
