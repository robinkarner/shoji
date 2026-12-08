// The KW cell of a board row (WeekRow kwCell; r14-gf15, Auftrag runde14-1.0.1 Paket GF15 requirement 2; Systemanalyse K19, F-10,
// Überläufe 1: „28. Dez 2026 – 3. Jän 2027“ broke into four lines and lay on „KW 1“, „1.“ stood apart from „Nov“). The week's
// range takes the first stage of weekRangeForms that fits the cell: on one line, or – a stage that stacks – on two lines with
// each line a whole date („30. Nov –“ / „6. Dez“, „16.11.–“ / „22.11.“). So the wide column (88 px) keeps the names as before
// („5.–11. Okt“, „30. Nov –“ / „6. Dez“, at the turn of a year „28. Dez –“ / „3. Jän 2027“); the narrow one (56 px, where no
// stage of most weeks fits one line) shows every week alike as two whole dates – one shape for the column, even where a short
// week would fit one line („4.1.–“ / „10.1.“, G1). Two lines carry their break as a line feed after the dash, so web and iOS
// break at the same place whatever the font's last pixel does. The row is at least as tall as the cell needs (kwRowMinHeight →
// RowModel.minHeight, relayoutWorklet layoutRow), so the range never reaches over the row's joint – the same estimate decides on
// both platforms (Inter's advance table, core/layout/textWidth), not a measurement of one. Pure TypeScript, deterministic.
// r14-wt (E37): the KW number's size (kwLabelSize) – 16 px where „KW 53 •“ fits the column, else the size of before.

import { weekRangeForms } from '../domain/isoWeek';
import type { IsoWeek } from '../domain/types';
import { CELL_PADDING } from './cellColumns';
import { DENSITY, type Density } from './density';
import { textWidth } from './textWidth';

/** Text of the KW cell 16 px from its left edge – flush with the eyebrow „WOCHE“ of the head (narrow board: 8 px). */
export const KW_TEXT_LEFT = 16;
export const KW_TEXT_LEFT_NARROW = 8;
/** From this KW width on the text stands at 16 px, below it (the narrow board, Runde 11 D8) at 8 px. */
export const KW_NARROW_BELOW = 72;
/** Line of „KW 41“ (LINE.cardTitle: its baseline on the first card title's). */
export const KW_LABEL_LINE = 18;
/** Gap between the week label and its range. */
export const KW_RANGE_GAP = 2;
/** The range's type: TYPE.eyebrow on LINE.eyebrow (tests/unit/kwLabel.test.ts holds both equal to the tokens). */
export const KW_RANGE_SIZE = 12;
export const KW_RANGE_LINE = 16;
/** Air below the range down to the row's joint – the cell's own padding (CELL_PADDING). */
export const KW_FOOT = CELL_PADDING;
/**
 * Slack of the estimate: the table is Inter medium, the range is drawn in the regular face (a little narrower), kerning changes a
 * text by under 1 px – a form judged to fit does.
 */
const FIT_SLACK = 1;

/** The width the range has in a KW cell `kwWidth` wide (from its text's left edge to the cell's right edge). */
export function kwTextWidth(kwWidth: number): number {
  return kwWidth - (kwWidth < KW_NARROW_BELOW ? KW_TEXT_LEFT_NARROW : KW_TEXT_LEFT);
}

/** The range as the KW cell shows it (two lines with a line feed after the dash), and on how many lines. */
export interface KwRange {
  text: string;
  lines: 1 | 2;
}

/** A stacking stage on two lines: the line feed after its dash in place of the space after it (or of nothing). */
export function stackedText(stage: string): string {
  return stage.replace(/– ?/, '–\n');
}

const rangeWidth = (s: string): number => textWidth(s, 'medium', KW_RANGE_SIZE);
/** A stage that names its months („30. Nov – 6. Dez“) – the narrow column skips it (R14-GF15-B2). */
const NAMED = /\p{L}/u;
const cache = new Map<string, KwRange>();

/**
 * The range of `week` in a KW cell `kwWidth` wide: the first stage that fits – on one line (not in the narrow column), or, where
 * it stacks (WeekRangeForm.stacks), on two lines that each fit –, else the last stage on two lines (WeekRow keeps numberOfLines 2
 * as the net – reached by no week from 2020 to 2027 at 56 or 88 px, tests/unit/kwLabel.test.ts).
 */
