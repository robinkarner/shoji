// Inspector (Plan §6.5, Design-Runde 2 §5): Papier-Grund (surface2) mit Kante, Kopf mit Eyebrow, randloser Titel,
// Abschnitte mit Hairline-Trenner und Eyebrow (Woche, Tag, Zeit, Dokumente – r12c/p16b1: Chips aller Dokumente des
// Elements, das aktive darunter), ein Feld-Bauteil für alle Eingaben. r13-g9 (N084 V392, N098 V433/V434; G9-E1 to E5): the
// short note stands right under the title row, without a heading, as text at rest (NoteText: a click writes at the place it hit,
// no lasting field); its draft stays here (commitNote, commitOnLeave, commitOpenInputs), and it stands in the panel's first frame.
// RUND = Zustand (Erledigt-Punkt), ECKIG = Struktur (Felder, Stepper, Segmente).
// Nur offen oder zu (r12s/p08, N038 Punkt 8 – überholt, Plan §6.5): EIN Knopf „Schließen“ (X)
// im Kopf hebt die Auswahl auf, wie Esc; Schließen übernimmt offene Eingaben. Element-Leiste rechts (N083, N095, V408;
// r13-g5, r13-g6, r13-g7): on the board, in the calendar and on the pinboard the panel and its overlay stand on the right, the
// edge line towards the view on their left. The heavy part – the document (database load,
// markdown render) – arrives once the panel stands open (useSettledAfterGlide, N046: the opening must feel like Google Calendar); its
// frame stands from the first frame (r13-g10: the read frame without toolbar), so at most one change moves what is below (P08-B11).
// Tastatur (§6.7): unter iOS hebt der ScrollView seine Insets über Tastatur und Toolbar (automaticallyAdjustKeyboardInsets).
// Android läuft edge-to-edge (gradle.properties edgeToEdgeEnabled, ab targetSdk 35 bzw. Android 16 ohnehin erzwungen): Das
// Fenster schrumpft für die Tastatur nicht mehr, adjustResize liefert nur noch Insets, und RN wendet sie nicht an. Der
// Inspector rechnet die Überdeckung darum selbst aus (useAndroidKeyboardOverlap) und kürzt seinen Scroll-Bereich um sie –
// wie früher adjustResize: Android-ScrollView holt das fokussierte Feld bzw. die Cursor-Zeile dann selbst ins Bild.
// Runde 11: kein Verlust von Eingaben – auch Zurück, Abbau und Auswahlwechsel übernehmen offene Entwürfe (Titel, Kurznotiz,
// Von/Bis); ein eben angelegtes Element (D6) öffnet den Titel markiert – r12s/p10 (N044): Esc only ends the edit and an
// unchanged new item stays (before it was discarded). While the title is typed in the card, the title here shows it live (
// N024); a tap on a card the overlay covers edits it here. Am Touch sind die Knöpfe 44 px groß (D7); die Vollbild-Route nimmt in den
// ersten 350 ms nach dem Öffnen keine Tipps an (der zweite Tipp eines Doppeltipps auf das Kasterl landete sonst hier, D12).
// r12fs/fs8 (N056 point 11, V293
// FS-E12, G12): the title row was Titel · Erledigt · Löschen (r13-g8: the bin is in the head now) – the bin
// asks first (ConfirmDialog, G7), the „⋯“
// of KAL-08 is gone. What only that menu offered stands in the panel itself, so no way is lost at the touch: „Aktionen“ after
// „Wiederholen“ (Duplizieren, Kopie nächste Woche, Auf Pinnwand …) and the week list behind the middle of the week stepper. „Fach“
// below the column chips (V289c, FS-E13) puts the item into a compartment by the rules of a drop. Sections in the order of G12,
// the note moved up by r13-g9 (G9-E1): title row → Kurznotiz (no heading) → column → Fach (only with compartments) → Kategorie
// (r14-kf: always; r14-kg1, ME13: one block with „Stufe“/„Fach“, „+“ last, no links – PlaceRows.tsx) → Woche → Tag → Zeit → Wiederholen → Aktionen →
// Dokumente. r14-dz (E45, E46; N268, N283): „Zeit“ and „Wiederholen“ are one form without headings (DetailsForm.tsx: rows
// Zeitangabe, Bereich or Uhrzeit, Dauer as a choice, Wiederholen; the names in their column), „Aktionen“ a list of rows
// (ActionChips `fromDetails`); a line in borderStrong above the form, „Aktionen“ and „Dokumente“.
// r13-u6 (U-E10): an appointment's title row shows the quiet calendar sign instead of „Erledigt“ (an appointment is never done).
// r13-g8 (N082 V387, N095 V409; G8-E1 to E4): the head carries what the item is and what removes it –
// „Aufgabe · Termin“ (ItemKindSwitch) where the eyebrow „Element“ stood, then Löschen, on the phone's route of a pinboard card
// „Kartenmenü“, then Schließen – the pattern of the detail card's head. One place for the kind, also at a recurrence (the store's
// setItemKind asks W-E6 itself); the title row is Titel · Erledigt or the sign, at the content's edge.
// r13-g10 (V388, V411; G10-E1 to E6): the document is one field without a switch – it reads at
// rest, a click writes there, Esc or a click away reads (DocumentEditor `oneField`); its frame before the content is the read
// frame without toolbar. The scroll makes room below the content when the document's anchor needs it (a short panel cannot
// scroll by the toolbar that appears above the field while writing): docScroll, END_SPACE.

import { ChevronLeft, ChevronRight, MoreHorizontal, Trash2, X } from 'lucide-react-native';
import { memo, type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, type TextInput } from '@/ui/common/AppText';
import { SCROLL_AREA_STABLE, scrollBarLane } from '@/ui/common/scrollArea';
import { useShallow } from 'zustand/react/shallow';

import { shownDone } from '@/core/domain/doneFilter';
import { type PickValue, quickChoicesOf } from '@/core/domain/datePick';
import { addWeeks, dateRangeLabel, weekLabel, weekStepText } from '@/core/domain/isoWeek';
import { beforeOf, shiftWeeks } from '@/core/domain/moveRules';
import { isEvent, kindOf } from '@/core/domain/itemKind';
import { precisionLabel, precisionOf } from '@/core/domain/placement';
import { shownNote, shownNoteKind } from '@/core/domain/shortNote';
import type { Id, Item, Patch } from '@/core/domain/types';
import { type DraftFields, draftChanges, followDrafts } from '@/core/domain/viewMemory';
import { TITLE_MAX } from '@/core/domain/validate';
import { INSPECTOR_WIDTH, type SideEdge } from '@/core/layout/breakpoints';
import { rowPlace } from '@/core/layout/detailsForm';
import { panelTwoColumns, TWO_COLUMN_GAP, twoColumnWidth } from '@/core/layout/panelSnap';
import { dayTrackReach, PANEL_STAGE_WIDTHS } from '@/core/layout/panelWidth';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { switchKindOf } from '@/ui/app/kindMenu';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { freeTapCompletesDoubleTap } from '@/ui/board/cardTap';
import { focusItemElement } from '@/ui/board/InlineTitle';
import { anchorOf } from '@/ui/board/popupFocus';
import { useCanvasUi } from '@/ui/canvas/canvasUi';
import { WEB_TRANSITION_MS, whenGlideValuesCommitted } from '@/ui/theme/webTransition';
import { Checkbox } from '@/ui/common/Checkbox';
import { typedCharacter } from '@/ui/common/DateButton';
import { DatePicker } from '@/ui/common/DatePicker';
import { DatePickerLayer } from '@/ui/common/DatePickerLayer';
import { EventMark } from '@/ui/common/EventMark';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { ItemKindSwitch } from '@/ui/common/ItemKindSwitch';
import { NoteText } from '@/ui/common/NoteText';
import { noteDraftDiffers, useOtherNotes, useSeriesNote } from '@/ui/state/seriesNotes';
import { Section } from '@/ui/common/Section';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { useRowWidth } from '@/ui/common/useRowWidth';
import { mayAddDocument } from '@/ui/library/libraryActions';
import { type DocScrollHost, DocumentEditor } from '@/ui/markdown/DocumentEditor';
import { appendKeyIn, NOTE_CHANGED_LABEL, useAppStore } from '@/ui/state/appStore';
import { busyDays, type ItemPick, weekOrDayPatch } from '@/ui/state/itemPicks';
import { useRoutineCircle } from '@/ui/state/routineView';
import { askDeleteItem } from '@/ui/state/itemCommands';
import { useItemDeleteAsk, useTimeFieldRequest, useTitleEdit } from '@/ui/state/itemUi';
import { cancelTitleSession, claimTitle, commitTitleSession, followTitle, leaveTitle, registerTitleWriter, titleCaretHeld, titleMovedOn, titleSessionOf, titleSessionOrphaned, typeTitle, useTitleSession } from '@/ui/state/titleSession';
import { registerOpenDraft } from '@/ui/state/openDrafts';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { ActionChips } from './ActionChips';
import { DocumentChips, DocumentSectionActions, docTabId } from './DocumentChips';
import { DETAILS_DONE, DETAILS_HEAD_BTN, DETAILS_PAD, DETAILS_ROW_H, detailsHeadPadRight } from './detailsRow';
import { FormNote, FormRow, TimeForm, timeFormLayout } from './DetailsForm';
import { DurationSelect } from './DurationSelect';
import { PanelWidthToggle, usePanelContentWidth, usePanelFull } from './PanelWidthToggle';
import { DetailsPlace } from './PlaceRows';
import { ClockFields, ColumnChips, DayChoice, RangeChips, rangeListNeed, TimeModeSwitch, timeDraftResult, useRangeAsked } from './PlaceParts';
import { RangeAdd, type RangeWindowHandle, RangeWindowHost } from './RangeAdd';
import { RepeatSection } from './RepeatSection';
import { TitleField, type TitleFieldProps } from './TitleField';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface InspectorProps {
  itemId: Id;
  onClose: () => void;
  fullscreen?: boolean;
  /**
   * The full-screen page's width (R14-FO-G1: the window less the safe area, at most PHONE_PAGE_MAX_WIDTH) – the content's width
   * before the first layout (the day choice's rows); absent: the window's width, as before.
   */
  pageWidth?: number;
  /**
   * Shield the panel against the second tap of a double tap for DOUBLE_TAP_MS after the mount (r12s/p08): the hull takes its
   * width at once where nothing glides (native in-flow), so the second tap lands on the panel. On the web the window guard
   * (secondTapGuard.web.ts) takes that tap before it reaches anything, and the panel stays tappable while it glides.
   */
  shield?: boolean;
  /**
   * The phone's route of a pinboard item card (r12fs/fs8, Z12/W12): the tap on the card opened the route at once, so the card never
   * stands chosen with its own „⋯“ – the card menu („Nach vorn“, „Einklappen“, „Von der Pinnwand entfernen“ …) sits in the head
   * beside „Schließen“, as in the document route's head („Kartenmenü“), never in the title row. Its button's window rectangle comes
   * along. From 768 px the chosen card carries its menu itself (CanvasCardControls) and the details get none.
   */
  onCardMenu?: (anchor: AnchorRect) => void;
  /** The window edge the panel stands at (r13-g5, sideEdge): the hairline goes on the other side, towards the view. Default left. */
  edge?: SideEdge;
}

