// Kontextmenü eines Elements (Design-Runde 7): Rechtsklick auf ein Kasterl im Board, einen Kalender-Block oder einen
// Ablage-Chip öffnet es an der Zeigerposition – Öffnen, Titel bearbeiten, Erledigt, eine Woche früher oder später, Löschen
// (mit Undo-Toast). Eine Instanz am App-Root. Im Web fängt sie den Rechtsklick selbst am document: jedes Element trägt
// data-itemid (Board-Kasterl zusätzlich data-inline, dort wird der Titel direkt im Kasterl bearbeitet).
// Prüfung 11: Rechtsklick auf ein anderes Element bei offenem Menü öffnet es dort neu (wie Windows/macOS) statt im Scrim zu
// versanden; Esc als oberste Ebene (D18), Tastatur wie ein Menü (erster Eintrag fokussiert, Pfeile, Fokus zurück zum Kasterl);
// der Scrim schließt erst nach der Schonfrist; am Touch sind die Zeilen 44 px hoch (D7).
// r12s/p06 (Robin N038 Punkt 4: „+ spalte weg alles in bearbeiten“): das Spalten-Menü legt keine Spalte mehr selbst an – am
// Board führt „Spalten bearbeiten“ in den Modus mit den „+“-Feldern, sonst (Handy) „Spalten verwalten“ in den Spalten-Manager.
// Runde 11 (KAL-08) had the same menu behind a „⋯“ in the details' title row for iPad and phone – overruled by Robin N056 point 11
// (V293, r12fs/fs8: „das ... menü rechts davon ist redudnant“): the details carry its rows themselves (Aktionen, the week list of
// the stepper), the right click keeps the full menu. Am Touch zeigt das Menü keine Tasten-Hinweise (D, Entf, Klick): ohne Tastatur
// sind sie Rauschen.
// Prüfung 11c: verschwindet das Element bei offenem Menü (Sync, Rückgängig, Wiederholen), schließt das Menü – die Anfrage
// bleibt nicht im Store stehen (sie öffnete es sonst wieder, sobald das Element zurückkommt).
// r12c/p15a (Anf. 6): both menus draw through the one hull (src/ui/common/ContextMenu.tsx) – scrim, Esc, keys, placement, rows.
// r12c/p18: „Verschieben nach …“ (moveMenu.tsx: week, column, day, time range, clock time), „Duplizieren“ (Strg/Cmd+D) and „In nächste
// Woche duplizieren“ (Umschalt+D; r14-gf17 K16: „Kopie nächste Woche“, the name of the details – core/domain/menuText ACTION_NAMES).
// r14-gf17 (GF17 requirement 2): „Spalten verwalten“ opens the settings at their section „Spalten“ (settingsLink.ts).
// r14-kg1 (ME15): the column menu has „Fächer bearbeiten“ and „Kategorien bearbeiten“ and opens their windows itself (ColumnMenuHost).
// r12c/p17c: „Auf Pinnwand legen …“ with the choice of the pinboard – the user stays in the board or calendar (placeOnCanvas.ts).
// r13-u6 (U-E10): „Als Termin“ / „Als Aufgabe“ (K) after „Erledigt“; an appointment has no „Erledigt“ row.
// r13-u11: „Kategorie ›“ (r13-g3; „Etikett ›“ before) after it, where the item's column has labels.
// r14-ma1 (E53): „Auswählen“ after „Titel bearbeiten“ in the week board and on the phone – the multiple choice starts with the element.

