// The sorting part of the calendar's drag controller (moved out of useCalendarDrag.ts with r13-kd6b, Auftrag runde13-los-m „Für
// alle Pakete“ Nr. 10: the controller does not grow; Paket KD6b requirements 3 and 4). One machinery for every list of the
// calendar: a tray group (r13-kd6a), a collapsed time-range section and an all-day cell (r13-kd6b) are packs (trayReflow.ts).
// - Own pack: an item lifted with a place in its pack (DragSource.tray) sorts there while the target is its own area – the tray,
//   its own section of its day, its own all-day cell (no paging since the lift). Per frame `traySort` asks the core for the slot
//   (traySlotAt, against the shown layout); only when the slot changes it writes the offsets into one SharedValue (`trayShift`,
//   trayShifts) – the items spring there in their own reactions (listShift.ts). Nothing renders while the slot changes.
// - Insert (r13-kd6b requirement 3, „auch ein Kasterl von außen nimmt den Index“): over another section an item takes an index
//   there – the section's pack with the item appended as its last slot (`insertPacks`, sectionInsertPack) moves that slot like a
//   source; the neighbours open the gap and the landing place stands in it (the dock SharedValues). At rest the slot stands below
//   the last block (V291-B).
// - After a sorting or inserting drop the offsets stay (`trayPending`) until the new order has rendered – `trayCommitted` rebases
//   them onto it in that frame (no jump), `trayAbandon` springs them back. The keyboard writes the same offsets (`showTraySort`).
// Worklets close over single SharedValues (CLAUDE.md rule 3, L-02); helpers stand before their callers (L-56).

