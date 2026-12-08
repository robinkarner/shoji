// „Auf Pinnwand legen …“ (r12c/p17c requirement 1; Robin N001 „zwischen den aufgaben verteilt oder ausgewählt“, V160;
// KONZEPT-LEINWAND §4 „Zwischen den Ansichten“): the menu row with the choice of the pinboard – in the library row's menu, the
// document chip's menu in an item's details and the item menu of a card or block – and what it does: the card lands in the middle
// of the pinboard's remembered view (canvasViewStore; without one in the middle of „Einpassen“), a target that lies there already
// gets no second card (CARD_DUPLICATE). The user stays in their view: a toast „Auf „Allgemein“ gelegt“ (or „Liegt schon auf
// „Allgemein““) offers „Anzeigen“ – the switch to that pinboard with the card chosen, the camera flying to it – and „Rückgängig“.
// r14-pt (E61): from one pinboard to another – „Auf Pinnwand kopieren …“ and „Auf Pinnwand verschieben …“ of the card menu
// (transferToCanvas); their toast offers „Öffnen“ (openCardsOnCanvas).

import { router } from 'expo-router';
import { Dimensions } from 'react-native';

import { CARD_SIZES } from '@/core/canvas/autoSize';
import { canvasCardId, type CardTarget } from '@/core/canvas/cardRules';
import type { Size } from '@/core/canvas/geometry';
import { placementOrigin } from '@/core/canvas/placement';
import { type TransferMode, transferOrigin, transferSplit } from '@/core/canvas/transfer';
import { ACTION_NAMES, LIES_THERE, TRANSFER_OPEN } from '@/core/domain/menuText';
import type { CanvasCard, CanvasCardKind, Id } from '@/core/domain/types';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { enterView } from '@/ui/app/viewMemory';
import { currentView, VIEW_PATH } from '@/ui/app/views';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import type { PlaceNotice } from '@/ui/state/canvasSlice';

import { canvasHost, requestCardShow } from './canvasActions';
import { useCanvasUi } from './canvasUi';
import { cardRectsOf } from './cardRects';
import { findCanvasCard, targetThere } from './cardRoute';
import { chooseCanvas, loadCanvasView, useCanvasView } from './canvasViewStore';

/** Height of the topbar the pinboard's area lies below (an estimate before its surface was ever laid out). */
const TOPBAR_ESTIMATE = 64;

/** The last size of a pinboard's area (its surface reports it on layout): the middle of its view for a placement from elsewhere. */
let lastSurfaceSize: Size | undefined;

export function rememberSurfaceSize(size: Size): void {
  if (size.width > 0 && size.height > 0) lastSurfaceSize = size;
}

function surfaceSize(): Size {
  if (lastSurfaceSize) return lastSurfaceSize;
  const w = Dimensions.get('window');
  return { width: w.width, height: Math.max(1, w.height - TOPBAR_ESTIMATE) };
}

/** The kind a card of this target gets (a document's card follows the document: note or document). */
function cardKindOf(target: CardTarget, refId: Id): CanvasCardKind {
  if (target === 'item') return 'item';
  return useAppStore.getState().docIndex.get(refId)?.kind === 'note' ? 'note' : 'document';
}

/** Does the target lie on the pinboard already? */
export function liesOn(canvasId: Id, target: CardTarget, refId: Id): boolean {
  return !!useAppStore.getState().canvasCards.get(canvasId)?.has(canvasCardId(canvasId, target === 'item' ? 'item' : 'document', refId));
}

/**
 * „Anzeigen“ (requirement 1, goToCard): to the pinboard with the card chosen; the camera flies to it once the surface stands on that
 * pinboard (its remembered view is placed first). In the pinboard already: only the choice and the flight.
 */
export function showCardOnCanvas(canvasId: Id, cardId: Id): void {
  chooseCanvas(canvasId);
  useCanvasUi.getState().select([cardId]);
  requestCardShow(canvasId, cardId);
  if (currentView() === 'canvas') {
    const host = canvasHost();
    if (host?.canvasId === canvasId) host.select(cardId);
    else router.setParams({ card: cardId });
    return;
  }
  // the view left keeps its state (r12fs/fs5, V284)
  enterView('canvas');
  router.navigate({ pathname: VIEW_PATH.canvas, params: { card: cardId } });
}

/**
 * Lays the target on the pinboard (requirement 1): in the middle of its remembered view, else of „Einpassen“; ONE undo entry, the
 * toast with „Anzeigen“ and „Rückgängig“ – or, where it lies already, „Liegt schon auf …“ with „Anzeigen“ and no second card.
 */
