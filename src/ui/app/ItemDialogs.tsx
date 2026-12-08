// The small dialogs around one item, mounted once at the app root like the item menu (_layout.tsx):
// - „Andere …“ of „Verschieben nach … › Woche“ (r12c/p18, Konzept §9; since r12fs/fs8 also of the details' week list): since
//   r13-g28 (G28-E2, V431) the date picker in week mode instead of the two number fields „KW“ and „Jahr“ – typed („46“, „kw 7
//   2027“, „15.11.“) or picked in the month; a number the year does not have is named, never bent into another week.
// - the question before a time range that holds items goes (V068): „3 Elemente verlieren den Zeitbereich und bleiben am Tag“. A range
//   without items goes at once as before (the toast offers „Rückgängig“ either way).
// - r12fs/fs8: the question of the details' bin „„<Titel>“ löschen?“ (Robin N056 point 11); since r13-u4 (U-E9) also of Entf and
//   Rücktaste on a card or block, at that element – there a second Entf confirms. r14-ru (E30, Robin N237): the bin of a single
//   item no longer asks (askDeleteItem deletes with „Rückgängig“); it asks only at a week item of a series.
//   r13-w4 (W-E6): at a week item of a series it asks „Nur <Tag> · Ab hier beenden · Ganze Routine“ (deleteChoices) – bin, menu
//   and Entf alike; and the menu of one day of a routine (RoutineDayMenuHost).
//   r13-u12 (U-E9, U12 requirement 4): for the chosen cards of the multiple choice once „3 Elemente löschen?“ (the bar's „Löschen“
//   and Entf) – a routine's week item for its week only, never the three ways; „Andere …“ of the bar's week list moves them all.
// All over a scrim: Esc (the topmost layer, D18) and a tap beside close them, the focus goes to the first field or – for a
// question – to „Abbrechen“, the safe choice. The questions are the one ConfirmDialog (G7).

import { useMemo } from 'react';

import { canvasCardId } from '@/core/canvas/cardRules';
import { type PickValue, quickChoices } from '@/core/domain/datePick';
import { deleteItemPrompt } from '@/core/domain/itemActions';
import { deletedManyLabel, deleteManyPrompt, deleteManyTitle } from '@/core/domain/multiSelect';
import { weekLabel, weekParts } from '@/core/domain/isoWeek';
import { rangeRemovalHint } from '@/core/domain/timeRangeEdit';
import type { Id } from '@/core/domain/types';
import { haptics } from '@/platform/haptics';
import { ConfirmDialog } from '@/ui/common/ConfirmDialog';
import { DatePicker } from '@/ui/common/DatePicker';
import { DatePickerLayer } from '@/ui/common/DatePickerLayer';
import { isTouchPointer } from '@/ui/common/IconButton';
import { focusNeighbourAfterDelete } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { useItemDeleteAsk, useMoveWeekAsk, useRangeRemoveAsk } from '@/ui/state/itemUi';
import { deleteChoices } from '@/ui/state/recurrenceCommands';

import { RecurrenceAskHost } from './RecurrenceAsk';
import { RoutineDayMenuHost } from './RoutineDayMenu';

/** The title of „Andere …“ – the dialog's heading and its accessible name. */
const MOVE_WEEK_TITLE = 'Verschieben nach Woche';

/**
 * „Verschieben nach … › Woche › Andere …“ (r13-g28, G28-E2; V431): the date picker in week mode as a dialog without a trigger –
 * centred from 768 px, a sheet below –, its title and the line „Jetzt in KW 41 2026. Wochentag und Uhrzeit bleiben.“ („3 Elemente.
 * …“ for the bar's choice), the text field („46“, „kw 7 2027“, „15.11.“; an error such as „2027 hat die Kalenderwochen 1 bis 52.“
 * stays in the preview and moves nothing), the quick choices of a week and the month by weeks. One press on a week – or Enter on a
 * valid preview – moves and closes: one moveItem (the bar: one moveItems for all, then the choice goes), the same store actions as
 * the menu's list, so routines and compartments behave as there (a routine's week item with points stays, with its toast). Esc,
 * „Abbrechen“ and a press beside close without a change; the focus goes back to what opened the menu.
 */