import { router } from 'expo-router';
import { ArrowDown, ArrowUp, Check, Columns3Cog, Copy, CopyPlus, EyeOff, LayoutList, MousePointer2, PanelLeftOpen, PanelRightOpen, Pencil, Repeat, RotateCcw, SlidersHorizontal, Tag, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

import { canCheck } from '@/core/domain/itemKind';
import { ACTION_NAMES, chooseRowName } from '@/core/domain/menuText';
import type { Id } from '@/core/domain/types';
import { type ColumnMenuRow, columnMenuLines, type ColumnPart } from '@/core/layout/columnEditor';
import type { AnchorRect, ElementRoom } from '@/core/layout/menuPlacement';
import { topbarHeight } from '@/core/layout/topbarFit';
import { columnHeadView } from '@/ui/board/columnHeadViews';
import { CONTEXT_MENU_WIDTH, ContextMenu, type ContextMenuItem, ContextMenuTitle, type MenuAnchor, type MenuIcon } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { MOD_KEY, SHIFT_KEY } from '@/ui/common/platformProps';
import { measureView, PART_SHEET, useColumnPartWindow } from '@/ui/common/useColumnPartWindow';
import { inHiddenScene } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { openDetailsFor } from '@/ui/calendar/detailCardState';
import { routineDayMenuRows, routineDayToggles } from '@/ui/calendar/routineDayActions';
import { routineDayOf } from '@/ui/calendar/routineDays';
import { chooseFromMenu } from '@/ui/board/boardModes';
import { placeOnCanvasRow } from '@/ui/canvas/placeOnCanvas';
import { useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { selectionEdgeNow } from '@/ui/state/panelSidePref';
import { shownDoneOf } from '@/ui/state/routineView';
import { askDeleteItem, duplicateWithEdit } from '@/ui/state/itemCommands';
import { hasRule, openRepeat, repeatMenuLabel } from '@/ui/state/recurrenceCommands';
import { type ItemMenuRequest, useColumnEdit, useColumnMenu, useColumnsEditor, useItemMenu, useMoveSheet, useTitleEdit } from '@/ui/state/itemUi';
import { SETTINGS_SECTIONS, settingsHref } from '@/ui/settings/settingsLink';
import { useRoutineDayMenu } from '@/ui/state/recurrenceAsk';
import { dayDots } from '@/ui/state/recurrenceSlice';
import { useTheme } from '@/ui/theme/useTheme';

import { kindMenuRow } from './kindMenu';
import { labelMenuRow } from './labelMenu';
import { type MoveSheetPlace, moveToRow } from './moveMenu';
import { routineMenuRows } from './routineMenu';
import { registerTransientLayer } from './transientLayers';
import { currentView } from './views';

const MENU_W = CONTEXT_MENU_WIDTH;
/** The item menu is wider since r12c/p18: its longest rows (today „Kopie nächste Woche“, „Auf Pinnwand legen …“) and their key hints need the room (as the account menu's 288). */
const ITEM_MENU_W = 288;

/**
 * Element unter dem Zeiger, auch wenn ein offenes Menü mit seinem Scrim darüber liegt (Web): erstes [data-itemid] unter allen
 * Ebenen an der Stelle, nicht in einer verborgenen Reiter-Szene.
 */
function itemBeneath(x: number, y: number): HTMLElement | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  for (const el of document.elementsFromPoint(x, y)) {
    const item = (el as HTMLElement).closest?.('[data-itemid]') as HTMLElement | null;
    if (item && !inHiddenScene(item)) return item;
  }
  return null;
}

/**
 * The item a checkbox belongs to (r12s/p04): the checkbox sits beside the card's, block's or chip's button, not inside it
 * (data-checkfor), so a right click on it finds its item next to it.
 */
function itemOfCheckbox(target: HTMLElement | null): HTMLElement | null {
  const box = target?.closest?.('[data-checkfor]') as HTMLElement | null;
  const id = box?.dataset.checkfor;
  if (!box || !id) return null;
  // the nearest ancestor that also holds the item's button (card: its view; block: the day body; chip: its wrapper)
  let el = box.parentElement;
  for (let up = 0; el && up < 3; up++, el = el.parentElement) {
    const item = el.querySelector(`[data-itemid="${CSS.escape(id)}"]`) as HTMLElement | null;
    if (item) return item;
  }
  return null;
}

/** R13-W5-B6: the routine day of the calendar under the pointer – the block itself or the circle beside it. Web only. */
function routineDayElAt(target: HTMLElement | null): HTMLElement | null {
  const el = (target?.closest?.('[data-routineday]') as HTMLElement | null) ?? itemOfCheckbox(target);
  return el?.dataset.routineday ? el : null;
}

/**
 * The point of a routine card under the pointer (r13-w4): the point itself (a past one is a button), or – a coming point lets the
 * press through to the card – the point of the card's row whose 24-px band holds the pointer. Web only.
 */
function routineDotAt(target: HTMLElement | null, x: number, y: number): { seriesId: string; date: string; state: string; movedTo?: string; card: HTMLElement | null } | undefined {
  let el = target?.closest?.('[data-dot]') as HTMLElement | null;
  const card = target?.closest?.('[data-itemid]') as HTMLElement | null;
  if (!el && card) {
    const item = useAppStore.getState().items[card.dataset.itemid ?? ''];
    if (!item?.recurrenceId) return undefined;
    const sel = `[data-routinerows="${CSS.escape(`${item.recurrenceId}|${item.week}`)}"] [data-dot]`;
    for (const d of document.querySelectorAll<HTMLElement>(sel)) {
      if (inHiddenScene(d)) continue;
      const r = d.getBoundingClientRect();
      const mid = (r.top + r.bottom) / 2;
      if (x >= r.left && x <= r.right && y >= mid - 12 && y <= mid + 12) {
        el = d;
        break;
      }
    }
  }
  const rows = el?.closest?.('[data-routinerows]') as HTMLElement | null;
  const date = el?.dataset.dot;
  const seriesId = rows?.dataset.routinerows?.split('|')[0];
  if (!el || !date || !seriesId) return undefined;
  return { seriesId, date, state: el.dataset.dotstate ?? '', movedTo: el.dataset.dotmoved || undefined, card: card ?? (rows?.parentElement?.querySelector('[data-itemid]') as HTMLElement | null) ?? null };
}

/** The element whose menu opened last (web): the question of its „Löschen …“ gives the focus back there (r13-w4). */
const menuTarget: { el: HTMLElement | null } = { el: null };

/** r14-mt: the element `id` of a visible view in the web (natively and without one: null). */
function webItemEl(id: string): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  return [...document.querySelectorAll<HTMLElement>(`[data-itemid="${CSS.escape(id)}"]`)].find((e) => !inHiddenScene(e)) ?? null;
}

