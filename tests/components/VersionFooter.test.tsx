// r13-k4 (Auftrag runde13-kleinpaket Paket K4 requirements 1, 2 and 7; K-E4): the foot of the account menu – the version line
// with and without build number, from a clean and from a changed tree, the sync part below it, a tap copies the line (on the web
// the second line answers, natively the share sheet does), at the touch at least 44 px; the native facts (build number from
// CFBundleVersion, the state from EXPO_PUBLIC_COMMIT) and the hook that asks for the state only once the menu is open.
// The line's wording itself: tests/unit/versionLine.test.ts.

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet, Text, type ViewStyle } from 'react-native';

import { type BuildStand, versionLine } from '@/core/domain/versionLine';
import { useVersionLine } from '@/ui/app/useVersionLine';
import { COPIED_TEXT, COPY_FAILED_TEXT, COPY_FEEDBACK_MS, VersionFooter, versionFooterHeight } from '@/ui/app/VersionFooter';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');
const CHECKED: BuildStand = { kind: 'build', short: '1746014', clean: true, date: '31.10.2026' };

const mockBuild = {
  version: '0.2.0',
  build: '2' as string | undefined,
  peek: null as BuildStand | null,
  load: jest.fn(async (): Promise<BuildStand> => CHECKED),
};
jest.mock('@/platform/buildInfo', () => ({
  get APP_VERSION() {
    return mockBuild.version;
  },
  appBuildNumber: () => mockBuild.build,
  peekBuildStand: () => mockBuild.peek,
  loadBuildStand: () => mockBuild.load(),
}));

afterEach(() => {
  jest.useRealTimers();
  mockBuild.load.mockClear();
});

const footRow = () => screen.getByRole('menuitem', { name: /^Versionszeile kopieren: / });

describe('VersionFooter', () => {
  it('shows the line with build number and state from a clean tree, the sync part below it; its name says what a tap does', async () => {
    const line = versionLine({ version: '0.2.0', build: '2', stand: CHECKED });
    await render(<VersionFooter theme={theme} line={line} syncText="Sync über GitHub" touch={false} />);
    expect(screen.getByText('Shoji 0.2.0 (2) · Stand 1746014 · 31.10.2026')).toBeOnTheScreen();
    expect(screen.getByText('Sync über GitHub')).toBeOnTheScreen();
    expect(footRow()).toHaveAccessibleName('Versionszeile kopieren: Shoji 0.2.0 (2) · Stand 1746014 · 31.10.2026');
    expect(screen.getByTestId('icon-Copy', HIDDEN)).toBeOnTheScreen();
  });

  it('without build number no brackets; a changed tree says „geändert, nicht geprüft“; without sync the data stay on the device', async () => {
    const line = versionLine({ version: '0.1.0', stand: { ...CHECKED, clean: false } });
    await render(<VersionFooter theme={theme} line={line} syncText="Daten nur auf diesem Gerät" touch={false} />);
    expect(screen.getByText('Shoji 0.1.0 · Stand 1746014 (geändert, nicht geprüft) · 31.10.2026')).toBeOnTheScreen();
    expect(screen.getByText('Daten nur auf diesem Gerät')).toBeOnTheScreen();
  });

  it('a tap copies the line; on the web the second line answers for two seconds, then the sync part is back', async () => {
    jest.useFakeTimers();
    const copy = jest.fn(async (_t: string) => true);
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<VersionFooter theme={theme} line="Shoji 0.1.0 · Entwicklungsstand (nicht geprüft)" syncText="Daten nur auf diesem Gerät" touch={false} copy={copy} answerInline />);
    await user.press(footRow());
    expect(copy).toHaveBeenCalledWith('Shoji 0.1.0 · Entwicklungsstand (nicht geprüft)');
    expect(await screen.findByText(COPIED_TEXT)).toBeOnTheScreen();
    expect(screen.queryByText('Daten nur auf diesem Gerät')).not.toBeOnTheScreen();
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(COPY_FEEDBACK_MS);
    });
    expect(screen.getByText('Daten nur auf diesem Gerät')).toBeOnTheScreen();
    expect(screen.getByTestId('icon-Copy', HIDDEN)).toBeOnTheScreen();
  });

  it('a refused copy on the web says so in the warning colour', async () => {
    const user = userEvent.setup();
    await render(<VersionFooter theme={theme} line="Shoji 0.1.0" syncText="Sync über GitHub" touch={false} copy={async () => false} answerInline />);
    await user.press(footRow());
    expect(await screen.findByText(COPY_FAILED_TEXT)).toHaveStyle({ color: theme.c.bad });
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();
  });

  it('natively the share sheet answers: no text, a check after sharing, nothing after cancelling', async () => {
    const user = userEvent.setup();
    let shared = true;
    await render(<VersionFooter theme={theme} line="Shoji 0.2.0 (2) · Stand 4868875" syncText="Sync über GitHub" touch copy={async () => shared} answerInline={false} />);
    await user.press(footRow());
    expect(await screen.findByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByText(COPIED_TEXT)).not.toBeOnTheScreen();
    expect(screen.getByText('Sync über GitHub')).toBeOnTheScreen();
    shared = false;
    await screen.rerender(<VersionFooter key="2" theme={theme} line="Shoji 0.2.0 (2) · Stand 4868875" syncText="Sync über GitHub" touch copy={async () => shared} answerInline={false} />);
    await user.press(footRow());
    expect(screen.queryByText(COPY_FAILED_TEXT)).not.toBeOnTheScreen();
    expect(screen.getByTestId('icon-Copy', HIDDEN)).toBeOnTheScreen();
  });

  // R13-K4-B1: the version line wraps to two lines at the menu's width (the clean one too), the sync part takes the third; the
  // placement reckons with the same height the foot keeps from the first frame, before the version line has arrived
  it('reserves three lines (58 px) for the placement and as its minimum, at the touch at least 44 px', async () => {
    expect(versionFooterHeight(true)).toBeGreaterThanOrEqual(44);
    expect(versionFooterHeight(false)).toBe(58);
    expect(versionFooterHeight(true)).toBe(58);
    const minHeight = () => StyleSheet.flatten((footRow().props as { style?: unknown }).style as ViewStyle).minHeight;
    await render(<VersionFooter theme={theme} line="Shoji 0.1.0" syncText="Sync über GitHub" touch={true} />);
    expect(minHeight()).toBe(58);
    await screen.rerender(<VersionFooter theme={theme} line="Shoji 0.1.0" syncText="Sync über GitHub" touch={false} />);
    expect(minHeight()).toBe(58);
  });
});

