// „wohin?“ when a column that still holds elements is removed (Plan §6.5): one row of choices, shared by the column manager in
// the settings and the confirmation of the X in the board's edit mode (r12s/p12, req. 1: „mit Elementen zusätzlich wohin?“) –
// the number of elements, a chip per other column („→ Name“ in its colour), „mit löschen“ and „Abbrechen“. The store's
// deleteColumn does the rest (undo toast „Spalte gelöscht“ brings back the column, its place and its elements). A hidden target
// says so („→ Name · ausgeblendet“, P12-B5): its elements would leave the board's view.

import { Platform, StyleSheet, View } from 'react-native';

import type { Column, Id } from '@/core/domain/types';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** „1 Element“, „12 Elemente“. */
export function elementsLabel(n: number): string {
  return `${n} ${n === 1 ? 'Element' : 'Elemente'}`;
}

export interface ColumnDeleteChoicesProps {
  /** The other columns, in their order: the targets (core removalTargets), hidden ones marked. */
  others: readonly { column: Column; hidden: boolean }[];
  count: number;
  theme: Theme;
  onMoveTo: (columnId: Id) => void;
  onDeleteAll: () => void;
  onCancel: () => void;
  /** Web: mark „Abbrechen“ as the first focus of a dialog (data-initial, r12s/p12). */
  markCancel?: boolean;
}

const INITIAL_MARK = (Platform.OS === 'web' ? { dataSet: { initial: '1' } } : {}) as object;

export function ColumnDeleteChoices({ others, count, theme, onMoveTo, onDeleteAll, onCancel, markCancel }: ColumnDeleteChoicesProps) {
  return (
    <View style={styles.row}>
      <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`${elementsLabel(count)} — wohin?`}</Text>
      {others.map(({ column: o, hidden }) => (
        <Chip key={o.id} label={hidden ? `→ ${o.name} · ausgeblendet` : `→ ${o.name}`} theme={theme} color={theme.cat(o.colorKey)} onPress={() => onMoveTo(o.id)} />
      ))}
      <Chip label="mit löschen" theme={theme} tone="danger" onPress={onDeleteAll} />
      <View {...(markCancel ? INITIAL_MARK : null)}>
        <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  text: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
