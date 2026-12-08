// The data and the sign of „Kategorie“ in the details (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME13 form E; Robin N319 „das
// Farbige gefällt auf gar keinen Fall“, N314 „Da soll man es ja nur hinzufügen und auswählen können“). Taken from the mock-up branch
// varianten/n314 (218fa17a, CategoryVariants.tsx: useCategories, useCategoryField, menuRows, ToneTile) without its variants.
// - useCategories: the item's column's categories, the chosen one, the column's tone and the limit of 12 (the column's own).
// - useCategoryField: the field of a new category behind „+“ – LabelChips' rules (E32): it answers the menus' „Neue Kategorie …“
//   (useLabelFieldRequest) where `answer`; Enter, ✓ and Esc hand the focus back to „+“ (web). A press on „+“ while the field is open
//   closes it (requirement 4).
// - ToneTile: the one sign of a category – a small tile in the category's tone with its symbol (colours only from the theme), the chip
//   itself stays uncoloured; menuRows: every choice as a row of „n weitere“ with the same tile.

import { type RefObject, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { columnLabels, LABELS_PER_COLUMN_MAX, NO_SHADE, ownLabels, shownLabelOf } from '@/core/domain/labels';
import type { CategoryColorKey, Id, Item, Label, LabelIcon } from '@/core/domain/types';
import type { ContextMenuItem, MenuIcon } from '@/ui/common/ContextMenu';
import { LabelGlyph, shadesOfLabels } from '@/ui/common/LabelTag';
import { useAppStore } from '@/ui/state/appStore';
import { useLabelFieldRequest } from '@/ui/state/itemUi';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export type CategoryItem = Pick<Item, 'id' | 'labelId' | 'columnId'>;

/** The tile's size beside a chip's label, px. */
export const TILE = 18;

export interface Categories {
  labels: Label[];
  current: Label | undefined;
  colorKey: CategoryColorKey | undefined;
  /** The column has 12 of its own: „+“ is shut. */
  full: boolean;
  shadeOf: (id: Id) => number;
  put: (id: Id | null) => void;
}

export function useCategories(item: CategoryItem): Categories {
  const all = useAppStore((s) => s.labels);
  const colorKey = useAppStore((s) => s.columns.find((c) => c.id === item.columnId)?.colorKey);
  const shades = shadesOfLabels(all);
  const current = shownLabelOf(all, item);
  return {
    labels: columnLabels(all.values(), item.columnId),
    current,
    colorKey,
    full: ownLabels(all.values(), item.columnId).length >= LABELS_PER_COLUMN_MAX,
    shadeOf: (id) => shades.get(id) ?? NO_SHADE,
    put: (id) => {
      if (id !== (current?.id ?? null)) void useAppStore.getState().setItemLabel(item.id, id, false);
    },
  };
}

export interface CategoryField {
  open: boolean;
  /** A press on „+“: opens the field, or closes it where it is open. */
  start: () => void;
  close: (refocus: boolean) => void;
  addRef: RefObject<View | null>;
}

/**
 * The field of a new category (LabelChips' rules: E32; the menus' „Neue Kategorie …“ opens it where `answer`). A press on „+“ while
 * it is open closes it: the press keeps the field's focus until then (web: ChoiceChips stops the blur at „+“; natively the details'
 * scroll keeps the taps, keyboardShouldPersistTaps „handled“), so what was typed counts as left with a name (the field's unmount).
 */
export function useCategoryField(itemId: Id, full: boolean, answer?: boolean): CategoryField {
  const [writing, setWriting] = useState<Id | null>(null);
  const addRef = useRef<View>(null);
  const asked = useLabelFieldRequest((s) => s.itemId === itemId) && !!answer;
  useEffect(() => {
    if (!asked) return;
    const raf = requestAnimationFrame(() => {
      // at 12 the shut „+“ says why (its name) – the request ends either way
      if (!full) setWriting(itemId);
      useLabelFieldRequest.getState().clear(itemId);
    });
    return () => cancelAnimationFrame(raf);
  }, [asked, full, itemId]);
  const open = writing === itemId && !full;
  return {
    open,
    start: () => setWriting(open ? null : itemId),
    close: (refocus) => {
      setWriting(null);
      if (refocus && Platform.OS === 'web') requestAnimationFrame(() => (addRef.current as unknown as HTMLElement | null)?.focus?.());
    },
    addRef,
  };
}

/** The tile: the category's tone with its symbol – one sign everywhere (chip, menu row). Decorative: the chip's name says it. */
export function ToneTile({ theme, colorKey, shade, icon, size = TILE }: { theme: Theme; colorKey?: CategoryColorKey; shade: number; icon?: LabelIcon; size?: number }) {
  return (
    <View
      aria-hidden
      // web: the shade it shows (tests; before r14-kg1 the dot's data-shadedot, G19-E4)
      {...(Platform.OS === 'web' ? { dataSet: { shadetile: String(shade) } } : null)}
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          backgroundColor: colorKey && icon ? theme.catShade(colorKey, shade) : 'transparent',
          borderColor: icon ? theme.c.borderStrong : theme.c.controlEdge,
          borderStyle: icon ? 'solid' : 'dashed',
        },
      ]}
    >
      {icon ? <LabelGlyph icon={icon} size={12} color={theme.c.ink} /> : null}
    </View>
  );
}

// one component per tile look (a menu row takes a component as its symbol)
const tileIcons = new Map<string, MenuIcon>();
function tileIcon(theme: Theme, colorKey: CategoryColorKey | undefined, shade: number, icon?: LabelIcon): MenuIcon {
  const key = `${theme.name}|${colorKey ?? ''}|${shade}|${icon ?? ''}`;
  let Icon = tileIcons.get(key);
  if (!Icon) {
    const Tile: MenuIcon = () => <ToneTile theme={theme} colorKey={colorKey} shade={shade} icon={icon} />;
    tileIcons.set(key, Tile);
    Icon = Tile;
  }
  return Icon;
}

/** Every choice as a menu row: „Ohne“ and the categories („+“ stays its own chip). */
export function menuRows(c: Categories, theme: Theme): ContextMenuItem[] {
  return [
    { key: 'none', Icon: tileIcon(theme, c.colorKey, NO_SHADE), label: 'Ohne', accessibilityLabel: 'Kategorie: Ohne', checked: !c.current, onPress: () => c.put(null) },
    ...c.labels.map((l) => ({ key: l.id, Icon: tileIcon(theme, c.colorKey, c.shadeOf(l.id), l.icon), label: l.name, accessibilityLabel: `Kategorie: ${l.name}`, checked: c.current?.id === l.id, onPress: () => c.put(l.id) })),
  ];
}

const styles = StyleSheet.create({
  // r14-fm1: the category's sign sits inside a chip or a menu row – an inner part (2), as the colour squares
  tile: { borderRadius: RADIUS.part, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
