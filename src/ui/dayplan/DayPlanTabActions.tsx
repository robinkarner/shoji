// What the day plan tells its topbar (r14-tp2, Auftrag runde14-1.1-tagesplan Paket TP2, TP-E11): the opener of its menu „Ansicht“
// (ViewMenu: done items with the day's count, „Kurznotizen im Kasterl“, the side of the details, the columns) with the dot while done
// items or columns are hidden – the pattern of CalendarTabActions. Renders nothing. Before (r13-gk3 to r14-tp1) the day plan had no
// opener and its button stood disabled; with DAYPLAN_LIVE false the page of 1.0 still has none.

import { useMemo } from 'react';

import { hiddenColumnCount, viewMenuDot, viewMenuName } from '@/core/layout/viewMenu';
import { useViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { openViewMenu, useViewMenuOpen } from '@/ui/app/ViewMenu';
import { useAppStore } from '@/ui/state/appStore';

export function DayPlanTabActions() {
  const hideDone = useAppStore((s) => s.settings.hideDone);
  const hiddenColumns = useAppStore((s) => hiddenColumnCount(s.columns, s.settings.hiddenColumnIds));
  const menuOpen = useViewMenuOpen('dayplan');
  const actions = useMemo(
    (): ViewAction[] => [
      {
        key: VIEW_MENU_ACTION,
        kind: 'menu',
        active: menuOpen,
        dot: viewMenuDot(hideDone, hiddenColumns),
        accessibilityLabel: viewMenuName(hideDone, hiddenColumns),
        onPress: (anchor) => openViewMenu(anchor, 'dayplan'),
      },
    ],
    [hideDone, hiddenColumns, menuOpen],
  );
  useViewActions('dayplan', actions);
  return null;
}
