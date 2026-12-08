// The compartments of a column (r12s/p13 requirement 6: „im Spaltenkopf (bei aktivem „Bearbeiten“) ein Bereich „Fächer“: Liste mit
// Umbenennen, „+ Fach“, Entfernen (mit Rückfrage, wenn Elemente drin sind: „Elemente bleiben in der Zelle“), Umsortieren per
// Pfeile, Vorlagen „Mo–Fr“ und „Mo–So“ … Dasselbe im Spalten-Manager der Einstellungen“; Robin N038 point 6: „bearbeiten/
// erstellen lassen sich die wieder unter bearbeiten“). One building block for both places – the board's edit mode
// (ColumnSlotsDialog, opened by the column's button in the row under its head – r12fs/fs4; before by a cell's „Fächer“ field)
// and the column manager of the settings (ColumnManager).
//
// Every change is one undoable store action (setColumnSlots: toast with „Rückgängig“). The rules that change data are never
// silent (requirement 9, Leitung 2026-10-20 after P13-B3): removing a compartment that holds cards asks first („n Elemente
// kommen nach „Allgemein““ since r12fs/fs4), and so does a template that drops such compartments (core: cardsInSlot). Until
// r13-u7 a rename to another weekday asked „n Elemente auf <Tag> verschieben?“; since U7 requirement 4 a name binds no day, so
// no rename moves a date (planSlotRename stays in the core for old data).
// Keyboard: a name field reverts its draft with Esc and keeps the focus (an escape layer above the dialog's while the field holds a
// draft – P13-B7: before, the layer reverted and RN-Web's modal closed the dialog on the same key's keyup, and the field lost the
// focus); with no draft left the next Esc closes the dialog. An open question closes with Esc; `useEscape` is the escape-layer
// hook of the place (the app's global stack or the settings' own).
// r12fs/fs4 (Robin N056 point 7: „alle fächer auch leicht wieder löschen lassen (mit bestätigung), dann darf aber nicht verloren
// gehen was in den einezlenn fächern drin war hald nur ins allgemeine logischerweise“; FS-E7, G7): „Alle entfernen“ (only with
// compartments) always asks – „Alle 5 Fächer entfernen? 7 Elemente kommen nach „Allgemein“, Datum und Zeit bleiben.“ –, then one
// undoable action with a toast; the cards come to the top of „Allgemein“ in their order (core slotChangePatches). The single
// and the template question say „kommen nach „Allgemein““ too (before: „bleiben in der Zelle“). A question shows „Abbrechen“
// first (left, the first focus) and the dangerous verb after it (right); Esc or „Abbrechen“ give the focus back to the button
// that asked. One red „Alle entfernen“ at a time (FS4-FAECHER-KOPF-B2): the chip rests while a question is open, and in the
// board's window it stands at the footer's left, away from „Fertig“ on the right (`frame`).
// r13-u7 (Robin N061 V334; U7 requirements 1, 2, 4; FT §2.1, §2.2): on top the „Fächer-Arten“ as cards in the order Projekt
// (comes with U8 – its place is kept, STAGES_READY), Wochentage, Eigene; nothing is chosen for a column without compartments
// (the choice is stored with the first compartment, a column without any carries no kind). „Wochentage“: Mo to So as switches
// in fixed order, the names come by themselves, „Mo–Fr“ and „Mo–So“ switch several at once; a day switched off with cards asks
// as the X did. „Eigene“: the list as before, but a new or renamed compartment binds no day whatever its name („Mo“ too), so a
// rename never moves a date and never asks. Changing the kind of a column with compartments asks first and names what happens
// with the cards (planSlotKind: dates and times stay), one undo entry.
// r13-u8 (U8 requirement 1; Robin N061 V354, N072 question 13; U-E12): „Projekt“ is the first card. Choosing it for a column without
// compartments lays out the stages „Plan · Do · Done“ at once (one undo entry); for a column with compartments it asks first and
// names what happens (open cards start in the first stage, done tasks stand in the last, dates stay). The stages are renamed in
// place, moved up and down and removed like compartments, 2 to 6; the last one stays at the end and means done („erledigt“ beside
// it): it cannot be moved or removed, a new stage („+ Stufe“) comes before it, and removing a stage with cards asks („n Elemente
// kommen nach „Plan““ – an open card without its stage stands in the first).
// r13-u10 (U10; Robin N061 V355: „standard mit kleiner schönen animation beim ersten mal wie es eingestellt ist. Angefangen mit
// "Möchtest du Buckettypen ansehnen"“): the first time the compartments of a column without any are opened on a device, the top
// asks „Möchtest du Fächer-Arten ansehen?“ with „Später“ and „Ansehen“ (slotKindsIntroDue: never where a column already has
// another kind than „Eigene“; the flag is written when it shows, so it comes once, „Später“ too). „Ansehen“ – and the small link
// „Fächer-Arten ansehen“ beside the heading, at any time – shows the same cards stacked with a small loop each (KindLoop: one
// clock, transform and opacity only; still images with reduced motion), nothing chosen; choosing a card is the choice as before
// and folds the pictures away. The question takes no focus: the first focus stays on the first card, so the choice works as
// before (Tab back reaches the question).
// r13-g2 (Robin N091 V400: „wenn eigene gewählt dann auf projekt wochentage das verhält sich noch komisch. ganzes menü reviewen
// überdenken überarbeiten“; G2-E1 to G2-E4): what the editor shows is stored. The kind comes from the column alone (no choice that
// lives only in the window – before, „Eigene“ or „Wochentage“ without a first compartment were never stored and gone after closing).
// Choosing a kind for a column without compartments lays out its start at once, one undo entry: „Eigene“ one compartment „Neues
// Fach“ (its name focused and selected), „Wochentage“ Mo–Fr (the focus on „Mo“), „Projekt“ Plan · Do · Done (the focus on the first
// stage's name). A change of the kind of a column with compartments asks directly under the cards (it stood at the end, often out of
// view, and the cards scrolled away): the card clicked carries a dashed accent frame until the answer („angefragt“), the stored one
// stays chosen, „Abbrechen“ gives the focus back to the card. „Wochentage“ without a day that comes along begin with Mo–Fr
// (planSlotKind), so a change never ends without compartments. Removing the last compartment (its X, its day's switch, „Alle
// entfernen“) leaves the column without compartments and without kind; with cards it asks as „Alle entfernen“ does; then no card is
// chosen and the hint says what to do.
// r13-g3 (Robin N091 V400: „außerdem facherarten zu Fächer. eigene ganz oben.“, V401: „außerdem für neben fächerarten das fächer
// arten ansehen zu "Wie funktionieren Fächer?"“; G3-E2, G3-E3): the heading of the choice says „Fächer“, the kinds stand in the
// order Eigene · Projekt · Wochentage (a fresh column's first focus and the arrow keys follow), the link says „Wie funktionieren
// Fächer?“, the question „Möchtest du sehen, wie Fächer funktionieren?“ and the toast of a kind „Fächer: Projekt“.
// r13-g22 (G22-E1; Robin V390 „sonder fächer typ: heute“, V414): the card „Heute“ is shown at the end (Eigene · Projekt · Wochentage ·
// Heute), its sign CalendarCheck (Sun is the light theme's). Chosen for a column without compartments it lays out the one compartment
// „Heute“ at once; for a column with compartments it asks and names what happens („Zu „Heute“ wechseln? Die Fächer „Uni“ und
// „Arbeit“ gehen, neu ist das Fach „Heute“ in der aktuellen Woche. …“), and so does a change away from it („Das Fach „Heute“ geht,
// …“). Counted with the column's `today` (withTodayView): which cards stand in „Heute“ the date says.

