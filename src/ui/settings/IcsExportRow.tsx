// Einstellungen › Daten: „Kalender exportieren (.ics)“ (Plan §8.4 Stufe 1, Konzept §14 Kompatibilität; WERBETEXT „als
// Google-Kalender-Kategorie“). Alle Spalten in eine Datei oder eine Spalte allein: als eigener Kalender importiert, wird sie
// in Google zur Kategorie mit eigenem Namen. Termine mit Tag, Zeitbereich oder Uhrzeit; nur mit Woche bleibt draußen.
// r13-w6: Wiederholungen mit Datum als echte Serie (RRULE); der Toast nennt sie („davon 2 als Serie“).
// Spaltenfarben als COLOR nur über `colorOf` (die Zuordnung zu CSS-Namen gehört nach tokens.ts). Datenexport nie hinter Pro.
// Dazu SettingsRow: die Zeile der Einstellungen (Bezeichnung links, Steuerelement rechts, unter 560 px untereinander) —
// gleich gebaut wie Row in settings.tsx, bis beide nach src/ui/common ziehen.

import { type ReactNode, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { errorMessage } from '@/core/domain/errors';
import { byOrderThenId } from '@/core/domain/order';
import type { Column, Id } from '@/core/domain/types';
import { exportIcs, type IcsExportResult } from '@/platform/calendar';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** Unter dieser Breite stehen Bezeichnung und Steuerelement untereinander (wie settings.tsx). */
export const SETTINGS_STACK_BELOW = 560;

export interface SettingsRowProps {
  theme: Theme;
  label: string;
  hint?: string;
  stacked: boolean;
  children?: ReactNode;
}

/** Zeile: Bezeichnung (+ Hinweis) links, Steuerelement rechts; gestapelt untereinander. */
export function SettingsRow({ theme, label, hint, stacked, children }: SettingsRowProps) {
  return (
    <View style={[styles.row, stacked && styles.rowStacked]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{label}</Text>
        {hint ? <Text style={[styles.rowHint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{hint}</Text> : null}
      </View>
      {children ? <View style={[styles.rowControl, stacked && styles.rowControlStacked]}>{children}</View> : null}
    </View>
  );
}

/**
 * „n Termine exportiert · m nur mit Woche“ (Download) bzw. „Kalenderdatei mit n Terminen zum Teilen übergeben · …“
 * (nativ) bzw. „Keine Termine mit Tag oder Uhrzeit“. Nativ heißt 'shared' nur, dass das Teilen-Blatt offen war –
 * expo-sharing löst auf iOS und Android auch nach Abbruch auf; „exportiert“ verspräche dort zu viel.
 */
export function icsToastText(result: IcsExportResult, columnName?: string): string {
  if (result.outcome === 'empty') return columnName ? `Keine Termine mit Tag oder Uhrzeit in „${columnName}“` : 'Keine Termine mit Tag oder Uhrzeit';
  if (result.outcome === 'dismissed') return 'Export abgebrochen'; // nachweislicher Abbruch; nativ derzeit nie gemeldet
  const n = result.exported;
  const parts = [result.outcome === 'shared' ? `Kalenderdatei mit ${n} ${n === 1 ? 'Termin' : 'Terminen'} zum Teilen übergeben` : `${n} ${n === 1 ? 'Termin' : 'Termine'} exportiert`];
  // r13-w6: a routine is one entry with its rule (RRULE), not one per day
  if (result.series > 0) parts.push(`davon ${result.series} als Serie`);
  if (result.skippedWeekOnly > 0) parts.push(`${result.skippedWeekOnly} nur mit Woche`);
  if (result.skippedInvalid > 0) parts.push(`${result.skippedInvalid} ohne gültige Zeit`);
  return parts.join(' · ');
}

export interface IcsExportRowProps {
  /** Wie settings.tsx (Breite < 560); fehlt es, rechnet die Zeile selbst. */
  stacked?: boolean;
  /** Spaltenfarbe als CSS-Farbname für COLOR (Konzept §14); ohne sie keine Farbe in der Datei. */
  colorOf?: (column: Column) => string | undefined;
}

export function IcsExportRow({ stacked, colorOf }: IcsExportRowProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isStacked = stacked ?? width < SETTINGS_STACK_BELOW;
  const columns = useAppStore((s) => s.columns);
  const showToast = useAppStore((s) => s.showToast);
  const [perColumn, setPerColumn] = useState(false);
  const [busy, setBusy] = useState(false);
  const sorted = useMemo(() => [...columns].sort(byOrderThenId), [columns]);

  const run = async (columnId?: Id) => {
    if (busy) return;
    setBusy(true);
    try {
      // Bestand erst beim Tippen lesen: die Zeile rendert nicht bei jeder Element-Änderung neu
      const { items, columns: all, timeRanges, recurrences, recurrenceDays } = useAppStore.getState();
      const series = { recurrences: [...recurrences.values()], recurrenceDays: [...recurrenceDays.values()] };
      const result = await exportIcs({ items: Object.values(items), columns: all, timeRanges, ...series }, { columnId, colorOf });
      showToast(icsToastText(result, columnId ? all.find((c) => c.id === columnId)?.name : undefined));
    } catch (e) {
      showToast(`Export fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <SettingsRow theme={theme} label="Kalender exportieren (.ics)" hint="Termine mit Tag oder Uhrzeit, Wiederholungen als Serie – Google, Apple, Outlook" stacked={isStacked}>
        <View style={styles.chips}>
          <Chip label="Alle Spalten" theme={theme} onPress={busy ? undefined : () => void run()} />
          <Chip label="Eine Spalte" theme={theme} toggle active={perColumn} onPress={() => setPerColumn((v) => !v)} />
        </View>
      </SettingsRow>
      {perColumn ? (
        <View style={styles.columns}>
          <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
            Als eigenen Kalender importieren – so steht die Spalte in Google als eigener Kalender mit eigener Farbe.
          </Text>
          <View style={styles.chips}>
            {sorted.map((c) => (
              <Chip key={c.id} label={c.name} theme={theme} color={theme.cat(c.colorKey)} onPress={busy ? undefined : () => void run(c.id)} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 40 },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 6, paddingVertical: 4 },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  rowHint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginTop: 1 },
  rowControl: { flexShrink: 0, alignItems: 'flex-end' },
  rowControlStacked: { alignItems: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  columns: { gap: 6 },
  hint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
