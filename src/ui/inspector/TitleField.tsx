// Titel in den Details (Design-Runde 9): erst Anzeige, bearbeitet wird gezielt. Ein Klick bearbeitet nur, wenn er den Text
// trifft oder knapp dahinter landet (24 px Toleranz); auf der übrigen Fläche des Feldes samt
// Rand bearbeitet der Doppelklick bzw. Doppeltipp. Enter oder Wegklicken speichert, Esc verwirft. Erledigt streicht den
// Titel dezent durch (Linie in muted, Text in ink2 – Kontrast bleibt, der Titel bleibt lesbar und bearbeitbar).
// Runde 11: am Touch bearbeitet ein Tipp irgendwo auf dem Feld (44 px hoch, D7) – der Finger trifft keine 24-px-Zone. Ein eben
// angelegtes Element (D6, autoEdit 'all') öffnet den Titel sofort, vollständig markiert: Tippen ersetzt „Neues Element“.
// r12s/p10: autoEdit 'end' opens it with the caret at the end – a tap on a card the overlay will cover is edited here (the card
// is out of sight, core/layout/titleEdit). While the title is typed in the card, `value` is that live text (the mirror). Enter
// and Esc then hand the focus to that card (onKeyEnd, P10-B1), as they do in the card itself – since the Sammel-Nachbesserung of
// Los B for every edit in the details; where no card takes it (phone page, card off screen) the focus stays on this title, never
// on the page.
// r13-k1 (N093, K-E1): the field wraps and grows with its lines while it is
// edited (before: one line that scrolled sideways) and the title at rest shows whole (at most 120 characters, before two lines);
// Enter still saves, a pasted line break becomes a space (core/layout/titleDraft). The web sizes the field by its content
// (field-sizing, else its scroll height), natively a multiline field grows by itself.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, Pressable, type PressableStateCallbackType, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native';

import { lineBreaksToSpaces } from '@/core/layout/titleDraft';
import { Text, TextInput } from '@/ui/common/AppText';
import { caretAt, caretAtPress, type ReadFace } from '@/ui/common/clickToWrite';
import { shownText } from '@/ui/common/measureText';
import { struckStyle, typedStrike } from '@/ui/common/struckText';
import { TITLE_FIELD_MAX_LENGTH } from '@/ui/common/titleFieldInput';
import { useTitleLayer } from '@/ui/common/titleLayer';
import { useShownText } from '@/ui/common/useShownText';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Toleranz hinter dem letzten Zeichen, in der ein einzelner Klick noch bearbeitet. */
export const TITLE_TAIL_SLACK = 24;
/** Zweiter Klick auf das Feld innerhalb dieser Frist bearbeitet (Systemwert der Doppelklick-Zeit 400–500 ms). */
export const TITLE_DOUBLE_MS = 450;

/** The text zone's room left of the title at rest (its hover surface; the negative margin keeps the text in place). */
const TEXT_ZONE_PAD_LEFT = 4;
/** The text zone's room above the title at rest (styles.textZone paddingVertical). */
const TEXT_ZONE_PAD_V = 2;

const WEB_TEXT_CURSOR = (Platform.OS === 'web' ? { cursor: 'text' } : {}) as object;
/** So lange nach einem Öffnen von außen (autoEdit) gilt ein Fokusverlust als Rest des öffnenden Tipps (wie DOUBLE_TAP_MS). */
const AUTO_OPEN_GUARD_MS = 350;

/**
 * Web: the focus this blur hands on is the rest of the tap that opened the edit from outside – it goes nowhere (the page) or to a
 * card or block (the compatibility mousedown of that tap, the overlay had not slid over it yet). Any other target is deliberate.
 */
function isOpeningRest(e: unknown): boolean {
  const next = (e as { nativeEvent?: { relatedTarget?: unknown } }).nativeEvent?.relatedTarget;
  if (typeof Element === 'undefined' || !(next instanceof Element)) return true;
  return !!next.closest('[data-itemid]') && next.tagName !== 'INPUT' && next.tagName !== 'TEXTAREA';
}
const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as object;
/**
 * Web (R14-GF5-G3): a marked title – a new item's „Neue Aufgabe“ – in the palette's tone, not the browser's system blue:
 * `selectionColor` sets only the caret there; the rule `[data-titlefield]::selection` (src/app/_layout.tsx) gives the highlight
 * accentLine, as the board's and the calendar's title fields natively (InlineTitle uses this mark too).
 */
