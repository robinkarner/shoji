// The colour scheme (r14-fs, Auftrag 1.0.2 Teil A Paket FS, E1; Robin N214-17 „ob der Standard nicht immer Dark Mode sein sollte
// und ob man die Systemeigenschaften überhaupt haben will“): the device-local choice `theme` – „Wie das Gerät“ (`auto`, the
// default), „Hell“ (`lite`), „Dunkel“ (`deep`) – and what follows from it: the palette the app draws, the wish the app hands the
// system (natively keyboard, sheets, alerts follow it; `auto` gives the choice back to the device) and the device's own scheme
// while that wish stands. A wish to the system also changes what the system reports (iOS: the windows' interface style; Android:
// the night mode), so the reports during a wish are its echo, never the device: `nextDeviceScheme` keeps the device's scheme apart
// and `resolveThemeName` only ever gets that one – the choice never feeds back on itself.
// Pure TypeScript with strings (no react-native, no store); the UI layer (src/ui/theme/deviceScheme.ts) talks to the system.

import type { Settings } from './types';

/** The stored choice (Settings.theme, device-local; the stored values stay `auto`, `lite`, `deep`). */
export type ThemeChoice = Settings['theme'];
/** The palette the app draws (tokens: `PALETTES.deep`, `PALETTES.lite`). */
export type ResolvedTheme = 'deep' | 'lite';
/** What the device itself shows; null = unknown (no report yet). */
export type DeviceScheme = 'light' | 'dark' | null;
/** The wish the app hands the system (React Native's Appearance.setColorScheme); `unspecified` = the device decides. */
export type SystemWish = 'light' | 'dark' | 'unspecified';

/** The order of the choice in the settings and the account menu. */
export const THEME_CHOICES: readonly ThemeChoice[] = ['auto', 'lite', 'deep'];

/**
 * The words of the choice (requirement 2): „Wie das Gerät“ instead of „System“; the accessibility name always „Darstellung: …“
 * (in the settings as in the account menu, where the segments show only their symbols).
 */
export const THEME_WORDS: Record<ThemeChoice, { label: string; a11y: string }> = {
  auto: { label: 'Wie das Gerät', a11y: 'Darstellung: wie das Gerät' },
  lite: { label: 'Hell', a11y: 'Darstellung: Hell' },
  deep: { label: 'Dunkel', a11y: 'Darstellung: Dunkel' },
};

/** A report of the system as a device scheme: `light` or `dark`, anything else (`unspecified`, null, missing) unknown. */
export function deviceSchemeOf(reported: unknown): DeviceScheme {
  return reported === 'light' || reported === 'dark' ? reported : null;
}

/** The palette for the choice and the device's own scheme: `lite`/`deep` win, `auto` (and a missing choice) follows the device, light when unknown. */
export function resolveThemeName(choice: ThemeChoice | null | undefined, device: string | null | undefined): ResolvedTheme {
  if (choice === 'deep' || choice === 'lite') return choice;
  return device === 'dark' ? 'deep' : 'lite';
}

/** The wish to the system for a choice: Hell → light, Dunkel → dark, „Wie das Gerät“ → unspecified (the device's own again). */
export function systemWishFor(choice: ThemeChoice | null | undefined): SystemWish {
  if (choice === 'deep') return 'dark';
  if (choice === 'lite') return 'light';
  return 'unspecified';
}

/** The content colour of the status bar over a palette: light text over Dunkel, dark text over Hell (expo-status-bar `style`). */
export function statusBarStyleFor(name: ResolvedTheme): 'light' | 'dark' {
  return name === 'deep' ? 'light' : 'dark';
}

/**
 * What the app knows of the device: its own scheme, the wish standing at the system, and whether a release (back to
 * `unspecified`) still waits for the system's answer.
 */
export interface DeviceSchemeState {
  device: DeviceScheme;
  wish: SystemWish;
  settling: boolean;
}

export type DeviceSchemeEvent =
  /** The system reported a scheme (Appearance's change event). */
  | { kind: 'report'; scheme: unknown }
  /** The app hands the system a new wish. */
  | { kind: 'wish'; wish: SystemWish }
  /** A release had its time: the scheme the system reports now (no report came, so the device shows what the wish showed). */
  | { kind: 'settled'; scheme: unknown };

/** The state before the first wish: the device as reported at the start. */
export function initialDeviceScheme(reported: unknown): DeviceSchemeState {
  return { device: deviceSchemeOf(reported), wish: 'unspecified', settling: false };
}

/**
 * The next state after an event (a reducer: same input, same output).
 * - A report while a wish stands is its echo: the device's scheme stays. Without a wish (and during a release) it is the device's.
 * - A release (a wish back to `unspecified`) waits for the system: if the device differs from the released wish the system
 *   reports it; if it does not, no report comes – then `settled` takes what the system reports, the released wish, which is
 *   the device's own. Until then the last known device scheme stays (the usual case: unchanged while the wish stood).
 * - An unknown report never forgets a known scheme.
 */
export function nextDeviceScheme(state: DeviceSchemeState, event: DeviceSchemeEvent): DeviceSchemeState {
  switch (event.kind) {
    case 'report': {
      if (state.wish !== 'unspecified') return state;
      const device = deviceSchemeOf(event.scheme) ?? state.device;
      return device === state.device && !state.settling ? state : { device, wish: state.wish, settling: false };
    }
    case 'wish': {
      if (event.wish === state.wish) return state;
      const settling = event.wish === 'unspecified';
      return { device: state.device, wish: event.wish, settling };
    }
    case 'settled': {
      if (!state.settling) return state;
      return { device: deviceSchemeOf(event.scheme) ?? state.device, wish: state.wish, settling: false };
    }
  }
}
