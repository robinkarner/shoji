// r14-gf1 (Auftrag runde14-1.0.1 Paket GF1 requirement 2; Robin N214 „Pinwand stürzt einfach die App ab.“, N215-13: what does
// not run natively must be recognised before a delivery): every view of the iOS app rendered as the app renders it natively –
// jest-expo with Platform ios and the .native files – with the beispiel data, at iPad landscape, iPad portrait and iPhone. The
// six tab views (r14-ph: with „Fotos“), the settings and the detail route of an item; each one is laid out (every view with an onLayout handler gets
// the screen's size, a few rounds, as the native layout pass would give it), so the parts that mount only with a size mount too
// (the pinboard's surface with its delete zone). Any exception and any console.error is red. r14-gf12: every view again with the
// test profile „voll“ (`loadSeed({ profile: 'voll' })`, src/core/store/seedVoll.ts; the item route shows the item with every field).
// r14-gf5 (GF5 requirement 1, the scan): no control at rest that only an opacity below 0.01 hides (deadControls) – iOS leaves it
// out of the hit test, the browser does not (N214-2); known findings with their reason in KNOWN_DEAD.
// The base of the native checks for every later package (Auftrag „Für alle Pakete dieses Loses“ 2): a package that touches a
// view keeps this green and adds its state here. What Jest cannot show: worklets on the UI thread (the mock runs them on the JS
// thread – that is `npm run check:worklets`, scripts/worklet-wache.mjs), UIKit gestures, the native layout itself.
// Real store on Dexie over fake-indexeddb (the native store is expo-sqlite; the logic above it is the same); replaced are only
// the router (no navigation in Jest), the scene context of the tab layout and the safe area.
// r14-gf16 (GF16, Z-3): every view also with the on-screen keyboard coming over it (42 % of the height) and going down – the board
// and the files' editor take a room as tall below their content and scroll the place being written above it (a scroll view
// answers its frame as the native layout gives it; the cases in writeAboveKeyboard*.test.tsx check the places).
// r14-gf15 (GF15): the board's KW cells at both iPad widths with „voll“ – each range in the stage of core/layout/kwLabel, at most
// two lines.
// r14-gf14 (GF14 requirement 3): every route's error boundary as Expo Router mounts it – a failure while drawing shows the error
// page (a tab with its topbar), „Fehlertext teilen“ opens the share sheet, „Neu laden“ draws the route again.
// r14-rb1 (E6, requirement 5 (b)): in every view and both profiles each drawn Text and TextInput carries maxFontSizeMultiplier
// MAX_FONT_SCALE (the text shell src/ui/common/AppText) – no exception (uncappedTexts).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { type ErrorBoundaryProps, router } from 'expo-router';
import { Try } from 'expo-router/build/views/Try';
import type { ComponentType, ReactElement } from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, Share, StyleSheet, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute, { ErrorBoundary as BoardBoundary } from '@/app/(tabs)/index';
import CalendarRoute, { ErrorBoundary as CalendarBoundary } from '@/app/(tabs)/calendar';
import FilesRoute, { ErrorBoundary as FilesBoundary } from '@/app/(tabs)/dateien';
import PinboardRoute, { ErrorBoundary as PinboardBoundary } from '@/app/(tabs)/pinnwand';
import DayPlanRoute, { ErrorBoundary as DayPlanBoundary } from '@/app/(tabs)/tagesplan';
import PhotosRoute, { ErrorBoundary as PhotosBoundary } from '@/app/(tabs)/fotos';
import NotFoundScreen from '@/app/+not-found';
import DocumentRoute, { ErrorBoundary as DocumentBoundary } from '@/app/doc/[id]';
import ImageRoute, { ErrorBoundary as ImageBoundary } from '@/app/image/[id]';
import ItemRoute, { ErrorBoundary as ItemBoundary } from '@/app/item/[id]';
import SettingsRoute, { ErrorBoundary as SettingsBoundary } from '@/app/settings';
import SyncRoute, { ErrorBoundary as SyncBoundary } from '@/app/sync';
import type { ViewKey } from '@/core/domain/types';
import { boardMetricsFor } from '@/core/layout/breakpoints';
import { kwRangeLabel } from '@/core/layout/kwLabel';
import { boardWeeks } from '@/core/layout/weekWindow';
import { FULL_ITEM_ID, FULL_ROUTINE_LABEL_ID, FULL_SERIES_ID } from '@/core/store/seedVoll';
import { CRASH_SWITCH, type CrashRoute, crashText } from '@/dev/crashSwitch';
import { ERROR_CLOSE, ERROR_RELOAD, ERROR_SHARE, ERROR_TITLE } from '@/ui/app/ErrorPage';
import { PHOTOS_TEXT } from '@/ui/app/PhotosPage';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { DragProvider } from '@/ui/drag/DragContext';
import { PanelEdge } from '@/ui/inspector/PanelEdge';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { MAX_FONT_SCALE } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';
import { DAYPLAN_LIVE } from '@/core/dayplan/stage';
import { PLACEHOLDER_BADGE } from '@/ui/app/PlaceholderPage';

import { type HitNode, hitTestBlockers } from './hitTestable';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// the route's parameters (the detail route reads its item id); `mock…` so the hoisted factory may read it
let mockParams: Record<string, string> = {};
let mockPath = '/';
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => mockPath,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// the tab layout's scene context (src/app/(tabs)/_layout.tsx): each view rendered here is the shown one
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

type Device = { name: string; width: number; height: number };
const DEVICES: Device[] = [
  { name: 'iPad quer', width: 1180, height: 820 },
  { name: 'iPad hoch', width: 820, height: 1180 },
  { name: 'iPhone', width: 390, height: 844 },
];
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };

/**
 * A route: its view key in the tab layout's scene (none above the tabs), its path and its parameters; `shows`: a text that must
 * be mounted after the layout (the pinboard's delete zone, where N214-1 crashed: always mounted, shown only while a card is lifted).
 */
