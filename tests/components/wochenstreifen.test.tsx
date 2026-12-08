// The phone's week strips and its week picker natively (Paket r14-hw, Auftrag runde14-1.0.2-teil-d E38, E43; Robin N215-7: „…
// dass das permanent hier angezeigt wird, wo es in die nächste KW geht … ist beim Scrollen ständig im Weg“, N273: „diese hässliche
// vertikale Linie KW 97, und KW 49 auf der rechten Seite“). jest-expo renders as iOS.
// - WeekEdge: at rest wholly beyond its edge and transparent; once the lifted element is dragged (beyond HOLD_SLOP from the lift
//   point) slid in over the edge, opaque; a hold that has not moved shows none (its release opens the menu, E26); after the drop
//   it is out again. The reaction that drives it runs here at render (Reanimated's mock leaves useAnimatedReaction out); its
//   spring lands at once (the mock's withSpring).
// - Render probe: a render of the board with the same props (the lift renders MobileBoard once) does not reach the strips (memo),
//   a new preview does (counter case). Nachbesserung (R14-HW-B4): only that part counts here – Reanimated's mock never renders on
//   a SharedValue's write, so the drag's frames below cannot show a render natively; that the frames render nothing is measured in
//   the web (tests/web/wochenstreifen-handy.spec.ts „Render-Probe“: 0 renders while dragging, the drop as counter case).
// - WeekTitleButton: a tap on the week title opens the calendar's window („Woche wählen“, heading „Springen zu“) with the shown week;
//   a picked day leads to its week with a tick and closes it.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Profiler, useLayoutEffect } from 'react';
import { StyleSheet } from 'react-native';

import { EDGE } from '@/core/physics/edgePaging';
import { HOLD_SLOP } from '@/core/physics/holdPress';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_DROPPING, PHASE_IDLE, PHASE_LIFTED, useDragShared } from '@/ui/drag/DragContext';
import { WeekEdge } from '@/ui/mobile/WeekEdge';
import { WeekTitleButton } from '@/ui/mobile/WeekTitleButton';
import { useAppStore } from '@/ui/state/appStore';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('deep');
const mockTick = jest.fn();
/** Every render of a probed component (useRenderProbe), by name. */
const mockRenders: string[] = [];
jest.mock('@/dev/renderProbe', () => ({
  ...jest.requireActual<object>('@/dev/renderProbe'),
  useRenderProbe: (name: string) => {
    mockRenders.push(name);
  },
}));
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => mockTick() } }));
// the trigger's window rectangle: Jest has no layout
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 150, y: 60, width: 90, height: 44 }, null),
}));

// useAnimatedReaction at render: the prepared value, and the reaction when it changed (as Reanimated's mapper does per frame)
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
// (the slot is a state object, as liftReleaseWeekEdge.test.tsx keeps its frame callbacks: one per hook call, kept across renders)
reanimatedMock.useAnimatedReaction = (prepare: () => unknown, react: (v: unknown, prev: unknown) => void) => {
  const reactLib = jest.requireActual<typeof import('react')>('react');
  const [slot] = reactLib.useState(() => ({ seen: false, v: undefined as unknown }));
  const v = prepare();
  if (!slot.seen || slot.v !== v) {
    react(v, slot.seen ? slot.v : null);
    slot.seen = true;
    slot.v = v;
  }
};

type Host = { props: Record<string, unknown> };
interface StripLook {
  shift: number;
  opacity: number;
}
function look(side: 'left' | 'right'): StripLook {
  const strip = screen.getByTestId(`weekstrip-${side}`, { includeHiddenElements: true }) as unknown as Host;
  const flat = StyleSheet.flatten(strip.props.style as object) as { opacity?: number; transform?: { translateX?: number }[] };
  return { shift: flat.transform?.[0]?.translateX ?? NaN, opacity: flat.opacity ?? NaN };
}

const drag: { d?: DragShared } = {};
function Capture() {
  const d = useDragShared();
  useLayoutEffect(() => {
    drag.d = d;
  });
  return null;
}
const owner = { value: 0 } as { value: number };
const renders: string[] = [];

/** Both strips as MobileBoard places them (r14-nf, Robin N305: the next week right; wochenkante.test.tsx); `n` changes the preview (a new array: the memo lets the change in). */
function strips(n: number) {
  const preview = Array.from({ length: n }, () => 'blue' as const);
  return (
    <DragProvider>
      <Capture />
      <Profiler id="strips" onRender={() => renders.push('strips')}>
        <WeekEdge side="left" label="KW 47" theme={mockTheme} preview={preview} owner={owner as never} />
        <WeekEdge side="right" label="KW 49" theme={mockTheme} preview={preview} owner={owner as never} />
      </Profiler>
    </DragProvider>
  );
}