/** Sichtbare Höhe der Feldzeilen in den Details (Chips): niedriger als 44 px; am Touch ist die Taste trotzdem 44 px (Chip, D7). */
const FIELD_HEIGHT = DETAILS_ROW_H;
/**
 * Knöpfe in der Titelzeile (Erledigt) und im Kopf (Löschen, Kartenmenü, Schließen; r13-g8, G8-E4) mit Maus; am Touch 44 px (D7):
 * mit Maus 32 px wie Feldzeilen und Stepper, damit hinter einem kurzen Titel freie Fläche bleibt (Doppelklick dort bearbeitet,
 * Design-Runde 9).
 */
const TITLE_BTN = DETAILS_HEAD_BTN;
/** The bin's symbol (16 px, G3). */
const BIN_ICON = 16;
/** Side padding of the panel's content. */
const CONTENT_PAD = DETAILS_PAD;
/** Space below the last line of the details' content; r13-g10: the document's anchor adds room to it while it needs it. */
const END_SPACE = 48;
/** Pfeile des Wochen-Steppers mit Maus; am Touch 44 px (D7). */
const STEP_BTN = 32;
/** The stepper's frame, its two dividers and the middle's padding beside the text (its free width for weekStepText). */
const STEP_BORDER = 1;
const STEP_DIVIDER = 1;
const STEP_PICK_PAD = 6;
/** Advance of a mono character (JetBrains Mono 600/1000 em): the stepper's line counts characters (weekStepText). */
const MONO_ADVANCE_EM = 0.6;

/** Entwurf der Felder samt dem Element, zu dem er gehört (der Inspector bleibt beim Auswahlwechsel montiert). */
interface Drafts extends DraftFields {
  itemId: Id | undefined;
  /** r12fs/fs5 (Z8): the item's fields as the draft last took them over – what the user changed is measured against this. */
  base: DraftFields;
  /** r13-g24: a week item of an existing series – the switch „Für alle Wochen“ (`base`: as taken over) and the answer of G24-E5. */
  series?: { on: boolean; base: boolean; replace: boolean };
}

/** The editable fields of an item as a draft takes them over; r13-g24: the note shown (its own, else the series', G24-E1). */
function draftFieldsOf(item: Item | undefined, seriesNote?: string): DraftFields {
  return { title: item?.title ?? '', note: item ? shownNote(item, seriesNote) : '', start: item?.start ?? '', end: item?.end ?? '' };
}

/** r14-gl7 (KP-12): two draft bases with the same fields. */
function sameDraftFields(a: DraftFields, b: DraftFields): boolean {
  return a.title === b.title && a.note === b.note && a.start === b.start && a.end === b.end;
}

// r14-mw: the check of a typed clock time lives with the clock fields (PlaceParts.tsx) – one rule for the details and the sheet
export { timeDraftResult };

/**
 * Offene Entwürfe eines Elements übernehmen, wenn die Details verschwinden (Zurück, Abbau, Auswahlwechsel; Befund handy-04):
 * nur Geändertes, eine ungültige Uhrzeit fällt weg (keine Meldung mehr möglich). Eine Store-Aktion ohne Toast. r12s/p10 (
 * N044): a new, unchanged item stays as „Neues Element“ (before, D6, it was discarded here).
 * r12fs/fs5 (Anf. 8, Z8): only what the user changed against the draft's base (draftChanges), not against the item as it is now –
 * a hidden view keeps its details open, natively frozen; its draft does not follow a title changed in the shown view and would
 * otherwise write the old title back when it goes.
 */
function commitOnLeave(d: Drafts): void {
  // r14-gl4: the title session the details' title writes is taken with them (a change of selection, the details closed) – read from
  // the session now, never from a render (KP-15); so is one no field writes any more (R14-GL4-B1)
  if (d.itemId) takePanelTitle(d.itemId);
  saveDrafts(d, true);
}

/** r14-gl4: the item's title session ends with the details when their title writes it, or when no field writes it any more. */
function takePanelTitle(id: Id): void {
  if (titleSessionOf(id)?.place === 'panel' || titleSessionOrphaned(id)) commitTitleSession(id);
}

/**
 * r14-gf14 (GF14 requirement 1, Z-2): the open drafts saved NOW, the fields stay open – the app leaves the foreground or the tab is
 * hidden or closed (src/ui/state/openDrafts.ts). As commitOnLeave, but the edit goes on: the title's panel edit is not ended, an
 * invalid clock time stays a draft without a message (the person comes back to it), and the series' note only when it still differs
 * from what the store shows (a second call writes nothing). Returns the clock time as saved (the end may be the app's, R14-GF14-B1),
 * undefined when none was saved.
 */
function saveDraftsNow(d: Drafts): { start: string; end: string } | undefined {
  return saveDrafts(d, false);
}

function saveDrafts(d: Drafts, leaving: boolean): { start: string; end: string } | undefined {
  const id = d.itemId;
  if (!id) return undefined;
  const s = useAppStore.getState();
  const item = s.items[id];
  if (!item) return undefined;
  let savedTime: { start: string; end: string } | undefined;
  const changed = draftChanges(d.base, d);
  const after: Partial<Item> = {};
  const labels: string[] = [];
  // r14-gl4 (KP-15): the title is not a draft of the details any more – the title session saves it (its open draft when the app
  // leaves the foreground, its end with the details: commitOnLeave)
  const n = changed.note?.trim();
  // r13-g24 (G24-E3): a week item's note goes through setItemNote (the series' note or the week's own, its own undo entry)
  const series = d.series && (n !== undefined || d.series.on !== d.series.base || d.series.replace) ? d.series : undefined;
  if (!d.series && n !== undefined && (n || undefined) !== item.note) {
    after.note = n || undefined;
    labels.push(NOTE_CHANGED_LABEL);
  }
  if (changed.start !== undefined && (d.start !== (item.start ?? '') || d.end !== (item.end ?? ''))) {
    const r = timeDraftResult(item, d.start, d.end, s.settings.defaultDurationMin);
    if ('patch' in r && r.patch) {
      Object.assign(after, r.patch);
      labels.push(r.label);
      savedTime = { start: r.patch.start ?? '', end: r.patch.end ?? '' };
    }
  }
  // the details' title edit of this item is over with them (fresh mark, panel edit)
  if (leaving) useTitleEdit.getState().endPanelEdit(id);
  if (labels.length > 0) void s.applyAction(labels.length === 1 ? labels[0] : 'Details geändert', [{ itemId: id, before: beforeOf(item, after), after }], false);
  if (series && (leaving || noteDraftDiffers(item, d.note, series.on, series.replace))) void s.setItemNote(id, d.note, { series: series.on, others: series.replace ? 'replace' : 'keep' });
  return savedTime;
}

/**
 * Android: Wie weit die Tastatur den Inspector unten überdeckt (dp, sonst 0). Gemessen gegen die Fensterlage des Panels
 * (measureInWindow) und die Oberkante der Tastatur (endCoordinates.screenY) – das Panel kann über der Navigationsleiste enden
 * (Tablet) oder bis zum Bildschirmrand reichen (Vollbild, edge-to-edge). Ohne Messung zählt die Tastaturhöhe.
 */
function useAndroidKeyboardOverlap(panel: RefObject<View | null>): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const { screenY, height } = e.endCoordinates;
      const view = panel.current;
      if (!view || !(screenY > 0)) {
        setOverlap(Math.max(0, Math.round(height)));
        return;
      }
      view.measureInWindow((_x, y, _w, h) => setOverlap(Math.max(0, Math.round(y + h - screenY))));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [panel]);
  return overlap;
}

/** Web: Tooltip über das DOM-Attribut `title` (RN-Web 0.21 reicht es am Pressable nicht durch). */
function useWebTitle(text: string): RefObject<View | null> {
  const ref = useRef<View | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (el) el.title = text;
  }, [text]);
  return ref;
}

/**
 * Edge towards the content: the hairline lies on the side of the view (r13-g5: a panel on the right draws it on its left – the
 * details of every view since N083/V408, r13-g5 to r13-g7; a panel on the left would draw it on its right); the full-screen
 * route has none.
 */
function edgeOf(theme: Theme, fullscreen?: boolean, edge: SideEdge = 'left', full = false): object {
  // r14-bf (P35): a panel that fills the view has no view beside it – no line; the content keeps its place (the line's 1 px stays)
  if (full) return edge === 'right' ? { borderLeftWidth: 1, borderLeftColor: 'transparent' } : { borderRightWidth: 1, borderRightColor: 'transparent' };
  if (fullscreen) return { borderRightWidth: 0, borderLeftWidth: 0 };
  if (edge === 'right') return { borderLeftWidth: 1, borderLeftColor: theme.c.border };
  return { borderRightWidth: 1, borderRightColor: theme.c.border };
}

/**
 * The heavy part of the details waits until the panel stands open (r12s/p08, requirement 7): the document – DocumentEditor shows it
 * from the preload store (the selection read it, r12c/p15b) and MarkdownReader renders it only once `settled`; its frame (r13-g10: the read frame without toolbar) is mounted from the
 * first frame, so the hint below it does not move when the content arrives (Nachbesserung P08-B11; the time-range chips are a
 * few Chips and mount at once as well). Head, title, done, category chips, week and day are there from the first frame.
 * Measured before: at CPU ×4 every long task of the opening (67–108 ms) fell into the glide of the board. Per instance: a switch
 * to another item while open loads at once. Native and reduced motion: at once.
 * r14-gl7 (KP-12): as a transition – the board takes the panel's width one glide after the opening, also as a transition
 * (useValueAfterGlide, 40 ms before this); an urgent update here broke into that render and the board laid out again after it.
 * Nachbesserung (R14-GL7-B2, B4): behind that commit, in a task of its own (whenGlideValuesCommitted) – at CPU ×4 the board's render
 * still ran 40 ms later, the transition joined it and both committed in one long frame (iPad hoch). Behind the commit it breaks into
 * nothing, so urgent again: as a transition its render was interrupted and began anew (web: Inspector twice in that frame, one pass
 * thrown away).
 */