type Route = { name: string; path: string; view?: ViewKey; make: () => ReactElement; params?: () => Record<string, string>; shows?: string };
const firstItemId = () => Object.keys(useAppStore.getState().items).sort()[0];
const ROUTES: Route[] = [
  { name: 'Wochenboard', path: '/', view: 'board', make: () => <BoardRoute /> },
  { name: 'Kalender', path: '/calendar', view: 'calendar', make: () => <CalendarRoute /> },
  { name: 'Pinnwand', path: '/pinnwand', view: 'canvas', make: () => <PinboardRoute />, shows: 'Von der Pinnwand entfernen' },
  // r14-tp2: the day plan of 1.1 – its head with ‹ Heute › must stand
  { name: 'Tagesplan', path: '/tagesplan', view: 'dayplan', make: () => <DayPlanRoute />, shows: DAYPLAN_LIVE ? 'Heute' : PLACEHOLDER_BADGE },
  { name: 'Markdown', path: '/dateien', view: 'library', make: () => <FilesRoute /> },
  // r14-ph (ME20): the sixth view, a page that comes later – its sentence must stand
  { name: 'Fotos', path: '/fotos', view: 'photos', make: () => <PhotosRoute />, shows: PHOTOS_TEXT },
  { name: 'Einstellungen', path: '/settings', make: () => <SettingsRoute /> },
  { name: 'Details eines Elements', path: '/item', make: () => <ItemRoute />, params: () => ({ id: firstItemId() }) },
];

type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

/** How long the scan lets transitions end before it reads the views at rest (a card's fade-in after the neighbours' glide). */
const SCAN_SETTLE_MS = 600;

/**
 * Known findings of the scan that are no resting design (not a control that rests invisible like the board's field did) – each
 * with its reason. Key „<route> · <device> · <profile>“, value: the findings exactly as deadControls words them (R14-GF5-B3: the
 * whole line, a control inside a card with that card's name – never a start that would cover the same control of another card).
 * Tolerated, not required: the one below depends on the order of the cases (run alone it shows, in the whole file not), so a
 * finding that no longer shows cannot fail here – fixed, its entry goes (Nachweis of the fix).
 */
const KNOWN_DEAD: Record<string, { findings: string[]; grund: string }> = {
  'Wochenboard · iPad quer · voll': {
    findings: [
      'Morgenroutine: Dehnen, Wasser trinken, Tagesplan lesen und offene Punkte aus https://example.org/routine/morgens abhaken, ' +
        'Kategorie Gewohnheit, jeden Morgen, Ehrenamt, Verein und Nachbarschaftshilfe, mit Kurznotiz: Vorfahr 2 View opacity 0 ' +
        '(iOS: alpha < 0,01 fällt aus dem Hit-Test)',
      'Erledigt (in „Morgenroutine: Dehnen, Wasser trinken, T“): Vorfahr 4 View opacity 0 (iOS: alpha < 0,01 fällt aus dem Hit-Test)',
    ],
    grund:
      'R14-GF5-F1, settled in the Sammelrunde Los 1.0.1 as an artefact of this harness: run alone (jest -t), the routine card ' +
      '„Morgenroutine“ of the profile „voll“ mounts as an appearing card (its fade at 0) and Board drives the fade one frame later ' +
      '(driveFades: value 1, no delay – probe with a log in driveFades, .werkstatt/r18/schluss/fade-probe.log). The Reanimated mock ' +
      '(jest.setup.ts) evaluates useAnimatedStyle only in a render and keeps SharedValues in plain JS, and WeekRow does not render ' +
      'for a fade (memo without fadeIn) – so the rendered tree keeps opacity 0 while the value is 1; natively the mapper sets the ' +
      'opacity when the value changes. In the whole file the card is no appearing card (another layout was published before).',
  },
};

/** The accessible name of a rendered instance (accessibilityLabel, aria-label or testID), undefined without one. */
function labelOf(n: HitNode): string | undefined {
  const l = n.props.accessibilityLabel ?? n.props['aria-label'] ?? n.props.testID;
  return l === undefined || l === null || l === '' ? undefined : String(l);
}

/** Roles of a control a finger means to hit (React Native's accessibilityRole or role). */
const CONTROL_ROLES = new Set(['button', 'link', 'checkbox', 'switch', 'tab', 'menuitem', 'radio', 'slider', 'togglebutton', 'combobox']);

/**
 * r14-gf5 (Auftrag runde14-1.0.1 Paket GF5 requirement 1, the scan „nach weiteren solchen Stellen in der ganzen App“; N214-2):
 * every control at rest that only an opacity below 0.01 takes out of the hit test – the browser hits it, iOS does not (alpha below
 * 0.01 leaves the hit test with its subtree). A control taken out on purpose says so with pointerEvents or display, the same on
 * every platform, and is not listed.
 */
function deadControls(): string[] {
  const controls = root().queryAll((i) => typeof i.type === 'string' && CONTROL_ROLES.has(String(i.props.accessibilityRole ?? i.props.role ?? '')));
  const out: string[] = [];
  for (const c of controls) {
    const blockers = hitTestBlockers(c as unknown as HitNode);
    if (blockers.length === 0 || !blockers.every((b) => b.why.startsWith('opacity'))) continue;
    const name = labelOf(c as unknown as HitNode) ?? '?';
    // R14-GF5-B3: the first named control under the hiding view names the place – the check box „Erledigt“ of a card says which
    // card, so a tolerated finding stands for exactly that card, never for the same control of another one
    let hider = c as unknown as HitNode & Inst;
    for (let depth = 0; depth < blockers[0].depth || typeof hider.type !== 'string'; ) {
      hider = hider.parent as HitNode & Inst;
      if (typeof hider.type === 'string') depth += 1;
    }
    const first = hider.queryAll((i) => typeof i.type === 'string' && CONTROL_ROLES.has(String(i.props.accessibilityRole ?? i.props.role ?? '')) && labelOf(i as unknown as HitNode) !== undefined)[0];
    const where = first && first !== c ? ` (in „${labelOf(first as unknown as HitNode)!.slice(0, 40)}“)` : '';
    out.push(`${name}${where}: ${blockers.map((b) => `${b.depth === 0 ? 'Knopf' : `Vorfahr ${b.depth}`} ${b.type} ${b.why}`).join(', ')}`);
  }
  return [...new Set(out)];
}

