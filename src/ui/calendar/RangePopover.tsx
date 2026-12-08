// Zeitbereich bearbeiten (Design-Runde 7): Fenster neben der Achse – Name, Von und Bis (Feld mit −/+ im Raster), Löschen.
// Überschneidung und Reihenfolge werden live geprüft (I7, Plan §6.5: badSoft + bad-Rahmen, Partner genannt) und sperren
// „Übernehmen“; übernommen wird als eine Store-Aktion mit Undo. r13-kd1 (KV-07, CAL-24): the times are read like in the
// settings („930“, „9.30“, „9“); an overlap no longer stops – the window names the neighbour's new edge („Nachmittagsschicht
// beginnt dann 13:30“) and „Übernehmen und anpassen“ writes both in one undo entry; shut only when a neighbour would keep less
// than 15 min (fitNeighbours). Dazu die Liste aller Bereiche (TimeRangeEditor) aus dem
// Kalenderkopf. Esc und ein Klick daneben schließen ohne zu speichern; ein Tipp daneben in den ersten 300 ms nach dem Öffnen
// zählt nicht (D1: der Kompatibilitäts-Klick des öffnenden Tipps schlösse das Fenster sonst sofort wieder). Am Handy (< 768 px)
// ist das Fenster ein Blatt am unteren Rand über die volle Breite – neben einem Punkt war es breiter als der Bildschirm.
// Nach dem Schließen geht der Fokus an das auslösende Element zurück (D18). Esc als oberste Ebene (useEscapeLayer); solange das
// Fenster offen ist, wirken die Kalender-Tasten nicht (KAL-07).

import { Minus, Plus, Trash2, X } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';

import { hhmmOf, minutesOf } from '@/core/domain/isoWeek';
import { fitBlockedText, fitNoticeText, fitRangeEdit, RANGE_DAY_END } from '@/core/domain/timeRangeEdit';
import { sheetSpan } from '@/core/layout/menuPlacement';
import type { TimeRange } from '@/core/domain/types';
import { timeRangeErrors } from '@/core/domain/validate';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { normalizeTimeInput } from '@/ui/common/Field';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { TimeRangeEditor } from '@/ui/inspector/TimeRangeEditor';
import { useAppStore } from '@/ui/state/appStore';
import { removeTimeRange } from '@/ui/state/itemCommands';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** Tipps auf die Fläche daneben zählen erst nach dieser Frist als „Schließen“ (D1). */
const CLOSE_GUARD_MS = 300;
/** Rand des Blatts am Handy. */
const SHEET_INSET = 8;
/** Höhe des Zeitfelds mit −/+ (Maus). */
const STEPPER_H = 38;

/** Rahmen eines Fensters neben einem Punkt: rechts davon, im Fenster gehalten; Esc schließt (Web). */
function Popover({ x, y, width, onClose, label, children }: { x: number; y: number; width: number; onClose: () => void; label: string; children: ReactNode }) {
  const theme = useTheme();
  const win = useWindowDimensions();
  const [openedAt] = useState(() => Date.now());
  // Fokus zurück an den Auslöser (Web): das Element, das beim Öffnen den Fokus hatte
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    trigger.current = document.activeElement as HTMLElement | null;
    return () => {
      const el = trigger.current;
      if (el && el.isConnected && el !== document.body) el.focus?.({ preventScroll: true });
    };
  }, []);
  // Esc-Ebene (D18): Esc schließt nur dieses Fenster (nicht auch Auswahl und Inspector); solange es offen ist, ruhen die
  // Kalender-Tasten ← / → / T / 1 / 3 / 7 (KAL-07) – auch wenn der Fokus noch außerhalb des Fensters liegt
  useEscapeLayer(true, onClose);
  // r14-fo (E11): a sheet in the phone's operation, also across below 500 px high; R14-FO-B1: inside the safe area – between the
  // notch's sides and above the home indicator (844 × 390: 47/47/21)
  const sheet = usePhoneLayout();
  const safe = useSafeInsets();
  const span = sheetSpan(win.width, SHEET_INSET, safe);
  const w = sheet ? span.width : Math.min(width, win.width - 16);
  const left = sheet ? span.left : Math.max(8, Math.min(x + 12, win.width - w - 8));
  const top = Math.max(8, Math.min(y - 24, win.height - 360));
  const bottom = SHEET_INSET + safe.bottom;
  const place = sheet ? { left, bottom, width: w, maxHeight: win.height - bottom - SHEET_INSET - safe.top } : { left, top, width: w, maxHeight: win.height - top - 8 };
  const closeOutside = () => {
    if (Date.now() - openedAt < CLOSE_GUARD_MS) return;
    onClose();
  };
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={closeOutside} accessibilityRole="button" accessibilityLabel="Schließen ohne Speichern" />
      <View role="dialog" aria-label={label} style={[styles.panel, place, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}>
        {children}
      </View>
    </Modal>
  );
}

