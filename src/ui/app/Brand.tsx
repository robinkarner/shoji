// Marke (Design-Runde 7; r13-sn1): ganz links in der Kopfzeile, daneben der Schriftzug „Shoji“ (APP_NAME). Nicht bedienbar.
// r14-ze (ME8; Robin N291 „natürlich auch das Logo ist noch alt“): the mark is the icon's folded sheet, flat, in its own tones
// (tokens BRAND_MARK, not the accent: a mark, not a state); geometry in src/core/layout/brandMark.ts. Überholt durch N291: das
// Shoji-Gitter „Lichtband“ auf dem Akzent-Quadrat (r13-sn1).
// r13-gk3 (Robin N193 „das logo auf jedne fall von heute“, „der schriftzug von a1 auch was einzigartigeres hat … entscheide du“;
// N199; Nachtrag GK3 Anf. 11): the wordmark is a drawing – „A1 v2 kräftig“ (core/layout/wordmark), 47 × 22 in `ink`, the
// symbol stays; the brand is 22 + 9 + 47 = 78 px wide and its accessible name stays „Shoji“. Fallback: BRAND_WORDMARK false
// (or another title) sets today's text in Space Grotesk again. Überholt durch N193: der Schriftzug als Text in Space Grotesk 700.
// r14-kr1 (V591): for screen readers the brand is one heading with that name, once – symbol and wordmark are hidden from them. The
// wordmark as a file: assets/images/wortmarke.svg, written from core/layout/wordmark by scripts/wortmarke.mjs.

import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { APP_NAME } from '@/core/domain/appName';
import { MARK_BOX, MARK_SHAPES } from '@/core/layout/brandMark';
import { WORDMARK_H, WORDMARK_PATHS, WORDMARK_VIEWBOX, WORDMARK_W } from '@/core/layout/wordmark';
import { Text } from '@/ui/common/AppText';
import { BRAND_MARK, type BrandMarkTones, FONT, LINE, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/**
 * The wordmark as a drawing (N193, d). The fallback of requirement 11 is this switch: should the drawing look blurrier than the
 * menu items beside it at a screen factor of 1 or 1.25 (measured in the Nachweis r13-gk3), it turns false and the text comes back.
 */
export const BRAND_WORDMARK = true;

export interface BrandMarkProps {
  size?: number;
  tones: BrandMarkTones;
}

/**
 * The mark alone: the folded sheet with the bright band of the current week (22 box). Bottom to top: the whole sheet in the tone
 * turned away, the lit pages, the band, in the dark the cut edge (core/layout/brandMark MARK_SHAPES).
 */
export function BrandMark({ size = MARK_BOX, tones }: BrandMarkProps) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${MARK_BOX} ${MARK_BOX}`}>
      <Path d={MARK_SHAPES.sheet} fill={tones.shade} />
      {MARK_SHAPES.lit.map((d) => (
        <Path key={d} d={d} fill={tones.lit} />
      ))}
      <Path d={MARK_SHAPES.band} fill={tones.band} fillOpacity={tones.bandOpacity} />
      {tones.edge ? <Path d={MARK_SHAPES.edge} fill={tones.edge} /> : null}
    </Svg>
  );
}

/** The wordmark „Shoji“ drawn (47 × 22, on whole pixels; the colour from the tokens). */
export function BrandWordmark({ color }: { color: string }) {
  return (
    <Svg width={WORDMARK_W} height={WORDMARK_H} viewBox={WORDMARK_VIEWBOX}>
      {WORDMARK_PATHS.map((d) => (
        <Path key={d.slice(0, 12)} d={d} fill={color} />
      ))}
    </Svg>
  );
}

export interface BrandProps {
  theme: Theme;
  /** Schriftzug neben dem Zeichen (bei wenig Breite nur das Zeichen). */
  showText: boolean;
  title?: string;
}

/** Picture and wordmark (also as the fallback's text): the heading around them says the name. */
const DRAWN_ONLY = (Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }) as object;

export function Brand({ theme, showText, title = APP_NAME }: BrandProps) {
  const drawn = BRAND_WORDMARK && title === APP_NAME;
  return (
    // `accessible`: natively a view with a name is read only as an element of its own (the web ignores it)
    <View accessible accessibilityRole="header" accessibilityLabel={title}>
      <View style={styles.wrap} {...DRAWN_ONLY}>
        <BrandMark tones={BRAND_MARK[theme.name]} />
        {showText ? drawn ? <BrandWordmark color={theme.c.ink} /> : <Text style={[styles.text, { fontFamily: FONT.display, color: theme.c.ink }]}>{title}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  text: { fontSize: TYPE.brand, lineHeight: LINE.brand, letterSpacing: TRACKING.display },
});