function useSettledAfterGlide(): boolean {
  const [settled, setSettled] = useState(WEB_TRANSITION_MS === 0);
  useEffect(() => {
    if (settled) return;
    let cancel = (): void => undefined;
    const t = setTimeout(() => {
      cancel = whenGlideValuesCommitted(() => setSettled(true));
    }, WEB_TRANSITION_MS + 40);
    return () => {
      clearTimeout(t);
      cancel();
    };
  }, [settled]);
  return settled;
}

/**
 * The shield of an in-flow panel for the first moments (`shield`, see `armed` in InspectorImpl): a transparent area above the
 * content that takes the second tap of a double tap and completes it for the first-tapped card. r14-gl7 (KP-12): it arms itself –
 * before, the Inspector held the state and rendered once more with all its children (DocumentEditor) after DOUBLE_TAP_MS, in the
 * iPad profile in the same frame as the settle.
 */
function ArmingShield() {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (armed) return;
    const t = setTimeout(() => setArmed(true), DOUBLE_TAP_MS);
    return () => clearTimeout(t);
  }, [armed]);
  if (armed) return null;
  return (
    <Pressable
      style={[StyleSheet.absoluteFill, styles.shield]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onPress={(e) => freeTapCompletesDoubleTap(e.nativeEvent.pageX, e.nativeEvent.pageY)}
    />
  );
}

/**
 * Kopf mit EINEM Knopf „Schließen“ (X) – in Leiste, Overlay und Vollbild-Route derselbe; er hebt die Auswahl auf bzw. schließt die
 * Route (r12s/p08: den Knopf zum Einklappen gibt es nicht mehr). r13-g8 (G8-E1, E4): with an item the head reads like the detail
 * card's – „Aufgabe · Termin“ in front (it says what the item is; the word „Element“ goes), free space, Löschen, on the phone's route
 * of a pinboard card „Kartenmenü“, Schließen; the buttons 32 px with a mouse, 44 at the touch (controlSize), the X's centre over the
 * done circle's (one axis on the right). The empty state („Kein Element ausgewählt“) keeps the eyebrow „Element“ with Schließen.
 * r14-sl1 (requirement 3): in a side panel the switch „Leiste breiter / schmaler“ left of Löschen (PanelWidthToggle); the head keeps
 * its height (48).
 */
function InspectorHead({ theme, touch, item, onClose, onCardMenu }: { theme: Theme; touch: boolean; item?: Item; onClose: () => void; onCardMenu?: InspectorProps['onCardMenu'] }) {
  const cardMenuRef = useRef<View>(null);
  const cardMenuOpen = useCanvasUi((s) => !!onCardMenu && s.menu?.from === 'details');
  const btn = controlSize(TITLE_BTN, touch);
  return (
    <View style={[styles.head, { paddingRight: detailsHeadPadRight(touch), borderBottomColor: theme.c.border }]} {...HEAD_MARK}>
      {item ? (
        <View style={styles.headKind}>
          {/* quiet like the other fields of the details (no toast) – except when the check goes with it, which the toast says; at a
              week item of a recurrence the store asks „Nur <Tag> · Ab hier · Ganze Routine“ (W-E6, recurringKindHandler) */}
          <ItemKindSwitch theme={theme} touch={touch} height={DETAILS_ROW_H} value={kindOf(item)} onChange={(choice) => void switchKindOf(item, choice, 'panel')} />
        </View>
      ) : (
        <Eyebrow theme={theme}>Element</Eyebrow>
      )}
      <View style={styles.headGap} />
      {/* r14-sl1 (requirement 3, E17): „Leiste breiter / schmaler“ left of the bin – only in a side panel with stages */}
      <PanelWidthToggle theme={theme} size={TITLE_BTN} />
      {item ? <DeleteButton theme={theme} size={btn} face={TITLE_BTN} itemId={item.id} /> : null}
      {onCardMenu ? (
        <IconButton ref={cardMenuRef} onPress={() => anchorOf(cardMenuRef.current, (rect) => onCardMenu(rect))} label="Kartenmenü" theme={theme} popup={{ open: cardMenuOpen }} size={TITLE_BTN}>
          {(c) => <MoreHorizontal size={18} color={c} />}
        </IconButton>
      ) : null}
      <IconButton onPress={onClose} label="Schließen" theme={theme} size={TITLE_BTN}>
        {(c) => <X size={18} color={c} />}
      </IconButton>
    </View>
  );
}

/**
 * The details' title in the title session (r14-gl4, G-E9; N024, N372): it
 * shows the session's draft wherever it is typed, and what is typed here is the draft of every place (the card or block shows it
 * live). Its start takes the caret (a move: nothing saved); Enter takes the session, a blur takes it unless another place of the
 * item takes the caret meanwhile, Esc gives the start back. Its own small subscriber – a keystroke typed elsewhere renders this
 * field, not the whole details. KP-15: the title is not a state of the details – a key typed here renders this field alone
 * (render probe „PanelTitle“), the session holds the draft (commitOnLeave reads it there). The limit of 120 characters (code points,
 * as validateItem) is cut here: the field's own echo is the cut text.
 */
export function LiveTitleField({ itemId, title, onEditingChange, ...rest }: Omit<TitleFieldProps, 'value' | 'onChange' | 'onCommit' | 'onCancel' | 'onStart' | 'holdsCaret'> & { itemId: Id; title: string }) {
  useRenderProbe('PanelTitle');
  const mirrored = useTitleSession((s) => (s.id === itemId ? s.text : undefined));
  const turn = useRef(0);
  const onStart = useCallback(() => {
    turn.current = claimTitle(itemId, 'panel');
  }, [itemId]);
  const change = useCallback(
    (t: string) => {
      // typed without a start of its own, or after another place took the caret (this field kept its focus): it takes it now
      if (turn.current === 0 || !titleSessionOf(itemId) || titleMovedOn(itemId, turn.current)) turn.current = claimTitle(itemId, 'panel');
      const chars = Array.from(t);
      typeTitle(itemId, chars.length > TITLE_MAX ? chars.slice(0, TITLE_MAX).join('') : t, 'panel');
    },
    [itemId],
  );
  const commit = useCallback(
    (byKey?: boolean) => {
      if (byKey) commitTitleSession(itemId);
      else if (!titleMovedOn(itemId, turn.current)) leaveTitle(itemId, turn.current);
    },
    [itemId],
  );
  const cancel = useCallback(() => cancelTitleSession(itemId), [itemId]);
  const holdsCaret = useCallback(() => titleCaretHeld(itemId), [itemId]);
  // a change of the stored title from outside (a sync, an undo): an untouched draft follows it, a typed one stays (followDrafts)
  useEffect(() => {
    followTitle(itemId, title);
  }, [itemId, title]);
  // R14-GL4-B1: while open this field writes the item's title (a session no field writes is taken at the next press)
  const unwrite = useRef<(() => void) | undefined>(undefined);
  const editingChange = useCallback(
    (on: boolean) => {
      if (on && !unwrite.current) unwrite.current = registerTitleWriter(itemId);
      else if (!on && unwrite.current) {
        unwrite.current();
        unwrite.current = undefined;
      }
      onEditingChange?.(on);
    },
    [itemId, onEditingChange],
  );
  useEffect(
    () => () => {
      unwrite.current?.();
      unwrite.current = undefined;
    },
    [],
  );
  return <TitleField value={mirrored ?? title} onStart={onStart} onChange={change} onCommit={commit} onCancel={cancel} holdsCaret={holdsCaret} onEditingChange={editingChange} {...rest} />;
}

/**
 * The limit's note under the details' title while it writes (KP-15: its own subscriber – the details render no more per key): the
 * draft has 120 characters (code points, as validateItem).
 */
function TitleLimitNote({ itemId, title, theme }: { itemId: Id; title: string; theme: Theme }) {
  const full = useTitleSession((s) => Array.from(s.id === itemId ? s.text : title).length >= TITLE_MAX);
  if (!full) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.note, styles.titleNote, { color: theme.c.ink2, fontFamily: FONT.ui }]}>
      {`Höchstens ${TITLE_MAX} Zeichen – weitere werden nicht übernommen.`}
    </Text>
  );
}

/** Visual diameter of the done checkbox in the title row (as before r12s/p04). */
const DONE_SIZE = DETAILS_DONE;
/** Web: `data-panel="details"` on the open details, `data-detailsitem` names the item (r12fs/fs5: which view shows whose details). */
function panelMark(itemId: Id): object {
  return Platform.OS === 'web' ? { dataSet: { panel: 'details', detailsitem: itemId } } : {};
}
/**
 * Natively (NATIV-1, r14-et): the panel always holds its children itself. While the page is not armed it carries `pointerEvents: none`,
 * and Fabric makes such a view a stacking context (ViewShadowNode.cpp); once armed it was none any more, so its children were moved
 * into another native view – the open title of a new item lost the focus some 350 ms after the opening and closed by itself.
 */
const KEEP_CHILDREN = Platform.OS === 'web' ? {} : { collapsable: false };
/** Web: `data-detailshint="1"` on the hint line below the document (tests measure that it does not move while the panel opens). */
const HINT_MARK = (Platform.OS === 'web' ? { dataSet: { detailshint: '1' } } : {}) as object;
/**
 * Web: `data-docsection` on the section „Dokumente“ – 'pending' until the panel stands open, then 'ready' (r13-g10: an item without
 * documents has no chip row whose `data-docchips` told the tests so).
 */
