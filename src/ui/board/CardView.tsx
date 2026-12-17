// Das Kasterl als reine Darstellung (Plan §7.4): Soft-Füllung + 3-px-Streifen + Hairline + Meta-Zeile + runder Zustandspunkt.
// r12s/p04 (N038 Punkt 1): the round checkbox is always there, at the right in the vertical middle of the card (r12fs/fs7,
// N056 Punkt 1); the board and phone card draw an interactive one over the card (externalCheckbox, Card/CardCheckbox), the
// drag ghost shows this decorative one at the same place – no jump on lifting.
// r13-u6 (U-E10): an appointment shows the quiet calendar sign there instead (EventMark, the same box), is named „Termin“ for
// assistive tech and, on a past day, reads quieter: its title in ink2 like a done task's, without the strike (BM-10).
// r13-w2 (W2 requirements 2 and 5): the week item of a routine (`routine`) carries the quiet `Repeat` and, with points, the rows
// below the title (RoutineRows.tsx); the title keeps the reserve of `Repeat`. Without points, flame and goal stand at the right end
// of the meta line (R13-W2-B6). The board card draws the rows itself over the card (interactive, `externalCheckbox`), the ghost
// here as a plain drawing. r13-kh1 (KH1-E1): `Repeat` stands on the axis of its sign (routineCard repeatPlace) – a meta line or
// note line it touches keeps its reserve (repeatReserves); KH1-E3: in a layout with a rest height (`restLayout`) a card without
// extra rows shows title and meta line in the vertical middle of any room the rest height gives it.
// r13-g32 (G32-E2): with „Kurznotizen im Kasterl“ on (src/ui/state/cardNotesPref.ts) a card with a short note shows one line of it
// right below the title (CardNoteLine) instead of G31's sign; its height is the layout's fixed addition (core/layout/cardNote).
// r13-g19 (G19-E1): the fill is the column colour in the shade of the shown category (LabelTag.tsx useShownShade; the tone without one unchanged);
// the stripe stays the column colour, symbol and name stay small in the meta line.
// r14-gp (E35, N265): the corner dots top right (GripDots, `dotsOpacity` from the caller: the board's card by input and hover,
// the ghost as at rest) – in the padding, no width taken; none on the phone, the pinboard, the landing place.
// r14-ma1 (1a, N283): the ring of a chosen card is one outline (selectionSign.tsx); the strong left edge of a card chosen
// together with others is a layer of its own over the card (CardChoiceEdge), never on the ghost or the landing place.
// r14-zz (KE15): what stands in the meta line at the width it has is reckoned before (core/layout/secondLine, lineRoom.ts) – each part
// whole or not at all; the strike of a done title ends at each line's last letter (struckText.ts).
// r14-tp3 (TP-E13): the day plan's card – `bareMeta` (no day, time or range, „seit Mo“ stays) and `pinboard` (its quiet sign).
// Zustände: Ruhe · Hover · Gehoben (Ghost; Tastatur-Drag am Platz) · Platzhalter · Ausgewählt · Erledigt. Den Tastaturfokus zeigt im
// Web der globale :focus-visible-Ring (src/app/_layout.tsx), nicht das Kasterl – ein Mausklick zeichnet so keinen Ring.
// Wird vom Board (mit Geste), vom Mobile-Board und vom Ghost-Layer (ohne Geste) verwendet.

import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, type StyleProp, StyleSheet, type TextStyle, View, type ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { shownDone } from '@/core/domain/doneFilter';
import { estimateSpoken, estimateText } from '@/core/domain/duration';
import { isEvent } from '@/core/domain/itemKind';
import { NO_SHADE } from '@/core/domain/labels';
import { NBSP } from '@/core/domain/isoWeek';
import { dayPlanMetaParts, metaLabel, metaParts } from '@/core/domain/placement';
import { plural } from '@/core/domain/plural';
import { NOTE_SIGN_SPOKEN } from '@/core/domain/shortNote';
import type { CategoryColorKey, Id, IsoDate, IsoWeek, Item, Label, TimeRange, Weekday } from '@/core/domain/types';
import { CARD_BORDER, CARD_CHECKBOX_SIZE, CARD_PAD_LEFT, CARD_PAD_RIGHT, cardBodyReserve, cardCheckboxGeometry, cardGripDots, CHECKBOX_TEXT_GAP } from '@/core/layout/cardCheckbox';
import { DENSITY, type Density } from '@/core/layout/density';
import { hasMetaLine } from '@/core/layout/metaLine';
import { repeatReserves, routineExtraHeight, type RoutineShape, routineTitleExtra } from '@/core/layout/routineCard';
import { type CardLine, cardLineAt, type CardLineFacts, cardLineLevel, cardLineText } from '@/core/layout/secondLine';
import { ROUTINE_NOTE_TEXT, type RoutineNote } from '@/core/recurrence/face';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Checkbox } from '@/ui/common/Checkbox';
import { DOC_CLIP_SIZE, DocClip, docClipWidth } from '@/ui/common/DocClip';
import { DurationSign } from '@/ui/common/DurationSign';
import { EVENT_MARK_LABEL, EventMark, usePastEvent } from '@/ui/common/EventMark';
import { GripDots } from '@/ui/common/GripDots';
import { LABEL_GLYPH_SIZE, labelNameLeast, LabelTag, LandLabel, shadeDataSet, useShownLabel, useShownShade } from '@/ui/common/LabelTag';
import { NoteSign } from '@/ui/common/NoteSign';
import { PINBOARD_SIGN_SIZE, PinboardSign, pinboardSpoken } from '@/ui/common/PinboardSign';
import { selectionRing } from '@/ui/common/selectionSign';
import { struckStyle } from '@/ui/common/struckText';
import type { TitleFace } from '@/ui/common/measureText';
import { useShownText } from '@/ui/common/useShownText';
import { useAppStore } from '@/ui/state/appStore';
import { useCardNoteFace } from '@/ui/state/cardNotesPref';
import { selectRoutineSigns, useRoutineNote } from '@/ui/state/routineView';
import { useShownNoteKind } from '@/ui/state/seriesNotes';
import { useStageNext } from '@/ui/state/stageView';
import { useNearToday } from '@/ui/state/useToday';
import { FONT, RADIUS, TYPE } from '@/ui/theme/tokens';

