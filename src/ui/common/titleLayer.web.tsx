// The drawn title over its unchanged field, web (r14-kt, KE2, R14-NA-B1; rules: core/layout/titleLayer; native variant titleLayer.tsx).
// A textarea can hold neither a soft hyphen nor a <wbr> (ADR 0022 SI-E3), so a chosen element's title broke otherwise than the element
// and jumped. Where its wrap differs (measureText fieldWrapsAsDrawn), the field stays in its place – focus, value, keys, copy,
// screen reader – but unseen, and this layer draws the title over it as the element does, with a caret and a marking
// of its own. Presses on the text set the field's caret where the drawn character is; Pos1, Ende, up and down follow the drawn
// lines; left and right are the field's. The first input ends it (the host: `unchanged`) – then the normal field shows, its caret
// is where the layer's was. A text the system marks by itself at the touch (holding: its handles stand where the field's lines
// are) ends it too (`onLeave`).
// r14-zz (R14-ZZ-B1): the same for a done title of several lines – in a field the strike runs on over the space each line breaks at.
// Nothing renders per frame: the layer follows the field's box in a ResizeObserver, caret and marking are written into their
// elements. The text has no character of its own in the page's accessible content or in a copy (aria-hidden, not selectable).

import { useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { SOFT_HYPHEN } from '@/core/layout/hyphenation';
import { wordRangeAt } from '@/core/layout/titleEdit';
import { caretAtPoint, caretBox, caretByKey, type CharBox, type LayerCaret, markedBoxes } from '@/core/layout/titleLayer';
import { Text } from '@/ui/common/AppText';
import { fieldWrapsAsDrawn, subscribeTitleMetrics } from '@/ui/common/measureText';
import { struckApart, struckStyle } from '@/ui/common/struckText';

import type { TitleLayer, TitleLayerOptions } from './titleLayerTypes';

const CARET_MOUSE = 1;
const CARET_TOUCH = 2;
/** A press moved less than this (px) is a click (the hosts' CLICK_SLOP). */
const CLICK_SLOP = 10;
const BLINK = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }];
const BLINK_MS = 1060;

/** The field's text box inside its border box (a title field has no border; the details' has paddings). */
function contentOf(el: HTMLTextAreaElement): { left: number; top: number; width: number } {
  const cs = getComputedStyle(el);
  const pl = parseFloat(cs.paddingLeft) || 0;
  const pr = parseFloat(cs.paddingRight) || 0;
  return { left: pl, top: parseFloat(cs.paddingTop) || 0, width: el.clientWidth - pl - pr };
}

/** The layer's box on the page and its scale (a zoomed pinboard draws it larger or smaller than its own px). */
function frameOf(layer: HTMLElement): { left: number; top: number; scale: number } {
  const r = layer.getBoundingClientRect();
  return { left: r.left, top: r.top, scale: layer.offsetWidth > 0 && r.width > 0 ? r.width / layer.offsetWidth : 1 };
}

/** The boxes of the plain title's characters as the layer draws them, in the layer's own px. */
function charsOf(layer: HTMLElement, textEl: HTMLElement): CharBox[] {
  const f = frameOf(layer);
  const out: CharBox[] = [];
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const { data } = n as globalThis.Text;
    for (let i = 0; i < data.length; i++) {
      if (data[i] === SOFT_HYPHEN) continue;
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      // the last one: after a break at a soft hyphen a character also has a rect at the end of the line before
      let r: DOMRect | undefined;
      for (const x of Array.from(range.getClientRects())) if (x.height > 0) r = x;
      const prev = out[out.length - 1];
      // r14-zz: the space a struck title breaks at is dropped (pre-line): it has one empty rect at the line's end and one at the start of
      // the next – it belongs to the end, else Pos1 of the next line stood before it
      if (data[i] === ' ' && r?.width === 0) r = undefined;
      if (r) out.push({ left: (r.left - f.left) / f.scale, right: (r.right - f.left) / f.scale, top: (r.top - f.top) / f.scale, bottom: (r.bottom - f.top) / f.scale });
      // a space hanging over a line's end may have no box: at the end of the character before
      else out.push(prev ? { left: prev.right, right: prev.right, top: prev.top, bottom: prev.bottom } : { left: 0, right: 0, top: 0, bottom: 0 });
    }
  }
  return out;
}

/**
 * Lays the layer over its field and keeps it there: its box, its caret and marking, and the presses and keys that mean the drawn lines.
 * Returns the way back. The field's listeners run in the bubble phase: after the host's own (capture phase), which prevent the presses
 * that are the element's (beside the text), the rest of the opening tap and the third press of a triple click.
 */
