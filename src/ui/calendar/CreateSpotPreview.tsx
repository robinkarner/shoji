// The chosen place of the calendar (r14-ak, Auftrag runde14-1.0.2-teil-d Paket AK, E62 with E40 (1), (4) and E51; N283
// N214
//): the first press on the free area – mouse or touch – sets a ring at the place, and at
// the ring hangs the one bar of the calendar: „Aufgabe“ | „Termin“ (the one that fits the place first) and under them the column
// („■ Arbeit ˅“, its menu the columns, one level, E23). A press on a kind creates (createFlow confirmCreateSpot); a press beside, Esc,
// a scroll, another window size or another page, view or grid discards. The same bar in every width and at every place – never
// symbols alone, never without the column, its name never cut (core/layout/createSpot spotRing, spotBarSize, spotBarPlace).
// - The ring (CreateSpotPreview, once in each all-day cell and day body) stays in its day. It fills only what is free; over an
//   element it is an edge that lets every press through to it. Sammelrunde Los 1.0.2-D: its lower edge is left out where it would lie
//   on an element (R14-AK-B7); a free stretch under 12 px gets a frame around the whole cell instead of a line (R14-AK-G2).
// - The bar (CreateSpotLayer, beside DetailCardLayer) lies over the calendar, cut off by no day, lifted as a menu. It is no window:
//   no head, no X, no dimming, no focus of its own, two rows 4 px at the ring (E62 „Grenze zum Pop-up“).
// - Where it stands: the ring, the day's all-day cell and body are measured in the window (web: in a layout effect, before the
//   paint; natively after the layout); the elements come from the lists the days reckon anyway – each day leaves its own in
//   `spotDays`, a note without state, so nothing renders for it. What moves the ring later (spotMoved: a day rendered, the ring, the
//   layer or the head laid out) has it measured anew.
// Choosing and discarding render only the ring and the bar, never a day or the calendar (store selectors).
// Überholt durch E62: the bar inside the day column, its eighteen forms, the all-day ghost reaching out of its row (liftOnAllDaySpot).

import { ChevronDown } from 'lucide-react-native';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CREATE_KINDS, createRingSpeech, createRingText, createRingWords } from '@/core/domain/calendarCreate';
import type { KindChoice } from '@/core/domain/itemKind';
import { minutesOf } from '@/core/domain/isoWeek';
import { newItemAt } from '@/core/domain/moveRules';
import type { Column, IsoDate } from '@/core/domain/types';
import { ADD_EVENT_TEXT, ADD_ICON_PX, ADD_TASK_TEXT } from '@/core/layout/addReveal';
import {
  rangePlaceTop,
  SPOT_EDGE,
  SPOT_LINE,
  SPOT_PAD,
  SPOT_PICK_CHEVRON,
  SPOT_PICK_PAD,
  SPOT_PICK_SWATCH,
  SPOT_RING,
  SPOT_SIDE,
  SPOT_SMALL,
  type SpotBarSize,
  spotBarPlace,
  spotBarSize,
  spotLineHeight,
  type SpotRect,
  spotRingFirst,
  type SpotRing,
  type SpotRingInput,
  spotRingWordings,
  type SpotSide,
  spotWords,
} from '@/core/layout/createSpot';
import { type AnchorRect, elementWithButton, MENU_EDGE } from '@/core/layout/menuPlacement';
import type { SectionLayout } from '@/core/layout/timeRangeLayout';
import { swatchIcon } from '@/ui/app/menuParts';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuEntry } from '@/ui/common/ContextMenu';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useShownText } from '@/ui/common/useShownText';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { chooseSpotColumn, confirmCreateSpot, CREATE_RING_MARK, CREATE_SPOT_MARK, dismissCreateSpot, setSpotMenu, useCreateSpot } from './createFlow';