import { CalendarCheck, CalendarDays, ChevronDown, ChevronUp, LayoutList, ListTodo, X } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { cancelAnimation, Easing, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { WEEKDAYS_LONG, WEEKDAYS_SHORT } from '@/core/domain/isoWeek';
import { STAGES_MAX, STAGES_MIN } from '@/core/domain/limits';
import { kindsInUse, slotKindsIntroDue } from '@/core/domain/slotKindsIntro';
import {
  ALL_WEEKDAYS,
  cardsInSlot,
  MAX_SLOTS,
  NEW_SLOT_LABEL,
  planSlotKind,
  plainSlot,
  renamedSlots,
  SLOT_LABEL_MAX,
  type SlotKindPlan,
  slotModeOf,
  type SlotModeView,
  type SlotTemplate,
  slotForWeekday,
  slotShownLabel,
  slotsOf,
  type SlotColumnWithId,
  slotWeekdays,
  templateDays,
  todaySlot,
  weekdayName,
  weekdaySlotsFor,
  withTodayView,
} from '@/core/domain/slots';
import { defaultStages, isKindStart } from '@/core/domain/stages';
import type { CategoryColorKey, ColumnSlot, Id, Item, Weekday } from '@/core/domain/types';
import { KIND_LOOP_MS } from '@/core/layout/kindLoops';
import { newId } from '@/platform/ids';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { elementsLabel } from '@/ui/common/ColumnDeleteChoices';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { KindLoop, useReducedMotionLive } from '@/ui/common/KindLoop';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { PLUS_SIGN_PX, plusGlyph } from '@/ui/common/PlusSign';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { loadSlotKindsIntro, markSlotKindsIntroSeen, useSlotKindsIntro } from '@/ui/state/slotKindsIntro';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Name of a new compartment (focused and selected: typing replaces it); one source in the core since r13-g18 (planSlotKind). */
export { NEW_SLOT_LABEL };
/** Name of a new stage of a project (r13-u8). */
export const NEW_STAGE_LABEL = 'Neue Stufe';
/** The word beside the last stage (U8 requirement 1 „die letzte bleibt am Ende und heißt erledigt“). */
export const LAST_STAGE_HINT = 'erledigt';
/** The quick choices of „Wochentage“ (several switches at once). */
const TEMPLATES: readonly { key: SlotTemplate; label: string }[] = [
  { key: 'workweek', label: 'Mo–Fr' },
  { key: 'week', label: 'Mo–So' },
];
/** Web: the first focus of a question (data-initial, as the dialogs of the edit mode). */
const INITIAL_MARK = (Platform.OS === 'web' ? { dataSet: { initial: '1' } } : {}) as object;

/** The kind „Projekt“ (built in r13-u8; until then its card kept its place in the list but was not shown). */
export const STAGES_READY = true;
/**
 * The kind „Heute“ (r13-g17, G17-E2): the stored value exists since the data step, the derivation comes with G18, the surface with
 * G21 to G23 – the card was hidden until G22 set this (r13-g22, G22-E1: board, phone, details and keyboard know the kind).
 */
export const TODAY_READY = true;
/** The word of the choice (r13-g3, Robin N091 V400 „facherarten zu Fächer“; „Fächer-Arten“ until then). */
export const SLOT_KINDS_TITLE = 'Fächer';
/** The heading's id (the radio group is labelled by it; one editor at a time is open). */
const KINDS_TITLE_ID = 'slot-kinds-title';

/** r13-g22 (G22-E1): the line of the card „Heute“ and its sentence beside the pictures (also under the cards when it is chosen). */
export const TODAY_KIND_HINT = 'Ein Fach für heute, nur in dieser Woche';
export const TODAY_KIND_MORE = 'Was du hineinlegst, bekommt das heutige Datum; Unerledigtes bleibt mit „seit Mo“.';

/** One card of the choice: its kind, name and one line on what it does (`more`: one sentence beside its loop, r13-u10). */
export interface SlotKindCard {
  mode: SlotModeView;
  title: string;
  hint: string;
  more: string;
  ready: boolean;
}

/**
 * The cards in their order (r13-g3, G3-E3; Robin N091 V400 „eigene ganz oben“): Eigene, then Projekt and Wochentage in the order of
 * U7 requirement 1 (before: Projekt, Wochentage, Eigene). The arrow keys, the tab stop and a fresh column's first focus follow it.
 */
export const SLOT_KIND_CARDS: readonly SlotKindCard[] = [
  { mode: 'free', title: 'Eigene', hint: 'Freie Namen, ohne Tag', more: 'Fächer mit deinen Namen; Datum und Zeit bleiben, wie sie sind.', ready: true },
  { mode: 'stages', title: 'Projekt', hint: 'Stufen von Plan bis erledigt', more: 'Der Pfeil am Element schiebt es eine Stufe weiter, in der letzten ist es erledigt.', ready: STAGES_READY },
  { mode: 'weekdays', title: 'Wochentage', hint: 'Fach je Tag, mit Datum', more: 'Ein Element im Fach eines Tages bekommt das Datum dieses Tages.', ready: true },
  // r13-g22 (G22-E1): its line and its sentence beside the pictures
  { mode: 'today', title: 'Heute', hint: TODAY_KIND_HINT, more: TODAY_KIND_MORE, ready: TODAY_READY },
];

/**
 * The introduction (r13-u10, U10 requirement 1; Robin N061 V355 „Möchtest du Buckettypen ansehnen“ – „Fächer“ in the app; r13-g3
 * G3-E2: worded as the link, „Möchtest du Fächer-Arten ansehen?“ until then).
 */
export const SLOT_KINDS_INTRO_QUESTION = 'Möchtest du sehen, wie Fächer funktionieren?';
export const SLOT_KINDS_INTRO_LATER = 'Später';
export const SLOT_KINDS_INTRO_LOOK = 'Ansehen';
/**
 * The small link beside the heading (requirement 3: „zeigt die Karten jederzeit wieder“) and its way back (r13-g3, Robin N091 V401:
 * „das fächer arten ansehen zu "Wie funktionieren Fächer?"“).
 */
export const SLOT_KINDS_SHOW = 'Wie funktionieren Fächer?';
export const SLOT_KINDS_HIDE = 'Bilder ausblenden';
const INTRO_ID = 'slot-kinds-intro';
/** Web mark of the question (tests). */
const INTRO_MARK = (Platform.OS === 'web' ? { dataSet: { slotkindsintro: '1' } } : {}) as object;
/**
 * Web: the window's first focus passes over the question's buttons and the link (`[role="button"]:not([data-skipinitial])` in
 * ColumnSlotsDialog) – it stays where it was before U10: the first card, else the first field or button of the kind.
 */
const SKIP_INITIAL = { skipinitial: '1' } as const;
/** The face height of the small link chip („Wie funktionieren Fächer?“, Chip size 's'). */
const LINK_FACE_H = 28;

/** The question's course in one opening of the editor: not decided yet (the flag is being read), asked, or not (anymore). */
type IntroAsk = 'pending' | 'ask' | 'none';

/** The name of a kind in questions and toasts. */
function kindTitle(mode: SlotModeView): string {
  return SLOT_KIND_CARDS.find((k) => k.mode === mode)?.title ?? mode;
}

type HoverState = PressableStateCallbackType & { hovered?: boolean };

type Question =
  /** `firstStage`: a project's stage – its cards come to the first stage (named), not to „Allgemein“. */
  | { kind: 'remove'; slot: ColumnSlot; count: number; firstStage?: string }
  /** `last`: asked by the X or the day's switch of the last compartment (r13-g2, G2-E3) – the verb is „Entfernen“. */
  | { kind: 'removeAll'; slots: readonly ColumnSlot[]; count: number; last?: boolean }
  | { kind: 'template'; label: string; next: ColumnSlot[]; count: number }
  | { kind: 'mode'; mode: 'free' | 'weekdays' | 'stages' | 'today'; plan: SlotKindPlan };

/** The hint of a column without compartments (r13-g2, G2-E3): no card chosen, the first step named. */
export const NO_SLOTS_HINT = 'Noch keine Fächer. Wähle, wie diese Spalte ihre Elemente ordnet.';
/** Web mark of the card a question asks about (r13-g2, G2-E2: dashed accent frame until the answer). */
const ASKED_MARK = 'slotkindasked';

/** Web: the element that had the focus when a question opened (the button that asked) – it gets the focus back after „Abbrechen“. */
function activeElement(): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  return document.activeElement as HTMLElement | null;
}

