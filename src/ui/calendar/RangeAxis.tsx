// Zeitbereich-Achse im Kalender (Plan §6.4, Design-Runde 7 „flexibel bearbeitbar“): je Band Name und Zeit; ein Klick auf das
// Band öffnet das Bearbeiten-Fenster (Name, Von/Bis, Löschen). „+ Bereich“ steht in der Achszelle der Datumsleiste (Calendar).
// Tipp = Loslassen ohne Bewegung (< 10 px) ohne Zeitgrenze (D4), auch nach langem Halten, wenn sich die Minute nicht geändert
// hat. Esc mitten im Zug bricht ab (nichts gespeichert); solange er läuft, ruhen alle anderen Tasten (useGestureKeyLock).
// r13-kd1 (KV-06, KD-E1 A, CAL-02): the lines between the bands are boundaries (rangeBoundaries). Two ranges without a gap share
// one line, the divider: one grip that moves both (Alt: only the side that shrinks, a gap opens). An edge with a gap moves alone
// and pushes its neighbour's edge along once it reaches it, until the neighbour has 15 min; drawn back, the neighbour returns at
// most to its old place. Two pills then show both times. Grab zones never overlap (boundaryZones): mouse 10 px, touch 44 px,
// cut between two close lines and reaching into the own band, the cuts move away from a short band (R13-KD1-B1). Keyboard after
// the window-splitter pattern: Tab focuses a line (role separator), ↑/↓ one snap step, Umschalt+↑/↓ one hour, Pos1/Ende as far
// as it may go, Alt+↑/↓ on a divider only one side, Enter opens the window. One undo entry per drag (updateTimeRanges through runStaged, ST-02).
// KV-07: the band itself (name and time) moves the whole range with its duration – mouse from 4 px, touch after holding 200 ms –
// and pushes its neighbours like an edge; the guide shows the new span between two lines („Nachmittagsschicht 13:30–17:30“) and
// a pill per pushed neighbour; a click without a move opens the window (D4); ↑/↓ on the focused band move it by keys. A gap of
// 30 min and more takes „+“ (mouse: on hover; touch: the first tap shows it, the second lays a range into exactly that gap).
// V416, KV-08: name first, left, below it small and quiet „08:00–12:00 · 4 h“; in a gap from 24 px its span in small type.
// Kein Render je Bewegung (P16, Plan §4.2): the pans run as worklets, map the pointer to a minute through the layout's own
// mapping (yToMinute, every band has its own scale since KV-08), snap and hold it in SharedValues; the lines follow per
// translateY at minuteToY of that minute, so line and pointer never part. React renders during a drag only the guide
// (RangeEdgeGuide) and only when the snapped minute (or Alt) changes (scheduleOnRN); the axis renders with the new set.
// r14-ka1 (E12, E13; Robin N215, N224, N235 Ansatz A R2): the axis is a strip – 44 px at the touch, 36 with a mouse
// (rangeStripWidth). Every band shows its short name (rangeShortNames, E13) in the semibold face and below it its start time,
// both turned by −90° round their centre like a compartment's name in the week board (WeekRow); where the band's height does
// not hold the longer of the two lines with 16 px of air, the short name stands alone. Its full name stays in the window, the
// web's hover hint and the assistive name. Every way of the axis stays – the window by click or tap, edges and dividers with
// their zones (mouse 10 px, touch 44 px), the band's move, „+“ in a gap (at the touch the shown „+ Bereich“ reaches over the
// days, 44 px high), the keys; „+ Bereich“ itself stands at the strip's end (Calendar). A gap shows its span only where it is
// tall enough for it turned. Überholt durch E12: der Name waagrecht zuerst, darunter „08:00–12:00 · 4 h“ (V416), Silbentrennung
// über bis zu drei Zeilen (R13-KD1-B3) und die Spanne waagrecht in jeder Lücke ab 24 px.

import { Plus } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { type ComposedGesture, Gesture, GestureDetector, type GestureType, PointerType } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { hhmmOf } from '@/core/domain/isoWeek';
import type { WordHyphenator } from '@/core/layout/hyphenation';
import { rangeShortNames } from '@/core/layout/rangeShortName';
import {
  applyBoundary,
  applyMove,
  BOUNDARY_DIVIDER,
  BOUNDARY_END,
  BOUNDARY_START,
  boundaryEdges,
  boundarySpan,
  type BoundarySpan,
  GAP_ADD_MIN,
  moveEdges,
  moveSpan,
  type MoveSpan,
  type RangeBoundary,
  rangeBoundaries,
  snapBoundary,
  snapMove,
} from '@/core/domain/timeRangeEdit';
import type { TimeRange } from '@/core/domain/types';
import { boundaryZones, type GapLayout, minuteToY, RANGE_LABEL_AIR, type RangeScale, type SectionLayout, yToMinute } from '@/core/layout/timeRangeLayout';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { Text } from '@/ui/common/AppText';
import { labelWidth } from '@/ui/common/measureText';
import { useGestureKeyLock } from '@/ui/common/useKeyboardShortcuts';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { liftAfterHold } from '@/ui/drag/holdGesture';
import { watchModifiers } from '@/ui/drag/modifierKeys';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { webTransition } from '@/ui/theme/webTransition';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

/** Bänder gleiten in ihre neue Lage, wenn sich die Körperhöhe ändert (Ablage-Höhe je Woche, Fenstergröße) – nur Web, Lage und Höhe. */
const BAND_SLIDE = webTransition('top, height');

/** Greifzone einer Grenze: Maus 10 px, Touch 44 px (D7). */
const EDGE_HIT_MOUSE = 10;
const EDGE_HIT_TOUCH = TOUCH_TARGET_MIN;
/** Tipp auf eine Kante: Loslassen ohne Bewegung (D4). */
const EDGE_TAP_SLOP = 10;
/** Touch: so lange halten, bis die Kante (bzw. das Band) zieht (kürzer bleibt ein Tipp bzw. Scrollen). */
const EDGE_HOLD_MS = 200;
/** KV-07: with the mouse a band moves from 4 px on (below a click opens its window). */
const MOVE_SLOP_MOUSE = 4;
/** Keyboard: Umschalt+↑/↓ moves a line or a band by one hour. */
const KEY_HOUR = 60;
const PILL_H = 22;
/**
 * r14-ka1 (E12): the turned label of a band – the short name in Inter semibold 12 on its line of 16, the start time in mono 12
 * (0.6 em = 7.2 px per character) on its line of 14: 30 px across, in the 36-px strip 3 px on either side. Both lines centred on
 * each other; the label's length is the longer line (measured: labelWidth, the mono by its advance) and 2 px of air.
 */
