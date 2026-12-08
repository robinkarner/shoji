// The multiple choice of the week board and the phone, seen and started (Paket r14-ma1, Auftrag runde14-1.0.2-teil-d Paket MA1, E52,
// E53; Robin N283 „auf der linken Seite von einem Element bisschen was, dass es ausgewählt ist. So ein bisschen ein dickerer Rahmen“,
// „erstens einmal ist der verpackt“, N217-1). The edge: 4 px in the accent inside the left edge of every element chosen together
// with others – with the mouse from the second, in the mode from the first –, over the whole height, without moving any text; the
// ghost carries none. „Auswählen“ in the element's menu (right click, hold) starts the choice with it. The ring (1a): one ring on
// card, block and chip, also with the keyboard's focus after Enter in the title. The bar's actions, Strg-/Umschalt-click and the mode
// of the menu „Ansicht“ as before: r13-u12.spec.ts.

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenue, kopfzeile } from './ansicht';
import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const PHONE_PAGE = '[data-mpage="2026-W41"]';
const bar = (page: Page) => page.locator(`${SCENE} [data-selectionbar]`);
const barAction = (page: Page, key: 'done' | 'move' | 'delete' | 'finish') => page.locator(`${SCENE} [data-selectionaction="${key}"]`);
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const edges = (page: Page) => page.locator(`${SCENE} [data-choiceedge]`).filter({ visible: true });
const elementMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Element:/ });
const toast = (page: Page) => page.getByRole('alert');

interface CardInfo {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Open board cards fully in view, away from heads and the bar's place, in reading order (a routine's only with `routine`). */
async function cardsInView(page: Page, routine = false): Promise<CardInfo[]> {
  return page.evaluate(
    (rt) =>
      [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const isRoutine = (e.getAttribute('data-itemid') ?? '').includes('~');
          return isRoutine === rt && r.width > 0 && r.top > 170 && r.bottom < innerHeight - 160 && r.left >= 0 && r.right <= innerWidth - 20 && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
        })
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, w: r.width, h: r.height };
        }),
    routine,
  );
}

/** A point on the card's own surface beside its title (the lower left inner corner). */
const at = (c: CardInfo) => ({ x: c.x + 10, y: c.y + c.h - 4 });

async function ctrlClick(page: Page, c: CardInfo): Promise<void> {
  await page.keyboard.down('Control');
  await page.mouse.click(at(c).x, at(c).y);
  await page.keyboard.up('Control');
}

/** The drawn rectangles of every text in the card (title, meta line, signs). */
function textRects(page: Page, id: string): Promise<number[][]> {
  return card(page, id).evaluate((el) => {
    const out: number[][] = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) out.push([r.x, r.y, r.width, r.height]);
    }
    return out;
  });
}

/** The ring the card, block or chip draws: its outline (width, offset, style, colour as drawn), on the element or its first child. */
function ringOf(el: Locator): Promise<{ width: string; offset: string; style: string; radius: string }> {
  return el.evaluate((e) => {
    // the board's card draws its ring on the view inside its focusable element
    const own = getComputedStyle(e);
    const drawn = e.hasAttribute('data-inline') ? getComputedStyle(e.firstElementChild as Element) : own;
    return { width: drawn.outlineWidth, offset: drawn.outlineOffset, style: drawn.outlineStyle, radius: own.borderRadius };
  });
}
const RING = { width: '2px', offset: '-1px', style: 'solid' };

/** One finger holds still at the element until it lifts (its ghost shows) and lets go: the element's menu opens. */
async function holdMenu(page: Page, el: Locator): Promise<Locator> {
  const p = await holdPointOf(el);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    expect(await holdUntilLifted(page), 'Halten hebt').toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  const menu = elementMenu(page);
  await expect(menu).toBeVisible();
  return menu;
}

