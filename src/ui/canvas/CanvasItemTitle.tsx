// An item card's title edited in the card on the pinboard (r12c/p17b requirement 6 „Elementkarte = Kasterl“, V029, B P10
// Anf. 1): a click or tap chooses the card, opens the details and puts the caret at the end of the title IN THE CARD (a double
// click at the clicked place); r14-gl4 (GL4b): it writes in the item's title session (ui/state/titleSession, as the board's and the
// calendar's fields) – every keystroke is the draft the details' title shows live, a click into that title moves the caret there
// (nothing saved). Enter and a click elsewhere save (one store action „Titel geändert“ with undo), Esc gives the start back and keeps
// the choice (one line, no breaks). Its own field, not the board's InlineTitle: that one shares one app-wide edit with the board and the
// calendar (the first mounted scene would take it), the pinboard's edit lives in canvasUi.
// R13-U3-B7 (U-E8 „Ziehen oder Text“ on the pinboard, rules in core/layout/titlePress as on the board, U4): after the click the
// title is only „gewählt“ – every pull drags the card, also over the text. It „schreibt“ once a character is typed or pasted, an
// arrow, Pos1/Ende or Umschalt key is pressed, a double or triple click (the whole title) or a click without movement hits the
// text, or the double action (Doppelklick, Enter, „Bearbeiten“) opened it; then a press exactly on its drawn lines belongs to the
// text: the field publishes them (`zone`, card-local world units, the same wrap as the board's) for the card's pan, which gives up
// in onTouchesDown, and the mouse shows the text cursor there, the hand beside it. A press beside the text sets no caret.
// r13-k1 (N093, K-E1): the field wraps and grows with its lines, the card with it (web: fit() and the card's Measured);
// natively without numberOfLines, which capped the multiline field at one line. A pasted line break becomes a space (before: removed,
// the words stuck together), at most TITLE_MAX_CHARS characters (core/layout/titleDraft); the caret stays where the paste put it.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { shownDone } from '@/core/domain/doneFilter';
import type { Item } from '@/core/domain/types';
import { DENSITY, type Density } from '@/core/layout/density';
import { onTitleText, type TitleZone, titleKeyAction } from '@/core/layout/titlePress';
import { TextInput } from '@/ui/common/AppText';
import { shownText, titleLineWidths } from '@/ui/common/measureText';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { typedStrike } from '@/ui/common/struckText';
import { TITLE_FIELD_MAX_LENGTH, takeTitleInput } from '@/ui/common/titleFieldInput';
import { useTitleLayer } from '@/ui/common/titleLayer';
import { cancelTitleSession, claimTitle, commitTitleSession, followTitle, leaveTitle, registerTitleWriter, titleDraftOf, titleMovedOn, titleSessionOf, typeTitle } from '@/ui/state/titleSession';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useCanvasUi } from './canvasUi';

/** A press moved less than this (px) is a click (the board's TAP_SLOP_PX). */
const CLICK_SLOP = 10;

export interface CanvasItemTitleProps {
  item: Item;
  theme: Theme;
  density: Density;
  caret: number | undefined;
  /** R13-U3-B7: where the card's pan reads the drawn title lines while the title writes (null otherwise). */
  zone?: SharedValue<TitleZone | null>;
  /** Natively the field's place in the card (world units, from the card's layout numbers – no DOM there). */
  nativeBox?: () => { left: number; top: number; width: number };
}

/** Web: the field's box in its card in world units (the card's page box is its layout size times the zoom). */
function fieldBox(el: HTMLTextAreaElement): { left: number; top: number; width: number; height: number } | null {
  const host = el.closest('[data-canvascard]') as HTMLElement | null;
  if (!host || !(host.offsetWidth > 0)) return null;
  const a = el.getBoundingClientRect();
  const b = host.getBoundingClientRect();
  const s = b.width / host.offsetWidth;
  if (!(s > 0)) return null;
  return { left: (a.left - b.left) / s, top: (a.top - b.top) / s, width: el.clientWidth, height: el.clientHeight };
}