describe('WeekEdge (r14-hw, E38): only while dragging', () => {
  beforeEach(() => {
    owner.value = 0;
    renders.length = 0;
    mockRenders.length = 0;
  });

  it('at rest beyond both edges and transparent; dragged in over the edges; after the drop out again', async () => {
    const { rerender } = await render(strips(1));
    const d = drag.d!;
    expect(look('left')).toEqual({ shift: -EDGE.activeWidth, opacity: 0 });
    expect(look('right')).toEqual({ shift: EDGE.activeWidth, opacity: 0 });
    // the phone's drag lifts and moves beyond HOLD_SLOP from the lift point
    owner.value = 1;
    d.phase.value = PHASE_DRAGGING;
    d.liftTravel.value = HOLD_SLOP + 12;
    await rerender(strips(2));
    expect(look('left')).toEqual({ shift: 0, opacity: 1 });
    expect(look('right')).toEqual({ shift: 0, opacity: 1 });
    // dropped: out again
    d.phase.value = PHASE_DROPPING;
    await rerender(strips(3));
    expect(look('left')).toEqual({ shift: -EDGE.activeWidth, opacity: 0 });
    expect(look('right')).toEqual({ shift: EDGE.activeWidth, opacity: 0 });
    d.phase.value = PHASE_IDLE;
  });

  it('a hold that has not moved beyond HOLD_SLOP (its release opens the menu, E26) shows none; an edge that counts shows them', async () => {
    const { rerender } = await render(strips(1));
    const d = drag.d!;
    owner.value = 1;
    d.phase.value = PHASE_LIFTED;
    d.liftTravel.value = 4;
    await rerender(strips(2));
    expect(look('right').opacity).toBe(0);
    d.phase.value = PHASE_DRAGGING;
    d.liftTravel.value = HOLD_SLOP;
    await rerender(strips(3));
    expect(look('right')).toEqual({ shift: EDGE.activeWidth, opacity: 0 });
    // pushed into the zone it lifted in: the edge counts before HOLD_SLOP – the strips come with it
    d.edgeSide.value = 1;
    await rerender(strips(4));
    expect(look('right')).toEqual({ shift: 0, opacity: 1 });
    d.edgeSide.value = 0;
    d.phase.value = PHASE_IDLE;
    d.liftTravel.value = 0;
  });

  it('only the phone’s own drag: a drag of another view (owner 0) leaves them out', async () => {
    const { rerender } = await render(strips(1));
    const d = drag.d!;
    d.phase.value = PHASE_DRAGGING;
    d.liftTravel.value = 40;
    await rerender(strips(2));
    expect(look('left').opacity).toBe(0);
    d.phase.value = PHASE_IDLE;
    d.liftTravel.value = 0;
  });

  it('render probe (memo): the board rendering with the same props (its lift) renders no strip; a new preview does (counter case)', async () => {
    const STABLE = ['blue', 'green'] as const;
    function Board({ tick, preview }: { tick: number; preview: readonly ('blue' | 'green')[] }) {
      void tick;
      return (
        <>
          <Capture />
          <WeekEdge side="left" label="KW 47" theme={mockTheme} preview={preview as never} owner={owner as never} />
          <WeekEdge side="right" label="KW 49" theme={mockTheme} preview={preview as never} owner={owner as never} />
        </>
      );
    }
    const { rerender } = await render(
      <DragProvider>
        <Board tick={1} preview={STABLE} />
      </DragProvider>,
    );
    const count = () => mockRenders.filter((n) => n === 'WeekEdge').length;
    const mounted = count();
    expect(mounted).toBe(2);
    // the lift renders the board once with the same strip props
    await rerender(
      <DragProvider>
        <Board tick={2} preview={STABLE} />
      </DragProvider>,
    );
    // the drag's frames: SharedValues only (in the mock a write renders nothing anyway – the web spec measures this part)
    const d = drag.d!;
    owner.value = 1;
    d.phase.value = PHASE_DRAGGING;
    for (let x = 0; x < 30; x++) {
      d.pointerX.value = 100 + x * 9;
      d.liftTravel.value = x * 9;
      d.edgeProgress.value = x / 30;
    }
    expect(count() - mounted).toBe(0);
    // counter case: another preview (the neighbour week changed) renders both
    await rerender(
      <DragProvider>
        <Board tick={3} preview={['blue']} />
      </DragProvider>,
    );
    expect(count() - mounted).toBe(2);
    d.phase.value = PHASE_IDLE;
    d.liftTravel.value = 0;
    d.edgeProgress.value = 0;
    // decoration of the drag: hidden from assistive technology
    const left = screen.getByTestId('weekstrip-left', { includeHiddenElements: true });
    expect(left).toHaveProp('accessibilityElementsHidden', true);
    expect(left).toHaveProp('importantForAccessibility', 'no-hide-descendants');
  });
});