function TimeField({ theme, label, value, onChange, step, invalid }: { theme: Theme; label: string; value: string; onChange: (v: string) => void; step: number; invalid: boolean }) {
  const shift = (d: number) => {
    const read = normalizeTimeInput(value);
    if (!read) return;
    const m = Math.max(0, Math.min(RANGE_DAY_END, Math.round((minutesOf(read) + d) / step) * step));
    onChange(hhmmOf(m));
  };
  // CAL-24: leaving the field shows what was read („930“ → „09:30“); what cannot be read stays as typed, with its message
  const settle = () => {
    const read = normalizeTimeInput(value);
    if (read && read !== value) onChange(read);
  };
  return (
    <View style={styles.timeField}>
      <Eyebrow theme={theme}>{label}</Eyebrow>
      {/* am Touch so hoch wie die 44-px-Tasten der −/+-Knöpfe (D7) */}
      <View style={[styles.stepper, { height: isTouchPointer() ? TOUCH_TARGET_MIN + 2 : STEPPER_H, borderColor: invalid ? theme.c.bad : theme.c.controlEdge, backgroundColor: invalid ? theme.c.badSoft : theme.c.surface }]}>
        <IconButton onPress={() => shift(-step)} label={`${label} ${step} Minuten früher`} theme={theme} surface="surface" size={32} radius={RADIUS.part}>
          {(c) => <Minus size={15} color={c} />}
        </IconButton>
        <TextInput
          value={value}
          onChangeText={onChange}
          onBlur={settle}
          accessibilityLabel={label}
          maxLength={8}
          inputMode="numeric"
          style={[styles.timeInput, { fontFamily: FONT.monoSemibold, color: theme.c.ink }]}
        />
        <IconButton onPress={() => shift(step)} label={`${label} ${step} Minuten später`} theme={theme} surface="surface" size={32} radius={RADIUS.part}>
          {(c) => <Plus size={15} color={c} />}
        </IconButton>
      </View>
    </View>
  );
}

export interface RangeEditPopoverProps {
  rangeId: string;
  x: number;
  y: number;
  onClose: () => void;
}