export async function placeOnCanvas(canvasId: Id, target: CardTarget, refId: Id): Promise<Id | undefined> {
  const s = useAppStore.getState();
  const canvas = s.canvases.find((c) => c.id === canvasId);
  if (!canvas) return undefined;
  const kind = cardKindOf(target, refId);
  // the visible surface of this pinboard knows its camera; otherwise the remembered view (read from the flags on the first use)
  const host = canvasHost();
  const view = host?.canvasId === canvasId ? host.camera() : (useCanvasView.getState().views[canvasId] ?? (await loadCanvasView(canvasId)));
  const size = host?.canvasId === canvasId ? host.size() : surfaceSize();
  const rects = [...(useAppStore.getState().canvasCards.get(canvasId)?.values() ?? [])].map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.height ?? CARD_SIZES[c.kind].minHeight }));
  const at = placementOrigin(kind, view, rects, size);
  const cardId = canvasCardId(canvasId, kind, refId);
  const name = canvas.title;
  const notice: PlaceNotice = {
    placed: `Auf „${name}“ gelegt`,
    existing: `Liegt schon auf „${name}“`,
    action: { label: 'Anzeigen', run: () => showCardOnCanvas(canvasId, cardId) },
  };
  const placed = target === 'item' ? await s.placeItemOnCanvas(canvasId, refId, at.x, at.y, notice) : await s.placeDocumentOnCanvas(canvasId, refId, at.x, at.y, notice);
  return placed?.cardId;
}

/**
 * r14-pt (E61): „Öffnen“ in the toast of a transfer – that pinboard with the cards chosen, the first of them in view. The choice opens
 * no panel and, at the phone, no page: one wants to see the pinboard, not a card's details.
 */
export function openCardsOnCanvas(canvasId: Id, cardIds: readonly Id[]): void {
  chooseCanvas(canvasId);
  useCanvasUi.getState().stopEdit();
  useCanvasUi.getState().setPanelOpen(false);
  useCanvasUi.getState().select(cardIds);
  const first = cardIds[cardIds.length - 1];
  if (first) requestCardShow(canvasId, first);
  if (currentView() !== 'canvas') enterView('canvas');
  // from the card's page at the phone back to the pinboard as well
  router.navigate(VIEW_PATH.canvas);
}

/**
 * r14-pt (E61) „Auf Pinnwand kopieren …“ and „Auf Pinnwand verschieben …“: the cards (of one pinboard) onto the pinboard `canvasId` –
 * their arrangement in the middle of its view, on free ground (core/canvas/transfer.ts) –, ONE undo entry, the toast with „Öffnen“.
 * One stays where one is; moved cards leave the choice.
 */
export async function transferToCanvas(cardIds: readonly Id[], canvasId: Id, mode: TransferMode): Promise<Id[]> {
  const s = useAppStore.getState();
  const cards = cardIds.map((id) => findCanvasCard(s.canvasCards, id)).filter((c): c is CanvasCard => !!c);
  if (cards.length === 0) return [];
  const ui = useCanvasUi.getState();
  // a card being written in saves and ends its writing first (as „Als Aufgabe anlegen …“)
  if (ui.editing && cardIds.includes(ui.editing.id)) ui.stopEdit();
  const there = [...(s.canvasCards.get(canvasId)?.values() ?? [])];
  const { go } = transferSplit(cards, there, mode, targetThere);
  const host = canvasHost();
  const view = useCanvasView.getState().views[canvasId] ?? (await loadCanvasView(canvasId));
  // the cards as drawn: the surface that shows them knows their heights exactly
  const drawn = new Map((host && host.canvasId === cards[0].canvasId ? host.rects() : []).map((r) => [r.id, r]));
  const rects = go.map((c) => drawn.get(c.id) ?? cardRectsOf([c])[0]);
  const at = transferOrigin(rects, cardRectsOf(there), view, surfaceSize());
  const { created } = await useAppStore.getState().transferCards(cardIds, canvasId, mode, at, (ids) => ({ label: TRANSFER_OPEN, run: () => openCardsOnCanvas(canvasId, ids) }));
  if (mode === 'move' && created.length) {
    const left = useCanvasUi.getState().selected.filter((id) => findCanvasCard(useAppStore.getState().canvasCards, id));
    if (left.length !== useCanvasUi.getState().selected.length) {
      useCanvasUi.getState().select(left);
      if (left.length === 0) canvasHost()?.select(undefined);
    }
  }
  return created;
}

/**
 * The menu row „Auf Pinnwand legen …“ with one row per pinboard (its name; LIES_THERE where the target lies already – the
 * row still shows it: „Liegt schon auf …“ with „Anzeigen“).
 */
export function placeOnCanvasRow(target: CardTarget, refId: Id, opts: { ruleBefore?: boolean; touch?: boolean } = {}): ContextMenuItem {
  const canvases = useAppStore.getState().canvases;
  return {
    key: 'pinboard',
    Icon: PinboardIcon,
    // r14-gf17 (K16): the name of the one table, as the details' chip
    label: ACTION_NAMES.placeOnCanvas,
    ruleBefore: opts.ruleBefore,
    submenu: canvases.map((c) => ({
      key: `pinboard-${c.id}`,
      Icon: PinboardIcon,
      label: c.title,
      hint: liesOn(c.id, target, refId) ? LIES_THERE : undefined,
      accessibilityLabel: liesOn(c.id, target, refId) ? `${c.title} – ${LIES_THERE}` : `Auf „${c.title}“ legen`,
      onPress: () => void placeOnCanvas(c.id, target, refId),
    })),
  };
}
