// r13-kl1 (Auftrag runde13-los-m Paket KL1 requirement 8; KL1-E6): the one helper for the side of the details in the specs – the
// test switch `__APP_PANEL_SIDE__` (src/dev/panelSideSwitch.ts) as an init script, before the app's code runs. It gives the
// start side of a view the device has not chosen; a choice in the app wins (and is stored). Cases that use the board's panel on
// the right only as the setting for other behaviour (overlay cover, title under the overlay, touch „+“, slow double click, ring
// clip, edges, choosing a card beside the panel) call boardPanelRight before their first navigation; their left counterpart
// stands in tests/web/leiste-seite.spec.ts.

import type { BrowserContext, Page } from '@playwright/test';

type Side = 'left' | 'right';
export type PanelSides = Partial<Record<'board' | 'calendar' | 'canvas', Side>>;

/** The start side per view from the next navigation on (several calls add up; the latest wins per view). */
export async function panelSides(target: Page | BrowserContext, sides: PanelSides): Promise<void> {
  await target.addInitScript((s: PanelSides) => {
    const g = globalThis as unknown as Record<string, unknown>;
    const now = (g.__APP_PANEL_SIDE__ ?? {}) as PanelSides;
    g.__APP_PANEL_SIDE__ = { ...now, ...s };
  }, sides);
}

/** The board's details on the right, as r13-g5 built them (the board's default is the left since r13-kl1). */
export async function boardPanelRight(target: Page | BrowserContext): Promise<void> {
  await panelSides(target, { board: 'right' });
}