const SHORT_SIZE = TYPE.eyebrow;
const SHORT_LINE = LINE.eyebrow;
const TIME_LINE = LINE.blockMeta;
const MONO_ADVANCE = TYPE.eyebrow * 0.6;
const LABEL_SLACK = 2;
/** The label sits this much above the band's middle (the divider's grip lies at the band's foot, Attrappe A). */
const LABEL_LIFT = 4;
/** At the touch the shown „+ Bereich“ of a gap is this wide at least: it reaches over the first day (a 44-px target, D7). */
const ARMED_MIN_W = 104;
/** The move guide's fill: drawn 100 px high and scaled to the span (transform only, no layout per frame). */
const FILL_H = 100;
const WEB = Platform.OS === 'web';
/** data-rangeguide on the lines (web): tests measure line and pointer against each other. */
const GUIDE_MARK = (WEB ? { dataSet: { rangeguide: '1' } } : {}) as object;
const GUIDE_END_MARK = (WEB ? { dataSet: { rangeguide: 'end' } } : {}) as object;

/** A band's turned label (r14-ka1): its short name (E13) and the lengths of both lines, px. */
export interface RangeLabel {
  short: string;
  shortW: number;
  timeW: number;
}

/** Width of a mono 12 text (the start time, a gap's span): 0.6 em per character. */
function monoW(text: string): number {
  return Math.ceil(Array.from(text).length * MONO_ADVANCE);
}

/**
 * The labels of all ranges (r14-ka1, E13 and requirement 3): the short names compared over all ranges (rangeShortNames) and the
 * measured lengths their turned lines take – Calendar lays the bands at least that long (rangeLabelMinHeight) and the strip draws
 * them. `hyphenate`: the platform's syllables (src/ui/common/syllables), null while they load.
 */
export function rangeLabelsFor(ranges: readonly TimeRange[], hyphenate: WordHyphenator | null): Map<string, RangeLabel> {
  const shorts = rangeShortNames(
    ranges.map((r) => r.name),
    hyphenate ?? undefined,
  );
  const out = new Map<string, RangeLabel>();
  ranges.forEach((r, i) => {
    const short = shorts[i];
    out.set(r.id, { short, shortW: short ? labelWidth(short, SHORT_SIZE, true) : 0, timeW: monoW(r.from) });
  });
  return out;
}

export interface RangeAxisProps {
  sections: readonly SectionLayout[];
  /** The gaps between the bands (layout): „+“ from 30 min, their span turned where they are tall enough. */
  gaps: readonly GapLayout[];
  ranges: readonly TimeRange[];
  /** r14-ka1: every range's turned label by its id (rangeLabelsFor). */
  labels: ReadonlyMap<string, RangeLabel>;
  /** The layout's minute ↔ y mapping (timeRangeLayout, KV-08): every band has its own scale. */
  scale: RangeScale;
  /** Abstand der Bänder zur Oberkante des Tageskörpers. */
  offset: number;
  axisW: number;
  /** Breite der Tagesspalten rechts der Achse (für die Linie beim Ziehen). */
  gridWidth: number;
  touch: boolean;
  /** Scroll-Geste des Tageskörpers: die Touch-Kanten blockieren sie (Regel 2 in CLAUDE.md, wie die Kasterl-Pans). */
  scrollGesture?: GestureType;
  snapMinutes: number;
  theme: Theme;
  onEdit: (id: string, x: number, y: number) => void;
  /** „+“ in a gap: a new range on exactly that span (Calendar lays it and opens its window). */
  onAdd: (slot: { from: number; to: number }, x: number, y: number) => void;
}

/** What the guide shows: one pill (one edge moves) or two (both edges, a push or the divider), each with its range's name. */
interface GuideLabel {
  upper: { name: string; minute: number } | null;
  lower: { name: string; minute: number } | null;
  /** A whole range moves (KV-07): its new span between the two lines. */
  move?: { name: string; from: number; to: number };
}

type GuideSetter = (label: GuideLabel | null) => void;

/** One boundary with everything its gesture, zone and keys need (rebuilt with the set). */
interface Line {
  b: RangeBoundary;
  span: BoundarySpan;
  /** y of the line in the axis (offset included). */
  y: number;
  zoneTop: number;
  zoneHeight: number;
  upper?: TimeRange;
  lower?: TimeRange;
  label: string;
}

/** One band with what its move needs (KV-07). */
interface Band {
  s: SectionLayout;
  span: MoveSpan;
  upper?: TimeRange;
  lower?: TimeRange;
}

const nameOf = (r: TimeRange | undefined) => r?.name ?? '';

/** The label of a drag's result: both edges as two pills, a single edge as „bis“/„ab“ (the divider at rest shows both). */
function guideFor(line: Line, lead: number, alt: boolean): GuideLabel {
  const { upperTo, lowerFrom } = boundaryEdges(line.span, lead, alt);
  const both = (upperTo >= 0 && lowerFrom >= 0) || (line.b.kind === BOUNDARY_DIVIDER && upperTo < 0 && lowerFrom < 0);
  if (both) {
    const m = line.b.kind === BOUNDARY_DIVIDER && upperTo < 0 ? line.span.base : upperTo;
    return { upper: { name: nameOf(line.upper), minute: m }, lower: { name: nameOf(line.lower), minute: lowerFrom >= 0 ? lowerFrom : m } };
  }
  if (upperTo >= 0) return { upper: { name: '', minute: upperTo }, lower: null };
  return { upper: null, lower: { name: '', minute: lowerFrom >= 0 ? lowerFrom : lead } };
}

/** The label of a move: the new span and a pill per pushed neighbour. */
function guideForMove(band: Band, from: number): GuideLabel {
  const { upperTo, lowerFrom } = moveEdges(band.span, from);
  return {
    move: { name: band.s.name, from, to: from + band.span.dur },
    upper: upperTo >= 0 ? { name: nameOf(band.upper), minute: upperTo } : null,
    lower: lowerFrom >= 0 ? { name: nameOf(band.lower), minute: lowerFrom } : null,
  };
}

/** Undo label of a change: one range's end or start, or the line between two (a push, the divider). */
function commitLabel(changed: readonly TimeRange[], line: Line): string {
  if (changed.length > 1) return 'Grenze der Zeitbereiche geändert';
  return changed[0]?.id === line.upper?.id ? 'Ende des Zeitbereichs geändert' : 'Beginn des Zeitbereichs geändert';
}

type KeyEvent = { key?: string; shiftKey?: boolean; altKey?: boolean; nativeEvent?: { key?: string; shiftKey?: boolean; altKey?: boolean }; preventDefault?: () => void; stopPropagation?: () => void };
const keyOf = (e: KeyEvent) => ({ key: e.key ?? e.nativeEvent?.key, shift: e.shiftKey ?? e.nativeEvent?.shiftKey ?? false, alt: e.altKey ?? e.nativeEvent?.altKey ?? false });
const centreOf = (node: View | undefined) => {
  const r = (node as unknown as { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number } } | undefined)?.getBoundingClientRect?.();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
};