import { CardNoteLine } from './CardNoteLine';
import { type LineWidth, META_MEASURE, useLineLevel } from './lineRoom';
import { liveSignsWidth, RoutineLiveSigns, RoutineRows, RoutineSigns } from './RoutineRows';
import type { Theme } from '@/ui/theme/useTheme';

// Frame, paddings, the checkbox and the title width live in core/layout/cardCheckbox.ts: the board measures titles with the same
// numbers (cardTextWidth), otherwise it would spring after loading (Runde 11 D9). r14-ks (E22, N236): no grip and no dots in
// any input mode – the whole card is dragged (mouse from 4 px, natively and in the mobile web after the hold), the title runs up to
// the checkbox everywhere.
const BODY_RESERVE = cardBodyReserve();
/** The gap between the meta line's parts (label, text, signs), px. */
const META_GAP = 8;
/**
 * r14-zz: what does not fit while the card glides to a new width is cut this far right of the text area (the circle stands 6 px off) –
 * at rest nothing reaches the edge (core/layout/secondLine), so no glyph's last pixel is cut either.
 */
const META_CLIP_AIR = 4;
/** R14-ZZ-G4: a sign at the line's end may reach so far to the circle – 4 px stay between them (the calendar's BLOCK_SIGN_AIR). */
const META_SIGN_AIR = CHECKBOX_TEXT_GAP - 4;
/** R13-N209-1: the date's own separator before an estimate after text (no-break spaces: a line's end never drops them). */
const META_SEPARATOR = ' · ';

/**
 * Web: so lange nach der letzten Änderung (Breite, Titel) gilt die Titelhöhe als ruhend und wird gemessen. Ein onLayout am Titel
 * feuerte während der Breitenfeder jedes Kasterls in jedem Frame (gemessen: 1253 ResizeObserver-Einträge je Öffnen der
 * Details-Leiste, je einer mit erzwungenem Layout) – das war das Ruckeln. Die Messung gilt zudem nur für die Zielbreite.
 */
const TITLE_SETTLE_MS = 380;
/** Web: `data-cardtitle` on the title text (cardTap reads the character a tap hits, r12s/p10). */
const TITLE_MARK = (Platform.OS === 'web' ? { dataSet: { cardtitle: '1' } } : {}) as object;

interface CardTitleProps {
  titleRef: RefObject<Text | null>;
  style: StyleProp<TextStyle>;
  /** Natively: the drawn lines (onTextLayout) correct the layout's count. */
  onLines?: (lines: number) => void;
}

/** The card's title text (r13-si1: `text` as drawn – soft hyphens only for the view, the assistive name keeps the title). */
function CardTitleText({ titleRef, text, style, onLines, onLayout }: CardTitleProps & { text: string; onLayout?: (e: LayoutChangeEvent) => void }) {
  return (
    <Text
      ref={titleRef}
      selectable={false}
      // web: the title's text node – a tap reads the character under the pointer from it (r12s/p10, the double click's word)
      {...TITLE_MARK}
      onTextLayout={onLines ? (e) => onLines(e.nativeEvent.lines.length) : undefined}
      // Web (kein onTextLayout in RN-Web): die gerenderte Titelhöhe ergibt die echte Zeilenzahl – korrigiert die Canvas-Schätzung
      // (Plan §5.4); gemessen wird einmal nach dem Ruhen (Effekt in CardView), nicht über onLayout je Frame
      onLayout={onLayout}
      style={style}
    >
      {text}
    </Text>
  );
}

/** The title where no board measured it (phone, drag ghost, gap, pinboard): its break points from its own text width (useShownText). */
function MeasuredCardTitle({ titleRef, title, face, style, onLines }: CardTitleProps & { title: string; face: TitleFace }) {
  const { shown, onLayout } = useShownText(title, face, titleRef);
  return <CardTitleText titleRef={titleRef} text={shown} style={style} onLines={onLines} onLayout={onLayout} />;
}

/** The week item of a routine as the card shows it (r13-w2): its series, the week of its row, its shape (routineCard.ts). */
export interface CardRoutine {
  seriesId: Id;
  week: IsoWeek;
  shape: RoutineShape;
}

