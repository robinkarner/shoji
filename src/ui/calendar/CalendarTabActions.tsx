// What the calendar tells its topbar (r13-gk3; Robin N187; docs/runde13/n187/SPEZ.md §3): the opener of its menu „Ansicht“
// (ViewMenu: done items, the side of the details, the columns and – in the mode Zeitbereiche – „Zeitbereiche bearbeiten …“) with
// the dot while done items or columns are hidden. Renders nothing.
// r13-gk2: the choice Zeitbereiche | Stunden stands in the calendar's head. Überholt durch N187 (r13-gk3): „Ansicht ▾“ als Chip im
// Reiter der Kopfzeile (r13-u13) und am Handy der Knopf „Zeitbereiche bearbeiten“ in der Kopfzeile (r13-gk2; R13-GK2-B4 a: auch der
// Regler im Kalenderkopf ist jetzt die letzte Zeile des Menüs).

import { useMemo } from 'react';

import { hiddenColumnCount, viewMenuDot, viewMenuName } from '@/core/layout/viewMenu';
import { useViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { openViewMenu, useViewMenuOpen } from '@/ui/app/ViewMenu';
import { useAppStore } from '@/ui/state/appStore';

export function CalendarTabActions() {
  const hideDone = useAppStore((s) => s.settings.hideDone);
  const hiddenColumns = useAppStore((s) => hiddenColumnCount(s.columns, s.settings.hiddenColumnIds));
  const menuOpen = useViewMenuOpen('calendar');
  const actions = useMemo(
    (): ViewAction[] => [
      {
        key: VIEW_MENU_ACTION,
        kind: 'menu',
        active: menuOpen,
        dot: viewMenuDot(hideDone, hiddenColumns),
        accessibilityLabel: viewMenuName(hideDone, hiddenColumns),
        onPress: (anchor) => openViewMenu(anchor, 'calendar'),
      },
    ],
    [hideDone, hiddenColumns, menuOpen],
  );
  useViewActions('calendar', actions);
  return null;
}