function MoveWeekDialog() {
  const itemId = useMoveWeekAsk((s) => s.itemId);
  const ids = useMoveWeekAsk((s) => s.ids);
  const returnTo = useMoveWeekAsk((s) => s.returnTo);
  const close = useMoveWeekAsk((s) => s.close);
  const item = useAppStore((s) => (itemId ? s.items[itemId] : undefined));
  const today = useAppStore((s) => s.today);
  // the bar's cards: the week they all share is the picked one (none when they lie in several weeks)
  const shared = useAppStore((s) => {
    if (!ids || ids.length < 2) return undefined;
    const weeks = new Set(ids.flatMap((id) => (s.items[id] ? [s.items[id].week] : [])));
    return weeks.size === 1 ? [...weeks][0] : undefined;
  });
  const many = ids && ids.length > 1 ? ids : undefined;
  const quick = useMemo(() => quickChoices('week', { today }).map((c) => c.label), [today]);
  if (!item) return null;
  const pick = (v: PickValue) => {
    if (!('week' in v)) return;
    close();
    haptics.tick();
    if (many) {
      // the bar's move (r13-u12): all chosen cards, then the choice goes (as after every move of the bar)
      void useAppStore.getState().moveItems(many, { kind: 'week', week: v.week });
      useBoardSelection.getState().clear();
    } else void useAppStore.getState().moveItem(item.id, { kind: 'week', week: v.week });
  };
  const text = many ? `${many.length} Elemente. Wochentag und Uhrzeit bleiben.` : `Jetzt in ${weekLabel(item.week)} ${weekParts(item.week).year}. Wochentag und Uhrzeit bleiben.`;
  return (
    <DatePickerLayer
      title={MOVE_WEEK_TITLE}
      label={MOVE_WEEK_TITLE}
      dialog={{ title: MOVE_WEEK_TITLE, text }}
      onClose={close}
      returnTo={returnTo ?? null}
      quick={quick}
      focusTo={isTouchPointer() ? 'day' : 'field'}
    >
      <DatePicker mode="week" quick="week" today={today} week={many ? shared : item.week} onPick={pick} onClose={close} />
    </DatePickerLayer>
  );
}

/** The question before a time range with items is deleted (V068; since r12fs/fs8 through the one ConfirmDialog). */
function RangeRemoveQuestion() {
  const ask = useRangeRemoveAsk((s) => s.ask);
  const close = useRangeRemoveAsk((s) => s.close);
  const range = useAppStore((s) => (ask ? s.timeRanges.find((t) => t.id === ask.rangeId) : undefined));
  const remove = () => {
    if (!ask || !range) return;
    close();
    const done = useAppStore.getState().deleteTimeRange(range.id);
    if (ask.onDone) void done.then(ask.onDone);
  };
  return (
    <ConfirmDialog
      open={!!ask && !!range}
      title={`Zeitbereich „${range?.name ?? ''}“ löschen?`}
      text={`${ask ? (rangeRemovalHint(ask.count) ?? '') : ''}.`}
      confirmLabel="Löschen"
      onConfirm={remove}
      onCancel={close}
    />
  );
}

/** Pinboards on which the item lies (one card at most per pinboard, CARD_DUPLICATE). */
function pinboardsWith(cards: ReadonlyMap<Id, ReadonlyMap<Id, unknown>>, itemId: Id): number {
  let n = 0;
  for (const [canvasId, list] of cards) if (list.has(canvasCardId(canvasId, 'item', itemId))) n++;
  return n;
}

/**
 * The question of one item (r12fs/fs8 Anf. 2, G7) – Entf and Rücktaste (V331) and, since r14-ru (E30), the bin and the menu only at a
 * week item of a series: „„<Titel>“ löschen?“ under the bin, the second line from
 * the core (deleteItemPrompt: the documents stay in „Editor & Dateien“, the pinboard cards go with it). „Löschen“ deletes with
 * „Rückgängig“ (the item, its document links and its cards), the focus goes to the neighbour's card in the web; the phone's route
 * closes by itself once its item is gone (item/[id].tsx).
 */
