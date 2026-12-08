// The card menu of the pinboard (r12c/p17b requirement 6 „Kartenmenü überall erreichbar“), mounted once at the app root like the
// item menu: opened by the „⋯“ of the chosen card, a right click, at the touch by holding a card (r14-pt, E26), Umschalt+F10 and
// the context-menu key, the „⋯“ in the head of the details (overlay and panel) and in the routes doc/[id] and item/[id] opened from
// the pinboard. Its rows: Bearbeiten, Öffnen, Duplizieren (note and document), Auf Pinnwand kopieren …, Auf Pinnwand verschieben …
// (r14-pt, E61: every kind), Nach vorn, Nach hinten, Einklappen/Ausklappen, Farbe (note, 8 tones), Ganz zeigen/Vorschau (document),
// Größe ändern (phone), Mehrere auswählen (touch), In Dateien öffnen, Von der Pinnwand entfernen (Entf; the document stays – the toast says so, with undo), Dokument löschen … (the one deletion rule of 16a, here always with
// the question and its numbers) and for an item card the item menu of Paket 18 – since r14-mf (E23) no submenu „Element …“ but its
// rows under the head „Element“ (elementMenuRows). Several chosen cards: the rows that act on all of them; exactly two (r13-gk4,
// SPEZ §6.4) also „Verbinden“. r14-mf (E24): from the card's „⋯“ the menu stands under, over or beside the card, never on it.
// r12c/p17c: a note card offers „Als Aufgabe anlegen …“ (the visible columns, the current week; one undo entry, noteAsTask), and
// „Öffnen“ of an item card switches to the board with the item chosen (goToItem; on the phone its route, as a tap there).
// r13-u3 (U-E4): from 768 px „Details“ (key I) opens the details panel – a tap chooses without it; „Öffnen“ stays for an item card
// (the board) and on the phone (the route). Requirement 3: the same host shows the small window at an item card (`from: 'fields'`,
// opened by the field chip above the chosen card, CanvasCardControls): Erledigt, Woche, Tag, Zeitbereich, Spalte – the building
// blocks of „Verschieben nach …“ (moveGroups, weekRows), each with its value – the item's documents (each put beside the
// card on this pinboard, placeDocumentBeside), „Neues Dokument“ (beside the card, written there; R13-U3-B9) and „Alle Details“.
// r14-gf17 (GF17 requirement 1, Überläufe Fund 6): every current value (week, day, time range, column, documents, the week of „Als
// Aufgabe anlegen …“, a connection's label) is the row's `value` (core/domain/menuText cardFieldValues) – it gives way and ends in
// „…“, the row's name stands whole; `hint` names keys only.

import { ArrowDownToLine, ArrowUpToLine, CalendarDays, Check, Clock, Columns3, Copy, ExternalLink, FilePlus, FileText, FoldVertical, ListTodo, Maximize2, Minimize2, MousePointer2, MoveRight, Palette, PanelLeftOpen, PanelRightOpen, Pencil, Scaling, Spline, Trash2, UnfoldVertical, Waypoints, X } from 'lucide-react-native';
import { useMemo } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

import { cardTarget, isDocCard } from '@/core/canvas/cardRules';
import type { TransferMode } from '@/core/canvas/transfer';
import { weekLabel } from '@/core/domain/isoWeek';
import { canCheck } from '@/core/domain/itemKind';
import { ACTION_NAMES, cardFieldValues } from '@/core/domain/menuText';
import { OPEN_IN_LIBRARY } from '@/core/domain/viewNames';
import { byOrderThenId } from '@/core/domain/order';
import { edgeAccessibleName } from '@/core/canvas/edges';
import { CATEGORY_COLOR_KEYS, type CanvasCard, type CanvasEdge, type Id } from '@/core/domain/types';
import type { ElementRoom } from '@/core/layout/menuPlacement';
import type { MoveSheetAnchor } from '@/core/layout/moveSheet';
import { topbarHeight } from '@/core/layout/topbarFit';
import { kindMenuRow } from '@/ui/app/kindMenu';
import { type MoveSheetPlace, moveGroups, swatchIcon, weekRows } from '@/ui/app/moveMenu';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { goToItem } from '@/ui/app/viewScene';
import { VIEW_PATH } from '@/ui/app/views';
import { ContextMenu, type ContextMenuEntry, type ContextMenuItem, ContextMenuTitle, type MenuAnchor, menuGroupHead, type SubmenuRow } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { MOD_KEY } from '@/ui/common/platformProps';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { deleteByRule, mayAddDocument, openInLibrary } from '@/ui/library/libraryActions';
import { useAppStore } from '@/ui/state/appStore';
import { useMoveSheet } from '@/ui/state/itemUi';
import { useSelectionEdge } from '@/ui/state/panelSidePref';
import { shownDoneOf } from '@/ui/state/routineView';
import { labelMenuRow } from '@/ui/app/labelMenu';
import { CATEGORY } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';
import { useShallow } from 'zustand/react/shallow';