/** The text a rendered instance holds directly (strings and numbers among its children), shortened for a finding. */
function ownText(n: Inst): string {
  const kids = ([] as unknown[]).concat(n.props.children ?? []);
  const s = kids.filter((k) => typeof k === 'string' || typeof k === 'number').join('');
  return (s || String(n.props.value ?? n.props.placeholder ?? n.props.accessibilityLabel ?? '')).slice(0, 40);
}

/**
 * r14-rb1 (E6, requirement 5 (b)): every drawn Text and TextInput (the host components of React Native's mock) without the cap of
 * the system's text size – one that came straight from react-native or a library's own text. Each finding once.
 */
function uncappedTexts(): string[] {
  const texts = root().queryAll((i) => i.type === 'Text' || i.type === 'TextInput');
  const out = texts.filter((t) => t.props.maxFontSizeMultiplier !== MAX_FONT_SCALE).map((t) => `${String(t.type)} „${ownText(t)}“: maxFontSizeMultiplier ${String(t.props.maxFontSizeMultiplier)}`);
  return [...new Set(out)];
}

/** How many Text and TextInput the view draws (the check above is no check without them). */
function drawnTexts(): number {
  return root().queryAll((i) => i.type === 'Text' || i.type === 'TextInput').length;
}

/** Every view with an onLayout handler gets the screen's size (minus the bars), as the native layout pass would give it. */
async function layOut(d: Device): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
  });
}

/** Let effects, store loads and timers of a few frames run inside act. */
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** r14-gf16: the keyboard's listeners as the views register them (iOS: keyboardWillShow / keyboardWillHide). */
const keyListeners: Record<string, Set<(e: unknown) => void>> = {};
/** The on-screen keyboard comes over the device's screen (42 % of its height), then goes down again. */
async function keyboardUpAndDown(d: Device): Promise<void> {
  const keys = Math.round(d.height * 0.42);
  const emit = (name: string, e: unknown) => {
    for (const fn of [...(keyListeners[name] ?? [])]) fn(e);
  };
  await act(async () => emit('keyboardWillShow', { endCoordinates: { height: keys, screenY: d.height - keys, screenX: 0, width: d.width } }));
  await settle(60);
  await act(async () => emit('keyboardWillHide', { endCoordinates: { height: 0, screenY: d.height, screenX: 0, width: d.width } }));
  await settle();
}

const errors: string[] = [];
const rejections: string[] = [];
const onRejection = (reason: unknown) => rejections.push(reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason));
const original = Dimensions.get('window');
let consoleError: ReturnType<typeof jest.spyOn>;

beforeAll(async () => {
  consoleError = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' ').slice(0, 600));
  });
  process.on('unhandledRejection', onRejection);
  // r14-gf16: the keyboard's events by hand; a scroll view's frame as the screen below the top inset
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    (keyListeners[name] ??= new Set()).add(fn);
    return { remove: () => void keyListeners[name]?.delete(fn) };
  }) as never);
  jest
    .spyOn(ScrollView.prototype as unknown as { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void }, 'measureInWindow')
    .mockImplementation((cb) => {
      const w = Dimensions.get('window');
      cb(0, INSETS.top, w.width, w.height - INSETS.top);
    });
  setRepositoryForTests(createRepository(createDb('native-views')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});

afterAll(() => {
  Dimensions.set({ window: original, screen: original });
  process.off('unhandledRejection', onRejection);
  consoleError.mockRestore();
});

/** Every route at every device: rendered, laid out, no exception and no console.error (`profile`: the data the route sees). */
function routeCases(profile: 'beispiel' | 'voll'): void {
  for (const d of DEVICES) {
    for (const r of ROUTES) {
      it(`${r.name} renders and lays out without an exception or console.error: ${d.name} (${d.width}×${d.height})${profile === 'voll' ? ', Profil „voll“' : ''}`, async () => {
        Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
        // r14-gf12: with „voll“ the item route shows the item with every field
        mockParams = profile === 'voll' && r.params ? { id: FULL_ITEM_ID } : (r.params?.() ?? {});
        mockPath = r.path;
        errors.length = 0;
        rejections.length = 0;
        const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
        await render(
          <GestureHandlerRootView style={{ flex: 1 }}>
            <SafeAreaProvider initialMetrics={metrics}>
              <DragProvider>
                <ThemeProvider>
                  <ViewKeyContext.Provider value={r.view ?? null}>{r.make()}</ViewKeyContext.Provider>
                </ThemeProvider>
              </DragProvider>
            </SafeAreaProvider>
          </GestureHandlerRootView>,
        );
        await settle();
        for (let round = 0; round < 3; round++) {
          await layOut(d);
          await settle();
        }
        // r14-gf16: the keyboard over the view and down again
        await keyboardUpAndDown(d);
        const nodes = root().queryAll(() => true).length;
        const shown = r.shows === undefined || screen.queryAllByText(r.shows).length > 0;
        // r14-gf5: no control at rest that only an opacity below 0.01 hides – iOS would not hit it. At rest: a card that appeared
        // with a relayout fades in after its neighbours' glide (Board waitingFades) – the scan waits for that
        await settle(SCAN_SETTLE_MS);
        const dead = deadControls();
        // r14-rb1: every drawn text carries the cap of the system's text size
        const uncapped = uncappedTexts();
        const texts = drawnTexts();
        await screen.unmount();
        await settle(5);
        expect({ errors, rejections }).toEqual({ errors: [], rejections: [] });
        expect(nodes).toBeGreaterThan(20);
        expect(shown).toBe(true);
        expect(texts).toBeGreaterThan(0);
        expect(uncapped).toEqual([]);
        // a known finding may occur (it depends on the order of the cases: run alone it shows, in the whole file not)
        const known = KNOWN_DEAD[`${r.name} · ${d.name} · ${profile}`];
        expect(dead.filter((f) => !known?.findings.includes(f))).toEqual([]);
      });
    }
  }
}

