// The choice of an item's label (r13-u11, Auftrag runde13-oberflaeche Paket U11 requirement 2: „ein Etikett je Kasterl; in den
// Details (Zeile „Etikett“, nur wenn die Spalte welche hat) … und in der Detailkarte des Kalenders“): „Ohne“ and the column's
// labels as chips that wrap (up to 12), each with its symbol and name; the item's own one active. A press is one store action
// (setItemLabel, one undo entry) – quiet like the other fields of the details. Nothing when the column has no labels (überholt durch
// r14-kf, below).
// r13-g3 (G3-E1): the surface word is „Kategorie“ (the row „Kategorie“, the chip „Ohne Kategorie“ in the detail card).
// r13-g19 (G19-E4): each chip shows a dot in the tone its choice gives the card (the menu rows „Kategorie ›“ stay without).
// r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32; Robin N257 „man muss da Kategorien natürlich, wenn man einen Termin erstellt
// hat, auch erstellen können dort“): ONE building block for the details and the detail card, also where the column has no labels yet
// („Ohne“ and the new chip). The last chip „+ Kategorie“ is one of the row (its height, frame and type; a plus where the others have
// their dot). A press puts a field of the chips' height in its place, with the focus (placeholder „Name“) and ✓ beside it: Enter, ✓
// or leaving the field with a name make the category in the item's column and choose it (createItemLabel: one action, one undo
// entry; the same name, case aside, chooses the existing one); Esc or an empty name make nothing (as the short note, G9). At 12 of
// the column's own the chip stays, shut, its name for assistive tech and the hint under the row say „Höchstens 12 Kategorien je
// Spalte“ (as in LabelEditor); choosing stays. `answer`: the details answer the menus' „Neue Kategorie …“ (useLabelFieldRequest) –
// the field opens with the focus once they stand.

import { Check, Plus } from 'lucide-react-native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { columnLabels, labelName, labelsFullText, LABELS_PER_COLUMN_MAX, NO_SHADE, ownLabels, shownLabelOf } from '@/core/domain/labels';
import { LABEL_NAME_MAX_CHARS } from '@/core/domain/limits';
import type { Id, Item } from '@/core/domain/types';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ChipField } from '@/ui/common/ChipField';
import { IconButton } from '@/ui/common/IconButton';
import { LabelGlyph, shadesOfLabels } from '@/ui/common/LabelTag';
import { labelWidth } from '@/ui/common/measureText';
import { useAppStore } from '@/ui/state/appStore';
import { useLabelFieldRequest } from '@/ui/state/itemUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface LabelChipsProps {
  item: Pick<Item, 'id' | 'labelId' | 'columnId'>;
  theme: Theme;
  height?: number;
  /**
   * The chip of no label: „Ohne“ under the details' field label „Kategorie“; the detail card has no field labels and says „Ohne
   * Kategorie“ (R13-U11-B4; the menus name it so for assistive tech).
   */
  none?: string;
  /** r14-kf: these chips answer the menus' „Neue Kategorie …“ (the details of the shown view; not the detail card). */
  answer?: boolean;
}

/**
 * r13-g19 (G19-E4): the tone a choice gives the card – a dot (8 px, edge `border`) in the column colour's shade of the category (0:
 * the tone without one) before the symbol. Decorative: the chip's name says the choice. Web: `data-shadedot` = the shade.
 */
function ShadeDot({ tone, shade, theme }: { tone: string; shade: number; theme: Theme }) {
  return <View aria-hidden {...(Platform.OS === 'web' ? { dataSet: { shadedot: String(shade) } } : null)} style={[styles.dot, { backgroundColor: tone, borderColor: theme.c.border }]} />;
}

