// Pictures of cards for the categories' editor (r13-g20, Auftrag runde13-los-m Paket G20): `SampleCard` draws a card of the column as
// the board does (CardView's frame, stripe, paddings and tone `theme.catShade(colorKey, shade)` – the same tone as the board's card;
// title, meta line with the category's symbol and name, the circle) without an item behind it: the field „Abstufung“ shows it in the
// shade being chosen (G20-E1), `LabelsPicture` three of them still for „Wie funktionieren Kategorien?“ (G20-E4). Decorative: hidden
// from assistive technology (the slider says the shade, the picture's sentence what a category does), never a target.

import { Platform, StyleSheet, View } from 'react-native';

import { type LabelsIntroCard, labelsIntroText } from '@/core/domain/labelsIntro';
import type { CategoryColorKey, Label, LabelIcon } from '@/core/domain/types';
import { CARD_BORDER, CARD_CHECKBOX_RIGHT, CARD_CHECKBOX_SIZE, CARD_PAD_LEFT, CARD_PAD_RIGHT, cardBodyReserve } from '@/core/layout/cardCheckbox';
import { DENSITY, type Density } from '@/core/layout/density';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { LabelTag } from '@/ui/common/LabelTag';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The title of the field's preview (G20-E1: „ein Kasterl dieser Spalte mit Titel „Beispiel““). */
export const SAMPLE_TITLE = 'Beispiel';
/** Ring of the card's circle (as Checkbox's). */
const RING = 1.5;
const BODY_RESERVE = cardBodyReserve();

const HIDDEN = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants' as const,
  ...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as object) : {}),
};

/** A label object for LabelTag (it draws symbol and name of a stored label; here none is stored). */
function sampleLabel(key: string, name: string, icon: LabelIcon): Label {
  return { id: `sample-${key}`, name, icon, order: 0, createdAt: 0, updatedAt: 0 };
}

export interface SampleCardProps {
  colorKey: CategoryColorKey;
  /** 0 = without a category (categorySoft), 1–10 a category's shade. */
  shade: number;
  label?: { name: string; icon: LabelIcon };
  /** Quiet text after the category in the meta line („Stufe 7“), or the whole line without one („ohne Kategorie“). */
  note?: string;
  theme: Theme;
  density: Density;
  /** Web: data attributes (tests: the shade it shows). */
  webData?: Record<string, string>;
  title?: string;
}

export function SampleCard({ colorKey, shade, label, note, theme, density, webData, title = SAMPLE_TITLE }: SampleCardProps) {
  const m = DENSITY[density];
  return (
    <View
      {...(webData && Platform.OS === 'web' ? { dataSet: webData } : null)}
      style={[
        styles.card,
        {
          minHeight: m.cardMinHeight,
          paddingVertical: m.cardPaddingVertical - CARD_BORDER,
          backgroundColor: theme.catShade(colorKey, shade),
          borderColor: theme.c.border,
          boxShadow: theme.c.shadow1,
        },
      ]}
    >
      <View style={[styles.stripe, { backgroundColor: theme.cat(colorKey) }]} />
      <View style={styles.body}>
        <Text numberOfLines={1} style={[styles.title, { fontFamily: FONT.uiMedium, lineHeight: m.titleLineHeight, color: theme.c.ink }]}>
          {title}
        </Text>
        {label || note ? (
          <View style={[styles.meta, { marginTop: m.metaMarginTop, height: m.metaLineHeight }]}>
            {label ? <LabelTag label={sampleLabel(String(shade), label.name, label.icon)} theme={theme} lineHeight={m.metaLineHeight} /> : null}
            {note ? (
              <Text numberOfLines={1} style={[styles.note, { fontFamily: FONT.ui, lineHeight: m.metaLineHeight, color: theme.c.ink2 }]}>
                {label ? `· ${note}` : note}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={[styles.markColumn, { right: CARD_CHECKBOX_RIGHT - CARD_BORDER }]}>
        <View style={[styles.ring, { borderColor: theme.c.muted }]} />
      </View>
    </View>
  );
}

/**
 * The still picture of „Wie funktionieren Kategorien?“ (G20-E4): a cell of the column (lane) with three cards – without a category,
 * then two categories with symbol, name and their shade – and the sentence below it (`touch`: without the right click).
 */
export function LabelsPicture({ cards, colorKey, theme, density, touch }: { cards: readonly LabelsIntroCard[]; colorKey: CategoryColorKey; theme: Theme; density: Density; touch: boolean }) {
  useRenderProbe('LabelsPicture');
  return (
    <View {...(Platform.OS === 'web' ? { dataSet: { labelsintro: '1' } } : null)} style={styles.picture}>
      <View {...HIDDEN} style={[styles.lane, { backgroundColor: theme.c.lane, borderColor: theme.c.border }]}>
        {cards.map((c) => (
          <SampleCard
            key={c.key}
            colorKey={colorKey}
            shade={c.shade}
            label={c.label}
            note={c.label ? `Stufe ${c.shade}` : 'ohne Kategorie'}
            theme={theme}
            density={density}
            webData={{ labelsintrocard: String(c.shade) }}
          />
        ))}
      </View>
      <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{labelsIntroText(touch)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingLeft: CARD_PAD_LEFT, paddingRight: CARD_PAD_RIGHT, borderWidth: CARD_BORDER, borderRadius: RADIUS.card, overflow: 'hidden', pointerEvents: 'none' },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, borderTopLeftRadius: RADIUS.card, borderBottomLeftRadius: RADIUS.card },
  body: { paddingRight: BODY_RESERVE },
  title: { fontSize: TYPE.cardTitle },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  note: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip },
  markColumn: { position: 'absolute', top: 0, bottom: 0, width: CARD_CHECKBOX_SIZE, alignItems: 'center', justifyContent: 'center' },
  ring: { width: CARD_CHECKBOX_SIZE, height: CARD_CHECKBOX_SIZE, borderRadius: CARD_CHECKBOX_SIZE / 2, borderWidth: RING },
  picture: { gap: 8 },
  // r14-fm1 (DURCHSICHT §3 Widerspruch 10): the box round the sample cards is a surface (6, as ShadeField in the same place);
  // the cards in it stay cards
  lane: { gap: 8, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.surface },
  text: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
