// The menu of one day of a routine (r13-w4, W4 requirements 2 and 3; Vorschlag Runde 3): a long press (touch) or right click
// (mouse) on a cell of the details' grid, a right click on a point of the board card. Its rows: the day's check where a tap
// switches it („Nachtragen“, „Wieder offen“) and „Diesen Tag auslassen“ – x times a week and without a day „Diese Woche auslassen“
// – or, when it is skipped, „Zurücknehmen“. A done day is history: it is never skipped. R13-W5-B6: a right click on a routine
// day of the calendar opens it too, with the rows of the day's card („Als Termin …“, „Details“, „Löschen …“). At the app's root
// beside the item questions (ItemDialogsHost); closes on a view switch (registerTransientLayer).

import { CalendarX2, Check, RotateCcw, Undo2 } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';

import { isoWeekOf, weekLabel } from '@/core/domain/isoWeek';
import { skipTargetAt } from '@/core/recurrence/exceptions';
import { ContextMenu, type ContextMenuItem, ContextMenuTitle } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useRoutineDayMenu } from '@/ui/state/recurrenceAsk';
import { dayDots, NO_DAYS, undoSkipLabel } from '@/ui/state/recurrenceSlice';

import { registerTransientLayer } from './transientLayers';

/** Head of the menu (one eyebrow line, like the item menu). */
const TITLE_H = 26;

export function RoutineDayMenuHost() {
  const request = useRoutineDayMenu((s) => s.request);
  const hide = useRoutineDayMenu((s) => s.hide);
  const sections = useAppStore((s) => (request ? s.seriesSections.get(request.seriesId) : undefined));
  // the focus goes back to the cell or card that asked
  const returnTo = useMemo(() => ({ current: request?.returnTo ?? null }), [request]);
  const open = !!request && !!sections;
  useEffect(() => (open ? registerTransientLayer(() => useRoutineDayMenu.getState().hide()) : undefined), [open]);
  // the rule went (a sync, an undo): the menu goes with it
  useEffect(() => {
    if (request && !sections) hide();
  }, [request, sections, hide]);

  let entries: ContextMenuItem[] = [];
  let title = '';
  if (request && sections) {
    const s = useAppStore.getState();
    const { seriesId, date, toggle, pick } = request;
    const target = skipTargetAt({ seriesId, sections, days: s.seriesDays.get(seriesId) ?? NO_DAYS }, Object.values(s.items), date, pick);
    title = target?.scope === 'week' ? weekLabel(target.week) : dayDots(pick ?? date);
    if (toggle) {
      const done = !!request.done;
      // R13-W4-B1: a whole-week cell (a pattern without a day) is its week – the current one is „Erledigt“, the toast names it
      const wholeWeek = toggle.kind === 'item' && target?.scope === 'week';
      const on = wholeWeek && target ? target.week : date;
      const current = on === (wholeWeek ? isoWeekOf(s.today) : s.today);
      entries.push({
        key: 'toggle',
        Icon: done ? RotateCcw : Check,
        label: done ? 'Wieder offen' : current ? 'Erledigt' : 'Nachtragen',
        onPress: () => void (toggle.kind === 'day' ? useAppStore.getState().toggleRecurringDay(seriesId, date, true, pick) : useAppStore.getState().toggleItemDone(toggle.itemId, true, on)),
      });
    }
    if (target && !target.done) {
      const back = target.skippedBy !== undefined;
      entries.push({
        key: 'skip',
        Icon: back ? Undo2 : CalendarX2,
        label: back ? undoSkipLabel(target, 'Zurücknehmen') : target.scope === 'week' ? 'Diese Woche auslassen' : 'Diesen Tag auslassen',
        onPress: () => void useAppStore.getState().skipRecurringDay(seriesId, date, !back, pick),
      });
    }
    // R13-W5-B6: a routine day of the calendar (a right click, a mouse) adds the rows of its card (W-E6 „Als Termin“ from the
    // calendar's menu, BM-17) and names itself in the head; its check carries its key like the block's menu
    const extra = request.calendar;
    if (extra) {
      title = extra.title;
      entries = [...entries.map((e) => (e.key === 'toggle' ? { ...e, hint: 'D' } : e)), ...extra.rows];
    }
    if (entries.length === 0) entries = [{ key: 'none', Icon: Check, label: 'Geschafft – erst wieder öffnen' }];
  }
  return (
    <ContextMenu
      open={open}
      anchor={request ? (request.rect ? { element: request.rect } : { point: request.point }) : undefined}
      onClose={hide}
      label={title ? `Tag: ${title}` : 'Tag'}
      title={title ? <ContextMenuTitle text={title} /> : undefined}
      titleHeight={title ? TITLE_H : 0}
      entries={entries}
      returnTo={returnTo}
      focusFirst={!request?.rect}
    />
  );
}
