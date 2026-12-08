// A page that comes in a later version (r14-ph, ME20; Robin N314 „eine Comes Later, wie wir es ursprünglich auch dann in Tagesplan
// hatten“): the one frame of the day plan's page (DayPlanPage, r13-gk3, SPEZ N187 §5) and the photos page (PhotosPage) – on the
// table tone, centred a little above the middle: a quiet sketch on a card (hidden from screen readers), the badge „Kommt in einer
// späteren Version“ with the view's symbol, the heading (the view's name; not on the phone: the switcher names the view) and one
// sentence of what the view will do. No button, no date; the view's menu „Ansicht“ is disabled (Topbar). Both pages share this
// frame and the sketch's card with its rail (SketchCard), not a copy: the day plan's page stays pixel for pixel as it was wherever
// the block fits the room under the bar.
// r14-ph: where it does not (the phone across, 844 × 390: the block is about 440 px high, the room 333), the block used to be
// centred anyway and its sketch slid up under the bar – the page is a scroll area now whose content is centred while it fits
// (flexGrow 1) and starts at the top and scrolls when it does not. The day plan had the same fault (picture sheet „voll“, 844q).
// Nachbesserung r14-ph (R14-PH-G1, G5 „in jeder Breite gleich richtig“): in a window lower than 500 px (the phone across, 844 ×
// 390: 333 px under the bar) the block stands side by side – the sketch on the left, badge and sentence on the right, left-aligned
// – so the whole page fits without scrolling (the sentence was cut at the bottom edge, the iPhone hides the scroll bar). Scrolling
// stays only as the fallback. Every other window keeps the column, pixel for pixel.

import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { VIEW_NAMES } from '@/core/domain/viewNames';
import { phoneLayoutLimits } from '@/core/layout/breakpoints';
import { VIEW_ICONS } from '@/ui/app/ViewIcons';
import { Text } from '@/ui/common/AppText';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** The badge's text (SPEZ §5, wörtlich). */
export const PLACEHOLDER_BADGE = 'Kommt in einer späteren Version';

/** The views that are only a page that comes later (their menu „Ansicht“ is disabled). */
export type PlaceholderView = 'dayplan' | 'photos';

/** Web (R13-GK3-G6, SPEZ §5 „ausgeglichener Umbruch“): the sentence's lines about equally long, no short last line. */
const BALANCED = (Platform.OS === 'web' ? { textWrap: 'balance' } : {}) as object;

export interface PlaceholderPageProps {
  view: PlaceholderView;
  /** The sentence of what the view will do (wörtlich). */
  text: string;
  /** The sketch, drawn in a SketchCard. */
  sketch: ReactNode;
  compact: boolean;
}

/**
 * Web: the page's marks in one dataSet (two spread ones overwrite each other) – a wanted scroll area (SCROLL_AREA's mark, for the
 * design guard) and the view's own mark for tests: `data-dayplan`, `data-photos`.
 */
function pageMarks(view: PlaceholderView): object {
  return Platform.OS === 'web' ? { dataSet: { scrollarea: '1', [view]: '1' } } : {};
}