export interface CardViewProps {
  item: Item;
  /** r13-g21 (G21-E2): an open task of this earlier day standing in „Heute“ – the meta line reads „seit Mo“ instead of its day. */
  since?: Weekday;
  colorKey: CategoryColorKey;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  /** Ghost im Drag-Layer: ohne eigenen Schatten (den zeichnet der Layer animiert darunter). */
  lifted?: boolean;
  /**
   * Tastatur-Drag am Platz (Board, appStore.keyboardLift): Lift-Schatten und Akzent-Rahmen, keine Neigung und kein
   * Skalieren – das Kasterl bleibt in der Matrix, die Pfeile verschieben es von Zelle zu Zelle.
   */
  keyboardLifted?: boolean;
  selected?: boolean;
  hovered?: boolean;
  placeholder?: boolean;
  columnName?: string;
  onTextLayout?: (lines: number) => void;
  /**
   * r13-si1 (SI-E1): the title as drawn – the board's card passes the text its height was measured with (soft hyphens in a word
   * that does not fit a line alone, shownTitles.ts). Absent (phone, ghost, gap, pinboard): the view finds it from its own text width
   * (useShownText) in `titleFace`.
   */
  shownTitle?: string;
  /** r14-kt (R14-KT-B2): 'pinboard' – its title has no syllables and breaks after the dots of an address. Absent = 'card'. */
  titleFace?: TitleFace;
  /**
   * Board im Web: ein fokussierbarer Wrapper (Pressable mit data-itemid) trägt Rolle und Label. Die Wurzel ist dann
   * weder zugänglich noch fokussierbar – genau EIN Tab-Halt je Kasterl, und ein Klick fokussiert den Wrapper.
   */
  a11yOnWrapper?: boolean;
  /** Titel wird gerade direkt im Kasterl bearbeitet: dieses Feld steht an der Stelle des Titels (gleiche Schrift). */
  titleEditor?: ReactNode;
  /** r14-tz: that field no longer writes, a lift holds it for its pointer (Card `held`) – the content stands as at rest. */
  titleHeld?: boolean;
  /**
   * The caller draws the interactive checkbox over the card (Card, MobileCard): not inside the card's button – an interactive
   * control inside a <button> is invalid HTML and invisible to screen readers. The view then only keeps its room free.
   */
  externalCheckbox?: boolean;
  /** r13-w2: the week item of a routine – signs in the title line, with points the rows below (the ghost draws them here). */
  routine?: CardRoutine;
  /**
   * R13-U11-B1: the board's landing place (with `placeholder`) of a card whose stored label is bound to a column – the label shows
   * only while the place stands in that column (`at`, written by the drag on each target change; no render per target).
   */
  landLabel?: { label: Label; at: SharedValue<string> };
  /**
   * r13-g31 (G31-E3): the card shows the sign of its short note (and has its meta line for it); false on the pinboard, which has
   * its own surface for notes. Absent = true. r13-g32: with „Kurznotizen im Kasterl“ on the card shows the note's line below its
   * title instead (CardNoteLine); false shows neither.
   */
  noteSign?: boolean;
  /**
   * r13-g19 (G19-E1): the fill in the shade of the category the card shows (board, phone, drag ghost). false on the pinboard's
   * item card – it keeps the tone without a category (G19-E1: „nicht für Pinnwand-Karten“). Absent = true.
   */
  shaded?: boolean;
  /**
   * r13-kh1 (KH1-E3): the card stands in a layout with a rest height (core/layout/restHeight; the board's, shownTitles.ts) –
   * without the rows of a routine and the note's line its title and meta line stand together in the vertical middle of the room
   * the rest height gives above them: two growing spacers (flex, no measurement, no flag per card – R13-F1S-B1); where the place is
   * not taller than the content they are 0 and the content stands at the top as elsewhere (also while a place grows: the new line
   * at the foot). With extra rows the title stays at the top and the rows at the foot. Absent = false (the phone). r14-bf (P12): the
   * pinboard's item card, as high as its kind's least height, takes it too.
   */
  restLayout?: boolean;
  /** r14-bf (P11): the edge's tone at rest (the pinboard's item card in Lite); absent = `border`. */
  edge?: string;
  /**
   * r13-kh1 (KH1-E1): the title's lines as the board's layout counted them – a line `Repeat` touches keeps its reserve
   * (repeatReserves). Absent: the view counts the lines it draws (the phone, its ghost), for a routine card without points only.
   */
  titleLines?: number;
  /**
   * r14-gp (E35): the corner dots' opacity (gripDotsOpacity: the board's card by its input and hover, the ghost as at rest); absent
   * or null = none (the phone, the pinboard's item card). A primitive – only a change of hover or input renders the card.
   */
  dotsOpacity?: number | null;
  /**
   * r14-zz: the card (or its ghost) takes the width of its second line from the board's layout (lineRoom.ts); the value is the title
   * width before the first layout. Absent: the view measures its body (the phone), or `lineRoom` says it.
   */
  boardWidth?: number;
  /** r14-zz: the width of the text area where it is known (the pinboard's card). */
  lineRoom?: number;
  /** r14-tp3: the meta line of the day plan (placement dayPlanMetaParts) – its timeline shows day and time. Absent = as before. */
  bareMeta?: boolean;
  /** r14-tp3: the pinboard the item lies on – its sign after the paperclip (PinboardSign). Absent = none, as before. */
  pinboard?: string;
}

/**
 * Vorlese-Text des Kasterls: Titel, Meta-Zeile, Spalte; with documents their number (r12c/p16b1: „2 Dokumente“); an appointment
 * says so (r13-u6: its sign is hidden from assistive tech); with a short note it ends with „, mit Kurznotiz“ (r13-g31, G31-E2).
 * r13-g21 (G21-E2): in „Heute“ an open task of an earlier day says „, seit Montag“ instead of its day (`since`).
 * r13-kb2 (KB2-E2): the week item of a routine in a week skipped as a whole or after the end ends with „, diese Woche
 * ausgelassen“ / „, beendet“ (`weekNote`) – also where the card has no meta line to show it. r14-gf9 (N220): with `today` (from
 * useNearToday) today and tomorrow are said as shown – „heute · 09:00–10:00“.
 */
