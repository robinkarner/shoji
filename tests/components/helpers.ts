// Testhelfer der Komponententests: Theme und Element ohne Store bauen.
// Das Theme entsteht wie in useTheme (src/ui/theme/useTheme.ts) direkt aus den Tokens – useTheme selbst liest den Store.

import { StyleSheet } from 'react-native';

import type { CategoryColorKey, Item } from '@/core/domain/types';
import { markSlashes } from '@/core/layout/hyphenation';
import { categoryColor, categoryShade, categorySoft, PALETTES, type ThemeName } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export function makeTheme(name: ThemeName = 'lite'): Theme {
  return {
    name,
    c: PALETTES[name],
    cat: (key: CategoryColorKey) => categoryColor(key, name),
    catSoft: (key: CategoryColorKey) => categorySoft(key, name),
    catShade: (key: CategoryColorKey, shade: number) => categoryShade(key, name, shade),
  };
}

/** A text as the app draws it natively (r14-kt, KE11): with the break mark after „/“ before a letter, which the text shell sets. */
export const drawn = (text: string): string => markSlashes(text);

/** Element der Seed-Form mit festen Zeitstempeln (keine Date-Objekte in Daten, Plan §4.3 Regel 5). */
export function makeItem(patch: Partial<Item> = {}): Item {
  return {
    id: 'it-test-1',
    title: 'Steuererklärung abgeben',
    columnId: 'col-test',
    week: '2026-W41',
    sortKey: 'a0',
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    ...patch,
  };
}

/**
 * Lucide-Icons sind dekorativ (aria-hidden); RNTL-Abfragen übergehen verborgene Elemente standardmäßig.
 * Icon-Abfragen brauchen deshalb diese Option – sonst bestünden auch die „nicht vorhanden“-Prüfungen immer.
 */
export const HIDDEN = { includeHiddenElements: true } as const;

type JsonNode = { type: string; props: Record<string, unknown>; children: (JsonNode | string)[] | null };

/**
 * r14-ks (E22, Robin N236): views of 2 × 2 px in a rendered tree (`screen.toJSON()`) – the grip's dots were such views (two rows of
 * two); without the grip there are none. A label „Griff zum Verschieben“ is gone with them (queried apart).
 */
export function dotViews(node: unknown): number {
  if (!node || typeof node === 'string') return 0;
  if (Array.isArray(node)) return node.reduce((n: number, c) => n + dotViews(c), 0);
  const n = node as JsonNode;
  const s = (StyleSheet.flatten(n.props.style as never) ?? {}) as { width?: unknown; height?: unknown };
  return (n.type === 'View' && s.width === 2 && s.height === 2 ? 1 : 0) + (n.children ?? []).reduce((k: number, c) => k + dotViews(c), 0);
}
