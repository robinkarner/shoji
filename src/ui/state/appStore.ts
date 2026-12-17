// Der In-Memory-Zustand ist die Wahrheit fürs Rendern; das Repository persistiert (Plan §5.7).
// Jede Nutzeraktion: prüfen (I1–I8, Plan §5.2) → Patch sofort anwenden (optimistisch) → persistieren → Undo-Eintrag.
// Ein Zeitstempel je Aktion; No-op-Patches schreiben nichts, ungültige werden mit Toast verworfen (keine stille Reparatur).
// Der Prototyp lädt alle Elemente (Standard-Seed ≈ 1070, Perf-Last mit 5 Spalten ≈ 1340); loadedFrom/To beschreiben nur die Zeilen des Boards (r14-gf15: −52 bis +52 Wochen, ein Sprung zu einem Element außerhalb erweitert sie, reachBoardWeek; core/layout/weekWindow boardFirstWeek).
// Die Uhr („heute“) liest nur dieser Store, immer mit ausdrücklichem Zeitpunkt (todayLocal(new Date())) – der Kern bleibt
// deterministisch (Plan §4.3 Regeln 4–5), Tests stellen die Systemzeit.
//
// Schreiben beim Drop (Plan §5.7, §10.1 Zeile 6): Patches und Undo-Eintrag gehen in EINER Transaktion ins Repository, und
// zwar erst nach dem Render der Änderung (afterSyncRender) – die gemessene DB-Zeit ist dann reine Repository-Zeit.
//
// Schreib-Kette: alles, was Elemente oder das Undo-Log schreibt, läuft im Repository nacheinander in Aufrufreihenfolge
// (enqueueWrite) – Undo-Log und Undo-Stapel im Speicher behalten dieselbe Reihenfolge, und ein Undo nimmt immer den Eintrag
// der Aktion davor, auch wenn deren Schreiben noch läuft. Aktionen, Anlegen und Abgleich ändern den Speicher sofort; Undo,
// Redo, Löschen und Neuaufbau laufen ganz in der Kette, und solange eine davon wartet, reiht sich auch eine neue Aktion
// samt Speicherteil dahinter ein (runStaged).
//
// Tastatur-Drag (Plan §3.1 Tastatur, §6.7 Nr. 4): Leertaste hebt ein Element (keyboardLift), Pfeile verschieben die
// Vorschau nur im Speicher – ohne Persistenz, Undo-Eintrag oder Toast je Schritt –, Leertaste/Enter legt mit EINEM
// Undo-Eintrag Ursprung → Ziel ab, Esc stellt den Ursprung her. Jede andere schreibende Aktion auf Elemente, Spalten,
// Zeitbereiche, Einstellungen oder den ganzen Bestand beendet ein Heben zuerst (settleLift), ein Abgleich nur, wenn er
// Elemente ändert oder Spalten entfernt; Dokumente nicht – der Autosave des Inspectors bräche sonst ein laufendes Heben ab, und
// er berührt weder Lage noch sortKey.
//
// Abgleich (Plan §8.2, syncStore): Seed, Import und Zurücksetzen erhöhen die Bestands-Epoche davor und danach – ein Abgleich,
// der über einen Neuaufbau hinweg läuft, verwirft sein Ergebnis (nie Grabsteine für den alten Bestand). applySyncDiff lässt
// aus, was sich seit dem Lesen des Abgleichs lokal geändert hat (datasetMark); geänderte Dokumente bekommen eine
// Konfliktkopie. Texte schreibt saveDocumentText nur auf die Fassung, auf der der Entwurf beruht, oder auf eine eigene dieser
// App-Sitzung – sonst ebenso als Konfliktkopie. Dokumente, ihr Index und ihre Verknüpfungen: documentSlice.ts (r12c/p15b).
// Undo/Redo prüfen ihr Ziel vorher gegen die aktuellen Spalten und Zeitbereiche (ein Abgleich kann sie entfernt haben).
// One undo stack for all views (C-E2, r12c/p15a Anf. 5): every entry carries the view it was made in (`view`, stamped when it
// is created); undo and redo of an entry of another view first switch there (views.ts, showView – the app injects the router
// as navigator), then apply in front of the user and name the view in the toast.

import { create } from 'zustand';

import { boardEventPlace } from '@/core/domain/boardCreate';
import { addWeeks, compareWeeks, hhmmOf, isoWeekOf, nowMinutesLocal, todayLocal, weekLabel } from '@/core/domain/isoWeek';
import { type DuplicateWhere, duplicatePlan, type MoveTarget, moveItemTo } from '@/core/domain/itemActions';
import { doneManyPlan, moveManyPlan } from '@/core/domain/multiSelect';
import { appendConflictCopy } from '@/core/domain/markdownTasks';
import { applyPatch, beforeOf, moveToCell } from '@/core/domain/moveRules';
import { isStageSource, stageAdvance, stageAdvanceToast, stageControl, stageDoneToggle, stageDropSection, stageFetchToast, stageLockOf, stageRange } from '@/core/domain/stages';
import { byOrderThenId } from '@/core/domain/order';
import { appendKey, appendKeys, cellItems, compareBySortKey, ensureSortKeys, keyForInsert } from '@/core/domain/sortKeys';
import {
  cellIndexForSectionInsert,
  cellSections,
  cellSlotSource,
  effectiveSlotId,
  sectionEndSpot,
  sectionOf,
  slotChangePatches,
  slotCreateFields,
  slotDropLabel,
  slotDropPatch,
  columnSlotErrors,
  slotKindPatches,
  slotListOf,
  type SlotColumn,
  slotModeOf,
  type SlotModeView,
  slotsOf,
  type SlotSource,
  storedSlotMode,
  todaySince,
  withCanonicalSlots,
  withSlots,
  withTodayView,
} from '@/core/domain/slots';
import { labelAppliesIn, labelChoicePatch, labelChoiceToast, labelForName, labelMadeToast, labelsFullText } from '@/core/domain/labels';
import type { Asset, Canvas, CanvasCard, CanvasEdge, CategoryColorKey, Column, ColumnFields, ColumnSlot, DatasetEdit, Document, Id, IsoDate, IsoWeek, Item, ItemDocument, Label, Patch, Recurrence, RecurrenceDay, SectionEdit, Settings, TimeRange, UndoEntry, Weekday } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { defaultColumns as coreDefaultColumns, defaultTimeRanges as coreDefaultTimeRanges } from '@/core/domain/defaults';
import type { OtherNotes } from '@/core/recurrence/seriesNote';
import { type ValidationError, validateItem, validateLabel, validateTimeRangeSet } from '@/core/domain/validate';
import { createRepository } from '@/core/store/createRepository';
import { basesIn, type DatasetBases, datasetEditBases, datasetEditDiff, datasetEditOf, datasetEditSize, datasetViolations, guardedDiffOnMemory } from '@/core/store/datasetEdit';
import { diffRecordsIn, heldDocumentRow, heldInDiff, type HeldMemory, heldOfChangeSet, heldPatches, type HeldRecord, heldRewrite, type HeldRewrite, heldRows, heldSettings, type HeldWrite, memoryBases, memoryRow, patchBases, recordsOf, rowBases, SETTINGS_RECORDS } from '@/core/store/heldWrites';
import { unsavedNames } from '@/core/store/unsavedNames';
import { basesOf, byId, guardedMemoryRows, guardedPatch, guardedSettingsPatch, guardSkips, parentsWithForeignChildren, removableIds, rowToStore, sameRow, sameValue as sameStored } from '@/core/store/rowMerge';
import { liveTabs, onTabReturn, openTabChannel, type TabChannelPort, type TabMessage, tabIdentity } from '@/platform/tabChannel';
import type { ImportStats } from '@/core/exchange/importModes';
import { type ImportMergeStats, mergeImportBundle } from '@/core/store/importMerge';
import { type ChangeSet, changeSetIsEmpty, type DocumentLinkRef, type ExportBundle, mergeSettings, parseExportBundle, type Repository, type RowBases, SEEDED_FLAG, type StoredRecords, type WriteNote } from '@/core/store/repository';
import { DEFAULT_SEED, type SeedParams } from '@/core/store/seed';
import { buildSeedBundle } from '@/core/store/seedVoll';
import { applySectionsVia, hasUndoSections, invertPatches, joinChangeSets, plainSectionChangeSet, type UndoDirection, type UndoHooks, UndoManager, withoutPlainSections } from '@/core/store/undo';
import { mergeFirstTitle } from '@/core/store/undoMerge';
import { diffSyncData, omitFromDiff, type SyncDataDiff, syncRecordKey } from '@/core/sync/materialize';
import { linkId, RECORD_ENTITIES, SETTINGS_ID, splitLinkId, SYNC_LIST_OF, type SyncData, type SyncEntity, syncedSettingsOf, type SyncListKey } from '@/core/sync/schema';
import { IMPORT_UNDO_MAX_CHARS } from '@/core/domain/limits';
import { canAddColumn, canRemoveColumn, insertColumnAt, LAST_COLUMN_REMOVE_HINT, MAX_COLUMNS, moveColumnOrders, nextColumnColorKey } from '@/core/domain/columns';
import { doneInWeeks, hiddenAsDone } from '@/core/domain/doneFilter';
import { canCheck, createdLabel, EVENT_NOT_DONE_TOAST, freshTitle, kindChangeLabel, type KindChoice, kindPatch, otherKind, storedKind } from '@/core/domain/itemKind';
import { boardFirstWeek, windowAtEdge, windowForTop, windowWith } from '@/core/layout/weekWindow';
import type { ToastClear } from '@/core/layout/toastClear';
import { carryOf, carryPatchesOf } from '@/core/domain/todayCarry';
import { errorMessage } from '@/core/domain/errors';
import { documentsStay } from '@/core/domain/viewNames';
import { DEMO_FAILED_TEXT, DEMO_FLAGS, demoForToday, demoPlan } from '@/core/exchange/demoData';
import { demoSource as platformDemoSource, type DemoSource } from '@/platform/demo';
import { startFlow } from '@/dev/deviceLog';
import { markColdStart, recordDbWrite } from '@/dev/perfMarks';
import { draggedItemJs, isDragBusyJs, whenNoDrag } from '@/ui/drag/dragBusy';
import { newId } from '@/platform/ids';
import { currentView, showView, timeViewOf, VIEW_LABEL, type ViewKey } from '@/ui/app/views';
import { takeNextToastClear } from '@/ui/common/toastInset';

import { useColumnEdit, useColumnsEditor, useTitleEdit } from './itemUi';

import { type CanvasActions, type CanvasState, type CardsByCanvas, createCanvasSlice, ensureDefaultCanvas, removalChangeSet, removalSections } from './canvasSlice';
import { createDocumentSlice, type DocumentActions, type DocumentState, type RemovalLinks, type SectionPart } from './documentSlice';
import { createLabelSlice, type LabelActions, type LabelState } from './labelSlice';
import { ADOPT_FROM_HERE, cardChangeOf, createRecurrenceSlice, dayToggleLabel, GOAL_REACHED_TOAST, movesLockedWeek, ONLY_THIS_WEEK_TOAST, type RecurrenceActions, type RecurrenceState, ROUTINE_DAYS_TOAST, ROUTINE_WEEK_TOAST, routineCheckTarget, weekLocked } from './recurrenceSlice';
import { recurringKindHandler } from './recurrenceAsk';
import type { SyncApplyGuard, SyncApplyReport } from './syncStore';
import { type DemoLoad, fetchDemo } from './demoLoad';
import { prepareImportMedia } from './mediaActions';

export interface Toast {
  seq: number;
  text: string;
  canUndo: boolean;
  /** Der Undo-Eintrag, den „Rückgängig“ zurücknimmt; verliert der Toast den Knopf, sobald ein anderer oben liegt. */
  undoEntryId?: Id;
  /** A second action beside „Rückgängig“ (r12c/p17c: „Anzeigen“ after „Auf Pinnwand legen …“). */
  action?: ToastAction;
  /** r14-gf14: stays until its action is pressed or another toast replaces it (no 5-s timer) – „Nicht gespeichert“. */
  sticky?: boolean;
  /**
   * r14-ko (KE3): the toast after an undo – its action is „Wiederholen“ and brings back this entry; it loses the button as soon as
   * another entry (or none) is the next one to redo (dropStaleRedoToast).
   */
  redoEntryId?: Id;
  /** GP3: what the toast keeps clear of (window px) – the card a pull at its grip just resized (toastInset setNextToastClear). */
  clearOf?: ToastClear;
}

/** A toast's second action: its label and what a press does (the toast closes first). */
export interface ToastAction {
  label: string;
  run: () => void;
}

/**
 * r14-wn3 (Paket WN3 requirement 2, LW-1, R14-WSCH-B1): a hint that stands until it is used or closed, also when other toasts come
 * – „Neue Version da · Jetzt laden“. Not a toast: the toast host draws it whenever no toast stands (a toast, even „Nicht
 * gespeichert“, goes first; when it goes, the hint is back), with its action and a close button. Before, the hint was a sticky
 * toast, and any later toast („Titel geändert“) replaced it until the next check.
 */
export interface StandingHint {
  /** Which hint (the new version's commit): one the person closed is not offered again in this tab. */
  id: string;
  seq: number;
  text: string;
  action: ToastAction;
}

/** The entry on top of the undo or redo stack: what it did and where (r12c/p15a, C-E2). */
export interface HistoryTop {
  label: string;
  view: ViewKey;
}

/** Richtung eines Tastaturschritts: ↑/↓ in der Zelle (am Rand in die Nachbarwoche), Woche ±1, Spalte ←/→. */
type KeyboardDir = 'up' | 'down' | 'left' | 'right' | 'weekUp' | 'weekDown';

/** Lage im Board: Zelle (Woche × Spalte) und Einfügeindex – ohne das bewegte Element gezählt (wie DropIntent). */
export interface CellSpot {
  week: IsoWeek;
  columnId: Id;
  /**
   * r12s/p13: section of a cell with compartments – a compartment's index, or the number of compartments for the cards without
   * one; `index` then counts in that section. Absent in a column without compartments (the index counts in the whole cell).
   */
  section?: number;
  index: number;
}

/** Tastatur-Drag: gehobenes Element, Lage beim Heben und aktuelles Ziel (Vorschau nur im Speicher). */
interface KeyboardLift {
  itemId: Id;
  origin: CellSpot;
  target: CellSpot;
  /** Nummer des Hinweis-Toasts – ein Abbruch nimmt ihn weg, solange er noch steht. */
  hintSeq: number;
}

/** Hinweis beim Heben (bis CardView einen eigenen Gehoben-Zustand hat, markiert die Auswahl bzw. der Fokus das Element). */
export const KEYBOARD_LIFT_HINT = 'Gehoben – Pfeile verschieben, Leertaste legt ab, Esc bricht ab';
/** Ausblenden der letzten sichtbaren Spalte (Board ohne Lanes, Anlegen ohne Ziel) wird zentral abgewiesen. */
export const LAST_COLUMN_HINT = 'Mindestens eine Spalte bleibt sichtbar';
/** The undo label of an item's own short note (details, detail card; r13-g24: setItemNote). */
export const NOTE_CHANGED_LABEL = 'Notiz geändert';
/**
 * Titel eines eben angelegten Elements (Runde 11 D6): markiert, Tippen ersetzt ihn. r12s/p10 (N044): unchanged it simply
 * stays – `discardFreshItem` and its toast „Neues Element verworfen“ are gone. r13-g11 (G11-E5): a new task's title „Neue Aufgabe“
 * (until then „Neues Element“), on the phone too; a new appointment's is freshTitle('event').
 */
export const FRESH_ITEM_TITLE = freshTitle('task');

/**
 * Gerätelokale Sync-Flags (syncStore SYNC_FLAGS.deviceId/.hlc): Geräte-ID und Uhr überstehen „Alles löschen“, Import und
 * Seed – sonst schriebe dasselbe Gerät unter neuer ID in den Ordner. Die Basis (sync.base) verfällt dabei bewusst.
 * r13-sic1: ebenso der Schalter „iCloud-Ordner“ (sync.icloudFolder) – eine Einstellung des Geräts, keine Daten.
 * Hier als Text, weil syncStore selbst den appStore importiert (Gleichheit prüft tests/unit/appStore.test.ts).
 */
export const DEVICE_SYNC_FLAGS = ['sync.deviceId', 'sync.hlc', 'sync.icloudFolder'] as const;

export interface AppState extends DocumentState, DocumentActions, CanvasState, CanvasActions, RecurrenceState, RecurrenceActions, LabelState, LabelActions {
  ready: boolean;
  /**
   * r13-s6: every media record by id (small rows – type, size, measures, alt text; never bytes): the pinboard's image cards read
   * their aspect and alt text here, the reader whether a preview exists. Loaded with the data set, kept by every write.
   */
  assets: ReadonlyMap<Id, Asset>;
  columns: Column[];
  timeRanges: TimeRange[];
  settings: Settings;
  items: Record<Id, Item>;
  itemsVersion: number; // steigt bei jeder Item-Änderung (Selector-Invalidierung)
  today: IsoDate;
  currentWeek: IsoWeek;
  loadedFrom: IsoWeek;
  loadedTo: IsoWeek;
  selectedItemId?: Id;
  toast?: Toast;
  /** r14-wn3 (LW-1): the standing hint, drawn by the toast host whenever `toast` is empty (showStandingHint). */
  standingHint?: StandingHint;
  canUndo: boolean;
  canRedo: boolean;
  /** What undo and redo would take back or redo next, and in which view (C-E2: the buttons name both before a switch). */
  undoTop?: HistoryTop;
  redoTop?: HistoryTop;
  /** Laufender Tastatur-Drag (Plan §6.7 Nr. 4), sonst undefined. */
  keyboardLift?: KeyboardLift;

  /** Idempotent: ein laufender Start wird zurückgegeben, nicht wiederholt. */
  init(): Promise<void>;
  /**
   * Patches als EINE Aktion schreiben (ein Undo-Eintrag). `false` = nichts geschrieben: alle Patches No-ops (kein Undo-Eintrag,
   * kein Toast) oder das Ergebnis verletzt I1–I8 (Toast mit Grund, nichts geschrieben). Der Speicher ändert sich synchron vor
   * dem ersten await (MobileBoard.onDrop liest ihn gleich danach) – außer ein Undo, Redo, Löschen oder Neuaufbau wartet noch
   * in der Schreib-Kette: dann läuft die ganze Aktion erst nach ihm (Kopfkommentar).
   */
  applyAction(label: string, patches: Patch[], toast?: boolean): Promise<boolean>;
  /**
   * r13-g24 (G24-E3): take over a short note written at an item (details, detail card) – `text` trimmed, an empty one removes it.
   * With `series` at a week item of an existing series the text becomes the series' note („Für alle Wochen“, setSeriesNote; `others`
   * G24-E5, default „Behalten“), else the item's own note („Notiz geändert“). ONE undo entry; a toast only with `toast` (the detail
   * card's, as before); `false` = nothing changed.
   */
  setItemNote(itemId: Id, text: string, opts?: { series?: boolean; others?: OtherNotes; toast?: boolean }): Promise<boolean>;
  /**
   * Toggle done (checkbox on card, block and chip, details, menu, key D – r12s/p04): one undo entry and the toast „Erledigt“ or
   * „Wieder offen“ with undo (`toast` false: without toast, like the other fields of the details). Computed on the state it
   * acts on, also behind a waiting undo. `false` = nothing written (item gone).
   */
  toggleItemDone(id: Id, toast?: boolean, day?: IsoDate | IsoWeek): Promise<boolean>;
  /**
   * The arrow of a project column (r13-u8, U8 requirement 2): the card into the next stage at its end, from the last but one into
   * the last = done (core stageAdvance); one undo entry, toast „Nach „Do““. `false` = nothing written (no arrow: not a project
   * column, an appointment, a done task).
   */
  advanceStage(id: Id, toast?: boolean): Promise<boolean>;
  /**
   * „holen“ of a project column (r13-u8, U8 requirement 6): its open tasks of past weeks (no appointments, no routine week items)
   * into the current week, in their stage, at the end; their dates move with the week. ONE undo entry with a toast; it moves, it
   * never copies. `false` = nothing to fetch. r13-g23 (G23-E2): in a „Heute“ column its open tasks with a date of past weeks into
   * „Heute“ with today's date, at its end (core todayCarry) – the same line, the same toast.
   */
  fetchStageCarry(columnId: Id, toast?: boolean): Promise<boolean>;
  /**
   * Task or appointment (r13-u6, U-E10): the detail card's button, the menus' „Als Termin“/„Als Aufgabe“, the details' switch and
   * the key K. ONE undo entry; to an appointment the done mark goes in the same entry and the toast says so (kindPatch,
   * kindChangeLabel). `choice` absent = the other kind. `false` = nothing written (item gone, already that kind). r13-w3: on a week
   * item it asks first (W-E6) – `thisItemOnly` is the question's „Nur <Tag>“, the item alone.
   */
  setItemKind(id: Id, choice?: KindChoice, toast?: boolean, opts?: { thisItemOnly?: boolean }): Promise<boolean>;
  /**
   * The label of an item (r13-u11, U11 requirement 2): one of its column's labels, or none (`null`). ONE undo entry (applyAction;
   * on a routine's week item for its whole series, like its title). `toast` false: quiet like the other fields of the details.
   * `false` = nothing written (item gone, that label already, a label of another column).
   */
  setItemLabel(id: Id, labelId: Id | null, toast?: boolean): Promise<boolean>;
  /**
   * r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32; N257): a category named at the item – the field „+ Kategorie“ of the
   * details and the detail card. The name's label in the item's column (core labelForName): a label of the same name is chosen, else
   * a new one is made at the end of the column's list and chosen – the label row, the item's patch and, on a routine's week item, its
   * series (titleRows) in ONE undo entry, its undo takes all of it back. Empty name: nothing; the column full (12) and no such name:
   * nothing, the toast „Höchstens 12 Kategorien je Spalte“. `false` = nothing written.
   */
  createItemLabel(id: Id, name: string): Promise<boolean>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  /**
   * „Erledigt“ of the bar of the multiple choice (r13-u12, U12 requirement 4): checks every open chosen task – when all are done
   * already it reopens them – as ONE undo entry; appointments and routines with points stay, the toast names them (core
   * doneManyPlan). `false` = nothing written.
   */
  setItemsDone(ids: readonly Id[]): Promise<boolean>;
  /**
   * „Verschieben nach …“ of the bar (r13-u12): every chosen card to `target` as ONE undo entry (core moveManyPlan; a routine's week
   * item with points stays in its week). `false` = nothing written.
   */
  moveItems(ids: readonly Id[], target: MoveTarget): Promise<boolean>;
  /** Anlegen mit Undo-Eintrag und Toast. Verletzt das Element I1–I8, wird nichts geschrieben: Toast und InvalidItemError. */
  createItem(partial: Pick<Item, 'title' | 'columnId' | 'week'> & Partial<Item>): Promise<Item>;
  /**
   * Löschen mit Undo (Schnappschuss samt Dokument-Verknüpfungen); Dokumente bleiben in der Bibliothek (Plan §8.3). `label` ist
   * Toast und Undo-Beschriftung (Standard „Element gelöscht“).
   */
  deleteItem(id: Id, label?: string): Promise<void>;
  /**
   * „Neues Element“ in einer Zelle anlegen und den Titel sofort zur Bearbeitung öffnen (Runde 11 D6/D17): `inline` im Kasterl,
   * `details` in den Details (das Titelfeld startet fokussiert und markiert; useTitleEdit.freshId). Each call adds one more item
   * (r12s/p10, N044); an unchanged one stays as „Neue Aufgabe“. undefined, wenn es ungültig wäre (der Toast nennt den Grund).
   * r13-g11 (G11-E5): `kind` 'event' creates an appointment („+ Termin“, Umschalt+N) titled „Neuer Termin“, otherwise the same way.
   */
  addFreshItem(week: IsoWeek, columnId: Id, where: 'inline' | 'details', slotId?: Id, kind?: KindChoice): Promise<Item | undefined>;
  /** Auswahl nur im Zustand (die Routen spiegeln sie selbst in die URL). */
  select(id?: Id): void;
  /** Auswahl setzen UND über die registrierte Route in die URL spiegeln (Esc, Enter, Löschen). */
  selectSynced(id?: Id): void;
  /** Die fokussierte Route registriert hier, wie eine Auswahl in ihre URL kommt (Plan §6.5: URL ist Quelle der Auswahl). */
  setSelectionSync(fn?: (id?: Id) => void): void;
  /** `canUndo` bindet den Rückgängig-Knopf an den obersten Undo-Eintrag (ohne Eintrag: kein Knopf); `action` = zweite Aktion. */
  showToast(text: string, canUndo?: boolean, action?: ToastAction, opts?: { sticky?: boolean; redoEntryId?: Id }): void;
  dismissToast(): void;
  /**
   * r14-wn3 (LW-1): a standing hint („Neue Version da · Jetzt laden“) – shown whenever no toast stands, so it comes back after every
   * other toast; ignored when the person closed the hint with this `id` before (until the tab reloads).
   */
  showStandingHint(hint: { id: string; text: string; action: ToastAction }): void;
  /** The standing hint goes: its action was pressed (`closed` false) or the person closed it (`closed` true: not offered again). */
  endStandingHint(closed: boolean): void;
  /** „Heute“ und aktuelle Woche zum Zeitpunkt `now` nachziehen (Mitternacht, Vordergrund); `true` = der Tag hat gewechselt. */
  refreshToday(now: Date): boolean;
  /**
   * r14-gf15 (requirement 4): the board's rows reach `week` – loadedFrom/loadedTo widen to hold it (a jump to an older element, the
   * board's selection outside its window); nothing changes when they hold it already. The window only ever grows. r14-wo
   * (R14-WO-B1, B2): with `topOf` (the height of the board's view) also enough weeks after it that it can stand on top – a week a
   * view switch hands the board (core/layout/weekWindow windowForTop).
   */
  reachBoardWeek(week: IsoWeek, topOf?: number): void;
  /**
   * r14-hw (SA-N3, E43): the board's rows in view reach from `first` to `last` – near an end of loadedFrom/loadedTo the window grows
   * there by a block (core/layout/weekWindow windowAtEdge); nothing changes elsewhere. The window only ever grows.
   */
  reachBoardEdge(first: IsoWeek, last: IsoWeek): void;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  putColumn(column: Column): Promise<void>;
  putColumns(columns: Column[]): Promise<void>;
  deleteColumn(id: Id, moveItemsTo?: Id): Promise<void>;
  /** Ein-/Ausblenden; Ausblenden ist rückgängig zu machen (Toast „Spalte ausgeblendet · Rückgängig“, D10). */
  toggleHiddenColumn(id: Id): Promise<void>;
  /** Nur ausblenden (Menü, Taste H, Auge im Bearbeitungsmodus, Handy) – mit Undo-Eintrag und Toast (Runde 11 D10). */
  hideColumnUndoable(id: Id): Promise<void>;
  /**
   * Neue Spalte „Neue Spalte“ anlegen (am Ende oder an Position `at` der Reihenfolge) und ihren Namen sofort zur Bearbeitung
   * öffnen (Kopf im Board bzw. Feld im Bearbeitungsmodus). Bei acht Spalten nichts anlegen, Toast „Höchstens 8 Spalten“ (D16).
   * Rückgabe: Id der neuen Spalte oder undefined.
   */
  addColumn(at?: number): Id | undefined;
  /**
   * Move a column to `toIndex` in the order of all columns (r12s/p12: drag a head in the edit mode, the arrows of the column
   * manager): the others close up, orders 0..n-1. Undoable (toast „Spalte verschoben · Rückgängig“; undo takes back only the
   * orders). Resolves to false when nothing moved.
   */
  moveColumn(id: Id, toIndex: number): Promise<boolean>;
  /** Recolour a column (r12s/p12: the palette in the edit mode), undoable (toast „Spaltenfarbe geändert · Rückgängig“). */
  setColumnColor(id: Id, colorKey: CategoryColorKey): Promise<boolean>;
  /**
   * Set the compartments of a column (r12s/p13 requirement 2: create, rename, reorder, remove) as ONE undo entry: the column's
   * list and the cards that follow it (slotChangePatches – a removed compartment leaves its cards in the cell, a renamed one
   * moves the dates of its cards to its new weekday). An invalid list is refused with a toast. Resolves to false when nothing
   * changed. r13-u7: `mode` – the kind the compartments have afterwards (absent = the column's stored kind); a column without
   * compartments carries none (storedSlotMode). A change of the kind of a column that had compartments places its cards by
   * slotKindPatches (dates and times stay) in the same entry.
   */
  setColumnSlots(columnId: Id, slots: ColumnSlot[], label?: string, mode?: SlotModeView): Promise<boolean>;
  /**
   * Zeitbereiche ändern oder neu anlegen (Kalender, Einstellungen): prüft den ganzen Satz (Format, Von < Bis, keine
   * Überschneidung – I7), setzt den Stand sofort, schreibt einen Undo-Eintrag und meldet sich mit Rückgängig-Toast.
   * false = abgelehnt (Grund als Toast), nichts geschrieben. r14-ko: `toast` false = still (wie applyAction).
   */
  updateTimeRanges(next: TimeRange[], label: string, toast?: boolean): Promise<boolean>;
  deleteTimeRange(id: Id): Promise<void>;
  /** Testdaten laden (ersetzt den Bestand, leert das Undo-Log); merkt die Parameter gerätelokal in settings.seedQuery. */
  loadSeed(params?: Partial<Omit<SeedParams, 'currentWeek' | 'now'>>): Promise<void>;
  /**
   * r13-ad1 (AD-E7): the demo data set replaces the stored one like the test data – moved to the week of today (demoForToday), its
   * pictures into the byte store (prepareImportMedia), undo empty, device-local settings kept, seedQuery null; then the flags
   * `werbung.kennung` and `werbung.neu` (= `stamp`, '' for a start without „neu“). Only init calls it, and only with the marker.
   */
  loadDemo(demo: DemoLoad, stamp: string): Promise<void>;
  resetAll(): Promise<void>;
  /** Export ohne gerätelokale Einstellungen (DEVICE_LOCAL_SETTINGS). */
  exportJson(): Promise<string>;
  /**
   * Media records into the repository through the write chain (r13-s6): no undo entry – a medium is content addressed and stays
   * until its cleanup; what an action changes is the text that points at it. Its bytes lie in the platform's store before.
   */
  putAssets(assets: Asset[]): Promise<void>;
  /**
   * The text alternative of a medium (r13-s6 requirement 4: „Alternativtext bearbeitbar“) – an image card's description; a
   * document's link carries its own in the text. ONE undo entry; '' removes it.
   */
  setAssetAlt(id: Id, alt: string): Promise<void>;
  /** Ersetzt den Bestand; die gerätelokalen Einstellungen dieses Geräts bleiben – bis auf seedQuery (null: keine Testdaten). */
  importJson(json: string): Promise<void>;
  /**
   * Import with a sync target connected (r13-s1b requirement 4): merge with the data set instead of replacing it – by id, the
   * younger `updatedAt` wins, a differing document text stays as a conflict copy (core/store/importMerge.ts). Applied like a
   * sync (no undo entry, no rebuild): base and binding of the sync stay, the next run sends the changes. Settings and sync
   * flags stay this device's. Throws with a German message when the file cannot be imported.
   */
  mergeImportJson(json: string): Promise<ImportMergeStats>;
  /**
   * Import of a package, a backup or Markdown files (r13-s5 requirement 3): `plan` gets this device's data set (read after every
   * pending write) and returns the data set after the import (src/core/exchange/importModes.ts). The difference is applied like
   * a sync – memory first, then the repository, in the write chain; a connected sync sends it like any local change – and kept as
   * ONE undo entry `label` (DatasetEdit) when its rows fit IMPORT_UNDO_MAX_CHARS. Nothing to change: no entry. An import too
   * large for an entry empties undo and redo (R13-S5-B2): their entries would act on the data set the import replaced.
   */
  applyImport(plan: (local: ExportBundle) => { bundle: ExportBundle; stats: ImportStats }, label: string): Promise<{ stats: ImportStats; changes: number; undoable: boolean }>;
  /**
   * Before an import (R13-S5-B2): what `applyImport` with this plan would change and whether it fits one undo entry – the same
   * plan and difference, nothing written. The summary warns when it does not fit.
   */
  previewImport(plan: (local: ExportBundle) => { bundle: ExportBundle; stats: ImportStats }): Promise<{ changes: number; undoable: boolean }>;
  /**
   * Änderungen eines Abgleichs übernehmen (Plan §8.2): ohne Undo-Eintrag, ohne Toast, ohne neue Ops; Speicher zuerst (ein
   * Zustand), dann Repository. Dokumente löscht documents.delete samt Verknüpfungen; was sich nicht anwenden lässt
   * (unlesbare Verknüpfungs-Ids), bleibt lokal und steht in `skipped`.
   * Mit `guard` (Stand beim Lesen des Abgleichs): Neuaufbau seither → nichts angewandt (`discarded`). Datensätze, die sich
   * seither lokal geändert haben, bleiben lokal und stehen in `deferred` (der nächste Abgleich schickt sie); ein so geändertes
   * Dokument, das auch der Abgleich ändert, bekommt die fremde Fassung mit der lokalen als Konfliktkopie darunter (Toast).
   */
  applySyncDiff(diff: SyncDataDiff, guard?: SyncApplyGuard): Promise<SyncApplyReport>;