function LineProbe({ open }: { open: boolean }) {
  return <Text testID="line">{useVersionLine(open)}</Text>;
}

describe('useVersionLine', () => {
  it('asks for the state only once the menu is open; until then version and build number', async () => {
    mockBuild.peek = null;
    await render(<LineProbe open={false} />);
    expect(screen.getByTestId('line')).toHaveTextContent('Shoji 0.2.0 (2)', { exact: true });
    expect(mockBuild.load).not.toHaveBeenCalled();
    await screen.rerender(<LineProbe open />);
    expect(await screen.findByText('Shoji 0.2.0 (2) · Stand 1746014 · 31.10.2026')).toBeOnTheScreen();
    expect(mockBuild.load).toHaveBeenCalledTimes(1);
  });

  it('a state known without asking (natively) is there at once; without build number no brackets', async () => {
    mockBuild.peek = { kind: 'unknown' };
    mockBuild.build = undefined;
    await render(<LineProbe open={false} />);
    expect(screen.getByTestId('line')).toHaveTextContent('Shoji 0.2.0 · Stand unbekannt', { exact: true });
    mockBuild.build = '2';
  });
});

describe('buildInfo (native)', () => {
  type BuildInfo = typeof import('@/platform/buildInfo');
  const load = (env: { commit?: string; date?: string }, constants: object): BuildInfo => {
    const saved = { commit: process.env.EXPO_PUBLIC_COMMIT, date: process.env.EXPO_PUBLIC_BUILD_DATE };
    let mod: BuildInfo | undefined;
    try {
      if (env.commit === undefined) delete process.env.EXPO_PUBLIC_COMMIT;
      else process.env.EXPO_PUBLIC_COMMIT = env.commit;
      if (env.date === undefined) delete process.env.EXPO_PUBLIC_BUILD_DATE;
      else process.env.EXPO_PUBLIC_BUILD_DATE = env.date;
      jest.isolateModules(() => {
        jest.doMock('expo-constants', () => ({ __esModule: true, default: constants }));
        mod = jest.requireActual<BuildInfo>('@/platform/buildInfo');
      });
    } finally {
      if (saved.commit === undefined) delete process.env.EXPO_PUBLIC_COMMIT;
      else process.env.EXPO_PUBLIC_COMMIT = saved.commit;
      if (saved.date === undefined) delete process.env.EXPO_PUBLIC_BUILD_DATE;
      else process.env.EXPO_PUBLIC_BUILD_DATE = saved.date;
    }
    return mod!;
  };

  it('iOS: the binary’s build number (CFBundleVersion) and the state from EXPO_PUBLIC_COMMIT with the build date', async () => {
    const info = load({ commit: '48688752638462896cef31efac77ed5e357322e4', date: '2026-11-02' }, { expoConfig: { version: '0.2.0' }, platform: { ios: { buildNumber: '2' } } });
    expect(info.APP_VERSION).toBe('0.2.0');
    expect(info.appBuildNumber()).toBe('2');
    expect(info.peekBuildStand()).toEqual({ kind: 'build', short: '4868875', clean: true, date: '2.11.2026' });
    await expect(info.loadBuildStand()).resolves.toEqual(info.peekBuildStand());
  });

  it('without EXPO_PUBLIC_COMMIT „Stand unbekannt“; in Expo Go (buildNumber null) no build number', () => {
    const info = load({}, { expoConfig: { version: '0.1.0', ios: { buildNumber: '9' } }, platform: { ios: { buildNumber: null } } });
    expect(info.appBuildNumber()).toBeUndefined();
    expect(info.peekBuildStand()).toEqual({ kind: 'unknown' });
    expect(versionLine({ version: info.APP_VERSION, build: info.appBuildNumber(), stand: info.peekBuildStand() })).toBe('Shoji 0.1.0 · Stand unbekannt');
  });
});