describe('native views (iOS)', () => {
  it('runs as iOS with the beispiel data: items, columns and pinboard cards', () => {
    expect(Platform.OS).toBe('ios');
    const s = useAppStore.getState();
    let cards = 0;
    for (const m of s.canvasCards.values()) cards += m.size;
    expect(Object.keys(s.items).length).toBeGreaterThan(10);
    expect(s.columns.length).toBeGreaterThan(2);
    expect(cards).toBeGreaterThan(0);
  });

  routeCases('beispiel');
});

// r14-fo (Auftrag runde14-1.0.2-teil-b Paket FO requirement 3, 5 and 7 (c), (e); E11, Robin N224 „Das Problem heute sieht man quer
// vom Kalender nichts.“, N235 Ansatz A R1 „Ränder 47/47/21“): the iPhone across – 844 × 390 with the notch on a side (47 px left
// and right) and the home indicator (21 px below). Every route renders without an exception; the views of the bar show the
// phone's form (its view switcher, no tabs of the wide bar); no control and no text lies in the safe area: each stands inside a
// view that pads the sides (or is placed beyond them), and nothing placed at the bottom edge lies under the home indicator. Jest
// has no layout, so the check reads the styles on the way up from each control and text (absolutely placed views count with their
// own offset, their parent's padding does not – they stand in its padding box, as in Yoga).
const LANDSCAPE: Device = { name: 'iPhone quer', width: 844, height: 390 };
const LANDSCAPE_INSETS = { top: 0, left: 47, right: 47, bottom: 21 };

type Host = Inst & { parent: Host | null };
const styleOf = (n: Host): ViewStyle => (StyleSheet.flatten(n.props.style as ViewStyle) ?? {}) as ViewStyle;
const px = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** Side or bottom of the safe area a control or text reaches into (Jest: from the styles on its way up), else undefined. */
function safeAreaMiss(node: Host): string | undefined {
  const sides = { left: false, right: false };
  let bottomAnchored: number | undefined;
  let bottomOk = false;
  let fromAbsolute = { left: false, right: false, bottom: false };
  for (let n: Host | null = node; n; n = n.parent) {
    if (typeof n.type !== 'string') continue;
    // a scroll view's content pads through contentContainerStyle (the mock draws its content without that view)
    const content = StyleSheet.flatten(n.props.contentContainerStyle as ViewStyle) as ViewStyle | undefined;
    const s = { ...(content ?? {}), ...styleOf(n), ...(content ? { paddingLeft: px(content.paddingLeft) || px(styleOf(n).paddingLeft), paddingRight: px(content.paddingRight) || px(styleOf(n).paddingRight) } : {}) } as ViewStyle;
    if (s.display === 'none') return undefined;
    // r14-ka1: a view placed at the bottom of something inside a scroll view's content (a time range's load line in the calendar's
    // week, which the phone across now starts with, E14) stands at that content's bottom, not at the screen's – it scrolls clear of
    // the home indicator (the content keeps the room of the floating pair below, fabScrollReserve)
    if (content !== undefined && bottomAnchored !== undefined) bottomOk = true;
    // this view's padding holds its in-flow child on the way (not one placed absolutely along that side)
    if (!fromAbsolute.left && px(s.paddingLeft ?? s.paddingHorizontal ?? s.padding) >= LANDSCAPE_INSETS.left) sides.left = true;
    if (!fromAbsolute.right && px(s.paddingRight ?? s.paddingHorizontal ?? s.padding) >= LANDSCAPE_INSETS.right) sides.right = true;
    if (bottomAnchored !== undefined && !fromAbsolute.bottom && px(s.paddingBottom ?? s.paddingVertical ?? s.padding) >= LANDSCAPE_INSETS.bottom) bottomOk = true;
    if (px(s.marginLeft ?? s.marginHorizontal ?? s.margin) >= LANDSCAPE_INSETS.left) sides.left = true;
    if (px(s.marginRight ?? s.marginHorizontal ?? s.margin) >= LANDSCAPE_INSETS.right) sides.right = true;
    fromAbsolute = { left: false, right: false, bottom: false };
    if (s.position === 'absolute') {
      if (typeof s.left === 'number') {
        if (s.left >= LANDSCAPE_INSETS.left) sides.left = true;
        fromAbsolute.left = true;
      }
      if (typeof s.right === 'number') {
        if (s.right >= LANDSCAPE_INSETS.right) sides.right = true;
        fromAbsolute.right = true;
      }
      // placed at the bottom edge (a fill with top and bottom is a page that scrolls, not placed at the edge)
      if (typeof s.bottom === 'number' && typeof s.top !== 'number' && bottomAnchored === undefined) {
        bottomAnchored = s.bottom;
        if (s.bottom >= LANDSCAPE_INSETS.bottom) bottomOk = true;
        fromAbsolute.bottom = true;
      }
    }
  }
  const out = [!sides.left && 'links', !sides.right && 'rechts', bottomAnchored !== undefined && !bottomOk && `unten (bottom ${bottomAnchored})`].filter(Boolean);
  return out.length ? out.join(', ') : undefined;
}

/** Every drawn control and text that reaches into the safe area (each finding once). */
function safeAreaFindings(): string[] {
  const nodes = root().queryAll(
    (i) => typeof i.type === 'string' && (i.type === 'Text' || i.type === 'TextInput' || CONTROL_ROLES.has(String(i.props.accessibilityRole ?? i.props.role ?? ''))),
  ) as Host[];
  const out: string[] = [];
  for (const n of nodes) {
    const miss = safeAreaMiss(n);
    if (miss) out.push(`${String(n.type)} „${labelOf(n as unknown as HitNode) ?? ownText(n)}“: ${miss}`);
  }
  return [...new Set(out)];
}