const docSectionMark = (settled: boolean): object => (Platform.OS === 'web' ? { dataSet: { docsection: settled ? 'ready' : 'pending' } } : {});
/** Web: `data-titlerow="1"` on the title row (r13-g8: tests measure the title's width there – Titel · Erledigt or the sign). */
const TITLE_ROW_MARK = (Platform.OS === 'web' ? { dataSet: { titlerow: '1' } } : {}) as object;
/** Web (r14-sz): `data-detailscolumns="2"` on the two-column part, `data-detailscolumn="left|right"` on each column (tests). */
const TWO_COLUMNS_MARK = (Platform.OS === 'web' ? { dataSet: { detailscolumns: '2' } } : {}) as object;
const COLUMN_MARK = {
  left: (Platform.OS === 'web' ? { dataSet: { detailscolumn: 'left' } } : {}) as object,
  right: (Platform.OS === 'web' ? { dataSet: { detailscolumn: 'right' } } : {}) as object,
};
/** Web: `data-detailshead="1"` on the details' head (r13-g8: the kind switch, Löschen, Schließen stand in it). */
const HEAD_MARK = (Platform.OS === 'web' ? { dataSet: { detailshead: '1' } } : {}) as object;
// Web (Nacharbeit Los 1.0.2-B): `data-dayreach` on the day choice's track where it reaches into the padding (dayTrackReach) – the
// overflow guard (waechter-voll) names this designed reach as its one exception; since r14-mw set by DayChoice (PlaceParts.tsx).

/**
 * Round done checkbox in the title row: the shared building block (r12s/p04 req. 3) with the panel tone – open ring in
 * controlEdge (≥ 3:1 on surface2), the square button surface on hover like Delete and More beside it; a tab stop, Space toggles.
 */
function DoneToggle({ theme, done, size, onPress }: { theme: Theme; done: boolean; size: number; onPress: () => void }) {
  return <Checkbox checked={done} theme={theme} size={DONE_SIZE} tone="panel" onToggle={onPress} hitStyle={{ width: size, height: size }} tabStop />;
}

/**
 * An appointment's title row (r13-u6, U-E10): no „Erledigt“ – the quiet calendar sign in the button's box instead, so the title
 * keeps its width when the kind changes (G8-E2: the sign stays in the title row, not in the head); never a target (the switch in
 * the head changes the kind).
 */
function EventPlace({ theme, size }: { theme: Theme; size: number }) {
  return (
    <View style={[styles.titleBtn, { width: size, height: size }]}>
      <EventMark theme={theme} size={DONE_SIZE} />
    </View>
  );
}

/** Web: `aria-haspopup` on a button that opens a dialog (RN has no such prop; RN-Web passes it through). */
const OPENS_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

/**
 * Löschen (r12fs/fs8 Anf. 2; since r13-g8 in the head beside „Schließen“, G8-E1). r14-ru (E30, N237; V293 overruled for a
 * single element): a single item goes at once with „Rückgängig“ in the toast (askDeleteItem); a week item of a series asks (
 * right-aligned below it, ItemDialogs). Symbol ink2 at rest (G3), danger on hover. The
 * question is this bin's (`owner`): it closes when the bin leaves – the phone route going back, the details closing
 * (FS8-DETAILS-LEISTE-B1, as the „⋯“ menu once did) – and only the bin that asked shows it (two details of one item, Z8).
 * Überholt (fs8, V293); „Rückgängig“ takes the slip back.
 */
/**
 * The bin in the head. r13-g10 (R13-G8-B3): built like IconButton beside it – a `face` px face (TITLE_BTN) coloured on hover and
 * press inside the `size` px key (44 at the touch), so bin and X show faces of one size side by side.
 */
function DeleteButton({ theme, size, face, itemId }: { theme: Theme; size: number; face: number; itemId: Id }) {
  const ref = useWebTitle('Element löschen');
  const owner = useId();
  const asking = useItemDeleteAsk((s) => s.ask?.owner === owner && s.ask.itemId === itemId);
  // r14-ru (E30): only a week item of a series opens a question (a dialog); a single item goes at once
  const asks = useAppStore((s) => {
    const rule = s.items[itemId]?.recurrenceId;
    return !!rule && s.seriesSections.has(rule);
  });
  useEffect(() => () => useItemDeleteAsk.getState().closeOf(owner), [owner]);
  return (
    <Pressable
      ref={ref}
      onPress={() => anchorOf(ref.current, (rect, el) => askDeleteItem(itemId, { rect, el }, owner))}
      accessibilityRole="button"
      accessibilityLabel="Element löschen"
      aria-expanded={asks ? asking : undefined}
      {...(asks ? OPENS_DIALOG : null)}
      style={[styles.titleBtn, { width: size, height: size }]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View style={[styles.titleBtn, { width: face, height: face, backgroundColor: pressed || hovered || asking ? theme.c.badSoft : 'transparent' }]}>
          <Trash2 size={BIN_ICON} color={hovered || asking ? theme.c.bad : theme.c.ink2} />
        </View>
      )}
    </Pressable>
  );
}

/** r13-g30: the stepper's open picker – for this item, where its middle stood, (web) the element the focus goes back to. */
interface StepperPick {
  itemId: Id;
  rect: AnchorRect;
  el: HTMLElement | null;
  /** The character typed on the middle that opened it (G27-E1): the field starts with it. */
  seed?: string;
}

/**
 * Wochen-Stepper als EIN Steuerelement: ‹ | KW 41 · 5.–11. Okt | › (Plan §6.5); am Touch 44 px hoch, Pfeile 44 px breit. r12fs/fs8
 * (Anf. 5): the middle is a button, so the touch keeps a way to any week (V052). r13-g30 (G30-E1, G30-E2; a proposal of the
 * Leitung beyond V431): instead of the week list −4 … +4 the middle opens the date picker docked under it in „week or day“ – the
 * quick choices `weekOrDay` (Heute · Morgen · Vorige Woche · Diese Woche · Nächste Woche · In 2 Wochen · In 4 Wochen), the month
 * with the item's week as a band and its day as the face, busy days dotted; a week cell picks the week (`onPick({ week })`: the
 * same change as ‹ ›), a day sets week and day (`{ date }`: as „Tag“). The open window is this component's own state – opening,
 * paging and the keys inside it render neither the details nor anything else. ↓ and a typed character open it as on DateButton.
 */
function WeekStepper({ theme, item, label, width, touch, onPrev, onNext, onPick }: { theme: Theme; item: Item; label: string; width: number; touch: boolean; onPrev: () => void; onNext: () => void; onPick: (value: PickValue) => void }) {
  const btn = controlSize(STEP_BTN, touch);
  const height = touch ? btn : STEP_BTN;
  const pickRef = useWebTitle('Woche wählen');
  const today = useAppStore((s) => s.today);
  const [open, setOpen] = useState<StepperPick | null>(null);
  // the window belongs to the item it opened for: another item in the same details drops it, it never comes back by itself
  const shown = open?.itemId === item.id ? open : null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a stale window is cleared once, never per frame
    if (open && open.itemId !== item.id) setOpen(null);
  }, [open, item.id]);
  const close = useCallback(() => setOpen(null), []);
  const pickLatest = useRef(onPick);
  useLayoutEffect(() => {
    pickLatest.current = onPick;
  });
  const pick = useCallback((v: PickValue) => {
    setOpen(null);
    haptics.tick();
    pickLatest.current(v);
  }, []);
  // read once per opening (and per month inside it), not subscribed
  const marks = useMemo(() => (shown ? busyDays(shown.itemId) : undefined), [shown]);
  // the quick choices' labels: their rows count into the window's height (the frame places it before it is drawn)
  const quick = shown ? quickChoicesOf('weekOrDay', { today }).map((c) => c.label) : undefined;
  const show = (seed?: string) => anchorOf(pickRef.current, (rect, el) => setOpen({ itemId: item.id, rect, el, seed }));
  // web: ↓ and a typed character open the window (G27-E1); Enter and Space are the press's own
  const onKeyDown = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; preventDefault: () => void }) => {
    if (shown) return;
    const ch = typedCharacter(e);
    if (e.key !== 'ArrowDown' && ch === undefined) return;
    e.preventDefault();
    show(ch);
  };
  const webKeys = Platform.OS === 'web' ? { dataSet: { typeopens: '1', weekpick: '1' }, onKeyDown } : {};
  const arrow = (onPress: () => void, a11y: string, icon: (c: string) => ReactNode) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ hovered, pressed }: HoverState) => [styles.stepBtn, { width: btn, height: height - 2, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
    >
      {({ hovered }: HoverState) => icon(hovered ? theme.c.ink : theme.c.ink2)}
    </Pressable>
  );
  // r14-gf8 Nachbesserung (R14-GF8-G4; Überläufe Fund 12): one line at the stepper's fixed height – a week across two months or
  // years in the longest form that fits the middle (weekStepText), never „…“ and never a date broken in two. The stepper's own
  // width (a scroll bar beside the content takes some), until it is measured the content's
  const stepperRef = useRef<View>(null);
  const measured = useRowWidth(stepperRef, true, width);
  const middle = measured.width - 2 * btn - 2 * STEP_DIVIDER - 2 * STEP_BORDER - 2 * STEP_PICK_PAD;
  const text = weekStepText(item.week, Math.floor(middle / (MONO_ADVANCE_EM * TYPE.chip)));
  return (
    <View ref={stepperRef} onLayout={measured.onLayout} style={[styles.stepper, { height, borderColor: theme.c.border, backgroundColor: theme.c.surface }]}>
      {arrow(onPrev, 'Woche zurück', (c) => <ChevronLeft size={16} color={c} />)}
      <View style={[styles.stepDivider, { height: height - 2, backgroundColor: theme.c.border }]} />
      <Pressable
        ref={pickRef}
        onPress={() => show()}
        accessibilityRole="button"
        accessibilityLabel={`Woche wählen: ${label}`}
        aria-expanded={!!shown}
        {...HAS_POPUP_DIALOG}
        {...webKeys}
        style={({ hovered, pressed }: HoverState) => [styles.stepPick, { height: height - 2, backgroundColor: pressed ? theme.c.hover2 : hovered || shown ? theme.c.hover1 : 'transparent' }]}
      >
        <Text numberOfLines={1} style={[styles.stepLabel, { fontFamily: FONT.mono, color: theme.c.ink }]}>
          {text}
        </Text>
      </Pressable>
      <View style={[styles.stepDivider, { height: height - 2, backgroundColor: theme.c.border }]} />
      {arrow(onNext, 'Woche vor', (c) => <ChevronRight size={16} color={c} />)}
      {shown ? (
        <DatePickerLayer anchor={shown.rect} title="Woche" label="Woche wählen" onClose={close} returnTo={shown.el} quick={quick} focusTo={touch && shown.seed === undefined ? 'day' : 'field'}>
          <DatePicker mode="weekOrDay" today={today} value={item.date} week={item.week} quick="weekOrDay" marks={marks} onPick={pick} onClose={close} seed={shown.seed} />
        </DatePickerLayer>
      ) : null}
    </View>
  );
}