export function cardA11yLabel(item: Item, timeRanges: readonly TimeRange[], columnName?: string, docCount = 0, labelName?: string, noted = false, since?: Weekday, weekNote?: RoutineNote, today?: IsoDate): string {
  const meta = metaLabel(item, timeRanges, false, since, true, today);
  const docs = docCount > 0 ? `, ${plural(docCount, 'Dokument', 'Dokumente')}` : '';
  const kind = isEvent(item) ? `, ${EVENT_MARK_LABEL}` : '';
  // r13-u11: the label after the title (its symbol is hidden from assistive tech)
  const label = labelName ? `, Kategorie ${labelName}` : '';
  const note = noted ? `, ${NOTE_SIGN_SPOKEN}` : '';
  const week = weekNote ? `, ${ROUTINE_NOTE_TEXT[weekNote]}` : '';
  return `${item.title}${kind}${label}${meta ? `, ${meta}` : ''}${estimateSpoken(item)}${columnName ? `, ${columnName}` : ''}${docs}${note}${week}`;
}

/** The number of documents of an item (r12c/p16b1 requirement 2): a primitive from docCountByItem – a link renders only its card. */
export function useDocCount(itemId: Id): number {
  return useAppStore((s) => s.docCountByItem.get(itemId) ?? 0);
}

const TIME_RE = /(\d{2}:\d{2}(?:–\d{2}:\d{2})?)/;

/**
 * Meta-Zeile: nur die Uhrzeit in Mono mit tabellarischen Ziffern, der Rest in der UI-Schrift (Plan §7.4).
 * r13-gk1 (N187 R9, SPEZ §8.1 b): the mono span in an Inter line made the line 17 px instead of `lineHeight` 16 (the browser rounds
 * each font's ascent and descent; on the baseline the span's box reached past the line's) – the open title field above lost that
 * px and drew a scroll bar. On the web the span takes the line's height and its top (`vertical-align: top`, the baselines of both
 * fonts then differ by < 0.1 px), and the line keeps its height as a fixed box.
 */
function MetaText({ meta, color, style, lineHeight }: { meta: string; color: string; style: object; lineHeight: number }) {
  const parts = meta.split(TIME_RE);
  const time = { fontFamily: FONT.mono, fontVariant: ['tabular-nums'], ...(Platform.OS === 'web' ? { lineHeight, verticalAlign: 'top' } : null) } as TextStyle;
  return (
    <Text numberOfLines={1} ellipsizeMode="clip" style={[style, NO_ELLIPSIS, { fontFamily: FONT.ui, color, lineHeight, height: lineHeight }]}>
      {parts.map((p, i) => (TIME_RE.test(p) ? <Text key={i} style={time}>{p}</Text> : p))}
    </Text>
  );
}

/** The meta line's spaces as no-break spaces: at the end or the start of a part's own box a plain space would collapse. */
const keepSpaces = (s: string) => s.replace(/ /g, NBSP);

/** No „…“ in a meta line's text, not even while its card glides to a new width (natively `ellipsizeMode` clip). */
const NO_ELLIPSIS = (Platform.OS === 'web' ? { textOverflow: 'clip' } : null) as TextStyle | null;

/** Web: the parts of MetaLineText for the specs (which part stands in the line). */
const metaPartMark = (part: 'day' | 'weekday' | 'start' | 'end' | 'after') => (Platform.OS === 'web' ? { dataSet: { metapart: part } } : {}) as object;
const META_TIME_MARK = (Platform.OS === 'web' ? { dataSet: { metatime: '1' } } : {}) as object;

/**
 * r14-gf9 (Auftrag GF9 requirement 5, Systemanalyse Überläufe 2: „Fr 12:1…“, „Di 09:00–10:…“): the text of a meta line, its parts
 * drawn apart where it has a clock time. r14-zz (KE15): which parts stand is reckoned before (core/layout/secondLine cardLine, from the
 * width the line has) – the label's name gives way first, then the estimate, the range or the end, then a word turns into its weekday –
 * and every part that stands is drawn whole, as wide as it is (no box of a reckoned width: natively the mono digits are a little wider
 * than reckoned, „morgen · 12:…“, NATIV-3). Until r14-zz wrapping boxes hid what did not fit.
 */
function MetaLineText({ line, color, lineHeight, style }: { line: CardLine; color: string; lineHeight: number; style?: StyleProp<ViewStyle> }) {
  if (line.start === undefined) return <MetaText meta={cardLineText(line)} color={color} lineHeight={lineHeight} style={[styles.meta, styles.metaPart, style]} />;
  const box = { color, lineHeight, height: lineHeight };
  const ui = [styles.meta, styles.metaPart, NO_ELLIPSIS, box, { fontFamily: FONT.ui }];
  const mono = [styles.meta, styles.metaPart, NO_ELLIPSIS, box, { fontFamily: FONT.mono, fontVariant: ['tabular-nums'] } as TextStyle];
  const part = (name: 'day' | 'weekday' | 'start' | 'end' | 'after', text: string, face: StyleProp<TextStyle>) => (
    <Text numberOfLines={1} ellipsizeMode="clip" style={face} {...metaPartMark(name)}>
      {text}
    </Text>
  );
  return (
    <View style={[styles.metaTime, style, { height: lineHeight }]} {...META_TIME_MARK}>
      {line.day ? part(line.short ? 'weekday' : 'day', keepSpaces(line.day), ui) : null}
      {part('start', line.start, mono)}
      {line.end ? part('end', line.end, mono) : null}
      {line.after ? part('after', keepSpaces(line.after), ui) : null}
    </View>
  );
}

