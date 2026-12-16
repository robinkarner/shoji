// Element cards, the image panel's head and the list of the pinboard (r14-bf, Auftrag runde14-1.1-marke-1 Paket BF requirement 6;
// picture review 2026-12-03, P11, P12, P17, P58), with the demo data:
// - light: an element card has the notes' shadow around it and an edge of at least 1.5:1 on the table (its tone lay 1.02:1 there);
//   dark: edge and shadow as before;
// - its text stands in the middle like the symbol beside it (± 1 px), also while its title is written;
// - the head of an image's details is the details' head: 48 px, its line, the buttons at the same places from the panel's edge;
// - the list shows the task's circle and the appointment's calendar, no box with a check.

import type { Locator, Page } from '@playwright/test';

import { pinnwandMenue } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';
import { demoMarker } from './gestaltungZustaende';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const touchProject = (): boolean => !!test.info().project.use.hasTouch;
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`);
/** A card by the title it draws. */
const cardOf = (page: Page, title: string): Locator => page.locator(`${SCENE} [data-canvascard]`).filter({ hasText: title }).first();

async function openPinboard(page: Page): Promise<void> {
  await demoMarker(page);
  await page.goto('/pinnwand');
  await expect(cardOf(page, 'Hütte suchen')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
}

/** Edge, shadow and the middles of text and symbol of the element card „Hütte suchen“. */
async function face(page: Page) {
  return cardOf(page, 'Hütte suchen').evaluate((host) => {
    const shade = host.querySelector<HTMLElement>('[data-shade]')!;
    let frame = shade.parentElement as HTMLElement;
    while (frame && getComputedStyle(frame).overflow !== 'hidden') frame = frame.parentElement as HTMLElement;
    const body = [...shade.querySelectorAll<HTMLElement>('[dir="auto"], svg')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.left < shade.getBoundingClientRect().left + shade.getBoundingClientRect().width * 0.7);
    const top = Math.min(...body.map((r) => r.top));
    const bottom = Math.max(...body.map((r) => r.bottom));
    const card = shade.getBoundingClientRect();
    const cs = getComputedStyle(shade);
    return {
      edge: cs.borderTopColor,
      edges: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth],
      shadow: getComputedStyle(frame).boxShadow,
      fill: cs.backgroundColor,
      textMid: (top + bottom) / 2 - (card.top + card.height / 2),
      ground: (() => {
        let n: HTMLElement | null = host as HTMLElement;
        while (n) {
          const bg = getComputedStyle(n).backgroundColor;
          if (n !== shade && !n.contains(shade) === false && bg !== 'rgba(0, 0, 0, 0)') return bg;
          n = n.parentElement;
        }
        return '';
      })(),
    };
  });
}

const luminance = (css: string): number => {
  const [r, g, b] = css
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map((v) => Number(v) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test.describe('Pinnwand: Element-Karten', { tag: ['@desktop', '@ipad', '@pinnwand'] }, () => {
  test('hell: Schatten wie die Notizen und eine Kante von mindestens 1,5:1 auf dem Grund; dunkel wie vorher; der Text mittig wie das Symbol', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openPinboard(page);
    const light = await face(page);
    // (a card's wrapper carries the shadow of the lift as well, invisible at rest)
    const note = await cardOf(page, 'Nicht vergessen').evaluate((host) => [...host.querySelectorAll<HTMLElement>('div')].map((e) => getComputedStyle(e).boxShadow).filter((s) => s !== 'none'));
    expect(light.shadow, 'a shadow').not.toBe('none');
    expect(note, 'the notes’ shadow').toContain(light.shadow);
    expect(light.edges, 'a whole edge').toEqual(['1px', '1px', '1px']);
    expect(ratio(light.edge, light.ground), `edge ${light.edge} on ${light.ground}`).toBeGreaterThanOrEqual(1.5);
    expect(ratio(light.edge, light.fill), `edge ${light.edge} on ${light.fill}`).toBeGreaterThanOrEqual(1.5);
    expect(Math.abs(light.textMid), 'title and second line in the middle of the card').toBeLessThanOrEqual(1);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await face(page)).shadow, { message: 'dark: no shadow of its own' }).toBe('none');
    expect((await face(page)).edge, 'dark: the edge as before').toBe('rgb(64, 58, 48)');
  });

  test('beim Schreiben des Titels bleibt die Zeile, wo sie steht', async ({ page }) => {
    test.skip(touchProject(), 'am Touch öffnet der erste Tipp die Wahl, der Titel schreibt auf anderem Weg (pinnwand-Specs)');
    await openPinboard(page);
    const card = cardOf(page, 'Hütte suchen');
    const title = card.getByText('Hütte suchen', { exact: true }).first();
    const before = await boxOf(title);
    await title.dblclick();
    const field = page.locator(`${SCENE} [data-cardtitlefield]`);
    await expect(field).toBeVisible();
    await page.waitForTimeout(300);
    expect(Math.abs((await boxOf(field)).y - before.y), 'the title’s line while it is written').toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
  });
});

test.describe('Pinnwand: Kopf der Bild-Leiste und Liste', { tag: ['@desktop', '@ipad', '@pinnwand'] }, () => {
  test('der Kopf der Bild-Leiste ist der Kopf der Details: Höhe, Linie und Plätze der Knöpfe', async ({ page }) => {
    await openPinboard(page);
    /** Where the head's line and its buttons stand, from the panel's right edge and top. */
    const heads = async (which: string) => {
      const head = overlay(page).locator(which);
      await expect(head).toBeVisible();
      const [h, o] = [await boxOf(head), await boxOf(overlay(page))];
      const buttons = await head.locator('[role="button"]').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('aria-label') ?? '', x: e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2, y: e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2, h: e.getBoundingClientRect().height })));
      const line = await head.evaluate((e) => `${getComputedStyle(e).borderBottomWidth} ${getComputedStyle(e).borderBottomColor}`);
      const places = buttons.filter((b) => !/^(Aufgabe|Termin)$/.test(b.name) && b.name !== '').map((b) => ({ name: b.name, right: Math.round((o.x + o.width - b.x) * 2) / 2, top: Math.round((b.y - h.y) * 2) / 2, h: b.h }));
      return { top: Math.round(h.y - o.y), height: h.height, line, places };
    };
    const openPanel = async (card: Locator) => {
      if (touchProject()) {
        await card.tap({ position: { x: 30, y: 12 } });
        const id = await page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).first().getAttribute('data-canvascard');
        await page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).first().tap();
        await page.getByRole('menuitem', { name: /^Details/ }).filter({ visible: true }).first().tap();
      } else {
        await card.click({ position: { x: 30, y: 12 } });
        // a click on an element card writes its title: Esc ends that, the choice stays
        if ((await page.locator(`${SCENE} [data-cardtitlefield]`).count()) > 0) await page.keyboard.press('Escape');
        await page.keyboard.press('i');
      }
      await expect(overlay(page)).toHaveCount(1);
      await page.waitForTimeout(500);
    };
    await openPanel(page.locator(`${SCENE} [data-canvascard]`).filter({ has: page.locator('[data-cardimage]') }).first());
    const image = await heads('[data-imagehead]');
    if (touchProject()) for (const name of ['Kartenmenü', 'Schließen']) await expectTouchZiel(overlay(page).getByRole('button', { name, exact: true }), 44, { name });
    await overlay(page).getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(overlay(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    await openPanel(cardOf(page, 'Hütte suchen'));
    const item = await heads('[data-detailshead]');
    expect([image.top, image.height, image.line], 'top, height and line').toEqual([item.top, item.height, item.line]);
    // the last three buttons: the width, the bin or „Kartenmenü“, the X
    expect(image.places.map((p) => p.name).slice(-1)).toEqual(['Schließen']);
    expect(image.places.slice(-3).map(({ right, top, h }) => ({ right, top, h }))).toEqual(item.places.slice(-3).map(({ right, top, h }) => ({ right, top, h })));
  });

  test('die Liste: ein Kreis an der Aufgabe, kein Kästchen mit Haken', async ({ page }) => {
    await openPinboard(page);
    await pinnwandMenue(page, 'Ansicht', 'Als Liste zeigen');
    const row = page.locator(`${SCENE} [data-canvasrow]`).filter({ hasText: 'Hütte suchen' }).first();
    await expect(row).toBeVisible();
    const icon = row.locator('svg').first();
    expect(await icon.evaluate((svg) => [...svg.children].map((c) => c.tagName.toLowerCase())), 'a circle alone').toEqual(['circle']);
  });
});

test.describe('Pinnwand: die Liste am Handy', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('ein Kreis an der Aufgabe, kein Kästchen mit Haken; die Zeile ein volles Ziel', async ({ page }) => {
    await demoMarker(page);
    await gotoReady(page, '/');
    await page.goto('/pinnwand');
    await expect(cardOf(page, 'Hütte suchen')).toBeAttached({ timeout: 60_000 });
    await pinnwandMenue(page, 'Ansicht', 'Als Liste zeigen');
    const row = page.locator(`${SCENE} [data-canvasrow]`).filter({ hasText: 'Hütte suchen' }).first();
    await row.scrollIntoViewIfNeeded();
    expect(await row.locator('svg').first().evaluate((svg) => [...svg.children].map((c) => c.tagName.toLowerCase()))).toEqual(['circle']);
    // (the last row stands behind the tools' island; its size alone counts here)
    expect((await boxOf(row)).height, 'the row’s height').toBeGreaterThanOrEqual(44);
  });
});
