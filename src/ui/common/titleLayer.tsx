// The drawn title over its unchanged field, natively (r14-kt, KE2, R14-NA-B1; the web variant with the reasons: titleLayer.web.tsx;
// rules: core/layout/titleLayer). The system's field can hold no soft hyphen, so while nothing is typed its text and caret are
// transparent (a view of opacity 0 takes no touch on iOS) and a Text draws the title over it exactly as the element does, with a
// caret at the field's. A tap on the drawn text: the system puts the caret where ITS lines have the point; the place in the drawn
// lines comes from the lines the Text reports (onTextLayout), shared out by Inter's character widths, and is set after the system's.
// The first input, or text the system marks (its handles stand at the field's lines), shows the normal field.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, type TextLayoutEvent, type TextStyle, View } from 'react-native';

import { BREAK_MARK, SOFT_HYPHEN } from '@/core/layout/hyphenation';
import { textWidth } from '@/core/layout/textWidth';
import { caretAtPoint, caretBox, type CharBox, type LayerCaret, reportedChars } from '@/core/layout/titleLayer';
import { Text, type TextInput } from '@/ui/common/AppText';
import { fieldWrapsAsDrawn } from '@/ui/common/measureText';

import type { TitleLayer, TitleLayerOptions } from './titleLayerTypes';

/** A tap: less movement (px) and time (ms) than this – longer is the system's (the loupe moves the caret). */
const TAP_SLOP = 10;
const TAP_MS = 350;
/** The system sets its caret within this long after a tap; until then the drawn place is set again. */
const HOLD_MS = 400;
const BLINK_MS = 530;
const CARET_W = 2;
const MARKS = new Set([SOFT_HYPHEN, BREAK_MARK]);
const isMark = (c: string): boolean => MARKS.has(c);
const widthOf = (s: string): number => textWidth(s, 'medium');

export function useTitleLayer(o: TitleLayerOptions): TitleLayer {
  const { text, unchanged, box } = o;
  const latest = useRef(o);
  useLayoutEffect(() => {
    latest.current = o;
  });
  const width = box?.width ?? 0;
  const drawn = width > 0 ? o.shownAt(width) : text;
  const on = unchanged && width > 0 && !fieldWrapsAsDrawn(text, drawn, width, '');
  const [chars, setChars] = useState<CharBox[] | undefined>(undefined);
  const [caret, setCaret] = useState<LayerCaret>({ at: text.length, lineEnd: false });
  const [marked, setMarked] = useState(false);
  const pending = useRef<{ at: number; until: number } | null>(null);
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const boxOf = chars && on ? caretBox(text, chars, caret) : undefined;

  if (!on) return { on: false, shown: text, fieldStyle: null, fieldProps: null, node: null, onSelection: ignoreSelection };

  const fieldProps = {
    caretHidden: true,
    onTouchStart: (e: GestureResponderEvent) => {
      press.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, at: Date.now() };
    },
    onTouchEnd: (e: GestureResponderEvent) => {
      const p = press.current;
      press.current = null;
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      if (!p || !chars || Date.now() - p.at > TAP_MS || Math.hypot(pageX - p.x, pageY - p.y) >= TAP_SLOP) return;
      const to = caretAtPoint(text, chars, locationX, locationY);
      pending.current = { at: to.at, until: Date.now() + HOLD_MS };
      setCaret(to);
      latest.current.select?.(to.at);
      latest.current.onWrite();
    },
  };
  const onSelection = (start: number, end: number) => {
    const p = pending.current;
    if (p && Date.now() < p.until) {
      if (start !== p.at || end !== p.at) latest.current.select?.(p.at);
      return;
    }
    if (start !== end) {
      setMarked(true);
      latest.current.onLeave();
      return;
    }
    setMarked(false);
    if (start !== caret.at) setCaret({ at: start, lineEnd: false });
  };
  const node = (
    <View aria-hidden style={[styles.layer, { left: box?.x, top: box?.y, width }]}>
      <Text
        selectable={false}
        onTextLayout={(e: TextLayoutEvent) => {
          const lines = e.nativeEvent.lines.map(({ text: t, x, y, width: w, height }) => ({ text: t, x, y, width: w, height }));
          setChars(reportedChars(text, lines, widthOf, isMark));
          o.onLines?.(lines);
        }}
        style={o.textStyle}
      >
        {drawn}
      </Text>
      {boxOf && !marked ? <Caret key={caret.at} style={{ left: Math.min(boxOf.x, width - CARET_W), top: boxOf.top, height: boxOf.bottom - boxOf.top }} color={StyleSheet.flatten(o.textStyle)?.color} field={o.field} /> : null}
    </View>
  );
  // a growing field is as tall as the drawn lines
  const last = o.grow && chars ? chars[chars.length - 1] : undefined;
  return { on, shown: drawn, fieldStyle: last ? { ...UNSEEN, height: last.bottom } : UNSEEN, fieldProps, node, onSelection };
}

const ignoreSelection = () => undefined;
const UNSEEN = { color: 'transparent' } as const;

/** The caret: visible at once where it moves (its key), then blinking – only while the field has the focus. */
function Caret({ style, color, field }: { style: object; color: TextStyle['color']; field: RefObject<TextInput | null> }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const timer = setInterval(() => setShown((v) => !v && field.current?.isFocused?.() !== false), BLINK_MS);
    return () => clearInterval(timer);
  }, [field]);
  return <View style={[styles.caret, style, { backgroundColor: color, opacity: shown ? 1 : 0 }]} />;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', pointerEvents: 'none' },
  caret: { position: 'absolute', width: CARET_W },
});
