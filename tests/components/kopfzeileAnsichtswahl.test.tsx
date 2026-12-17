// The topbar's view choice „Karton“ in the iOS app (r14-kz, E39; N287,
// N289;
// jest-expo, iOS – always a touch pointer):
// - every stage the touch reaches (1 to 9; since r14-gl3 eleven stages – 8 all names without symbols –, 10 and 11 below 794 px or
//   only in the columns edit mode; r14-ph six views and ten stages; before r14-ph 1 to 6 of eight) renders the views on the
//   hollow (`viewWell`, radius 8, its inner shadow), the chosen one as the card (`viewCard`, radius 6, `viewCardShadow`), the
//   others without a face; the names the stage shows, chosen semibold, every name in ink; the stage of each width as before;
// - ↶, ↷ where it stands, the menu „Ansicht“: radius 6 on button and face, the account stays a circle;
// - the phone (compact): the switcher lies as a card on the bar (radius 6, `viewCardShadow`), its symbol without accent; pressed it
//   sinks into `viewPressed` without its shadow (r14-fm2, ME12, E64 a).
// r14-gl3 (G-E17, N377; L-78): the view choice's own corners `RADIUS.view` 8 and `RADIUS.viewFace` 6 – before the hollow 4
// (control) and tabs, switcher and buttons 2 (part).

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TOPBAR_STAGES, topbarStage, type TopbarStage, tabShowsName } from '@/core/layout/topbarFit';
import { Topbar } from '@/ui/app/Topbar';
import { EDIT_MODE_ACTION, useViewActionsStore } from '@/ui/app/viewActions';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { VIEWS } from '@/ui/app/views';
import { useAppStore } from '@/ui/state/appStore';
import { type Palette, PALETTES, RADIUS } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const original = Dimensions.get('window');

/**
 * A width per stage at the touch (core/layout/topbarFit, fresh, no „Fertig“): 1 from 1266 px, 8 from 820, 9 from 794 (r14-gl3,
 * N377: 8 the new stage of all names without symbols, the iPad upright 820 and 834; r14-ph, N314: six views – 3 and 7 the tight
 * ones; before with five views 1 from 1168, 6 from 768).
 */
const STAGE_WIDTHS: Readonly<Record<Exclude<TopbarStage, 10 | 11>, number>> = { 1: 1366, 2: 1240, 3: 1180, 4: 1160, 5: 1120, 6: 1060, 7: 1000, 8: 834, 9: 800 };

type Style = { backgroundColor?: string; borderRadius?: number; boxShadow?: string; fontFamily?: string; color?: string; width?: number; height?: number; minWidth?: number; minHeight?: number };
/** A host element of the rendered tree (what the queries return). */
type Host = ReturnType<typeof screen.getByRole>;
const flat = (node: Host): Style => (StyleSheet.flatten(node.props.style) ?? {}) as Style;