describe('WeekTitleButton (r14-hw, E43): the week title opens the calendar’s window', () => {
  beforeEach(() => {
    mockTick.mockClear();
    useAppStore.setState({ today: '2026-11-26', currentWeek: '2026-W48' });
  });

  it('a tap opens „Woche wählen“ („Springen zu“) on the shown week; a day picked leads to its week with a tick and closes it', async () => {
    const user = userEvent.setup();
    const onPick = jest.fn();
    await render(<WeekTitleButton theme={mockTheme} week="2026-W48" label="KW 48" range="23.–29. Nov" current chevron touch onPick={onPick} />);
    const button = screen.getByRole('button', { name: 'Woche wählen: KW 48, 23.–29. Nov' });
    expect(button).toHaveTextContent('KW 48', { exact: false });
    const dialog = () => screen.queryAllByLabelText('Woche wählen', { includeHiddenElements: true }).find((e) => e.props.role === 'dialog') ?? null;
    expect(dialog()).toBeNull();
    await user.press(button);
    expect(dialog()).not.toBeNull();
    expect(screen.getByText('SPRINGEN ZU')).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    await user.press(screen.getByRole('button', { name: 'Donnerstag, 3. Dezember 2026, KW 49' }));
    expect(onPick).toHaveBeenCalledWith('2026-W49');
    expect(mockTick).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  // r14-nf (E63): the calendar title's ˅ after the text – its size, stroke, colour and distance; without room it stays away
  it('carries the calendar title’s ˅ (16, stroke 2, ink2; 10 px after the text), in ink while the window is open; without room none', async () => {
    const user = userEvent.setup();
    const { rerender } = await render(<WeekTitleButton theme={mockTheme} week="2026-W50" label="KW 50" range="7.–13. Dez" current={false} chevron touch onPick={() => undefined} />);
    const icon = () => screen.getByTestId('icon-ChevronDown', { includeHiddenElements: true });
    expect(icon()).toHaveProp('width', 16);
    expect(icon()).toHaveProp('strokeWidth', 2);
    expect(icon()).toHaveProp('stroke', mockTheme.c.ink2);
    const box = screen.getByTestId('weekchevron-title', { includeHiddenElements: true });
    const line = StyleSheet.flatten((box.parent as unknown as Host).props.style as object) as { gap: number; flexDirection: string };
    expect(line.flexDirection).toBe('row');
    expect(line.gap + (StyleSheet.flatten(box.props.style as object) as { marginLeft: number }).marginLeft).toBe(10);
    await user.press(screen.getByRole('button', { name: /^Woche wählen: KW 50/ }));
    expect(icon()).toHaveProp('stroke', mockTheme.c.ink);
    await rerender(<WeekTitleButton theme={mockTheme} week="2026-W50" label="KW 50" range="7.–13. Dez" current={false} chevron={false} touch onPick={() => undefined} />);
    expect(screen.queryByTestId('weekchevron-title', { includeHiddenElements: true })).toBeNull();
  });

  it('at rest it draws no face; its hit area is a touch target high', async () => {
    await render(<WeekTitleButton theme={mockTheme} week="2026-W50" label="KW 50" range="7.–13. Dez" current={false} chevron touch onPick={() => undefined} />);
    const button = screen.getByRole('button', { name: /^Woche wählen: KW 50/ });
    const style = button.props.style as unknown;
    const flat = StyleSheet.flatten((typeof style === 'function' ? (style as (s: object) => object)({ pressed: false, hovered: false }) : style) as object) as { backgroundColor?: string; minHeight?: number };
    expect(flat.backgroundColor).toBe('transparent');
    expect(flat.minHeight).toBeGreaterThanOrEqual(44);
    await act(async () => undefined);
  });
});
