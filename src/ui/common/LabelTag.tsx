// A label on an item (r13-u11, Auftrag runde13-oberflaeche Paket U11 requirement 3; Robin N072 question 12 „Zeichen und Name“): a
// small Lucide symbol in ink2 with the name – in the meta line of the board card, the phone card and the pinboard's item card,
// in the detail card; the calendar block and the tray chip show the symbol alone. No colour of its own, nothing highlighted, the
// card's stripe and style unchanged (N025). Which label an item shows says the core alone (shownLabelOf): `useShownLabel`
// selects it – the label object stays the same while it is unchanged, so a card renders only when its own label changes.
// r13-g19 (G19-E1, requirement 4; Robin N091 V399, N096 V413): the fill of an item – board and phone card (also the drag ghost),
// calendar block, tray chip, the calendar's drag chip – is its column colour in the shade of the category it shows (`useShownShade`,
// a number per element; 0 = the tone without a category, unchanged); the symbol and name stay as they are.

import {
  BookOpen,
  Bookmark,
  Briefcase,
  Dumbbell,
  Flag,
  GraduationCap,
  Heart,
  House,
  Lightbulb,
  type LucideIcon,
  Mail,
  Phone,
  ShoppingCart,
  Star,
  User,
  Users,
  Zap,
} from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { labelPlacesKey, labelShades, NO_SHADE, shownLabelOf, shownShadeOf } from '@/core/domain/labels';
import type { Id, Item, Label, LabelIcon } from '@/core/domain/types';
import { registerProbeExtension } from '@/dev/perfProbe';
import { Text } from '@/ui/common/AppText';
import { uiTextWidth } from '@/ui/common/measureText';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The component of each stored symbol (LABEL_ICONS: stored values, never renamed – this map follows them). */
export const LABEL_ICON_COMPONENTS: Readonly<Record<LabelIcon, LucideIcon>> = {
  star: Star,
  flag: Flag,
  heart: Heart,
  bookmark: Bookmark,
  zap: Zap,
  briefcase: Briefcase,
  house: House,
  user: User,
  users: Users,
  phone: Phone,
  mail: Mail,
  'shopping-cart': ShoppingCart,
  'book-open': BookOpen,
  dumbbell: Dumbbell,
  'graduation-cap': GraduationCap,
  lightbulb: Lightbulb,
};

/** German names of the symbols (the picker's buttons, assistive tech). */
export const LABEL_ICON_NAMES: Readonly<Record<LabelIcon, string>> = {
  star: 'Stern',
  flag: 'Fahne',
  heart: 'Herz',
  bookmark: 'Lesezeichen',
  zap: 'Blitz',
  briefcase: 'Aktentasche',
  house: 'Haus',
  user: 'Person',
  users: 'Personen',
  phone: 'Telefon',
  mail: 'Brief',
  'shopping-cart': 'Einkaufswagen',
  'book-open': 'Buch',
  dumbbell: 'Hantel',
  'graduation-cap': 'Doktorhut',
  lightbulb: 'Glühbirne',
};

/** Size of the symbol in a meta line, a block and a chip (as the paperclip: 12 px). */
export const LABEL_GLYPH_SIZE = 12;
/** Gap between symbol and name. */
export const LABEL_GLYPH_GAP = 3;
/** r14-bf (KE17): fewer letters of the name than this never stand („F…“) – the symbol stands alone then. */
const NAME_LEAST_LETTERS = 4;

/**
 * r14-bf (KE17): the least width of a tag with its name: the symbol, the gap and the first four letters with „…“ – or the whole name,
 * where that is narrower („Kunde“).
 */
export function labelNameLeast(name: string, fontSize: number): number {
  const four = `${[...name].slice(0, NAME_LEAST_LETTERS).join('')}…`;
  return LABEL_GLYPH_SIZE + LABEL_GLYPH_GAP + Math.min(uiTextWidth(name, fontSize), uiTextWidth(four, fontSize));
}

/** The label an item shows in its column (core shownLabelOf), selected from the store – undefined: none. */
export function useShownLabel(item: Pick<Item, 'labelId' | 'columnId'> | undefined): Label | undefined {
  return useAppStore((s) => (item ? shownLabelOf(s.labels, item) : undefined));
}

const shadeMaps = new WeakMap<ReadonlyMap<Id, Label>, ReadonlyMap<Id, number>>();

/** r13-g19: the shade of every label, once per labels map (the store replaces the map on every change of a label). */
export function shadesOfLabels(labels: ReadonlyMap<Id, Label>): ReadonlyMap<Id, number> {
  let shades = shadeMaps.get(labels);
  if (!shades) {
    shades = labelShades(labels.values());
    shadeMaps.set(labels, shades);
  }
  return shades;
}

/** r13-g20: the labels map the last places key was seen with (placesOfLabels). */
let placesSeen: { key: string; labels: ReadonlyMap<Id, Label> } | null = null;
const placesKeys = new WeakMap<ReadonlyMap<Id, Label>, string>();

/**
 * r13-g20: the labels for a layout that only asks whether an item shows a label (the board's meta line): the same map as long as
 * every label keeps its id and column (labelPlacesKey) – a new shade, name or symbol renders the cards that show it, not the board.
 * The map it returns may hold an older version of a label: read only what shownLabelOf decides from it, never shade or name.
 */
