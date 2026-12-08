// Kasterl am Handy: volle Breite; nativ und im Mobile-Web hebt Halten am ganzen Kasterl (250 ms; r14-ks, E22, Robin N236 und
// ADR 0024: kein Griff mehr – bis dahin hob im Mobile-Web nur der 44-px-Griff), mit der Maus ab 4 px. Wer beim Scrollen über das
// Kasterl wischt, scrollt (touch-action pan-y; der Pan scheitert vor dem Halten ab 15 px); ab dem Heben hält der Hörer am Körper die
// Seite still (holdPageScroll.ts).
// Die Höhe meldet es per onLayout an die Seite (Ruhe-Geometrie); beim Ziehen rückt es nur per translateY (Lücke, Plan §6.3).
// Zustände nach §7.4: Ausgewählt, Hover (Desktop-Web, schmales Fenster), Platzhalter. Gehoben vertritt sich das Kasterl
// an der Quelle selbst (mit dem Lift-Commit im Zustand placeholder), solange es kein Ziel gibt oder der Platzhalter der
// Lücke (GapSlot, MobilePage) noch nicht montiert ist; sonst zeigt die Lücke den Platzhalter, und das Kasterl bleibt
// unsichtbar montiert (sein Handler trägt den Drag).
// Tipp (D4): Loslassen ohne Bewegung (< 10 px) wählt aus, unabhängig von der Dauer; hebt das Halten (Touch 250 ms), wählt
// Loslassen ohne Bewegung trotzdem aus (useMobileDrag onTap). Am Touch gibt der Druck nach 120 ms leise nach
// (scale 0,98 über `pressed`, D5) – ohne React-Render.
// Checkbox (r12s/p04): as on the board card a sibling of the gesture area (CardCheckbox) – a press on it never lifts or selects.
// r13-w2 (W2 requirement 7): the week item of a routine with points shows its seven points as a display and the today row with
// the large circle for today only (44 px over controlSize), flame and number in it; its rows are a sibling like the checkbox
// (RoutineRows), the card body keeps their room in the flow (CardView), so the measured height includes them. A tap opens the
// page as on every card.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, type NativeGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { shownDone } from '@/core/domain/doneFilter';
import type { CategoryColorKey, Id, IsoWeek, Item, TimeRange, Weekday } from '@/core/domain/types';
import { isEvent } from '@/core/domain/itemKind';
import { sameCardItem } from '@/core/domain/shortNote';
import { stageLockOf } from '@/core/domain/stages';
import type { Density } from '@/core/layout/density';
import { reflowCardShift } from '@/core/layout/listReflow';
import { useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import { CardCheckbox } from '@/ui/board/CardCheckbox';
import { CardChoiceEdge } from '@/ui/board/CardChoiceEdge';
import { type CardRoutine, CardView, cardA11yLabel, useDocCount } from '@/ui/board/CardView';
import { RoutineRows } from '@/ui/board/RoutineRows';
import { useShownLabel } from '@/ui/common/LabelTag';
import { ringedMark } from '@/ui/common/selectionSign';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { grabMark } from '@/ui/drag/grabCursor';
import { useHoldPageScroll } from '@/ui/drag/holdPageScroll';
import { useChosen } from '@/ui/state/boardSelection';
import { useRoutineNote, useRoutineShape } from '@/ui/state/routineView';
import { useShownNoteKind } from '@/ui/state/seriesNotes';
import { useNearToday } from '@/ui/state/useToday';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { type MobileDragController, PRESS_SCALE, pressIn, pressOut, REFLOW_SNAP, reflowTo } from './useMobileDrag';

/** Tipp (D4): Bewegung bis hier gilt noch als Tipp; die Dauer zählt nicht (RNGH braucht eine Grenze: eine Minute). */
const TAP_MAX_DIST = 10;
const TAP_MAX_MS = 60_000;
/** Least height of a phone card (its view, the 44-px touch target); the gap's placeholder measures with the same floor (P13-B6). */
export const MOBILE_CARD_MIN_H = 44;

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface MobileCardProps {
  item: Item;
  /** r13-g22 (G22-E2 as G21-E2): an open task of an earlier day in „Heute“ – its meta line says „seit Mo“ (MobilePage sinceOf). */
  since?: Weekday;
  index: number;
  sectionIndex: number;
  week: IsoWeek;
  columnId: Id;
  colorKey: CategoryColorKey;
  columnName?: string;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  drag: MobileDragController;
  pageNative: NativeGesture;
  /** 1 = die Seite des Kasterls ist die aktive (nur dort gilt die Lücke). */
  pageActive: SharedValue<number>;
  /** 1 = der Platzhalter in der Lücke ist montiert (GapSlot der Seite). */
  slotReady: SharedValue<number>;
  selected?: boolean;
  /** Gehoben (JS-Zustand des Lifts): Platzhalter-Darstellung, wenn das Kasterl sich an der Quelle selbst vertritt. */
  placeholder?: boolean;
  reportHeight: (id: Id, h: number) => void;
  onSelect: (id: Id) => void;
}

/**
 * Enter auf dem per Tab fokussierten Kasterl wählt es (useKeyboardShortcuts.web.ts liest data-itemid), wie am Board; r14-ks: der
 * Mauszeiger „grab“ über dem Kasterl (grabCursor.ts).
 */
function webDataSet(itemId: Id, ringed: boolean, emptyPlace: boolean): object {
  return { dataSet: { itemid: itemId, ...grabMark(true), ...ringedMark(ringed, emptyPlace) } };
}

function MobileCardImpl({ item, since, index, sectionIndex, week, columnId, colorKey, columnName, timeRanges, theme, density, drag, pageNative, pageActive, slotReady, selected, placeholder, reportHeight, onSelect }: MobileCardProps) {
  useRenderProbe('MobileCard');
  useMountProbe('MobileCard');
  // r12c/p16b1: the number of its documents (a primitive; the paperclip in the meta line, CardView)
  const docCount = useDocCount(item.id);
  // r13-u11: its column's label (CardView draws it in the meta line; the page measures the card)
  const label = useShownLabel(item);
  // r13-w2: the week item of a routine – its shape from the series' sections (as the board reads it)
  const routineShape = useRoutineShape(item.recurrenceId, week);
  const routine = useMemo<CardRoutine | undefined>(() => (routineShape && item.recurrenceId ? { seriesId: item.recurrenceId, week, shape: routineShape } : undefined), [routineShape, item.recurrenceId, week]);
  // r13-u12: chosen together with others (the selection's ring) – a change of the choice renders only this card; r14-ma1 (E52): the
  // strong left edge is a layer of its own (CardChoiceEdge), as on the board's card
  const chosen = useChosen(item.id);
  // Mapper lesen einzelne SharedValues: nie das ganze Drag-Objekt (Reanimated nähme jede seiner ~40 SharedValues als
  // Eingabe – der Stil jedes Kasterls liefe dann in jedem Drag-Frame) und nie das Controller-Objekt (nicht kopierbar)
  const { phase, activeId } = useDragShared();
  const itemId = item.id;
  const ref = useAnimatedRef<Animated.View>();
  const { reflow, reflowSnap, hiddenId } = drag;
  // gezeichnet wird ty + tyBase (reflowTo: Feder und Umbasier-Versatz getrennt, damit der Commit keine Feder abbricht)
  const ty = useSharedValue(0);
  const tyBase = useSharedValue(0);
  const axes = useSharedValue(0);
  // Druck-Rückmeldung (D5): 0 = Ruhe, 1 = gedrückt (Tipp-Geste und Drag-Geste setzen sie, nie ein React-Render)
  const pressed = useSharedValue(0);
  // Neuer Index nach einem Commit legt die Reaktion neu an; `prev` (letztes Ziel unter dem alten Index) bleibt dabei
  // erhalten, das Umbasieren (REFLOW_REBASE) rechnet also mit dem Versatz, den das neue Layout jetzt trägt.
  useAnimatedReaction(
    () => (pageActive.value === 1 ? reflowCardShift(sectionIndex, index, reflow.value) : 0),
    (target, prev) => reflowTo(ty, tyBase, target, prev, pageActive.value !== 1 ? REFLOW_SNAP : reflowSnap.value, axes),
    [sectionIndex, index],
  );
  const onLayout = useCallback((e: LayoutChangeEvent) => reportHeight(item.id, e.nativeEvent.layout.height), [reportHeight, item.id]);
  const mode = drag.mode;
  const feedback = mode !== 'mouse';
  // r13-u8 (U8 requirement 4; R13-U8-B4/B5): the stages of a project the card may enter, as on the board – an appointment never
  // into the last, a routine card with points neither into it nor out of it (its done mark follows its points)
  const lock = stageLockOf(item, !!routineShape?.points);
  const pan = useMemo(
    () => drag.makeCardGesture(item.id, week, columnId, sectionIndex, index, ref, pageNative, pressed, lock),
    [drag, item.id, week, columnId, sectionIndex, index, ref, pageNative, pressed, lock],
  );
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(TAP_MAX_MS)
        .maxDistance(TAP_MAX_DIST)
        // JS-Thread wie bisher: im Web wählt der Tipp synchron beim Loslassen (vor dem Kompatibilitäts-click des Browsers)
        .runOnJS(true)
        .onBegin(() => {
          if (feedback) pressIn(pressed);
        })
        .onEnd((_e, success) => {
          if (success) onSelect(itemId);
        })
        .onFinalize(() => {
          if (feedback) pressOut(pressed);
        }),
    [itemId, onSelect, feedback, pressed],
  );
  // r14-ks (E22): the whole card lifts in every input mode (in the mobile web after the hold, as natively)
  const bodyGesture = useMemo(() => Gesture.Exclusive(pan, tap), [pan, tap]);
  // Kasterl verschwindet mitten im eigenen Druck oder Drag (Abschnittswechsel, gelöscht): im Web käme kein Cancel
  const releaseCard = drag.releaseCard;
  useEffect(() => {
    const id = itemId;
    return () => scheduleOnUI(releaseCard, id);
  }, [releaseCard, itemId]);
  // Die Quelle bleibt montiert (ihr Handler trägt den Drag), ist aber unsichtbar: die Lücke bzw. der Ghost vertritt sie.
  // Auf der aktiven Seite steht sie selbst als Platzhalter, solange es kein Ziel gibt (listReflow: Ruhe-Layout ohne Ziel)
  // oder die Lücke an der Quelle steht und ihr Platzhalter noch nicht montiert ist (Frames zwischen Lift und React-Commit).
  const style = useAnimatedStyle(() => {
    const own = hiddenId.value === itemId;
    let shown = !own;
    if (own && pageActive.value === 1 && isDragActive(phase.value)) {
      const s = reflow.value;
      const gapHere = s.dstSection === sectionIndex && s.srcSection === sectionIndex && s.srcIndex === index && s.dstIndex === index;
      shown = s.dstSection < 0 || (gapHere && slotReady.value === 0);
    }
    return { opacity: shown ? 1 : 0, transform: [{ translateY: ty.value + tyBase.value }, { scale: 1 - PRESS_SCALE * pressed.value }] };
  });

  // Mobile-Web: der Körper hat touch-action pan-y – senkrechtes Wischen scrollt. Ist das Kasterl nach dem Halten gehoben, hält
  // der Hörer am Körper die Seite still, damit der Finger es senkrecht ziehen kann (holdPageScroll.ts; bis r14-ks am Griff)
  const bodyRef = useRef<View>(null);
  useHoldPageScroll(bodyRef, () => isDragActive(phase.value) && activeId.value === itemId, mode === 'grip');

  // Hover und Tab-Fokus gibt es nur mit Maus (Desktop-Web im schmalen Fenster): dort trägt ein fokussierbarer Wrapper
  // Rolle, Label und data-itemid wie am Board; am Touch bleibt die CardView-Wurzel selbst der Knopf.
  const hoverWrap = Platform.OS === 'web' && mode === 'mouse';
  // the card keeps its hover while the pointer is on its checkbox (a sibling: the wrapper sees the pointer leave)
  const [checkHovered, setCheckHovered] = useState(false);
  // r13-g24: the wrapper's name says „, mit Kurznotiz“ for its own note or its series' (one boolean, useShownNoteKind)
  const noted = useShownNoteKind(item) !== undefined;
  // r13-kb2 (KB2-E2): a routine's week skipped as a whole or after the end in the wrapper's name (a primitive)
  const weekNote = useRoutineNote(routine?.seriesId, week);
  // r14-gf9: „heute“/„morgen“ in the name as in the meta line (CardView)
  const nearToday = useNearToday(item.date);
  const renderView = (state?: HoverState) => (
    <CardView
      item={item}
      since={since}
      colorKey={colorKey}
      columnName={columnName}
      timeRanges={timeRanges}
      theme={theme}
      density={density}
      selected={selected || chosen}
      placeholder={placeholder}
      hovered={!!state?.hovered || checkHovered}
      a11yOnWrapper={hoverWrap}
      externalCheckbox
      routine={routine}
    />
  );

  return (
    <Animated.View ref={ref} onLayout={onLayout} style={[styles.wrap, style]}>
      <GestureDetector gesture={bodyGesture} touchAction={mode === 'touch' ? 'none' : 'pan-y'} userSelect="none" enableContextMenu={false}>
        <View ref={bodyRef} style={styles.body}>
          {hoverWrap ? (
            <Pressable focusable style={styles.focusFace} accessibilityRole="button" accessibilityLabel={`${cardA11yLabel(item, timeRanges, columnName, docCount, label?.name, noted, since, weekNote, nearToday)}${chosen ? ', ausgewählt' : ''}`} {...webDataSet(item.id, !!selected || chosen, !!placeholder)}>
              {(state: HoverState) => renderView(state)}
            </Pressable>
          ) : (
            renderView()
          )}
        </View>
      </GestureDetector>
      {placeholder ? null : <CardChoiceEdge itemId={item.id} theme={theme} />}
      {/* the source standing in as placeholder (dashed) shows no checkbox; the ghost shows one */}
      {placeholder || !routine?.shape.rows ? null : (
        <RoutineRows seriesId={routine.seriesId} week={week} title={item.title} shape={routine.shape} theme={theme} density={density} place="card" touch={mode !== 'mouse'} />
      )}
      {placeholder || routine?.shape.points ? null : <CardCheckbox itemId={item.id} title={item.title} done={shownDone(item)} event={isEvent(item)} theme={theme} density={density} touch={mode !== 'mouse'} onHoverChange={setCheckHovered} />}
    </Animated.View>
  );
}

/**
 * r13-g31 (G31-E4): as the board's card (Card sameCardProps) the item counts as the same while only its note's text changed and the
 * note stays (sameCardItem) – the card shows only whether there is one; every other prop by identity.
 */
function sameMobileCardProps(a: MobileCardProps, b: MobileCardProps): boolean {
  const keys = Object.keys(b) as (keyof MobileCardProps)[];
  if (keys.length !== Object.keys(a).length) return false;
  for (const key of keys) {
    if (key === 'item' ? !sameCardItem(a.item, b.item) : a[key] !== b[key]) return false;
  }
  return true;
}

export const MobileCard = memo(MobileCardImpl, sameMobileCardProps);

const styles = StyleSheet.create({
  wrap: { minHeight: MOBILE_CARD_MIN_H },
  // the card body fills the positioned view (min height 44) – as the view itself did before the checkbox became its sibling
  body: { flexGrow: 1 },
  // r14-ma1 (1a): as round as the card, so is its focus ring (Card focusFace)
  focusFace: { borderRadius: RADIUS.card },
});