/** Web: the middle opens a dialog (the date picker, r13-g30) for assistive technology. */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

// „Fach“/„Stufe“ (r12fs/fs8, V289c, r13-u8) and „Kategorie“ (r13-u11, r14-kf) stand in one block since r14-kg1: PlaceRows.tsx

function InspectorImpl({ itemId, onClose, fullscreen, pageWidth, shield, onCardMenu, edge }: InspectorProps) {
  useRenderProbe('Inspector');
  const theme = useTheme();
  const settled = useSettledAfterGlide();
  // r14-sl1 (E17): the side panel's width in stages (DetailsSide hands it down; überholt: 24 % des Fensters, 320–520 px) – outside a
  // side panel (the page, a test) the narrow stage
  const windowWidth = useWindowDimensions().width;
  const sidePanelWidth = usePanelContentWidth();
  const panelFull = usePanelFull();
  const inSidePanel = sidePanelWidth !== undefined;
  const panelWidth = sidePanelWidth ?? PANEL_STAGE_WIDTHS.medium.narrow;
  const touch = isTouchPointer();
  // Nachbesserung r14-sl1 (R14-SL1-G2): the scroll bar's lane where bars take room (10 px; 0 where they float and natively), read once
  const [lane] = useState(scrollBarLane);
  const btnSize = controlSize(TITLE_BTN, touch);
  const item = useAppStore((s) => s.items[itemId]);
  // the item's documents (r12c/p16b1: ids only – a save of a document never renders the details, L-04) and the one shown below the
  // chips: the one picked (a chip, „Neues Dokument“), else the first; a picked one that went (unhung, deleted) gives way to the first
  const docIds = useAppStore(useShallow((s) => (s.docLinks.get(itemId) ?? []).map((l) => l.documentId)));
  const [pickedDoc, setPickedDoc] = useState<{ itemId: Id; docId: Id } | undefined>(undefined);
  const activeDocId = pickedDoc?.itemId === itemId && docIds.includes(pickedDoc.docId) ? pickedDoc.docId : docIds[0];
  // r13-ms1 (R13-MS1-B3): a pinboard note hung on the task reads and writes in the UI face as on its card, a document in serif
  const noteFace = useAppStore((s) => (activeDocId ? s.docIndex.get(activeDocId)?.kind === 'note' : false));
  // „Neues Dokument“ opens the new document for writing (DocumentEditor writeRequest, as the library does; G10-E5)
  const [docWriteRequest, setDocWriteRequest] = useState(0);
  // web: the chips are the tabs of the editor below (P16B1-B5) – the editor's id, named by the active chip
  const docPanelId = `docpanel${useId().replace(/[^\w-]/g, '')}`;
  const columns = useAppStore((s) => s.columns);
  const timeRanges = useAppStore((s) => s.timeRanges);
  const settings = useAppStore((s) => s.settings);
  const applyAction = useAppStore((s) => s.applyAction);
  const toggleItemDone = useAppStore((s) => s.toggleItemDone);
  // r13-w2 (W-E11): a routine's week item with points – „Erledigt“ switches today when it is due in its week (and shows today's
  // check), else it shows whether the week is done; D and a press say „Tage hakst du über die Punkte ab“
  const routineCircle = useRoutineCircle(itemId);
  // the title opens for editing here (r12s/p10): a new item (D6) fully selected, a card the overlay covers with the caret at the
  // end – never while the same item is edited in its card
  const autoEdit = useTitleEdit((s): 'all' | 'end' | undefined => (s.editingId === itemId || s.panelId !== itemId ? undefined : s.freshId === itemId ? 'all' : 'end'));
  // r14-gl4 (KP-15): the title is no state of the details – the title session holds what is typed (LiveTitleField); the details render
  // when its edit begins and ends (the limit's note), never per key
  const [titleFocused, setTitleFocused] = useState(false);
  // the details' title edit has ended: its fresh mark and the panel edit with it (they open the field only once); stable, so the
  // field reports only real changes
  const onTitleEditing = useCallback(
    (on: boolean) => {
      setTitleFocused(on);
      if (!on) useTitleEdit.getState().endPanelEdit(itemId);
    },
    [itemId],
  );
  // r13-g24 (G24-E1, E2): the note shown is the week's own, else the series' (shownNote); at a week item of an existing series the
  // switch „Für alle Wochen“ and the answer of G24-E5 are drafts like the text – on when the note shown is the series'
  const seriesNote = useSeriesNote(item);
  const shownSeries = !!item && seriesNote.switchable && shownNoteKind(item, seriesNote.note) === 'series';
  const [note, setNote] = useState(() => (item ? shownNote(item, seriesNote.note) : ''));
  const [noteSeries, setNoteSeries] = useState(shownSeries);
  const [noteReplace, setNoteReplace] = useState(false);
  const otherNotes = useOtherNotes(itemId, item?.recurrenceId, seriesNote.switchable && noteSeries);
  const [start, setStart] = useState(item?.start ?? '');
  const [end, setEnd] = useState(item?.end ?? '');
  // zu welchem Element die Entwürfe gehören: zwischen Auswahlwechsel und dem Nachziehen unten gehören sie noch dem alten
  const [draftFor, setDraftFor] = useState<Id | undefined>(item?.id);
  // r12fs/fs5 (Z8): the item's fields as the drafts last took them over (commitOnLeave keeps only what the user changed)
  const [draftBase, setDraftBase] = useState<DraftFields>(() => draftFieldsOf(item, seriesNote.note));
  // Meldung und Ablehnung gelten nur für das Element, an dem sie entstanden: der Inspector bleibt beim Auswahlwechsel montiert
  const [timeError, setTimeError] = useState<{ itemId: Id; message: string } | null>(null);
  const timeMessage = timeError?.itemId === itemId ? timeError.message : '';
  /** Uhrzeit dieses Elements gerade abgelehnt und noch nicht neu getippt – hält Schließen einen Tipp lang auf. */
  const timeRejected = useRef<Id | null>(null);
  // r14-ko (KE4): „Zeitbereich“ chosen while there is no range yet
  const [rangeAsked, askRange] = useRangeAsked(item, timeRanges);
  const rangeHost = useRef<RangeWindowHandle | null>(null);
  const panelRef = useRef<View | null>(null);
  const keyboardOverlap = useAndroidKeyboardOverlap(panelRef);
  // „Uhrzeit …“ of the detail card's time chip (CardChips.tsx; since r14-mw no longer in the item menu): once the item has a clock
  // time and its „Von“ field stands, the field takes the focus
  // (marked, so a typed time replaces 09:00) – once
  const vonRef = useRef<TextInput | null>(null);
  // r12fs/fs5: the details of a hidden view (kept open with its view) leave the request to the shown view's details
  const sceneActive = useViewSceneActive();
  // r12fs/fs8: the pinboard choice of „Aktionen“ – since r14-kl the section's own state (ActionChips.tsx), as in the detail card
  const timeFieldAsked = useTimeFieldRequest((s) => s.itemId === itemId) && sceneActive;
  const hasClockTime = !!item?.start;
  useEffect(() => {
    if (!timeFieldAsked || !hasClockTime) return;
    const raf = requestAnimationFrame(() => {
      const field = vonRef.current;
      if (!field) return;
      field.focus();
      if (Platform.OS === 'web') (field as unknown as HTMLInputElement).select?.();
      useTimeFieldRequest.getState().clear(itemId);
    });
    return () => cancelAnimationFrame(raf);
  }, [timeFieldAsked, hasClockTime, itemId]);
  // Die ersten Augenblicke keine Tipps (zweiter Tipp eines Doppeltipps auf das Kasterl, D12): in der Vollbild-Route fallen sie
  // durch (pointerEvents none); with `shield` (native in-flow, r12s/p08: the panel opens with the first tap and the view jumps
  // under the finger) a transparent shield takes them – and completes a slow double tap for the first-tapped card (cardTap)
  // r14-gl7 (KP-12): the shield arms in its own child (ArmingShield); `armed` here only for the route (fullscreen). Both read once,
  // at the mount, as before.
  const [shielded] = useState(!fullscreen && !!shield);
  const [armed, setArmed] = useState(!fullscreen);
  useEffect(() => {
    if (armed) return;
    const t = setTimeout(() => setArmed(true), DOUBLE_TAP_MS);
    return () => clearTimeout(t);
  }, [armed]);
  // Scroll-Lage für das Dokument (Umschalten Lesen ↔ Schreiben ohne Scroll-Verlust) – nur Refs, kein Render je Scroll-Ereignis
  const scrollRef = useRef<ScrollView | null>(null);
  const scrollMetrics = useRef({ y: 0, viewport: 0, sectionTop: 0 });
  // r14-sz (E18): in the two-column panel the documents' top is the columns' top in the scroll content and its own in the column
  const twoTop = useRef(0);
  const docTop = useRef(0);
  // r14-dz: the form „Zeit“'s top in its column or the scroll content (the repeat section's reveal adds its own top)
  const timeTop = useRef(0);
  const setScrollRef = useCallback((view: ScrollView | null) => {
    scrollRef.current = view;
    scrollMetrics.current.y = 0; // neu montiert (nächste Auswahl nach dem Schließen) steht der Inhalt oben
  }, []);
  // r13-g10: room below the content for the document's anchor (web) – the spacer at the end grows by what the anchor needs beyond
  // the content, and shrinks with the next anchor (back in reading) or with the next item; read and written only through refs
  const endSpaceRef = useRef<View | null>(null);
  const endRoom = useRef(0);
  const docScroll = useMemo<DocScrollHost>(() => {
    const node = () => (Platform.OS === 'web' ? ((scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.() ?? null) : null);
    return {
      // web: from the DOM – the scroll event and the layout report come a frame late, the anchor reads them in the switch's commit
      metrics: () => {
        const n = node();
        return n ? { ...scrollMetrics.current, y: n.scrollTop, viewport: n.clientHeight } : scrollMetrics.current;
      },
      contentTop: (el) => {
        const n = node();
        const box = el as HTMLElement | null;
        if (!n || typeof box?.getBoundingClientRect !== 'function') return undefined;
        return box.getBoundingClientRect().top - n.getBoundingClientRect().top + n.scrollTop;
      },
      scrollTo: (y) => {
        const target = Math.max(0, y);
        const n = node();
        const spacer = endSpaceRef.current as unknown as HTMLElement | null;
        const content = n?.firstElementChild as HTMLElement | null | undefined;
        if (n && content && spacer?.style) {
          // the room the anchor needs beyond the content without the room (never less than the end space of the panel)
          const without = content.getBoundingClientRect().height - endRoom.current;
          // R13-G10-B1: at the top no room at all (a short content would keep a viewport's worth below it)
          const room = target <= 0 ? 0 : Math.max(0, Math.ceil(target - (without - n.clientHeight)));
          if (room !== endRoom.current) {
            endRoom.current = room;
            spacer.style.height = `${END_SPACE + room}px`;
          }
        }
        scrollRef.current?.scrollTo({ y: target, animated: false });
      },
    };
  }, []);
  // the next item starts without the room the previous one's writing needed
  useEffect(() => {
    if (endRoom.current === 0) return;
    endRoom.current = 0;
    const spacer = endSpaceRef.current as unknown as HTMLElement | null;
    if (spacer?.style) spacer.style.height = `${END_SPACE}px`;
  }, [itemId]);
  // Sammelrunde Los 1.0.1 (R14-GF3S-B3, N222): another item starts at its title – the
  // panel kept the previous item's scroll offset (who was low in an appointment saw the middle or the end of the next task).
  // Before the paint, web and app alike; a request of the item menu („Wiederholen …“) reveals its section after the glide.
  const shownItem = useRef(itemId);
  useLayoutEffect(() => {
    if (shownItem.current === itemId) return;
    shownItem.current = itemId;
    scrollMetrics.current.y = 0;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [itemId]);
  // r13-w3: „Wiederholen …“ of the item menu brings the section into view (its top a little below the panel's head)
  const revealInScroll = useCallback((y: number) => scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: false }), []);

  // Offene Entwürfe beim Verlassen übernehmen (Zurück, Abbau, Auswahlwechsel) – handy-04; der Ref hält den letzten Stand
  const seriesDraft = seriesNote.switchable ? { on: noteSeries, base: shownSeries, replace: noteReplace } : undefined;
  // the title as its base: the session saves it (KP-15), the drafts never see it changed
  const drafts = useRef<Drafts>({ itemId: draftFor, base: draftBase, title: draftBase.title, note, start, end, series: seriesDraft });
  useLayoutEffect(() => {
    drafts.current = { itemId: draftFor, base: draftBase, title: draftBase.title, note, start, end, series: seriesDraft };
  });
  // r14-gf14: „Für alle Wochen“ as the drafts last took it over (the switch is touched when it differs from this)
  const takenSeries = useRef(shownSeries);

  // Entwurfsfelder ziehen bei Undo, Import, Abgleich und Auswahlwechsel nach. r14-gf14 (GF14 requirement 2, Z-4): a field the
  // user changed is never overwritten silently by a change of the same item (a sync, the other view's details, an undo of
  // something else) – only untouched fields follow the stock (core followDrafts; the clock times as one edit). Another item:
  // every draft starts from its stock, as before. The note keeps its switch „Für alle Wochen“ and „Ersetzen“ with it.
  useEffect(() => {
    const prev = drafts.current;
    const next = draftFieldsOf(item, seriesNote.note);
    const same = !!item && prev.itemId === item.id;
    const followed = same ? followDrafts(prev.base, prev, next) : { draft: next, base: next, kept: [] };
    const switchTouched = same && !!prev.series && (prev.series.on !== takenSeries.current || prev.series.replace);
    const keepNote = followed.kept.includes('note') || switchTouched;
    // the drafts follow the store's item once per change (a key reset would drop typed text); the title follows in its session
    setNote(keepNote ? prev.note : followed.draft.note);
    if (!keepNote) {
      setNoteSeries(shownSeries);
      setNoteReplace(false);
      takenSeries.current = shownSeries;
    }
    setStart(followed.draft.start);
    setEnd(followed.draft.end);
    setDraftFor(item?.id);
    // r14-gl7 (KP-12): the same base keeps its object – the run after the mount took over what the fields started from and
    // rendered the details once more for an equal base (an opening: 3 renders instead of 2)
    setDraftBase((b) => (sameDraftFields(b, followed.base) ? b : followed.base));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the base follows exactly the fields the drafts follow
  }, [item?.id, item?.title, item?.note, item?.start, item?.end, seriesNote.note, shownSeries]);

  // r14-gf14 (GF14 requirement 1, Z-2): leaving the app (background, a hidden or closed tab) saves the drafts, the fields stay open;
  // Von and Bis show the clock time as saved (R14-GF14-B1: the app may have set the end itself)
  useEffect(
    () =>
      registerOpenDraft(() => {
        const saved = saveDraftsNow({ ...drafts.current });
        if (!saved) return;
        setStart(saved.start);
        setEnd(saved.end);
      }),
    [],
  );
  // aufgeschoben: montiert dasselbe Element sofort wieder (doppeltes Montieren), gilt es nicht als verlassen
  const liveItem = useRef<Id | undefined>(undefined);
  useEffect(() => {
    liveItem.current = itemId;
    return () => {
      const left = { ...drafts.current };
      liveItem.current = undefined;
      setTimeout(() => {
        if (liveItem.current !== left.itemId) commitOnLeave(left);
      }, 0);
    };
  }, [itemId]);

  // Leerzustand (Element fehlt): Kopf mit Schließen, damit Panel und Route nie ohne Ausweg bleiben
  if (!item) {
    return (
      <View style={[styles.panel, { width: panelWidth }, fullscreen && styles.fullscreen, { backgroundColor: theme.c.surface2, ...edgeOf(theme, fullscreen, edge, panelFull) }]}>
        <InspectorHead theme={theme} touch={touch} onClose={onClose} />
        <Text style={[styles.empty, { color: theme.c.muted, fontFamily: FONT.ui }]}>{fullscreen ? 'Dieses Element gibt es nicht (mehr).' : 'Kein Element ausgewählt.'}</Text>
      </View>
    );
  }

  // Entwürfe gehören (noch) einem anderen Element: nichts davon auf dieses schreiben
  const ownDrafts = draftFor === item.id;
  const patch = (label: string, after: Partial<Item>, toast = false) => {
    const p: Patch = { itemId: item.id, before: beforeOf(item, after), after };
    void applyAction(label, [p], toast);
    useTitleEdit.getState().clearFresh(item.id);
  };
  // r13-g30 (G30-E1, requirement 1): the stepper's picker – a week cell (and the week choices) the same change as ‹ › (shiftWeeks:
  // weekday and clock time stay; the end of the target cell), a day the same as „Tag“ (placeOnDay: range and clock time stay), into
  // another week with that week's sort key. Each pick one undo entry through applyAction – routines (a week item with points stays
  // in its week, with its toast), compartments (withCanonicalSlots) and the checks as everywhere. A pick that changes the week names
  // it in a toast with „Rückgängig“, as the week list did; a day of the same week stays quiet, as „Tag“. r13-kd3 (KD3-E1): one rule
  // for the details and the calendar's detail card (itemPicks weekOrDayPatch, core weekOrDayPlan)
  const pickWeekOrDay = (v: PickValue) => {
    const p = weekOrDayPatch(item, v);
    if (p) patch(p.label, p.after, p.toast);
  };

  // r14-gl4: the title session saves the title (LiveTitleField: Enter at once, a blur unless another place takes the caret; white
  // space collapsed as in the card, R13-K1-B3); while it runs the field shows its draft, after it the stored title. Esc gives the
  // start back; the details stay open and a new item stays (r12s/p10 – before, D6, a new item was discarded and the details closed)
  // Enter and Esc in the title hand the focus to the item's card or block, as they do in the card itself – „die Auswahl bleibt (dann
  // wirken die Tastenkürzel wie Entf aufs Kasterl)“ (P10-B1: a tap on a card the overlay covers started the edit here). Since the
  // Sammel-Nachbesserung of Los B (Leitung 2026-10-21) also an edit started in the details themselves (a press on the title, Tab):
  // Delete and the other shortcuts then act on the item, never on the page. The full-page details (phone) keep the focus on their
  // own title (TitleField's fallback), and so does a panel whose card is not on screen
  const focusCardAfterKey = fullscreen ? undefined : () => focusItemElement(item.id);
  // r13-g24 (G24-E3): the note shown and whether the draft differs from it – the text, the switch or „Ersetzen“
  const shown = shownNote(item, seriesNote.note);
  const noteDirty = note.trim() !== shown.trim() || (seriesNote.switchable && (noteSeries !== shownSeries || noteReplace));
  const commitNote = () => {
    if (!ownDrafts) return;
    if (noteDirty) {
      void useAppStore.getState().setItemNote(item.id, note, { series: seriesNote.switchable && noteSeries, others: noteReplace ? 'replace' : 'keep' });
      useTitleEdit.getState().clearFresh(item.id);
    }
    // only white space changed: the note at rest shows the stored text (as the title does)
    else if (note !== shown) setNote(shown);
    // the switch starts the next writing as the note it shows (the store's change resets the drafts anyway)
    setNoteSeries(shownSeries);
    setNoteReplace(false);
  };
  const cancelNote = () => {
    setNote(shown);
    setNoteSeries(shownSeries);
    setNoteReplace(false);
  };
  // Keine stille Reparatur (Plan §5.2): ungültige Eingaben werden gemeldet und zurückgesetzt, nicht umgedeutet.
  // Rückgabe false = Eingabe war ungültig und wurde gemeldet.
  const rejectTime = (message: string): false => {
    setTimeError({ itemId: item.id, message });
    setStart(item.start ?? '');
    setEnd(item.end ?? '');
    timeRejected.current = item.id;
    return false;
  };
  const commitTime = (): boolean => {
    if (!ownDrafts) return true;
    const r = timeDraftResult(item, start, end, settings.defaultDurationMin);
    if ('error' in r) return rejectTime(r.error);
    setTimeError(null);
    timeRejected.current = null;
    if (r.patch) {
      patch(r.label, r.patch);
      // R14-GF14-B1: Von and Bis show what was saved – the app may set the end itself (Von past Bis keeps the duration, Von on a
      // day without a clock time takes the item's); as the title after its save
      setStart(r.patch.start ?? '');
      setEnd(r.patch.end ?? '');
    }
    return true;
  };
  // Neu getippt: eine frühere Ablehnung hält Schließen nicht mehr auf
  const onStartChange = (v: string) => {
    timeRejected.current = null;
    setStart(v);
  };
  const onEndChange = (v: string) => {
    timeRejected.current = null;
    setEnd(v);
  };
  // Schließen nimmt offene Eingaben mit (Titel, Notiz, Von/Bis): am Touch verliert das Feld beim Tipp auf den Kopf nicht
  // sicher den Fokus, und Schließen hängt die Felder ohne onBlur aus. Nur geänderte Entwürfe werden übernommen – ein
  // ungeändertes Feld schreibt nichts (auch kein Nachtrimmen importierter Werte mit Undo-Eintrag).
  // Eine ungültige Uhrzeit hält das Panel einen Tipp lang offen, damit die Meldung sichtbar bleibt statt still zu
  // verschwinden; die Felder stehen danach wieder auf dem gespeicherten Wert, ein zweiter Tipp schließt.
  // Im Web mit Maus verliert Von/Bis schon beim mousedown den Fokus: onBlur lehnt ab, bevor der Klick ankommt – dieselbe
  // Ablehnung (timeRejected) hält den Klick dann ebenso auf. Rückgabe false = Uhrzeit abgelehnt, Panel bleibt offen.
  const commitOpenInputs = (): boolean => {
    // r14-gl4: the details' title writes – its session is taken, read from the session now (KP-15); a session written in the card or
    // block runs on there
    takePanelTitle(item.id);
    if (note !== shown || noteDirty) commitNote();
    const timeDirty = start !== (item.start ?? '') || end !== (item.end ?? '');
    const ok = !timeDirty || commitTime();
    const rejected = timeRejected.current === item.id;
    timeRejected.current = null; // die Ablehnung hält genau diesen einen Tipp auf
    return ok && !rejected;
  };
  const close = () => {
    if (commitOpenInputs()) onClose();
  };
  // r12c/p16b1: a chip shows its document below; „Neues Dokument“ (r13-g10: the symbol beside the heading) makes one (within the
  // free limit), hangs it on the item (one undo entry) and opens it for writing
  const activateDoc = (docId: Id) => {
    if (docId === activeDocId) return;
    setPickedDoc({ itemId: item.id, docId });
    useAppStore.getState().preloadDocument(docId).catch(() => undefined);
  };
  const newDoc = () => {
    if (!mayAddDocument(item.id)) return;
    const forItem = item.id;
    void useAppStore
      .getState()
      .createDocument({ kind: 'document', linkTo: forItem })
      .then((id) => {
        if (!id) return;
        setPickedDoc({ itemId: forItem, docId: id });
        setDocWriteRequest((n) => n + 1);
      });
  };

  const precision = precisionOf(item);
  const col = columns.find((c) => c.id === item.columnId);
  const done = routineCircle ? routineCircle.done : shownDone(item);
  const weekText = `${weekLabel(item.week)} · ${dateRangeLabel(item.week)}`;
  // r14-gf8: the content's width – the rows of the day choice stand from the first frame, natively too (Segmented widthHint).
  // Nachbesserung r14-sl1 (R14-SL1-G2, B2): where bars take room (Windows) the scroll bar lies in the right padding (its lane kept
  // while nothing scrolls, SCROLL_AREA_STABLE; 16 − 10 px padding before it) – the content keeps this width as where bars float,
  // and its right edge stands 16 px from the panel's like the head's X (before: 10 px narrower, the day choice two rows at 384)
  const contentWidth = (fullscreen ? (pageWidth ?? windowWidth) : panelWidth) - 2 * CONTENT_PAD;
  // r14-sz (E18; N235 aus C): from the threshold the side
  // panel shows two columns – left Spalte, Fach, Kategorie, Aktionen, Dokumente, right Woche, Tag, Zeit, Wiederholen, each in
  // today's order; title and note over both. Only in a side panel (not the item's page, not the detail card, not the tray).
  // Nachbesserung (R14-SZ-B2, G1): the threshold less the classic scroll bar's lane, as the board's fuges (panelSnap)
  const two = !fullscreen && inSidePanel && panelTwoColumns(panelWidth, touch, lane);
  // the width a section lays out for: a column's or the content's (the panel's 1-px edge off, as the day choice's content box)
  const sectionWidth = two ? twoColumnWidth(contentWidth - 1) : contentWidth;
  // r14-sl1 (requirement 1): how far the day choice's track reaches into the padding so that its eight touch targets stand in one row
  // (0 with the mouse, where it is wide enough, and where more than DAY_REACH_MAX would be needed – the phone at 360 keeps 4 + 4)
  const dayReach = dayTrackReach(two ? sectionWidth : contentWidth - (fullscreen ? 0 : 1), touch);
  // r14-dz (E45): the form from „Zeit“ on – the names left in their column where the time switch stays whole beside it, else above
  const timeForm = timeFormLayout(two ? sectionWidth : contentWidth - (fullscreen ? 0 : 1), touch);

  // the sections in three groups (r14-sz, E18): where an item is placed, when it is, what more it has – one column: in this order
  // r14-mw (requirement 2): the parts of „Spalte“, „Tag“ and „Zeit“ are the ones of the sheet „Verschieben nach“ (PlaceParts.tsx);
  // a pick here stays quiet as before (the week names itself: weekOrDayPatch)
  const pick = (p: ItemPick) => patch(p.label, p.after, p.toast);
  const columnChips = <ColumnChips theme={theme} item={item} columns={columns} height={FIELD_HEIGHT} style={two ? { marginTop: -(controlSize(FIELD_HEIGHT, touch) - FIELD_HEIGHT) / 2 } : styles.columnRow} onPick={pick} />;
  const placeSections = (
    <>
      {/* Nachbesserung r14-sz (R14-SZ-B4, G2; Attrappe C „SPALTE“): in two columns the column chips under the heading „Spalte“ –
          both columns begin with a heading on one line (left „Spalte“, right „Woche“); one column as before, without one. r14-bf
          (P15): the chips' faces begin on the line of „Woche“'s field – without the 12 px above them, and at the touch without the
          6 px by which a 44-px target is taller than its 32-px face */}
      {two ? (
        <Section theme={theme} title="Spalte" first>
          {columnChips}
        </Section>
      ) : (
        columnChips
      )}

      {/* r14-kg1 (ME13 form E; N321, N319): the row „Stufe“/„Fach“ (not in „Wochentage“, r13-u7, nor in „Heute“, r13-g22) and
          „KATEGORIE“ with its chips and „+“ last (r13-u11; r14-kf E32: whenever the item has a column) – PlaceRows.tsx */}
      {col ? <DetailsPlace theme={theme} item={item} column={col} touch={touch} width={sectionWidth - (two || fullscreen ? 0 : 1)} form={timeForm} active={sceneActive} /> : null}
    </>
  );

  const timeSections = (
    <>
      {/* r14-sz: at the top of the right column without its hairline – its heading level with „Spalte“ beside it */}
      {/* r14-nf (E65; N268): one strength for every section line of the details */}
      <Section theme={theme} title="Woche" first={two} strong>
        <WeekStepper
          theme={theme}
          item={item}
          touch={touch}
          label={weekText}
          width={sectionWidth}
          onPrev={() => patch('Woche zurück', { ...shiftWeeks(item, -1), sortKey: appendKeyIn(addWeeks(item.week, -1), item.columnId, item.id) })}
          onNext={() => patch('Woche vor', { ...shiftWeeks(item, 1), sortKey: appendKeyIn(addWeeks(item.week, 1), item.columnId, item.id) })}
          onPick={pickWeekOrDay}
        />
      </Section>

      <Section theme={theme} title="Tag" strong>
        {/* r14-sl1 (requirement 1 „Tag-Wahl … in jeder Stufe einzeilig“): at the touch the narrow stage (384) leaves 351 px for
            eight 44-px targets and the track's frame (354) – the track reaches 2 px into the padding on both sides (dayTrackReach) */}
        <DayChoice theme={theme} item={item} width={sectionWidth} reach={dayReach} onPick={pick} />
      </Section>

      {/* r14-dz (E45; N268, N283): „Zeit“ and „Wiederholen“ as one form without
          headings under a line in borderStrong – per thing a row, the name in its column (DetailsForm.tsx); r13-kd7: for every
          stage, without a day only „Dauer“ and „Wiederholen“ */}
      <View
        onLayout={(e) => {
          timeTop.current = e.nativeEvent.layout.y;
        }}
      >
        <TimeForm theme={theme} layout={timeForm} touch={touch}>
          {item.date ? (
            <FormRow theme={theme} name="Zeitangabe">
              <TimeModeSwitch theme={theme} item={item} touch={touch} width={timeForm.control} timeRanges={timeRanges} defaultDurationMin={settings.defaultDurationMin} asked={rangeAsked} onAsk={askRange} onPick={pick} />
            </FormRow>
          ) : null}
          {/* Nachbesserung r14-dz (R14-DZ-G3): a list whose names would be cut beside the column takes the whole width under its name;
              r14-ko (KE4): the „+“ that makes a range stands at the end of the name – the row is as high as without it */}
          {precision === 2 || rangeAsked ? (
            <FormRow theme={theme} name="Bereich" place={rowPlace(timeForm, rangeListNeed(timeRanges))} tool={<RangeAdd theme={theme} itemId={item.id} host={rangeHost} />}>
              <RangeChips theme={theme} item={item} timeRanges={timeRanges} flush onPick={pick} />
            </FormRow>
          ) : null}
          {precision === 3 && !rangeAsked ? (
            <FormRow theme={theme} name="Uhrzeit">
              <ClockFields
                theme={theme}
                vonRef={vonRef}
                start={start}
                end={end}
                onStartChange={onStartChange}
                onEndChange={onEndChange}
                onCommit={commitTime}
                onCancelStart={() => setStart(item.start ?? '')}
                onCancelEnd={() => setEnd(item.end ?? '')}
                flush
              />
            </FormRow>
          ) : null}
          {timeMessage ? <FormNote theme={theme} text={timeMessage} /> : null}
          {/* r14-dz: the duration as a choice „45 min ˅“ with „Eigene …“ (one menu of one level, E23); the sheet keeps the chips */}
          <FormRow theme={theme} name="Dauer">
            <DurationSelect item={item} theme={theme} touch={touch} active={sceneActive} />
          </FormRow>
          {/* r13-w3 (W3 requirements 1 to 3): „Wiederholen“ below Zeit – its list and editor mount on demand (requirement 8); its
              top in the scroll content is the form's (and in two columns the columns') top and its own */}
          <RepeatSection theme={theme} item={item} touch={touch} settled={settled} reveal={(y) => revealInScroll((two ? twoTop.current : 0) + timeTop.current + y)} width={sectionWidth} />
        </TimeForm>
        {/* r14-ko (KE4): the window „Zeitbereiche“ of the „+“ above – its own host, it stays when the row „Bereich“ goes */}
        <RangeWindowHost key={item.id} ref={rangeHost} itemId={item.id} panel={panelRef} onPick={pick} />
      </View>
    </>
  );

  const moreSections = (
    <>
      {/* r14-kl: the one section of details and detail card (ActionChips.tsx, its pinboard choice its own) */}
      <ActionChips theme={theme} item={item} touch={touch} height={FIELD_HEIGHT} fromDetails />

      {/* Oberkante des Dokument-Abschnitts im Scroll-Inhalt: Bezug für das Umschalten ohne Scroll-Verlust (r14-sz: in the left
          column its top in the scroll content is the columns' top and its own) */}
      <View
        onLayout={(e) => {
          docTop.current = e.nativeEvent.layout.y;
          scrollMetrics.current.sectionTop = (two ? twoTop.current : 0) + docTop.current;
        }}
        {...docSectionMark(settled)}
      >
        {/* r13-g10 (G10-E1): no switch – the field reads at rest, a click writes, Esc or a click away reads; „Neues Dokument“
            and „Aus Dateien …“ are two small symbols beside the heading, from the first frame */}
        {/* r14-dz (E46): a line in borderStrong above it, as above „Aktionen“ and the form „Zeit“ */}
        <Section theme={theme} title="Dokumente" strong trailing={<DocumentSectionActions itemId={item.id} theme={theme} onNew={newDoc} />}>
          {/* r12c/p16b1: the chips of all the item's documents – mounted once the panel stands open, a row of their height before
              (no jump below); r13-g10: only while the item has documents (their number stands in the first frame) */}
          {docIds.length > 0 ? <DocumentChips itemId={item.id} theme={theme} touch={touch} ready={settled} activeId={activeDocId} onActivate={activateDoc} panelId={docPanelId} widthHint={sectionWidth} /> : null}
          {/* key: one instance per item – autosave, selection and load state never wander to the next item; the active document
              (a switch saves the pending text of the one before first), or a new one created with the first input; the frame
              stands at once, the content shows once the panel stands open (`ready`, useSettledAfterGlide) */}
          <DocumentEditor key={item.id} documentId={activeDocId} createFor={item.id} variant="panel" oneField scrollHost={docScroll} ready={settled} writeRequest={docWriteRequest} family={noteFace ? 'ui' : undefined} tabPanel={settled && activeDocId ? { id: docPanelId, labelledBy: docTabId(docPanelId, activeDocId) } : undefined} />
        </Section>
      </View>
    </>
  );

  return (
    <View
      ref={panelRef}
      // web: marks the details for tests and helpers – every card now carries an „Erledigt“ checkbox too (r12s/p04)
      {...panelMark(item.id)}
      {...KEEP_CHILDREN}
      // Android: unten um die Tastatur gekürzt (Kopfkommentar) – der ScrollView endet über ihr und holt das Feld ins Bild
      style={[
        styles.panel,
        { width: panelWidth },
        fullscreen && styles.fullscreen,
        { backgroundColor: theme.c.surface2, ...edgeOf(theme, fullscreen, edge, panelFull) },
        keyboardOverlap > 0 && { paddingBottom: keyboardOverlap },
        !armed && fullscreen && styles.unarmed,
      ]}
    >
      {shielded ? <ArmingShield /> : null}
      <InspectorHead theme={theme} touch={touch} item={item} onClose={close} onCardMenu={onCardMenu} />
      <ScrollView
        ref={setScrollRef}
        {...SCROLL_AREA_STABLE}
        contentContainerStyle={[styles.content, lane > 0 && { paddingRight: CONTENT_PAD - lane }]}
        keyboardShouldPersistTaps="handled"
        // iOS: Insets folgen Tastatur samt Toolbar (InputAccessoryView), das fokussierte Feld bleibt sichtbar (nur iOS wirksam);
        // Android: Panel unten gekürzt (useAndroidKeyboardOverlap), adjustResize greift edge-to-edge nicht mehr
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollMetrics.current.y = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          scrollMetrics.current.viewport = e.nativeEvent.layout.height;
        }}
      >
        {/* Titel: randlos, direkt editierbar (Google-Geste), Fokus = 2-px-Akzentkante ohne Höhensprung;
            Unterkante in Ruhe = Steuerelement-Grenze controlEdge (≥ 3:1), die border-Hairline lag bei 1,15–1,27:1 */}
        <View style={[styles.titleRow, { marginRight: -(btnSize - DONE_SIZE) / 2 }]} {...TITLE_ROW_MARK}>
          <LiveTitleField
            key={item.id}
            itemId={item.id}
            theme={theme}
            title={item.title}
            done={done}
            touch={touch}
            autoEdit={autoEdit}
            onEditingChange={onTitleEditing}
            onKeyEnd={focusCardAfterKey}
          />
          {isEvent(item) ? <EventPlace theme={theme} size={btnSize} /> : <DoneToggle theme={theme} done={done} size={btnSize} onPress={() => void toggleItemDone(item.id, false)} />}
        </View>
        {titleFocused ? <TitleLimitNote itemId={item.id} title={item.title} theme={theme} /> : null}

        {/* r13-g9 (G9-E1 to E5): the short note right under the title, text at rest, a click writes at the place it hit; Esc
            discards the draft (D18), Enter and a click beside take it over; at most 1.000 characters, from 280 „Als Dokument
            anlegen“ (r13-u1). Per item (key): a switch ends the writing, commitOnLeave takes the draft. A draft that still
            belongs to the item before a switch never shows on the next one */}
        <NoteText
          key={item.id}
          theme={theme}
          variant="panel"
          value={ownDrafts ? note : shown}
          onChange={setNote}
          onCommit={commitNote}
          onCancel={cancelNote}
          onAsDocument={newDoc}
          series={
            seriesNote.switchable ? { shown: shownSeries, on: ownDrafts ? noteSeries : shownSeries, onToggle: setNoteSeries, others: otherNotes, replace: noteReplace, onReplace: setNoteReplace } : undefined
          }
          style={styles.noteRow}
        />

        {two ? (
          // r14-sz (E18): both columns top-aligned, the panel scrolls as a whole
          <View
            style={styles.twoColumns}
            {...TWO_COLUMNS_MARK}
            onLayout={(e) => {
              twoTop.current = e.nativeEvent.layout.y;
              scrollMetrics.current.sectionTop = twoTop.current + docTop.current;
            }}
          >
            <View style={{ width: sectionWidth }} {...COLUMN_MARK.left}>
              {placeSections}
              {moreSections}
            </View>
            <View style={{ width: sectionWidth }} {...COLUMN_MARK.right}>
              {timeSections}
            </View>
          </View>
        ) : (
          <>
            {placeSections}
            {timeSections}
            {moreSections}
          </>
        )}

        {/* the mark sits on a View: RN-Web drops dataSet on Text */}
        <View {...HINT_MARK}>
          <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
            {`${col?.name ?? '–'} · ${weekLabel(item.week)} · ${dateRangeLabel(item.week)} · ${precisionLabel(precision)}`}
          </Text>
        </View>
        <View ref={endSpaceRef} style={styles.endSpace} />
      </ScrollView>
    </View>
  );
}

