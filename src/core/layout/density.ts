// Dichte als eigene Achse (Plan §7.2): kompakt am großen Schirm mit feinem Zeiger, sonst komfortabel.
// Die Zahlen hier sind die Quelle für Layout-Engine UND Kasterl-Style (§7.4), damit Slots und Pixel übereinstimmen.

export type Density = 'compact' | 'comfortable';

interface DensityMetrics {
  cardMinHeight: number;
  cardPaddingVertical: number;
  titleLineHeight: number;
  metaLineHeight: number;
  metaMarginTop: number;
  rowMinHeight: number;
  cardGap: number; // vertikal zwischen Kasterln in einer Unterspalte
}

export const DENSITY: Record<Density, DensityMetrics> = {
  compact: {
    cardMinHeight: 32,
    cardPaddingVertical: 6,
    titleLineHeight: 18,
    metaLineHeight: 16,
    metaMarginTop: 2,
    rowMinHeight: 64,
    cardGap: 8,
  },
  comfortable: {
    cardMinHeight: 44,
    cardPaddingVertical: 12,
    titleLineHeight: 18,
    metaLineHeight: 16,
    metaMarginTop: 4,
    rowMinHeight: 72,
    cardGap: 8,
  },
};

/**
 * Kasterl-Höhe aus Titelzeilen und Meta-Zeile: komfortabel 44/60/78 … (+18 je weitere Zeile, Meta +20), kompakt 32/48/66 … (Meta +18).
 * Der Titel wird im Board nie gekürzt (Eigentümer 2026-10-09): die Höhe wächst mit jeder Zeile.
 * `extra` (r13-w2): the rows of a routine card below the title (points, today row – core/layout/routineCard.ts
 * routineExtraHeight), inside the same least height.
 */
export function cardHeight(titleLines: number, hasMeta: boolean, density: Density, extra = 0): number {
  'worklet';
  const m = DENSITY[density];
  let h = Math.max(1, titleLines) * m.titleLineHeight + 2 * m.cardPaddingVertical + extra;
  if (hasMeta) h += m.metaMarginTop + m.metaLineHeight;
  return Math.max(m.cardMinHeight, h);
}

/**
 * A card's height with its meta line toggled (R13-U11-B1: a label that shows in one column and not in another): from its height
 * `height` with (`hasMeta`) or without the line and the same `extra` – the title's lines read back from the height (one line at
 * the least height), so the result is cardHeight of those lines with the other meta state.
 */
export function cardHeightOtherMeta(height: number, hasMeta: boolean, density: Density, extra = 0): number {
  'worklet';
  const m = DENSITY[density];
  const title = height - 2 * m.cardPaddingVertical - extra - (hasMeta ? m.metaMarginTop + m.metaLineHeight : 0);
  return cardHeight(Math.max(1, Math.round(title / m.titleLineHeight)), !hasMeta, density, extra);
}
