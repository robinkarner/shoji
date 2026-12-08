// A card dragged with Shift onto another card takes its documents there (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 5;
// Konzept §15, Tabelle „Verteilen und Auswählen“: „Kasterl auf Kasterl ziehen (Board) mit gehaltenem Umschalter | übernimmt
// alle Dokumente des Quell-Kasterls“). Part of the board's card drag (useBoardDrag), with the mouse only – touch has no Shift and
// hangs a document on further tasks by holding its chip (16b1). While the drag is armed (the mouse, the source carries a
// document) and Shift is held, the target is the card under the pointer – never a cell: the board rests as at the lift (no
// gap, no delete zone), the card under the pointer gets the accent ring and the pill „Dokumente an „<Titel>“ übernehmen“;
// releasing there links every document of the source the target lacks (n:m, no copies, one undo entry: adoptDocuments) and the
// card flies home; released elsewhere it flies home and nothing changes. Without Shift the drop into a cell is as before.
// The values below belong to this mode alone (makeMutable once, like docChipDrag's) – the drag context stays as it was; the
// board drag writes them from its hit test, the document drop layer (DocChipDragLayer) draws ring and pill from them. Its own
// small module without the router (the board drag imports it; libraryActions would bring expo-router into the board's tests).

import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { create } from 'zustand';

import { adoptLinkPlan, docTakeLabel } from '@/core/domain/documents';
import type { Id } from '@/core/domain/types';
import type { ScreenRect } from '@/core/layout/geometry';
import { canAddDocument, LIMIT_HEADLINES, PROTOTYPE_TIER } from '@/platform/purchases';
import { useAppStore } from '@/ui/state/appStore';

import { type Modifiers, watchModifiers } from './modifierKeys';

/** The local values of the Shift-drop – single values into the worklets, never this object (rule 3). */
export interface DocTakeValues {
  /** 1 = this drag may take documents: the mouse, and the source carries at least one (set at the lift). */
  armed: SharedValue<number>;
  /** 1 = Shift is held (watched while armed). */
  shift: SharedValue<number>;
  /** The card under the pointer after the last hit test ('' = none) – the drop takes this one. */
  target: SharedValue<string>;
  /** 1 = the target lacks at least one of the source's documents (the ring stands, the drop links). */
  ok: SharedValue<number>;
  /** The target card in content coordinates (the ring). */
  ring: SharedValue<{ x: number; y: number; w: number; h: number }>;
  /** The details lying over the board at the lift (768–1327 px): a pointer over them hits no card. */
  blocked: SharedValue<ScreenRect | null>;
}

let values: DocTakeValues | null = null;

/** The Shift-drop's values, made once (lazily: the module may load before Reanimated is set up, as in the component tests). */
export function docTakeValues(): DocTakeValues {
  if (!values) {
    values = {
      armed: makeMutable(0),
      shift: makeMutable(0),
      target: makeMutable(''),
      ok: makeMutable(0),
      ring: makeMutable({ x: 0, y: 0, w: 0, h: 0 }),
      blocked: makeMutable<ScreenRect | null>(null),
    };
  }
  return values;
}

export interface DocTakeTarget {
  id: Id;
  label: string;
  /** The target takes something (false: it carries every document of the source already). */
  ok: boolean;
}

/** What the layer shows: the target of the Shift-drop (one render per change of the card under the pointer). */
export const useDocTake = create<{ target: DocTakeTarget | null }>(() => ({ target: null }));

let source: Id | null = null;
let stopWatching: (() => void) | null = null;
/** Shift was held at some point of this drag (its focus ring shows on the card, releaseTakeFocus). */
let shiftSeen = false;

/**
 * After a drag in which Shift was held (P16B2-B6): the press had focused the source card, and Shift – a key – made the browser
 * show its focus ring (:focus-visible), which looks like a selection that is none. The focus goes, as after Esc. Web only.
 */
