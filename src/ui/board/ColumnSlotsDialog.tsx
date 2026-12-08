// The windows of a column's parts in the board's edit mode (r12s/p13 requirement 6; Robin N038 point 6: „bearbeiten/erstellen
// lassen sich die wieder unter bearbeiten“). Since r12fs/fs4 (Robin N056 point 6 „ganzes einzelbearbeitung/nach bearbieutngs menü muss
// auch rauf fixiert“, FS-E6) the row under the heads opens them (HeadSlotsRow): its buttons stand in the fixed head strip, so a window
// opens at the top under its button, wherever the board is scrolled, and never covers it (placed below, with its measured height).
// r13-u11 put the categories under the compartments in one window „Fächer und Kategorien“ (R13-U11-B3, r13-g3); r13-fk1 (FK1-E2;
// Robin N159 V519 „fächer und kategorien in bearbeitung stärker trennen … gespaltene ansicht pro spalte.“) splits it again: each half
// of the row opens its own window – „Fächer · Sport“ or „Kategorien · Sport“ –, never both at once (one request). The window itself
// (fixed head, scrolling list, footer, focus, Esc) is ColumnPartWindow, shared with the phone's sheet in the settings.
// r13-u10: the introduction „Möchtest du sehen, wie Fächer funktionieren?“ lives in the SlotEditor; the dialog only reads its flag early.

import { useEffect } from 'react';

import { ColumnPartWindow } from '@/ui/common/ColumnPartWindow';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnPopover } from '@/ui/state/itemUi';
import { loadSlotKindsIntro } from '@/ui/state/slotKindsIntro';

export function ColumnSlotsDialog() {
  const request = useColumnPopover((s) => (s.request?.kind === 'slots' || s.request?.kind === 'labels' ? s.request : undefined));
  const hide = useColumnPopover((s) => s.hide);
  const column = useAppStore((s) => (request ? s.columns.find((c) => c.id === request.columnId) : undefined));
  // r13-u10: the dialog mounts with the edit mode – the introduction's flag is read before a window opens (decided in its first frame)
  useEffect(() => loadSlotKindsIntro(), []);
  if (!request || !column) return null;
  const part = request.kind === 'labels' ? 'labels' : 'slots';
  return (
    <ColumnPartWindow
      // a fresh window per request (its measured height, its first focus)
      key={`${part}/${column.id}/${Math.round(request.anchor.x)}/${Math.round(request.anchor.y)}`}
      part={part}
      column={column}
      placement={{ kind: 'anchor', anchor: request.anchor }}
      returnTo={request.returnTo}
      onClose={hide}
      useEscape={useEscapeLayer}
    />
  );
}
