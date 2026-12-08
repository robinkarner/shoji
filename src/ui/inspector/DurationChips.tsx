// The duration in the details' „Zeit“ (r13-kd7, Auftrag runde13-los-m Paket KD7 requirement 4; KD-E8 A, KD7-E2; Robin N112 „Ja,
// wahlweise, mit Füllstand (Empfehlung)“): for every stage – before only beside a clock time (`DURATIONS` in Inspector.tsx). An
// item without a clock time takes an estimate („ohne“, 15, 30, 45, 60, 90, 120 or its own: „90“, „1:30“, „1 h 30“, „1,5 h“), one
// with a clock time changes its end (the start stays; a duration past 23:59 is shown but takes no press, Plan §5.2). Each choice
// is one undo entry (itemCommands setItemDuration). The field takes the focus when the card's „Dauer › Eigene …“ asks for it
// (useDurationFieldRequest). A wrong entry is named and reset, never bent (Plan §5.2).
// r14-gf8 Nachbesserung (R14-GF8-G2, G4): the row has the details' one height – 32 with a mouse like the switch „Nur Tag |
// Zeitbereich | Uhrzeit“ above it and every chip of the details (before 28), 44 at the touch like that switch and the clock fields
// (before 28 in 44-px targets: 22 px between the rows, 6 between the chips); „ohne“ in the row's mono like the numbers. The row
// stands 8 below a control above it, right under the heading where it is the section's first (as „Tag“ under its heading).

import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { DURATION_CHOICES, durationAmount, durationFits, durationOf, durationProblem, parseDuration } from '@/core/domain/duration';
import { DURATION_ROW, DURATION_ROW_LABELS, durationRowLook } from '@/core/layout/panelSnap';
import type { Id, Item } from '@/core/domain/types';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ChipField } from '@/ui/common/ChipField';
import { isTouchPointer } from '@/ui/common/IconButton';
import { setItemDuration } from '@/ui/state/itemCommands';
import { useDurationFieldRequest, useTitleEdit } from '@/ui/state/itemUi';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { detailsRowHeight } from './detailsRow';

/**
 * The field's width: „1 h 30“ and its placeholder „eigene“ whole (R13-KD7-B1; 76 px cut both): room for seven characters of the
 * mono font (advance 0.6 em, one for the caret) plus the padding beside the text (2 × 9) – r14-gf8 (Robin N218-2): the field is a
 * small chip of the row (ChipField, mono 13), 73 px instead of the 92 px of a 40-px field.
 */
const MONO_ADVANCE_EM = 0.6;
const FIELD_W = Math.ceil(7 * MONO_ADVANCE_EM * TYPE.chip) + 2 * 9;

/**
 * Nachbesserung r14-sl1 (R14-SL1-G2; Auftrag SL1 requirement 1 „Dauer in jeder Stufe einzeilig“, Robin N214 „echt ganz minimal
 * bemessen“; Attrappe B: one row, 4-px gaps): „no duration“ shows as the day choice's „kein Tag“ above it – „–“ (the name stays
 * „Ohne Dauer“) – and the chips stand 4 px apart (the 4-px grid; before 6). With the mouse „–“, the six numbers and „eigene“ need
 * 336 px – one row in the narrow stage's 351 (before 374: „eigene“ wrapped alone). At the touch eight 44-px targets cannot stand
 * in 351 px with „eigene“ (73): it keeps its own row there (Nachweis, Offen). Überholt: „ohne“ (r13-kd7, r14-gf8), gap 6.
 */
const NONE_LABEL = '–';
const ROW_GAP = 4;

function choose(id: Id, minutes: number | undefined): void {
  void setItemDuration(id, minutes);
  // the details' title edit of this item is over with a change there (as every chip of the details, Inspector `patch`)
  useTitleEdit.getState().clearFresh(id);
}