export function kwRangeLabel(week: IsoWeek, kwWidth: number): KwRange {
  const key = `${kwWidth}|${week}`;
  const known = cache.get(key);
  if (known) return known;
  const room = kwTextWidth(kwWidth) - FIT_SLACK;
  const oneLine = kwWidth >= KW_NARROW_BELOW;
  const forms = weekRangeForms(week);
  let out: KwRange | undefined;
  for (const f of forms) {
    // R14-GF15-B2 (Sammelrunde Los 1.0.1): the narrow column writes numbers only – one shape for the column; a week starting on
    // Monday 31 July („31. Jul –“ / „6. Aug“, 2023-W31, 2028-W31) took the stage with names there and stood apart from its neighbours
    if (!oneLine && NAMED.test(f.text)) continue;
    if (oneLine && rangeWidth(f.text) <= room) {
      out = { text: f.text, lines: 1 };
      break;
    }
    if (!f.stacks) continue;
    // the one break of a stacking form: after its dash (a form with names: the space after it)
    const cut = f.text.indexOf('–') + 1;
    if (rangeWidth(f.text.slice(0, cut)) <= room && rangeWidth(f.text.slice(cut).trimStart()) <= room) {
      out = { text: stackedText(f.text), lines: 2 };
      break;
    }
  }
  const value = out ?? { text: stackedText(forms[forms.length - 1].text), lines: 2 };
  cache.set(key, value);
  if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
  return value;
}

/**
 * r14-wt (Auftrag runde14-1.0.2-teil-d Paket WT, E37; Robin N267 „Es muss ein bisschen entweder dicker, größer, dunkler,
 * whatever“, N271 „A mit großer KW-Nummer“): the KW number of every week in the mono semibold face, 16 px (TYPE.kwNumber) where the
 * column has room for the widest label with the today dot beside it, else at the size it had before – 13 px in the narrow column
 * (TYPE.chip, D8), 14 px in a wide one (TYPE.control) –, never cut. Its line stays KW_LABEL_LINE: no row changes its height.
 * tests/unit/kwLabel.test.ts holds the sizes equal to the tokens.
 */
export const KW_LABEL_SIZE = 16;
export const KW_LABEL_SIZE_NARROW = 13;
export const KW_LABEL_SIZE_BEFORE = 14;
/** JetBrains Mono, the label's face: every glyph advances 600 of 1000 units, in each weight. */
const MONO_ADVANCE = 0.6;
/** The widest label, „KW 53“: five glyphs. */
const LABEL_GLYPHS = 5;
/** The today dot beside the label and the gap before it (WeekRow kwLine; the narrow column closer, D8). */
export const KW_DOT = 6;
export const KW_DOT_GAP = 6;
export const KW_DOT_GAP_NARROW = 3;

/** Width of the widest label („KW 53“ and the today dot beside it) at `size` px in a KW column `kwWidth` wide. */
export function kwLabelWidth(size: number, kwWidth: number): number {
  return LABEL_GLYPHS * MONO_ADVANCE * size + (kwWidth < KW_NARROW_BELOW ? KW_DOT_GAP_NARROW : KW_DOT_GAP) + KW_DOT;
}

/** The KW number's size in a KW column `kwWidth` wide: 16 where „KW 53 •“ fits its room, else the size of before (13, 14). */
export function kwLabelSize(kwWidth: number): number {
  if (kwLabelWidth(KW_LABEL_SIZE, kwWidth) <= kwTextWidth(kwWidth)) return KW_LABEL_SIZE;
  return kwWidth < KW_NARROW_BELOW ? KW_LABEL_SIZE_NARROW : KW_LABEL_SIZE_BEFORE;
}

/** Height the KW cell takes with `lines` lines of range: its top padding (as the first card title's), label, gap, range, foot. */
export function kwCellHeight(lines: number, density: Density): number {
  return CELL_PADDING + DENSITY[density].cardPaddingVertical + KW_LABEL_LINE + KW_RANGE_GAP + lines * KW_RANGE_LINE + KW_FOOT;
}

/**
 * The least height of `week`'s row for its KW cell (requirement 2: „bei Bedarf beachtet die Zeilenhöhe die Beschriftung“); 0 where
 * the density's own least row height holds it already (every one-line range).
 */
export function kwRowMinHeight(week: IsoWeek, kwWidth: number, density: Density): number {
  const need = kwCellHeight(kwRangeLabel(week, kwWidth).lines, density);
  return need > DENSITY[density].rowMinHeight ? need : 0;
}