/** The bar at `width` × `height` on the board (with something to undo and to redo); `compact` is the phone's bar. */
async function showBar(width: number, height: number, compact = false): Promise<void> {
  Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 }, screen: { width, height, scale: 2, fontScale: 1 } });
  useAppStore.setState({ canUndo: true, canRedo: true, undoTop: { label: 'Spalte ausgeblendet', view: 'board' }, redoTop: { label: 'Spalte eingeblendet', view: 'board' } } as never);
  const metrics = { frame: { x: 0, y: 0, width, height }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ViewKeyContext.Provider value="board">
          <Topbar compact={compact} />
        </ViewKeyContext.Provider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

/** The palette the bar is drawn in (the test device's scheme): found from the bar's own tone. */
function palette(): Palette {
  // the bar and the track are no accessible elements of their own (role queries skip them): found by their label
  const bar = flat(screen.getByLabelText('Kopfzeile'));
  const hit = (['lite', 'deep'] as const).find((t) => PALETTES[t].bar === bar.backgroundColor);
  expect(hit).toBeDefined();
  return PALETTES[hit!];
}

/** Every text and symbol colour drawn inside `node` (Text `color`, SVG `stroke`/`color`). */
function inkOf(node: Host): string[] {
  const out = new Set<string>();
  for (const n of node.queryAll(() => true)) {
    const s = flat(n);
    if (n.type === 'Text' && s.color) out.add(s.color);
    for (const k of ['stroke', 'color'] as const) {
      const v = n.props[k];
      if (typeof v === 'string' && v.startsWith('#')) out.add(v);
    }
  }
  return [...out];
}

afterEach(() => {
  cleanup();
  Dimensions.set({ window: original, screen: original });
  jest.clearAllMocks();
});

describe('the view choice „Karton“ natively (r14-kz, E39)', () => {
  for (const [stageKey, width] of Object.entries(STAGE_WIDTHS)) {
    const stage = Number(stageKey) as TopbarStage;
    it(`stage ${stage} (${width} px at the touch): the hollow, the chosen view as the card, the names of the stage in ink`, async () => {
      expect(topbarStage({ width, touch: true })).toBe(stage);
      await showBar(width, 900);
      const p = palette();
      const track = flat(screen.getByLabelText('Ansichten'));
      // r14-gl3 (G-E17): the view choice's own roles view 8 and viewFace 6 (before control 4 and part 2, r14-fm1)
      expect(track).toMatchObject({ backgroundColor: p.viewWell, borderRadius: RADIUS.view, boxShadow: p.viewWellShadow });
      expect([RADIUS.view, RADIUS.viewFace]).toEqual([8, 6]);
      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(6);
      const look = TOPBAR_STAGES[stage];
      for (const v of VIEWS) {
        const tab = screen.getByRole('tab', { name: v.label });
        const s = flat(tab);
        expect(s.borderRadius).toBe(RADIUS.viewFace);
        if (v.key === 'board') {
          expect(tab.props.accessibilityState).toMatchObject({ selected: true });
          expect(s).toMatchObject({ backgroundColor: p.viewCard, boxShadow: p.viewCardShadow });
        } else {
          expect(tab.props.accessibilityState).toMatchObject({ selected: false });
          expect(s.backgroundColor).toBe('transparent');
          expect(s.boxShadow).toBeUndefined();
        }
        // the name where the stage shows it; symbol and name in ink, never the accent (E39)
        const named = tabShowsName(look, v.key, 'board');
        expect(screen.queryByText(v.label) !== null).toBe(named);
        const colours = inkOf(tab);
        expect(colours.filter((c) => c !== p.ink)).toEqual([]);
        // a Lucide symbol (the pinboard's is drawn by hand) shows its stroke: ink
        if (v.key !== 'canvas' || named) expect(colours).toEqual([p.ink]);
        // r14-gl3 (G-E17): the symbol where the stage draws it – stage 8 says the names alone (a host with a stroke is a symbol)
        const symbol = tab.queryAll((n) => typeof n.props.stroke === 'string' || typeof n.props.d === 'string').length > 0;
        expect(symbol).toBe(look.icons || !named);
        if (named) {
          const name = flat(screen.getByText(v.label));
          expect(name.fontFamily).toMatch(v.key === 'board' ? /600/ : /500/);
        }
      }
      // ↶, the menu „Ansicht“ (and ↷ where it stands): the tab's radius 6 on the button and its face; the account a circle
      for (const button of [screen.getByRole('button', { name: /^Rückgängig/ }), ...screen.queryAllByRole('button', { name: /^Wiederholen/ })]) {
        expect(flat(button).borderRadius).toBe(RADIUS.viewFace);
        const face = button.children[0];
        expect(typeof face === 'string' ? undefined : flat(face).borderRadius).toBe(RADIUS.viewFace);
      }
      const menu = screen.getByRole('button', { name: /^Ansicht/ });
      expect(flat(menu).borderRadius).toBe(RADIUS.viewFace);
    });
  }

  // Sammelrunde 1.1-M (R14-ZE-B4): the stage the touch shows only in the columns edit mode („Fertig“ in the bar; since r14-gl3 stage
  // 10 below 892 px – the new stage 8 needs 892 with „Fertig“ –, r14-ph stage 9 below 1024 px, before r14-ph stage 7) – the iPad
  // upright (820) with the mode running: all six views as tabs, only the chosen one named, the card on the hollow, every button 44
  // px. Nacharbeit Los 1.1-M: no ↷, as outside the mode – one threshold for both modes (touchRedoFrom, 1004), so the mode moves no
  // tool (überholt: ↷ beside ↶ with „Fertig“ from 790, R14-ZE-B1)
  it('the columns edit mode at the iPad upright (820 px): stage 10, six tabs, the chosen one named, 44-px targets, no ↷ as outside the mode', async () => {
    expect(topbarStage({ width: 820, touch: true, done: true })).toBe(10);
    useViewActionsStore.setState({ byView: { board: [{ key: EDIT_MODE_ACTION, kind: 'mode', accessibilityLabel: 'Spalten bearbeiten beenden', onPress: () => undefined, active: true }] } });
    try {
      await showBar(820, 1180);
      const p = palette();
      expect(screen.getByRole('button', { name: /Fertig|Spalten bearbeiten beenden/ })).toBeOnTheScreen();
      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(6);
      const look = TOPBAR_STAGES[10];
      for (const v of VIEWS) {
        const tab = screen.getByRole('tab', { name: v.label });
        expect(screen.queryByText(v.label) !== null).toBe(tabShowsName(look, v.key, 'board'));
        expect(flat(tab).minHeight ?? flat(tab).height).toBeGreaterThanOrEqual(44);
      }
      expect(flat(screen.getByRole('tab', { name: 'Wochenboard' }))).toMatchObject({ backgroundColor: p.viewCard, boxShadow: p.viewCardShadow });
      expect(screen.queryAllByRole('button', { name: /^Wiederholen/ })).toHaveLength(0);
      for (const button of [screen.getByRole('button', { name: /^Rückgängig/ })]) {
        const s = flat(button);
        expect(s.minWidth ?? s.width).toBeGreaterThanOrEqual(44);
        expect(s.minHeight ?? s.height).toBeGreaterThanOrEqual(44);
      }
    } finally {
      await act(async () => useViewActionsStore.setState({ byView: {} }));
    }
  });

  it('the phone (390 px): the switcher lies as a card on the bar, radius 6, its symbol and name in ink', async () => {
    await showBar(390, 844, true);
    const p = palette();
    const switcher = screen.getByRole('button', { name: 'Ansicht wechseln: Wochenboard' });
    expect(flat(switcher)).toMatchObject({ backgroundColor: p.viewCard, boxShadow: p.viewCardShadow, borderRadius: RADIUS.viewFace });
    const colours = inkOf(switcher);
    expect(colours).toContain(p.ink);
    expect(colours).not.toContain(p.accent);
    expect(flat(screen.getByRole('button', { name: /^Rückgängig/ })).borderRadius).toBe(RADIUS.viewFace);
  });

  // r14-fm2 (ME12, E64 a; Entscheid 5 of r22, R14-KZ-B2): pressed it sinks like a tab – viewPressed without its shadow, deeper
  // than the card in both themes (before: controlPressed, in the dark lighter than the card); let go it lies as the card again
  // Sammelrunde 1.1-M (R14-FM2-B1): in both themes – light viewPressed is the old controlPressed (the case was green with the old code
  // there), the fault R14-KZ-B2 lay in the dark: controlPressed lighter than the card. Dark the press must lie below the card.
  it.each(['lite', 'deep'] as const)('the phone (390 px, %s): pressed the switcher sinks into viewPressed without its shadow, let go it is the card again', async (theme) => {
    const before = useAppStore.getState().settings;
    useAppStore.setState({ settings: { ...before, theme } } as never);
    try {
      await pressedSwitcher(theme);
    } finally {
      await act(async () => useAppStore.setState({ settings: before } as never));
    }
  });
});

/** The phone's switcher pressed and let go in `theme` (R14-KZ-B2, R14-FM2-B1). */
async function pressedSwitcher(theme: 'lite' | 'deep'): Promise<void> {
  // the block keeps the body as it stood inside the case (one indent level)
  {
    await showBar(390, 844, true);
    const p = palette();
    expect(p).toBe(PALETTES[theme]);
    if (theme === 'deep') {
      expect(p.viewPressed).toBe('#161411');
      // deeper than the card: its luminance below the card's (old code: controlPressed, lighter than the card)
      const lum = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
      expect(lum(p.viewPressed)).toBeLessThan(lum(p.viewCard));
      expect(p.viewPressed).not.toBe(p.controlPressed);
    }
    const switcher = screen.getByRole('button', { name: 'Ansicht wechseln: Wochenboard' });
    // a finger on the switcher: the responder grant of Pressability (its region is measured – a target with a measure)
    const touch = { persist: () => undefined, currentTarget: { measure: () => undefined }, nativeEvent: { pageX: 60, pageY: 22, timestamp: Date.now(), touches: [], changedTouches: [] } };
    await fireEvent(switcher, 'responderGrant', touch);
    const pressed = flat(screen.getByRole('button', { name: 'Ansicht wechseln: Wochenboard' }));
    expect(pressed.backgroundColor).toBe(p.viewPressed);
    expect(pressed.boxShadow).toBeUndefined();
    expect(pressed.borderRadius).toBe(RADIUS.viewFace);
    // (light: viewPressed is the tone of controlPressed; dark it lies below the card – contrast.test.ts reckons both)
    expect(pressed.backgroundColor).not.toBe(p.viewCard);
    await fireEvent(switcher, 'responderTerminate', touch);
    // Pressability lets go after its least press time (130 ms)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(flat(screen.getByRole('button', { name: 'Ansicht wechseln: Wochenboard' }))).toMatchObject({ backgroundColor: p.viewCard, boxShadow: p.viewCardShadow });
  }
}
