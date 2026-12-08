// Click to write (U-E1, r13-u2; shared since r13-g9): a text at rest that a click without movement turns into its field, with
// the caret where the click hit; a drag over the text marks it and stays reading (U-E1: „ein Zug mit der Maus markiert weiter
// Text“). Used by the detail card's title and by the short note (NoteText: the details and the detail card). Web only – natively
// the text's own onPress writes at the end.

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { stripSoftHyphens } from '@/core/layout/hyphenation';

/** A press that travels less than this is a click into the text (writes); more is a drag that marks (U-E1, U-E8). */
export const CLICK_SLOP = 4;

/**
 * Web: the place of a DOM position inside `el` in its plain text – counted over all its text nodes (the text shell parts a text at
 * its <wbr>s, r14-kt) without the soft hyphens drawn in it: a place in a hyphenated word was too far right by one per hyphen.
 */
function plainOffset(el: Element, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(node, offset);
  return stripSoftHyphens(before.toString()).length;
}

/**
 * Web: the character offset in the plain text under the window point (x, y) inside `el` (the read text), else undefined. Only a text
 * node counts – a point on a sign or a padding beside the text says nothing about the caret (the writing then starts at the end).
 */
export function caretAt(el: Element, x: number, y: number): number | undefined {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const pos = doc.caretPositionFromPoint?.(x, y);
  const range = pos ? null : document.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode ?? range?.startContainer;
  if (!node || !el.contains(node) || node.nodeType !== Node.TEXT_NODE) return undefined;
  return plainOffset(el, node, pos ? pos.offset : (range?.startOffset ?? 0));
}

/**
 * Web: a click without movement into `ref`'s element (the read text or its row) and no marked text afterwards – the caret it hit
 * (undefined: no character under the point); a drag that marked text stays reading. Mouse, pen and finger alike (pointer events).
 */
export function useClickToWrite(ref: RefObject<unknown>, onWrite: (caret: number | undefined) => void, active: boolean): void {
  const latest = useRef(onWrite);
  useLayoutEffect(() => {
    latest.current = onWrite;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !active) return;
    const el = ref.current as HTMLElement | null;
    if (!el?.addEventListener) return;
    let down: { x: number; y: number; id: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && el.contains(sel.anchorNode)) return;
      latest.current(caretAt(el, e.clientX, e.clientY));
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, [ref, active]);
}

/** Web: put the caret at `at` once the field has the focus (autoFocus sets it at the end first). */
export function placeCaret(e: unknown, at: number): void {
  if (Platform.OS !== 'web') return;
  const target = (e as { target?: unknown }).target;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) target.setSelectionRange(at, at);
}
