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

/**
 * r14-gl1 (G-E8 Weg b, N367; überholt durch 1.1-WN-GP1/GP2: the board lays out at once and its columns end with the hull's
 * glide – the wait below holds for both) – `true` when the active board's layout is for the width its in-flow hull has now (`data-boardpanel` on the board's root against the hull's width; an
 * absolute hull – compact „wide“ over the board – keeps the narrow room, nothing to compare). Before r14-gl1 both came in one commit.
 */
export function boardFollowsPanel(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const root = sc?.querySelector<HTMLElement>('[data-boardpanel]');
    if (!root) return true;
    const hull = sc?.querySelector<HTMLElement>('[data-side="details"]');
    if (!hull || getComputedStyle(hull).position === 'absolute') return true;
    return Math.abs(Number(root.dataset.boardpanel) - hull.getBoundingClientRect().width) <= 0.5;
  });
}

/**
 * Waits until the board lays out for its panel (boardFollowsPanel) and its columns stand: heads and lanes unchanged for six frames
 * – a condition, no fixed pause (Nachbesserung R14-GL1-B7, L-42: under load or after a long commit the columns ended up to 480 ms
 * after the hull; a fixed 300 ms could read them mid-glide).
 */
export async function boardBesidePanel(page: Page): Promise<void> {
  const t0 = Date.now();
  while (!(await boardFollowsPanel(page))) {
    if (Date.now() - t0 > 5000) throw new Error('das Board folgt der Leiste nicht (data-boardpanel)');
    await page.waitForTimeout(30);
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const scene = '[data-tabscene="active"]';
        const sig = (): string =>
          [...document.querySelectorAll(`${scene} [aria-label^="Spalte "], ${scene} [data-boardlane]`)]
            .map((el) => {
              const r = el.getBoundingClientRect();
              return `${Math.round(r.left * 2)}:${Math.round(r.width * 2)}`;
            })
            .join('|');
        let last = '';
        let same = 0;
        const t = performance.now();
        const tick = (): void => {
          const s = sig();
          same = s === last ? same + 1 : 0;
          last = s;
          if (same >= 6) return resolve();
          if (performance.now() - t > 5000) return reject(new Error('die Spalten stehen nicht still (Köpfe, Lanes)'));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}
