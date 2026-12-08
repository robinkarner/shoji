// The suggestion „Prioritäten“ in the categories of a column (r13-fk1, Auftrag runde13-feinschliff Paket FK1; Robin N159 V520: „außerdem
// als automatisierte kategorie vorschlag, prioritäten standardmäßig 3 level.“; FK1-E3, FK1-E4). It stands right under „+ Kategorie“
// (LabelEditor: in a window in its fixed head): in a column without categories open by itself – the names with their tone, the
// levels 2 to 5 (− and +, 3 at first) and „Übernehmen“ –, in a column with categories as one line that opens it. It does not show
// while a category of the column bears one of its names (core prioritySuggested). „Übernehmen“ makes the categories in one action
// behind the column's own (one undo entry, toast „3 Kategorien angelegt“, store createLabels); afterwards they are ordinary
// categories. When the free places (12 per column) do not reach, „Übernehmen“ is shut and says why (core priorityBlocked).
// Touch targets 44 px (IconButton, Chip); the tones come from the theme (catShade), the names are plain text beside them.
// r14-fm2 (DURCHSICHT §3 „Neu gefunden“, requirement 4): each name carries the category's own sign (ToneTile: its shade with the
// flag inside, corner 2) – as the category shows in chips and menus once taken. Überholt: a bare 12-px square with a dark edge
// and the flag beside it, which read like a box to tick.

import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { PRIORITY_ICON, PRIORITY_LEVELS, PRIORITY_TITLE, priorityBlocked, priorityNamesText, priorityPreset, prioritySuggested } from '@/core/domain/labels';
import type { CategoryColorKey, Id, Label } from '@/core/domain/types';
import { Text } from '@/ui/common/AppText';
import { ToneTile } from '@/ui/common/CategoryChoice';
import { Chip } from '@/ui/common/Chip';
import { IconButton } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Web marks for the tests: the suggestion and its state. */
const mark = (open: boolean): object => (Platform.OS === 'web' ? { dataSet: { prioritysuggestion: open ? 'open' : 'line' } } : {});

export interface PrioritySuggestionProps {
  columnId: Id;
  /** The column's own categories (LabelEditor's list). */
  own: readonly Label[];
  colorKey: CategoryColorKey;
  theme: Theme;
  touch: boolean;
  /** The categories were made (the suggestion goes with them): the place moves the focus on. */
  onTaken: () => void;
}

export function PrioritySuggestion({ columnId, own, colorKey, theme, touch, onTaken }: PrioritySuggestionProps) {
  const [levels, setLevels] = useState<number>(PRIORITY_LEVELS.standard);
  // a column with categories shows one line first (FK1-E3: „sonst als Zeile unter „+ Kategorie““); open = the whole suggestion
  const [opened, setOpened] = useState(false);
  if (!prioritySuggested(own)) return null;
  const empty = own.length === 0;
  const open = empty || opened;
  const blocked = priorityBlocked(own.length, levels);
  const names = priorityNamesText(levels);
  const take = () => {
    if (blocked) return;
    void useAppStore
      .getState()
      .createLabels(columnId, priorityPreset(levels))
      .then((made) => {
        if (made) onTaken();
      });
  };
  const toggle = empty ? null : (
    <Pressable
      onPress={() => setOpened((o) => !o)}
      accessibilityRole="button"
      accessibilityLabel={`Vorschlag: ${PRIORITY_TITLE} · ${names}`}
      aria-expanded={open}
      style={({ hovered, pressed }: HoverState) => [styles.toggle, { minHeight: touch ? TOUCH_TARGET_MIN : 28, backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' }]}
    >
      {open ? <ChevronDown size={14} color={theme.c.ink2} /> : <ChevronRight size={14} color={theme.c.ink2} />}
      <Text style={[styles.line, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
        <Text style={{ fontFamily: FONT.uiMedium, color: theme.c.ink }}>{`Vorschlag: ${PRIORITY_TITLE}`}</Text>
        {open ? '' : ` · ${names}`}
      </Text>
    </Pressable>
  );
  if (!open) return <View {...mark(false)}>{toggle}</View>;
  return (
    <View
      accessibilityRole={Platform.OS === 'web' ? ('group' as never) : undefined}
      aria-label={`Vorschlag: ${PRIORITY_TITLE}`}
      style={[styles.card, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}
      {...mark(true)}
    >
      {toggle ?? <Text style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>{`Vorschlag: ${PRIORITY_TITLE}`}</Text>}
      {/* the names as they come, each with its tone (the stage shows in the shade, the symbol is the same for all) */}
      <View style={styles.names} aria-label={names}>
        {priorityPreset(levels).map((p) => (
          <View key={p.name} style={styles.name}>
            {/* the sign the category will have: its shade, the flag in ink inside (r14-bf P16: the light shades „Hoch“ and
                „Niedrig“ stay visible by the tile's edge and the flag) */}
            <ToneTile theme={theme} colorKey={colorKey} shade={p.shade} icon={PRIORITY_ICON} />
            <Text style={[styles.nameText, { fontFamily: FONT.ui, color: theme.c.ink }]}>{p.name}</Text>
          </View>
        ))}
      </View>
      <View style={styles.actions}>
        <View style={styles.stepper}>
          <Text style={[styles.label, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>Stufen</Text>
          <IconButton onPress={() => setLevels((n) => n - 1)} label="Eine Stufe weniger" theme={theme} surface="surface" size={28} disabled={levels <= PRIORITY_LEVELS.min}>
            {(c) => <Minus size={15} color={c} />}
          </IconButton>
          <Text aria-live="polite" style={[styles.count, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]} {...(Platform.OS === 'web' ? { dataSet: { prioritylevels: String(levels) } } : {})}>
            {levels}
          </Text>
          <IconButton onPress={() => setLevels((n) => n + 1)} label="Eine Stufe mehr" theme={theme} surface="surface" size={28} disabled={levels >= PRIORITY_LEVELS.max}>
            {(c) => <Plus size={15} color={c} />}
          </IconButton>
        </View>
        <Chip label="Übernehmen" accessibilityLabel={blocked ? `${PRIORITY_TITLE} übernehmen – ${blocked}` : `${PRIORITY_TITLE} übernehmen`} theme={theme} onPress={take} disabled={!!blocked} />
      </View>
      {blocked ? <Text style={[styles.reason, { fontFamily: FONT.ui, color: theme.c.muted }]}>{blocked}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6, padding: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  title: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, borderRadius: RADIUS.part, alignSelf: 'stretch' },
  line: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  names: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nameText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  label: { fontSize: TYPE.chip, lineHeight: LINE.chip, marginRight: 4 },
  count: { minWidth: 16, textAlign: 'center', fontSize: TYPE.chip, lineHeight: LINE.chip },
  reason: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
