// r13-kk2 (Robin N098 V419 „bitte nicht orangeton sonder etwas dunkler als zukünftige wochen“, N110; KK2-E1): today in the calendar
// as the current week in the board (r13-g4) – no filled accent circle; today's day column one step darker in the band's tones. The
// roles of the palette in one place for the date bar's head, the all-day cell and the body's tone (TodayMark.tsx, DayColumn.tsx)
// and for the contrast test (tests/unit/contrast.test.ts, „Heute im Kalender“).

import type { Palette } from '@/ui/theme/tokens';

/** Rollback switch (KK2-E1): false brings back the filled accent circle and today's column on the plain lane. */
export const TODAY_AS_BAND = true;

/** The palette's tone of each part of today's mark. */
export const TODAY_TONES = {
  /** Head, all-day cell and body of today's column, and its bands in the range view: the band's lane (the current week's cells). */
  column: 'laneCurrent',
  /** The range view's gaps between the bands in today's column: the band's table (the current week's table). */
  gap: 'groundCurrent',
  /** The bands' edges in today's column: the band's joint (`border` on the band's table stays below the hairline step in Lite). */
  edge: 'borderCurrent',
  /** The quiet disc under today's number: the band's table, a step darker than the head – as the KW column under „KW 41“. */
  disc: 'groundCurrent',
  weekday: 'ink',
  number: 'ink',
  /** The today dot beside the weekday, 6 px: the mark's one accent, as beside „KW 41“ in the board. */
  dot: 'accent',
} as const satisfies Record<string, keyof Palette>;
