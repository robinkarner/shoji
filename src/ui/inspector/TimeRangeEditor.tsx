// Zeitbereiche pflegen (Plan §6.5): Name, Von, Bis; Überschneidung live beim Tippen in badSoft + bad-Rahmen, der Partner
// wird mit hervorgehoben und genannt; sie blockiert das Speichern (I7). Geprüft wird über validateTimeRangeSet (RANGE_OVERLAP
// mit Paar) auf dem Entwurfsstand: gespeicherte Bereiche plus die gerade getippten Werte.
// Since r13-kb1 (KB1-E1) only an overlap the window would refuse too blocks (a neighbour would keep less than 15 min); every
// other one fits the neighbours like the window – see Verdict below. A row saves once the focus leaves the row (name, Von and Bis
// together, one undo entry; R13-KB1-B2), not each field.
// Eine blockierte Zeile behält ihren Entwurf ohne stehende Meldung (rot und Partner kommen aus der Live-Prüfung) und wird
// nachgeholt, sobald die Überschneidung mit dem gespeicherten Stand weg ist (Partner gespeichert oder gelöscht).
// Auch „+ Zeitbereich“ geht durch dieselbe Prüfung: kein Platz → Toast statt 23:59–23:59. r13-kd1 (E-29f A): it lays the new
// range by the calendar's rule (freeRangeSlot), and the list stands in time order (byStart).
// Uhrzeiten dürfen wie üblich getippt werden („930“, „0930“, „9.30“): beim Verlassen normalizeTimeInput → „09:30“; was sich nicht
// lesen lässt, bleibt als Entwurf mit Meldung stehen. Der neue Bereich bekommt sofort den Fokus im Namen (markiert).
// Esc in einem Feld (D18) verwirft den Entwurf der Zeile und gibt den Fokus ab, ohne zu speichern.
// Layout: breit eine Zeile (Name | Von – Bis | Löschen); gestapelt (< 560 px, Handy) zwei: Name + Löschen, darunter Von – Bis.
// Am Touch (D7) sind Felder und Löschen 44 px hoch – vorher ragten am Handy Bis und Löschen über den Rand (Befund handy-05).

import { Trash2 } from 'lucide-react-native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type KeyboardTypeOptions, type NativeSyntheticEvent, Platform, StyleSheet, type TextInputKeyPressEventData, useWindowDimensions, View } from 'react-native';