/**
 * Decorative checkbox inside the card's padding box (absolute children start inside the 1-px border): a column over the full
 * height centres the circle as CardCheckbox does over the card – the ghost's circle stands where the card's stood.
 */
function CardCheckboxMark({ itemId, done, event, theme, density }: { itemId: Id; done: boolean; event: boolean; theme: Theme; density: Density }) {
  // r13-u8: an open task of a project column – the ghost shows the arrow as the card did
  const next = useStageNext(itemId);
  const { visual } = cardCheckboxGeometry(density, CARD_CHECKBOX_SIZE);
  const column = [styles.markColumn, { right: visual.right - CARD_BORDER, width: visual.size }];
  // an appointment (r13-u6): the calendar sign in the circle's place
  if (event) {
    return (
      <View style={[column, styles.inert]}>
        <EventMark theme={theme} size={visual.size} />
      </View>
    );
  }
  return <Checkbox checked={done} theme={theme} size={visual.size} hitStyle={column} advance={next === null ? undefined : STAGE_FACE} />;
}

/** The arrow's face without a press (the ghost is decorative). */
const STAGE_FACE = { label: '' };

export function CardView({ item, since, colorKey, timeRanges, theme, density, lifted, keyboardLifted, selected, hovered, placeholder, columnName, onTextLayout, shownTitle, titleFace = 'card', a11yOnWrapper, titleEditor, titleHeld = false, externalCheckbox, routine, landLabel, noteSign = true, shaded = true, restLayout = false, edge, titleLines, dotsOpacity, boardWidth, lineRoom, bareMeta = false, pinboard }: CardViewProps) {
  // r13-g19: counted in the general window only (a label's shade changes: only the cards that show it render, spec
  // kategorie-abstufung); the drag windows keep counting Card and MobileCard as before. r14-gl1: per element id as well
  useRenderProbe('CardView', 'window', item.id);
  const m = DENSITY[density];
  const cat = theme.cat(colorKey);
  const done = shownDone(item);
  const event = isEvent(item);
  // r13-u6: an appointment of a past day reads quieter (title in ink2, no strike)
  const pastEvent = usePastEvent(item);
  // r13-g21 (G21-E2): „seit Mo“ in „Heute“ – the same line (hasMetaLine reads the date, never this text); r14-gf9 (N220): today and
  // tomorrow by their word („heute · 09:00–10:00“), turned by the store's day clock (useNearToday: only near cards render)
  const nearToday = useNearToday(item.date);
  const parts = bareMeta ? dayPlanMetaParts(item, timeRanges, since, nearToday) : metaParts(item, timeRanges, false, since, false, nearToday);
  // r12c/p16b1: the paperclip with the number in the meta line – the line is there for an item with documents even without a date
  // (the board's layout counts it: Board hasMeta from the date or clipOnlyItems), the title's width never changes
  const docCount = useDocCount(item.id);
  // r13-u11: the label of its column – symbol and name first in the meta line, which the card then always has (the board's layout
  // counts it: Board hasMeta from shownLabelOf, the same rule)
  const label = useShownLabel(item);
  // R13-U11-B1: the board's landing place draws its bound label in a wrapper that shows it only in the label's column
  const land = placeholder && landLabel && landLabel.label.columnId !== undefined ? landLabel : undefined;
  const ring = selected ? theme.c.accent : undefined;
  // Am Platz gehoben (Tastatur): Akzent-Rahmen und Lift-Schatten; der Auswahl-Ring bleibt außen davor
  const raised = !!keyboardLifted && !lifted && !placeholder;
  // Hover behält die Soft-Füllung (Design-Runde 2 §3); er zeigt sich über kräftigeren Rahmen und Schatten, nicht über die Fläche
  const hoverLift = !!hovered && !lifted && !raised && !placeholder;
  // Hebe-Schatten (Tastatur-Heben, Hover); ohne ihn trägt die Ruhe shadow1, ein Ring allein steht ohne Schatten
  const liftShadow = raised ? theme.c.shadowLift : hoverLift ? theme.c.shadow2 : undefined;
  // r13-g19 (G19-E1): the whole fill in the shade of the shown category (a number: only a change of this card's tone renders it);
  // the stripe stays the column colour, without a category the tone without one (catSoft)
  const shownShade = useShownShade(item);
  const shade = shaded ? shownShade : NO_SHADE;
  const background = placeholder ? 'transparent' : theme.catShade(colorKey, shade);
  // Nur im Web gibt es den Wrapper; nativ (und im Mobile-Board/Ghost) bleibt die Wurzel selbst der Knopf.
  // Ohne Rolle setzt RN-Web kein tabIndex – bewusst kein focusable={false}: tabindex="-1" wäre per Klick fokussierbar.
  const onWrapper = !!a11yOnWrapper && Platform.OS === 'web';
  const titleRef = useRef<Text>(null);
  useEffect(() => {
    if (!onTextLayout || Platform.OS !== 'web') return;
    const t = setTimeout(() => {
      const el = titleRef.current as unknown as HTMLElement | null;
      if (el?.isConnected) onTextLayout(Math.max(1, Math.round(el.getBoundingClientRect().height / m.titleLineHeight)));
    }, TITLE_SETTLE_MS);
    return () => clearTimeout(t);
  }, [onTextLayout, item.title, m.titleLineHeight]);
  // r13-w2 (R13-W2-B6): a routine card without points carries flame and goal at the right end of its meta line, which it then
  // always has (the board's layout counts it by the rule); without a date its pattern („jede Woche“) stands in the line
  const metaSigns = !!routine?.shape.metaSigns;
  const patternText = metaSigns ? (routine?.shape.pattern ?? '') : '';
  // R13-W4-B3 (W-E9): a week item without points that stays in a week skipped as a whole or after the end says so after its day
  // („Fr · ausgelassen“) – a primitive from the cached face, so only a change of it renders the card; r13-kb2 (KB2-E2): with and
  // without points the spoken name says it (no line of its own: the board's layout stays)
  const weekNote = useRoutineNote(routine?.seriesId, routine?.week ?? item.week);
  const routineNote = routine && !routine.shape.points ? weekNote : undefined;
  // r13-g31 (G31-E1): a short note puts its quiet sign before the paperclip – the line is there for it even without a date, by the
  // one rule of the board's layout, the landing and the phone (core/layout/metaLine); the pinboard's card shows none (G31-E3)
  // r13-g24: its own note or its series' (one boolean of the series, useShownNoteKind)
  const noteKind = useShownNoteKind(item);
  const noted = noteSign && noteKind !== undefined;
  // r13-g32 (G32-E2): with „Kurznotizen im Kasterl“ on, one line of the note below the title instead of the sign (its height is the
  // layout's fixed addition, core/layout/cardNote) – a boolean subscription: a switch renders only cards with a note
  const noteFace = useCardNoteFace(noted);
  const shownLabel = !!label || !!land;
  const shownLabelName = (land?.label ?? label)?.name;
  // r13-kd7 (KD7 requirement 5, V141): the estimate „~1 h“ in the meta line after the date, as in the calendar
  const estimate = estimateText(item);
  // R13-G31-B1: the same facts as the board's layout and the landing (the date, not its text – G21 may change the text)
  const line = hasMetaLine({ dated: !!parts, docs: docCount > 0 || !!pinboard, routine: metaSigns, label: shownLabel, note: noteFace.sign, duration: !!estimate });
  // a line with the date alone is plain text; anything beside it (label, signs, the estimate) stands in a row
  const dateOnly = !(docCount > 0 || pinboard || metaSigns || shownLabel || noteFace.sign || estimate);
  const titleExtra = routineTitleExtra(routine?.shape);
  // r13-kh1 (KH1-E1): `Repeat` on its sign's axis – the lines it touches keep its reserve. The title's lines come from the board's
  // layout; where no board counted them (phone, its ghost) the view counts what it draws, only for a routine card without points
  const countLines = titleLines === undefined && !!routine && !routine.shape.points;
  const [ownLines, setOwnLines] = useState(1);
  const onTitleBox = countLines
    ? (e: LayoutChangeEvent) => {
        const n = Math.max(1, Math.round(e.nativeEvent.layout.height / m.titleLineHeight));
        setOwnLines((prev) => (prev === n ? prev : n));
      }
    : undefined;
  const reserves = repeatReserves({ shape: routine?.shape, density, titleLines: titleLines ?? ownLines, meta: line, noteLine: noteFace.line });
  const signReserve = reserves.meta ? titleExtra : 0;
  // r14-zz (KE15): what of the line stands at the width it has (core/layout/secondLine; the width: lineRoom.ts) – one number, so the
  // card renders only when its line changes. Flame and goal count as wide as they are drawn (a number from the store)
  const signsW = useAppStore((s) => (metaSigns && routine && !placeholder ? liveSignsWidth(selectRoutineSigns(s, routine.seriesId), routine.shape) : 0));
  const facts: CardLineFacts = {
    parts,
    pattern: parts ? undefined : patternText,
    after: placeholder ? undefined : routineNote,
    estimate,
    label: shownLabel ? LABEL_GLYPH_SIZE : 0,
    // r14-bf (P69, KE17): less than four letters of the name – the symbol alone
    labelName: shownLabelName ? labelNameLeast(shownLabelName, TYPE.chip) : undefined,
    note: noteFace.sign ? DOC_CLIP_SIZE : 0,
    clip: (docCount > 0 ? docClipWidth(docCount) : 0) + (pinboard ? PINBOARD_SIGN_SIZE + (docCount > 0 ? META_GAP : 0) : 0),
    signs: signsW,
    gap: META_GAP,
    air: META_SIGN_AIR,
  };
  const bodyRef = useRef<View>(null);
  const lineWidth: LineWidth = {
    board: boardWidth === undefined ? undefined : { id: item.id, fallback: boardWidth, extra: titleExtra },
    room: lineRoom,
    ref: bodyRef,
    inset: BODY_RESERVE,
  };
  const lineKey = [cardLineText(cardLineAt(facts, 0)), parts?.weekday, estimate, shownLabel, facts.labelName, facts.note, facts.clip, signsW, signReserve].join('|');
  const { level, onLayout: onBodyBox } = useLineLevel(lineWidth, lineKey, (w) => cardLineLevel(facts, w - signReserve, META_MEASURE), line);
  const shown = cardLineAt(facts, level);
  const shownText = cardLineText(shown);
  // r13-kh1 (KH1-E3): in a layout with a rest height and without extra rows – title and meta line in the middle of the room above them;
  // never while the title is written: the field fills the body (flex 1) and grows with the card (r13-k1), the rooms would share it
  // r14-tz: a field a lift holds (Card `held`) does not write – the content stays in the middle as without it
  const centred = restLayout && (!titleEditor || titleHeld) &&!noteFace.line && !(routine && routine.shape.rows > 0);
  // a lone title line is lower than the card's least height (32 = 18 + 2 × 6 + 2): the room below keeps those 2 px, so a card at its
  // own height keeps its title at the top (a compartment's card ± 0 px) and a raised one has the title exactly in its middle
  const restSlack = centred && !line ? Math.max(0, m.cardMinHeight - 2 * m.cardPaddingVertical - m.titleLineHeight) : 0;
  // voller Titel, nie „…“ (Eigentümer 2026-10-09): die Layout-Engine misst die Zeilen und gibt dem Kasterl die Höhe
  const titleStyle = [
    styles.title,
    { fontFamily: FONT.uiMedium, fontSize: TYPE.cardTitle, lineHeight: m.titleLineHeight, color: done || pastEvent ? theme.c.ink2 : theme.c.ink },
    // r14-zz (requirement 5): the strike ends at each line's last letter (struckText.ts)
    done && struckStyle(item.title),
  ];
  const nativeLines = onTextLayout && Platform.OS !== 'web' ? onTextLayout : undefined;
  // r14-gp (E35): top right in the padding (outer 7–13 px), the place of the card's least height holds at every height; never on
  // the landing place (a dashed outline, no element)
  const dots = dotsOpacity === undefined || dotsOpacity === null || placeholder ? null : cardGripDots(m.cardMinHeight);
  const titleNode =
    titleEditor ??
    (shownTitle !== undefined ? (
      <CardTitleText titleRef={titleRef} text={shownTitle} style={titleStyle} onLines={nativeLines} />
    ) : (
      <MeasuredCardTitle titleRef={titleRef} title={item.title} face={titleFace} style={titleStyle} onLines={nativeLines} />
    ));
  return (
    <View
      accessible={!onWrapper}
      accessibilityRole={onWrapper ? undefined : 'button'}
      accessibilityLabel={onWrapper ? undefined : cardA11yLabel(item, timeRanges, columnName, docCount, label?.name, noted, since, weekNote, nearToday) + pinboardSpoken(pinboard)}
      // an appointment has no done state to tell (r13-u6)
      accessibilityState={onWrapper ? undefined : event ? { selected: !!selected } : { selected: !!selected, checked: done }}
      accessibilityHint={onWrapper ? undefined : 'Halten zum Verschieben'}
      {...shadeDataSet(shade)}
      style={[
        styles.card,
        {
          minHeight: m.cardMinHeight,
          // Die Layout-Engine rechnet die Höhe ohne Rahmen (§5.4) – der 1-px-Rahmen geht vom Innenabstand ab, sonst wird die Meta-Zeile abgeschnitten
          paddingVertical: m.cardPaddingVertical - 1,
          borderRadius: RADIUS.card,
          backgroundColor: background,
          borderColor: ring ?? (raised ? theme.c.accent : hoverLift ? theme.c.borderStrong : (edge ?? theme.c.border)),
          borderStyle: placeholder ? 'dashed' : 'solid',
          // r14-ma1 (1a): the ring is one outline on the edge (no jump of the content), until then a border and a shadow around it.
          // Hover hebt mit shadow2, Tastatur-Heben mit shadowLift
          boxShadow: lifted ? undefined : ring ? liftShadow : (liftShadow ?? theme.c.shadow1),
          opacity: placeholder ? 0.4 : 1,
        },
        // Sammelrunde Los 1.0.2-D (R14-MA1-B1): the empty place of a pulled element keeps its dashes – the ring covered them
        ring && !lifted && !placeholder ? selectionRing(ring) : null,
      ]}
    >
      <View style={[styles.stripe, { backgroundColor: cat, borderTopLeftRadius: RADIUS.card, borderBottomLeftRadius: RADIUS.card }]} />
      <View ref={bodyRef} style={styles.body} onLayout={onBodyBox}>
        {/* r13-kh1 (KH1-E3): the room above the content, half of what the place has beyond it (none where it has none) */}
        {centred ? <View style={styles.restRoom} /> : null}
        {/* r13-w2: the title keeps the reserve of `Repeat` (routineTitleWidth: the board wraps it at the same width); the meta line
            below keeps the body's full width for flame and goal (R13-W2-B6) – r13-kh1: unless `Repeat` on its axis touches it */}
        {titleExtra > 0 ? (
          <View style={{ marginRight: titleExtra }} onLayout={onTitleBox}>
            {titleNode}
          </View>
        ) : (
          titleNode
        )}
        {/* r13-g32 (G32-E2): the note's line right below the title, over the body's full width like the meta line */}
        {noteFace.line ? (
          reserves.note ? (
            <View style={{ marginRight: titleExtra }}>
              <CardNoteLine itemId={item.id} theme={theme} density={density} />
            </View>
          ) : (
            <CardNoteLine itemId={item.id} theme={theme} density={density} />
          )
        ) : null}
        {line && !dateOnly ? (
          <View style={[styles.metaRow, { marginTop: m.metaMarginTop, height: m.metaLineHeight, marginRight: signReserve - META_CLIP_AIR }]}>
            {shown.label === 'none' ? null : land ? (
              <LandLabel column={land.label.columnId ?? ''} at={land.at}>
                <LabelTag label={land.label} theme={theme} lineHeight={m.metaLineHeight} named={shown.label === 'name'} />
              </LandLabel>
            ) : label ? (
              <LabelTag label={label} theme={theme} lineHeight={m.metaLineHeight} named={shown.label === 'name'} />
            ) : null}
            {/* r14-zz (KE15): the text's parts that fit, each whole – the date with its time or range, a routine's pattern or note */}
            {shownText ? <MetaLineText line={shown} color={theme.c.ink2} lineHeight={m.metaLineHeight} /> : null}
            {/* R13-N209-1 (N209): after text – date, time range, a routine's pattern or
                note – the estimate follows the date's own separator „ · “ (Inter, ink2) instead of the row's 8-px gap; after a label
                alone or nothing it keeps the gap of the signs */}
            {shown.estimate && shownText ? (
              <View style={styles.metaAfterText}>
                <Text aria-hidden style={[styles.meta, { fontFamily: FONT.ui, color: theme.c.ink2, lineHeight: m.metaLineHeight }]} {...(Platform.OS === 'web' ? { dataSet: { metasep: '1' } } : null)}>
                  {META_SEPARATOR}
                </Text>
                <DurationSign text={shown.estimate} theme={theme} lineHeight={m.metaLineHeight} />
              </View>
            ) : shown.estimate ? (
              <DurationSign text={shown.estimate} theme={theme} lineHeight={m.metaLineHeight} />
            ) : null}
            {shown.note ? <NoteSign itemId={item.id} theme={theme} lineHeight={m.metaLineHeight} /> : null}
            {shown.clip && docCount > 0 ? <DocClip itemId={item.id} theme={theme} count={docCount} lineHeight={m.metaLineHeight} /> : null}
            {shown.clip && pinboard ? <PinboardSign name={pinboard} theme={theme} lineHeight={m.metaLineHeight} /> : null}
            {metaSigns && routine && !placeholder ? (
              <View style={[styles.metaSigns, { height: m.metaLineHeight }]}>
                <RoutineLiveSigns seriesId={routine.seriesId} shape={routine.shape} theme={theme} fit={m.metaLineHeight} />
              </View>
            ) : null}
          </View>
        ) : line && shownText ? (
          <MetaLineText line={shown} color={theme.c.ink2} lineHeight={m.metaLineHeight} style={{ marginTop: m.metaMarginTop, marginRight: signReserve }} />
        ) : null}
        {/* r13-w2: the room of the routine's rows in the flow (the phone measures its cards; the board gives the same height) */}
        {routine && routine.shape.rows > 0 ? <View style={{ height: routineExtraHeight(routine.shape.rows, density) }} /> : null}
        {centred ? <View style={[styles.restRoom, restSlack > 0 ? { minHeight: restSlack } : null]} /> : null}
      </View>
      {externalCheckbox || placeholder || routine?.shape.points ? null : <CardCheckboxMark itemId={item.id} done={done} event={event} theme={theme} density={density} />}
      {routine && !placeholder ? <RoutineSigns seriesId={routine.seriesId} shape={routine.shape} theme={theme} density={density} place="face" /> : null}
      {routine && routine.shape.rows > 0 && !externalCheckbox && !placeholder ? (
        <RoutineRows seriesId={routine.seriesId} week={routine.week} title={item.title} shape={routine.shape} theme={theme} density={density} place="face" boardId={boardWidth === undefined ? undefined : item.id} />
      ) : null}
      {dots ? <GripDots place={dots} border={CARD_BORDER} color={theme.c.muted} opacity={dotsOpacity ?? 0} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, paddingLeft: CARD_PAD_LEFT, paddingRight: CARD_PAD_RIGHT, borderWidth: CARD_BORDER, overflow: 'hidden' },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  body: { flex: 1, paddingRight: BODY_RESERVE },
  // r13-kh1 (KH1-E3): one of the two rooms around title and meta line in a layout with a rest height – they share what the place
  // has beyond the content and are 0 where it has nothing (a „safe“ centre: a taller content stays at the top, never above it)
  restRoom: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0 },
  title: {},
  meta: { fontSize: TYPE.chip },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: META_GAP, paddingRight: META_CLIP_AIR, overflow: 'hidden' },
  // R13-N209-1: the separator and the estimate after text – the row's gap taken back, the separator's own spaces set them apart
  metaAfterText: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginLeft: -META_GAP },
  // r14-zz (MetaLineText): the parts of a line with a clock time one after the other, each as wide as its text – what does not fit has
  // been left out before (core/layout/secondLine)
  metaTime: { flexDirection: 'row', overflow: 'hidden', flexShrink: 0 },
  metaPart: { flexShrink: 0 },
  // flame and goal of a routine without points at the right end of the meta line (R13-W2-B6), never past the text area's right
  // edge (R13-W2-B9): the text gives way first (r14-zz: core/layout/secondLine), then the goal's tick wraps into the hidden second
  // line, then the flame (RoutineLiveSigns' own box); the goal stays
  metaSigns: { marginLeft: 'auto', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1, minWidth: 0, overflow: 'hidden', pointerEvents: 'none' },
  // the circle's column over the full height of the padding box: the circle in its vertical middle (r12fs/fs7)
  markColumn: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  inert: { pointerEvents: 'none' },
});
