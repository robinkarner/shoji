// The rows a week item of a series adds to the item menus (r13-w4, W4 requirements 3 and 4): „Diesen Tag auslassen“ (x times a
// week and without a day „Diese Woche auslassen“; skipped: „Auslassen zurücknehmen“) and „Pausieren …“ / „Fortsetzen“ – in the
// element menu of board and calendar (right click, the detail card's „⋯“) and in the pinboard card's menu (group „Element“, r14-mf). „Pausieren …“
// opens the details at the section „Wiederholen“ with its pause row open (the date „bis“ is typed there); „Fortsetzen“ acts at once.

import { CalendarX2, Pause, Play, Undo2 } from 'lucide-react-native';

import type { Item } from '@/core/domain/types';
import { pauseStateOf, skipTargetOfItem } from '@/core/recurrence/exceptions';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useRepeatRequest } from '@/ui/state/recurrenceAsk';
import { NO_DAYS, undoSkipLabel } from '@/ui/state/recurrenceSlice';

/** The rows for `item` (none for an item without a rule); `openDetails` – the menu's own way to the item's details. */
export function routineMenuRows(item: Item, openDetails: () => void): ContextMenuItem[] {
  const s = useAppStore.getState();
  const sid = item.recurrenceId;
  const sections = sid ? s.seriesSections.get(sid) : undefined;
  if (!sid || !sections) return [];
  const rows: ContextMenuItem[] = [];
  const series = { seriesId: sid, sections, days: s.seriesDays.get(sid) ?? NO_DAYS };
  const target = skipTargetOfItem(series, Object.values(s.items), item, s.today);
  if (target && !target.done) {
    const back = target.skippedBy !== undefined;
    rows.push({
      key: 'skip',
      Icon: back ? Undo2 : CalendarX2,
      label: back ? undoSkipLabel(target, 'Auslassen zurücknehmen') : target.scope === 'week' ? 'Diese Woche auslassen' : 'Diesen Tag auslassen',
      onPress: () => void useAppStore.getState().skipRecurringItem(item.id, !back),
    });
  }
  const pause = pauseStateOf(sections, s.today);
  if (pause.paused) rows.push({ key: 'resume', Icon: Play, label: 'Fortsetzen', onPress: () => void useAppStore.getState().resumeRecurrence(sid) });
  else if (pause.running)
    rows.push({
      key: 'pause',
      Icon: Pause,
      label: 'Pausieren …',
      onPress: () => {
        useRepeatRequest.getState().request(item.id, 'pause');
        openDetails();
      },
    });
  return rows;
}
