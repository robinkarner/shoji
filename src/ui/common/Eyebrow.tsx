// Eyebrow (Plan §7.1/§7.2): Space Grotesk 12 px, gesperrt, versal, muted – die eine Quelle für Abschnitts- und Spaltenbeschriftungen.

import { StyleSheet, type TextProps } from 'react-native';

import { Text } from '@/ui/common/AppText';
import { FONT, LINE, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface EyebrowProps extends Omit<TextProps, 'style'> {
  theme: Theme;
  color?: string;
  align?: 'left' | 'right' | 'center';
  style?: TextProps['style'];
  children: string;
}

export function Eyebrow({ theme, color, align = 'left', style, children, ...rest }: EyebrowProps) {
  return (
    <Text {...rest} numberOfLines={rest.numberOfLines ?? 1} style={[styles.text, { fontFamily: FONT.display, color: color ?? theme.c.muted, textAlign: align }, style]}>
      {children.toUpperCase()}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: TRACKING.eyebrow },
});
