// The labels of a column (r13-u11, Auftrag runde13-oberflaeche Paket U11 requirement 1: „Anlegen im Fenster der Spalte (Abschnitt
// „Etiketten“ unter den Fächern …; am Handy im Spalten-Manager): Name (1 bis 24 Zeichen), Symbol aus einer festen Auswahl von 16
// Lucide-Symbolen …; höchstens 12 je Spalte; umbenennen, sortieren, löschen (Rückfrage mit der Zahl der Kasterl, Rückgängig)“).
// One building block for both places, below the compartments: the board's window of a column (ColumnSlotsDialog) and the column
// manager of the settings (ColumnManager).
// A row per label: its symbol as a button (opens the 16 symbols under the row, a radio group), the name field (Enter or leaving it
// saves, Esc reverts the draft and keeps the focus – as a compartment's name), up, down and X. „+ Etikett“ adds one with the first
// symbol the column does not use yet, its name focused and marked (typing replaces „Neues Etikett“). Removing a label that cards
// carry asks first with their number („3 Kasterl verlieren es“, the same question row as the compartments); every change is one
// undoable store action with a toast.
// r13-g3 (G3-E1; Robin N091 V398, N096 question 1): the section and its words say „Kategorien“ – „+ Kategorie“, „Neue Kategorie“,
// „3 Kasterl verlieren sie“; the code keeps `label`.
// r13-g20 (Auftrag runde13-los-m Paket G20; Robin N096 V413 „Regler Stufe 1–10“, N091 V399, V401): between symbol and name a tone
// button (a 22-px field in the category's tone, edge `border`; 28 px with the mouse, 44 at the touch) opens the field „Abstufung“
// under the row (ShadeField: preview and slider) – one field at a time with the symbols, Esc closes it (its own layer) and gives the
// focus back to the button. Beside the heading „Wie funktionieren Kategorien?“ shows a still picture (LabelsPicture, G20-E4) and
// turns into „Bild ausblenden“. At the touch the row has no gaps: its 44-px targets carry the space (their faces are smaller).
// r13-fk1 (FK1-E2, FK1-E3, FK1-E5; Robin N159 V519, V520, N161 V525): the categories have their own window („Kategorien · Sport“,
// ColumnPartWindow) and their own section in the settings. „+ Kategorie“ stands on top – in a window in its fixed head, so it stays in
// view however long the list or the picture grows (R13-G22-B2) –, at 12 shut with the reason in its assistive name and under it; the
// suggestion „Prioritäten“ right under it (PrioritySuggestion).

import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react-native';
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';

import { labelHolders, labelRemoveQuestion, labelsFullText, LABELS_PER_COLUMN_MAX, NO_SHADE, ownLabels } from '@/core/domain/labels';
import { LABELS_INTRO_HIDE, LABELS_INTRO_SHOW, labelsIntroCards } from '@/core/domain/labelsIntro';
import { LABEL_NAME_MAX_CHARS } from '@/core/domain/limits';
import { BREAKPOINT_TABLET } from '@/core/layout/breakpoints';
import { type CategoryColorKey, type Id, LABEL_ICONS, type Label, type LabelIcon } from '@/core/domain/types';
import { peerShades } from '@/core/layout/shadeSlider';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { LabelsPicture } from '@/ui/common/LabelSamples';
import { LABEL_ICON_NAMES, LabelGlyph, shadesOfLabels } from '@/ui/common/LabelTag';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { PLUS_SIGN_PX, plusGlyph } from '@/ui/common/PlusSign';
import { PrioritySuggestion } from '@/ui/common/PrioritySuggestion';
import { ShadeField } from '@/ui/common/ShadeField';
import { QuestionRow } from '@/ui/common/SlotEditor';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN, useDensity } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The section's word (Robin N096 question 1 V412: „„Kategorien“, Spalten bleiben „Spalten““; „Etiketten“ until r13-g3). */
export const LABELS_TITLE = 'Kategorien';
/** The heading's id (the list is labelled by it; one editor at a time is open). */
const LABELS_TITLE_ID = 'column-labels-title';
/** Symbols in the picker per row (16 in two rows of 8; four rows at a narrow window – they wrap). */
const PICK_SIZE = 32;
/** The tone button (G20-E1): its face 28 px (44 at the touch), the field of the tone in it 22 px. */
const TONE_FACE = 28;
const TONE_FIELD = 22;
/**
 * Web: the window's first focus passes over the link (`[role="button"]:not([data-skipinitial])` in ColumnSlotsDialog), as over the
 * compartments' „Wie funktionieren Fächer?“.
 */
