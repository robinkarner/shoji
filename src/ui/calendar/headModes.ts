// The calendar head's mode switch „Zeitbereiche | Stunden“ stepped back (r14-ka2 Nachbesserung, R14-KA2-B2, G1, B7; Robin N222-2
// „Funktionen überall gleich“): where the wide head has no room for it – the open tray bar beside the grid at 780 px (level 7,
// core/layout/calendarHead), or beside a details overlay – the menu „Ansicht“ offers it as its row, as it always does in the
// phone's operation (calendarMenuRows `modes`). The wide head sets it; the menu reads it when it opens. A small module store: the
// menu lives at the app's root, the head in the calendar's tree.

import { create } from 'zustand';

interface HeadModesState {
  /** The calendar's wide head shows no mode switch right now. */
  away: boolean;
}

export const useCalendarHeadModes = create<HeadModesState>(() => ({ away: false }));

/** The wide head shows (false) or lacks (true) its mode switch. */
export function setCalendarHeadModesAway(away: boolean): void {
  if (useCalendarHeadModes.getState().away !== away) useCalendarHeadModes.setState({ away });
}
