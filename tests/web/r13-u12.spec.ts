// Paket r13-u12 – Mehrfachauswahl (Robin N061 V332, N073 Frage 17; U-E14; Auftrag runde13-oberflaeche, Paket U12, Anforderung 8).
// desktop (Maus 1440): Strg- und Umschalt-Klick nehmen Kasterl auf und heraus, die Details schließen bei mehreren, ein einfacher
// Klick wählt wieder eines; die Leiste ab zwei („2 ausgewählt · Erledigt · Verschieben … · Löschen · Fertig“) – Erledigt, Verschieben
// nach Woche und Löschen mit einer Rückfrage, je ein Rückgängig für alle; Entf fragt für alle, Esc hebt die Auswahl auf, ein Zug zieht
// nur das eine Kasterl; ein Wechsel der Auswahl rendert nur das betroffene Kasterl (Gegenfall: es rendert). ipad (Touch 820) und
// mobile (390): „Auswählen“ in der Kopfzeile, Tipps wählen aus und ab, Halten hebt nichts, Anlegen ruht, die Leiste an der Stelle
// des „+“, „Fertig“ beendet.

import type { Locator, Page } from '@playwright/test';

import { ansichtMenue, fertigKnopf } from './ansicht';
import { expect, expectAddress, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W43 = '2026-W43';
const toast = (page: Page) => page.getByRole('alert');
const bar = (page: Page) => page.locator(`${SCENE} [data-selectionbar]`);
const barAction = (page: Page, key: 'done' | 'move' | 'delete' | 'finish') => page.locator(`${SCENE} [data-selectionaction="${key}"]`);
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`);
const sideState = (page: Page) => page.locator(`${SCENE} [data-side="details"]`).getAttribute('data-sidestate');
const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05));

type Stored = { id: string; title: string; week: string; doneAt?: number };

/** Every stored item (IndexedDB `boardy`, store `items`). */
async function allItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as Stored[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}
const stored = async (page: Page, id: string) => (await allItems(page)).find((i) => i.id === id);

interface CardInfo {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Open board cards fully in view (away from heads and the bar's place), in reading order. */
async function cardsInView(page: Page): Promise<CardInfo[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.width > 0 && r.top > 200 && r.bottom < innerHeight - 160 && r.left >= 0 && r.right <= innerWidth - 20 && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, w: r.width, h: r.height };
      }),
  );
}

/** A point on the card's own surface beside its title (the lower left inner corner). */
const at = (c: CardInfo) => ({ x: c.x + 10, y: c.y + c.h - 4 });

async function clickWith(page: Page, c: CardInfo, key: 'Control' | 'Shift' | undefined): Promise<void> {
  const p = at(c);
  if (key) await page.keyboard.down(key);
  await page.mouse.click(p.x, p.y);
  if (key) await page.keyboard.up(key);
}

const chosen = async (page: Page, id: string) => /, ausgewählt/.test((await card(page, id).getAttribute('aria-label')) ?? '');

test.describe('r13-u12 Maus 1440: Strg-/Umschalt-Klick, Leiste, je ein Rückgängig', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('Strg- und Umschalt-Klick nehmen auf und heraus; die Details schließen bei mehreren; ein einfacher Klick wählt wieder nur eines', async ({ page }) => {
    const [a, b, c] = await cardsInView(page);
    expect(c, 'three cards in view').toBeTruthy();
    await clickWith(page, a, undefined);
    await expectAddress(page, `/?item=${a.id}`);
    await expect.poll(() => sideState(page)).toBe('open');
    // the first choosing click takes the card chosen alone along; the details close (they show one item only)
    await page.waitForTimeout(400);
    const [b2] = (await cardsInView(page)).filter((k) => k.id === b.id);
    await clickWith(page, b2 ?? b, 'Control');
    await expectAddress(page, '/');
    await expect.poll(() => sideState(page)).not.toBe('open');
    await expect(bar(page)).toContainText('2 ausgewählt');
    expect(await chosen(page, a.id)).toBe(true);
    expect(await chosen(page, b.id)).toBe(true);
    await page.waitForTimeout(400);
    const now = async (id: string) => (await cardsInView(page)).find((k) => k.id === id)!;
    await clickWith(page, await now(c.id), 'Shift');
    await expect(bar(page)).toContainText('3 ausgewählt');
    // a second choosing click takes a card out
    await clickWith(page, await now(b.id), 'Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    expect(await chosen(page, b.id)).toBe(false);
    // a plain click chooses one again: the bar goes, the details open
    await clickWith(page, await now(c.id), undefined);
    await expectAddress(page, `/?item=${c.id}`);
    await expect(bar(page)).toHaveCount(0);
    expect(await chosen(page, a.id)).toBe(false);
  });

  test('Leiste „Erledigt“ hakt alle ab, ein Rückgängig nimmt alle zurück; danach „Wieder offen“ wieder als „Erledigt“', async ({ page }) => {
    const list = (await cardsInView(page)).slice(0, 3);
    for (const k of list) await clickWith(page, k, 'Control');
    await expect(bar(page)).toContainText('3 ausgewählt');
    await expect(barAction(page, 'done')).toHaveAttribute('aria-label', 'Erledigt');
    await barAction(page, 'done').click();
    await expect(toast(page)).toContainText('3 erledigt');
    for (const k of list) await expect.poll(async () => (await stored(page, k.id))?.doneAt).toBeDefined();
    // still chosen – and all done: the button reopens
    await expect(barAction(page, 'done')).toHaveAttribute('aria-label', 'Wieder offen');
    await page.keyboard.press('Control+z');
    for (const k of list) await expect.poll(async () => (await stored(page, k.id))?.doneAt).toBeUndefined();
    await expect(barAction(page, 'done')).toHaveAttribute('aria-label', 'Erledigt');
  });

  test('„Verschieben …“ › Woche › KW 43: alle in einer Aktion; die Auswahl geht; ein Rückgängig holt alle zurück', async ({ page }) => {
    const list = (await cardsInView(page)).slice(0, 2);
    const weeks = await Promise.all(list.map(async (k) => (await stored(page, k.id))!.week));
    for (const k of list) await clickWith(page, k, 'Control');
    await barAction(page, 'move').click();
    await expect(page.getByRole('menu', { name: 'Verschieben nach …' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Woche', exact: true }).click();
    await page.getByRole('menuitemradio', { name: /^KW 43/ }).click();
    await expect(toast(page)).toContainText('2 Elemente in KW 43 verschoben');
    for (const k of list) await expect.poll(async () => (await stored(page, k.id))?.week).toBe(W43);
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    for (const [i, k] of list.entries()) await expect.poll(async () => (await stored(page, k.id))?.week).toBe(weeks[i]);
  });

  test('„Löschen“ fragt einmal („3 Elemente löschen?“), Abbrechen lässt alles; Löschen nimmt alle, ein Rückgängig bringt alle', async ({ page }) => {
    const list = (await cardsInView(page)).slice(0, 3);
    for (const k of list) await clickWith(page, k, 'Control');
    await barAction(page, 'delete').click();
    const ask = page.locator('[data-confirm="item"][data-confirmmany="3"]');
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('3 Elemente löschen?');
    await ask.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(ask).toHaveCount(0);
    await expect(bar(page)).toContainText('3 ausgewählt');
    await barAction(page, 'delete').click();
    await ask.getByRole('button', { name: 'Löschen' }).click();
    await expect(toast(page)).toContainText('3 Elemente gelöscht');
    for (const k of list) await expect.poll(async () => !!(await stored(page, k.id))).toBe(false);
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    for (const k of list) await expect.poll(async () => !!(await stored(page, k.id))).toBe(true);
    await expect(card(page, list[0].id)).toHaveCount(1);
  });

  test('Entf fragt für alle, ein zweites Entf löscht; Esc hebt die Auswahl auf; ein Zug zieht nur das eine Kasterl', async ({ page }) => {
    const [a, b, c] = await cardsInView(page);
    await clickWith(page, a, 'Control');
    await clickWith(page, b, 'Control');
    await page.keyboard.press('Delete');
    const ask = page.locator('[data-confirm="item"][data-confirmmany="2"]');
    await expect(ask).toContainText('2 Elemente löschen?');
    await page.keyboard.press('Delete');
    await expect(toast(page)).toContainText('2 Elemente gelöscht');
    for (const k of [a, b]) await expect.poll(async () => !!(await stored(page, k.id))).toBe(false);
    await page.keyboard.press('Control+z');
    for (const k of [a, b]) await expect.poll(async () => !!(await stored(page, k.id))).toBe(true);
    await page.waitForTimeout(500);
    // Esc lets the choice go
    const now = async (id: string) => (await cardsInView(page)).find((k) => k.id === id)!;
    await clickWith(page, await now(a.id), 'Control');
    await clickWith(page, await now(b.id), 'Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    expect(await chosen(page, a.id)).toBe(false);
    // a pull at another card: the choice goes, only that card is lifted (Esc puts it back)
    await clickWith(page, await now(a.id), 'Control');
    await clickWith(page, await now(b.id), 'Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    const p = at(await now(c.id));
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(p.x + i * 4, p.y + i * 3);
    await expect.poll(() => ghostShown(page)).toBe(true);
    await expect(bar(page)).toHaveCount(0);
    expect(await page.locator('[data-dragghost]').filter({ visible: true }).count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // R13-U12-B3: a lift with Space lets the choice go as the pull does – only the focused card is lifted (Esc puts it back)
    await page.waitForTimeout(500);
    await clickWith(page, await now(a.id), 'Control');
    await clickWith(page, await now(b.id), 'Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    await page.locator(`${SCENE} [data-itemid="${c.id}"][data-inline="1"]`).focus();
    await page.keyboard.press('Space');
    await expect(toast(page)).toContainText('Gehoben – Pfeile verschieben');
    await expect(bar(page)).toHaveCount(0);
    expect(await chosen(page, a.id)).toBe(false);
    expect(await chosen(page, b.id)).toBe(false);
    await page.keyboard.press('Escape');
  });

  test('R13-U12-B1: ein Umschalt-Klick auf den Text des schreibenden Titels erweitert die Markierung, statt auszuwählen', async ({ page }) => {
    const [, , c] = await cardsInView(page);
    // a plain click opens the title for writing (r12s/p10)
    await clickWith(page, c, undefined);
    const field = page.locator(`${SCENE} [data-itemid="${c.id}"] textarea`);
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    const length = await field.evaluate((el) => (el as HTMLTextAreaElement).value.length);
    expect(length, 'a title to mark').toBeGreaterThan(3);
    let box = (await field.boundingBox())!;
    const before = await chosen(page, c.id);
    // End made the title write (U-E8): wait until the state shows – the text cursor over the text – before the click (in
    // „selected“ a press on the text is the card's, a choosing click chooses). r13-kl1: the details open on the left by default,
    // the board glides aside while they open – each try takes the field where it stands now
    let nudge = 0;
    await expect(async () => {
      nudge = 1 - nudge;
      box = (await field.boundingBox())!;
      await page.mouse.move(box.x + 4 + nudge, box.y + 10);
      expect(await field.evaluate((el) => (el as HTMLTextAreaElement).style.cursor)).toBe('text');
    }).toPass({ timeout: 5_000 });
    await page.keyboard.down('Shift');
    await page.mouse.click(box.x + 4, box.y + 10);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    // still writing, the marking reaches from the click to the caret; the choice is as before (the one card with its details,
    // no multiple choice)
    await expect(field).toBeFocused();
    const sel = await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd]);
    expect(sel[1], 'the marking ends at the caret').toBe(length);
    expect(sel[0], 'and begins at the click').toBeLessThan(2);
    await expectAddress(page, `/?item=${c.id}`);
    expect(await chosen(page, c.id), 'the choice unchanged').toBe(before);
    await expect(bar(page)).toHaveCount(0);
    // the counter case (a choosing click beside the text while the title writes) is the first test's Strg-click
    await page.keyboard.press('Escape');
  });

  test('ein Wechsel der Auswahl rendert nur das betroffene Kasterl und die Leiste – nicht das Board, keine Zeile (Gegenfall: das Kasterl rendert)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'SelectionBar']);
    await gotoReady(page, '/');
    const [a, b, c] = await cardsInView(page);
    await clickWith(page, a, 'Control');
    await clickWith(page, b, 'Control');
    await expect(bar(page)).toContainText('2 ausgewählt');
    // the pointer rests on the next card first (its hover renders it), then the count starts
    const p = at(c);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(400);
    await startRenderCount(page);
    await page.keyboard.down('Control');
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.up('Control');
    await expect(bar(page)).toContainText('3 ausgewählt');
    await page.waitForTimeout(300);
    const n = await readRenderCount(page);
    expect(n.Board ?? 0, 'Board').toBe(0);
    expect(n.WeekRowImpl ?? 0, 'WeekRow').toBe(0);
    // the counter case: the chosen card renders – and only it (once, at most twice for its focus and press states)
    expect(n.CardImpl ?? 0, 'Card').toBeGreaterThan(0);
    expect(n.CardImpl ?? 0, 'only the chosen card').toBeLessThanOrEqual(2);
    expect(n.SelectionBar ?? 0, 'the bar').toBeGreaterThan(0);
  });
});

/**
 * r13-gk3 (SPEZ N187 §3.2, §3.3): „Mehrere auswählen“ is a row of the menu „Ansicht“ at the touch; the mode ends through „Fertig“
 * in its bar at the bottom – no second „Fertig“ in the top bar. Überholt durch N187: der Knopf „Auswählen“ ↔ „Fertig“ in der
 * Kopfzeile (r13-u12).
 */
const startSelect = (page: Page) => ansichtMenue(page, 'Mehrere auswählen');

async function tapOn(page: Page, l: Locator): Promise<void> {
  const b = (await l.boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

/** Holds a finger on (x, y) for `ms` without moving, then lifts it (CDP). */
async function hold(page: Page, x: number, y: number, ms: number, during?: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await page.waitForTimeout(ms);
    if (during) await during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

test.describe('r13-u12 iPad (Touch 820): „Auswählen“, Tipps, Leiste, „Fertig“', { tag: ['@ipad', '@board'] }, () => {
  test('„Auswählen“ in der Kopfzeile; Tipps wählen aus und ab; Halten hebt nichts; Anlegen ruht; Leiste statt „+“; „Fertig“ beendet', async ({ page }) => {
    await gotoReady(page, '/');
    // r13-g12: the floating „+“ is „Aufgabe anlegen“ of the pair; r14-al1 (E48): the one „+“ „Neu anlegen“
    const fab = page.locator(`${SCENE} [data-createfab="task"] [role="button"][aria-label="Neu anlegen"]`);
    await expect(fab).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
    const [a, b, c] = await cardsInView(page);
    expect(c, 'three cards in view').toBeTruthy();
    await startSelect(page);
    await expect(bar(page)).toContainText('0 ausgewählt');
    await expect(fab).toHaveCount(0);
    await expect(fertigKnopf(page), 'no second „Fertig“ in the top bar (SPEZ §3.3)').toHaveCount(0);
    // the bar's targets are 44 px at the touch
    const hit = (await barAction(page, 'finish').boundingBox())!;
    expect(hit.height).toBeGreaterThanOrEqual(44);
    // taps choose and un-choose – no details, no title edit
    await page.touchscreen.tap(at(a).x, at(a).y);
    await expect(bar(page)).toContainText('1 ausgewählt');
    await page.touchscreen.tap(at(b).x, at(b).y);
    await expect(bar(page)).toContainText('2 ausgewählt');
    await page.touchscreen.tap(at(a).x, at(a).y);
    await expect(bar(page)).toContainText('1 ausgewählt');
    expect(await chosen(page, a.id)).toBe(false);
    expect(await chosen(page, b.id)).toBe(true);
    await expectAddress(page, '/');
    await expect(page.locator(`${SCENE} [data-itemid] textarea`)).toHaveCount(0);
    // holding a card lifts nothing (dragging rests) – the release chooses it
    let lifted = false;
    await hold(page, at(c).x, at(c).y, 600, async () => {
      lifted = await ghostShown(page);
    });
    expect(lifted, 'no lift in the mode').toBe(false);
    await expect(bar(page)).toContainText('2 ausgewählt');
    // creating rests: a tap on a cell shows no „+ Element“
    const faces = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-deletezone]')].filter((z) => Number(getComputedStyle(z.previousElementSibling?.querySelector('[data-addface]') as HTMLElement).opacity) > 0.5).length);
    const cell = page.locator(`${SCENE} [data-boardcell][data-addcell]`).filter({ visible: true }).first();
    const cb = (await cell.boundingBox())!;
    await page.touchscreen.tap(cb.x + cb.width / 2, cb.y + Math.min(cb.height - 4, 220));
    await page.waitForTimeout(300);
    expect(await faces()).toBe(0);
    await expect(bar(page)).toContainText('2 ausgewählt');
    // „Erledigt“ for both, then „Fertig“: the bar goes, the „+“ is back
    await tapOn(page, barAction(page, 'done'));
    await expect(toast(page)).toContainText('2 erledigt');
    await tapOn(page, barAction(page, 'finish'));
    await expect(bar(page)).toHaveCount(0);
    await expect(fab).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
    expect(await chosen(page, b.id)).toBe(false);
  });
});

test.describe('r13-u12 Handy 390: „Auswählen“, Tipps, Leiste, „Fertig“', { tag: ['@mobile', '@handy'] }, () => {
  test('ein Tipp wählt statt die Details zu öffnen; die Leiste löscht nach einer Rückfrage; „Fertig“ bringt das „+“ zurück', async ({ page }) => {
    await gotoReady(page, '/');
    // the phone's floating pair (r13-g12: „Aufgabe anlegen“ and „Termin anlegen“; the section heads carry their own)
    const creates = page.locator(`${SCENE} [data-createfab] [role="button"]`);
    const fab = page.locator(`${SCENE} [data-createfab="task"] [role="button"]`);
    await expect(fab).toBeVisible();
    const withFab = await creates.count();
    // r14-al1 (E48, L-78 mit N214-12): one „+“ (until then the pair's two buttons)
    expect(withFab, 'the one „+“').toBe(1);
    await startSelect(page);
    await expect(bar(page)).toContainText('0 ausgewählt');
    await expect(creates, 'the bar stands at the place of the pair').toHaveCount(0);
    // the cards of the current week's page, away from head and bar
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-mpage="2026-W41"] [role="button"]')]
        .filter((e) => e.querySelector('[data-cardtitle]'))
        .map((e) => ({ r: e.getBoundingClientRect(), t: e.querySelector('[data-cardtitle]')?.textContent ?? '' }))
        .filter(({ r }) => r.width > 200 && r.top > 160 && r.bottom < innerHeight - 160)
        .map(({ r, t }) => ({ x: r.x + 60, y: r.y + r.height / 2, t })),
    );
    expect(cards.length, 'two cards in view').toBeGreaterThanOrEqual(2);
    await page.touchscreen.tap(cards[0].x, cards[0].y);
    await expect(bar(page)).toContainText('1 ausgewählt');
    await page.touchscreen.tap(cards[1].x, cards[1].y);
    await expect(bar(page)).toContainText('2 ausgewählt');
    await expect(page).not.toHaveURL(/\/item\//);
    // the bar fits the phone in one row
    const bb = (await bar(page).boundingBox())!;
    expect(bb.x).toBeGreaterThanOrEqual(0);
    expect(bb.x + bb.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await tapOn(page, barAction(page, 'delete'));
    const ask = page.locator('[data-confirm="item"][data-confirmmany="2"]');
    await expect(ask).toContainText('2 Elemente löschen?');
    await tapOn(page, ask.getByRole('button', { name: 'Löschen' }));
    await expect(toast(page)).toContainText('2 Elemente gelöscht');
    await expect(bar(page)).toContainText('0 ausgewählt');
    await tapOn(page, barAction(page, 'finish'));
    await expect(bar(page)).toHaveCount(0);
    await expect(creates).toHaveCount(withFab);
    await expect(fab).toBeVisible();
  });
});
