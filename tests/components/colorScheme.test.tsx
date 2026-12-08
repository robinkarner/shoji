// The colour scheme as the iOS app runs it (r14-fs, Auftrag 1.0.2 Teil A Paket FS requirements 4 and 5, acceptance (b); E1, D3).
// The system is a double of React Native's iOS module RCTAppearance (react-native/React/CoreModules/RCTAppearance.mm): a wish
// (setColorScheme) sets the windows' interface style a moment later on the main thread, and a change of what the windows show
// is reported once (`appearanceChanged`) – the wish's own echo included; getColorScheme gives the last reported scheme. A device
// switch while a wish stands reports nothing (the windows keep the wish). The real Appearance module of React Native runs on top
// of it, and the app's real parts: ThemeProvider, SystemTheme (wish and status bar), deviceScheme.ts and the real tab layout
// (src/app/(tabs)/_layout.tsx) under Expo Router's test router.

import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { renderRouter, screen as routerScreen } from 'expo-router/testing-library';
import { Slot } from 'expo-router';
import { Appearance, DeviceEventEmitter, View } from 'react-native';

import TabsLayout from '@/app/(tabs)/_layout';
import type { ThemeChoice } from '@/core/domain/themeChoice';
import type { ViewKey } from '@/core/domain/types';
import { switchView } from '@/ui/app/viewScene';
import { useAppStore } from '@/ui/state/appStore';
import { applyThemeChoice, getDeviceScheme, RELEASE_SETTLE_MS } from '@/ui/theme/deviceScheme';
import { SystemTheme } from '@/ui/theme/SystemTheme';
import { PALETTES } from '@/ui/theme/tokens';
import { ThemeProvider, useRequestedThemeName, useTheme } from '@/ui/theme/useTheme';

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// Expo Router's unstable standard-navigation API (not used by the app) loads an ESM-only package Jest does not transform
jest.mock('standard-navigation', () => ({ createStandardNavigator: () => undefined }));
// the Appearance module of React Native reads its native module lazily (Appearance.js `require('./NativeAppearance')`)
jest.mock('react-native/Libraries/Utilities/NativeAppearance', () => ({ __esModule: true, default: mockSystem }));
// what iOS's status bar receives (RCTStatusBarManager setStyle, from React Native's StatusBar under expo-status-bar)
jest.mock('react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS', () => ({
  __esModule: true,
  default: {
    getConstants: () => ({ HEIGHT: 20, DEFAULT_BACKGROUND_COLOR: 0 }),
    getHeight: () => undefined,
    setNetworkActivityIndicatorVisible: () => undefined,
    addListener: () => undefined,
    removeListeners: () => undefined,
    setStyle: (style: string) => void mockBarStyles.push(style),
    setHidden: () => undefined,
  },
}));

/** Every style the status bar received, in order. */
const mockBarStyles: string[] = [];

type Scheme = 'light' | 'dark';

/** iOS as RCTAppearance sees it: the device's scheme, the windows' override and the last reported scheme. */
const mockSystem = {
  device: 'light' as Scheme,
  override: null as Scheme | null,
  reported: 'light' as Scheme,
  /** Every wish the app handed over, in order. */
  wishes: [] as string[],
  getColorScheme: (): Scheme => mockSystem.reported,
  setColorScheme(style: string): void {
    mockSystem.wishes.push(style);
    // RCT_EXPORT_METHOD on the main queue: the windows take the style after the JS call returned
    setTimeout(() => {
      mockSystem.override = style === 'unspecified' ? null : (style as Scheme);
      mockSystem.traitsChanged();
    }, 1);
  },
  /** What the windows show – keyboard, sheets and alerts take this. */
  shown: (): Scheme => mockSystem.override ?? mockSystem.device,
  traitsChanged(): void {
    const shown = mockSystem.shown();
    if (shown === mockSystem.reported) return;
    mockSystem.reported = shown;
    DeviceEventEmitter.emit('appearanceChanged', { colorScheme: shown });
  },
  /** The person switches the device (Control Center, or at sunset). */
  turnDevice(scheme: Scheme): void {
    mockSystem.device = scheme;
    mockSystem.traitsChanged();
  },
  addListener: (): void => undefined,
  removeListeners: (): void => undefined,
};

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function choose(choice: ThemeChoice): Promise<void> {
  await act(async () => {
    useAppStore.setState((s) => ({ settings: { ...s.settings, theme: choice } }));
  });
}