import { imageTitle } from './CanvasCardFace';
import { cardTitleOf, chooseEdge, connectCards, doubleAction, duplicateChosen, newDocumentBeside, noteAsTask, openCanvasPanel, placeDocumentBeside, removeFromCanvas, startConnecting } from './canvasActions';
import { CanvasEdgeMenuHost } from './CanvasEdgeChoice';
import { CanvasTransferHost } from './CanvasTransferSheet';
import { elementMenuRows } from './elementMenuRows';
import { useCanvasUi } from './canvasUi';
import { cardRoute, findCanvasCard, targetThere } from './cardRoute';
import { router } from 'expo-router';

const MENU_W = 288;
const TITLE_H = 26;
const NO_CARDS: CanvasCard[] = [];
const NO_IDS: Id[] = [];
const NO_EDGES: CanvasEdge[] = [];

export function CanvasCardMenuHost() {
  const theme = useTheme();
  const request = useCanvasUi((s) => s.menu);
  const hide = useCanvasUi((s) => s.hideMenu);
  const shownWhole = useCanvasUi((s) => s.shownWhole);
  const cards = useAppStore(useShallow((s) => (request ? request.cardIds.map((id) => findCanvasCard(s.canvasCards, id)).filter((c): c is CanvasCard => !!c) : NO_CARDS)));
  const one = cards.length === 1 ? cards[0] : undefined;
  const meta = useAppStore((s) => (one && isDocCard(one.kind) ? s.docIndex.get(one.refId) : undefined));
  // r13-s6: an image card's description (its title in the menu)
  const imageName = useAppStore((s) => (one && one.kind === 'image' ? imageTitle(s.assets.get(one.refId)) : undefined));
  const item = useAppStore((s) => (one && one.kind === 'item' ? s.items[one.refId] : undefined));
  // the columns for „Verschieben nach …“ (item card) and „Als Aufgabe anlegen …“ (note card)
  const wantsColumns = !!item || one?.kind === 'note';
  const columns = useAppStore((s) => (wantsColumns ? s.columns : undefined));
  const timeRanges = useAppStore((s) => (item ? s.timeRanges : undefined));
  const hiddenColumnIds = useAppStore((s) => (wantsColumns ? s.settings.hiddenColumnIds : undefined));
  const currentWeek = useAppStore((s) => s.currentWeek);
  // requirement 3: the item's documents in its window
  const fields = request?.from === 'fields';
  const docIds = useAppStore(useShallow((s) => (fields && item ? (s.docLinks.get(item.id) ?? []).map((l) => l.documentId) : NO_IDS)));
  const touch = isTouchPointer();
  // r14-fo (E11): the phone's operation also across below 500 px high
  const phone = usePhoneLayout();
  // r13-kl1 (requirement 7): „Details“ shows the side the panel comes from (the device's choice, right by default)
  const DetailsIcon = useSelectionEdge('canvas') === 'left' ? PanelLeftOpen : PanelRightOpen;
  // r13-z0: the connections of the one card („Verbindungen (n) ›“)
  const cardEdges = useAppStore(useShallow((s) => (one && !fields ? [...(s.canvasEdges.get(one.canvasId)?.values() ?? [])].filter((e) => e.fromCardId === one.id || e.toCardId === one.id) : NO_EDGES)));
  // r14-mw (E24): the content's room under the head bar – where the sheet „Verschieben nach“ may stand beside a card
  const safe = useSafeInsets();
  const { height: windowHeight } = useWindowDimensions();
  const roomTop = safe.top + topbarHeight(touch, phone);
  const room = useMemo(() => ({ top: roomTop, free: windowHeight }), [roomTop, windowHeight]);

  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!request || cards.length === 0) return [];
    const ids = cards.map((c) => c.id);
    const s = () => useAppStore.getState();
    const fromCard = request.from === 'card';
    const allCollapsed = cards.every((c) => c.collapsed);
    if (fields) {
      if (!one || !item || !columns || !timeRanges || !hiddenColumnIds) return [];
      const g = moveGroups({ item, columns, hiddenColumnIds, timeRanges, cat: theme.cat, touch });
      const column = columns.find((c) => c.id === item.columnId);
      const range = item.timeRangeId ? timeRanges.find((r) => r.id === item.timeRangeId) : undefined;
      // r14-gf17 (GF17 requirement 1): each row's current value as its `value` – it gives way, the row's name stands whole
      const v = cardFieldValues({ week: item.week, date: item.date, rangeName: range?.name, columnName: column?.name, docs: docIds.length });
      const index = s().docIndex;
      const docRows: SubmenuRow[] = docIds.map((docId) => ({ key: `f-doc-${docId}`, Icon: FileText, label: index.get(docId)?.title || 'Ohne Titel', accessibilityLabel: `${index.get(docId)?.title || 'Ohne Titel'} neben die Karte legen`, onPress: () => void placeDocumentBeside(one.id, docId) }));
      // R13-U3-B9: a new document of the item, beside the card and written there at once
      const newDoc: SubmenuRow = { key: 'f-doc-new', Icon: FilePlus, label: 'Neues Dokument', accessibilityLabel: 'Neues Dokument neben der Karte', ruleBefore: docRows.length > 0, onPress: () => void (mayAddDocument(item.id) && newDocumentBeside(one.id)) };
      return [
        // r13-u6 (U-E10): an appointment has no „Erledigt“; „Als Termin“ / „Als Aufgabe“ beside it (one store action with K)
        ...(canCheck(item) ? [{ key: 'f-done', Icon: Check, label: 'Erledigt', checked: shownDoneOf(s(), item), onPress: () => void s().toggleItemDone(item.id) }] : []),
        kindMenuRow(item, undefined, 'f-kind'),
        // r13-u11: „Kategorie ›“; r14-kf (E32): also where the item's column has no labels – „Neue Kategorie …“ opens the card's
        // details with the field ready
        labelMenuRow(item, s().labels, 'f-label', () => void openCanvasPanel(one.id)),
        { key: 'f-week', Icon: CalendarDays, label: 'Woche', value: v.week, ruleBefore: true, submenu: weekRows(item) },
        { key: 'f-day', Icon: CalendarDays, label: 'Tag', value: v.day, submenu: g.dayRows },
        g.hasDay
          ? { key: 'f-range', Icon: Clock, label: 'Zeitbereich', value: v.range, submenu: g.rangeRows }
          : { key: 'f-range', Icon: Clock, label: 'Zeitbereich', value: v.range, accessibilityLabel: 'Zeitbereich – erst einen Tag wählen' },
        { key: 'f-column', Icon: Columns3, label: 'Spalte', value: v.column, submenu: g.columnRows },
        { key: 'f-docs', Icon: FileText, label: 'Dokumente', value: v.docs, ruleBefore: true, accessibilityLabel: docRows.length ? undefined : 'Dokumente – noch keine', submenu: [...docRows, newDoc] },
        { key: 'f-details', Icon: DetailsIcon, label: 'Alle Details', hint: touch ? undefined : 'I', onPress: () => void openCanvasPanel(one.id) },
      ];
    }
    const rows: ContextMenuEntry[] = [];
    // an image card has nothing to write in place; its description is edited in its details („Öffnen“)
    if (one && fromCard && one.kind !== 'image') rows.push({ key: 'edit', Icon: Pencil, label: 'Bearbeiten', hint: touch ? undefined : 'Enter', onPress: () => doubleAction(one.id) });
    if (one && fromCard) {
      // below 768 px every kind opens as its route (R13-S6-B8: an image as image/[id]); requirement 3 (17b): an item card opens
      // its item on the board, chosen there
      if (phone || one.kind === 'item') {
        rows.push({
          key: 'open',
          Icon: phone ? PanelRightOpen : ExternalLink,
          label: 'Öffnen',
          onPress: () => {
            if (!phone) {
              goToItem(one.refId);
              return;
            }
            const route = cardRoute(one.id);
            if (route) router.push(route);
          },
        });
      }
      // r13-u3 (U-E4): from 768 px the details panel only on request – here or with the key I; it opens at its side (r13-kl1)
      if (!phone) rows.push({ key: 'details', Icon: DetailsIcon, label: 'Details', hint: touch ? undefined : 'I', onPress: () => void openCanvasPanel(one.id) });
    }
    if (one?.kind === 'item' && item) {
      // the card's details: the panel here, the card's route at the phone
      const openCard = () => {
        if (!phone) return void openCanvasPanel(one.id);
        const route = cardRoute(one.id);
        if (route) router.push(route);
      };
      // r14-mf (E23, Robin N222 „So kleine Menüs dann verschachtelt“): the item's rows stand in the card menu under the head
      // „Element“ – no level „Element …“ any more, same rows in the same order. Nachbesserung (R14-MF-G3, the mock-up): the group
      // right after „Details“, the element's own actions first; the rows after it keep their order (the next rule ends the group).
      // r14-mw (E24, E25): „Verschieben nach …“ opens the sheet at the card – the menu's own place at the card (its „⋯“, its list
      // row), else the card where it is in view (a right click, the details' head), else under the button or at the point
      rows.push(menuGroupHead('element', 'Element'), ...elementMenuRows(item, () => canvasSheetPlace(one.id, request.anchor, request.from, room), openCard));
    }
    if (one) {
      // r13-z0 (Z-E3, Z-E4): „Verbinden mit …“ starts the target mode (on the phone the only way); „Verbindungen (n) ›“ lists the
      // card's connections – a row chooses one (its menu, Entf and the label by keys: the way without pointing, WCAG 2.5.7)
      rows.push({
        key: 'connect',
        Icon: Spline,
        label: 'Verbinden mit …',
        ruleBefore: rows.length > 0,
        onPress: () => {
          startConnecting(one.id);
          // the phone: from the card's route back to the pinboard, where a tap on the target connects
          if (phone && request.from === 'details') {
            if (router.canGoBack()) router.back();
            else router.replace(VIEW_PATH.canvas);
          }
        },
      });
      if (cardEdges.length > 0) {
        const s0 = s();
        rows.push({
          key: 'edges',
          Icon: Waypoints,
          label: `Verbindungen (${cardEdges.length})`,
          submenu: cardEdges.map((e) => {
            const out = e.fromCardId === one.id;
            const other = cardTitleOf(s0, out ? e.toCardId : e.fromCardId);
            const arrow = e.ends === 'both' ? '↔' : e.ends === 'none' ? '—' : out ? '→' : '←';
            return { key: `edge-${e.id}`, Icon: Waypoints, label: `${arrow} ${other}`, value: e.label, accessibilityLabel: edgeAccessibleName(cardTitleOf(s0, e.fromCardId), cardTitleOf(s0, e.toCardId), e.label), onPress: () => chooseEdge(e.id) };
          }),
        });
      }
    }
    // r13-gk4 (SPEZ §6.4, Vorbild Freeform): exactly two chosen cards – „Verbinden“ joins them, from the first chosen to the second
    if (cards.length === 2 && fromCard) {
      const [a, b] = cards;
      rows.push({ key: 'connect-two', Icon: Spline, label: 'Verbinden', accessibilityLabel: `Verbinden: „${cardTitleOf(s(), a.id)}“ mit „${cardTitleOf(s(), b.id)}“`, onPress: () => void connectCards(a.id, b.id) });
    }
    if (one?.kind === 'note' && meta && columns && hiddenColumnIds) {
      const empty = !meta.ownTitle.trim() && !meta.preview;
      const hidden = new Set(hiddenColumnIds);
      const week = weekLabel(currentWeek);
      rows.push(
        empty
          ? { key: 'as-task', Icon: ListTodo, label: 'Als Aufgabe anlegen …', value: 'leer', accessibilityLabel: 'Als Aufgabe anlegen – die Notiz ist leer', ruleBefore: rows.length > 0 }
          : {
              key: 'as-task',
              Icon: ListTodo,
              label: 'Als Aufgabe anlegen …',
              // the week once on the row (the columns' names keep their room in the submenu); r14-gf17: a value, not a hint
              value: week,
              ruleBefore: rows.length > 0,
              submenu: [...columns]
                .sort(byOrderThenId)
                .filter((c) => !hidden.has(c.id))
                .map((c) => ({ key: `as-task-${c.id}`, Icon: swatchIcon(theme.cat(c.colorKey)), label: c.name, accessibilityLabel: `${c.name}, ${week}`, onPress: () => void noteAsTask(one.id, c.id) })),
            },
      );
    }
    const docCards = cards.filter((c) => isDocCard(c.kind));
    if (docCards.length > 0) rows.push({ key: 'duplicate', Icon: Copy, label: ACTION_NAMES.duplicate, hint: touch ? undefined : `${MOD_KEY}+D`, ruleBefore: rows.length > 0 && rows[rows.length - 1]?.key !== 'as-task', onPress: () => void duplicateChosen(docCards.map((c) => c.id)) });
    // r14-pt (E61): every kind and a choice of several, onto another pinboard – the sheet with the pinboards opens in the menu's place
    const transfer = (mode: TransferMode) => useCanvasUi.getState().showTransfer({ cardIds: ids, mode, ...transferPlace(ids, request.anchor, request.from, room) });
    const transfers = cards.some((c) => targetThere(cardTarget(c.kind), c.refId));
    if (transfers) {
      rows.push({ key: 'copy-to', Icon: PinboardIcon, label: ACTION_NAMES.copyToCanvas, ruleBefore: docCards.length === 0 && rows.length > 0, onPress: () => transfer('copy') });
      rows.push({ key: 'move-to', Icon: MoveRight, label: ACTION_NAMES.moveToCanvas, onPress: () => transfer('move') });
    }
    rows.push({ key: 'front', Icon: ArrowUpToLine, label: 'Nach vorn', ruleBefore: !transfers && docCards.length === 0 && rows.length > 0, onPress: () => void s().bringToFront(ids) });
    rows.push({ key: 'back', Icon: ArrowDownToLine, label: 'Nach hinten', onPress: () => void s().sendToBack(ids) });
    rows.push({ key: 'collapse', Icon: allCollapsed ? UnfoldVertical : FoldVertical, label: allCollapsed ? 'Ausklappen' : 'Einklappen', onPress: () => void s().setCardCollapsed(ids, !allCollapsed) });
    if (one?.kind === 'note' && meta) {
      rows.push({
        key: 'color',
        Icon: Palette,
        label: 'Farbe',
        submenu: [
          { key: 'color-none', Icon: X, label: 'Keine', checked: !meta.colorKey, onPress: () => void s().setDocumentColor(one.refId, undefined) },
          ...CATEGORY_COLOR_KEYS.map((k) => ({ key: `color-${k}`, Icon: Palette, label: CATEGORY[k].label, checked: meta.colorKey === k, onPress: () => void s().setDocumentColor(one.refId, k) })),
        ],
      });
    }
    if (one?.kind === 'document') {
      const whole = shownWhole.has(one.id);
      rows.push({ key: 'whole', Icon: whole ? Minimize2 : Maximize2, label: whole ? 'Vorschau' : 'Ganz zeigen', onPress: () => useCanvasUi.getState().toggleWhole(one.id) });
    }
    if (one && phone) rows.push({ key: 'size', Icon: Scaling, label: 'Größe ändern', onPress: () => {
      const ui = useCanvasUi.getState();
      ui.setSizing(one.id);
      ui.select([one.id]);
    } });
    if (one && touch && !phone) rows.push({ key: 'multi', Icon: MousePointer2, label: 'Mehrere auswählen', onPress: () => {
      const ui = useCanvasUi.getState();
      ui.setSelectMode(true);
      ui.select([one.id]);
    } });
    if (one && isDocCard(one.kind)) rows.push({ key: 'files', Icon: ExternalLink, label: OPEN_IN_LIBRARY, ruleBefore: true, onPress: () => openInLibrary(one.refId) });
    const remove: ContextMenuItem = { key: 'remove', Icon: Trash2, label: 'Von der Pinnwand entfernen', hint: touch ? undefined : 'Entf', ruleBefore: !(one && isDocCard(one.kind)), onPress: () => void removeFromCanvas(ids) };
    rows.push(remove);
    if (one && isDocCard(one.kind) && meta) rows.push({ key: 'delete', Icon: Trash2, label: one.kind === 'note' ? 'Notiz löschen …' : 'Dokument löschen …', danger: true, onPress: () => deleteByRule(one.refId, request.anchor) });
    return rows;
  }, [request, cards, one, meta, item, columns, timeRanges, hiddenColumnIds, currentWeek, shownWhole, touch, phone, theme, fields, docIds, cardEdges, DetailsIcon, room]);

  const title = one ? (one.kind === 'item' ? item?.title : one.kind === 'image' ? imageName : meta?.title) : cards.length > 1 ? `${cards.length} Karten` : undefined;
  return (
    <>
      <ContextMenu
        open={!!request && cards.length > 0}
        anchor={request?.anchor}
        onClose={hide}
        label={fields ? `Felder: ${title ?? ''}` : title ? `Karte: ${title}` : 'Karte'}
        title={title ? <ContextMenuTitle text={title} /> : undefined}
        titleHeight={title ? TITLE_H : 0}
        width={MENU_W}
        entries={entries}
        // r14-mw: the sheet „Verschieben nach“ takes the focus – the menu gives none back to its button
        skipReturn={sheetOpen}
        // r14-pt (E26): a finger's hold opened it – no row is focused
        focusFirst={!request?.held}
      />
      {/* r13-z0: the connection menu, mounted with the card menu; r14-pt: the sheet with the pinboards */}
      <CanvasEdgeMenuHost />
      <CanvasTransferHost />
    </>
  );
}