export function RangeAxis({ sections, gaps, ranges, labels, scale, offset, axisW, gridWidth, touch, scrollGesture, snapMinutes, theme, onEdit, onAdd }: RangeAxisProps) {
  // Stand des Zugs auf dem UI-Thread: Zeigerlage beim Druck, zuletzt gerastete Minute (−1 = kein Zug; das Ablegen übernimmt sie,
  // Drop-Regel CLAUDE.md), Lage der Linie(n) in der Achse und gezogene Grenze bzw. gezogenes Band (Schlüssel, leer = keins)
  const pressX = useSharedValue(0);
  const pressY = useSharedValue(0);
  // where in its zone (or band) the press was (px from its top): a tap on the divider opens the band on that side; a move keeps
  // the minute under the pointer
  const pressLocalY = useSharedValue(0);
  const liveMin = useSharedValue(-1);
  const liveAlt = useSharedValue(0);
  const altHeld = useSharedValue(0);
  const lineY = useSharedValue(0);
  const lineY2 = useSharedValue(0);
  const activeKey = useSharedValue('');
  // Esc mitten im Zug (KAL-12, useGestureKeyLock in der Hilfslinie): 1 = abgebrochen, bis zum Loslassen schreibt der Zug nichts
  const cancelled = useSharedValue(0);
  // Weitester Weg vom Druckpunkt (px): ein Zug ohne neue Minute und unter EDGE_TAP_SLOP gilt als Tipp (D4, auch nach Halten)
  const travel = useSharedValue(0);
  // Die Hilfslinie meldet hier ihren Setter an: nur sie rendert während eines Zugs
  const guide = useRef<GuideSetter | null>(null);
  const hit = touch ? EDGE_HIT_TOUCH : EDGE_HIT_MOUSE;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const stopWatch = useRef<(() => void) | null>(null);
  const zoneNodes = useRef(new Map<string, View>());
  const bandNodes = useRef(new Map<string, View>());
  // keyboard: the edge that moved, to focus its line again once the set rendered (an edge that met its neighbour is a divider now)
  const refocus = useRef<{ upper?: string; lower?: string } | null>(null);
  // touch: the gap whose „+“ the first tap showed (the second lays the range)
  const [armed, setArmed] = useState<{ key: string; ranges: readonly TimeRange[] } | null>(null);
  // web touch: while a band moves, the page does not scroll under the finger (the band keeps touch-action pan-y for scrolling)
  const moving = useRef(false);

  // Esc während des Zugs: Linie weg, Griff wieder ruhig, Loslassen schreibt nichts (Ziehen abbrechen wie bei Blöcken).
  // R13-KD1-B4: the press had focused the band or line, and Esc – a key – made the browser show its focus ring (:focus-visible),
  // which then stood around it into the next drag. The focus goes, as after a Shift-drop (docTake releaseTakeFocus). Web only.
  const cancelDrag = useCallback(() => {
    cancelled.value = 1;
    activeKey.value = '';
    liveMin.value = -1;
    if (!WEB || typeof document === 'undefined') return;
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return;
    const own = [...bandNodes.current.values(), ...zoneNodes.current.values()].some((n) => (n as unknown as Node).contains?.(el));
    if (own) el.blur();
  }, [cancelled, activeKey, liveMin]);

  const contentH = scale.top.length ? scale.top[scale.top.length - 1] + scale.height[scale.height.length - 1] + 2 * offset : 0;

  const lines = useMemo<Line[]>(() => {
    const byId = new Map(ranges.map((r) => [r.id, r]));
    const sorted = [...sections];
    const bs = rangeBoundaries(ranges);
    const ys = bs.map((b) => offset + minuteToY(b.minute, scale.from, scale.to, scale.top, scale.height));
    const zones = boundaryZones(ys, hit, { lo: 0, hi: contentH });
    const out: Line[] = [];
    bs.forEach((b, i) => {
      const span = boundarySpan(ranges, b, snapMinutes);
      if (!span) return;
      const idx = (id: string) => sorted.findIndex((s) => s.id === id);
      const upperId = b.kind === BOUNDARY_START ? sorted[idx(b.below) - 1]?.id : b.above;
      const lowerId = b.kind === BOUNDARY_END ? sorted[idx(b.above) + 1]?.id : b.below;
      const upper = upperId ? byId.get(upperId) : undefined;
      const lower = lowerId ? byId.get(lowerId) : undefined;
      const label =
        b.kind === BOUNDARY_DIVIDER
          ? `Grenze zwischen ${nameOf(upper)} und ${nameOf(lower)} ziehen`
          : b.kind === BOUNDARY_END
            ? `Ende von ${nameOf(upper)} ziehen`
            : `Beginn von ${nameOf(lower)} ziehen`;
      out.push({ b, span, y: ys[i], zoneTop: zones[i].top, zoneHeight: zones[i].height, upper, lower, label });
    });
    return out;
  }, [ranges, sections, scale, offset, hit, snapMinutes, contentH]);

  const bands = useMemo<Band[]>(() => {
    const byId = new Map(ranges.map((r) => [r.id, r]));
    const out: Band[] = [];
    sections.forEach((s, i) => {
      const span = moveSpan(ranges, s.id, snapMinutes);
      if (span) out.push({ s, span, upper: byId.get(sections[i - 1]?.id ?? ''), lower: byId.get(sections[i + 1]?.id ?? '') });
    });
    return out;
  }, [ranges, sections, snapMinutes]);

  /** Writes the line `key` at `lead` (one undo entry; a push or the divider changes two ranges). */
  const commit = useCallback(
    (key: string, lead: number, alt: boolean) => {
      const line = lines.find((l) => l.b.key === key);
      if (!line) return false;
      const changed = applyBoundary(ranges, line.b, line.span, lead, alt);
      if (changed.length === 0) return false;
      void useAppStore.getState().updateTimeRanges(changed, commitLabel(changed, line));
      return true;
    },
    [lines, ranges],
  );

  /** Writes band `id` at start `from` (the range and every neighbour it pushed: one undo entry). */
  const commitMove = useCallback(
    (id: string, from: number) => {
      const band = bands.find((b) => b.s.id === id);
      if (!band) return false;
      const changed = applyMove(ranges, id, band.span, from);
      if (changed.length === 0) return false;
      void useAppStore.getState().updateTimeRanges(changed, 'Zeitbereich verschoben');
      return true;
    },
    [bands, ranges],
  );

  // the line moved by keys gets the focus back in its new form (edge or divider)
  useEffect(() => {
    const want = refocus.current;
    if (!want) return;
    refocus.current = null;
    const line = lines.find((l) => (want.upper && l.upper?.id === want.upper && l.b.kind !== BOUNDARY_START) || (want.lower && l.lower?.id === want.lower && l.b.kind !== BOUNDARY_END));
    const node = line ? (zoneNodes.current.get(line.b.key) as unknown as { focus?: () => void } | undefined) : undefined;
    node?.focus?.();
  }, [lines]);

  // a changed set ends a shown „+“ (its gap may be gone): the shown gap belongs to the set it was shown in
  const armedKey = armed && armed.ranges === ranges ? armed.key : null;
  // web touch: a finger down anywhere but on the shown „+“ hides it again (capture phase, before any handler)
  useEffect(() => {
    if (!armedKey || !WEB || typeof document === 'undefined') return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest?.(`[data-rangegap="${armedKey}"]`)) setArmed(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [armedKey]);
  const onKey = useCallback(
    (line: Line, e: KeyEvent) => {
      const { key, shift, alt } = keyOf(e);
      if (key === 'Enter') {
        e.preventDefault?.();
        e.stopPropagation?.();
        const id = line.b.kind === BOUNDARY_START ? line.lower?.id : line.upper?.id;
        const c = centreOf(zoneNodes.current.get(line.b.key));
        if (id) onEditRef.current(id, c.x, c.y);
        return;
      }
      if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'Home' && key !== 'End') return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const step = shift ? KEY_HOUR : line.span.step;
      // Pos1/Ende: as far as the line may go (the window-splitter pattern, KM-15)
      const lead = key === 'Home' ? line.span.lo : key === 'End' ? line.span.hi : snapBoundary(line.span, line.span.base + (key === 'ArrowUp' ? -step : step));
      const { upperTo } = boundaryEdges(line.span, lead, alt);
      refocus.current = upperTo >= 0 ? { upper: line.upper?.id } : { lower: line.lower?.id };
      if (!commit(line.b.key, lead, alt)) refocus.current = null;
    },
    [commit],
  );

  // the focused band: Enter (or the space bar) opens its window, ↑/↓ move it (Umschalt: one hour); its node stays, so does the focus
  const onBandKey = useCallback(
    (band: Band, e: KeyEvent) => {
      const { key, shift } = keyOf(e);
      if (key === 'Enter' || key === ' ') {
        e.preventDefault?.();
        e.stopPropagation?.();
        const c = centreOf(bandNodes.current.get(band.s.id));
        onEditRef.current(band.s.id, c.x, c.y);
        return;
      }
      if (key !== 'ArrowUp' && key !== 'ArrowDown') return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const step = shift ? KEY_HOUR : band.span.step;
      commitMove(band.s.id, snapMove(band.span, band.span.base + (key === 'ArrowUp' ? -step : step)));
    },
    [commitMove],
  );

  // eine Geste je Grenze: Pan als Worklet (je Bewegung nur Rechnen und SharedValues), Tipp auf dem JS-Thread
  const gestures = useMemo(() => {
    const byKey = new Map(lines.map((l) => [l.b.key, l]));
    const showGuide = (key: string, minute: number, alt: boolean) => {
      const line = byKey.get(key);
      if (line) guide.current?.(guideFor(line, minute, alt));
    };
    const hideGuide = () => guide.current?.(null);
    const openEdit = (id: string, x: number, y: number) => onEditRef.current(id, x, y);
    const commitDrag = (key: string, lead: number, alt: boolean) => {
      commit(key, lead, alt);
    };
    // Alt while a divider is drawn (web): watched only during the drag; a change without a move shows at once
    const startWatch = (key: string) => {
      stopWatch.current?.();
      altHeld.value = 0;
      stopWatch.current = watchModifiers((m) => {
        altHeld.value = m.alt ? 1 : 0;
        if (activeKey.value !== key || liveMin.value < 0 || cancelled.value) return;
        liveAlt.value = altHeld.value;
        showGuide(key, liveMin.value, m.alt);
      });
    };
    const endWatch = () => {
      stopWatch.current?.();
      stopWatch.current = null;
    };
    const sFrom = scale.from;
    const sTo = scale.to;
    const sTop = scale.top;
    const sH = scale.height;
    const out = new Map<string, ComposedGesture>();
    for (const line of lines) {
      const key = line.b.key;
      const span = line.span;
      const edgeY = line.y;
      const lineInZone = line.y - line.zoneTop;
      const kind = line.b.kind;
      const divider = kind === BOUNDARY_DIVIDER;
      const upperId = line.upper?.id ?? '';
      const lowerId = line.lower?.id ?? '';
      // the band a tap opens: the one the line belongs to; on the divider the side of the press
      const tapBand = (localY: number) => {
        'worklet';
        if (kind === BOUNDARY_START) return lowerId;
        if (kind === BOUNDARY_END) return upperId;
        return localY < lineInZone ? upperId : lowerId;
      };
      // the pointer at (ax, ay): its way from the press, the snapped minute, the line at it (only on a new minute or Alt)
      const follow = (ax: number, ay: number) => {
        'worklet';
        const dx = ax - pressX.value;
        const dy = ay - pressY.value;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > travel.value) travel.value = dist;
        // Versatz aus absoluteY seit dem Druck (translationY zählt im Web erst ab der Aktivierung, Review Runde 7); die Linie
        // nimmt ihn an ihrer eigenen Lage auf, die Minute kommt aus der Abbildung der Bandlage
        const minute = snapBoundary(span, yToMinute(edgeY - offset + dy, sFrom, sTo, sTop, sH));
        const alt = altHeld.value;
        if (minute === liveMin.value && alt === liveAlt.value) return;
        liveMin.value = minute;
        liveAlt.value = alt;
        lineY.value = offset + minuteToY(minute, sFrom, sTo, sTop, sH);
        scheduleOnRN(showGuide, key, minute, alt === 1);
      };
      let pan = Gesture.Pan()
        .onBegin((e) => {
          'worklet';
          pressX.value = e.absoluteX;
          pressY.value = e.absoluteY;
          pressLocalY.value = e.y;
          cancelled.value = 0;
          travel.value = 0;
          if (divider) scheduleOnRN(startWatch, key);
        })
        .onStart((e) => {
          'worklet';
          if (cancelled.value) return;
          activeKey.value = key;
          liveMin.value = span.base;
          liveAlt.value = altHeld.value;
          lineY.value = edgeY;
          scheduleOnRN(showGuide, key, span.base, altHeld.value === 1);
          // R13-KD1-B7: the line takes the activation's place at once, whether or not the platform sends an update with it (a
          // lag after the hold, seen once with CDP touch, is not reproduced: RNGH web sends one; native unchecked)
          follow(e.absoluteX, e.absoluteY);
        })
        .onUpdate((e) => {
          'worklet';
          if (cancelled.value) return;
          follow(e.absoluteX, e.absoluteY);
        })
        .onEnd((_e, ok) => {
          'worklet';
          if (!ok || cancelled.value || liveMin.value < 0) return;
          // Ablegen mit der zuletzt gezeigten Minute (Drop-Regel), nie neu aus der Endlage
          if (liveMin.value !== span.base) scheduleOnRN(commitDrag, key, liveMin.value, liveAlt.value === 1);
          // ohne neue Minute und ohne Weg ist es ein Tipp – Loslassen ohne Bewegung, ohne Zeitgrenze (D4)
          else if (travel.value < EDGE_TAP_SLOP) scheduleOnRN(openEdit, tapBand(pressLocalY.value), pressX.value, pressY.value);
        })
        .onFinalize(() => {
          'worklet';
          if (divider) scheduleOnRN(endWatch);
          if (activeKey.value !== key) return;
          activeKey.value = '';
          liveMin.value = -1;
          scheduleOnRN(hideGuide);
        });
      if (!touch) pan = pan.minDistance(2);
      else if (scrollGesture) pan = pan.blocksExternalGesture(scrollGesture);
      // r14-gf2 (GF2 requirement 2): at touch the hold lifts – natively the shared hold gesture, in the web Gesture Handler's own
      const drag = touch ? liftAfterHold(pan, EDGE_HOLD_MS, 'range-edge') : pan;
      // Tipp (bzw. Klick) auf die Grenze: Bearbeiten-Fenster des Bands (am Teiler das auf der Seite des Tipps). Ohne Zeitgrenze
      // (D4, wie DayColumn/TrayChip): RNGHs Standard von 500 ms ließe einen langsamen Mausklick ins Leere laufen. RNGH's web
      // keyboard support makes Enter on the focused line a tap too (PointerType.KEY, its y says nothing): the key handler opens
      // the right band, so a key-made tap is ignored – on the divider it opened the other side's window over it
      const tap = Gesture.Tap()
        .maxDistance(EDGE_TAP_SLOP)
        .maxDuration(TAP_ANY_DURATION_MS)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (ok && e.pointerType !== PointerType.KEY) openEdit(tapBand(e.y), e.absoluteX, e.absoluteY);
        });
      out.set(key, Gesture.Exclusive(drag, tap));
    }
    return out;
  }, [lines, scale, offset, touch, scrollGesture, commit, pressX, pressY, pressLocalY, liveMin, liveAlt, altHeld, lineY, activeKey, cancelled, travel]);

  // eine Geste je Band (KV-07): der ganze Bereich wandert mit seiner Dauer; die Minute unter dem Zeiger bleibt unter dem Zeiger
  const bandGestures = useMemo(() => {
    const byId = new Map(bands.map((b) => [b.s.id, b]));
    const showMove = (id: string, from: number) => {
      const band = byId.get(id);
      if (band) guide.current?.(guideForMove(band, from));
    };
    const hideGuide = () => guide.current?.(null);
    const openEdit = (id: string, x: number, y: number) => onEditRef.current(id, x, y);
    const drop = (id: string, from: number) => {
      commitMove(id, from);
    };
    const setMoving = (on: boolean) => {
      moving.current = on;
    };
    const sFrom = scale.from;
    const sTo = scale.to;
    const sTop = scale.top;
    const sH = scale.height;
    const out = new Map<string, ComposedGesture>();
    for (const band of bands) {
      const id = band.s.id;
      const key = `band:${id}`;
      const span = band.span;
      const bandTop = band.s.top;
      // the pointer at (ax, ay): its way from the press, the new start, both lines at it (only on a new start)
      const follow = (ax: number, ay: number) => {
        'worklet';
        const dx = ax - pressX.value;
        const dy = ay - pressY.value;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > travel.value) travel.value = dist;
        // the minute under the pointer at the press stays under it: the start moves by the minutes the pointer crossed
        const grab = bandTop + pressLocalY.value;
        const crossed = yToMinute(grab + dy, sFrom, sTo, sTop, sH) - yToMinute(grab, sFrom, sTo, sTop, sH);
        const from = snapMove(span, span.base + crossed);
        if (from === liveMin.value) return;
        liveMin.value = from;
        lineY.value = offset + minuteToY(from, sFrom, sTo, sTop, sH);
        lineY2.value = offset + minuteToY(from + span.dur, sFrom, sTo, sTop, sH);
        scheduleOnRN(showMove, id, from);
      };
      let pan = Gesture.Pan()
        .onBegin((e) => {
          'worklet';
          pressX.value = e.absoluteX;
          pressY.value = e.absoluteY;
          pressLocalY.value = e.y;
          cancelled.value = 0;
          travel.value = 0;
        })
        .onStart((e) => {
          'worklet';
          if (cancelled.value) return;
          activeKey.value = key;
          liveMin.value = span.base;
          lineY.value = offset + minuteToY(span.base, sFrom, sTo, sTop, sH);
          lineY2.value = offset + minuteToY(span.base + span.dur, sFrom, sTo, sTop, sH);
          if (touch) scheduleOnRN(setMoving, true);
          scheduleOnRN(showMove, id, span.base);
          // R13-KD1-B7: the place the activation carries (see the edges)
          follow(e.absoluteX, e.absoluteY);
        })
        .onUpdate((e) => {
          'worklet';
          if (cancelled.value) return;
          follow(e.absoluteX, e.absoluteY);
        })
        .onEnd((_e, ok) => {
          'worklet';
          if (!ok || cancelled.value || liveMin.value < 0) return;
          if (liveMin.value !== span.base) scheduleOnRN(drop, id, liveMin.value);
          else if (travel.value < EDGE_TAP_SLOP) scheduleOnRN(openEdit, id, pressX.value, pressY.value);
        })
        .onFinalize(() => {
          'worklet';
          if (touch) scheduleOnRN(setMoving, false);
          if (activeKey.value !== key) return;
          activeKey.value = '';
          liveMin.value = -1;
          scheduleOnRN(hideGuide);
        });
      if (!touch) pan = pan.minDistance(MOVE_SLOP_MOUSE);
      else if (scrollGesture) pan = pan.blocksExternalGesture(scrollGesture);
      // r14-gf2 (GF2 requirement 2): at touch the hold lifts – natively the shared hold gesture, in the web Gesture Handler's own
      const drag = touch ? liftAfterHold(pan, EDGE_HOLD_MS, 'range-band') : pan;
      const tap = Gesture.Tap()
        .maxDistance(EDGE_TAP_SLOP)
        .maxDuration(TAP_ANY_DURATION_MS)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (ok && e.pointerType !== PointerType.KEY) openEdit(id, e.absoluteX, e.absoluteY);
        });
      out.set(id, Gesture.Exclusive(drag, tap));
    }
    return out;
  }, [bands, scale, offset, touch, scrollGesture, commitMove, pressX, pressY, pressLocalY, liveMin, lineY, lineY2, activeKey, cancelled, travel]);

  useEffect(() => () => stopWatch.current?.(), []);

  // R13-KD1-B5: bands, gaps and lines in the order of the axis, top to bottom – the DOM order is the Tab order (each takes the
  // focus on the web). A line lies on a band's edge, a band or gap between two lines: lines sort by their y, the others by their
  // middle. They are absolutely placed; their stacking comes from zIndex, not from this order.
  const placed: { y: number; node: ReactNode }[] = [];
  for (const band of bands) {
    const s = band.s;
    const gesture = bandGestures.get(s.id);
    if (!gesture) continue;
    const top = s.top + offset;
    const time = `${hhmmOf(s.fromMin)}–${hhmmOf(s.toMin)}`;
    const lab = labels.get(s.id) ?? { short: s.name, shortW: labelWidth(s.name, SHORT_SIZE, true), timeW: monoW(hhmmOf(s.fromMin)) };
    placed.push({
      y: top + s.height / 2,
      node: (
        <RangeBand
          key={s.id}
          gesture={gesture}
          label={`${s.name}, ${time} – bearbeiten`}
          hint={`${s.name} · ${time}`}
          short={lab.short}
          shortW={lab.shortW}
          start={hhmmOf(s.fromMin)}
          timeW={lab.timeW}
          axisW={axisW}
          top={top}
          height={s.height}
          theme={theme}
          moving={moving}
          nodeRef={(node) => {
            if (node) bandNodes.current.set(s.id, node);
            else bandNodes.current.delete(s.id);
          }}
          onKeyDown={(e) => onBandKey(band, e as KeyEvent)}
        />
      ),
    });
  }
  for (const g of gaps) {
    const addable = g.toMin - g.fromMin >= GAP_ADD_MIN;
    if (!addable && !gapSpanFits(g)) continue;
    const gapKey = `${g.fromMin}-${g.toMin}`;
    placed.push({
      y: g.top + offset + g.height / 2,
      node: (
        <RangeGap
          key={`gap:${gapKey}`}
          gapKey={gapKey}
          gap={g}
          offset={offset}
          addable={addable}
          axisW={axisW}
          armed={armedKey === gapKey}
          touch={touch}
          theme={theme}
          onArm={() => setArmed({ key: gapKey, ranges })}
          onAdd={(x, y) => {
            setArmed(null);
            onAddRef.current({ from: g.fromMin, to: g.toMin }, x, y);
          }}
        />
      ),
    });
  }
  for (const line of lines) {
    const gesture = gestures.get(line.b.key);
    if (!gesture) continue;
    placed.push({
      y: line.y,
      node: (
        <RangeEdgeZone
          key={line.b.key}
          gesture={gesture}
          edgeKey={line.b.key}
          activeKey={activeKey}
          label={line.label}
          divider={line.b.kind === BOUNDARY_DIVIDER}
          top={line.zoneTop}
          height={line.zoneHeight}
          lineAt={line.y - line.zoneTop}
          axisW={axisW}
          minute={line.span.base}
          lo={line.span.lo}
          hi={line.span.hi}
          accent={theme.c.accent}
          idle={theme.c.borderStrong}
          nodeRef={(node) => {
            if (node) zoneNodes.current.set(line.b.key, node);
            else zoneNodes.current.delete(line.b.key);
          }}
          onKeyDown={(e) => onKey(line, e as KeyEvent)}
        />
      ),
    });
  }
  placed.sort((a, b) => a.y - b.y);

  return (
    <>
      {placed.map((p) => p.node)}
      <RangeEdgeGuide setterRef={guide} lineY={lineY} lineY2={lineY2} width={axisW + gridWidth} theme={theme} onCancel={cancelDrag} />
    </>
  );
}