export interface SlotEditorProps {
  columnId: Id;
  theme: Theme;
  /** The escape-layer hook of the place (stable for the component's life). */
  useEscape: (active: boolean, onEscape: () => void) => void;
  /**
   * The place lays the editor out with its own footer (the board's window, FS4-FAECHER-KOPF-B2): `body` (list, question, chips)
   * goes into its scrolling part, `removeAll` („Alle entfernen“, null without compartments or while a question is open) to the
   * footer's left, away from its „Fertig“ on the right. Without it „Alle entfernen“ ends the chips row (the settings).
   * r13-fk1 (FK1-E5, V525): `head` goes to the place's fixed head under its title, so it stays in view however far the pictures and
   * the list grow – one row as the categories' (R13-FK1-B2): the kind's „+“ („+ Fach“ of „Eigene“, „+ Stufe“ of „Projekt“; none
   * for the other kinds) at its natural width and the link „Wie funktionieren Fächer?“ at its end (null while neither shows).
   * Without a frame the „+“ stands above its list and the link beside the heading (R13-FK1-B4).
   */
  frame?: (body: ReactNode, removeAll: ReactNode, head: ReactNode) => ReactNode;
}

/** Cards that would lose their compartment when the list becomes `next` (the removed compartments' cards). */
function cardsLeaving(items: readonly Item[], column: SlotColumnWithId, next: readonly ColumnSlot[]): number {
  const kept = new Set(next.map((s) => s.id));
  let n = 0;
  for (const s of slotsOf(column)) if (!kept.has(s.id)) n += cardsInSlot(items, column, s.id).length;
  return n;
}

