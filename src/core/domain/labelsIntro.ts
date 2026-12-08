// „Wie funktionieren Kategorien?“ (r13-g20, Auftrag runde13-los-m Paket G20, G20-E4; Robin N091 V401: „außerdem für neben fächerarten
// das fächer arten ansehen zu "Wie funktionieren Fächer?". und genaus für Etiketten jetzt Kategorien.“): beside the heading
// „Kategorien“ a link shows a still picture – three cards of the column (one without a category and the column's first two
// categories, else „Prüfung“ at shade 5 and „Abgabe“ at shade 9) – with one sentence on what a category does. Pure TypeScript.

import type { Id, Label, LabelIcon } from './types';

/** The link and its way back (G20-E4; as the compartments' „Wie funktionieren Fächer?“ / „Bilder ausblenden“, one picture here). */
export const LABELS_INTRO_SHOW = 'Wie funktionieren Kategorien?';
export const LABELS_INTRO_HIDE = 'Bild ausblenden';

/** One card of the picture: without a category (`label` undefined), or with a category's symbol, name and shade. */
export interface LabelsIntroCard {
  key: string;
  label?: { name: string; icon: LabelIcon };
  shade: number;
}

/** The categories of the picture when the column has fewer than two (G20-E4: „sonst „Prüfung“ Stufe 5 und „Abgabe“ Stufe 9“). */
const FALLBACK: readonly { name: string; icon: LabelIcon; shade: number }[] = [
  { name: 'Prüfung', icon: 'graduation-cap', shade: 5 },
  { name: 'Abgabe', icon: 'flag', shade: 9 },
];

/**
 * The picture's three cards: first one without a category (shade 0), then the first two of `own` (the column's labels in their
 * order) with their shades from `shades` (labelShades); missing ones filled from the fallback, skipping a fallback whose name the
 * column already shows.
 */
export function labelsIntroCards(own: readonly Label[], shades: ReadonlyMap<Id, number>): LabelsIntroCard[] {
  const cards: LabelsIntroCard[] = [{ key: 'none', shade: 0 }];
  for (const l of own.slice(0, 2)) cards.push({ key: l.id, label: { name: l.name, icon: l.icon }, shade: shades.get(l.id) ?? FALLBACK[0].shade });
  for (const f of FALLBACK) {
    if (cards.length >= 3) break;
    if (cards.some((c) => c.label?.name === f.name)) continue;
    cards.push({ key: `fallback-${f.icon}`, label: { name: f.name, icon: f.icon }, shade: f.shade });
  }
  return cards;
}

/**
 * The picture's sentence (G20-E4); at the touch without „oder per Rechtsklick“ (the phone and the iPad have no right click, as the
 * hint of an empty list since r13-g10).
 */
export function labelsIntroText(touch: boolean): string {
  return `Eine Kategorie gibt Elementen dieser Spalte ein Zeichen, einen Namen und einen eigenen Ton der Spaltenfarbe. Wählen kannst du sie in den Details${touch ? '' : ' oder per Rechtsklick'}; den Ton stellst du hier mit dem Regler ein.`;
}
