// The window „Springen zu“, one part for the week board and the calendar (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE6: „In
// Wochenboard und Kalender gleich“): the date picker in „week or day“ in its frame, with the shown week as its band, busy days dotted,
// the shown week or day in words under the field and the quick choices in a grid – only weeks where a week is chosen (`mode` 'week':
// the board, the phone's week title, the calendar's „Woche“), with Heute and Morgen where a day is („Tag“, „3 Tage“). The triggers
// (WeekJump, CalendarTitle) keep their own state and decide where a pick leads.

import { useMemo } from 'react';

import { type CalendarJumpMode, jumpQuick } from '@/core/domain/calendarJump';
import { type PickValue, quickChoicesOf } from '@/core/domain/datePick';
import type { IsoDate, IsoWeek } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';

import { DatePicker } from './DatePicker';
import { DatePickerLayer } from './DatePickerLayer';

/** The window's heading as a sheet. */
export const JUMP_TITLE = 'Springen zu';

export interface JumpPickerProps {
  anchor: AnchorRect;
  /** The window's accessible name. */
  label: string;
  mode: CalendarJumpMode;
  today: IsoDate;
  /** The shown week (its band) and, where a day is chosen, the shown day. */
  week: IsoWeek;
  value?: IsoDate;
  marks?: (date: IsoDate) => boolean;
  touch: boolean;
  /** A character typed on the trigger: the field starts with it. */
  seed?: string;
  /** Web: the focus goes back here. */
  returnTo: HTMLElement | null;
  onPick: (value: PickValue) => void;
  onClose: () => void;
}

export function JumpPicker({ anchor, label, mode, today, week, value, marks, touch, seed, returnTo, onPick, onClose }: JumpPickerProps) {
  const art = jumpQuick(mode);
  // the buttons' words and how many of them belong together: the frame places the window before it is drawn
  const { labels, groups } = useMemo(() => {
    const choices = quickChoicesOf(art, { today });
    const days = choices.filter((c) => 'date' in c.value).length;
    return { labels: choices.map((c) => c.label), groups: days > 0 ? [days, choices.length - days] : [choices.length] };
  }, [art, today]);
  return (
    <DatePickerLayer anchor={anchor} title={JUMP_TITLE} label={label} onClose={onClose} returnTo={returnTo} quick={labels} jump={groups} focusTo={touch && seed === undefined ? 'day' : 'field'}>
      <DatePicker mode="weekOrDay" today={today} value={value} week={week} quick={art} marks={marks} onPick={onPick} onClose={onClose} seed={seed} jump={{ heading: JUMP_TITLE }} />
    </DatePickerLayer>
  );
}