/** The palette's ground and the requested name, as the app shows them. */
function Probe({ id }: { id: string }) {
  const theme = useTheme();
  const requested = useRequestedThemeName();
  return <View testID={id} accessibilityLabel={requested} style={{ flex: 1, backgroundColor: theme.c.bg }} />;
}

/** The root's parts that carry the choice, with one probe. */
async function renderApp(): Promise<void> {
  await render(
    <ThemeProvider>
      <SystemTheme />
      <Probe id="app" />
    </ThemeProvider>,
  );
}

const bgOf = (id: string, s: typeof screen = screen) => (s.getByTestId(id, { includeHiddenElements: true }).props.style as { backgroundColor: string }).backgroundColor;
/** The status bar's style now (the last one iOS received). */
const barStyle = () => mockBarStyles.at(-1);

/** A device switch, inside act (its report re-renders). */
async function turnDevice(scheme: Scheme): Promise<void> {
  await act(async () => mockSystem.turnDevice(scheme));
}

beforeEach(async () => {
  // every case starts with „Wie das Gerät“ on a light device, nothing wished
  await choose('auto');
  applyThemeChoice('auto');
  await wait(RELEASE_SETTLE_MS + 50);
  await turnDevice('light');
  await wait(5);
  mockSystem.wishes = [];
  expect({ device: getDeviceScheme(), shown: mockSystem.shown() }).toEqual({ device: 'light', shown: 'light' });
});

afterAll(() => {
  useAppStore.setState((s) => ({ settings: { ...s.settings, theme: 'auto' } }));
});

describe('colour scheme natively (iOS, the app wishes the system a scheme)', () => {
  it('Dunkel and Hell reach keyboard, sheets, alerts and the status bar; „Wie das Gerät“ gives them back to the device', async () => {
    await renderApp();
    await wait(5);
    expect({ bg: bgOf('app'), bar: barStyle(), wishes: mockSystem.wishes }).toEqual({ bg: PALETTES.lite.bg, bar: 'dark-content', wishes: [] });

    await choose('deep');
    await wait(20);
    expect({ bg: bgOf('app'), bar: barStyle(), wishes: mockSystem.wishes, windows: mockSystem.shown() }).toEqual({ bg: PALETTES.deep.bg, bar: 'light-content', wishes: ['dark'], windows: 'dark' });

    await choose('lite');
    await wait(20);
    expect({ bg: bgOf('app'), bar: barStyle(), wishes: mockSystem.wishes, windows: mockSystem.shown() }).toEqual({ bg: PALETTES.lite.bg, bar: 'dark-content', wishes: ['dark', 'light'], windows: 'light' });

    // a dark device: „Wie das Gerät“ releases the wish – the windows show the device's dark again, so does the app
    await turnDevice('dark');
    await wait(5);
    // while „Hell“ stands the device switch changes nothing
    expect(bgOf('app')).toBe(PALETTES.lite.bg);
    await choose('auto');
    await wait(20);
    expect({ bg: bgOf('app'), bar: barStyle(), wishes: mockSystem.wishes, override: mockSystem.override, windows: mockSystem.shown() }).toEqual({
      bg: PALETTES.deep.bg,
      bar: 'light-content',
      wishes: ['dark', 'light', 'unspecified'],
      override: null,
      windows: 'dark',
    });
    await screen.unmount();
  });

  it('back to „Wie das Gerät“ shows the device at once: the echo of the own wish never counts as the device', async () => {
    await renderApp();
    await choose('deep');
    await wait(20);
    // the system echoes the wish: Appearance (and useColorScheme) say dark although the device is light
    expect({ appearance: Appearance.getColorScheme(), device: getDeviceScheme() }).toEqual({ appearance: 'dark', device: 'light' });
    await choose('auto');
    // the same commit, before the system answered: light, not the echo
    expect({ requested: screen.getByTestId('app').props.accessibilityLabel, device: getDeviceScheme() }).toEqual({ requested: 'lite', device: 'light' });
    await wait(20);
    expect(bgOf('app')).toBe(PALETTES.lite.bg);
    await wait(RELEASE_SETTLE_MS + 50);
    // after the release settled
    expect({ bg: bgOf('app'), device: getDeviceScheme(), windows: mockSystem.shown() }).toEqual({ bg: PALETTES.lite.bg, device: 'light', windows: 'light' });
    await screen.unmount();
  });

  it('a device that turned to the wished scheme meanwhile: the release sends no report, the app takes it after RELEASE_SETTLE_MS', async () => {
    await renderApp();
    await choose('deep');
    await wait(20);
    await turnDevice('dark'); // at sunset, under the wish: no report
    await wait(5);
    await choose('auto');
    await wait(20);
    expect({ device: getDeviceScheme(), reports: mockSystem.reported }).toEqual({ device: 'light', reports: 'dark' });
    await wait(RELEASE_SETTLE_MS + 50);
    expect({ bg: bgOf('app'), device: getDeviceScheme() }).toEqual({ bg: PALETTES.deep.bg, device: 'dark' });
    await screen.unmount();
  });
});

