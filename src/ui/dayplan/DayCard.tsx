// An element of the day plan (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3 requirements 3 and 4; TP-E4, TP-E13; V1085, V1148):
// the board's Kasterl (CardView) with its circle (CardCheckbox), in the timeline and in „Heute ohne Uhrzeit“.
// - The card shows no day and no clock time (`bareMeta`: the head names the day, the timeline the time), „seit Di“ stays; its spoken
//   name keeps both (cardA11yLabel). Quiet signs only: the paperclip (CardView) and the pinboard's sign (`pinboard`).
// - A tap is the app's one rule (cardTap.handleCardTap, the board's): from 768 px it selects the element, opens its details and its
//   title in the card, caret at the end – the field is CardView's `titleEditor` (InlineTitle) and writes through the title session
//   (titleSession.ts), so card and details show the same text while one of them writes; below 768 px it opens the element's page.
//   No rule of the day plan's own. A routine day opens the details of its week's element, else its day's menu (as the calendar's).
// - Right click and holding open the element's menu or the routine day's through the hosts there are: in the web the document's
//   listener finds `data-itemid` (`data-inline` – „Titel bearbeiten“ writes in the card), a routine day `data-routineday`; holding
//   at the touch and letting go opens it at the card (requestHoldMenu, E26). With the mouse a long press is a tap (D4).
// - A routine day's circle checks its day (toggleRoutineDayFromView), an appointment's place shows the calendar sign.
// - Nachbesserung r14-tp3: in a row with a clock time the card fills the row as high as its capsule (`fill`, R14-TP3-G1); the title's
//   field grows with its lines like the title at rest (`grow`, R14-TP3-B1) – the card keeps its height when it starts writing.
// Taken from the prototype's ItemCard and RoutineCheck (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx); corrected: `data-itemid`
// instead of its own `data-dayitem` (the app's menus and shortcuts read it), the app's tap and hold instead of its own, the pinboard's
// sign in the meta line instead of over the card's text, the routine circle with the board's geometry (44 px at the touch).