async function tapOn(page: Page, l: Locator): Promise<void> {
  const b = await boxOf(l);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

/** The edge lies at the element's left edge: 4 px (the 1-px line in surface beside it excluded), over the whole height, ± 0.5 px. */
async function expectEdgeAt(page: Page, box: { x: number; y: number; height: number }, what: string): Promise<void> {
  const bars = await edges(page).evaluateAll((list) =>
    list.map((e) => {
      const r = (e.firstElementChild as HTMLElement).getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width - (parseFloat(getComputedStyle(e.firstElementChild as Element).borderRightWidth) || 0), h: r.height };
    }),
  );
  const mine = bars.find((b) => Math.abs(b.x - box.x) <= 0.5 && Math.abs(b.y - box.y) <= 0.5);
  expect(mine, `${what}: Rand an der linken Kante (${JSON.stringify({ box, bars })})`).toBeTruthy();
  expect(Math.abs(mine!.w - 4), `${what}: 4 px breit`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(mine!.h - box.height), `${what}: über die ganze Höhe`).toBeLessThanOrEqual(0.5);
}

test.describe('Mehrfachauswahl, Maus 1440: Rand ab dem zweiten, „Auswählen“ im Element-Menü, ein Ring', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('Strg-Klick: das erste trägt nur den Ring, ab dem zweiten tragen alle den linken Rand; kein Text bewegt sich; ein Klick wählt wieder nur eines', async ({ page }) => {
    const [a, b, c] = await cardsInView(page);
    expect(c, 'three cards in view').toBeTruthy();
    const rest = [await textRects(page, a.id), await textRects(page, b.id)];
    expect(rest[0].length).toBeGreaterThan(0);
    await ctrlClick(page, a);
    expect(await ringOf(card(page, a.id))).toMatchObject(RING);
    await expect(edges(page), 'one chosen alone: no edge').toHaveCount(0);
    await ctrlClick(page, b);
    await expect(edges(page)).toHaveCount(2);
    await expectEdgeAt(page, await boxOf(card(page, a.id)), 'erstes');
    await expectEdgeAt(page, await boxOf(card(page, b.id)), 'zweites');
    for (const [i, id] of [a.id, b.id].entries()) {
      const now = await textRects(page, id);
      expect(now.length).toBe(rest[i].length);
      for (const [k, r] of now.entries()) for (const [j, v] of r.entries()) expect(Math.abs(v - rest[i][k][j]), `text rect ${id} ${k}.${j}`).toBeLessThanOrEqual(0.5);
    }
    await ctrlClick(page, c);
    await expect(edges(page)).toHaveCount(3);
    await expect(bar(page)).toContainText('3 ausgewählt');
    // the edge takes no press: a click on it reaches the card (here it goes out of the choice)
    await page.keyboard.down('Control');
    await page.mouse.click(c.x + 2, c.y + c.h / 2);
    await page.keyboard.up('Control');
    await expect(edges(page)).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(edges(page)).toHaveCount(0);
    await ctrlClick(page, a);
    await ctrlClick(page, b);
    await expect(edges(page)).toHaveCount(2);
    await page.mouse.click(at(c).x, at(c).y);
    await expect(edges(page), 'a plain click chooses one').toHaveCount(0);
    expect(await ringOf(card(page, c.id))).toMatchObject(RING);
  });

  test('Rechtsklick › „Auswählen“ nach „Titel bearbeiten“, ohne Taste: wie ein Strg-Klick; am gewählten „Abwählen“; kein Knopf in der Kopfzeile', async ({ page }) => {
    const [a, b] = await cardsInView(page);
    await card(page, a.id).click({ button: 'right', position: { x: 10, y: a.h - 4 } });
    const menu = elementMenu(page);
    await expect(menu).toBeVisible();
    const rows = await menu.getByRole('menuitem').evaluateAll((list) => list.map((r) => (r.getAttribute('aria-label') ?? r.textContent ?? '').trim()));
    expect(rows.slice(0, 3).map((r) => r.replace(/Enter$/, ''))).toEqual(['Öffnen', 'Titel bearbeiten', 'Auswählen']);
    await menu.getByRole('menuitem', { name: 'Auswählen', exact: true }).click();
    await expect(menu).toHaveCount(0);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', /, ausgewählt/);
    await expect(edges(page)).toHaveCount(0);
    await expect(bar(page), 'one chosen with the mouse: no bar, as after a Strg-click').toHaveCount(0);
    await card(page, b.id).click({ button: 'right', position: { x: 10, y: b.h - 4 } });
    await elementMenu(page).getByRole('menuitem', { name: 'Auswählen', exact: true }).click();
    await expect(bar(page)).toContainText('2 ausgewählt');
    await expect(edges(page)).toHaveCount(2);
    await card(page, a.id).click({ button: 'right', position: { x: 10, y: a.h - 4 } });
    await elementMenu(page).getByRole('menuitem', { name: 'Abwählen', exact: true }).click();
    await expect(card(page, a.id)).not.toHaveAttribute('aria-label', /, ausgewählt/);
    await expect(edges(page)).toHaveCount(0);
    await expect(kopfzeile(page).getByRole('button', { name: /auswählen/i }), 'N283: no button in the head bar').toHaveCount(0);
  });

  test('„Auswählen“ am allein gewählten Element: es bleibt gewählt, die Details schließen; ein Strg-Klick nimmt das nächste dazu', async ({ page }) => {
    const [a] = await cardsInView(page);
    await page.mouse.click(at(a).x, at(a).y);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await page.waitForTimeout(450);
    await card(page, a.id).click({ button: 'right', position: { x: 10, y: 8 } });
    await elementMenu(page).getByRole('menuitem', { name: 'Auswählen', exact: true }).click();
    await expect(card(page, a.id)).toHaveAttribute('aria-label', /, ausgewählt/);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).not.toHaveAttribute('data-sidestate', 'open');
    const next = (await cardsInView(page)).find((c) => c.id !== a.id)!;
    await ctrlClick(page, next);
    await expect(bar(page)).toContainText('2 ausgewählt');
    await expect(edges(page)).toHaveCount(2);
  });

  test('Leiste wie bisher: „Erledigt“ mit einem Rückgängig, „Fertig“ nimmt Rand und Auswahl; ein Zug zeigt den Rand nicht am Geist', async ({ page }) => {
    const [a, b] = await cardsInView(page);
    await ctrlClick(page, a);
    await ctrlClick(page, b);
    await barAction(page, 'done').click();
    await expect(toast(page)).toContainText('2 erledigt');
    await expect(edges(page), '„Erledigt“ keeps the choice').toHaveCount(2);
    await page.keyboard.press('Control+z');
    await barAction(page, 'finish').click();
    await expect(edges(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await ctrlClick(page, a);
    await ctrlClick(page, b);
    await expect(edges(page)).toHaveCount(2);
    await page.mouse.move(at(a).x, at(a).y);
    await page.mouse.down();
    await page.mouse.move(at(a).x + 20, at(a).y + 10, { steps: 4 });
    await expect(page.locator('[data-dragghost]').first()).toBeVisible();
    await expect(page.locator('[data-dragghost] [data-choiceedge]')).toHaveCount(0);
    await expect(edges(page), 'a pull lets the choice go').toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test('die Ansicht wechseln leert die Auswahl (auch das eine mit der Maus gewählte)', async ({ page }) => {
    const [a, b] = await cardsInView(page);
    await ctrlClick(page, a);
    await ctrlClick(page, b);
    await expect(bar(page)).toContainText('2 ausgewählt');
    await ansicht(page, 'Pinnwand');
    await ansicht(page, 'Wochenboard');
    await expect(bar(page)).toHaveCount(0);
    await expect(edges(page)).toHaveCount(0);
    await ctrlClick(page, a);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', /, ausgewählt/);
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Wochenboard');
    await expect(card(page, a.id)).not.toHaveAttribute('aria-label', /, ausgewählt/);
  });

  // Sammelrunde Los 1.0.2-D (R14-MA1-G2, L-78: until then 3 px after Enter or Esc as well – one state in two strengths)
  test('1a: nach Enter oder Esc im Titel steht EIN runder Ring um das Kasterl, so stark wie nach einem Klick; erst mit Tab ist er 1 px stärker', async ({ page }) => {
    const [a] = await cardsInView(page);
    const ring = () =>
      card(page, a.id).evaluate((e) => {
        const s = getComputedStyle(e);
        return { visible: e.matches(':focus-visible'), width: s.outlineWidth, offset: s.outlineOffset, radius: s.borderRadius };
      });
    const field = page.locator(`${SCENE} [data-itemid="${a.id}"] textarea`);
    for (const key of ['Enter', 'Escape']) {
      // (the details the first click opened move the board: the card's own place now)
      const now = await boxOf(card(page, a.id));
      await page.mouse.click(now.x + 10, now.y + now.height - 4);
      await expect(field).toBeFocused();
      await page.keyboard.press('End');
      await page.keyboard.press(key);
      await expect(card(page, a.id)).toBeFocused();
      // the focus ring starts where the selection's ring starts and is as round as the card: no gap, no box around it
      expect(await ring(), key).toEqual({ visible: true, width: '2px', offset: '-1px', radius: '8px' });
      expect(await ringOf(card(page, a.id))).toMatchObject(RING);
      await page.waitForTimeout(450); // past the double-tap window
    }
    // away and back by Tab: the keyboard's own focus is one pixel stronger
    await page.keyboard.press('Tab');
    await expect(card(page, a.id)).not.toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(card(page, a.id)).toBeFocused();
    expect(await ring(), 'Tab').toEqual({ visible: true, width: '3px', offset: '-1px', radius: '8px' });
  });

  // Sammelrunde Los 1.0.2-D (R14-MA1-B1): the ring covered the dashes of the place a chosen element was pulled from
  test('ein gewähltes Element gezogen: sein leerer Platz bleibt gestrichelt, kein Ring – auch nach Esc im Titel', async ({ page }) => {
    const [a] = await cardsInView(page);
    await page.mouse.click(at(a).x, at(a).y);
    await expect(page.locator(`${SCENE} [data-itemid="${a.id}"] textarea`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card(page, a.id)).toBeFocused();
    await page.waitForTimeout(450); // past the double-tap window and the details' glide
    const now = await boxOf(card(page, a.id));
    const from = { x: now.x + 10, y: now.y + now.height - 4 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 24, from.y + 12, { steps: 5 });
    await expect(page.locator('[data-dragghost]').first()).toBeVisible();
    const place = () =>
      card(page, a.id).evaluate((e) => {
        const drawn = getComputedStyle(e.firstElementChild as Element);
        return { border: drawn.borderTopStyle, ring: drawn.outlineStyle, focus: getComputedStyle(e).outlineStyle };
      });
    await expect.poll(place).toEqual({ border: 'dashed', ring: 'none', focus: 'none' });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(async () => (await place()).border, { message: 'back home: the element again' }).toBe('solid');
  });

  // Sammelrunde Los 1.0.2-D (R14-MA1-G1): the line beside the edge in every column, also the red one (its stripe is almost the accent)
  test('rote Spalte: mehrfach gewählt trägt neben dem Rand die Trennlinie, einzeln gewählt nicht', async ({ page }) => {
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('columns', 'readwrite');
            const store = tx.objectStore('columns');
            const all = store.getAll();
            all.onsuccess = () => {
              for (const c of all.result) store.put({ ...c, colorKey: 'red' });
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await gotoReady(page, '/');
    const [a, b] = await cardsInView(page);
    await ctrlClick(page, a);
    await expect(edges(page)).toHaveCount(0);
    await ctrlClick(page, b);
    await expect(edges(page)).toHaveCount(2);
    const line = await edges(page).evaluateAll((list) =>
      list.map((e) => {
        const s = getComputedStyle(e.firstElementChild as Element);
        return { width: parseFloat(s.borderRightWidth), apart: s.borderRightColor !== s.backgroundColor };
      }),
    );
    for (const l of line) expect(l).toEqual({ width: expect.any(Number), apart: true });
    for (const l of line) expect(l.width).toBeGreaterThanOrEqual(1);
  });
});

test.describe('Mehrfachauswahl, Maus 1440: Routine-Kasterl', { tag: ['@desktop', '@board'] }, () => {
  test('ein Routine-Kasterl mit Punkten trägt den Rand über die ganze Höhe, seine Punkte und der Kreis bleiben', async ({ page }) => {
    await gotoReady(page, '/?seed=42&weeks=6&cols=4&perCell=3&routines=5');
    const [rt] = await cardsInView(page, true);
    expect(rt, 'a routine card in view').toBeTruthy();
    const [a] = await cardsInView(page);
    await ctrlClick(page, a);
    await page.keyboard.down('Control');
    await card(page, rt.id).click({ position: { x: 16, y: 10 } });
    await page.keyboard.up('Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    await expect(edges(page)).toHaveCount(2);
    await expectEdgeAt(page, await boxOf(card(page, rt.id)), 'Routine');
  });
});

test.describe('Auswahlrahmen im Kalender, Maus 1440 (1a)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Block und Ablage-Chip tragen denselben Ring wie das Kasterl', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`).filter({ visible: true }), { inset: { top: 200, left: 440, bottom: 100 } });
    const id = await block.getAttribute('data-itemid');
    await block.click({ position: { x: 12, y: 8 } });
    const chosen = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`).first();
    await expect(chosen).toHaveAttribute('data-ringed', '1');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-itemid] textarea`)).toHaveCount(0);
    // the same stroke on every side: the ring covers the outer pixel of the column's edge on the left too
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await ringOf(chosen)).toMatchObject(RING);
    await page.keyboard.press('Escape');
    const chip = page.locator(`${SCENE} [data-traychip]`).filter({ visible: true }).first();
    const chipId = await chip.getAttribute('data-itemid');
    await chip.click({ position: { x: 14, y: 8 } });
    const chosenChip = page.locator(`${SCENE} [data-traychip][data-itemid="${chipId}"]`).first();
    // until r14-ma1 a chosen chip wore no ring at all
    await expect(chosenChip).toHaveAttribute('data-ringed', '1');
    expect(await ringOf(chosenChip)).toMatchObject(RING);
  });
});

test.describe('Mehrfachauswahl, iPad hoch (Touch 820): „Auswählen“ nach Halten, Rand, Tipps', { tag: ['@ipad', '@board'] }, () => {
  test('Halten › „Auswählen“ startet den Modus mit diesem Element; ein Tipp nimmt dazu und weg; „Fertig“ beendet; im Kalender keine Zeile', async ({ page }) => {
    await gotoReady(page, '/');
    const [a, b] = await cardsInView(page);
    expect(b, 'two cards in view').toBeTruthy();
    const menu = await holdMenu(page, card(page, a.id));
    const row = menu.getByRole('menuitem', { name: 'Auswählen', exact: true });
    await expectTouchZiel(row, 44);
    await expectLesbar(row.getByText('Auswählen', { exact: true }), { ausnahme: { pruefung: 'breite', grund: 'ein Wort als Menüzeile, kein umbrechender Text' } });
    await tapOn(page, row);
    await expect(menu).toHaveCount(0);
    await expect(bar(page)).toContainText('1 ausgewählt');
    await expect(edges(page), 'in the mode from the first one').toHaveCount(1);
    await expectEdgeAt(page, await boxOf(card(page, a.id)), 'gehalten');
    await page.touchscreen.tap(at(b).x, at(b).y);
    await expect(bar(page)).toContainText('2 ausgewählt');
    await expect(edges(page)).toHaveCount(2);
    await page.touchscreen.tap(at(a).x, at(a).y);
    await expect(bar(page)).toContainText('1 ausgewählt');
    await expect(edges(page)).toHaveCount(1);
    await expectEdgeAt(page, await boxOf(card(page, b.id)), 'der zweite bleibt');
    await expect(page.locator(`${SCENE} [data-itemid] textarea`)).toHaveCount(0);
    await tapOn(page, barAction(page, 'finish'));
    await expect(bar(page)).toHaveCount(0);
    await expect(edges(page)).toHaveCount(0);
    await ansicht(page, 'Kalender');
    const block = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`).filter({ visible: true }), { inset: { top: 200, left: 60, bottom: 120, right: 30 } });
    const calendarMenu = await holdMenu(page, block);
    await expect(calendarMenu.getByRole('menuitem', { name: 'Titel bearbeiten', exact: true })).toBeVisible();
    await expect(calendarMenu.getByRole('menuitem', { name: 'Auswählen', exact: true })).toHaveCount(0);
  });

  test('der Weg über das Menü „Ansicht“ bleibt: „Mehrere auswählen“, Tipps, Rand am ersten', async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await cardsInView(page);
    await ansichtMenue(page, 'Mehrere auswählen');
    await expect(bar(page)).toContainText('0 ausgewählt');
    await expect(edges(page)).toHaveCount(0);
    await page.touchscreen.tap(at(a).x, at(a).y);
    await expect(edges(page)).toHaveCount(1);
  });
});