describe('„Wie das Gerät“: a switch on the device in the running app (the real tab layout, D3)', () => {
  const probeScene = (view: ViewKey) =>
    function Scene() {
      return <Probe id={`probe-${view}`} />;
    };
  function TestRoot() {
    return (
      <ThemeProvider>
        <SystemTheme />
        <Slot />
      </ThemeProvider>
    );
  }

  it('recolours the visible view at once and a hidden, mounted tab once it caught up in idle time', async () => {
    await renderRouter(
      {
        _layout: TestRoot,
        '(tabs)/_layout': TabsLayout,
        '(tabs)/index': probeScene('board'),
        '(tabs)/tagesplan': probeScene('dayplan'),
        '(tabs)/calendar': probeScene('calendar'),
        '(tabs)/pinnwand': probeScene('canvas'),
        '(tabs)/dateien': probeScene('library'),
      },
      { initialUrl: '/' },
    );
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    // the calendar mounts on its first visit and stays mounted, hidden, after the way back
    await act(async () => switchView('calendar'));
    await wait(20);
    await act(async () => switchView('board'));
    await wait(20);
    expect({ board: bgOf('probe-board', routerScreen), calendar: bgOf('probe-calendar', routerScreen) }).toEqual({ board: PALETTES.lite.bg, calendar: PALETTES.lite.bg });

    await turnDevice('dark');
    await wait(5);
    const atOnce = { board: bgOf('probe-board', routerScreen), calendar: bgOf('probe-calendar', routerScreen) };
    // whenIdle in the tab layout: requestIdleCallback where there is one, else 250 ms
    await wait(400);
    const caughtUp = { board: bgOf('probe-board', routerScreen), calendar: bgOf('probe-calendar', routerScreen) };
    await act(async () => switchView('calendar'));
    await wait(20);
    const shown = bgOf('probe-calendar', routerScreen);
    expect({ atOnce, caughtUp, shown, wishes: mockSystem.wishes }).toEqual({
      atOnce: { board: PALETTES.deep.bg, calendar: PALETTES.lite.bg },
      caughtUp: { board: PALETTES.deep.bg, calendar: PALETTES.deep.bg },
      shown: PALETTES.deep.bg,
      wishes: [],
    });
    await routerScreen.unmount();
  });
});