export function LabelChips({ item, theme, height, none = 'Ohne', answer }: LabelChipsProps) {
  const all = useAppStore((s) => s.labels);
  // r13-g19 (G19-E4): the column's colour – each chip's dot shows the tone its choice gives the card
  const colorKey = useAppStore((s) => s.columns.find((c) => c.id === item.columnId)?.colorKey);
  const labels = columnLabels(all.values(), item.columnId);
  // r14-kf: the limit counts the column's own labels (as „+ Kategorie“ in its window, LabelEditor)
  const full = ownLabels(all.values(), item.columnId).length >= LABELS_PER_COLUMN_MAX;
  const current = shownLabelOf(all, item)?.id ?? null;
  const shades = shadesOfLabels(all);
  const put = (id: string | null) => {
    if (id !== current) void useAppStore.getState().setItemLabel(item.id, id, false);
  };
  const dot = (shade: number) => (colorKey ? <ShadeDot tone={theme.catShade(colorKey, shade)} shade={shade} theme={theme} /> : null);
  // r14-kf: the item whose field is open (a switch to another item closes it), the chip „+ Kategorie“ for the focus back
  const [writing, setWriting] = useState<Id | null>(null);
  const addRef = useRef<View>(null);
  const asked = useLabelFieldRequest((s) => s.itemId === item.id) && !!answer;
  useEffect(() => {
    if (!asked) return;
    const raf = requestAnimationFrame(() => {
      // at 12 the details show the shut chip with its hint (E32) – the request ends either way
      if (!full) setWriting(item.id);
      useLabelFieldRequest.getState().clear(item.id);
    });
    return () => cancelAnimationFrame(raf);
  }, [asked, full, item.id]);
  const open = writing === item.id && !full;
  const close = (refocus: boolean) => {
    setWriting(null);
    // Enter, ✓ and Esc hand the focus to the chip that opened the field (web; a click beside keeps its own target)
    if (refocus && Platform.OS === 'web') requestAnimationFrame(() => (addRef.current as unknown as HTMLElement | null)?.focus?.());
  };
  return (
    <View style={styles.block}>
      <View style={styles.wrap} role="group" aria-label="Kategorie">
        <Chip label={none} theme={theme} height={height} active={current === null} accessibilityLabel="Kategorie: ohne" glyph={colorKey ? () => dot(NO_SHADE) : undefined} glyphSize={DOT} onPress={() => put(null)} />
        {labels.map((l) => (
          <Chip
            key={l.id}
            label={l.name}
            theme={theme}
            height={height}
            active={current === l.id}
            accessibilityLabel={`Kategorie: ${l.name}`}
            glyph={(color) => (
              <View style={styles.glyphs}>
                {dot(shades.get(l.id) ?? NO_SHADE)}
                <LabelGlyph icon={l.icon} size={14} color={color} />
              </View>
            )}
            glyphSize={14}
            onPress={() => put(l.id)}
          />
        ))}
        {open ? (
          <NewLabelField key={item.id} itemId={item.id} theme={theme} height={height} onClose={close} />
        ) : (
          <Chip
            ref={addRef}
            label="Kategorie"
            theme={theme}
            height={height}
            accessibilityLabel={full ? `Kategorie anlegen – ${labelsFullText()}` : 'Kategorie anlegen'}
            glyph={(color) => <Plus size={14} color={color} strokeWidth={2} />}
            glyphSize={14}
            disabled={full}
            webData={ADD_MARK}
            onPress={() => setWriting(item.id)}
          />
        )}
      </View>
      {full ? <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{labelsFullText()}</Text> : null}
    </View>
  );
}

/** Web: the chip „+ Kategorie“ (tests). */
const ADD_MARK = { labeladd: '1' } as const;
/** ✓ at the field's right end, inside its face (its button 28 with a mouse; at the touch 44, IconButton). */
const CHECK_ROOM = 28;
/** Padding beside the field's text (ChipField: a small chip's 8 plus its frame). */
const FIELD_PAD = 9;

/**
 * The field's width (Sammelrunde Los 1.0.2-C, R14-KF-B2, R14-KF-G3; Robin N257 „auch erstellen können dort“): it opens as wide as
 * the chip „+ Kategorie“ it replaces and grows with its text and ✓ inside it – a name of the highest length (24 characters) stands
 * whole; it wraps only where the rest of its row is too narrow for that width (before: 168 fixed – 24 characters did not fit, and in
 * the detail card the field and ✓ beside it broke into a row of their own at once).
 */
function labelFieldWidth(text: string): number {
  const chip = labelWidth('Kategorie', TYPE.chip) + 14 + 5 + 2 * FIELD_PAD;
  return Math.ceil(Math.max(chip, labelWidth(text || 'Name', TYPE.chip) + 2 * FIELD_PAD + CHECK_ROOM + 2));
}

/**
 * r14-kf (E32): the field of „+ Kategorie“ – a chip's face with the focus from its first frame, ✓ at its right end (labelFieldWidth;
 * before beside it). One commit per field: Enter
 * (and the blur after it), ✓ (the blur before it) and a click beside all end in the same `finish`; Esc discards without a blur
 * (Field `onCancel`).
 */