  /** Tastatur-Drag: Element heben (Hinweis-Toast). `false` = unbekannt, nicht auf dem Board oder schon ein Heben aktiv. */
  liftKeyboard(id: Id): boolean;
  /** Gehobenes Element einen Schritt verschieben – nur im Speicher. `false` = kein Schritt möglich (Rand, ausgeblendet). */
  moveKeyboardLift(dir: KeyboardDir): boolean;
  /** Ablegen: EIN Undo-Eintrag Ursprung → Ziel und ein Toast; an der Ausgangsstelle nichts. */
  dropKeyboardLift(): Promise<boolean>;
  /** Abbruch: Ursprung im Speicher wiederherstellen, Hinweis weg. */
  cancelKeyboardLift(): void;
  /** Strg/Cmd+Shift+Pfeil ohne Heben: Woche ±1 bzw. Nachbarspalte, ans Ende der Zielzelle; ausgeblendete Quellspalte → nichts. */
  nudgeItem(id: Id, dir: NudgeDir): Promise<boolean>;
  /**
   * „Verschieben nach …“ (r12c/p18, the item menu, Alt+1…7 / Alt+0): week, column, day, time range or clock time as ONE undo
   * entry. The compartment follows the date (withCanonicalSlots); a result that breaks I1–I8 is refused with a toast. `false` =
   * nothing written (already there, not possible, item gone).
   */
  moveItem(id: Id, target: MoveTarget): Promise<boolean>;
  /**
   * Duplicate (r12c/p18, menu, Strg/Cmd+D, Umschalt+D): `cell` = right below the original, `nextWeek` = the same place one week
   * on. One undo entry; the documents of the original are hung on the copy as well (never copied, Konzept §15). `id` is the copy's
   * id when the caller wants it up front (an inline title edit opens on it at once, as with `addFreshItem`). undefined = refused.
   */
  copyItem(id: Id, where: DuplicateWhere, copyId?: Id): Promise<Item | undefined>;
  /**
   * „Fach“ in the details (r12fs/fs8 Anf. 7, V289c, W25): puts the item at the end of compartment `slotId` of its cell (`null` =
   * „Allgemein“) by the rules of a drop (boardPlacement) – a weekday compartment sets the date to that day, „Allgemein“ takes a
   * date that would put the card into a compartment, with its time, and says so in a toast with „Rückgängig“ (never silent).
   * ONE undo entry. `false` = nothing written (already there, no compartments, item gone).
   */
  placeInSlot(itemId: Id, slotId: Id | null): Promise<boolean>;
}

/** Anlegen abgelehnt: das Element verletzt I1–I8 (Plan §5.2); es wurde nichts geschrieben. */
export class InvalidItemError extends Error {
  readonly errors: ValidationError[];
  constructor(errors: ValidationError[]) {
    super(errors.map((e) => e.message).join(', '));
    this.name = 'InvalidItemError';
    this.errors = errors;
  }
}

/**
 * Gerätelokale Einstellungen (Entscheidung 32, §5.1, §7.5): alles, was nur die Darstellung auf DIESEM Bildschirm betrifft —
 * Ausblenden samt „im Kalender trotzdem zeigen“, eingeklappte Abschnitte, Ablage-Zeile (null = je nach Breite), Theme
 * („gerätegeweit“, Auto folgt dem System), Dichte (Auto folgt Zeiger und Breite), Stundenhöhe (Zoom per Pinch/Strg+Rad, §6.4)
 * das Perf-HUD und die zuletzt geladenen Testdaten-Parameter. Sie fehlen im Export, und ein Import behält die Werte des Zielgeräts. Mit dem Bestand wandern die
 * Planungs-Einstellungen: Zeitbereiche an/aus, Raster, Standarddauer, Wochenkante, Erledigte ausblenden, Spaltenbreite, Unterspalten.
 * (Das Feld der eingeklappten Details-Leiste entfiel mit r12s/p08; ein älterer Export mit dem Feld wird ohne es importiert, siehe types.ts.)
 */
export const DEVICE_LOCAL_SETTINGS = [
  'hiddenColumnIds',
  'showHiddenInCalendar',
  'collapsedColumnIds',
  'trayCollapsed',
  'theme',
  'density',
  'hourHeightPx',
  'hud',
  'seedQuery',
] as const satisfies readonly (keyof Settings)[];

type DeviceLocalKey = (typeof DEVICE_LOCAL_SETTINGS)[number];

function deviceLocalOf(settings: Settings): Pick<Settings, DeviceLocalKey> {
  const out: Partial<Settings> = {};
  for (const key of DEVICE_LOCAL_SETTINGS) (out as Record<string, unknown>)[key] = settings[key];
  return out as Pick<Settings, DeviceLocalKey>;
}

function withoutDeviceLocal(settings: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = { ...settings };
  for (const key of DEVICE_LOCAL_SETTINGS) delete out[key];
  return out;
}

/** null und undefined heißen in Patches beide „Feld fehlt“ (applyPatch löscht bei beidem). */
const sameValue = (a: unknown, b: unknown) => (a ?? undefined) === (b ?? undefined);

function samePartial(a: Partial<Item>, b: Partial<Item>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Item)[]);
  for (const k of keys) if (!sameValue(a[k], b[k])) return false;
  return true;
}

/**
 * Patches gegen den aktuellen Stand normalisieren: Vorher-Zustand neu erheben (Undo stellt genau das wieder her, was da war),
 * No-ops verwerfen (before = after oder after = Ist-Zustand, z. B. Loslassen an der Ausgangsstelle) und Patches auf
 * verschwundene Elemente auslassen. Mehrere Patches auf dasselbe Element werden der Reihe nach verrechnet. Die `id` ist
 * unveränderlich (sie markiert Existenz-Patches, s. creationPatch); ein Patch, der sie berührt, fällt weg.
 */
function normalizePatches(items: Record<Id, Item>, patches: Patch[]): { patches: Patch[]; next: Record<Id, Item> } {
  const next = { ...items };
  const out: Patch[] = [];
  for (const p of patches) {
    const cur = next[p.itemId];
    if (!cur || 'id' in p.after || samePartial(p.before, p.after)) continue;
    if ((Object.keys(p.after) as (keyof Item)[]).every((k) => sameValue(cur[k], p.after[k]))) continue;
    out.push({ itemId: p.itemId, before: beforeOf(cur, p.after), after: p.after });
    next[p.itemId] = applyPatch(cur, p.after);
  }
  return { patches: out, next };
}

const cellKeyOf = (i: Pick<Item, 'week' | 'columnId'>) => `${i.week}|${i.columnId}`;

function cellsFor(items: Record<Id, Item>, wanted: Set<string>): Map<string, Item[]> {
  const cells = new Map<string, Item[]>();
  for (const it of Object.values(items)) {
    const key = cellKeyOf(it);
    if (!wanted.has(key)) continue;
    const list = cells.get(key);
    if (list) list.push(it);
    else cells.set(key, [it]);
  }
  return cells;
}

/**
 * I1–I8 für die geänderten Elemente nach dem Patch. Gemeldet wird nur, was der Patch NEU verletzt: eine Altlast (z. B. eine
 * sortKey-Dublette aus dem Import) blockiert keine andere Änderung am selben Element. Eine Dublette gilt nur dann als alt,
 * wenn Zelle und Schlüssel gleich bleiben.
 */
function newViolations(
  prev: Record<Id, Item>,
  next: Record<Id, Item>,
  ids: Id[],
  meta: Pick<AppState, 'columns' | 'timeRanges'>,
): { item: Item; errors: ValidationError[] } | undefined {
  const wanted = new Set<string>();
  for (const id of ids) {
    if (prev[id]) wanted.add(cellKeyOf(prev[id]));
    wanted.add(cellKeyOf(next[id]));
  }
  const before = cellsFor(prev, wanted);
  const after = cellsFor(next, wanted);
  for (const id of ids) {
    const old = prev[id];
    const cur = next[id];
    const known = new Set(old ? validateItem(old, { ...meta, cellItems: before.get(cellKeyOf(old)) }).map((e) => e.code) : []);
    if (old && (cellKeyOf(old) !== cellKeyOf(cur) || old.sortKey !== cur.sortKey)) known.delete('SORT_DUPLICATE');
    const errors = validateItem(cur, { ...meta, cellItems: after.get(cellKeyOf(cur)) }).filter((e) => !known.has(e.code));
    if (errors.length) return { item: cur, errors };
  }
  return undefined;
}

const reasonOf = (errors: Pick<ValidationError, 'message'>[]) => errors.map((e) => e.message).join(', ');

/**
 * Existenz-Patch fürs Anlegen mit Undo: `before: { id: undefined }` → `after: <ganzes Element>`. Feldweise gelesen heißt
 * „ohne id“ „gibt es nicht“; invertPatches macht daraus das Entfernen, und das Undo-Log trägt ihn unverändert
 * (undefined → null). Normale Patches berühren `id` nie — `'id' in after` unterscheidet sie eindeutig.
 */
function creationPatch(item: Item): Patch {
  return { itemId: item.id, before: { id: undefined }, after: { ...item } };
}

const isExistencePatch = (p: Patch) => 'id' in p.after;

/**
 * A column with the fields of an undo entry's column edit (undo/redo of a move, recolour or compartments, r12s/p12): null (or
 * undefined) as the kind is „Eigene“, the absent field (r13-u5w1); „none“ as compartments is the absent field (r12s/p13).
 */
function columnWithFields(c: Column, f: ColumnFields, at: number): Column {
  const { slotMode, ...rest } = f;
  const merged: Column = { ...c, ...rest, updatedAt: at };
  if ('slotMode' in f) {
    if (slotMode) merged.slotMode = slotMode;
    else delete merged.slotMode;
  }
  return 'slots' in f ? withSlots(merged, f.slots ?? []) : merged;
}

/** „Heute“ aus der Uhr – die einzige Stelle des Stores, die sie liest (Kern-Funktionen bekommen den Zeitpunkt übergeben). */
const localToday = (): IsoDate => todayLocal(new Date());

/** Kanonische Testdaten-Angabe wie im Perf-Export (Plan §9 `?seed=42&weeks=26&cols=5&perCell=10`). */
const seedQueryOf = (p: Pick<SeedParams, 'seed' | 'weeks' | 'cols' | 'perCell' | 'docs' | 'canvas' | 'routines' | 'links' | 'notes' | 'profile'>): string =>
  // r14-gf12: a profile fixes its own stock – its name is the whole query (seedSwitch.formatSeedQuery)
  p.profile ? `seed=${p.profile}` : `seed=${p.seed}&weeks=${p.weeks}&cols=${p.cols}&perCell=${p.perCell}${p.docs ? `&docs=${p.docs}` : ''}${p.canvas ? `&canvas=${p.canvas}` : ''}${p.routines ? `&routines=${p.routines}` : ''}${p.links ? `&links=${p.links}` : ''}${p.notes ? `&notes=${p.notes}` : ''}`;

/**
 * Einen Mikrotask-Takt abgeben. Eine Store-Änderung rendert React im Mikrotask, den set() angemeldet hat (zustand →
 * useSyncExternalStore, SyncLane) – wer danach awaitet, läuft erst nach diesem Render samt seinen Effekten.
 */
const afterSyncRender = (): Promise<void> => Promise.resolve();

/**
 * Schlüssel fürs Einfügen am Board-Index `index` (gezählt wie das Board: ohne das Element, Erledigte ausgeblendet, falls
 * eingestellt). Gerechnet wird gegen die VOLLE Zelle: ein ausgeblendetes Erledigtes zwischen zwei sichtbaren Nachbarn bekäme
 * sonst denselben Schlüssel (I8-Dublette → Ablegen abgelehnt), und eine Neu-Nummerierung nur der sichtbaren träfe dessen
 * Schlüssel. Das Element landet direkt vor seinem sichtbaren Nachfolger, ohne Nachfolger am Zellende.
 */
export function boardInsertKey(
  items: Record<Id, Item>,
  hideDone: boolean,
  week: IsoWeek,
  columnId: Id,
  itemId: Id,
  index: number,
): { sortKey: string; rekey: Patch[] } {
  const full = cellItems(items, week, columnId, itemId);
  if (!hideDone) return keyForInsert(full, index);
  const visible = full.filter((i) => !hiddenAsDone(i));
  const i = Math.max(0, Math.min(visible.length, index));
  return keyForInsert(full, i < visible.length ? full.indexOf(visible[i]) : full.length);
}

// --- Tastatur (Plan §3.1, §6.7 Nr. 4) – reine Teile, in Vitest geprüft (tests/unit/appStoreKeyboard.test.ts) -----------

/**
 * Ein Schritt des Tastatur-Drags: ↑/↓ wandern in der Zelle und am Rand in die Nachbarwoche (oben ans Ende, unten an den
 * Anfang), Woche ±1 (Strg/Cmd+Shift+↑/↓) behält den Index geklemmt, ←/→ wechseln in die sichtbare Nachbarspalte (Index
 * geklemmt). `cellLength` = Elemente einer Zelle OHNE das gehobene; Wochen bleiben im Board-Fenster `bounds`.
 * undefined = kein Schritt (Rand des Fensters bzw. der Spalten, ausgeblendete Spalte: kein Sprung in eine beliebige).
 */
const NO_SLOTS: readonly ColumnSlot[] = [];

export function keyboardLiftStep(
  at: CellSpot,
  dir: KeyboardDir,
  visibleColumnIds: readonly Id[],
  cellLength: (week: IsoWeek, columnId: Id, section?: number) => number,
  bounds: { from: IsoWeek; to: IsoWeek },
  /** The compartments of the cell (r13-g21: per week – a „Heute“ column has its compartment only in today's week). */
  slotsOfColumn: (columnId: Id, week: IsoWeek) => readonly ColumnSlot[] = () => NO_SLOTS,
  /**
   * r13-u8: the section the lifted card takes on entering this column when it is a project (its stages are its only sections – no
   * „Allgemein“): a done task the last stage, any other card the first (U8 requirement 10); undefined = not a project.
   */
  stageEntry: (columnId: Id) => number | undefined = () => undefined,
): CellSpot | undefined {
  const inBounds = (week: IsoWeek) => compareWeeks(week, bounds.from) >= 0 && compareWeeks(week, bounds.to) <= 0;
  // r12s/p13 (requirement 5 „Tastatur-Drag: Pfeile wandern durch die Fächer wie durch Zellen“): a cell with compartments is a
  // stack of sections – its compartments, then the cards without one; ↑/↓ go through them, at the cell's edge into the next week
  const spot = (week: IsoWeek, columnId: Id, section: number | undefined, index: number): CellSpot => (section === undefined ? { week, columnId, index } : { week, columnId, section, index });
  const sectionsIn = (columnId: Id, week: IsoWeek) => {
    const n = slotsOfColumn(columnId, week).length;
    return n > 0 ? (stageEntry(columnId) !== undefined ? n : n + 1) : 0;
  };
  if (dir === 'left' || dir === 'right') {
    const i = visibleColumnIds.indexOf(at.columnId);
    const j = dir === 'left' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= visibleColumnIds.length) return undefined;
    const columnId = visibleColumnIds[j];
    let section: number | undefined;
    if (sectionsIn(columnId, at.week) > 0) {
      // the same weekday's compartment over there, else below its compartments; a project: the stage the card enters (r13-u8)
      const from = slotsOfColumn(at.columnId, at.week);
      const wd = at.section !== undefined && at.section < from.length ? from[at.section].weekday : undefined;
      const to = slotsOfColumn(columnId, at.week);
      const k = wd === undefined ? -1 : to.findIndex((s) => s.weekday === wd);
      section = stageEntry(columnId) ?? (k >= 0 ? k : to.length);
    }
    return spot(at.week, columnId, section, Math.min(at.index, cellLength(at.week, columnId, section)));
  }
  if (!visibleColumnIds.includes(at.columnId)) return undefined;
  const n = sectionsIn(at.columnId, at.week);
  const sec = n > 0 ? Math.max(0, Math.min(n - 1, at.section ?? n - 1)) : undefined;
  if (dir === 'up' && at.index > 0) return spot(at.week, at.columnId, sec, at.index - 1);
  if (dir === 'down' && at.index < cellLength(at.week, at.columnId, sec)) return spot(at.week, at.columnId, sec, at.index + 1);
  if (sec !== undefined && dir === 'up' && sec > 0) return spot(at.week, at.columnId, sec - 1, cellLength(at.week, at.columnId, sec - 1));
  if (sec !== undefined && dir === 'down' && sec < n - 1) return spot(at.week, at.columnId, sec + 1, 0);
  const week = addWeeks(at.week, dir === 'up' || dir === 'weekUp' ? -1 : 1);
  if (!inBounds(week)) return undefined;
  // r13-g21: the next week's cell may have other sections (a „Heute“ column has its compartment only in today's week) – from above
  // into its first section, from below into its last, a week step keeps the section where the cell has it, else „Allgemein“
  const m = sectionsIn(at.columnId, week);
  const section = m === 0 ? undefined : dir === 'up' ? m - 1 : dir === 'down' ? 0 : sec !== undefined && m === n ? sec : m - 1;
  const length = cellLength(week, at.columnId, section);
  const index = dir === 'up' ? length : dir === 'down' ? 0 : Math.min(at.index, length);
  return spot(week, at.columnId, section, index);
}