test.describe('Mehrfachauswahl, Handy 390: „Auswählen“ nach Halten, Rand, Leiste', { tag: ['@mobile', '@handy'] }, () => {
  test('Halten › „Auswählen“, zwei Tipps, drei Ränder; „Erledigt“ wirkt; „Fertig“ beendet', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = page.locator(`${PHONE_PAGE} [role="button"]:has([data-cardtitle])`).filter({ visible: true });
    const boxes: { x: number; y: number; width: number; height: number }[] = [];
    const locs: Locator[] = [];
    for (const c of await cards.all()) {
      const b = await c.boundingBox();
      if (!b || b.width < 200 || b.y < 160 || b.y + b.height > 844 - 160) continue;
      boxes.push(b);
      locs.push(c);
    }
    expect(boxes.length, 'three cards in view').toBeGreaterThanOrEqual(3);
    const menu = await holdMenu(page, locs[0]);
    const row = menu.getByRole('menuitem', { name: 'Auswählen', exact: true });
    await expectTouchZiel(row, 44);
    await expectLesbar(row.getByText('Auswählen', { exact: true }), { ausnahme: { pruefung: 'breite', grund: 'ein Wort als Menüzeile, kein umbrechender Text' } });
    await tapOn(page, row);
    await expect(bar(page)).toContainText('1 ausgewählt');
    await expect(edges(page)).toHaveCount(1);
    for (const b of boxes.slice(1, 3)) await page.touchscreen.tap(b.x + 60, b.y + b.height / 2);
    await expect(bar(page)).toContainText('3 ausgewählt');
    await expect(edges(page)).toHaveCount(3);
    for (const b of boxes.slice(0, 3)) await expectEdgeAt(page, b, 'Handy');
    await expect(page).not.toHaveURL(/\/item\//);
    await tapOn(page, barAction(page, 'done'));
    await expect(toast(page)).toContainText(/erledigt/);
    await tapOn(page, barAction(page, 'finish'));
    await expect(bar(page)).toHaveCount(0);
    await expect(edges(page)).toHaveCount(0);
  });
});
