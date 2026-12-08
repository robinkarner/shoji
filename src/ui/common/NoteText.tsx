// The short note as text (r13-g9; Robin N084 V392 „kurznotiz muss weiter rauf“, N098 V433 „zu unauffällig … oder zumindest
// weiter oben“, V434 „nicht permantentne schreibfeld“; G9-E1 to E4): ONE building block for the details (panel, overlay, the
// phone's page – variant „panel“) and the calendar's detail card (variant „card“, as it looked before, r13-u2).
// At rest the note is text, an empty one says „Kurznotiz hinzufügen“. A click or tap without movement writes at the place it hit
// (web, clickToWrite), a drag marks text and stays reading (U-E1); natively a tap writes at the end. Writing shows the same text
// at the same place with a 2-px accent line below; the field grows with its text (the panel up to NOTE_WRITE_LINES, then it
// scrolls inside). Enter ends (Umschalt+Enter breaks the line on the web), Esc calls onCancel (the details discard the draft, D18;
// the card saves, U-E1), a click beside takes it over (onCommit); closing and a switch are the owner's (the Inspector's
// commitOpenInputs and commitOnLeave take its draft). The draft belongs to the owner (value / onChange): this block keeps only
// whether it writes and where the caret goes.
// Limit and hint as r13-u1: at most NOTE_MAX_CHARS, a paste cut with a toast, from NOTE_HINT_CHARS „Länger? Als Dokument anlegen“.
// Panel (G9-E1): TYPE.body/LINE.body in ink (the detail card's type), at most PANEL_REST_LINES at rest with „…“, a quiet note sign before it; the text at rest is a tab
// stop (button „Kurznotiz bearbeiten“, G9-E4): Enter or Space writes at the end, Enter and Esc in the field hand the focus back.
// At the touch the row is at least 44 px high (a tap target), with the text in the same place while writing.
// r13-g24 (G24-E2, E5; Robin N098 V434 „hier muss auch bei wh syncing ermöglicht werden wenn man das will“): at a week item of an
// existing series (`series`) the switch „Für alle Wochen“ stands under the field while writing (panel: left; card: right beside
// the character hint, else left) – 28 px with the mouse, a 44-px target at the touch; a press on it never ends the writing (the
// field keeps the focus; by Tab the focus may rest on it). Switched on while other weeks have a note of their own, it asks below
// „n Wochen haben eine eigene Notiz:“ with „Behalten“ (the default) and „Ersetzen“. At rest a series' note has `Repeat` before it
// (tooltip „Gilt für alle Wochen“) instead of the note's sign. The switch and the answer belong to the owner like the draft.