/** Tastendruck in der Form, die keyboardCommand liest (KeyboardEvent erfüllt sie). */
export interface KeyLike {
  key: string;
  /** Physical key (`KeyboardEvent.code`, „Digit4“): Alt+digit reads it, since Option+digit types special characters on a Mac. */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

type NudgeDir = 'weekUp' | 'weekDown' | 'left' | 'right';

type KeyboardCommand =
  | { kind: 'undo' | 'redo' | 'escape' | 'open' | 'lift' | 'drop' | 'done' | 'hide' | 'delete' | 'swallow' | 'create' | 'createEvent' | 'details' | 'itemKind' | 'advance' }
  | { kind: 'liftMove'; dir: KeyboardDir }
  | { kind: 'nudge'; dir: NudgeDir }
  /** Alt+1…7 set the weekday (1 = Monday), Alt+0 removes it (r12c/p18). */
  | { kind: 'weekday'; day: 0 | Weekday }
  /** Strg/Cmd+D duplicates into the same cell, Umschalt+D into the next week (r12c/p18). */
  | { kind: 'duplicate'; where: DuplicateWhere };

const ARROW_DIRS: Readonly<Record<string, 'up' | 'down' | 'left' | 'right'>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const weekDir = (d: 'up' | 'down' | 'left' | 'right'): NudgeDir => (d === 'up' ? 'weekUp' : d === 'down' ? 'weekDown' : d);

/**
 * Tastenbelegung im Web (Plan §3.1/§6.7 Nr. 4): Strg/Cmd+Z (Shift = Wiederholen), Esc, Enter (Inspector), Leertaste (heben),
 * Strg/Cmd+Shift+Pfeile (verschieben), D (erledigt), H (Spalte ausblenden), Entf bzw. Rücktaste ('delete': seit r13-u4 die Rückfrage
 * am Kasterl oder Block; welche Taste in welchem Zustand was tut, sagt allein U-E9, im Kern core/layout/titlePress titleKeyAction –
 * im offenen Titel entscheidet InlineTitle danach, hier kommt die Taste nur ohne Eingabefeld an). Während des Hebens: Pfeile bzw. Strg/Cmd+Shift+Pfeile
 * verschieben, Leertaste/Enter legt ab; gehaltene Leertaste/Enter wiederholt nichts ('swallow'). Alt+Pfeil bleibt dem Browser,
 * Leertaste/Enter mit Strg/Cmd/Shift ebenso. r12c/p18: N (anlegen), Strg/Cmd+D (duplizieren), Umschalt+D (in die nächste Woche
 * duplizieren), Alt+1…7 / Alt+0 (Wochentag setzen / entfernen, über `code`). r13-u6: K (Aufgabe ↔ Termin). r13-u8: W (eine Stufe
 * weiter, nur in Projekt-Spalten). r13-g11 (G11-E6): Umschalt+N legt einen Termin an ('createEvent'; N bleibt die Aufgabe).
 */
export function keyboardCommand(ev: KeyLike, lifted: boolean): KeyboardCommand | undefined {
  const mod = ev.ctrlKey || ev.metaKey;
  const lower = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (mod && lower === 'z') return { kind: ev.shiftKey ? 'redo' : 'undo' };
  if (ev.key === 'Escape') return { kind: 'escape' };
  if (ev.altKey) return lifted ? undefined : altDigitCommand(ev);
  const arrow = ARROW_DIRS[ev.key];
  // Leertaste und Enter nur ohne Strg/Cmd/Shift: Shift+Leertaste blättert die Seite zurück, Strg/Cmd+Leertaste gehört dem
  // System (Eingabemethode, Spotlight) – beides bleibt dem Browser
  const plain = !mod && !ev.shiftKey;
  if (lifted) {
    if (plain && (ev.key === ' ' || ev.key === 'Enter')) return { kind: ev.repeat ? 'swallow' : 'drop' };
    if (arrow && mod && ev.shiftKey) return { kind: 'liftMove', dir: weekDir(arrow) };
    if (arrow && !mod) return { kind: 'liftMove', dir: arrow };
    return undefined;
  }
  if (plain && ev.key === 'Enter') return { kind: 'open' };
  if (plain && ev.key === ' ') return ev.repeat ? undefined : { kind: 'lift' };
  if (arrow && mod && ev.shiftKey) return { kind: 'nudge', dir: weekDir(arrow) };
  // r12c/p18: duplicate (Strg/Cmd+D, Umschalt+D – the same key as in Dateien and on the pinboard); a held key repeats nothing
  if (lower === 'd' && mod !== ev.shiftKey) return ev.repeat ? { kind: 'swallow' } : { kind: 'duplicate', where: mod ? 'cell' : 'nextWeek' };
  // r13-g11 (G11-E6): Umschalt+N creates an appointment as N creates a task; a held key creates one
  if (lower === 'n' && ev.shiftKey && !mod) return ev.repeat ? { kind: 'swallow' } : { kind: 'createEvent' };
  if (mod || ev.shiftKey) return undefined;
  if (lower === 'n') return ev.repeat ? { kind: 'swallow' } : { kind: 'create' };
  if (lower === 'd') return { kind: 'done' };
  if (lower === 'h') return { kind: 'hide' };
  // r13-u2: I opens the details panel for the selection (the calendar shows a card without it)
  if (lower === 'i') return ev.repeat ? { kind: 'swallow' } : { kind: 'details' };
  // r13-u6 (U-E10): K makes the selection an appointment or a task again; a held key switches once
  if (lower === 'k') return ev.repeat ? { kind: 'swallow' } : { kind: 'itemKind' };
  // r13-u8 (U8 requirement 9): W moves the chosen card of a project column one stage on; a held key moves once
  if (lower === 'w') return ev.repeat ? { kind: 'swallow' } : { kind: 'advance' };
  if (ev.key === 'Delete' || ev.key === 'Backspace') return { kind: 'delete' };
  return undefined;
}

/**
 * Alt+1…7 / Alt+0 (r12c/p18): the weekday of the item. Read from `code` (Digit0–Digit7): under macOS Option+digit gives special
 * characters in `key` (not verified). Only Alt alone; a held key repeats nothing.
 */
function altDigitCommand(ev: KeyLike): KeyboardCommand | undefined {
  if (ev.ctrlKey || ev.metaKey || ev.shiftKey || !ev.code) return undefined;
  const m = /^Digit([0-7])$/.exec(ev.code);
  if (!m) return undefined;
  return ev.repeat ? { kind: 'swallow' } : { kind: 'weekday', day: Number(m[1]) as 0 | Weekday };
}

/** Elemente einer Zelle so, wie das Board sie zeigt (Erledigte ausgeblendet, falls eingestellt) – Basis für Index und sortKey. */
function boardCell(items: Record<Id, Item>, settings: Settings, week: IsoWeek, columnId: Id, excludeId?: Id): Item[] {
  const list = cellItems(items, week, columnId, excludeId);
  return settings.hideDone ? list.filter((i) => !hiddenAsDone(i)) : list;
}

const sameSpot = (a: CellSpot, b: CellSpot) => a.week === b.week && a.columnId === b.columnId && a.section === b.section && a.index === b.index;

/**
 * Steht die Vorschau eines Tastatur-Drags nicht am Ursprung? Dann ändert ein Abbruch Elemente (Lage, sortKeys) – ein
 * Zeiger-Drag darf darauf nicht beginnen (useBoardDrag: der Griff beendet dann nur das Heben).
 */
export function keyboardLiftMoved(lift: KeyboardLift | undefined): boolean {
  return !!lift && !sameSpot(lift.origin, lift.target);
}

// --- Compartments on the board (r12s/p13) – pure parts, tested in Vitest (tests/unit/slotsBoard.test.ts) ----------------------

/** The compartments of a column (none = empty list). */
export function columnSlotsOf(columns: readonly Column[], columnId: Id): readonly ColumnSlot[] {
  return slotsOf(columns.find((c) => c.id === columnId));
}

/** r13-g21: the source of a „Heute“ column with `today`, one per column object and day (columnSlotSource). */
const todaySources = new WeakMap<Column, { today: IsoDate; source: SlotColumn }>();

/**
 * The column as the derivation of the compartment reads it (r13-u5w1, U5 requirement 2: every caller hands the column – its
 * compartments and their kind); undefined = no such column (no compartments). r13-g21 (G18-E1, G21-E1): a „Heute“ column carries
 * `today` (the store's day; the view field is never stored) – the same object per column and day, never one per card; without
 * `today` it has no compartment anywhere. Every other column is itself (its kind never reads the day).
 */
export function columnSlotSource(columns: readonly Column[], columnId: Id, today?: IsoDate): SlotSource {
  const column = columns.find((c) => c.id === columnId);
  if (column === undefined || today === undefined || column.slotMode !== 'today') return column;
  const known = todaySources.get(column);
  if (known !== undefined && known.today === today) return known.source;
  const source: SlotColumn = { slots: column.slots, slotMode: column.slotMode, today };
  todaySources.set(column, { today, source });
  return source;
}

/** The source of the cell of `columnId` in `week` (r13-g21, G21-E1): a „Heute“ column has its compartment only in today's week. */
export function cellSourceOf(columns: readonly Column[], columnId: Id, week: IsoWeek, today?: IsoDate): SlotSource {
  return cellSlotSource(columnSlotSource(columns, columnId, today), week);
}

/**
 * „seit Mo“ of a card (r13-g21, G21-E2): the weekday of an open task of an earlier day that stands in „Heute“ (its column is one, in
 * today's week); undefined for every other card – a primitive, so a card renders only when it changes.
 */
export function todaySinceOf(s: Pick<AppState, 'columns' | 'today'>, item: Pick<Item, 'columnId' | 'week' | 'date' | 'doneAt' | 'kind' | 'slotId'>): Weekday | undefined {
  if (item.date === undefined || item.date >= s.today) return undefined;
  const column = s.columns.find((c) => c.id === item.columnId);
  return column?.slotMode === 'today' ? todaySince(item, s.today) : undefined;
}

/**
 * A board cell as the board shows it (boardCell: done items hidden if set, `excludeId` left out), split into its sections: the
 * compartments in order, then the cards without one (cellSections). A column without compartments has one section. r13-g21:
 * `today` – the store's day; a „Heute“ cell has its sections only in today's week (cellSourceOf).
 */
export function boardCellSections(
  items: Record<Id, Item>,
  settings: Settings,
  columns: readonly Column[],
  week: IsoWeek,
  columnId: Id,
  excludeId?: Id,
  today?: IsoDate,
): { slots: readonly ColumnSlot[]; cards: Item[]; sections: number[]; lists: Item[][] } {
  const cards = boardCell(items, settings, week, columnId, excludeId);
  const source = cellSourceOf(columns, columnId, week, today);
  const slots = slotListOf(source);
  if (slots.length === 0) return { slots, cards, sections: cards.map(() => 0), lists: [cards] };
  const { ordered, counts } = cellSections(cards, source);
  const lists: Item[][] = [];
  let from = 0;
  for (const n of counts) {
    lists.push(ordered.slice(from, from + n));
    from += n;
  }
  return { slots, cards, sections: cards.map((c) => sectionOf(c, source)), lists };
}

/** Where a card stands on the board now: its cell, its section (in a column with compartments) and its index there. */
export function boardSpotOf(items: Record<Id, Item>, settings: Settings, columns: readonly Column[], itemId: Id, today?: IsoDate): CellSpot | undefined {
  const item = items[itemId];
  if (!item) return undefined;
  const { slots, cards, lists } = boardCellSections(items, settings, columns, item.week, item.columnId, undefined, today);
  if (slots.length === 0) {
    const index = cards.findIndex((i) => i.id === itemId);
    return index < 0 ? undefined : { week: item.week, columnId: item.columnId, index };
  }
  const section = sectionOf(item, cellSourceOf(columns, item.columnId, item.week, today));
  const index = lists[section].findIndex((i) => i.id === itemId);
  return index < 0 ? undefined : { week: item.week, columnId: item.columnId, section, index };
}

/**
 * Putting `itemId` at `spot` on the board – the drop of the board and of the phone, the keyboard drop and its preview (r12s/p13
 * requirement 2 „moveItemToSlot als Teil des Drop-Commits (ein Undo-Eintrag je Drop)“): the cell (moveToCell, sortKey against the
 * full cell – boardInsertKey – with the cell's duplicates renumbered in the same action, I8) and the compartment (slotDropPatch:
 * a weekday compartment sets the date, below the compartments a date that would take the card into one goes, with its time –
 * requirement 9a, the label says so). undefined = it stands there already (no patch, no undo entry, no toast).
 * `routines` (the store's series): a routine's week item with points neither enters a project's last stage nor leaves it
 * (R13-U8-B4, stageLockOf – its done mark follows its points); without it only the appointments' rule. r13-g21: its `today` (the
 * store's state carries both) – a „Heute“ cell has its sections only in today's week, a drop into „Heute“ dates the card today, a
 * drop out of it into „Allgemein“ of the same cell takes the date (G21-E3); sorting within „Heute“ changes no date („seit Mo“ stays).
 */
export function boardPlacement(
  items: Record<Id, Item>,
  settings: Settings,
  columns: readonly Column[],
  itemId: Id,
  spot: CellSpot,
  routines?: Pick<RecurrenceState, 'seriesSections'> & { today?: IsoDate },
): { label: string; patches: Patch[]; dateTaken?: true } | undefined {
  const item = items[itemId];
  if (!item) return undefined;
  const today = routines?.today;
  const { slots, cards, sections } = boardCellSections(items, settings, columns, spot.week, spot.columnId, itemId, today);
  // the target column with its kind (stages: the last one sets done – the drop is the moment of the action) and the cell's source
  const targetColumn = cellSourceOf(columns, spot.columnId, spot.week, today);
  // r13-u8 (U8 requirement 4): a project has no „Allgemein“, and an appointment never goes into its last stage (as the hit test);
  // R13-U8-B4: a routine card with points keeps its done mark – open not into the last stage, done not out of it
  const lock = stageLockOf(item, routines ? weekLocked(routines, item) : false);
  const section = slots.length > 0 ? stageDropSection(item, targetColumn, Math.max(0, Math.min(slots.length, spot.section ?? slots.length)), lock) : 0;
  const cellIndex = slots.length > 0 ? cellIndexForSectionInsert(sections, section, spot.index) : Math.max(0, Math.min(cards.length, spot.index));
  const sameCell = spot.week === item.week && spot.columnId === item.columnId;
  const fromSection = slots.length > 0 ? sectionOf(item, cellSourceOf(columns, item.columnId, item.week, today)) : 0;
  // the same section at the same place within it (counted without the card, as the spot): nothing to do
  if (sameCell && fromSection === section) {
    const list = boardCellSections(items, settings, columns, spot.week, spot.columnId, undefined, today).lists[section] ?? [];
    const own = list.findIndex((i) => i.id === itemId);
    if (own >= 0 && own === Math.max(0, Math.min(list.length - 1, spot.index))) return undefined;
  }
  const { sortKey, rekey } = boardInsertKey(items, settings.hideDone, spot.week, spot.columnId, itemId, cellIndex);
  const move = moveToCell(item, spot.week, spot.columnId, sortKey);
  const moved = applyPatch(item, move);
  const target = slots.length > 0 && section < slots.length ? slots[section] : undefined;
  // r13-g21 (G18 „Offen“): sorting within „Heute“ is no drop into it – an open task of an earlier day keeps its date („seit Mo“)
  const sorting = sameCell && fromSection === section && slotModeOf(targetColumn as SlotColumn | undefined) === 'today';
  const slotPatch = sorting ? {} : slotDropPatch(moved, targetColumn, target?.id ?? null, Date.now());
  const after = { ...move, ...slotPatch };
  const dropLabel = slotDropLabel(moved, targetColumn, slotPatch);
  const label =
    dropLabel ??
    (spot.week !== item.week
      ? `In ${weekLabel(spot.week)} verschoben`
      : spot.columnId !== item.columnId
        ? 'Umkategorisiert'
        : section !== fromSection
          ? target
            ? // r13-u8: a stage is named as the arrow names it („Nach „Done““)
              isStageSource(targetColumn)
              ? stageAdvanceToast(target)
              : `In Fach „${target.label}“ gelegt`
            : 'Aus dem Fach genommen'
          : 'Umsortiert');
  // dateTaken: the drop took the card's date (and time) – the label says so (requirement 9a); the details' „Fach“ toasts it (fs8)
  return { label, patches: [...rekey, { itemId, before: beforeOf(item, after), after }], ...(dropLabel ? { dateTaken: true as const } : {}) };
}

/** Geräte-ID und Sync-Uhr über einen Neuaufbau des Repositorys retten (vorher lesen, danach zurückschreiben). */
async function keepDeviceSyncFlags(r: Repository, run: () => Promise<void>): Promise<void> {
  const saved: [string, string][] = [];
  for (const key of DEVICE_SYNC_FLAGS) {
    const value = await r.readFlag(key);
    if (value) saved.push([key, value]);
  }
  await run();
  for (const [key, value] of saved) await r.writeFlag(key, value);
}

let repo: Repository | undefined;
let undoManager: UndoManager | undefined;
/** r13-ad1: where the start reads the demo version's marker and files (the platform's; tests set their own). */
let demoSource: DemoSource = platformDemoSource;

/** Tests only: the demo version's marker and files (undefined = the platform's again). */
export function setDemoSourceForTests(source?: DemoSource): void {
  demoSource = source ?? platformDemoSource;
}

/** r13-s6: the undo and redo entries of this session as JSON (the media cleanup keeps every medium they name). */
export function undoEntriesJson(): string[] {
  return (undoManager?.allEntries() ?? []).map((e) => JSON.stringify(e));
}
let unsubscribeUndo: (() => void) | undefined;
let initPromise: Promise<void> | undefined;
let toastSeq = 0;
let selectionSync: ((id?: Id) => void) | undefined;

/**
 * The view a new undo entry belongs to (C-E2, r12c/p15a): the visible view when the action is made (a route on top – settings,
 * details on the phone – counts as the view below). Before any view showed (and in the Vitests) the entry carries none, which
 * reads as 'board'. `scope` 'time': columns, compartments, time ranges and their settings – they belong to a time view, from the
 * pinboard or the files below the settings route to the board (timeViewOf, P15A-B5).
 */
function actionView(scope: 'any' | 'time' = 'any'): Pick<UndoEntry, 'view'> {
  const view = currentView();
  if (!view) return {};
  return { view: scope === 'time' ? timeViewOf(view) : view };
}

/** What a staged action writes (stageAction): label and patches, the toast when it says more (r13-u12), `own` – its own toast. */
interface StagedAction {
  label: string;
  patches: Patch[];
  toast?: string;
  own?: boolean;
  /**
   * r14-kf (E32): label rows written with the patches in the same entry and transaction (a label made at an item and chosen there) –
   * in memory before the items, so the item shows it in its first frame.
   */
  labels?: SectionEdit<Label>[];
}

/**
 * Toast after deleting an item (Konzept §15):
 * „Element gelöscht · 2 Dokumente bleiben unter „Markdown““ (r12c/p15b requirement 3; r12fs/fs8 Anf. 2, G8: the view's name,
 * never „Bibliothek“ in a visible text; r14-ze: the one text documentsStay instead of a typed copy); without documents the label
 * alone.
 */
export function deletedItemToast(label: string, documents: number): string {
  if (documents <= 0) return label;
  return `${label} · ${documentsStay(documents)}`;
}

/**
 * Undo or redo of a text found it changed by a sync meanwhile (r12c/p15b): the toast says where the other version went – the
 * stored text stays, the target version stands as a conflict copy below it.
 */
export function withConflictNote(text: string, conflict: boolean): string {
  return conflict ? `${text} · Text inzwischen geändert, frühere Fassung als Konfliktkopie darunter` : text;
}

/** The button of the toast after an undo (r14-ko, KE3). */
const REDO_LABEL = 'Wiederholen';

/** Toast after undo/redo: names the view when the entry was undone or redone in another view than the one before (C-E2). */
function historyToast(prefix: string, entry: UndoEntry, switched: boolean): string {
  return `${prefix}: ${entry.label}${switched ? ` (${VIEW_LABEL[entry.view ?? 'board']})` : ''}`;
}
/** Dokument-Verknüpfungen eines per Undo entfernten neuen Elements, bis Redo es zurückbringt (Redo lebt nur im Speicher). */
const undoneCreationLinks = new Map<Id, ItemDocument[]>();
/**
 * Gerätelokale Schalter gelöschter Spalten (ausgeblendet, eingeklappt), damit Undo sie zurückbringt. Sie gehören nicht ins
 * Undo-Log (das wandert mit dem Bestand); nach einem Neustart fehlen sie, die Spalte kommt dann sichtbar und offen zurück.
 */
const removedColumnFlags = new Map<Id, { hidden: boolean; collapsed: boolean }>();
/**
 * Tastatur-Drag: ursprüngliche Felder jedes Elements, das die Vorschau im Speicher verändert hat (das gehobene: Woche,
 * Datum, Spalte, sortKey; Nachbarn einer neu nummerierten Zelle: sortKey). Abbruch und Ablegen stellen sie zuerst her.
 */
const liftTouched = new Map<Id, Partial<Item>>();

/**
 * Schreib-Kette (Kopfkommentar). Ohne sie überholte die gemeinsame Transaktion (items + undo_log) einer Aktion das
 * undo.pop/push eines noch laufenden Undo/Redo – IndexedDB arbeitet überlappende Transaktionen in Erstellungsreihenfolge ab,
 * und pop/push entstehen erst nach dem Element-Schreiben des Undo. Das Log verlor dann die neue Aktion statt der
 * zurückgenommenen bzw. ordnete sie falsch ein; nach einem Neustart läge Zurückgenommenes oben. Ebenso überholte die Aktion
 * das getrennte undo.push eines gerade angelegten Elements.
 */
interface WriteQueue {
  /** Ende der Kette; lehnt nie ab (ein Fehler geht an den Aufrufer, die Kette läuft weiter). */
  tail: Promise<unknown>;
  /** Eingereihte Operationen, deren Speicherteil noch aussteht: solange > 0, reihen sich neue Aktionen ganz dahinter ein. */
  pendingMemory: number;
}

const newWriteQueue = (): WriteQueue => ({ tail: Promise.resolve(), pendingMemory: 0 });
let writes = newWriteQueue();

/** Schreibteil hinten an die Kette hängen; Ergebnis bzw. Fehler bekommt der Aufrufer. */
function enqueueWrite<T>(job: () => Promise<T>): Promise<T> {
  const q = writes;
  const run = q.tail.then(job);
  q.tail = run.catch(() => undefined);
  return run;
}

/**
 * Wartet, bis alles Eingereihte geschrieben ist (auch was währenddessen dazukommt): Danach zeigt das Repository mindestens
 * den Speicherstand von vorher. Der Abgleich liest erst dann (syncStore) – sonst fehlte ihm eine Aktion, deren Schreiben noch
 * läuft, und er überschriebe sie mit dem Ordner-Stand. Nie innerhalb eines Schreibteils aufrufen.
 */
export async function writesSettled(): Promise<void> {
  let tail: Promise<unknown>;
  do {
    tail = writes.tail;
    await tail;
  } while (tail !== writes.tail);
}

/**
 * r14-gf14 (Auftrag runde14-1.0.1 Paket GF14 requirement 4, Systemanalyse Z-7): a write of an action (stageAction) that the
 * database refuses is tried once more after this pause – a busy or locked database lets go within it. Refused twice, the change
 * stays on screen and the hint „Nicht gespeichert“ with „Erneut versuchen“ stands until it is pressed (sticky toast): memory and
 * database never part silently. Before, the error went to callers that dropped it (`void applyAction(…)`), and after a restart
 * the change was gone without a word. r14-sp (Paket SP, R14-L3): the same net for every way outside stageAction (saveOrHold).
 */
export const WRITE_RETRY_MS = 250;
/** The hint after a write the database refused twice, its action, and the answer when the retry went through. */
export const UNSAVED_TEXT = 'Nicht gespeichert';
export const UNSAVED_RETRY = 'Erneut versuchen';
export const SAVED_AGAIN_TEXT = 'Gespeichert';

/**
 * The writes the database refused twice, oldest first – since r14-sp from every way, not only stageAction (Paket SP requirement 2,
 * R14-L3). Each names the records it touched (core/store/heldWrites.ts); a retry writes them as memory holds them then (a later
 * action on the same record is never overwritten by the older value), so it writes what the screen shows.
 */
const unsavedWrites: HeldWrite[] = [];
/** How often a write was held so far (undo and redo see whether one of theirs was: then the hint stands, not their toast). */
let heldCount = 0;
/** r14-wn3 (LW-1): the standing hints the person closed in this tab (showStandingHint offers them no more until a reload). */
const closedStandingHints = new Set<string>();

/** Runs `write`; refused, once more after WRITE_RETRY_MS. True when one of the two went through. */
async function writeWithRetry(write: () => Promise<unknown>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (e) {
    console.warn('Schreiben abgelehnt, zweiter Versuch', e);
  }
  await new Promise((resolve) => setTimeout(resolve, WRITE_RETRY_MS));
  try {
    await write();
    return true;
  } catch (e) {
    console.warn('Schreiben erneut abgelehnt', e);
    return false;
  }
}

/** Number of writes waiting for „Erneut versuchen“ (tests). */
export function unsavedWriteCount(): number {
  return unsavedWrites.length;
}

/** The store's own ways for the module functions below (set when the store is made; before that nothing waits). */
let heldWays: { retry(): Promise<boolean>; names(): string[] } = { retry: async () => unsavedWrites.length === 0, names: () => [] };

/**
 * r14-wn3 (RV-W34-3): the writes waiting for „Erneut versuchen“ once more, in the write chain and without a toast – before the tab
 * closes its database for another tab's lift (ui/state/liftSave.ts). True when none waits any more.
 */
export function retryUnsavedWrites(): Promise<boolean> {
  return heldWays.retry();
}

/**
 * r14-wn3 (RV-W34-3): what waits for „Erneut versuchen“, in words (core/store/unsavedNames.ts) – changes of this device only; a
 * sync's apply that waits is the other device's version, the next sync brings it again.
 */
export function unsavedChangeNames(): string[] {
  return heldWays.names();
}

/** Bestands-Epoche: steigt zu Beginn und am Ende jedes Neuaufbaus (Seed, Import, Zurücksetzen). */
let datasetEpoch = 0;

/**
 * Stand des Bestands, gegen den ein Abgleich prüft (syncStore): Epoche und die Referenzen im Speicher. Jede Änderung ersetzt
 * das geänderte Objekt (Element, Spalte, Zeitbereich) und die Liste darum – Gleichheit der Referenz heißt „unverändert“.
 */
export interface DatasetMark {
  epoch: number;
  items: Record<Id, Item>;
  columns: readonly Column[];
  timeRanges: readonly TimeRange[];
  settings: Settings;
  /** r12c/p17a: pinboards and cards (each change replaces the list or the touched pinboard's map). */
  canvases: readonly Canvas[];
  canvasCards: CardsByCanvas;
  /** r13-w2 (R13-W2-B5): sections of the series and day entries (each change replaces the map and the touched rows). */
  recurrences: ReadonlyMap<Id, Recurrence>;
  recurrenceDays: ReadonlyMap<Id, RecurrenceDay>;
  /** r13-u11: the labels (each change replaces the map and the touched rows). */
  labels?: ReadonlyMap<Id, Label>;
}

/** Listeners of a finished rebuild (r12c/p17b: the pinboard's remembered views fall back to fitting everything). */
const rebuildListeners = new Set<() => void>();

/** Called after every rebuild (seed, import, reset) has reloaded the store; the result unsubscribes. */
export function onDatasetRebuilt(listener: () => void): () => void {
  rebuildListeners.add(listener);
  return () => {
    rebuildListeners.delete(listener);
  };
}

export function datasetMark(): DatasetMark {
  const s = useAppStore.getState();
  return { epoch: datasetEpoch, items: s.items, columns: s.columns, timeRanges: s.timeRanges, settings: s.settings, canvases: s.canvases, canvasCards: s.canvasCards, recurrences: s.recurrences, recurrenceDays: s.recurrenceDays, labels: s.labels };
}

/**
 * Datensätze des Diffs, die sich seit `mark` im Speicher geändert haben (Nutzeraktion während des Abgleichs): Elemente,
 * Spalten und Zeitbereiche nach Referenz, Einstellungen nach Wert der betroffenen Schlüssel. Dokumente liegen nicht im
 * Speicher (applySyncDiff prüft sie im Repository).
 */
function changedSinceMark(mark: DatasetMark, now: Pick<AppState, 'items' | 'columns' | 'timeRanges' | 'canvases' | 'canvasCards' | 'recurrences' | 'recurrenceDays' | 'labels'>, diff: SyncDataDiff): { entity: SyncEntity; id: Id }[] {
  const out: { entity: SyncEntity; id: Id }[] = [];
  for (const id of [...diff.items.put.map((i) => i.id), ...diff.items.remove]) {
    if (now.items[id] !== mark.items[id]) out.push({ entity: 'item', id });
  }
  const byId = <T extends { id: Id }>(list: readonly T[]) => new Map(list.map((t) => [t.id, t] as const));
  const table = <T extends { id: Id }>(entity: 'column' | 'timeRange', before: readonly T[], after: readonly T[], d: { put: T[]; remove: Id[] }) => {
    if (before === after) return;
    const old = byId(before);
    const cur = byId(after);
    for (const id of [...d.put.map((t) => t.id), ...d.remove]) if (old.get(id) !== cur.get(id)) out.push({ entity, id });
  };
  table('column', mark.columns, now.columns, diff.columns);
  table('timeRange', mark.timeRanges, now.timeRanges, diff.timeRanges);
  // r12c/p17a: a pinboard by reference in the list, a card by reference in its pinboard's map
  if (mark.canvases !== now.canvases) {
    const old = byId(mark.canvases);
    const cur = byId(now.canvases);
    for (const id of [...diff.canvases.put.map((c) => c.id), ...diff.canvases.remove]) if (old.get(id) !== cur.get(id)) out.push({ entity: 'canvas', id });
  }
  if (mark.canvasCards !== now.canvasCards) {
    const cardIn = (cards: CardsByCanvas, id: Id) => {
      for (const m of cards.values()) if (m.has(id)) return m.get(id);
      return undefined;
    };
    for (const id of [...diff.canvasCards.put.map((c) => c.id), ...diff.canvasCards.remove]) if (cardIn(mark.canvasCards, id) !== cardIn(now.canvasCards, id)) out.push({ entity: 'canvasCard', id });
  }
  // r13-w2 (R13-W2-B5): a section or a day entry by reference in its map – a check between reading and applying a sync stays
  const rows = <T,>(entity: 'recurrence' | 'recurrenceDay' | 'label', before: ReadonlyMap<Id, T>, after: ReadonlyMap<Id, T>, d: { put: readonly { id: Id }[]; remove: readonly Id[] } | undefined) => {
    if (!d || before === after) return;
    for (const id of [...d.put.map((t) => t.id), ...d.remove]) if (before.get(id) !== after.get(id)) out.push({ entity, id });
  };
  rows('recurrence', mark.recurrences, now.recurrences, diff.recurrences);
  rows('recurrenceDay', mark.recurrenceDays, now.recurrenceDays, diff.recurrenceDays);
  // r13-u11: a label by reference in its map (a rename between reading and applying a sync stays)
  if (mark.labels) rows('label', mark.labels, now.labels, diff.labels);
  return out;
}

/** Ändert sich ein Schlüssel der wandernden Einstellungen, den der Diff setzt, seit `mark`? (gerätelokale zählen nicht) */
function settingsChangedSinceMark(mark: DatasetMark, now: Settings, diff: SyncDataDiff): boolean {
  if (now === mark.settings) return false;
  return Object.keys(diff.settings).some((k) => JSON.stringify(now[k as keyof Settings]) !== JSON.stringify(mark.settings[k as keyof Settings]));
}

/** „dieses Gerät, 2026-10-09 14:30“ – origin of a conflict copy (only the store reads the clock); on an import „Import, …“. */
function conflictLabel(at: number, who = 'dieses Gerät'): string {
  const d = new Date(at);
  return `${who}, ${todayLocal(d)} ${hhmmOf(d.getHours() * 60 + d.getMinutes())}`;
}

/**
 * The rows of data stage v6 (r13-u5w1) a diff puts and removes, as one change set (sync, import and its undo); empty when the
 * diff touches none of them (applyChangeSet then opens no transaction).
 */
export function dataStageV6ChangeSet(diff: Pick<SyncDataDiff, 'labels' | 'recurrences' | 'recurrenceDays' | 'canvasEdges'>): ChangeSet {
  const cs: ChangeSet = {};
  const none = { put: [], remove: [] };
  const labels = diff.labels ?? none;
  const recurrences = diff.recurrences ?? none;
  const days = diff.recurrenceDays ?? none;
  const edges = diff.canvasEdges ?? none;
  if (labels.put.length) cs.labels = labels.put;
  if (labels.remove.length) cs.deleteLabelIds = labels.remove;
  if (recurrences.put.length) cs.recurrences = recurrences.put;
  if (recurrences.remove.length) cs.deleteRecurrenceIds = recurrences.remove;
  if (days.put.length) cs.recurrenceDays = days.put;
  if (days.remove.length) cs.deleteRecurrenceDayIds = days.remove;
  if (edges.put.length) cs.canvasEdges = edges.put;
  if (edges.remove.length) cs.deleteCanvasEdgeIds = edges.remove;
  return cs;
}

/** The lists of a bundle and its settings that travel, as sync data (an import: „Ersetzen“ brings the file's, r13-s5). */
function importData(b: ExportBundle): SyncData {
  return { ...bundleData(b), settings: syncedSettingsOf(b.settings) };
}

/** The lists of a bundle as sync data (settings left out: a merge keeps this device's; r13-u5w1: every list of the register). */
function bundleData(b: ExportBundle): SyncData {
  const out: Record<string, unknown> = { settings: {} };
  for (const entity of RECORD_ENTITIES) out[SYNC_LIST_OF[entity]] = (b as unknown as Record<string, unknown[] | undefined>)[SYNC_LIST_OF[entity]] ?? [];
  return out as unknown as SyncData;
}

/**
 * An import's plan against this device's data set (read after every pending write): its statistics, the difference, the rows
 * of the undo entry and whether they fit IMPORT_UNDO_MAX_CHARS – shared by applyImport and previewImport (R13-S5-B2).
 */
async function planImportDiff(plan: (local: ExportBundle) => { bundle: ExportBundle; stats: ImportStats }) {
  await writesSettled();
  const local = parseExportBundle(await getRepository().exportJson());
  const { bundle, stats } = plan(local);
  const before = importData(local);
  const diff = diffSyncData(before, importData(bundle), []);
  const dataset = datasetEditOf(before, diff);
  return { stats, diff, dataset, undoable: datasetEditSize(dataset) <= IMPORT_UNDO_MAX_CHARS };
}

/**
 * Ganze Operation (Speicher UND Repository) in die Kette – für alles, dessen Speicherteil erst nach den Schreibteilen davor
 * kommen darf: Undo/Redo (der oberste Eintrag steht erst fest, wenn die Aktion davor ihn geschrieben hat), Löschen (liest
 * vorher die Verknüpfungen), Neuaufbau (neuer Stapel). Innerhalb von `op` nie selbst einreihen und darauf warten.
 */
function enqueueOperation<T>(op: () => Promise<T>): Promise<T> {
  const q = writes;
  q.pendingMemory += 1;
  return enqueueWrite(async () => {
    try {
      return await op();
    } finally {
      q.pendingMemory -= 1;
    }
  });
}

/** Ergebnis eines Speicherteils: fertig (nichts zu schreiben) oder der Schreibteil für die Kette. */
type Staged<T> = { done: T } | { write: () => Promise<T> };

/**
 * Operation mit sofortigem Speicherteil (Aktion, Anlegen, Abgleich): `memory` prüft und ändert den Speicher synchron und
 * liefert den Schreibteil fürs Ende der Kette. Wartet noch eine ganze Operation (enqueueOperation), läuft auch `memory` erst
 * nach ihr – sonst änderte die neue Aktion den Speicher vor ihr, schriebe aber nach ihr (ein Undo überschriebe sie dann im
 * Speicher, nicht in der Datenbank, und ihr Vorher-Wert stimmte nicht).
 */
async function runStaged<T>(memory: () => Staged<T>): Promise<T> {
  const q = writes;
  if (q.pendingMemory === 0) {
    const staged = memory();
    return 'done' in staged ? staged.done : enqueueWrite(staged.write);
  }
  q.pendingMemory += 1;
  return enqueueWrite(async () => {
    let staged: Staged<T>;
    try {
      staged = memory();
    } finally {
      q.pendingMemory -= 1;
    }
    return 'done' in staged ? staged.done : staged.write();
  });
}

const isDev = typeof __DEV__ !== 'undefined' && __DEV__;

/**
 * r14-w1 (Auftrag runde14-1.1-web-betrieb W1-1, Befund MT-1): two tabs of the web app share the database. Every write of the
 * repository reports its records (WriteNote): the channel tells the other tabs, which read those rows anew (receiveTabChange);
 * `differs` – rows stored otherwise than this tab wrote them (merged with another tab's fields, skipped by an undo's guard) – this
 * tab reads anew itself. During a rebuild (seed, import, reset) the other tabs get one `all` at its end. Natively no channel.
 */
let tabChannel: TabChannelPort | undefined;
let rebuilding = 0;
/** r14-w1: a record memory changed while another tab's row was read is read again after this pause (not in a loop while typing). */
export const REFRESH_AGAIN_MS = 300;
/** The store's handlers (set inside the store): a message of another tab, and records this tab reads anew. */
let tabReceiver: ((message: TabMessage) => void) | undefined;
let refreshOwn: ((records: readonly HeldRecord[]) => void) | undefined;
/**
 * R14-W1-B4: how many writes of an undo or a redo left something as another tab changed it (WriteNote `skipped`) – undo and redo
 * compare it before and after and say so in their toast.
 */
let guardSkipCount = 0;
/**
 * R14-W1-B4: the toast's addition after an undo or a redo that skipped a field changed since elsewhere. R14-WN1-B5: neutral – the
 * change may come from another window, another device (a sync) or a discarded write, so it names no window (STAND AS-85).
 */
export const PARTLY_ELSEWHERE_NOTE = 'teils inzwischen anderswo geändert';

/** R14-W1-B4: `text` with the note when the undo or redo (since `skips`) left a field as it was changed elsewhere since. */
function withSkipNote(text: string, skips: number): string {
  return guardSkipCount !== skips ? `${text} · ${PARTLY_ELSEWHERE_NOTE}` : text;
}

/**
 * R14-WN1-B2 (W1-4): the links (linkId) this tab wrote itself and nobody rewrote since, as far as this tab heard (another tab's
 * message, a sync's apply, a return from the back-forward cache take them out). An undo's or a redo's removal of an item takes
 * along only these and the links its entry names; an item with any other stored link – another tab's, one whose message is still
 * on the way, another device's, one from before a reload (memory only: a reloaded tab knows none) – stays with it, the toast
 * says so. The safe side: what this tab cannot vouch for is never removed.
 */
const ownTabLinks = new Set<string>();

/** R14-WN1-B2: links this tab wrote for another device (a sync's or an import's apply) – not this tab's own. */
function notOwnLinks(links: readonly { itemId: Id; documentId: Id }[]): void {
  for (const l of links) ownTabLinks.delete(linkId(l.itemId, l.documentId));
}

/** r14-w1: the repository's report of a write that went through (createRepository option `onWrite`; tests hand it in too). */
export function tabWriteNote(note: WriteNote): void {
  for (const r of note.records) if (r.entity === 'itemDocument') ownTabLinks.add(r.id);
  if (note.skipped?.length) guardSkipCount += 1;
  if (note.differs?.length) refreshOwn?.(note.differs);
  if (rebuilding > 0) return;
  if (note.all) tabChannel?.post({ all: true });
  else if (note.records.length) tabChannel?.post({ records: note.records });
}

/** r14-w1: a message of another tab (the channel; tests call it directly). */
export function receiveTabChange(message: TabMessage): void {
  // R14-WN1-B2: a link another tab wrote is its own now; after its rebuild (import, reset) none is this tab's
  if (message.all) ownTabLinks.clear();
  for (const r of message.records ?? []) if (r.entity === 'itemDocument') ownTabLinks.delete(r.id);
  tabReceiver?.(message);
}

/** WN1 (RV-W1-5): the store's reload of the whole data set (set inside the store). */
let tabReloader: (() => void) | undefined;
/** Whether the return of this tab is watched (once per page). */
let returnWatched = false;

/**
 * WN1 (RV-W1-5): this tab is back from the back-forward cache or from being frozen (platform onTabReturn; tests call it directly) –
 * the other tabs' messages of that time may be lost, so it reads the data set anew, as after another tab's import (its redo steps
 * go with it, like at a rebuild).
 */
export function tabReturned(): void {
  // R14-WN1-B2: a lost message may have rewritten one of this tab's links – none counts as its own any more (the safe side)
  ownTabLinks.clear();
  tabReloader?.();
}

/**
 * R14-WN1 (W1-4): whether the repository writes an undo's or a redo's rows guarded (the web one, Repository.guardsUndo) – the
 * memory part of an undo follows it: guarded only there, whole with the native repository (one window), as before W1.
 */
function undoGuarded(): boolean {
  return getRepository().guardsUndo === true;
}

export function getRepository(): Repository {
  if (!repo) {
    repo = createRepository(undefined, { tab: tabIdentity(), liveTabs, onWrite: tabWriteNote });
    tabChannel ??= openTabChannel();
    tabChannel?.listen(receiveTabChange);
    if (!returnWatched) {
      returnWatched = true;
      onTabReturn(tabReturned);
    }
  }
  return repo;
}

/** Nur für Tests: Repository injizieren (frischer Undo-Stapel, leere Schreib-Kette, kein laufender Start). */
export function setRepositoryForTests(r: Repository): void {
  repo = r;
  unsubscribeUndo?.();
  unsubscribeUndo = undefined;
  undoManager = undefined;
  initPromise = undefined;
  undoneCreationLinks.clear();
  ownTabLinks.clear();
  removedColumnFlags.clear();
  liftTouched.clear();
  unsavedWrites.length = 0;
  closedStandingHints.clear();
  writes = newWriteQueue(); // ein liegengebliebener Schreibteil zählt in seiner alten Kette weiter
  if (undoClaim !== undefined) clearTimeout(undoClaim);
  undoClaim = undefined;
}

/**
 * r14-gf2 (GF2 requirement 6, Systemanalyse Z-5): the longest a drag holds a new day back. A real drag is over long before; a lift
 * that never got its end (N214-3) kept dragBusy and held the day, the routines and the sync until the app paused. About 2 minutes.
 */
export const DAY_DRAG_WAIT_MS = 120_000;

/**
 * WN1 (RV-W1-4): after the start a tab takes the undo rows of a closed tab only when that tab's lock is still free this much later
 * (Repository undo.claimClosed) – a tab starting at the same moment (a restored browser, two windows opened at once) holds its lock
 * by then and keeps its rows. A few seconds: the lock is taken at once in a tab's start, the rows of a closed tab can wait.
 */
export const UNDO_CLAIM_CONFIRM_MS = 5_000;
/** The second look's timer (one per load; a new load or repository drops it). */
let undoClaim: ReturnType<typeof setTimeout> | undefined;

/**
 * r13-g23 (G23-E1): what holds a new day back – a card being dragged (board, phone, calendar: dragBusy), a card lifted by the
 * keyboard, a title edited in its card or block. A new day lays the cards of „Heute“ out anew; under the finger, the lifted card
 * or the caret nothing may move. Undefined = the day may turn now.
 */
function dayHold(): 'drag' | 'lift' | 'title' | undefined {
  if (isDragBusyJs()) return 'drag';
  // (a drag holds it at most DAY_DRAG_WAIT_MS, startDayClock)
  if (useAppStore.getState().keyboardLift) return 'lift';
  if (useTitleEdit.getState().editingId !== undefined) return 'title';
  return undefined;
}

/**
 * Uhr für „heute“ (Plan §6.1 „Heute“, §6.2 Punkt für heute): erster Tick zur nächsten vollen Minute, dann jede Minute,
 * dazu bei jeder Rückkehr in den Vordergrund (`onResume` meldet sie an). Liefert die Abmeldung. Ohne React und ohne
 * React Native, damit Vitest sie mit falschen Uhren prüfen kann; der Hook dazu ist useDayClock (useToday.ts).
 * r13-g23 (G23-E1): während eines Zugs oder einer Titelbearbeitung wartet der Tick (dayHold) und läuft gleich nach dem Ablegen
 * bzw. dem Ende des Schreibens – ein Warten, wie viele Ticks auch kommen; der neue Tag liest erst dann die Uhr.
 */
export function startDayClock(onResume?: (tick: () => void) => () => void): () => void {
  /** The wait for the end of what holds the day back (its cancel), at most one. */
  let waiting: (() => void) | undefined;
  const tick = () => {
    if (waiting) return;
    const hold = dayHold();
    if (hold === undefined) {
      useAppStore.getState().refreshToday(new Date());
      return;
    }
    const again = () => {
      waiting?.();
      waiting = undefined;
      tick();
    };
    if (hold === 'drag') {
      // r14-gf2 (GF2 requirement 6, Systemanalyse Z-5): a drag that never ends (a lift without an end) would hold the day for good –
      // after DAY_DRAG_WAIT_MS the day turns under it
      const off = whenNoDrag(again);
      const cap = setTimeout(() => {
        off();
        waiting = undefined;
        useAppStore.getState().refreshToday(new Date());
      }, DAY_DRAG_WAIT_MS);
      waiting = () => {
        off();
        clearTimeout(cap);
      };
    } else if (hold === 'lift') waiting = useAppStore.subscribe((s) => (s.keyboardLift ? undefined : again()));
    else waiting = useTitleEdit.subscribe((s) => (s.editingId !== undefined ? undefined : again()));
  };
  let interval: ReturnType<typeof setInterval> | undefined;
  const timeout = setTimeout(() => {
    tick();
    interval = setInterval(tick, 60_000);
  }, 60_000 - (Date.now() % 60_000));
  const offResume = onResume?.(tick);
  tick(); // ein Start kurz nach Mitternacht (Modul lief schon) zieht sofort nach
  return () => {
    clearTimeout(timeout);
    if (interval) clearInterval(interval);
    offResume?.();
    waiting?.();
    waiting = undefined;
  };
}

/** The default columns (r13-sr1: one source with the comparison of „eigene Daten“, core/domain/defaults.ts). */
function defaultColumns(now: number): Column[] {
  return coreDefaultColumns(now, newId);
}

function defaultTimeRanges(): TimeRange[] {
  return coreDefaultTimeRanges(newId);
}

/** Columns and time ranges: order, equal order by id (r13-s1b requirement 3 – every device lists them alike). */
const byOrder = byOrderThenId;

/** Gerätelokale Spaltenlisten (ausgeblendet, eingeklappt) ohne Leichen gelöschter Spalten. */
function pruneColumnSettings(settings: Settings, columns: readonly Column[]): Settings | undefined {
  const ids = new Set(columns.map((c) => c.id));
  const hidden = settings.hiddenColumnIds.filter((id) => ids.has(id));
  const collapsed = settings.collapsedColumnIds.filter((id) => ids.has(id));
  if (hidden.length === settings.hiddenColumnIds.length && collapsed.length === settings.collapsedColumnIds.length) return undefined;
  return { ...settings, hiddenColumnIds: hidden, collapsedColumnIds: collapsed };
}

export const useAppStore = create<AppState>((set, get) => {
  const applyToMemory = (patches: Patch[], at: number) => {
    const items = { ...get().items };
    for (const p of patches) {
      const cur = items[p.itemId];
      if (!cur) continue;
      items[p.itemId] = applyPatch(cur, { ...p.after, updatedAt: at });
    }
    set({ items, itemsVersion: get().itemsVersion + 1 });
  };

  /**
   * WN1 (RV-W1-6): an undo's or a redo's item patches as memory takes them – each only with the fields memory still shows as its
   * `before` (guardedPatch on memory's rows, one patch after the other), as the guarded write does on the stored rows: memory never
   * shows for a moment a value the database will not hold (a field another tab changed, which this tab shows already, stays).
   */
  const guardedOnMemory = (patches: readonly Patch[]): Patch[] => {
    // the native repository writes an undo whole (one window): memory too, so memory and database never part (R14-WN1)
    if (!undoGuarded()) return [...patches];
    const rows = new Map<Id, Item>();
    const out: Patch[] = [];
    for (const p of patches) {
      const cur = rows.get(p.itemId) ?? get().items[p.itemId];
      if (!cur) continue;
      const g = guardedPatch(cur, p.before, p.after);
      if (Object.keys(g.after).length === 0) continue;
      rows.set(p.itemId, applyPatch(cur, g.after));
      out.push({ ...p, after: g.after });
    }
    return out;
  };

  /** applyToMemory of an undo or a redo (WN1): only the guarded fields, no render when none is left. */
  const undoToMemory = (patches: Patch[], at: number) => {
    const guarded = guardedOnMemory(patches);
    if (guarded.length) applyToMemory(guarded, at);
  };

  /**
   * R14-WN1-B2 (W1-4): the links of `ids` an undo's or a redo's removal may take along (`own`) – the entry's (`entry`) and the
   * stored ones this tab wrote itself (ownTabLinks: a copy's links, a link undone and redone); `held` – the items with any other
   * stored link (another tab's, another device's, one from before a reload): they stay. Read before the write – a link added in
   * between is in neither, the database keeps its item (the safe side) and this tab reads it anew (`differs`).
   */
  const ownLinksOf = async (ids: readonly Id[], entry: readonly DocumentLinkRef[] = []): Promise<RemovalLinks> => {
    const named = entry.map((l) => ({ itemId: l.itemId, documentId: l.documentId }));
    if (!undoGuarded() || ids.length === 0) return { own: named, held: new Set() };
    const keys = new Set(named.map((l) => linkId(l.itemId, l.documentId)));
    const own = [...named];
    const children: { parent: Id; key: string }[] = [];
    for (const l of await getRepository().documents.linksFor([...ids])) {
      const key = linkId(l.itemId, l.documentId);
      if (!keys.has(key) && ownTabLinks.has(key)) {
        keys.add(key);
        own.push({ itemId: l.itemId, documentId: l.documentId });
      }
      children.push({ parent: l.itemId, key });
    }
    return { own, held: parentsWithForeignChildren(children, keys) };
  };

  /**
   * WN1 (RV-W1-2, RV-W1-6): the items of `ids` an undo or a redo takes out of memory – those memory holds as their guard row shows
   * them (the row as the entry left it) or without a guard row; an item memory shows as another tab changed it stays, as one with a
   * stored link that is not its own (R14-WN1-B2: `held`, ownLinksOf – also when the other tab's message is still on the way).
   */
  const leavingMemory = (ids: readonly Id[], guard: readonly Item[], held: ReadonlySet<Id> = new Set()): Id[] => {
    const items = get().items;
    const memory = new Map(ids.flatMap((id) => (items[id] ? [[id, items[id]] as const] : [])));
    if (!undoGuarded()) return [...memory.keys()];
    const { remove, kept } = removableIds(ids, byId(guard), memory);
    const linked = remove.filter((id) => held.has(id));
    // the toast says so (R14-W1-B4), also before the database's report
    if (kept.length || linked.length) guardSkipCount += 1;
    return remove.filter((id) => memory.has(id) && !held.has(id));
  };

  /**
   * WN1 (RV-W1-2, W1-4): an undo's or a redo's removal of items – in the database each only while it is stored as `guard` shows it
   * (else it stays as another tab changed it, `skipped`: the toast says so), in memory as leavingMemory. The links of an item memory
   * let go but the database kept come back into the index. `before`: what to do with the items that leave memory first; `links`
   * (R14-WN1-B2): the links the entry names – an item with a stored link neither these nor this tab's own stays with it (ownLinksOf).
   */
  const removeItemsGuarded = async (ids: Id[], guard: readonly Item[], before?: (leaving: Id[]) => void, links: readonly DocumentLinkRef[] = []) => {
    const r = getRepository();
    const found = await ownLinksOf(ids, links);
    const leaving = leavingMemory(ids, guard, found.held);
    before?.(leaving);
    if (leaving.length) removeItemsFromMemory(leaving);
    const selected = get().selectedItemId;
    if (selected && leaving.includes(selected)) get().selectSynced(undefined);
    docs.internals.itemsRemoved(leaving);
    if (!(await saveOrHold(() => r.deleteItems(ids, { guard, links: found.own }), itemRecords(ids)))) return;
    const kept = (await r.documents.linksFor(leaving)).filter((l) => leaving.includes(l.itemId));
    if (kept.length) docs.internals.linksChanged(kept, []);
    // an item memory kept for a link that went in between is read anew (no item memory shows that the database no longer holds)
    if (found.held.size) refreshOwn?.(recordsOf('item', found.held));
  };

  // documents (r12c/p15b): index, links and actions; the closures reach the helpers defined further down at call time
  const docs = createDocumentSlice({
    get,
    set,
    repo: () => getRepository(),
    persist: (cs, undo) => persistChangeSet(cs, undo),
    waitingDocument: (id) => heldDocumentRow(unsavedWrites, id),
    runStaged: (memory) => runStaged(memory),
    enqueueOperation: (op) => enqueueOperation(op),
    enqueueWrite: (job) => enqueueWrite(job),
    beginUndo: (entryId) => beginUndo(entryId),
    pushLogged: async (entry) => {
      await undoManager?.push(entry, { logged: true });
    },
    pushEntry: async (entry) => {
      await undoManager?.push(entry);
    },
    actionView,
    conflictLabel,
    // undo and redo of a composed entry (WN1, RV-W1-6): memory takes only the fields the guarded write keeps
    applyItemPatchesToMemory: undoToMemory,
    // r12c/p17c: undo/redo of „Als Aufgabe anlegen …“ creates or removes its item in the entry's one transaction; WN1: an item
    // goes from memory only while memory shows it as the entry left it (`guard`, as the guarded removal in the database)
    ownLinksOf: (ids, entry) => ownLinksOf(ids, entry),
    itemsExistenceToMemory: (created, removed, guard, held) => {
      if (created.length) putItemsToMemory([...created]);
      const leaving = guard ? leavingMemory(removed, guard, held) : [...removed];
      if (leaving.length) {
        removeItemsFromMemory(leaving);
        const selected = get().selectedItemId;
        if (selected && leaving.includes(selected)) get().selectSynced(undefined);
      }
      // R14-WN1-B2: an item kept for a link that went in between is read anew (as removeItemsGuarded)
      if (guard && held?.size) refreshOwn?.(recordsOf('item', held));
    },
    // deleting a document takes its pinboard cards along (r12c/p17a; `canvas` exists by the time an action runs)
    cardsOfDocuments: (ids) => canvas.internals.removalFor('doc', ids),
  });

  // pinboards (r12c/p17a): every pinboard and card in memory, actions with undo sections; composed entries (a note and its card)
  // are undone and redone in the document slice's one transaction (canvas.internals.sectionPart)
  const canvas = createCanvasSlice({
    get,
    set,
    repo: () => getRepository(),
    persist: (cs, undo) => persistChangeSet(cs, undo),
    runStaged: (memory) => runStaged(memory),
    enqueueOperation: (op) => enqueueOperation(op),
    beginUndo: (entryId) => beginUndo(entryId),
    pushLogged: async (entry) => {
      await undoManager?.push(entry, { logged: true });
    },
    actionView,
    documentsCreated: (created) => docs.internals.documentsCreated(created),
    flushDocuments: (ids) => docs.internals.flushWriters(ids),
    // r12c/p17c „Als Aufgabe anlegen …“: the item at the end of its cell, checked like createItem
    draftItem: (fields, at) => {
      const { columns, timeRanges, items } = get();
      const cell = cellItems(items, fields.week, fields.columnId);
      const item: Item = { id: newId(), title: fields.title, columnId: fields.columnId, week: fields.week, sortKey: appendKey(cell), createdAt: at, updatedAt: at };
      const errors = validateItem(item, { columns, timeRanges, cellItems: cell });
      return errors.length ? { error: reasonOf(errors) } : { item, patch: creationPatch(item) };
    },
    itemsCreated: (list) => putItemsToMemory([...list]),
    linksCreated: (links) => docs.internals.linksChanged(links, []),
    // the slice's bookkeeping of a document it wrote (revision, preload, index) – the same as for one it created
    documentsChanged: (changed) => docs.internals.documentsCreated(changed),
    settleText: (id) => docs.internals.settleText(id),
    endSessionNow: (id) => docs.internals.endSessionNow(id),
  });

  // recurrences and routines (r13-w2): sections and day entries in memory per series; creating the week items (no undo entry)
  // and checking a day (one entry with the day entry and the week item's mirror)
  const recurrence = createRecurrenceSlice({
    get,
    set,
    repo: () => getRepository(),
    persist: (cs, undo) => persistChangeSet(cs, undo),
    runStaged: (memory) => runStaged(memory),
    settleLift: () => settleLift(),
    beginUndo: (entryId) => beginUndo(entryId),
    pushLogged: async (entry) => {
      await undoManager?.push(entry, { logged: true });
    },
    actionView,
    itemRows: (put, remove, patches) => {
      const items = { ...get().items };
      for (const it of put) items[it.id] = it;
      for (const p of patches) {
        const cur = items[p.itemId];
        if (cur) items[p.itemId] = applyPatch(cur, p.after);
      }
      for (const id of remove) delete items[id];
      set({ items, itemsVersion: get().itemsVersion + 1 });
      const selected = get().selectedItemId;
      if (selected && remove.includes(selected)) get().selectSynced(undefined);
    },
    // r13-w4 (W4 requirement 5): a deleted week item takes its links (the documents stay) and its pinboard cards along, like deleteItem
    removalOf: (ids) => {
      const links = ids.flatMap((id) => [...(get().docLinks.get(id) ?? [])]);
      const cards = canvas.internals.removalFor('item', ids);
      return cards ? { links, cards } : { links };
    },
    itemsRemoved: (ids) => docs.internals.itemsRemoved(ids),
  });

  // labels per column (r13-u11): every label in memory; creating, renaming, moving and removing them (one entry each)
  const labels = createLabelSlice({
    get,
    set,
    repo: () => getRepository(),
    persist: (cs, undo) => persistChangeSet(cs, undo),
    runStaged: (memory) => runStaged(memory),
    beginUndo: (entryId) => beginUndo(entryId),
    pushLogged: async (entry) => {
      await undoManager?.push(entry, { logged: true });
    },
    actionView,
    applyItemPatches: (patches) => {
      const items = { ...get().items };
      for (const p of patches) {
        const cur = items[p.itemId];
        if (cur) items[p.itemId] = applyPatch(cur, p.after);
      }
      set({ items, itemsVersion: get().itemsVersion + 1 });
    },
  });

  /**
   * The rows an entry's sections write besides documents and links, for the one transaction of applySections: the pinboard
   * slice's (canvases, cards) and the plain sections of data stage v6 (r13-u5w1: series, day entries, labels, connections – no
   * memory of their own yet). undefined = none.
   */
  const sectionExtra = (entry: UndoEntry, direction: UndoDirection): SectionPart | undefined => {
    const part = canvas.internals.sectionPart(entry, direction);
    const plain = plainSectionChangeSet(entry, direction);
    if (changeSetIsEmpty(plain)) return part;
    // r13-w2: series and day entries are in memory now – after the transaction
    return {
      // r14-w1: the bases of both parts (field by field, guarded – W1-4)
      changeSet: joinChangeSets(part?.changeSet ?? {}, plain),
      commit: () => {
        part?.commit();
        // WN1 (RV-W1-6): memory takes what the guarded write keeps (a row memory shows changed by another tab stays)
        const mem = guardedPlainMemory(plain);
        recurrence.internals.commitRows(mem);
        labels.internals.commitRows(mem);
        // r13-z0: the connections between pinboard cards
        canvas.internals.commitEdgeRows(mem);
      },
    };
  };

  /**
   * WN1 (RV-W1-6): a guarded change set's rows of data stage v6 as memory takes them – guardedMemoryRows on memory's rows of each
   * table with the set's bases: a row is put field by field where memory still shows its base, removed only while memory shows it
   * as its base. Unguarded sets as they are.
   */
  const guardedPlainMemory = (cs: ChangeSet): ChangeSet => {
    if (!cs.guarded || !undoGuarded()) return cs;
    const s = get();
    const table = <T extends { id: Id }>(entity: SyncEntity, put: readonly T[] | undefined, remove: readonly Id[] | undefined, bases: readonly T[] | undefined) => {
      const memory = new Map<Id, T>();
      for (const id of [...(put ?? []).map((row) => row.id), ...(remove ?? [])]) {
        const row = memoryRow(s, entity, id) as T | undefined;
        if (row) memory.set(id, row);
      }
      return guardedMemoryRows(memory, put ?? [], byId(bases), remove ?? []);
    };
    const labelRows = table('label', cs.labels, cs.deleteLabelIds, cs.before?.labels);
    const recurrences = table('recurrence', cs.recurrences, cs.deleteRecurrenceIds, cs.before?.recurrences);
    const days = table('recurrenceDay', cs.recurrenceDays, cs.deleteRecurrenceDayIds, cs.before?.recurrenceDays);
    const edges = table('canvasEdge', cs.canvasEdges, cs.deleteCanvasEdgeIds, cs.before?.canvasEdges);
    return {
      labels: labelRows.put,
      deleteLabelIds: labelRows.remove,
      recurrences: recurrences.put,
      deleteRecurrenceIds: recurrences.remove,
      recurrenceDays: days.put,
      deleteRecurrenceDayIds: days.remove,
      canvasEdges: edges.put,
      deleteCanvasEdgeIds: edges.remove,
    };
  };

  /**
   * Undo/redo of an item deletion (kind 'delete', with or without master data) that took the items' pinboard cards along
   * (r12c/p17a): the items through the hooks of the old path, the cards in their own change set – undo brings the items back
   * first, then their cards; redo takes the cards first, then the items. A card may point at a missing item for a moment (a
   * placeholder, as after a sync), never the other way round.
   */
  const applyDeleteWithCards = async (entry: UndoEntry, direction: UndoDirection) => {
    const { canvases: _canvases, canvasCards: _cards, ...withPlain } = entry;
    // r13-u5w1: the plain sections of data stage v6 (a deleted routine's rule and day entries, W4) go with the cards
    const rest = withoutPlainSections(withPlain);
    if (hasUndoSections(rest)) throw new Error('Undo-Eintrag „gelöscht“ mit Dokument-Abschnitten wird nicht unterstützt');
    const part = sectionExtra(entry, direction);
    // r14-sp: memory first, then the rows with the net (as every hook) – a refused write never leaves the undo half applied
    const cards = async () => {
      if (!part) return;
      part.commit();
      await persistChangeSet(part.changeSet);
    };
    if (direction === 'redo') await cards();
    await applySectionsVia(undoHooks, rest, direction);
    if (direction === 'undo') await cards();
  };

  /**
   * Undo or redo of an import (r13-s5): its rows before or after, applied like a sync inside the write chain. R14-WN1-B3 (W1-4):
   * guarded in every list – a row, a document or a setting goes or changes only while it is as the import left it (the native
   * repository, one window, writes it whole as before).
   */
  const applyDatasetEntry = async (edit: DatasetEdit, direction: UndoDirection) => {
    const staged = stageDataDiff(datasetEditDiff(edit, direction), undefined, undoGuarded() ? datasetEditBases(edit, direction) : undefined);
    if ('write' in staged) await staged.write();
  };

  /** Patches mit dem Zeitstempel der Aktion schreiben; mit `undo` in derselben Transaktion samt Undo-Eintrag. */
  const persistPatches = async (patches: Patch[], at: number, undo?: UndoEntry, guarded = false) => {
    const stamped = patches.map((p) => ({ ...p, after: { ...p.after, updatedAt: at } }));
    const r = getRepository();
    // r14-w1 (W1-4): an undo or redo writes only the fields still as the entry left them (another tab's change stays)
    if (guarded) await r.applyChangeSet({ itemPatches: stamped, guarded: true }, undo);
    else await r.applyPatches(stamped, undo);
  };

  /** The hint for the writes waiting in unsavedWrites: sticky, its action tries them again. */
  const showUnsaved = () => get().showToast(UNSAVED_TEXT, false, { label: UNSAVED_RETRY, run: () => void retryUnsaved() }, { sticky: true });

  /** r14-gf14 (requirement 4), r14-sp: a write refused twice waits for „Erneut versuchen“; the hint says so. */
  const holdUnsaved = (held: HeldWrite) => {
    unsavedWrites.push(held);
    heldCount += 1;
    showUnsaved();
  };

  /** Memory as the database should hold it: a keyboard lift's preview (only in memory) with the item's fields before it. */
  const heldMemory = (): HeldMemory => {
    const s = get();
    if (liftTouched.size === 0) return s;
    const items = { ...s.items };
    for (const [id, fields] of liftTouched) {
      const cur = items[id];
      if (cur) items[id] = applyPatch(cur, fields);
    }
    return { ...s, items };
  };

  /**
   * The writes of heldRewrite: columns and time ranges first, then the one transaction and the settings, removals last. R14-W1-B1:
   * rows with a base go field by field onto the stored rows (a field another tab changed meanwhile stays; natively whole as before).
   */
  const writeRewrite = async (rw: HeldRewrite) => {
    const r = getRepository();
    if (rw.columns.put.length) await r.putColumns(rw.columns.put, rw.columns.before ? { before: rw.columns.before } : undefined);
    if (rw.timeRanges.put.length) await r.putTimeRanges(rw.timeRanges.put, rw.timeRanges.before ? { before: rw.timeRanges.before } : undefined);
    if (!changeSetIsEmpty(rw.changeSet)) await r.applyChangeSet(rw.changeSet);
    for (const doc of rw.documentsIfMissing) if (!(await r.documents.meta(doc.id))) await r.applyChangeSet({ documents: [doc] });
    if (rw.settings) await r.putSettings(rw.settings, rw.settingsBefore ? { before: rw.settingsBefore } : undefined);
    for (const id of rw.timeRanges.remove) await r.deleteTimeRange(id);
    for (const id of rw.columns.remove) await r.deleteColumn(id);
  };

  /**
   * Every waiting write at once, each record as memory holds it now (heldRewrite); refused, all of them wait on. Only inside the
   * write chain (a write part, retryUnsaved, takeWaitingAlong). True when none waits any more.
   */
  const flushUnsaved = async (): Promise<boolean> => {
    const n = unsavedWrites.length;
    if (n === 0) return true;
    try {
      await writeRewrite(heldRewrite(unsavedWrites.slice(0, n), heldMemory()));
    } catch (e) {
      console.warn('Schreiben weiter abgelehnt', e);
      return false;
    }
    unsavedWrites.splice(0, n);
    return true;
  };

  /** „Erneut versuchen“: the waiting writes in the chain – all through: „Gespeichert“, else the hint stands again. */
  const retryUnsaved = (): Promise<boolean> =>
    enqueueWrite(async () => {
      const ok = await flushUnsaved();
      if (ok) get().showToast(SAVED_AGAIN_TEXT);
      else showUnsaved();
      return ok;
    });

  // r14-wn3 (RV-W34-3): the ways of retryUnsavedWrites and unsavedChangeNames (module functions; the tab's last save before another
  // tab lifts the database, and the message after it)
  heldWays = {
    retry: () => enqueueWrite(flushUnsaved),
    names: () => {
      const s = get();
      const ownWrites = unsavedWrites.filter((h) => !h.fromSync);
      // R14-WN3-B1: a document's text that could not be saved (its draft waits in unsavedDrafts, not as a held write) is named too
      const own = [...ownWrites.flatMap((h) => h.records), ...[...s.unsavedDrafts.keys()].map((id): HeldRecord => ({ entity: 'document', id }))];
      // R14-WN3-B2: each record's row before its first held change (oldest write first), so the line can say what changed
      const bases = new Map<string, unknown>();
      for (const h of ownWrites) for (const [key, row] of h.bases ?? []) if (!bases.has(key)) bases.set(key, row);
      return unsavedNames(
        own,
        { items: s.items, columns: s.columns, timeRanges: s.timeRanges, canvases: s.canvases, labels: s.labels, recurrences: s.recurrences, documentTitle: (id) => s.docIndex.get(id)?.title, documentTextUnsaved: (id) => s.unsavedDrafts.has(id) },
        bases,
      );
    },
  };

  /**
   * After a write of a way outside stageAction went through: the waiting writes go along – all through and the hint still standing
   * (a quiet way): „Gespeichert“; still refused: the hint stands again (in place of the way's toast, as stageAction does).
   */
  const takeWaitingAlong = async () => {
    if (unsavedWrites.length === 0) return;
    if (await flushUnsaved()) {
      if (get().toast?.sticky) get().showToast(SAVED_AGAIN_TEXT);
    } else showUnsaved();
  };

  /**
   * r14-sp (Paket SP requirement 2, R14-L3): the net of every write outside stageAction, the one of GF14 – refused, once more after
   * WRITE_RETRY_MS; refused twice, the change stays on screen, its records (`held`) wait for „Erneut versuchen“ and the hint stands.
   * False then: the way skips its undo entry and its toast, as stageAction does. A write that goes through takes the waiting ones
   * along at the end of the write chain – queued, never awaited (a way inside a chain operation would wait for itself).
   */
  const saveOrHold = async (write: () => Promise<unknown>, held: HeldWrite): Promise<boolean> => {
    if (await writeWithRetry(write)) {
      if (unsavedWrites.length > 0) void enqueueWrite(takeWaitingAlong);
      return true;
    }
    holdUnsaved(held);
    return false;
  };

  /** A change set of a way outside stageAction with the net (saveOrHold); with `undo` the entry in the same transaction. */
  // R14-W1-B1: with the set's bases (its `before`, its patches' items as memory holds them now) – a retry writes field by field
  const persistChangeSet = (cs: ChangeSet, undo?: UndoEntry): Promise<boolean> => saveOrHold(() => getRepository().applyChangeSet(cs, undo), heldOfChangeSet(cs, get().items));

  /** The records of items (and their fields), for the net of a way that writes item rows or patches. */
  const itemRecords = (ids: Iterable<Id>): HeldWrite => ({ records: recordsOf('item', ids) });

  const putItemsToMemory = (list: Item[]) => {
    const items = { ...get().items };
    for (const it of list) items[it.id] = it;
    set({ items, itemsVersion: get().itemsVersion + 1 });
  };

  const removeItemsFromMemory = (ids: Id[]) => {
    const items = { ...get().items };
    for (const id of ids) delete items[id];
    set({ items, itemsVersion: get().itemsVersion + 1 });
  };

  /** Vorschau des Tastatur-Drags zurücknehmen: Kopie von `items` mit den ursprünglichen Feldern (ohne Vorschau dieselbe Map). */
  const restoreLift = (items: Record<Id, Item>): Record<Id, Item> => {
    if (liftTouched.size === 0) return items;
    const out = { ...items };
    for (const [id, fields] of liftTouched) {
      const cur = out[id];
      if (cur) out[id] = applyPatch(cur, fields);
    }
    liftTouched.clear();
    return out;
  };

  /**
   * Vorschau: Element an `spot` (Index ohne das Element) – mit denselben Regeln wie das Ablegen (boardPlacement: Zelle, Fach,
   * r12s/p13), nur im Speicher; die Felder vor der Vorschau merkt sich liftTouched (der erste Stand je Element).
   */
  const previewLift = (base: Record<Id, Item>, itemId: Id, spot: CellSpot): Record<Id, Item> => {
    const placed = boardPlacement(base, get().settings, get().columns, itemId, spot, get());
    if (!placed) return base;
    const out = { ...base };
    for (const p of placed.patches) {
      const cur = out[p.itemId];
      if (!cur) continue;
      liftTouched.set(p.itemId, { ...beforeOf(cur, p.after), ...liftTouched.get(p.itemId) });
      out[p.itemId] = applyPatch(cur, p.after);
    }
    return out;
  };

  /**
   * Jede andere schreibende Aktion beendet ein Heben zuerst (Ursprung zurück), sonst rechnete sie gegen die Vorschau – etwa
   * ein neuer sortKey gegen die nur im Speicher neu nummerierte Zelle, der nach dem Abbruch an falscher Stelle stünde.
   */
  const settleLift = () => {
    if (get().keyboardLift) get().cancelKeyboardLift();
  };

  /**
   * Ein Rückgängig-Toast gehört immer zum obersten Undo-Eintrag. Liegt ein anderer oben (stille Aktion wie ein Titel aus
   * dem Inspector, Undo per Tastatur, Neuladen), verliert er den Knopf — sonst nähme ein Tipp darauf eine andere Aktion zurück.
   * r13-g10 (R13-K5-D14): without a second action the toast closes then – „Aufgabe angelegt“ standing on without its
   * „Rückgängig“ once the new title was saved read as if the creation could no longer be undone (↶ still takes both back);
   * a toast with an action of its own keeps that action and only loses the button.
   */
  const dropStaleUndoToast = (topId: Id | undefined) => {
    const toast = get().toast;
    if (toast?.canUndo && toast.undoEntryId !== topId) set({ toast: toast.action ? { ...toast, canUndo: false, undoEntryId: undefined } : undefined });
  };

  /**
   * r14-ko (KE3): „Wiederholen“ in the toast after an undo belongs to the entry that is next to redo. Is it another one – or none, a
   * new action emptied the stack (a quiet title from the details too) –, the toast loses the button and stays as it was before KO.
   */
  const dropStaleRedoToast = (nextId: Id | undefined) => {
    const toast = get().toast;
    if (toast?.redoEntryId && toast.redoEntryId !== nextId) set({ toast: { ...toast, action: undefined, redoEntryId: undefined } });
  };

  const syncUndoFlags = () => {
    const top = (e: UndoEntry | undefined): HistoryTop | undefined => (e ? { label: e.label, view: e.view ?? 'board' } : undefined);
    set({ canUndo: !!undoManager?.canUndo, canRedo: !!undoManager?.canRedo, undoTop: top(undoManager?.peek()), redoTop: top(undoManager?.peekRedo()) });
    dropStaleUndoToast(undoManager?.peek()?.id);
    dropStaleRedoToast(undoManager?.peekRedo()?.id);
  };

  /**
   * r14-gl9 (GL9 requirement 2, GPV10): the item created last, while no other action came after it – its first title goes into
   * this entry (core/store/undoMerge mergeFirstTitle, asked by stageAction). Another action (beginUndo), an undo and a redo end it.
   */
  let lastCreation: { entry: UndoEntry; itemId: Id } | undefined;

  /**
   * Neue Nutzeraktion beginnt: der Redo-Stapel verfällt, mit ihm die gemerkten Verknüpfungen rückgängig gemachter Anlagen;
   * ein stehender Rückgängig-Toast verliert sofort den Knopf (während des Schreibens träfe ein Tipp schon den neuen Eintrag).
   */
  const beginUndo = (entryId: Id) => {
    undoneCreationLinks.clear();
    dropStaleUndoToast(entryId);
    dropStaleRedoToast(undefined);
    if (lastCreation?.entry.id !== entryId) lastCreation = undefined;
  };

  /** Neue Nutzeraktion: Eintrag ins Log und auf den Stapel. */
  const pushUndo = async (entry: UndoEntry) => {
    beginUndo(entry.id);
    await undoManager?.push(entry);
  };

  /**
   * r14-w1 (W1-2): settings to memory and database – only the keys this change made go onto the stored settings (`base`: the
   * settings the change compares with, by default memory's before it; `guarded`: an undo or redo, a key another tab changed since
   * stays).
   */
  const saveSettings = async (patch: Partial<Settings>, write?: { base?: Partial<Settings>; guarded?: boolean }) => {
    settleLift(); // Ausblenden/Erledigte ändern, was das Board zeigt – Index und Spalte der Vorschau gälten nicht mehr
    const previous = get().settings;
    const before = write?.base ?? previous;
    // R14-WN1-B4 (RV-W1-6): an undo or a redo – memory takes a key only while it shows it as the entry left it (as the guarded
    // write does): a key another tab changed, which memory shows already, never flashes back
    const shown = write?.guarded && undoGuarded() ? guardedSettingsPatch(previous, before, patch) : { patch, skipped: false };
    if (shown.skipped) guardSkipCount += 1;
    const settings = { ...previous, ...shown.patch };
    set({ settings });
    // r14-sp: with the net (refused twice: the setting stays, the hint stands; „Erneut versuchen“ writes memory's settings)
    await saveOrHold(() => getRepository().putSettings({ ...previous, ...patch }, { before, guarded: write?.guarded }), heldSettings(before));
  };

  const pruneSettingsFor = async (columns: readonly Column[]) => {
    const pruned = pruneColumnSettings(get().settings, columns);
    if (pruned) await get().updateSettings(pruned);
  };

  /**
   * Spalten entfernen und die übrigen lückenlos 0..n-1 nummerieren (Speicher, Repository, gerätelokale Listen). r14-sp: with the
   * net (saveOrHold); false when the database refused twice (the columns wait for „Erneut versuchen“).
   */
  const removeColumns = async (all: Id[], at: number, guard?: readonly Column[]): Promise<boolean> => {
    const r = getRepository();
    // WN1 (RV-W1-2): an undo or a redo (`guard`: the columns as the entry left them) removes a column only while it is as the entry
    // left it – its place aside (the undo renumbered the places); memory first: one it shows changed by another tab stays
    const guardOf = new Map<Id, Column>();
    // the native repository removes whole (one window): memory too (R14-WN1)
    for (const g of undoGuarded() ? (guard ?? []) : []) {
      const mem = get().columns.find((c) => c.id === g.id);
      guardOf.set(g.id, mem && sameRow({ ...mem, order: g.order }, g) ? mem : g);
    }
    const ids = all.filter((id) => {
      const g = guardOf.get(id);
      const mem = get().columns.find((c) => c.id === id);
      return !g || !mem || sameRow(mem, g);
    });
    if (ids.length < all.length) guardSkipCount += 1;
    const { hiddenColumnIds, collapsedColumnIds } = get().settings;
    for (const id of ids) {
      const flags = { hidden: hiddenColumnIds.includes(id), collapsed: collapsedColumnIds.includes(id) };
      if (flags.hidden || flags.collapsed) removedColumnFlags.set(id, flags);
      else removedColumnFlags.delete(id);
    }
    const rest = get().columns.filter((c) => !ids.includes(c.id));
    const remaining = rest.map((c, i) => (c.order === i ? c : { ...c, order: i, updatedAt: at }));
    const changed = remaining.filter((c, i) => c !== rest[i]);
    set({ columns: remaining });
    const saved = await saveOrHold(
      async () => {
        for (const id of ids) await r.deleteColumn(id, guardOf.get(id));
        // r14-w1 (W1-2): only the new orders onto the stored rows
        if (changed.length) await r.putColumns(changed, { before: rest });
      },
      heldRows('column', [...ids, ...changed.map((c) => c.id)], rest),
    );
    await pruneSettingsFor(remaining);
    return saved;
  };

  /**
   * WN1 (RV-W1-2, RV-W1-6): an undo or a redo removes a time range only while it is as the entry left it (`guard`) – in memory (one
   * memory shows changed by another tab stays) and in the database (one stored changed stays, `skipped`).
   */
  const removeTimeRangeGuarded = async (guard: TimeRange) => {
    const mem = get().timeRanges.find((x) => x.id === guard.id);
    if (mem && !sameRow(mem, guard) && undoGuarded()) {
      guardSkipCount += 1;
      return;
    }
    set({ timeRanges: get().timeRanges.filter((x) => x.id !== guard.id) });
    await saveOrHold(() => getRepository().deleteTimeRange(guard.id, guard), { records: recordsOf('timeRange', [guard.id]) });
  };

  /** Brings deleted columns back to their old place: on an equal `order` the restored one comes first, then by id. */
  const restoreColumns = async (cols: Column[], at: number) => {
    const ids = new Set(cols.map((c) => c.id));
    const restoredFirst = (a: Column, b: Column) => a.order - b.order || Number(ids.has(b.id)) - Number(ids.has(a.id)) || byOrder(a, b);
    const others = get().columns.filter((c) => !ids.has(c.id));
    const merged = [...cols, ...others].sort(restoredFirst);
    const renumbered = merged.map((c, i) => (c.order === i ? c : { ...c, order: i, updatedAt: at }));
    set({ columns: renumbered });
    const put = renumbered.filter((c, i) => ids.has(c.id) || c !== merged[i]);
    // r14-w1 (W1-4): an undo – a restored column only while none is stored, the others' orders only where unchanged since
    await saveOrHold(() => getRepository().putColumns(put, { before: others, guarded: true }), heldRows('column', put.map((c) => c.id), others));
  };

  /** Ausgeblendet/eingeklappt einer wiederhergestellten Spalte wie vor dem Löschen (gerätelokal, aus removedColumnFlags). */
  const restoreColumnFlags = async (ids: Id[]) => {
    const { hiddenColumnIds, collapsedColumnIds } = get().settings;
    const hidden = [...hiddenColumnIds];
    const collapsed = [...collapsedColumnIds];
    for (const id of ids) {
      const flags = removedColumnFlags.get(id);
      removedColumnFlags.delete(id);
      if (flags?.hidden && !hidden.includes(id)) hidden.push(id);
      if (flags?.collapsed && !collapsed.includes(id)) collapsed.push(id);
    }
    if (hidden.length !== hiddenColumnIds.length || collapsed.length !== collapsedColumnIds.length) {
      await get().updateSettings({ hiddenColumnIds: hidden, collapsedColumnIds: collapsed });
    }
  };

  /** Redo eines Anlegens: Element zurück, samt Dokument-Verknüpfungen, die es bis zum Undo bekommen hatte. */
  const restoreCreated = async (list: Item[]) => {
    const r = getRepository();
    putItemsToMemory(list);
    const links = list.flatMap((it) => undoneCreationLinks.get(it.id) ?? []);
    for (const it of list) undoneCreationLinks.delete(it.id);
    docs.internals.linksChanged(links, []);
    await saveOrHold(
      async () => {
        // r14-w1 (W1-4): a redo brings the item back only while none is stored (never over another tab's)
        await r.putItems(list, { guarded: true });
        for (const l of links) await r.documents.link(l);
      },
      { records: [...recordsOf('item', list.map((it) => it.id)), ...recordsOf('itemDocument', links.map((l) => linkId(l.itemId, l.documentId)))] },
    );
  };

  /**
   * Undo eines Anlegens: Element entfernen; die Dokumente bleiben in der Bibliothek, ihre Verknüpfungen merkt sich das Redo. WN1
   * (RV-W1-2): guarded – an item another tab changed since its creation stays (`guard`: the items as created), R14-WN1-B2 as one
   * with a link neither `named` (the entry's: a copy's links) nor this tab wrote (removeItemsGuarded).
   */
  const removeCreated = async (ids: Id[], guard: readonly Item[], named: readonly ItemDocument[] = []) => {
    const links = await getRepository().documents.linksFor(ids);
    await removeItemsGuarded(
      ids,
      guard,
      (leaving) => {
        for (const l of links) if (leaving.includes(l.itemId)) undoneCreationLinks.set(l.itemId, [...(undoneCreationLinks.get(l.itemId) ?? []), l]);
      },
      named,
    );
  };

  /**
   * Zielzustand eines Undo/Redo-Eintrags gegen die AKTUELLEN Spalten und Zeitbereiche prüfen (I1–I7, Plan §5.2): Ein
   * Abgleich kann inzwischen entfernt haben, wohin der Eintrag zurückführt (Spalte, Zeitbereich) – angewandt stünde das
   * Element dann verwaist in keiner Ansicht, und der nächste Abgleich lüde es als ungültigen Datensatz hoch. Gemeldet wird nur,
   * was der Eintrag NEU verletzt (eine Altlast blockiert ihn nicht); I8 prüft das Anwenden nicht (Undo stellt alte Schlüssel
   * her). Stammdaten, die der Eintrag selbst zurückbringt (Undo einer Spalten-/Zeitbereichs-Löschung), zählen als vorhanden.
   */
  const undoViolations = (entry: UndoEntry, direction: 'undo' | 'redo'): Pick<ValidationError, 'message'>[] => {
    const s = get();
    // an import (r13-s5): no item may end without its column or time range, the time ranges stay free of overlaps (I7)
    if (entry.dataset) return datasetViolations(s, datasetEditDiff(entry.dataset, direction)).map((message) => ({ message }));
    // Zeitbereich-Bearbeitung: der Satz danach muss I7 halten (ein Abgleich kann inzwischen einen Nachbarn gebracht haben), und
    // kein Element darf auf einen Bereich zeigen, den das Anwenden entfernt (Undo eines „angelegt“, inzwischen belegt)
    if (entry.rangeEdits?.length) {
      let ranges = [...s.timeRanges];
      const removed = new Set<Id>();
      for (const e of entry.rangeEdits) {
        const value = direction === 'undo' ? e.before : e.after;
        ranges = ranges.filter((t) => t.id !== e.after.id);
        if (value) ranges.push(value);
        else removed.add(e.after.id);
      }
      const rangeErrors = validateTimeRangeSet(ranges);
      if (rangeErrors.length) return rangeErrors;
      if (removed.size && Object.values(s.items).some((i) => !!i.timeRangeId && removed.has(i.timeRangeId))) return [{ message: 'Elemente liegen inzwischen in diesem Zeitbereich' }];
    }
    const restore = direction === 'undo' ? entry.meta : undefined;
    const columns = [...s.columns, ...(restore?.columns ?? [])];
    const timeRanges = [...s.timeRanges, ...(restore?.timeRanges ?? [])];
    const ctx = { columns, timeRanges };
    const now = { columns: s.columns, timeRanges: s.timeRanges };
    const next = new Map<Id, Item>();
    const restored = new Set<Id>();
    if (direction === 'undo' && entry.kind === 'delete') {
      for (const it of entry.items ?? []) {
        next.set(it.id, it);
        restored.add(it.id);
      }
    }
    for (const p of direction === 'undo' ? invertPatches(entry.patches) : entry.patches) {
      if (isExistencePatch(p)) {
        if (p.after.id !== p.itemId) continue; // Entfernen prüft nichts
        next.set(p.itemId, applyPatch({} as Item, p.after));
        restored.add(p.itemId);
        continue;
      }
      const cur = next.get(p.itemId) ?? s.items[p.itemId];
      if (cur) next.set(p.itemId, applyPatch(cur, p.after)); // verschwundene Elemente überspringt das Anwenden ohnehin
    }
    for (const [id, item] of next) {
      const old = restored.has(id) ? undefined : s.items[id];
      const known = new Set(old ? validateItem(old, now).map((e) => e.code) : []);
      const errors = validateItem(item, ctx).filter((e) => !known.has(e.code));
      if (errors.length) return errors;
    }
    return [];
  };

  // Was der Undo-Stapel zum Anwenden eines Eintrags braucht (Speicher zuerst, dann Repository).
  const undoHooks: UndoHooks = {
    applyPatches: async (patches, entry) => {
      const at = Date.now();
      // Reihenfolge Anlegen → Felder → Entfernen passt vorwärts wie invertiert (invertPatches kehrt die Liste um)
      const created = patches.filter((p) => isExistencePatch(p) && p.after.id === p.itemId);
      const removed = patches.filter((p) => isExistencePatch(p) && p.after.id !== p.itemId);
      const fields = patches.filter((p) => !isExistencePatch(p));
      if (created.length) await restoreCreated(created.map((p) => applyPatch({} as Item, p.after)));
      if (fields.length) {
        // WN1 (RV-W1-6): memory only the fields the guarded write keeps – no flash of a value the database will not hold
        undoToMemory(fields, at);
        // r14-w1 (W1-4): guarded – a field another tab changed since keeps its value (the tab re-reads it, `differs`)
        await saveOrHold(() => persistPatches(fields, at, undefined, true), heldPatches(fields, get().items));
      }
      // WN1 (RV-W1-2): the item as the entry left it is the guard of its removal (an existence patch's `before`: the whole item)
      // R14-WN1-B2: the links the entry names (a copy's) go with it, also after a reload
      if (removed.length) await removeCreated(removed.map((p) => p.itemId), removed.map((p) => applyPatch({} as Item, p.before)), entry?.itemDocuments);
    },
    // r14-sp: every hook below changes memory first and writes with the net (saveOrHold) – refused twice, the undone state stays on
    // screen and waits for „Erneut versuchen“ instead of parting silently from the database
    restoreMeta: async (meta) => {
      const at = Date.now();
      if (meta.columns?.length) {
        await restoreColumns(meta.columns, at);
        await restoreColumnFlags(meta.columns.map((c) => c.id));
      }
      if (meta.timeRanges?.length) {
        const ranges = meta.timeRanges;
        const ids = new Set(ranges.map((t) => t.id));
        set({ timeRanges: [...get().timeRanges.filter((t) => !ids.has(t.id)), ...ranges].sort(byOrder) });
        // r14-w1 (W1-4): a removed range comes back only while none is stored
        await saveOrHold(() => getRepository().putTimeRanges(ranges, { guarded: true }), { records: recordsOf('timeRange', ids) });
      }
    },
    // WN1 (RV-W1-2): a redo removes a column or a time range only while it is stored as the entry left it (removeColumns,
    // removeTimeRangeGuarded); one another tab changed since stays, the toast says so
    deleteMeta: async (meta) => {
      if (meta.columns?.length) await removeColumns(meta.columns.map((c) => c.id), Date.now(), meta.columns);
      for (const t of meta.timeRanges ?? []) await removeTimeRangeGuarded(t);
    },
    setTimeRanges: async (list) => {
      const r = getRepository();
      const puts = list.flatMap((x) => (x.value ? [x.value] : []));
      // r14-w1 (W1-4): field by field, only where the stored range is still as the entry left it
      const bases = list.flatMap((x) => (x.value && x.from ? [x.from] : []));
      // WN1 (RV-W1-2, RV-W1-6): a removal guarded by the range as the entry left it (`from`); memory as the guarded write
      const guards = list.flatMap((x) => (!x.value && x.from ? [x.from] : []));
      const removals = list.flatMap((x) => (x.value ? [] : [x.id]));
      const memory = byId(get().timeRanges);
      // the native repository writes whole (one window): memory too (R14-WN1)
      const mem = undoGuarded() ? guardedMemoryRows(memory, puts, byId([...bases, ...guards]), removals) : { put: puts, remove: removals };
      const drop = new Set([...mem.put.map((t) => t.id), ...mem.remove]);
      set({ timeRanges: [...get().timeRanges.filter((t) => !drop.has(t.id)), ...mem.put].sort(byOrder) });
      const guardOf = byId(guards);
      await saveOrHold(
        async () => {
          if (puts.length) await r.putTimeRanges(puts, { before: bases, guarded: true });
          for (const id of removals) await r.deleteTimeRange(id, guardOf.get(id));
        },
        heldRows('timeRange', list.map((x) => x.id), bases),
      );
    },
    restoreItems: async (items, links) => {
      const r = getRepository();
      putItemsToMemory(items);
      // only links to documents that still exist (one removed meanwhile brings its own links back with its undo, r12c/p15b)
      const kept = links.filter((l) => get().docIndex.has(l.documentId));
      docs.internals.linksChanged(kept, []);
      await saveOrHold(
        async () => {
          // r14-w1 (W1-4): an undo brings a removed item back only while none is stored
          await r.putItems(items, { guarded: true });
          for (const l of kept) await r.documents.link(l);
        },
        { records: [...recordsOf('item', items.map((i) => i.id)), ...recordsOf('itemDocument', kept.map((l) => linkId(l.itemId, l.documentId)))] },
      );
    },
    // WN1 (RV-W1-2): a redo of a deletion removes an item only while it is stored as the deletion took it (`rows`, the entry's)
    deleteItems: async (ids, rows, links) => {
      await removeItemsGuarded(ids, rows ?? [], undefined, links ?? []);
    },
    // entries with document sections (C-E12 (4), r12c/p15b) in one transaction; the others through the single hooks as before
    // r12c/p17a: an item deletion that took its pinboard cards along keeps the old path for its items (applyDeleteWithCards)
    applySections: (entry, direction) =>
      entry.dataset
        ? applyDatasetEntry(entry.dataset, direction)
        : !hasUndoSections(entry)
        ? applySectionsVia(undoHooks, entry, direction)
        : entry.kind === 'delete' || entry.meta
          ? applyDeleteWithCards(entry, direction)
          : docs.internals.applySections(entry, direction, sectionExtra(entry, direction)),
    // Undo/Redo einer Einstellungsänderung (kind 'settings', D10). Ausgeblendete Spalten als Differenz zum heutigen Stand: ein
    // Undo blendet nur die Spalte dieses Eintrags wieder ein, nicht auch eine seither ausgeblendete andere.
    setSettings: async (target, source) => {
      const patch: Partial<Settings> = { ...target };
      if (target.hiddenColumnIds) {
        const from = source.hiddenColumnIds ?? [];
        const to = target.hiddenColumnIds;
        const removed = from.filter((id) => !to.includes(id));
        const added = to.filter((id) => !from.includes(id));
        const current = get().settings.hiddenColumnIds.filter((id) => !removed.includes(id));
        const existing = new Set(get().columns.map((c) => c.id));
        patch.hiddenColumnIds = [...current, ...added.filter((id) => !current.includes(id) && existing.has(id))];
      }
      // r14-w1 (W1-4): guarded – a key only while the stored value is still the entry's (the hidden list: memory's, it was
      // computed from it); a key another tab changed since stays
      const base: Partial<Settings> = { ...get().settings, ...source, ...(target.hiddenColumnIds ? { hiddenColumnIds: get().settings.hiddenColumnIds } : {}) };
      await saveSettings(patch, { base, guarded: true });
    },
    // undo/redo of a column move or recolour (r12s/p12): only the fields of the entry, the rest of the column (a later rename)
    // stays; a column removed meanwhile is skipped, the orders are numbered 0..n-1 again (a removed one left a hole)
    setColumnFields: async (edits) => {
      const at = Date.now();
      const fieldsOf = new Map(edits.map((e) => [e.id, e.fields]));
      const fromOf = new Map(edits.map((e) => [e.id, e.from]));
      const before = get().columns;
      // R14-WN1-B4 (RV-W1-6): memory takes a field only while it shows it as the entry left it (`from`), as the guarded write –
      // a field another tab changed, which memory shows already, never flashes back
      const guarded = undoGuarded();
      let skipped = false;
      const edited = before.map((c) => {
        const f = fieldsOf.get(c.id);
        if (!f) return c;
        const target = columnWithFields(c, f, at);
        const from = fromOf.get(c.id);
        if (!guarded || !from) return target;
        // the same rule as the database: the column with the entry's fields is the base (rowToStore guarded on memory's row)
        const base = columnWithFields(c, from, c.updatedAt);
        if (guardSkips(c, base, target)) skipped = true;
        return rowToStore(c, base, target, true).write ?? c;
      });
      if (skipped) guardSkipCount += 1;
      const sorted = [...edited].sort(byOrder);
      const next = sorted.map((c, i) => (c.order === i ? c : { ...c, order: i, updatedAt: at }));
      const old = new Map(before.map((c) => [c.id, c]));
      const changed = next.filter((c) => old.get(c.id) !== c);
      if (changed.length === 0) return;
      set({ columns: next });
      // r14-w1 (W1-4): guarded, each column compared with the fields as the entry left them – a field another tab changed since
      // (a rename, another colour) stays
      const bases = before.map((c) => {
        const from = fromOf.get(c.id);
        return from ? columnWithFields(c, from, c.updatedAt) : c;
      });
      await saveOrHold(() => getRepository().putColumns(changed, { before: bases, guarded: true }), heldRows('column', changed.map((c) => c.id), bases));
    },
  };

  /** Daten aus dem Repository in den Zustand (Start, Seed, Import, Zurücksetzen) — ohne die App zu demontieren. */
  const reload = async () => {
    markColdStart('loadStart');
    const r = getRepository();
    const meta = await r.loadMeta();
    // documents (r12c/p15b): the index rows and the links – never a text on the way to the first frame
    // pinboards and cards (r12c/p17a): the default pinboard first when there is none (also after a reset or an import without one)
    // media records (r13-s6): small rows, the pinboard's image cards and the reader need them at once
    // r13-w2: every section and day entry of the series (small rows; the cards of routines read them at once)
    // r13-u11: every label (small rows; the cards show theirs at once)
    // r13-z0: every connection between pinboard cards (small rows; the pinboard draws them at once)
    const [list, docMetas, docLinks, canvases, cards, assetList, sections, dayEntries, labelList, edgeList] = await Promise.all([
      r.allItems(),
      r.documents.list(),
      r.documents.linksAll(),
      ensureDefaultCanvas(r),
      r.canvas.cards(),
      r.assets.list(),
      r.recurrences.list(),
      r.recurrences.days(),
      r.labels.list(),
      r.canvasEdges.list(),
    ]);
    markColdStart('dataLoaded', list.length);
    // r14-sp: memory comes from the database now (a start, or a rebuild replaced the data set) – nothing of before waits any more
    if (unsavedWrites.length > 0) {
      unsavedWrites.length = 0;
      if (get().toast?.sticky) set({ toast: undefined });
    }
    docs.internals.resetIndex(docMetas, docLinks);
    canvas.internals.reset(canvases, cards, edgeList);
    recurrence.internals.reset(sections, dayEntries);
    labels.internals.reset(labelList);
    const items: Record<Id, Item> = {};
    for (const it of list) items[it.id] = it;
    const today = localToday();
    const currentWeek = isoWeekOf(today);
    unsubscribeUndo?.();
    undoneCreationLinks.clear(); // neuer Stapel, kein Redo mehr
    removedColumnFlags.clear(); // Seed, Import, Zurücksetzen leeren das Undo-Log; nach einem Start ist die Map ohnehin leer
    liftTouched.clear(); // eine Vorschau des Tastatur-Drags verfällt mit dem neu geladenen Bestand
    const manager = new UndoManager(r, undoHooks);
    undoManager = manager;
    unsubscribeUndo = manager.subscribe(syncUndoFlags);
    const pruned = pruneColumnSettings(meta.settings, meta.columns);
    const settings = pruned ?? meta.settings;
    if (pruned) await r.putSettings(pruned, { before: meta.settings });
    // R14-W1-B3: what another tab wrote meanwhile goes after this load, not lost (a rebuild cleared it before: it reads everything)
    const pending = pendingRefresh.size > 0;
    set({
      ready: true,
      assets: new Map(assetList.map((a) => [a.id, a] as const)),
      columns: meta.columns,
      timeRanges: meta.timeRanges,
      settings,
      items,
      itemsVersion: get().itemsVersion + 1,
      today,
      currentWeek,
      loadedFrom: boardFirstWeek(currentWeek),
      loadedTo: addWeeks(currentWeek, 52),
      keyboardLift: undefined,
    });
    syncUndoFlags();
    if (pending) scheduleRefresh([]);
    // the undo log after the first frame (P15B-B6): it carries text versions of documents (up to ≈ 5 MB) – the start path reads
    // no document text. Until it has read, undo, redo and new entries wait for it (UndoManager.whenLoaded); flags follow on emit.
    await manager.load();
    // WN1 (RV-W1-4): the rows of a tab closed for good, on a second look – in the chain, so no undo runs while the log is read anew
    if (undoClaim !== undefined) clearTimeout(undoClaim);
    undoClaim = r.undo.claimClosed
      ? setTimeout(() => {
          undoClaim = undefined;
          void enqueueOperation(async () => {
            if (undoManager !== manager || !(await r.undo.claimClosed?.())) return;
            await manager.load();
          }).catch((e: unknown) => console.warn('Verlauf eines geschlossenen Tabs nicht übernommen', e));
        }, UNDO_CLAIM_CONFIRM_MS)
      : undefined;
    // r13-w2 (W-E9): the week items of the routines after the first render, in an idle moment
    recurrence.internals.scheduleEnsure();
  };

  const markSeeded = (r: Repository) => r.writeFlag(SEEDED_FLAG, String(Date.now()));

  /**
   * Neuaufbau (Seed, Import, Zurücksetzen) ganz in der Kette: erst nach allen Schreibteilen davor, und keiner schreibt danach
   * in den neuen Bestand. Die Bestands-Epoche steigt davor und danach – ein Abgleich, der irgendeinen Teil davon überdeckt,
   * erkennt es (syncStore) und verwirft sein Ergebnis, statt Grabsteine für den alten Bestand hochzuladen.
   */
  const rebuild = (op: () => Promise<void>, tell = true): Promise<void> =>
    enqueueOperation(async () => {
      datasetEpoch += 1;
      rebuilding += 1;
      try {
        await op();
      } finally {
        datasetEpoch += 1;
        rebuilding -= 1;
        // r14-w1: the other tabs read the whole data set anew once (`tell`: not when this rebuild follows another tab's)
        if (tell) tabChannel?.post({ all: true });
        for (const listener of [...rebuildListeners]) listener();
      }
    });

  // ── r14-w1 (W1-1, MT-1): rows another tab wrote, read anew from the database ──

  /** Records to read anew (by syncRecordKey), the one queued read and the one queued rebuild. */
  const pendingRefresh = new Map<string, HeldRecord>();
  let refreshQueued = false;
  let reloadQueued = false;

  // WN1 (RV-W1-3): the one deadline of a hold – a drag or a keyboard lift holds the other tab's rows at most DAY_DRAG_WAIT_MS
  // from the first that waits; after it they are read at once (`late`), all but the held card, which comes when the hold ends
  /** What waits for the end of the hold (or its deadline); the deadline's timer; whether it passed in this hold. */
  const holdWaiters = new Set<(late: boolean) => void>();
  let holdCap: ReturnType<typeof setTimeout> | undefined;
  let holdLate = false;
  /** The watches of the hold's end: the drag's (whenNoDrag, once) and the lift's (a subscription). */
  let dragWatch: (() => void) | undefined;
  let liftWatch: (() => void) | undefined;

  const disturbed = () => isDragBusyJs() || !!get().keyboardLift;
  /** The card a hold keeps as memory shows it: the lifted one, else the dragged one. */
  const heldCard = (): Id | undefined => get().keyboardLift?.itemId ?? (isDragBusyJs() ? draggedItemJs() : undefined);

  const runHoldWaiters = (late: boolean) => {
    const list = [...holdWaiters];
    holdWaiters.clear();
    for (const run of list) run(late);
  };

  /** The hold may be over: a drag still going on is watched again, a lift calls again through its subscription. */
  const checkHoldEnd = () => {
    if (isDragBusyJs()) {
      dragWatch ??= whenNoDrag(() => {
        dragWatch = undefined;
        checkHoldEnd();
      });
      return;
    }
    if (get().keyboardLift || (holdCap === undefined && !holdLate)) return;
    liftWatch?.();
    liftWatch = undefined;
    if (holdCap !== undefined) clearTimeout(holdCap);
    holdCap = undefined;
    holdLate = false;
    runHoldWaiters(false);
    // the held card (and whatever else still waits) now
    if (pendingRefresh.size) scheduleRefresh([]);
  };

  /**
   * Runs `run` when no card is dragged and no card is lifted by the keyboard: rows of another tab never move a card under the finger
   * or change the preview of a lift (as a new day and the week items of the routines wait, G2 no. 5) – they come right after the drop.
   * A drag or a lift that goes on holds them at most DAY_DRAG_WAIT_MS (one deadline from the first that waits): then `run(true)`,
   * and what comes later in the same hold runs at once, late as well.
   */
  const whenUndisturbed = (run: (late: boolean) => void) => {
    if (!disturbed()) {
      run(false);
      return;
    }
    if (holdLate) {
      run(true);
      return;
    }
    holdWaiters.add(run);
    if (holdCap !== undefined) return;
    holdCap = setTimeout(() => {
      holdCap = undefined;
      holdLate = true;
      runHoldWaiters(true);
    }, DAY_DRAG_WAIT_MS);
    liftWatch = useAppStore.subscribe((s) => {
      if (!s.keyboardLift) checkHoldEnd();
    });
    checkHoldEnd();
  };

  /** Reads `records` anew at the end of the write chain – after this tab's pending writes, before its next action's memory part. */
  const scheduleRefresh = (records: readonly HeldRecord[]) => {
    for (const r of records) pendingRefresh.set(syncRecordKey(r.entity, r.id), r);
    if (refreshQueued || pendingRefresh.size === 0) return;
    refreshQueued = true;
    whenUndisturbed((late) => {
      void enqueueOperation(() => runRefresh(late)).catch((e: unknown) => console.warn('Änderung aus einem anderen Tab nicht gelesen', e));
    });
  };

  /**
   * Another tab replaced the data set (seed, import, reset), or this tab comes back from the back-forward cache (WN1, RV-W1-5): it
   * reloads the data set like a rebuild (a running sync drops its result). After a hold's deadline a lift ends first – a reload
   * cannot leave one card out.
   */
  const scheduleReload = () => {
    if (reloadQueued) return;
    reloadQueued = true;
    whenUndisturbed((late) => {
      if (late) settleLift();
      void rebuild(async () => {
        reloadQueued = false;
        pendingRefresh.clear();
        await reload();
      }, false).catch((e: unknown) => console.warn('Bestand aus einem anderen Tab nicht geladen', e));
    });
  };

  const runRefresh = async (late = false) => {
    refreshQueued = false;
    // a drag or a lift began meanwhile: after its drop (late: past the deadline, everything but the held card now)
    const keep = disturbed() ? heldCard() : undefined;
    if (disturbed() && !late) {
      scheduleRefresh([]);
      return;
    }
    const r = getRepository();
    if (!r.readRecords) {
      pendingRefresh.clear(); // natively one window: nothing to read
      return;
    }
    // R14-W1-B3: before the start is through the records wait – the start may have read them before the other tab wrote them;
    // reload() reads them once memory stands
    if (!get().ready) return;
    // a record a held write names keeps memory's version: this tab's change waits for „Erneut versuchen“ (as in a sync, heldInDiff)
    const held = new Set(unsavedWrites.filter((h) => !h.fromSync).flatMap((h) => h.records.map((x) => syncRecordKey(x.entity, x.id))));
    const keptKey = keep === undefined ? undefined : syncRecordKey('item', keep);
    const records = [...pendingRefresh.values()].filter((x) => !held.has(syncRecordKey(x.entity, x.id)) && syncRecordKey(x.entity, x.id) !== keptKey);
    for (const x of records) pendingRefresh.delete(syncRecordKey(x.entity, x.id));
    for (const key of held) pendingRefresh.delete(key);
    if (records.length === 0) return;
    const start = get();
    const stored = await r.readRecords(records);
    // a record memory changed while it was read (a way outside the chain) keeps memory's version and is read again shortly – it
    // waits in pendingRefresh meanwhile, so a sync's apply leaves it too (WN1)
    const now = get();
    const moved = records.filter((x) => memoryRow(start, x.entity, x.id) !== memoryRow(now, x.entity, x.id));
    applyStored(stored, new Set(moved.map((x) => syncRecordKey(x.entity, x.id))));
    // read past the deadline during a lift: a card its preview moved shows the stored row now – the end of the lift must not lay the
    // fields from before the preview over it
    if (late && get().keyboardLift) for (const x of records) if (x.entity === 'item' && !moved.includes(x)) liftTouched.delete(x.id);
    if (moved.length) {
      for (const x of moved) pendingRefresh.set(syncRecordKey(x.entity, x.id), x);
      setTimeout(() => scheduleRefresh([]), REFRESH_AGAIN_MS);
    }
  };

  /**
   * The stored rows into memory – only those that differ from memory (an equal row keeps its object: no render, the sync's marks
   * stay), never the records in `skip`. The same steps as the memory part of a sync's apply, without writing.
   */
  const applyStored = ({ diff, settings: storedSettings }: StoredRecords, skip: ReadonlySet<string>) => {
    const s = get();
    const differ = <T,>(entity: SyncEntity, id: Id, row: T) => !skip.has(syncRecordKey(entity, id)) && !sameStored(memoryRow(s, entity, id), row);
    const gone = (entity: SyncEntity, id: Id) => !skip.has(syncRecordKey(entity, id)) && memoryRow(s, entity, id) !== undefined;
    const table = <T extends { id: Id }>(entity: SyncEntity, d: { put: T[]; remove: Id[] }) => ({ put: d.put.filter((row) => differ(entity, row.id, row)), remove: d.remove.filter((id) => gone(entity, id)) });
    const columns = table('column', diff.columns);
    const ranges = table('timeRange', diff.timeRanges);
    const items = table('item', diff.items);
    const assets = table('asset', diff.assets);
    const merged = <T extends { id: Id; order: number }>(list: readonly T[], d: { put: T[]; remove: Id[] }): readonly T[] => {
      if (d.put.length + d.remove.length === 0) return list;
      const drop = new Set([...d.put.map((t) => t.id), ...d.remove]);
      return [...list.filter((t) => !drop.has(t.id)), ...d.put].sort(byOrder);
    };
    const next: Partial<AppState> = {};
    if (columns.put.length + columns.remove.length) next.columns = merged(s.columns, columns) as Column[];
    if (ranges.put.length + ranges.remove.length) next.timeRanges = merged(s.timeRanges, ranges) as TimeRange[];
    if (items.put.length + items.remove.length) {
      const map = { ...s.items };
      for (const it of items.put) map[it.id] = it;
      for (const id of items.remove) delete map[id];
      next.items = map;
      next.itemsVersion = s.itemsVersion + 1;
    }
    if (storedSettings && !skip.has(syncRecordKey('settings', SETTINGS_ID)) && !sameStored(storedSettings, s.settings)) next.settings = storedSettings;
    if (assets.put.length + assets.remove.length) {
      const map = new Map(s.assets);
      for (const a of assets.put) map.set(a.id, a);
      for (const id of assets.remove) map.delete(id);
      next.assets = map;
    }
    if (Object.keys(next).length) set(next);
    const selected = get().selectedItemId;
    if (selected && items.remove.includes(selected)) get().selectSynced(undefined);
    // pinboards, cards, connections, categories, series and day entries: the slices' own memory steps (as a sync's apply)
    const canvases = table('canvas', diff.canvases);
    const cards = table('canvasCard', diff.canvasCards);
    canvas.internals.syncPart({ canvases, canvasCards: cards })?.commit();
    const v6 = dataStageV6ChangeSet({ labels: table('label', diff.labels), recurrences: table('recurrence', diff.recurrences), recurrenceDays: table('recurrenceDay', diff.recurrenceDays), canvasEdges: table('canvasEdge', diff.canvasEdges) });
    recurrence.internals.commitRows(v6);
    labels.internals.commitRows(v6);
    canvas.internals.commitEdgeRows({ ...v6, deleteCanvasIds: canvases.remove });
    // documents (their index and preload; an open editor follows a revision it did not write – a pending draft goes out first and
    // meets the other tab's text as a conflict copy, never lost) and links
    const written = diff.documents.put.filter((d) => !skip.has(syncRecordKey('document', d.id)) && s.docIndex.get(d.id)?.updatedAt !== d.updatedAt);
    docs.internals.documentsWritten(written);
    docs.internals.documentsRemoved(diff.documents.remove.filter((id) => gone('document', id)));
    const linked = diff.itemDocuments.put.filter((l) => differ('itemDocument', linkId(l.itemId, l.documentId), l));
    const unlinked = diff.itemDocuments.remove.flatMap((id) => {
      const pair = splitLinkId(id);
      return pair && gone('itemDocument', id) ? [{ itemId: pair[0], documentId: pair[1] }] : [];
    });
    docs.internals.linksChanged(linked, unlinked);
    if (items.remove.length) docs.internals.itemsRemoved(items.remove);
  };

  tabReceiver = (message) => {
    if (message.all) scheduleReload();
    else if (message.records?.length) scheduleRefresh(message.records);
  };
  refreshOwn = (records) => scheduleRefresh(records);
  tabReloader = () => {
    if (get().ready) scheduleReload();
  };

  /**
   * The memory part of applying a data diff and its write part (applySyncDiff; since r13-s5 also an import and its undo/redo,
   * which run inside the write chain and call this directly). With `guard`: see applySyncDiff. R14-WN1-B1: every row put goes with
   * a base – memory's row before this apply – so only the fields the diff changes are laid on the stored rows (W1-2). R14-WN1-B3
   * (`undo`, an import's undo or redo; WN1 RV-W1-2): guarded in every list – a row, a document, a link or a setting changes or goes
   * only while it is stored as the entry left it (`undo`: those rows), else it stays (`skipped`, the toast says so); memory takes
   * only what the guarded write keeps (guardedDiffOnMemory, the slices' guarded parts).
   */
  const stageDataDiff = (given: SyncDataDiff, guard?: SyncApplyGuard, undo?: DatasetBases): Staged<SyncApplyReport> => {
    // Neuaufbau seit dem Lesen: der Diff rechnet mit einem Bestand, den es nicht mehr gibt
    if (guard && guard.mark.epoch !== datasetEpoch) return { done: { skipped: [], discarded: true } };
    const input = given;
    const undoRows = <T,>(list: SyncListKey): readonly T[] => (undo ? basesIn<T>(undo, list) : []);
    const removeGuard = { columns: byId(undoRows<Column>('columns')), timeRanges: byId(undoRows<TimeRange>('timeRanges')) };
    // r14-sp (R14-SP-B2): a record a held write names keeps memory's version – this device's change waits for „Erneut versuchen“
    // (the database still holds the version the run read); out of the diff, and the base keeps the read version (`held`)
    const held: HeldRecord[] = guard ? heldInDiff(unsavedWrites, input, heldMemory()) : [];
    const heldKeys = new Set(held.map((h) => syncRecordKey(h.entity, h.id)));
    // Seit dem Lesen lokal Geändertes bleibt (vor dem Abbruch eines Tastatur-Hebens erhoben: der stellt Elemente her)
    const deferred = guard ? changedSinceMark(guard.mark, get(), input).filter((d) => !heldKeys.has(syncRecordKey(d.entity, d.id))) : [];
    if (guard && settingsChangedSinceMark(guard.mark, get().settings, input)) deferred.push({ entity: 'settings', id: SETTINGS_ID });
    // WN1 (RV-W1-1): what another tab wrote and this tab has not read yet (its message waits behind a drag or a keyboard lift,
    // pendingRefresh) waits like a change of this tab since the read – memory is not the stored state there, so neither the base
    // nor a whole row may come from it; a waiting setting holds back every setting of the diff (memory's settings are one record)
    if (guard && pendingRefresh.size) {
      const known = new Set([...heldKeys, ...deferred.map((d) => syncRecordKey(d.entity, d.id))]);
      for (const d of diffRecordsIn(input, new Set(pendingRefresh.keys()))) if (!known.has(syncRecordKey(d.entity, d.id))) deferred.push(d);
    }
    const without = () => omitFromDiff(input, new Set([...heldKeys, ...deferred.map((d) => syncRecordKey(d.entity, d.id))]));
    let diff = deferred.length || held.length ? without() : input;
    // Eine Spalte bzw. ein Zeitbereich, auf die nach dem Anwenden noch ein Element zeigt (seit dem Lesen lokal dorthin gelegt
    // oder behalten), bleibt ebenfalls – kein verwaistes Element; der nächste Abgleich entscheidet neu
    if (guard && diff.columns.remove.length + diff.timeRanges.remove.length > 0) {
      const after = { ...get().items };
      for (const it of diff.items.put) after[it.id] = it;
      for (const id of diff.items.remove) delete after[id];
      const live = Object.values(after);
      const before = deferred.length;
      for (const id of diff.columns.remove) if (live.some((i) => i.columnId === id)) deferred.push({ entity: 'column', id });
      for (const id of diff.timeRanges.remove) if (live.some((i) => i.timeRangeId === id)) deferred.push({ entity: 'timeRange', id });
      if (deferred.length > before) diff = without();
    }
    const lift = get().keyboardLift;
    if (lift && (diff.items.put.length || diff.items.remove.length || diff.columns.remove.length)) get().cancelKeyboardLift();
    const s = get();
    // R14-WN1-B3 (RV-W1-6): an import's undo or redo – memory takes only what the guarded write keeps (a row or a setting memory
    // shows changed since stays, no flash); the toast says so
    const shown = undo ? guardedDiffOnMemory(s, diff, undo) : undefined;
    let mem = shown?.diff ?? diff;
    // R14-WN1-B2: an item memory shows with a link neither the import nor this tab wrote stays (as in the database, ownLinksOf; one
    // whose message is still on the way the database keeps and this tab reads anew); read anew after the write (linkHeld)
    let linkHeld: Id[] = [];
    if (undo && undoGuarded() && mem.items.remove.length) {
      const known = new Set(undoRows<ItemDocument>('itemDocuments').map((l) => linkId(l.itemId, l.documentId)));
      const foreign = (id: Id) =>
        (s.docLinks.get(id) ?? []).some((l) => {
          const key = linkId(l.itemId, l.documentId);
          return !known.has(key) && !ownTabLinks.has(key);
        });
      linkHeld = mem.items.remove.filter(foreign);
      if (linkHeld.length) {
        mem = { ...mem, items: { ...mem.items, remove: mem.items.remove.filter((id) => !linkHeld.includes(id)) } };
        guardSkipCount += 1;
      }
    }
    if (shown?.skipped) guardSkipCount += 1;
    // 1) Speicher: ein Zustand, ein Render
    const columnsChanged = mem.columns.put.length + mem.columns.remove.length > 0;
    const rangesChanged = mem.timeRanges.put.length + mem.timeRanges.remove.length > 0;
    const itemsChanged = mem.items.put.length + mem.items.remove.length > 0;
    const merged = <T extends { id: Id; order: number }>(list: readonly T[], put: readonly T[], remove: readonly Id[]): T[] => {
      const drop = new Set([...put.map((t) => t.id), ...remove]);
      return [...list.filter((t) => !drop.has(t.id)), ...put].sort(byOrder);
    };
    const columns = columnsChanged ? merged(s.columns, mem.columns.put, mem.columns.remove) : s.columns;
    const timeRanges = rangesChanged ? merged(s.timeRanges, mem.timeRanges.put, mem.timeRanges.remove) : s.timeRanges;
    let items = s.items;
    if (itemsChanged) {
      items = { ...s.items };
      for (const it of mem.items.put) items[it.id] = it;
      for (const id of mem.items.remove) delete items[id];
    }
    let settings = Object.keys(mem.settings).length ? { ...s.settings, ...mem.settings } : s.settings;
    // gerätelokale Listen ohne Leichen entfernter Spalten (wie beim Löschen im Store)
    if (columnsChanged) settings = pruneColumnSettings(settings, columns) ?? settings;
    // media records (r13-s6): memory now, the rows in the write below
    let assets = s.assets;
    if (mem.assets.put.length || mem.assets.remove.length) {
      const next = new Map(s.assets);
      for (const a of mem.assets.put) next.set(a.id, a);
      for (const id of mem.assets.remove) next.delete(id);
      assets = next;
    }
    set({ columns, timeRanges, items, settings, assets, itemsVersion: itemsChanged ? s.itemsVersion + 1 : s.itemsVersion });
    const selected = get().selectedItemId;
    if (selected && s.items[selected] && !items[selected]) get().selectSynced(undefined);
    // pinboards and cards (r12c/p17a): memory now, the rows in one transaction in the write below; R14-WN1-B1: with memory's rows
    // as bases (B3: an undo with the rows as the import left them, guarded)
    const canvasPart = canvas.internals.syncPart(diff, undo ? { canvases: undoRows<Canvas>('canvases'), canvasCards: undoRows<CanvasCard>('canvasCards') } : undefined);
    canvasPart?.commit();
    // r13-w2: series and day entries (memory now, the rows in the transaction of data stage v6 below); R14-WN1-B1: the bases from
    // memory before it takes them, B3: an undo guarded with the rows as the import left them
    const v6Rows = dataStageV6ChangeSet(diff);
    const v6Bases: RowBases = undo
      ? { labels: undoRows<Label>('labels'), recurrences: undoRows<Recurrence>('recurrences'), recurrenceDays: undoRows<RecurrenceDay>('recurrenceDays'), canvasEdges: undoRows<CanvasEdge>('canvasEdges') }
      : memoryBases(v6Rows, s);
    const v6: ChangeSet = changeSetIsEmpty(v6Rows) ? v6Rows : { ...v6Rows, before: v6Bases, ...(undo ? { guarded: true } : {}) };
    const v6Memory = undo ? guardedPlainMemory(v6) : v6;
    recurrence.internals.commitRows(v6Memory);
    labels.internals.commitRows(v6Memory);
    // a pinboard an undo left (R14-WN1-B2) keeps its connections in memory
    const goneCanvases = diff.canvases.remove.filter((id) => !get().canvases.some((c) => c.id === id));
    canvas.internals.commitEdgeRows({ ...v6Memory, deleteCanvasIds: goneCanvases });
    // R14-WN1-B3: an undo removes the connections of the import in the pinboards' step – a pinboard it removes counts them as its
    // own (the guard leaves a pinboard with a connection that is not)
    let canvasSet = canvasPart?.changeSet;
    let v6Set = v6;
    if (undo && canvasSet?.deleteCanvasIds?.length && v6.deleteCanvasEdgeIds?.length) {
      canvasSet = { ...canvasSet, deleteCanvasEdgeIds: v6.deleteCanvasEdgeIds, before: { ...canvasSet.before, canvasEdges: v6Bases.canvasEdges } };
      const { deleteCanvasEdgeIds: _moved, ...rest } = v6;
      v6Set = rest;
    }
    const undoDocs = byId(undoRows<Document>('documents'));
    const undoLinks = new Map(undoRows<ItemDocument>('itemDocuments').map((l) => [linkId(l.itemId, l.documentId), l] as const));
    return {
      write: async () => {
        // 2) Repository: Anlegen/Ändern in Verweis-Reihenfolge (Spalten → Zeitbereiche → Elemente → Dokumente →
        //    Verknüpfungen), Entfernen umgekehrt – ein Verweis zeigt nie ins Leere
        const r = getRepository();
        const skipped: SyncApplyReport['skipped'] = [];
        // r14-sp (Paket SP requirement 3): every step with the net – refused, once more; refused twice, this step and every one
        // after it wait: their records stay as memory shows them (held for „Erneut versuchen“, the hint stands) and the base
        // keeps the version this run read (`held`, R14-SP-B1: also in a read-only run – the database still holds it): the next
        // sync applies them again. Rather apply again than drop anything.
        let refused = false;
        const waiting: HeldRecord[] = [];
        const step = async (records: readonly HeldRecord[], write: () => Promise<unknown>): Promise<boolean> => {
          if (!refused && (await writeWithRetry(write))) return true;
          refused = true;
          waiting.push(...records);
          return false;
        };
        const idsOf = (rows: readonly { id: Id }[]) => rows.map((row) => row.id);
        // WN1 (RV-W1-1, W1-2): with a base – memory's rows and settings before this apply – so only what the diff changes is laid
        // on the stored rows: a field or a setting another tab wrote since, whose message has not arrived yet, stays (a row
        // memory does not hold is new: whole, as a creation). What differs from the written row, this tab reads (`differs`).
        // R14-WN1-B3: an import's undo or redo – the rows and settings as the import left them, guarded (a field another tab
        // changed since stays, `skipped`)
        const guarded = !!undo;
        const before = undo
          ? { items: undoRows<Item>('items'), columns: undoRows<Column>('columns'), timeRanges: undoRows<TimeRange>('timeRanges') }
          : { items: diff.items.put.flatMap((it) => (s.items[it.id] ? [s.items[it.id]] : [])), columns: s.columns, timeRanges: s.timeRanges };
        /** R14-WN1-B3: something of an undo stayed as another tab left it (documents and links: their check is here). */
        let undoKept = false;
        if (settings !== s.settings || (undo && Object.keys(diff.settings).length > 0)) {
          const target = undo ? { ...settings, ...diff.settings } : settings;
          await step(SETTINGS_RECORDS, () => r.putSettings(target, { before: undo ? { ...s.settings, ...undo.settings } : s.settings, guarded }));
        }
        if (diff.columns.put.length) await step(recordsOf('column', idsOf(diff.columns.put)), () => r.putColumns(diff.columns.put, { before: before.columns, guarded }));
        if (diff.timeRanges.put.length) await step(recordsOf('timeRange', idsOf(diff.timeRanges.put)), () => r.putTimeRanges(diff.timeRanges.put, { before: before.timeRanges, guarded }));
        if (diff.items.put.length) await step(recordsOf('item', idsOf(diff.items.put)), () => r.putItems(diff.items.put, { before: before.items, guarded }));
        // R14-WN1-B3: an undo writes or removes a document only while it is stored with the revision the import left (none: only while
        // none is stored) – a text another tab saved since stays
        const undoFree = async (id: Id): Promise<boolean> => {
          const stored = await r.documents.meta(id);
          const base = undoDocs.get(id);
          return base ? stored?.updatedAt === base.updatedAt : !stored;
        };
        /** R14-WN1-B3: an undo's links as they are stored now, by linkId (the guard of each link it puts or removes). */
        const storedLinks = async (links: readonly { itemId: Id }[]) =>
          new Map((await r.documents.linksFor([...new Set(links.map((l) => l.itemId))])).map((l) => [linkId(l.itemId, l.documentId), l] as const));
        // Dokumente liegen nur im Repository: seit dem Lesen lokal gespeichert (Inspector) → nicht überschreiben. Ändert
        // der Abgleich denselben Text, kommt die fremde Fassung mit der lokalen als Konfliktkopie darunter.
        // the stored revision from the index row (r12c/p15b); the text is read only for a conflict copy
        const localSince = async (id: Id) => {
          const stored = await r.documents.meta(id);
          return guard && stored?.updatedAt !== guard.documents.get(id) ? { stored } : undefined;
        };
        // what this apply wrote, for the document index in memory (documentSlice.ts) – in the same order as the repository
        const written: Document[] = [];
        const removedDocs: Id[] = [];
        for (const doc of diff.documents.put) {
          // one step per document: what it found is taken only once its write went through (a second try reads again)
          const found: { local: boolean; wrote?: Document; kept?: boolean } = { local: false };
          const done = await step(recordsOf('document', [doc.id]), async () => {
            if (undo) {
              found.kept = !(await undoFree(doc.id));
              found.wrote = found.kept ? undefined : doc;
              if (found.wrote) await r.documents.put(doc);
              return;
            }
            const local = await localSince(doc.id);
            const full = local?.stored ? await r.documents.get(doc.id) : undefined;
            found.local = !!local;
            found.wrote = undefined;
            if (full && full.markdown !== doc.markdown) {
              const at = Math.max(Date.now(), doc.updatedAt + 1, full.updatedAt + 1);
              const merged: Document = { ...doc, markdown: appendConflictCopy(doc.markdown, full.markdown, conflictLabel(at)), updatedAt: at };
              await r.documents.put(merged);
              found.wrote = merged;
            } else if (!local) {
              await r.documents.put(doc);
              found.wrote = doc;
            }
          });
          if (!done) continue;
          if (found.kept) undoKept = true;
          if (found.local) deferred.push({ entity: 'document', id: doc.id });
          if (found.wrote) written.push(found.wrote);
          if (found.wrote && found.local) get().showToast(`Dokument „${doc.title}“ auf zwei Geräten geändert – Konfliktkopie darunter`);
        }
        // the links memory takes after this apply: all of them, an undo's only those it wrote (R14-WN1-B3)
        let linksPut: readonly ItemDocument[] = diff.itemDocuments.put;
        if (diff.itemDocuments.put.length) {
          const links = diff.itemDocuments.put;
          await step(recordsOf('itemDocument', links.map((l) => linkId(l.itemId, l.documentId))), async () => {
            if (!undo) {
              for (const link of links) await r.documents.link(link);
              // R14-WN1-B2: a sync's or an import's links are another device's (or the file's), not this tab's own
              notOwnLinks(links);
              return;
            }
            // an undo: each link field by field only where it is stored as the import left it (none: only while none is stored)
            const stored = await storedLinks(links);
            const wrote: ItemDocument[] = [];
            for (const link of links) {
              const key = linkId(link.itemId, link.documentId);
              const out = rowToStore(stored.get(key), undoLinks.get(key), link, true);
              if (out.skipped) undoKept = true;
              if (!out.write) continue;
              await r.documents.link(out.write);
              wrote.push(out.write);
            }
            linksPut = wrote;
          });
        }
        // a card may point at a target that is gone (a placeholder, never removed silently): no order to keep
        if (canvasSet) {
          const cs = canvasSet;
          await step(heldOfChangeSet(cs).records, () => r.applyChangeSet(cs));
        }
        const unlinked: { itemId: Id; documentId: Id }[] = [];
        for (const id of diff.itemDocuments.remove) {
          const pair = splitLinkId(id);
          if (pair) unlinked.push({ itemId: pair[0], documentId: pair[1] });
          else skipped.push({ entity: 'itemDocument', id });
        }
        let linksGone: readonly { itemId: Id; documentId: Id }[] = unlinked;
        if (unlinked.length) {
          await step(recordsOf('itemDocument', unlinked.map((l) => linkId(l.itemId, l.documentId))), async () => {
            // an undo removes a link only while it is stored as the import left it (R14-WN1-B3)
            const stored = undo ? await storedLinks(unlinked) : undefined;
            const gone: { itemId: Id; documentId: Id }[] = [];
            for (const l of unlinked) {
              const key = linkId(l.itemId, l.documentId);
              const base = undoLinks.get(key);
              const row = stored?.get(key);
              if (row && base && !sameRow(row, base)) {
                undoKept = true;
                continue;
              }
              await r.documents.unlink(l.itemId, l.documentId);
              gone.push(l);
            }
            linksGone = gone;
          });
        }
        // Dokument samt seinen übrigen Verknüpfungen in EINER Transaktion – keine Verknüpfung zeigt danach ins Leere
        for (const id of diff.documents.remove) {
          const found = { local: false, kept: false };
          const done = await step(recordsOf('document', [id]), async () => {
            if (undo) {
              // an undo removes a document only while it is stored with the revision the import left (gone: nothing to do)
              const stored = await r.documents.meta(id);
              const base = undoDocs.get(id);
              found.kept = !!stored && !!base && stored.updatedAt !== base.updatedAt;
              if (stored && !found.kept) await r.documents.delete(id);
              return;
            }
            found.local = !!(await localSince(id));
            if (!found.local) await r.documents.delete(id);
          });
          if (!done) continue;
          if (found.kept) undoKept = true;
          else if (found.local) deferred.push({ entity: 'document', id });
          else removedDocs.push(id);
        }
        // R14-WN1-B3: an undo removes an item only while it is stored as the import left it and has no link the import does not know
        // (B2: nor this tab wrote itself, ownLinksOf); an item memory kept for such a link is read anew afterwards (linkHeld)
        if (diff.items.remove.length) {
          await step(recordsOf('item', diff.items.remove), async () =>
            r.deleteItems(diff.items.remove, undo ? { guard: before.items, links: (await ownLinksOf(diff.items.remove, undoRows<ItemDocument>('itemDocuments'))).own } : undefined),
          );
          if (linkHeld.length) refreshOwn?.(recordsOf('item', linkHeld));
        }
        // media records (r13-s6): metadata only, no order to keep (a link may point at one that has not arrived yet); R14-WN1-B1:
        // with memory's rows as bases, B3: an undo guarded with the rows as the import left them
        if (diff.assets.put.length || diff.assets.remove.length) {
          const media: ChangeSet = { assets: diff.assets.put, deleteAssetIds: diff.assets.remove, ...(undo ? { guarded: true } : {}) };
          const assetBases = undo ? undoRows<Asset>('assets') : (memoryBases(media, s).assets ?? []);
          if (assetBases.length) media.before = { assets: assetBases };
          await step(heldOfChangeSet(media).records, () => r.applyChangeSet(media));
        }
        // r13-u5w1 (data stage v6): labels, sections of a series, day entries and connections in ONE transaction – in the
        // repository; the packages that show them (U11, W2, Z0) keep them in memory and read them from there
        if (!changeSetIsEmpty(v6Set)) await step(heldOfChangeSet(v6Set).records, () => r.applyChangeSet(v6Set));
        // r13-w2 (W-E9): after every sync the week items follow the rules it brought
        recurrence.internals.scheduleEnsure();
        docs.internals.documentsWritten(written);
        // the links as memory shows them after this apply (a refused step waits as they show, like every other record)
        docs.internals.linksChanged(linksPut, linksGone);
        docs.internals.documentsRemoved(removedDocs);
        docs.internals.itemsRemoved(mem.items.remove);
        if (undoKept) guardSkipCount += 1;
        if (diff.timeRanges.remove.length) {
          await step(recordsOf('timeRange', diff.timeRanges.remove), async () => {
            for (const id of diff.timeRanges.remove) await r.deleteTimeRange(id, removeGuard.timeRanges.get(id));
          });
        }
        if (diff.columns.remove.length) {
          await step(recordsOf('column', diff.columns.remove), async () => {
            for (const id of diff.columns.remove) await r.deleteColumn(id, removeGuard.columns.get(id));
          });
        }
        if (waiting.length) {
          // R14-SP-B4: the sync reads the settings from memory, not from the database (the records it reads from the database) –
          // a held apply's settings left in memory looked like this device's change to the next run, which sent the other
          // device's first value back with a new clock over a later change of it. So memory goes back to what the database
          // holds for the keys this apply brought (only where nothing changed them since, a change of this device stays): read
          // version and base agree, and the next sync applies the other device's version anew, as for the records.
          if (guard && waiting.some((w) => w.entity === 'settings')) {
            const now = get().settings;
            const keys = (Object.keys(diff.settings) as (keyof Settings)[]).filter((k) => now[k] === settings[k]);
            if (keys.length) set({ settings: { ...now, ...Object.fromEntries(keys.map((k) => [k, s.settings[k]])) } });
          }
          // documents come with the next sync alone (their text is in the database only, memory cannot write them again)
          // with a guard a sync's apply: the other device's version, which the next sync applies anew (fromSync, heldInDiff)
          holdUnsaved({ records: waiting.filter((w) => w.entity !== 'document'), ...(guard ? { fromSync: true } : {}) });
          held.push(...waiting);
        } else if (unsavedWrites.length > 0) await takeWaitingAlong(); // the database writes again: what waited goes along
        return { skipped, ...(deferred.length ? { deferred } : {}), ...(held.length ? { held } : {}) };
      },
    };
  };

  /**
   * One user action as ONE undo entry (applyAction, toggleItemDone): `build` gets the items the action will act on – behind a
   * waiting undo, redo or rebuild that is the state after it, not the state at the call – and returns label and patches
   * (`undefined` = nothing to do). r13-u12: optionally the toast's text when it says more than the label, and `own` – the
   * action's own toast even when it changes one routine's week item (no „Nur diese Woche geändert“).
   */
  const stageAction = (build: (items: Record<Id, Item>) => StagedAction | undefined, toast: boolean): Promise<boolean> =>
    runStaged<boolean>(() => {
      settleLift();
      const items = get().items;
      const action = build(items);
      if (!action || action.patches.length === 0) return { done: false };
      const { label, patches } = action;
      // Zellwechsel ohne Zielposition landen am Ende der Zielzelle (I8, Befund 3); every changed card's compartment reference
      // canonical afterwards – one rule for a calendar drop, a date in the details, a move to another column (r12s/p13, req. 7)
      const { columns, today } = get();
      const { patches: effective, next } = normalizePatches(items, withCanonicalSlots(items, ensureSortKeys(items, patches), (cid) => columnSlotSource(columns, cid, today)));
      if (effective.length === 0) return { done: false }; // No-op: kein Schreiben, kein Undo-Eintrag, kein Toast
      // Validierung vor dem Schreiben (Plan §15, R22): ungültig → nichts schreiben, Grund melden, nichts umdeuten
      const ids = [...new Set(effective.map((p) => p.itemId))];
      const bad = newViolations(items, next, ids, get());
      if (bad) {
        get().showToast(`Nicht gespeichert: ${reasonOf(bad.errors)}`);
        return { done: false };
      }
      // r13-w2 (W-E10): a routine's week item with points stays in its week – on every way (drop, menu, keys, details)
      if (movesLockedWeek(get(), items, next, ids)) {
        get().showToast(ROUTINE_WEEK_TOAST);
        return { done: false };
      }
      // r13-u8 (R13-U8-B4): „Erledigt“ of a routine's week item changes by a stage (drop, arrow, W, the chip „Stufe“) only the
      // routine's way – with points never (its done mark is the mirror of its points), with a goal through the goal step („Ziel
      // erreicht“; „danach beenden“ ends the series in this same entry)
      const routineDone = recurrence.internals.doneRows(items, next, ids, effective, label);
      if (routineDone && 'refuse' in routineDone) {
        get().showToast(ROUTINE_DAYS_TOAST);
        return { done: false };
      }
      if (routineDone && 'end' in routineDone) return routineDone.end;
      const goalReached = routineDone !== undefined;
      const at = Date.now();
      // r13-w3 (W3 requirement 5): the title of a week item belongs to its series – every section and week item, the same entry
      const series = recurrence.internals.titleRows(items, effective, at);
      // r13-w3 (W-E6, W3 requirement 6): column, compartment, day or time of ONE week item – this week only, said in a quiet toast
      // r13-u12: an action of the bar on several cards keeps its own toast (the bar never offers a routine's ways, U12 req. 4)
      const cardChange = action.own ? undefined : cardChangeOf(get(), items, next, ids);
      const all = series ? [...effective, ...series.patches] : effective;
      const entry: UndoEntry = { id: newId(), at, label, patches: all, ...actionView() };
      if (series?.sections.length) entry.recurrences = series.sections;
      // r14-kf (E32): a label made at the item – its row in the same entry, in memory before the item that shows it
      const labelRows = (action.labels ?? []).flatMap((e) => (e.after ? [e.after] : []));
      if (action.labels?.length) {
        entry.labels = action.labels;
        labels.internals.commitRows({ labels: labelRows });
      }
      const manager = undoManager;
      // r14-gl9 (GL9 requirement 2, GPV10): the first title of the item just created goes into its creation's entry – no entry and
      // no toast of its own; „… angelegt“ with its „Rückgängig“ stays (undoMerge.ts). Not a change that carries more than the title.
      const creation = lastCreation;
      const merged = creation && !series && !action.labels?.length && !cardChange && !goalReached ? mergeFirstTitle(creation.entry, creation.itemId, all, at) : undefined;
      // R14-W1-B1: what a refused write waits with – the records and their rows before this action (items, series, labels), so
      // „Erneut versuchen“ writes field by field; R14-W1-B2: the series' and labels' bases go into the write's change set as well
      const seriesBases = basesOf(series?.sections);
      const labelBases = basesOf(action.labels);
      const bases = patchBases(all, items, rowBases('label', labelBases, rowBases('recurrence', seriesBases)));
      const heldOf = (records: HeldRecord[]): HeldWrite => ({ records, bases });
      applyToMemory(all, at);
      if (series?.sections.length) recurrence.internals.commitRows({ recurrences: series.sections.flatMap((e) => (e.after ? [e.after] : [])) });
      if (merged) lastCreation = undefined;
      else beginUndo(entry.id);
      return {
        write: async () => {
          // the creation is the top entry still (its write was not held): the title amends it, written without an entry of its own
          if (merged && manager?.peek()?.id === merged.id) {
            await afterSyncRender();
            const t0 = performance.now();
            if (!(await writeWithRetry(() => persistPatches(all, at)))) {
              holdUnsaved(heldOf(recordsOf('item', all.map((p) => p.itemId))));
              return false;
            }
            recordDbWrite(performance.now() - t0);
            const waited = unsavedWrites.length > 0;
            const flushed = !waited || (await flushUnsaved());
            await manager.amendTop(merged);
            if (!flushed) showUnsaved();
            else if (waited && get().toast?.sticky) get().showToast(SAVED_AGAIN_TEXT);
            return true;
          }
          // else it is an action as any other (its entry and toast)
          if (merged) beginUndo(entry.id);
          // Erst rendert React die Änderung (beim Drop das ganze Board), dann wird geschrieben: vorher stand der Render mit
          // im Messfenster unten (Web-Dev-Build: 99 ms „DB-Zeit“), und die Rückmeldungen der Datenbank warteten ohnehin auf ihn.
          await afterSyncRender();
          // DB-Schreibzeit für das Perf-HUD (Plan §10.1 Zeile 6, Ziel < 20 ms): nur das Repository – Patches und Undo-Eintrag
          // in EINER Transaktion (ein gebündeltes Lesen, ein Schreiben); perfProbe ordnet sie dem Drop zu. Die Wartezeit in
          // der Schreib-Kette zählt nicht mit.
          const t0 = performance.now();
          const rows = series?.sections.length ? series.sections.flatMap((e) => (e.after ? [e.after] : [])) : [];
          // r14-kf: series rows and label rows go with the patches in the one change set (one transaction with the entry)
          const persist =
            rows.length || labelRows.length
              ? () =>
                  getRepository().applyChangeSet(
                    {
                      itemPatches: all.map((p) => ({ ...p, after: { ...p.after, updatedAt: at } })),
                      ...(rows.length ? { recurrences: rows } : {}),
                      ...(labelRows.length ? { labels: labelRows } : {}),
                      // R14-W1-B2 (W1-2): the series' rows field by field onto the stored ones (a label made here is new: whole)
                      before: { recurrences: seriesBases, labels: labelBases },
                    },
                    manager ? entry : undefined,
                  )
              : () => persistPatches(all, at, manager ? entry : undefined);
          // r14-gf14 (requirement 4): refused, once more; refused twice, the hint with „Erneut versuchen“ (no undo entry: the
          // retry writes the change as the screen shows it then, which an undo of this entry could no longer take back)
          if (!(await writeWithRetry(persist))) {
            holdUnsaved(heldOf([...recordsOf('item', all.map((p) => p.itemId)), ...recordsOf('recurrence', rows.map((r) => r.id)), ...recordsOf('label', labelRows.map((l) => l.id))]));
            return false;
          }
          recordDbWrite(performance.now() - t0);
          // the database writes again: what waited for „Erneut versuchen“ goes along now; still refused, the hint stays in place
          // of this action's toast (another toast would hide it)
          const hadWaiting = unsavedWrites.length > 0;
          if (hadWaiting && !(await flushUnsaved())) {
            if (manager) await manager.push(entry, { logged: true });
            showUnsaved();
            return true;
          }
          // steht schon im Log (persistPatches): push legt ihn nur noch auf den Stapel
          if (manager) await manager.push(entry, { logged: true });
          // the goal reached by this check: its quiet toast once, as toggleRoutineItemDone (W-E5)
          if (goalReached) get().showToast(GOAL_REACHED_TOAST, true);
          else if (cardChange) {
            const { itemId, before, after, adoptable } = cardChange;
            get().showToast(ONLY_THIS_WEEK_TOAST, true, adoptable ? { label: ADOPT_FROM_HERE, run: () => void get().adoptCardChange(itemId, before, after) } : undefined);
          } else if (toast) get().showToast(action.toast ?? label, true);
          // R14-GF14-B3: the waiting writes went along with this one – a quiet action answers the standing hint („Gespeichert“)
          else if (hadWaiting && get().toast?.sticky) get().showToast(SAVED_AGAIN_TEXT);
          return true;
        },
      };
    });

  return {
    ready: false,
    assets: new Map(),
    columns: [],
    timeRanges: [],
    settings: { ...DEFAULT_SETTINGS },
    items: {},
    itemsVersion: 0,
    ...docs.state,
    ...docs.actions,
    ...canvas.state,
    ...canvas.actions,
    ...recurrence.state,
    ...recurrence.actions,
    ...labels.state,
    ...labels.actions,
    today: localToday(),
    currentWeek: isoWeekOf(localToday()),
    loadedFrom: boardFirstWeek(isoWeekOf(localToday())),
    loadedTo: addWeeks(isoWeekOf(localToday()), 52),
    canUndo: false,
    canRedo: false,

    init() {
      // bewusst nicht `async`: ein laufender Start wird als DIESELBE Promise zurückgegeben
      if (initPromise) return initPromise;
      initPromise = (async () => {
        const r = getRepository();
        let meta = await r.loadMeta();
        markColdStart('dbOpen');
        // r13-ad1 (AD-E7): the demo version (its server set the marker) loads its data set before anything else – also over
        // columns that are there (a new stamp); a failure leaves the standard start with a toast and is tried again next time
        const marker = demoSource.marker();
        if (marker) {
          const plan = demoPlan({ marker, storedKennung: await r.readFlag(DEMO_FLAGS.kennung), storedStamp: await r.readFlag(DEMO_FLAGS.neu) });
          if (plan === 'load') {
            try {
              await get().loadDemo(await fetchDemo(demoSource), marker.neu ?? '');
              return;
            } catch (e) {
              get().showToast(`${DEMO_FAILED_TEXT}: ${errorMessage(e)}`);
              meta = await r.loadMeta(); // a failure inside the rebuild may have emptied the store
            }
          }
        }
        if (meta.columns.length === 0) {
          // Seed nur beim allerersten Start (Marker), nie bei jedem leeren Bestand — „Alles löschen“ bleibt leer.
          const firstStart = (await r.readFlag(SEEDED_FLAG)) === undefined && (await r.countItems()) === 0;
          // never test data in the demo version (a failed first load starts like a production build: standard columns)
          if (firstStart && isDev && !marker) {
            await get().loadSeed();
            return;
          }
          // R14-W1-B7: in the web in one transaction with the check – a second tab starting on the empty database at the same
          // time finds the first one's columns and writes none (natively as before: one window)
          if (r.seedColumns) await r.seedColumns(defaultColumns(Date.now()), meta.timeRanges.length === 0 ? defaultTimeRanges() : []);
          else {
            await r.putColumns(defaultColumns(Date.now()));
            if (meta.timeRanges.length === 0) await r.putTimeRanges(defaultTimeRanges());
          }
        }
        if ((await r.readFlag(SEEDED_FLAG)) === undefined) await markSeeded(r);
        await reload();
      })().finally(() => {
        initPromise = undefined;
      });
      return initPromise;
    },

    async applyAction(label, patches, toast = true) {
      if (patches.length === 0) return false;
      return stageAction(() => ({ label, patches }), toast);
    },

    setItemNote(itemId, text, opts = {}) {
      const note = text.trim() || undefined;
      const s = get();
      const sid = s.items[itemId]?.recurrenceId;
      if (opts.series && sid !== undefined && s.recurrences.get(sid)?.seriesId === sid) return get().setSeriesNote(itemId, note, opts.others ?? 'keep', !!opts.toast);
      // the week's own note (or an ordinary item's), computed on the state it acts on
      return stageAction((items) => {
        const cur = items[itemId];
        return cur && cur.note !== note ? { label: NOTE_CHANGED_LABEL, patches: [{ itemId, before: { note: cur.note }, after: { note } }] } : undefined;
      }, !!opts.toast);
    },

    toggleItemDone(id, toast = true, day) {
      // r13-u6 (U-E10): an appointment is never checked – the D key (and any other way that reaches here) says so quietly
      const now = get().items[id];
      if (now && !canCheck(now)) {
        get().showToast(EVENT_NOT_DONE_TOAST);
        return Promise.resolve(false);
      }
      // r13-w2 (W-E11): a routine card with points switches today when it is due in its week; its done mark is the mirror
      const routine = now ? routineCheckTarget(get(), now, get().today) : undefined;
      if (routine) {
        if (!routine.date) {
          get().showToast(ROUTINE_DAYS_TOAST);
          return Promise.resolve(false);
        }
        return get().toggleRecurringDay(routine.seriesId, routine.date, toast).then((done) => {
          if (!done) get().showToast(ROUTINE_DAYS_TOAST);
          return done;
        });
      }
      // r13-w4 (W-E5, W4 requirement 6): a routine's week item without points whose series has a goal – „Ziel erreicht“ once
      if (now?.recurrenceId && get().seriesSections.get(now.recurrenceId)?.some((r) => r.counts && r.goal)) return get().toggleRoutineItemDone(id, toast, day);
      return stageAction((items) => {
        const item = items[id];
        if (!item || !canCheck(item)) return undefined;
        // r13-u8 (U8 requirement 3, R13-U8-B1/B2): in a project column a check goes to the end of the last stage with its way back,
        // reopening back into the stored stage, else the last but one
        const after = stageDoneToggle(item, columnSlotSource(get().columns, item.columnId), Date.now(), cellItems(items, item.week, item.columnId));
        // R13-W4-B1: the grid's day (or week) of a routine – a past one „Nachgetragen: Fr 2.10.“, like the points
        const label = day !== undefined ? dayToggleLabel(day, get().today, !item.doneAt) : item.doneAt ? 'Wieder offen' : 'Erledigt';
        return { label, patches: [{ itemId: id, before: beforeOf(item, after), after }] };
      }, toast);
    },

    advanceStage(id, toast = true) {
      // R13-U8-B4: into the last stage a routine card with points checks today's point, as D does (never taking one back – the
      // arrow goes one stage on); its done mark is the mirror of its points, so it reaches „Done“ when the week is done. Nothing due
      // today: it stays, with the toast „Tage hakst du über die Punkte ab“. A goal goes through stageAction's goal step (doneRows).
      const now = get().items[id];
      const routine = now && stageControl(now, columnSlotSource(get().columns, now.columnId))?.toDone ? routineCheckTarget(get(), now, get().today) : undefined;
      if (routine) {
        const days = routine.date ? get().toggleRecurringDay(routine.seriesId, routine.date, toast, undefined, { checkOnly: true }) : Promise.resolve(false);
        return days.then((done) => {
          if (!done) get().showToast(ROUTINE_DAYS_TOAST);
          return done;
        });
      }
      // computed on the state the action acts on (behind a waiting undo), like toggleItemDone; the key end of the full cell (hidden
      // done cards included) is the end of the next stage
      return stageAction((items) => {
        const item = items[id];
        if (!item) return undefined;
        const step = stageAdvance(item, columnSlotSource(get().columns, item.columnId), cellItems(items, item.week, item.columnId), Date.now());
        if (!step) return undefined;
        return { label: stageAdvanceToast(step.to), patches: [{ itemId: id, before: beforeOf(item, step.patch), after: step.patch }] };
      }, toast);
    },

    fetchStageCarry(columnId, toast = true) {
      // on the state the action acts on (behind a waiting undo), as toggleItemDone
      return stageAction((items) => {
        const s = get();
        const current = s.currentWeek;
        // the past weeks of the board: its rows from boardFirstWeek – fixed, not the loaded window (R14-GF15-B4: a jump to an old
        // item widens loadedFrom; „holen“ then counted that item's open tasks too, and the current row grew by navigating);
        // r13-g23 (G23-E2): a „Heute“ column fetches its open dated tasks into „Heute“ with today's date (todayCarry), a project
        // into the same stage (stageCarry)
        const source = columnSlotSource(s.columns, columnId, s.today);
        const carry = carryOf(items, columnId, source, current, boardFirstWeek(current));
        if (!carry) return undefined;
        return { label: stageFetchToast(carry), patches: carryPatchesOf(items, carry, source, current, s.today) };
      }, toast);
    },

    setItemKind(id, choice, toast = true, opts) {
      // r13-w3 (W-E6, W3 requirement 4): on a week item the kind asks „Nur <Tag> · Ab hier · Ganze Routine“ – the key K, the menus'
      // „Als Termin“, the detail card and the details' switch alike (the question's „Nur <Tag>“ comes back with `thisItemOnly`)
      const now = get().items[id];
      const ask = recurringKindHandler();
      if (ask && !opts?.thisItemOnly && now?.recurrenceId && get().seriesSections.has(now.recurrenceId)) {
        ask(id, choice ?? otherKind(now));
        return Promise.resolve(false);
      }
      // computed on the state the action acts on (behind a waiting undo), like toggleItemDone
      return stageAction((items) => {
        const item = items[id];
        if (!item) return undefined;
        const to = choice ?? otherKind(item);
        const after = kindPatch(item, to);
        if (Object.keys(after).length === 0) return undefined;
        return { label: kindChangeLabel(item, to), patches: [{ itemId: id, before: beforeOf(item, after), after }] };
      }, toast);
    },

    setItemLabel(id, labelId, toast = true) {
      // computed on the state the action acts on (behind a waiting undo); a label of another column is never written (U11 req. 4)
      return stageAction((items) => {
        const item = items[id];
        if (!item) return undefined;
        const label = labelId === null ? undefined : get().labels.get(labelId);
        if (labelId !== null && (!label || !labelAppliesIn(label, item.columnId))) return undefined;
        const patch = labelChoicePatch(item, labelId);
        return patch ? { label: labelChoiceToast(label), patches: [patch] } : undefined;
      }, toast);
    },

    createItemLabel(id, name) {
      // r14-kf (E32): computed on the state the action acts on (behind a waiting undo, the labels as they are then) – the label row
      // through stageAction, which writes the item's patch and its series (titleRows) the ways setItemLabel does, in one entry
      return stageAction((items) => {
        const item = items[id];
        if (!item) return undefined;
        const found = labelForName(get().labels.values(), item.columnId, name, newId(), Date.now());
        if (found === undefined) return undefined;
        if (found === 'full') {
          get().showToast(labelsFullText());
          return undefined;
        }
        const patch = labelChoicePatch(item, found.label.id);
        if (!found.made) return patch ? { label: labelChoiceToast(found.label), patches: [patch] } : undefined;
        if (!patch || validateLabel(found.label).length) return undefined;
        return { label: labelMadeToast(found.label.name), patches: [patch], labels: [{ id: found.label.id, before: null, after: found.label }] };
      }, true);
    },

    undo() {
      // r14-gl9: a title after an undo is an action of its own (the creation may be undone)
      lastCreation = undefined;
      // in der Kette: der oberste Eintrag steht erst fest, wenn eine gerade ausgelöste Aktion ihn geschrieben hat
      return enqueueOperation(async () => {
        settleLift();
        const manager = undoManager;
        await manager?.whenLoaded(); // a key right after the start: the log read after the first frame first
        const entry = manager?.peek();
        if (!manager || !entry) return;
        // Ziel nicht mehr gültig (Abgleich hat Spalte/Zeitbereich entfernt): nichts schreiben, Grund melden, Eintrag verwerfen
        const bad = undoViolations(entry, 'undo');
        if (bad.length) {
          await manager.discardUndo();
          get().showToast(`Rückgängig nicht möglich: ${reasonOf(bad)} – Schritt verworfen`);
          return;
        }
        // an entry of another view is undone there (C-E2): switch first, then undo in front of the user, the toast there. The
        // switch takes a few frames; actions and sync applies wait behind this operation (runStaged), so entry and check hold.
        const switched = await showView(entry.view ?? 'board');
        // Einträge zu inzwischen verschwundenen Elementen laufen ohne Erfolgsmeldung durch
        const visible =
          entry.kind === 'delete' ||
          !!entry.dataset ||
          !!entry.meta ||
          !!entry.rangeEdits?.length ||
          !!entry.settings ||
          !!entry.columnEdits?.some((e) => get().columns.some((c) => c.id === e.id)) ||
          hasUndoSections(entry) ||
          // r13-u12: an entry that removed items through existence patches (the bar's deletion) brings them back – visible
          entry.patches.some((p) => !!get().items[p.itemId] || ('id' in p.after && p.after.id === undefined));
        const holds = heldCount;
        const skips = guardSkipCount;
        try {
          await manager.undo();
        } catch (e) {
          console.warn('Undo fehlgeschlagen', e);
          get().showToast('Rückgängig fehlgeschlagen');
          return;
        }
        // r14-sp: a write of the undo waits for „Erneut versuchen“ – the hint stands in place of the toast
        if (heldCount !== holds) return;
        if (!visible) return;
        // r14-ko (KE3): the toast offers the way back where there is one – it does what ↷ does (the iPad upright and the phone have
        // no ↷ in their bar); „Wiederholt: …“ stays without a button
        const back = manager.peekRedo();
        const text = withSkipNote(withConflictNote(historyToast('Rückgängig', entry, switched), docs.internals.takeConflictNote()), skips);
        get().showToast(text, false, back ? { label: REDO_LABEL, run: () => void get().redo() } : undefined, { redoEntryId: back?.id });
      });
    },

    redo() {
      lastCreation = undefined;
      return enqueueOperation(async () => {
        settleLift();
        const manager = undoManager;
        await manager?.whenLoaded();
        if (!manager?.canRedo) return;
        const top = manager.peekRedo();
        const bad = top ? undoViolations(top, 'redo') : [];
        if (bad.length) {
          manager.discardRedo();
          get().showToast(`Wiederholen nicht möglich: ${reasonOf(bad)} – Schritt verworfen`);
          return;
        }
        // like undo: an entry of another view is redone there (C-E2)
        const switched = top ? await showView(top.view ?? 'board') : false;
        let entry: UndoEntry | undefined;
        const holds = heldCount;
        const skips = guardSkipCount;
        try {
          entry = await manager.redo();
        } catch (e) {
          console.warn('Redo fehlgeschlagen', e);
          get().showToast('Wiederholen fehlgeschlagen');
          return;
        }
        // r14-sp: as undo – the hint stands in place of the toast
        if (heldCount !== holds) return;
        if (entry) get().showToast(withSkipNote(withConflictNote(historyToast('Wiederholt', entry, switched), docs.internals.takeConflictNote()), skips));
      });
    },

    createItem(partial) {
      return runStaged<Item>(() => {
        settleLift();
        const now = Date.now();
        const item: Item = {
          id: partial.id ?? newId(),
          title: partial.title,
          columnId: partial.columnId,
          week: partial.week,
          sortKey: partial.sortKey ?? appendKey(cellItems(get().items, partial.week, partial.columnId)),
          createdAt: now,
          updatedAt: now,
        };
        if (partial.date) item.date = partial.date;
        if (partial.timeRangeId) item.timeRangeId = partial.timeRangeId;
        if (partial.start) item.start = partial.start;
        if (partial.end) item.end = partial.end;
        if (partial.note) item.note = partial.note;
        if (partial.slotId) item.slotId = partial.slotId;
        if (partial.kind) item.kind = partial.kind;
        const { columns, timeRanges, items } = get();
        const errors = validateItem(item, { columns, timeRanges, cellItems: cellItems(items, item.week, item.columnId) });
        if (errors.length) {
          get().showToast(`Nicht angelegt: ${reasonOf(errors)}`);
          throw new InvalidItemError(errors);
        }
        // Anlegen ist rückgängig zu machen wie Löschen (Plan §3.1): ein versehentlicher Doppelklick kostet einen Tipp
        // r14-gf17 (GF17 requirement 5): the toast names the kind – „Aufgabe angelegt“, „Termin angelegt“
        const created = createdLabel(item);
        const entry: UndoEntry = { id: newId(), at: now, label: created, patches: [creationPatch(item)], ...actionView() };
        const manager = undoManager;
        putItemsToMemory([item]);
        beginUndo(entry.id);
        // r14-gl9 (GL9 requirement 2): its first title goes into this entry
        lastCreation = { entry, itemId: item.id };
        return {
          write: async () => {
            // r14-sp: with the net – refused twice, the item stays on screen without an undo entry, the hint in place of the toast
            if (!(await saveOrHold(() => getRepository().putItems([item]), itemRecords([item.id])))) return item;
            await manager?.push(entry);
            get().showToast(created, true);
            return item;
          },
        };
      });
    },

    deleteItem(id, label = 'Element gelöscht') {
      // r13-w4 (W-E7, N038): a week item with its rule – the drop on „Löschen“ and every way without a question – deletes this
      // week only („Nur diese Woche“, the week skipped as a whole, so weekPlan never brings it back); one undo entry
      const it = get().items[id];
      if (it?.recurrenceId && get().seriesSections.has(it.recurrenceId)) return get().deleteRecurring(id, 'only').then(() => undefined);
      // ganz in der Kette: der Lösch-Schnappschuss liest die Verknüpfungen, bevor das Element aus dem Speicher geht
      return enqueueOperation(async () => {
        settleLift();
        const item = get().items[id];
        if (!item) return;
        const r = getRepository();
        const links = await r.documents.linksFor([id]);
        // its pinboard cards go with it in the same entry, in one transaction (r12c/p17a); undo brings the item, then its cards
        const cards = canvas.internals.removalFor('item', [id]);
        const entry: UndoEntry = { id: newId(), at: Date.now(), label, kind: 'delete', patches: [], items: [item], itemDocuments: links, ...removalSections(cards), ...actionView() };
        removeItemsFromMemory([id]);
        if (get().selectedItemId === id) get().selectSynced(undefined);
        // r14-sp: with the net – refused twice, the item stays gone from the screen and its removal waits for „Erneut versuchen“
        // (no undo entry, the hint in place of the toast, as stageAction)
        if (cards) {
          cards.commit();
          beginUndo(entry.id);
          docs.internals.itemsRemoved([id]);
          if (!(await persistChangeSet({ deleteItemIds: [id], ...removalChangeSet(cards) }, undoManager ? entry : undefined))) return;
          await undoManager?.push(entry, { logged: true });
        } else {
          docs.internals.itemsRemoved([id]);
          beginUndo(entry.id);
          if (!(await saveOrHold(() => r.deleteItems([id]), itemRecords([id])))) return;
          await pushUndo(entry);
        }
        // Konzept §15: the documents stay in the library – the toast says so (undo hangs them on again)
        get().showToast(deletedItemToast(label, links.length), true);
      });
    },

    async addFreshItem(week, columnId, where, slotId, kind = 'task') {
      // Id vorab: die Bearbeitung ist sofort offen (das Kasterl montiert mit offenem Titel), nicht erst nach dem Schreiben
      const id = newId();
      const edit = useTitleEdit.getState();
      if (where === 'inline') edit.start(id, true);
      else edit.markFresh(id);
      try {
        // in a compartment (r12s/p13: „+“ in an empty frame): with the day of a weekday compartment
        // r13-g21 (G21-E3): in „Heute“ with today's date (the source carries today)
        const inSlot = slotId === undefined ? {} : slotCreateFields(columnSlotSource(get().columns, columnId, get().today), week, slotId);
        // r13-g11 (G11-E5): an appointment the same way, its kind in the same record and undo entry; in a project it stands in the
        // first stage like any new card (slotCreateFields stores none there, the derivation never puts an appointment in the last)
        const asKind = storedKind(kind);
        // r14-al1 (E50, SA-K3): an appointment gets a day and a clock time as in the calendar – today in the current week, else the
        // week's Monday, a weekday compartment's day; from the next full hour, else 09:00; the default duration (core boardCreate)
        const when = kind === 'event' ? boardEventPlace(week, get().today, nowMinutesLocal(new Date()), get().settings.defaultDurationMin, inSlot.date) : {};
        return await get().createItem({ id, title: freshTitle(kind), columnId, week, ...inSlot, ...when, ...(asKind ? { kind: asKind } : {}) });
      } catch (e) {
        const t = useTitleEdit.getState();
        if (t.editingId === id) t.stop();
        else t.endPanelEdit(id);
        if (e instanceof InvalidItemError) return undefined; // der Store hat den Grund schon als Toast gezeigt
        throw e;
      }
    },

    select(id) {
      // ein anderes Element wählen beendet den Tastatur-Drag (Ursprung zurück)
      const lift = get().keyboardLift;
      if (lift && lift.itemId !== id) get().cancelKeyboardLift();
      // r14-gl5 (requirement 5, KP-5 a): a selection from none opens the panel – its flow starts at this tap (nothing while the log is off)
      if (id && !get().selectedItemId) startFlow('leiste', '-');
      set({ selectedItemId: id });
      // the details mount their document after the opening glide: read it now (r12c/p15b requirement 4 (e))
      if (id) get().preloadItemDocument(id);
    },

    selectSynced(id) {
      const lift = get().keyboardLift;
      if (lift && lift.itemId !== id) get().cancelKeyboardLift();
      set({ selectedItemId: id });
      if (id) get().preloadItemDocument(id);
      selectionSync?.(id);
    },

    setSelectionSync(fn) {
      selectionSync = fn;
    },

    showToast(text, canUndo = false, action, opts) {
      toastSeq += 1;
      const undoEntryId = canUndo ? undoManager?.peek()?.id : undefined;
      const clearOf = takeNextToastClear();
      set({ toast: { seq: toastSeq, text, canUndo: !!undoEntryId, undoEntryId, ...(action ? { action } : {}), ...(opts?.sticky ? { sticky: true } : {}), ...(action && opts?.redoEntryId ? { redoEntryId: opts.redoEntryId } : {}), ...(clearOf ? { clearOf } : {}) } });
    },

    dismissToast() {
      // R14-GF14-B3: while writes wait for „Erneut versuchen“, another toast (a renamed column, a sync message) only stands for its
      // time – when it goes, the hint comes back; the hint itself goes only by its action (the retry answers anew)
      const cur = get().toast;
      if (unsavedWrites.length > 0 && cur && !cur.sticky) showUnsaved();
      else set({ toast: undefined });
    },

    showStandingHint({ id, text, action }) {
      if (closedStandingHints.has(id)) return;
      const cur = get().standingHint;
      if (cur?.id === id && cur.text === text) return;
      toastSeq += 1;
      set({ standingHint: { id, seq: toastSeq, text, action } });
    },

    endStandingHint(closed) {
      const cur = get().standingHint;
      if (!cur) return;
      if (closed) closedStandingHints.add(cur.id);
      set({ standingHint: undefined });
    },

    refreshToday(now) {
      const today = todayLocal(now);
      if (today === get().today) return false;
      const currentWeek = isoWeekOf(today);
      // Das Fenster wächst nur nach unten (+52 ab der neuen Woche): oben verschwindet keine Zeile unter dem Nutzer.
      const horizon = addWeeks(currentWeek, 52);
      set({ today, currentWeek, loadedTo: compareWeeks(horizon, get().loadedTo) > 0 ? horizon : get().loadedTo });
      // r13-w2 (W-E9): a new week brings its week items (and the window moves on)
      recurrence.internals.scheduleEnsure();
      return true;
    },

    reachBoardWeek(week, topOf) {
      const s = get();
      const win = { from: s.loadedFrom, to: s.loadedTo };
      const next = topOf === undefined ? windowWith(win, week) : windowForTop(win, week, topOf);
      if (next !== win) set({ loadedFrom: next.from, loadedTo: next.to });
    },

    reachBoardEdge(first, last) {
      const s = get();
      const win = { from: s.loadedFrom, to: s.loadedTo };
      const next = windowAtEdge(win, first, last);
      if (next !== win) set({ loadedFrom: next.from, loadedTo: next.to });
    },

    async updateSettings(patch) {
      await saveSettings(patch);
    },

    async putColumn(column) {
      await get().putColumns([column]);
    },

    async putColumns(cols) {
      if (cols.length === 0) return;
      settleLift();
      const ids = new Set(cols.map((c) => c.id));
      const before = get().columns.filter((c) => ids.has(c.id));
      set({ columns: [...get().columns.filter((c) => !ids.has(c.id)), ...cols].sort(byOrder) });
      // r14-sp: with the net – a new or renamed column stays on screen when the database refuses twice, the hint stands
      // r14-w1 (W1-2): a column that was there goes field by field onto the stored row
      await saveOrHold(() => getRepository().putColumns(cols, { before }), heldRows('column', ids, before));
    },

    deleteColumn(id, moveItemsTo) {
      // ganz in der Kette (Elemente, Spalte und Undo-Eintrag in mehreren Schritten; ohne Ziel liest sie vorher Verknüpfungen)
      return enqueueOperation(async () => {
        settleLift();
        const column = get().columns.find((c) => c.id === id);
        if (!column) return;
        // the one rule of the board and the manager (P12-B5): the last visible column stays – the store holds it too
        const hiddenIds = get().settings.hiddenColumnIds;
        const visibleCount = get().columns.filter((c) => !hiddenIds.includes(c.id)).length;
        if (!canRemoveColumn(hiddenIds.includes(id), visibleCount, get().columns.length)) {
          get().showToast(LAST_COLUMN_REMOVE_HINT);
          return;
        }
        if (moveItemsTo !== undefined && (moveItemsTo === id || !get().columns.some((c) => c.id === moveItemsTo))) {
          get().showToast('Zielspalte nicht gefunden — nichts gelöscht');
          return;
        }
        const r = getRepository();
        const affected = Object.values(get().items).filter((i) => i.columnId === id);
        const at = Date.now();
        if (moveItemsTo) {
          // Elemente wochenweise ans Ende der Zielzelle (I8), alles in EINEM Undo-Eintrag mit der Spalte
          const byWeek = new Map<IsoWeek, Item[]>();
          for (const i of affected) byWeek.set(i.week, [...(byWeek.get(i.week) ?? []), i]);
          const patches: Patch[] = [];
          for (const [week, list] of byWeek) {
            const keys = appendKeys(cellItems(get().items, week, moveItemsTo), list.length);
            list.sort(compareBySortKey).forEach((i, k) => {
              const after: Partial<Item> = { columnId: moveItemsTo, sortKey: keys[k] };
              patches.push({ itemId: i.id, before: beforeOf(i, after), after });
            });
          }
          applyToMemory(patches, at);
          // r14-sp: every write with the net; one refused twice – no undo entry, the hint in place of the toast (as stageAction)
          let saved = await saveOrHold(() => persistPatches(patches, at), heldPatches(patches, get().items));
          saved = (await removeColumns([id], at)) && saved;
          if (!saved) return;
          await pushUndo({ id: newId(), at, label: 'Spalte gelöscht, Elemente verschoben', patches, meta: { columns: [column] }, ...actionView('time') });
        } else {
          const ids = affected.map((i) => i.id);
          const links = await r.documents.linksFor(ids);
          // the items' pinboard cards go with them in the same entry (r12c/p17a)
          const cards = canvas.internals.removalFor('item', ids);
          removeItemsFromMemory(ids);
          const selected = get().selectedItemId;
          if (selected && ids.includes(selected)) get().selectSynced(undefined);
          cards?.commit();
          docs.internals.itemsRemoved(ids);
          let saved = cards ? await persistChangeSet({ deleteItemIds: ids, ...removalChangeSet(cards) }) : await saveOrHold(() => r.deleteItems(ids), itemRecords(ids));
          saved = (await removeColumns([id], at)) && saved;
          if (!saved) return;
          await pushUndo({
            id: newId(),
            at,
            label: 'Spalte gelöscht',
            kind: 'delete',
            patches: [],
            items: affected,
            itemDocuments: links,
            ...removalSections(cards),
            meta: { columns: [column] },
            ...actionView('time'),
          });
        }
        get().showToast('Spalte gelöscht', true);
      });
    },

    async toggleHiddenColumn(id) {
      settleLift();
      const hidden = get().settings.hiddenColumnIds;
      if (hidden.includes(id)) {
        await get().updateSettings({ hiddenColumnIds: hidden.filter((h) => h !== id) });
        return;
      }
      await get().hideColumnUndoable(id);
    },

    hideColumnUndoable(id) {
      // in der Kette: der Undo-Eintrag steht in Aufrufreihenfolge hinter einer gerade laufenden Aktion (Strg+Z trifft dann ihn)
      return enqueueOperation(async () => {
        settleLift();
        const { columns, settings } = get();
        const hidden = settings.hiddenColumnIds;
        if (hidden.includes(id) || !columns.some((c) => c.id === id)) return;
        // zentral für alle Wege (Kopfzeile, Spaltenkopf, Spaltenverwaltung, Taste H, Handy): die letzte sichtbare Spalte bleibt
        const visible = columns.filter((c) => !hidden.includes(c.id));
        if (visible.length <= 1 && visible.some((c) => c.id === id)) {
          get().showToast(LAST_COLUMN_HINT);
          return;
        }
        const before = { hiddenColumnIds: hidden };
        const after = { hiddenColumnIds: [...hidden, id] };
        await get().updateSettings(after);
        await pushUndo({ id: newId(), at: Date.now(), label: 'Spalte ausgeblendet', kind: 'settings', patches: [], settings: { before, after }, ...actionView('time') });
        get().showToast('Spalte ausgeblendet', true);
      });
    },

    addColumn(at) {
      const s = get();
      if (!canAddColumn(s.columns.length)) {
        s.showToast(`Höchstens ${MAX_COLUMNS} Spalten`);
        return undefined;
      }
      const now = Date.now();
      const id = newId();
      const order = at === undefined ? s.columns.length : Math.max(0, Math.min(at, s.columns.length));
      const fresh: Column = { id, name: 'Neue Spalte', colorKey: nextColumnColorKey(s.columns), order, createdAt: now, updatedAt: now };
      void s.putColumns(insertColumnAt(s.columns, order, fresh, now));
      // Name sofort bearbeitbar, Text markiert: im Bearbeitungsmodus das Feld der neuen Spalte, sonst der Kopf im Board
      const editor = useColumnsEditor.getState();
      if (editor.active) editor.focus(id);
      else useColumnEdit.getState().start(id);
      return id;
    },

    moveColumn(id, toIndex) {
      // memory at once (the board commits the new order in the frame its drop spring settles), writing and undo in the chain
      return runStaged<boolean>(() => {
        settleLift();
        const changes = moveColumnOrders(get().columns, id, toIndex);
        if (changes.length === 0) return { done: false };
        const at = Date.now();
        const afterOf = new Map(changes.map((c) => [c.id, c.after]));
        const old = get().columns;
        const columns = old
          .map((c) => {
            const order = afterOf.get(c.id);
            return order === undefined ? c : { ...c, order, updatedAt: at };
          })
          .sort(byOrder);
        set({ columns });
        const changed = columns.filter((c) => afterOf.has(c.id));
        const entry: UndoEntry = { id: newId(), at, label: 'Spalte verschoben', patches: [], columnEdits: changes.map((c) => ({ id: c.id, before: { order: c.before }, after: { order: c.after } })), ...actionView('time') };
        beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net – refused twice, the new order stays on screen without an undo entry, the hint stands
            // r14-w1 (W1-2): only the new orders onto the stored rows (a rename in another tab stays)
            if (!(await saveOrHold(() => getRepository().putColumns(changed, { before: old }), heldRows('column', changed.map((c) => c.id), old)))) return true;
            await pushUndo(entry);
            get().showToast(entry.label, true);
            return true;
          },
        };
      });
    },

    setColumnColor(id, colorKey) {
      return runStaged<boolean>(() => {
        settleLift();
        const column = get().columns.find((c) => c.id === id);
        if (!column || column.colorKey === colorKey) return { done: false };
        const at = Date.now();
        const next: Column = { ...column, colorKey, updatedAt: at };
        set({ columns: get().columns.map((c) => (c.id === id ? next : c)) });
        const entry: UndoEntry = { id: newId(), at, label: 'Spaltenfarbe geändert', patches: [], columnEdits: [{ id, before: { colorKey: column.colorKey }, after: { colorKey } }], ...actionView('time') };
        beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net (as moveColumn)
            if (!(await saveOrHold(() => getRepository().putColumns([next], { before: [column] }), heldRows('column', [id], [column])))) return true;
            await pushUndo(entry);
            get().showToast(entry.label, true);
            return true;
          },
        };
      });
    },

    setColumnSlots(columnId, slots, label = 'Fächer geändert', mode) {
      return runStaged<boolean>(() => {
        settleLift();
        const column = get().columns.find((c) => c.id === columnId);
        if (!column) return { done: false };
        // r13-u7: the kind stored with the list (none without compartments)
        const slotMode = storedSlotMode(mode ?? column.slotMode, slots);
        // r13-u5w1: the list together with the column's kind (weekdays distinct, 2 to 6 stages)
        const errors = columnSlotErrors({ slots, slotMode });
        if (errors.length) {
          get().showToast(`Nicht gespeichert: ${errors.join(', ')}`);
          return { done: false };
        }
        const before = slotsOf(column);
        if (JSON.stringify(before) === JSON.stringify(slots) && column.slotMode === slotMode) return { done: false };
        const items = get().items;
        // a change of the kind (U7 requirement 1): dates and times stay, the cards stand where the new kind puts them. r13-g2: a
        // change never ends with an empty list any more (planSlotKind: „Wochentage“ begin with Mo–Fr), so every change of a column
        // with compartments to another kind goes this way; a column without any gets the start of its kind (the cards stand by date)
        const kindChange = mode !== undefined && before.length > 0 && slotModeOf(column) !== mode;
        // r13-g22: where the cards stand before and after with the store's day – a „Heute“ column reads it (withTodayView; the view
        // field is never stored: the new column below is built from the stored one)
        const today = get().today;
        const viewColumn = withTodayView(column, today);
        const placed = kindChange
          ? slotKindPatches(Object.values(items), viewColumn, { slots, slotMode, ...(slotMode === 'today' ? { today } : {}) })
          : slotChangePatches(Object.values(items), viewColumn, slots, slotMode);
        const { patches, next: nextItems } = normalizePatches(items, placed);
        const bad = newViolations(items, nextItems, [...new Set(patches.map((p) => p.itemId))], get());
        if (bad) {
          get().showToast(`Nicht gespeichert: ${reasonOf(bad.errors)}`);
          return { done: false };
        }
        const at = Date.now();
        const { slotMode: _oldMode, ...plain } = withSlots(column, slots);
        const nextColumn: Column = { ...plain, ...(slotMode ? { slotMode } : {}), updatedAt: at };
        set({ columns: get().columns.map((c) => (c.id === columnId ? nextColumn : c)) });
        if (patches.length) applyToMemory(patches, at);
        // [] (not undefined) for „none“: the entry goes through JSON in the undo log, an undefined field would vanish there; the kind
        // only when it changes (null = „Eigene“, the absent field)
        const modeEdit = column.slotMode === slotMode ? null : { before: { slotMode: column.slotMode ?? null }, after: { slotMode: slotMode ?? null } };
        const edit = { id: columnId, before: { slots: before.map((s) => ({ ...s })), ...modeEdit?.before }, after: { slots: slots.map((s) => ({ ...s })), ...modeEdit?.after } };
        const entry: UndoEntry = { id: newId(), at, label, patches, columnEdits: [edit], ...actionView('time') };
        const manager = undoManager;
        beginUndo(entry.id);
        // R14-W1-B1: the cards' bases as memory held them before this change (the write runs later, behind other actions)
        const moved = heldPatches(patches, items);
        return {
          write: async () => {
            // r14-sp: with the net (as moveColumn); the cards and the undo entry in one transaction (as stageAction)
            if (!(await saveOrHold(() => getRepository().putColumns([nextColumn], { before: [column] }), heldRows('column', [columnId], [column])))) {
              // the column waits: its cards wait with it, without the entry (it would undo a column the database never had)
              if (patches.length) holdUnsaved(moved);
              return true;
            }
            if (!(await saveOrHold(() => persistPatches(patches, at, manager ? entry : undefined), moved))) return true;
            if (manager) await manager.push(entry, { logged: true });
            get().showToast(label, true);
            return true;
          },
        };
      });
    },

    updateTimeRanges(next, label, toast = true) {
      // r13-kd1 (ST-02): memory through runStaged like every action – with nothing waiting synchronous (the editor checks
      // against the new state right after), behind a waiting operation only after it; one undo entry for all changed ranges
      // (a pushed neighbour or a divider: two ranges, KV-06 (5))
      return runStaged<boolean>(() => {
        settleLift();
        const current = get().timeRanges;
        const byId = new Map(current.map((t) => [t.id, t]));
        const changed = next.filter((n) => {
          const b = byId.get(n.id);
          return !b || b.name !== n.name || b.from !== n.from || b.to !== n.to || b.order !== n.order || b.colorKey !== n.colorKey;
        });
        if (changed.length === 0) return { done: true };
        const ids = new Set(changed.map((c) => c.id));
        const merged = [...current.filter((t) => !ids.has(t.id)), ...changed].sort(byOrder);
        const errors = validateTimeRangeSet(merged);
        if (errors.length) {
          get().showToast(errors[0].message);
          return { done: false };
        }
        set({ timeRanges: merged });
        const entry: UndoEntry = { id: newId(), at: Date.now(), label, patches: [], rangeEdits: changed.map((c) => ({ before: byId.get(c.id) ?? null, after: c })), ...actionView('time') };
        beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net (as moveColumn)
            // r14-w1 (W1-2): a range that was there goes field by field onto the stored row
            if (!(await saveOrHold(() => getRepository().putTimeRanges(changed, { before: current }), heldRows('timeRange', ids, current)))) return true;
            await pushUndo(entry);
            if (toast) get().showToast(label, true);
            return true;
          },
        };
      });
    },

    deleteTimeRange(id) {
      return enqueueOperation(async () => {
        settleLift();
        // Elemente dieses Bereichs fallen auf Stufe 1 zurück (Konzept §9); Undo bringt Bereich UND Zuordnung zurück
        const range = get().timeRanges.find((t) => t.id === id);
        if (!range) return;
        const r = getRepository();
        const affected = Object.values(get().items).filter((i) => i.timeRangeId === id);
        const patches: Patch[] = affected.map((i) => ({ itemId: i.id, before: { timeRangeId: id }, after: { timeRangeId: undefined } }));
        const at = Date.now();
        // r14-sp: every write with the net; one refused twice – no undo entry, the hint in place of the toast (as stageAction)
        let saved = true;
        if (patches.length) {
          applyToMemory(patches, at);
          saved = await saveOrHold(() => persistPatches(patches, at), heldPatches(patches, get().items));
        }
        set({ timeRanges: get().timeRanges.filter((t) => t.id !== id) });
        saved = (await saveOrHold(() => r.deleteTimeRange(id), { records: recordsOf('timeRange', [id]) })) && saved;
        if (!saved) return;
        await pushUndo({ id: newId(), at, label: 'Zeitbereich gelöscht', patches, meta: { timeRanges: [range] }, ...actionView('time') });
        get().showToast('Zeitbereich gelöscht', true);
      });
    },

    loadSeed(params) {
      return rebuild(async () => {
        settleLift(); // reload verwirft die Vorschau ohnehin; so verschwindet auch der Hinweis-Toast
        const r = getRepository();
        const today = localToday();
        const currentWeek = isoWeekOf(today);
        // tatsächlich verwendete Parameter: Defaults, darüber nur die angegebenen (ein `undefined` ersetzt keinen Default)
        const p = { ...DEFAULT_SEED };
        const { profile, ...numbers } = params ?? {};
        for (const [key, value] of Object.entries(numbers) as [Exclude<keyof typeof p, 'profile'>, number | undefined][]) {
          if (value !== undefined) p[key] = value;
        }
        // r14-gf12: `profile: 'voll'` (`?seed=voll`) builds the full test profile instead of the random seed (seedVoll.ts)
        if (profile) p.profile = profile;
        const bundle = buildSeedBundle({ ...p, currentWeek, today, now: Date.now() });
        // Nutzer-Einstellungen bleiben (Befund 14); seedQuery merkt die geladenen Testdaten gerätelokal für den Perf-Export
        // (überlebt den Neustart, Plan §9/§10.2) – ohne Undo-Eintrag, das Log ist mit dem Bestand ohnehin leer
        const settings: Settings = { ...get().settings, seedQuery: seedQueryOf(p) };
        await keepDeviceSyncFlags(r, () => r.reset());
        await r.putColumns(bundle.columns);
        await r.putTimeRanges(bundle.timeRanges);
        await r.putSettings(settings);
        await r.putItems(bundle.items);
        // documents and links in one transaction (with `?docs=2000` thousands of rows, r12c/p15b requirement 7); the default
        // pinboard with its cards in the same one (r12c/p17a requirement 5: 12 cards, `?canvas=500` the load of 17b)
        // r13-w2: the routines of `?routines=20` with their checks (the week items come from ensureRecurringWeeks after loading)
        // r14-gf12: the categories of the profile „voll“ in the same one (the seed has none)
        await r.applyChangeSet({ documents: bundle.documents, documentLinks: bundle.itemDocuments, canvases: bundle.canvases, canvasCards: bundle.canvasCards, labels: bundle.labels, recurrences: bundle.recurrences, recurrenceDays: bundle.recurrenceDays, canvasEdges: bundle.canvasEdges });
        await markSeeded(r);
        set({ selectedItemId: undefined });
        await reload();
      });
    },

    async loadDemo(demo, stamp) {
      // moved to today's week first, the pictures' bytes into the byte store before anything is replaced (a failure here leaves
      // the stored data as they are; bytes without a record go with the media cleanup)
      const bundle = demoForToday(demo.bundle, demo.kennung.anker, localToday(), Date.now());
      const prepared = await prepareImportMedia({ kind: 'package', bundle, formatVersion: 1, skippedFields: [], changedFiles: [], skippedEntries: [], assetFiles: demo.assetFiles });
      const b = prepared.kind === 'package' ? prepared.bundle : bundle;
      await rebuild(async () => {
        settleLift();
        const r = getRepository();
        // like the test data: the data set's settings, this device's own over them, no test data named
        const settings: Settings = { ...mergeSettings(b.settings), ...deviceLocalOf(get().settings), seedQuery: null };
        await keepDeviceSyncFlags(r, () => r.reset());
        await r.putColumns(b.columns);
        await r.putTimeRanges(b.timeRanges);
        await r.putSettings(settings);
        await r.putItems(b.items);
        await r.applyChangeSet({
          documents: b.documents,
          documentLinks: b.itemDocuments,
          canvases: b.canvases,
          canvasCards: b.canvasCards,
          assets: b.assets,
          labels: b.labels,
          recurrences: b.recurrences,
          recurrenceDays: b.recurrenceDays,
          canvasEdges: b.canvasEdges,
        });
        await r.writeFlag(DEMO_FLAGS.kennung, demo.kennung.kennung);
        await r.writeFlag(DEMO_FLAGS.neu, stamp);
        await markSeeded(r);
        set({ selectedItemId: undefined });
        await reload();
      });
    },

    resetAll() {
      return rebuild(async () => {
        settleLift();
        const r = getRepository();
        // leert auch die Einstellungen: danach gelten die Standardwerte, seedQuery = null (keine Testdaten)
        await keepDeviceSyncFlags(r, () => r.reset());
        // Ein leeres Board braucht Spalten; der Marker verhindert, dass die Entwicklung den Seed erneut lädt.
        await r.putColumns(defaultColumns(Date.now()));
        await r.putTimeRanges(defaultTimeRanges());
        await markSeeded(r);
        set({ selectedItemId: undefined });
        await reload();
      });
    },

    putAssets(assets) {
      if (assets.length === 0) return Promise.resolve();
      const map = new Map(get().assets);
      for (const a of assets) map.set(a.id, a);
      set({ assets: map });
      // r14-sp: with the net (the media records wait for „Erneut versuchen“ when the database refuses twice)
      return enqueueWrite(async () => {
        await persistChangeSet({ assets });
      });
    },

    async setAssetAlt(id, alt) {
      const before = get().assets.get(id);
      if (!before) return;
      const text = alt.replace(/\s+/g, ' ').trim();
      if ((before.alt ?? '') === text) return;
      const { alt: _old, ...rest } = before;
      const after: Asset = { ...rest, ...(text ? { alt: text } : {}), updatedAt: Math.max(Date.now(), before.updatedAt + 1) };
      const dataset: DatasetEdit = { assets: [{ id, before, after }] };
      await enqueueOperation(async () => {
        settleLift();
        const staged = stageDataDiff(datasetEditDiff(dataset, 'redo'));
        if ('write' in staged) await staged.write();
        await pushUndo({ id: newId(), at: Date.now(), label: text ? 'Bildbeschreibung geändert' : 'Bildbeschreibung entfernt', patches: [], dataset, ...actionView() });
      });
    },

    async exportJson() {
      const bundle = JSON.parse(await getRepository().exportJson()) as ExportBundle;
      const shared: Omit<ExportBundle, 'settings'> & { settings: Partial<Settings> } = { ...bundle, settings: withoutDeviceLocal(bundle.settings) };
      return JSON.stringify(shared, null, 2);
    },

    importJson(json) {
      return rebuild(async () => {
        settleLift();
        const r = getRepository();
        const local = deviceLocalOf(get().settings);
        await keepDeviceSyncFlags(r, () => r.importJson(json)); // prüft vollständig, bevor es löscht
        // Gerätelokales kommt nie aus dem Bundle (auch nicht aus älteren Exporten, die es noch tragen); die Testdaten-Angabe
        // gilt nicht mehr – der Bestand ist ersetzt
        await r.putSettings({ ...(await r.loadMeta()).settings, ...local, seedQuery: null });
        await markSeeded(r);
        set({ selectedItemId: undefined });
        await reload();
      });
    },

    async mergeImportJson(json) {
      const incoming = parseExportBundle(json); // prüft vollständig, bevor etwas geschieht
      await writesSettled();
      const local = parseExportBundle(await getRepository().exportJson());
      const { bundle, stats } = mergeImportBundle(local, incoming, (origin, at) => conflictLabel(at, origin === 'local' ? 'dieses Gerät' : 'Import'));
      const diff = diffSyncData(bundleData(local), bundleData(bundle), []);
      if (diff.changes > 0) await get().applySyncDiff(diff);
      return stats;
    },

    async applyImport(plan, label) {
      const { stats, diff, dataset, undoable } = await planImportDiff(plan);
      if (diff.changes === 0) return { stats, changes: 0, undoable: false };
      await enqueueOperation(async () => {
        settleLift();
        const staged = stageDataDiff(diff);
        if ('write' in staged) await staged.write();
        if (undoable) await pushUndo({ id: newId(), at: Date.now(), label, patches: [], dataset, ...actionView() });
        else {
          // R13-S5-B2: no entry – the older ones would act on the replaced data set; a standing „Rückgängig“ loses its button
          beginUndo(newId());
          removedColumnFlags.clear();
          await undoManager?.clear();
        }
      });
      return { stats, changes: diff.changes, undoable };
    },

    async previewImport(plan) {
      const { diff, undoable } = await planImportDiff(plan);
      return { changes: diff.changes, undoable: diff.changes > 0 && undoable };
    },

    applySyncDiff(input, guard) {
      // Speicher sofort, Repository in der Schreib-Kette: ein noch ausstehendes Schreiben einer Aktion überschriebe sonst den
      // abgeglichenen Stand in der Datenbank, während der Speicher ihn zeigt
      return runStaged<SyncApplyReport>(() => stageDataDiff(input, guard));
    },

    liftKeyboard(id) {
      const s = get();
      const item = s.items[id];
      if (s.keyboardLift || !item) return false;
      // nur, was das Board zeigt: sichtbare Spalte, kein ausgeblendetes Erledigtes
      if (s.settings.hiddenColumnIds.includes(item.columnId) || !s.columns.some((c) => c.id === item.columnId)) return false;
      if (s.settings.hideDone && hiddenAsDone(item)) return false;
      // its cell and – in a column with compartments – its section (r12s/p13)
      const origin = boardSpotOf(s.items, s.settings, s.columns, id, s.today);
      if (!origin) return false;
      get().showToast(KEYBOARD_LIFT_HINT);
      set({ keyboardLift: { itemId: id, origin, target: origin, hintSeq: get().toast?.seq ?? -1 } });
      return true;
    },

    moveKeyboardLift(dir) {
      const s = get();
      const lift = s.keyboardLift;
      if (!lift || !s.items[lift.itemId]) return false;
      const visible = selectVisibleColumns(s).map((c) => c.id);
      // Längen ohne das gehobene Element hängen nicht von der Vorschau ab (sie verschiebt nur das Element und sortKeys); with
      // compartments the length of a section (r12s/p13)
      const length = (week: IsoWeek, columnId: Id, section?: number) => {
        const cell = boardCellSections(s.items, s.settings, s.columns, week, columnId, lift.itemId, s.today);
        return section === undefined ? cell.cards.length : (cell.lists[section]?.length ?? 0);
      };
      // r13-u8: into a project a done task enters its last stage, any other card the first
      const lifted = s.items[lift.itemId];
      const stageEntry = (columnId: Id) => {
        const source = columnSlotSource(s.columns, columnId);
        if (!isStageSource(source)) return undefined;
        return lifted.doneAt !== undefined && canCheck(lifted) ? columnSlotsOf(s.columns, columnId).length - 1 : 0;
      };
      const next = keyboardLiftStep(lift.target, dir, visible, length, { from: s.loadedFrom, to: s.loadedTo }, (columnId, week) => slotListOf(cellSourceOf(s.columns, columnId, week, s.today)), stageEntry);
      if (!next) return false;
      // r13-w2 (W-E10): a routine's week item with points stays in its week – the lift does not step out of it
      if (next.week !== lift.origin.week && weekLocked(s, s.items[lift.itemId])) {
        get().showToast(ROUTINE_WEEK_TOAST);
        return false;
      }
      const base = restoreLift(s.items);
      const items = sameSpot(next, lift.origin) ? base : previewLift(base, lift.itemId, next);
      set({ items, itemsVersion: s.itemsVersion + 1, keyboardLift: { ...lift, target: next } });
      return true;
    },

    async dropKeyboardLift() {
      const s = get();
      const lift = s.keyboardLift;
      if (!lift) return false;
      const touched = liftTouched.size > 0;
      const items = restoreLift(s.items);
      set(touched ? { items, itemsVersion: s.itemsVersion + 1, keyboardLift: undefined } : { keyboardLift: undefined });
      const item = items[lift.itemId];
      if (!item || sameSpot(lift.target, lift.origin)) {
        // an der Ausgangsstelle abgelegt: kein Patch, kein Undo-Eintrag, kein Toast (Hinweis weg)
        if (get().toast?.seq === lift.hintSeq) set({ toast: undefined });
        return false;
      }
      // wie ein Drop mit der Maus (Board.onDrop): Index ohne das Element, Dubletten heilen in EINER Aktion; Schlüssel gegen
      // die volle Zelle (boardInsertKey: ausgeblendete Erledigte zählen mit); the compartment with it (boardPlacement, r12s/p13)
      const placed = boardPlacement(items, s.settings, s.columns, item.id, lift.target, s);
      if (!placed) return false;
      return get().applyAction(placed.label, placed.patches);
    },

    cancelKeyboardLift() {
      const s = get();
      const lift = s.keyboardLift;
      if (!lift) return;
      const touched = liftTouched.size > 0;
      const items = restoreLift(s.items);
      set(touched ? { items, itemsVersion: s.itemsVersion + 1, keyboardLift: undefined } : { keyboardLift: undefined });
      if (get().toast?.seq === lift.hintSeq) set({ toast: undefined });
    },

    async nudgeItem(id, dir) {
      settleLift();
      const s = get();
      const item = s.items[id];
      if (!item) return false;
      const cols = selectVisibleColumns(s);
      const idx = cols.findIndex((c) => c.id === item.columnId);
      if (idx < 0) return false; // Quellspalte ausgeblendet: kein Sprung in eine beliebige Spalte
      let week = item.week;
      let columnId = item.columnId;
      if (dir === 'weekUp') week = addWeeks(item.week, -1);
      if (dir === 'weekDown') week = addWeeks(item.week, 1);
      if (dir === 'left' && idx > 0) columnId = cols[idx - 1].id;
      if (dir === 'right' && idx < cols.length - 1) columnId = cols[idx + 1].id;
      if (week === item.week && columnId === item.columnId) return false;
      const after = moveToCell(item, week, columnId, appendKey(cellItems(s.items, week, columnId, item.id)));
      // a new week is named as a drag into it names it (boardPlacement; FS8-DETAILS-LEISTE-B4)
      return get().applyAction(week !== item.week ? `In ${weekLabel(week)} verschoben` : 'Umkategorisiert', [{ itemId: item.id, before: beforeOf(item, after), after }]);
    },

    async moveItem(id, target) {
      settleLift();
      const item = get().items[id];
      if (!item) return false;
      const plan = moveItemTo(item, target);
      if (!plan) return false;
      // a cell change gets its sort key from ensureSortKeys (the end of the target cell); the compartment follows the date
      return get().applyAction(plan.label, [{ itemId: id, before: beforeOf(item, plan.patch), after: plan.patch }]);
    },

    setItemsDone(ids) {
      // computed on the state the action acts on (behind a waiting undo), like toggleItemDone
      return stageAction((items) => {
        const s = get();
        const plan = doneManyPlan(items, ids, {
          now: Date.now(),
          sourceOf: (cid) => columnSlotSource(s.columns, cid, s.today),
          pointLocked: (it) => weekLocked(s, it),
          eventsOnly: EVENT_NOT_DONE_TOAST,
          pointsOnly: ROUTINE_DAYS_TOAST,
        });
        if ('none' in plan) {
          s.showToast(plan.none);
          return undefined;
        }
        return { label: plan.label, patches: plan.patches, toast: plan.toast, own: true };
      }, true);
    },

    moveItems(ids, target) {
      return stageAction((items) => {
        const s = get();
        const plan = moveManyPlan(items, ids, target, { weekLocked: (it) => weekLocked(s, it), weekOnly: ROUTINE_WEEK_TOAST });
        if (!plan) return undefined;
        if ('none' in plan) {
          s.showToast(plan.none);
          return undefined;
        }
        return { label: plan.label, patches: plan.patches, toast: plan.toast, own: true };
      }, true);
    },

    copyItem(id, where, copyId) {
      return runStaged<Item | undefined>(() => {
        settleLift();
        const items = get().items;
        // r13-u8 (U8 requirement 10): in a project column the copy starts in the first stage
        const plan = duplicatePlan(items, id, where, copyId ?? newId(), Date.now(), columnSlotSource(get().columns, items[id]?.columnId ?? '', get().today));
        if (!plan) return { done: undefined };
        const { copy, rekey, label } = plan;
        // I1–I8 on the state after: the copy and the renumbered cell (a refusal writes nothing and names the reason)
        const next = { ...items, [copy.id]: copy };
        for (const p of rekey) if (next[p.itemId]) next[p.itemId] = applyPatch(next[p.itemId], p.after);
        const bad = newViolations(items, next, [copy.id, ...rekey.map((p) => p.itemId)], get());
        if (bad) {
          get().showToast(`Nicht dupliziert: ${reasonOf(bad.errors)}`);
          return { done: undefined };
        }
        // the same documents hang on the copy (a link per document, same order) – the entry's undo takes the item and its links away
        // together, its redo brings them back (removeCreated/restoreCreated); R14-WN1-B2: the entry names them (also after a reload)
        const links: ItemDocument[] = (get().docLinks.get(id) ?? []).map((l) => ({ itemId: copy.id, documentId: l.documentId, sort: l.sort }));
        const at = copy.createdAt;
        const entry: UndoEntry = { id: newId(), at, label, patches: [creationPatch(copy), ...rekey], ...(links.length ? { itemDocuments: links } : {}), ...actionView() };
        const manager = undoManager;
        putItemsToMemory([copy]);
        if (rekey.length) applyToMemory(rekey, at);
        if (links.length) docs.internals.linksChanged(links, []);
        beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net – refused twice, the copy stays on screen without an undo entry, the hint stands
            const cs: ChangeSet = { items: [copy], itemPatches: rekey.map((p) => ({ ...p, after: { ...p.after, updatedAt: at } })), documentLinks: links };
            if (!(await persistChangeSet(cs, manager ? entry : undefined))) return copy;
            if (manager) await manager.push(entry, { logged: true });
            get().showToast(label, true);
            return copy;
          },
        };
      });
    },

    async placeInSlot(itemId, slotId) {
      // the toast only where the date went (slotDropLabel): every other choice shows itself in the details' day and section
      let dateTaken: string | undefined;
      let refused = false;
      const done = await stageAction((items) => {
        const item = items[itemId];
        if (!item) return undefined;
        const s = get();
        const { slots, sections } = boardCellSections(items, s.settings, s.columns, item.week, item.columnId, itemId, s.today);
        if (slots.length === 0) return undefined;
        const target = slotId !== null && slots.some((sl) => sl.id === slotId) ? slotId : null;
        // the chip that is on already: nothing to do (no move to the end of its own section)
        const source = cellSourceOf(s.columns, item.columnId, item.week, s.today);
        if ((effectiveSlotId(item, source) ?? null) === target) return undefined;
        // R13-U8-B4: a routine card with points enters „Done“ and leaves it only through its points (the details grey the chip)
        if (isStageSource(source) && weekLocked(s, item)) {
          const [lo, hi] = stageRange(slots.length, stageLockOf(item, true));
          const at = slots.findIndex((sl) => sl.id === target);
          if (at < lo || at > hi) {
            refused = true;
            return undefined;
          }
        }
        const spot = sectionEndSpot(sections, slots, target);
        const placed = boardPlacement(items, s.settings, s.columns, itemId, { week: item.week, columnId: item.columnId, ...spot }, s);
        if (!placed) return undefined;
        dateTaken = placed.dateTaken ? placed.label : undefined;
        return placed;
      }, false);
      if (done && dateTaken) get().showToast(dateTaken, true);
      if (refused) get().showToast(ROUTINE_DAYS_TOAST);
      return done;
    },
  };
});

/** Sichtbare Spalten in Reihenfolge (Ausblenden ist gerätelokal). */
export function selectVisibleColumns(s: AppState): Column[] {
  const hidden = new Set(s.settings.hiddenColumnIds);
  return s.columns.filter((c) => !hidden.has(c.id)).sort(byOrder);
}

export function selectHiddenColumns(s: AppState): Column[] {
  const hidden = new Set(s.settings.hiddenColumnIds);
  return s.columns.filter((c) => hidden.has(c.id)).sort(byOrder);
}

/**
 * Done items in the board's rows (its weeks, columns not hidden) – what "Erledigte ausblenden" takes away; the toggle shows the
 * number while active (r12s/p07). A number, so subscribers render only when it changes.
 */
export function selectBoardDoneCount(s: AppState): number {
  return doneInWeeks(s.items, s.loadedFrom, s.loadedTo, s.settings.hiddenColumnIds);
}

/** sortKey für ein Element, das ans Ende der Zelle (Woche × Spalte) wandert — Inspector-Chips und Wochen-Stepper. */
export function appendKeyIn(week: IsoWeek, columnId: Id, excludeId?: Id): string {
  return appendKey(cellItems(useAppStore.getState().items, week, columnId, excludeId));
}