const WEB = Platform.OS === 'web';
const barMark = (side: SpotSide | undefined): object => (WEB ? { dataSet: { [CREATE_SPOT_MARK]: side ?? '' } } : { testID: 'createspot' });
/** Web: `data-createring`, and as `data-ringform` what it is – the frame of a whole cell, or a ring open at its foot (tests). */
const ringMark = (ring: SpotRing): object => (WEB ? { dataSet: { [CREATE_RING_MARK]: '', ringform: ring.cell ? 'cell' : ring.openFoot ? 'openfoot' : 'ring' } } : { testID: 'createspot-ring' });
/** Web: `data-createkind`, and `data-createfit` on the kind that fits the place (tests press it; R14-AL2-L1: the order is fixed). */
const kindMark = (kind: KindChoice, fit: boolean): object => (WEB ? { dataSet: fit ? { createkind: kind, createfit: '' } : { createkind: kind } } : { testID: `createspot-${kind}` });
const PICK_MARK: object = WEB ? { dataSet: { createcolumn: '1' }, 'aria-haspopup': 'menu' } : { testID: 'createspot-column' };
const WORD: Record<KindChoice, string> = { task: ADD_TASK_TEXT, event: ADD_EVENT_TEXT };

type HoverState = PressableStateCallbackType & { hovered?: boolean };
/** Holds a press on the view (natively it takes the touch, nothing below gets it). */
const keepPress = () => true;

// ── what the days leave for the bar: no state, read when the bar is placed ──

interface SpotDay {
  date: IsoDate;
  /** Its place among the shown days, −1 on a neighbour page. */
  dayIndex: number;
  inBody: boolean;
  /** The all-day cell or day body, and its elements (px in it). */
  host: RefObject<View | null>;
  items: readonly SpotRect[];
}
const spotDays = new Map<string, SpotDay>();
/** The ring that stands now. */
let ringView: View | null = null;
const setRingView = (view: View | null): void => {
  ringView = view;
};
/** The shown bar's re-measure. */
let onMoved: (() => void) | null = null;
let movedSoon = false;
const listenMoved = (listener: (() => void) | null): void => {
  onMoved = listener;
};

/** What the ring stands in was laid out anew: the bar measures again (once for all calls of a commit). */
export function spotMoved(): void {
  if (!onMoved || movedSoon) return;
  movedSoon = true;
  queueMicrotask(() => {
    movedSoon = false;
    onMoved?.();
  });
}

/** The ring's visible part, the room and the elements around it, window px; null without a ring. */
function measureSpot(layer: View | null, date: IsoDate, done: (s: { ring: SpotRect; room: SpotRect; own: SpotRect[]; near: SpotRect[] } | null) => void): void {
  const cell = spotDays.get(`allDay ${date}`);
  const body = spotDays.get(`body ${date}`);
  if (!layer || !ringView) return done(null);
  const rect = (r: AnchorRect): SpotRect => ({ left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height });
  const measure = (view: View | null | undefined, then: (r: SpotRect | null) => void) => (view ? anchorOf(view, (r) => then(rect(r))) : then(null));
  measure(layer, (area) => {
    measure(ringView, (ring) => {
      measure(cell?.host.current, (cellAt) => {
        measure(body?.host.current, (bodyAt) => {
          if (!area || !ring) return done(null);
          const own: SpotRect[] = [];
          const near: SpotRect[] = [];
          // what stands in a cell or body is seen in it: the body scrolls under the all-day row
          const seen = (inBody: boolean, r: SpotRect): SpotRect => {
            const lo = inBody ? (cellAt?.bottom ?? area.top) : (cellAt?.top ?? area.top);
            const hi = inBody ? area.bottom : (cellAt?.bottom ?? area.bottom);
            return { ...r, top: Math.max(r.top, lo), bottom: Math.min(r.bottom, hi) };
          };
          for (const day of spotDays.values()) {
            const at = day.inBody ? bodyAt : cellAt;
            const me = day.inBody ? body : cell;
            if (day.dayIndex < 0 || !at || !me) continue;
            // the shown days are equally wide: a neighbour's elements stand as many widths beside
            const dx = at.left + (day.dayIndex - me.dayIndex) * (at.right - at.left);
            for (const i of day.items) {
              const r = seen(day.inBody, { left: dx + i.left, right: dx + i.right, top: at.top + i.top, bottom: at.top + i.bottom });
              if (r.bottom > r.top) (day.date === date ? own : near).push(r);
            }
          }
          const room = { left: area.left, right: area.right, top: cellAt?.top ?? area.top, bottom: area.bottom };
          done({ ring: seen(useCreateSpot.getState().spot?.kind !== 'allDay', ring), room, own, near });
        });
      });
    });
  });
}