export const TITLE_SELECTION = (Platform.OS === 'web' ? { dataSet: { titlefield: '1' } } : {}) as object;
/** Enter saves in the multiline field: the web submits and blurs, natively blurAndSubmit (as the details' note). */
const ENTER_ENDS = (Platform.OS === 'web' ? { blurOnSubmit: true } : { submitBehavior: 'blurAndSubmit' }) as object;
/**
 * Web: the field as tall as its lines (CSS field-sizing); natively a multiline field grows by itself. r13-gk1 (N187 R9): a title
 * field never scrolls (a textarea has overflow auto by itself).
 */
const GROW_STYLE = (Platform.OS === 'web' ? { fieldSizing: 'content', resize: 'none', overflow: 'hidden' } : {}) as object;
const FIELD_SIZING = Platform.OS === 'web' && typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

export interface TitleFieldProps {
  theme: Theme;
  value: string;
  done: boolean;
  onChange: (text: string) => void;
  /**
   * Speichern (Enter, Wegklicken); der Aufrufer prüft Länge und Änderung. r14-gl4: `byKey` – Enter (the edit is taken at once),
   * else a blur (the title session waits whether another place of the item takes the caret).
   */
  onCommit: (byKey?: boolean) => void;
  /** r14-gl4: the edit begins (a press, a request from outside) – called at once, before the field shows (the session moves here). */
  onStart?: () => void;
  /**
   * r14-gl4 (R14-GL4-B1), web: a tap of just now on another place of the item left the caret here (that place opens no field) – the
   * blur the rest of that tap causes (onto the item or nowhere) gives the focus back, as right after an opening from outside.
   */
  holdsCaret?: () => boolean;
  /** Verwerfen (Esc): der Aufrufer setzt den Entwurf auf den gespeicherten Titel zurück. */
  onCancel: () => void;
  onEditingChange?: (editing: boolean) => void;
  /** Touch-Bedienung: ein Tipp auf das Feld bearbeitet, das Feld ist 44 px hoch. */
  touch?: boolean;
  /** Sofort bearbeiten: 'all' den ganzen Titel markiert (eben angelegtes Element, D6), 'end' mit dem Cursor am Ende (r12s/p10). */
  autoEdit?: 'all' | 'end';
  /**
   * The edit has just ended by a key – Enter (saved) or Esc (discarded), not by a blur – after onCommit/onCancel, while this field
   * still has the focus: the caller may hand the focus on (r12s/p10, P10-B1: to the item's card or block) and returns whether it
   * did. Web: if not (or without a handler), the focus goes to this title's own button – never to the page.
   */
  onKeyEnd?: () => boolean;
  /**
   * Shown in muted where the title is empty – in the field while editing and in its place while not (a document's title derived
   * from its text, r12c/p15b route `doc/[id]`). Default „Titel“.
   */
  placeholder?: string;
}