import { FilePlus, Repeat, TextAlignStart } from 'lucide-react-native';
import { forwardRef, type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { limitNoteChange, NOTE_MAX_CHARS, noteLimitState } from '@/core/domain/noteLimit';
import { SERIES_NOTE_HINT } from '@/core/domain/shortNote';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { placeCaret, useClickToWrite } from '@/ui/common/clickToWrite';
import { isTouchPointer } from '@/ui/common/IconButton';
import { GROW_FIELD } from '@/ui/common/scrollArea';
import { setWebTitle } from '@/ui/common/webTitle';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The limit as the UI writes it („1.000“; no Intl – Hermes formats numbers differently). */
const MAX_LABEL = String(NOTE_MAX_CHARS).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** The toast when a paste is cut at the limit. */
export const NOTE_CUT_TOAST = `Kurznotiz gekürzt – höchstens ${MAX_LABEL} Zeichen`;
/** The empty note at rest. */
export const NOTE_EMPTY_TEXT = 'Kurznotiz hinzufügen';
/** The button name of the panel's note at rest (G9-E4). */
export const NOTE_EDIT_LABEL = 'Kurznotiz bearbeiten';
/** Panel: lines at rest (the rest while writing, G9-E1). */
export const PANEL_REST_LINES = 4;
/** Panel: the field grows with its text up to this many lines, then scrolls inside (as the field before, r13-u1). */
export const NOTE_WRITE_LINES = 6;
/** Panel: the note sign (Lucide TextAlignStart, G9-E1) and its gap to the text. */
const SIGN_SIZE = 14;
const SIGN_GAP = 6;
/** r13-g24 (G24-E2): the switch under a week item's note while writing (the tooltip of `Repeat`: SERIES_NOTE_HINT). */
export const SERIES_SWITCH_LABEL = 'Für alle Wochen';
/** G24-E5: the question when other weeks of the series have a note of their own (its answers „Behalten“ and „Ersetzen“). */
export function otherNotesText(n: number): string {
  return n === 1 ? '1 Woche hat eine eigene Notiz:' : `${n} Wochen haben eine eigene Notiz:`;
}
/** The accent line below the writing field: padding and border below, taken back by a negative margin (no jump). */
const LINE_PAD = 2;
const LINE_W = 2;

const WEB = Platform.OS === 'web';
const NO_OUTLINE = (WEB ? { outlineStyle: 'none' } : {}) as object;
const TEXT_CURSOR = (WEB ? { cursor: 'text' } : {}) as object;
/**
 * Web: the field as tall as its text (CSS field-sizing; natively a multi-line field grows by itself). r13-gk1 (N187 R9): in the panel
 * it stops at NOTE_WRITE_LINES and scrolls on purpose there (thin bar), its overflow said explicitly. R13-GK1-B6: a growing field
 * (GROW_FIELD), not a scroll area – the design guard keeps checking it and admits its scrolling only at that max height; the card's
 * field has none and never scrolls.
 */
const GROW_WEB = (WEB ? { fieldSizing: 'content', overflowY: 'auto', overflowX: 'hidden' } : {}) as object;
/** Enter ends the note: the web's textarea (Umschalt+Enter breaks the line) and the native field. */
const ENTER_ENDS = (WEB ? { blurOnSubmit: true } : { submitBehavior: 'blurAndSubmit' }) as object;

/**
 * Web (R13-G9-B1): a press on the writing row beside the field (its 44-px margin at the touch, the sign) keeps the focus in the
 * field – at the touch Chrome sends its compatibility mousedown after the tap that mounted the field, to the row under the finger,
 * and that took the focus from the field at once (the note opened and closed again).
 */
const KEEP_FIELD_FOCUS = (
  WEB
    ? {
        onMouseDown: (e: { target: EventTarget | null; preventDefault: () => void }) => {
          if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
        },
      }
    : {}
) as object;

/** Web: a mouse button or pen is held right now (a press beside blurs the field with its mousedown, before its click). */
let pointerHeld = false;
if (WEB && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointerdown', (e) => (pointerHeld = e.pointerType !== 'touch'), true);
  const up = () => (pointerHeld = false);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  // the window lost the focus mid-press (another app): no press is held for this page any more
  window.addEventListener('blur', up);
}

/**
 * Web: `fn` once the held press has ended and its click went out – with the layout the press began on. The window losing the
 * focus ends the wait too (a bubble listener: it hears only the window's own blur, not the fields' blurs inside the page).
 */
function afterPress(fn: () => void): void {
  const done = () => {
    window.removeEventListener('pointerup', done, true);
    window.removeEventListener('pointercancel', done, true);
    window.removeEventListener('blur', done);
    setTimeout(fn, 0);
  };
  window.addEventListener('pointerup', done, true);
  window.addEventListener('pointercancel', done, true);
  window.addEventListener('blur', done);
}

export type NoteTextVariant = 'panel' | 'card';

export interface NoteTextProps {
  theme: Theme;
  /** „panel“: the details (sign, 4 lines at rest, tab stop, 44 px at the touch); „card“: the calendar's detail card as before. */
  variant: NoteTextVariant;
  /** The note as it stands: the owner's draft (it follows the stored note at rest). */
  value: string;
  onChange: (note: string) => void;
  /** Enter or a click beside: the note is taken over. */
  onCommit: () => void;
  /** Esc: the details discard the draft (D18), the card saves (U-E1). */
  onCancel: () => void;
  /** „Als Dokument anlegen“ (from NOTE_HINT_CHARS): a new document of the item. */
  onAsDocument: () => void;
  /** Writing starts (the card takes its draft from the stored note here). */
  onStart?: () => void;
  /** After Enter or Esc: where the focus goes (the card: the card); default the note at rest (panel). */
  onKeyEnd?: () => void;
  /** r13-g24: a week item of an existing series – the switch „Für alle Wochen“ while writing and `Repeat` at rest (G24-E2, E5). */
  series?: NoteSeries;
  style?: StyleProp<ViewStyle>;
}

/** r13-g24: the series' part of a week item's note – owned, like the draft, by the details or the detail card. */
export interface NoteSeries {
  /** At rest: the note shown is the series' (`Repeat` before it instead of the note's sign). */
  shown: boolean;
  /** Writing: the switch „Für alle Wochen“ – on, the text becomes the series' note when it is taken over (G24-E3). */
  on: boolean;
  onToggle: (on: boolean) => void;
  /** With the switch on: the other weeks with a note of their own (G24-E5's question; 0 = no question). */
  others: number;
  /** The answer: „Ersetzen“ (true) or „Behalten“ (false, the default). */
  replace: boolean;
  onReplace: (replace: boolean) => void;
}

/** Web: is the element that gets the focus inside `area` (the switch and the question) or the field itself? */
function staysWriting(next: unknown, area: unknown, field: unknown): boolean {
  if (typeof Node === 'undefined' || !(next instanceof Node)) return false;
  return next === field || (area instanceof Node && area.contains(next));
}

export function NoteText({ theme, variant, value, onChange, onCommit, onCancel, onAsDocument, onStart, onKeyEnd, series, style }: NoteTextProps) {
  const panel = variant === 'panel';
  const touch = isTouchPointer();
  const restRef = useRef<unknown>(null);
  // r13-g24: the field and the switch's area – a focus moving between them (Tab) keeps writing (web)
  const fieldRef = useRef<TextInput>(null);
  const seriesRef = useRef<View>(null);
  // R13-G9-B2: the note's text describes the button „Kurznotiz bearbeiten“ (a button's content is hidden from assistive technology)
  const textId = useId();
  // the caret where writing starts (undefined: reading)
  const [caret, setCaret] = useState<number | undefined>(undefined);
  const writing = caret !== undefined;
  // the field ended once (Enter, then its blur; Esc, then the unmount) – the second end takes nothing over
  const ended = useRef(false);
  // a key ended the writing: the note at rest takes the focus back once it stands (panel)
  const refocus = useRef(false);
  const start = useCallback(
    (at: number | undefined) => {
      ended.current = false;
      onStart?.();
      setCaret(Math.min(at ?? value.length, value.length));
    },
    [value, onStart],
  );
  useClickToWrite(restRef, start, !writing);
  // web: the panel's text at rest is a button for assistive technology – set on the element itself, because RN-Web renders a View
  // with the role „button“ as a <button>, in which no drag marks text (as CanvasCardView does for its cards)
  useLayoutEffect(() => {
    if (!WEB || !panel || writing) return;
    (restRef.current as HTMLElement | null)?.setAttribute?.('role', 'button');
  }, [panel, writing]);
  useEffect(() => {
    if (writing || !refocus.current) return;
    refocus.current = false;
    (restRef.current as unknown as { focus?: () => void } | null)?.focus?.();
  }, [writing]);

  const finish = (how: 'commit' | 'cancel', byKey: boolean) => {
    if (ended.current) return;
    ended.current = true;
    if (how === 'cancel') onCancel();
    else onCommit();
    // the panel, a mouse press beside: the note is taken over at once, the field stays until the press has ended – it may stand
    // taller than the text at rest (six lines against four), and what lies below must not move under the pointer before the
    // click arrives (a chip, „Als Dokument anlegen“)
    if (panel && !byKey && WEB && pointerHeld) afterPress(() => setCaret(undefined));
    else setCaret(undefined);
    if (!byKey) return;
    if (onKeyEnd) onKeyEnd();
    else if (panel) refocus.current = true;
  };
  const change = (next: string) => {
    const r = limitNoteChange(value, next);
    // a paste (more than one character at once) that did not fit: said once; a typed character at the limit is just not taken
    if (r.dropped > 0 && r.inserted > 1) useAppStore.getState().showToast(NOTE_CUT_TOAST);
    onChange(r.text);
  };
  const limit = noteLimitState(value);
  const textStyle = [styles.text, { fontFamily: FONT.ui }];
  // the touch's tap target: a one-line note is a 44-px row, the text in its middle – reading and writing alike
  const rowPad = panel && touch ? (TOUCH_TARGET_MIN - LINE.body) / 2 : 0;

  const field = writing ? (
    <TextInput
      ref={fieldRef}
      value={value}
      autoFocus
      multiline
      {...GROW_FIELD}
      {...ENTER_ENDS}
      onFocus={(e) => {
        ended.current = false;
        placeCaret(e, caret);
      }}
      onChangeText={change}
      onSubmitEditing={() => finish('commit', true)}
      // r13-g24: Tab onto the switch „Für alle Wochen“ keeps writing (its area takes the end over)
      onBlur={(e) => {
        if (WEB && staysWriting((e as unknown as { nativeEvent?: { relatedTarget?: unknown } }).nativeEvent?.relatedTarget, seriesRef.current, null)) return;
        finish('commit', false);
      }}
      onKeyPress={(e) => {
        if (e.nativeEvent.key !== 'Escape') return;
        // only this field: the card or the panel stays, the next Esc goes on (BM-02)
        (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
        finish('cancel', true);
      }}
      placeholder="Kurznotiz"
      placeholderTextColor={theme.c.muted}
      accessibilityLabel="Kurznotiz"
      selectionColor={theme.c.accent}
      style={[textStyle, styles.input, panel ? styles.panelInput : null, NO_OUTLINE, GROW_WEB, { color: theme.c.ink, borderBottomColor: theme.c.accent }]}
    />
  ) : null;
  const restText = (
    <Text
      ref={panel ? undefined : (restRef as RefObject<Text>)}
      selectable={!!value && (WEB || !panel)}
      numberOfLines={panel ? PANEL_REST_LINES : undefined}
      onPress={WEB || panel ? undefined : () => start(undefined)}
      accessibilityRole={WEB || panel ? undefined : 'button'}
      accessibilityHint={panel ? undefined : 'Kurznotiz bearbeiten'}
      nativeID={panel && WEB ? textId : undefined}
      style={[textStyle, panel ? styles.panelText : null, TEXT_CURSOR, { color: value ? theme.c.ink : theme.c.muted }]}
      {...(WEB ? { dataSet: panel ? { notetext: value ? '1' : 'empty' } : { cardnote: value ? '1' : 'empty' } } : null)}
    >
      {value || NOTE_EMPTY_TEXT}
    </Text>
  );

  // r13-g24 (G24-E2): `Repeat` before a series' note – at rest the note shown, while writing the switch (panel); the card shows it
  // only before a series' note, as at rest (the text never moves when the switch changes)
  const repeatSign = !!series && (panel && writing ? series.on : series.shown);
  const signKind = WEB ? { dataSet: { notekind: repeatSign ? 'series' : 'own' } } : null;
  const repeat = <Repeat size={SIGN_SIZE} color={theme.c.muted} />;
  const titled = (node: View | null) => setWebTitle(node, repeatSign ? SERIES_NOTE_HINT : undefined);
  // the card: right-aligned beside the character hint where one stands (G24-E2), else left under the field like the panel
  const besideHint = !panel && limit !== 'free';
  const leave = (next: unknown) => {
    if (!staysWriting(next, seriesRef.current, fieldRef.current)) finish('commit', false);
  };
  const switchArea = writing && series ? <SeriesSwitch ref={seriesRef} theme={theme} series={series} panel={panel} end={besideHint} onLeave={leave} onEsc={() => finish('cancel', true)} /> : null;

  let body: ReactNode;
  if (!panel) {
    body = repeatSign ? (
      <View style={styles.row}>
        <View ref={titled} style={styles.sign} {...signKind}>
          {repeat}
        </View>
        <View style={styles.grow}>{field ?? restText}</View>
      </View>
    ) : (
      (field ?? restText)
    );
  } else {
    const sign = (
      <View ref={titled} style={styles.sign} {...signKind}>
        {repeatSign ? repeat : <TextAlignStart size={SIGN_SIZE} color={theme.c.muted} />}
      </View>
    );
    const rowStyle = [styles.row, { paddingVertical: rowPad }, TEXT_CURSOR];
    // R13-G9-B2: own keys – React must not reuse the resting button's element for the writing row (its role „button“, set on the
    // element, stayed and made the field part of a button named by the note)
    if (field) {
      body = (
        <View key="write" style={rowStyle} {...KEEP_FIELD_FOCUS}>
          {sign}
          {field}
        </View>
      );
    } else if (WEB) {
      body = (
        <View
          key="rest"
          ref={restRef as RefObject<View>}
          accessibilityLabel={NOTE_EDIT_LABEL}
          style={rowStyle}
          {...({
            tabIndex: 0,
            'aria-describedby': textId,
            onKeyDown: (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              start(undefined);
            },
          } as object)}
        >
          {sign}
          {restText}
        </View>
      );
    } else {
      body = (
        <Pressable accessibilityRole="button" accessibilityLabel={NOTE_EDIT_LABEL} onPress={() => start(undefined)} style={rowStyle}>
          {sign}
          {restText}
        </Pressable>
      );
    }
  }

  return (
    <View style={style} {...(WEB ? { dataSet: { shortnote: writing ? 'write' : 'rest' } } : null)}>
      {body}
      {besideHint ? null : switchArea}
      {limit === 'free' ? null : (
        <View style={[panel ? styles.panelHint : styles.cardHint]} {...(WEB ? { dataSet: { notehint: '' } } : null)}>
          <Text style={[panel ? styles.panelHintText : styles.cardHintText, { color: limit === 'limit' ? theme.c.ink2 : theme.c.muted, fontFamily: FONT.ui }]} accessibilityLiveRegion="polite">
            {limit === 'limit' ? `Höchstens ${MAX_LABEL} Zeichen. Länger?` : 'Länger?'}
          </Text>
          <Chip theme={theme} size="s" variant="ghost" icon={<FilePlus size={14} color={theme.c.ink2} />} label="Als Dokument anlegen" accessibilityLabel="Als Dokument anlegen" onPress={onAsDocument} />
          {besideHint ? switchArea : null}
        </View>
      )}
    </View>
  );
}

interface SeriesSwitchProps {
  theme: Theme;
  series: NoteSeries;
  panel: boolean;
  /** The card's hint row: at its right end. */
  end: boolean;
  /** The focus left the area (to `next`): the note is taken over unless it went back to the field. */
  onLeave: (next: unknown) => void;
  onEsc: () => void;
}

/**
 * r13-g24 (G24-E2, E5): the switch „Für alle Wochen“ (Lucide `Repeat` 14 px with its text in TYPE.chip, aria-pressed; 28 px with
 * the mouse, a 44-px target at the touch – Chip size 's') and, switched on while other weeks have a note of their own, the
 * question with „Behalten“ (the default) and „Ersetzen“. Web: a press here keeps the focus in the field (mousedown, as the writing
 * row does, R13-G9-B1); a focus here by Tab keeps writing, leaving it takes the note over, Esc discards like the field's.
 */
const SeriesSwitch = forwardRef<View, SeriesSwitchProps>(function SeriesSwitch({ theme, series, panel, end, onLeave, onEsc }, ref) {
  // RN-Web hands these DOM events through to the View (typed loosely: they are not React Native's)
  const web = (
    WEB
      ? {
          onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
          onBlur: (e: { relatedTarget?: unknown; nativeEvent?: { relatedTarget?: unknown } }) => onLeave(e.relatedTarget ?? e.nativeEvent?.relatedTarget),
          onKeyDown: (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            onEsc();
          },
          dataSet: { noteseries: '' },
        }
      : null
  ) as object | null;
  return (
    <View ref={ref} style={[styles.series, panel ? styles.seriesPanel : null, end ? styles.seriesEnd : null]} {...web}>
      <Chip
        theme={theme}
        size="s"
        label={SERIES_SWITCH_LABEL}
        icon={<Repeat size={14} color={series.on ? theme.c.ink : theme.c.ink2} />}
        active={series.on}
        onPress={() => series.onToggle(!series.on)}
        webData={{ noteswitch: series.on ? 'on' : 'off' }}
      />
      {series.on && series.others > 0 ? (
        // the question on its line, its two answers side by side below it (they never part over two lines)
        <View style={[styles.ask, end ? styles.askEnd : null]} {...(WEB ? { dataSet: { noteask: series.replace ? 'replace' : 'keep' } } : null)}>
          <Text style={[styles.askText, { color: theme.c.ink2, fontFamily: FONT.ui }]}>{otherNotesText(series.others)}</Text>
          <View style={styles.answers}>
            <Chip theme={theme} size="s" label="Behalten" accessibilityLabel="Eigene Notizen behalten" active={!series.replace} onPress={() => series.onReplace(false)} />
            <Chip theme={theme} size="s" label="Ersetzen" accessibilityLabel="Eigene Notizen ersetzen" active={series.replace} onPress={() => series.onReplace(true)} />
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  text: { fontSize: TYPE.body, lineHeight: LINE.body },
  // writing: the same type and place as reading (no jump), a 2-px accent line below
  input: { padding: 0, paddingBottom: LINE_PAD, marginBottom: -(LINE_PAD + LINE_W), borderBottomWidth: LINE_W, backgroundColor: 'transparent', minHeight: LINE.body },
  panelInput: { flex: 1, minWidth: 0, maxHeight: NOTE_WRITE_LINES * LINE.body + LINE_PAD + LINE_W },
  panelText: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SIGN_GAP },
  // the sign stands in the middle of the first line
  sign: { height: LINE.body, width: SIGN_SIZE, alignItems: 'center', justifyContent: 'center' },
  // the hint under the text, not under the sign
  panelHint: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, marginTop: 4, paddingLeft: SIGN_SIZE + SIGN_GAP },
  panelHintText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  cardHint: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  cardHintText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  // r13-g24: the card's text beside `Repeat`
  grow: { flex: 1, minWidth: 0 },
  // the switch and its question: left under the field (the panel under the text, not under the sign); in the card's hint row at
  // its right end
  series: { alignItems: 'flex-start', gap: 4, marginTop: 6 },
  seriesPanel: { paddingLeft: SIGN_SIZE + SIGN_GAP },
  seriesEnd: { marginLeft: 'auto', marginTop: 0, alignItems: 'flex-end' },
  ask: { alignItems: 'flex-start', gap: 4, marginTop: 2 },
  askEnd: { alignItems: 'flex-end' },
  answers: { flexDirection: 'row', gap: 6 },
  askText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
