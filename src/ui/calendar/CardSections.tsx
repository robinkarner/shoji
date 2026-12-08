// The detail card's row „Wiederholen“ (r14-kl; Robin N224 question 9 „Löst das, ja.“, E4, Systemanalyse N6 variant a; V293 „das ...
// menü rechts davon ist redudnant“): the card's „⋯“ is gone – what its menu offered and the card did not show stands in the card as
// the details' parts: „Wiederholen“ (this file) and „Aktionen“ (inspector/ActionChips.tsx, the one section of details and card).
// The right click keeps the whole item menu.
// r14-kg2 (ME14; Robin N319 „wieso so ein krasser Unterschied zwischen Handy und normal … Warum habe ich da keine Trenner?“): a row of
// the card's form with its name left (FormRow, as the details' row „Wiederholen“) instead of a section with a heading:
// - an ordinary item: „Nicht wiederholen ▾“ with the templates – one makes the series at once – and „Benutzerdefiniert …“, which
//   opens the details at the section with the editor;
// - a week item of a series: its rule in at most two lines; under it a routine's week line („diese Woche ausgelassen“, „beendet“ –
//   sign and words as before, RoutineWeekRow); then „Ändern …“ (with a pencil, the details' editor) and the item menu's rows of a week
//   item („Diesen Tag auslassen“ / „Diese Woche auslassen“ / „Auslassen zurücknehmen“, „Pausieren …“ / „Fortsetzen“, routineMenuRows)
//   under each other as ghost chips, sign under sign (ANFORDERUNGEN 28).
// The open template menu is the row's own state: it renders neither the card nor the calendar.
// Überholt (r14-kg2): the section „WIEDERHOLEN“ with its heading, „Ändern …“ beside the rule, the routine rows side by side.

import { Pencil, Repeat } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { Id, Item } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { seriesSummary } from '@/core/recurrence/editor';
import { ROUTINE_NOTE_TEXT } from '@/core/recurrence/face';
import { routineMenuRows } from '@/ui/app/routineMenu';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ContextMenu, SUBMENU_WIDTH } from '@/ui/common/ContextMenu';
import { ACTION_ICON } from '@/ui/inspector/ActionChips';
import { FormRow } from '@/ui/inspector/DetailsForm';
import { templateMenuRows } from '@/ui/inspector/RepeatSection';
import { useAppStore } from '@/ui/state/appStore';
import { useRepeatRequest } from '@/ui/state/recurrenceAsk';
import { openRepeat } from '@/ui/state/recurrenceCommands';
import { useRoutineNote } from '@/ui/state/routineView';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { CARD_CHIP_H } from './CardChips';
import { openDetailsFor } from './detailCardState';

/** Web: the row's mark for tests (`data-cardrepeat` = none | routine). */
function mark(state: string): object {
  return Platform.OS === 'web' ? { dataSet: { cardrepeat: state } } : {};
}

/** The open template menu of one item: where its chip stood, (web) the element the focus goes back to. */
interface Opened {
  itemId: Id;
  rect: AnchorRect;
  el: HTMLElement | null;
}

/** `rowHeight`: the form's row (28 with a mouse, 44 at the touch) – the rule's first line stands on the name's line. */
export function CardRepeatRow({ theme, item, rowHeight }: { theme: Theme; item: Item; rowHeight: number }) {
  const sid = item.recurrenceId;
  const sections = useAppStore((s) => (sid ? s.seriesSections.get(sid) : undefined));
  const today = useAppStore((s) => s.today);
  const chipRef = useRef<View>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const shown = opened?.itemId === item.id ? opened : null;
  const returnTo = useRef<unknown>(null);
  const id = item.id;
  const details = () => openDetailsFor(id);
  if (sid && sections) {
    // the item menu's rows of a week item of a series, read as the card renders (it renders on a change of the item or its series)
    const rows = routineMenuRows(item, details);
    return (
      <View {...mark('routine')}>
        <FormRow theme={theme} name="Wiederholen">
          <Text numberOfLines={2} style={[styles.summary, { paddingTop: (rowHeight - LINE.control) / 2, fontFamily: FONT.ui, color: theme.c.ink }]}>
            {seriesSummary(sections, today)}
          </Text>
          <RoutineWeekRow item={item} theme={theme} />
          <View style={styles.ghostList}>
            {/* the details' „Ändern …“: the editor of the rule there (the item menu's „Wiederholung bearbeiten …“) */}
            <Chip label="Ändern …" theme={theme} variant="ghost" height={CARD_CHIP_H} glyph={(c) => <Pencil size={ACTION_ICON} color={c} />} glyphSize={ACTION_ICON} accessibilityLabel="Wiederholung bearbeiten …" onPress={() => openRepeat(id, details)} />
            {rows.map((r) => {
              const Icon = r.Icon;
              return <Chip key={r.key ?? r.label} theme={theme} variant="ghost" height={CARD_CHIP_H} glyph={Icon ? (c) => <Icon size={ACTION_ICON} color={c} /> : undefined} glyphSize={ACTION_ICON} label={r.label} onPress={r.onPress} />;
            })}
          </View>
        </FormRow>
      </View>
    );
  }
  // „Benutzerdefiniert …“: the details at the section with the editor (the card has no room for it)
  const custom = () => {
    useRepeatRequest.getState().request(id, 'custom');
    details();
  };
  return (
    <View {...mark('none')}>
      <FormRow theme={theme} name="Wiederholen">
        <View style={styles.hug}>
          <Chip
            ref={chipRef}
            label="Nicht wiederholen"
            theme={theme}
            height={CARD_CHIP_H}
            chevron
            popup={{ open: !!shown }}
            accessibilityLabel="Wiederholen: nicht wiederholen"
            onPress={() =>
              anchorOf(chipRef.current, (rect, el) => {
                returnTo.current = el;
                setOpened({ itemId: id, rect, el });
              })
            }
          />
        </View>
      </FormRow>
      <ContextMenu
        open={!!shown}
        anchor={shown ? { button: shown.rect } : undefined}
        onClose={() => setOpened(null)}
        label="Wiederholen"
        entries={shown ? templateMenuRows(item, today, custom) : []}
        width={SUBMENU_WIDTH}
        returnTo={returnTo}
      />
    </View>
  );
}

/**
 * r13-kb2 (KB2-E2): a routine's week item in a week skipped as a whole or after the end says so under its rule – the words of the
 * details („diese Woche ausgelassen“, „beendet“). Its own subscription (one primitive): the card around it does not render.
 */
function RoutineWeekRow({ item, theme }: { item: Item; theme: Theme }) {
  const note = useRoutineNote(item.recurrenceId, item.week);
  if (!note) return null;
  return (
    <View style={styles.weekRow} {...(Platform.OS === 'web' ? { dataSet: { cardweek: note } } : null)}>
      <Repeat size={14} color={theme.c.ink2} />
      <Text style={[styles.week, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{ROUTINE_NOTE_TEXT[note]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hug: { flexDirection: 'row' },
  summary: { fontSize: TYPE.control, lineHeight: LINE.control },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  week: { flexShrink: 1, fontSize: TYPE.control, lineHeight: LINE.control },
  // ghost chips under each other: their signs on the controls' edge (border 1 + padding 10 outside), sign under sign
  ghostList: { alignItems: 'flex-start', marginLeft: -11, marginTop: 2 },
});
