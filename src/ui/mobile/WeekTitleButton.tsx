// The phone's week title as the way to any week (Paket r14-hw, Auftrag runde14-1.0.2-teil-d E43; Robin N215-7 „Das ist ja logisch
// oben im Menü“; Systemanalyse N2): „KW 48“ with its range („23.–29. Nov“) between the arrows is a button; a tap opens the calendar's
// window „Springen zu“ (WeekJump: the date picker in „week or day“, on the phone a sheet from below) and the picked week becomes the
// page. At rest it has no frame; a press shows the face of the head's controls (controlHover, controlPressed) 8 px beyond the text,
// its hit area at least 44 px high.
// r14-nf (E63, R14-HW-G3; überholt: „no arrow“ from E43): after „KW 48“ and the dot „Heute“ stands the open-arrow ˅ of the calendar's
// title – its size, colour, stroke and distance (CALENDAR_HEAD titleChevron, titleGap); the group stays in the middle. Beside „Aktuelle
// KW“ the arrow gives way where the room is short (the head decides: core/layout/currentWeekCue weekTitleChevron), never the text.
// V101 (Konzept §6 „Punkte für Wochenposition“, Paket 19w, Ziel 1.1): the button hugs the title – the dots of the week's position
// get a row of their own below the range inside it (the head is 56 px, the button 44: 12 px are free), the room between the title
// and the arrows stays free for „Aktuelle KW“; the head need not be rebuilt for them.
// The open window is this component's own state (WeekJump): opening and paging the month render neither MobileBoard nor a page.

import { ChevronDown } from 'lucide-react-native';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View, type ViewStyle } from 'react-native';

import type { IsoWeek } from '@/core/domain/types';
import { CALENDAR_HEAD } from '@/core/layout/calendarHead';
import { PHONE_TITLE_DOT, WEEK_FACE_PAD } from '@/core/layout/currentWeekCue';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { HAS_POPUP_DIALOG, useWeekJump, WEEK_PICK_ACTION } from '@/ui/common/WeekJump';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** The open-arrow, marked for the tests. */
const CHEVRON_MARK = (Platform.OS === 'web' ? { dataSet: { weekchevron: 'title' } } : { testID: 'weekchevron-title' }) as object;

export interface WeekTitleButtonProps {
  theme: Theme;
  /** The week the head shows: its label „KW 48“. */
  week: IsoWeek;
  label: string;
  /** The range below it („23.–29. Nov“), as the head reckoned it for its room. */
  range: string;
  /** The current week: the label semibold in ink with the accent's dot „Heute“. */
  current: boolean;
  /** r14-nf (E63): the open-arrow stands (the head's room decides, weekTitleChevron). */
  chevron: boolean;
  touch: boolean;
  /** The picked week (the pager shows it). */
  onPick: (week: IsoWeek) => void;
  /** The room the head leaves the title while „Aktuelle KW“ shows beside an arrow. */
  style?: ViewStyle | null;
}

export function WeekTitleButton({ theme, week, label, range, current, chevron, touch, onPick, style }: WeekTitleButtonProps) {
  useRenderProbe('WeekTitleButton');
  const ref = useRef<View | null>(null);
  const titleRef = useWebTitleRef(ref, WEEK_PICK_ACTION);
  // the week of the page when the window opens (its band): the head's week, read through a ref – the prop of the last commit
  const weekRef = useRef(week);
  useLayoutEffect(() => {
    weekRef.current = week;
  }, [week]);
  const weekNow = useCallback(() => weekRef.current, []);
  const jump = useWeekJump(ref, weekNow, onPick, touch);
  return (
    <View style={[styles.center, style]}>
      <Pressable
        ref={titleRef}
        onPress={() => jump.show()}
        accessibilityRole="button"
        accessibilityLabel={`${WEEK_PICK_ACTION}: ${label}, ${range}`}
        aria-expanded={jump.openHere}
        {...HAS_POPUP_DIALOG}
        {...jump.keys}
        style={({ hovered, pressed }: HoverState) => [styles.button, { backgroundColor: pressed ? theme.c.controlPressed : hovered || jump.openHere ? theme.c.controlHover : 'transparent' }]}
      >
        {({ hovered }: HoverState) => (
          <>
            <View style={styles.kwLine}>
              <Text numberOfLines={1} style={[styles.kw, { fontFamily: current ? FONT.monoSemibold : FONT.mono, color: current ? theme.c.ink : theme.c.ink2 }]}>{label}</Text>
              {current ? <View style={[styles.todayDot, { backgroundColor: theme.c.accent }]} accessibilityLabel="Heute" /> : null}
              {chevron ? (
                <View {...CHEVRON_MARK} style={styles.chevron}>
                  <ChevronDown size={CALENDAR_HEAD.titleChevron} color={hovered || jump.openHere ? theme.c.ink : theme.c.ink2} strokeWidth={2} />
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={[styles.range, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
              {range}
            </Text>
          </>
        )}
      </Pressable>
      {jump.layer}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center' },
  // the face 8 px beyond the text (negative margin: the title keeps its place and its room), at least a touch target high
  button: { alignItems: 'center', justifyContent: 'center', minHeight: TOUCH_TARGET_MIN, paddingHorizontal: WEEK_FACE_PAD, marginHorizontal: -WEEK_FACE_PAD, borderRadius: RADIUS.control },
  kwLine: { flexDirection: 'row', alignItems: 'center', gap: PHONE_TITLE_DOT.gap },
  kw: { fontSize: TYPE.h3, lineHeight: LINE.h3, fontVariant: ['tabular-nums'] },
  todayDot: { width: PHONE_TITLE_DOT.size, height: PHONE_TITLE_DOT.size, borderRadius: PHONE_TITLE_DOT.size / 2 },
  // titleGap after the text or the dot (the line's own gap counts in)
  chevron: { marginLeft: CALENDAR_HEAD.titleGap - PHONE_TITLE_DOT.gap },
  range: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