/** r14-mw: the sheet „Verschieben nach“ opened from the menu (its focus is the sheet's); r14-pt: the sheet with the pinboards as well. */
const sheetOpen = (): boolean => !!useMoveSheet.getState().request || !!useCanvasUi.getState().transfer;

/** r14-pt (E61): where the sheet with the pinboards opens – one card: as „Verschieben nach“ (E24); several: where their menu stood. */
function transferPlace(ids: readonly Id[], anchor: MenuAnchor, from: string | undefined, room: ElementRoom): { anchor: MoveSheetAnchor; returnTo?: HTMLElement | null } {
  const own: MoveSheetAnchor = 'element' in anchor ? { element: anchor.element, room: anchor.room ?? room } : 'button' in anchor ? { button: anchor.button } : { point: anchor.point };
  if (ids.length !== 1) return { anchor: own };
  const place = canvasSheetPlace(ids[0], anchor, from, room);
  return { anchor: place.anchor ?? own, returnTo: place.returnTo };
}

/** Web: a card's element in the shown pinboard where it is wholly in the window, else null. */
function cardInView(cardId: Id): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-canvascard="${cardId}"]`);
  const r = el?.getBoundingClientRect();
  if (!el || !r || r.width <= 0 || r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) return null;
  return el;
}

/**
 * r14-mw (E24): where the sheet „Verschieben nach“ of an element card opens – the menu's own anchor at the card (its „⋯“, its list
 * row: the card with its ring and button); from a right click or the details' head the card where it is in view (its room under the
 * head bar), else under the button or at the point as the menu stood. The focus goes back to the card's „⋯“ (or the head's).
 */
function canvasSheetPlace(cardId: Id, anchor: MenuAnchor, from: string | undefined, room: ElementRoom): MoveSheetPlace {
  const web = Platform.OS === 'web' && typeof document !== 'undefined';
  const button = web ? document.querySelector<HTMLElement>(from === 'details' ? '[data-detailshead] [aria-label="Kartenmenü"]' : `[data-tabscene="active"] [data-cardmenu="${cardId}"] [role="button"]`) : null;
  if ('element' in anchor) return { anchor: { element: anchor.element, room: anchor.room ?? room }, returnTo: button };
  const card = cardInView(cardId);
  const r = card?.getBoundingClientRect();
  if (r) return { anchor: { element: { x: r.left, y: r.top, width: r.width, height: r.height }, room }, returnTo: button ?? card };
  return { anchor: 'button' in anchor ? { button: anchor.button } : anchor, returnTo: button };
}

/** Opens the card menu under a button (the details' head, a route's head): the rows for the card's target, no „Bearbeiten“. */
export function openCardMenuBelow(cardId: Id, anchor: { x: number; y: number; width: number; height: number }): void {
  useCanvasUi.getState().showMenu({ cardIds: [cardId], anchor: { button: anchor }, from: 'details' });
}