export function PlaceholderPage({ view, text, sketch, compact }: PlaceholderPageProps) {
  const theme = useTheme();
  const Icon = VIEW_ICONS[view];
  const win = useWindowDimensions();
  // R13-GK3-G6: 3 % of the page's HEIGHT as the padding below (the block stands half of it above the middle, as the mock-up) – a
  // percentage padding counts the width in CSS: at 1440 the block stood 11 px higher than the mock-up, at 390 8 px lower
  const lift = Math.round(win.height * 0.03);
  // R14-PH-G1: a low window in the phone's operation (the phone across) puts the sketch beside the words – the column would be
  // about 380 px high under a bar that leaves 333
  const across = compact && phoneLayoutLimits(win.width, win.height).low;
  const badge = (
    <View style={[styles.badge, across ? styles.badgeAcross : null, { borderColor: theme.c.border, backgroundColor: theme.c.lane }]}>
      <Icon size={14} color={theme.c.muted} strokeWidth={2} />
      <Text style={[styles.badgeText, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }]}>{PLACEHOLDER_BADGE}</Text>
    </View>
  );
  const sentence = (
    <Text style={[styles.text, BALANCED, compact ? styles.textPhone : null, across ? styles.textAcross : null, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{text}</Text>
  );
  const block = across ? (
    <View style={styles.row}>
      <View style={styles.sketchSlot}>{sketch}</View>
      <View style={styles.words}>
        {badge}
        {sentence}
      </View>
    </View>
  ) : (
    <View style={styles.column}>
      {sketch}
      {badge}
      {compact ? null : (
        <Text accessibilityRole="header" style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {VIEW_NAMES[view]}
        </Text>
      )}
      {sentence}
    </View>
  );
  // web: a plain box that scrolls only when the block does not fit – RN-Web's ScrollView puts its content on a layer of its own
  // (translateZ(0)), which changed a few edge pixels of the day plan's page where nothing should change
  if (Platform.OS === 'web') {
    return (
      <View {...pageMarks(view)} style={[styles.page, WEB_SCROLL, { backgroundColor: theme.c.ground }]}>
        <View style={[styles.content, { paddingBottom: lift + ROOM }]}>{block}</View>
      </View>
    );
  }
  return (
    <ScrollView
      style={[styles.page, { backgroundColor: theme.c.ground }]}
      contentContainerStyle={[styles.content, { paddingBottom: lift + ROOM }]}
      // nothing to bounce while the block fits (iOS bounces a vertical scroll view by default)
      alwaysBounceVertical={false}
      keyboardShouldPersistTaps="handled"
    >
      {block}
    </ScrollView>
  );
}

/** Web: the page scrolls down only (CSS overflow; no ScrollView layer). */
const WEB_SCROLL = { overflowX: 'hidden', overflowY: 'auto' } as object;
/**
 * Room above and below the block where it does not fit (the phone across): it starts 16 px under the bar, not on its hairline.
 * The same on both sides, so the centred block stands where it stood wherever it fits.
 */
const ROOM = 16;
/** R14-PH-G1: the gap between the sketch and the words on the phone across (the 4-px grid; the bar's gap before its tools). */
const ACROSS_GAP = 32;

/** Columns of a sketch: the times or days (44, centred), the rail (14), the rest. */
export const SKETCH_TIME_W = 44;
export const SKETCH_RAIL_W = 14;
const SKETCH_LINE_W = 2;

/**
 * The sketch's card: 360 wide (lane, laneEdge, RADIUS.surface 6, padding 18 20 18 16) with the rail – a 2-px line in `border` through the
 * whole card, in the middle of its 14-px column after the 44-px column of times; hidden from screen readers.
 */
export function SketchCard({ theme, children }: { theme: Theme; children: ReactNode }) {
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.sketch, { backgroundColor: theme.c.lane, borderColor: theme.c.laneEdge }]}>
      <View style={[styles.sketchLine, { backgroundColor: theme.c.border }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  // both axes centred, a little above the middle (the padding below is set from the window's height); at least the page's height,
  // so the block is centred while it fits and starts at the top when it does not
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingTop: ROOM },
  column: { width: '100%', maxWidth: 520, alignItems: 'center' },
  sketch: { width: 360, maxWidth: '100%', borderWidth: 1, borderRadius: RADIUS.surface, paddingTop: 18, paddingRight: 20, paddingBottom: 18, paddingLeft: 16 },
  // the rail's line through the whole card, in the middle of its 14-px column
  sketchLine: { position: 'absolute', top: 18, bottom: 18, left: 16 + SKETCH_TIME_W + (SKETCH_RAIL_W - SKETCH_LINE_W) / 2, width: SKETCH_LINE_W },
  // r14-fm1 (DURCHSICHT §3 Widerspruch 3): a sign like „bald“ on the sync page, no pill
  badge: { marginTop: 28, flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: RADIUS.control, borderWidth: 1 },
  badgeText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  title: { marginTop: 14, fontSize: TYPE.h2, lineHeight: LINE.h2 },
  text: { marginTop: 8, maxWidth: 420, fontSize: TYPE.body, lineHeight: LINE.body, textAlign: 'center' },
  // the phone (R13-GK3-G6): the mock-up's measure (its widest line 302 px at 390) – four even lines instead of the window's full
  // width; at 300 the first line lost „für“ and the sentence took five lines, the fourth beginning with the dash
  // without the heading the sentence keeps the heading's distance to the badge (the mock-up: 26 px, before 20)
  textPhone: { maxWidth: 304, marginTop: 14 },
  // R14-PH-G1, the phone across: sketch (360) and words (the phone's measure, 304) side by side, 32 apart, both centred on one
  // line; in a narrower window only the sketch gives way (its tiles are cut, never squeezed). Sammelrunde 1.1-M (R14-PH-B5): the
  // words keep their 304 px – at 667 × 375 they shrank to 276 and a line began with „– mit den Lücken …“ (R13-GK3-G6 avoids that)
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ACROSS_GAP, width: '100%', maxWidth: 360 + ACROSS_GAP + 304 },
  sketchSlot: { width: 360, flexShrink: 1, minWidth: 0 },
  words: { width: 304, flexShrink: 0, alignItems: 'flex-start' },
  badgeAcross: { marginTop: 0 },
  textAcross: { textAlign: 'left' },
});