/**
 * r14-gl7 (KP-12): memo – the panel's hull renders its content anew in each of its own commits (the width's glide, the stage, the
 * route around it); the details render only for their own props, the store and their contexts (before: 6 renders when opening).
 */
export const Inspector = memo(InspectorImpl);

const styles = StyleSheet.create({
  panel: { width: INSPECTOR_WIDTH, height: '100%' },
  endSpace: { height: END_SPACE },
  fullscreen: { width: '100%' },
  // Vollbild-Route kurz nach dem Öffnen: Tipps fallen durch (pointerEvents als Stil, RNW)
  unarmed: { pointerEvents: 'none' },
  // in-flow and overlay shortly after the opening: a shield above the content takes the taps
  shield: { zIndex: 1 },
  // r13-g8: the right padding is set inline (the X's centre over the done circle's: CONTENT_PAD + DONE_SIZE / 2 − button / 2)
  head: { height: 48, flexDirection: 'row', alignItems: 'center', paddingLeft: CONTENT_PAD, gap: 2, borderBottomWidth: 1 },
  // the kind switch keeps its width; the free space between it and the bin is the gap's (G8-E4)
  headKind: { flexShrink: 0 },
  headGap: { flex: 1, minWidth: 8 },
  empty: { padding: 16, fontSize: TYPE.chip, lineHeight: LINE.chip },
  content: { paddingHorizontal: CONTENT_PAD, paddingTop: 12 },
  // the done circle (or the sign) stands at the content's edge: the row reaches (button − circle) / 2 into the right padding (inline)
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  titleBtn: { borderRadius: RADIUS.control, alignItems: 'center', justifyContent: 'center' },
  // the column chips are the section „Spalte“ without a heading: 12 below them to the next hairline, as above (r12fs/fs8, G2 –
  // before, the hairline of „Woche“ stood 0 px under the chips)
  columnRow: { marginBottom: 12 },
  // r14-sz (E18): the two columns side by side, both from the top, 24 px apart
  twoColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: TWO_COLUMN_GAP },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: STEP_BORDER, borderRadius: RADIUS.control, overflow: 'hidden' },
  stepBtn: { alignItems: 'center', justifyContent: 'center' },
  stepPick: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: STEP_PICK_PAD },
  stepDivider: { width: STEP_DIVIDER },
  // inside the middle button (fs8): no flex of its own – the button fills the width, the line sits in its vertical middle
  stepLabel: { alignSelf: 'stretch', textAlign: 'center', fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  titleNote: { marginTop: 4 },
  // the short note close under the title (G9-E1: ≤ 8 px), the column chips 12 below it (rowWrap)
  noteRow: { marginTop: 2 },
  hint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginTop: 12 },
});
