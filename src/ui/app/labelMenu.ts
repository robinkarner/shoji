// The menus' row „Etikett ›“ (r13-u11, Auftrag runde13-oberflaeche Paket U11 requirement 2: „im Menü von Kasterl und Block
// („Etikett ›“)“): the item menu (right click on a card, block or chip, the detail card's „⋯“) and the pinboard's card menu offer
// „Ohne“ and the column's labels in a submenu, the item's own one checked; each one store action (appStore.setItemLabel: one undo
// entry, toast with „Rückgängig“). No row where the item's column has no labels (überholt durch r14-kf, see below).
// r13-g3 (G3-E1): the row says „Kategorie ›“, the chip of none „Ohne Kategorie“ for assistive tech.
// r14-gf17 (GF17 requirement 1): the item's own category stands as the row's `value` (before a `hint`, which cut the name to „K…“).
// r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32; Robin N257 „man muss da Kategorien … auch erstellen können dort“): the row
// stands in every item menu, also where the column has no categories yet (then „Ohne“ and „Neue Kategorie …“); „Neue Kategorie …“
// is its last row – it opens the item's details with the field of „+ Kategorie“ ready (openLabelField). One level (E23).

import { CircleSlash, Plus, Tag } from 'lucide-react-native';

import { columnLabels, shownLabelOf } from '@/core/domain/labels';
import type { Id, Item, Label } from '@/core/domain/types';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { LABEL_ICON_COMPONENTS } from '@/ui/common/LabelTag';
import { useAppStore } from '@/ui/state/appStore';
import { openLabelField } from '@/ui/state/itemCommands';

/** The submenu's last row (r14-kf, E32). */
export const NEW_LABEL_ROW = 'Neue Kategorie …';

/**
 * „Kategorie ›“ with its submenu. `key` prefixes the rows (several menus in one tree); `openDetails` – how the menu's place opens the
 * item's details for „Neue Kategorie …“ (the item menu's „Öffnen“, the pinboard card's details; without it the item is chosen).
 */
export function labelMenuRow(item: Pick<Item, 'id' | 'labelId' | 'columnId'>, labels: ReadonlyMap<Id, Label>, key = 'label', openDetails?: () => void): ContextMenuItem {
  const list = columnLabels(labels.values(), item.columnId);
  const current = shownLabelOf(labels, item);
  const id = item.id;
  const put = (labelId: Id | null) => () => void useAppStore.getState().setItemLabel(id, labelId);
  return {
    key,
    Icon: Tag,
    label: 'Kategorie',
    // r14-gf17 (GF17 requirement 1, Überläufe Fund 6): the current one as the row's value – it gives way, „Kategorie“ stays whole
    value: current?.name,
    submenu: [
      { key: `${key}-none`, Icon: CircleSlash, label: 'Ohne', accessibilityLabel: 'Ohne Kategorie', checked: current === undefined, onPress: put(null) },
      ...list.map((l) => ({ key: `${key}-${l.id}`, Icon: LABEL_ICON_COMPONENTS[l.icon], label: l.name, checked: current?.id === l.id, onPress: put(l.id) })),
      { key: `${key}-new`, Icon: Plus, label: NEW_LABEL_ROW, accessibilityLabel: 'Neue Kategorie anlegen', ruleBefore: true, onPress: () => openLabelField(id, openDetails) },
    ],
  };
}