describe('r14-fo: the iPhone across (844 × 390, safe area 47/47/21, E11)', () => {
  for (const r of ROUTES) {
    it(`${r.name}: renders in the phone's operation, no control and no text in the safe area`, async () => {
      const d = LANDSCAPE;
      Dimensions.set({ window: { width: d.width, height: d.height, scale: 3, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 3, fontScale: 1 } });
      mockParams = r.params?.() ?? {};
      mockPath = r.path;
      errors.length = 0;
      rejections.length = 0;
      const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: LANDSCAPE_INSETS };
      await render(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider initialMetrics={metrics}>
            <DragProvider>
              <ThemeProvider>
                <ViewKeyContext.Provider value={r.view ?? null}>{r.make()}</ViewKeyContext.Provider>
              </ThemeProvider>
            </DragProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>,
      );
      await settle();
      for (let round = 0; round < 3; round++) {
        const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
        await act(async () => {
          for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width - LANDSCAPE_INSETS.left - LANDSCAPE_INSETS.right, height: d.height - LANDSCAPE_INSETS.bottom } } });
        });
        await settle();
      }
      await settle(SCAN_SETTLE_MS);
      const switchers = root().queryAll((i) => typeof i.type === 'string' && String(i.props.accessibilityLabel ?? '').startsWith('Ansicht wechseln')).length;
      const tabs = root().queryAll((i) => typeof i.type === 'string' && i.props.accessibilityRole === 'tablist' && i.props.accessibilityLabel === 'Ansichten').length;
      const findings = safeAreaFindings();
      const nodes = root().queryAll(() => true).length;
      await screen.unmount();
      await settle(5);
      expect({ errors, rejections }).toEqual({ errors: [], rejections: [] });
      expect(nodes).toBeGreaterThan(20);
      // the phone's form (requirement 3): the bar's views show the phone's view switcher, never the tabs of the wide bar
      if (r.view) {
        expect(switchers).toBeGreaterThan(0);
        expect(tabs).toBe(0);
      }
      expect(findings).toEqual([]);
    });
  }

  // the counter-check: the same board told no safe area (insets 0) pads nothing – the check finds its controls at the sides and its
  // „+“ under the home indicator; without it the check would be no check
  it('counter-check: the board without its safe area has controls in the 47/47/21 margins', async () => {
    const d = LANDSCAPE;
    Dimensions.set({ window: { width: d.width, height: d.height, scale: 3, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 3, fontScale: 1 } });
    mockParams = {};
    mockPath = '/';
    errors.length = 0;
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <DragProvider>
            <ThemeProvider>
              <ViewKeyContext.Provider value="board">
                <BoardRoute />
              </ViewKeyContext.Provider>
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    await layOut(d);
    await settle(SCAN_SETTLE_MS);
    const findings = safeAreaFindings();
    await screen.unmount();
    await settle(5);
    expect(errors).toEqual([]);
    expect(findings.some((f) => f.includes('links') && f.includes('rechts'))).toBe(true);
    expect(findings.some((f) => f.includes('unten'))).toBe(true);
  });
});

// r14-gf12 (Auftrag runde14-1.0.1 Paket GF12 requirement 5): every view again with the test profile „voll“ (seedVoll.ts) – long
// names and titles, every field, 8 and 30 elements in a cell, the year's turn – as the iOS app renders it
describe('native views (iOS), Profil „voll“', () => {
  beforeAll(async () => {
    await act(async () => {
      await useAppStore.getState().loadSeed({ profile: 'voll' });
    });
  });

  it('holds the profile: 8 columns, 12 categories and the routine’s one, the item with every field, the routine', () => {
    const s = useAppStore.getState();
    expect(s.columns).toHaveLength(8);
    // 12 on the first column, one on the routine's (r14-gf3, R14-GF12-B5)
    expect(s.labels.size).toBe(13);
    expect(s.items[FULL_ITEM_ID]?.note).toBeTruthy();
    expect(s.recurrences.get(FULL_SERIES_ID)?.weekdays).toEqual([1, 3, 5]);
    expect(s.recurrences.get(FULL_SERIES_ID)?.labelId).toBe(FULL_ROUTINE_LABEL_ID);
  });

  routeCases('voll');

  // r14-gf15 (Auftrag runde14-1.0.1 Paket GF15 requirement 2; Robin's pictures 4 and 9 are native: „28. Dez 2026 – 3. Jän 2027“ ran
  // over „KW 1“): natively each KW cell draws its range in the stage the core chose for its width (core/layout/kwLabel), at most two
  // lines – the row is that tall (RowModel.minHeight), the same rule as in the web
  for (const d of DEVICES.filter((x) => x.width >= 768)) {
    it(`r14-gf15: the KW cells draw the stage of kwRangeLabel on at most two lines, the rows as tall as they need: ${d.name}`, async () => {
      Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
      mockParams = {};
      mockPath = '/';
      errors.length = 0;
      const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
      await render(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider initialMetrics={metrics}>
            <DragProvider>
              <ThemeProvider>
                <ViewKeyContext.Provider value="board">
                  <BoardRoute />
                </ViewKeyContext.Provider>
              </ThemeProvider>
            </DragProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>,
      );
      await settle();
      for (let round = 0; round < 3; round++) {
        await layOut(d);
        await settle();
      }
      const kwWidth = boardMetricsFor(d.width, true).kwWidth;
      const s = useAppStore.getState();
      const stages = new Set(boardWeeks(s.loadedFrom, s.loadedTo).map((w) => kwRangeLabel(w, kwWidth).text));
      // every text that starts like a week's range („16.11.–“, „5.–“, „30. Nov –“): the KW cells' ranges
      const looksLikeRange = (t: unknown) => typeof t === 'string' && /^\d{1,2}\.(\d{1,2}\.)?( [A-ZÄ][a-zä]{2}( \d{4})? )?–/.test(t);
      const drawn = root()
        .queryAll((i) => i.type === 'Text' && looksLikeRange(i.props.children))
        .map((i) => ({ text: i.props.children as string, lines: i.props.numberOfLines }));
      await screen.unmount();
      await settle(5);
      expect(errors).toEqual([]);
      expect(drawn.length).toBeGreaterThan(0);
      for (const r of drawn) {
        expect(stages.has(r.text)).toBe(true);
        expect(r.lines).toBe(2);
      }
    });
  }
});

