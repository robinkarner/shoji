// What the week board tells its topbar (r13-gk3; Robin N187 „Dann hast du einfach Ansicht bearbeiten, dieses Feld ganz nach links
// geschoben, ohne Grund“, „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite einfach ändert, ganz rechts“;
// docs/runde13/n187/SPEZ.md §3, R5-E3): the opener of its menu „Ansicht“ (ViewMenu: „Spalten bearbeiten …“, at the touch
// „Mehrere auswählen“, done items, short notes, the side of the details, the columns) with the dot while done items or columns
// are hidden, and the columns edit mode while it runs – then „Fertig“ stands 12 px before Rückgängig (SPEZ §3.3). Renders nothing;
// a component of its own so that the toggles re-render only this, not the board screen.
// Überholt durch N187 (r13-gk3): `Ansicht ▾ · (touch: Auswählen) · Bearbeiten` als Knöpfe im Reiter der Kopfzeile (r13-u12, r13-u13,
// fs6; V129 „ganz rechts, links von zurück“) – „Bearbeiten“ und „Auswählen“ sind Zeilen im Menü „Ansicht“.

import { useMemo } from 'react';

import { hiddenColumnCount, viewMenuDot, viewMenuName } from '@/core/layout/viewMenu';
import { DONE_TEXT } from '@/core/layout/topbarFit';
import { EDIT_MODE_ACTION, useViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { openViewMenu, useViewMenuOpen } from '@/ui/app/ViewMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnsEditor } from '@/ui/state/itemUi';

import { setColumnsEditMode } from './boardModes';

/** Web: the edit mode's „Fertig“ belongs to the mode – a click on it does not end it as „outside the heads“ (r12s/p12). */
const COLEDITOR = { coleditor: '1' };

export function BoardTabActions() {
  const hideDone = useAppStore((s) => s.settings.hideDone);
  // a number: a change of the columns elsewhere renders nothing here
  const hiddenColumns = useAppStore((s) => hiddenColumnCount(s.columns, s.settings.hiddenColumnIds));
  const menuOpen = useViewMenuOpen('board');
  const colEdit = useColumnsEditor((s) => s.active);
  const actions = useMemo(() => {
    const list: ViewAction[] = [
      {
        key: VIEW_MENU_ACTION,
        kind: 'menu',
        active: menuOpen,
        dot: viewMenuDot(hideDone, hiddenColumns),
        accessibilityLabel: viewMenuName(hideDone, hiddenColumns),
        onPress: (anchor) => openViewMenu(anchor, 'board'),
      },
    ];
    if (colEdit) list.push({ key: EDIT_MODE_ACTION, kind: 'mode', active: true, accessibilityLabel: DONE_TEXT, webData: COLEDITOR, onPress: () => setColumnsEditMode(false) });
    return list;
  }, [hideDone, hiddenColumns, menuOpen, colEdit]);
  useViewActions('board', actions);
  return null;
}
