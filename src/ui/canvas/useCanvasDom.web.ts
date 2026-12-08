// The pinboard's keyboard, clipboard and pointer in the web (r12c/p17b requirements 2, 6, 7): while the pinboard is the visible
// view, the keys go through canvasCommands (N, + − 0 1, Entf, arrows, Strg/Cmd+A/D, Enter, Esc) – never from a text field, a menu
// or a dialog; Strg/Cmd+Z/Y stay with useKeyboardShortcuts. Here, besides:
// - the roving focus (requirement 7, Konzept §9): the surface is one tab stop; Tab and Umschalt+Tab walk the cards in reading
//   order (y, then x – also cards that are not mounted: they mount first), after the last or before the first the focus leaves
//   the surface; focus means choice; Umschalt+F10 and the context-menu key open the card menu at the card; Esc with nothing
//   chosen hands the focus to the topbar;
// - Space held: a drag with the left button pans instead of drawing a marquee;
// - copy (Strg/Cmd+C writes the cards' plain text besides the copied cards) and paste (the copied cards, or a text as a new note
//   at the pointer) as the browser's own clipboard events;
// - the right click on a card opens the card menu at the pointer;
// - the pointer's last place over the surface (N and a paste put things there), and which card the mouse is over (grips).

import { usePathname } from 'expo-router';
import { type RefObject, useEffect } from 'react';
import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { EDGE_HIT_MOUSE, edgeBetween } from '@/core/canvas/edges';
import { isImageFileName, takesDroppedFiles } from '@/core/canvas/imageDrop';
import { stepInOrder } from '@/core/canvas/selection';
import type { Id } from '@/core/domain/types';
import type { ImageSourceInput } from '@/platform/assets/types';
import { VIEW_PATH } from '@/ui/app/views';
import { currentInputOrigin, inHiddenScene } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';

import { canvasHost, chooseEdge, chosenCards, chosenEdge, copyChosenSync, openFreeMenu, pasteHere, placeImagesHere } from './canvasActions';
import { controlsAt } from './CanvasCardControls';
import { type CanvasCommand, canvasKeyboardCommand, emitCanvasCommand } from './canvasCommands';
import { edgeAtWorld } from './CanvasEdges';
import { watchCanvasHover } from './canvasHover';
import { pressAsksMenu } from './canvasPointer';
import { primaryCard, useCanvasUi } from './canvasUi';

/**
 * The pictures of a clipboard or a drop (r13-s6) as inputs of the media; r13-g15: also a file without a type whose name ends like a
 * picture (Windows gives a HEIC none – decoding decides then).
 */
function imageFiles(data: DataTransfer | null | undefined): ImageSourceInput[] {
  return Array.from(data?.files ?? [])
    .filter((f) => f.type.toLowerCase().startsWith('image/') || (f.type === '' && isImageFileName(f.name)))
    .map((blob) => ({ blob, name: blob.name }));
}

const typesOf = (data: DataTransfer | null | undefined): string[] => Array.from(data?.types ?? []);

export interface CanvasDomOptions {
  surfaceRef: RefObject<View | null>;
  /** The pinboard is the visible view (not the phone: there a tap opens the card's route, the keys stay off). */
  active: boolean;
  /** The pointer's last place over the surface (page px). */
  pointer: { current: { x: number; y: number } | undefined };
  spaceHeld: SharedValue<number>;
  /** Moves the focus onto a card (mounted first, chosen, brought into view). */
  focusCardRef: { current: (id: Id) => void };
  /** The cards in reading order. */
  order: () => readonly Id[];
  /** The middle mouse button pans the view (requirement 2: „Leertaste+Ziehen oder mittlere Taste verschiebt“). */
  middlePan: { begin(): void; move(dx: number, dy: number): void; end(): void };
}

function isEditable(el: EventTarget | null): boolean {
  const h = el as HTMLElement | null;
  if (!h || typeof h.tagName !== 'string') return false;
  return h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT' || h.isContentEditable;
}

/** A menu, a dialog or a popup holds the focus (its own keys). */
function inLayer(el: Element | null): boolean {
  return !!(el as HTMLElement | null)?.closest?.('[role="menu"],[role="dialog"],[role="alertdialog"],[aria-modal="true"]');
}

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The tab stops of the page in DOM order outside hidden scenes. */
function tabStops(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => !inHiddenScene(el) && el.offsetParent !== null);
}