// r14-gf14 (Auftrag runde14-1.0.1 Paket GF14 requirement 3, Systemanalyse Z-7): every route's error boundary as Expo Router mounts
// it (its Try with the route's `ErrorBoundary` export, useScreens fromImport). A failure while drawing (the test switch
// src/dev/crashSwitch.ts) shows the calm error page – a tab inside its shell with the topbar – with „Neu laden“ and „Fehlertext
// teilen“ (the share sheet gets the error text); „Neu laden“ draws the route again. Before, natively the app ended.
// R14-GF14-B2/B4: all ten routes – also „Sync & Geräte“, a document and a picture; a full-screen route's page has „Schließen“
// (its own way back: no history here, so to `leavesTo`), a tab's has none (its topbar stays).
// `drawn`: what the route shows when it draws itself again (else: more than 20 nodes – the picture route without a picture is small)
const BOUNDARIES: Record<string, { boundary: ComponentType<ErrorBoundaryProps>; crash: CrashRoute; topbar: boolean; leavesTo?: string; drawn?: string }> = {
  Wochenboard: { boundary: BoardBoundary, crash: 'wochenboard', topbar: true },
  Kalender: { boundary: CalendarBoundary, crash: 'kalender', topbar: true },
  Pinnwand: { boundary: PinboardBoundary, crash: 'pinnwand', topbar: true },
  Tagesplan: { boundary: DayPlanBoundary, crash: 'tagesplan', topbar: true },
  Markdown: { boundary: FilesBoundary, crash: 'editor', topbar: true },
  Fotos: { boundary: PhotosBoundary, crash: 'fotos', topbar: true },
  Einstellungen: { boundary: SettingsBoundary, crash: 'einstellungen', topbar: false, leavesTo: '/' },
  'Details eines Elements': { boundary: ItemBoundary, crash: 'details', topbar: false, leavesTo: '/' },
  'Sync & Geräte': { boundary: SyncBoundary, crash: 'sync', topbar: false, leavesTo: '/' },
  Dokument: { boundary: DocumentBoundary, crash: 'dokument', topbar: false, leavesTo: '/' },
  Bild: { boundary: ImageBoundary, crash: 'bild', topbar: false, leavesTo: '/pinnwand', drawn: 'Bild nicht gefunden – vielleicht von der Pinnwand entfernt.' },
};
/** The routes the boundaries cover beyond the scan's (a document of the beispiel data; a picture the data does not hold). */
const BOUNDARY_ROUTES: Route[] = [
  ...ROUTES,
  { name: 'Sync & Geräte', path: '/sync', make: () => <SyncRoute /> },
  { name: 'Dokument', path: '/doc', make: () => <DocumentRoute />, params: () => ({ id: 'lib-1' }) },
  { name: 'Bild', path: '/image', make: () => <ImageRoute />, params: () => ({ id: 'kein-bild' }) },
];

describe('r14-gf14: the error boundary of every route (iOS, iPhone)', () => {
  const d = DEVICES[2];
  let share: ReturnType<typeof jest.spyOn>;
  beforeAll(() => {
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
  });
  afterAll(() => {
    share.mockRestore();
    delete (globalThis as Record<string, unknown>)[CRASH_SWITCH];
  });

  for (const r of BOUNDARY_ROUTES) {
    it(`${r.name}: a failure while drawing shows the error page, „Neu laden“ draws the route again`, async () => {
      const { boundary: Boundary, crash, topbar, leavesTo, drawn } = BOUNDARIES[r.name];
      Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
      mockParams = r.params?.() ?? {};
      mockPath = r.path;
      errors.length = 0;
      share.mockClear();
      (globalThis as Record<string, unknown>)[CRASH_SWITCH] = crash;
      const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
      await render(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider initialMetrics={metrics}>
            <DragProvider>
              <ThemeProvider>
                <ViewKeyContext.Provider value={r.view ?? null}>
                  <Try catch={Boundary}>{r.make()}</Try>
                </ViewKeyContext.Provider>
              </ThemeProvider>
            </DragProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>,
      );
      await settle();
      await layOut(d);
      await settle();
      expect(screen.getByText(ERROR_TITLE)).toBeTruthy();
      expect(screen.getByText(new RegExp(crashText(crash).replace(/[()]/g, '\\$&')))).toBeTruthy();
      // Sammelrunde Los 1.0.2-A (R14-RB1-B2; E6): the error page's texts carry the cap of the system's text size too
      const uncappedOnError = uncappedTexts();
      // a tab keeps its topbar: the other views stay one tap away
      expect(screen.queryAllByLabelText(/^Ansicht/).length > 0).toBe(topbar);
      const reload = screen.getByLabelText(ERROR_RELOAD);
      const shareButton = screen.getByLabelText(ERROR_SHARE);
      expect([reload.props.accessibilityRole ?? reload.props.role, shareButton.props.accessibilityRole ?? shareButton.props.role]).toEqual(['button', 'button']);
      await fireEvent.press(shareButton);
      expect(share).toHaveBeenCalledTimes(1);
      expect((share.mock.calls[0][0] as { message: string }).message).toContain(crashText(crash));
      // R14-GF14-B2: a full-screen route's page leads back („Schließen“, a full touch target); a tab's leaves that to its topbar
      const closeButton = screen.queryByLabelText(ERROR_CLOSE);
      expect(closeButton !== null).toBe(!!leavesTo);
      if (closeButton && leavesTo) {
        expect(Number(StyleSheet.flatten(closeButton.props.style as ViewStyle).minHeight)).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
        const replace = router.replace as jest.Mock;
        replace.mockClear();
        await fireEvent.press(closeButton);
        expect(replace).toHaveBeenCalledWith(leavesTo);
      }
      // the error is gone: „Neu laden“ draws the route itself
      delete (globalThis as Record<string, unknown>)[CRASH_SWITCH];
      await fireEvent.press(reload);
      await settle();
      await layOut(d);
      await settle();
      const nodes = root().queryAll(() => true).length;
      const pageGone = screen.queryByText(ERROR_TITLE) === null;
      const routeShown = drawn ? screen.queryByText(drawn) !== null : nodes > 20;
      // R14-RB1-B2: the route drawn at rest – also „Sync & Geräte“, a document and a picture, which the scan above does not draw
      const uncapped = uncappedTexts();
      const texts = drawnTexts();
      await screen.unmount();
      await settle(5);
      // React reports the caught error (console.error) – only the test's own crash may be in it
      expect(errors.filter((e) => !e.includes('Testabsturz'))).toEqual([]);
      expect(pageGone).toBe(true);
      expect(routeShown).toBe(true);
      expect(uncappedOnError).toEqual([]);
      expect(texts).toBeGreaterThan(0);
      expect(uncapped).toEqual([]);
    });
  }
});

