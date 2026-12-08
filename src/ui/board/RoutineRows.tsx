// The rows and signs of a routine's week item on the board and the phone (W2 requirements 2, 3, 5 and 7; Robin N061 V345;
// r13-w2). The card keeps its style (N025); below the title stand the seven points of its week (Monday to Sunday, in every week
// at the same place, so the weeks read as a history one below the other), in the current week the today row „heute Fr ·
// täglich“ with the usual circle on the right, or „nächster: Sa“ without it; with „Als Routine zählen“ the flame with the streak
// from 2 and the goal „12/30“ stand in the today row left of the circle (R13-W2-B4). On a narrow card the pattern („· täglich“)
// gives way first – it wraps into a hidden second line, no measurement. `Repeat` stands in the circle's column on the head's middle
// (r13-kh1, KH1-E1: above the today row's circle). An appointment series with several days a week shows them as one quiet line
// instead of points (W-E12), `Repeat` left of its calendar sign. A routine without points carries `Repeat` left of its circle on the
// card's middle and, in the current week, flame and goal in its meta line (RoutineLiveSigns there, drawn by CardView; R13-W2-B6).
//
// r14-zz (KE15): the today row's head and the days' line stand in the longest form that fits (todayHeadForms, dayLineForms) – never a cut day.
//
// One component for the card and its ghost: on the board card (`place: 'card'`) it lies over the card as a sibling of the card's
// gesture area, like CardCheckbox – a click on a point or the circle never reaches the card's pan or tap (no drag, no selection).
// With a mouse a past due point switches done ↔ open (the date in the tooltip); future points do not react; at the touch the
// points are a display (Nachtragen there in the details' grid, W4). A point's target is 24 px high (R13-W2-B3: the pointer finds
// it above and below the drawn point) and as wide as its place (at most 14 px – seven of them share a narrow card). In the ghost (`place: 'face'`, inside CardView) it is the
// same drawing without any target. Geometry: core/layout/routineCard.ts (one source with the board's layout). Each instance reads
// its own face (routineView.ts): a check renders this card's rows only, never per drag or scroll frame.

import { Check, Flame, Repeat } from 'lucide-react-native';
import { memo, useCallback, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { dayLongLabel, weekdayLabel } from '@/core/domain/isoWeek';
import type { Id, IsoWeek } from '@/core/domain/types';
import { CARD_BORDER, CARD_CHECKBOX_HIT_MOUSE, CARD_CHECKBOX_RIGHT, CARD_CHECKBOX_SIZE, CARD_PAD_LEFT, SMALL_CHECKBOX_SIZE } from '@/core/layout/cardCheckbox';
import { DENSITY, type Density } from '@/core/layout/density';
import {
  ROUTINE_DOT_MAX,
  ROUTINE_DOT_PITCH_MAX,
  ROUTINE_DOTS_H,
  ROUTINE_FLAME_SIZE,
  ROUTINE_GOAL_TICK,
  ROUTINE_NUM_FONT,
  ROUTINE_NUM_GAP,
  ROUTINE_ROW_GAP,
  ROUTINE_SIGN_GAP,
  ROUTINE_SIGN_SIZE,
  ROUTINE_TODAY_H,
  repeatPlace,
  routineRowTextRight,
  type RoutineShape,
  routineTitleExtra,
} from '@/core/layout/routineCard';
import { formLevel } from '@/core/layout/secondLine';
import { dayLineForms, dotToggles, type RoutineSigns as SignsData, todayHeadForms } from '@/core/recurrence/face';
import type { WeekDot } from '@/core/recurrence/weekView';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Checkbox } from '@/ui/common/Checkbox';
import { controlSize } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';
import { monoTextWidth, uiTextWidth } from '@/ui/common/measureText';
import { selectRoutineSigns, useRoutineFace, useRoutineSigns } from '@/ui/state/routineView';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useLineLevel } from './lineRoom';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

const WEB = Platform.OS === 'web';
const HIDDEN = (WEB ? { 'aria-hidden': true } : {}) as object;
const WEB_POINTER = (WEB ? { cursor: 'pointer', userSelect: 'none' } : {}) as object;
/** Ring of an open or coming point: as thick as the circle's ring (Checkbox RING). */
const DOT_RING = 1.5;
/** A day without an occurrence: a small mark, so the seven places read as a row. */
const DOT_QUIET = 3;
/** Height of a point's target with the mouse (R13-W2-B3, WCAG 2.2 SC 2.5.8: 24 px); centred on the 12-px row. */
const DOT_HIT_H = 24;

