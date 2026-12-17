// Undo-Toast (Plan §7.2, Entscheidung D7, Befunde handy-08/handy-10): „Rückgängig“ ist am Touch mindestens 44 × 44 px und
// streckt sich über die Höhe des Toasts; der Abstand nach unten steht nur auf dem Handy-Board über dem FAB, sonst 24 px, und
// lässt sich über setToastBottomInset setzen (Handy-Board mit FAB-Menü, Kalender).

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { defaultToastBottom, getToastBottomInset, setToastBottomInset, TOAST_ABOVE_FAB, ToastHost } from '@/ui/common/Toast';
import { WindowToast } from '@/ui/common/ToastCard';
import { getToastWindows } from '@/ui/common/toastInset';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
type Hint = { id: string; seq: number; text: string; action: { label: string; run: () => void } };
const mock = {
  pathname: '/',
  state: {
    settings: { density: 'comfortable', theme: 'lite' },
    toast: { text: 'Element gelöscht', canUndo: true } as { text: string; canUndo: boolean } | null,
    standingHint: undefined as Hint | undefined,
    dismissToast: jest.fn(),
    endStandingHint: jest.fn(),
    undo: jest.fn(async () => {}),
  },
};

jest.mock('@/ui/state/appStore', () => ({ useAppStore: (sel: (s: unknown) => unknown) => sel(mock.state) }));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('expo-router', () => ({ usePathname: () => mock.pathname }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

type Host = { props: { style?: unknown }; parent: Host };

/** Fläche des Toasts (role alert, für RNTL nicht „accessible“ – deshalb über den Text). */
function toastBox(text = 'Element gelöscht'): Host {
  return screen.getByText(text).parent as unknown as Host;
}

/** Abstand des Hosts nach unten (der äußerste View). */
function hostBottom(): number {
  return StyleSheet.flatten(toastBox().parent.props.style as ViewStyle).bottom as number;
}

describe('defaultToastBottom', () => {
  // r14-fo (E11): the second argument is the phone's operation (isPhoneLayout), no longer the width – 390 × 844 and 844 × 390 are
  // both the phone (true), 820 × 1180 is not (false)
  // Sammelrunde 1.1-M (NATIV-5): the phone's calendar has the same „+“ in the corner – the toast stands above it there too, also
  // where nothing set an inset (the app: the board's leaving reset the calendar's)
  it('über dem FAB auf dem Handy-Board und im Handy-Kalender, sonst 24', () => {
    expect(defaultToastBottom('/', true)).toBe(TOAST_ABOVE_FAB);
    expect(defaultToastBottom('/calendar', true)).toBe(TOAST_ABOVE_FAB);
    expect(defaultToastBottom('/settings', true)).toBe(24);
    expect(defaultToastBottom('/', false)).toBe(24);
    expect(defaultToastBottom('/calendar', false)).toBe(24);
  });

  // r14-gf7 (N215-6): the „+“ sits in the corner – 16 px, or on the safe area's edge – and the toast 12 px above it
  it('über dem FAB in der Ecke: ohne Safe-Area 16 + 56 + 12, mit Home-Indikator 56 + 12 über der Safe-Area', () => {
    expect(TOAST_ABOVE_FAB).toBe(16 + 56 + 12);
    expect(defaultToastBottom('/', true, 0)).toBe(84);
    expect(defaultToastBottom('/', true, 34)).toBe(56 + 12);
    expect(defaultToastBottom('/calendar', true, 34)).toBe(56 + 12);
  });
});

describe('ToastHost', () => {
  beforeEach(() => {
    mock.pathname = '/';
    mock.state.toast = { text: 'Element gelöscht', canUndo: true };
    mock.state.dismissToast.mockClear();
    mock.state.undo.mockClear();
  });
  afterEach(() => setToastBottomInset(null));

  it('„Rückgängig“ ist am Touch mindestens 44 × 44 und nimmt die ganze Höhe des Toasts ein', async () => {
    await render(<ToastHost />);
    const action = screen.getByRole('button', { name: 'Rückgängig' });
    const style = StyleSheet.flatten(action.props.style as ViewStyle);
    expect(style).toMatchObject({ minHeight: 44, minWidth: 44 });
    const toast = StyleSheet.flatten(toastBox().props.style as ViewStyle);
    expect(toastBox().props).toMatchObject({ accessibilityRole: 'alert' });
    expect(toast).toMatchObject({ alignItems: 'stretch', minHeight: 44, paddingRight: 0 });
  });

  it('Tipp auf „Rückgängig“ schließt den Toast und nimmt zurück', async () => {
    const user = userEvent.setup();
    await render(<ToastHost />);
    await user.press(screen.getByRole('button', { name: 'Rückgängig' }));
    expect(mock.state.dismissToast).toHaveBeenCalledTimes(1);
    expect(mock.state.undo).toHaveBeenCalledTimes(1);
  });

  // Sammelrunde 1.1-M (NATIV-5): the phone's calendar keeps the toast above its „+“ too (before 24 px there)
  it('Abstand: Handy-Board und Handy-Kalender über dem FAB, gesetzt gilt der gesetzte Wert', async () => {
    // Jest-Fenster ist 750 px breit (< 768): Handy
    const view = await render(<ToastHost />);
    expect(hostBottom()).toBe(TOAST_ABOVE_FAB);
    mock.pathname = '/calendar';
    await view.rerender(<ToastHost />);
    expect(hostBottom()).toBe(TOAST_ABOVE_FAB);
    await act(async () => setToastBottomInset(140.4));
    expect(getToastBottomInset()).toBe(140);
    expect(hostBottom()).toBe(140);
    await act(async () => setToastBottomInset(null));
    expect(hostBottom()).toBe(TOAST_ABOVE_FAB);
  });

  it('ohne Rückgängig keine Aktion, kein Platz rechts weggenommen', async () => {
    mock.state.toast = { text: 'Export abgebrochen', canUndo: false };
    await render(<ToastHost />);
    expect(screen.queryByRole('button', { name: 'Rückgängig' })).not.toBeOnTheScreen();
    expect(StyleSheet.flatten(toastBox('Export abgebrochen').props.style as ViewStyle).paddingRight).toBe(16);
  });
});

// r14-wn3 (Paket WN3 requirement 2, LW-1, R14-WSCH-B1): „Neue Version da · Jetzt laden“ stands until it is used or closed – a toast
// only covers it for its time; its close button is a 44 × 44 square at the toast's right edge
describe('Stehender Hinweis (r14-wn3): bleibt, bis er genutzt oder geschlossen wird', () => {
  const run = jest.fn();
  beforeEach(() => {
    mock.pathname = '/settings';
    mock.state.toast = null;
    mock.state.standingHint = { id: 'neue-version:b2b2b2b', seq: 9, text: 'Neue Version da', action: { label: 'Jetzt laden', run } };
    mock.state.dismissToast.mockClear();
    mock.state.endStandingHint.mockClear();
    run.mockClear();
  });
  afterEach(() => {
    mock.state.standingHint = undefined;
    mock.state.toast = { text: 'Element gelöscht', canUndo: true };
  });

  it('ohne Toast steht der Hinweis mit „Jetzt laden“ und „Hinweis schließen“, beide mindestens 44 × 44', async () => {
    await render(<ToastHost />);
    expect(screen.getByText('Neue Version da')).toBeOnTheScreen();
    for (const name of ['Jetzt laden', 'Hinweis schließen']) {
      expect(StyleSheet.flatten(screen.getByRole('button', { name }).props.style as ViewStyle)).toMatchObject({ minHeight: 44, minWidth: 44 });
    }
    expect(StyleSheet.flatten(screen.getByRole('button', { name: 'Hinweis schließen' }).props.style as ViewStyle).width).toBe(44);
    expect(screen.queryByRole('button', { name: 'Rückgängig' })).not.toBeOnTheScreen();
  });

  it('ein Toast deckt ihn nur für seine Zeit: steht der Toast, ist der Hinweis weg; geht er, steht der Hinweis wieder', async () => {
    const view = await render(<ToastHost />);
    mock.state.toast = { text: 'Titel geändert', canUndo: true };
    await view.rerender(<ToastHost />);
    expect(screen.getByText('Titel geändert')).toBeOnTheScreen();
    expect(screen.queryByText('Neue Version da')).not.toBeOnTheScreen();
    mock.state.toast = null;
    await view.rerender(<ToastHost />);
    expect(screen.getByText('Neue Version da')).toBeOnTheScreen();
  });

  it('„Jetzt laden“ beendet ihn (nicht geschlossen) und lädt; „Hinweis schließen“ schließt ihn – nie über dismissToast', async () => {
    const user = userEvent.setup();
    await render(<ToastHost />);
    await user.press(screen.getByRole('button', { name: 'Jetzt laden' }));
    expect(mock.state.endStandingHint).toHaveBeenLastCalledWith(false);
    expect(run).toHaveBeenCalledTimes(1);
    await user.press(screen.getByRole('button', { name: 'Hinweis schließen' }));
    expect(mock.state.endStandingHint).toHaveBeenLastCalledWith(true);
    expect(mock.state.dismissToast).not.toHaveBeenCalled();
  });
});

describe('WindowToast (R13-U11-B2: a window draws the toast above its scrim)', () => {
  beforeEach(() => {
    mock.pathname = '/';
    mock.state.toast = { text: 'Element gelöscht', canUndo: true };
    mock.state.undo.mockClear();
  });

  it('while a window draws it the root draws nothing – one toast, its „Rückgängig“ in the window takes the press; closed, the root draws it again', async () => {
    const user = userEvent.setup();
    const view = await render(
      <>
        <ToastHost />
        <WindowToast />
      </>,
    );
    expect(getToastWindows()).toBe(1);
    expect(screen.getAllByText('Element gelöscht')).toHaveLength(1);
    // in the window: 24 px above the safe area (no FAB in sight)
    expect(hostBottom()).toBe(24);
    await user.press(screen.getByRole('button', { name: 'Rückgängig' }));
    expect(mock.state.undo).toHaveBeenCalledTimes(1);
    await view.rerender(<ToastHost />);
    expect(getToastWindows()).toBe(0);
    expect(screen.getAllByText('Element gelöscht')).toHaveLength(1);
    expect(hostBottom()).toBe(TOAST_ABOVE_FAB);
  });
});