// ── the ring ──

export interface CreateSpotPreviewProps {
  date: IsoDate;
  dayIndex: number;
  /** 'allDay': the all-day cell; 'body': the hour grid (pxPerMin) or the time ranges (sections, their tops in the day body). */
  place: 'allDay' | 'body';
  /** The cell or body it stands in (measured for the bar). */
  host: RefObject<View | null>;
  /** The day column's width. */
  width: number;
  pxPerMin?: number;
  sections?: readonly SectionLayout[];
  /** The day body's top padding of the ranges (the sections stand `inset` below their layout top). */
  inset?: number;
  /** The day body's height, or the all-day row's. */
  height?: number;
  /** Its elements and „+ n weitere“, px in the cell or body (the hour grid's blocks, the ranges' lists, the cell's items). */
  items: readonly SpotRect[];
}

export function CreateSpotPreview(props: CreateSpotPreviewProps) {
  const { date, place, dayIndex, host, items } = props;
  const shown = useCreateSpot((s) => dayIndex >= 0 && !!s.spot && s.spot.date === date && (s.spot.kind === 'allDay') === (place === 'allDay'));
  useLayoutEffect(() => {
    const key = `${place} ${date}`;
    const day: SpotDay = { date, dayIndex, inBody: place === 'body', host, items };
    spotDays.set(key, day);
    spotMoved();
    return () => {
      if (spotDays.get(key) === day) spotDays.delete(key);
      spotMoved();
    };
  });
  return shown ? <SpotRingView {...props} /> : null;
}

