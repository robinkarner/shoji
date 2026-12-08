// Focus of the small popups of the edit mode (r12s/p12: the palette of a column's colour dot, the confirmation of its X), web
// only. On open the focus goes to the element matching `initial` inside the panel (RN-Web's Modal mounts its content in the
// commit, so in the next frame); on close it goes back to the trigger once the modal is gone – its focus trap would otherwise
// keep it (CODEKARTE, Fallstricke RN-Web). Arrow keys move between the panel's `[role="radio"]` items when `radios` is set.

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { Platform, type View } from 'react-native';

import type { AnchorRect } from '@/core/layout/menuPlacement';
import { currentInputOrigin, returnFocus } from '@/ui/common/useKeyboardShortcuts';

/**
 * The trigger's rectangle in the window and, in the web, the element to give the focus back to (the popups stand below their
 * trigger: the colour dot, the X, and – r12s/p13 – the „Fächer“ field of a cell in the edit mode).
 */
export function anchorOf(view: View | null, done: (rect: AnchorRect, el: HTMLElement | null) => void): void {
  if (!view) return;
  if (Platform.OS === 'web') {
    const el = view as unknown as HTMLElement;
    const measure = () => {
      const r = el.getBoundingClientRect?.();
      if (r && el.isConnected !== false) done({ x: r.left, y: r.top, width: r.width, height: r.height }, el);
    };
    // Nachbesserung r14-kl (R14-KL-G2): inside a layer whose content moves when its press ends (the calendar's card: the reading
    // title comes back, 56 px) the trigger is measured after that release and its layout – the menu opened 56 px above its chip
    const held = el.closest?.(PRESS_HELD) as HTMLElement | null | undefined;
    if (held) afterRelease(held, measure);
    else measure();
    return;
  }
  view.measureInWindow((x, y, width, height) => done({ x, y, width, height }, null));
}

/** Web: a layer marks a running press whose release moves its content (`data-pressheld`, the calendar's DetailCard). */
const PRESS_HELD = '[data-pressheld]';
/** The longest wait for that release (the card's own end of a press without a click: PRESS_RELEASE_MS 700). */
const PRESS_HELD_MAX_MS = 900;

/** Runs `then` after `layer` dropped its press mark and two frames (the commit, the layout and its observers placed it). */
function afterRelease(layer: HTMLElement, then: () => void): void {
  let done = false;
  const mo = new MutationObserver(() => {
    if (!layer.hasAttribute('data-pressheld')) run();
  });
  const limit = setTimeout(run, PRESS_HELD_MAX_MS);
  mo.observe(layer, { attributes: true, attributeFilter: ['data-pressheld'] });
  function run(): void {
    if (done) return;
    done = true;
    mo.disconnect();
    clearTimeout(limit);
    requestAnimationFrame(() => requestAnimationFrame(then));
  }
}

function asElement(node: unknown): HTMLElement | null {
  return node && typeof (node as HTMLElement).querySelector === 'function' ? (node as HTMLElement) : null;
}

/** What Tab reaches inside a panel, in document order (r13-g27): fields, buttons and the roving tab stop of a grid. */
const TAB_STOPS = 'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex="0"]';

function tabStops(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(TAB_STOPS)].filter((el) => el.getAttribute('aria-disabled') !== 'true' && el.getClientRects().length > 0);
}

/**
 * `trapTab` (r13-g27, the date picker: a text field, buttons and a grid with one roving stop): Tab and Umschalt+Tab wrap at the
 * panel's last and first stop. RN-Web's modal trap would bring the focus back too, but to the first or last element that takes a
 * focus by script – the grid's last day, not its stop.
 */
export function usePopupFocus(open: boolean, panelRef: RefObject<unknown>, opts: { initial: string; returnTo: HTMLElement | null; radios?: boolean; trapTab?: boolean }): void {
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof document === 'undefined') return;
    // opened by the mouse or the keyboard: the trigger gets the focus back with that origin (no ring after a click)
    const openedBy = currentInputOrigin();
    // the trigger as it was when the popup opened (after the close the request – and with it returnTo – is gone)
    const target = optsRef.current.returnTo;
    const raf = requestAnimationFrame(() => asElement(panelRef.current)?.querySelector<HTMLElement>(optsRef.current.initial)?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && optsRef.current.trapTab && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const panel = asElement(panelRef.current);
        const active = document.activeElement as HTMLElement | null;
        if (!panel || !active || !panel.contains(active)) return;
        const stops = tabStops(panel);
        if (stops.length === 0) return;
        const i = stops.indexOf(active);
        const to = e.shiftKey ? (i <= 0 ? stops[stops.length - 1] : null) : i < 0 || i === stops.length - 1 ? stops[0] : null;
        if (!to) return;
        e.preventDefault();
        to.focus();
        return;
      }
      if (!optsRef.current.radios) return;
      const panel = asElement(panelRef.current);
      if (!panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>('[role="radio"]')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || items.length === 0) return;
      const cols = Number(panel.dataset.cols ?? items.length);
      let next = -1;
      if (e.key === 'ArrowRight') next = (i + 1) % items.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + items.length) % items.length;
      // down and up within the grid: in the last (first) row the focus stays
      else if (e.key === 'ArrowDown') next = i + cols < items.length ? i + cols : i;
      else if (e.key === 'ArrowUp') next = i - cols >= 0 ? i - cols : i;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      if (next < 0) return;
      e.preventDefault();
      e.stopPropagation();
      items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
      requestAnimationFrame(() => {
        if (target && target.isConnected && (document.activeElement === document.body || document.activeElement === null)) returnFocus(target, openedBy);
      });
    };
  }, [open, panelRef]);
}