import { memo, use, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import type { DayEntry } from '@/core/dayplan/dayEntry';
import { shownDone } from '@/core/domain/doneFilter';
import type { Id, Item } from '@/core/domain/types';
import { CARD_BORDER, CARD_CHECKBOX_HIT_MOUSE, CARD_PAD_LEFT, cardCheckboxGeometry, cardTextWidth, checkboxClipMinWidth } from '@/core/layout/cardCheckbox';
import { DENSITY, type Density } from '@/core/layout/density';
import type { TitleZone } from '@/core/layout/titlePress';
import { GESTURE } from '@/core/physics/springs';
import { haptics } from '@/platform/haptics';
import { ViewActiveContext, ViewKeyContext } from '@/ui/app/viewScene';
import { CardCheckbox } from '@/ui/board/CardCheckbox';
import { consumeDismissTap, handleCardTap } from '@/ui/board/cardTap';
import { CardView, cardA11yLabel, useDocCount } from '@/ui/board/CardView';
import { InlineTitle, type TitleZoneTarget } from '@/ui/board/InlineTitle';
import { anchorOf } from '@/ui/board/popupFocus';
import { routineDayToggles } from '@/ui/calendar/routineDayActions';
import { type RoutineDayItem, toggleRoutineDayFromView } from '@/ui/calendar/routineDays';
import { TAP_SLOP_PX } from '@/ui/calendar/tapPress';
import { Checkbox } from '@/ui/common/Checkbox';
import { caretAtTextPoint } from '@/ui/common/clickToWrite';
import { EventMark } from '@/ui/common/EventMark';
import { controlSize } from '@/ui/common/IconButton';
import { pinboardSpoken, usePinboardOf } from '@/ui/common/PinboardSign';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useAppStore } from '@/ui/state/appStore';
import { requestHoldMenu, titleFieldHere, useTitleEdit } from '@/ui/state/itemUi';
import { titleDraftOf, useTitleSession } from '@/ui/state/titleSession';
import { useNearToday } from '@/ui/state/useToday';
import { RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { routineItemOf } from './daySource';

/** A tap has no time limit (D4: a release without a move is a tap however long the mouse held). */
const TAP_MAX_MS = 600_000;

/** Web: a press on the card beside its open title keeps the field's focus (as the board's card, r13-u4). */
function keepTitleFocus(e: { target?: unknown; preventDefault?: () => void }): void {
  const tag = (e.target as { tagName?: string } | null)?.tagName;
  if (tag !== 'TEXTAREA' && tag !== 'INPUT') e.preventDefault?.();
}

// the web adds hovered to the press state (react-native-web); typed here, so tsc needs no generated expo-env.d.ts (public build)
type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface DayCardProps {
  entry: DayEntry;
  /** The theme to draw with (dayLook pastTheme for a past row). */
  theme: Theme;
  density: Density;
  touch: boolean;
  /** Selects an element (the view's routed selection: the details, below 768 px the element's page). */
  onSelect: (id: Id) => void;
  /**
   * Nachbesserung r14-tp3 (R14-TP3-G1): the card fills its host's height – a row with a clock time, whose card stands as high as its
   * capsule (the title at the top, on the line of the start time). Without it the card is as high as its content.
   */
  fill?: boolean;
}

function DayCardImpl({ entry, theme, density, touch, onSelect, fill = false }: DayCardProps) {
  const routineItem = entry.item ? undefined : routineItemOf(entry.routine);
  const item: Item | undefined = entry.item ?? routineItem;
  if (!item) return null;
  return <DayCardBody entry={entry} item={item} routineItem={routineItem} theme={theme} density={density} touch={touch} onSelect={onSelect} fill={fill} />;
}

interface BodyProps extends DayCardProps {
  item: Item;
  routineItem: RoutineDayItem | undefined;
}

function DayCardBody({ entry, item, routineItem, theme, density, touch, onSelect, fill }: BodyProps) {
  const routine = routineItem?.routineDay;
  // the element its details show: a routine day's week element
  const realId = routine ? routine.itemId : item.id;
  const column = useAppStore((s) => s.columns.find((c) => c.id === item.columnId));
  const timeRanges = useAppStore((s) => s.timeRanges);
  const selected = useAppStore((s) => realId !== undefined && s.selectedItemId === realId);
  const pinboard = usePinboardOf(routine ? undefined : item.id);
  const docCount = useDocCount(item.id);
  const nearToday = useNearToday(item.date);
  // the title's field in this card – only in the scene the edit started in, only while it is shown (as the board's card)
  const scene = use(ViewKeyContext);
  const editingHere = useTitleEdit((st) => !routine && titleFieldHere(st, item.id, scene));
  const editing = editingHere && use(ViewActiveContext);
  const stopEdit = useTitleEdit((st) => st.stop);
  // the details write the title: the card reads their draft live (one render per key, this card only)
  const draft = useTitleSession((s) => (!editing && s.id === item.id ? s.text : undefined));
  const textZone = useSharedValue<TitleZone | null>(null);
  const width = useRef(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    width.current = e.nativeEvent.layout.width;
  }, []);
  const bodyRef = useRef<View>(null);
  const m = DENSITY[density];
  const zone = useMemo<TitleZoneTarget>(
    () => ({
      shared: textZone,
      anchor: (done) => (bodyRef.current ? anchorOf(bodyRef.current, (rect) => done(rect)) : done()),
      native: () => ({ left: CARD_BORDER + CARD_PAD_LEFT, top: m.cardPaddingVertical, width: cardTextWidth(width.current) }),
      touch,
    }),
    [textZone, m.cardPaddingVertical, touch],
  );

  // the latest of what a tap reads, so the gestures stay the same instances (a new one left the board's card deaf after an edit)
  const latest = useRef({ entry, item, routine, onSelect, editing, density });
  useLayoutEffect(() => {
    latest.current = { entry, item, routine, onSelect, editing, density };
  });
  const onTap = useCallback((absX: number, absY: number, left: number, x: number, y: number) => {
    const { item: it, routine: rd, onSelect: select, density: d } = latest.current;
    if (rd) {
      if (consumeDismissTap(true)) return;
      if (rd.itemId && useAppStore.getState().items[rd.itemId]) select(rd.itemId);
      else if (bodyRef.current) anchorOf(bodyRef.current, (rect) => requestHoldMenu(it.id, rect, false));
      return;
    }
    handleCardTap(it.id, absX, absY, select, { left, right: left + width.current }, () => {
      const text = titleDraftOf(it.id) ?? it.title;
      const face = DENSITY[d];
      return caretAtTextPoint(text, cardTextWidth(width.current), x - CARD_BORDER - CARD_PAD_LEFT, y - face.cardPaddingVertical, { weight: 'medium', size: TYPE.cardTitle, lineHeight: face.titleLineHeight });
    });
  }, []);
  const onHold = useCallback(() => {
    const { item: it, routine: rd } = latest.current;
    if (bodyRef.current) anchorOf(bodyRef.current, (rect) => requestHoldMenu(it.id, rect, !rd));
  }, []);
  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDuration(TAP_MAX_MS)
      .maxDistance(TAP_SLOP_PX)
      .runOnJS(true)
      // while the title is open the press belongs to its field (the caret), not to the card
      .onTouchesDown((_e, manager) => {
        if (latest.current.editing) manager.fail();
      })
      .onEnd((e, success) => {
        if (success) onTap(e.absoluteX, e.absoluteY, e.absoluteX - e.x, e.x, e.y);
      });
    // the touch: held still and let go – the element's menu at the card (E26); the mouse never holds (D4) – without the hold at all:
    // a disabled hold never fails in the web, and the tap waiting for it in Exclusive never ended
    if (!touch) return tap;
    const hold = Gesture.LongPress()
      .minDuration(GESTURE.holdMs)
      .maxDistance(TAP_SLOP_PX)
      .runOnJS(true)
      .onStart(() => haptics.light())
      .onEnd((_e, success) => {
        if (success) onHold();
      });
    return Gesture.Exclusive(hold, tap);
  }, [touch, onTap, onHold]);

  const title = draft ?? item.title;
  const routineMark = routine ? { routineday: `${routine.seriesId}|${routine.key}` } : { inline: '1' };
  const label = `${cardA11yLabel(item, timeRanges, column?.name, docCount, undefined, false, entry.since, undefined, nearToday)}${pinboardSpoken(pinboard)}${shownDone(item) ? ', erledigt' : ''}${selected ? ', ausgewählt' : ''}`;
  const [checkHovered, setCheckHovered] = useState(false);
  const view = (state?: HoverState) => (
    <CardView
      item={item}
      since={entry.since}
      colorKey={column?.colorKey ?? 'blue'}
      columnName={column?.name}
      timeRanges={timeRanges}
      theme={theme}
      density={density}
      selected={selected}
      hovered={!!state?.hovered || checkHovered}
      shownTitle={title}
      a11yOnWrapper
      externalCheckbox
      bareMeta
      pinboard={pinboard}
      // R14-TP3-B1 (N372: card and details show the same text): the field grows with its lines as the title at rest does (no layout
      // engine counts this card's lines) – a title of one line keeps the card's height, one of four lines is never cut off
      titleEditor={editing ? <InlineTitle item={item} theme={theme} lineHeight={m.titleLineHeight} onDone={stopEdit} zone={zone} face="card" grow /> : undefined}
    />
  );
  const filled = fill ? styles.fill : null;
  return (
    <View style={[styles.card, filled]} onLayout={onLayout}>
      <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none" enableContextMenu={false}>
        <View ref={bodyRef} style={filled} {...(Platform.OS === 'web' ? (editing ? ({ onMouseDown: keepTitleFocus } as object) : {}) : KEEP_OPEN_TOUCH)}>
          {Platform.OS === 'web' ? (
            <Pressable focusable style={[styles.focusFace, filled]} accessibilityRole="button" accessibilityLabel={label} {...({ dataSet: { itemid: item.id, ...routineMark } } as object)}>
              {(state: HoverState) => view(state)}
            </Pressable>
          ) : (
            view()
          )}
        </View>
      </GestureDetector>
      {routineItem ? (
        <RoutineDayCheck day={routineItem} theme={theme} density={density} touch={touch} onHoverChange={setCheckHovered} />
      ) : (
        <CardCheckbox itemId={item.id} title={item.title} done={shownDone(item)} event={entry.event} theme={theme} density={density} touch={touch} onHoverChange={setCheckHovered} />
      )}
    </View>
  );
}