function SpotRingView({ date, place, width, pxPerMin = 0, sections, inset = 0, height, items }: CreateSpotPreviewProps) {
  const theme = useTheme();
  const { spot, y, seen, place: placeText } = useCreateSpot();
  const settings = useAppStore((s) => s.settings);
  // r14-gl3 part A (G-E3, N369; an exception of E31): „Neuer Eintrag“ in ink2, regular, in the hour grid with the snapped
  // start small behind it; the place stays in the bar's name, the assistive name says „Neuer Eintrag, Abend, Dienstag“
  // (calendarCreate createRingText). Überholt: the place's name semibold in ink (r14-al2, E51)
  const ringText = useMemo(() => createRingText(spot ?? { kind: 'allDay', date }, placeText), [spot, date, placeText]);
  // what the ring may say, the first that stands in it (spotRingFirst): R14-GL3-G1 – in the hour grid „Neuer Eintrag · 13:45“ in one
  // line, else „Neuer Eintrag“ over „13:45“ without the dot, else the time alone (spotRingWordings, one rule at every width)
  const wordings = useMemo(() => spotRingWordings(ringText.text, ringText.time, createRingWords(ringText), 'regular'), [ringText]);
  const places = useMemo(() => wordings.map((w) => w.choice), [wordings]);
  // a word too long for a narrow day breaks at its syllables (soft hyphens, r13-si1); the assistive name keeps the plain text (SI-E3)
  const textRef = useRef<Text>(null);
  const shownPlace = useShownText(ringText.text, 'chip', textRef);
  if (!spot || spot.date !== date) return null;
  // the area the ring stays in and where it would stand: the all-day cell and the press's range (the press in the middle of the
  // place's line), the hour grid (the snapped start, as high as the default duration)
  let where: Pick<SpotRingInput, 'anchor' | 'at' | 'area' | 'seen' | 'slot'>;
  if (place === 'allDay') {
    const foot = height ?? Number.POSITIVE_INFINITY;
    const at = y ?? 0;
    where = { anchor: rangePlaceTop(at, 0, foot, spotLineHeight()), at, area: { top: 0, bottom: foot } };
  } else if (spot.kind === 'range') {
    const s = sections?.find((x) => x.id === spot.timeRangeId);
    if (!s) return null;
    const lo = s.top + inset;
    const at = y ?? lo;
    where = { anchor: rangePlaceTop(at, lo, s.height, spotLineHeight()), at, area: { top: lo, bottom: lo + s.height }, seen };
  } else {
    if (pxPerMin <= 0) return null;
    const n = newItemAt(spot, settings.snapMinutes, settings.defaultDurationMin);
    const start = n.start ? minutesOf(n.start) * pxPerMin : 0;
    const end = n.end ? minutesOf(n.end) * pxPerMin : start;
    where = { anchor: start, at: start, area: { top: 0, bottom: height ?? 0 }, slot: end - start };
  }
  const { ring, place: said } = spotRingFirst({ width, busy: items, ...where }, places);
  const wording = wordings[said]?.wording;
  const { edges } = ring;
  return (
    <>
      <View ref={setRingView} onLayout={spotMoved} style={[styles.ring, ring.openFoot ? styles.openFoot : null, { top: ring.top, height: ring.height, borderColor: edges.length > 0 ? theme.c.accentLine : theme.c.accent }]} {...ringMark(ring)}>
        {ring.fills.map((f) => (
          // a press on the free area in the ring keeps the place (R14-AK-G2: the frame of a whole cell shows no tone there)
          <View
            key={f.top}
            onStartShouldSetResponder={keepPress}
            style={[styles.fill, { top: f.top - ring.top - SPOT_RING, height: f.bottom - f.top, backgroundColor: ring.cell ? 'transparent' : theme.c.accentWash }]}
          />
        ))}
        {ring.placeLines > 0 ? (
          <Text
            ref={textRef}
            onLayout={shownPlace.onLayout}
            numberOfLines={ring.placeLines}
            accessibilityLabel={createRingSpeech(placeText, date)}
            style={[styles.place, ring.placeSmall ? styles.placeSmall : null, { top: ring.placeTop - SPOT_RING, color: theme.c.ink2, fontFamily: FONT.ui }]}
          >
            {wording === 'time' ? (
              ringText.time
            ) : (
              <>
                {shownPlace.shown}
                {wording === 'oneLine' ? <Text style={styles.placeTime}>{` · ${ringText.time}`}</Text> : null}
                {wording === 'twoLines' ? <Text style={styles.placeTime}>{`\n${ringText.time}`}</Text> : null}
              </>
            )}
          </Text>
        ) : null}
      </View>
      {/* R14-AK-G1 (N224): over an element the edge is quiet (the ring's own line), full it is
          where the place is free – windows onto the same edge in the accent. All round full it read as */}
      {edges.map((e) => (
        <View key={e.top} style={[styles.window, { top: e.top, height: e.bottom - e.top }]}>
          <View style={[styles.edge, { top: ring.top - e.top, height: ring.height, borderColor: theme.c.accent }]} />
        </View>
      ))}
    </>
  );
}

// ── the bar ──

/**
 * The layer of the bar over the calendar (beside DetailCardLayer): it takes no press outside the bar. `left`: the tray's width where
 * it stands beside the days – the bar never lies over its entries.
 */
export function CreateSpotLayer({ touch, left }: { touch: boolean; left: number }) {
  const shown = useCreateSpot((s) => !!s.spot);
  const layerRef = useRef<View>(null);
  return (
    <View ref={layerRef} onLayout={spotMoved} style={[styles.layer, { left }]}>
      {shown ? <SpotBar touch={touch} layerRef={layerRef} /> : null}
    </View>
  );
}

/** Where the bar stands in its layer, and the ring's width it was placed for. */
interface BarAt {
  left: number;
  top: number;
  side: SpotSide;
  ringWidth: number;
}

