// The device's own colour scheme and the app's wish to the system (r14-fs, Auftrag 1.0.2 Teil A Paket FS, requirements 4 and 5;
// E1 „Die Wahl gilt auch für Bausteine des Systems“). Natively the choice reaches the system's own parts – keyboard, sheets,
// alerts – through Appearance.setColorScheme („Hell“ light, „Dunkel“ dark, „Wie das Gerät“ unspecified = the device's own
// again); iOS sets the windows' interface style, Android the night mode (AppCompatDelegate; the activity takes uiMode itself, it
// is not recreated). Such a wish also changes what Appearance and useColorScheme report – so the app never reads the device from
// them directly: this store keeps the device's own scheme apart (core/domain/themeChoice `nextDeviceScheme`: a report during a
// wish is its echo; a release waits up to RELEASE_SETTLE_MS for the system's answer) and resolveThemeName only ever gets that one.
// Web: react-native-web has no setColorScheme – the page's `color-scheme` carries the choice (useThemeColorMeta.web.ts) and every
// report (prefers-color-scheme) is the device's. One store for the whole app, read without React through getDeviceScheme.

import { useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';

import {
  type DeviceScheme,
  type DeviceSchemeEvent,
  type DeviceSchemeState,
  initialDeviceScheme,
  nextDeviceScheme,
  systemWishFor,
  type ThemeChoice,
} from '@/core/domain/themeChoice';

/**
 * How long a release (back to „Wie das Gerät“) waits for the system's report before it takes the system's scheme as the device's.
 * The report follows the release within a frame or two (the system applies it on the main thread and sends it at once); only a
 * device that meanwhile turned to the released scheme sends none – then the app shows the stale scheme this long.
 */
export const RELEASE_SETTLE_MS = 500;

/** Natively the system takes a wish; react-native-web has no setColorScheme. */
function canWish(): boolean {
  return Platform.OS !== 'web' && typeof Appearance.setColorScheme === 'function';
}

let state: DeviceSchemeState | null = null;
const listeners = new Set<() => void>();
let settleTimer: ReturnType<typeof setTimeout> | undefined;

/** The state, read once at the first use (before any wish: what Appearance reports then is the device's own). */
function current(): DeviceSchemeState {
  if (state) return state;
  state = initialDeviceScheme(Appearance.getColorScheme());
  Appearance.addChangeListener(({ colorScheme }) => dispatch({ kind: 'report', scheme: colorScheme }));
  return state;
}

function dispatch(event: DeviceSchemeEvent): void {
  const before = current();
  state = nextDeviceScheme(before, event);
  if (state.device !== before.device) for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  current();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The device's own scheme now (null = unknown), never the echo of the app's wish. */
export function getDeviceScheme(): DeviceScheme {
  return current().device;
}

/** The device's own scheme, re-rendering when it changes (the device switches, or a release finds it changed). */
export function useDeviceScheme(): DeviceScheme {
  return useSyncExternalStore(subscribe, getDeviceScheme, getDeviceScheme);
}

/**
 * Hand the choice to the system (natively; a no-op in the web and when the wish stands already). „Wie das Gerät“ releases the
 * wish; the device's scheme then comes with the system's report, or after RELEASE_SETTLE_MS from what the system reports.
 */
export function applyThemeChoice(choice: ThemeChoice | undefined): void {
  if (!canWish()) return;
  const wish = systemWishFor(choice);
  if (wish === current().wish) return;
  dispatch({ kind: 'wish', wish });
  clearTimeout(settleTimer);
  settleTimer = undefined;
  Appearance.setColorScheme(wish);
  if (wish === 'unspecified') {
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      dispatch({ kind: 'settled', scheme: Appearance.getColorScheme() });
    }, RELEASE_SETTLE_MS);
  }
}
