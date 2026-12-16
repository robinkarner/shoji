// The calendar head's mode switch „Zeitbereiche | Stunden“ stepped back (r14-ka2 Nachbesserung, R14-KA2-B2, G1, B7; N222-2
//): where the wide head has no room for it – the open tray bar beside the grid at 780 px (level 7,
// core/layout/calendarHead), or beside a details overlay – the menu „Ansicht“ offers it as its row, as it always does in the
// phone's operation (calendarMenuRows `modes`). The wide head sets it; the menu reads it when it opens. A small module store: the
// menu lives at the app's root, the head in the calendar's tree.

import { create } from 'zustand';

interface HeadModesState {
  /** The calendar's wide head shows no mode switch right now. */
  away: boolean;
  /**
   * r14-gl5 Sammelrunde (R14-GL5-G2): the month the wide head's title shows – 'long' („September 2025“), 'short' („Sep“, or the
   * short year „’25“ of a week outside the current ISO year in its place), 'none' (beside an overlay: the week alone, or no title).
   * Where the title names no month, the day row's first day does („15 Sep“, Calendar).
   */
  titleMonth: 'long' | 'short' | 'none';
}

export const useCalendarHeadModes = create<HeadModesState>(() => ({ away: false, titleMonth: 'long' }));

/** The wide head shows (false) or lacks (true) its mode switch. */
export function setCalendarHeadModesAway(away: boolean): void {
  if (useCalendarHeadModes.getState().away !== away) useCalendarHeadModes.setState({ away });
}

/** The month the wide head's title shows now (R14-GL5-G2); 'long' again when the wide head goes (the phone's head names none). */
export function setCalendarHeadTitleMonth(titleMonth: HeadModesState['titleMonth']): void {
  if (useCalendarHeadModes.getState().titleMonth !== titleMonth) useCalendarHeadModes.setState({ titleMonth });
}