function SpotBar({ touch, layerRef }: { touch: boolean; layerRef: RefObject<View | null> }) {
  const theme = useTheme();
  const { spot, place: placeText, fit, columnId, columnIds, menu } = useCreateSpot();
  const column = useAppStore((s) => (columnId ? s.columns.find((c) => c.id === columnId) : undefined));
  const safe = useSafeAreaInsets();
  const name = column?.name ?? '';
  const words = useMemo(() => spotWords(name, 'medium'), [name]);
  const barRef = useRef<View>(null);
  const [at, setAt] = useState<BarAt | null>(null);
  // the side it has and the height it was laid out with (a name whose syllables need one line more than reckoned)
  const last = useRef<{ side?: SpotSide; laid?: { name: string; width: number; height: number } }>({});
  const date = spot?.date;
  // Esc discards the place (its own layer; the column's menu stands above it while open)
  useEscapeLayer(true, dismissCreateSpot, { passive: true });

  const place = useCallback(
    (keepSide: boolean) => {
      if (!date) return;
      const layer = layerRef.current;
      measureSpot(layer, date, (s) => {
        // never a bar without its ring (its page, its view or its range is gone)
        if (!s) return last.current.side ? dismissCreateSpot() : undefined;
        if (!layer) return;
        const ringWidth = s.ring.right - s.ring.left;
        const size = spotBarSize(ringWidth, touch, words);
        const laid = last.current.laid;
        const height = laid && laid.name === name && Math.abs(laid.width - size.width) < 1 ? laid.height : size.height;
        const win = Dimensions.get('window');
        anchorOf(layer, (area) => {
          const room = {
            left: Math.max(s.room.left, safe.left) + MENU_EDGE,
            right: Math.min(s.room.right, win.width - safe.right) - MENU_EDGE,
            top: s.room.top,
            bottom: Math.min(s.room.bottom, win.height - safe.bottom) - MENU_EDGE,
          };
          const p = spotBarPlace({ ring: s.ring, bar: { width: size.width, height }, room, own: s.own, near: s.near, keep: keepSide ? last.current.side : undefined });
          last.current.side = p.side;
          const next: BarAt = { left: p.left - area.x, top: p.top - area.y, side: p.side, ringWidth };
          setAt((prev) => (prev && prev.left === next.left && prev.top === next.top && prev.ringWidth === next.ringWidth ? prev : next));
        });
      });
    },
    [date, layerRef, touch, words, name, safe.left, safe.right, safe.bottom],
  );
  // at first and when another column is chosen (its side stays): before the paint on the web; natively the ring's layout follows
  useLayoutEffect(() => place(true), [place]);
  useLayoutEffect(() => {
    listenMoved(() => place(false));
    return () => listenMoved(null);
  }, [place]);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      if (!at) return;
      last.current.laid = { name, width, height };
      place(true);
    },
    [at, name, place],
  );
  // the window's size changed, the user scrolled the grid: the place goes (E62 „Verwerfen“; natively the scroll's begin: Calendar)
  useEffect(() => {
    const sub = Dimensions.addEventListener('change', dismissCreateSpot);
    return () => sub.remove();
  }, []);
  useEffect(() => (date ? dismissOnScroll(date) : undefined), [date]);

  const size: SpotBarSize = spotBarSize(at?.ringWidth ?? 0, touch, words);
  const rule = { backgroundColor: theme.c.controlBorder };
  return (
    <View
      ref={barRef}
      onLayout={onLayout}
      onStartShouldSetResponder={keepPress}
      role="group"
      aria-label={`Neu: ${placeText}`}
      style={[styles.bar, at ? { left: at.left, top: at.top } : styles.unplaced, { width: size.width, backgroundColor: theme.c.surface, borderColor: theme.c.controlBorder, boxShadow: theme.c.shadow2 }]}
      {...barMark(at?.side)}
    >
      <View style={styles.kinds}>
        <KindHalf kind={CREATE_KINDS[0]} fit={fit === CREATE_KINDS[0]} theme={theme} height={size.row} columnName={name} />
        <View style={[styles.vRule, rule]} />
        <KindHalf kind={CREATE_KINDS[1]} fit={fit === CREATE_KINDS[1]} theme={theme} height={size.row} columnName={name} />
      </View>
      <View style={[styles.hRule, rule]} />
      <ColumnPick theme={theme} name={name} size={size} color={column ? theme.cat(column.colorKey) : theme.c.muted} columnIds={columnIds} columnId={columnId} menu={menu} barRef={barRef} />
    </View>
  );
}

/** More than this the user's scroll of the grid discards the place. */
const SCROLL_PX = 4;
/** A scroll this long after the last wheel, finger or key is still the user's (a smooth scroll runs on). */
const INPUT_MS = 1000;

