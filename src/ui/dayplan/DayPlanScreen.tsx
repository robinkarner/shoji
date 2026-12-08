// The day plan of 1.1 (r14-tp2, Auftrag runde14-1.1-tagesplan Paket TP2; Robin N291 „einfügen in das Gesamtkonzept“, N231 „perfekt
// integriert in die bestehnede“): the view in the app's page shell (ViewShell) with the head of the day (DayHeader) and below it the
// day's body – still empty in TP2, the timeline comes with TP3. Wired like the week board (src/app/(tabs)/index.tsx):
//  - the selection after useRoutedSelection (?item=, the way back, Esc, a press beside, „gelöscht“), the view's own one – it stays over
//    a switch of the view (viewMemory) and never shows in another view (V061);
//  - the details are the board's (inspectorContent, with Form E), in the one side panel (useSidePanel, view `dayplan`): from 768 px
//    beside the day, never over it (TP-E10, selectionPlacement), its side and width per device (four flags, panelSidePref.ts and
//    panelWidthPref.ts, read at the start by StoreBoot); in the phone's operation a tap opens the item's page;
//  - the menu „Ansicht“ through DayPlanTabActions (TP-E11); the day from the session and the address ?tag= (dayPlanDay.ts, TP-E9).
// Taken from the prototype's DayPlanA2 (Zweig varianten/tagesplan, 5399ce25): the wiring of useRoutedSelection, useSidePanel and
// ViewShell – corrected: the prototype borrowed the calendar's rules (`view: 'calendar'`: details over the day from 768 to 1327 px,
// the calendar's side and width); the day plan has its own entry `dayplan`, and the phone's page comes from the shell's rule
// instead of a `side` left out below 768 px.
// Quiet in the background (requirement 6): hidden, nothing here reads the store for a change elsewhere – the selection is the parked
// one, the head returns its last numbers (useDayHead), the menu's opener reads two settings.

import { useCallback, useMemo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { headTight, stripDotsMax } from '@/core/dayplan/dayHead';
import { phoneLayoutLimits } from '@/core/layout/breakpoints';
import type { IsoDate } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { useRoutedSelection } from '@/ui/app/useRoutedSelection';
import { useIsShownView } from '@/ui/app/viewMemory';
import { ViewShell } from '@/ui/app/ViewShell';
import { isTouchPointer } from '@/ui/common/IconButton';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { inspectorContent } from '@/ui/inspector/DetailsSide';
import { useSidePanel } from '@/ui/inspector/useSidePanel';
import { useAppStore } from '@/ui/state/appStore';
import { useTheme } from '@/ui/theme/useTheme';

import { DayHeader } from './DayHeader';
import { useDayHead } from './dayHeadData';
import { useDayFromAddress, useShownDay } from './dayPlanDay';
import { DayPlanTabActions } from './DayPlanTabActions';

/** The page's room: the widest the content stands (in the middle beyond it) and its padding beside, wide and on the phone. */
export const DAYPLAN_MAX_WIDTH = 1180;
const PAD_WIDE = 28;
const PAD_PHONE = 16;

const ACTIONS = <DayPlanTabActions />;

/** Web marks: the page (`data-dayplan="live"`, tests; the page of 1.0 carries `data-dayplan` too) and its body. */
const PAGE_MARK = (Platform.OS === 'web' ? { dataSet: { dayplan: 'live' } } : {}) as object;
const BODY_MARK = (Platform.OS === 'web' ? { dataSet: { daybody: '1' } } : {}) as object;

export function DayPlanLive() {
  useRenderProbe('DayPlanLive');
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // the phone's operation also across below 500 px high (isPhoneLayout, r14-fo E11)
  const compact = usePhoneLayout();
  const { selectedId, stale, select, clear } = useRoutedSelection('item');
  // the day plan's own entry (TP-E10): beside the day from 768 px, its own side and width
  const panel = useSidePanel({ windowWidth: width, windowHeight: height, view: 'dayplan', selectedId, selectionStale: stale });
  // closing (X, Esc) clears the selection – only open or closed (N038 point 8)
  const renderContent = useMemo(() => inspectorContent(clear), [clear]);
  const pickDay = useDayFromAddress();
  // a press on the free day closes the details (D11, as on the board's free cells)
  const onDeselect = useCallback(() => {
    if (useAppStore.getState().selectedItemId) select(undefined);
  }, [select]);
  const across = compact && phoneLayoutLimits(width, height).low;
  const bodyWidth = Math.max(1, width - insets.left - insets.right - panel.width);
  const page = useMemo(
    () => <DayPage compact={compact} across={across} bodyWidth={bodyWidth} onDay={pickDay} onDeselect={onDeselect} />,
    [compact, across, bodyWidth, pickDay, onDeselect],
  );
  return (
    <ViewShell compact={compact} side={{ panel, onClose: clear, renderContent }} actions={ACTIONS}>
      {page}
    </ViewShell>
  );
}

interface DayPageProps {
  compact: boolean;
  across: boolean;
  /** The day's width beside the details (the window less its safe sides and the panel). */
  bodyWidth: number;
  onDay: (day: IsoDate) => void;
  onDeselect: () => void;
}

function DayPage({ compact, across, bodyWidth, onDay, onDeselect }: DayPageProps) {
  useRenderProbe('DayPage');
  const theme = useTheme();
  const active = useIsShownView('dayplan');
  const day = useShownDay();
  const today = useAppStore((s) => s.today);
  const touch = isTouchPointer();
  // a narrow day (the phone, beside the details at the iPad upright): the head's short form and the narrow padding
  const tight = headTight(bodyWidth, compact);
  const pad = tight ? PAD_PHONE : PAD_WIDE;
  const contentWidth = Math.min(bodyWidth, DAYPLAN_MAX_WIDTH) - 2 * pad;
  const dotsMax = stripDotsMax(contentWidth, compact);
  const head = useDayHead(day, active, dotsMax);
  return (
    <View style={[styles.page, { backgroundColor: theme.c.ground }]} {...PAGE_MARK}>
      <ScrollView {...SCROLL_AREA} keyboardShouldPersistTaps="handled" style={styles.page} contentContainerStyle={[styles.scroll, { paddingHorizontal: pad, paddingTop: tight ? 12 : 20 }]}>
        <DayHeader theme={theme} day={day} today={today} head={head} phone={compact} tight={tight} across={across} contentWidth={contentWidth} touch={touch} onDay={onDay} />
        {/* the day's body – the timeline, „Heute ohne Uhrzeit“ and „Aus dieser Woche“ come with TP3 and TP5 */}
        <Pressable accessible={false} focusable={false} onPress={onDeselect} style={styles.body} {...BODY_MARK} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  scroll: { flexGrow: 1, width: '100%', maxWidth: DAYPLAN_MAX_WIDTH, alignSelf: 'center', paddingBottom: 48 },
  body: { flexGrow: 1, minHeight: 120 },
});
