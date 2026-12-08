// Web side of „Klick in gelesenen Text = Schreiben an dieser Stelle“ (r13-u1, U-E1; native variant tapToWrite.ts): a click or tap
// without movement on the read card writes at the point. What stays as it was: a drag with the mouse selects text (a click that
// ends with a selection does nothing), Umschalt/Strg/Cmd/Alt-clicks are the browser's, checkboxes, links and buttons in the text
// keep their own press. The point's place in the text comes from the DOM: caretPositionFromPoint (caretRangeFromPoint in older
// WebKit) gives the text node and offset, the rendered text before and after it is the context markdownCaret looks up in the
// source. The switch runs inside the click (flushSync): the field takes the focus within the gesture, so a touch keyboard opens.
// r13-g10 (G10-E2 „der Text springt nicht“): the tap reports the centre of the clicked line (not the clicked pixel), and the way
// back names where a source offset stands in the read text (renderedLineY) – the anchor keeps the line itself in place.

import { type RefObject, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

import { isRenderedKey, type RenderedPoint, renderedKeyAt } from '@/core/domain/markdownCaret';

import type { WriteTap } from './writeTap';

export type { WriteTap };

/** Movement up to this many px still counts as a tap (Tipp = Loslassen ohne Bewegung). */
const TAP_SLOP = 4;
/** Elements in the read text that keep their own press. */
const OWN_PRESS = 'input, a, button, select, textarea, label, [role="button"], [role="checkbox"], [role="link"]';

interface CaretPosition {
  offsetNode: Node;
  offset: number;
}
type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => CaretPosition | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** The DOM position the browser names at the point (x, y) inside `root`; undefined outside it or without one. */
function caretNodeAt(root: HTMLElement, x: number, y: number): { node: Node; offset: number } | undefined {
  const doc = root.ownerDocument as CaretDocument;
  let node: Node | null = null;
  let offset = 0;
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) {
    node = pos.offsetNode;
    offset = pos.offset;
  } else {
    const range = doc.caretRangeFromPoint?.(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  return node && root.contains(node) ? { node, offset } : undefined;
}

/** The vertical centre (client px) of the character `[from, from + 1)` of a text node; undefined when it draws no box. */
function charCentre(text: Text, from: number): number | undefined {
  if (from < 0 || from >= text.length) return undefined;
  const range = text.ownerDocument.createRange();
  range.setStart(text, from);
  range.setEnd(text, from + 1);
  const r = range.getClientRects()[0] ?? range.getBoundingClientRect();
  return r && r.height > 0 ? r.top + r.height / 2 : undefined;
}

/**
 * r13-g10: the centre (client px) of the rendered line at the point – of the character the browser names there, else the one
 * before it; undefined without a text position (the caller keeps the clicked pixel).
 */
function lineCentreAt(root: HTMLElement, x: number, y: number): number | undefined {
  const at = caretNodeAt(root, x, y);
  if (!at || at.node.nodeType !== Node.TEXT_NODE) return undefined;
  const text = at.node as Text;
  return charCentre(text, at.offset) ?? charCentre(text, at.offset - 1);
}

/**
 * r13-g10 (write → read): the centre of the line on which the source offset `offset` of `markdown` stands in the read text `root`,
 * from its top (px) – the rendered key renderedKeyAt names, found by counting keys through the text nodes; undefined when the
 * context is not found or the key draws no box (the caller estimates by the share of the height).
 */
export function renderedLineY(root: unknown, markdown: string, offset: number): number | undefined {
  const el = asElement(root);
  if (!el) return undefined;
  const index = renderedKeyAt(markdown, offset, el.textContent ?? '');
  if (index === undefined) return undefined;
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const data = (n as Text).data;
    for (let i = 0; i < data.length; i++) {
      if (!isRenderedKey(data[i])) continue;
      if (seen === index) {
        const y = charCentre(n as Text, i);
        return y === undefined ? undefined : y - el.getBoundingClientRect().top;
      }
      seen++;
    }
  }
  return undefined;
}

/** The rendered text before and after the point (x, y) inside `root`; undefined when the browser names no text position there. */
export function renderedPointAt(root: HTMLElement, x: number, y: number): RenderedPoint | undefined {
  const doc = root.ownerDocument as CaretDocument;
  const at = caretNodeAt(root, x, y);
  if (!at) return undefined;
  const { node, offset } = at;
  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  const after = doc.createRange();
  after.selectNodeContents(root);
  after.setStart(node, offset);
  const length = node.nodeType === Node.TEXT_NODE ? (node as Text).length : -1;
  const lean = length < 0 ? undefined : offset === 0 ? 'after' : offset === length ? 'before' : undefined;
  return { before: before.toString(), after: after.toString(), lean };
}

/** Is the primary pointer pressed right now, and on what? (a capture listener on the window, installed once) */
let pressed = false;
let pressedOn: Element | null = null;
const afterRelease: ((on: Element | null) => void)[] = [];
function trackPress(): void {
  if (typeof window === 'undefined' || (window as unknown as { __appPressTrack?: boolean }).__appPressTrack) return;
  (window as unknown as { __appPressTrack?: boolean }).__appPressTrack = true;
  const release = () => {
    pressed = false;
    const on = pressedOn;
    // after the click of this release: the trailing events of the press are dispatched in the same task
    const run = afterRelease.splice(0);
    if (run.length) setTimeout(() => run.forEach((f) => f(on)), 0);
  };
  window.addEventListener(
    'pointerdown',
    (e) => {
      pressed = e.isPrimary;
      pressedOn = e.isPrimary && e.target instanceof Element ? e.target : null;
    },
    true,
  );
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}
trackPress();

/**
 * Runs `f` once the press now under way has ended – its click included – or at once without one (U-E1: a click away turns the
 * writing to reading only after that click has landed; turned at the press, the reading's layout could move under the pointer and
 * the click land elsewhere, e.g. a checkbox of another view of the same document). `f` gets the element the press began on (null
 * without a press) – a press on the view switch is no click away (R13-U2-B6, BM-11).
 */
export function afterPress(f: (pressedOn: Element | null) => void): void {
  if (pressed) afterRelease.push(f);
  else f(null);
}

const asElement = (node: unknown): HTMLElement | null => (node && typeof (node as HTMLElement).addEventListener === 'function' ? (node as HTMLElement) : null);

/**
 * Listens for taps on the read area `ref` while `enabled` and reports them; returns the props for that area (web: none, the
 * listeners sit on its element). `blocked` is the native guard against a checkbox tap the renderer handles itself (unused here:
 * the DOM names the checkbox).
 */
export function useTapToWrite(ref: RefObject<unknown>, enabled: boolean, onTap: (tap: WriteTap) => void, _blocked?: (since: number) => boolean): object {
  const latest = useRef(onTap);
  useEffect(() => {
    latest.current = onTap;
  });
  useEffect(() => {
    const el = enabled ? asElement(ref.current) : null;
    if (!el) return;
    let down: { x: number; y: number; own: boolean } | null = null;
    const ownPress = (target: EventTarget | null) => {
      const own = (target as Element | null)?.closest?.(OWN_PRESS);
      return !!own && el.contains(own);
    };
    const onDown = (e: PointerEvent) => {
      down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, own: ownPress(e.target) } : null;
    };
    const onClick = (e: MouseEvent) => {
      const d = down;
      down = null;
      if (!d || e.button !== 0 || e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) return;
      // a drag that selected text: the selection stays (reading keeps text selectable)
      const selection = el.ownerDocument.getSelection();
      if (selection && !selection.isCollapsed) return;
      // a checkbox, link or button keeps its press – where it was pressed or where the click landed
      if (d.own || ownPress(e.target)) return;
      const rect = el.getBoundingClientRect();
      const offsetY = e.clientY - rect.top;
      // r13-g10: the clicked line's centre – one field keeps the line where it was, not the pixel the pointer hit
      const centre = lineCentreAt(el, e.clientX, e.clientY);
      const tap: WriteTap = { point: renderedPointAt(el, e.clientX, e.clientY), fraction: rect.height > 0 ? offsetY / rect.height : 0, offsetY, lineY: centre === undefined ? undefined : centre - rect.top };
      // within the gesture: the field mounts and takes the focus in this event (a touch keyboard only opens then)
      flushSync(() => latest.current(tap));
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClick);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClick);
    };
  }, [ref, enabled]);
  return NO_PROPS;
}

const NO_PROPS = {};

/**
 * r13-g10 (R13-K5-D12): runs a press's request to write within the press – the field mounts and takes the focus in this event, so
 * a touch keyboard opens (the tap on the free area below a document's text writes at its end).
 */
export function writeWithinPress(f: () => void): void {
  flushSync(f);
}