export function SlotEditor({ columnId, theme, useEscape, frame }: SlotEditorProps) {
  const column = useAppStore((s) => s.columns.find((c) => c.id === columnId));
  // r13-g22: the day „Heute“ counts with (which cards stand in it – questions and counts; never stored)
  const today = useAppStore((s) => s.today);
  const setColumnSlots = useAppStore((s) => s.setColumnSlots);
  const showToast = useAppStore((s) => s.showToast);
  const [question, setQuestion] = useState<Question | null>(null);
  const [focusId, setFocusId] = useState<Id | null>(null);
  // the field whose name holds a draft (P13-B7): its Esc reverts the draft first, only then does Esc close the dialog
  const [draftId, setDraftId] = useState<Id | null>(null);
  const revert = useRef<(() => void) | null>(null);
  // the button that asked (web): after the question it gets the focus back – or, gone with the action (the X of a removed
  // compartment, „Alle entfernen“), „+ Fach“ does
  const asker = useRef<HTMLElement | null>(null);
  // „Alle entfernen“ rests while a question is open (FS4-FAECHER-KOPF-B2: its own question shows the same red verb): after
  // „Abbrechen“ it stands again as a new element, and the focus goes to it
  const askedAll = useRef(false);
  const addRef = useRef<View>(null);
  const removeAllRef = useRef<View>(null);
  // r13-g2: the switch „Mo“ – the focus after „Wochentage“ was chosen for a column without compartments
  const firstDayRef = useRef<View>(null);
  const [focusDays, setFocusDays] = useState(0);
  const [focusBack, setFocusBack] = useState(0);
  // r13-u10: the introduction – decided once per opening (the flag may still be read when the editor mounts: decided as soon as
  // it is known), written when the question shows; `showcase` = the cards with their loops
  const seen = useSlotKindsIntro((s) => s.seen);
  const kindsKnown = useAppStore((s) => kindsInUse(s.columns));
  const decideIntro = (): IntroAsk => (seen === undefined ? 'pending' : slotKindsIntroDue(seen, column, kindsKnown) ? 'ask' : 'none');
  const [intro, setIntro] = useState<IntroAsk>(decideIntro);
  if (intro === 'pending' && seen !== undefined) setIntro(decideIntro());
  const [showcase, setShowcase] = useState(false);
  // after an answer the focus goes to the cards (the question's buttons are gone)
  const [focusCards, setFocusCards] = useState(0);
  useEffect(() => {
    if (seen === undefined) loadSlotKindsIntro();
  }, [seen]);
  useEffect(() => {
    if (intro === 'ask') markSlotKindsIntroSeen();
  }, [intro]);
  const answerIntro = (look: boolean) => {
    setIntro('none');
    if (look) setShowcase(true);
    setFocusCards((n) => n + 1);
  };
  const ask = (q: Question) => {
    asker.current = activeElement();
    askedAll.current = q.kind === 'removeAll';
    setQuestion(q);
  };
  const closeQuestion = () => {
    setQuestion(null);
    setFocusBack((n) => n + 1);
  };
  useEscape(question !== null, closeQuestion);
  useEscape(draftId !== null, () => revert.current?.());
  useEffect(() => {
    if (focusBack === 0 || Platform.OS !== 'web') return;
    const el = asker.current;
    const all = askedAll.current ? (removeAllRef.current as unknown as HTMLElement | null) : null;
    const add = addRef.current as unknown as HTMLElement | null;
    asker.current = null;
    askedAll.current = false;
    if (el?.isConnected) el.focus();
    else if (all?.isConnected) all.focus?.();
    else if (add?.isConnected) add.focus?.();
    // r13-g2: the last compartment gone – nothing of the kind is left, the cards take the focus
    else setFocusCards((n) => n + 1);
  }, [focusBack]);
  useEffect(() => {
    if (focusDays === 0 || Platform.OS !== 'web') return;
    (firstDayRef.current as unknown as HTMLElement | null)?.focus?.();
  }, [focusDays]);
  if (!column) return null;
  const slots = slotsOf(column);
  // r13-g22: the column as the derivation reads it – a „Heute“ column with today (withTodayView)
  const source = withTodayView(column, today);
  const items = () => Object.values(useAppStore.getState().items);
  const touch = isTouchPointer();
  // the kind shown is the stored one (r13-g2, G2-E1): the column's – none for a column without compartments (U7 requirement 1)
  const mode: SlotModeView | null = slots.length > 0 ? slotModeOf(column) : null;
  const anyBound = slots.some((s) => s.weekday !== undefined);
  // the card a question asks about (G2-E2): dashed accent frame until the answer
  const asked = question?.kind === 'mode' ? question.mode : null;

  /** One store action; `as` = the kind afterwards (null: none – „Alle entfernen“, the choice starts afresh). */
  const save = (next: ColumnSlot[], label: string, as: SlotModeView | null = mode) => {
    setQuestion(null);
    void setColumnSlots(column.id, next, label, as ?? undefined);
  };
  /** A question's answer: the change, then the focus back (see `asker`). */
  const answer = (next: ColumnSlot[], label: string, as?: SlotModeView | null) => {
    save(next, label, as === undefined ? mode : as);
    setFocusBack((n) => n + 1);
  };
  /** The last compartment goes without a question (it was empty): the column has no kind afterwards, the cards take the focus. */
  const saveLast = (label: string) => {
    asker.current = null;
    askedAll.current = false;
    save([], label);
    setFocusBack((n) => n + 1);
  };
  const pick = (next: SlotModeView) => {
    // r13-u10: a choice answers the introduction too and folds the pictures away (the kind's controls come below)
    setIntro((cur) => (cur === 'ask' ? 'none' : cur));
    setShowcase(false);
    // r13-g2 (G2-E5): the chosen card answers an open change of the kind with „keep it“ – the question goes, the focus stays here
    if (next === mode) {
      if (question?.kind === 'mode') setQuestion(null);
      return;
    }
    // r13-g2 (G2-E1): a column without compartments gets the start of the kind at once, one undo entry – what the editor shows is
    // stored. „Projekt“ Plan · Do · Done (U8 requirement 1), „Wochentage“ Mo–Fr (Robin N038 „seine 5 arbeitstage“), „Eigene“ one
    // compartment „Neues Fach“; the focus goes to the first thing to change (the first stage's name, „Mo“, the new name)
    // r13-g10 (R13-G2-B2): the same without a question while the column has no cards and its compartments are still the untouched
    // start of its kind – trying the kinds out asks nothing about a „Neues Fach“ nobody made; one undo entry with its toast
    const untouched = slots.length > 0 && mode !== null && isKindStart(slots, mode, NEW_SLOT_LABEL) && !items().some((i) => i.columnId === column.id);
    if (slots.length === 0 || untouched) {
      const label = `Fächer: ${kindTitle(next)}`;
      if (next === 'stages') {
        const stages = defaultStages(newId);
        // r13-g10 (R13-G2-B3): at the touch the focus stays on the card – the stages come named, a keyboard over half the screen
        // would only be in the way (with a mouse or keyboard the first stage's name as before, G2 requirement 2)
        if (!touch) setFocusId(stages[0].id);
        save(stages, label, 'stages');
      } else if (next === 'weekdays') {
        save(weekdaySlotsFor([], templateDays('workweek'), newId), label, 'weekdays');
        setFocusDays((n) => n + 1);
      } else if (next === 'today') {
        // r13-g22 (G22-E1): the one compartment „Heute“ – nothing to name, the focus stays on the card
        save([todaySlot(newId())], label, 'today');
      } else {
        const slot = plainSlot(newId(), NEW_SLOT_LABEL);
        setFocusId(slot.id);
        save([slot], label, 'free');
      }
      return;
    }
    ask({ kind: 'mode', mode: next, plan: planSlotKind(items(), source, next, () => defaultStages(newId), newId) });
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    // a project's last stage stays at the end (r13-u8)
    const end = mode === 'stages' ? slots.length - 1 : slots.length;
    if (j < 0 || j >= end || i >= end) return;
    const next = slots.map((s) => ({ ...s }));
    [next[i], next[j]] = [next[j], next[i]];
    save(next, mode === 'stages' ? 'Stufen umsortiert' : 'Fächer umsortiert');
  };
  const remove = (slot: ColumnSlot) => {
    const count = cardsInSlot(items(), source, slot.id).length;
    const next = slots.filter((s) => s.id !== slot.id);
    // r13-g2 (G2-E3): the last compartment – the column has none and no kind afterwards; with cards it asks as „Alle entfernen“
    if (next.length === 0) {
      if (count > 0) ask({ kind: 'removeAll', slots, count, last: true });
      else saveLast(`Fach „${shownName(slot, mode)}“ entfernt`);
      return;
    }
    // a project's stage (r13-u8): its open cards stand in the first stage afterwards
    if (count > 0) ask({ kind: 'remove', slot, count, ...(mode === 'stages' ? { firstStage: next[0]?.label ?? '' } : {}) });
    else save(next, `${mode === 'stages' ? 'Stufe' : 'Fach'} „${slot.label}“ entfernt`);
  };
  // always asks, also with empty compartments (G7: a single button that would remove at once asks first; FS-E7); afterwards the
  // column has no kind, the choice starts afresh
  const removeAll = () => ask({ kind: 'removeAll', slots, count: cardsLeaving(items(), source, []) });
  // „Eigene“ (U7 requirement 4): a new name binds no day, so a rename never moves a date – no question
  const rename = (slot: ColumnSlot, raw: string) => {
    const label = raw.replace(/\s+/g, ' ').trim();
    if (!label || label === slot.label) return;
    save(renamedSlots(slots, slot.id, label, false), `${mode === 'stages' ? 'Stufe' : 'Fach'} umbenannt: ${label}`);
  };
  // a project (r13-u8): a new stage before the last (the last stays at the end), at most STAGES_MAX
  const addStage = () => {
    if (slots.length >= STAGES_MAX) {
      showToast(`Höchstens ${STAGES_MAX} Stufen je Projekt`);
      return;
    }
    const slot = plainSlot(newId(), NEW_STAGE_LABEL);
    setFocusId(slot.id);
    const next = slots.map((s) => ({ ...s }));
    next.splice(Math.max(0, next.length - 1), 0, slot);
    save(next, 'Stufe angelegt', 'stages');
  };
  const add = () => {
    if (slots.length >= MAX_SLOTS) {
      showToast(`Höchstens ${MAX_SLOTS} Fächer je Spalte`);
      return;
    }
    const slot = plainSlot(newId(), NEW_SLOT_LABEL);
    setFocusId(slot.id);
    save([...slots.map((s) => ({ ...s })), slot], 'Fach angelegt', 'free');
  };
  // „Wochentage“: one day on or off (off with cards asks, as the X did)
  const toggleDay = (wd: Weekday) => {
    const own = slotForWeekday(slots, wd);
    if (own) {
      const next = slots.filter((s) => s.id !== own.id);
      const count = cardsInSlot(items(), source, own.id).length;
      // r13-g2 (G2-E3): the last day off – no compartments and no kind afterwards, no switch chosen
      if (next.length === 0) {
        if (count > 0) ask({ kind: 'removeAll', slots, count, last: true });
        else saveLast(`Fach „${WEEKDAYS_SHORT[wd - 1]}“ entfernt`);
        return;
      }
      if (count > 0) ask({ kind: 'remove', slot: own, count });
      else save(weekdaySlotsFor(next, slotWeekdays(next), newId), `Fach „${WEEKDAYS_SHORT[wd - 1]}“ entfernt`, 'weekdays');
      return;
    }
    save(weekdaySlotsFor(slots, [...slotWeekdays(slots), wd], newId), `Fach „${WEEKDAYS_SHORT[wd - 1]}“ angelegt`, 'weekdays');
  };
  const template = (key: SlotTemplate, label: string) => {
    const next = weekdaySlotsFor(slots, templateDays(key), newId);
    const count = cardsLeaving(items(), source, next);
    if (count > 0) ask({ kind: 'template', label, next, count });
    else save(next, `Fächer ${label}`, 'weekdays');
  };

  // one red „Alle entfernen“ at a time: none while a question is open (its verb is the dangerous one then)
  const removeAllChip =
    slots.length > 0 && !question ? <Chip ref={removeAllRef} label="Alle entfernen" accessibilityLabel="Alle Fächer entfernen" tone="danger" theme={theme} onPress={removeAll} /> : null;

  // r13-fk1 (FK1-E5): the kind's „+“ – in a window in its fixed head (the first focus stays on the list, as before: data-skipinitial)
  const headMark = frame ? SKIP_INITIAL : undefined;
  const addChip =
    mode === 'free' ? (
      <Chip ref={addRef} label="Fach" glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="Fach anlegen" theme={theme} onPress={add} webData={headMark} />
    ) : mode === 'stages' ? (
      <Chip ref={addRef} label="Stufe" glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="Stufe anlegen" theme={theme} onPress={addStage} disabled={slots.length >= STAGES_MAX} webData={headMark} />
    ) : null;
  // R13-FK1-B4: without a frame (the settings from 768 px) the „+“ stands above its list, as „+ Kategorie“ above the categories
  // (until the Nachbesserung it ended the list, beside „Alle entfernen“); „Alle entfernen“ stays at the list's end, apart
  const addAbove = !frame && addChip ? <View style={styles.chips}>{addChip}</View> : null;
  const removeAllBelow = !frame && removeAllChip ? <View style={styles.chips}><View style={styles.removeAll}>{removeAllChip}</View></View> : null;
  // R13-FK1-B2: in a window the head is one row, as the categories' – the „+“ at its natural width (in the head's column it was
  // stretched over the window's width), the link „Wie funktionieren Fächer?“ at the row's end (then not beside the kinds' heading);
  // the link waits while the introduction asks the same
  const showLink = intro !== 'ask';
  const link = (
    <Chip label={showcase ? SLOT_KINDS_HIDE : SLOT_KINDS_SHOW} theme={theme} size="s" variant="ghost" webData={SKIP_INITIAL} onPress={() => setShowcase((on) => !on)} />
  );
  const head =
    frame && (addChip || showLink) ? (
      <View style={styles.headRow}>
        {addChip}
        {showLink ? <View style={styles.headLink}>{link}</View> : null}
      </View>
    ) : null;
  const days = new Set(slotWeekdays(slots));
  const questionRow = question ? <QuestionRow text={questionText(question, mode)} actions={questionActions(question, slots, answer, mode)} theme={theme} onCancel={closeQuestion} /> : null;
  const body = (
    <View style={styles.wrap}>
      <KindCards
        mode={mode}
        asked={asked}
        theme={theme}
        touch={touch}
        onPick={pick}
        showcase={showcase}
        colorKey={column.colorKey}
        link={!frame && showLink ? link : null}
        linkRoom={!frame}
        intro={intro === 'ask' ? <IntroQuestion theme={theme} onAnswer={answerIntro} /> : null}
        focusRequest={focusCards}
      />
      {/* r13-g2 (G2-E2): a change of the kind asks right under the cards – in view where the click was */}
      {question?.kind === 'mode' ? questionRow : null}
      {mode === null ? <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{NO_SLOTS_HINT}</Text> : null}
      {mode === 'weekdays' ? (
        <>
          <View accessibilityRole={Platform.OS === 'web' ? ('group' as never) : undefined} aria-label="Tage" style={styles.chips}>
            {ALL_WEEKDAYS.map((wd) => (
              <Chip
                key={wd}
                ref={wd === 1 ? firstDayRef : undefined}
                label={WEEKDAYS_SHORT[wd - 1]}
                accessibilityLabel={WEEKDAYS_LONG[wd - 1]}
                active={days.has(wd)}
                theme={theme}
                onPress={() => toggleDay(wd)}
              />
            ))}
          </View>
          <View style={styles.chips}>
            <Text style={[styles.or, { fontFamily: FONT.ui, color: theme.c.muted }]}>Schnell:</Text>
            {/* r13-g2 (G2-E5): the quick choice that is set shows so – pressing it again changed nothing without a word */}
            {TEMPLATES.map((t) => (
              <Chip key={t.key} label={t.label} accessibilityLabel={`Vorlage ${t.label}`} active={sameDays(days, t.key)} theme={theme} onPress={() => template(t.key, t.label)} />
            ))}
            {!frame && removeAllChip ? <View style={styles.removeAll}>{removeAllChip}</View> : null}
          </View>
        </>
      ) : null}
      {mode === 'stages' ? (
        <>
          {addAbove}
          <View accessibilityRole="list" style={styles.list}>
            {slots.map((slot, i) => {
              const last = i === slots.length - 1;
              return (
                <View key={slot.id} accessibilityRole={Platform.OS === 'web' ? ('listitem' as never) : undefined} style={styles.row}>
                  <SlotName
                    slot={slot}
                    word="Stufe"
                    theme={theme}
                    touch={touch}
                    autoFocus={focusId === slot.id}
                    onFocused={(revertDraft) => {
                      revert.current = revertDraft;
                      if (focusId === slot.id) setFocusId(null);
                    }}
                    onDraft={(dirty) => setDraftId((cur) => (dirty ? slot.id : cur === slot.id ? null : cur))}
                    onBlurred={() => {
                      revert.current = null;
                      setDraftId((cur) => (cur === slot.id ? null : cur));
                    }}
                    onCommit={(label) => rename(slot, label)}
                  />
                  {/* the last stage is done: it says so, stays at the end and is never removed */}
                  <Text style={[styles.day, { fontFamily: FONT.ui, color: theme.c.muted }]}>{last ? LAST_STAGE_HINT : ''}</Text>
                  <IconButton onPress={() => move(i, -1)} label={`Stufe „${slot.label}“ nach oben`} theme={theme} surface="surface" size={28} disabled={i === 0 || last}>
                    {() => <ChevronUp size={16} color={theme.c.ink2} />}
                  </IconButton>
                  <IconButton onPress={() => move(i, 1)} label={`Stufe „${slot.label}“ nach unten`} theme={theme} surface="surface" size={28} disabled={i >= slots.length - 2}>
                    {() => <ChevronDown size={16} color={theme.c.ink2} />}
                  </IconButton>
                  <IconButton onPress={() => remove(slot)} label={`Stufe „${slot.label}“ entfernen`} theme={theme} surface="surface" size={28} disabled={last || slots.length <= STAGES_MIN}>
                    {() => <X size={15} color={theme.c.bad} />}
                  </IconButton>
                </View>
              );
            })}
          </View>
          <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
            {`Neues landet in „${slots[0]?.label ?? ''}“. Der Pfeil am Element schiebt eine Stufe weiter, in „${slots[slots.length - 1]?.label ?? ''}“ ist es erledigt.`}
          </Text>
          {removeAllBelow}
        </>
      ) : null}
      {mode === 'free' ? (
        <>
          {addAbove}
          <View accessibilityRole="list" style={styles.list}>
            {slots.map((slot, i) => (
              <View key={slot.id} accessibilityRole={Platform.OS === 'web' ? ('listitem' as never) : undefined} style={styles.row}>
                <SlotName
                  slot={slot}
                  theme={theme}
                  touch={touch}
                  autoFocus={focusId === slot.id}
                  onFocused={(revertDraft) => {
                    revert.current = revertDraft;
                    if (focusId === slot.id) setFocusId(null);
                  }}
                  onDraft={(dirty) => setDraftId((cur) => (dirty ? slot.id : cur === slot.id ? null : cur))}
                  onBlurred={() => {
                    revert.current = null;
                    setDraftId((cur) => (cur === slot.id ? null : cur));
                  }}
                  onCommit={(label) => rename(slot, label)}
                />
                {/* an old compartment still bound to a day says so (Altbestand, slotModeOf); new ones never are */}
                {anyBound ? <Text style={[styles.day, { fontFamily: FONT.ui, color: theme.c.muted }]}>{slot.weekday ? weekdayName(slot.weekday) : ''}</Text> : null}
                <IconButton onPress={() => move(i, -1)} label={`Fach „${slot.label}“ nach oben`} theme={theme} surface="surface" size={28} disabled={i === 0}>
                  {() => <ChevronUp size={16} color={theme.c.ink2} />}
                </IconButton>
                <IconButton onPress={() => move(i, 1)} label={`Fach „${slot.label}“ nach unten`} theme={theme} surface="surface" size={28} disabled={i === slots.length - 1}>
                  {() => <ChevronDown size={16} color={theme.c.ink2} />}
                </IconButton>
                <IconButton onPress={() => remove(slot)} label={`Fach „${slot.label}“ entfernen`} theme={theme} surface="surface" size={28}>
                  {() => <X size={15} color={theme.c.bad} />}
                </IconButton>
              </View>
            ))}
          </View>
          {removeAllBelow}
        </>
      ) : null}
      {mode === 'today' ? (
        // r13-g22 (G22-E1): nothing to name or add – what it does, and (in the settings) „Alle entfernen“; with the pictures open
        // the card „Heute“ says the sentence beside its picture already (R13-G22-B1: never twice in the window)
        <>
          {showcase ? null : <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{TODAY_KIND_MORE}</Text>}
          {!frame && removeAllChip ? <View style={styles.chips}>{removeAllChip}</View> : null}
        </>
      ) : null}
      {/* the other questions stay under what asked (the list, the switches, the chips) */}
      {question && question.kind !== 'mode' ? questionRow : null}
    </View>
  );
  return frame ? frame(body, removeAllChip, head) : body;
}

