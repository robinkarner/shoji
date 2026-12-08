// Abschnitt (Plan §6.5/§7.1): Hairline oben, Eyebrow als Titel, optional ein Bauteil rechts in der Titelzeile.
// Eine Quelle für Inspector und Einstellungen, damit beide dieselbe Gliederung sprechen.

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { LINE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { Eyebrow } from './Eyebrow';

/**
 * `strong` (r14-dz, E45, E46; Robin N268 „Entweder sind die Trenner zu dezent“): the line above in `borderStrong` (1,68:1 hell,
 * 1,80:1 dunkel) instead of the hairline `border` – every section of the details (r14-nf, E65; until then only from „Zeit“ on).
 */
export function Section({
  theme,
  title,
  trailing,
  children,
  first,
  strong,
  tight,
}: {
  theme: Theme;
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
  first?: boolean;
  strong?: boolean;
  /**
   * r14-kg2 (ME14): the calendar's detail card – 8 under the line, 4 under the heading, 8 under the content; 'touch': nothing under
   * the content, its rows of 44 keep their faces 8 px inside.
   */
  tight?: boolean | 'touch';
}) {
  return (
    <View style={[styles.section, tight && styles.tight, tight === 'touch' && styles.tightTouch, { borderTopColor: first ? 'transparent' : strong ? theme.c.borderStrong : theme.c.border }]}>
      <View style={[styles.head, tight && styles.tightHead]}>
        <Eyebrow theme={theme}>{title}</Eyebrow>
        <View style={styles.spacer} />
        {trailing}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: 1, paddingTop: 12, paddingBottom: 12, gap: 8 },
  tight: { paddingTop: 8, paddingBottom: 8, gap: 4 },
  tightTouch: { paddingBottom: 0 },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 24 },
  // the heading's own line: „4 px unter der Überschrift“ means 4 under its text
  tightHead: { minHeight: LINE.eyebrow },
  spacer: { flex: 1 },
});