import { useCallback } from 'react';
import { Platform } from 'react-native';
import Animated, { measure, type SharedValue, useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { packCount, TRAY_REST, trayMark, type TrayPackGeometry, type TrayShift, traySlotAt, trayShifts, traySortScroll } from '@/core/layout/trayReflow';
import { CAL_ALL_DAY, CAL_RANGE, CAL_TRAY, type CalendarTarget } from '@/core/physics/calendarHit';
import { probeTargetChange } from '@/dev/perfProbe';
import { tunedDeadzone } from '@/dev/tuning';

import type { CalendarDragOptions, CalendarGeometry, DragSource } from './useCalendarDrag';

/**
 * r13-kd6a (R13-KD6A-B3): the scroll container a tray pack lies in – none, the sidebar (vertical), the row at the top (vertical
 * when unfolded), the phone's strip (horizontal). Its offset counts into the pack's origin while a chip sorts; at its edges the
 * controller scrolls it. r13-kd6b: a section's pack scrolls with the day body (BODY), an all-day cell's not at all (ALLDAY).
 */
export const TRAY_SCROLL_NONE = 0;
export const TRAY_SCROLL_SIDE = 1;
export const TRAY_SCROLL_ROW = 2;
export const TRAY_SCROLL_STRIP = 3;
export const TRAY_SCROLL_BODY = 4;
export const TRAY_SCROLL_ALLDAY = 5;

/** r13-kd6a: an item's move within its pack's group – its pack (`trayPacks`/`sectionPacks` key), its slot at the lift and the slot it takes. */
export interface TraySortMove {
  pack: string;
  from: number;
  to: number;
}

/**
 * r13-kd6b: a section an item from elsewhere may be dropped into at an index – the pack id, its pack with the item appended as its
 * last slot (sectionInsertPack), the sortable group's start (after the clock-time and routine blocks) and the first block's place
 * (x relative to the day column, y in the day body's content).
 */
export interface SectionInsert {
  id: string;
  p: TrayPackGeometry;
  lo: number;
  x: number;
  y: number;
}

/** r13-kd6a: the offsets and the insertion mark of showing the item of slot `src` in slot `dst` of pack `pack` (geometry `p`). */
function trayShiftFor(pack: string, p: TrayPackGeometry, src: number, dst: number): TrayShift {
  'worklet';
  const s = trayShifts(p, src, dst);
  const m = trayMark(p, src, dst, s.dx);
  return { pack, dx: s.dx, dy: s.dy, src, dst, mark: m.mark, markShift: m.markShift, rebase: false };
}

export interface SortDragInput {
  geometry: SharedValue<CalendarGeometry>;
  scrollY: SharedValue<number>;
  home: SharedValue<CalendarTarget>;
  flips: SharedValue<number>;
  pointerX: SharedValue<number>;
  ghostY: SharedValue<number>;
  ghostH: SharedValue<number>;
  dockTop: SharedValue<number>;
  dockLeft: SharedValue<number>;
  dockWidth: SharedValue<number>;
  dockHeight: SharedValue<number>;
  dockShown: SharedValue<number>;
  dockOver: SharedValue<number>;
  trayScrollRefs: CalendarDragOptions['trayScrollRefs'];
}

export function useSortDrag(o: SortDragInput) {
  const { geometry, scrollY, home, flips, pointerX, ghostY, ghostH, dockTop, dockLeft, dockWidth, dockHeight, dockShown, dockOver } = o;
  // the lifted item's pack (null = it does not sort), its id, the source slot, its group [lo, hi), the pack's origin in the window
  // (from the lift's measure), the slot shown now (−1 = none) and the items' offsets for it
  const trayPack = useSharedValue<TrayPackGeometry | null>(null);
  const trayPackId = useSharedValue('');
  const traySrc = useSharedValue(-1);
  const trayLo = useSharedValue(0);
  const trayHi = useSharedValue(0);
  const trayOriginX = useSharedValue(0);
  const trayOriginY = useSharedValue(0);
  const traySlot = useSharedValue(-1);
  const trayShift = useSharedValue<TrayShift>(TRAY_REST);
  // 1 = a sorting drop is being saved: the offsets stay until its data has rendered (trayCommitted) or it failed (trayAbandon)
  const trayPending = useSharedValue(0);
  // r13-kd6b: the section the item is inserted into now (null = none) and the slot its appended place takes there
  const insEntry = useSharedValue<SectionInsert | null>(null);
  const insKey = useSharedValue(-1);
  const insSlot = useSharedValue(-1);
  // R13-KD6A-B3: the tray's scroll containers (offsets from their scroll handlers), the one the lifted chip's pack lies in
  // (TRAY_SCROLL_*), its offset at the lift and at the last slot test, its visible span on the screen along its axis (measured at
  // the lift) and the auto-scroll's state at its edges (entered, armed, the pointer's place at the lift)
  const traySideScroll = useSharedValue(0);
  const trayRowScroll = useSharedValue(0);
  const trayStripScroll = useSharedValue(0);
  const ownSideRef = useAnimatedRef<Animated.ScrollView>();
  const ownRowRef = useAnimatedRef<Animated.ScrollView>();
  const ownStripRef = useAnimatedRef<Animated.ScrollView>();
  const traySideRef = o.trayScrollRefs?.side ?? ownSideRef;
  const trayRowRef = o.trayScrollRefs?.row ?? ownRowRef;
  const trayStripRef = o.trayScrollRefs?.strip ?? ownStripRef;
  const trayAxis = useSharedValue(TRAY_SCROLL_NONE);
  const trayScrollAtLift = useSharedValue(0);
  const trayHitScroll = useSharedValue(0);
  const trayViewStart = useSharedValue(0);
  const trayViewEnd = useSharedValue(0);
  const trayAutoAt = useSharedValue(-1);
  const trayAutoArmed = useSharedValue(0);
  const trayAutoArmPos = useSharedValue(0);

  // r13-kd6a (R13-KD6A-B3): the tray's scroll containers report their offsets (the sorting chip's origin moves with them)
  const traySideHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      traySideScroll.value = e.contentOffset.y;
    },
  });
  const trayRowHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      trayRowScroll.value = e.contentOffset.y;
    },
  });
  const trayStripHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      trayStripScroll.value = e.contentOffset.x;
    },
  });

  /** The offset of the scroll container `axis` now (TRAY_SCROLL_*; the day body for a section, 0 for none and an all-day cell). */
  const trayScrollOf = useCallback(
    (axis: number) => {
      'worklet';
      if (axis === TRAY_SCROLL_BODY) return scrollY.value;
      return axis === TRAY_SCROLL_SIDE ? traySideScroll.value : axis === TRAY_SCROLL_ROW ? trayRowScroll.value : axis === TRAY_SCROLL_STRIP ? trayStripScroll.value : 0;
    },
    [traySideScroll, trayRowScroll, trayStripScroll, scrollY],
  );

  /** The pack's origin on the screen now – the lift's measure, moved by what its scroll container scrolled since then (R13-KD6A-B3). */
  const trayOrigin = useCallback(() => {
    'worklet';
    const axis = trayAxis.value;
    const scrolled = axis === TRAY_SCROLL_NONE ? 0 : trayScrollOf(axis) - trayScrollAtLift.value;
    return { x: trayOriginX.value - (axis === TRAY_SCROLL_STRIP ? scrolled : 0), y: trayOriginY.value - (axis === TRAY_SCROLL_STRIP ? 0 : scrolled) };
  }, [trayAxis, trayScrollOf, trayScrollAtLift, trayOriginX, trayOriginY]);

  /** r14-kr2 (E57 (3)): the offset the tray's auto-scroll may take – at the list's edges it ends with the sorting chip's own group. */
  const trayScrollNext = useCallback(
    (next: number): number => {
      'worklet';
      const p = trayPack.value;
      if (p === null || trayAxis.value !== TRAY_SCROLL_SIDE) return next;
      return traySortScroll(p, trayLo.value, trayHi.value, trayOrigin().y, trayViewStart.value, trayViewEnd.value, trayScrollOf(TRAY_SCROLL_SIDE), next);
    },
    [trayPack, trayAxis, trayLo, trayHi, trayOrigin, trayViewStart, trayViewEnd, trayScrollOf],
  );

  /**
   * The lift: an item with a published pack sorts in its group; the pack's origin from where the item stands now (`pageX`, `pageY`
   * of its measure), the container it scrolls in and its visible span (`ax`, `ay` = the pointer). Not while an earlier sorting drop
   * is still being saved: its offsets and the pack's rest belong to the old order.
   */
  const trayLift = useCallback(
    (place: DragSource['tray'], pageX: number, pageY: number, ax: number, ay: number) => {
      'worklet';
      const g = geometry.value;
      const axis = place ? place.scroll : TRAY_SCROLL_NONE;
      const inList = axis === TRAY_SCROLL_BODY || axis === TRAY_SCROLL_ALLDAY;
      const pack = place ? (inList ? g.sectionPacks : g.trayPacks)[place.pack] : undefined;
      const packed = trayPending.value === 0 && pack !== undefined && place !== undefined && place.slot >= place.lo && place.slot < place.hi && place.hi <= packCount(pack);
      trayAxis.value = TRAY_SCROLL_NONE;
      insEntry.value = null;
      insKey.value = -1;
      insSlot.value = -1;
      if (!packed || pack === undefined || place === undefined) {
        trayPack.value = null;
        return;
      }
      trayPack.value = pack;
      trayPackId.value = place.pack;
      traySrc.value = place.slot;
      trayLo.value = place.lo;
      trayHi.value = place.hi;
      trayOriginX.value = pageX - pack.xs[place.slot];
      trayOriginY.value = pageY - pack.ys[place.slot];
      traySlot.value = place.slot;
      if (inList) {
        trayAxis.value = axis;
        trayScrollAtLift.value = trayScrollOf(axis);
        trayHitScroll.value = trayScrollAtLift.value;
        return;
      }
      // R13-KD6A-B3: the container it scrolls in – its offset now and its visible span on the screen (the auto-scroll's zones)
      const view = axis === TRAY_SCROLL_SIDE ? measure(traySideRef) : axis === TRAY_SCROLL_ROW ? measure(trayRowRef) : axis === TRAY_SCROLL_STRIP ? measure(trayStripRef) : null;
      if (!view) return;
      const across = axis === TRAY_SCROLL_STRIP;
      trayAxis.value = axis;
      trayScrollAtLift.value = trayScrollOf(axis);
      trayHitScroll.value = trayScrollAtLift.value;
      trayViewStart.value = across ? view.pageX : view.pageY;
      trayViewEnd.value = across ? view.pageX + view.width : view.pageY + view.height;
      trayAutoAt.value = -1;
      trayAutoArmed.value = 0;
      trayAutoArmPos.value = across ? ax : ay;
    },
    [geometry, trayPending, trayAxis, insEntry, insKey, insSlot, trayPack, trayPackId, traySrc, trayLo, trayHi, trayOriginX, trayOriginY, traySlot, trayScrollAtLift, trayScrollOf, trayHitScroll, traySideRef, trayRowRef, trayStripRef, trayViewStart, trayViewEnd, trayAutoAt, trayAutoArmed, trayAutoArmPos],
  );

  /**
   * R13-KD6B-B4 (requirement 5): the lifted block's section opened during the drag – its pack grows by the blocks shown now (the
   * first slots keep their places: the same rows, the same columns), a group that reached the end reaches the new end. Never while
   * a drop is being saved.
   */
  const trayRepack = useCallback(
    (packs: Readonly<Record<string, TrayPackGeometry>>) => {
      'worklet';
      const p = trayPack.value;
      if (p === null || trayAxis.value !== TRAY_SCROLL_BODY || trayPending.value !== 0) return;
      const next = packs[trayPackId.value];
      if (next === undefined || next === p || packCount(next) <= packCount(p)) return;
      if (trayHi.value === packCount(p)) trayHi.value = packCount(next);
      trayPack.value = next;
      trayShift.value = trayShiftFor(trayPackId.value, next, traySrc.value, traySlot.value);
    },
    [trayPack, trayAxis, trayPending, trayPackId, trayHi, trayShift, traySrc, traySlot],
  );

  /** r13-kd6b: the landing place of an inserted item – its appended slot's shown rectangle (written with the slot, never per frame). */
  const insertDock = useCallback(() => {
    'worklet';
    const e = insEntry.value;
    if (e === null) return;
    const n = packCount(e.p) - 1;
    const s = trayShift.value;
    const mine = s.pack === e.id;
    dockTop.value = e.y + e.p.ys[n] + (mine && n < s.dy.length ? s.dy[n] : 0);
    dockLeft.value = e.x + e.p.xs[n] + (mine && n < s.dx.length ? s.dx[n] : 0);
    dockWidth.value = e.p.ws[n];
    dockHeight.value = e.p.hs[n];
    // R13-KD6B-B4: in a section open over the bands the place is drawn above its card (DockOver), else on free room below the blocks
    const g = geometry.value;
    const k = insKey.value;
    const opens = g.openSections;
    const over = g.sectionCount > 0 && k >= 0 && opens !== undefined && opens[Math.floor(k / g.sectionCount)] === k % g.sectionCount ? 1 : 0;
    if (dockOver.value !== over) dockOver.value = over;
    if (dockShown.value !== 1) dockShown.value = 1;
  }, [insEntry, insKey, geometry, trayShift, dockTop, dockLeft, dockWidth, dockHeight, dockOver, dockShown]);

  /**
   * The slot of the lifted item for target `t` – over its own area from the point (the pointer's x, the ghost's middle in y)
   * against the shown layout, elsewhere its own slot (the items rest); r13-kd6b: over another section with an insert pack the slot
   * its appended place takes there. Writes slots and offsets only when they change (true).
   */
  const traySort = useCallback(
    (t: CalendarTarget): boolean => {
      'worklet';
      const p = trayPack.value;
      const g = geometry.value;
      const h = home.value;
      const axis = trayAxis.value;
      const homeDay = flips.value === 0 && t.day === h.day;
      const homeSection = homeDay && t.kind === CAL_RANGE && t.section === h.section;
      const own = p !== null && (axis === TRAY_SCROLL_BODY ? homeSection : axis === TRAY_SCROLL_ALLDAY ? homeDay && t.kind === CAL_ALL_DAY : t.kind === CAL_TRAY);
      const src = traySrc.value;
      let slot = src;
      if (p !== null) trayHitScroll.value = trayScrollOf(axis);
      if (own && p !== null) {
        const s = trayShift.value;
        const or = trayOrigin();
        slot = traySlotAt(p, s.dx, s.dy, src, trayLo.value, trayHi.value, traySlot.value, pointerX.value - or.x, ghostY.value + ghostH.value / 2 - or.y, tunedDeadzone());
      }
      const changed = p !== null && slot !== traySlot.value;
      if (changed) traySlot.value = slot;
      const k = t.kind === CAL_RANGE && !homeSection && trayPending.value === 0 ? t.day * g.sectionCount + t.section : -1;
      const ins = k >= 0 && k < g.insertPacks.length ? g.insertPacks[k] : null;
      if (ins !== null) {
        const n = packCount(ins.p) - 1;
        // (the same section keeps its slot – also when the geometry came anew, as with Umschalt; another section starts at rest)
        if (insKey.value !== k) {
          insKey.value = k;
          insSlot.value = n;
        } else if (insSlot.value > n) insSlot.value = n;
        if (insEntry.value !== ins) insEntry.value = ins;
        const s = trayShift.value;
        const mine = s.pack === ins.id;
        const at = traySlotAt(ins.p, mine ? s.dx : [], mine ? s.dy : [], n, ins.lo, n + 1, insSlot.value, pointerX.value - g.gridLeft - t.day * g.columnWidth - ins.x, ghostY.value + ghostH.value / 2 - g.gridTop - ins.y + scrollY.value, tunedDeadzone());
        if (at === insSlot.value && mine) return changed;
        insSlot.value = at;
        trayShift.value = trayShiftFor(ins.id, ins.p, n, at);
        insertDock();
        probeTargetChange();
        return true;
      }
      if (insKey.value !== -1) {
        insEntry.value = null;
        insKey.value = -1;
        insSlot.value = -1;
      }
      // the own pack's slot changed, or the offsets still belong to a section left now: back to the own pack's (rest)
      const cur = trayShift.value.pack;
      const foreign = cur !== '' && (p === null || cur !== trayPackId.value);
      if (!changed && !(foreign && trayPending.value === 0)) return false;
      trayShift.value = p !== null ? trayShiftFor(trayPackId.value, p, src, slot) : TRAY_REST;
      probeTargetChange();
      return true;
    },
    [trayPack, geometry, home, trayAxis, flips, traySrc, trayHitScroll, trayScrollOf, trayShift, trayOrigin, trayLo, trayHi, traySlot, pointerX, ghostY, ghostH, trayPending, insEntry, insKey, insSlot, scrollY, insertDock, trayPackId],
  );

  /** The item lands sorted in its own pack: its rest place plus its offset there, in its container's scroll now (null = it does not). */
  const sortLanding = useCallback(() => {
    'worklet';
    const p = trayPack.value;
    const src = traySrc.value;
    if (p === null || trayPending.value !== 1 || traySlot.value < 0 || traySlot.value === src) return null;
    const s = trayShift.value;
    const or = trayOrigin();
    return { x: or.x + p.xs[src] + (src < s.dx.length ? s.dx[src] : 0), y: or.y + p.ys[src] + (src < s.dy.length ? s.dy[src] : 0) };
  }, [trayPack, traySrc, trayPending, traySlot, trayShift, trayOrigin]);

  /**
   * The drop's sort: `move` = the item let go in its own group at another slot (the shown slot, never a new hit), `at` = its index
   * in the sortable group of the section it was inserted into (−1 = none). Either keeps the offsets until the data has rendered.
   */
  const sortDrop = useCallback(() => {
    'worklet';
    const moved = trayPack.value !== null && traySlot.value >= 0 && traySlot.value !== traySrc.value;
    const e = insEntry.value;
    const at = e !== null && insSlot.value >= 0 ? insSlot.value - e.lo : -1;
    if (moved || (e !== null && insSlot.value >= 0 && insSlot.value !== packCount(e.p) - 1)) trayPending.value = 1;
    return { move: moved ? { pack: trayPackId.value, from: traySrc.value, to: traySlot.value } : null, at };
  }, [trayPack, traySlot, traySrc, insEntry, insSlot, trayPending, trayPackId]);

  /**
   * The drag ends (drop, cancel, cleanup) – sorting is off until the next lift; the items spring back to rest, except after a
   * sorting drop: its offsets stay until its data has rendered (trayCommitted) or it failed (trayAbandon).
   */
  const trayRelease = useCallback(() => {
    'worklet';
    if (trayAutoAt.value !== -1) trayAutoAt.value = -1;
    if (insKey.value !== -1) {
      insEntry.value = null;
      insKey.value = -1;
    }
    insSlot.value = -1;
    trayPack.value = null;
    traySlot.value = -1;
    if (trayPending.value === 0 && trayShift.value.pack !== '') trayShift.value = TRAY_REST;
  }, [trayAutoAt, insEntry, insKey, insSlot, trayPack, traySlot, trayPending, trayShift]);

  /** Worklet of trayCommitted – the offsets go to rest by rebasing (each item's new rest place carries them). */
  const trayCommittedW = useCallback(() => {
    'worklet';
    if (trayPending.value === 0) return;
    trayPending.value = 0;
    trayShift.value = { ...TRAY_REST, rebase: true };
  }, [trayPending, trayShift]);

  /** Worklet of trayAbandon – the items spring back to their old places (unless a new sort already shows). */
  const trayAbandonW = useCallback(() => {
    'worklet';
    if (trayPending.value === 0) return;
    trayPending.value = 0;
    if (trayPack.value === null && insEntry.value === null) trayShift.value = TRAY_REST;
  }, [trayPending, trayPack, insEntry, trayShift]);

  // Web: the UI part runs on the JS thread – directly in the calendar's layout effect, so the new layout and the rebased offsets
  // paint in the same frame (like useMobileDrag onDataCommitted). Native through the UI queue.
  const trayCommitted = useCallback(() => {
    if (Platform.OS === 'web') trayCommittedW();
    else scheduleOnUI(trayCommittedW);
  }, [trayCommittedW]);
  const trayAbandon = useCallback(() => {
    if (Platform.OS === 'web') trayAbandonW();
    else scheduleOnUI(trayAbandonW);
  }, [trayAbandonW]);

  // r13-kd6a, keyboard (requirement 3; web only): the same offsets and mark as a pointer drag, written from JS per key press;
  // r13-kd6b: a section's or an all-day cell's pack as well
  const showTraySort = useCallback(
    (pack: string, src: number, dst: number, pending = false): boolean => {
      const g = geometry.value;
      const p = g.trayPacks[pack] ?? g.sectionPacks[pack];
      const n = p === undefined ? 0 : packCount(p);
      if (p === undefined || src < 0 || src >= n || dst < 0 || dst >= n) return false;
      trayShift.value = src === dst ? TRAY_REST : trayShiftFor(pack, p, src, dst);
      if (pending && src !== dst) trayPending.value = 1;
      return true;
    },
    [geometry, trayShift, trayPending],
  );

  return {
    trayPack,
    traySrc,
    traySlot,
    trayShift,
    trayAxis,
    trayScrollAtLift,
    trayHitScroll,
    trayViewStart,
    trayViewEnd,
    trayAutoAt,
    trayAutoArmed,
    trayAutoArmPos,
    traySideRef,
    trayRowRef,
    trayStripRef,
    traySideHandler,
    trayRowHandler,
    trayStripHandler,
    trayScrollOf,
    trayScrollNext,
    trayLift,
    trayRepack,
    traySort,
    insertDock,
    sortLanding,
    sortDrop,
    trayRelease,
    trayCommitted,
    trayAbandon,
    showTraySort,
  };
}
