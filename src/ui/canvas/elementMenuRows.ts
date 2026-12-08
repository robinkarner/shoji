// r14-mf (Auftrag runde14-1.0.2-teil-c Paket MF requirement 1, E23; Robin N222 „So kleine Menüs dann verschachtelt“): the rows of an
// element card in the pinboard's card menu. Before r14-mf they were the submenu „Element …“; now they stand in the card menu itself,
// under the head „Element“, in the same order: „Erledigt“ / „Wieder offen“ (tasks only), „Als Termin“ / „Als Aufgabe“, „Kategorie ›“
// (r14-kf: also where the item's column has none – „Ohne“ and „Neue Kategorie …“), „Verschieben nach …“ (r14-mw, E23, E25: no submenu – it opens the sheet „Verschieben
// nach“ at the card), „Wiederholen …“, the routine's rows (routineMenuRows: „Diesen Tag auslassen“, „Pausieren …“ / „Fortsetzen“)
// and „Duplizieren“.

import { Check, CopyPlus, Repeat } from 'lucide-react-native';

import { canCheck } from '@/core/domain/itemKind';
import { ACTION_NAMES } from '@/core/domain/menuText';
import type { Item } from '@/core/domain/types';
import { kindMenuRow } from '@/ui/app/kindMenu';
import { labelMenuRow } from '@/ui/app/labelMenu';
import { type MoveSheetPlace, moveToRow } from '@/ui/app/moveMenu';
import { routineMenuRows } from '@/ui/app/routineMenu';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { duplicateWithEdit } from '@/ui/state/itemCommands';
import { openRepeat, repeatMenuLabel } from '@/ui/state/recurrenceCommands';
import { shownDoneOf } from '@/ui/state/routineView';

/**
 * The rows of `item`'s card; `sheetAt` – where the sheet „Verschieben nach“ opens (the card: E24), `openCard` – the card's details
 * (the panel, at the phone the card's route).
 */
export function elementMenuRows(item: Item, sheetAt: () => MoveSheetPlace, openCard: () => void): ContextMenuItem[] {
  const s = useAppStore.getState();
  const id = item.id;
  return [
    ...(canCheck(item) ? [{ key: 'done', Icon: Check, label: shownDoneOf(s, item) ? 'Wieder offen' : 'Erledigt', onPress: () => void useAppStore.getState().toggleItemDone(id) }] : []),
    kindMenuRow(item),
    // r14-kf (E32): also where the item's column has no labels – „Neue Kategorie …“ opens the card's details with the field ready
    labelMenuRow(item, s.labels, 'label', openCard),
    // one group under one head: no rule inside it (the submenu had one before „Verschieben nach …“; a rule would end the group)
    { ...moveToRow(id, sheetAt), ruleBefore: false },
    // r13-w3 (W3 requirement 7): the details at the section „Wiederholen“ – the panel here, the card's route at the phone
    { key: 'repeat', Icon: Repeat, label: repeatMenuLabel(item), onPress: () => openRepeat(id, openCard) },
    // r13-w4 (W4 requirements 3 and 4): „Diesen Tag auslassen“, „Pausieren …“ / „Fortsetzen“
    ...routineMenuRows(item, openCard),
    { key: 'dup', Icon: CopyPlus, label: ACTION_NAMES.duplicate, onPress: () => void duplicateWithEdit(id, 'cell', false) },
  ];
}
