// Handy-Board im Mobile-Web (390 × 844, Touch). r14-ks (E22, Robin N236, ADR 0024; L-78): kein Griff mehr – das Kasterl hebt durch
// Halten am Körper wie nativ (bis dahin nur am immer sichtbaren 44-px-Griff, Plan §6.7 Nr. 2); wer beim Scrollen darüber wischt,
// scrollt. Touch-Bewegung über CDP Input.dispatchTouchEvent (Plan §11), Halten bis der Geist erscheint (holdUntilLifted, L-42).

import type { Locator, Page } from '@playwright/test';

import { SEED_COLUMNS, boxOf, expect, gotoReady, onScreen, test, touchDrag } from './fixtures';

const GRIP = '[aria-label="Griff zum Verschieben"]';
/** Sichtbare Wochenseite (KW 41): der Pager hält Nachbarwochen montiert und baut sie im Hintergrund auf – Treffer nur hier. */
const ACTIVE = '[data-mpage="2026-W41"]';

/** Kasterl-Flächen (CardView, role="button") eines Abschnitts: ihr Label endet auf den Spaltennamen. */
function cardsOf(page: Page, column: string): Locator {
  return page.locator(`${ACTIVE} [role="button"][aria-label$=", ${column}"]`);
}

/** Scrollt die sichtbare Wochenseite (eigener Scroll-Container je Seite) um `by` Pixel. */
async function scrollActivePage(page: Page, by: number): Promise<void> {
  const card = await onScreen(cardsOf(page, SEED_COLUMNS[0]));
  const ok = await card.evaluate((el, delta) => {
    let node: HTMLElement | null = el as HTMLElement;
    while (node && !(node.scrollHeight > node.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
    if (!node) return false;
    node.scrollTop += delta;
    return true;
  }, by);
  expect(ok, 'Scroll-Container der Wochenseite gefunden').toBe(true);
  await page.waitForTimeout(400); // onScroll → Seitengeometrie
}

test.describe('Handy-Board', { tag: ['@mobile', '@handy'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('kein Griff an den Kasterln, die Kasterl sichtbar (E22)', { tag: '@smoke' }, async ({ page }) => {
    const card = await onScreen(cardsOf(page, SEED_COLUMNS[0]));
    await expect(card).toBeVisible();
    await expect(page.locator(`${ACTIVE} ${GRIP}`), 'kein Griff (E22)').toHaveCount(0);
    const visibleCards = await cardsOf(page, SEED_COLUMNS[0]).evaluateAll((els) => els.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.x >= 0 && r.right <= window.innerWidth && r.y >= 0 && r.bottom <= window.innerHeight;
    }).length);
    expect(visibleCards).toBeGreaterThan(3);
  });

  test('Halten am Kasterl und Ziehen per CDP-Touch in den nächsten Abschnitt kategorisiert um', async ({ page }) => {
    const [fromCol, toCol] = SEED_COLUMNS;
    // Grenze zwischen erstem und zweitem Abschnitt in die Bildmitte holen (Kopf der sichtbaren Seite, nicht der Nachbarwochen)
    const headers = page.locator(`${ACTIVE} [role="button"][aria-label="${toCol}, ausgeklappt"]`);
    const headerY = await headers.evaluateAll((els) => {
      const own = els.find((e) => {
        const r = e.getBoundingClientRect();
        return r.x >= 0 && r.right <= window.innerWidth;
      });
      return own ? own.getBoundingClientRect().y : null;
    });
    expect(headerY, `Abschnittskopf ${toCol} auf der sichtbaren Seite`).not.toBeNull();
    await scrollActivePage(page, headerY! - 450);
    const headerBox = await boxOf(await onScreen(headers, { inset: { top: 200, bottom: 200 } }));

    // unterstes sichtbares Kasterl des ersten Abschnitts
    const candidates = cardsOf(page, fromCol);
    const index = await candidates.evaluateAll((els, limit) => {
      let best = -1;
      let bestY = -1;
      els.forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.x >= 0 && r.right <= window.innerWidth && r.y >= 110 && r.bottom <= limit && r.y > bestY) {
          best = i;
          bestY = r.y;
        }
      });
      return best;
    }, headerBox.y);
    expect(index, 'sichtbares Kasterl über dem nächsten Abschnitt').toBeGreaterThanOrEqual(0);
    const card = candidates.nth(index);
    const label = (await card.getAttribute('aria-label'))!;
    const title = label.split(', ')[0];
    const movedLabel = `${label.slice(0, label.length - fromCol.length)}${toCol}`;
    const before = await page.locator(`[aria-label="${movedLabel}"]`).count();

    const box = await boxOf(card);
    // der linke Teil des Körpers: weg vom Haken rechts und von der rechten Wochenkante (Verweilen blättert die Woche)
    const from = { x: box.x + 40, y: box.y + box.height / 2 };
    const to = { x: 200, y: headerBox.y + headerBox.height + 24 };
    await touchDrag(page, from, to, { hold: true });

    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
    await expect(page.locator(`[aria-label="${movedLabel}"]`), `„${title}“ liegt jetzt in ${toCol}`).toHaveCount(before + 1);
  });
});