/** The day plan's element; renders only when its entry (the same object while it shows the same), theme or input changes. */
export const DayCard = memo(DayCardImpl);

interface RoutineDayCheckProps {
  day: RoutineDayItem;
  theme: Theme;
  density: Density;
  touch: boolean;
  onHoverChange: (hovered: boolean) => void;
}

/** A routine day's circle with the board's geometry: it checks the day (as the calendar's), a coming day's only shows. */
function RoutineDayCheck({ day, theme, density, touch, onHoverChange }: RoutineDayCheckProps) {
  const g = cardCheckboxGeometry(density, controlSize(CARD_CHECKBOX_HIT_MOUSE, touch));
  const rd = day.routineDay;
  const box = [styles.hit, { marginRight: g.hit.right, width: g.hit.width, height: g.hit.height, paddingRight: g.visual.right - g.hit.right }];
  if (rd.event) {
    return (
      <View style={[styles.half, styles.inert, { minWidth: checkboxClipMinWidth(g) }]}>
        <View style={[box, styles.inert]}>
          <EventMark theme={theme} size={g.visual.size} />
        </View>
      </View>
    );
  }
  const live = routineDayToggles(rd);
  return (
    <View style={[styles.half, { minWidth: checkboxClipMinWidth(g) }, g.overhang > 0 ? { top: -g.overhang, bottom: -g.overhang } : null]}>
      <Checkbox
        checked={rd.state === 'done'}
        theme={theme}
        size={g.visual.size}
        onToggle={live ? () => toggleRoutineDayFromView(rd) : undefined}
        hitStyle={box}
        onHoverChange={onHoverChange}
        touchAction="pan-y"
        description={day.title}
        dataSet={{ checkfor: day.id }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: 'relative' },
  // R14-TP3-G1: the card, its gesture's host and its press face fill the row's height (CardView itself grows with flex 1)
  fill: { flexGrow: 1 },
  // the element that takes the focus is as round as the card (Card focusFace)
  focusFace: { borderRadius: RADIUS.card },
  // CardCheckbox's boxes: the right part of the card clips the hit area, the circle at its right end in the middle
  half: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '45%', overflow: 'hidden', pointerEvents: 'box-none', justifyContent: 'center', alignItems: 'flex-end' },
  hit: { maxHeight: '100%', flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  inert: { pointerEvents: 'none' },
});
