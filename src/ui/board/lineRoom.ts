// How far the second line of a card gives way (r14-zz; the rule: core/layout/secondLine): the width the line has, and the number of
// steps that follows from it – one primitive per card, so a card renders only when its line changes. Where the width comes from:
// - the board: the layout's own title width of the card (shownTitles.ts) – nothing is measured, so the glide of the columns (the
//   details open) reads no layout per frame and only the cards whose line changes render, once, at the width they come to;
// - a card of a known width (the pinboard): that width;
// - elsewhere (the phone's card, its gap and its ghost): the card's own body, read before the paint and after each change of its size
//   (as useShownText), natively by onLayout.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, type View } from 'react-native';

import type { Id } from '@/core/domain/types';
import { monoTextWidth, subscribeTitleMetrics, uiTextWidth } from '@/ui/common/measureText';
import { estimateWidth } from '@/ui/common/DurationSign';
import type { LineMeasure } from '@/core/layout/secondLine';
import { TYPE } from '@/ui/theme/tokens';

import { useBoardLineLevel } from './shownTitles';

const WEB = Platform.OS === 'web';

/** The widths of the meta line's texts (CardView: FONT.ui and FONT.mono at TYPE.chip, the estimate as DurationSign draws it). */
export const META_MEASURE: LineMeasure = {
  ui: (text) => uiTextWidth(text, TYPE.chip),
  mono: (text) => monoTextWidth(text, TYPE.chip),
  estimate: estimateWidth,
};

/** Where a card's line takes its width from. */
export interface LineWidth {
  /**
   * The board's card (or its ghost): the layout's title width of this item (`fallback` before the first layout) and what the title
   * leaves of the text area (`extra`: the reserve of a routine's `Repeat`, routineTitleExtra).
   */
  board?: { id: Id; fallback: number; extra: number };
  /** The width of the text area is known (the pinboard's card). */
  room?: number;
  /** Elsewhere: this box's width less `inset` (the checkbox's reserve) is the text area. */
  ref: RefObject<View | null>;
  inset: number;
}

export interface LineLevel {
  level: number;
  /** Natively where the width is measured: on the box of `ref`. */
  onLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * `choose`: the steps the line gives way in a text area so wide (secondLine cardLineLevel, formLevel). `key`: what `choose` depends
 * on, as one string – measured cards choose anew when it changes. `active` false: the card has no such line (level 0).
 */
export function useLineLevel(w: LineWidth, key: string, choose: (width: number) => number, active: boolean): LineLevel {
  const { ref, inset, room } = w;
  const extra = w.board?.extra ?? 0;
  const onBoard = useBoardLineLevel(active && w.board ? w.board.id : undefined, w.board?.fallback ?? 0, (titleWidth) => choose(titleWidth + extra));
  const measures = active && !w.board && room === undefined;
  const width = useRef(0);
  const latest = useRef(choose);
  // the level with the content it belongs to: after a change of the content the line stands whole until the effect below reckoned it
  const [own, setOwn] = useState({ key, level: 0 });
  useLayoutEffect(() => {
    latest.current = choose;
  });
  const update = useCallback(() => {
    const level = width.current > 0 ? latest.current(width.current) : 0;
    setOwn((prev) => (prev.key === key && prev.level === level ? prev : { key, level }));
  }, [key]);
  useLayoutEffect(() => {
    if (!measures) return;
    if (!WEB) {
      update();
      return;
    }
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    const read = () => {
      width.current = el.clientWidth - inset;
      update();
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measures, update, ref, inset]);
  // the face arrived after a provisional width
  useEffect(() => (measures ? subscribeTitleMetrics(update) : undefined), [measures, update]);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const next = e.nativeEvent.layout.width - inset;
      if (Math.abs(next - width.current) < 0.5) return;
      width.current = next;
      update();
    },
    [inset, update],
  );
  if (!active) return { level: 0 };
  if (w.board) return { level: onBoard };
  if (room !== undefined) return { level: choose(room) };
  return { level: own.key === key ? own.level : 0, onLayout: WEB ? undefined : onLayout };
}