/** Web: `data-rangelabel` on a band's turned label (tests measure it against its band). */
const LABEL_MARK = (WEB ? { dataSet: { rangelabel: '1' } } : {}) as object;

interface TurnedLabelProps {
  /** The first line (the short name, semibold) or none. */
  short?: string;
  shortW: number;
  /** The second line (the start time, mono, muted) or none. */
  time?: string;
  timeW: number;
  /** The strip's width and the box the label stands in (its height). */
  axisW: number;
  height: number;
  theme: Theme;
}

/**
 * r14-ka1 (E12): one or two lines turned by −90° round their centre, the way WeekRow turns a compartment's name: drawn across as a
 * box as long as the longer line and as high as both lines, then turned – it reads from bottom to top, the short name on the left.
 * Its centre lies on the strip's middle, LABEL_LIFT above the box's middle where the box has room, never closer than 8 px to its
 * ends (the band is at least the label and 16 px, rangeLabelMinHeight).
 */
function TurnedLabel({ short, shortW, time, timeW, axisW, height, theme }: TurnedLabelProps) {
  const len = Math.max(short ? shortW : 0, time ? timeW : 0) + LABEL_SLACK;
  const across = (short ? SHORT_LINE : 0) + (time ? TIME_LINE : 0);
  const half = RANGE_LABEL_AIR / 2;
  const cy = Math.max(len / 2 + half, Math.min(height - len / 2 - half, height / 2 - LABEL_LIFT));
  return (
    <View {...LABEL_MARK} aria-hidden style={[styles.turned, { width: len, height: across, left: axisW / 2 - len / 2, top: cy - across / 2 }]}>
      {short ? (
        <Text numberOfLines={1} style={[styles.short, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }]}>
          {short}
        </Text>
      ) : null}
      {time ? (
        <Text numberOfLines={1} style={[styles.start, { fontFamily: FONT.mono, color: theme.c.muted }]}>
          {time}
        </Text>
      ) : null}
    </View>
  );
}