export function placesOfLabels(labels: ReadonlyMap<Id, Label>): ReadonlyMap<Id, Label> {
  let key = placesKeys.get(labels);
  if (key === undefined) {
    key = labelPlacesKey(labels.values());
    placesKeys.set(labels, key);
  }
  if (placesSeen?.key !== key) placesSeen = { key, labels };
  return placesSeen.labels;
}

/**
 * r13-g19 (G19-E1, requirement 4): the shade of the item's tone – of the category it shows in its column, 0 without one (also for one
 * of another column) – selected as a number: an element renders only when its own tone changes. The fill is
 * `theme.catShade(colorKey, shade)`.
 */
export function useShownShade(item: Pick<Item, 'labelId' | 'columnId'> | undefined): number {
  return useAppStore((s) => (item ? shownShadeOf(s.labels, item, shadesOfLabels(s.labels)) : NO_SHADE));
}

/** Web: `data-shade` of an element with a fill in a category's shade (0 = without; tests); natively nothing. */
export function shadeDataSet(shade: number): object {
  return Platform.OS === 'web' ? { dataSet: { shade: String(shade) } } : {};
}

/**
 * Web: `window.__appLabelShade.set(labelId, shade)` runs the store action updateLabel(id, { shade }) – one undo entry with its
 * toast – for the specs and measuring scripts (spec kategorie-abstufung). r13-g20 (R13-G19-B2): since the shade has its slider, the
 * global exists only while the measurement is on (Perf-HUD, `?hud=1`), as `__appRenderWindow`; switched off it is removed.
 */
registerProbeExtension({
  onEnabledChange(on) {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const g = window as unknown as { __appLabelShade?: unknown };
    if (on) g.__appLabelShade = { set: (labelId: Id, shade: number) => useAppStore.getState().updateLabel(labelId, { shade }) };
    else delete g.__appLabelShade;
  },
});

/** The symbol of a label. */
export function LabelGlyph({ icon, size = LABEL_GLYPH_SIZE, color }: { icon: LabelIcon; size?: number; color: string }) {
  const Icon = LABEL_ICON_COMPONENTS[icon] ?? Star;
  return <Icon size={size} color={color} strokeWidth={2} />;
}

export interface LabelTagProps {
  label: Label;
  theme: Theme;
  /** Line height of the host's line (the meta line, the chip's text). */
  lineHeight: number;
  /** false: the symbol alone (calendar block, tray chip). Default true. */
  named?: boolean;
  /** Font size of the name (the meta line's TYPE.chip by default). */
  fontSize?: number;
}

/**
 * Symbol and name in ink2 (the meta line's colour); the name gives way first where the line is short (an ellipsis down to the
 * symbol). Web: `data-label` carries the label's id (tests, the tooltip shows the name of a bare symbol).
 */
export function LabelTag({ label, theme, lineHeight, named = true, fontSize = TYPE.chip }: LabelTagProps) {
  const web = Platform.OS === 'web' ? ({ dataSet: { label: label.id } } as object) : {};
  // web: a bare symbol names its label as the tooltip
  const ref = useWebTitleRef<View>(undefined, named ? undefined : label.name);
  return (
    <View ref={ref} style={[styles.tag, named ? styles.named : styles.bare, { height: lineHeight }]} {...web}>
      <View aria-hidden style={styles.glyph}>
        <LabelGlyph icon={label.icon} color={theme.c.ink2} />
      </View>
      {named ? (
        <Text numberOfLines={1} style={[styles.name, { fontFamily: FONT.ui, fontSize, lineHeight, color: theme.c.ink2 }]}>
          {label.name}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The label of the board's landing place (R13-U11-B1): dragged into another column the card lands without its bound label (or,
 * back in the label's column, with it) – the place shows it only while it stands in `column`. `at` is written by the drag on each
 * target change; the one mapper here runs then, no React render. Gives way in the meta line like the tag itself.
 */
export function LandLabel({ column, at, children }: { column: string; at: SharedValue<string>; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ display: at.value === column ? 'flex' : 'none' }));
  return <Animated.View style={[styles.land, style]}>{children}</Animated.View>;
}

/**
 * The shrink weight of a named tag in a meta line: it gives way first, down to its symbol (r14-gf9, Auftrag GF9 requirement 5). r14-zz:
 * the line's text keeps its width (what fits beside the symbol is reckoned before, core/layout/secondLine); the weight is for the
 * other rows that hold a tag – the tray chip's title and a routine's flame and goal.
 */
const NAME_GIVES_FIRST = 1_000_000;

const styles = StyleSheet.create({
  land: { flexDirection: 'row', flexShrink: NAME_GIVES_FIRST, minWidth: LABEL_GLYPH_SIZE },
  tag: { flexDirection: 'row', alignItems: 'center', gap: LABEL_GLYPH_GAP, minWidth: 0 },
  // in a meta line the name gives way first (before the date), down to the symbol
  named: { flexShrink: NAME_GIVES_FIRST, minWidth: LABEL_GLYPH_SIZE },
  bare: { flexShrink: 0 },
  glyph: { flexShrink: 0 },
  name: { flexShrink: 1, minWidth: 0 },
});