/**
 * Web: the user scrolls the grid (the wheel, the touchpad, a finger, a key – not the wheel alone where nothing scrolls, not a scroll
 * by the app, not the tray's list): the place goes.
 */
function dismissOnScroll(date: IsoDate): (() => void) | undefined {
  if (!WEB || typeof document === 'undefined') return undefined;
  let scroller = (spotDays.get(`body ${date}`)?.host.current ?? null) as unknown as HTMLElement | null;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (!scroller) return undefined;
  const el = scroller;
  let from = el.scrollTop;
  let input = Number.NEGATIVE_INFINITY;
  const onInput = () => {
    input = performance.now();
  };
  const onScroll = () => {
    if (performance.now() - input > INPUT_MS) from = el.scrollTop;
    else if (Math.abs(el.scrollTop - from) > SCROLL_PX) return dismissCreateSpot();
    spotMoved();
  };
  const opts = { capture: true, passive: true } as const;
  for (const type of ['wheel', 'touchmove', 'keydown']) document.addEventListener(type, onInput, opts);
  el.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    for (const type of ['wheel', 'touchmove', 'keydown']) document.removeEventListener(type, onInput, opts);
    el.removeEventListener('scroll', onScroll);
  };
}

/** „Aufgabe“ or „Termin“: a half of the bar's first row (the word 13 semibold), its tones on press and hover. */
function KindHalf({ kind, fit, theme, height, columnName }: { kind: KindChoice; fit: boolean; theme: Theme; height: number; columnName: string }) {
  const onPress = useCallback(() => confirmCreateSpot(kind), [kind]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={columnName ? `${WORD[kind]} in ${columnName} anlegen` : `${WORD[kind]} anlegen`}
      style={({ hovered, pressed }: HoverState) => [styles.half, { height, backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' }]}
      {...kindMark(kind, fit)}
    >
      <Text numberOfLines={1} style={[styles.halfText, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
        {WORD[kind]}
      </Text>
    </Pressable>
  );
}

interface ColumnPickProps {
  theme: Theme;
  name: string;
  size: SpotBarSize;
  color: string;
  columnIds: readonly string[];
  columnId?: string;
  menu: boolean;
  barRef: RefObject<View | null>;
}

/**
 * The column („■ Arbeit ˅“, R14-AL2-G2): quieter than the kinds – no frame and no fill of its own, its tone on press and hover; its
 * menu the calendar's shown columns, one level (E23), the chosen one checked, standing under, over or beside ring and bar together,
 * never on the ring (R14-AL2-G4; E24's element anchor). Its name is whole in as many lines as it needs: it breaks between its words,
 * after „/“ (R14-AL2-B8; since r14-kt the text shell's rule for every text) and at its syllables (useShownText). The row grows with the lines
 * that are drawn, not with those reckoned (R14-AK-B4: kerning let „Familie & Freunde“ fit one line in a row of two).
 */
function ColumnPick({ theme, name, size, color, columnIds, columnId, menu, barRef }: ColumnPickProps) {
  const ref = useRef<View>(null);
  const nameRef = useRef<Text>(null);
  const shownName = useShownText(name, 'chip', nameRef);
  // where ring and bar stood when it was pressed (the menu's anchor; only this pick renders for it)
  const [at, setAt] = useState<AnchorRect | null>(null);
  const columns = useAppStore((s) => (menu ? s.columns : undefined));
  const open = useCallback(() => {
    anchorOf(barRef.current, (bar) => {
      const show = (rect: AnchorRect) => {
        setAt(rect);
        setSpotMenu(true);
      };
      if (ringView) anchorOf(ringView, (ring) => show(elementWithButton(ring, bar)));
      else show(bar);
    });
  }, [barRef]);
  const close = useCallback(() => setSpotMenu(false), []);
  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!columns) return [];
    return columnIds
      .map((id) => columns.find((c) => c.id === id))
      .filter((c): c is Column => c !== undefined)
      .map((c) => ({ key: `col-${c.id}`, Icon: swatchIcon(theme.cat(c.colorKey)), label: c.name, checked: c.id === columnId, onPress: () => chooseSpotColumn(c.id) }));
  }, [columns, columnIds, columnId, theme]);
  return (
    <>
      <Pressable
        ref={ref}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Spalte: ${name}`}
        accessibilityState={{ expanded: menu }}
        aria-expanded={menu}
        style={({ hovered, pressed }: HoverState) => [styles.pick, { minHeight: size.row, paddingVertical: size.pickPad, backgroundColor: pressed ? theme.c.controlPressed : hovered || menu ? theme.c.controlHover : 'transparent' }]}
        {...PICK_MARK}
      >
        <View style={styles.swatchBox}>
          <View style={[styles.swatch, { backgroundColor: color }]} />
        </View>
        <Text ref={nameRef} onLayout={shownName.onLayout} style={[styles.pickText, { color: theme.c.ink2, fontFamily: FONT.uiMedium }]}>
          {shownName.shown}
        </Text>
        <ChevronDown size={SPOT_PICK_CHEVRON} color={theme.c.ink2} strokeWidth={2} style={styles.chevron} />
      </Pressable>
      <ContextMenu open={menu} anchor={menu && at ? { element: at } : undefined} onClose={close} label="Spalte" entries={entries} returnTo={ref} />
    </>
  );
}

const styles = StyleSheet.create({
  // over an element only the ring's edge lies, and a press goes through to it (box-none)
  // r14-fm1 (DURCHSICHT §3 Widerspruch 2): the place takes the form of the block that comes there (6, as DropMarks' snap)
  ring: { position: 'absolute', left: SPOT_SIDE, right: SPOT_SIDE, zIndex: 6, borderWidth: SPOT_RING, borderRadius: RADIUS.block, overflow: 'hidden', pointerEvents: 'box-none' },
  // R14-AK-B7: its lower edge would run through the element's text – only the sides go on there
  openFoot: { borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  window: { position: 'absolute', left: SPOT_SIDE, right: SPOT_SIDE, zIndex: 6, overflow: 'hidden', pointerEvents: 'none' },
  edge: { position: 'absolute', left: 0, right: 0, borderWidth: SPOT_RING, borderRadius: RADIUS.block },
  fill: { position: 'absolute', left: 0, right: 0 },
  place: { position: 'absolute', left: SPOT_PAD, right: SPOT_PAD, fontSize: TYPE.chip, lineHeight: SPOT_LINE, pointerEvents: 'none' },
  placeSmall: { fontSize: SPOT_SMALL.font, lineHeight: SPOT_SMALL.line },
  // r14-gl3 (G-E3): the clock time behind „Neuer Eintrag“, a size smaller
  placeTime: { fontSize: SPOT_SMALL.font },
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, zIndex: 19, pointerEvents: 'box-none' },
  // the bar „Aufgabe | Termin | Spalte“ lies free beside the place (since AK): a control
  bar: { position: 'absolute', borderWidth: SPOT_EDGE, borderRadius: RADIUS.control, overflow: 'hidden' },
  // measured, not yet placed: out of sight and out of reach
  unplaced: { left: -10_000, top: 0, opacity: 0 },
  kinds: { flexDirection: 'row' },
  vRule: { width: SPOT_EDGE, alignSelf: 'stretch' },
  hRule: { height: SPOT_EDGE },
  half: { flex: 1, flexBasis: 0, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  halfText: { fontSize: TYPE.chip, lineHeight: SPOT_LINE },
  pick: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPOT_PICK_PAD },
  // the swatch in a symbol's box (13 px) and 6 before the name, 4 before ˅ (core/layout/createSpot spotBarSize)
  swatchBox: { width: ADD_ICON_PX, marginRight: 6, alignItems: 'center' },
  swatch: { width: SPOT_PICK_SWATCH, height: SPOT_PICK_SWATCH, borderRadius: RADIUS.part },
  // minWidth 0: the name gives way to its row (its syllables break it) – a flex item keeps its longest word otherwise
  pickText: { fontSize: TYPE.chip, lineHeight: SPOT_LINE, flexShrink: 1, minWidth: 0, marginRight: 4 },
  // (a long name would press the symbol together)
  chevron: { flexShrink: 0 },
});
