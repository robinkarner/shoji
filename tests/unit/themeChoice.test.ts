// The colour scheme in the core (r14-fs, Auftrag 1.0.2 Teil A Paket FS requirements 1 to 3, acceptance (a); E1): the choice
// resolved against the device for every combination, the wish to the system, the device's own scheme kept apart from the echo of
// that wish, the words – and the stored choice, which stays as it was (`auto`, `lite`, `deep`; default `auto`).

import { describe, expect, it } from 'vitest';

import {
  type DeviceSchemeState,
  deviceSchemeOf,
  initialDeviceScheme,
  nextDeviceScheme,
  resolveThemeName,
  statusBarStyleFor,
  systemWishFor,
  THEME_CHOICES,
  THEME_WORDS,
} from '../../src/core/domain/themeChoice';
import { DEFAULT_SETTINGS } from '../../src/core/domain/types';
import { mergeSettings } from '../../src/core/store/repository';

describe('resolveThemeName: every choice × every device scheme', () => {
  const devices = ['light', 'dark', null, undefined, 'unspecified'] as const;
  const expected: Record<string, Record<string, 'lite' | 'deep'>> = {
    auto: { light: 'lite', dark: 'deep', null: 'lite', undefined: 'lite', unspecified: 'lite' },
    lite: { light: 'lite', dark: 'lite', null: 'lite', undefined: 'lite', unspecified: 'lite' },
    deep: { light: 'deep', dark: 'deep', null: 'deep', undefined: 'deep', unspecified: 'deep' },
  };
  for (const choice of THEME_CHOICES) {
    it(`${choice}: Hell and Dunkel win over the device, „Wie das Gerät“ follows it (light when unknown)`, () => {
      const got = Object.fromEntries(devices.map((d) => [String(d), resolveThemeName(choice, d)]));
      expect(got).toEqual(expected[choice]);
    });
  }

  it('a missing choice (boot, before the settings) follows the device like „Wie das Gerät“', () => {
    expect([resolveThemeName(undefined, 'dark'), resolveThemeName(null, 'dark'), resolveThemeName(undefined, null)]).toEqual(['deep', 'deep', 'lite']);
  });
});

describe('the stored choice stays (requirement 1)', () => {
  it('default for a new device is „Wie das Gerät“ (auto); the stored values are the old ones', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('auto');
    expect(mergeSettings(undefined).theme).toBe('auto');
    expect([...THEME_CHOICES]).toEqual(['auto', 'lite', 'deep']);
  });

  it('a stored choice reads back unchanged after the update', () => {
    for (const theme of THEME_CHOICES) {
      expect(mergeSettings(JSON.stringify({ theme })).theme).toBe(theme);
      expect(mergeSettings({ theme, snapMinutes: 5 }).theme).toBe(theme);
    }
  });
});

describe('the words (requirement 2)', () => {
  it('„Wie das Gerät“, „Hell“, „Dunkel“ – no „System“; the accessibility name always „Darstellung: …“', () => {
    expect(THEME_CHOICES.map((c) => THEME_WORDS[c].label)).toEqual(['Wie das Gerät', 'Hell', 'Dunkel']);
    expect(THEME_CHOICES.map((c) => THEME_WORDS[c].a11y)).toEqual(['Darstellung: wie das Gerät', 'Darstellung: Hell', 'Darstellung: Dunkel']);
    expect(JSON.stringify(THEME_WORDS)).not.toMatch(/System/);
  });
});

describe('the system (requirement 4)', () => {
  it('Hell wishes light, Dunkel dark, „Wie das Gerät“ gives the choice back (unspecified)', () => {
    expect([systemWishFor('lite'), systemWishFor('deep'), systemWishFor('auto'), systemWishFor(undefined)]).toEqual(['light', 'dark', 'unspecified', 'unspecified']);
  });

  it('the status bar: light text over Dunkel, dark text over Hell', () => {
    expect([statusBarStyleFor('deep'), statusBarStyleFor('lite')]).toEqual(['light', 'dark']);
  });

  it('a report is a device scheme only when it is light or dark', () => {
    expect(['light', 'dark', 'unspecified', null, undefined, 3].map(deviceSchemeOf)).toEqual(['light', 'dark', null, null, null, null]);
  });
});

describe('the device apart from the wish (nextDeviceScheme)', () => {
  const run = (start: DeviceSchemeState, ...events: Parameters<typeof nextDeviceScheme>[1][]) => events.reduce(nextDeviceScheme, start);

  it('without a wish every report is the device', () => {
    const s = run(initialDeviceScheme('light'), { kind: 'report', scheme: 'dark' });
    expect(s).toEqual({ device: 'dark', wish: 'unspecified', settling: false });
    expect(run(s, { kind: 'report', scheme: 'light' }).device).toBe('light');
  });

  it('while a wish stands its echo never counts: back to „Wie das Gerät“ the device is the one before', () => {
    const s = run(initialDeviceScheme('light'), { kind: 'wish', wish: 'dark' }, { kind: 'report', scheme: 'dark' });
    expect(s).toEqual({ device: 'light', wish: 'dark', settling: false });
    const released = run(s, { kind: 'wish', wish: 'unspecified' });
    expect(released).toEqual({ device: 'light', wish: 'unspecified', settling: true });
    expect(resolveThemeName('auto', released.device)).toBe('lite');
  });

  it('a release: the system reports the device (it differs from the released wish) – that report wins, settled changes nothing', () => {
    const s = run(initialDeviceScheme('light'), { kind: 'wish', wish: 'dark' }, { kind: 'report', scheme: 'dark' }, { kind: 'wish', wish: 'unspecified' }, { kind: 'report', scheme: 'light' });
    expect(s).toEqual({ device: 'light', wish: 'unspecified', settling: false });
    expect(run(s, { kind: 'settled', scheme: 'dark' })).toBe(s);
  });

  it('a release without a report: the device turned to the released scheme meanwhile – settled takes it', () => {
    const s = run(initialDeviceScheme('light'), { kind: 'wish', wish: 'dark' }, { kind: 'report', scheme: 'dark' }, { kind: 'wish', wish: 'unspecified' });
    expect(run(s, { kind: 'settled', scheme: 'dark' })).toEqual({ device: 'dark', wish: 'unspecified', settling: false });
  });

  it('a wish from Hell to Dunkel is no release; an unknown report never forgets the device', () => {
    const s = run(initialDeviceScheme('dark'), { kind: 'wish', wish: 'light' }, { kind: 'wish', wish: 'dark' });
    expect(s).toEqual({ device: 'dark', wish: 'dark', settling: false });
    expect(run(initialDeviceScheme('dark'), { kind: 'report', scheme: 'unspecified' }).device).toBe('dark');
    expect(run(initialDeviceScheme(null), { kind: 'report', scheme: 'dark' }).device).toBe('dark');
  });

  it('the same wish twice and a settled without a release change nothing (same object)', () => {
    const s = initialDeviceScheme('light');
    expect(nextDeviceScheme(s, { kind: 'wish', wish: 'unspecified' })).toBe(s);
    expect(nextDeviceScheme(s, { kind: 'settled', scheme: 'dark' })).toBe(s);
    expect(nextDeviceScheme(s, { kind: 'report', scheme: 'light' })).toBe(s);
  });
});