const SKIP_INITIAL = { skipinitial: '1' } as const;

type HoverState = PressableStateCallbackType & { hovered?: boolean };
/** The field open under a row (one at a time): its symbols or its shade. */
type OpenField = { id: Id; what: 'icon' | 'shade' };

/** Web: the element that had the focus when the question opened – it gets the focus back after „Abbrechen“. */
function activeElement(): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  return document.activeElement as HTMLElement | null;
}

export interface LabelEditorProps {
  columnId: Id;
  theme: Theme;
  /** The escape-layer hook of the place (stable for the component's life). */
  useEscape: (active: boolean, onEscape: () => void) => void;
  /**
   * r13-fk1 (FK1-E5): the place has its own title (the window „Kategorien · Sport“, the phone's sheet) – the editor shows no heading
   * of its own, the link „Wie funktionieren Kategorien?“ stands at the end of the row of „+ Kategorie“, and the list is labelled by
   * the place's title (this id).
   */
  titleId?: string;
  /**
   * r13-fk1 (FK1-E5): the place lays the editor out with a fixed head – `head` („+ Kategorie“, the link, the suggestion „Prioritäten“)
   * stays in view, `body` (the picture, the list, the question) goes into its scrolling part. Without it both stand one under the other.
   */
  frame?: (head: ReactNode, body: ReactNode) => ReactNode;
}

const NO_LABELS: Label[] = [];

