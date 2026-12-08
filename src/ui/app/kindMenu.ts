// The menus' row „Als Termin“ / „Als Aufgabe“ (r13-u6, Auftrag runde13-oberflaeche U-E10): the item menu (right click on a card,
// block or chip, the detail card's „⋯“) and the pinboard's card menu (group „Element“, the fields) offer it with one store action –
// the same as the detail card's button, the details' switch and the key K (appStore.setItemKind: one undo entry, the check goes
// with it to an appointment). The symbol says where the row leads: the calendar sign of an appointment, the round check of a task.
// A building block for the series of appointments (Los W, W2). R13-KD4-B3: the switch „Aufgabe · Termin“ of a fresh item (its title
// untouched) gives the focus back to its title, fully marked – the store renames it with the kind (kindPatch).

import { Calendar, CircleCheck } from 'lucide-react-native';

import { freshTitleUntouched, isEvent, type KindChoice, kindToggleLabel } from '@/core/domain/itemKind';
import type { Item } from '@/core/domain/types';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';

/** „Als Termin“ for a task, „Als Aufgabe“ for an appointment; `hint` the key (K) where a keyboard is at hand. */
export function kindMenuRow(item: Pick<Item, 'id' | 'kind'>, hint?: string, key = 'kind'): ContextMenuItem {
  const id = item.id;
  return {
    key,
    Icon: isEvent(item) ? CircleCheck : Calendar,
    label: kindToggleLabel(item),
    hint,
    onPress: () => void useAppStore.getState().setItemKind(id),
  };
}

/**
 * The switch „Aufgabe · Termin“ (detail card, details): the item that kind with one undo entry (setItemKind; the toast when the check
 * goes with it). R13-KD4-B3: was its title untouched, the store renamed it with the kind – its title opens again fully marked, so
 * typing replaces it as right after creating: in the item for the calendar's card ('card'), in the details' field ('panel').
 */
export async function switchKindOf(item: Pick<Item, 'id' | 'kind' | 'title' | 'doneAt'>, choice: KindChoice, place: 'card' | 'panel'): Promise<void> {
  const fresh = freshTitleUntouched(item);
  const written = await useAppStore.getState().setItemKind(item.id, choice, choice === 'event' && !!item.doneAt);
  if (!written || !fresh) return;
  const edit = useTitleEdit.getState();
  if (place === 'card') edit.start(item.id, true);
  else edit.markFresh(item.id);
}
