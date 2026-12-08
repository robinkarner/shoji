// r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW requirement 6, E23; Robin N222 „So kleine Menüs dann verschachtelt“): a menu is at
// most one level deep, and tsc says so – a row of a submenu (SubmenuRow) has no submenu of its own, and a list typed as menu rows
// (whose rows may carry one) is no submenu's rows either. The checks are the @ts-expect-error lines: were a second level allowed
// again, `npm run typecheck` would fail on them („Unused '@ts-expect-error' directive“). The runtime part only keeps Vitest content.

import { describe, expect, it } from 'vitest';

import type { ContextMenuItem, SubmenuRow } from '@/ui/common/ContextMenu';

describe('menu depth (r14-mw, E23): one level, held by the type', () => {
  it('a row with a submenu of plain rows is a menu row', () => {
    const leaf: SubmenuRow = { label: 'KW 42', onPress: () => undefined };
    const row: ContextMenuItem = { label: 'Woche', submenu: [leaf] };
    expect(row.submenu).toHaveLength(1);
  });

  it('a submenu inside a submenu does not compile', () => {
    const nested: ContextMenuItem = {
      label: 'Verschieben nach …',
      submenu: [
        // @ts-expect-error – E23: a row of a submenu opens no submenu (the second level)
        { label: 'Woche', submenu: [{ label: 'KW 42' }] },
      ],
    };
    const rows: ContextMenuItem[] = [{ label: 'Woche' }];
    // @ts-expect-error – menu rows (which may carry a submenu) are no submenu's rows
    const viaList: ContextMenuItem = { label: 'Verschieben nach …', submenu: rows };
    expect([nested.label, viaList.label]).toEqual(['Verschieben nach …', 'Verschieben nach …']);
  });
});