export function LabelEditor({ columnId, theme, useEscape, titleId, frame }: LabelEditorProps) {
  // the column's own labels in their order (a new list only when a label changes)
  const all = useAppStore((s) => s.labels);
  const labels = all.size ? ownLabels(all.values(), columnId) : NO_LABELS;
  // r13-g20: the column's colour (the tones of the button, the field and the picture) and every label's shade
  const colorKey = useAppStore((s) => s.columns.find((c) => c.id === columnId)?.colorKey);
  const shades = shadesOfLabels(all);
  const density = useDensity();
  const [focusId, setFocusId] = useState<Id | null>(null);
  const [open, setOpen] = useState<OpenField | null>(null);
  const picking = open?.what === 'icon' ? open.id : null;
  const shading = open?.what === 'shade' ? open.id : null;
  const [picture, setPicture] = useState(false);
  const [question, setQuestion] = useState<{ label: Label; count: number } | null>(null);
  const [draftId, setDraftId] = useState<Id | null>(null);
  const revert = useRef<(() => void) | null>(null);
  const asker = useRef<HTMLElement | null>(null);
  const addRef = useRef<View>(null);
  // the tone button of the open field (one at a time): it gets the focus back after Esc
  const toneRef = useRef<View>(null);
  const [focusBack, setFocusBack] = useState(0);
  const touch = isTouchPointer();
  // R13-G20-B1: the phone's width (the column manager at 390): the row wraps after the name
  // r14-fo (E11): only the width – the row wraps because the window is narrow, not because of the phone's operation (844 × 390 has
  // the room for one row)
  const stacked = useWindowDimensions().width < BREAKPOINT_TABLET;
  const closeQuestion = () => {
    setQuestion(null);
    setFocusBack((n) => n + 1);
  };
  const toggle = (id: Id, what: OpenField['what']) => setOpen((cur) => (cur?.id === id && cur.what === what ? null : { id, what }));
  useEscape(question !== null, closeQuestion);
  useEscape(picking !== null, () => setOpen(null));
  useEscape(shading !== null, () => {
    setOpen(null);
    if (Platform.OS === 'web') (toneRef.current as unknown as HTMLElement | null)?.focus?.();
  });
  useEscape(draftId !== null, () => revert.current?.());
  useEffect(() => {
    if (focusBack === 0 || Platform.OS !== 'web') return;
    const el = asker.current;
    asker.current = null;
    if (el?.isConnected) el.focus();
    else (addRef.current as unknown as HTMLElement | null)?.focus?.();
  }, [focusBack]);
  // r13-fk1: after „Übernehmen“ the suggestion goes (its names are taken) – the focus to „+ Kategorie“, not to the page
  const focusAdd = () => {
    if (Platform.OS === 'web') requestAnimationFrame(() => (addRef.current as unknown as HTMLElement | null)?.focus?.());
  };

  const s = () => useAppStore.getState();
  const full = labels.length >= LABELS_PER_COLUMN_MAX;
  const add = () => {
    if (full) {
      s().showToast(labelsFullText());
      return;
    }
    void s()
      .createLabel(columnId)
      .then((label) => {
        if (label) setFocusId(label.id);
      });
  };
  const remove = (label: Label) => {
    setOpen(null);
    const count = labelHolders(Object.values(s().items), label.id).length;
    if (count > 0) {
      asker.current = activeElement();
      setQuestion({ label, count });
    } else void s().deleteLabel(label.id);
  };
  const pick = (label: Label, icon: LabelIcon) => {
    setOpen(null);
    if (icon !== label.icon) void s().updateLabel(label.id, { icon });
  };

  const link = colorKey ? <Chip label={picture ? LABELS_INTRO_HIDE : LABELS_INTRO_SHOW} theme={theme} size="s" variant="ghost" webData={SKIP_INITIAL} onPress={() => setPicture((p) => !p)} /> : null;
  // r13-fk1 (FK1-E5, V525): „+ Kategorie“ on top of the part, always in view in a window; at 12 it stays, shut, and its assistive name
  // and a line under it say why (the words of the toast)
  const head = (
    <View style={styles.headPart}>
      <View style={styles.addRow}>
        {/* r14-bf (P37): in the window the „+“ is the app's symbol, as at the chip „Kategorie“ of the details (LabelChips); r14-kg2
            (ME17): in the settings the sign too, beside „+ Fach“ – as wide as the typed „+ “ was */}
        <Chip
          ref={addRef}
          label="Kategorie"
          glyph={frame ? (color) => <Plus size={14} color={color} strokeWidth={2} /> : plusGlyph()}
          glyphSize={frame ? 14 : PLUS_SIGN_PX}
          accessibilityLabel={full ? `Kategorie anlegen – ${labelsFullText()}` : 'Kategorie anlegen'}
          theme={theme}
          onPress={add}
          disabled={full}
        />
        {titleId ? link : null}
      </View>
      {full ? <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{labelsFullText()}</Text> : null}
      {/* r13-fk1 (FK1-E3): the suggestion „Prioritäten“ right under it – open by itself in a column without categories */}
      {colorKey ? <PrioritySuggestion columnId={columnId} own={labels} colorKey={colorKey} theme={theme} touch={touch} onTaken={() => focusAdd()} /> : null}
    </View>
  );
  const body = (
    <>
      {picture && colorKey ? <LabelsPicture cards={labelsIntroCards(labels, shades)} colorKey={colorKey} theme={theme} density={density} touch={touch} /> : null}
      {labels.length === 0 ? (
        <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
          {/* r13-g10 (R13-K5-D8): the right click only where a mouse is (the phone and the iPad have none) */}
          Noch keine Kategorien. Ein Zeichen und ein Name, etwa „Prüfung“ – je Element eine, gewählt in den Details{isTouchPointer() ? '' : ' oder per Rechtsklick'}.
        </Text>
      ) : (
        <View accessibilityRole="list" aria-labelledby={titleId ?? LABELS_TITLE_ID} style={styles.list}>
          {labels.map((label, i) => (
            <View key={label.id} accessibilityRole={Platform.OS === 'web' ? ('listitem' as never) : undefined} style={styles.item}>
              <View style={[styles.row, touch ? styles.rowTouch : null, stacked ? styles.rowStacked : null]}>
                <IconButton
                  onPress={() => toggle(label.id, 'icon')}
                  label={`Zeichen von „${label.name}“: ${LABEL_ICON_NAMES[label.icon]} – ändern`}
                  theme={theme}
                  surface="surface"
                  size={30}
                  active={picking === label.id}
                  popup={{ open: picking === label.id }}
                  webData={{ labelicon: label.icon }}
                >
                  {(color) => <LabelGlyph icon={label.icon} size={16} color={color} />}
                </IconButton>
                {colorKey ? <ToneButton ref={shading === label.id ? toneRef : undefined} label={label} shade={shades.get(label.id) ?? NO_SHADE} colorKey={colorKey} open={shading === label.id} theme={theme} onPress={() => toggle(label.id, 'shade')} /> : null}
                <LabelName
                  label={label}
                  theme={theme}
                  touch={touch}
                  autoFocus={focusId === label.id}
                  onFocused={(revertDraft) => {
                    revert.current = revertDraft;
                    if (focusId === label.id) setFocusId(null);
                  }}
                  onDraft={(dirty) => setDraftId((cur) => (dirty ? label.id : cur === label.id ? null : cur))}
                  onBlurred={() => {
                    revert.current = null;
                    setDraftId((cur) => (cur === label.id ? null : cur));
                  }}
                  onCommit={(name) => void s().updateLabel(label.id, { name })}
                />
                {/* R13-G20-B1: below 768 px the name keeps the rest of the line beside symbol and tone (74 px beside five 44-px
                    targets cut longer names); up, down and X wrap into a line of their own under it, at its right end – the order
                    stays symbol · tone · name · up · down · X */}
                {stacked ? <View style={styles.wrapBreak} /> : null}
                <IconButton onPress={() => void s().moveLabel(label.id, -1)} label={`Kategorie „${label.name}“ nach oben`} theme={theme} surface="surface" size={28} disabled={i === 0}>
                  {() => <ChevronUp size={16} color={theme.c.ink2} />}
                </IconButton>
                <IconButton onPress={() => void s().moveLabel(label.id, 1)} label={`Kategorie „${label.name}“ nach unten`} theme={theme} surface="surface" size={28} disabled={i === labels.length - 1}>
                  {() => <ChevronDown size={16} color={theme.c.ink2} />}
                </IconButton>
                <IconButton onPress={() => remove(label)} label={`Kategorie „${label.name}“ löschen`} theme={theme} surface="surface" size={28}>
                  {() => <X size={15} color={theme.c.bad} />}
                </IconButton>
              </View>
              {picking === label.id ? <IconPicker label={label} theme={theme} touch={touch} onPick={(icon) => pick(label, icon)} /> : null}
              {shading === label.id && colorKey ? <ShadeField label={label} shade={shades.get(label.id) ?? NO_SHADE} peers={peerShades(labels, label.id, shades)} colorKey={colorKey} theme={theme} touch={touch} /> : null}
            </View>
          ))}
        </View>
      )}
      {question ? (
        <QuestionRow
          text={labelRemoveQuestion(question.label.name, question.count)}
          actions={[
            {
              label: 'Löschen',
              danger: true,
              onPress: () => {
                const id = question.label.id;
                setQuestion(null);
                setFocusBack((n) => n + 1);
                void s().deleteLabel(id);
              },
            },
          ]}
          theme={theme}
          onCancel={closeQuestion}
        />
      ) : null}
    </>
  );
  const mark = Platform.OS === 'web' ? { dataSet: { labeleditor: columnId } } : {};
  if (frame) return <View style={styles.framed} {...mark}>{frame(head, <View style={styles.wrap}>{body}</View>)}</View>;
  return (
    <View style={styles.wrap} {...mark}>
      {/* r13-g20 (G20-E4): the heading and the link „Wie funktionieren Kategorien?“ at its right end, as the compartments'; a place
          with its own title (titleId) shows none */}
      {titleId ? null : (
        <View style={styles.head}>
          <Eyebrow theme={theme} nativeID={LABELS_TITLE_ID} style={styles.title}>
            {LABELS_TITLE}
          </Eyebrow>
          {link}
        </View>
      )}
      {head}
      {body}
    </View>
  );
}

