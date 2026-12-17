// r14-gl3 Teil E (DS-1, docs/nachweise/runde14/los-1.1-m/DURCHSICHT.md; Auftrag runde14-1.1-nach-109, Los 1.1-GL): im Modus
// „Spalten bearbeiten“ liegt die Fächer-Zeile des Kopfs nicht mehr über der ersten Woche – das Board rückt um ihre Höhe nach unten,
// „KW“ und die Titel der ersten Wochenzeile sind ganz sichtbar. Außerhalb des Modus ändert sich nichts: nach „Fertig“ und dem
// Ausblenden der Zeile steht die Woche wieder genau dort, wo sie vorher stand.
//
// Gemessen in desktop (Maus 1440) und ipad (Touch 820): Oberkante der ersten ganzen Wochenzeile ≥ Unterkante des Kopfs (Streifen
// samt Raum der Fächer-Zeile, `data-headroom`); „KW“ und der erste Titel der Zeile treffen beim Hit-Test sich selbst, nicht den Kopf.
import type { Page } from '@playwright/test';

import { ansicht, ansichtMenue, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
/** The fade of the compartments row after „Fertig“ (CURRENT_WEEK_FADE_MS) with a margin. */
const FADE_WAIT_MS = 900;

/** The head strip of the board (the element marked `data-coleditor` that holds the heads). */
function headStrip(page: Page) {
  return page.locator(`${SCENE} [data-colhead]`).first().locator('xpath=ancestor::*[@data-coleditor][1]');
}

/** The first week row that stands whole below `top` (its upper edge at or below it), with its week. */
async function firstWholeRow(page: Page, top: number): Promise<{ week: string; y: number }> {
  const rows = await page.locator(`${SCENE} [data-boardweek]`).evaluateAll((els) =>
    els.map((el) => ({ week: (el as HTMLElement).dataset.boardweek ?? '', y: el.getBoundingClientRect().top })),
  );
  const below = rows.filter((r) => r.y >= top - 0.5).sort((a, b) => a.y - b.y);
  expect(below.length, 'eine Wochenzeile unter dem Kopf').toBeGreaterThan(0);
  return below[0]!;
}

/** The KW label of a row: its text „KW 50“ (the frozen pane `data-kwpane` exists only while the board scrolls sideways). */
const KW_LABEL = 'kw-label';

/** Whether the point of a part of the row hits the row itself (not the head lying over it). */
async function hitsOwnRow(page: Page, week: string, selector: string): Promise<{ found: boolean; hit: boolean; text: string }> {
  return page.evaluate(
    ({ scene, week, selector, kwLabel }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      const part =
        selector === kwLabel
          ? ([...(row?.querySelectorAll<HTMLElement>('[dir="auto"]') ?? [])].find((el) => /^KW\s?\d+/.test((el.textContent ?? '').trim())) ?? null)
          : (row?.querySelector(selector) as HTMLElement | null);
      if (!row || !part) return { found: false, hit: false, text: '' };
      const r = part.getBoundingClientRect();
      // the upper edge (+3 px) and the middle: the head covered the row's top first
      const points = [
        { x: r.left + Math.min(8, r.width / 2), y: r.top + 3 },
        { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      ];
      const hit = points.every((p) => {
        const at = document.elementFromPoint(p.x, p.y);
        return at !== null && row.contains(at) && !at.closest('[data-coleditor], [data-headroom]');
      });
      return { found: true, hit, text: (part.textContent ?? '').trim().slice(0, 40) };
    },
    { scene: SCENE, week, selector, kwLabel: KW_LABEL },
  );
}

async function checkHeadRoom(page: Page, name: string): Promise<void> {
  await ansicht(page, 'Wochenboard');
  await page.locator(`${SCENE} [data-boardweek]`).first().waitFor({ state: 'visible' });
  const strip = await boxOf(headStrip(page));
  const before = await firstWholeRow(page, strip.y + strip.height);
  await expect(page.locator(`${SCENE} [data-headroom]`), `${name}: ohne Modus kein Raum`).toHaveCount(0);

  await ansichtMenue(page, 'Spalten bearbeiten');
  await page.locator(`${SCENE} input[aria-label^="Spaltenname "]`).first().waitFor({ state: 'visible' });
  const room = await boxOf(page.locator(`${SCENE} [data-headroom]`));
  const headBottom = room.y + room.height;
  expect(room.y, `${name}: der Raum schließt an den Streifen an`).toBeCloseTo(strip.y + strip.height, 0);
  const row = await page.locator(`${SCENE} [data-boardweek="${before.week}"]`).evaluate((el) => el.getBoundingClientRect().top);
  expect(row, `${name}: die erste Wochenzeile beginnt nicht über der Unterkante des Kopfs`).toBeGreaterThanOrEqual(headBottom - 0.5);
  expect(row - before.y, `${name}: das Board rückt um die Höhe der Fächer-Zeile nach unten`).toBeCloseTo(room.height, 0);
  const kw = await hitsOwnRow(page, before.week, KW_LABEL);
  expect(kw.found, `${name}: „KW“ der ersten Woche`).toBe(true);
  expect(kw.hit, `${name}: „KW“ ganz sichtbar (${kw.text})`).toBe(true);
  const card = await hitsOwnRow(page, before.week, '[data-itemid]');
  if (card.found) expect(card.hit, `${name}: der erste Titel der Woche ganz sichtbar („${card.text}“)`).toBe(true);

  await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(FADE_WAIT_MS);
  await expect(page.locator(`${SCENE} [data-headroom]`), `${name}: nach „Fertig“ kein Raum`).toHaveCount(0);
  const after = await page.locator(`${SCENE} [data-boardweek="${before.week}"]`).evaluate((el) => el.getBoundingClientRect().top);
  expect(after, `${name}: außerhalb des Modus steht die Woche wie vorher`).toBeCloseTo(before.y, 0);
}

test.describe('Spalten bearbeiten: der Kopf deckt die erste Woche nicht zu (DS-1), Maus 1440', { tag: ['@desktop', '@board'] }, () => {
  test('DS-1: im Modus rückt das Board um die Fächer-Zeile nach unten, „KW“ und Titel der ersten Woche ganz; danach wie vorher', async ({ page }) => {
    await gotoReady(page, '/');
    await checkHeadRoom(page, '1440');
  });
});

test.describe('Spalten bearbeiten: der Kopf deckt die erste Woche nicht zu (DS-1), iPad 820', { tag: ['@ipad', '@board'] }, () => {
  test('DS-1: im Modus rückt das Board um die Fächer-Zeile nach unten, „KW“ und Titel der ersten Woche ganz; danach wie vorher', async ({ page }) => {
    await gotoReady(page, '/');
    await checkHeadRoom(page, '820t');
  });
});