// r14-kg1 (ME13): also the field beside „+“ of the details' form E (ChoiceChips) – there `width` is the room it takes
export function NewLabelField({ itemId, theme, height, width, onClose }: { itemId: Id; theme: Theme; height?: number; width?: number; onClose: (refocus: boolean) => void }) {
  return (
    <CategoryNameField
      theme={theme}
      height={height}
      width={width}
      onClose={onClose}
      onCommit={(name) => void useAppStore.getState().createItemLabel(itemId, name)}
      checkLabel="Kategorie anlegen und wählen"
      mark={{ labelfield: itemId }}
    />
  );
}

/**
 * r14-kg2 (ME16): the same field for a new category without an item – the calendar's tray („+ Kategorie“ of a column's group). `onCommit`
 * gets a typed name (never an empty one); `mark`: the web's data attributes of its row.
 */
export function CategoryNameField({
  theme,
  height,
  width,
  onClose,
  onCommit,
  checkLabel,
  checkSize = CHECK_ROOM,
  mark,
}: {
  theme: Theme;
  height?: number;
  width?: number;
  onClose: (refocus: boolean) => void;
  onCommit: (name: string) => void;
  /** ✓'s name for assistive technology. */
  checkLabel: string;
  /** ✓'s button with a mouse (default 28; the tray's field of 24 takes 24). */
  checkSize?: number;
  mark: Record<string, string>;
}) {
  const [text, setText] = useState('');
  const ref = useRef<TextInput | null>(null);
  const done = useRef(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => ref.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, []);
  // Sammelrunde Los 1.0.2-D (R14-KR1-B4): the field goes with the detail card (the wheel, ‹ ›) – a removed field gets no blur on the
  // web; what was typed counts as left with a name (E32), as a click beside
  const typed = useRef('');
  const commit = useRef(onCommit);
  useLayoutEffect(() => {
    typed.current = text;
    commit.current = onCommit;
  });
  useEffect(
    () => () => {
      if (done.current || !labelName(typed.current)) return;
      done.current = true;
      commit.current(typed.current);
    },
    [],
  );
  const finish = (refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    if (labelName(text)) onCommit(text);
    onClose(refocus);
  };
  return (
    <View style={styles.fieldRow} {...(Platform.OS === 'web' ? { dataSet: mark } : null)}>
      <ChipField
        ref={ref}
        theme={theme}
        width={width ?? labelFieldWidth(text)}
        height={height}
        value={text}
        onChangeText={setText}
        maxLength={LABEL_NAME_MAX_CHARS}
        placeholder="Name"
        accessibilityLabel="Name der neuen Kategorie"
        // the row's type (the chips' 13 px), the placeholder in ink2 like a resting label (ChipField)
        style={styles.fieldText}
        onSubmitEditing={() => finish(true)}
        onBlur={() => finish(false)}
        onCancel={() => {
          done.current = true;
          onClose(true);
        }}
        {...ENTER_ENDS}
      />
      {/* ✓ inside the face at its right end (the text keeps clear of it: fieldText's right padding); r14-fm2 (DURCHSICHT §3
          „Neu gefunden“): a button in a field, 2 px from its edge – an inner part (2) in the field's 4 */}
      <View style={styles.fieldCheck}>
        <IconButton label={checkLabel} title="Anlegen" theme={theme} surface="surface" rest="ink2" size={checkSize} radius={RADIUS.part} onPress={() => finish(true)}>
          {(color) => <Check size={16} color={color} strokeWidth={2.25} />}
        </IconButton>
      </View>
    </View>
  );
}

/** Enter ends the field (one line; natively the keyboard goes with it). */
const ENTER_ENDS = (Platform.OS === 'web' ? { blurOnSubmit: true } : { submitBehavior: 'blurAndSubmit' }) as object;

/** The dot's size (G19-E4: 8 px). */
const DOT = 8;

const styles = StyleSheet.create({
  block: { gap: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  glyphs: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  // the text up to ✓ (R14-KF-G3)
  fieldText: { fontFamily: FONT.uiMedium, paddingRight: FIELD_PAD + CHECK_ROOM - 2 },
  // ✓'s button at the field's right end, 2 px inside the face's frame with a mouse (its 44-px target at the touch reaches out of it)
  fieldCheck: { position: 'absolute', right: 2, top: 0, bottom: 0, justifyContent: 'center', zIndex: 2 },
  hint: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