/**
 * The kinds of compartments (U7 requirement 1; headed „Fächer“ since r13-g3): a radio group of cards in the order of
 * SLOT_KIND_CARDS, nothing checked for a column without compartments; a card that is not built yet keeps its place in the list
 * but is not shown (Projekt until U8).
 * Keyboard (web, R13-U7-B1): one stop in the tab order (the chosen card, else the first), ← → ↑ ↓ Home End move the focus between
 * the cards, Space and Enter choose. The choice does not follow the focus (unlike ConfirmDialog's rows): choosing a kind may ask
 * a question that takes the focus, or lay out a project's stages at once – browsing with the arrows must change nothing
 * (the manual activation of the WAI-ARIA tabs pattern; the column colour palette works the same way).
 * r13-u10: `showcase` stacks the cards, each with its loop (KindLoop) and one more sentence; ONE clock drives all three loops
 * (a SharedValue repeated from 0 to 1 every KIND_LOOP_MS, started only while shown and without reduced motion – then still images).
 * `link` („Wie funktionieren Fächer?“ / „Bilder ausblenden“) stands beside the heading – in a window it stands in the window's head
 * instead (R13-FK1-B2); `intro` (the introduction's question) right under the heading, above the cards (R13-FK1-B4: so the
 * headings of the settings' two sections begin at one height; until the Nachbesserung it stood above the heading); `focusRequest`
 * rising moves the focus to the group's tab stop (after the introduction's answer).
 */