// Sammelrunde Los 1.0.2-A (R14-RB1-B2; E6): the page of an unknown address (+not-found.tsx, changed by r14-rb1) – every text with
// the cap of the system's text size
describe('r14-rb1: the page of an unknown address (iOS, iPhone)', () => {
  it('„Diese Seite gibt es nicht.“ draws every text with maxFontSizeMultiplier MAX_FONT_SCALE', async () => {
    const d = DEVICES[2];
    Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
    mockPath = '/gibt-es-nicht';
    errors.length = 0;
    const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NotFoundScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    await settle();
    expect(screen.getByText('Diese Seite gibt es nicht.')).toBeTruthy();
    const uncapped = uncappedTexts();
    const texts = drawnTexts();
    await screen.unmount();
    await settle(5);
    expect(errors).toEqual([]);
    expect(texts).toBeGreaterThanOrEqual(3);
    expect(uncapped).toEqual([]);
  });
});

// Sammelrunde Los 1.0.1 (R14-GF17-B5; GF17 requirement 2 „Spalten verwalten“ führt zu „Spalten“): natively the settings opened with
// `?abschnitt=spalten` scroll to the section once the sheet and the section's wrapper are laid out (useSectionJump: onLayout →
// scrollTo at sheet.y + section.y); without the parameter they stay at the top
describe('r14-gf17: the settings open at „Spalten“ (iOS, iPhone)', () => {
  const d = DEVICES[2];
  const scrollTo = (ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo;
  const byLayout = (name: string) => root().queryAll((i) => typeof i.type === 'string' && typeof i.props.onLayout === 'function' && (i.props.onLayout as { name?: string }).name === name);

  async function openSettings(params: Record<string, string>): Promise<void> {
    Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
    mockParams = params;
    mockPath = '/settings';
    const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={metrics}>
          <DragProvider>
            <ThemeProvider>
              <SettingsRoute />
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    await settle();
  }

  async function layOutJump(): Promise<void> {
    const [sheet] = byLayout('onSheetLayout');
    const [section] = byLayout('onSectionLayout');
    // the sheet and the section „Spalten“ report their layouts
    expect(sheet).toBeDefined();
    expect(section).toBeDefined();
    scrollTo.mockClear();
    await act(async () => (sheet.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 16, width: d.width, height: 3000 } } }));
    await act(async () => (section.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 1240, width: d.width - 32, height: 600 } } }));
  }

  it('?abschnitt=spalten: the scroll view goes to sheet.y + section.y once both are laid out', async () => {
    await openSettings({ abschnitt: 'spalten' });
    await layOutJump();
    const calls = scrollTo.mock.calls.map((c) => c[0] as { y?: number; animated?: boolean });
    await screen.unmount();
    mockParams = {};
    expect(calls.at(-1)).toEqual({ y: 16 + 1240, animated: false });
  });

  it('without the parameter the settings stay at the top', async () => {
    await openSettings({});
    await layOutJump();
    const calls = scrollTo.mock.calls.length;
    await screen.unmount();
    expect(calls).toBe(0);
  });
});