export function CanvasItemTitle({ item, theme, density, caret, zone, nativeBox }: CanvasItemTitleProps) {
  // r14-gl4 (GL4b): the item's title session – the draft another place wrote (the details' title) goes on here
  const [text, setText] = useState(() => titleDraftOf(item.id) ?? item.title);
  const finished = useRef(false);
  const ref = useRef<TextInput>(null);
  const textRef = useRef(text);
  // this field's turn of the session (claimTitle at the mount): a blur takes the session unless another place took the caret since
  const turn = useRef(0);
  const lineHeight = DENSITY[density].titleLineHeight;
  const fontSize = TYPE.cardTitle;
  // U-E8: „gewählt“ after the click; the double action (Doppelklick, Enter, „Bearbeiten“) writes at once
  const [writing, setWriting] = useState(() => !!useCanvasUi.getState().editing?.writes);
  const writingRef = useRef(writing);
  const write = () => {
    if (writingRef.current) return;
    writingRef.current = true;
    setWriting(true);
  };
  const zonePublish = useRef<(() => void) | undefined>(undefined);
  // r14-kt (KE2): nothing typed yet – the title stands in the lines the card draws (breaks after „/“ and „.“ the field does not know)
  const [typed, setTyped] = useState(false);
  const drawnOver = useRef<string | null>(null);
  const textAtRef = useRef<(clientX: number, clientY: number) => boolean>(() => false);
  /** Widths of the lines the title stands in now. */
  const lineWidths = useCallback((value: string, width: number) => titleLineWidths(drawnOver.current ?? value, width, fontSize, drawnOver.current !== null), [fontSize]);
  // web: where the caret goes back after a cleaned paste (React writes the cleaned value, the browser puts the caret at the end)
  const caretBack = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretBack.current;
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (at === null || !el) return;
    caretBack.current = null;
    el.setSelectionRange?.(at, at);
  }, [text]);

  // web: the field grows with its lines (a textarea does not by itself); one row at first
  const fit = () => {
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (!el?.style || drawnOver.current !== null) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(() => {
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    // r14-gl4: this place takes the caret – the session moves here (nothing saved) or begins; while mounted it writes there
    turn.current = claimTitle(item.id, 'item');
    const unwrite = registerTitleWriter(item.id);
    fit();
    const len = textRef.current.length;
    if (el) {
      el.focus({ preventScroll: true });
      const at = caret === undefined ? len : Math.max(0, Math.min(len, caret));
      el.setSelectionRange?.(at, at);
    } else ref.current?.focus();
    // R13-U3-B7 (web): the presses in the field by state – as the board's title (InlineTitle)
    const textAt = (clientX: number, clientY: number): boolean => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const s = el.offsetWidth > 0 ? r.width / el.offsetWidth : 1;
      return onTitleText({ left: 0, top: 0, lineHeight, widths: lineWidths(el.value, el.clientWidth), height: el.clientHeight }, (clientX - r.left) / s, (clientY - r.top) / s);
    };
    textAtRef.current = textAt;
    // the tap that opened the field still sends its compatibility mousedown (at the finger, after the caret was set at the end): a
    // mousedown without a pointerdown of its own since the field opened is that rest and is prevented
    let ownPress = false;
    const onPointerDown = () => {
      ownPress = true;
    };
    let press: { id: number; x: number; y: number; onText: boolean } | null = null;
    const onFieldPointerDown = (e: PointerEvent) => {
      if (e.isPrimary) press = { id: e.pointerId, x: e.clientX, y: e.clientY, onText: textAt(e.clientX, e.clientY) };
    };
    const onFieldPointerUp = (e: PointerEvent) => {
      if (!el || !press || press.id !== e.pointerId) return;
      const clicked = Math.hypot(e.clientX - press.x, e.clientY - press.y) < CLICK_SLOP;
      // a click without movement exactly on the text (the caret jumps there), or text marked by the press: writing
      if ((clicked && press.onText) || el.selectionStart !== el.selectionEnd) write();
      press = null;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!ownPress) {
        e.preventDefault();
        return;
      }
      if (!el) return;
      // a triple click marks the whole title (U-E8)
      if (e.detail >= 3) {
        e.preventDefault();
        el.setSelectionRange(0, el.value.length);
        write();
        return;
      }
      // beside the text the press is the card's: no caret move (the card drags from 4 px)
      if (e.detail <= 1 && !textAt(e.clientX, e.clientY)) e.preventDefault();
    };
    const onDblClick = () => write();
    const onKeyDown = (e: KeyboardEvent) => {
      if (titleKeyAction(writingRef.current ? 'writing' : 'selected', e) === 'write') write();
    };
    if (el) {
      window.addEventListener('pointerdown', onPointerDown, true);
      el.addEventListener('pointerdown', onFieldPointerDown, true);
      el.addEventListener('pointerup', onFieldPointerUp, true);
      el.addEventListener('mousedown', onMouseDown, true);
      el.addEventListener('dblclick', onDblClick, true);
      el.addEventListener('keydown', onKeyDown, true);
    }
    return () => {
      if (el) {
        window.removeEventListener('pointerdown', onPointerDown, true);
        el.removeEventListener('pointerdown', onFieldPointerDown, true);
        el.removeEventListener('pointerup', onFieldPointerUp, true);
        el.removeEventListener('mousedown', onMouseDown, true);
        el.removeEventListener('dblclick', onDblClick, true);
        el.removeEventListener('keydown', onKeyDown, true);
      }
      unwrite();
      // unmounted while open (the card left the culling, another card was chosen): the session is taken – unless another place of
      // the item took the caret meanwhile (it writes on there)
      if (!finished.current && !titleMovedOn(item.id, turn.current)) commitTitleSession(item.id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the field opens
  }, []);

  // r14-gl4: the stored title changed from outside (a sync, an undo) – the session decides (followDrafts): an untouched draft
  // follows it, a typed one stays; the field takes only that, never another place's text
  useEffect(() => {
    if (finished.current) return;
    const next = followTitle(item.id, item.title);
    if (next === undefined || next === textRef.current) return;
    textRef.current = next;
    setText(next);
    zonePublish.current?.();
  }, [item.id, item.title]);

  // R13-U3-B7: while writing, the drawn lines go to the card's pan (a press on them is the text's); the web measures the field
  // (once, and again when its size changes), natively the card's layout numbers. The mouse shows it: the text cursor over the
  // text, the hand beside it and in „gewählt“.
  useEffect(() => {
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (el?.style) el.style.cursor = writing ? 'text' : 'grab';
    if (!zone || !writing) return;
    let box: { left: number; top: number; width: number; height?: number } | null | undefined = el ? fieldBox(el) : nativeBox?.();
    const publish = () => {
      if (box) zone.value = { left: box.left, top: box.top, lineHeight, widths: lineWidths(textRef.current, box.width), height: box.height };
    };
    publish();
    zonePublish.current = publish;
    const onMove = (e: PointerEvent) => {
      if (!el || e.pointerType !== 'mouse' || e.buttons !== 0 || !box) return;
      const host = el.closest('[data-canvascard]') as HTMLElement | null;
      if (!host) return;
      const b = host.getBoundingClientRect();
      const s = host.offsetWidth > 0 ? b.width / host.offsetWidth : 1;
      const cursor = onTitleText({ left: box.left, top: box.top, lineHeight, widths: lineWidths(el.value, box.width), height: box.height }, (e.clientX - b.left) / s, (e.clientY - b.top) / s) ? 'text' : 'grab';
      if (el.style.cursor !== cursor) el.style.cursor = cursor;
    };
    const ro =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            box = fieldBox(el);
            publish();
          })
        : undefined;
    if (el) {
      ro?.observe(el);
      el.addEventListener('pointermove', onMove);
    }
    return () => {
      ro?.disconnect();
      el?.removeEventListener('pointermove', onMove);
      zonePublish.current = undefined;
      zone.value = null;
    };
  }, [zone, writing, lineHeight, lineWidths, nativeBox]);

  // r14-gl4 (GL4b): Enter takes the session at once (one undo entry „Titel geändert“, one toast), Esc gives the start back, a blur
  // takes it unless another place of the item takes the caret meanwhile (the details' title: a move, nothing saved)
  const finish = (keep: boolean, byKey = false) => {
    if (finished.current) return;
    finished.current = true;
    if (!keep) cancelTitleSession(item.id);
    else if (byKey) commitTitleSession(item.id);
    else if (!titleMovedOn(item.id, turn.current)) leaveTitle(item.id, turn.current);
    useCanvasUi.getState().stopEdit();
  };

  // R14-ZZ-B3: once typed (the field shows itself) a done title of several lines has no strike until it is saved
  const strike = !shownDone(item) ? null : typed ? typedStrike(text) : styles.done;
  const textStyle = [{ fontFamily: FONT.uiMedium, fontSize, lineHeight, color: shownDone(item) ? theme.c.ink2 : theme.c.ink }, strike];
  const layer = useTitleLayer({
    field: ref,
    text,
    shownAt: (width) => shownText(text, width, 'pinboard'),
    unchanged: !typed && text === item.title,
    textStyle,
    done: shownDone(item),
    markColor: theme.c.accentLine,
    grow: true,
    marks: () => writingRef.current,
    onText: (x, y) => textAtRef.current(x, y),
    onWrite: write,
    onLeave: () => setTyped(true),
  });
  useLayoutEffect(() => {
    drawnOver.current = layer.on ? layer.shown : null;
    if (!layer.on) fit();
    zonePublish.current?.();
  }, [layer.on, layer.shown]);

  const input = (
    <TextInput
      ref={ref}
      value={text}
      multiline
      // web: one row to start (a textarea has two; fit() then takes its scroll height); natively it would cap the lines (r13-k1)
      {...(Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
      // natively the limit; on the web takeTitleInput counts it after the cleaning (R13-K1-B1)
      maxLength={TITLE_FIELD_MAX_LENGTH}
      accessibilityLabel="Titel"
      onChangeText={(v) => {
        // r13-k1: a pasted break (a run of them with the spaces around it, R13-K1-B1) becomes a space, at most TITLE_MAX_CHARS
        // counted after that (core/layout/titleDraft titleEdit, ui/common/titleFieldInput)
        const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
        const next = takeTitleInput(v, textRef.current, el, caretBack);
        // a character typed or pasted (U-E8): writing
        if (next !== textRef.current) {
          write();
          setTyped(true);
        }
        textRef.current = next;
        setText(next);
        zonePublish.current?.();
        // r14-gl4: the draft of every place (the details' title, the board's card); typed after another place took the caret (this
        // field kept its focus): it takes it back
        if (!titleSessionOf(item.id) || titleMovedOn(item.id, turn.current)) turn.current = claimTitle(item.id, 'item');
        typeTitle(item.id, next, 'item');
        requestAnimationFrame(fit);
      }}
      onBlur={() => finish(true)}
      onKeyPress={(e) => {
        const key = e.nativeEvent.key;
        // native (the web decides in its keydown listener): arrows, Pos1/Ende and Umschalt write
        if (Platform.OS !== 'web' && titleKeyAction(writingRef.current ? 'writing' : 'selected', { key }) === 'write') write();
        if (key === 'Enter') {
          (e as unknown as { preventDefault?: () => void }).preventDefault?.();
          finish(true, true);
        } else if (key === 'Escape') {
          // the edit's own Esc: discards, the choice stays (the surface's Esc does not see it)
          (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
          (e as unknown as { preventDefault?: () => void }).preventDefault?.();
          finish(false);
        }
      }}
      style={[styles.field, writing ? CALLOUT : null, { minHeight: lineHeight }, textStyle, layer.fieldStyle]}
      {...(Platform.OS === 'web' ? { dataSet: { cardtitlefield: item.id } } : {})}
    />
  );
  return (
    <>
      {input}
      {layer.node}
    </>
  );
}

/** Web: while writing, holding on the text shows the system's loupe and selection (the card's wrapper switches the callout off). */
const CALLOUT = (Platform.OS === 'web' ? { WebkitTouchCallout: 'default' } : {}) as object;

const styles = StyleSheet.create({
  done: { textDecorationLine: 'line-through' },
  // r13-gk1 (N187 R9): the title grows (fit), it never scrolls – a textarea has overflow auto by itself
  field: { padding: 0, margin: 0, borderWidth: 0, ...NO_OUTLINE, ...((Platform.OS === 'web' ? { resize: 'none', userSelect: 'text', overflow: 'hidden' } : {}) as object) },
});
