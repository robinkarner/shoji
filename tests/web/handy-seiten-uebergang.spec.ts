// The phone's pages glide in from the right (r14-kr3, E60 Fassung 2; Auftrag runde14-1.0.2-teil-d Paket KR3, Abnahme (c); Robin
// N215-9 „smoother“, N310 „das X bleibt“):
// - an element's details, a document and a picture come with the same short step: from 32 px right with a fade, 200 ms, transform and
//   opacity only, nothing scrolls sideways; with „Bewegung reduzieren“ only the fade;
// - an element's page opens by a tap and closes by the X (on the right, „Schließen“), Esc and the browser's back; document and
//   picture keep „Zurück“ on the left; settings and „Sync & Geräte“ have no entrance;
// - the document opened from the library below 1024 px (ipad, 820) has the same step.
// What is measured is the style of every frame, never a time. Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { loadFullProfile } from './gestaltungZustaende';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const PAGE = '[data-pageenter]';

interface Frame {
  x: number;
  opacity: number;
  /** How far the document could scroll sideways. */
  over: number;
  property: string;
  duration: string;
}

/** From the document's start on: the page's step in every frame (the log begins anew with every page that mounts). */
async function watchFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __pageFrames: unknown[] };
    w.__pageFrames = [];
    let seen: Element | null = null;
    const tick = (): void => {
      const el = document.querySelector('[data-pageenter]');
      if (el !== seen) w.__pageFrames = [];
      seen = el;
      if (el) {
        const s = getComputedStyle(el);
        w.__pageFrames.push({
          x: s.transform === 'none' ? 0 : new DOMMatrixReadOnly(s.transform).m41,
          opacity: Number(s.opacity),
          over: (document.scrollingElement?.scrollWidth ?? 0) - innerWidth,
          property: s.transitionProperty,
          duration: s.transitionDuration,
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const frames = (page: Page): Promise<Frame[]> => page.evaluate(() => (window as unknown as { __pageFrames: Frame[] }).__pageFrames);

/** The shown page came in: from 32 px right (or, reduced, from its place) with a fade, never back, never wider than the window. */
async function expectEntrance(page: Page, what: string, from: 32 | 0 = 32): Promise<void> {
  await expect.poll(async () => { const f = (await frames(page)).at(-1); return f ? [f.x, f.opacity] : null; }, { message: `${what}: the page stands` }).toEqual([0, 1]);
  const all = await frames(page);
  expect(all[0].x, `${what}: the first frame, ${from} px to the right`).toBeCloseTo(from, 0);
  expect(all[0].opacity, `${what}: the first frame is clear`).toBeLessThan(0.2);
  for (let i = 1; i < all.length; i++) {
    expect(all[i].x, `${what}: frame ${i} never goes back`).toBeLessThanOrEqual(all[i - 1].x + 0.01);
    expect(all[i].x, `${what}: frame ${i} never left of its place`).toBeGreaterThanOrEqual(-0.01);
    expect(all[i].opacity, `${what}: frame ${i} never fades back`).toBeGreaterThanOrEqual(all[i - 1].opacity - 0.001);
  }
  expect(Math.max(...all.map((f) => f.over)), `${what}: nothing sideways`).toBeLessThanOrEqual(0);
  const last = all.at(-1)!;
  expect(last.property, `${what}: transform and opacity only`).toBe(from === 32 ? 'transform, opacity' : 'opacity');
  expect(last.duration.split(', ').every((d) => d === '0.2s'), `${what}: 200 ms (${last.duration})`).toBe(true);
}

/** A card of the shown week, wholly in the window and free. */
async function phoneCard(page: Page): Promise<Locator> {
  const cards = page.locator(`${SCENE} [role="button"]:has([data-cardtitle])`).filter({ visible: true });
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  const vp = page.viewportSize()!;
  for (const c of await cards.all()) {
    const b = await c.boundingBox();
    if (b && b.x >= 0 && b.x + b.width <= vp.width && b.y >= 120 && b.y + b.height <= vp.height - 160) return c;
  }
  return cards.first();
}

async function openElement(page: Page): Promise<void> {
  await (await phoneCard(page)).tap({ position: { x: 24, y: 10 } });
  await expect(page).toHaveURL(/\/item\//);
  await expect(page.locator('[data-panel="details"]').filter({ visible: true })).toBeVisible();
}

async function expectClosed(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  await expect(page.locator(PAGE)).toHaveCount(0);
  await expect(await phoneCard(page)).toBeVisible();
}

test.describe('Handy: die Seite des Elements gleitet von rechts herein (E60)', { tag: ['@mobile', '@handy', '@details', '@navigation'] }, () => {
  test('öffnen und schließen: X rechts, Esc, Browser-Zurück', async ({ page }) => {
    await watchFrames(page);
    await gotoReady(page, '/');
    for (const way of ['X', 'Esc', 'zurück'] as const) {
      await openElement(page);
      await expectEntrance(page, `geöffnet, dann ${way}`);
      const x = page.locator(PAGE).getByRole('button', { name: 'Schließen', exact: true });
      await expect(page.locator(PAGE).getByRole('button', { name: 'Zurück', exact: true }), 'no „Zurück“ instead of the X').toHaveCount(0);
      const box = (await x.boundingBox())!;
      expect(box.x + box.width, 'the X stands on the right').toBeGreaterThan(390 - 24);
      await expectTouchZiel(x, 44, { name: 'Schließen' });
      // the page takes taps after a double tap's time (D12) – a lower bound only
      await page.waitForTimeout(400);
      if (way === 'X') await x.tap();
      else if (way === 'Esc') await page.keyboard.press('Escape');
      else await page.goBack();
      await expectClosed(page);
    }
  });

  test('Bewegung reduzieren: nur die Blende, kein Gleiten', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchFrames(page);
    await gotoReady(page, '/');
    await openElement(page);
    await expectEntrance(page, 'reduziert', 0);
    await page.waitForTimeout(400);
    await page.locator(PAGE).getByRole('button', { name: 'Schließen', exact: true }).tap();
    await expectClosed(page);
  });

  test('ein abgebrochenes Ziehen öffnet die Seite nicht (GF3)', async ({ page }) => {
    await gotoReady(page, '/');
    const b = (await (await phoneCard(page)).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = (y: number) => [{ x: b.x + 24, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(b.y + 12) });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(b.y + 12 - i * 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(700);
    await expect(page.locator(PAGE)).toHaveCount(0);
  });

  test('Dokument und Bild: derselbe Schritt, „Zurück“ links bleibt; Einstellungen und Sync kommen ohne', async ({ page }) => {
    await watchFrames(page);
    for (const path of ['/doc/gibt-es-nicht', '/image/gibt-es-nicht']) {
      await gotoReady(page, path);
      await expectEntrance(page, path);
      const back = page.locator(PAGE).getByRole('button', { name: 'Zurück', exact: true });
      const box = (await back.boundingBox())!;
      expect(box.x, `${path}: on the left`).toBeLessThan(24);
      await expect(page.locator(PAGE).getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
    }
    for (const path of ['/settings', '/sync']) {
      await page.goto(path);
      await expect(page.getByRole('button', { name: 'Schließen', exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
      await expect(page.locator(PAGE), `${path}: no entrance`).toHaveCount(0);
    }
  });
});

test.describe('iPad: das Dokument aus „Dateien“ gleitet ebenso herein (E60)', { tag: ['@ipad', '@dokument', '@navigation'] }, () => {
  test('820: aus der Liste geöffnet, zurück über ‹', async ({ page }) => {
    await watchFrames(page);
    await loadFullProfile(page); // its documents
    await page.goto('/dateien');
    await page.locator(`${SCENE} [data-library] [data-docrow]`).filter({ visible: true }).first().getByRole('button', { name: /^(Dokument|Notiz): / }).tap();
    await expect(page).toHaveURL(/\/doc\//);
    await expectEntrance(page, 'Dokument aus „Dateien“');
    await page.waitForTimeout(400);
    await page.locator(PAGE).getByRole('button', { name: 'Zurück', exact: true }).tap();
    await expect(page).toHaveURL(/\/dateien/);
    await expect(page.locator(PAGE)).toHaveCount(0);
  });
});
