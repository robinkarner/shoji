// Rows of a wrapping row of equal chips (r13-s6, R13-S6-B1): when they do not fit one row, the rows share them evenly – seven
// chips in a 320-px panel by touch become 4 + 3 (writing, then inserting) instead of six and a lone seventh. Pure TypeScript.
// R13-G16-B2: a unit may hold several chips that never wrap apart („Einrücken“ and „Ausrücken“) – nine chips with that pair in
// the 320-px panel become 4 + 5 (the pair at the start of the second row) instead of 5 + 4 with the pair split.

/** Rows a greedy wrap (flex-wrap) gives `spans` (chips per unit) with at most `perRow` chips in a row. */
function rowsAt(spans: readonly number[], perRow: number): number {
  let rows = 0;
  let used = perRow;
  for (const span of spans) {
    if (used + span > perRow) {
      rows += 1;
      used = span;
    } else used += span;
  }
  return rows;
}

/**
 * The width to give a wrapping row of chips of `size` with `gap` between them in `available` px so that its rows are balanced;
 * undefined when they fit one row (no limit needed) or the width is not known yet. `units`: the number of single chips, or the
 * chips per unit in their order (a unit of 2 is a pair drawn as one non-wrapping group with the same gap inside).
 */
export function balancedRowWidth(available: number, units: number | readonly number[], size: number, gap: number): number | undefined {
  const spans = typeof units === 'number' ? Array.from({ length: Math.max(0, Math.floor(units)) }, () => 1) : units;
  const total = spans.reduce((sum, span) => sum + span, 0);
  if (!(available > 0) || total <= 1 || !(size > 0)) return undefined;
  const fit = Math.max(1, Math.floor((available + gap) / (size + gap)));
  if (total <= fit) return undefined;
  // a unit wider than the panel overflows whatever the width: it then sets the row's width
  const widest = Math.max(...spans);
  const most = Math.max(fit, widest);
  const rows = rowsAt(spans, most);
  let perRow = Math.max(widest, Math.ceil(total / rows));
  while (perRow < most && rowsAt(spans, perRow) > rows) perRow += 1;
  return perRow * size + (perRow - 1) * gap;
}