/** Where the rows are drawn: over the board card (outer coordinates, interactive) or inside CardView (padding box, the ghost). */
export type RoutinePlace = 'card' | 'face';

const insetOf = (place: RoutinePlace) => (place === 'face' ? CARD_BORDER : 0);

/** Spoken state of a point. */
function dotWord(dot: WeekDot): string {
  switch (dot.state) {
    case 'done':
      return 'geschafft';
    case 'missed':
      return 'verpasst';
    case 'open':
      return 'heute offen';
    case 'upcoming':
      return 'kommt noch';
    case 'skipped':
      return 'ausgelassen';
    case 'paused':
      return 'pausiert';
    default:
      return 'nicht fällig';
  }
}

function DotFace({ dot, theme, size }: { dot: WeekDot; theme: Theme; size: number }) {
  const c = theme.c;
  switch (dot.state) {
    case 'done':
      return <View style={[styles.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.good }]} />;
    case 'missed':
      // grey, never red (W-E4 „Verpasst ist grau“)
      return <View style={[styles.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.muted }]} />;
    case 'open':
      return <View style={[styles.dot, { width: size, height: size, borderRadius: size / 2, borderWidth: DOT_RING, borderColor: c.ink2 }]} />;
    case 'upcoming':
      return <View style={[styles.dot, { width: size, height: size, borderRadius: size / 2, borderWidth: DOT_RING, borderColor: c.muted }]} />;
    case 'skipped':
      return <View style={[styles.dot, { width: size, height: DOT_RING, borderRadius: DOT_RING / 2, backgroundColor: c.muted }]} />;
    default:
      return <View style={[styles.dot, { width: DOT_QUIET, height: DOT_QUIET, borderRadius: DOT_QUIET / 2, backgroundColor: c.muted }]} />;
  }
}

interface RowsProps {
  seriesId: Id;
  week: IsoWeek;
  /** The card's title: the description of its controls (a screen reader tells the cards' circles apart). */
  title: string;
  shape: RoutineShape;
  theme: Theme;
  density: Density;
  place: RoutinePlace;
  /** Touch input: the points are a display, the circle's hit area 44 px. */
  touch?: boolean;
  /** r14-zz: the board's item – its text's width comes from the board's layout (lineRoom.ts); absent: the rows measure themselves. */
  boardId?: Id;
}

/** The today row's head and the line of an appointment series' days, at the size they are drawn (styles.todayHead, daysText). */
const headWidth = (text: string) => uiTextWidth(text, TYPE.chip - 1);
const daysWidth = (text: string) => uiTextWidth(text, TYPE.chip - 2);
const NO_FORMS: readonly string[] = [''];
/** Never „…“ in a day (r14-zz): what does not fit is left out before (formLevel). */
const NO_ELLIPSIS = (WEB ? { textOverflow: 'clip' } : null) as object | null;