export function DurationChips({
  item,
  theme,
  active,
  first,
  fit,
}: {
  item: Item;
  theme: Theme;
  active: boolean;
  /** The section's first row: no space above it but the section's own. */
  first?: boolean;
  /**
   * r14-sz (Paket SZ „Tag-Wahl und Dauer einzeilig“, E18): the width of a column of the two-column details – where the row would
   * wrap there with the mouse its chips stand 5 px beside their label (core/layout/panelSnap durationRowLook); at the touch the row
   * stays as it is („eigene“ in a row of its own, as in the narrow stage; Nachbesserung R14-SZ-G3). Absent: the row as it is.
   */
  fit?: number;
}) {
  const timed = !!(item.start && item.end);
  const touch = isTouchPointer();
  const faceH = detailsRowHeight(touch);
  const current = durationOf(item);
  const [draft, setDraft] = useState<{ itemId: Id; text: string } | null>(null);
  const [error, setError] = useState<{ itemId: Id; message: string } | null>(null);
  const text = draft?.itemId === item.id ? draft.text : '';
  const message = error?.itemId === item.id ? error.message : '';
  const fieldRef = useRef<TextInput | null>(null);
  // the card's „Dauer › Eigene …“: once the details stand, the field takes the focus – once
  const asked = useDurationFieldRequest((s) => s.itemId === item.id) && active;
  useEffect(() => {
    if (!asked) return;
    const raf = requestAnimationFrame(() => {
      const field = fieldRef.current;
      if (!field) return;
      field.focus();
      useDurationFieldRequest.getState().clear(item.id);
    });
    return () => cancelAnimationFrame(raf);
  }, [asked, item.id]);
  const commit = () => {
    if (!text.trim()) return setDraft(null);
    const r = parseDuration(text);
    setDraft(null);
    if ('error' in r) return setError({ itemId: item.id, message: r.error });
    const minutes = 'minutes' in r ? r.minutes : undefined;
    const problem = minutes !== undefined ? durationProblem(item, minutes) : undefined;
    if (problem) return setError({ itemId: item.id, message: problem });
    setError(null);
    choose(item.id, minutes);
  };
  const own = current !== undefined && !DURATION_CHOICES.includes(current);
  // the look of the column, the same for every item in it (R14-SZ-G3): chosen for „–“ and the choices, timed or not
  const look = durationRowLook(DURATION_ROW_LABELS, TYPE.chip, touch, fit);
  const pad = look === DURATION_ROW ? undefined : look.pad;
  return (
    <>
      <View style={[styles.row, { gap: look.gap }, first && styles.first]} role="group" aria-label="Dauer">
        {timed ? null : <Chip label={NONE_LABEL} size="s" height={faceH} pad={pad} mono theme={theme} active={current === undefined} accessibilityLabel="Ohne Dauer" onPress={() => choose(item.id, undefined)} />}
        {DURATION_CHOICES.map((m) => {
          const fits = durationFits(item, m);
          // Keine stille Kappung (Plan §5.2): a duration past 23:59 shows, but takes no press
          const chip = (
            <Chip
              key={m}
              label={`${m}`}
              size="s"
              height={faceH}
              pad={pad}
              mono
              theme={theme}
              active={current === m}
              accessibilityLabel={fits ? `Dauer ${m} Minuten` : `Dauer ${m} Minuten – nicht möglich, endet nach 23:59`}
              onPress={fits ? () => choose(item.id, m) : undefined}
            />
          );
          return fits ? (
            chip
          ) : (
            <View key={m} style={styles.disabled}>
              {chip}
            </View>
          );
        })}
        {/* an own duration (no choice of the row) shows as the active one, without a press */}
        {own && current !== undefined ? <Chip label={durationAmount(current)} size="s" height={faceH} pad={pad} mono theme={theme} active accessibilityLabel={`Dauer ${durationAmount(current)}`} /> : null}
        {/* r14-gf8 (N218-2): „eigene“ is one more chip of the row – same height, font and shape, it wraps with them */}
        <ChipField
          ref={fieldRef}
          theme={theme}
          mono
          center
          width={look === DURATION_ROW ? FIELD_W : look.field}
          height={faceH}
          value={text}
          onChangeText={(v) => setDraft({ itemId: item.id, text: v })}
          onBlur={commit}
          onSubmitEditing={commit}
          onCancel={() => setDraft(null)}
          placeholder="eigene"
          accessibilityLabel="Dauer eigene"
          {...(Platform.OS === 'web' ? { dataSet: { durationfield: item.id } } : null)}
        />
      </View>
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[styles.note, { color: theme.c.bad, fontFamily: FONT.ui }]}>
          {message}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: ROW_GAP, alignItems: 'center', marginTop: 8 },
  first: { marginTop: 0 },
  disabled: { opacity: 0.45 },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip, marginTop: 6 },
});
