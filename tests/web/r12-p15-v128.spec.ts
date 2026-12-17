// r12c/p15-v128 (N024, V128): the inner spacing of the
// top bar's group is the same above its first element and at its sides. r13-gk3 (N187, N197 K1; docs/runde13/n187/SPEZ.md
// §2.2, docs/runde13/n197/NOTIZ.md §4): the group is the five views on their track in `surface` – 3 px inside on every side, radius
// 11 = the tabs' 8 + 3 – measured with getBoundingClientRect at 1440, 1024, 820 (touch), in light and dark, on board and calendar
// (the bar is the same in every view, A6). Two levels: the tab (the target, 36 / 44 px) and what is drawn at rest inside the chosen
// tab (its symbol and name, 14 px in at 15-px names, 12 at the dense ones – SPEZ §2.2). The menu „Ansicht“ open: its button shows
// its pressed face on the same pixels. The phone has no group (its switcher, SPEZ §2.6): only its picture.
// Überholt durch N187 (L-78): der Reiter mit den Seitenaktionen, dessen Innenabstand V128 maß (r12c/p15, r13-kz1) – V128 gilt jetzt
// für die Spur der Ansichten. r14-kz (E39 nach N287, N289 „C“; L-78): die Spur ist eine Mulde mit
// Radius 4 (vorher 11 = 8 + 3), die gewählte Ansicht eine Karte mit Radius 2 ohne Rand; die 3 px und der Innenabstand bleiben.
// r14-gl3 (G-E17; L-78 mit N377): die Mulde hat Radius 8 (`RADIUS.view`), die Reiter 6 (vorher 4 und 2).

import type { Page } from '@playwright/test';

import { NAV_TRACK_PAD, TAB_METRICS, TOPBAR_STAGES, topbarStage } from '../../src/core/layout/topbarFit';
import { ansichtMenueKnopf, kopfzeile } from './ansicht';
import { expect, gotoReady, test } from './fixtures';

/** Distances from the track's box to its first and last tab, and from the chosen tab's edge to what it draws. */
interface Gaps {
  top: number;
  bottom: number;
  left: number;
  right: number;
  radius: string;
  /** The chosen tab's symbol (its name where it has none, r14-gl3) from its left edge, and its text from its right edge (SPEZ §2.2). */
  contentLeft: number;
  contentRight: number | null;
}

async function trackGaps(page: Page): Promise<Gaps> {
  return kopfzeile(page)
    .getByRole('tablist')
    .evaluate((track) => {
      const t = track.getBoundingClientRect();
      const tabs = [...track.querySelectorAll<HTMLElement>('[role="tab"]')];
      const first = tabs[0].getBoundingClientRect();
      const last = tabs[tabs.length - 1].getBoundingClientRect();
      const chosen = tabs.find((x) => x.getAttribute('aria-selected') === 'true')!;
      const c = chosen.getBoundingClientRect();
      const text = [...chosen.querySelectorAll('[dir="auto"]')].map((e) => e.getBoundingClientRect()).find((r) => r.width > 0);
      // r14-gl3 (G-E17): stage 8 draws no symbol – then the name starts at the padding
      const start = chosen.querySelector('svg')?.getBoundingClientRect() ?? text!;
      return {
        top: first.top - t.top,
        bottom: t.bottom - first.bottom,
        left: first.left - t.left,
        right: t.right - last.right,
        radius: getComputedStyle(track).borderTopLeftRadius,
        contentLeft: start.left - c.left,
        contentRight: text ? c.right - text.right : null,
      };
    });
}

const CASES = [
  { tag: '@desktop', width: 1440, touch: false },
  { tag: '@tablet', width: 1024, touch: false },
  { tag: '@ipad', width: 820, touch: true },
] as const;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`r12c/p15-v128 track spacing, ${scheme === 'light' ? 'Lite' : 'Deep'}`, { tag: ['@kopfzeile'] }, () => {
    test.use({ colorScheme: scheme });

    for (const c of CASES) {
      for (const url of ['/', '/calendar']) {
        test(`${c.width} px, ${url === '/' ? 'board' : 'calendar'}: the gap above the first tab equals the gap at the sides and below (3 px, K1)`, { tag: c.tag }, async ({ page }) => {
          await gotoReady(page, url);
          expect(page.viewportSize()!.width).toBe(c.width);
          const g = await trackGaps(page);
          const note = `${c.width} px ${url}: ${JSON.stringify(g)}`;
          for (const side of ['top', 'bottom', 'left', 'right'] as const) expect(Math.abs(g[side] - NAV_TRACK_PAD), `${side} (${note})`).toBeLessThanOrEqual(0.5);
          expect(g.radius, note).toBe('8px');
          // what is drawn at rest inside the chosen tab: the symbol at the tab's padding (14 px, dense 12, tight 10 since r14-ph,
          // N314), the name ends at the padding on the right
          const look = TOPBAR_STAGES[topbarStage({ width: c.width, touch: c.touch })];
          const pad = TAB_METRICS[look.size].padX;
          expect(Math.abs(g.contentLeft - pad), `symbol at the padding (${note})`).toBeLessThanOrEqual(1);
          if (g.contentRight !== null) expect(Math.abs(g.contentRight - pad), `name ends at the padding (${note})`).toBeLessThanOrEqual(1);
        });
      }
    }

    // the menu „Ansicht“ open: its button draws its pressed face on the same pixels (toggling moves nothing, P07-B4)
    for (const c of CASES) {
      test(`${c.width} px, board: „Ansicht“ open – the button's pressed face on the same pixels`, { tag: c.tag }, async ({ page }) => {
        await gotoReady(page, '/');
        const knopf = ansichtMenueKnopf(page);
        const rest = (await knopf.boundingBox())!;
        // the drawn face is the button's first child (IconButton)
        const fill = () => knopf.evaluate((b) => getComputedStyle(b.firstElementChild ?? b).backgroundColor);
        const restFill = await fill();
        if (c.touch) await knopf.tap();
        else await knopf.click();
        await expect(knopf).toHaveAttribute('aria-expanded', 'true');
        await page.mouse.move(5, 500); // no hover fill: the face is the open menu's
        const open = (await knopf.boundingBox())!;
        const openFill = await fill();
        expect(restFill, 'at rest no surface').toMatch(/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/);
        expect(openFill, 'open: the pressed face').not.toMatch(/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/);
        expect(open).toEqual(rest);
      });
    }

    // V128: the bar's own picture, one per project (Windows baselines only, never in the CI)
    for (const c of [...CASES, { tag: '@mobile', width: 390, touch: true }]) {
      test(`Kopfzeile ${scheme} ${c.width} px @visual`, { tag: c.tag }, async ({ page }) => {
        await gotoReady(page, c.width === 390 ? '/calendar' : '/');
        await expect(kopfzeile(page)).toHaveScreenshot(`kopfzeile-${scheme}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
      });
    }
  });
}
