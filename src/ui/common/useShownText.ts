// The text a view draws where its width is not known before it is laid out (r13-si1, SI-E1): the phone's card, a tray chip, the
// touch preview in the calendar. The first render draws the plain text; before the browser paints, a layout effect reads the text
// box's width and – only where a word does not fit a line alone – swaps in the text with soft hyphens (measureText shownText), so
// the first paint and the first onLayout already show it. A ResizeObserver follows later width changes, but only for a text with
// a word that could be hyphenated at all (SI-E4), and renders only when the shown text changes. Natively the Text's onLayout gives
// the width (one render more for such a title, as the native measurement corrects once).

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform } from 'react-native';

import { dotBreaks, mayBreakInside } from '@/core/layout/hyphenation';
import { dotsOnly, shownText, subscribeTitleMetrics, type TitleFace } from '@/ui/common/measureText';

const WEB = Platform.OS === 'web';
const useIsoLayoutEffect = WEB ? useLayoutEffect : useEffect;

/** Could any word of the text be hyphenated (SI-E4) or break after a dot (r14-kt)? Only such texts follow their width. */
export function mayHyphenate(text: string): boolean {
  return text.split(/\s+/).some(mayBreakInside);
}

export interface ShownText {
  /** The text to draw (the text itself, or with soft hyphens in the words that do not fit a line alone). */
  shown: string;
  /** Natively: the Text's layout gives the width. */
  onLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * A text only as wide as its own line (a column's name in the calendar's bar, a chip of the tray) changes its width by so many px when
 * a break mark parts the kerning of two letters („Dr.Tassilo“) – without this it would swing between the two in every frame (R14-KT-B6).
 */
const OWN_SHIFT = 4;

/** Could the text break in a face without syllables (r14-kt: only after the dots of an address)? */
const mayBreakAtDots = (text: string): boolean => text.includes('.') && text.split(/\s+/).some((w) => dotBreaks(w).length > 0);

/**
 * `ref`: the caller's ref on the Text that draws it (web: its content box gives the width), or on a box `inset` px wider than it – a
 * Text only as wide as its own line (the details' title) must not give the width its breaks depend on.
 */
export function useShownText(text: string, face: TitleFace, ref: RefObject<unknown>, inset = 0): ShownText {
  const width = useRef(0);
  // the shown text with the text it belongs to: after a change of the text the old one is never drawn
  const [shown, setShown] = useState({ text, shown: text });
  const candidate = dotsOnly(face) ? WEB && mayBreakAtDots(text) : mayHyphenate(text);
  const draw = useCallback(
    (w: number) => {
      const next = candidate && w > 0 ? shownText(text, w, face) : text;
      setShown((prev) => (prev.text === text && prev.shown === next ? prev : { text, shown: next }));
    },
    [candidate, text, face],
  );
  const update = useCallback(() => draw(width.current), [draw]);

  useIsoLayoutEffect(() => {
    if (!WEB) {
      update();
      return;
    }
    const el = ref.current as HTMLElement | null;
    if (!candidate || !el) {
      update();
      return;
    }
    width.current = el.clientWidth - inset;
    update();
    if (typeof ResizeObserver === 'undefined') return;
    let before = -1;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth - inset;
      if (w === width.current) return;
      // R14-KT-B6: back to the width before it by a px or two may be the text's own doing (a mark parts the kerning) – drawing for
      // each width in turn would swing between the two forever. R14-KT-B7: it may as well be the window's, so the text is drawn for
      // the narrower of the two: its marks stay unseen where a word fits, and no word ever breaks without one.
      const from = width.current;
      const swings = w === before && Math.abs(w - from) <= OWN_SHIFT;
      before = from;
      width.current = w;
      if (swings) draw(Math.min(w, from));
      else update();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [candidate, update, draw, ref, inset]);
  // the patterns or the face arrived after a provisional value: the same width, the text again
  useEffect(() => (candidate ? subscribeTitleMetrics(update) : undefined), [candidate, update]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      if (!candidate || Math.abs(w - width.current) < 0.5) return;
      width.current = w;
      update();
    },
    [candidate, update],
  );
  return { shown: candidate && shown.text === text ? shown.shown : text, onLayout: WEB || dotsOnly(face) ? undefined : onLayout };
}