/**
 * r14-mt (E26, R13-W5-B6): a routine day of the calendar held and let go without a move – the menu its right click opens (the day's,
 * with the rows of its card), at the day's block (`rect`, E24).
 */
function openRoutineDayMenuAt(id: string, rect: AnchorRect): void {
  const rd = routineDayOf(useAppStore.getState(), id)?.routineDay;
  if (!rd) return;
  const el = webItemEl(id);
  const calendar = { title: `${dayDots(rd.date)} · ${rd.title}`, rows: routineDayMenuRows(rd, { rect, el }) };
  const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  useRoutineDayMenu.getState().show({ seriesId: rd.seriesId, date: rd.date, pick: rd.key, point, rect, toggle: routineDayToggles(rd) ? { kind: 'day' } : undefined, done: rd.state === 'done', returnTo: null, calendar });
}

function isTextField(target: HTMLElement | null): boolean {
  return !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
}

export function ItemMenuHost() {
  const { width, height } = useWindowDimensions();
  const request = useItemMenu((s) => s.request);
  const hide = useItemMenu((s) => s.hide);
  const item = useAppStore((s) => (request ? s.items[request.itemId] : undefined));
  // r14-mt (E26, E24): a menu that holding opened stands at the element, in the room under the head bar (as MF's menus at an element)
  const safe = useSafeInsets();
  const phone = usePhoneLayout();
  const open = !!request && !!item;
  // Element, dessen Menü offen ist: dorthin kehrt der Fokus beim Schließen zurück (auch nach dem Wechsel auf ein anderes)
  const returnTo = useRef<HTMLElement | null>(null);

  // Web: Rechtsklick auf ein Element (Capture-Phase, vor RNGHs eigenem contextmenu-Verbot am Detektor). Ist schon ein Menü
  // offen, liegt dessen Scrim über allem: das Ziel wird dann unter dem Scrim gesucht – ein anderes Element bekommt das Menü
  // an der neuen Stelle, ein Rechtsklick ins Leere schließt nur (wie ein Klick daneben).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    // War beim Drücken der rechten Taste schon ein Menü offen? Unter Windows kommt contextmenu erst NACH mouseup – das
    // Spalten-Menü (RNGH-Tap bei pointerup) ist dann schon offen; dieser Rechtsklick hat es geöffnet und schließt es nicht.
    let openAtDown = false;
    // the last press came from a finger or pen: its long press also sends contextmenu (Android), and on the held card that lifts it
    let touchPress = false;
    const onDown = (e: PointerEvent) => {
      touchPress = e.pointerType === 'touch' || e.pointerType === 'pen';
      if (e.button === 2) openAtDown = !!useItemMenu.getState().request || !!useColumnMenu.getState().request;
    };
    const onContext = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const wasOpen = openAtDown;
      openAtDown = false;
      // r12s/p10 (P10-B2): the title field inside a card or block counts as that element – since one click opens it, it fills the
      // title row of every selected card, and RNGH's detector forbids the browser menu there (enableContextMenu={false}): a right
      // click on it showed nothing at all. It gets the element menu like the rest of the card (the menu takes the focus, so the
      // field saves and ends; copy and paste stay on the keys). Every other text field (details, settings, search) keeps the
      // browser menu (Kopieren, Einfügen). A finger's long press on the field opens no menu, as before: the hold lifts the card;
      // r14-tz: the surfaces beside the open title's text (InlineTitle, at the touch) are part of the field
      const inField = isTextField(target) || !!target?.hasAttribute?.('data-besidetext');
      if (inField && (touchPress || !target?.closest?.('[data-itemid]'))) return;
      const itemMenu = useItemMenu.getState();
      const columnMenu = useColumnMenu.getState();
      const openNow = !!itemMenu.request || !!columnMenu.request;
      if (openNow && !wasOpen) {
        // eben von diesem Rechtsklick geöffnet: stehen lassen, kein Browser-Menü darüber
        e.preventDefault();
        return;
      }
      const menuOpen = openNow;
      // r13-w4 (W4 requirement 3): a right click on a point of a routine card opens the day's menu, not the item's
      const dot = !menuOpen && !touchPress ? routineDotAt(target, e.clientX, e.clientY) : undefined;
      if (dot) {
        e.preventDefault();
        const today = useAppStore.getState().today;
        // r13-w5: a moved day's point acts on its occurrence where it lies now (picked by its original date)
        const at = dot.movedTo ?? dot.date;
        const toggles = at <= today && (dot.state === 'done' || dot.state === 'missed' || dot.state === 'open');
        useRoutineDayMenu.getState().show({ seriesId: dot.seriesId, date: at, pick: dot.movedTo ? dot.date : undefined, point: { x: e.clientX, y: e.clientY }, toggle: toggles ? { kind: 'day' } : undefined, done: dot.state === 'done', returnTo: dot.card });
        return;
      }
      // R13-W5-B6: a right click on a routine day of the calendar (or on its circle beside it) opens the day's menu with the rows
      // of its card – it is no stored item, so the item menu would have nothing to show
      const dayEl = !menuOpen && !touchPress ? routineDayElAt(target) : null;
      const rd = dayEl?.dataset.itemid ? routineDayOf(useAppStore.getState(), dayEl.dataset.itemid)?.routineDay : undefined;
      if (dayEl && rd) {
        e.preventDefault();
        const calendar = { title: `${dayDots(rd.date)} · ${rd.title}`, rows: routineDayMenuRows(rd, { rect: { x: e.clientX, y: e.clientY, width: 0, height: 0 }, el: dayEl }) };
        useRoutineDayMenu.getState().show({ seriesId: rd.seriesId, date: rd.date, pick: rd.key, point: { x: e.clientX, y: e.clientY }, toggle: routineDayToggles(rd) ? { kind: 'day' } : undefined, done: rd.state === 'done', returnTo: dayEl, calendar });
        return;
      }
      const direct = (target?.closest?.('[data-itemid]') as HTMLElement | null) ?? itemOfCheckbox(target);
      const el = direct ?? (menuOpen ? itemBeneath(e.clientX, e.clientY) : null);
      const itemId = el?.dataset.itemid;
      if (!el || !itemId || !useAppStore.getState().items[itemId]) {
        if (!menuOpen) return;
        // Rechtsklick in ein offenes Menü oder ins Leere daneben: kein Browser-Menü über dem eigenen, nur schließen
        e.preventDefault();
        if (!target?.closest?.('[role="menu"]')) {
          itemMenu.hide();
          columnMenu.hide();
        }
        return;
      }
      e.preventDefault();
      if (columnMenu.request) columnMenu.hide();
      returnTo.current = el;
      menuTarget.el = el;
      itemMenu.show({ itemId, x: e.clientX, y: e.clientY, inlineEdit: el.dataset.inline === '1' });
    };
    window.addEventListener('pointerdown', onDown, true);
    document.addEventListener('contextmenu', onContext, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('contextmenu', onContext, true);
    };
  }, []);

  // Element verschwindet bei offenem Menü (Löschen über Sync, Rückgängig oder Wiederholen): das Menü schließt. Die Anfrage
  // stünde sonst im Store, und holte Rückgängig das Element zurück, ginge das Menü an der alten Stelle von selbst wieder auf.
  // r14-mt (E26): a hold on a routine day of the calendar (no stored item) asks for the menu its right click opens – the day's
  const gone = !!request && !item;
  useEffect(() => {
    if (!gone) return;
    const cur = useItemMenu.getState().request;
    if (!cur || useAppStore.getState().items[cur.itemId]) return;
    useItemMenu.getState().hide();
    if (cur.rect) openRoutineDayMenuAt(cur.itemId, cur.rect);
  }, [gone]);
  // r14-mt: the web element of a menu that holding opened – the question of its „Löschen …“ and the week dialog give the focus back
  // there (the phone's card carries no data-itemid at the touch: none)
  useEffect(() => {
    if (!request?.rect) return;
    menuTarget.el = webItemEl(request.itemId);
    // no focus back to the element after a finger's menu (the keys are the mouse's)
    returnTo.current = null;
  }, [request]);

  // Fenster wird breiter oder schmaler (iPad drehen, Fenster ziehen): Knopf bzw. Zeiger liegen dann woanders – das Menü schließt
  // wie ein Kontextmenü des Systems. Nur die Breite: die Höhe ändert sich auch mit der Bildschirmtastatur (Titel war fokussiert).
  const lastWidth = useRef(width);
  useEffect(() => {
    if (lastWidth.current === width) return;
    lastWidth.current = width;
    if (useItemMenu.getState().request) useItemMenu.getState().hide();
  }, [width]);

  // r12c/p15a (Anf. 6): scrim, Esc layer, menu keys and placement come from the hull (ContextMenu); the focus goes back to the
  // card or the button
  let entries: ContextMenuItem[] = [];
  const touch = isTouchPointer();
  // the content's room under the head bar (r14-mt): the menu after a hold and the sheet „Verschieben nach“ keep the bar free
  const room = { top: safe.top + topbarHeight(touch, phone), free: height };
  if (request && item) {
    const id = item.id;
    const s = () => useAppStore.getState();
    // ruleBefore: Trenner davor (Gruppen Zustand | Woche | Kopien | Löschen); „Löschen“ without a question (G7: a menu deletes
    // with „Rückgängig“, only the details' bin asks)
    const rows: ContextMenuItem[] = [
      // r13-u2: in the calendar „Öffnen“ and the title lead into the panel (the click shows the card); r13-kl1: its symbol shows
      // the side the panel comes from in this view (the device's choice, read as the menu opens – it cannot change while open)
      { Icon: selectionEdgeNow(currentView() ?? 'board') === 'left' ? PanelLeftOpen : PanelRightOpen, label: 'Öffnen', hint: 'Enter', onPress: () => openDetailsFor(id) },
      {
        Icon: Pencil,
        label: 'Titel bearbeiten',
        // r12s/p10 (Robin N024): one click edits the title in the card – the double click marks a word (P10-B4). Sammelrunde Los
        // 1.0.1 (R14-GF17-G6): no hint „Klick“ – a gesture is no key (the hints are set as keys), and the calendar's menu had none
        // for the same row; the shortcuts dialog names the click
        // r13-u4 (U-E8): asked for on purpose – the title writes at once (a pull on its text marks)
        onPress: () => (request.inlineEdit ? useTitleEdit.getState().start(id, false, true) : openDetailsFor(id)),
      },
      // r14-ma1 (E53; Robin N283 „wie heute“, Durchsicht KF row 7): the multiple choice starts with this element – the week board and
      // the phone (the calendar follows in r14-ma2)
      ...chooseMenuRow(id, currentView() === 'board', touch),
      // the same store action as the checkbox and the key D (r12s/p04); an appointment has no „Erledigt“ (r13-u6, U-E10)
      // r13-w2 (W-E11): on a routine's week item with points it names today's check where today is due in its week
      ...(canCheck(item) ? [{ Icon: shownDoneOf(s(), item) ? RotateCcw : Check, label: shownDoneOf(s(), item) ? 'Wieder offen' : 'Erledigt', hint: 'D', onPress: () => void s().toggleItemDone(id) }] : []),
      // r13-u6 (U-E10): „Als Termin“ / „Als Aufgabe“, the same store action as the key K, the details' switch and the detail card
      kindMenuRow(item, 'K'),
      // r13-u11 (U11 requirement 2): „Kategorie ›“ with the column's labels; r14-kf (E32): also without any, its last row „Neue
      // Kategorie …“ opens the details as „Öffnen“ does, with the field ready
      labelMenuRow(item, s().labels, 'label', () => openDetailsFor(id)),
      // r14-mw (E23, E25): one row – the sheet „Verschieben nach“ at the element (E24: the held element's rectangle, after a right
      // click the card's, block's or chip's in the web; at the pointer where none is known)
      moveToRow(id, () => sheetPlaceOf(request, room, menuTarget.el)),
      // r13-w3 (W3 requirement 7): the details at the section „Wiederholen“ (its templates, at a recurrence its editor)
      { key: 'repeat', Icon: Repeat, label: repeatMenuLabel(item), onPress: () => openRepeat(id, () => openDetailsFor(id)) },
      // r13-w4 (W4 requirements 3 and 4): „Diesen Tag auslassen“, „Pausieren …“ / „Fortsetzen“ at a week item of a series
      ...routineMenuRows(item, () => openDetailsFor(id)),
      { Icon: ArrowUp, label: 'Eine Woche früher', onPress: () => void s().nudgeItem(id, 'weekUp') },
      { Icon: ArrowDown, label: 'Eine Woche später', onPress: () => void s().nudgeItem(id, 'weekDown') },
      // r14-gf17 (GF17 requirement 7, K16): the names of the one table, as in the details
      { Icon: Copy, label: ACTION_NAMES.duplicate, hint: `${MOD_KEY}+D`, ruleBefore: true, onPress: () => void duplicateWithEdit(id, 'cell', false) },
      { Icon: CopyPlus, label: ACTION_NAMES.duplicateNextWeek, hint: `${SHIFT_KEY}+D`, onPress: () => void duplicateWithEdit(id, 'nextWeek', false) },
      placeOnCanvasRow('item', id),
      // r13-w4 (W-E6, W-E7): at a week item of a series the menu asks „Nur <Tag> · Ab hier beenden · Ganze Routine“ at the pointer
      {
        Icon: Trash2,
        label: hasRule(item) ? 'Löschen …' : 'Löschen',
        hint: 'Entf',
        danger: true,
        ruleBefore: true,
        onPress: () => (hasRule(item) ? askDeleteItem(id, { rect: request.rect ?? { x: request.x, y: request.y, width: 0, height: 0 }, el: menuTarget.el }) : void s().deleteItem(id)),
      },
    ];
    entries = rows.map((r) => ({ ...r, hint: touch ? undefined : r.hint }));
  }

  // am Zeiger, immer im Bildschirm (die Hülle legt es); r14-mt (E26, E24): nach Halten am Element, unter der Kopfzeile
  const anchor: MenuAnchor | undefined = !request ? undefined : request.rect ? { element: request.rect, room } : { point: request };
  return (
    <ContextMenu
      open={open}
      anchor={anchor}
      onClose={hide}
      label={item ? `Element: ${item.title}` : 'Element'}
      title={item ? <ContextMenuTitle text={item.title} /> : undefined}
      titleHeight={ITEM_TITLE_H}
      width={ITEM_MENU_W}
      entries={entries}
      returnTo={returnTo}
      // r14-mw: the sheet „Verschieben nach“ takes the focus – the menu gives none back to the element
      skipReturn={sheetOpen}
      focusFirst={!request?.rect}
    />
  );
}

