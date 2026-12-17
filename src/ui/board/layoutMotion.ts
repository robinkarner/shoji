// r14-ws (N266, E36): how the board's cards, rows, frames and fields move to a newly published geometry – the reflow spring
// as before, or, when the publish is the chosen card's week step (DragContext `layoutStep`), the step's curve and time, the same
// as the gliding card and the board's scroll (core/physics/springs WEEK_STEP_MS): so a card fixed at the edge stays put while the
// board scrolls under it, and its neighbours make room in the same time. Besides: each row hands its drawn top (top + shift) to its
// cards (RowMotionContext), and the chosen card hands its motion values to the board (useChosenCardMotion) – the board starts the
// week step from where the card is drawn, also in the middle of a step before (E36 4). No render per frame: values only.

import { createContext, useLayoutEffect } from 'react';
import { type SharedValue, startMapper, stopMapper, useAnimatedReaction, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import type { Id, IsoWeek } from '@/core/domain/types';
import { glideEase } from '@/core/layout/boardScroll';
import { WEEK_STEP_MS, weekStepEase } from '@/core/physics/springs';
import { probeViewAnimEnd, probeViewAnimStart } from '@/dev/renderProbe';
import { tunedReflowSpring } from '@/dev/tuning';
import { useDragShared } from '@/ui/drag/DragContext';

/**
 * The week step's curve: ease-out quadratic, held at 0 before its start. Not Reanimated's `Easing.out(…)`: in the web an animation
 * started in the publish takes that moment as its start, and the next frame's time (Chrome's frame begin) can lie before it –
 * the open curve then ran backwards (measured: the scroll stood up to 683 px back for one frame); weekStepEase clamps.
 */
export const WEEK_STEP_EASING = weekStepEase;

/** 1.1-WN-GP1: `layoutStep` values from here on are a glide's duration in ms (0 = the spring, 1 = the week step). */
export const LAYOUT_GLIDE_MIN = 2;

/**
 * The animation to `to`: the week step's curve when `step` is 1 (DragContext layoutStep), else the reflow spring. 1.1-WN-GP1 (
 * N370): a `step` from LAYOUT_GLIDE_MIN on is a new board width's glide of that many ms in the CSS glides' curve (glideEase) – the
 * cards move with their columns, the panel and the board's scroll; a spring started slow and the card ran ahead, then back.
 */
export function layoutMove(to: number, step: number, done?: (finished?: boolean) => void) {
  'worklet';
  if (step >= LAYOUT_GLIDE_MIN) return withTiming(to, { duration: step, easing: glideEase }, done);
  return step === 1 ? withTiming(to, { duration: WEEK_STEP_MS, easing: WEEK_STEP_EASING }, done) : withSpring(to, tunedReflowSpring(), done);
}

/** The week step's timing for a value the board drives itself (the card's glide, the scroll). */
export function weekStepTiming(to: number, done?: (finished?: boolean) => void) {
  'worklet';
  return withTiming(to, { duration: WEEK_STEP_MS, easing: WEEK_STEP_EASING }, done);
}

/** A row's place on the UI thread: its top in the content and the offset it springs from (drawn top = top + shift). */
export interface RowMotion {
  top: SharedValue<number>;
  shift: SharedValue<number>;
}

/** A row's motion with its height (useRowGlide). */
export interface RowGlide extends RowMotion {
  height: SharedValue<number>;
}

/**
 * How a week row glides to a newly published geometry (moved here from WeekRow with r14-bf, P70: the lane of the scroll bar draws its
 * piece of each row with the same motion, Board BarLane – before, its line stood at the goal while the board still glided). The
 * reaction's only input is rowGeom; layoutSnap and layoutStep are read in its body. `counted`: the row's running motion counts as a
 * springing view (renderProbe, Plan §10.1) – the lane's does not. No render: values only.
 */
export function useRowGlide(week: IsoWeek, startTop: number, startHeight: number, counted: boolean): RowGlide {
  const { rowGeom, layoutSnap, layoutStep } = useDragShared();
  const top = useSharedValue(startTop);
  const height = useSharedValue(startHeight);
  const shift = useSharedValue(0);
  // laufende Versatz-Feder dieser Zeile für den Zähler gleichzeitig federnder Views (renderProbe, Plan §10.1)
  const rowAnim = useSharedValue(0);

  useAnimatedReaction(
    () => rowGeom.value[week],
    (g, prev) => {
      // the same object again (a drag relayout copies the frames of unchanged rows): nothing new – and a scroll correction it
      // carries has been applied already
      if (!g || g === prev) return;
      // r14-ws (E36 4): the first run of a row mounted by the commit before – its mapper starts in a passive effect, and the publish
      // of a quick week step may come first: in a week step it stands where it mounted (top, height from its props) and goes from
      // there as if that had been published; set at once, it jumped by the change (measured: 56 px under the chosen card)
      const step = layoutStep.value;
      // erste Lage, Startphase und Nachmessung (layoutSnap, Runde 11 D9): sofort an die Stelle, kein Versatz, keine Feder
      if ((!prev && step !== 1) || layoutSnap.value === 1) {
        top.value = g.top;
        height.value = g.height;
        shift.value = 0;
        return;
      }
      const before = prev ?? { top: top.value, height: height.value };
      if (!prev && before.top === g.top && before.height === g.height) return;
      // the row stays where it is on SCREEN: the offset takes the change of its top plus the reading anchor's scroll correction
      // (r12s/p07) and springs to 0 – without the correction the anchored week first jumped by it and then glided back (not on a
      // first run: a correction published before the row mounted is in its place already)
      const delta = before.top - g.top + (prev ? (g.scrollCorr ?? 0) : 0);
      if (g.top !== before.top) top.value = g.top;
      // r14-ws (E36): in the chosen card's week step the step's curve and time (layoutMove), as the card and the scroll
      // Nachbesserung r14-ws (R14-WS-B1, B2): a week step also takes over what is left of the row's motion from a step before (its
      // offset or height still on the way) – it goes on from where it is drawn in this step's curve and time. Left on its own curve,
      // it carried the card that steps into this row along: the card fixed at the foot moved 8 to 17 px off it at quick steps.
      const takeOver = step === 1 && !!prev;
      if (delta !== 0 || (takeOver && shift.value !== 0)) {
        shift.value = shift.value + delta;
        // dieselbe Tuning-Feder wie die Kasterl (Default = SPRINGS.reflow), sonst schwänge das Board beim Tunen nach
        if (counted) probeViewAnimStart(rowAnim);
        shift.value = layoutMove(0, step, () => {
          'worklet';
          if (counted) probeViewAnimEnd(rowAnim);
        });
      }
      // the height springs with the same spring as the top: the next row's top (shift) and this row's bottom move as one, rows
      // stay flush (r12s/p07); before, the bottom jumped while the next row glided – a gap or an overlap for ≈ 210 ms
      if (g.height !== before.height || (takeOver && height.value !== g.height)) {
        if (counted) probeViewAnimStart(rowAnim);
        height.value = layoutMove(g.height, step, () => {
          'worklet';
          if (counted) probeViewAnimEnd(rowAnim);
        });
      }
    },
    [week, counted],
  );
  return { top, height, shift };
}

/** Given by each week row to its cards; null outside a row. */
export const RowMotionContext = createContext<RowMotion | null>(null);

/** The chosen card's motion values: its place in its row (x, y, w, h) and its row's. */
export interface CardMotion {
  id: Id;
  week: IsoWeek;
  x: SharedValue<number>;
  y: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
  row: RowMotion;
  /** Web: the card's positioned node (its style is written there); undefined natively. */
  node?: () => unknown;
  /** The column's sideways offset (its head dragged) – part of the card's translateX, as in its style. */
  colShift?: SharedValue<number>;
  /** The press (0 … 1): while it shows, the card's own style writes its scale – paintCardFrames leaves it alone. */
  pressed?: SharedValue<number>;
}

/**
 * Web: writes the card's start values straight into its node. A card mounted by this commit takes its animated style's values only
 * from its next frame on (the style's mapper starts in a passive effect, after the paint) – its first frame would show the place it
 * was rendered with, one row off or a frame ahead (measured: 52 to 99 px). The mapper overwrites this with the same values next.
 */
export function paintCardStart(m: CardMotion): void {
  const el = m.node?.() as { style?: Record<string, string> } | null | undefined;
  if (!el?.style) return;
  el.style.transform = `translateX(${m.x.value + (m.colShift?.value ?? 0)}px) translateY(${m.y.value}px) scale(1)`;
  el.style.width = `${m.w.value}px`;
  el.style.height = `${m.h.value}px`;
}

/** The mapper paintCardFrames runs for the step under way (ends it and its timer). */
let stepPaint: { end: () => void } | null = null;
/** Ids of those mappers: far above Reanimated's own (they count up from 10000). */
let paintMapperId = 1_000_000_000;

/** Reanimated's mapper registry (mappers.ts, `global.__mapperRegistry`; the version is pinned) – on the web the JS thread's. */
interface MapperRegistry {
  start: (id: number, worklet: () => void, inputs: SharedValue<number>[]) => void;
  stop: (id: number) => void;
}

/**
 * Starts a mapper now: Reanimated's `startMapper` registers it a frame later on the web (scheduleOnUI: a microtask, then a frame
 * callback) – the step's first frame would have run without it. Through the registry where it exists (it does once any animated
 * style or reaction runs), else as `startMapper` does.
 */
function startMapperNow(worklet: () => void, inputs: SharedValue<number>[]): { stop: () => void } {
  const registry = (globalThis as { __mapperRegistry?: MapperRegistry }).__mapperRegistry;
  if (!registry) {
    const id = startMapper(worklet, inputs);
    return { stop: () => stopMapper(id) };
  }
  paintMapperId += 1;
  const id = paintMapperId;
  registry.start(id, worklet, inputs);
  return { stop: () => registry.stop(id) };
}

/**
 * Web, Nachbesserung r14-ws (R14-WS-B2): the new mount's frames during the step. Its style's mapper starts only in a passive
 * effect – the first frame showed the start (paintCardStart) while the scroll and the rows had already moved by that frame's share
 * of the step (measured at the iPad: 34 px up, then 43 down; with the mouse 11 px), and under load the effect came frames later.
 * A mapper of its own (inputs: the card's values; registered at once, startMapperNow) writes them into the node in the same
 * mapper pass as the rows, the scroll and the card's style – a frame callback beside the passes did not: while Reanimated ran its passes a frame late (a reaction that
 * writes a value plans the next pass in a frame callback, before the animations' own), the card painted there stood 16 to 70 px
 * off the foot under load (Abschlusslauf). The same values the card's style writes once it runs; ends a frame after the step, or
 * with the next step. Not while the card is pressed (its scale is the style's), not once the node is gone.
 */
export function paintCardFrames(m: CardMotion): void {
  stepPaint?.end();
  const mapper = startMapperNow(
    () => {
      const el = m.node?.() as { isConnected?: boolean } | null | undefined;
      if (!el || el.isConnected === false || (m.pressed?.value ?? 0) > 0) return;
      paintCardStart(m);
    },
    m.colShift ? [m.x, m.y, m.w, m.h, m.colShift] : [m.x, m.y, m.w, m.h],
  );
  const own: { end: () => void } = {
    end: () => {
      clearTimeout(timer);
      mapper.stop();
      if (stepPaint === own) stepPaint = null;
    },
  };
  const timer = setTimeout(own.end, WEEK_STEP_MS + 100);
  stepPaint = own;
}

/**
 * Web, Nachbesserung r14-ws (R14-WS-G3): runs Reanimated's pending mappers now. A week step's publish starts the card's glide and
 * the scroll at its moment (startTogether); the rows and the neighbours start theirs in their reactions – and while a mapper run
 * is pending for the next frame (a glide writes the scroll in its reaction, Reanimated then runs the next pass in a frame
 * callback), those reactions ran a frame late: the new row's offset trailed the card by one frame, and the card fixed at the foot
 * nodded 11 to 13 px down and back at every further step. Run here, every reaction starts with the publish's time. Reanimated's
 * own entry (`global.__mapperRun`, mappers.ts; the version is pinned); absent elsewhere, nothing happens.
 */
export function flushMappers(): void {
  (globalThis as { __mapperRun?: () => void }).__mapperRun?.();
}

/**
 * The chosen card mounted now (`current`) and the one before it (`last`): a week step unmounts the card in its old row and mounts it
 * in the new one in the same commit – the old one's values tell where it was drawn, the new one's are driven.
 */
const chosen: { current?: CardMotion; last?: CardMotion } = {};

/**
 * Registers the card's motion while it is the chosen one – in a layout effect, so the board's layout effect of the same commit
 * (it runs after its children's) finds both: the new mount as `current`, the unmounted one as `last`.
 */
export function useChosenCardMotion(selected: boolean, motion: CardMotion | null): void {
  useLayoutEffect(() => {
    if (!selected || !motion) return undefined;
    chosen.current = motion;
    return () => {
      if (chosen.current !== motion) return;
      chosen.last = motion;
      chosen.current = undefined;
    };
  }, [selected, motion]);
}

/** The chosen card's motion of `id` in `week` (the new mount) and of the mount before it in another week (the old one). */
export function chosenCardMotion(id: Id, week: IsoWeek, before: IsoWeek): { now?: CardMotion; then?: CardMotion } {
  const now = chosen.current?.id === id && chosen.current.week === week ? chosen.current : undefined;
  const then = chosen.last?.id === id && chosen.last.week === before ? chosen.last : undefined;
  return { now, then };
}
