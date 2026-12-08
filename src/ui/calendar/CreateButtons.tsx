// The calendar's visible ways to create (r13-kd4 requirements 3 and 6; KV-02, V410 „Zwei Knöpfe“, KD4-E3; Robin N095 question 3
// „Zwei Knöpfe“): from 768 px „+ Aufgabe“ and „+ Termin“ stand fixed in the calendar's head – no new row above the grid (L-34) –,
// with the board's words, symbols and tooltips (G11-E4: „Neue Aufgabe“ in the tray, „Neuer Termin (Umschalt+N)“). r14-al2 (E51,
// SA-K4 „ein Anlege-Weg je Bedienung“): the head's buttons are the mouse's; at the touch the head has none (core/layout/calendarHead
// headFirstLevel) and the one floating „+“ with its sheet „Neu“ creates (CalendarCreateFab, E48), below 768 px the „+“ with the
// mouse too – the toast then above it, as on the phone board; it fades while an item is dragged. What a press creates and where:
// createFlow.ts (createTask, createEvent, newSheet). Überholt durch E51: „At the touch the board's floating pair stands in
// addition“ (r13-g12, the pair beside the head's buttons from 1183 px).
// r13-gk2 (N187, docs/runde13/n187/SPEZ.md §4.2 and §4.3): the head's recipe – framed buttons as high as every surface of the head
// (34 / 44), symbol 16 in ink2 and the word in Inter 600 14/20 (padding 0 12, gap 6, corner 4 – ToolButton, überholt: 8); where the head is tight BOTH show
// their symbol only, as squares (core/layout/calendarHead level 3: never a button with text beside an equal one without).
// Überholt durch N187: „„+ Termin“ shows only its symbol where the head is tight, the task keeps its word“ (Robins Bild bei 820:
// ein ungleiches Paar) und die Höhe 32.

import { CalendarPlus, Plus } from 'lucide-react-native';
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Column } from '@/core/domain/types';
import { CALENDAR_HEAD, HEAD_TEXT, headControl } from '@/core/layout/calendarHead';
import { useIsShownView } from '@/ui/app/viewMemory';
import { fabToastInset } from '@/core/layout/fabCorner';
import { CreateFab, type NewSheetSource } from '@/ui/common/CreateFab';
import { ToolButton } from '@/ui/common/ToolButton';
import { setToastBottomInset } from '@/ui/common/toastInset';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import type { Theme } from '@/ui/theme/useTheme';

import { useCreateSpot } from './createFlow';

// r14-gf13: natively the pair keeps the open details overlay too (keepOpen), as the web's data-createfab
const HEAD_MARK: object = Platform.OS === 'web' ? { dataSet: { createfab: 'head' } } : KEEP_OPEN_TOUCH;
export interface CreateButtonsProps {
  theme: Theme;
  /** Symbol and word, or – the tight head – both as symbols. */
  text: boolean;
  touch: boolean;
  onTask: () => void;
  onEvent: () => void;
}

/** „+ Aufgabe“ and „+ Termin“ in the calendar's head (from 768 px). */
export function CreateButtons({ theme, text, touch, onTask, onEvent }: CreateButtonsProps) {
  const h = headControl(touch);
  const size = CALENDAR_HEAD.buttonIcon;
  return (
    // `data-createfab` as the pair's: a press keeps the detail card – „+ Termin“ goes to the chosen item's day, then the card switches
    <View style={styles.pair} {...HEAD_MARK}>
      <ToolButton theme={theme} variant="outline" height={h} icon={(c) => <Plus size={size} color={c} strokeWidth={2.2} />} label={text ? HEAD_TEXT.task : undefined} accessibilityLabel="Aufgabe anlegen" title="Neue Aufgabe in der Ablage" onPress={onTask} />
      <ToolButton theme={theme} variant="outline" height={h} icon={(c) => <CalendarPlus size={size} color={c} strokeWidth={2} />} label={text ? HEAD_TEXT.event : undefined} accessibilityLabel="Termin anlegen" title="Neuer Termin (Umschalt+N)" onPress={onEvent} />
    </View>
  );
}

export interface CalendarCreateFabProps {
  theme: Theme;
  /** The calendar's shown columns (the sheet's chips). */
  columns: readonly Column[];
  /** What the sheet „Neu“ opens with and creates (createFlow newSheet). */
  sheet: NewSheetSource;
  /** Width of the day body's scroll bar at the right edge (web, classic bars): the „+“ keeps its margin beside it, not on it. */
  barRight?: number;
}

/**
 * The floating „+“ at the touch and, below 768 px, with the mouse too (r14-gf7, systemanalyse F-6: the narrow head has no „+ Aufgabe“
 * or „+ Termin“, as the phone board) – the board's CreateFab, in the corner like the board's (fabCorner, N215-6). r14-al2 (E48, E51;
 * Robin N214-12 „wieso ein Icon ein Plus ist und das andere ein Kalender Plus“, SA-K4): one „+“ with the sheet „Neu“ (column and
 * kind; the day N would take) instead of the pair that created at once without a column choice; it gives way while a place is
 * chosen (the ghost offers both kinds itself), as the board's while an area is chosen (R14-AL1-G1).
 */
export function CalendarCreateFab({ theme, columns, sheet, barRight = 0 }: CalendarCreateFabProps) {
  const insets = useSafeAreaInsets();
  const { phase } = useDragShared();
  const fade = useAnimatedStyle(() => ({ opacity: isDragActive(phase.value) ? 0 : 1 }));
  // a store selector: only this button renders when a place is chosen or let go
  const giveWay = useCreateSpot((s) => !!s.spot);
  // on the phone the toast stands above the pair, as on the phone board (Toast defaultToastBottom; the window is too narrow for both)
  // – only while the calendar is the shown view (the hidden calendar stays mounted under the other views)
  const phone = usePhoneLayout();
  const shown = useIsShownView('calendar');
  const toastAbove = fabToastInset(insets.bottom);
  useEffect(() => {
    if (!phone || !shown) return;
    setToastBottomInset(toastAbove);
    return () => setToastBottomInset(null);
  }, [phone, shown, toastAbove]);
  return (
    <CreateFab theme={theme} columns={columns} sheet={sheet} insetBottom={insets.bottom} barRight={barRight} fadeStyle={fade} giveWay={giveWay} />
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, flexShrink: 0 },
});