/**
 * The tone button of a label's row (r13-g20, G20-E1): a 22-px field in the label's tone with an edge in `controlEdge`, the face 28 px
 * (44 at the touch, IconButton); it opens and closes the field „Abstufung“ under the row. r14-bf (P16): the edge was `border` – the
 * tone lay 1.2 to 1.5:1 on the window; now as the name's field beside it (≥ 3:1), the tone unchanged.
 */
function ToneButton({ ref, label, shade, colorKey, open, theme, onPress }: { ref?: Ref<View>; label: Label; shade: number; colorKey: CategoryColorKey; open: boolean; theme: Theme; onPress: () => void }) {
  return (
    <IconButton ref={ref} onPress={onPress} label={`Abstufung von „${label.name}“: Stufe ${shade} – ändern`} theme={theme} surface="surface" size={TONE_FACE} active={open} popup={{ open }} webData={{ labelshade: String(shade) }}>
      {() => <View style={[styles.tone, { backgroundColor: theme.catShade(colorKey, shade), borderColor: theme.c.controlEdge }]} />}
    </IconButton>
  );
}

/** The 16 symbols as a radio group under a label's row; the label's own one checked. */
function IconPicker({ label, theme, touch, onPick }: { label: Label; theme: Theme; touch: boolean; onPick: (icon: LabelIcon) => void }) {
  const size = touch ? TOUCH_TARGET_MIN : PICK_SIZE;
  const first = useRef<View>(null);
  // the picker takes the focus where it opens (web): the checked symbol, arrows are the browser's Tab order
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    (first.current as unknown as HTMLElement | null)?.focus?.();
  }, []);
  return (
    <View role="radiogroup" aria-label={`Zeichen für „${label.name}“`} style={[styles.picker, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      {LABEL_ICONS.map((icon) => {
        const checked = icon === label.icon;
        return (
          <Pressable
            key={icon}
            ref={checked ? first : undefined}
            role="radio"
            aria-checked={checked}
            accessibilityState={{ checked }}
            accessibilityLabel={LABEL_ICON_NAMES[icon]}
            onPress={() => onPick(icon)}
            {...(Platform.OS === 'web' ? { dataSet: { pickicon: icon }, title: LABEL_ICON_NAMES[icon] } : {})}
            style={({ hovered, pressed }: HoverState) => [
              styles.pick,
              {
                width: size,
                height: size,
                borderColor: checked ? theme.c.accent : 'transparent',
                backgroundColor: checked ? theme.c.accentSoft : pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent',
              },
            ]}
          >
            <LabelGlyph icon={icon} size={16} color={checked ? theme.c.ink : theme.c.ink2} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** A label's name: Enter or leaving the field saves (empty keeps the old name), Esc reverts the draft and keeps the focus. */
function LabelName({
  label,
  theme,
  touch,
  autoFocus,
  onFocused,
  onDraft,
  onBlurred,
  onCommit,
}: {
  label: Label;
  theme: Theme;
  touch: boolean;
  autoFocus: boolean;
  onFocused: (revert: () => void) => void;
  onDraft: (dirty: boolean) => void;
  onBlurred: () => void;
  onCommit: (name: string) => void;
}) {
  const [text, setText] = useState(label.name);
  const [focused, setFocused] = useState(false);
  const textRef = useRef(label.name);
  const ref = useRef<TextInput>(null);
  // a name changed from outside (undo, another way) follows while the field rests
  useEffect(() => {
    if (focused) return;
    textRef.current = label.name;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft follows the stored name while the field rests
    setText(label.name);
  }, [focused, label.name]);
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    if (Platform.OS === 'web') (ref.current as unknown as HTMLInputElement | null)?.select?.();
  }, [autoFocus]);
  const revertDraft = () => {
    textRef.current = label.name;
    setText(label.name);
    onDraft(false);
  };
  return (
    <TextInput
      ref={ref}
      value={text}
      maxLength={LABEL_NAME_MAX_CHARS}
      onChangeText={(v) => {
        textRef.current = v;
        setText(v);
        onDraft(v !== label.name);
      }}
      onFocus={() => {
        setFocused(true);
        onFocused(revertDraft);
      }}
      onBlur={() => {
        setFocused(false);
        onBlurred();
        if (!textRef.current.trim()) {
          textRef.current = label.name;
          setText(label.name);
          return;
        }
        onCommit(textRef.current);
      }}
      onSubmitEditing={() => ref.current?.blur()}
      onKeyPress={(e) => {
        // the settings (their own Esc stack ignores fields) and natively: a draft goes back, and only this key's layer acts
        if (e.nativeEvent.key !== 'Escape' || textRef.current === label.name) return;
        (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
        revertDraft();
      }}
      selectTextOnFocus={autoFocus}
      accessibilityLabel={`Name der Kategorie „${label.name}“`}
      selectionColor={theme.c.accentLine}
      style={[
        styles.name,
        NO_OUTLINE,
        { minHeight: touch ? TOUCH_TARGET_MIN : 30, fontFamily: FONT.ui, color: theme.c.ink, borderColor: focused ? theme.c.accent : theme.c.controlEdge, backgroundColor: theme.c.surface },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  // r13-fk1: in a window the editor fills the panel between title and footer; its list part shrinks and scrolls (ColumnPartWindow)
  framed: { flexShrink: 1, minHeight: 0, gap: 10 },
  // r13-fk1 (FK1-E5): „+ Kategorie“ (and in a window the link at the row's end) on top, the suggestion under it
  headPart: { gap: 8 },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  // the heading and the link at its right end (r13-g20, as the compartments' kindsHead)
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: LINE.eyebrow },
  title: { flexShrink: 1 },
  list: { gap: 4 },
  item: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowTouch: { gap: 0 },
  // R13-G20-B1: below 768 px the row wraps after the name (a full-width break), the three buttons stand at the right end
  rowStacked: { flexWrap: 'wrap', justifyContent: 'flex-end' },
  wrapBreak: { flexBasis: '100%', height: 0 },
  tone: { width: TONE_FIELD, height: TONE_FIELD, borderWidth: 1, borderRadius: RADIUS.control },
  name: { flex: 1, minWidth: 0, paddingHorizontal: 8, fontSize: TYPE.body, borderWidth: 1, borderRadius: RADIUS.control },
  hint: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  picker: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 4, borderWidth: 1, borderRadius: RADIUS.surface },
  pick: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: RADIUS.part },
});