/** Leaves the surface with the focus: the next tab stop after it (dir 1) or the one before it (−1). */
function focusOutside(surface: HTMLElement, dir: 1 | -1): void {
  const stops = tabStops().filter((el) => !surface.contains(el) || el === surface);
  const i = stops.indexOf(surface);
  const next = i < 0 ? undefined : dir > 0 ? stops[i + 1] : stops[i - 1];
  if (next) next.focus();
  else (document.activeElement as HTMLElement | null)?.blur?.();
}

/** r13-z0: the middle of a connection on the page (its menu by keys, Umschalt+F10). */
function edgeMiddlePage(edgeId: Id): { x: number; y: number } | undefined {
  const h = canvasHost();
  const edge = h ? useAppStore.getState().canvasEdges.get(h.canvasId)?.get(edgeId) : undefined;
  if (!h || !edge) return undefined;
  const rects = h.rects();
  const a = rects.find((r) => r.id === edge.fromCardId);
  const b = rects.find((r) => r.id === edge.toCardId);
  if (!a || !b) return undefined;
  const g = edgeBetween(a, b);
  return h.pageAt({ x: g.mx, y: g.my });
}

/** The topbar's first control of the visible view (requirement 7: „ein weiteres Esc gibt den Fokus an die Kopfzeile“). */
function focusTopbar(): void {
  const bar = document.querySelector('[data-tabscene="active"] [role="toolbar"]');
  const first = bar?.querySelector<HTMLElement>(TABBABLE + ', [role="button"], [role="tab"]');
  first?.focus();
}