interface RangeBandProps {
  gesture: ComposedGesture;
  /** The assistive name: the full name, the span and what a press does. */
  label: string;
  /** The web's hover hint: the full name and the span (E13). */
  hint: string;
  short: string;
  shortW: number;
  /** The start time and its turned length. */
  start: string;
  timeW: number;
  axisW: number;
  top: number;
  height: number;
  theme: Theme;
  /** A band moves by touch now (RangeAxis): its touchmove may not scroll the page. */
  moving: { readonly current: boolean };
  nodeRef: (node: View | null) => void;
  onKeyDown: (e: object) => void;
}

/**
 * One band of the strip (E12, KV-07): its short name and start time turned (TurnedLabel); where the band is not long enough for
 * the longer of both lines with its air, the short name alone (requirement 3), without a short name (an empty name) the start
 * time. Its own hover (mouse only), so a hover renders this band alone. Pressing moves the whole range (gesture of RangeAxis), a
 * click opens its window; on the web a button that takes the focus: Enter opens, ↑/↓ move it.
 */
function RangeBand({ gesture, label, hint, short, shortW, start, timeW, axisW, top, height, theme, moving, nodeRef, onKeyDown }: RangeBandProps) {
  const [hovered, setHovered] = useState(false);
  // web touch (R13-KD1-B6): no page scroll while a band moves – the band keeps touch-action pan-y, so a swipe over the axis still
  // scrolls. The listener that may cancel a touchmove sits on this band only (a touch that starts here stays its target): touches
  // elsewhere on the page keep scrolling without waiting for the JS thread (a blocking listener on the document held every one)
  const own = useRef<View | null>(null);
  const keepRef = useCallback(
    (node: View | null) => {
      own.current = node;
      nodeRef(node);
    },
    [nodeRef],
  );
  // E13: the full name in the web's hover hint (the assistive name carries it too)
  const setRef = useWebTitleRef<View>(keepRef, hint);
  useEffect(() => {
    const el = own.current as unknown as HTMLElement | null;
    if (!WEB || !el?.addEventListener) return;
    const onMove = (e: TouchEvent) => {
      if (moving.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => el.removeEventListener('touchmove', onMove);
  }, [moving]);
  const webProps = WEB
    ? ({
        tabIndex: 0,
        onKeyDown,
        onPointerEnter: (e: { nativeEvent: { pointerType?: string } }) => {
          if (e.nativeEvent.pointerType === 'mouse') setHovered(true);
        },
        onPointerLeave: () => setHovered(false),
      } as object)
    : null;
  // requirement 3: both lines where the band holds the longer one with its air, else the short name alone (the lines stand side
  // by side: where the start time is not the longer one, a band at its least height shows both)
  const both = short !== '' && height >= Math.max(shortW, timeW) + RANGE_LABEL_AIR;
  return (
    <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none">
      <View
        ref={setRef}
        accessibilityRole="button"
        accessibilityLabel={label}
        {...webProps}
        style={[styles.band, WEB ? styles.bandCursor : null, BAND_SLIDE, { top, height, backgroundColor: hovered ? theme.c.controlHover : 'transparent' }]}
      >
        <TurnedLabel short={short || undefined} shortW={shortW} time={short === '' || both ? start : undefined} timeW={timeW} axisW={axisW} height={height} theme={theme} />
      </View>
    </GestureDetector>
  );
}

/** A gap's span turned (r14-ka1): only where the gap is long enough for it and its air. */
function gapSpanFits(g: GapLayout): boolean {
  return g.height >= monoW(`${hhmmOf(g.fromMin)}–${hhmmOf(g.toMin)}`) + LABEL_SLACK + RANGE_LABEL_AIR;
}

interface RangeGapProps {
  gapKey: string;
  gap: GapLayout;
  offset: number;
  /** 30 min and more: „+“ lays a range into exactly this gap. */
  addable: boolean;
  /** The strip's width (the turned span stands on its middle; the shown „+ Bereich“ is at least ARMED_MIN_W wide). */
  axisW: number;
  /** Touch: the first tap showed the „+“, the next one lays the range. */
  armed: boolean;
  touch: boolean;
  theme: Theme;
  onArm: () => void;
  onAdd: (x: number, y: number) => void;
}

/**
 * A gap between two bands in the strip (KV-07, KV-08, r14-ka1): its span turned where the gap is long enough (gapSpanFits); from
 * 30 min a button – mouse and keys lay the range at once (the „+“ shows on hover and focus), the first tap of a finger only shows
 * the „+ Bereich“ (a 44-px button over the gap's middle, above the zones, reaching over the first day – the strip is narrower than
 * a finger's target with text), the second lays it. Under the zones: near a line the line wins.
 */
function RangeGap({ gapKey, gap, offset, addable, axisW, armed, touch, theme, onArm, onAdd }: RangeGapProps) {
  const time = `${hhmmOf(gap.fromMin)}–${hhmmOf(gap.toMin)}`;
  const top = gap.top + offset;
  const mark = (WEB ? { dataSet: { rangegap: gapKey } } : {}) as object;
  // the shown „+“ over the gap's middle (touch): `data-rangeplus` for tests, `data-rangegap` keeps it from hiding itself
  const plusMark = (WEB ? { dataSet: { rangegap: gapKey, rangeplus: '1' } } : {}) as object;
  const span = gapSpanFits(gap) ? <TurnedLabel time={time} timeW={monoW(time)} shortW={0} axisW={axisW} height={gap.height} theme={theme} /> : null;
  if (!addable) {
    return <View style={[styles.gap, styles.passiveGap, BAND_SLIDE, { top, height: gap.height }]}>{span}</View>;
  }
  const press = (e: { nativeEvent?: { pageX?: number; pageY?: number } }) => {
    if (touch && !armed) onArm();
    else onAdd(e.nativeEvent?.pageX ?? 0, e.nativeEvent?.pageY ?? 0);
  };
  return (
    <>
      <Pressable
        {...mark}
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel={`Zeitbereich ${time} anlegen`}
        style={({ hovered, pressed }: HoverState) => [styles.gap, BAND_SLIDE, { top, height: gap.height, backgroundColor: pressed || hovered || armed ? theme.c.controlHover : 'transparent' }]}
      >
        {({ hovered, focused }: HoverState) => (!!hovered || !!focused || armed ? <Plus size={14} color={theme.c.ink2} strokeWidth={2.2} /> : span)}
      </Pressable>
      {armed ? (
        <Pressable
          {...plusMark}
          onPress={(e) => onAdd(e.nativeEvent.pageX, e.nativeEvent.pageY)}
          aria-hidden
          style={[styles.gapArmed, { top: top + gap.height / 2 - TOUCH_TARGET_MIN / 2, height: TOUCH_TARGET_MIN, width: Math.max(axisW - 8, ARMED_MIN_W), backgroundColor: theme.c.accentFill }]}
        >
          <Plus size={14} color={theme.c.accentContrast} />
          <Text numberOfLines={1} style={[styles.gapArmedText, { fontFamily: FONT.monoSemibold, color: theme.c.accentContrast }]}>
            Bereich
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

interface RangeEdgeZoneProps {
  gesture: ComposedGesture;
  /** Schlüssel dieser Grenze; gleich activeKey = wird gerade gezogen. */
  edgeKey: string;
  activeKey: SharedValue<string>;
  label: string;
  divider: boolean;
  top: number;
  height: number;
  /** Where the line lies in the zone (px from its top): the mark sits on the line, not in the zone's middle. */
  lineAt: number;
  /** The strip's width: the mark stands in its middle (r14-ka1, the grip of Attrappe A). */
  axisW: number;
  minute: number;
  lo: number;
  hi: number;
  accent: string;
  idle: string;
  nodeRef: (node: View | null) => void;
  onKeyDown: (e: object) => void;
}

/**
 * Greifzone einer Grenze; die Markierung färbt sich beim Ziehen per useAnimatedStyle (die Achse rendert dafür nicht). On the web
 * a separator (WAI-ARIA window splitter) that takes the focus and the arrow keys.
 */
function RangeEdgeZone({ gesture, edgeKey, activeKey, label, divider, top, height, lineAt, axisW, minute, lo, hi, accent, idle, nodeRef, onKeyDown }: RangeEdgeZoneProps) {
  const markStyle = useAnimatedStyle(() => {
    const c = activeKey.value === edgeKey ? accent : idle;
    return divider ? { borderTopColor: c, borderBottomColor: c } : { backgroundColor: c };
  });
  const webProps = WEB
    ? ({
        role: 'separator',
        tabIndex: 0,
        'aria-orientation': 'horizontal',
        'aria-valuenow': minute,
        'aria-valuemin': lo,
        'aria-valuemax': hi,
        'aria-valuetext': hhmmOf(minute),
        onKeyDown,
      } as object)
    : null;
  return (
    <GestureDetector gesture={gesture} touchAction="none" userSelect="none">
      <View ref={nodeRef} accessibilityLabel={label} {...webProps} style={[styles.edge, WEB ? styles.edgeCursor : null, BAND_SLIDE, { top, height }]}>
        <Animated.View style={[divider ? styles.dividerMark : styles.edgeMark, { top: lineAt - (divider ? 3 : 1.5), left: (axisW - (divider ? DIVIDER_MARK_W : EDGE_MARK_W)) / 2 }, markStyle]} />
      </View>
    </GestureDetector>
  );
}

interface RangeEdgeGuideProps {
  setterRef: { current: GuideSetter | null };
  lineY: SharedValue<number>;
  /** The second line of a move (the new end). */
  lineY2: SharedValue<number>;
  width: number;
  theme: Theme;
  /** Esc mitten im Zug: die Geste schreibt nichts mehr (RangeAxis.cancelDrag). */
  onCancel: () => void;
}

/**
 * Vorschau beim Ziehen einer Grenze: Linie über Achse und Tage, eine Pille mit der neuen Zeit, zwei, wenn sich beide Seiten
 * ändern (Anschieben, Teiler: über der Linie das Ende des oberen Bereichs, darunter der Beginn des unteren). Beim Verschieben
 * eines ganzen Bereichs (KV-07) zwei Linien mit leiser Fläche dazwischen, die neue Spanne unter der ersten, je angeschobenem
 * Nachbarn eine Pille außen. Die Lage folgt per translateY (die Fläche per scaleY) auf dem UI-Thread; die Beschriftung ist
 * eigener React-Zustand und wechselt nur je Rasterschritt – der einzige Render während eines Zugs. Bleibt montiert (ohne Zug
 * ausgeblendet), damit die animierte Lage nie an einer frisch montierten View hängt. Solange die Linie steht, läuft ein Zug: Esc
 * bricht ihn ab, alle anderen Tasten ruhen (useGestureKeyLock). Die Sperre wechselt nur mit Beginn und Ende, nie je Rasterschritt.
 */
function RangeEdgeGuide({ setterRef, lineY, lineY2, width, theme, onCancel }: RangeEdgeGuideProps) {
  const [label, setLabel] = useState<GuideLabel | null>(null);
  useEffect(() => {
    setterRef.current = setLabel;
    return () => {
      setterRef.current = null;
    };
  }, [setterRef]);
  useGestureKeyLock(label !== null, () => {
    onCancel();
    setLabel(null);
  });
  const follow = useAnimatedStyle(() => ({ transform: [{ translateY: lineY.value }] }));
  const follow2 = useAnimatedStyle(() => ({ transform: [{ translateY: lineY2.value }] }));
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateY: lineY.value }, { scaleY: Math.max(0, lineY2.value - lineY.value) / FILL_H }] }));
  const move = label?.move;
  const two = !!label?.upper && !!label?.lower;
  const pill = (text: string, top: number) => (
    <View style={[styles.pill, { top, backgroundColor: theme.c.accentFill }]}>
      <Text numberOfLines={1} style={[styles.pillText, { fontFamily: FONT.monoSemibold, color: theme.c.accentContrast }]}>
        {text}
      </Text>
    </View>
  );
  let first: ReactNode;
  if (move) {
    first = [
      label?.upper ? <View key="u">{pill(`${label.upper.name} bis ${hhmmOf(label.upper.minute)}`, -2 - PILL_H)}</View> : null,
      <View key="m">{pill(`${move.name} ${hhmmOf(move.from)}–${hhmmOf(move.to)}`, 3)}</View>,
    ];
  } else if (two) {
    first = [
      <View key="u">{pill(`${label!.upper!.name} bis ${hhmmOf(label!.upper!.minute)}`, -2 - PILL_H)}</View>,
      <View key="l">{pill(`${label!.lower!.name} ab ${hhmmOf(label!.lower!.minute)}`, 3)}</View>,
    ];
  } else first = pill(label?.upper ? `bis ${hhmmOf(label.upper.minute)}` : label?.lower ? `ab ${hhmmOf(label.lower.minute)}` : '', -PILL_H / 2);
  return (
    <>
      <Animated.View style={[styles.fill, { width, backgroundColor: theme.c.accentWash, display: move ? 'flex' : 'none' }, fillStyle]} />
      <Animated.View {...GUIDE_MARK} style={[styles.line, { width, backgroundColor: theme.c.accent, display: label ? 'flex' : 'none' }, follow]}>
        {first}
      </Animated.View>
      <Animated.View {...GUIDE_END_MARK} style={[styles.line, { width, backgroundColor: theme.c.accent, display: move ? 'flex' : 'none' }, follow2]}>
        {move && label?.lower ? pill(`${label.lower.name} ab ${hhmmOf(label.lower.minute)}`, 3) : null}
      </Animated.View>
    </>
  );
}

/** The marks of an edge and of a divider (centred in the strip). */
const EDGE_MARK_W = 18;
const DIVIDER_MARK_W = 22;

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  bandCursor: { cursor: 'grab' } as object,
  // r14-ka1 (E12): the label drawn across, turned round its centre (WeekRow's compartment names)
  turned: { position: 'absolute', justifyContent: 'center', transform: [{ rotate: '-90deg' }], pointerEvents: 'none' },
  short: { fontSize: SHORT_SIZE, lineHeight: SHORT_LINE, textAlign: 'center' },
  start: { fontSize: TYPE.eyebrow, lineHeight: TIME_LINE, fontVariant: ['tabular-nums'], textAlign: 'center' },
  gap: { position: 'absolute', left: 0, right: 0, zIndex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  passiveGap: { pointerEvents: 'none' },
  // r14-fm1 (N309): „+ Bereich“ is a button like every other, no pill; its hit stays 44 high
  gapArmed: { position: 'absolute', left: 4, zIndex: 3, borderRadius: RADIUS.control, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  gapArmedText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  edge: { position: 'absolute', left: 0, right: 0, zIndex: 2 },
  edgeCursor: { cursor: 'ns-resize' } as object,
  edgeMark: { position: 'absolute', width: EDGE_MARK_W, height: 3, borderRadius: 1.5 },
  // the divider: one grip for two ranges, two thin bars (a splitter's grip)
  dividerMark: { position: 'absolute', width: DIVIDER_MARK_W, height: 6, borderTopWidth: 2, borderBottomWidth: 2, backgroundColor: 'transparent' },
  // Lage über translateY (lineY = Kantenlage in der Achse); −1 zentriert die 2-px-Linie auf der Kante
  line: { position: 'absolute', left: 0, top: -1, height: 2, zIndex: 5, pointerEvents: 'none' },
  // the move's quiet surface between the two lines: drawn FILL_H high, scaled from its top to the span
  fill: { position: 'absolute', left: 0, top: 0, height: FILL_H, zIndex: 4, opacity: 0.55, transformOrigin: 'top', pointerEvents: 'none' },
  pill: { position: 'absolute', left: 6, paddingHorizontal: 7, height: PILL_H, borderRadius: PILL_H / 2, justifyContent: 'center' },
  pillText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
});