/**
 * r14-ma1 (E53): the row „Auswählen“ of the item menu where the view has the multiple choice (`able`) – at a chosen element (the
 * mouse's choice runs on beside the menu) it takes the element out again. No key: the mouse has Strg-click.
 */
function chooseMenuRow(id: string, able: boolean, touch: boolean): ContextMenuItem[] {
  const label = chooseRowName(able, useBoardSelection.getState().chosenSet.has(id));
  return label === null ? [] : [{ key: 'choose', Icon: MousePointer2, label, onPress: () => chooseFromMenu(id, touch) }];
}

/** r14-mw: the sheet „Verschieben nach“ opened from a menu (its focus is the sheet's, not the menu's trigger). */
const sheetOpen = (): boolean => !!useMoveSheet.getState().request;

/**
 * r14-mw (E24): where the sheet „Verschieben nach“ of the item menu stands – at the element: the rectangle a hold reported, else (a
 * right click, web) the element's own; the focus goes back to the element when the sheet closes.
 */
function sheetPlaceOf(request: ItemMenuRequest, room: ElementRoom, el: HTMLElement | null): MoveSheetPlace {
  if (request.rect) return { anchor: { element: request.rect, room }, returnTo: el };
  const r = el?.isConnected !== false ? el?.getBoundingClientRect?.() : undefined;
  if (r && r.width > 0) return { anchor: { element: { x: r.left, y: r.top, width: r.width, height: r.height }, room }, returnTo: el };
  return { anchor: { point: { x: request.x, y: request.y } }, returnTo: el };
}