export function TitleField({ theme, value, done, onChange, onCommit, onCancel, onStart, holdsCaret, onEditingChange, touch = false, autoEdit, onKeyEnd, placeholder = 'Titel' }: TitleFieldProps) {
  const [editing, setEditing] = useState(!!autoEdit);
  // r14-kt (KE2): something was typed since the field opened – until then the title stands in the lines it has at rest (breaks
  // after „/“ and „.“ the field does not know)
  const [typed, setTyped] = useState(false);
  const lastFramePress = useRef(0);
  const finished = useRef(false);
  const inputRef = useRef<TextInput>(null);
  // web: after Enter/Esc the focus goes to the card (onKeyEnd) or, failing that, back to this title's button once it stands again
  const titleButtonRef = useRef<View>(null);
  const focusTitleButton = useRef(false);
  // markiert öffnen (frisch angelegt): gilt für das erste Öffnen, danach wieder Cursor ans Ende
  const selectAll = useRef(autoEdit === 'all');
  // r14-gf5 (requirement 4, N215-4): natively a new item's title is marked whole when the field takes the focus (UIKit's
  // selectAll; the phone's details of a new item) – a selection set before the focus (until 1.0.0) was lost, the first letter was
  // appended. Used up by the first change.
  const [markOnFocus, setMarkOnFocus] = useState(autoEdit === 'all' && Platform.OS !== 'web');
  // when the edit was opened from outside (autoEdit): a blur right after it is the rest of the tap that opened it (r12s/p10)
  const autoOpenedAt = useRef(0);
  // r14-gl4: the latest onStart (the title session's claim), kept before the effects below run
  const startRef = useRef(onStart);
  useLayoutEffect(() => {
    startRef.current = onStart;
  });
  // opened from outside right at the mount (the details of a tapped card the overlay covers, a new item on the phone)
  useEffect(() => {
    if (!autoEdit) return;
    autoOpenedAt.current = Date.now();
    // r14-gl4: an edit that opens with the field begins as a started one does
    startRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Montieren
  }, []);

  // r14-gl4 (G-E9 requirement 3): the caret a press on the read title hit – set once the field has the focus (web) or as its first
  // selection (natively, released by the first change of the selection)
  const caretAtStart = useRef<number | undefined>(undefined);
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const start = useCallback((at?: number) => {
    finished.current = false;
    caretAtStart.current = at;
    if (Platform.OS !== 'web' && at !== undefined) setSelection({ start: at, end: at });
    startRef.current?.();
    setTyped(false);
    setEditing(true);
  }, []);

  // frisch angelegt bzw. zum Bearbeiten hierher geschickt, nachdem das Feld schon stand (Markierung kam später an): jetzt öffnen.
  // Only when a request ARRIVES: a running one can turn from 'all' to 'end' – the save of a new item's typed title (Enter) clears
  // its fresh mark in the same commit that closes the field, and the field opened again at once (the phone kept its keyboard up)
  const lastAutoEdit = useRef(autoEdit);
  useEffect(() => {
    const was = lastAutoEdit.current;
    lastAutoEdit.current = autoEdit;
    if (!autoEdit || was || editing) return;
    selectAll.current = autoEdit === 'all';
    setMarkOnFocus(autoEdit === 'all' && Platform.OS !== 'web');
    autoOpenedAt.current = Date.now();
    // opening on request from outside (a new item, a tapped card the overlay covers)
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel auf autoEdit
  }, [autoEdit]);

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  useEffect(() => {
    if (editing || !focusTitleButton.current) return;
    focusTitleButton.current = false;
    const el = titleButtonRef.current as unknown as (HTMLElement & { focus(o?: { preventScroll?: boolean }): void }) | null;
    if (el && (document.activeElement === document.body || document.activeElement === null)) el.focus({ preventScroll: true });
  }, [editing]);

  const strike = done ? ({ textDecorationLine: 'line-through', textDecorationColor: theme.c.muted } as object) : null;
  const ink = done ? theme.c.ink2 : theme.c.ink;
  const layer = useTitleLayer({
    field: inputRef,
    text: value,
    shownAt: (width) => shownText(value, width, 'details'),
    unchanged: editing && !typed,
    textStyle: [styles.text, strike, { fontFamily: FONT.uiSemibold, color: ink }],
    done,
    markColor: theme.c.accentLine,
    grow: true,
    marks: () => true,
    onText: () => true,
    onWrite: () => undefined,
    onLeave: () => setTyped(true),
  });

  // r13-k1, web without field-sizing: the field follows its lines (scroll height)
  useLayoutEffect(() => {
    if (!editing || FIELD_SIZING || Platform.OS !== 'web') return;
    const el = inputRef.current as unknown as HTMLTextAreaElement | null;
    if (!el?.style || layer.on) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editing, value, layer.on]);

  const endByKey = () => {
    const handed = onKeyEnd?.() ?? false;
    if (Platform.OS === 'web' && !handed) focusTitleButton.current = true;
  };

  // Web: markiert öffnen erst nach dem Fokussieren durch autoFocus (sonst setzt der Browser den Cursor danach ans Ende).
  // The focus handler selects at once already; this frame only makes up for a browser that dropped that selection (Safari wants it
  // later) – never after a key: the first key typed at once would be selected and replaced by the second (S-ABN-1)
  useEffect(() => {
    if (!editing || !selectAll.current || Platform.OS !== 'web') return;
    const raf = requestAnimationFrame(() => {
      const el = inputRef.current as unknown as HTMLInputElement | null;
      if (!el || !selectAll.current) return;
      selectAll.current = false;
      el.focus();
      el.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [editing]);

  const finish = useCallback(
    (keep: boolean, byKey = false) => {
      if (finished.current) return;
      finished.current = true;
      setEditing(false);
      if (keep) onCommit(byKey);
      else onCancel();
    },
    [onCommit, onCancel],
  );

  // Doppelklick/Doppeltipp irgendwo auf dem Feld (Fläche und Rand); der Text selbst bearbeitet schon mit einem Klick. Am Touch
  // genügt ein Tipp auf das ganze Feld.
  const onFramePress = () => {
    if (touch) {
      start();
      return;
    }
    const now = Date.now();
    if (now - lastFramePress.current < TITLE_DOUBLE_MS) {
      lastFramePress.current = 0;
      start();
    } else lastFramePress.current = now;
  };

  const frameMin = touch ? { minHeight: TOUCH_TARGET_MIN } : null;

  if (editing) {
    return (
      <View style={[styles.frame, frameMin, { borderBottomColor: theme.c.accent, borderBottomWidth: 2, paddingBottom: 3 }]}>
        <TextInput
          ref={inputRef}
          value={value}
          autoFocus
          multiline
          // r14-gl4 (KP-14): natively the limit, as the card's field (the web cuts in the caller, Array.from)
          maxLength={TITLE_FIELD_MAX_LENGTH}
          {...ENTER_ENDS}
          {...(Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
          selectTextOnFocus={markOnFocus}
          selection={selection && { start: Math.min(selection.start, value.length), end: Math.min(selection.end, value.length) }}
          onSelectionChange={selection ? () => setSelection(undefined) : undefined}
          onChangeText={(text) => {
            // typed: the selection made at the opening is used up (the frame above must not select again)
            selectAll.current = false;
            setTyped(true);
            if (markOnFocus) setMarkOnFocus(false);
            // r13-k1: a pasted break is a space – a title has no breaks
            onChange(lineBreaksToSpaces(text));
          }}
          onFocus={(e) => {
            if (Platform.OS !== 'web') return;
            // the event's own node: autoFocus focuses at the mount, before React attaches the ref (inputRef is still null then –
            // the selection then waited for the next frame, and a key typed at once came first: S-ABN-1)
            const target = (e as unknown as { target?: unknown }).target;
            const el = (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement ? target : inputRef.current) as unknown as HTMLTextAreaElement | null;
            // frisch angelegt: alles markieren (Tippen ersetzt den Platzhalter-Titel, Effekt oben); sonst Cursor ans Ende – r14-gl4:
            // or where the press on the read title hit (once; a focus that comes back later keeps the field's own caret)
            const at = Math.min(caretAtStart.current ?? value.length, value.length);
            caretAtStart.current = undefined;
            if (selectAll.current) el?.select?.();
            else el?.setSelectionRange?.(at, at);
          }}
          onBlur={(e) => {
            // web, touch: the tap on a card that opened this edit still sends its compatibility mousedown – onto the card, the
            // overlay has not slid over it yet – and takes the focus (measured at 1024 and 820 touch: the edit ended at once).
            // Within that moment a focus that goes nowhere or onto a card comes back here; any other move ends the edit
            // r14-gl4 (R14-GL4-B1): so does the rest of a tap on a place of the item that left the caret here (holdsCaret)
            if (Platform.OS === 'web' && (Date.now() - autoOpenedAt.current < AUTO_OPEN_GUARD_MS || !!holdsCaret?.()) && isOpeningRest(e)) {
              setTimeout(() => {
                if (!finished.current) inputRef.current?.focus();
              }, 0);
              return;
            }
            finish(true);
          }}
          onSubmitEditing={() => {
            finish(true, true);
            endByKey();
          }}
          onKeyPress={(e) => {
            // any key (also an arrow that moves the caret) uses up the selection of the opening
            selectAll.current = false;
            if (e.nativeEvent.key !== 'Escape') return;
            // nur diese Ebene (D18): Esc verwirft den Entwurf, schließt aber nicht zugleich die Details
            (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
            finish(false);
            endByKey();
          }}
          placeholder={placeholder}
          accessibilityLabel="Titel"
          placeholderTextColor={theme.c.muted}
          selectionColor={theme.c.accent}
          {...TITLE_SELECTION}
          // R14-ZZ-B3: once typed (the field shows itself) a done title of several lines has no strike until it is saved
          style={[styles.input, NO_OUTLINE, GROW_STYLE, typed && done && !typedStrike(value) ? null : strike, { fontFamily: FONT.uiSemibold, color: ink }, layer.fieldStyle]}
        />
        {layer.node}
      </View>
    );
  }

  return (
    <RestingTitle
      theme={theme}
      text={value || placeholder}
      // r14-zz (R14-ZZ-B1): the strike ends at each line's last letter, as on the card
      textStyle={[styles.text, strike, done ? struckStyle(value) : null, { fontFamily: FONT.uiSemibold, color: value ? ink : theme.c.muted }]}
      frameStyle={frameMin}
      onFramePress={onFramePress}
      onTextPress={start}
      buttonRef={titleButtonRef}
    />
  );
}

/** The text zone's room beside the title's text; the field leaves the same room at its right (styles.input). */
const TITLE_INSET = TEXT_ZONE_PAD_LEFT + TITLE_TAIL_SLACK;

interface RestingTitleProps {
  theme: Theme;
  text: string;
  textStyle: StyleProp<TextStyle>;
  frameStyle: { minHeight: number } | null;
  onFramePress: () => void;
  /** A press on the text: `at` the caret it hit (undefined: at the end). */
  onTextPress: (at?: number) => void;
  buttonRef: RefObject<View | null>;
}

/** The details' title's face (natively the caret a tap on the read title sets, caretAtTextPoint). */
const READ_FACE: ReadFace = { weight: 'semibold', size: TYPE.h3, lineHeight: LINE.h3 };

/**
 * r14-gl4 (G-E9 requirement 3): web, the caret a press on the read title hit – the character under the pointer (caretAt); undefined:
 * at the end (a key that pressed the button, a point beside the text).
 */
function webCaret(e: GestureResponderEvent, textEl: unknown): number | undefined {
  const ne = e.nativeEvent as { clientX?: unknown; clientY?: unknown };
  if (typeof Element === 'undefined' || !(textEl instanceof Element) || typeof ne.clientX !== 'number' || typeof ne.clientY !== 'number') return undefined;
  return caretAt(textEl, ne.clientX, ne.clientY);
}

/** The title at rest. r14-kt (R14-KT-B2): an address that does not fit its line alone breaks after its dots. */
function RestingTitle({ theme, text, textStyle, frameStyle, onFramePress, onTextPress, buttonRef }: RestingTitleProps) {
  const frameRef = useRef<View>(null);
  const textRef = useRef<unknown>(null);
  const textWidth = useRef(0);
  // the text zone is only as wide as its text: its room comes from the frame
  const drawn = useShownText(text, 'details', frameRef, TITLE_INSET);
  return (
    <Pressable
      ref={frameRef}
      onPress={onFramePress}
      focusable={false}
      tabIndex={Platform.OS === 'web' ? -1 : undefined}
      style={({ hovered }: HoverState) => [styles.frame, frameStyle, { borderBottomColor: hovered ? theme.c.controlBorder : theme.c.controlEdge, borderBottomWidth: 1, paddingBottom: 4 }]}
    >
      <Pressable
        ref={buttonRef}
        onPress={(e) => onTextPress(Platform.OS === 'web' ? webCaret(e, textRef.current) : undefined)}
        accessibilityRole="button"
        accessibilityLabel={`Titel ändern: ${text}`}
        style={({ hovered }: HoverState) => [styles.textZone, WEB_TEXT_CURSOR, { backgroundColor: hovered ? theme.c.hover1 : 'transparent' }]}
      >
        {/* r13-k1: the whole title (at most 120 characters), no „…“ */}
        <Text
          ref={textRef as never}
          style={textStyle}
          onLayout={(e) => {
            textWidth.current = e.nativeEvent.layout.width;
          }}
          // r14-gl4 (requirement 7): natively the text's own press – GL2's caretAtPoint on the title's lines at the point in the text
          // (caretAtPress, the text's own width); a press beside the text (the zone's padding) writes at the end
          {...(Platform.OS === 'web' ? null : { onPress: (e: GestureResponderEvent) => onTextPress(caretAtPress(e, text, textWidth.current, READ_FACE)) })}
        >
          {drawn.shown}
        </Text>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minWidth: 0, minHeight: 36, justifyContent: 'center' },
  // Text plus Toleranz dahinter: nur hier genügt ein einzelner Klick
  textZone: { alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: TEXT_ZONE_PAD_V, paddingLeft: TEXT_ZONE_PAD_LEFT, marginLeft: -TEXT_ZONE_PAD_LEFT, paddingRight: TITLE_TAIL_SLACK, borderRadius: RADIUS.control },
  text: { fontSize: TYPE.h3, lineHeight: LINE.h3 },
  // r13-k1: wraps where the title at rest wraps (the text zone's 4 px and its tail slack) – the same lines, the same height
  input: { fontSize: TYPE.h3, lineHeight: LINE.h3, paddingVertical: 2, paddingLeft: 0, paddingRight: TITLE_INSET, backgroundColor: 'transparent', minHeight: 32, textAlignVertical: 'top' },
});