// r14-sl1 (Auftrag runde14-1.0.2-teil-b Paket SL1 requirement 3 and Abnahme (c) „Jest nativ: Umschalter sichtbar, Kompakt breit
// füllt die Ansicht“; E17, E19): the board's panel at the iPad, natively – beside the board (no overlay), the switch „Leiste
// breiter“ in its head; at 820 × 1180 (compact) „breit“ lays the hull over the whole view (absolute, the view's width) while a spacer
// keeps the narrow stage's room beside the board; the switch leads back to narrow.
describe('r14-sl1: the board’s panel in stages at the iPad (iOS)', () => {
  const hulls = () => root().queryAll((i) => typeof i.type === 'string' && (StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle | undefined)?.overflow === 'hidden' && !!i.queryAll((c) => c.props.accessibilityLabel === 'Schließen').length);

  async function openBoard(d: Device): Promise<void> {
    Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
    mockParams = {};
    mockPath = '/';
    const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: { ...INSETS, left: 0, right: 0 } };
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={metrics}>
          <DragProvider>
            <ThemeProvider>
              <ViewKeyContext.Provider value="board">
                <BoardRoute />
              </ViewKeyContext.Provider>
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    await layOut(d);
    await settle();
    await act(async () => useAppStore.getState().select(firstItemId()));
    await settle(60);
  }

  it('1180 × 820: the panel beside the board (no overlay), 384 wide; „Leiste breiter“ in its head sets 480, „Leiste schmaler“ 384', async () => {
    await openBoard({ name: 'iPad quer', width: 1180, height: 820 });
    // no overlay (its VoiceOver escape „Details schließen“ is the overlay's)
    expect(screen.queryAllByLabelText('Details schließen')).toHaveLength(0);
    const widen = screen.getByLabelText('Leiste breiter');
    const widthOf = () => (StyleSheet.flatten(hulls()[0]?.props.style as ViewStyle) as ViewStyle).width;
    expect(widthOf()).toBe(384);
    await act(async () => fireEvent.press(widen));
    await settle();
    expect(screen.getByLabelText('Leiste schmaler')).toBeTruthy();
    expect(widthOf()).toBe(480);
    await act(async () => fireEvent.press(screen.getByLabelText('Leiste schmaler')));
    await settle();
    expect(widthOf()).toBe(384);
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  });

  it('820 × 1180 (compact): „breit“ lays the hull over the whole view (absolute, 820), a spacer keeps 384 beside the board; back to narrow', async () => {
    await openBoard({ name: 'iPad hoch', width: 820, height: 1180 });
    const styleOfHull = () => StyleSheet.flatten(hulls()[0]?.props.style as ViewStyle) as ViewStyle;
    expect(styleOfHull().width).toBe(384);
    expect(styleOfHull().position).not.toBe('absolute');
    await act(async () => fireEvent.press(screen.getByLabelText('Leiste breiter')));
    await settle(400);
    expect(styleOfHull()).toMatchObject({ position: 'absolute', width: 820, top: 0, bottom: 0 });
    // the spacer: the narrow stage's room in the row beside the board
    const spacers = root().queryAll((i) => typeof i.type === 'string' && (StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle | undefined)?.width === 384 && (StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle).height === '100%');
    expect(spacers.length).toBeGreaterThan(0);
    // the switch leads back (the X closes as well – the panel's own Schließen)
    await act(async () => fireEvent.press(screen.getByLabelText('Leiste schmaler')));
    await settle(400);
    expect(styleOfHull().width).toBe(384);
    expect(styleOfHull().position).not.toBe('absolute');
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  });

  // Nachbesserung r14-sl1 (R14-SL1-G5; G1 „gleicher Rang, gleiche Bauart“): the switch's symbol as large as the X's beside it
  it('Nachbesserung R14-SL1-G5: the symbol of „Leiste breiter“ as large as the X’s (18)', async () => {
    await openBoard({ name: 'iPad quer', width: 1180, height: 820 });
    const symbolOf = (label: string) => {
      const button = screen.getAllByLabelText(label)[0] as unknown as Inst;
      const sized = button.queryAll((i) => typeof i.props.width === 'number' && typeof i.props.height === 'number');
      return sized[0]?.props.width;
    };
    expect(symbolOf('Leiste breiter')).toBe(18);
    expect(symbolOf('Leiste breiter')).toBe(symbolOf('Schließen'));
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  });

  // r14-sz (Auftrag runde14-1.0.2-teil-b Paket SZ, E18, Abnahme (e); „Für alle Pakete“ 2 „Nativ zuerst“): compact „breit“ at the
  // iPad held upright shows the details in two columns natively too (Woche, Tag, Zeit, Wiederholen right of Spalte … Dokumente);
  // the narrow stage one column; the touch has no edge to drag (PanelEdge only where a mouse points)
  it('r14-sz: 820 × 1180 „breit“ – two columns (24 px apart, top-aligned), narrow one column; no edge zone at the touch', async () => {
    await openBoard({ name: 'iPad hoch', width: 820, height: 1180 });
    const styleOf = (i: Inst) => (StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle | undefined) ?? {};
    const twoColumns = () => root().queryAll((i) => typeof i.type === 'string' && styleOf(i).flexDirection === 'row' && styleOf(i).gap === 24 && styleOf(i).alignItems === 'flex-start');
    const holds = (i: Inst, text: string) => i.queryAll((c) => c.props.children === text).length > 0;
    const edges = () => root().queryAll((i) => i.type === PanelEdge);
    expect(twoColumns()).toHaveLength(0);
    expect(edges()).toHaveLength(0);
    await act(async () => fireEvent.press(screen.getByLabelText('Leiste breiter')));
    await settle(400);
    const rows = twoColumns();
    expect(rows).toHaveLength(1);
    // the two columns: views of a fixed width (382 – each half of 788 less 24, the panel's edge off) in the row
    const columns = rows[0].queryAll((i) => typeof i.type === 'string' && typeof styleOf(i).width === 'number' && (styleOf(i).width as number) > 300 && (styleOf(i).width as number) < 400);
    const right = columns.find((c) => holds(c, 'WOCHE'));
    const left = columns.find((c) => holds(c, 'AKTIONEN'));
    // r14-dz (E45, Robin N283; L-78, überholt: the heading „ZEIT“): „Zeit“ is the form with its row names (Dauer, Wiederholen)
    expect(right && holds(right, 'TAG') && holds(right, 'Dauer') && holds(right, 'Wiederholen') && !holds(right, 'AKTIONEN')).toBe(true);
    expect(left && holds(left, 'DOKUMENTE') && !holds(left, 'WOCHE')).toBe(true);
    expect(edges()).toHaveLength(0);
    await act(async () => fireEvent.press(screen.getByLabelText('Leiste schmaler')));
    await settle(400);
    expect(twoColumns()).toHaveLength(0);
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  });
});

// Nachbesserung r14-sl1 (R14-SL1-G1; G4 „nichts ragt aus seiner Leiste“): the calendar's row of tray and grid clips what lies beyond
// it – the closed drawer waits beyond its left edge and, with the details on the left beside the calendar (from 1328 px: the iPad
// Pro 12.9 across), painted a block over them. Natively `overflow: hidden` on that row (web: `overflow: clip`, a style rule).
describe('r14-sl1 Nachbesserung: the calendar’s row of tray and grid clips (iOS)', () => {
  it('1366 × 1024: the row that holds the tray’s groups and the days has overflow hidden', async () => {
    const d: Device = { name: 'iPad Pro quer', width: 1366, height: 1024 };
    Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
    mockParams = {};
    mockPath = '/calendar';
    const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: { ...INSETS, left: 0, right: 0 } };
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={metrics}>
          <DragProvider>
            <ThemeProvider>
              <ViewKeyContext.Provider value="calendar">
                <CalendarRoute />
              </ViewKeyContext.Provider>
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    await layOut(d);
    await settle(60);
    const styleOf = (i: Inst) => (StyleSheet.flatten(i.props.style as ViewStyle) as ViewStyle | undefined) ?? {};
    const holdsTray = (i: Inst) => i.queryAll((c) => typeof c.props.accessibilityLabel === 'string' && /^Aufgabe in .+ anlegen$/.test(c.props.accessibilityLabel)).length > 0;
    const rows = root().queryAll((i) => typeof i.type === 'string' && styleOf(i).flexDirection === 'row' && styleOf(i).flex === 1 && holdsTray(i));
    // the row of tray and grid
    expect(rows.length).toBeGreaterThan(0);
    // the split: the innermost row that holds both the tray and the day columns' grid (the rows around it are the route's)
    const holdsGrid = (i: Inst) => i.queryAll((c) => typeof c.props.style !== 'undefined' && styleOf(c).minWidth === 0 && styleOf(c).flex === 1).length > 0;
    const splits = rows.filter((r) => holdsGrid(r) && !rows.some((o) => o !== r && r.queryAll((c) => c === o).length > 0 && holdsGrid(o)));
    expect(splits.map((r) => styleOf(r).overflow)).toEqual(['hidden']);
    await screen.unmount();
    await settle(5);
  });
});