import { byStart, fitBlockedText, fitNoticeText, fitRangeEdit, type RangeFit } from '@/core/domain/timeRangeEdit';
import { timeRangeErrors, validateTimeRangeSet } from '@/core/domain/validate';
import type { Id, TimeRange } from '@/core/domain/types';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { PLUS_SIGN_PX, plusGlyph } from '@/ui/common/PlusSign';
import { normalizeTimeInput } from '@/ui/common/Field';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { SETTINGS_STACK_BELOW } from '@/ui/settings/IcsExportRow';
import { useAppStore } from '@/ui/state/appStore';
import { addTimeRange, removeTimeRange } from '@/ui/state/itemCommands';
import { registerOpenDraft } from '@/ui/state/openDrafts';
import { TOUCH_TARGET_MIN, useTouchTarget } from '@/ui/state/density';
import { FONT, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Web: the name of a range just made takes the first focus of the window that holds the list (r14-ko, TimeRangeWindow). */
const FRESH_MARK = (Platform.OS === 'web' ? { dataSet: { freshrange: '1' } } : {}) as object;

/** Uhrzeit-Tastatur: iOS mit Doppelpunkt, sonst Ziffern (Web: inputmode numeric) – „0930“ reicht dank normalizeTimeInput. */
const TIME_KEYBOARD: KeyboardTypeOptions = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric';

// r13-kd1 (KV-07, Gestaltungsdetail): the list in time order – a range laid into the lunch gap stands between its neighbours, not
// at the bottom (before: order of creation, byOrderThenId)

/**
 * Entwurf einer Zeile. `base` ist der gespeicherte Bereich, auf den sich der Entwurf bezieht. R14-W1-B6: ändert er sich ohne
 * Eingabe (ein anderes Fenster, Undo, Testdaten, Import), bleibt Getipptes stehen und nur die unberührten Felder ziehen dem
 * Speicher nach (draftAgainst); ohne Getipptes zeigen die Felder den gespeicherten Stand.
 */
interface Draft {
  base: TimeRange;
  value: TimeRange;
  /** Format- bzw. Reihenfolgefehler vom letzten Verlassen des Feldes; Tippen löscht ihn, das nächste Verlassen prüft neu. */
  error: string | null;
  /** Beim Verlassen nur wegen einer Überschneidung mit dem gespeicherten Stand nicht gespeichert – wird nachgeholt. */
  blocked: boolean;
}

type RangeField = 'name' | 'from' | 'to';

const RANGE_FIELDS: readonly RangeField[] = ['name', 'from', 'to'];

/**
 * R14-W1-B6 (as the title, W1-3): the draft against the stored range `r` now. Changed meanwhile (another window, an undo, an own
 * save) the fields typed in keep their text and the untouched ones follow `r`; null when no field holds typed text (the row shows
 * the stored range). The same draft object while `r` is its base.
 */
function draftAgainst(d: Draft | undefined, r: TimeRange): Draft | null {
  if (!d) return null;
  if (d.base === r) return d;
  const typed = RANGE_FIELDS.filter((f) => d.value[f] !== d.base[f]);
  if (typed.length === 0) return null;
  const value: TimeRange = { ...r };
  for (const f of typed) value[f] = d.value[f];
  return { base: r, value, error: d.error, blocked: d.blocked };
}

// r13-kb1 (KB1-E1, R13-KD1-B8, AS-34 (a) „Anschieben statt Sperren, die Einstellungsliste zieht nach“): an overlap no longer
// blocks – the list saves like the calendar's window (fitRangeEdit, one rule): the neighbours it overlaps are fitted, the row
// names their new edges while typing („Nachmittagsschicht beginnt dann 13:30“, fitNoticeText) and the save writes the range and
// its neighbours in one undo entry. Only when a neighbour would keep less than 15 min it stays red and unsaved as before
// (fitBlockedText); such a draft is saved later, once the stored ranges leave room.
type Verdict = { kind: 'unchanged' } | { kind: 'invalid'; error: string } | { kind: 'blocked'; by: TimeRange } | { kind: 'ok'; fit: RangeFit };

/** Getippte Uhrzeit auf HH:MM bringen; Unlesbares bleibt, wie es ist (die Prüfung meldet es dann). */
const asTime = (text: string) => normalizeTimeInput(text) ?? text.trim();

/** Entwurf gegen den gespeicherten Stand prüfen; ein leerer Name fällt auf den gespeicherten zurück, Uhrzeiten werden normalisiert. */
function verdictOf(base: TimeRange, value: TimeRange, stored: readonly TimeRange[]): Verdict {
  const next: TimeRange = { ...value, name: value.name.trim() || base.name, from: asTime(value.from), to: asTime(value.to) };
  if (next.name === base.name && next.from === base.from && next.to === base.to) return { kind: 'unchanged' };
  const errs = timeRangeErrors(next);
  if (errs.length) return { kind: 'invalid', error: errs.join(', ') };
  const fit = fitRangeEdit(stored, next);
  return fit.blocked ? { kind: 'blocked', by: fit.blocked } : { kind: 'ok', fit };
}

function Row({
  value,
  partners,
  error,
  blocked,
  blockedBy,
  notice,
  stacked,
  fresh,
  onEdit,
  onLeaveField,
  onCommit,
  onCancel,
  onDelete,
}: {
  value: TimeRange;
  partners: string[];
  error: string | null;
  blocked: boolean;
  /** Live: why the typed range cannot be saved (a neighbour would keep less than 15 min, fitBlockedText); null = it can. */
  blockedBy: string | null;
  /** Live: the neighbours' new edges the save would set (fitNoticeText); empty without one. */
  notice: string;
  /** Zwei Zeilen statt einer (schmale Breite). */
  stacked: boolean;
  /** Gerade angelegt: Name fokussiert und markiert, Tippen ersetzt „Neuer Bereich“. */
  fresh: boolean;
  onEdit: (field: RangeField, text: string) => void;
  /** A field lost the focus: a time shows in the read form at once („930“ → „09:30“); the save waits for the row. */
  onLeaveField: (field: RangeField) => void;
  /** The focus left the row: check and save the row's draft. */
  onCommit: () => void;
  /** Esc: Entwurf der Zeile verwerfen. */
  onCancel: () => void;
  onDelete: () => void;
}) {
  const theme = useTheme();
  const target = useTouchTarget();
  const touch = isTouchPointer();
  const nameRef = useRef<TextInput>(null);
  const fromRef = useRef<TextInput>(null);
  const toRef = useRef<TextInput>(null);
  // Das Blur nach Esc verwirft – es darf den eben verworfenen Entwurf nicht speichern
  const cancelling = useRef(false);
  // r13-kb1 Nachbesserung (R13-KB1-B2): the row saves once the focus has left it, not per field – Von and Bis typed in either
  // order give what the window gives (both at once, one undo entry); saving „Bis“ alone first could push a neighbour the final
  // range never touches. The field that has the focus (null = none of this row); the latest onCommit for the deferred save.
  const focused = useRef<RangeField | null>(null);
  const commitLatest = useRef(onCommit);
  useLayoutEffect(() => {
    commitLatest.current = onCommit;
  });
  const overlapping = partners.length > 0;
  const bad = overlapping || !!error || blocked || !!blockedBy;
  // Blockiert ohne Live-Partner: der Partner ist gerade selbst im Entwurf (noch nicht gespeichert oder ungültig)
  const message = blockedBy
    ? `${blockedBy} – wird nicht gespeichert`
    : overlapping
      ? `Überschneidet sich mit ${partners.map((p) => `„${p}“`).join(', ')} – wird nicht gespeichert`
      : (error ?? (blocked ? 'Nicht gespeichert – überschneidet sich noch mit einem gespeicherten Bereich' : null));
  // R14-KO-G4: a row with the focus shows it on its own frame (accent, as a field of the form and the window „Kategorien“), no hard
  // box of the browser around one field in it – one render when the focus comes into the row or leaves it
  const [rowFocus, setRowFocus] = useState(false);
  const focus = (field: RangeField) => {
    focused.current = field;
    setRowFocus(true);
  };
  const blur = (field: RangeField) => {
    if (focused.current === field) focused.current = null;
    if (cancelling.current) {
      cancelling.current = false;
      setTimeout(() => {
        if (focused.current === null) setRowFocus(false);
      }, 0);
      return;
    }
    onLeaveField(field);
    // a move to another field of this row focuses it right after this blur (web) or right before it (native): save only when,
    // a task later, no field of the row has the focus
    setTimeout(() => {
      if (focused.current !== null) return;
      setRowFocus(false);
      commitLatest.current();
    }, 0);
  };
  const onEscape = (e: NativeSyntheticEvent<TextInputKeyPressEventData>, field: RangeField) => {
    if (e.nativeEvent.key !== 'Escape') return;
    e.preventDefault?.();
    cancelling.current = true;
    onCancel();
    (field === 'name' ? nameRef : field === 'from' ? fromRef : toRef).current?.blur();
  };
  // Feldhöhe: am Touch 44 px (D7), mit Maus so flach wie bisher (Rahmen der Zeile polstert)
  const fieldH = touch ? { height: TOUCH_TARGET_MIN } : null;
  // gestapelt beginnen die Zeiten bündig unter dem Namen (links ausgerichtet statt mittig im 60-px-Feld)
  const timeAlign = stacked ? styles.timeStacked : null;
  const ink = { color: theme.c.ink };
  const name = (
    <TextInput
      ref={nameRef}
      value={value.name}
      onChangeText={(t) => onEdit('name', t)}
      onFocus={() => focus('name')}
      onBlur={() => blur('name')}
      onKeyPress={(e) => onEscape(e, 'name')}
      autoFocus={fresh}
      selectTextOnFocus={fresh}
      {...(fresh ? FRESH_MARK : null)}
      accessibilityLabel="Name des Zeitbereichs"
      style={[styles.name, fieldH, ink, NO_OUTLINE, { fontFamily: FONT.ui }]}
      placeholder="Name"
      placeholderTextColor={theme.c.muted}
    />
  );
  const timeStyle = [styles.time, timeAlign, fieldH, ink, NO_OUTLINE, { fontFamily: FONT.mono }];
  const timeProps = { selectTextOnFocus: true, keyboardType: TIME_KEYBOARD, placeholderTextColor: theme.c.muted, style: timeStyle };
  const times = (
    <View style={styles.times}>
      <TextInput
        ref={fromRef}
        {...timeProps}
        value={value.from}
        onChangeText={(t) => onEdit('from', t)}
        onFocus={() => focus('from')}
        onBlur={() => blur('from')}
        onKeyPress={(e) => onEscape(e, 'from')}
        accessibilityLabel={`${value.name}: Von`}
        placeholder="08:00"
      />
      <Text style={{ color: theme.c.muted }}>–</Text>
      <TextInput
        ref={toRef}
        {...timeProps}
        value={value.to}
        onChangeText={(t) => onEdit('to', t)}
        onFocus={() => focus('to')}
        onBlur={() => blur('to')}
        onKeyPress={(e) => onEscape(e, 'to')}
        accessibilityLabel={`${value.name}: Bis`}
        placeholder="12:00"
      />
    </View>
  );
  // Fläche des Löschen-Knopfs nach Dichte; die Taste ist am Touch trotzdem 44 × 44 (IconButton, D7)
  const remove = (
    <IconButton onPress={onDelete} label={`Zeitbereich ${value.name} löschen`} theme={theme} surface="surface" size={target.minSize - 8}>
      {() => <Trash2 size={15} color={theme.c.bad} />}
    </IconButton>
  );
  const frame = { borderColor: bad ? theme.c.bad : rowFocus ? theme.c.accent : theme.c.controlEdge, backgroundColor: bad ? theme.c.badSoft : theme.c.surface };
  return (
    <View style={styles.row}>
      {/* Rand in Ruhe = Steuerelement-Grenze controlEdge (≥ 3:1); die border-Hairline lag bei 1,15–1,29:1 */}
      {stacked ? (
        <View style={[styles.fields, styles.fieldsStacked, touch && styles.fieldsTouch, frame]}>
          <View style={styles.line}>
            {name}
            {remove}
          </View>
          {times}
        </View>
      ) : (
        <View style={[styles.fields, styles.line, touch && styles.fieldsTouch, frame]}>
          {name}
          {times}
          {remove}
        </View>
      )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[styles.error, { fontFamily: FONT.ui, color: theme.c.bad }]}>
          {message}
        </Text>
      ) : notice ? (
        // the window's hint (KB1-E1): what the save does to the neighbours – in ink2, it is no error
        <Text accessibilityLiveRegion="polite" style={[styles.error, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
          {notice}
        </Text>
      ) : null}
    </View>
  );
}

/** `fresh` (r14-ko, KE4): the range the „+“ beside „Zeitbereich“ just made – the list opens with its name marked. */
export function TimeRangeEditor({ stacked, fresh }: { stacked?: boolean; fresh?: Id } = {}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isStacked = stacked ?? width < SETTINGS_STACK_BELOW;
  // Gerade per „+ Zeitbereich“ angelegt: diese Zeile fokussiert ihren Namen (einmal, beim Montieren)
  const [freshId, setFreshId] = useState<Id | null>(fresh ?? null);
  const ranges = useAppStore((s) => s.timeRanges);
  const updateTimeRanges = useAppStore((s) => s.updateTimeRanges);
  const [drafts, setDrafts] = useState<Record<Id, Draft>>({});
  // Neuester Entwurfsstand für das Nachholen nach einem asynchronen Löschen (der Handler-Abschluss wäre dann veraltet)
  const draftsRef = useRef(drafts);
  useLayoutEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  // r14-gf14 (GF14 requirement 1, Z-2): leaving the app saves every row the person typed in, as leaving the row would (one undo
  // entry each, neighbours fitted, KB1-E1) – the field keeps the focus. A row that would not save on leaving (unreadable, blocked)
  // stays a draft; a draft whose range changed meanwhile is no draft any more (draftOf)
  useEffect(
    () =>
      registerOpenDraft(() => {
        for (const id of Object.keys(draftsRef.current)) {
          const held = draftsRef.current[id];
          const stored = useAppStore.getState().timeRanges;
          const r = stored.find((t) => t.id === id);
          const d = r ? draftAgainst(held, r) : null;
          if (!d || !r) continue;
          const v = verdictOf(r, d.value, stored);
          if (v.kind !== 'ok') continue;
          void useAppStore.getState().updateTimeRanges(v.fit.write, v.fit.label);
          setDrafts((all) => {
            if (all[id] !== held) return all; // typed on meanwhile
            const rest = { ...all };
            delete rest[id];
            return rest;
          });
        }
      }),
    [],
  );
  const sorted = [...ranges].sort(byStart);

  // R14-W1-B6: der Entwurf gegen den gespeicherten Stand – Getipptes bleibt, unberührte Felder ziehen dem Speicher nach
  const draftOf = (r: TimeRange): Draft | null => draftAgainst(drafts[r.id], r);
  const values = sorted.map((r) => draftOf(r)?.value ?? r);
  // KB1-E1: what saving each draft would do, live while typing – the window's rule (fitRangeEdit) on the stored ranges
  const live = sorted.map((r, i) => (draftOf(r) ? verdictOf(r, values[i], ranges) : null));

  // Live-Prüfung (I7) auf dem Entwurfsstand: jede Überschneidung markiert BEIDE Bereiche und nennt den Partner.
  // Ein gerade leeres Namensfeld zählt mit dem gespeicherten Namen – so wird auch gespeichert, und validateTimeRangeSet
  // nähme einen Bereich ohne Namen gar nicht in den Überschneidungstest auf. A draft the save would fit (KB1-E1) counts with its
  // stored times: its overlap is no error, the row names the neighbours' new edges instead.
  const checked = values.map((v, i) => (live[i]?.kind === 'ok' ? sorted[i] : v.name.trim() ? v : { ...v, name: sorted[i].name }));
  const nameOf = (id: Id) => checked.find((v) => v.id === id)?.name.trim() || 'ohne Namen';
  const partners = new Map<Id, string[]>();
  for (const e of validateTimeRangeSet(checked)) {
    if (e.code !== 'RANGE_OVERLAP' || !e.pair) continue;
    const [a, b] = e.pair;
    partners.set(a, [...(partners.get(a) ?? []), nameOf(b)]);
    partners.set(b, [...(partners.get(b) ?? []), nameOf(a)]);
  }

  const edit = (r: TimeRange, field: RangeField, text: string) => {
    setDrafts((all) => {
      const current = draftAgainst(all[r.id], r) ?? { base: r, value: r, error: null, blocked: false };
      // Tippen löst die alte Meldung ab: Überschneidungen zeigt die Live-Prüfung, Format und Reihenfolge das nächste Verlassen
      return { ...all, [r.id]: { ...current, value: { ...current.value, [field]: text }, error: null, blocked: false } };
    });
  };

  const dropDraft = (id: Id) =>
    setDrafts((all) => {
      if (!(id in all)) return all;
      const rest = { ...all };
      delete rest[id];
      return rest;
    });

  const keepDraft = (r: TimeRange, value: TimeRange, error: string | null, blocked: boolean) => setDrafts((all) => ({ ...all, [r.id]: { base: r, value, error, blocked } }));

  /** Blockierte Entwürfe gegen den aktuellen Speicherstand prüfen und speichern, wenn die Überschneidung weg ist. */
  const retryBlocked = () => {
    for (const r of useAppStore.getState().timeRanges) {
      const d = draftAgainst(draftsRef.current[r.id], r);
      if (!d || !d.blocked) continue;
      const v = verdictOf(r, d.value, useAppStore.getState().timeRanges);
      if (v.kind === 'ok') {
        void updateTimeRanges(v.fit.write, v.fit.label);
        dropDraft(r.id);
      } else if (v.kind === 'unchanged') dropDraft(r.id);
    }
  };

  /** A time field lost the focus: its text in the read form at once („930“ → „09:30“); unreadable text stays as typed. */
  const leaveField = (r: TimeRange, field: RangeField) => {
    if (field === 'name') return;
    setDrafts((all) => {
      const d = draftAgainst(all[r.id], r);
      if (!d) return all;
      const read = normalizeTimeInput(d.value[field]);
      return read && read !== d.value[field] ? { ...all, [r.id]: { ...d, value: { ...d.value, [field]: read } } } : all;
    });
  };

  /**
   * Beim Verlassen der Zeile (R13-KB1-B2: not of each field): einzeln prüfen, dann gegen die GESPEICHERTEN übrigen Bereiche – a
   * neighbour it overlaps is fitted in the same undo entry (KB1-E1); only a neighbour that would keep less than 15 min blocks.
   */
  const commit = (r: TimeRange) => {
    if (freshId === r.id) setFreshId(null); // erstes Verlassen: ab jetzt markiert ein Tipp in den Namen nicht mehr alles
    const d = draftOf(r);
    if (!d) return;
    const v = verdictOf(r, d.value, ranges);
    if (v.kind === 'unchanged') {
      dropDraft(r.id);
      return;
    }
    // Was stehen bleibt, steht in der gelesenen Form („930“ → „09:30“); Unlesbares bleibt so, wie getippt
    const shown: TimeRange = { ...d.value, from: asTime(d.value.from), to: asTime(d.value.to) };
    if (v.kind === 'invalid') {
      keepDraft(r, shown, v.error, false);
      return;
    }
    if (v.kind === 'blocked') {
      keepDraft(r, shown, null, true); // keine stehende Meldung: rot und der Grund kommen aus der Live-Prüfung
      return;
    }
    // range and fitted neighbours in one undo entry; setzt den Speicherstand synchron – retryBlocked prüft schon dagegen
    void updateTimeRanges(v.fit.write, v.fit.label);
    dropDraft(r.id);
    retryBlocked();
  };

  const remove = (r: TimeRange) => {
    // r12c/p18 (V068): a range that holds items asks first (ItemDialogs) and names how many fall back to their day. Its draft
    // goes and the overlap check of the blocked drafts runs only once it is really gone – „Abbrechen“ keeps what was typed in
    // it, also a blocked draft (P18-B6)
    removeTimeRange(r.id, () => {
      if (useAppStore.getState().timeRanges.some((t) => t.id === r.id)) return;
      dropDraft(r.id);
      retryBlocked();
    });
  };

  // E-29f A (KV-07): one rule with the calendar – since r14-ko in addTimeRange, one way with the „+“ beside „Zeitbereich“
  const add = () => {
    const next = addTimeRange();
    if (next) setFreshId(next.id);
  };

  return (
    <View style={{ gap: 6 }}>
      {sorted.map((r, i) => {
        const d = draftOf(r);
        const v = live[i];
        return (
          <Row
            key={r.id}
            value={values[i]}
            partners={partners.get(r.id) ?? []}
            error={d?.error ?? null}
            blocked={d?.blocked ?? false}
            blockedBy={v?.kind === 'blocked' ? fitBlockedText(v.by) : null}
            notice={v?.kind === 'ok' ? fitNoticeText(v.fit.notes) : ''}
            stacked={isStacked}
            fresh={r.id === freshId}
            onEdit={(field, text) => edit(r, field, text)}
            onLeaveField={(field) => leaveField(r, field)}
            onCommit={() => commit(r)}
            onCancel={() => {
              if (freshId === r.id) setFreshId(null);
              dropDraft(r.id);
            }}
            onDelete={() => remove(r)}
          />
        );
      })}
      <View style={{ flexDirection: 'row' }}>
        {/* r14-kg2 (ME17): the plus sign before the word, what is read out stays „+ Zeitbereich“ */}
        <Chip label="Zeitbereich" glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="+ Zeitbereich" theme={theme} onPress={add} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 2 },
  fields: { gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderRadius: RADIUS.control },
  // gestapelt: Name + Löschen oben, Von – Bis darunter; die Zeitfelder stehen unter dem Namen (gleiche linke Kante)
  fieldsStacked: { gap: 0 },
  // am Touch tragen die 44-px-Felder die Höhe selbst
  fieldsTouch: { paddingVertical: 0, paddingRight: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  times: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, minWidth: 0, fontSize: TYPE.body },
  time: { width: 60, fontSize: TYPE.body, textAlign: 'center' },
  timeStacked: { width: 56, textAlign: 'left' },
  error: { fontSize: TYPE.eyebrow, marginLeft: 4 },
});
