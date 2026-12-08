// The strike of a done element's title (r14-zz, Paket ZZ requirement 5; Bild-Durchsicht P08 „Konzept-schreiben“): it ends at the last
// letter of each line. On the web a Text keeps every space (`white-space: pre-wrap`): the space a line breaks at hangs over the line's
// end, and the strike ran on over it. `pre-line` drops exactly that space; the line breaks stay the same as long as the text holds no
// two spaces side by side – a title with such a run keeps pre-wrap (pre-line would draw the run as one space and could wrap
// differently). Only for a title of several lines: a text of one line (numberOfLines 1) never wraps and must not begin to.
// A field keeps its spaces (in pre-line the browser writes no-break spaces into what is typed): while nothing is typed the drawn title
// lies over it (ui/common/titleLayer `done`) – so the strike ends at the same place at rest, chosen and in the details (R14-ZZ-B1).
// Natively Android draws a line without its trailing spaces (Layout.drawText, getLineVisibleEnd); iOS: not verified on the device.

import { Platform, type TextStyle } from 'react-native';

const STRUCK: TextStyle = { textDecorationLine: 'line-through' };
const STRUCK_LINES = { textDecorationLine: 'line-through', whiteSpace: 'pre-line' } as unknown as TextStyle;

/** Spaces `pre-line` would draw otherwise: two side by side, a tab, one at the start or the end. */
const SPACE_RUN = /[ \t]{2}|\t|^ | $/;

/** Over several lines, is the title's strike drawn otherwise than a field draws it (web: it ends before the space of each break)? */
export function struckApart(title: string): boolean {
  return Platform.OS === 'web' && title.includes(' ') && !SPACE_RUN.test(title);
}

/**
 * R14-ZZ-B3: the strike of a done title in its field once something is typed. Then the field shows itself, and it keeps every space:
 * the strike would run on over the space each line breaks at. Where that can happen (struckApart) the field has no strike until the
 * title is saved; its muted ink stays.
 */
export function typedStrike(title: string): TextStyle | null {
  return struckApart(title) ? null : STRUCK;
}

/** The strike of a title, over `lines` lines at most (1: the title stays in one line). */
export function struckStyle(title: string, lines: number = Number.POSITIVE_INFINITY): TextStyle {
  return lines > 1 && struckApart(title) ? STRUCK_LINES : STRUCK;
}