function attach(el: HTMLTextAreaElement, layer: HTMLElement, textEl: HTMLElement, options: () => TitleLayerOptions): () => void {
  const marksEl = layer.firstElementChild as HTMLElement;
  const caretEl = layer.lastElementChild as HTMLElement;
  let chars: CharBox[] | undefined;
  const boxes = () => (chars ??= charsOf(layer, textEl));
  const backward = () => el.selectionDirection === 'backward';
  let caret: LayerCaret = { at: el.selectionEnd, lineEnd: false };
  /** What the layer itself last set: another marking at the touch is the system's. */
  let own: [number, number] = [el.selectionStart, el.selectionEnd];
  let touched = false;
  let press: { x: number; y: number; caret: LayerCaret } | null = null;
  caretEl.style.width = `${matchMedia('(pointer: coarse)').matches ? CARET_TOUCH : CARET_MOUSE}px`;
  const blink = caretEl.animate?.(BLINK, { duration: BLINK_MS, iterations: Infinity });

  const paint = () => {
    const all = boxes();
    const value = el.value;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const c = a === b && document.activeElement === el ? caretBox(value, all, caret) : undefined;
    caretEl.style.display = c ? 'block' : 'none';
    if (c) {
      // never cut off at the end of a full line
      caretEl.style.left = `${Math.min(c.x, layer.clientWidth - caretEl.offsetWidth)}px`;
      caretEl.style.top = `${c.top}px`;
      caretEl.style.height = `${c.bottom - c.top}px`;
      if (blink) blink.currentTime = 0;
    }
    marksEl.replaceChildren(
      ...(a === b ? [] : markedBoxes(value, all, a, b)).map((m) => {
        const d = document.createElement('div');
        d.style.cssText = `position:absolute;left:${m.left}px;top:${m.top}px;width:${m.right - m.left}px;height:${m.bottom - m.top}px;background-color:${options().markColor}`;
        return d;
      }),
    );
  };
  const place = () => {
    const { left, top, width } = contentOf(el);
    layer.style.left = `${el.offsetLeft + left}px`;
    layer.style.top = `${el.offsetTop + top}px`;
    layer.style.width = `${width}px`;
    // a growing field is as tall as the drawn lines (an explicit height beats field-sizing)
    if (options().grow) el.style.height = `${textEl.offsetHeight + el.offsetHeight - el.clientHeight + 2 * top}px`;
    chars = undefined;
    paint();
  };
  const set = (anchor: number, to: LayerCaret) => {
    caret = to;
    own = [Math.min(anchor, to.at), Math.max(anchor, to.at)];
    el.setSelectionRange(own[0], own[1], anchor > to.at ? 'backward' : 'forward');
    paint();
  };
  const anchorOf = () => (backward() ? el.selectionEnd : el.selectionStart);
  /** The caret of a point in the window. */
  const caretAt = (clientX: number, clientY: number): LayerCaret => {
    const f = frameOf(layer);
    return caretAtPoint(el.value, boxes(), (clientX - f.left) / f.scale, (clientY - f.top) / f.scale);
  };

  const onSelect = () => {
    const [a, b] = [el.selectionStart, el.selectionEnd];
    if (document.activeElement === el && touched && a !== b && (a !== own[0] || b !== own[1])) {
      options().onLeave();
      return;
    }
    follow();
    paint();
  };
  /** The caret where the field's is now (the field moved it: left, right, Strg+Pos1 …). */
  const follow = () => {
    const at = backward() ? el.selectionStart : el.selectionEnd;
    if (at !== caret.at) caret = { at, lineEnd: false };
  };
  const onDown = (e: PointerEvent) => {
    touched = e.pointerType === 'touch';
  };
  const onMove = (e: MouseEvent) => {
    if (press && options().marks()) set(press.caret.at, caretAt(e.clientX, e.clientY));
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove, true);
    if (el.selectionStart !== el.selectionEnd) options().onWrite();
  };
  // the field's own press would put its caret by its own lines
  const onMouseDown = (e: MouseEvent) => {
    press = null;
    if (e.button !== 0 || e.defaultPrevented) return;
    e.preventDefault();
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    const at = caretAt(e.clientX, e.clientY);
    if (e.detail === 2) {
      const word = wordRangeAt(el.value, at.at);
      set(word.start, { at: word.end, lineEnd: true });
      return;
    }
    press = { x: e.clientX, y: e.clientY, caret: e.shiftKey ? { at: anchorOf(), lineEnd: false } : at };
    set(press.caret.at, at);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, { capture: true, once: true });
  };
  // touch: the system's tap sets the field's caret once more after the press – back to the drawn place
  const onClick = (e: MouseEvent) => {
    const p = press;
    if (!p || !touched || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= CLICK_SLOP || !options().onText(e.clientX, e.clientY)) return;
    const again = () => {
      if (el.selectionStart !== p.caret.at || el.selectionEnd !== p.caret.at) set(p.caret.at, p.caret);
    };
    again();
    setTimeout(again, 0);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    touched = false;
    // two keys in a row: the second before the first one's selectionchange
    follow();
    const to = caretByKey(el.value, boxes(), caret, e.key);
    if (!to) return;
    e.preventDefault();
    set(e.shiftKey ? anchorOf() : to.at, to);
  };

  place();
  const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
  ro?.observe(el);
  window.addEventListener('pointerdown', onDown, true);
  el.addEventListener('mousedown', onMouseDown);
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('focus', paint);
  el.addEventListener('blur', paint);
  document.addEventListener('selectionchange', onSelect);
  return () => {
    if (options().grow) el.style.height = '';
    blink?.cancel();
    ro?.disconnect();
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('mouseup', onUp, true);
    el.removeEventListener('mousedown', onMouseDown);
    el.removeEventListener('click', onClick);
    el.removeEventListener('keydown', onKeyDown);
    el.removeEventListener('focus', paint);
    el.removeEventListener('blur', paint);
    document.removeEventListener('selectionchange', onSelect);
  };
}