/** Head of the item menu (one eyebrow line). */
const ITEM_TITLE_H = 26;
/** Head of the column menu (color square and name). */
const COLUMN_TITLE_H = 28;

/** The symbols of the column menu's rows (the parts' as under the heads in the edit mode, HeadSlotsRow) and their key hints. */
const COLUMN_ROWS: Record<ColumnMenuRow, { Icon: MenuIcon; hint?: string }> = {
  rename: { Icon: Pencil },
  hide: { Icon: EyeOff, hint: 'H' },
  slots: { Icon: LayoutList },
  labels: { Icon: Tag },
  edit: { Icon: Columns3Cog },
  manage: { Icon: SlidersHorizontal },
};

/**
 * Kontextmenü eines Spaltenkopfs (Rechtsklick im Board, am Touch langes Halten; am Handy Halten am Spaltentitel): Umbenennen, Spalte
 * ausblenden · Fächer bearbeiten, Kategorien bearbeiten · Spalten bearbeiten (nur am Board), Spalten verwalten (core
 * columnMenuLines). Vorher blendete der Rechtsklick sofort aus – ein Fehlklick ließ eine Spalte verschwinden, ohne dass klar war, wo
 * sie hin ist.
 * r14-kg1 (Auftrag runde14-1.1-marke-2 Paket KG1, ME15; Robin N319 „krasser Unterschied zwischen Handy und normal“): „Fächer
 * bearbeiten“ and „Kategorien bearbeiten“ open the column's window – the details' links are gone (N314). This host owns it
 * (useColumnPartWindow; one window of a column at a time, the edit mode's closes it and the other way round): from 768 px under the
 * column head (its rectangle, columnHeadViews), on the phone the sheet from below. The edit mode stays off. The window opens only
 * once the menu is gone (natively one frame later: two modals at once fail on iOS); a view switch closes it (transient layer), it
 * goes with its column, and the focus goes back where it was before the menu (web).
 */