export function useCanvasDom({ surfaceRef, active, pointer, spaceHeld, focusCardRef, order, middlePan }: CanvasDomOptions): void {
  const pathname = usePathname();
  const visible = active && pathname === VIEW_PATH.canvas;
  useEffect(() => {
    const surface = surfaceRef.current as unknown as HTMLElement | null;
    if (!visible || !surface || typeof document === 'undefined') return;
    const unhover = watchCanvasHover(surface);

    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    // the middle button: pans while held (the window follows the pointer; no autoscroll of the browser)
    let middle: { x: number; y: number; id: number } | undefined;
    const onMiddleMove = (e: PointerEvent) => {
      if (middle && e.pointerId === middle.id) middlePan.move(e.clientX - middle.x, e.clientY - middle.y);
    };
    const onMiddleUp = (e: PointerEvent) => {
      if (!middle || e.pointerId !== middle.id) return;
      middle = undefined;
      window.removeEventListener('pointermove', onMiddleMove, true);
      window.removeEventListener('pointerup', onMiddleUp, true);
      window.removeEventListener('pointercancel', onMiddleUp, true);
      middlePan.end();
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 1 || e.pointerType !== 'mouse' || middle) return;
      e.preventDefault();
      middle = { x: e.clientX, y: e.clientY, id: e.pointerId };
      middlePan.begin();
      window.addEventListener('pointermove', onMiddleMove, true);
      window.addEventListener('pointerup', onMiddleUp, true);
      window.addEventListener('pointercancel', onMiddleUp, true);
    };
    const onMouseDown = (e: MouseEvent) => {
      // Windows starts its autoscroll on the middle button's mousedown
      if (e.button === 1) e.preventDefault();
    };
    const onOut = () => {
      pointer.current = undefined;
    };

    const focusedCard = (): Id | undefined => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !surface.contains(el)) return undefined;
      return (el.closest('[data-canvascard]') as HTMLElement | null)?.dataset.canvascard;
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = (e.target as Element | null) ?? document.activeElement;
      if (isEditable(target) || inLayer(document.activeElement)) return;
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Space held: the left button pans (only from the surface or the page itself – a focused button keeps its own Space)
        const el = document.activeElement;
        if (el === document.body || (el && surface.contains(el))) {
          spaceHeld.value = 1;
          e.preventDefault();
        }
        return;
      }
      const raw = canvasKeyboardCommand(e);
      if (!raw) return;
      // r13-z0 (Z-E3): in the target mode of „Verbinden mit …“ the arrows walk the cards like Tab (the focus picks the target)
      const cmd: CanvasCommand = raw.kind === 'nudge' && useCanvasUi.getState().connecting ? { kind: 'tab', dir: raw.delta.x + raw.delta.y > 0 ? 1 : -1 } : raw;
      const inSurface = !!document.activeElement && surface.contains(document.activeElement);
      const consume = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (cmd.kind === 'tab') {
        if (!inSurface) return;
        const next = stepInOrder(order(), focusedCard(), cmd.dir);
        consume();
        if (next) focusCardRef.current(next);
        else focusOutside(surface, cmd.dir);
        return;
      }
      // a focused control outside the surface (a button of the topbar, a chip) keeps Enter and the arrows
      const el = document.activeElement as HTMLElement | null;
      const onControl = !!el && el !== document.body && !surface.contains(el);
      if (onControl && (cmd.kind === 'open' || cmd.kind === 'nudge' || cmd.kind === 'remove')) return;
      if (cmd.kind === 'menu') {
        const id = primaryCard(useCanvasUi.getState().selected) ?? focusedCard();
        // r13-z0 (Z-E4): with a connection chosen, Umschalt+F10 opens its menu at its middle
        const edge = id ? undefined : chosenEdge();
        if (edge) {
          const at = edgeMiddlePage(edge);
          if (!at) return;
          consume();
          useCanvasUi.getState().showEdgeMenu({ edgeId: edge, anchor: { point: at } });
          return;
        }
        if (!id) return;
        const card = surface.querySelector(`[data-canvascard="${CSS.escape(id)}"]`);
        const r = card?.getBoundingClientRect();
        if (!r) return;
        consume();
        const ui = useCanvasUi.getState();
        const ids = ui.selected.includes(id) ? [...ui.selected] : [id];
        ui.showMenu({ cardIds: ids, anchor: { point: { x: r.left + Math.min(24, r.width / 2), y: r.top + Math.min(24, r.height / 2) } }, from: 'card' });
        return;
      }
      if (cmd.kind === 'copy') return; // the browser's copy event below
      if (cmd.kind === 'escape') {
        // r13-gk4: with the arrow on, Esc ends it (runCanvasCommand) before it hands the focus to the topbar
        if (useCanvasUi.getState().tool === 'select' && useCanvasUi.getState().selected.length === 0 && !chosenEdge()) {
          if (inSurface) {
            consume();
            focusTopbar();
          }
          return;
        }
      }
      if (emitCanvasCommand(cmd, e.repeat)) consume();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceHeld.value = 0;
    };
    const onBlur = () => {
      spaceHeld.value = 0;
    };

    const onCopy = (e: ClipboardEvent) => {
      if (isEditable(e.target) || inLayer(document.activeElement)) return;
      if ((window.getSelection()?.toString() ?? '') !== '') return;
      const ids = chosenCards();
      if (ids.length === 0) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', copyChosenSync(ids));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target) || inLayer(document.activeElement)) return;
      // r13-s6: pictures in the clipboard become image cards at the pointer
      const images = imageFiles(e.clipboardData);
      e.preventDefault();
      if (images.length) {
        void placeImagesHere(images, 'paste');
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      void pasteHere(text);
    };
    // r13-s6: files dragged from the system onto the surface – pictures become image cards where they are dropped. r13-g15 (G15-E3):
    // never what a field took already (a writing field puts the picture into its text) or what falls over a field; what the surface
    // does not take, the window guard (dropGuard.web.ts) turns away; a file out of a web page only while TAKE_WEB_PAGE_FILES (G15-E5)
    const takes = (e: DragEvent) => !e.defaultPrevented && !isEditable(e.target) && takesDroppedFiles(typesOf(e.dataTransfer));
    const onDragOver = (e: DragEvent) => {
      if (!takes(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    const onDrop = (e: DragEvent) => {
      if (!takes(e)) return;
      e.preventDefault();
      pointer.current = { x: e.clientX, y: e.clientY };
      const images = imageFiles(e.dataTransfer);
      // G15-E1: the row's middle at the drop point
      if (images.length) void placeImagesHere(images, 'drop', canvasHost()?.worldAt(e.clientX, e.clientY));
    };

    const onContext = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-canvascard]') as HTMLElement | null;
      const id = el?.dataset.canvascard;
      // r13-z0 (Z-E4): a right click on a connection's line chooses it and opens its menu at the pointer – never on a card's own
      // controls beside it (R13-Z0-B9: the grips, the „⋯“ and the field chip keep their presses, as the tap does since R13-Z0-B5)
      if (!id && !isEditable(e.target)) {
        const h = canvasHost();
        const w = h?.worldAt(e.clientX, e.clientY);
        const zoom = h?.camera().zoom ?? 1;
        const own = !!(e.target as Element | null)?.closest?.('[data-cardcontrols]') || (!!w && !!h && controlsAt(w.x, w.y, zoom, (cid) => h.rects().find((r) => r.id === cid)));
        const edge = w && h && !own ? edgeAtWorld(w.x, w.y, EDGE_HIT_MOUSE / zoom) : undefined;
        if (edge) {
          e.preventDefault();
          chooseEdge(edge.id);
          useCanvasUi.getState().showEdgeMenu({ edgeId: edge.id, anchor: { point: { x: e.clientX, y: e.clientY } } });
          return;
        }
        // r14-pt (E61): the menu of the free area; a finger's long press (Android sends contextmenu for it) is the hold's own
        // (CanvasSurface surfaceHold)
        if (own) return;
        if (!pressAsksMenu() || openFreeMenu({ x: e.clientX, y: e.clientY })) e.preventDefault();
        return;
      }
      if (!id || !useAppStore.getState().canvasCards.size) return;
      if (isEditable(e.target)) return;
      e.preventDefault();
      // r14-pt (E26): a finger's hold opens the menu when it lets go (CanvasSurface holdMenu) – not in the middle of the lift
      // (R14-PT-B3: the mouse's right button and a pen's side button open it here, at the pointer)
      if (!pressAsksMenu()) return;
      const ui = useCanvasUi.getState();
      const ids = ui.selected.includes(id) ? [...ui.selected] : [id];
      if (!ui.selected.includes(id)) ui.select([id]);
      ui.showMenu({ cardIds: ids, anchor: { point: { x: e.clientX, y: e.clientY } }, from: 'card' });
    };

    // the surface itself took the focus (Tab from before it): the chosen card or the first in reading order holds it instead
    const onFocusIn = (e: FocusEvent) => {
      // only a focus that came by key (Tab): a click on the surface or a card is its own choice
      if (e.target !== surface || currentInputOrigin() !== 'key') return;
      const ids = order();
      const chosen = primaryCard(useCanvasUi.getState().selected);
      const first = chosen && ids.includes(chosen) ? chosen : ids[0];
      if (first) focusCardRef.current(first);
    };

    // a focus somewhere outside the visible part (a card's control at the edge, a focus returned to a button that moved) makes the
    // browser scroll a clipping ancestor of the surface – the whole pinboard slid 246 px aside after an undo. Nothing around the
    // surface scrolls on purpose: such a scroll is put back at once
    const onScroll = (e: Event) => {
      const el = e.target as Element | null;
      if (!el || !(el instanceof Element) || !el.contains(surface)) return;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
      if (el.scrollTop !== 0) el.scrollTop = 0;
    };
    document.addEventListener('scroll', onScroll, true);
    surface.addEventListener('pointermove', onMove, { passive: true });
    surface.addEventListener('pointerdown', onDown);
    surface.addEventListener('mousedown', onMouseDown);
    surface.addEventListener('pointerleave', onOut, { passive: true });
    surface.addEventListener('contextmenu', onContext);
    surface.addEventListener('focusin', onFocusIn);
    surface.addEventListener('dragover', onDragOver);
    surface.addEventListener('drop', onDrop);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    window.addEventListener('blur', onBlur);
    return () => {
      unhover();
      document.removeEventListener('scroll', onScroll, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerdown', onDown);
      surface.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('pointermove', onMiddleMove, true);
      window.removeEventListener('pointerup', onMiddleUp, true);
      window.removeEventListener('pointercancel', onMiddleUp, true);
      surface.removeEventListener('pointerleave', onOut);
      surface.removeEventListener('contextmenu', onContext);
      surface.removeEventListener('focusin', onFocusIn);
      surface.removeEventListener('dragover', onDragOver);
      surface.removeEventListener('drop', onDrop);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
      window.removeEventListener('blur', onBlur);
      spaceHeld.value = 0;
    };
  }, [visible, surfaceRef, pointer, spaceHeld, focusCardRef, order, middlePan]);
}