/** Einen Bereich bearbeiten: Name, Von, Bis, Löschen. */
export function RangeEditPopover({ rangeId, x, y, onClose }: RangeEditPopoverProps) {
  const theme = useTheme();
  const ranges = useAppStore((s) => s.timeRanges);
  const step = useAppStore((s) => s.settings.snapMinutes) || 15;
  const range = ranges.find((r) => r.id === rangeId);
  const [name, setName] = useState(range?.name ?? '');
  const [from, setFrom] = useState(range?.from ?? '08:00');
  const [to, setTo] = useState(range?.to ?? '09:00');
  if (!range) return null;

  // CAL-24: the times are read like in the settings („930“, „9.30“, „9“); KV-07: an overlap fits the neighbour instead of stopping
  const fromRead = normalizeTimeInput(from);
  const toRead = normalizeTimeInput(to);
  const draft: TimeRange = { ...range, name: name.trim() || range.name, from: fromRead ?? from, to: toRead ?? to };
  const formatError = !fromRead || !toRead ? 'Zeit wie 08:30, 830 oder 8' : timeRangeErrors(draft)[0];
  // r13-kb1 (KB1-E1): one rule and the same hints as the list in the settings (fitRangeEdit, fitNoticeText, fitBlockedText)
  const fit = formatError ? undefined : fitRangeEdit(ranges, draft);
  const error = formatError ?? (fit?.blocked ? fitBlockedText(fit.blocked) : undefined);
  const adjusted = !error && fit ? fit.notes.length : 0;
  const notice = !error && fit ? fitNoticeText(fit.notes) : '';

  const apply = async () => {
    if (error || !fit) return;
    if (await useAppStore.getState().updateTimeRanges(fit.write, fit.label)) onClose();
  };
  const remove = () => {
    onClose();
    // r12c/p18 (V068): a range that holds items asks first and names how many fall back to their day
    removeTimeRange(range.id);
  };

  return (
    <Popover x={x} y={y} width={340} onClose={onClose} label={`Zeitbereich ${range.name}`}>
      <View style={styles.head}>
        <Eyebrow theme={theme}>Zeitbereich</Eyebrow>
        <IconButton onPress={onClose} label="Schließen" theme={theme} surface="surface" size={30}>
          {(c) => <X size={16} color={c} />}
        </IconButton>
      </View>
      <TextInput
        value={name}
        onChangeText={setName}
        accessibilityLabel="Name des Zeitbereichs"
        placeholder={range.name}
        maxLength={40}
        style={[styles.nameInput, { fontFamily: FONT.uiSemibold, color: theme.c.ink, borderColor: theme.c.controlEdge }]}
      />
      <View style={styles.times}>
        <TimeField theme={theme} label="Von" value={from} onChange={setFrom} step={step} invalid={!!error} />
        <TimeField theme={theme} label="Bis" value={to} onChange={setTo} step={step} invalid={!!error} />
      </View>
      {error ? (
        <Text style={[styles.error, { fontFamily: FONT.ui, color: theme.c.bad }]}>{error}</Text>
      ) : notice ? (
        <Text accessibilityLiveRegion="polite" style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
          {notice}
        </Text>
      ) : (
        <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>Tipp: Kanten und Bereiche lassen sich auf der Achse auch ziehen.</Text>
      )}
      {/* the confirming pair stays together on the right; where „Übernehmen und anpassen“ needs the room, it takes its own line */}
      <View style={styles.actions}>
        <Chip label="Löschen" theme={theme} tone="danger" icon={<Trash2 size={14} color={theme.c.bad} />} onPress={remove} accessibilityLabel={`Zeitbereich ${range.name} löschen`} />
        <View style={styles.confirm}>
          <Chip label="Abbrechen" theme={theme} variant="ghost" onPress={onClose} />
          <Chip label={adjusted ? 'Übernehmen und anpassen' : 'Übernehmen'} theme={theme} filled={!error} disabled={!!error} onPress={() => void apply()} />
        </View>
      </View>
    </Popover>
  );
}

/** Alle Bereiche als Liste (Menü „Ansicht“ › „Zeitbereiche bearbeiten …“, r13-gk3): derselbe Editor wie in den Einstellungen. */
export function RangeListPopover({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Popover x={x} y={y} width={460} onClose={onClose} label="Zeitbereiche">
      <View style={styles.head}>
        <Eyebrow theme={theme}>Zeitbereiche</Eyebrow>
        <IconButton onPress={onClose} label="Schließen" theme={theme} surface="surface" size={30}>
          {(c) => <X size={16} color={c} />}
        </IconButton>
      </View>
      <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>Von–Bis, beliebig viele, ohne Überschneidung. Elemente eines gelöschten Bereichs behalten ihren Tag.</Text>
      {/* r14-gf5 (requirement 9): the list's fields keep the keyboard while a button inside takes the press */}
      <ScrollView style={styles.listScroll} {...SCROLL_AREA} keyboardShouldPersistTaps="handled">
        <TimeRangeEditor />
      </ScrollView>
    </Popover>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 12, borderWidth: 1, borderRadius: RADIUS.surface },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -4, marginRight: -6 },
  nameInput: { fontSize: TYPE.body, lineHeight: LINE.body, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 10, paddingVertical: 6 },
  times: { flexDirection: 'row', gap: 12 },
  timeField: { flex: 1, gap: 6 },
  // its − and + are buttons in a field, 2 px from its edge: theirs is the part's corner (IconButton radius)
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 2 },
  timeInput: { flex: 1, minWidth: 0, textAlign: 'center', fontSize: TYPE.body, lineHeight: LINE.body, padding: 0, fontVariant: ['tabular-nums'] },
  error: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  hint: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  confirm: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  listScroll: { flexGrow: 0 },
});