function RoutineRowsImpl({ seriesId, week, title, shape, theme, density, place, touch = false, boardId }: RowsProps) {
  useRenderProbe('RoutineRows');
  const face = useRoutineFace(seriesId, week);
  const today = useAppStore((s) => s.today);
  const toggle = useAppStore((s) => s.toggleRecurringDay);
  const onToday = useCallback(() => void toggle(seriesId, today), [toggle, seriesId, today]);
  const inset = insetOf(place);
  const textRight = routineRowTextRight() - inset;
  // r14-zz (KE15): the today row's head and the days' line in the longest form that fits beside flame and goal – „nächster: morgen“ →
  // „nächster: Fr“ → „Fr“, never a cut day (core/recurrence/face todayHeadForms, dayLineForms)
  const rowSigns = shape.live && shape.rowSigns > 0;
  const signsW = useAppStore((s) => (rowSigns ? liveSignsWidth(selectRoutineSigns(s, seriesId), shape) : 0));
  const forms = face?.today ? todayHeadForms(face.today, today) : face?.days !== undefined ? dayLineForms(face.days, today) : NO_FORMS;
  const beside = face?.today ? signsW : shape.days ? ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP : 0;
  const rowsRef = useRef<View>(null);
  const { level, onLayout } = useLineLevel(
    { board: boardId === undefined ? undefined : { id: boardId, fallback: Number.POSITIVE_INFINITY, extra: routineTitleExtra(shape) }, ref: rowsRef, inset: textRight },
    `${forms.join('|')}|${beside}`,
    (w) => formLevel(forms, w - beside, face?.today ? headWidth : daysWidth),
    forms.length > 1,
  );
  if (!face || (!face.points && face.days === undefined)) return null;
  const m = DENSITY[density];
  const interactive = place === 'card';
  // r14-ks (E22): one place in every input mode – no grip beside the circle any more
  const circleRight = CARD_CHECKBOX_RIGHT - inset;
  const hit = controlSize(CARD_CHECKBOX_HIT_MOUSE, touch);
  const row = face.today;
  return (
    <View
      ref={rowsRef}
      onLayout={onLayout}
      style={[styles.rows, { left: CARD_BORDER + CARD_PAD_LEFT - inset, bottom: m.cardPaddingVertical - inset }]}
      {...(WEB && interactive ? ({ dataSet: { routinerows: `${seriesId}|${week}` } } as object) : null)}
    >
      {face.days !== undefined ? (
        // r13-kh1 (KH1-E1): `Repeat` stands on the calendar sign's axis left of it – the days' line keeps its reserve
        <View style={[styles.dotsRow, { height: ROUTINE_DOTS_H, paddingRight: textRight + (shape.days ? ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP : 0) }]}>
          <Text numberOfLines={1} ellipsizeMode="clip" style={[styles.daysText, NO_ELLIPSIS, { color: theme.c.ink2 }]} {...(WEB && interactive ? ({ dataSet: { routinedays: seriesId } } as object) : null)}>
            {forms[level] ?? face.days}
          </Text>
        </View>
      ) : null}
      {face.points ? (
      <View style={[styles.dotsRow, { height: ROUTINE_DOTS_H, paddingRight: textRight }]}>
        {face.dots.map((dot) => {
          const can = interactive && !touch && dotToggles(dot, today);
          // r13-w5 (W5 requirement 4): a day moved in the calendar keeps its point here – „verschoben auf Do“ in its tooltip
          const moved = dot.movedTo ? `verschoben auf ${weekdayLabel(dot.movedTo)}` : '';
          const label = `${dayLongLabel(dot.date)}: ${dotWord(dot)}${moved ? `, ${moved}` : ''}`;
          const marks = { dot: dot.date, dotstate: dot.state, ...(dot.movedTo ? { dotmoved: dot.movedTo } : null) };
          if (!can) {
            return (
              <View
                key={dot.date}
                // the web's tooltip of a moved point that takes no click (the DOM attribute; nothing else changes)
                ref={WEB && interactive && moved ? (el: unknown) => setTitle(el, `${dayLongLabel(dot.date)}: ${moved}`) : undefined}
                style={[styles.dotSlot, styles.inert]}
                {...HIDDEN}
                {...(WEB && interactive ? ({ dataSet: marks } as object) : null)}
              >
                <DotFace dot={dot} theme={theme} size={ROUTINE_DOT_MAX} />
              </View>
            );
          }
          return (
            <Pressable
              key={dot.date}
              // a moved day is checked where it lies now (its key picks it among the occurrences there)
              onPress={() => void (dot.movedTo ? toggle(seriesId, dot.movedTo, true, dot.date) : toggle(seriesId, dot.date))}
              // the date and what a click does in the tooltip (web: the DOM attribute, set when the pointer comes)
              onHoverIn={WEB ? (e: { currentTarget?: unknown }) => setTitle(e.currentTarget, `${label} – ${dot.state === 'done' ? 'Klick: wieder offen' : 'Klick: nachtragen'}`) : undefined}
              accessibilityRole="checkbox"
              accessibilityLabel={label}
              accessibilityState={{ checked: dot.state === 'done' }}
              {...(WEB ? ({ 'aria-checked': dot.state === 'done', tabIndex: -1, dataSet: { ...marks, dotfor: seriesId } } as object) : null)}
              style={[styles.dotSlot, styles.dotHit, WEB_POINTER]}
            >
              {({ hovered }: HoverState) => (
                <View style={[styles.dotFace, hovered ? { backgroundColor: theme.c.controlHover } : null]}>
                  <DotFace dot={dot} theme={theme} size={ROUTINE_DOT_MAX} />
                </View>
              )}
            </Pressable>
          );
        })}
        {/* another week that is done: the filled circle as a display (W2 requirement 2), small in the points' row */}
        {!row && face.weekDone ? (
          <View style={[styles.weekDone, { right: circleRight + (CARD_CHECKBOX_SIZE - SMALL_CHECKBOX_SIZE) / 2 }]}>
            <Checkbox checked theme={theme} size={SMALL_CHECKBOX_SIZE} />
          </View>
        ) : null}
      </View>
      ) : null}
      {row ? (
        <View style={[styles.todayRow, { marginTop: ROUTINE_ROW_GAP[density].today, height: ROUTINE_TODAY_H, paddingRight: textRight }]}>
          {/* the head always, the pattern after it only while it fits: else it wraps into the hidden second line */}
          <View style={styles.todayText} {...(WEB && interactive ? ({ dataSet: { routinetoday: seriesId, todaylabel: row.label } } as object) : null)}>
            {forms[level] ? (
              <Text numberOfLines={1} ellipsizeMode="clip" style={[styles.todayHead, NO_ELLIPSIS, { color: theme.c.ink2 }]}>
                {forms[level]}
              </Text>
            ) : null}
            {row.kind === 'check' && row.tail && level === 0 ? (
              <Text numberOfLines={1} style={[styles.todayTail, { color: theme.c.ink2 }]}>
                {` · ${row.tail}`}
              </Text>
            ) : null}
          </View>
          {shape.live && shape.rowSigns > 0 ? <RoutineLiveSigns seriesId={seriesId} shape={shape} theme={theme} /> : null}
          {row.kind === 'check' ? (
            <View style={[styles.circle, { right: circleRight - (hit - CARD_CHECKBOX_SIZE) / 2, top: (ROUTINE_TODAY_H - hit) / 2, width: hit, height: hit }]}>
              {interactive ? (
                <Checkbox checked={row.done} theme={theme} size={CARD_CHECKBOX_SIZE} onToggle={onToday} hitStyle={styles.fill} description={`${title}, heute`} dataSet={{ routinecheck: seriesId }} touchAction="pan-y" />
              ) : (
                <Checkbox checked={row.done} theme={theme} size={CARD_CHECKBOX_SIZE} hitStyle={styles.fill} />
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function setTitle(target: unknown, text: string): void {
  const el = target as { title?: string } | null;
  if (el && typeof el === 'object') el.title = text;
}

export const RoutineRows = memo(RoutineRowsImpl);

interface SignsProps {
  seriesId: Id;
  shape: RoutineShape;
  theme: Theme;
  density: Density;
  place: RoutinePlace;
}

/** The gap before flame and goal: a wider one keeps „7“ and „22/30“ apart (two numbers side by side). */
const LIVE_SIGN_GAP = ROUTINE_SIGN_GAP + 2;
/** Rounding of the row that holds the signs: they wrap away as a whole when a fraction of a pixel is missing. */
const LIVE_SIGNS_AIR = 1;

/** The width flame and goal take as they are drawn now (r14-zz; the today row and the meta line alike), 0 = none. */
export function liveSignsWidth(signs: SignsData, shape: Pick<RoutineShape, 'flame' | 'goalChars'>): number {
  const num = (text: string) => monoTextWidth(text, ROUTINE_NUM_FONT);
  let w = 0;
  if (shape.flame && signs.streak !== undefined) w += LIVE_SIGN_GAP + ROUTINE_FLAME_SIZE + ROUTINE_NUM_GAP + num(String(signs.streak));
  if (shape.goalChars > 0 && signs.goal) w += LIVE_SIGN_GAP + num(`${signs.goal.done}/${signs.goal.target}`) + (signs.goal.reached ? ROUTINE_NUM_GAP + ROUTINE_GOAL_TICK : 0);
  return w > 0 ? w + LIVE_SIGNS_AIR : 0;
}

/**
 * The live part of the signs (the current week's card): flame and goal from the series' stats, left to right – in the today row
 * of a routine with points (before the circle), else at the right end of the meta line (CardView, R13-W2-B6). They take what they
 * show: the row's height is fixed, a new number changes only this card's row, and the text beside keeps more room on a narrow card.
 */
function RoutineLiveSignsImpl({ seriesId, shape, theme, fit }: { seriesId: Id; shape: RoutineShape; theme: Theme; fit?: number }) {
  useRenderProbe('RoutineSigns');
  const signs = useRoutineSigns(seriesId);
  const goal = signs.goal;
  const goalText = goal ? `${goal.done}/${goal.target}` : '';
  const spoken = [signs.streak !== undefined ? `Serie ${signs.streak}` : '', goal ? `Ziel ${goal.done} von ${goal.target}${goal.reached ? ', erreicht' : goal.expired ? ', vorbei' : ''}` : ''].filter(Boolean).join(', ');
  const gap = { marginLeft: LIVE_SIGN_GAP };
  if (fit !== undefined) {
    // the meta line (R13-W2-B9): never past the text area's right edge; short of room they give way in steps without a
    // measurement – the parent (CardView's metaSigns) wraps the goal's tick into its hidden second line first, then this box
    // wraps the flame into its own; the goal stays, at worst cut at the text area
    return (
      <>
        <View style={[styles.fitMain, { height: fit }]}>
          {shape.goalChars > 0 && goal ? (
            <View style={[styles.signBox, styles.signGive, gap]} {...(WEB ? ({ dataSet: { routinegoal: goalText } } as object) : null)}>
              <Text numberOfLines={1} style={[styles.num, styles.signGive, { color: theme.c.ink2 }]}>
                {goalText}
              </Text>
            </View>
          ) : null}
          {shape.flame && signs.streak !== undefined ? (
            <View style={[styles.signBox, styles.signFixed, gap]} {...(WEB ? ({ dataSet: { routineflame: String(signs.streak) } } as object) : null)}>
              <Flame size={ROUTINE_FLAME_SIZE} color={theme.c.muted} strokeWidth={1.75} absoluteStrokeWidth />
              <Text style={[styles.num, { color: theme.c.ink2, marginLeft: ROUTINE_NUM_GAP }]}>{signs.streak}</Text>
            </View>
          ) : null}
        </View>
        {shape.goalChars > 0 && goal?.reached ? (
          <View style={[styles.signBox, styles.signFixed, { height: fit, marginLeft: ROUTINE_NUM_GAP }]} {...(WEB ? ({ dataSet: { routinegoaltick: '' } } as object) : null)}>
            <Check size={ROUTINE_GOAL_TICK} color={theme.c.good} strokeWidth={2.5} />
          </View>
        ) : null}
        {spoken ? <Text style={styles.srOnly}>{spoken}</Text> : null}
      </>
    );
  }
  return (
    <>
      {shape.flame && signs.streak !== undefined ? (
        <View style={[styles.signBox, styles.signFixed, gap]} {...(WEB ? ({ dataSet: { routineflame: String(signs.streak) } } as object) : null)}>
          <Flame size={ROUTINE_FLAME_SIZE} color={theme.c.muted} strokeWidth={1.75} absoluteStrokeWidth />
          <Text style={[styles.num, { color: theme.c.ink2, marginLeft: ROUTINE_NUM_GAP }]}>{signs.streak}</Text>
        </View>
      ) : null}
      {shape.goalChars > 0 && goal ? (
        <View style={[styles.signBox, styles.signFixed, gap]} {...(WEB ? ({ dataSet: { routinegoal: goalText } } as object) : null)}>
          <Text style={[styles.num, { color: theme.c.ink2 }]}>{goalText}</Text>
          {goal.reached ? <Check size={ROUTINE_GOAL_TICK} color={theme.c.good} strokeWidth={2.5} style={{ marginLeft: ROUTINE_NUM_GAP }} /> : null}
        </View>
      ) : null}
      {spoken ? <Text style={styles.srOnly}>{spoken}</Text> : null}
    </>
  );
}

export const RoutineLiveSigns = memo(RoutineLiveSignsImpl);

/**
 * `Repeat` on the axis of its sign (r13-kh1, KH1-E1; core/layout/routineCard repeatPlace): without points and in an appointment
 * series left of the circle or the calendar sign on the card's middle, with points in the circle's column on the head's middle. A
 * column over that span centres it by flex layout – the card's height alone decides, no measurement, no render per frame. Never a
 * target (a press goes to the card beneath); the reserves beside it are the shape's and repeatReserves'. Web: `data-routinesigns`
 * on the glyph's box.
 */
function RoutineSignsImpl({ seriesId, shape, theme, density, place }: SignsProps) {
  const inset = insetOf(place);
  const p = repeatPlace(shape, density);
  return (
    <View style={[styles.signs, { top: p.top - inset, bottom: p.bottom - inset, right: p.right - inset, width: p.width }]}>
      <View style={[styles.signGlyph, { width: p.width }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" {...HIDDEN} {...(WEB ? ({ dataSet: { routinesigns: seriesId } } as object) : null)}>
        <Repeat size={ROUTINE_SIGN_SIZE} color={theme.c.muted} strokeWidth={1.5} absoluteStrokeWidth />
      </View>
    </View>
  );
}

export const RoutineSigns = memo(RoutineSignsImpl);

const styles = StyleSheet.create({
  // the rows at the bottom of the content box, over the card's right part up to its outer right edge
  rows: { position: 'absolute', right: 0, pointerEvents: 'box-none' },
  dotsRow: { flexDirection: 'row', alignItems: 'center', pointerEvents: 'box-none' },
  // seven places, never wider than the pitch; on narrow cards they share the width
  dotSlot: { flexGrow: 1, flexShrink: 1, flexBasis: 0, maxWidth: ROUTINE_DOT_PITCH_MAX, height: ROUTINE_DOTS_H, alignItems: 'center', justifyContent: 'center' },
  // the mouse's target: 24 px high, centred on the row (it reaches into the gaps above and below, never the circle)
  dotHit: { height: DOT_HIT_H },
  dotFace: { alignSelf: 'stretch', height: ROUTINE_DOTS_H, borderRadius: ROUTINE_DOTS_H / 2, alignItems: 'center', justifyContent: 'center' },
  daysText: { flexShrink: 0, fontFamily: FONT.ui, fontSize: TYPE.chip - 2, lineHeight: ROUTINE_DOTS_H, pointerEvents: 'none' },
  dot: {},
  inert: { pointerEvents: 'none' },
  weekDone: { position: 'absolute', top: (ROUTINE_DOTS_H - SMALL_CHECKBOX_SIZE) / 2, pointerEvents: 'none' },
  todayRow: { flexDirection: 'row', alignItems: 'center', pointerEvents: 'box-none' },
  // one line high: what does not fit wraps into the second line, which the row hides
  todayText: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: ROUTINE_TODAY_H, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', pointerEvents: 'none' },
  todayHead: { flexShrink: 0, fontFamily: FONT.ui, fontSize: TYPE.chip - 1, lineHeight: ROUTINE_TODAY_H },
  todayTail: { flexShrink: 0, fontFamily: FONT.ui, fontSize: TYPE.chip - 1, lineHeight: ROUTINE_TODAY_H },
  signFixed: { flexShrink: 0 },
  // R13-W2-B9: the goal gives way only when nothing else is left (cut at the text area); flame and goal in one line, right to
  // left, the flame wrapping into the hidden second line first
  signGive: { flexShrink: 1, minWidth: 0 },
  fitMain: { flexDirection: 'row-reverse', flexWrap: 'wrap', flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  circle: { position: 'absolute', pointerEvents: 'box-none' },
  fill: { width: '100%', height: '100%' },
  // r13-kh1: a column over the sign's span (repeatPlace); the glyph's box in its vertical middle
  signs: { position: 'absolute', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  signGlyph: { height: ROUTINE_SIGN_SIZE, alignItems: 'center', justifyContent: 'center' },
  signBox: { height: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  num: { fontFamily: FONT.mono, fontSize: ROUTINE_NUM_FONT, lineHeight: ROUTINE_NUM_FONT + 3, fontVariant: ['tabular-nums'] },
  // read by screen readers, not drawn (RN-Web keeps it in the accessibility tree)
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
});