function KindCards({
  mode,
  asked = null,
  theme,
  touch,
  onPick,
  showcase,
  colorKey,
  link,
  linkRoom,
  intro,
  focusRequest,
}: {
  mode: SlotModeView | null;
  /** r13-g2 (G2-E2): the card an open question asks about – a dashed accent frame until the answer; the stored one stays chosen. */
  asked?: SlotModeView | null;
  theme: Theme;
  touch: boolean;
  onPick: (mode: SlotModeView) => void;
  showcase: boolean;
  colorKey: CategoryColorKey;
  link: ReactNode;
  /**
   * R13-FK1-B4: the heading's row keeps the link's height while the link waits for the introduction's answer (the settings: beside
   * „Kategorien“ with its link the heading stands at the same height either way; a window has its link in its head).
   */
  linkRoom: boolean;
  intro: ReactNode;
  focusRequest: number;
}) {
  const groupRef = useRef<View>(null);
  const pickRef = useRef(onPick);
  useEffect(() => {
    pickRef.current = onPick;
  });
  const reduced = useReducedMotionLive();
  const week = useAppStore((s) => (showcase ? s.currentWeek : undefined));
  const clock = useSharedValue(0);
  useEffect(() => {
    if (!showcase || reduced) return;
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: KIND_LOOP_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(clock);
  }, [showcase, reduced, clock]);
  useEffect(() => {
    if (focusRequest === 0 || Platform.OS !== 'web') return;
    (groupRef.current as unknown as HTMLElement | null)?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
  }, [focusRequest]);
  useEffect(() => {
    const el = groupRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !el?.addEventListener) return;
    const onKey = (e: KeyboardEvent) => {
      const radios = Array.from(el.querySelectorAll<HTMLElement>('[role="radio"]'));
      const at = radios.indexOf(document.activeElement as HTMLElement);
      if (at < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === ' ' || e.key === 'Spacebar') {
        // RN-Web's Pressable presses a radio on Enter only (Space is for buttons)
        e.preventDefault();
        const kind = radios[at].dataset.slotkind as SlotModeView | undefined;
        if (kind) pickRef.current(kind);
        return;
      }
      const n = radios.length;
      const next =
        e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? (at + 1) % n
          : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? (at - 1 + n) % n
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? n - 1
                : -1;
      if (next < 0) return;
      e.preventDefault();
      radios[next].focus();
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);
  const shown = SLOT_KIND_CARDS.filter((k) => k.ready);
  // the group's one tab stop: the chosen card, else the first
  const stop = Math.max(0, shown.findIndex((k) => k.mode === mode));
  return (
    <View style={styles.kinds}>
      <View style={[styles.kindsHead, linkRoom ? { minHeight: controlSize(LINK_FACE_H, touch) } : null]}>
        <Eyebrow theme={theme} nativeID={KINDS_TITLE_ID} style={styles.kindsTitle}>
          {SLOT_KINDS_TITLE}
        </Eyebrow>
        {link}
      </View>
      {intro}
      <View ref={groupRef} role="radiogroup" aria-labelledby={KINDS_TITLE_ID} style={[styles.kindRow, showcase ? styles.kindColumn : null]}>
        {shown.map((k, i) => {
          const checked = k.mode === mode;
          const isAsked = k.mode === asked && !checked;
          // ink2 on the wash: muted lies below 4.5:1 on accentSoft
          const quiet = checked ? theme.c.ink2 : theme.c.muted;
          const text = (
            <>
              <View style={styles.kindHead}>
                <KindGlyph mode={k.mode} color={checked ? theme.c.accent : theme.c.ink2} />
                <Text numberOfLines={1} style={[styles.kindTitle, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
                  {k.title}
                </Text>
              </View>
              <Text style={[styles.kindHint, { fontFamily: FONT.ui, color: quiet }]}>{k.hint}</Text>
            </>
          );
          return (
            <Pressable
              key={k.mode}
              onPress={() => onPick(k.mode)}
              role="radio"
              aria-checked={checked}
              accessibilityState={{ checked }}
              accessibilityLabel={k.title}
              accessibilityHint={showcase ? `${k.hint}. ${k.more}` : k.hint}
              tabIndex={Platform.OS === 'web' ? (i === stop ? 0 : -1) : undefined}
              {...kindMark(k.mode, mode === null && i === 0, isAsked)}
              style={({ hovered, pressed }: HoverState) => [
                styles.kind,
                showcase ? styles.kindShow : null,
                {
                  minHeight: touch ? TOUCH_TARGET_MIN + 8 : 52,
                  borderColor: checked || isAsked ? theme.c.accent : theme.c.controlEdge,
                  borderStyle: isAsked ? 'dashed' : 'solid',
                  backgroundColor: checked ? theme.c.accentSoft : pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : theme.c.surface,
                },
              ]}
            >
              {showcase ? (
                <>
                  <KindLoop kind={k.mode} clock={clock} still={reduced} theme={theme} colorKey={colorKey} week={week} />
                  <View style={styles.kindText}>
                    {text}
                    <Text style={[styles.kindHint, { fontFamily: FONT.ui, color: quiet }]}>{k.more}</Text>
                  </View>
                </>
              ) : (
                text
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * The introduction's question (r13-u10, U10 requirement 1) above the kinds: „Später“ first, „Ansehen“ after it (the dialogs'
 * order: the quiet answer left, the verb right). A group, not an alert: it interrupts nobody, the window's first focus stays on
 * the cards.
 */
function IntroQuestion({ theme, onAnswer }: { theme: Theme; onAnswer: (look: boolean) => void }) {
  return (
    <View role="group" aria-labelledby={INTRO_ID} {...INTRO_MARK} style={[styles.intro, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text nativeID={INTRO_ID} style={[styles.introText, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
        {SLOT_KINDS_INTRO_QUESTION}
      </Text>
      <View style={styles.introButtons}>
        <Chip label={SLOT_KINDS_INTRO_LATER} theme={theme} webData={SKIP_INITIAL} onPress={() => onAnswer(false)} />
        <Chip label={SLOT_KINDS_INTRO_LOOK} theme={theme} webData={SKIP_INITIAL} onPress={() => onAnswer(true)} />
      </View>
    </View>
  );
}

/**
 * Web mark of a kind's card (`data-slotkind`); `initial` – nothing is chosen yet: the window's first focus is the first card
 * (ColumnSlotsDialog, `[data-initial]` first), else the first field or button of the chosen kind as before; `asked` – an open
 * question asks about this card (`data-slotkindasked`, r13-g2).
 */
function kindMark(mode: SlotModeView, initial: boolean, asked = false): object {
  if (Platform.OS !== 'web') return {};
  return { dataSet: { slotkind: mode, ...(initial ? { initial: '1' } : {}), ...(asked ? { [ASKED_MARK]: '1' } : {}) } };
}

function KindGlyph({ mode, color }: { mode: SlotModeView; color: string }) {
  // r13-g22 (G22-E1): „Heute“ – a day checked off (Sun stands for the light theme)
  if (mode === 'today') return <CalendarCheck size={16} color={color} />;
  if (mode === 'weekdays') return <CalendarDays size={16} color={color} />;
  if (mode === 'stages') return <ListTodo size={16} color={color} />;
  return <LayoutList size={16} color={color} />;
}

/** One compartment's name: Enter or leaving the field saves (empty keeps the old name), Esc reverts the draft and keeps the focus. */
function SlotName({
  slot,
  word = 'Fach',
  theme,
  touch,
  autoFocus,
  onFocused,
  onDraft,
  onBlurred,
  onCommit,
}: {
  slot: ColumnSlot;
  /** What the name belongs to (r13-u8: „Stufe“ in a project). */
  word?: 'Fach' | 'Stufe';
  theme: Theme;
  touch: boolean;
  autoFocus: boolean;
  onFocused: (revert: () => void) => void;
  /** The field holds a draft (its text differs from the stored name) – or no longer. */
  onDraft: (dirty: boolean) => void;
  onBlurred: () => void;
  onCommit: (label: string) => void;
}) {
  const [text, setText] = useState(slot.label);
  const [focused, setFocused] = useState(false);
  const textRef = useRef(slot.label);
  const ref = useRef<TextInput>(null);
  // a name changed from outside (undo, another way) follows while the field rests
  useEffect(() => {
    if (focused) return;
    textRef.current = slot.label;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft follows the stored name while the field rests
    setText(slot.label);
  }, [focused, slot.label]);
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    if (Platform.OS === 'web') (ref.current as unknown as HTMLInputElement | null)?.select?.();
  }, [autoFocus]);
  // the stored name back, the focus stays in the field (P13-B7); a later Esc without a draft closes the dialog
  const revertDraft = () => {
    textRef.current = slot.label;
    setText(slot.label);
    onDraft(false);
  };
  return (
    <TextInput
      ref={ref}
      value={text}
      maxLength={SLOT_LABEL_MAX}
      onChangeText={(v) => {
        textRef.current = v;
        setText(v);
        onDraft(v !== slot.label);
      }}
      onFocus={() => {
        setFocused(true);
        onFocused(revertDraft);
      }}
      onBlur={() => {
        setFocused(false);
        onBlurred();
        if (!textRef.current.trim()) {
          textRef.current = slot.label;
          setText(slot.label);
          return;
        }
        onCommit(textRef.current);
      }}
      onSubmitEditing={() => ref.current?.blur()}
      onKeyPress={(e) => {
        // the settings (their own Esc stack ignores fields) and natively: a draft goes back, and only this key's layer acts
        if (e.nativeEvent.key !== 'Escape' || textRef.current === slot.label) return;
        (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
        revertDraft();
      }}
      selectTextOnFocus={autoFocus}
      accessibilityLabel={word === 'Stufe' ? `Name der Stufe „${slot.label}“` : `Name des Fachs „${slot.label}“`}
      selectionColor={theme.c.accentLine}
      style={[
        styles.name,
        NO_OUTLINE,
        { minHeight: touch ? TOUCH_TARGET_MIN : 30, fontFamily: FONT.ui, color: theme.c.ink, borderColor: focused ? theme.c.accent : theme.c.controlEdge, backgroundColor: theme.c.surface },
      ]}
    />
  );
}

/** „n Elemente kommen nach „Allgemein““ (r12fs/fs4: where the cards of removed compartments go – before „bleiben in der Zelle“). */
function toGeneral(n: number): string {
  return `${elementsLabel(n)} ${n === 1 ? 'kommt' : 'kommen'} nach „Allgemein“`;
}

/** A compartment's name as the board shows it (R13-U7-B2: an old „Montag“ of a „Wochentage“ column reads „Mo“ everywhere). */
function shownName(slot: ColumnSlot, mode: SlotModeView | null): string {
  return slotShownLabel(slot, mode ?? 'free');
}

/** What an open question says. */
function questionText(q: Question, mode: SlotModeView | null): string {
  if (q.kind === 'remove' && q.firstStage !== undefined) return `Stufe „${q.slot.label}“ entfernen? ${elementsLabel(q.count)} ${q.count === 1 ? 'kommt' : 'kommen'} nach „${q.firstStage}“.`;
  if (q.kind === 'remove') return `Fach „${shownName(q.slot, mode)}“ entfernen? ${toGeneral(q.count)}.`;
  if (q.kind === 'removeAll') {
    const what = q.slots.length === 1 ? `Das Fach „${shownName(q.slots[0], mode)}“ entfernen?` : `Alle ${q.slots.length} Fächer entfernen?`;
    const rest = q.count > 0 ? `${toGeneral(q.count)}, Datum und Zeit bleiben.` : q.slots.length === 1 ? 'Es ist leer.' : 'Sie sind leer.';
    return `${what} ${rest}`;
  }
  if (q.kind === 'template') return `Vorlage ${q.label} übernehmen? Aus entfernten Fächern: ${toGeneral(q.count)}.`;
  return kindQuestion(q.mode, q.plan, mode ?? 'free');
}

/** Are exactly the days of template `key` switched on (its chip shows pressed)? */
function sameDays(days: ReadonlySet<Weekday>, key: SlotTemplate): boolean {
  const want = templateDays(key);
  return want.length === days.size && want.every((d) => days.has(d));
}

/** „„A““, „„A“ und „B““, „„A“, „B“ und „C““ – names in a sentence. */
function namesList(names: readonly string[]): string {
  const quoted = names.map((n) => `„${n}“`);
  return quoted.length <= 1 ? (quoted[0] ?? '') : `${quoted.slice(0, -1).join(', ')} und ${quoted[quoted.length - 1]}`;
}

/** What goes (r13-g2, G2-E4): „Das Fach „Uni“ geht“, „Die Fächer „Uni“ und „Arbeit“ gehen“, „Die 5 Fächer gehen“ – a project's are stages. */
function goneText(dropped: readonly ColumnSlot[], from: SlotModeView): string {
  const stages = from === 'stages';
  if (dropped.length === 1) return `${stages ? 'Die Stufe' : 'Das Fach'} ${namesList([shownName(dropped[0], from)])} geht`;
  if (dropped.length <= 3) return `Die ${stages ? 'Stufen' : 'Fächer'} ${namesList(dropped.map((s) => shownName(s, from)))} gehen`;
  return `Die ${dropped.length} ${stages ? 'Stufen' : 'Fächer'} gehen`;
}

/** What happens with the cards of a change to „Eigene“ or „Wochentage“ (G2-E4); nothing for a column without cards. */
function cardsText(plan: SlotKindPlan): string[] {
  if (plan.cards === 0) return [];
  const { toGeneral: general, toOther: other } = plan;
  const own = (n: number) => (n === 1 ? 'seines' : 'ihres');
  let line: string;
  if (general > 0 && other > 0) line = `${toGeneral(general)}, ${other} in das Fach ${own(other)} Tages.`;
  else if (general > 0) line = `${toGeneral(general)}.`;
  else if (other > 0) line = `${elementsLabel(other)} ${other === 1 ? 'kommt' : 'kommen'} in das Fach ${own(other)} Tages.`;
  else line = plan.cards === 1 ? 'Das Element bleibt, wo es ist.' : 'Alle Elemente bleiben, wo sie sind.';
  return [line, 'Datum und Zeit bleiben.'];
}

/**
 * The question of a change of the kind (U7 requirement 1; r13-g2 G2-E4: „Zu „Wochentage“ wechseln?“, without the word „Fächer-Art“):
 * what happens with the compartments – names that go, what is new – and with the cards; dates and times stay. r13-g22 (G22-E1): to
 * „Heute“ the compartments go and „Heute“ comes in the current week, its cards named by their date; from „Heute“ its compartment
 * goes and the new kind begins with its start (planSlotKind), the cards that stood in it named as with any compartment.
 */
export function kindQuestion(mode: 'free' | 'weekdays' | 'stages' | 'today', plan: SlotKindPlan, from: SlotModeView): string {
  const parts: string[] = [`Zu „${kindTitle(mode)}“ wechseln?`];
  if (mode === 'today') {
    const gone = plan.dropped.length > 0 ? `${goneText(plan.dropped, from)}, neu` : 'Neu';
    parts.push(`${gone} ist das Fach „${kindTitle('today')}“ in der aktuellen Woche.`);
    if (plan.cards > 0) parts.push('Was das heutige Datum trägt oder seit einem früheren Tag dieser Woche offen ist, steht dort.', 'Datum und Zeit bleiben.');
    return parts.join(' ');
  }
  if (mode === 'stages') {
    // r13-u8: the compartments go, the stages come; open cards start in the first, done tasks stand in the last
    const names = plan.slots.map((s) => s.label);
    parts.push(`${goneText(plan.dropped, from)}, neu sind die Stufen ${names.join(' · ')}.`);
    if (plan.toFirst) parts.push(`${elementsLabel(plan.toFirst)} ${plan.toFirst === 1 ? 'kommt' : 'kommen'} nach „${names[0]}“.`);
    if (plan.toLast) parts.push(`${plan.toLast === 1 ? '1 erledigtes kommt' : `${plan.toLast} erledigte kommen`} nach „${names[names.length - 1]}“.`);
    if (plan.cards > 0) parts.push('Datum und Zeit bleiben.');
    return parts.join(' ');
  }
  if (mode === 'free' && from === 'today') {
    // r13-g22: „Heute“ brings nothing along – „Eigene“ begins with its one „Neues Fach“
    parts.push(`${goneText(plan.dropped, from)}, neu ist das Fach „${plan.slots[0]?.label ?? NEW_SLOT_LABEL}“.`);
  } else if (mode === 'free') {
    parts.push(from === 'stages' ? 'Die Stufen werden Fächer mit denselben Namen.' : 'Die Fächer behalten ihre Namen und hängen an keinem Tag mehr.');
  } else {
    // „Wochentage“: fresh days (nothing came along) or the compartments that name a day, now bound to it
    const kept = plan.slots.map((s) => s.label);
    const gone = plan.dropped.length > 0 ? goneText(plan.dropped, from) : '';
    const now = plan.fresh
      ? 'neu sind Mo bis Fr'
      : `${namesList(kept)} ${kept.length === 1 ? 'hängt' : 'hängen'} dann an ${kept.length === 1 ? 'seinem' : 'ihrem'} Tag`;
    const sentence = gone ? `${gone}, ${now}.` : `${now}.`;
    parts.push(sentence.charAt(0).toUpperCase() + sentence.slice(1));
  }
  parts.push(...cardsText(plan));
  return parts.join(' ');
}

export interface QuestionAction {
  label: string;
  danger?: boolean;
  onPress: () => void;
}

/** The choices of an open question (besides „Abbrechen“). */
function questionActions(
  q: Question,
  slots: readonly ColumnSlot[],
  save: (next: ColumnSlot[], label: string, as?: SlotModeView | null) => void,
  mode: SlotModeView | null,
): QuestionAction[] {
  if (q.kind === 'remove') {
    return [{ label: 'Entfernen', danger: true, onPress: () => save(slots.filter((s) => s.id !== q.slot.id), `${q.firstStage !== undefined ? 'Stufe' : 'Fach'} „${shownName(q.slot, mode)}“ entfernt`) }];
  }
  if (q.kind === 'removeAll') {
    // toast „<Was> · <Folge>“ (G8), with „Rückgängig“; the column has no kind afterwards
    // r13-g2 (G2-E3): the last compartment by its X or its day's switch says „Entfernen“ and names it in the toast
    const what = q.last ? `Fach „${shownName(q.slots[0], mode)}“ entfernt` : 'Alle Fächer entfernt';
    return [{ label: q.last ? 'Entfernen' : 'Alle entfernen', danger: true, onPress: () => save([], q.count > 0 ? `${what} · ${elementsLabel(q.count)} in „Allgemein“` : what, null) }];
  }
  if (q.kind === 'template') return [{ label: 'Übernehmen', onPress: () => save(q.next, `Fächer ${q.label}`, 'weekdays') }];
  return [{ label: 'Wechseln', onPress: () => save(q.plan.slots, `Fächer: ${kindTitle(q.mode)}`, q.mode) }];
}

/**
 * Web (R13-G2-B1): how far a toast standing at the screen's foot reaches up into the scroll area around `row` (px, with an 8-px
 * gap) – 0 without a toast or where it lies below that area.
 */
function toastClearance(row: HTMLElement): number {
  const toast = row.ownerDocument.querySelector<HTMLElement>('[data-toast="inverse"]');
  if (!toast) return 0;
  let port: HTMLElement | null = row.parentElement;
  while (port && !(port.scrollHeight > port.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(port).overflowY))) port = port.parentElement;
  const bottom = port ? port.getBoundingClientRect().bottom : (row.ownerDocument.defaultView?.innerHeight ?? 0);
  return Math.max(0, Math.round(bottom - toast.getBoundingClientRect().top + 8));
}

/**
 * The open question under the list: what happens, „Abbrechen“ (left, the first focus – G7) and the choices after it (the
 * dangerous verb on the right). r13-u11: the label editor asks with the same row.
 */
export function QuestionRow({ text, actions, theme, onCancel }: { text: string; actions: QuestionAction[]; theme: Theme; onCancel: () => void }) {
  const cancelRef = useRef<View>(null);
  const rowRef = useRef<View>(null);
  // the question takes the focus where it opens (web): Enter or Space cancel, Tab leads to the verb. r13-g2 (G2-E5): then the whole
  // question is brought into view, its text too – the focus alone scrolled only „Abbrechen“ in (the text could stay cut above)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    (cancelRef.current as unknown as HTMLElement | null)?.focus?.({ preventScroll: true });
    const row = rowRef.current as unknown as HTMLElement | null;
    if (!row?.scrollIntoView) return;
    // r13-g10 (R13-G2-B1): a toast standing over the foot of the scroll area (the previous choice's „Rückgängig“, 5 s) would cover
    // the question's buttons – its height and a gap stay free below the question
    row.style.scrollMarginBottom = `${toastClearance(row)}px`;
    row.scrollIntoView({ block: 'nearest' });
  }, [text]);
  return (
    <View ref={rowRef} accessibilityRole="alert" style={[styles.question, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[styles.questionText, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{text}</Text>
      <View style={styles.chips}>
        <View {...INITIAL_MARK}>
          <Chip ref={cancelRef} label="Abbrechen" theme={theme} onPress={onCancel} />
        </View>
        {actions.map((a) => (
          <Chip key={a.label} label={a.label} theme={theme} tone={a.danger ? 'danger' : 'default'} onPress={a.onPress} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  kinds: { gap: 6 },
  // the heading and the link „Wie funktionieren Fächer?“ at its right end (r13-u10)
  kindsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: LINE.eyebrow },
  kindsTitle: { flexShrink: 1 },
  kindRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // the pictures (r13-u10): one card per row, the scene left, the words right
  kindColumn: { flexDirection: 'column', flexWrap: 'nowrap' },
  // two (later three) cards share the row; below 140 px each one takes a row of its own
  kind: { flexGrow: 1, flexBasis: 0, minWidth: 140, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 10, paddingVertical: 8, gap: 2, justifyContent: 'center' },
  kindShow: { flexGrow: 0, flexBasis: 'auto', minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 10, paddingLeft: 8 },
  kindText: { flex: 1, minWidth: 0, gap: 2 },
  intro: { borderWidth: 1, borderRadius: RADIUS.surface, paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 6 },
  introText: { flexGrow: 1, flexShrink: 1, fontSize: TYPE.chip, lineHeight: LINE.chip },
  introButtons: { flexDirection: 'row', gap: 6, marginLeft: 'auto' },
  kindHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kindTitle: { fontSize: TYPE.control, lineHeight: LINE.control, flexShrink: 1 },
  kindHint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  list: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { flex: 1, minWidth: 0, paddingHorizontal: 8, fontSize: TYPE.body, borderWidth: 1, borderRadius: RADIUS.control },
  day: { width: 74, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  hint: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  or: { fontSize: TYPE.chip, lineHeight: LINE.chip, marginLeft: 4 },
  // „Alle entfernen“ at the row's end, apart from the chips that create (it wraps to the next line where they fill it)
  removeAll: { marginLeft: 'auto' },
  // R13-FK1-B2: a window's head row as the categories' (LabelEditor addRow) – the „+“ at its natural width, the link at the end
  headRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  headLink: { marginLeft: 'auto' },
  question: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 10, gap: 8 },
  questionText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
