// Drag-Controller des Kalenders (Plan §6.4, §5.6): Ablage-Chip oder Block heben; Ziel = Ablage, Ganztägig-Zeile,
// Zeitbereich-Abschnitt oder Uhrzeit (Raster). Der Hit-Test ist der Kern (calendarTarget mit Hysterese); sein Zustand sind
// die Snap-SharedValues. Der Geist rastet ohne Animation, die Box folgt dem Finger. Über einem Zeitbereich zeigt der Kalender nur
// den Umriss und den Landeplatz unter dem letzten Block (dock*, calendarDock, r12fs/fs3); die Landung federt genau darauf.
//
// Lift: Ziel = Quelle (DragContext: lifted). Die Ausgangsstelle ist das Ziel, das der Hit-Test an der Pointer-Down-Stelle
// liefert (`home`) – also die angezeigte Lage (Band-Abschnitt, gerundete Uhrzeit, Tag), nicht die Platzierungsstufe.
// Loslassen dort ist kein Drop: kein Patch, kein Undo-Eintrag, keine Haptik; die Hysterese hält das Ziel gegen Zittern.
//
// Frame-Schleife (nur während eines eigenen Drags): Esc greift sofort (cancelRequested); Rad-Scroll ohne Zeigerbewegung
// (Web) trifft neu. Erst ab der ersten Bewegung (dragging, Plan §5.6) laufen Rand-Verweilen – 350 ms blättern zum
// Nachbartag bzw. zur Nachbarwoche (calendarEdgeSide + edgeStep, Füllung über edgeProgress) – und Auto-Scroll im
// Tageskörper (autoScrollVelocity + autoScrollStep, scrollTo im Worklet). Beide sind beim Lift nicht scharf: der Rand
// zählt erst, nachdem der Zeiger die Randzone einmal verlassen hat (wie die Wochen-Kanten am Handy); der Auto-Scroll
// erst nach dem Verlassen seiner Zone oder sobald der Zeiger um die Haltetoleranz tiefer hineingeht – wer in der Zone
// hebt (Griff rechts im Mobile-Web, Block am Rand), blättert und scrollt also nicht von selbst.
// Abbruch: Esc, App-Pause (onPause), zweiter Finger (onTouchesDown → fail), Handler-Abbruch (onEnd mit success = false),
// Kalender verschwindet mitten im Drag (Aufräumen beim Unmount), Quelle (Block, Ablage-Chip) wird abgebaut (releaseSource;
// RNGH Web schickt dabei kein Cancel).
// Der Drop übernimmt das letzte Ziel aus onUpdate/onTouchesMove/onTouchesUp und trifft in onEnd NICHT neu aus
// e.absoluteX/Y: RNGH 2.32 verliert im Web die Bewegung, die das Kasterl verlässt, und meldet dann die Startposition
// (tests/perf/PROTOKOLL.md). onTouchesUp trägt dagegen die echte Loslass-Position.
//
// Besitz: `owner` = 1 vom Lift bis zum Aufräumen. Frame-Schleife, Esc, App-Pause, Auto-Scroll, Rand-Verweilen und die
// Randzonen-Anzeige gelten nur dem eigenen Drag; ein bloßes Drücken anderswo (pressing, etwa ein Board darunter im Stack)
// ist kein laufender Drag (isDragBusy). Der Druckpunkt (downX/downY) gehört dem Element in `downId`: drückt ein zweiter
// Finger während der Haltezeit ein anderes Element, hebt das erste nicht mehr (wie am Board). Worklets fangen nur einzelne
// SharedValues des Drag-Kontexts, nie das ganze Objekt: Reanimated nimmt jede SharedValue eines gefangenen Objekts als
// Mapper-Eingabe.
//
// Bedienarten wie im Board (useBoardDrag): mouse – Pan ohne Haltezeit; touch – nativ nach der Haltezeit, blockiert Scroll
// und Wischen; grip – Mobile-Web: am ganzen Block bzw. Chip nach der Haltezeit wie nativ (r14-ks, E22: kein Griff mehr; ein Stift
// ab 4 px), vorher scrollt bzw. blättert ein Wischen.
// Phasen wie DragContext: lifted (Lift) → dragging (erste Bewegung) → dropping | cancelling → idle.
//
// Anlegen per Zug (KAL-06, Plan §6.4, Google-Kalender-Verhalten): makeCreateGesture liegt auf der freien Fläche jeder
// Tagesspalte (Stundenraster und Zeitband-Abschnitte). Maus: senkrecht ab 8 px aktiv (r13-gk5, vorher 4), waagrecht ab 12 px
// gescheitert – waagrecht blättert der Zug mit der Maus (makeMouseSwipe); Touch:
// nach 250 ms Halten (wie der Lift), sonst bleibt die Fläche scrollbar. Die Spanne rechnet der Kern (dragCreateSpan); die
// Vorschau liest createTop/createHeight (nur bei Rasterwechsel geschrieben), ihr Text „09:00–10:30“ kommt über den kleinen
// Store `ui` (eine Text-Zeile rendert je Rasterschritt, nie je Frame). Kürzer als ein Raster bleibt der Zug ein Klick. Der
// Klick, den der Browser nach dem Zug noch schickt, wird geschluckt (consumeCreateClick).
// Esc (KAL-06, KAL-12): während Anlegen oder Kantenziehen meldet `ui` eine Esc-Ebene (Kalender: GestureEscape); cancelGesture
// setzt createCancel bzw. resizeCancel – onEnd legt dann nichts an bzw. speichert nichts. Keine Frame-Schleife dafür. Beim
// Kantenziehen setzt Esc zusätzlich den Live-Wert des Blocks zurück (resizeRevert); `resizing` wechselt nur am Anfang und Ende.
// Hover (KAL-16, Web mit Maus): Blöcke und Ablage-Chips melden Ein- und Austritt (hoverIn/hoverOut); `ui.hoverId` ist das
// Element unter der Maus, `hoverMuted` blendet den Zustand vom Lift bis zum Aufräumen aus (kein Hover-Rest während eines Drags).
// Nur das ein- bzw. austretende Element rendert (Selektor je Element), nie je Mausbewegung.
// r13-kd2 (CAL-25, KV-16): an edge drag scrolls at the body's edge like a block drag – its state lives here (one at a time), its
// frame loop runs only while it lasts; the edge follows pointer travel plus scroll and renders its block once per snap step.
// r13-w5 (W-E10): a routine day carries a lock in its source – only days of its own week are targets, never the tray, the all-day
// row only for a rule without a time. Outside the lock the hit-test has no target (the ghost label says why), a drop there springs
// back and reports `onLockedDrop`; the check runs in the worklet on each target change, nothing renders per frame.
// r13-kd6a/r13-kd6b (KV-12): sorting in a tray group, a time-range section and an all-day cell, and an item from elsewhere taking
// an index in a section, live in useSortDrag.ts (its head comment); the controller asks it per hit (traySort), at the lift
// (trayLift), the drop (sortDrop: `CalendarDropIntent.sort` / `at`, the calendar saves the sortKey) and the landing (sortLanding).
// r14-kl (N224 question 7, E3; the phone's bar as the model, useMobileDrag): while a block or a tray chip is lifted the „+“
// gives way to the „Löschen“ bar at the bottom (DeleteBar, measured at the lift). The bar is fixed on the screen and wins over every
// target, the day edges and the auto-scroll – hit at the finger against the rectangle measured at the lift (core fixedZoneHit);
// the body's bottom auto-scroll band sits right above it (viewEndAbove). Over the bar there is no target (no snap, no label) and
// the ghost shrinks towards the finger (ghostHover). Released there – the last hit, never anew from onEnd – the item goes through
// the calendar's onDeleteDrop (the store's deleteItem, „Rückgängig“ in the toast) while the ghost shrinks into the bar and fades
// (SPRINGS.vanish); a series element (DragSource.asks: a routine day, a week item of a series) springs home instead and the
// calendar asks its question (onDeleteAsk). Only single SharedValues in the new worklets; the bar's mappers run on lift, release
// and when it is entered or left, never per frame.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { type ComposedGesture, Gesture, type GestureType, MouseButton, type NativeGesture, type PanGesture, PointerType } from 'react-native-gesture-handler';
import Animated, { type AnimatedRef, type FrameInfo, measure, scrollTo, type SharedValue, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useFrameCallback, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { createStore, type StoreApi } from 'zustand';

import { hhmmOf } from '@/core/domain/isoWeek';
import type { Id, IsoDate } from '@/core/domain/types';
import { MIN_DURATION_MIN } from '@/core/domain/validate';
import { onTitleText, type TitleZone } from '@/core/layout/titlePress';
import type { TrayPackGeometry, TrayShift } from '@/core/layout/trayReflow';
import { AUTO_SCROLL, autoScrollStep, autoScrollVelocity, heldAtEdge, viewEndAbove } from '@/core/physics/autoScroll';
import {
  CAL_ALL_DAY,
  CAL_NONE,
  CAL_RANGE,
  CAL_TIME,
  CAL_TRAY,
  type CalendarHitGeometry,
  type CalendarTarget,
  calendarDock,
  calendarEdgeSide,
  calendarSnapHeight,
  calendarSnapTop,
  calendarTarget,
  DAY_LAST_MIN,
  dragCreateMoved,
  dragCreateSpan,
  drawerLetsGo,
  inDrawer,
  NO_CALENDAR_TARGET,
  sameCalendarTarget,
  sectionMinuteAtY,
  sectionYAtMinute,
  snapResizeEnd,
  snapResizeStart,
} from '@/core/physics/calendarHit';
import { EDGE, edgeArmStep, edgePassStep, type EdgeSide, edgeStep } from '@/core/physics/edgePaging';
import { deleteHoverLift, deleteHoverShiftX, fixedZoneHit } from '@/core/physics/hitTest';
import { farthestTravel, liftReleaseOpensMenu, liftReleaseTaps } from '@/core/physics/liftRelease';
import { sectionAtY } from '@/core/physics/listHitTest';
import { GESTURE, SPRINGS, type SpringParams } from '@/core/physics/springs';
import { clampVelocity, tiltDeg } from '@/core/physics/tilt';
import { POINT_CANCEL, POINT_DOWN, POINT_MOVE, POINT_UP, recordBegin, recordEnd, recordPoint, recordTarget } from '@/dev/gestureRecorder';
import { probeDeltasApplied, probeDragEnd, probeDragStart, probeTargetChange, probeWorkBegin, probeWorkEnd } from '@/dev/perfProbe';
import { classifyGesture } from '@/dev/perfStats';
import { tunedDeadzone, tunedHysteresis, useTunedHoldMs } from '@/dev/tuning';
import { haptics } from '@/platform/haptics';
import { onPause } from '@/platform/lifecycle';
import { releaseInlineTitle } from '@/ui/board/InlineTitle';
import { whenNotPressed } from '@/ui/common/pressedPointers';
import { blockingLayerOpen } from '@/ui/common/useKeyboardShortcuts';
import { isDragActive, isDragBusy, PHASE_CANCELLING, PHASE_DRAGGING, PHASE_DROPPING, PHASE_IDLE, PHASE_LIFTED, useDragJs, useDragShared } from '@/ui/drag/DragContext';
import { useGhostStore } from '@/ui/drag/ghostStore';
import { liftAfterHold } from '@/ui/drag/holdGesture';
import { useLiftNet } from '@/ui/drag/liftNet';
import { detectDragMode, type DragMode } from '@/ui/drag/useBoardDrag';
import { requestHoldMenu, useTitleEdit } from '@/ui/state/itemUi';

import { setOpenSection } from './openSections';
import { useLostMove } from './lostMove';
import { type SectionInsert, TRAY_SCROLL_BODY, TRAY_SCROLL_NONE, TRAY_SCROLL_ROW, TRAY_SCROLL_SIDE, TRAY_SCROLL_STRIP, type TraySortMove, useSortDrag } from './useSortDrag';

/** Rand-Verweilen (Plan §6.4 „Bildschirmrand nach 350 ms“): Zone innen am Tagesraster (Maus 24 px, Touch 32 px) … */
export const EDGE_INSIDE_MOUSE = 24;
export const EDGE_INSIDE_TOUCH = 32;
/** … bis 60 px davor bzw. dahinter (Zeitachse links, Fensterrand bzw. Inspector rechts). */
const EDGE_OUTSIDE = 60;
/** Wischen zum Blättern wie der Pager am Handy (Plan §6.3): horizontal ab 10 px aktiv, vertikal ab 10 px gescheitert. */
const SWIPE_ACTIVE_PX = 10;
const SWIPE_FAIL_PX = 10;
/**
 * Anlegen per Zug (KAL-06): Maus senkrecht ab 8 px aktiv (r13-gk5, SPEZ-N195 §9.2: `GESTURE.createMouseDistance`, vorher 4 –
 * das Blättern mit der Maus braucht im Tageskörper 12 px waagrecht; activeOffsetY wirkt wie minDistance, aber nur senkrecht),
 * waagrecht ab 12 px gescheitert; Touch erst nach dem Halten (Plan §5.6 wie der Lift).
 */
const CREATE_FAIL_X_PX = 12;
/** r13-gk5: a mouse swipe released after resting this long has no velocity (only its way counts). */
const SWIPE_REST_MS = 80;

/** Web: the whole window shows `grabbing` while the page is dragged with the mouse (SPEZ-N195 §9.3). */
const SWIPE_CURSOR_ATTR = 'data-calswipe';
let swipeCursorRule = false;
function setSwipeCursor(on: boolean): void {
  if (typeof document === 'undefined') return;
  if (!swipeCursorRule) {
    swipeCursorRule = true;
    const style = document.createElement('style');
    style.textContent = `html[${SWIPE_CURSOR_ATTR}], html[${SWIPE_CURSOR_ATTR}] * { cursor: grabbing !important; }`;
    document.head.appendChild(style);
  }
  if (on) document.documentElement.setAttribute(SWIPE_CURSOR_ATTR, '');
  else document.documentElement.removeAttribute(SWIPE_CURSOR_ATTR);
}

/**
 * r13-gk5 (SPEZ-N195 §9.1): may a mouse press at (x, y) page by dragging? Only over the day columns (never the time axis or the
 * scrollbar beside them) and never on a block, its edges, a button or a field, nor while a field writes. Web only (the DOM). r14-kr3:
 * the day's head is a button that opens its day (TodayMark) – a drag on it still pages (useTapPress swallows its click).
 */
function mouseSwipeAllowed(x: number, y: number, g: CalendarGeometry): boolean {
  if (x < g.gridLeft || x >= g.gridLeft + g.columnWidth * g.dayCount) return false;
  if (typeof document === 'undefined') return true;
  const active = document.activeElement as HTMLElement | null;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return false;
  const el = document.elementFromPoint(x, y);
  return !el?.closest('[data-itemid], [role="button"]:not([data-dayopen]), input, textarea, [contenteditable="true"], [data-createspot], [data-createring], [aria-label="Ende ändern"], [aria-label="Beginn ändern"]');
}
export const CREATE_HOLD_MS = 250;
/** Klick nach einem Zug: so lange nach dem Loslassen gilt ein Klick auf die Fläche noch als Teil des Zugs. */
const CREATE_CLICK_GUARD_MS = 600;

/**
 * Drop-Ziel. `day` ist der Spaltenindex der Ansicht; das Datum löst der Kalender auf JS gegen seine aktuellen Tage auf –
 * so trifft auch ein Loslassen unmittelbar nach dem Rand-Blättern die neue Woche, bevor die Geometrie nachgezogen ist.
 */
export type CalendarDropIntent =
  // r13-kd6a: `sort` = a tray chip dropped in its own group at another slot (pack id, its slot at the lift, the shown slot)
  | { kind: 'tray'; itemId: Id; sort?: TraySortMove }
  // r13-kd6b: `sort` = sorted within its own all-day cell or section; `at` = inserted at that index of the section's sortable group
  | { kind: 'day'; itemId: Id; day: number; sort?: TraySortMove }
  | { kind: 'range'; itemId: Id; day: number; timeRangeId: Id; sort?: TraySortMove; at?: number }
  | { kind: 'time'; itemId: Id; day: number; startMin: number };

export { TRAY_SCROLL_ALLDAY, TRAY_SCROLL_BODY, TRAY_SCROLL_NONE, TRAY_SCROLL_ROW, TRAY_SCROLL_SIDE, TRAY_SCROLL_STRIP, type TraySortMove } from './useSortDrag';

export type ResizeEdge = 'start' | 'end';

/**
 * Anlegen per Zug (KAL-06): `span` = aufgezogene Spanne (Stundenraster oder innerhalb eines Zeitbands); kürzer als ein Raster
 * bleibt der Zug ein Klick – `time` (Minute am Druckpunkt) bzw. `range` (nur der Zeitbereich). `day` wie beim Drop.
 */
export type CalendarCreateIntent =
  | { kind: 'span'; day: number; startMin: number; endMin: number }
  | { kind: 'time'; day: number; minute: number }
  | { kind: 'range'; day: number; timeRangeId: Id };

/** Kleiner Zustand der Kalender-Gesten für React (je Rasterschritt bzw. je Anfang/Ende, nie je Frame). */
export interface CalendarGestureUi {
  /** Anlegen per Zug läuft (Esc-Ebene). */
  creating: boolean;
  /** Extended-Griff wird gezogen (Esc-Ebene). */
  resizing: boolean;
  /** r13-gk5: the page is dragged with the mouse (Esc layer; only its start and end change it). */
  swiping: boolean;
  /** Beschriftung der Anlege-Vorschau („09:00–10:30“) und ihr Spaltenindex (−1 ohne). */
  createLabel: { day: number; text: string };
  /** Element (Block, Ablage-Chip) unter der Maus, '' ohne (KAL-16). */
  hoverId: Id;
  /** Ein eigener Drag läuft (Lift bis Aufräumen): kein Hover-Zustand. */
  hoverMuted: boolean;
}

/** Zeigt dieses Element gerade den Hover-Zustand? (Selektor für useStore(drag.ui, …): nur Ein- und Austritt rendern.) */
export function selectHovered(s: CalendarGestureUi, itemId: Id): boolean {
  return s.hoverId === itemId && !s.hoverMuted && !s.creating;
}

const NO_CREATE_LABEL = { day: -1, text: '' };

/** Hit-Geometrie des Kerns (Fensterkoordinaten, Abschnitte in Inhaltskoordinaten) plus Tage, Abschnitts-Ids und Inhaltshöhe. */
export interface CalendarGeometry extends CalendarHitGeometry {
  sectionTops: number[];
  sectionHeights: number[];
  /** r14-kw (KE12): where an item of the all-day row begins in its day's column (DayColumn allDayItemLeft; default 2). */
  allDayLeft?: number;
  /** Von–Bis der Zeitbänder in Minuten (Anlegen per Zug: Minute an der Zeigerhöhe im Band). */
  sectionFromMin: number[];
  sectionToMin: number[];
  days: IsoDate[];
  sectionIds: Id[];
  /** Inhaltshöhe des Tageskörpers (Klemme für den Auto-Scroll). */
  contentHeight: number;
  /** r13-kd6a: rest geometry of the tray's packs by pack id (sidebar column groups, the row, the phone's strip). */
  trayPacks: Readonly<Record<string, TrayPackGeometry>>;
  /** r13-kd6b: rest geometry of the visible page's time-range sections by pack id (sectionPackId, sectionReflow.ts; an open one whole). */
  sectionPacks: Readonly<Record<string, TrayPackGeometry>>;
  /** r13-kd6b: per day · sections + section the section an item from elsewhere takes an index in (null = its landing place stays). */
  insertPacks: readonly (SectionInsert | null)[];
  /** R13-KD6B-B4: per day · sections + section where a full section's „+ n weitere“ zone starts from its top (−1 none; sectionPacks.ts). */
  moreTops?: readonly number[];
  /**
   * r14-kl: the room the body's scroll content gains while the delete bar stands (Calendar BarRoom: where no floating pair keeps
   * its room, the mouse from 768 px) – the auto-scroll may reach it then, so the last hour can be scrolled clear above the bar.
   */
  barRoom?: number;
}

/**
 * R13-KD6B-B4 (Auftrag runde13-los-m Paket KD6b requirement 5): resting this long over a full section's „+ n weitere“ during a drag
 * opens it over the bands (the card a click opens, its own hit area: calendarHit openSectionAt). Grund: the order's 350 ms – long
 * enough that crossing the line on the way to another band does not open it, short as the board's peek.
 */
export const MORE_DWELL_MS = 350;

/** Was der Kalender veröffentlicht; die Dauer des gezogenen Elements setzt der Lift. */
export type CalendarGeometryPatch = Partial<Omit<CalendarGeometry, 'durationMin'>>;

/**
 * Herkunft des gezogenen Elements: Gebiet der Quelle (CAL_TRAY · CAL_ALL_DAY · CAL_RANGE · CAL_TIME aus der Stufe 0–3).
 * Bestimmt nur, ob die Quelle mit dem Tageskörper scrollt und ob „zurück in die Ablage“ ein Leerdrop ist; die
 * Ausgangsstelle selbst (gleiche Stelle = kein Drop) misst der Lift am Hit-Test (siehe Kopfkommentar).
 */
export interface DragSource {
  kind: number;
  /**
   * r13-w5 (W-E10): a routine day moves within its week only – the first and last date of the week (ISO strings compare by
   * day), and whether the all-day row is a target (a rule without a time). Never the tray.
   */
  lock?: { from: IsoDate; to: IsoDate; allDay: boolean };
  /**
   * r13-kd6a: a tray chip's place for sorting – its pack (`trayPacks` key), its slot there and its column group [lo, hi) in the
   * pack, `scroll` the container it scrolls in (TRAY_SCROLL_*). Missing = the chip does not sort (it only goes into the calendar).
   * r13-kd6b: a section block's place the same way, `scroll` TRAY_SCROLL_BODY and its pack in `sectionPacks`.
   */
  tray?: { pack: string; slot: number; lo: number; hi: number; scroll: number };
  /**
   * r14-kl (requirement 4): a series element (a routine day, a week item of a series) – released over the delete bar it springs
   * home and the calendar asks its question (onDeleteAsk) instead of deleting at once.
   */
  asks?: boolean;
}

/** Ziel für das Label am Ghost: CAL_* (0 keins · 1 Ablage · 2 Ganztägig · 3 Zeitbereich · 4 Uhrzeit startMin–endMin). */
export type SnapTargetHandler = (kind: number, day: number, section: number, startMin: number, endMin: number) => void;

export interface CalendarDragOptions {
  onDrop: (intent: CalendarDropIntent) => void;
  /** Extended-Griff: neuer Beginn bzw. neues Ende; true = gespeichert. */
  onResize: (itemId: Id, edge: ResizeEdge, min: number) => Promise<boolean>;
  onSnapTarget: SnapTargetHandler;
  /** Rand-Verweilen: Nachbartag/-woche während des Drags von `itemId` (die Quelle muss montiert bleiben). */
  onEdgeFlip: (dir: -1 | 1, itemId: Id) => void;
  /** Wischen am Kopf bzw. Raster-Hintergrund (nur ohne Drag). */
  onSwipe: (dir: -1 | 1) => void;
  /** Drag vollständig beendet (Ghost weg): gepinnte Quellen dürfen abgebaut werden. */
  onRelease?: () => void;
  /** Gehoben und ohne Bewegung losgelassen: das war ein (langer) Tipp – er wählt aus (Design-Runde 10). */
  onTap?: (itemId: Id) => void;
  /** Die Spur ruht auf Seite `index` (nach der Feder bzw. dem Sprung): der Kalender darf die verlassene Seite abbauen. */
  onPageSettled?: (index: number) => void;
  /** Anlegen per Zug auf freier Fläche losgelassen (nicht abgebrochen). */
  onCreateDrag?: (intent: CalendarCreateIntent) => void;
  /** r13-u2 (U-E7): a block or chip is lifted ('lift'), or an edge drag begins ('edge') – the detail card closes. r13-w5: the lifted id. */
  onGestureStart?: (kind: 'lift' | 'edge', itemId?: Id) => void;
  /**
   * r13-w5 (W-E10): a routine day was let go outside its lock – it springs back. `reason` 1: another week or the tray; 2: the
   * all-day row of its own week for a rule with a time (R13-W5-B1: its own reason, label and toast).
   */
  onLockedDrop?: (itemId: Id, reason: 1 | 2) => void;
  /** r13-u2 (U-E7): the finger starts scrolling the day body (native; the web listens to the element's scroll). */
  onScrollBegin?: () => void;
  /** R14-AK-B1: a swipe (finger or mouse) begins to move the pages – before its first step, also when it springs back. */
  onSwipeBegin?: () => void;
  /**
   * r13-kd6a (R13-KD6A-B3): the tray's scroll containers (the sidebar, the row at the top when unfolded, the phone's strip), owned
   * by the calendar – their offsets count into a sorting chip's place, the controller scrolls them at their edges.
   */
  trayScrollRefs?: { side: AnimatedRef<Animated.ScrollView>; row: AnimatedRef<Animated.ScrollView>; strip: AnimatedRef<Animated.ScrollView> };
  /** r14-kl: the „Löschen“ bar (DeleteBar), measured at the lift; without it the calendar has no delete target. */
  deleteBarRef?: AnimatedRef<Animated.View>;
  /**
   * r14-kl: released over the bar – delete (the store's deleteItem). Resolves to false when the item is still there (the deletion
   * failed): the ghost's vanish ends and the source shows again.
   */
  onDeleteDrop?: (itemId: Id) => Promise<boolean | void> | boolean | void;
  /** r14-kl (requirement 4): a series element (DragSource.asks) released over the bar – the calendar asks its question. */
  onDeleteAsk?: (itemId: Id) => void;
  /**
   * r14-ka2 (E15, Frage 3): a lifted item left the open drawer, which glided away (drawerShown 0) – the calendar closes the drawer
   * in its state and keeps its content mounted until onRelease (the lifted chip's gesture lives there).
   */
  onDrawerAway?: () => void;
  /**
   * r14-mt (E26, KA2 requirement 4): an item lifted while the drawer was open, after which the drawer glided away, was held and let
   * go without a move – the calendar opens the drawer again (the item goes home into it, its menu opens at it).
   */
  onDrawerBack?: () => void;
}

/** r14-kl: steps of an item vanishing into the delete bar, as bits – as on the phone (useMobileDrag) and the board. */
const VANISH_RUNNING = 1;
const VANISH_SETTLED = 2;
const VANISH_DELETED = 4;
/** The deletion did not take the item out of the store: the drag ends, the source shows again. */
const VANISH_FAILED = 8;
/** Least distance of the ghost hovering over the delete bar from the window's edges (P05-B7, as on the phone). */
const GHOST_SCREEN_GAP = 8;

export interface CalendarDragController {
  scrollRef: AnimatedRef<Animated.ScrollView>;
  scrollHandler: ReturnType<typeof useAnimatedScrollHandler>;
  /** Scroll des Tageskörpers (Inhaltskoordinaten) – eigener Wert, nicht d.scrollY des Boards. */
  scrollY: SharedValue<number>;
  /** Gesture.Native() am Kalender-Scroll (nativ; im Web scrollt das DOM). */
  scrollNative: NativeGesture;
  /** Gesture.Native() an der horizontalen Ablage am Handy (gehoben blockiert der Pan auch sie). */
  trayNative: NativeGesture;
  /** Wischen am Kopf und am Raster-Hintergrund (null mit Maus). */
  swipeHead: PanGesture | null;
  swipeBody: PanGesture | null;
  /** Versatz der Spur beim Wischen mit dem Finger, in px (nur transform). */
  swipeX: SharedValue<number>;
  /** Stand der Spur in Seiteneinheiten: −Index der sichtbaren Seite (die Feder läuft auf −Zielindex); Seite = Spurbreite. */
  pageX: SharedValue<number>;
  /** Breite der Tagesspalten (Schwelle 35 % für das Blättern). */
  swipeWidth: SharedValue<number>;
  /** Geometrie im UI-Thread zusammenführen; während eines Drags wird das Ziel neu bestimmt (Label inklusive). */
  publish: (patch: CalendarGeometryPatch) => void;
  /** Zur Seite `index` blättern: mit Feder (Pfeile, Heute) oder sofort (Sprung, Rand-Blättern, Moduswechsel). */
  goPage: (index: number, animated: boolean) => void;
  /** 1 = der laufende Drag gehört dem Kalender (Randzonen-Anzeige nur für den eigenen Drag). */
  owner: SharedValue<number>;
  snapDay: SharedValue<number>;
  snapTop: SharedValue<number>;
  snapHeight: SharedValue<number>;
  snapKind: SharedValue<number>; // CAL_*
  /**
   * Landing place in a time range (r12fs/fs3, calendarDock): top in content coordinates, left relative to the day column, size;
   * dockShown 1 = shown (a time-range target with a place, not the starting point). Written only on a target change.
   */
  dockTop: SharedValue<number>;
  dockLeft: SharedValue<number>;
  dockWidth: SharedValue<number>;
  dockHeight: SharedValue<number>;
  dockShown: SharedValue<number>;
  /**
   * The section (index) whose one block narrows to the left cell for the landing place beside it (rangeDockRect split, on the
   * day snapDay), −1 = none. Written with the place; stays after a drop until the next target (the commit then lays the two out).
   */
  dockSplit: SharedValue<number>;
  /**
   * r13-kd2: 1 = the shown place lies over blocks (a full section; a clock time among the timed ones above) – drawn above them as
   * an outline that hides nothing, 0 = on free room below them. Written with the place.
   */
  dockOver: SharedValue<number>;
  /**
   * r13-kd6a: offsets of the chips of the pack that sorts (TRAY_REST = none), written only when the slot of the lifted chip
   * changes; each tray chip reads its own slot from it in a reaction and springs there.
   */
  trayShift: SharedValue<TrayShift>;
  /**
   * r13-kd6a: the scroll handlers of the tray's containers (CalendarDragOptions.trayScrollRefs) – their offsets count into the
   * pack's origin while a chip sorts (R13-KD6A-B3).
   */
  traySideHandler: ReturnType<typeof useAnimatedScrollHandler>;
  trayRowHandler: ReturnType<typeof useAnimatedScrollHandler>;
  trayStripHandler: ReturnType<typeof useAnimatedScrollHandler>;
  /**
   * r13-kd6a: a sorting drop's data has rendered (the calendar's layout effect, once the dropped chip stands at its new slot): the
   * offsets go to rest without a jump – each chip's new rest place already carries them (TrayShift.rebase). Web: synchronously,
   * so the new layout and the rebased offsets paint in one frame.
   */
  trayCommitted: () => void;
  /** r13-kd6a: a sorting drop was not saved (or never rendered): the chips spring back to their old places. */
  trayAbandon: () => void;
  /**
   * r13-kd6a, keyboard (requirement 3): show the chip of slot `src` in slot `dst` of `pack` (the neighbours spring, the mark shows;
   * `dst === src` = rest). false = the pack is not usable (no sorting by keys then). `pending` = the shown move is being saved now
   * (the offsets stay until trayCommitted or trayAbandon).
   */
  showTraySort: (pack: string, src: number, dst: number, pending?: boolean) => boolean;
  /** `textZone` (r13-u4, U-E8): the drawn lines of the block's title while it writes – a press on them belongs to the text. */
  /** The block's drag gesture: natively the shared hold gesture over the pan (r14-gf2, holdGesture.ts), in the web the pan. */
  /**
   * `overhang` (R14-TZ-B2, web): the gesture of the block's open title sheet, which may reach out of the block – it takes only the
   * presses outside the block's own box (there Gesture Handler's web never asks the block), every other press stays the block's.
   */
  makeDragGesture: (itemId: Id, ref: AnimatedRef<Animated.View>, durationMin: number, source: DragSource, textZone?: SharedValue<TitleZone | null>, overhang?: boolean) => PanGesture | ComposedGesture;
  makeResizeGesture: (
    itemId: Id,
    edge: ResizeEdge,
    startMin: number,
    endMin: number,
    onLive: (edge: ResizeEdge, min: number | null) => void,
    onCommit: (edge: ResizeEdge, min: number) => void,
    /** Druck auf dem Griff beginnt (true) bzw. endet (false) – der Block hält seine Griffe so lange montiert. */
    onHeld?: (held: boolean) => void,
  ) => PanGesture;
  commitResize: (itemId: Id, edge: ResizeEdge, min: number) => Promise<boolean>;
  /**
   * Detektor einer Anlege- bzw. Griff-Geste wird abgebaut oder bekommt eine neue Geste (Spalte, Block): räumt deren laufenden
   * Zug auf – RNGH Web schickt dann kein onFinalize. Ohne laufenden Zug ohne Wirkung.
   */
  releaseGesture: (gesture: object | null | undefined) => void;
  /** Anlegen per Zug auf der freien Fläche der Tagesspalte `day` (Index der Ansicht, KAL-06). */
  makeCreateGesture: (day: number) => PanGesture | ComposedGesture;
  /** 1 = Anlegen per Zug läuft; createShown 1 = Vorschau sichtbar (mindestens ein Raster gezogen). */
  createActive: SharedValue<number>;
  createShown: SharedValue<number>;
  createDay: SharedValue<number>;
  /** Vorschau in Inhaltskoordinaten der Tagesspalte (nur bei Rasterwechsel geschrieben). */
  createTop: SharedValue<number>;
  createHeight: SharedValue<number>;
  /** true = dieser Klick auf die freie Fläche gehört zu einem eben beendeten Zug (nicht noch einmal anlegen). */
  consumeCreateClick: () => boolean;
  /** Esc: laufendes Anlegen bzw. Kantenziehen abbrechen (nichts anlegen, nichts speichern). */
  cancelGesture: () => void;
  /** Zustand für React: Esc-Ebene, Beschriftung der Vorschau, Hover. */
  ui: StoreApi<CalendarGestureUi>;
  /** Maus über bzw. weg von einem Block oder Ablage-Chip (nur Web, KAL-16). */
  hoverIn: (itemId: Id) => void;
  hoverOut: (itemId: Id) => void;
  /** Block oder Ablage-Chip wird abgebaut (Unmount, per scheduleOnUI): bricht dessen laufenden Drag ab. */
  releaseSource: (itemId: Id) => void;
  /**
   * r14-ka2 (E15): 1 = the tray stands open as the drawer over the grid (the calendar writes it with its state and publishes the
   * drawer's rectangle; the drawer's transform follows it); a lifted item outside the drawer sets it to 0 on the UI thread.
   */
  drawerShown: SharedValue<number>;
  /** true für nativ und Mobile-Web (Zonen, Haptik, Griffe nach Tap). */
  isTouch: boolean;
  /** mouse (Desktop-Web) · touch (nativ, Halten) · grip (Mobile-Web: Halten am ganzen Element; der Name aus der Zeit des Griffs). */
  mode: DragMode;
}

const DEFAULT_GEOMETRY: CalendarGeometry = {
  dayCount: 0,
  columnWidth: 1,
  gridLeft: 0,
  gridTop: 0,
  gridHeight: 0,
  allDayTop: 0,
  allDayHeight: 0,
  trayTop: 0,
  trayHeight: 0,
  timeRangesEnabled: true,
  sectionTops: [],
  sectionHeights: [],
  sectionFromMin: [],
  sectionToMin: [],
  sectionCount: 0,
  pxPerMin: 1,
  snapMinutes: 15,
  durationMin: 60,
  days: [],
  sectionIds: [],
  contentHeight: 0,
  trayPacks: {},
  sectionPacks: {},
  insertPacks: [],
};

/** Feder mit ausdrücklicher Startgeschwindigkeit (CLAUDE.md Regel 3: withSpring immer mit velocity). */
function spring(cfg: SpringParams, velocity = 0): SpringParams & { velocity: number } {
  'worklet';
  return { ...cfg, velocity };
}

/** Loslassen näher als so viele px am Pointer-Down gilt als Tipp, nicht als Drag – nach dem Heben nur mit der Maus (r14-gf3, E1). */
const TAP_SLOP_PX = 10;

export function useCalendarDrag(opts: CalendarDragOptions): CalendarDragController {
  // Nur die einzelnen SharedValues, die der Kalender liest oder schreibt (Kopfkommentar „Besitz“)
  const {
    phase,
    activeId,
    downX,
    downY,
    downId,
    pointerX,
    pointerY,
    travel,
    grabX,
    grabY,
    ghostX,
    ghostY,
    ghostW,
    ghostH,
    ghostHomeX,
    ghostHomeY,
    scale,
    tilt,
    shadow,
    edgeSide,
    edgeEnteredAt,
    edgeProgress,
    autoScrollEnteredAt,
    cancelRequested,
    // r14-kl: the delete bar (as on the phone) – single SharedValues, never the whole context
    deleteCell,
    deleteHover,
    ghostOpacity,
    ghostHover,
    ghostHoverDy,
    ghostHoverDx,
    // r14-mt (E26): the lift point and the way from it – a hold let go without a move opens the element's menu
    liftX,
    liftY,
    liftTravel,
  } = useDragShared();
  const js = useDragJs();
  const deleteBarRef = opts.deleteBarRef;
  /** r14-kl: the bar's window rectangle, measured at the lift (w 0 = none: no delete target). */
  const barX = useSharedValue(0);
  const barY = useSharedValue(0);
  const barW = useSharedValue(0);
  const barH = useSharedValue(0);
  /** r14-kl: vanish into the bar (VANISH_* bits; 0 = none); 1 = the lifted item asks before it is deleted (DragSource.asks). */
  const vanish = useSharedValue(0);
  const deleteAsks = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollNative = useMemo(() => Gesture.Native(), []);
  const trayNative = useMemo(() => Gesture.Native(), []);
  const scrollY = useSharedValue(0);
  const geometry = useSharedValue<CalendarGeometry>(DEFAULT_GEOMETRY);
  const snapDay = useSharedValue(-1);
  const snapTop = useSharedValue(0);
  const snapHeight = useSharedValue(0);
  const snapKind = useSharedValue<number>(CAL_NONE);
  const snapStartMin = useSharedValue(-1);
  const snapSection = useSharedValue(-1);
  // landing place in a time range (r12fs/fs3): written in applyTarget only
  const dockTop = useSharedValue(0);
  const dockLeft = useSharedValue(0);
  const dockWidth = useSharedValue(0);
  const dockHeight = useSharedValue(0);
  const dockShown = useSharedValue(0);
  const dockSplit = useSharedValue(-1);
  const dockOver = useSharedValue(0);
  /** 1 = der laufende Drag gehört dem Kalender (Frame-Schleife, Esc, App-Pause, Aufräumen). */
  const owner = useSharedValue(0);
  const flips = useSharedValue(0);
  const edgeLockUntil = useSharedValue(0);
  const scrollAtLift = useSharedValue(0);
  const sourceInGrid = useSharedValue(0);
  /** Ausgangsstelle (Ziel an der Pointer-Down-Stelle beim Lift): Loslassen dort ist kein Drop. */
  const home = useSharedValue<CalendarTarget>(NO_CALENDAR_TARGET);
  /**
   * r13-w5 (W-E10): the lock of the lifted routine day ('' = none), 1 = the all-day row is a target; lockedOut: 0 inside, 1 outside
   * its week (or over the tray), 2 over the all-day row of its week while its rule has a time (R13-W5-B1).
   */
  const lockFrom = useSharedValue('');
  const lockTo = useSharedValue('');
  const lockAllDay = useSharedValue(1);
  const lockedOut = useSharedValue(0);
  /** Scroll-Stand des letzten Treffers: weicht scrollY ab (Rad im Web), trifft die Frame-Schleife neu. */
  const hitScroll = useSharedValue(0);
  /**
   * R13-KD3-B8: how far the press lay beside the lifted item (x; the grip of a title sheet reaching out over the next day at the
   * touch) and the point the target is hit at – the finger less that offset, for the whole drag: ghost and target move with the
   * finger's travel from the item, never jump to the day under the grip. 0 for a press on the item (every other drag).
   */
  const grabShiftX = useSharedValue(0);
  const aimX = useSharedValue(0);
  /** R14-TZ-B2: the same downwards, for a press on the part of a title sheet below its block (the web's overhang gesture); else 0. */
  const grabShiftY = useSharedValue(0);
  /**
   * r14-ka2 (E15, Frage 3): 1 = the tray stands open as the drawer over the grid. The calendar sets it with its state; a lifted
   * item outside the drawer sets it to 0 here on the UI thread (drawerAway) – the drawer glides away by transform in the same frame,
   * nothing unmounts, the same pan goes on over the grid.
   */
  const drawerShown = useSharedValue(0);
  /**
   * r14-mt (E26, KA2 requirement 4): 1 = the open drawer glided away during this lift (drawerAway); a hold let go without a move
   * brings it back (onDrawerBack) and the item home to the place it lifted from – `liftRect`, its window rectangle at the lift.
   */
  const drawerLeft = useSharedValue(0);
  const liftRect = useSharedValue({ x: 0, y: 0, width: 0, height: 0 });
  // r13-kd6a/r13-kd6b: sorting and inserting (useSortDrag.ts) – its slots by the same aimed point as the target
  const sortDrag = useSortDrag({ geometry, scrollY, home, flips, pointerX: aimX, ghostY, ghostH, dockTop, dockLeft, dockWidth, dockHeight, dockShown, dockOver, trayScrollRefs: opts.trayScrollRefs });
  const { trayPack, traySrc, traySlot, trayShift, trayAxis, trayScrollAtLift, trayHitScroll, trayViewStart, trayViewEnd, trayAutoAt, trayAutoArmed, trayAutoArmPos, traySideRef, trayRowRef, trayStripRef } = sortDrag;
  const { traySideHandler, trayRowHandler, trayStripHandler, trayScrollOf, trayScrollNext, trayLift, trayRepack, traySort, insertDock, sortLanding, sortDrop, trayRelease, trayCommitted, trayAbandon, showTraySort } = sortDrag;
  // R13-KD6B-B4 (requirement 5): the full section whose „+ n weitere“ the pointer rests over (day · sections + section, −1 none) and
  // since when (−1 = opened, until the pointer leaves it)
  const moreKey = useSharedValue(-1);
  const moreSince = useSharedValue(-1);
  /**
   * 1 = Rand-Verweilen scharf (Zeiger war seit dem Lift einmal außerhalb der Randzone oder hat, in der Zone gehoben, seitwärts
   * um die Haltetoleranz zum Rand gedrückt: r13-k5, R13-K5-D1/B1, edgeArmStep – der Griff am rechten Blockende liegt in der
   * Zone); edgeArmX/Y = Bezugspunkt dafür, beim Lift der Aufsetzpunkt (downX/downY), folgt dem Zeiger beim senkrechten Ziehen.
   */
  const edgeArmed = useSharedValue(0);
  const edgeArmX = useSharedValue(0);
  const edgeArmY = useSharedValue(0);
  /**
   * Nachbesserung r14-ks (R14-KS-B3): the outermost x the pointer reached in the zone it is in (edgePassStep) – a pointer that goes
   * the hold tolerance further in again (a chip from the tray beside the grid crossing the time axis) starts the visit anew.
   */
  const edgePassX = useSharedValue(0);
  /** The window width: the screen edge ends a push towards the right day edge (R13-K5-B4, edgeArmStep). */
  const { width: windowWidth } = useWindowDimensions();
  const screenW = useSharedValue(windowWidth);
  useEffect(() => {
    screenW.value = windowWidth;
  }, [screenW, windowWidth]);
  /** 1 = Auto-Scroll scharf (außerhalb der Zone gewesen oder tiefer hinein als beim Lift); autoArmY = Zeiger-y beim Lift. */
  const autoArmed = useSharedValue(0);
  const autoArmY = useSharedValue(0);
  const swipeX = useSharedValue(0);
  const pageX = useSharedValue(0);
  const swipeWidth = useSharedValue(1);
  // Anlegen per Zug (KAL-06): Druckpunkt (Inhaltskoordinate der Spalte), Rohminute dort, Band (−1 = Stundenraster) mit Von–Bis,
  // gezeigte Spanne und Vorschau-Lage
  const createActive = useSharedValue(0);
  const createCancel = useSharedValue(0);
  const createShown = useSharedValue(0);
  const createDay = useSharedValue(-1);
  const createPressY = useSharedValue(0);
  const createAnchor = useSharedValue(0);
  const createSection = useSharedValue(-1);
  const createFrom = useSharedValue(0);
  const createTo = useSharedValue(DAY_LAST_MIN);
  const createStart = useSharedValue(-1);
  const createEnd = useSharedValue(-1);
  const createTop = useSharedValue(0);
  const createHeight = useSharedValue(0);
  // Rand-Verweilen beim Anlegen: letzte Zeigerlage (Fenster, Inhalt) mit Scroll-Stand, Zonen-Eintritt, scharf, Zeiger-y beim Beginn
  const createPointerY = useSharedValue(0);
  const createLastY = useSharedValue(0);
  const createLastScroll = useSharedValue(0);
  const createAutoAt = useSharedValue(-1);
  const createAutoArmed = useSharedValue(0);
  const createArmY = useSharedValue(0);
  // Extended-Griff (KAL-12): läuft gerade einer, und hat Esc ihn abgebrochen?
  const resizeActive = useSharedValue(0);
  const resizeCancel = useSharedValue(0);
  /** Esc beim Kantenziehen: setzt den Live-Wert des gezogenen Blocks zurück (vom Beginn bis zum Ende des Zugs gesetzt). */
  const resizeRevert = useRef<(() => void) | null>(null);
  /** Griff, der gerade zieht (Kennung aus makeResizeGesture) – nur er räumt beim Abbau auf. */
  const resizeOwner = useRef<object | null>(null);
  // r13-kd2 (KV-16, CAL-25): the running edge drag – one at a time, so its state lives here, where the frame loop that scrolls
  // the day body at its edge (like a block drag) reads it: the edge (1 end, 0 start), its value at the press, the fixed other
  // edge, the snapped live value, the pointer (window y) at the press and now, the scroll at the start; the edge follows
  // pointer travel plus scroll (not translationY: the web counts it from the activation, 2 px late)
  const resizeEnd = useSharedValue(1);
  const resizeOriginal = useSharedValue(0);
  const resizeOther = useSharedValue(0);
  const resizeValue = useSharedValue(0);
  const resizeDownY = useSharedValue(0);
  const resizePointerY = useSharedValue(0);
  const resizeScroll0 = useSharedValue(0);
  const resizeLastScroll = useSharedValue(0);
  const resizeAutoAt = useSharedValue(-1);
  const resizeAutoArmed = useSharedValue(0);
  const resizeArmY = useSharedValue(0);
  /** The live value's way to the grip that drags (its onLive, set at the start of the drag): one per snap step, never per frame. */
  const resizeLive = useRef<((min: number) => void) | null>(null);
  const resizeLiveJs = useCallback((min: number) => resizeLive.current?.(min), []);
  /**
   * Whose drag the state above is: `<item id>|<edge>` ('' = none) – another grip's events leave it alone. The block may give its grip
   * a new gesture object in the middle of a drag (the selection falls when the drag closes the detail card, the block renders): RNGH
   * then delivers the rest of the drag to the new object without a new onStart, and the old one's release (releaseGesture) only
   * holds the drag (resizeHeld 1); the new object's first update takes it up again (before r13-kd2 the state was the block's own).
   */
  const resizeKey = useSharedValue('');
  const resizeHeld = useSharedValue(0);
  const resizeHold = useCallback(() => {
    'worklet';
    if (resizeActive.value !== 1) return;
    resizeActive.value = 0;
    resizeHeld.value = 1;
  }, [resizeActive, resizeHeld]);
  /**
   * Abbau eines Detektors mitten im Zug (Seite wird Nachbarseite, Block gelöscht, Griff weg): RNGH Web ruft dann nur
   * GestureHandler.onDestroy – kein onEnd, kein onFinalize (NodeManager.dropGestureHandler). Je Geste (Anlegen, Kantenziehen)
   * liegt hier, wie ihr laufender Zug aufgeräumt wird; die Spalte bzw. der Block ruft releaseGesture beim Abbau.
   */
  const gestureRelease = useRef(new WeakMap<object, () => void>());
  const releaseGesture = useCallback((gesture: object | null | undefined) => {
    if (gesture) gestureRelease.current.get(gesture)?.();
  }, []);
  const [ui] = useState(() =>
    createStore<CalendarGestureUi>(() => ({ creating: false, resizing: false, swiping: false, createLabel: NO_CREATE_LABEL, hoverId: '', hoverMuted: false })),
  );
  /** Klick nach dem Zug schlucken: `active` vom Beginn des Zugs (Anlegen, Blättern mit der Maus) bis zum Klick bzw. `until` kurz nach dem Loslassen. */
  const createClickGuard = useRef({ active: false, until: 0 });
  /** r13-gk5: the running mouse swipe's way back (Esc: cancelGesture springs the page back, no page change). */
  const swipeEnd = useRef<(() => void) | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const holdMs = useTunedHoldMs();
  const mode = useMemo(() => detectDragMode(), []);
  const isTouch = mode !== 'mouse';

  const commit = useCallback((intent: CalendarDropIntent) => optsRef.current.onDrop(intent), []);
  /** r14-ka2: the drawer glided away under a lifted item – the calendar closes it in its state and keeps its content mounted. */
  const drawerAwayJs = useCallback(() => optsRef.current.onDrawerAway?.(), []);
  /** r14-mt (E26): a hold let go without a move – the drawer that glided away comes back, the element's menu opens at it. */
  const drawerBackJs = useCallback(() => optsRef.current.onDrawerBack?.(), []);
  const holdMenuJs = useCallback((itemId: Id, x: number, y: number, width: number, height: number) => requestHoldMenu(itemId, { x, y, width, height }, false), []);
  const commitResize = useCallback((itemId: Id, edge: ResizeEdge, min: number) => optsRef.current.onResize(itemId, edge, min), []);
  const label = useCallback((kind: number, day: number, section: number, startMin: number, endMin: number) => optsRef.current.onSnapTarget(kind, day, section, startMin, endMin), []);
  const edgeFlip = useCallback((dir: -1 | 1, itemId: Id) => optsRef.current.onEdgeFlip(dir, itemId), []);
  const swipeStep = useCallback((dir: -1 | 1) => optsRef.current.onSwipe(dir), []);
  const swipeBegan = useCallback(() => optsRef.current.onSwipeBegin?.(), []);
  const tapSelect = useCallback((itemId: Id) => optsRef.current.onTap?.(itemId), []);
  const lockedDrop = useCallback((itemId: Id, reason: number) => optsRef.current.onLockedDrop?.(itemId, reason === 2 ? 2 : 1), []);
  const pageSettled = useCallback((index: number) => optsRef.current.onPageSettled?.(index), []);
  const setGhost = js.setGhostItemId;
  // r13-u4 (R13-U4-B1): the block whose title edit the lift saved – that edit ends when the drag has ended (dropGhost)
  const editEndsAtDrop = useRef<Id | undefined>(undefined);
  // Kalender-Ghost = kompakter Chip mit Ziel-Label; beim Ende zurück auf das Kasterl (Board/Handy)
  const liftGhost = useCallback(
    (id: Id) => {
      // r13-u4: the lift saves the block's typed title (the ghost shows it) and keeps its field until the drag has ended. A press
      // beside the text inside the field gives RNGH Web the field as pointer-capture target; ending the edit here removed it in
      // the middle of that pointermove (scheduleOnRN is a microtask, the store renders in the next one), and the next detector's
      // listener threw on setPointerCapture of a removed element (R13-U4-B1) – and without a capture the drag lost the pointer.
      // r14-tz (E56): the writing itself ends here – saved, no focus (the keyboard goes).
      if (useTitleEdit.getState().editingId === id) {
        releaseInlineTitle(id);
        editEndsAtDrop.current = id;
      }
      optsRef.current.onGestureStart?.('lift', id);
      useGhostStore.getState().setKind('chip');
      useGhostStore.getState().setMeta('');
      setGhost(id);
      // kein Hover-Zustand während des Drags (KAL-16): die Quelle unter der Maus wird Platzhalter
      ui.setState({ hoverMuted: true });
    },
    [setGhost, ui],
  );
  const dropGhost = useCallback(() => {
    // after the landing (a spring's end, a timer – never inside a pointer event): the title edit the lift kept ends, its field saves.
    // R14-TZ-B1: not while its pointer is still down (Esc ended the drag before the release) – with field and sheet gone Gesture
    // Handler never saw the release, and the element was dead
    const edited = editEndsAtDrop.current;
    editEndsAtDrop.current = undefined;
    if (edited !== undefined) whenNotPressed(edited, () => useTitleEdit.getState().stopIf(edited));
    setGhost(undefined);
    useGhostStore.getState().reset();
    optsRef.current.onRelease?.();
    // gelandet: das Element unter der Maus (hoverId folgt den Ein- und Austritten weiter) zeigt wieder Hover
    ui.setState({ hoverMuted: false });
  }, [setGhost, ui]);

  const scrollBegan = useCallback(() => optsRef.current.onScrollBegin?.(), []);
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
    },
    onBeginDrag: () => {
      scheduleOnRN(scrollBegan);
    },
  });
  /** Gehört der laufende Drag diesem Element? */
  const ownsDrag = useCallback(
    (itemId: Id) => {
      'worklet';
      return owner.value === 1 && isDragActive(phase.value) && activeId.value === itemId;
    },
    [owner, phase, activeId],
  );

  /**
   * Snap-Werte auf ein Ziel setzen (Geist, Wash); Lage und Höhe ändern sich nur hier, nie je Frame. A time-range target also gets
   * its landing place (r12fs/fs3), except at the starting point (no paging since the lift): the dimmed source shows that place.
   */
  const applyTarget = useCallback(
    (g: CalendarGeometry, t: CalendarTarget) => {
      'worklet';
      snapKind.value = t.kind;
      snapDay.value = t.day;
      snapSection.value = t.section;
      snapStartMin.value = t.startMin;
      const top = calendarSnapTop(g, t);
      if (top >= 0) {
        snapTop.value = top;
        snapHeight.value = calendarSnapHeight(g, t);
      }
      const dock = calendarDock(g, t);
      if (dock === null || (flips.value === 0 && sameCalendarTarget(t, home.value))) {
        if (dockShown.value !== 0) dockShown.value = 0;
        if (dockSplit.value !== -1) dockSplit.value = -1;
        return;
      }
      dockTop.value = dock.top;
      dockLeft.value = dock.left;
      dockWidth.value = dock.width;
      dockHeight.value = dock.height;
      if (dockOver.value !== dock.over) dockOver.value = dock.over;
      dockShown.value = 1;
      const split = dock.split === 1 ? t.section : -1;
      if (dockSplit.value !== split) dockSplit.value = split;
    },
    [snapKind, snapDay, snapSection, snapStartMin, snapTop, snapHeight, flips, home, dockTop, dockLeft, dockWidth, dockHeight, dockShown, dockSplit, dockOver],
  );

  /**
   * r14-kl: the finger entered the delete bar – the bar shows its hover, the ghost shrinks towards the finger and floats just above
   * the bar, wholly in the window (deleteHoverLift, deleteHoverShiftX at the aimed point the ghost hangs on, R13-KD3-B8).
   */
  const enterBar = useCallback(() => {
    'worklet';
    deleteHover.value = 0;
    ghostHover.value = withSpring(1, spring(SPRINGS.lift));
    ghostHoverDy.value = deleteHoverLift(pointerY.value, barY.value, ghostH.value, grabY.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GESTURE.deleteHoverGap);
    ghostHoverDx.value = deleteHoverShiftX(aimX.value, ghostW.value, grabX.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GHOST_SCREEN_GAP, screenW.value - GHOST_SCREEN_GAP);
  }, [deleteHover, ghostHover, ghostHoverDy, ghostHoverDx, pointerY, barY, ghostH, grabY, aimX, ghostW, grabX, screenW]);

  /** r14-kl: off the bar – the ghost back to its size (the target under the finger is hit right after). */
  const leaveBar = useCallback(() => {
    'worklet';
    deleteHover.value = -1;
    ghostHover.value = withSpring(0, spring(SPRINGS.lift));
  }, [deleteHover, ghostHover]);

  /**
   * r14-ka2 (E15, Frage 3: „Hebt man ein Element aus der Schublade, gleitet sie weg und bleibt danach zu“): the lifted item is
   * outside the open drawer – the drawer glides away (drawerShown, transform only) and is no target any more; the tray is its
   * handle now (the tray rectangle). A chip lifted in the drawer stops sorting there and goes home into the handle on a cancel
   * (Abbruch → zurück in die Ablage). Its source stays mounted (the calendar holds the drawer's content until onRelease).
   */
  const drawerAway = useCallback(() => {
    'worklet';
    const g = geometry.value;
    geometry.value = { ...g, drawerShown: 0 };
    drawerShown.value = 0;
    drawerLeft.value = 1;
    if (home.value.kind === CAL_TRAY) {
      trayRelease();
      trayAxis.value = TRAY_SCROLL_NONE;
      ghostHomeX.value = (g.trayLeft ?? 0) + 8;
      ghostHomeY.value = g.trayTop + 4;
      sourceInGrid.value = 0;
    }
    scheduleOnRN(drawerAwayJs);
  }, [geometry, drawerShown, drawerLeft, home, trayRelease, trayAxis, ghostHomeX, ghostHomeY, sourceInGrid, drawerAwayJs]);

  /** Ziel unter dem Finger (Kern, Hysterese gegen das bisherige Ziel = Snap-Werte); meldet nur Zielwechsel (true). */
  const hit = useCallback((): boolean => {
    'worklet';
    hitScroll.value = scrollY.value;
    // r14-ka2: outside the open drawer, or drawn sideways (towards a day, GESTURE.drawerAwayX), it glides away before the target
    // is hit (the grid beneath is free then); up and down inside it the chip sorts there
    if (owner.value === 1 && drawerLetsGo(geometry.value, pointerX.value, pointerY.value, downX.value, GESTURE.drawerAwayX)) drawerAway();
    const g = geometry.value;
    const prev = { kind: snapKind.value, day: snapDay.value, section: snapSection.value, startMin: snapStartMin.value };
    // r14-kl: the delete bar (window coordinates, fixed during the drag) wins over every target – at the finger, as on the phone;
    // over it there is no target (no snap, no landing place, an empty label: the bar says „Löschen“)
    // (r14-ka2 Nachbesserung, R14-KA2-G6: not while the open drawer lies over it – the bar shows only once the drawer glided away)
    const onBar = g.drawerShown !== 1 && fixedZoneHit(pointerX.value, pointerY.value, { x: barX.value, y: barY.value, w: barW.value, h: barH.value }, deleteHover.value >= 0, tunedHysteresis());
    if (onBar) {
      if (deleteHover.value < 0) enterBar();
      // along the bar the shrunk ghost stays wholly in the window – one SharedValue, no render
      else ghostHoverDx.value = deleteHoverShiftX(aimX.value, ghostW.value, grabX.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GHOST_SCREEN_GAP, screenW.value - GHOST_SCREEN_GAP);
    } else if (deleteHover.value >= 0) leaveBar();
    let t = onBar ? NO_CALENDAR_TARGET : calendarTarget(g, aimX.value, pointerY.value - grabShiftY.value, pointerY.value - grabY.value, scrollY.value, prev, tunedHysteresis(), tunedDeadzone());
    // r13-w5 (W-E10): a routine day's lock – outside it there is no target; 1 = another week or the tray, 2 = the all-day row of
    // its own week while its rule has a time (R13-W5-B1: the label says that, not „this week only“)
    let out = 0;
    if (lockFrom.value !== '' && t.kind !== CAL_NONE) {
      const date = t.day >= 0 && t.day < g.days.length ? g.days[t.day] : undefined;
      if (t.kind === CAL_TRAY || date === undefined || date < lockFrom.value || date > lockTo.value) out = 1;
      else if (t.kind === CAL_ALL_DAY && lockAllDay.value === 0) out = 2;
    }
    if (out !== 0) t = NO_CALENDAR_TARGET;
    const outChanged = lockedOut.value !== out;
    lockedOut.value = out;
    // r13-kd6a: within the tray the slot may change while the target stays the tray; the label of a sorting chip over the tray
    // says whether it moves (section 1 „Hier einsortieren“) or stays (0), −1 = not sorting („Zurück in die Ablage“)
    // (r13-kd6b: a block sorting in its section or all-day cell keeps the label of its day and range – it stays true there, and
    // the index change renders nothing, R13-KD6B-B1)
    const slotChanged = traySort(t);
    const trayFlag = trayPack.value === null ? -1 : traySlot.value !== traySrc.value ? 1 : 0;
    if (sameCalendarTarget(t, prev) && !outChanged) {
      if (slotChanged && t.kind === CAL_TRAY) scheduleOnRN(label, CAL_TRAY, -1, trayFlag, -1, -1);
      return false;
    }
    applyTarget(g, t);
    insertDock();
    probeTargetChange();
    recordTarget(t);
    // kind −1: outside the lock (the label says where it may go); −2: the all-day row for a day with a time
    scheduleOnRN(label, out !== 0 ? -out : t.kind, t.day, t.kind === CAL_TRAY ? trayFlag : t.section, t.startMin, t.startMin + g.durationMin);
    return true;
  }, [geometry, aimX, grabShiftY, pointerY, grabY, scrollY, hitScroll, snapKind, snapDay, snapSection, snapStartMin, applyTarget, insertDock, label, lockFrom, lockTo, lockAllDay, lockedOut, traySort, trayPack, traySlot, traySrc, pointerX, barX, barY, barW, barH, deleteHover, enterBar, leaveBar, ghostHoverDx, ghostW, grabX, screenW, owner, drawerAway, downX]);

  /** Zeiger übernehmen; der Ghost folgt ohne Verzögerung. Die erste Bewegung nach dem Lift beginnt das Ziehen. */
  const follow = useCallback(
    (x: number, y: number) => {
      'worklet';
      pointerX.value = x;
      pointerY.value = y;
      travel.value = farthestTravel(travel.value, x - downX.value, y - downY.value);
      liftTravel.value = farthestTravel(liftTravel.value, x - liftX.value, y - liftY.value);
      // R13-KD3-B8: target and ghost from the aimed point (grabShiftX)
      aimX.value = x - grabShiftX.value;
      ghostX.value = aimX.value - grabX.value;
      ghostY.value = y - grabY.value;
      if (phase.value === PHASE_LIFTED) phase.value = PHASE_DRAGGING;
    },
    [pointerX, pointerY, travel, liftTravel, liftX, liftY, downX, downY, aimX, grabShiftX, ghostX, ghostY, grabX, grabY, phase],
  );

  const resetTarget = useCallback(() => {
    'worklet';
    snapKind.value = CAL_NONE;
    snapDay.value = -1;
    snapSection.value = -1;
    snapStartMin.value = -1;
  }, [snapKind, snapDay, snapSection, snapStartMin]);

  const finish = useCallback(() => {
    'worklet';
    if (owner.value !== 1) return;
    owner.value = 0;
    phase.value = PHASE_IDLE;
    activeId.value = '';
    resetTarget();
    trayRelease();
    edgeSide.value = 0;
    edgeEnteredAt.value = -1;
    edgeProgress.value = 0;
    autoScrollEnteredAt.value = -1;
    cancelRequested.value = 0;
    // r14-kl: the bar turns back into „+“; after a vanish the ghost stands shrunk and faded – back to rest for the next drag
    if (vanish.value !== 0) {
      scale.value = 1;
      shadow.value = 0;
      tilt.value = 0;
    }
    vanish.value = 0;
    ghostOpacity.value = 1;
    ghostHover.value = 0;
    ghostHoverDy.value = 0;
    ghostHoverDx.value = 0;
    deleteCell.value = -1;
    deleteHover.value = -1;
    scheduleOnRN(dropGhost);
  }, [owner, phase, activeId, resetTarget, trayRelease, edgeSide, edgeEnteredAt, edgeProgress, autoScrollEnteredAt, cancelRequested, dropGhost, vanish, scale, shadow, tilt, ghostOpacity, ghostHover, ghostHoverDy, ghostHoverDx, deleteCell, deleteHover]);

  // Sicherheitsnetz: hängt die Drop-/Cancel-Phase (unterbrochene Feder, Worklet-Fehler), nach 1,2 s aufräumen.
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armFinishFallback = useCallback(() => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = setTimeout(() => {
      finishTimer.current = null;
      const p = phase.value;
      if (p === PHASE_DROPPING || p === PHASE_CANCELLING) scheduleOnUI(finish);
    }, 1200);
  }, [phase, finish]);
  useEffect(
    () => () => {
      if (finishTimer.current) clearTimeout(finishTimer.current);
    },
    [],
  );

  /** Ghost ins Ziel federn (bzw. zurück zur Quelle) und danach aufräumen. */
  const settle = useCallback(
    (vx: number, vy: number) => {
      'worklet';
      const g = geometry.value;
      scale.value = withSpring(1, spring(SPRINGS.drop));
      shadow.value = withSpring(0, spring(SPRINGS.drop));
      tilt.value = withSpring(0, spring(SPRINGS.tilt));
      const kind = snapKind.value;
      const day = snapDay.value;
      let destX = ghostX.value;
      let destY = ghostY.value;
      // r13-kd6a/r13-kd6b: a sort lands on its landing place in its own pack (settle reads it before trayRelease ends the sorting)
      const sorted = sortLanding();
      if (sorted !== null) {
        destX = sorted.x;
        destY = sorted.y;
      } else if (kind === CAL_RANGE && day >= 0 && dockShown.value === 1) {
        // r12fs/fs3 (G6 „Landung genau auf die Vorschau“): onto the landing place, in its size – the block stands there after the drop
        destX = g.gridLeft + day * g.columnWidth + dockLeft.value;
        destY = g.gridTop + dockTop.value - scrollY.value;
        ghostW.value = withSpring(dockWidth.value, spring(SPRINGS.drop));
        ghostH.value = withSpring(dockHeight.value, spring(SPRINGS.drop));
      } else if ((kind === CAL_RANGE || kind === CAL_TIME) && day >= 0) {
        destX = g.gridLeft + day * g.columnWidth + 2;
        destY = g.gridTop + snapTop.value - scrollY.value;
      } else if (kind === CAL_ALL_DAY && day >= 0) {
        destX = g.gridLeft + day * g.columnWidth + (g.allDayLeft ?? 2);
        destY = g.allDayTop + 4;
      } else if (kind === CAL_TRAY && g.drawerShown !== 1) {
        // (r14-ka2: let go in the open drawer without sorting – home to its place below, as a cancel)
        destY = g.trayTop + 8;
        // Seitenleiste: waagrecht in die Leiste (die Zeile oben reicht über die volle Breite, dort bleibt x)
        if (g.trayWidth !== undefined) destX = Math.max(g.trayLeft ?? 0, Math.min(destX, (g.trayLeft ?? 0) + g.trayWidth - 120));
      } else if (flips.value === 0) {
        // kein Ziel bzw. Abbruch: zurück zur Quelle; Blöcke im Tageskörper sind seit dem Lift mit dem Scroll gewandert, ein
        // Ablage-Chip mit dem Scroll seiner Ablage (r13-kd6a, R13-KD6A-B3)
        const tray = trayAxis.value;
        // (a section block's pack scrolls with the body: sourceInGrid takes that part)
        const trayScrolled = tray === TRAY_SCROLL_NONE || tray === TRAY_SCROLL_BODY ? 0 : trayScrollOf(tray) - trayScrollAtLift.value;
        destX = ghostHomeX.value - (tray === TRAY_SCROLL_STRIP ? trayScrolled : 0);
        destY = ghostHomeY.value - (sourceInGrid.value === 1 ? scrollY.value - scrollAtLift.value : 0) - (tray !== TRAY_SCROLL_STRIP ? trayScrolled : 0);
      } else {
        // nach dem Blättern liegt die Quelle außerhalb der Ansicht: an Ort und Stelle ausblenden
        scale.value = withSpring(0.96, spring(SPRINGS.drop), (f) => {
          if (f) finish();
        });
        scheduleOnRN(armFinishFallback);
        return;
      }
      ghostX.value = withSpring(destX, spring(SPRINGS.drop, clampVelocity(vx)));
      ghostY.value = withSpring(destY, spring(SPRINGS.drop, clampVelocity(vy)), (f) => {
        if (f) finish();
      });
      scheduleOnRN(armFinishFallback);
    },
    [
      geometry,
      scale,
      shadow,
      tilt,
      snapKind,
      snapDay,
      snapTop,
      dockShown,
      dockLeft,
      dockTop,
      dockWidth,
      dockHeight,
      ghostX,
      ghostY,
      ghostW,
      ghostH,
      ghostHomeX,
      ghostHomeY,
      scrollY,
      flips,
      sourceInGrid,
      scrollAtLift,
      finish,
      armFinishFallback,
      sortLanding,
      trayAxis,
      trayScrollOf,
      trayScrollAtLift,
    ],
  );

  /** Zentraler Abbruch (Esc, App-Pause, zweiter Finger, Handler-Abbruch): Ghost zurück, kein Commit. */
  const cancelDrag = useCallback(() => {
    'worklet';
    if (owner.value !== 1 || !isDragActive(phase.value)) return;
    probeDragEnd(0);
    phase.value = PHASE_CANCELLING;
    resetTarget();
    trayRelease();
    // r14-kl: the bar turns back into „+“ with the cancel, the ghost back to its size
    if (deleteHover.value >= 0) ghostHover.value = withSpring(0, spring(SPRINGS.lift));
    deleteHover.value = -1;
    deleteCell.value = -1;
    // Nachbesserung r14-ka2 (R14-KA2-G6): a cancel names no target – the label goes at once instead of flying home with the ghost
    // (after Esc „So 11. · Vormittag“ lay over the logo while the chip went back into the handle)
    scheduleOnRN(label, CAL_NONE, -1, -1, -1, -1);
    settle(0, 0);
  }, [owner, phase, resetTarget, trayRelease, settle, deleteHover, deleteCell, ghostHover, label]);

  // r14-gf2 (GF2 requirement 1): a lift that gets no end any more – its finger left without one, a press comes meanwhile, or (touch)
  // it never moved and stayed silent – is cancelled like Esc (src/ui/drag/liftNet.ts): the ghost springs home, the cleanup frees
  // the ghost and dragBusy. cancelDrag checks the ownership itself.
  const cancelStale = useCallback(() => {
    'worklet';
    recordPoint(POINT_CANCEL, pointerX.value, pointerY.value, scrollY.value);
    cancelDrag();
  }, [pointerX, pointerY, scrollY, cancelDrag]);
  const { lifted: netLifted, live: netLive, gone: netGone, staleOnPress: netStaleOnPress } = useLiftNet(phase, owner, cancelStale, mode !== 'mouse');

  // Kalender verschwindet mitten im Drag (Routen- oder Breitenwechsel): Phase und Ghost nicht hängen lassen – ein
  // liegengebliebener Drag sperrte sonst die Gesten von Board, Handy und Kalender (isDragBusy). Hub, Schatten und Neigung
  // direkt zurück (bricht laufende Federn ab): der nächste Lift im Board oder am Handy setzt die Neigung erst bei der
  // ersten Bewegung, sein Ghost erschiene sonst mit der alten Drehung.
  const releaseOnUnmount = useCallback(() => {
    'worklet';
    if (owner.value !== 1) return;
    probeDragEnd(0);
    recordEnd();
    scale.value = 1;
    shadow.value = 0;
    tilt.value = 0;
    finish();
  }, [owner, scale, shadow, tilt, finish]);
  useEffect(() => () => scheduleOnUI(releaseOnUnmount), [releaseOnUnmount]);

  /**
   * r14-kl: one step of a vanish into the bar is done (VANISH_SETTLED, VANISH_DELETED); with both the drag ends. VANISH_FAILED: the
   * item is still in the store – the drag ends now and the source shows again (as on the phone, P05-B3).
   */
  const vanishStep = useCallback(
    (bit: number) => {
      'worklet';
      if (vanish.value === 0) return; // cleaned up meanwhile (safety net, unmount)
      if (bit === VANISH_FAILED) {
        finish();
        return;
      }
      const v = vanish.value | bit;
      vanish.value = v;
      if ((v & VANISH_SETTLED) !== 0 && (v & VANISH_DELETED) !== 0) finish();
    },
    [vanish, finish],
  );

  /**
   * r14-kl: released over the bar (r12s/p05 „der Geist schrumpft auf die Fläche zu und verblasst“): the ghost's centre springs onto
   * the bar's centre while it shrinks to GESTURE.vanishScale and fades – one critically damped spring (SPRINGS.vanish), only
   * transform and opacity; the hovered ghost is drawn shrunk towards the grip (DragLayer), its centre lies that offset away.
   */
  const vanishIntoBar = useCallback(
    (vx: number, vy: number) => {
      'worklet';
      const k = 1 - GESTURE.deleteHoverScale;
      const cx = barX.value + barW.value / 2 - ghostW.value / 2 - k * (grabX.value - ghostW.value / 2) - ghostHoverDx.value;
      const cy = barY.value + barH.value / 2 - ghostH.value / 2 - k * (grabY.value - ghostH.value / 2) - ghostHoverDy.value;
      ghostX.value = withSpring(cx, spring(SPRINGS.vanish, clampVelocity(vx)));
      ghostY.value = withSpring(cy, spring(SPRINGS.vanish, clampVelocity(vy)));
      scale.value = withSpring(GESTURE.vanishScale, spring(SPRINGS.vanish));
      shadow.value = withSpring(0, spring(SPRINGS.vanish));
      tilt.value = withSpring(0, spring(SPRINGS.tilt));
      ghostOpacity.value = withSpring(0, spring(SPRINGS.vanish), (finished) => {
        'worklet';
        if (finished) vanishStep(VANISH_SETTLED);
      });
      scheduleOnRN(armFinishFallback);
    },
    [barX, barY, barW, barH, ghostW, ghostH, grabX, grabY, ghostHoverDx, ghostHoverDy, ghostX, ghostY, scale, shadow, tilt, ghostOpacity, vanishStep, armFinishFallback],
  );

  /**
   * r14-kl: JS side of a drop on the bar – the calendar deletes the item (the store's deleteItem, the same action as the menu's
   * „Löschen“, toast with „Rückgängig“); `false` back = still there (failed).
   */
  const deleteJs = useCallback(
    (itemId: Id) => {
      haptics.success();
      const done = (gone: unknown) => scheduleOnUI(vanishStep, gone === false ? VANISH_FAILED : VANISH_DELETED);
      Promise.resolve(optsRef.current.onDeleteDrop?.(itemId)).then(done, () => done(false));
    },
    [vanishStep],
  );
  /** r14-kl (requirement 4): a series element over the bar – the calendar asks (its ghost springs home meanwhile). */
  const deleteAskJs = useCallback((itemId: Id) => optsRef.current.onDeleteAsk?.(itemId), []);

  const publish = useCallback(
    (patch: CalendarGeometryPatch) => {
      scheduleOnUI((p: CalendarGeometryPatch) => {
        'worklet';
        geometry.value = { ...geometry.value, ...p };
        // r14-ka2: the calendar opened or closed its drawer – the drawer's transform follows (TrayHull)
        if (p.drawerShown !== undefined && drawerShown.value !== p.drawerShown) drawerShown.value = p.drawerShown;
        if (owner.value !== 1 || !isDragActive(phase.value)) return;
        // R13-KD6B-B4: the lifted block's section opened meanwhile – it sorts among all its blocks now
        if (p.sectionPacks !== undefined) trayRepack(p.sectionPacks);
        recordPoint(POINT_MOVE, pointerX.value, pointerY.value, scrollY.value);
        if (!hit()) {
          // gleiches Ziel, neue Geometrie (Bänder, Stundenhöhe): Snap-Geist an die neue Lage und Höhe
          applyTarget(geometry.value, { kind: snapKind.value, day: snapDay.value, section: snapSection.value, startMin: snapStartMin.value });
          // an inserted item's place stays its slot's (R13-KD6B-B4: a section opened under it; Umschalt), not the plain landing place
          insertDock();
        }
        // gleiche Indizes, neue Tage (Blättern): das Label nennt jetzt ein anderes Datum
        if (p.days !== undefined) {
          scheduleOnRN(label, snapKind.value, snapDay.value, snapSection.value, snapStartMin.value, snapStartMin.value + geometry.value.durationMin);
        }
      }, patch);
    },
    [geometry, owner, phase, pointerX, pointerY, scrollY, hit, applyTarget, insertDock, label, snapKind, snapDay, snapSection, snapStartMin, trayRepack, drawerShown],
  );

  // Blättern ohne Neuaufbau: die Spur ist eine Reihe fester Seiten, nur ihr Versatz (pageX, Seiteneinheiten) ändert sich. Ein laufender
  // Wischversatz wird dabei in Seiteneinheiten gefaltet (optisch unverändert), die Feder läuft danach auf −Zielindex.
  const goPage = useCallback(
    (index: number, animated: boolean) => {
      scheduleOnUI((idx: number, anim: boolean) => {
        'worklet';
        const w = swipeWidth.value > 0 ? swipeWidth.value : 1;
        pageX.value = pageX.value + swipeX.value / w;
        swipeX.value = 0;
        if (!anim) {
          pageX.value = -idx;
          scheduleOnRN(pageSettled, idx);
          return;
        }
        pageX.value = withSpring(-idx, spring(SPRINGS.pager), (finished) => {
          'worklet';
          if (finished) scheduleOnRN(pageSettled, idx);
        });
      }, index, animated);
    },
    [pageX, swipeX, swipeWidth, pageSettled],
  );

  /**
   * R13-KD6B-B4 (requirement 5): resting MORE_DWELL_MS over a full section's „+ n weitere“ (from below its last shown block to the
   * section's end, the pointer in the target section) opens the section over the bands – once, until the pointer leaves the zone.
   */
  const openMore = useCallback((date: IsoDate, rangeId: Id) => setOpenSection(date, rangeId), []);
  const moreDwell = useCallback(
    (g: CalendarGeometry, py: number, now: number) => {
      'worklet';
      const s = snapSection.value;
      const k = snapKind.value === CAL_RANGE && s >= 0 && s < g.sectionCount ? snapDay.value * g.sectionCount + s : -1;
      const tops = g.moreTops;
      const zone = k >= 0 && tops !== undefined && k < tops.length ? tops[k] : -1;
      const y = zone >= 0 ? py - g.gridTop + scrollY.value - g.sectionTops[s] : -1;
      if (zone < 0 || y < zone || y >= g.sectionHeights[s]) {
        if (moreKey.value !== -1) moreKey.value = -1;
        return;
      }
      if (moreKey.value !== k) {
        moreKey.value = k;
        moreSince.value = now;
        return;
      }
      if (moreSince.value < 0 || now - moreSince.value < MORE_DWELL_MS) return;
      moreSince.value = -1;
      const date = g.days[snapDay.value];
      const id = g.sectionIds[s];
      if (date !== undefined && id !== undefined) scheduleOnRN(openMore, date, id);
    },
    [snapKind, snapDay, snapSection, scrollY, moreKey, moreSince, openMore],
  );

  // Esc, Rad-Scroll, Rand-Verweilen und Auto-Scroll – nur während eines eigenen Drags aktiv (sonst keine Frame-Schleife:
  // Akku, Wärme). Stabil gehalten, damit ein Kalender-Render die Schleife nicht neu registriert.
  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      if (owner.value !== 1 || !isDragActive(phase.value)) return;
      if (cancelRequested.value) {
        cancelRequested.value = 0;
        cancelDrag();
        return;
      }
      const g = geometry.value;
      const px = pointerX.value;
      const py = pointerY.value;
      // Rad-Scroll bei ruhender Maus (Web: Pointer-Capture fängt kein wheel): der Inhalt wandert unter der Box, das Ziel mit
      if (scrollY.value !== hitScroll.value) {
        recordPoint(POINT_MOVE, px, py, scrollY.value);
        hit();
      }
      // r13-kd6a (R13-KD6A-B3): the tray scrolled under a sorting chip (wheel, its auto-scroll) – its slot anew
      const trayAx = trayPack.value !== null ? trayAxis.value : TRAY_SCROLL_NONE;
      if (trayAx !== TRAY_SCROLL_NONE && trayScrollOf(trayAx) !== trayHitScroll.value) hit();
      // Schleifen erst ab der ersten Bewegung (Plan §5.6: lifted → dragging)
      if (phase.value !== PHASE_DRAGGING) return;
      const now = info.timestamp;
      if (g.timeRangesEnabled) moreDwell(g, py, now);
      // r13-kd6a (R13-KD6A-B3): over the tray a sorting chip scrolls the tray's container at its edges like the day body – armed
      // only after the pointer left the zone or went deeper into it (lifted in the zone = no scroll by itself); no edge paging there
      if (trayAx !== TRAY_SCROLL_NONE && trayAx !== TRAY_SCROLL_BODY && snapKind.value === CAL_TRAY) {
        const across = trayAx === TRAY_SCROLL_STRIP;
        const pos = across ? px : py;
        // r14-gl8 (GPV4): the speed ramps up with the time at the edge (about 150 px/s at the start)
        let tv = autoScrollVelocity(pos, trayViewStart.value, trayViewEnd.value, isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse, isTouch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse, heldAtEdge(trayAutoAt.value, now));
        if (tv === 0) {
          if (trayAutoArmed.value === 0) trayAutoArmed.value = 1;
        } else if (trayAutoArmed.value === 0) {
          const deeper = tv > 0 ? pos - trayAutoArmPos.value : trayAutoArmPos.value - pos;
          if (deeper >= GESTURE.holdToleranceMobile) trayAutoArmed.value = 1;
          else tv = 0;
        }
        const step = autoScrollStep(trayAutoAt.value, tv, now, AUTO_SCROLL.startDelayMs);
        if (trayAutoAt.value !== step.enteredAt) trayAutoAt.value = step.enteredAt;
        if (!step.active) return;
        const cur = trayScrollOf(trayAx);
        // r14-kr2: no further than the group's own end or head (the groups below it are no place to sort in)
        const next = Math.max(0, trayScrollNext(cur + (tv * (info.timeSincePreviousFrame ?? 16)) / 1000));
        if (next === cur) return;
        // the container clamps at its end; its scroll handler reports where it went, the slot follows in the next frame
        const ref = trayAx === TRAY_SCROLL_SIDE ? traySideRef : trayAx === TRAY_SCROLL_ROW ? trayRowRef : trayStripRef;
        scrollTo(ref, across ? next : 0, across ? 0 : next, false);
        return;
      }
      if (trayAutoAt.value !== -1) trayAutoAt.value = -1;
      // Rand-Verweilen: Zone am linken/rechten Rand des Tagesrasters, Countdown wie die Wochen-Kanten am Handy; scharf erst,
      // nachdem der Zeiger die Zone seit dem Lift einmal verlassen oder seitwärts um die Haltetoleranz zum Rand gedrückt hat
      // (in der Zone gehoben und ruhig oder senkrecht gezogen = kein Countdown; r13-k5, edgeArmStep). R13-KD3-B8: at the aimed point
      // (the item, not a grip standing beside it over the next day – every other drag aims at the finger)
      const ax = aimX.value;
      let side = calendarEdgeSide(ax, py, g, isTouch ? EDGE_INSIDE_TOUCH : EDGE_INSIDE_MOUSE, EDGE_OUTSIDE);
      // r14-kl: the delete bar wins over the day edges (they do not overlap, but a narrow window must not page over the bar)
      const overBar = deleteHover.value >= 0;
      if (overBar) side = 0;
      if (edgeArmed.value === 0) {
        const arm = edgeArmStep({ armed: false, refX: edgeArmX.value, refY: edgeArmY.value }, side, ax, py, GESTURE.holdToleranceMobile, 0, screenW.value - 1);
        if (arm.armed) edgeArmed.value = 1;
        else if (arm.refY !== edgeArmY.value || arm.refX !== edgeArmX.value) {
          edgeArmX.value = arm.refX;
          edgeArmY.value = arm.refY;
        }
      }
      if (edgeArmed.value === 0) side = 0;
      // R14-KS-B3: passing a zone towards the grid is no dwelling – going the hold tolerance further in starts the visit anew (a chip
      // drawn from the tray beside the grid across the time axis paged to the day before at a careful pace)
      const pass = edgePassStep(side, ax, edgePassX.value, GESTURE.holdToleranceMobile);
      if (pass.refX !== edgePassX.value) edgePassX.value = pass.refX;
      const enteredAt = pass.restart && edgeSide.value === side && edgeEnteredAt.value >= 0 ? now : edgeEnteredAt.value;
      const edge = edgeStep({ side: edgeSide.value as EdgeSide, enteredAt, lockUntil: edgeLockUntil.value }, side, now, EDGE.dwellMs, EDGE.flipLockMs);
      if (edgeSide.value !== edge.state.side) edgeSide.value = edge.state.side;
      if (edgeEnteredAt.value !== edge.state.enteredAt) edgeEnteredAt.value = edge.state.enteredAt;
      if (edgeLockUntil.value !== edge.state.lockUntil) edgeLockUntil.value = edge.state.lockUntil;
      if (edgeProgress.value !== edge.progress) edgeProgress.value = edge.progress;
      if (edge.flip !== 0) {
        flips.value += 1;
        recordEnd('Rand-Blättern: Aufnahme endet beim Tageswechsel (Format v1 kennt keinen Geometrie-Wechsel)');
        scheduleOnRN(edgeFlip, edge.flip === 1 ? 1 : -1, activeId.value);
      }
      // r14-kl: over the delete bar no auto-scroll either
      if (side !== 0 || overBar) {
        if (autoScrollEnteredAt.value !== -1) autoScrollEnteredAt.value = -1;
        return;
      }
      // Auto-Scroll nur mit dem Finger über dem Tageskörper (darüber liegen Ganztägig und Ablage, keine Scroll-Zone)
      const inGrid = py >= g.gridTop && py <= g.gridTop + g.gridHeight;
      // r14-kl (requirement 2): the bottom band sits right above the delete bar while it stands (as on the phone: viewEndAbove)
      const viewEnd = viewEndAbove(g.gridTop + g.gridHeight, barH.value > 0 ? barY.value : 0);
      // r14-gl8 (GPV4): the speed ramps up with the time at the edge (about 150 px/s at the start)
      let v = inGrid ? autoScrollVelocity(py, g.gridTop, viewEnd, isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse, isTouch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse, heldAtEdge(autoScrollEnteredAt.value, now)) : 0;
      if (v === 0) {
        if (autoArmed.value === 0) autoArmed.value = 1;
      } else if (autoArmed.value === 0) {
        // in der Zone gehoben: erst scharf, wenn der Zeiger um die Haltetoleranz tiefer zum Rand hin geht
        const deeper = v > 0 ? py - autoArmY.value : autoArmY.value - py;
        if (deeper >= GESTURE.holdToleranceMobile) autoArmed.value = 1;
        else v = 0;
      }
      const auto = autoScrollStep(autoScrollEnteredAt.value, v, now, AUTO_SCROLL.startDelayMs);
      if (autoScrollEnteredAt.value !== auto.enteredAt) autoScrollEnteredAt.value = auto.enteredAt;
      if (!auto.active) return;
      const dt = info.timeSincePreviousFrame ?? 16;
      // r14-kl: the room the content gains while the bar stands (Calendar BarRoom) counts
      const maxY = Math.max(0, g.contentHeight + (barW.value > 0 ? (g.barRoom ?? 0) : 0) - g.gridHeight);
      const next = Math.max(0, Math.min(maxY, scrollY.value + (v * dt) / 1000));
      if (next === scrollY.value) return;
      const t0 = probeWorkBegin();
      scrollY.value = next;
      scrollTo(scrollRef, 0, next, false);
      recordPoint(POINT_MOVE, px, py, next);
      hit();
      probeWorkEnd(t0);
    },
    [
      owner,
      phase,
      activeId,
      cancelRequested,
      cancelDrag,
      geometry,
      pointerX,
      aimX,
      pointerY,
      scrollY,
      hitScroll,
      hit,
      isTouch,
      edgeArmed,
      edgeArmX,
      edgeArmY,
      edgePassX,
      screenW,
      edgeSide,
      edgeEnteredAt,
      edgeLockUntil,
      edgeProgress,
      flips,
      edgeFlip,
      autoScrollEnteredAt,
      autoArmed,
      autoArmY,
      scrollRef,
      trayPack,
      trayAxis,
      trayScrollOf,
      trayScrollNext,
      trayHitScroll,
      snapKind,
      trayViewStart,
      trayViewEnd,
      trayAutoArmed,
      trayAutoArmPos,
      trayAutoAt,
      traySideRef,
      trayRowRef,
      trayStripRef,
      moreDwell,
      deleteHover,
      barY,
      barH,
      barW,
    ],
  );
  const frame = useFrameCallback(onFrame, false);
  const setFrameActive = frame.setActive;
  // r14-pr1 (R14-PR1-B1): a pointer move Gesture Handler drops in the web (the one that crosses the lifted block's box) – without
  // it the drag kept the old place, and the body scrolled on although the pointer had left the band (lostMove.web.ts)
  const lostMove = useCallback(
    (x: number, y: number) => {
      'worklet';
      if (owner.value !== 1 || !isDragActive(phase.value) || (x === pointerX.value && y === pointerY.value)) return;
      netLive();
      recordPoint(POINT_MOVE, x, y, scrollY.value);
      const t0 = probeWorkBegin();
      follow(x, y);
      hit();
      probeWorkEnd(t0);
    },
    [owner, phase, pointerX, pointerY, netLive, scrollY, follow, hit],
  );
  const setDragRuns = useLostMove({ downX, downY, onMove: lostMove });
  useAnimatedReaction(
    () => owner.value === 1 && isDragActive(phase.value),
    (on, prev) => {
      if (on === prev) return;
      scheduleOnRN(setFrameActive, on);
      scheduleOnRN(setDragRuns, on);
    },
    [setFrameActive, setDragRuns],
  );

  // Mapper des Geists (Snap-Geist, Zieltag-Wash): erste sichtbare Änderung nach einem Zielwechsel (Plan §10.1 Zeile 4)
  useAnimatedReaction(
    () => snapKind.value + '|' + snapDay.value + '|' + snapSection.value + '|' + snapTop.value,
    (v, prev) => {
      if (prev !== null && v !== prev) probeDeltasApplied();
    },
  );

  // App-Pause / Anruf → Abbruch (Plan §6.7 Nr. 7)
  useEffect(() => onPause(() => scheduleOnUI(cancelDrag)), [cancelDrag]);

  // Quelle abgebaut mitten im eigenen Drag (Tageswechsel um 00:00 verschiebt die Tage, Element gelöscht): RNGH Web schickt
  // beim Abbau eines Detektors kein Cancel (NodeManager.dropGestureHandler ruft nur onDestroy), onEnd und onFinalize
  // kämen nie, Phase und Besitz blieben stehen und isDragBusy sperrte alles. Wie Card.tsx am Board: Abbruch anfordern,
  // die Frame-Schleife räumt im nächsten Frame auf (der Ghost federt zur Quelle). Nativ kommt zusätzlich onFinalize –
  // was zuerst greift, bricht ab, das andere findet keinen aktiven Drag mehr. Ein Drop (dropping) bleibt unberührt.
  const releaseSource = useCallback(
    (itemId: Id) => {
      'worklet';
      if (ownsDrag(itemId)) cancelRequested.value = 1;
    },
    [ownsDrag, cancelRequested],
  );

  /** Wischen ohne Element (Plan §6.4 „Pfeile/Wischen“): exklusiv zum vertikalen Scroll, gesperrt während eines Drags. */
  const makeSwipe = useCallback(
    () =>
      Gesture.Pan()
        .activeOffsetX([-SWIPE_ACTIVE_PX, SWIPE_ACTIVE_PX])
        .failOffsetY([-SWIPE_FAIL_PX, SWIPE_FAIL_PX])
        .maxPointers(1)
        .onTouchesDown((_e, manager) => {
          'worklet';
          if (isDragBusy(phase.value)) manager.fail();
        })
        .onTouchesMove((_e, manager) => {
          'worklet';
          // auch nicht, während ein Element per Zug entsteht (der Finger darf dabei seitlich wandern)
          if (isDragBusy(phase.value) || createActive.value === 1) manager.fail();
        })
        .onStart(() => {
          'worklet';
          pageX.value = pageX.value; // eine laufende Feder bricht ab, der Finger übernimmt von hier
          scheduleOnRN(swipeBegan);
        })
        .onUpdate((e) => {
          'worklet';
          swipeX.value = e.translationX;
        })
        .onEnd((e, success) => {
          'worklet';
          const w = swipeWidth.value > 0 ? swipeWidth.value : 1;
          const startIdx = Math.round(-pageX.value);
          const fast = Math.abs(e.velocityX) > GESTURE.pagerFlipVelocity;
          const far = Math.abs(e.translationX) > w * GESTURE.pagerFlipFraction;
          // Wischversatz in Seiteneinheiten falten (optisch unverändert), dann federn
          pageX.value = pageX.value + swipeX.value / w;
          swipeX.value = 0;
          let target = startIdx;
          if (success && (fast || far)) {
            // nach links gewischt = vor (wie der Pager)
            const dir = (fast ? e.velocityX : e.translationX) < 0 ? 1 : -1;
            target = startIdx + dir;
            scheduleOnRN(swipeStep, dir);
          }
          const v = Math.max(-6, Math.min(6, e.velocityX / w));
          pageX.value = withSpring(-target, spring(SPRINGS.pager, v), (finished) => {
            'worklet';
            if (finished) scheduleOnRN(pageSettled, target);
          });
        }),
    [phase, swipeX, pageX, swipeWidth, swipeStep, swipeBegan, pageSettled, createActive],
  );
  /**
   * r13-gk5 (N195; SPEZ-N195 §9.1 to
   * §9.3): paging by dragging with the mouse – the date bar with the all-day row (`head`: active from 8 px sideways, failed after 16
   * px up or down first) and the free area of the day body (`body`: from 12 px sideways while under 8 px up or down; creating takes
   * a drag from 8 px up or down, so whoever reaches its threshold first wins and the other is out for this press). The track
   * follows 1 : 1 (only `transform`, no render per frame); a release pages from 120 px or 35 % of the page (the smaller) or 300
   * px/s, else the page springs back; at most one page per drag. Left button only; never from the time axis, the scrollbar, a
   * block, a button or a field, never while a drag, an edge, a creation, a menu, a card or a title is open (the press that ends
   * those does not page, as D6). Esc and a cancelled pointer spring back (GestureEscape: `ui.swiping`). The click the browser
   * still sends after it is swallowed (`consumeCreateClick`). The shift comes from the last onUpdate, never from the end event
   * (RNGH Web loses the movement outside the element). Web only (the mouse exists there): the callbacks run on the JS thread
   * and read the DOM at the press.
   */
  const makeMouseSwipe = useCallback(
    (where: 'head' | 'body') => {
      const activeX = where === 'head' ? GESTURE.mouseSwipeHeadX : GESTURE.mouseSwipeBodyX;
      const failY = where === 'head' ? GESTURE.mouseSwipeHeadFailY : GESTURE.mouseSwipeBodyFailY;
      // the way and the pointer's velocity from its own moves (px/s over the last move, at least 8 ms apart): RNGH Web's velocity
      // lags behind a short, fast drag (measured: 80 px in three moves gave no flip)
      const last = { tx: 0, vx: 0, at: 0, live: false, prevTx: 0, prevAt: 0 };
      const stopWheel = (e: Event) => e.preventDefault();
      const end = (commitIt: boolean) => {
        if (!last.live) return;
        last.live = false;
        const w = swipeWidth.value > 0 ? swipeWidth.value : 1;
        const startIdx = Math.round(-pageX.value);
        // the velocity of the last move: a pointer resting before the release (no move for 80 ms) has none
        const vx = performance.now() - last.at > SWIPE_REST_MS ? 0 : last.vx;
        const far = Math.abs(last.tx) >= Math.min(GESTURE.pagerFlipDistanceMouse, w * GESTURE.pagerFlipFraction);
        const fast = Math.abs(vx) > GESTURE.pagerFlipVelocity && Math.sign(vx) === Math.sign(last.tx);
        pageX.value = pageX.value + swipeX.value / w;
        swipeX.value = 0;
        let target = startIdx;
        if (commitIt && last.tx !== 0 && (far || fast)) {
          // dragged to the left = forward (as the pager)
          const dir = last.tx < 0 ? 1 : -1;
          target = startIdx + dir;
          swipeStep(dir);
        }
        const v = commitIt ? Math.max(-6, Math.min(6, vx / w)) : 0;
        pageX.value = withSpring(-target, spring(SPRINGS.pager, v), (finished) => {
          'worklet';
          if (finished) scheduleOnRN(pageSettled, target);
        });
      };
      return Gesture.Pan()
        .runOnJS(true)
        .maxPointers(1)
        .mouseButton(MouseButton.LEFT)
        .activeOffsetX([-activeX, activeX])
        .failOffsetY([-failY, failY])
        .onTouchesDown((e, manager) => {
          const t = e.allTouches[0];
          if (isDragBusy(phase.value) || createActive.value === 1 || resizeActive.value === 1 || blockingLayerOpen() || !t || !mouseSwipeAllowed(t.absoluteX, t.absoluteY, geometry.value)) manager.fail();
        })
        .onTouchesMove((_e, manager) => {
          if (isDragBusy(phase.value) || createActive.value === 1 || resizeActive.value === 1) manager.fail();
        })
        .onStart(() => {
          pageX.value = pageX.value; // a running spring stops, the pointer takes over from here
          swipeBegan();
          last.tx = 0;
          last.vx = 0;
          last.at = performance.now();
          last.prevTx = 0;
          last.prevAt = last.at;
          last.live = true;
          swipeEnd.current = () => end(false);
          createClickGuard.current = { active: true, until: 0 };
          ui.setState({ swiping: true, hoverMuted: true });
          setSwipeCursor(true);
          window.addEventListener('wheel', stopWheel, { passive: false });
        })
        .onUpdate((e) => {
          if (!last.live) return;
          const now = performance.now();
          const dt = now - last.prevAt;
          const own = dt >= 8 ? ((e.translationX - last.prevTx) * 1000) / dt : last.vx;
          // the faster of the two estimates in the drag's direction (RNGH's tracker smooths over a longer window)
          last.vx = Math.abs(own) > Math.abs(e.velocityX) ? own : e.velocityX;
          if (dt >= 8) {
            last.prevTx = e.translationX;
            last.prevAt = now;
          }
          last.tx = e.translationX;
          last.at = now;
          swipeX.value = e.translationX;
        })
        .onEnd((_e, success) => end(success))
        .onFinalize(() => {
          end(false);
          swipeEnd.current = null;
          window.removeEventListener('wheel', stopWheel);
          setSwipeCursor(false);
          const guard = createClickGuard.current;
          if (guard.active) guard.until = performance.now() + CREATE_CLICK_GUARD_MS;
          guard.active = false;
          if (ui.getState().swiping) ui.setState({ swiping: false, hoverMuted: false });
        });
    },
    [phase, swipeX, pageX, swipeWidth, swipeStep, swipeBegan, pageSettled, createActive, resizeActive, geometry, ui],
  );
  const swipeHead = useMemo(() => (mode === 'mouse' ? makeMouseSwipe('head') : makeSwipe()), [mode, makeSwipe, makeMouseSwipe]);
  const swipeBody = useMemo(() => (mode === 'mouse' ? makeMouseSwipe('body') : makeSwipe()), [mode, makeSwipe, makeMouseSwipe]);

  const makeDragGesture = useCallback(
    (itemId: Id, ref: AnimatedRef<Animated.View>, durationMin: number, source: DragSource, textZone?: SharedValue<TitleZone | null>, overhang = false) => {
      const pan = Gesture.Pan().maxPointers(1);
      if (mode === 'touch') {
        // Halten trennt Scroll und Drag (Plan §6.7 Nr. 1); gehoben blockiert der Pan Scroll und Wischen. The hold comes last
        // (r14-gf2: liftAfterHold, the shared hold gesture)
        const blocked: GestureType[] = [scrollNative, trayNative];
        if (swipeHead) blocked.push(swipeHead);
        if (swipeBody) blocked.push(swipeBody);
        pan.blocksExternalGesture(...blocked);
      } else if (mode === 'mouse') pan.minDistance(GESTURE.mouseMinDistance).mouseButton(MouseButton.LEFT).activeCursor('grabbing');
      // r14-ks (E22, N236, ADR 0024): in the mobile web the whole block or chip lifts after the hold (until then a grip from
      // 2 px) – a swipe before it scrolls or pages (the pan fails beyond 15 px), a stylus lifts from 4 px
      const stylusLift = mode === 'grip';
      // r14-gf3 (E1): only a lift of the mouse let go in place is a click
      const mouse = mode === 'mouse';
      const built = pan
        .onTouchesDown((e, manager) => {
          'worklet';
          // r14-gf2: a lift whose finger left without an end is stale – this press ends it (the net); the press goes on as any
          // press while a drag springs home
          if (netStaleOnPress()) cancelStale();
          // r13-u4 (U-E8): the title of a new block writes and the press is exactly on its text – the text's, not the block's
          const zone = textZone ? textZone.value : null;
          const t = e.numberOfTouches === 1 ? e.allTouches[0] : undefined;
          if (t && overhang) {
            // R14-TZ-B2: the sheet's gesture takes only what lies outside the block's own box; the zone counts from the block
            const m = measure(ref);
            const x = m ? t.absoluteX - m.pageX : 0;
            const y = m ? t.absoluteY - m.pageY : 0;
            if (!m || (x >= 0 && x <= m.width && y >= 0 && y <= m.height) || (zone && onTitleText(zone, x, y))) {
              manager.fail();
              return;
            }
          } else if (t && zone && onTitleText(zone, t.x, t.y)) {
            manager.fail();
            return;
          }
          // fremde Handler während eines Drags gar nicht erst aktiv werden lassen; zweiter Finger = Abbruch. Bloßes
          // Drücken (pressing, z. B. ein Board darunter im Stack) ist kein laufender Drag.
          if (!isDragBusy(phase.value)) return;
          if (activeId.value !== itemId || e.numberOfTouches > 1) manager.fail();
        })
        .onTouchesMove((e, manager) => {
          'worklet';
          // r14-ks: a stylus (Pencil) in the mobile web lifts like the mouse without the hold – from 4 px (before the pan's fail at
          // 15 px), as on the board's card
          if (stylusLift && e.pointerType === PointerType.STYLUS && downId.value === itemId && !isDragBusy(phase.value)) {
            const s = e.allTouches[0];
            if (s) {
              const dx = s.absoluteX - downX.value;
              const dy = s.absoluteY - downY.value;
              if (dx * dx + dy * dy >= GESTURE.mouseMinDistance * GESTURE.mouseMinDistance) manager.activate();
            }
            return;
          }
          // Bewegungen, die onUpdate nicht meldet (Web: Zeiger außerhalb des Kasterls), zählen trotzdem. Nativ kommt jede
          // Bewegung zuerst hier an: dann trägt dieser Durchgang die Arbeit (Zielwechsel inklusive) und wird gemessen
          if (!ownsDrag(itemId)) return;
          netLive();
          const p = e.allTouches[0];
          if (!p || (p.absoluteX === pointerX.value && p.absoluteY === pointerY.value)) return;
          recordPoint(POINT_MOVE, p.absoluteX, p.absoluteY, scrollY.value);
          const t0 = probeWorkBegin();
          follow(p.absoluteX, p.absoluteY);
          hit();
          probeWorkEnd(t0);
        })
        .onTouchesUp((e) => {
          'worklet';
          // Loslass-Position (kommt vor onEnd): das Ziel steht, bevor onEnd es übernimmt
          if (!ownsDrag(itemId) || e.numberOfTouches !== 0) return;
          // r14-gf2: the finger left – the end follows at once; if it does not, the net cancels after its grace
          netGone();
          const p = e.changedTouches[0];
          if (!p || (p.absoluteX === pointerX.value && p.absoluteY === pointerY.value)) return;
          recordPoint(POINT_MOVE, p.absoluteX, p.absoluteY, scrollY.value);
          follow(p.absoluteX, p.absoluteY);
          hit();
        })
        .onTouchesCancelled(() => {
          'worklet';
          // r14-gf2: natively also what a failed recognizer sends when iOS resets it at the end of the touch sequence – for a lift
          // without an end the only sign that the finger left
          if (ownsDrag(itemId)) netGone();
        })
        .onBegin((e) => {
          'worklet';
          // Pointer-Down immer merken, auch während eine Landung federt: der Griff-Offset beim Lift bezieht sich auf diesen
          // Startpunkt (nicht auf die Aktivierung); sonst rechnete ein Wiedergreifen mit dem alten Down-Punkt. `downId` sagt,
          // wessen Punkt es ist (ein zweiter Finger auf einem anderen Element überschreibt ihn, siehe onStart).
          downX.value = e.absoluteX;
          downY.value = e.absoluteY;
          downId.value = itemId;
          travel.value = 0;
          if (isDragBusy(phase.value)) return; // ein Drag läuft oder federt: dessen Aufnahme nicht stören
          recordPoint(POINT_DOWN, e.absoluteX, e.absoluteY, scrollY.value);
        })
        .onStart((e) => {
          'worklet';
          if (isDragBusy(phase.value)) return;
          // Der letzte Pointer-Down gehört einem anderen Element (zweiter Finger während der Haltezeit): downX/downY gälten
          // hier nicht, der Griff-Offset käme vom fremden Finger – kein Lift; das andere Element hebt mit seinem eigenen Punkt
          if (downId.value !== itemId) return;
          const m = measure(ref);
          if (!m) return;
          geometry.value = { ...geometry.value, durationMin };
          const g = geometry.value;
          owner.value = 1;
          activeId.value = itemId;
          ghostW.value = Math.max(120, Math.min(m.width, g.columnWidth - 4));
          ghostH.value = m.height;
          ghostHomeX.value = m.pageX;
          ghostHomeY.value = m.pageY;
          // R13-KD3-B3/B8: x held in the item (the grip of a wide sheet lies beside it) – the offset stays for the whole drag
          const inX = Math.min(Math.max(downX.value, m.pageX), m.pageX + m.width - 1);
          grabShiftX.value = downX.value - inX;
          // R14-TZ-B2: pressed below the block on its title sheet, the target is hit in the block too (as with x), not under the finger
          const inY = overhang ? Math.min(Math.max(downY.value, m.pageY), m.pageY + m.height - 1) : downY.value;
          grabShiftY.value = downY.value - inY;
          // Griffpunkt im Ghost halten, auch wenn der Ghost schmaler ist als ein breiter Ablage-Chip
          grabX.value = Math.min(inX - m.pageX, ghostW.value - 8);
          grabY.value = downY.value - m.pageY;
          cancelRequested.value = 0;
          pointerX.value = e.absoluteX;
          pointerY.value = e.absoluteY;
          travel.value = farthestTravel(travel.value, e.absoluteX - downX.value, e.absoluteY - downY.value);
          // r14-mt (E26): the lift point and the item's place at the lift (a drawer that glides away brings it back there)
          liftX.value = e.absoluteX;
          liftY.value = e.absoluteY;
          liftTravel.value = 0;
          liftRect.value = { x: m.pageX, y: m.pageY, width: m.width, height: m.height };
          drawerLeft.value = 0;
          aimX.value = e.absoluteX - grabShiftX.value;
          ghostX.value = aimX.value - grabX.value;
          ghostY.value = e.absoluteY - grabY.value;
          // Ziel = Quelle: Treffer an der Pointer-Down-Stelle ohne Vorziel, Box-Oberkante = Oberkante des Elements
          // (downY − grabY). So gilt die angezeigte Lage als Ausgangsstelle: Stufe 3 im Band = dieser Abschnitt,
          // Stufe 2 im Stundenraster = Bandbeginn, 09:05 bei 15-min-Raster = 09:00.
          const start = calendarTarget(g, inX, inY, m.pageY, scrollY.value, NO_CALENDAR_TARGET, tunedHysteresis(), tunedDeadzone());
          home.value = start;
          // before applyTarget: the starting point shows no landing place (flips of an earlier drag would)
          flips.value = 0;
          applyTarget(g, start);
          // r14-ka2: a block lifted beside the open drawer – the drawer makes room at once (a chip in it waits for leaving it)
          if (g.drawerShown === 1 && !inDrawer(g, inX, inY)) drawerAway();
          hitScroll.value = scrollY.value;
          edgeSide.value = 0;
          edgeEnteredAt.value = -1;
          edgeProgress.value = 0;
          edgeLockUntil.value = 0;
          edgeArmed.value = 0;
          // where the finger went down (the pan may activate only after it has moved: the press is the first reference, r13-k5) –
          // R13-KD3-B8: in the item (the aimed point)
          edgeArmX.value = inX;
          edgeArmY.value = downY.value;
          edgePassX.value = inX;
          autoScrollEnteredAt.value = -1;
          autoArmed.value = 0;
          autoArmY.value = e.absoluteY;
          scrollAtLift.value = scrollY.value;
          sourceInGrid.value = source.kind === CAL_RANGE || source.kind === CAL_TIME ? 1 : 0;
          lockFrom.value = source.lock ? source.lock.from : '';
          lockTo.value = source.lock ? source.lock.to : '';
          lockAllDay.value = source.lock && !source.lock.allDay ? 0 : 1;
          lockedOut.value = 0;
          moreKey.value = -1;
          // r14-kl: the delete bar's window rectangle (fixed during the drag) – unmeasured, the calendar has no delete target; the
          // „+“ turns into the bar once per drag, the ghost is fully opaque
          const bar = deleteBarRef ? measure(deleteBarRef) : null;
          barX.value = bar ? bar.pageX : 0;
          barY.value = bar ? bar.pageY : 0;
          barW.value = bar ? bar.width : 0;
          barH.value = bar ? bar.height : 0;
          vanish.value = 0;
          ghostOpacity.value = 1;
          ghostHover.value = 0;
          ghostHoverDy.value = 0;
          ghostHoverDx.value = 0;
          deleteHover.value = -1;
          deleteCell.value = barW.value > 0 ? 0 : -1;
          deleteAsks.value = source.asks ? 1 : 0;
          // r13-kd6a/r13-kd6b: an item with a published pack sorts in its group (useSortDrag trayLift)
          trayLift(source.tray, m.pageX, m.pageY, e.absoluteX, e.absoluteY);
          phase.value = PHASE_LIFTED;
          netLifted();
          // gehoben steht der Ghost gerade, bis die erste Bewegung neigt (keine Restneigung eines abgebrochenen Drags)
          tilt.value = 0;
          scale.value = withSpring(GESTURE.liftScale, spring(SPRINGS.lift));
          shadow.value = withSpring(1, spring(SPRINGS.lift));
          probeDragStart('calendar');
          recordBegin({
            view: 'calendar',
            geometry: {
              dayCount: g.dayCount,
              columnWidth: g.columnWidth,
              gridLeft: g.gridLeft,
              gridTop: g.gridTop,
              gridHeight: g.gridHeight,
              allDayTop: g.allDayTop,
              allDayHeight: g.allDayHeight,
              trayTop: g.trayTop,
              trayHeight: g.trayHeight,
              timeRangesEnabled: g.timeRangesEnabled,
              sectionTops: g.sectionTops.slice(),
              sectionHeights: g.sectionHeights.slice(),
              sectionCount: g.sectionCount,
              pxPerMin: g.pxPerMin,
              snapMinutes: g.snapMinutes,
              durationMin: g.durationMin,
              hitPoint: 'finger',
              scrollY: scrollY.value,
              grabX: grabX.value,
              grabY: grabY.value,
              ghostW: ghostW.value,
              ghostH: ghostH.value,
              start: { kind: start.kind, day: start.day, section: start.section, startMin: start.startMin },
            },
            params: { hysteresisPx: tunedHysteresis(), deadzonePx: tunedDeadzone() },
          });
          scheduleOnRN(liftGhost, itemId);
          // Label der Ausgangsstelle sofort (nach liftGhost, das es leert); r13-kd6a: a sorting chip over the tray stays (0)
          const startSection = start.kind === CAL_TRAY ? (trayPack.value !== null ? 0 : -1) : start.section;
          if (start.kind !== CAL_NONE) scheduleOnRN(label, start.kind, start.day, startSection, start.startMin, start.startMin + g.durationMin);
          scheduleOnRN(haptics.light);
        })
        .onUpdate((e) => {
          'worklet';
          if (!ownsDrag(itemId)) return;
          netLive();
          tilt.value = withSpring(tiltDeg(e.velocityX), spring(SPRINGS.tilt));
          // Nativ meldet RNGH dieselbe Bewegung zuerst als Touch (onTouchesMove hat sie schon aufgezeichnet, verfolgt und
          // getroffen), dann als Update: gleiche Lage → nicht noch einmal (sonst stünde jeder Punkt doppelt in der Aufnahme,
          // und die Sonde mäße nur den wirkungslosen zweiten Durchgang). Im Web kommt onUpdate zuerst, dort greift der
          // Guard in onTouchesMove. Wie useMobileDrag.
          if (e.absoluteX === pointerX.value && e.absoluteY === pointerY.value) return;
          recordPoint(POINT_MOVE, e.absoluteX, e.absoluteY, scrollY.value);
          const t0 = probeWorkBegin();
          follow(e.absoluteX, e.absoluteY);
          hit();
          probeWorkEnd(t0);
        })
        .onEnd((e, success) => {
          'worklet';
          if (!ownsDrag(itemId)) return;
          // Ziel = letzter Treffer (kein Neu-Treffen aus e.absoluteX/Y, siehe Kopfkommentar)
          recordPoint(POINT_UP, pointerX.value, pointerY.value, scrollY.value);
          if (!success) {
            // zweiter Finger, System-Abbruch: nie als Drop speichern
            cancelDrag();
            return;
          }
          // r14-kl: released over the delete bar (the last hit, never anew from e.absoluteX/Y). A series element springs home and the
          // calendar asks (requirement 4); everything else is deleted while the ghost vanishes into the bar – the bar keeps its hover
          // until the ghost is gone
          if (deleteHover.value >= 0) {
            if (deleteAsks.value === 1) {
              cancelDrag();
              scheduleOnRN(deleteAskJs, itemId);
              return;
            }
            probeDragEnd(0, true);
            phase.value = PHASE_DROPPING;
            vanish.value = VANISH_RUNNING;
            trayRelease();
            scheduleOnRN(deleteJs, itemId);
            vanishIntoBar(e.velocityX, e.velocityY);
            return;
          }
          // the bar turns back into „+“ with the release
          deleteCell.value = -1;
          const g = geometry.value;
          const kind = snapKind.value;
          const day = snapDay.value;
          const section = snapSection.value;
          const startMin = snapStartMin.value;
          const hasDay = day >= 0 && day < g.dayCount;
          const rangeId = kind === CAL_RANGE && section >= 0 && section < g.sectionIds.length ? g.sectionIds[section] : '';
          // r13-kd6a/r13-kd6b: let go in its own group at another slot than its own it sorts there (the shown slot, never a new hit);
          // inserted into a section at the index shown – both keep their offsets until the data has rendered (trayPending)
          const { move, at } = sortDrop();
          const sorted = move !== null;
          let intent: CalendarDropIntent | null = null;
          if (kind === CAL_TRAY) intent = move ? { kind: 'tray', itemId, sort: move } : { kind: 'tray', itemId };
          else if (kind === CAL_ALL_DAY && hasDay) intent = move ? { kind: 'day', itemId, day, sort: move } : { kind: 'day', itemId, day };
          else if (kind === CAL_RANGE && hasDay && rangeId) intent = move ? { kind: 'range', itemId, day, timeRangeId: rangeId, sort: move } : at >= 0 ? { kind: 'range', itemId, day, timeRangeId: rangeId, at } : { kind: 'range', itemId, day, timeRangeId: rangeId };
          else if (kind === CAL_TIME && hasDay && startMin >= 0) intent = { kind: 'time', itemId, day, startMin };
          // Ausgangsstelle = Ziel beim Lift (angezeigte Lage); nach einem Blättern ist es nie dieselbe Stelle. Die Ablage
          // hängt nicht am Tag: ein Ablage-Chip zurück in die Ablage ist ein Leerdrop, außer er sortiert (r13-kd6a).
          const atHome = flips.value === 0 && sameCalendarTarget({ kind, day, section, startMin }, home.value);
          const same = sorted ? false : kind === CAL_TRAY ? source.kind === CAL_TRAY : atHome;
          // r14-mt (E26, N235): a lift of a hold let go without a move since the lift – the item stays at its place (a drawer
          // that glided away comes back with it, KA2 requirement 4) and its menu opens at it; a stylus of the mobile web lifts by
          // moving, like the mouse, and opens none
          const held = mode === 'touch' || (stylusLift && e.pointerType !== PointerType.STYLUS);
          const still = farthestTravel(liftTravel.value, pointerX.value - liftX.value, pointerY.value - liftY.value);
          const menu = !sorted && liftReleaseOpensMenu(held, flips.value === 0 && (same || drawerLeft.value === 1), still);
          // Loslassen an der Ausgangsstelle: kein Patch, kein Undo-Eintrag, keine Haptik
          const doCommit = intent !== null && !same && !menu;
          probeDragEnd(classifyGesture('calendar', { weekChanged: false, columnChanged: false, calendarKind: kind }) ?? 0, doCommit, kind);
          phase.value = PHASE_DROPPING;
          if (doCommit && intent) {
            scheduleOnRN(commit, intent);
            scheduleOnRN(haptics.success);
          } else if (flips.value === 0) {
            // Mit der Maus gehoben und nicht bewegt: ein langsamer Klick – Auswahl statt stillem Leerdrop. Am Touch (r14-gf3, E1,
            // N215-3) ist Loslassen ohne Ziel nach dem Halten ein Abbruch: nichts wird gewählt, keine Karte. R14-NA-B2: der weiteste
            // Weg vom Druckpunkt zählt, nicht der Loslasspunkt (hin und zurück ist ein Zug)
            const moved = farthestTravel(travel.value, pointerX.value - downX.value, pointerY.value - downY.value);
            if (liftReleaseTaps(mouse, true, moved, TAP_SLOP_PX)) scheduleOnRN(tapSelect, itemId);
          }
          // Leerdrop oder kein gültiges Ziel (veralteter Tag, Abschnitt ohne Id): zurück an die Quelle statt in die
          // Snap-Lage (gepackte Spalte, Listenplatz im Abschnitt); nach dem Blättern blendet settle an Ort und Stelle aus
          if (intent === null && lockedOut.value !== 0 && !menu) scheduleOnRN(lockedDrop, itemId, lockedOut.value);
          if (intent === null || (same && flips.value === 0) || menu) resetTarget();
          if (menu) {
            const r = liftRect.value;
            if (drawerLeft.value === 1) {
              // home to where it lifted: the drawer comes back with it (drawerAway had sent a chip's way home to the tray's head)
              ghostHomeX.value = r.x;
              ghostHomeY.value = r.y;
              scheduleOnRN(drawerBackJs);
              scheduleOnRN(holdMenuJs, itemId, r.x, r.y, r.width, r.height);
            } else {
              // its own place now (the source stays mounted there while the ghost springs onto it)
              const m = measure(ref);
              if (m && m.width > 0) scheduleOnRN(holdMenuJs, itemId, m.pageX, m.pageY, m.width, m.height);
              else scheduleOnRN(holdMenuJs, itemId, r.x, r.y, r.width, r.height);
            }
          }
          // r13-kd6a: a sort lands on its landing place (settle reads the pack before trayRelease ends the sorting); otherwise the
          // items spring back with the ghost
          settle(e.velocityX, e.velocityY);
          trayRelease();
        })
        .onFinalize((e) => {
          'worklet';
          if (ownsDrag(itemId)) {
            recordPoint(POINT_CANCEL, e.absoluteX, e.absoluteY);
            cancelDrag();
          }
          if (activeId.value === itemId) probeDragEnd(0);
          // nur der eigene Handler beendet die Aufnahme (ein abgewiesener fremder Handler darf sie nicht abschneiden)
          if (activeId.value === '' || activeId.value === itemId) recordEnd();
        });
      // r14-gf2 (GF2 requirement 2): natively the shared hold gesture lifts (a LongPress) and hands the moves to this pan; in the
      // mobile web Gesture Handler's own hold (r14-ks)
      return mode === 'mouse' ? built : liftAfterHold(built, holdMs, 'calendar-block');
    },
    [
      netStaleOnPress,
      cancelStale,
      netLifted,
      netLive,
      netGone,
      phase,
      activeId,
      downX,
      downY,
      downId,
      pointerX,
      pointerY,
      travel,
      grabX,
      grabY,
      ghostX,
      ghostY,
      ghostW,
      ghostH,
      ghostHomeX,
      ghostHomeY,
      scale,
      tilt,
      shadow,
      edgeSide,
      edgeEnteredAt,
      edgeProgress,
      autoScrollEnteredAt,
      cancelRequested,
      mode,
      holdMs,
      scrollNative,
      trayNative,
      swipeHead,
      swipeBody,
      scrollY,
      geometry,
      owner,
      flips,
      edgeLockUntil,
      edgeArmed,
      edgeArmX,
      edgeArmY,
      edgePassX,
      autoArmed,
      autoArmY,
      scrollAtLift,
      sourceInGrid,
      grabShiftX,
      grabShiftY,
      aimX,
      moreKey,
      home,
      hitScroll,
      snapKind,
      snapDay,
      snapSection,
      snapStartMin,
      ownsDrag,
      follow,
      hit,
      applyTarget,
      resetTarget,
      settle,
      cancelDrag,
      commit,
      tapSelect,
      label,
      liftGhost,
      lockFrom,
      lockTo,
      lockAllDay,
      lockedOut,
      lockedDrop,
      trayPack,
      trayLift,
      sortDrop,
      trayRelease,
      deleteBarRef,
      barX,
      barY,
      barW,
      barH,
      vanish,
      ghostOpacity,
      ghostHover,
      ghostHoverDy,
      ghostHoverDx,
      deleteHover,
      deleteCell,
      deleteAsks,
      deleteJs,
      deleteAskJs,
      vanishIntoBar,
      drawerAway,
      liftX,
      liftY,
      liftTravel,
      liftRect,
      drawerLeft,
      drawerBackJs,
      holdMenuJs,
    ],
  );

  /**
   * The edge's live value from the pointer travel and the scroll since the start (r13-kd2): snapped, written and reported only
   * when it changes (one render of the block per snap step). Nach Esc (KAL-12) bleibt der Block beim alten Wert.
   */
  const resizeMove = useCallback(() => {
    'worklet';
    if (resizeActive.value !== 1 || resizeCancel.value === 1) return;
    const g = geometry.value;
    const ppm = g.pxPerMin > 0 ? g.pxPerMin : 1;
    resizeLastScroll.value = scrollY.value;
    const raw = resizeOriginal.value + (resizePointerY.value - resizeDownY.value + scrollY.value - resizeScroll0.value) / ppm;
    const next = resizeEnd.value === 1 ? snapResizeEnd(raw, resizeOther.value, g.snapMinutes, MIN_DURATION_MIN) : snapResizeStart(raw, resizeOther.value, g.snapMinutes, MIN_DURATION_MIN);
    if (next === resizeValue.value) return;
    resizeValue.value = next;
    scheduleOnRN(resizeLiveJs, next);
  }, [resizeActive, resizeCancel, geometry, scrollY, resizeLastScroll, resizeOriginal, resizePointerY, resizeDownY, resizeScroll0, resizeEnd, resizeOther, resizeValue, resizeLiveJs]);

  // r13-kd2 (KV-16, CAL-25): Rand-Verweilen beim Kantenziehen wie beim Block-Drag – a pointer in the zone at the top or bottom of the
  // day body scrolls it and the edge grows with it; armed like the drag once the pointer was outside the zone since the start or
  // goes deeper into it. Runs only while an edge is dragged (no frame loop otherwise); catches the wheel at a resting mouse too.
  const onResizeFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      if (resizeActive.value !== 1 || resizeCancel.value === 1) return;
      const g = geometry.value;
      const py = resizePointerY.value;
      const inGrid = py >= g.gridTop && py <= g.gridTop + g.gridHeight;
      let v = inGrid ? autoScrollVelocity(py, g.gridTop, g.gridTop + g.gridHeight, isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse, isTouch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse, heldAtEdge(resizeAutoAt.value, info.timestamp)) : 0;
      if (v === 0) {
        if (resizeAutoArmed.value === 0) resizeAutoArmed.value = 1;
      } else if (resizeAutoArmed.value === 0) {
        const deeper = v > 0 ? py - resizeArmY.value : resizeArmY.value - py;
        if (deeper >= GESTURE.holdToleranceMobile) resizeAutoArmed.value = 1;
        else v = 0;
      }
      const auto = autoScrollStep(resizeAutoAt.value, v, info.timestamp, AUTO_SCROLL.startDelayMs);
      if (resizeAutoAt.value !== auto.enteredAt) resizeAutoAt.value = auto.enteredAt;
      if (auto.active) {
        const dt = info.timeSincePreviousFrame ?? 16;
        const maxY = Math.max(0, g.contentHeight - g.gridHeight);
        const next = Math.max(0, Math.min(maxY, scrollY.value + (v * dt) / 1000));
        if (next !== scrollY.value) {
          const t0 = probeWorkBegin();
          scrollY.value = next;
          scrollTo(scrollRef, 0, next, false);
          resizeMove();
          probeWorkEnd(t0);
          return;
        }
      }
      // the content moved under the resting pointer (wheel): the edge follows
      if (scrollY.value !== resizeLastScroll.value) resizeMove();
    },
    [resizeActive, resizeCancel, geometry, resizePointerY, isTouch, resizeAutoArmed, resizeArmY, resizeAutoAt, scrollY, scrollRef, resizeLastScroll, resizeMove],
  );
  const resizeFrame = useFrameCallback(onResizeFrame, false);
  const setResizeFrameActive = resizeFrame.setActive;
  useAnimatedReaction(
    () => resizeActive.value === 1,
    (on, prev) => {
      if (on !== prev) scheduleOnRN(setResizeFrameActive, on);
    },
    [setResizeFrameActive],
  );

  /**
   * Extended-Griff (Plan §6.4): oberen bzw. unteren Rand im Raster ziehen; live über onLive, Commit über onCommit. `itemId` names the
   * block: a new gesture object of the same grip takes up its running drag (resizeKey, resizeHeld).
   */
  const makeResizeGesture = useCallback(
    (
      itemId: Id,
      edge: ResizeEdge,
      startMin: number,
      endMin: number,
      onLive: (edge: ResizeEdge, min: number | null) => void,
      onCommit: (edge: ResizeEdge, min: number) => void,
      onHeld?: (held: boolean) => void,
    ) => {
      const original = edge === 'end' ? endMin : startMin;
      const other = edge === 'end' ? startMin : endMin;
      const isEnd = edge === 'end' ? 1 : 0;
      const key = `${itemId}|${edge}`;
      // Anfang und Ende des Zugs (JS): Esc-Ebene an bzw. ab, Rücksetzer für Esc – je Zug genau ein Zustandswechsel, kein Render je Frame.
      // `token` kennzeichnet diesen Griff: nur er räumt beim Abbau seinen eigenen Zug auf (releaseGesture)
      const token = {};
      const began = () => {
        optsRef.current.onGestureStart?.('edge');
        resizeOwner.current = token;
        resizeRevert.current = () => onLive(edge, null);
        resizeLive.current = (min) => onLive(edge, min);
        ui.setState({ resizing: true });
      };
      const ended = () => {
        if (resizeOwner.current === token) {
          resizeOwner.current = null;
          resizeLive.current = null;
        }
        resizeRevert.current = null;
        ui.setState({ resizing: false });
      };
      /** The pointer of this grip's running drag (or of the drag a new gesture object of it takes up after a release). */
      const track = (y: number) => {
        'worklet';
        if (resizeKey.value !== key) return;
        if (resizeActive.value !== 1) {
          // a new gesture object of this grip carries on the held drag (its release only held it)
          if (resizeHeld.value !== 1) return;
          resizeHeld.value = 0;
          resizeActive.value = 1;
          scheduleOnRN(began);
        }
        if (y === resizePointerY.value) return;
        resizePointerY.value = y;
        resizeMove();
      };
      const pan = Gesture.Pan().maxPointers(1).minDistance(2);
      if (mode === 'touch') pan.blocksExternalGesture(scrollNative);
      else if (mode === 'mouse') pan.mouseButton(MouseButton.LEFT);
      pan
        .onTouchesDown((_e, manager) => {
          'worklet';
          if (isDragBusy(phase.value) || createActive.value === 1) manager.fail();
        })
        .onBegin((e) => {
          'worklet';
          // der Block hält seine Griffe, solange ein Druck auf ihnen liegt (Auswahlverlust im pointerdown, DayColumn)
          if (onHeld) scheduleOnRN(onHeld, true);
          // r13-kd2: one edge drag at a time – its state is shared (resizeMove); a press on another grip meanwhile leaves it alone; a
          // new press ends a held drag that no gesture took up
          if (resizeActive.value !== 1) {
            resizeDownY.value = e.absoluteY;
            resizeHeld.value = 0;
          }
        })
        .onStart((e) => {
          'worklet';
          if (resizeActive.value === 1) return;
          resizeKey.value = key;
          resizeHeld.value = 0;
          resizeEnd.value = isEnd;
          resizeOriginal.value = original;
          resizeOther.value = other;
          resizeValue.value = original;
          resizePointerY.value = e.absoluteY;
          resizeScroll0.value = scrollY.value;
          resizeLastScroll.value = scrollY.value;
          resizeAutoAt.value = -1;
          resizeAutoArmed.value = 0;
          resizeArmY.value = e.absoluteY;
          resizeCancel.value = 0;
          resizeActive.value = 1;
          scheduleOnRN(began);
          resizeMove();
        })
        .onUpdate((e) => {
          'worklet';
          track(e.absoluteY);
        })
        // moves that onUpdate does not report (web: the finger has left the 44-px zone) count too, like the block drag
        .onTouchesMove((e) => {
          'worklet';
          const p = e.allTouches[0];
          if (p) track(p.absoluteY);
        })
        .onTouchesUp((e) => {
          'worklet';
          const p = e.changedTouches[0];
          if (p && e.numberOfTouches === 0) track(p.absoluteY);
        })
        .onEnd((_e, success) => {
          'worklet';
          if (resizeKey.value !== key || (resizeActive.value !== 1 && resizeHeld.value !== 1)) return;
          // Abbruch (auch Esc), unverändert: Live-Wert verwerfen; sonst speichern (der Block räumt danach selbst auf)
          if (success && resizeCancel.value === 0 && resizeValue.value !== original) scheduleOnRN(onCommit, edge, resizeValue.value);
          else scheduleOnRN(onLive, edge, null);
        })
        .onFinalize(() => {
          'worklet';
          if (onHeld) scheduleOnRN(onHeld, false);
          // nur ein begonnener Zug räumt auf (ein Druck ohne 2 px Bewegung kommt ohne onStart hierher)
          if (resizeKey.value !== key || (resizeActive.value !== 1 && resizeHeld.value !== 1)) return;
          const was = resizeActive.value;
          resizeKey.value = '';
          resizeHeld.value = 0;
          resizeActive.value = 0;
          resizeCancel.value = 0;
          if (was === 1) scheduleOnRN(ended);
        });
      // Abbau mitten im Zug (RNGH Web: kein onFinalize): Esc-Ebene ab, der Zug ruht – nur, wenn dieser Griff gerade zieht; ein neues
      // Gesten-Objekt desselben Griffs nimmt ihn mit dem nächsten Ereignis wieder auf, sonst bleibt er ohne Wirkung liegen
      gestureRelease.current.set(pan, () => {
        if (resizeOwner.current !== token) return;
        scheduleOnUI(resizeHold);
        ended();
      });
      return pan;
    },
    [
      phase,
      createActive,
      mode,
      scrollNative,
      scrollY,
      resizeActive,
      resizeCancel,
      resizeEnd,
      resizeOriginal,
      resizeOther,
      resizeValue,
      resizeDownY,
      resizePointerY,
      resizeScroll0,
      resizeLastScroll,
      resizeAutoAt,
      resizeAutoArmed,
      resizeArmY,
      resizeKey,
      resizeHeld,
      resizeHold,
      resizeMove,
      ui,
    ],
  );

  // ── Anlegen per Zug (KAL-06) ──

  const createBegan = useCallback(() => {
    createClickGuard.current = { active: true, until: 0 };
    ui.setState({ creating: true });
  }, [ui]);
  const createEnded = useCallback(() => {
    const guard = createClickGuard.current;
    if (guard.active) {
      guard.active = false;
      guard.until = performance.now() + CREATE_CLICK_GUARD_MS;
    }
    ui.setState({ creating: false, createLabel: NO_CREATE_LABEL });
  }, [ui]);
  const consumeCreateClick = useCallback(() => {
    const guard = createClickGuard.current;
    if (!guard.active && performance.now() >= guard.until) return false;
    guard.active = false;
    guard.until = 0;
    return true;
  }, []);
  const setCreateLabel = useCallback((day: number, startMin: number, endMin: number) => {
    ui.setState({ createLabel: day < 0 ? NO_CREATE_LABEL : { day, text: `${hhmmOf(startMin)}–${hhmmOf(endMin)}` } });
  }, [ui]);
  const createCommit = useCallback((kind: string, day: number, a: number, b: number, rangeId: string) => {
    const on = optsRef.current.onCreateDrag;
    if (!on) return;
    if (kind === 'span') on({ kind: 'span', day, startMin: a, endMin: b });
    else if (kind === 'range') on({ kind: 'range', day, timeRangeId: rangeId });
    else on({ kind: 'time', day, minute: a });
  }, []);

  /** Zeiger auf Höhe `y` (Inhaltskoordinate der Spalte): Spanne neu rechnen; Vorschau und Text nur bei Rasterwechsel. */
  const createMove = useCallback(
    (y: number) => {
      'worklet';
      if (createActive.value !== 1 || createCancel.value === 1) return;
      const g = geometry.value;
      const sec = createSection.value;
      const from = createFrom.value;
      const to = createTo.value;
      const ppm = g.pxPerMin > 0 ? g.pxPerMin : 1;
      const raw = sec >= 0 ? sectionMinuteAtY(y, g.sectionTops[sec], g.sectionHeights[sec], from, to) : y / ppm;
      const span = dragCreateSpan(createAnchor.value, raw, g.snapMinutes, MIN_DURATION_MIN, to, from);
      // Pixel je Minute an dieser Stelle (im Band: Bandhöhe / Banddauer) – für die Mindeststrecke des Zugs
      const ppmHere = sec >= 0 ? (to > from ? g.sectionHeights[sec] / (to - from) : 0) : ppm;
      // kürzer als ein Raster bzw. 8 px (oder ein Band unter der Mindestdauer): keine Vorschau – Loslassen wäre ein Klick
      if (!dragCreateMoved(createAnchor.value, raw, g.snapMinutes, ppmHere) || span.endMin - span.startMin < MIN_DURATION_MIN) {
        if (createShown.value === 1) {
          createShown.value = 0;
          scheduleOnRN(setCreateLabel, -1, -1, -1);
        }
        return;
      }
      if (createShown.value === 1 && span.startMin === createStart.value && span.endMin === createEnd.value) return;
      createStart.value = span.startMin;
      createEnd.value = span.endMin;
      const top = sec >= 0 ? sectionYAtMinute(span.startMin, g.sectionTops[sec], g.sectionHeights[sec], from, to) : span.startMin * ppm;
      const bottom = sec >= 0 ? sectionYAtMinute(span.endMin, g.sectionTops[sec], g.sectionHeights[sec], from, to) : span.endMin * ppm;
      createTop.value = top;
      createHeight.value = bottom - top;
      createShown.value = 1;
      scheduleOnRN(setCreateLabel, createDay.value, span.startMin, span.endMin);
    },
    [createActive, createCancel, geometry, createSection, createFrom, createTo, createAnchor, createShown, createStart, createEnd, createTop, createHeight, createDay, setCreateLabel],
  );

  /**
   * Zeiger-Ereignis beim Anlegen: `y` Inhaltskoordinate der Spalte, `absY` Fensterkoordinate. Merkt beides samt Scroll-Stand –
   * die Frame-Schleife (Auto-Scroll, Rad) rechnet daraus die Höhe unter dem ruhenden Zeiger.
   */
  const createTrack = useCallback(
    (y: number, absY: number) => {
      'worklet';
      createLastY.value = y;
      createLastScroll.value = scrollY.value;
      createPointerY.value = absY;
      createMove(y);
    },
    [createLastY, createLastScroll, createPointerY, scrollY, createMove],
  );

  const createReset = useCallback(() => {
    'worklet';
    createActive.value = 0;
    createShown.value = 0;
    createCancel.value = 0;
    scheduleOnRN(createEnded);
  }, [createActive, createShown, createCancel, createEnded]);

  /** Abbau der Spalte `day` mitten im Anlegen (releaseGesture): aufräumen, nichts anlegen. */
  const releaseCreate = useCallback(
    (day: number) => {
      'worklet';
      if (createActive.value === 1 && createDay.value === day) createReset();
    },
    [createActive, createDay, createReset],
  );

  // Rand-Verweilen beim Anlegen (wie der Block-Drag, Plan §5.6): Zeiger in der Randzone oben bzw. unten scrollt den Tageskörper,
  // die Vorschau wächst mit. Scharf wie beim Drag erst, wenn der Zeiger seit dem Beginn außerhalb der Zone war oder tiefer
  // hineingeht. Läuft nur, solange angelegt wird (keine Frame-Schleife sonst); fängt auch Rad-Scroll bei ruhender Maus ab.
  const onCreateFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      if (createActive.value !== 1 || createCancel.value === 1) return;
      const g = geometry.value;
      const py = createPointerY.value;
      const inGrid = py >= g.gridTop && py <= g.gridTop + g.gridHeight;
      let v = inGrid ? autoScrollVelocity(py, g.gridTop, g.gridTop + g.gridHeight, isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse, isTouch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse, heldAtEdge(createAutoAt.value, info.timestamp)) : 0;
      if (v === 0) {
        if (createAutoArmed.value === 0) createAutoArmed.value = 1;
      } else if (createAutoArmed.value === 0) {
        const deeper = v > 0 ? py - createArmY.value : createArmY.value - py;
        if (deeper >= GESTURE.holdToleranceMobile) createAutoArmed.value = 1;
        else v = 0;
      }
      const auto = autoScrollStep(createAutoAt.value, v, info.timestamp, AUTO_SCROLL.startDelayMs);
      if (createAutoAt.value !== auto.enteredAt) createAutoAt.value = auto.enteredAt;
      if (auto.active) {
        const dt = info.timeSincePreviousFrame ?? 16;
        const maxY = Math.max(0, g.contentHeight - g.gridHeight);
        const next = Math.max(0, Math.min(maxY, scrollY.value + (v * dt) / 1000));
        if (next !== scrollY.value) {
          scrollY.value = next;
          scrollTo(scrollRef, 0, next, false);
        }
      }
      // der Inhalt ist unter dem ruhenden Zeiger gewandert: die Spanne folgt (Rasterwechsel schreiben, sonst nichts)
      const shift = scrollY.value - createLastScroll.value;
      if (shift !== 0) createMove(createLastY.value + shift);
    },
    [createActive, createCancel, geometry, createPointerY, isTouch, createAutoArmed, createArmY, createAutoAt, scrollY, scrollRef, createLastScroll, createLastY, createMove],
  );
  const createFrame = useFrameCallback(onCreateFrame, false);
  const setCreateFrameActive = createFrame.setActive;
  useAnimatedReaction(
    () => createActive.value === 1,
    (on, prev) => {
      if (on !== prev) scheduleOnRN(setCreateFrameActive, on);
    },
    [setCreateFrameActive],
  );

  const makeCreateGesture = useCallback(
    (day: number) => {
      const pan = Gesture.Pan().maxPointers(1);
      if (mode === 'mouse') {
        pan.activeOffsetY([-GESTURE.createMouseDistance, GESTURE.createMouseDistance]).failOffsetX([-CREATE_FAIL_X_PX, CREATE_FAIL_X_PX]).mouseButton(MouseButton.LEFT);
      } else {
        // Touch: erst nach dem Halten; bewegt sich der Finger vorher, scheitert der Pan und die Fläche scrollt (Plan §5.6).
        // Nativ wartet der Scroll auf dieses Scheitern; im Mobile-Web scrollt der Browser (pan-y), gehoben verhindert der
        // Kalender dessen Scroll über ein touchmove.preventDefault (createActive). The hold comes last (r14-gf2: liftAfterHold)
        if (mode === 'touch') {
          const blocked: GestureType[] = [scrollNative];
          if (swipeHead) blocked.push(swipeHead);
          if (swipeBody) blocked.push(swipeBody);
          pan.blocksExternalGesture(...blocked);
        }
      }
      pan
        .onTouchesDown((e, manager) => {
          'worklet';
          // während eines Drags oder Kantenziehens nicht; zweiter Finger = Abbruch
          if (isDragBusy(phase.value) || resizeActive.value === 1 || e.numberOfTouches > 1) manager.fail();
        })
        .onBegin((e) => {
          'worklet';
          createPressY.value = e.y;
        })
        .onStart((e) => {
          'worklet';
          if (isDragBusy(phase.value) || resizeActive.value === 1) return;
          const g = geometry.value;
          const y = createPressY.value;
          let section = -1;
          let from = 0;
          let to = DAY_LAST_MIN;
          let anchor: number;
          if (g.timeRangesEnabled) {
            const n = Math.min(g.sectionCount, g.sectionTops.length, g.sectionHeights.length, g.sectionFromMin.length, g.sectionToMin.length);
            // nur im Band (die Lücken legen nichts an, wie der Klick)
            section = sectionAtY(y, g.sectionTops, g.sectionHeights, n, -1, 0, false);
            if (section < 0) return;
            from = g.sectionFromMin[section];
            to = g.sectionToMin[section];
            anchor = sectionMinuteAtY(y, g.sectionTops[section], g.sectionHeights[section], from, to);
          } else {
            const ppm = g.pxPerMin > 0 ? g.pxPerMin : 1;
            anchor = Math.max(0, Math.min(DAY_LAST_MIN, y / ppm));
          }
          createDay.value = day;
          createSection.value = section;
          createFrom.value = from;
          createTo.value = to;
          createAnchor.value = anchor;
          createStart.value = -1;
          createEnd.value = -1;
          createShown.value = 0;
          createCancel.value = 0;
          createAutoAt.value = -1;
          createAutoArmed.value = 0;
          createArmY.value = e.absoluteY;
          createActive.value = 1;
          scheduleOnRN(createBegan);
          if (mode !== 'mouse') scheduleOnRN(haptics.light);
          createTrack(e.y, e.absoluteY);
        })
        .onUpdate((e) => {
          'worklet';
          createTrack(e.y, e.absoluteY);
        })
        .onTouchesMove((e) => {
          'worklet';
          const p = e.allTouches[0];
          if (p) createTrack(p.y, p.absoluteY);
        })
        .onTouchesUp((e) => {
          'worklet';
          if (e.numberOfTouches !== 0) return;
          const p = e.changedTouches[0];
          if (p) createTrack(p.y, p.absoluteY);
        })
        .onEnd((_e, success) => {
          'worklet';
          if (createActive.value !== 1) return;
          // Spanne = letzter Stand aus onUpdate/onTouchesMove/onTouchesUp (kein Neu-Treffen aus e.y in onEnd, siehe Kopfkommentar)
          if (success && createCancel.value === 0) {
            const g = geometry.value;
            const sec = createSection.value;
            if (createShown.value === 1) scheduleOnRN(createCommit, 'span', day, createStart.value, createEnd.value, '');
            else if (sec >= 0) scheduleOnRN(createCommit, 'range', day, -1, -1, sec < g.sectionIds.length ? g.sectionIds[sec] : '');
            else scheduleOnRN(createCommit, 'time', day, createAnchor.value, -1, '');
          }
          createReset();
        })
        .onFinalize(() => {
          'worklet';
          // abgebrochen ohne onEnd (System, zweiter Finger): aufräumen, nichts anlegen
          if (createActive.value === 1) createReset();
        });
      // r14-gf2 (GF2 requirement 2): at touch the hold lifts – natively the shared hold gesture, in the web Gesture Handler's own
      const gesture = mode === 'mouse' ? pan : liftAfterHold(pan, CREATE_HOLD_MS, 'calendar-create');
      // Abbau der Spalte mitten im Zug (RNGH Web: kein onFinalize): aufräumen, nichts anlegen
      gestureRelease.current.set(gesture, () => scheduleOnUI(releaseCreate, day));
      return gesture;
    },
    [
      mode,
      scrollNative,
      swipeHead,
      swipeBody,
      phase,
      resizeActive,
      geometry,
      createPressY,
      createDay,
      createSection,
      createFrom,
      createTo,
      createAnchor,
      createStart,
      createEnd,
      createShown,
      createCancel,
      createActive,
      createAutoAt,
      createAutoArmed,
      createArmY,
      createBegan,
      createTrack,
      createCommit,
      createReset,
      releaseCreate,
    ],
  );

  /** Esc (über die Esc-Ebene des Kalenders): laufendes Anlegen bzw. Kantenziehen abbrechen. */
  const cancelGesture = useCallback(() => {
    // r13-gk5: a mouse swipe springs back to its page (no page change); its release then does nothing
    swipeEnd.current?.();
    if (createActive.value === 1) {
      createCancel.value = 1;
      createShown.value = 0;
      ui.setState({ createLabel: NO_CREATE_LABEL });
    }
    // Kantenziehen (KAL-12): onEnd speichert nicht (resizeCancel), der Block zeigt sofort wieder seine Dauer
    if (resizeActive.value === 1 && resizeCancel.value === 0) {
      resizeCancel.value = 1;
      resizeRevert.current?.();
    }
  }, [createActive, createCancel, createShown, resizeActive, resizeCancel, ui]);

  // ── Hover (KAL-16, nur Web mit Maus) ──
  // Rohzustand: hoverId folgt Ein- und Austritt immer (auch während eines Drags, die Zeigererfassung von RNGH meldet dann nur die
  // Quelle); die Anzeige blendet selectHovered während Drag und Anlegen aus. Gleiches Element: kein neuer Zustand, kein Render.
  const hoverIn = useCallback(
    (itemId: Id) => {
      if (ui.getState().hoverId !== itemId) ui.setState({ hoverId: itemId });
    },
    [ui],
  );
  const hoverOut = useCallback(
    (itemId: Id) => {
      if (ui.getState().hoverId === itemId) ui.setState({ hoverId: '' });
    },
    [ui],
  );

  return useMemo(
    () => ({
      scrollRef,
      scrollHandler,
      scrollY,
      scrollNative,
      trayNative,
      swipeHead,
      swipeBody,
      swipeX,
      pageX,
      swipeWidth,
      publish,
      goPage,
      owner,
      snapDay,
      snapTop,
      snapHeight,
      snapKind,
      dockTop,
      dockLeft,
      dockWidth,
      dockHeight,
      dockShown,
      dockSplit,
      dockOver,
      trayShift,
      traySideHandler,
      trayRowHandler,
      trayStripHandler,
      trayCommitted,
      trayAbandon,
      showTraySort,
      makeDragGesture,
      makeResizeGesture,
      commitResize,
      releaseGesture,
      makeCreateGesture,
      createActive,
      createShown,
      createDay,
      createTop,
      createHeight,
      consumeCreateClick,
      cancelGesture,
      ui,
      hoverIn,
      hoverOut,
      releaseSource,
      drawerShown,
      isTouch,
      mode,
    }),
    [
      drawerShown,
      dockTop,
      dockLeft,
      dockWidth,
      dockHeight,
      dockShown,
      dockSplit,
      dockOver,
      trayShift,
      traySideHandler,
      trayRowHandler,
      trayStripHandler,
      trayCommitted,
      trayAbandon,
      showTraySort,
      scrollRef,
      scrollHandler,
      scrollY,
      scrollNative,
      trayNative,
      swipeHead,
      swipeBody,
      swipeX,
      pageX,
      swipeWidth,
      publish,
      goPage,
      owner,
      snapDay,
      snapTop,
      snapHeight,
      snapKind,
      makeDragGesture,
      makeResizeGesture,
      commitResize,
      releaseGesture,
      makeCreateGesture,
      createActive,
      createShown,
      createDay,
      createTop,
      createHeight,
      consumeCreateClick,
      cancelGesture,
      ui,
      hoverIn,
      hoverOut,
      releaseSource,
      isTouch,
      mode,
    ],
  );
}