export function releaseTakeFocus(sourceId: Id): void {
  if (typeof document === 'undefined') return;
  const el = document.activeElement as HTMLElement | null;
  if (el && el !== document.body && el.closest?.(`[data-itemid="${sourceId}"]`)) el.blur();
}

/** The details over the board (web): their rectangle when they lie over it, else null. */
function detailsOverBoard(): ScreenRect | null {
  if (typeof document === 'undefined') return null;
  const open = '[data-overlay="details"][data-overlaystate="open"]';
  const panel = document.querySelector(`[data-tabscene="active"] ${open}`) ?? document.querySelector(open);
  const r = (panel as { getBoundingClientRect?: () => DOMRect } | null)?.getBoundingClientRect?.();
  return r && r.width > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

/**
 * The lift of a card drag with the mouse (useBoardDrag's liftJs): armed when the card carries a document – Shift is watched from
 * now on; each change runs the drag's hit test again (`rehit`, on the UI thread), so the board rests or opens its gap at once.
 */
export function startDocTake(itemId: Id, rehit: () => void): void {
  stopDocTake();
  const v = docTakeValues();
  if ((useAppStore.getState().docCountByItem.get(itemId) ?? 0) === 0) return;
  source = itemId;
  v.blocked.value = detailsOverBoard();
  v.target.value = '';
  v.ok.value = 0;
  v.armed.value = 1;
  stopWatching = watchModifiers((m: Modifiers) => {
    if (m.shift) shiftSeen = true;
    const on = m.shift ? 1 : 0;
    if (v.shift.value === on) return;
    v.shift.value = on;
    rehit();
  });
}

/** The drag ended (cleaned up): disarmed, the watch stops, ring and pill go. */
export function stopDocTake(): void {
  stopWatching?.();
  stopWatching = null;
  if (source && shiftSeen) releaseTakeFocus(source);
  shiftSeen = false;
  source = null;
  const v = docTakeValues();
  v.armed.value = 0;
  v.shift.value = 0;
  v.target.value = '';
  v.ok.value = 0;
  if (useDocTake.getState().target) useDocTake.setState({ target: null });
}

/** How many of the source's documents `target` lacks (0: it carries all of them). */
function addsFor(target: Id): number {
  return source ? adoptLinkPlan(useAppStore.getState().docLinks, source, target).length : 0;
}

/** The card under the pointer changed (from the hit test): the pill names it – one render of the layer per change. */
export function docTakeTargetJs(id: string): void {
  if (!source || !id) {
    if (useDocTake.getState().target) useDocTake.setState({ target: null });
    return;
  }
  const s = useAppStore.getState();
  const adds = addsFor(id);
  const total = s.docCountByItem.get(source) ?? 0;
  // the ring and the drop follow (the hit test cannot read the links on the UI thread); a newer target meanwhile wins
  const v = docTakeValues();
  if (v.target.value === id) v.ok.value = adds > 0 ? 1 : 0;
  useDocTake.setState({ target: { id, label: docTakeLabel(s.items[id]?.title ?? '', adds, total), ok: adds > 0 } });
}

/**
 * Released on a card with Shift: the source's documents hang on it too – within the free limit `documentsPerItem` (only through
 * canAddDocument; the prototype's entitlement is Pro): over it a toast names the limit and nothing is linked.
 */
export function adoptWithinLimit(sourceId: Id, targetId: Id): Promise<boolean> {
  const s = useAppStore.getState();
  const adds = adoptLinkPlan(s.docLinks, sourceId, targetId).length;
  if (adds === 0) return Promise.resolve(false);
  if (!canAddDocument(PROTOTYPE_TIER, (s.docCountByItem.get(targetId) ?? 0) + adds - 1)) {
    s.showToast(LIMIT_HEADLINES.documentsPerItem);
    return Promise.resolve(false);
  }
  return s.adoptDocuments(sourceId, targetId);
}
