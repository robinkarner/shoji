// Dragging a document chip onto a card (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3; Robin N001 „mehrere files sogar pro
// aufgabe attachted … zwischen den aufgaben verteilt oder ausgewählt“, Konzept §15 „Verteilen und Auswählen“): a chip of the
// details' section „Dokumente“ is lifted with the mouse (4 px), a ghost of it follows the pointer (r12fs/fs3: as a badge right
// below the pointer, `badge`, so the target stays legible), the card under the pointer gets
// the accent ring and the pill „An „<Titel>“ anhängen“; releasing there hangs the document on that card's task too (n:m, one
// undo entry: linkDocument), anywhere else – or Esc – the ghost flies back into its chip. With Alt held the pill says „Nach
// „<Titel>“ verschieben“ and the release moves it: the document leaves the task of the details and hangs on the target (lösen +
// verknüpfen in ONE undo entry, moveDocument). In the calendar the same onto a block or a chip (calendarDropSurface.ts).
//
// A gesture system of its own beside the three drag controllers (Auftrag „Risiken“: only local SharedValues, never
// DragShared.phase): the board's drag context carries the delete zones, the gesture locks, CurrentWeekButton and the shortcuts, so
// this drag never writes it – its phase, ghost, ring and hit live in the values below (makeMutable, once for the app's life), its
// session (which document, the target's title) in a small store the ghost layer reads (DocChipDragLayer).
// What a drop can hit comes from a drop surface (docDropSurface.ts): the view showing hands a snapshot at the lift – the board its
// rows' viewport, the cards per row in content coordinates (core cardRows), its sideways scroll and offsets; the calendar its
// drop areas (the blocks of the scrolling grid, the rows above) – and reports its scroll while the drag runs. The hit test is
// the pure core function cardUnderPointer resp. areaBoxUnderPointer (cards, blocks and chips only, never cells or free time;
// world coordinates with the scroll, the frozen KW pane hides what lies under it), run per pointer move in the worklet; only a
// change of the card under the pointer reaches React (the pill), nothing renders per frame. The drop takes the last hit of the
// moves (CLAUDE.md, Grenzen), never a position read at the release. Held at an edge of the surface's scroll view the view
// scrolls (P16B2-B2: the band of a card drag, core edgeScrollVelocity; a frame loop on the JS side that only sets the offset –
// the scroll event runs the hit test again, nothing renders).
// Mouse only, and only in the web (Desktop): touch hangs a chip on further tasks by holding it (16b1, ItemPicker; Konzept §15),
// natively the gesture is off. Measurement (GEMEINSAM „Messen“): the drag opens the render window of renderProbe after the
// lift's commit and closes it at the release; a second window spans the drop until its commit – its card render is the counter
// case. The result of the last drag (renders, hit, outcome, the board phase seen) is kept for the tests (web:
// window.__appDocChipDrag).