export function useTitleLayer(o: TitleLayerOptions): TitleLayer {
  const { field, text, unchanged, done } = o;
  const struck = done && struckApart(text);
  const latest = useRef(o);
  useLayoutEffect(() => {
    latest.current = o;
  });
  // with the title it belongs to: another title's is never drawn
  const [layered, setLayered] = useState<{ text: string; drawn: string } | null>(null);
  const layerRef = useRef<View>(null);
  const textRef = useRef<Text>(null);
  const drawn = layered?.text === text ? layered.drawn : null;
  const on = unchanged && drawn !== null;

  // does the element draw the title in other lines than the field wraps it? Decided before the paint, and again when the width (the
  // details glide) or the font and patterns change
  useLayoutEffect(() => {
    const el = field.current as unknown as HTMLTextAreaElement | null;
    if (!unchanged || !el || typeof getComputedStyle !== 'function') return;
    const decide = () => {
      const { width } = contentOf(el);
      if (!(width > 0)) return;
      const cs = getComputedStyle(el);
      const next = latest.current.shownAt(width);
      const same = fieldWrapsAsDrawn(text, next, width, `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, struck);
      setLayered((prev) => (same ? null : prev && prev.text === text && prev.drawn === next ? prev : { text, drawn: next }));
    };
    decide();
    const off = subscribeTitleMetrics(decide);
    if (typeof ResizeObserver === 'undefined') return off;
    const ro = new ResizeObserver(decide);
    ro.observe(el);
    return () => {
      off();
      ro.disconnect();
    };
  }, [field, text, unchanged, struck]);

  useLayoutEffect(() => {
    const el = field.current as unknown as HTMLTextAreaElement | null;
    const layer = layerRef.current as unknown as HTMLElement | null;
    const textEl = textRef.current as unknown as HTMLElement | null;
    return on && el && layer && textEl ? attach(el, layer, textEl, () => latest.current) : undefined;
  }, [field, on, drawn]);

  const node = on ? (
    <View ref={layerRef} aria-hidden style={[LAYER, NO_SELECT]} {...LAYER_MARK}>
      <View style={FILL} />
      <Text ref={textRef} selectable={false} style={done ? [o.textStyle, struckStyle(text)] : o.textStyle}>
        {drawn}
      </Text>
      <Text style={[o.textStyle, CARET]} />
    </View>
  ) : null;
  return { on, shown: on && drawn !== null ? drawn : text, fieldStyle: on ? UNSEEN : null, fieldProps: null, node, onSelection: noSelection };
}

const noSelection = () => undefined;
/** Web: `data-titlelayer` on the layer (tests). */
const LAYER_MARK = { dataSet: { titlelayer: '1' } } as object;
const NO_SELECT = { userSelect: 'none', WebkitUserSelect: 'none', pointerEvents: 'none' } as object;
/**
 * Not quite 0: a field below 0.01 is out of reach natively, and the specs hold the web to the same rule. Its text and caret are
 * transparent anyway; the rest (its marking, spelling marks) is below one grey level.
 */
const UNSEEN = { opacity: 0.01, color: 'transparent', caretColor: 'transparent' } as object;
const LAYER = { position: 'absolute' } as const;
const FILL = { position: 'absolute', left: 0, top: 0 } as const;
/** The caret: a bar in the text's colour (a text element, so it takes the title's colour). */
const CARET = { position: 'absolute', display: 'none', backgroundColor: 'currentcolor', textDecorationLine: 'none' } as object;
