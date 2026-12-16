// How wide the window „Zeitbereiche“ stands beside what opened it (r14-ko, KE4: beside the details, the calendar's detail card, the
// sheet „Verschieben nach“): as wide as the calendar's window of the ranges where a side holds it, else as a column's window, else as
// wide as the side – never on the panel. Where neither side holds the least width (the iPad upright with the card in the middle), it
// does not stand beside: the place then takes the sheet from below, or the sheet „Verschieben nach“ steps aside. Pure, deterministic.

import { type AnchorRect, MENU_EDGE, MENU_GAP } from './menuPlacement';

/** Every range in one line; as a column's window (a range in two lines from here down); the least a range's two lines need. */
export const RANGE_WINDOW = { wide: 460, normal: 380, least: 300 } as const;

/** The window's width beside `element` in a window `viewportWidth` wide; undefined: neither side holds it. */
export function rangeWindowWidth(element: AnchorRect, viewportWidth: number): number | undefined {
  const room = Math.floor(Math.max(element.x, viewportWidth - element.x - element.width) - MENU_GAP - MENU_EDGE);
  if (room >= RANGE_WINDOW.wide) return RANGE_WINDOW.wide;
  return room >= RANGE_WINDOW.least ? Math.min(room, RANGE_WINDOW.normal) : undefined;
}