import { type RefObject, useMemo } from 'react';
import { Platform, type View } from 'react-native';
import { Gesture, MouseButton, PointerType } from 'react-native-gesture-handler';
import { makeMutable, type SharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { create } from 'zustand';

import { docDropLabel } from '@/core/domain/documents';
import type { DocumentKind, Id } from '@/core/domain/types';
import type { SideScroll } from '@/core/layout/boardScroll';
import { areaBoxUnderPointer, type CardBox, type CardRow, cardUnderPointer, type DropArea, edgeScrollVelocity, ringClip, type ScreenRect } from '@/core/layout/geometry';
import { AUTO_SCROLL, autoScrollStep } from '@/core/physics/autoScroll';
import { GESTURE, SPRINGS } from '@/core/physics/springs';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { modifiersAtPress, watchModifiers } from '@/ui/drag/modifierKeys';
import { useAppStore } from '@/ui/state/appStore';

import { type DocDropEdge, docDropSnapshot } from './docDropSurface';
import { linkWithinLimit, moveWithinLimit } from './libraryActions';

export const DOC_DRAG_IDLE = 0;
/** Lifted: the ghost follows the pointer, the hit test runs. */
export const DOC_DRAG_LIFTED = 1;
/** Released on a card: the ghost goes into it, the link is under way. */
export const DOC_DRAG_LANDING = 2;
/** Released elsewhere or Esc: the ghost flies back into its chip. */
export const DOC_DRAG_RETURNING = 3;

/** Height of the chip's face (DocumentChips FACE_H) – the ghost is that face. */
export const DOC_GHOST_FACE_H = 28;
/** The landing's and the return's end, if a spring's callback never comes (interrupted): the session ends anyway. */
const END_FALLBACK_MS = 700;
/** The ring's area when the board's rows were hit (an area index otherwise). */
export const RING_BOARD = -1;

/** The local SharedValues of the chip drag – single values into the worklets, never this object (rule 3). */
export interface DocDragValues {
  phase: SharedValue<number>;
  /** The ghost's top left in window coordinates. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Where the pointer holds the chip host (from its top left). */
  grabX: SharedValue<number>;
  grabY: SharedValue<number>;
  /** The face's offset below the host's top (the host is as tall as the row, the face 28 px). */
  faceDy: SharedValue<number>;
  ghostW: SharedValue<number>;
  /**
   * r12fs/fs3 Anf. 5 (FS-E9): 0 = the ghost holds the grab point (the chip's place), 1 = a badge right below the pointer, so the
   * target under the pointer stays legible. Springs to 1 at the lift, back to 0 with the return and the landing.
   */
  badge: SharedValue<number>;
  /** The chip's face on screen at the lift – where the ghost returns to. */
  homeX: SharedValue<number>;
  homeY: SharedValue<number>;
  scale: SharedValue<number>;
  shadow: SharedValue<number>;
  opacity: SharedValue<number>;
  pointerX: SharedValue<number>;
  pointerY: SharedValue<number>;
  /** The card under the pointer after the last move ('' = none) – the drop takes this one. */
  hit: SharedValue<string>;
  /** 1 = the hit takes the document (the accent ring stands); a card that carries it already does not. */
  hitOk: SharedValue<number>;
  /** The hit card: in content coordinates of the board (ringArea RING_BOARD) or in area coordinates of area ringArea. */
  ring: SharedValue<{ x: number; y: number; w: number; h: number }>;
  ringArea: SharedValue<number>;
  /** The ring's clip on screen for the hit (the board's rows right of the KW pane, or the area's clip; without the details). */
  ringClipRect: SharedValue<ScreenRect>;
  /** 1 while the ring may show; it fades with the release (P16B2-B4: the target grows by its paperclip meanwhile). */
  ringFade: SharedValue<number>;
  /** The board's snapshot of the lift: rows' viewport, cards, sideways scroll; offsets mirrored live. */
  view: SharedValue<ScreenRect | null>;
  rows: SharedValue<CardRow[]>;
  side: SharedValue<SideScroll | null>;
  boardClip: SharedValue<ScreenRect | null>;
  scrollX: SharedValue<number>;
  scrollY: SharedValue<number>;
  /** Another surface's drop areas (the calendar), their clips for the ring and their offsets, mirrored live. */
  areas: SharedValue<DropArea[]>;
  areaClips: SharedValue<ScreenRect[]>;
  areaScrolls: SharedValue<{ x: number; y: number }[]>;
  /** What lies over the surface (the details at 768–1327 px): a pointer there hits nothing. */
  blocked: SharedValue<ScreenRect | null>;
  /** Items the document hangs on already. */
  linked: SharedValue<string[]>;
}

let values: DocDragValues | null = null;

/** The chip drag's values, made once (lazily: the module may load before Reanimated is set up, as in the component tests). */
export function docDragValues(): DocDragValues {
  if (!values) {
    values = {
      phase: makeMutable(DOC_DRAG_IDLE),
      x: makeMutable(0),
      y: makeMutable(0),
      grabX: makeMutable(0),
      grabY: makeMutable(0),
      faceDy: makeMutable(0),
      ghostW: makeMutable(0),
      badge: makeMutable(0),
      homeX: makeMutable(0),
      homeY: makeMutable(0),
      scale: makeMutable(1),
      shadow: makeMutable(0),
      opacity: makeMutable(1),
      pointerX: makeMutable(0),
      pointerY: makeMutable(0),
      hit: makeMutable(''),
      hitOk: makeMutable(0),
      ring: makeMutable({ x: 0, y: 0, w: 0, h: 0 }),
      ringArea: makeMutable(RING_BOARD),
      ringClipRect: makeMutable<ScreenRect>({ x: 0, y: 0, w: 0, h: 0 }),
      ringFade: makeMutable(1),
      view: makeMutable<ScreenRect | null>(null),
      rows: makeMutable<CardRow[]>([]),
      side: makeMutable<SideScroll | null>(null),
      boardClip: makeMutable<ScreenRect | null>(null),
      scrollX: makeMutable(0),
      scrollY: makeMutable(0),
      areas: makeMutable<DropArea[]>([]),
      areaClips: makeMutable<ScreenRect[]>([]),
      areaScrolls: makeMutable<{ x: number; y: number }[]>([]),
      blocked: makeMutable<ScreenRect | null>(null),
      linked: makeMutable<string[]>([]),
    };
  }
  return values;
}

// ── Session: what the ghost layer shows (one render at the lift, one per change of the target, one at the end) ──

export interface DocDragSession {
  docId: Id;
  itemId: Id;
  title: string;
  kind: DocumentKind;
  /** The ghost's width (the chip host's). */
  w: number;
}

export interface DocDragTarget {
  id: Id;
  label: string;
  /** The card takes the document (false: it carries it already). */
  ok: boolean;
}

interface DocDragUi {
  session: DocDragSession | null;
  target: DocDragTarget | null;
}

export const useDocChipDrag = create<DocDragUi>(() => ({ session: null, target: null }));

/** The result of the last chip drag (tests and measurements). */
export interface DocDragRecord {
  outcome: 'linked' | 'moved' | 'refused' | 'returned' | 'cancelled';
  docId: Id;
  /** The card the drop went to ('' = none). */
  target: string;
  /** Renders per probe name from the lift's commit to the release; null when the measurement is off. */
  drag: Record<string, number> | null;
  /** Renders from the release to the drop's commit (counter case: the target's card); null without a drop or measurement. */
  drop: Record<string, number> | null;
  /** Highest phase of the board's drag context during the drag (0 = PHASE_IDLE throughout). */
  boardPhaseSeen: number;
  /** Changes of the card under the pointer during the drag. */
  targetChanges: number;
  /** Pixels the surface scrolled by itself at its edges during the drag (P16B2-B2). */
  edgeScrolled: number;
}

interface DocDragGlobal {
  last: DocDragRecord | null;
  count: number;
}

function publish(record: DocDragRecord): void {
  if (Platform.OS !== 'web') return;
  const g = globalThis as unknown as { __appDocChipDrag?: DocDragGlobal };
  const prev = g.__appDocChipDrag;
  g.__appDocChipDrag = { last: record, count: (prev?.count ?? 0) + 1 };
}

// ── JS side: one call at the lift, per target change, at the release and at the end ──

let unsubscribeScroll: (() => void) | null = null;
let stopModifiers: (() => void) | null = null;
let endTimer: ReturnType<typeof setTimeout> | null = null;
let windowOpen = false;
let current: { docId: Id; itemId: Id; record: DocDragRecord; dropPending: boolean; ended: boolean } | null = null;
/** Alt held (the release moves instead of linking) and the card the pill names now. */
let altHeld = false;
let shownTarget = '';
/** The board's drag phase (DragContext), registered by the layer – a chip drag never starts while a card is lifted. */
let boardPhase: SharedValue<number> | null = null;

/** Highest phase of the board's drag context seen since the lift (criterion (d): must stay PHASE_IDLE = 0). */
let boardSeen = 0;

/** The layer hands the board's drag phase (read only). */
export function registerBoardPhase(phase: SharedValue<number> | null): void {
  boardPhase = phase;
}

/** The board's drag phase changed while a chip was lifted (the layer's reaction; read only). */
export function noteBoardPhase(phase: number): void {
  if (current && !current.ended && phase > boardSeen) boardSeen = phase;
}

/** After the lift's commit (the ghost stands): the drag's render window opens. */
export function openDragWindow(): void {
  if (!current || current.ended || windowOpen) return;
  windowOpen = probeWindowStart('docchip-drag');
}

function closeWindow(): Record<string, number> | null {
  if (!windowOpen) return null;
  windowOpen = false;
  return probeWindowStop();
}

function domRect(node: unknown): DOMRect | null {
  return (node as { getBoundingClientRect?: () => DOMRect } | null)?.getBoundingClientRect?.() ?? null;
}

/** The details panel around the chip, when it lies over the surface (768–1327 px): a pointer over it hits no card. */
function blockedBy(host: unknown): ScreenRect | null {
  const panel = (host as { closest?: (s: string) => Element | null } | null)?.closest?.('[data-panel="details"]');
  const r = domRect(panel);
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

function itemsWith(docId: Id): string[] {
  const out: string[] = [];
  for (const [itemId, links] of useAppStore.getState().docLinks) if (links.some((l) => l.documentId === docId)) out.push(itemId);
  return out;
}

// ── Edge scrolling (P16B2-B2): a frame loop while the chip is lifted over a surface that scrolls ──

let edge: DocDropEdge | null = null;
let edgeFrame = 0;
let edgeLast = 0;
let edgeEnteredX = -1;
let edgeEnteredY = -1;
let edgeAccX = 0;
let edgeAccY = 0;

function stopEdge(): void {
  if (edgeFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(edgeFrame);
  edgeFrame = 0;
  edge = null;
}

function edgeTick(now: number): void {
  edgeFrame = 0;
  const v = docDragValues();
  if (!edge || !current || current.ended || v.phase.value !== DOC_DRAG_LIFTED) return;
  const dt = edgeLast ? Math.min(64, now - edgeLast) : 16;
  edgeLast = now;
  const vel = edgeScrollVelocity({ x: v.pointerX.value, y: v.pointerY.value }, edge.view, edge.frozenLeft, v.blocked.value, AUTO_SCROLL.zoneMouse, AUTO_SCROLL.vmaxMouse);
  const sx = autoScrollStep(edgeEnteredX, vel.vx, now, AUTO_SCROLL.startDelayMs);
  const sy = autoScrollStep(edgeEnteredY, vel.vy, now, AUTO_SCROLL.startDelayMs);
  edgeEnteredX = sx.enteredAt;
  edgeEnteredY = sy.enteredAt;
  // whole pixels only (the browser rounds an offset): the rest waits for the next frame
  edgeAccX = sx.active ? edgeAccX + (vel.vx * dt) / 1000 : 0;
  edgeAccY = sy.active ? edgeAccY + (vel.vy * dt) / 1000 : 0;
  const dx = Math.trunc(edgeAccX);
  const dy = Math.trunc(edgeAccY);
  if (dx !== 0 || dy !== 0) {
    edgeAccX -= dx;
    edgeAccY -= dy;
    edge.scrollBy(dx, dy);
    current.record.edgeScrolled += Math.abs(dx) + Math.abs(dy);
  }
  edgeFrame = requestAnimationFrame(edgeTick);
}

function startEdge(next: DocDropEdge | undefined): void {
  stopEdge();
  if (!next || typeof requestAnimationFrame !== 'function') return;
  edge = next;
  edgeLast = 0;
  edgeEnteredX = -1;
  edgeEnteredY = -1;
  edgeAccX = 0;
  edgeAccY = 0;
  edgeFrame = requestAnimationFrame(edgeTick);
}

/**
 * Lift (from the gesture's onStart): reads the chip's place, takes the surface's snapshot and shows the ghost. `applyHit` is the
 * gesture's hit test – the surface's scroll runs it again at the last pointer position.
 */
function liftJs(docId: Id, itemId: Id, host: unknown, applyHit: (px: number, py: number) => void): void {
  const v = docDragValues();
  const meta = useAppStore.getState().docIndex.get(docId);
  const r = domRect(host);
  const busy = boardPhase !== null && boardPhase.value !== 0;
  if (!meta || !r || busy || current) {
    // nothing to drag (or a card is lifted): the ghost never shows, the gesture's further moves are ignored
    if (!current) {
      v.phase.value = DOC_DRAG_IDLE;
      v.scale.value = 1;
      v.shadow.value = 0;
      v.badge.value = 0;
    }
    return;
  }
  const faceDy = Math.max(0, (r.height - DOC_GHOST_FACE_H) / 2);
  v.faceDy.value = faceDy;
  v.ghostW.value = r.width;
  v.homeX.value = r.left;
  v.homeY.value = r.top + faceDy;
  // the ghost's first frame: onStart placed it before the face's offset was known
  v.y.value = v.pointerY.value - v.grabY.value + faceDy;
  boardSeen = 0;
  const snap = docDropSnapshot();
  const blocked = snap ? blockedBy(host) : null;
  v.linked.value = itemsWith(docId);
  v.blocked.value = blocked;
  const board = snap?.board ?? null;
  v.rows.value = board ? board.rows : [];
  v.side.value = board ? board.side : null;
  v.boardClip.value = board ? ringClip(board.view, board.side ? board.side.frozenLeft : 0, blocked) : null;
  v.scrollX.value = board && snap ? snap.scrolls[0].x : 0;
  v.scrollY.value = board && snap ? snap.scrolls[0].y : 0;
  const areas = !board && snap?.areas ? snap.areas : [];
  v.areas.value = areas;
  v.areaClips.value = areas.map((a) => ringClip(a.clip, 0, blocked));
  v.areaScrolls.value = areas.map((_, i) => snap?.scrolls[i] ?? { x: 0, y: 0 });
  v.view.value = board ? board.view : null;
  current = {
    docId,
    itemId,
    record: { outcome: 'returned', docId, target: '', drag: null, drop: null, boardPhaseSeen: 0, targetChanges: 0, edgeScrolled: 0 },
    dropPending: false,
    ended: false,
  };
  shownTarget = '';
  altHeld = modifiersAtPress().alt;
  stopModifiers = watchModifiers((m) => {
    if (m.alt === altHeld) return;
    altHeld = m.alt;
    // the pill says what the release does now
    if (shownTarget) targetJs(shownTarget, false);
  });
  if (snap?.subscribeScroll) {
    unsubscribeScroll = snap.subscribeScroll((index, x, y) => {
      if (board) {
        v.scrollX.value = x;
        v.scrollY.value = y;
      } else {
        const next = v.areaScrolls.value.slice();
        next[index] = { x, y };
        v.areaScrolls.value = next;
      }
      if (v.phase.value === DOC_DRAG_LIFTED) applyHit(v.pointerX.value, v.pointerY.value);
    });
  }
  startEdge(snap?.edge);
  useDocChipDrag.setState({ session: { docId, itemId, title: meta.title, kind: meta.kind, w: r.width }, target: null });
  // the moves before this snapshot found no surface yet: test the pointer where it is now
  applyHit(v.pointerX.value, v.pointerY.value);
}

/** The card under the pointer changed (from the hit test): the pill names it – one render of the pill per change. */
function targetJs(id: string, counted = true): void {
  if (!current || current.ended) return;
  if (counted) current.record.targetChanges += 1;
  shownTarget = id;
  if (!id) {
    useDocChipDrag.setState({ target: null });
    return;
  }
  const title = useAppStore.getState().items[id]?.title ?? '';
  const already = docDragValues().linked.value.includes(id);
  useDocChipDrag.setState({ target: { id, label: docDropLabel(title, already, 40, altHeld), ok: !already } });
}

function armEnd(): void {
  if (endTimer) clearTimeout(endTimer);
  endTimer = setTimeout(endJs, END_FALLBACK_MS);
}

/** The pointer's watch and the edge loop stop (at the release). */
function stopWatching(): void {
  stopModifiers?.();
  stopModifiers = null;
  stopEdge();
}

/** The ghost flies back into its chip (released without a target, Esc, the gesture cancelled). */
function returnHome(outcome: 'returned' | 'cancelled'): void {
  const v = docDragValues();
  stopWatching();
  v.phase.value = DOC_DRAG_RETURNING;
  v.hit.value = '';
  v.hitOk.value = 0;
  if (current) {
    current.record.outcome = outcome;
    current.record.drag = closeWindow();
  }
  useDocChipDrag.setState({ target: null });
  v.x.value = withSpring(v.homeX.value, SPRINGS.drop);
  v.y.value = withSpring(v.homeY.value, SPRINGS.drop);
  // the badge goes back to the grab point with the same spring: the ghost ends on its chip as before (r12fs/fs3)
  v.badge.value = withSpring(0, SPRINGS.drop);
  v.scale.value = withSpring(1, SPRINGS.lift);
  v.shadow.value = withSpring(0, SPRINGS.lift, (finished) => {
    'worklet';
    if (finished) scheduleOnRN(endJs);
  });
  armEnd();
}

/** Where the hit box stands on screen now (board content coordinates or area coordinates). */
function hitOnScreen(v: DocDragValues): ScreenRect | null {
  const box = v.ring.value;
  const area = v.ringArea.value;
  if (area === RING_BOARD) {
    const view = v.view.value;
    return view ? { x: view.x + box.x - v.scrollX.value, y: view.y + box.y - v.scrollY.value, w: box.w, h: box.h } : null;
  }
  const s = v.areaScrolls.value[area] ?? { x: 0, y: 0 };
  return { x: box.x - s.x, y: box.y - s.y, w: box.w, h: box.h };
}

/**
 * Released on a card: the ghost goes into it (as a card into a delete zone, SPRINGS.vanish), the ring fades, the link is written
 * – with Alt the document moves there instead (lösen + verknüpfen, one undo entry).
 */
function landJs(id: Id, move: boolean): void {
  const v = docDragValues();
  const run = current;
  if (!run) return;
  stopWatching();
  run.record.target = id;
  run.record.drag = closeWindow();
  windowOpen = probeWindowStart('docchip-drop');
  run.dropPending = true;
  const at = hitOnScreen(v);
  if (at) {
    v.x.value = withSpring(at.x + at.w / 2 - v.ghostW.value / 2, SPRINGS.vanish);
    v.y.value = withSpring(at.y + at.h / 2 - DOC_GHOST_FACE_H / 2, SPRINGS.vanish);
  }
  // without the badge's offset (r12fs/fs3), else the ghost would vanish 16 px beside the target's middle
  v.badge.value = withSpring(0, SPRINGS.vanish);
  // P16B2-B4: the ring goes with the release – the target grows by its paperclip's meta line meanwhile
  v.ringFade.value = withSpring(0, SPRINGS.lift);
  v.scale.value = withSpring(GESTURE.vanishScale, SPRINGS.vanish);
  v.opacity.value = withSpring(0, SPRINGS.vanish, (finished) => {
    'worklet';
    if (finished) scheduleOnRN(endJs);
  });
  armEnd();
  const write = move ? moveWithinLimit(run.itemId, id, run.docId) : linkWithinLimit(id, run.docId);
  void write.then((ok) => {
    run.record.outcome = ok ? (move ? 'moved' : 'linked') : 'refused';
    // the drop's window closes two frames after the commit: the card's paperclip has rendered by then
    const close = () => {
      run.record.drop = closeWindow();
      run.dropPending = false;
      if (run.ended) finishRecord(run.record);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(close));
    else close();
  });
}

/** Release (from the gesture's onFinalize, with the last hit of the moves): land on it or fly home. */
function releaseJs(id: string): void {
  if (!current || current.ended) return;
  if (id) landJs(id, altHeld);
  else returnHome('returned');
}

function finishRecord(record: DocDragRecord): void {
  record.boardPhaseSeen = boardSeen;
  publish(record);
}

/** The ghost has landed or returned: the session ends (one render of the layer), every value back at rest. */
function endJs(): void {
  if (endTimer) {
    clearTimeout(endTimer);
    endTimer = null;
  }
  const run = current;
  if (!run || run.ended) return;
  run.ended = true;
  const v = docDragValues();
  stopWatching();
  unsubscribeScroll?.();
  unsubscribeScroll = null;
  v.phase.value = DOC_DRAG_IDLE;
  v.hit.value = '';
  v.hitOk.value = 0;
  v.view.value = null;
  v.rows.value = [];
  v.areas.value = [];
  v.areaClips.value = [];
  v.areaScrolls.value = [];
  v.linked.value = [];
  v.scale.value = 1;
  v.shadow.value = 0;
  v.opacity.value = 1;
  v.ringFade.value = 1;
  v.badge.value = 0;
  current = null;
  altHeld = false;
  shownTarget = '';
  useDocChipDrag.setState({ session: null, target: null });
  if (!run.dropPending) {
    if (run.record.drag === null) run.record.drag = closeWindow();
    finishRecord(run.record);
  }
}

/** Esc (the layer's gesture lock): a lifted chip flies back, nothing is linked. */
export function cancelDocChipDrag(): void {
  if (!current || current.ended) return;
  if (docDragValues().phase.value !== DOC_DRAG_LIFTED) return;
  returnHome('cancelled');
}

// ── The gesture of a chip ──

/**
 * The pan of a document chip (DocumentChips): with the left mouse button from 4 px, never at touch (a touch fails at once – the
 * chip row scrolls sideways under the finger) and only in the web. `host` is the chip's outer view (its place and size).
 */
export function useDocChipGesture(docId: Id, itemId: Id, enabled: boolean, host: RefObject<View | null>) {
  return useMemo(() => {
    const v = docDragValues();
    const { phase, x, y, grabX, grabY, faceDy, badge, scale, shadow, opacity, pointerX, pointerY, hit, hitOk, ring, ringArea, ringClipRect, ringFade, view, rows, side, boardClip, scrollX, scrollY, areas, areaClips, areaScrolls, blocked, linked } = v;
    /** The hit test at a pointer (window coordinates); a change of the card reaches React once. */
    const applyHit = (px: number, py: number) => {
      'worklet';
      const vw = view.value;
      let box: CardBox | undefined;
      let area = RING_BOARD;
      if (vw) box = cardUnderPointer({ x: px, y: py }, vw, rows.value, { x: scrollX.value, y: scrollY.value }, side.value, blocked.value);
      else if (areas.value.length > 0) {
        const found = areaBoxUnderPointer({ x: px, y: py }, areas.value, areaScrolls.value, blocked.value);
        if (found) {
          box = found.box;
          area = found.area;
        }
      }
      const id = box ? box.id : '';
      if (id === hit.value) return;
      hit.value = id;
      if (box) {
        ring.value = { x: box.x, y: box.y, w: box.w, h: box.h };
        ringArea.value = area;
        const clip = area === RING_BOARD ? boardClip.value : areaClips.value[area];
        if (clip) ringClipRect.value = clip;
      }
      hitOk.value = box && !linked.value.includes(id) ? 1 : 0;
      scheduleOnRN(targetJs, id, true);
    };
    const lift = () => liftJs(docId, itemId, host.current, applyHit);
    const release = (id: string) => releaseJs(id);
    return Gesture.Pan()
      .enabled(enabled && Platform.OS === 'web')
      .maxPointers(1)
      .minDistance(GESTURE.mouseMinDistance)
      .mouseButton(MouseButton.LEFT)
      .activeCursor('grabbing')
      .onTouchesDown((e, manager) => {
        'worklet';
        // mouse only: a finger on a chip scrolls the row (and holding it opens „An Aufgabe hängen …“, 16b1)
        if (e.pointerType !== PointerType.MOUSE) manager.fail();
      })
      .onStart((e) => {
        'worklet';
        if (phase.value !== DOC_DRAG_IDLE) return;
        grabX.value = e.x;
        grabY.value = e.y;
        pointerX.value = e.absoluteX;
        pointerY.value = e.absoluteY;
        x.value = e.absoluteX - e.x;
        y.value = e.absoluteY - e.y + faceDy.value;
        hit.value = '';
        hitOk.value = 0;
        opacity.value = 1;
        ringFade.value = 1;
        // r12fs/fs3 Anf. 5 (FS-E9): from the chip's place to the badge right below the pointer (DocChipDragLayer)
        badge.value = 0;
        badge.value = withSpring(1, SPRINGS.lift);
        scale.value = withSpring(GESTURE.liftScale, SPRINGS.lift);
        shadow.value = withSpring(1, SPRINGS.lift);
        phase.value = DOC_DRAG_LIFTED;
        scheduleOnRN(lift);
      })
      .onUpdate((e) => {
        'worklet';
        if (phase.value !== DOC_DRAG_LIFTED) return;
        pointerX.value = e.absoluteX;
        pointerY.value = e.absoluteY;
        x.value = e.absoluteX - grabX.value;
        y.value = e.absoluteY - grabY.value + faceDy.value;
        applyHit(e.absoluteX, e.absoluteY);
      })
      .onFinalize(() => {
        'worklet';
        if (phase.value !== DOC_DRAG_LIFTED) return;
        // the drop takes the last hit of the moves – never a position read now (RNGH may report the start in the web)
        const id = hitOk.value === 1 ? hit.value : '';
        phase.value = id ? DOC_DRAG_LANDING : DOC_DRAG_RETURNING;
        scheduleOnRN(release, id);
      });
  }, [docId, itemId, enabled, host]);
}
