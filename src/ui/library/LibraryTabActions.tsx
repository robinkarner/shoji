// What the Markdown editor tells its topbar (r13-gk3; Robin N187; docs/runde13/n187/SPEZ.md §3.2, §7): the opener of its menu
// „Ansicht“ – „Markdown importieren …“ (Markdown and text files → documents, r12c/p16c); „+ Neu ▾“ heads the file list (r13-gk2).
// Rückgängig/Wiederholen stand in every view (C-E2). Renders nothing.
// Überholt durch N187: „Importieren“ als Knopf im Reiter der Kopfzeile und am Handy als ihr einer Symbolknopf (r12c/p16a, r13-gk2).

import { useMemo } from 'react';

import { VIEW_MENU_LABEL } from '@/core/layout/viewMenu';
import { useViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { openViewMenu, useViewMenuOpen } from '@/ui/app/ViewMenu';

/** The import's accessible name (the menu's row says „Markdown importieren …“). */
export const IMPORT_NAME = 'Markdown-Dateien importieren';

export function LibraryTabActions() {
  const menuOpen = useViewMenuOpen('library');
  const actions = useMemo(
    (): ViewAction[] => [{ key: VIEW_MENU_ACTION, kind: 'menu', active: menuOpen, accessibilityLabel: VIEW_MENU_LABEL, onPress: (anchor) => openViewMenu(anchor, 'library') }],
    [menuOpen],
  );
  useViewActions('library', actions);
  return null;
}