export function ColumnMenuHost() {
  const theme = useTheme();
  // r14-fo (E11): the board's matrix (with its edit mode) only outside the phone's operation
  const phone = usePhoneLayout();
  const request = useColumnMenu((s) => s.request);
  const hide = useColumnMenu((s) => s.hide);
  const column = useAppStore((s) => (request ? s.columns.find((c) => c.id === request.columnId) : undefined));
  const open = !!request && !!column;

  // r14-kg1: the window of a part – under the head from 768 px, else the sheet
  const parts = useColumnPartWindow((head, vh, done) => {
    if (phone || !head) return done(PART_SHEET);
    measureView(head, (rect) => done({ kind: 'anchor', anchor: rect }));
  }, phone);
  // what had the focus before the menu (web): the window hands it back there
  const before = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open && Platform.OS === 'web' && typeof document !== 'undefined') before.current = document.activeElement as HTMLElement | null;
  }, [open]);
  // the part chosen in the menu, shown once the menu is gone
  const [asked, setAsked] = useState<{ part: ColumnPart; columnId: Id } | null>(null);
  const show = parts.show;
  useEffect(() => {
    if (!asked || open) return;
    const go = () => {
      setAsked(null);
      show(asked.part, asked.columnId, () => columnHeadView(asked.columnId), before.current);
    };
    if (Platform.OS === 'web') return go();
    const raf = requestAnimationFrame(go);
    return () => cancelAnimationFrame(raf);
  }, [asked, open, show]);
  const windowOpen = !!parts.open;
  const closeWindow = parts.close;
  useEffect(() => (windowOpen ? registerTransientLayer(closeWindow) : undefined), [windowOpen, closeWindow]);

  // Fokus kehrt nach dem Schließen zurück; führt „Spalten verwalten“ in die Einstellungen, liegt die Ansicht dann verborgen
  // (nicht fokussierbar) darunter – die Rückgabe läuft ins Leere, der Fokus bleibt in den Einstellungen (Hülle: ContextMenu)
  const s = () => useAppStore.getState();
  const act = (key: ColumnMenuRow, id: Id): (() => void) => {
    switch (key) {
      case 'rename':
        return () => useColumnEdit.getState().start(id);
      case 'hide':
        return () => void s().toggleHiddenColumn(id);
      case 'slots':
      case 'labels':
        return () => setAsked({ part: key, columnId: id });
      // board (≥ 768 px): the edit mode with its "+" fields is the one way to add a column there (r12s/p06); the phone has none
      case 'edit':
        return () => useColumnsEditor.getState().setActive(true);
      // r14-gf17 (GF17 requirement 2, Navigation N9): the settings open at their section „Spalten“
      case 'manage':
        return () => router.push(settingsHref(SETTINGS_SECTIONS.columns));
    }
  };
  // r14-bg (E31, R14-GF17-G6): no hint „Doppelklick“ – a menu's hint names a key, never a gesture (the shortcuts dialog names the
  // double click under „Mit der Maus“)
  const entries: ContextMenuItem[] = column
    ? columnMenuLines(!phone).map((line) => {
        const row = COLUMN_ROWS[line.key];
        return { key: line.key, Icon: row.Icon, label: line.label, hint: row.hint, ruleBefore: line.ruleBefore, onPress: act(line.key, column.id) };
      })
    : [];

  return (
    <>
      <ContextMenu
        open={open}
        anchor={request ? { point: request } : undefined}
        onClose={hide}
        label={column ? `Spalte: ${column.name}` : 'Spalte'}
        title={column ? <ContextMenuTitle text={column.name} swatch={theme.cat(column.colorKey)} /> : undefined}
        titleHeight={COLUMN_TITLE_H}
        width={MENU_W}
        entries={entries}
        // the window takes the focus and hands it back itself
        skipReturn={() => asked !== null}
      />
      {parts.node}
    </>
  );
}