function ItemDeleteQuestion() {
  const ask = useItemDeleteAsk((s) => s.ask);
  const close = useItemDeleteAsk((s) => s.close);
  const title = useAppStore((s) => (ask ? s.items[ask.itemId]?.title : undefined));
  const docs = useAppStore((s) => (ask ? (s.docLinks.get(ask.itemId)?.length ?? 0) : 0));
  const cards = useAppStore((s) => (ask ? pinboardsWith(s.canvasCards, ask.itemId) : 0));
  // r13-w4 (W-E6, W4 requirement 5): a week item with its rule asks „Nur <Tag> · Ab hier beenden · Ganze Routine“ – bin, menu and
  // Entf alike; the ways are fixed when the question opens (its rows do not change under the pointer)
  const recurring = useAppStore((s) => (ask ? !!s.items[ask.itemId]?.recurrenceId && s.seriesSections.has(s.items[ask.itemId]!.recurrenceId!) : false));
  const askedId = ask?.itemId;
  const ways = useMemo(() => (askedId && recurring ? deleteChoices(askedId) : undefined), [askedId, recurring]);
  // r13-u12: the question for the chosen cards is ManyDeleteQuestion's
  const many = !!ask?.many;
  const remove = (choice?: string) => {
    if (!ask) return;
    const refocus = focusNeighbourAfterDelete(ask.itemId);
    close();
    const s = useAppStore.getState();
    const way = ways?.choices.find((c) => c.key === choice)?.key;
    void (way ? s.deleteRecurring(ask.itemId, way) : s.deleteItem(ask.itemId)).then(refocus);
  };
  const open = !!ask && !many && title !== undefined;
  return (
    <ConfirmDialog
      // a new question mounts afresh (its own initial choice)
      key={ways ? `w|${askedId}` : 'plain'}
      open={open}
      title={`„${title ?? ''}“ löschen?`}
      text={deleteItemPrompt(docs, cards)}
      confirmLabel="Löschen"
      onConfirm={remove}
      onCancel={close}
      anchor={ask?.anchor ? { button: ask.anchor } : undefined}
      returnTo={ask?.returnTo}
      webData={ways ? { confirm: 'item', confirmways: '1' } : { confirm: 'item' }}
      choices={ways?.choices ?? ask?.choices}
      initialChoice={ways?.initial}
      keyConfirms={!!ask?.byKey}
    />
  );
}

/** Pinboard cards of several items (one card at most per pinboard and item). */
function cardsOf(cards: ReadonlyMap<Id, ReadonlyMap<Id, unknown>>, ids: readonly Id[]): number {
  let n = 0;
  for (const id of ids) n += pinboardsWith(cards, id);
  return n;
}

/**
 * The bar's „Löschen“ and Entf on the multiple choice (r13-u12, U-E9, U12 requirements 4 and 5): ONE question „3 Elemente löschen?“
 * at the button or the card that asked – the second line says what stays (documents), what goes with them (pinboard cards) and that
 * a routine goes for its week only; never the three ways. „Löschen“ deletes all as ONE undo entry (toast with „Rückgängig“), the
 * choice goes; a second Entf confirms the question Entf asked.
 */
function ManyDeleteQuestion() {
  const ask = useItemDeleteAsk((s) => (s.ask?.many ? s.ask : undefined));
  const close = useItemDeleteAsk((s) => s.close);
  const ids = ask?.many;
  // the cards still there (a sync may have taken one meanwhile)
  const present = useAppStore((s) => (ids ? ids.filter((id) => !!s.items[id]).length : 0));
  const docs = useAppStore((s) => (ids ? ids.reduce((n, id) => n + (s.docLinks.get(id)?.length ?? 0), 0) : 0));
  const cards = useAppStore((s) => (ids ? cardsOf(s.canvasCards, ids) : 0));
  const routines = useAppStore((s) => (ids ? ids.filter((id) => !!s.items[id]?.recurrenceId && s.seriesSections.has(s.items[id]!.recurrenceId!)).length : 0));
  const title = useAppStore((s) => (ids && ids.length === 1 ? s.items[ids[0]]?.title : undefined));
  const remove = () => {
    if (!ids) return;
    close();
    const s = useAppStore.getState();
    const live = ids.filter((id) => !!s.items[id]);
    useBoardSelection.getState().clear();
    void s.deleteItemsTogether(live, deletedManyLabel(live.length));
  };
  return (
    <ConfirmDialog
      open={!!ask && present > 0}
      title={present === 1 && title !== undefined ? `„${title}“ löschen?` : deleteManyTitle(present)}
      text={deleteManyPrompt(docs, cards, routines)}
      confirmLabel="Löschen"
      onConfirm={remove}
      onCancel={close}
      anchor={ask?.anchor ? { button: ask.anchor } : undefined}
      returnTo={ask?.returnTo}
      webData={{ confirm: 'item', confirmmany: String(present) }}
      keyConfirms={!!ask?.byKey}
    />
  );
}

/** The dialogs (app root). */
export function ItemDialogsHost() {
  return (
    <>
      <MoveWeekDialog />
      <RangeRemoveQuestion />
      <ItemDeleteQuestion />
      <ManyDeleteQuestion />
      {/* r13-w3 (W-E6): the question of a change to a routine */}
      <RecurrenceAskHost />
      {/* r13-w4: the menu of one day of a routine (the details' grid, a point of the card) */}
      <RoutineDayMenuHost />
    </>
  );
}
