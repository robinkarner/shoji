// Runde 11, Kalender-Gesten (zurückgestellt aus Design-Runde 10): KAL-06 Dauer per Ziehen auf freier Fläche (Maus und Touch),
// KAL-12 Esc beim Kantenziehen, KAL-16 Hover-Zustände (Maus), K06 Seitenleiste nur bei genug Platz.
// Touch über CDP Input.dispatchTouchEvent (wie fixtures.ts touchDrag); Uhr fest auf Fr 9.10.2026 10:00 (KW 41).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, onScreen, type Point, test, timingBound, TIMING_TWINS } from './fixtures';
import { anlegenAmOrt, geist, legeAn } from './kalenderFlaeche';

const CUR = '[data-calpage="current"]';
const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });
// r13-kd4 (KD4-E1, KD-E5 A): new items in the hour grid are appointments, „Neuer Termin“ (before „Neues Element“)
const fresh = (page: Page) => page.locator(CUR).locator('[aria-label^="Neuer Termin, "]');
const preview = (page: Page) => page.locator(CUR).locator('[data-calcreate="shown"]');

async function centerOfBox(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Mitte der Tagesspalte (Kopf „Mi 7“ usw.) auf der sichtbaren Seite. */
async function dayCenterX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(CUR).locator(`[aria-label="${label}"]`));
  return b.x + b.width / 2;
}

/** Höhe der Stundenlinie `hour` („10:00“) im Fenster (das Achs-Label sitzt mittig auf der Linie). */
async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/** Pixel je Minute im Stundenraster (Abstand zweier Achs-Labels). */
async function pxPerMin(page: Page): Promise<number> {
  return ((await hourY(page, '11:00')) - (await hourY(page, '10:00'))) / 60;
}

/** Liegt an (x, y) freie Fläche der Tagesspalte (kein Block, kein Griff, kein Knopf wie „+ n weitere“, keine Vorschau)? */
async function isFree(page: Page, x: number, y: number): Promise<boolean> {
  return page.evaluate(
    ({ px, py }) => {
      const el = document.elementFromPoint(px, py);
      return !!el && !el.closest('[data-itemid]') && !el.closest('[role="button"]') && !el.closest('[aria-label="Ende ändern"], [aria-label="Beginn ändern"]');
    },
    { px: x, py: y },
  );
}

/** Erste Tagesspalte, deren Fläche zwischen den Uhrzeiten `from` und `to` (Minuten ab der Linie `hour`) ganz frei ist. */
async function freeColumn(page: Page, labels: string[], fromY: number, toY: number): Promise<number> {
  for (const label of labels) {
    const loc = page.locator(CUR).locator(`[aria-label="${label}"]`);
    if ((await loc.count()) === 0) continue;
    const x = await dayCenterX(page, label);
    let free = true;
    for (let y = fromY; y <= toY && free; y += 8) free = await isFree(page, x, y);
    if (free) return x;
  }
  throw new Error(`keine freie Spalte zwischen y=${fromY} und y=${toY}`);
}

/** Freies Fenster in der Tagesspalte `label`: erste der Stunden, ab deren Linie (+6 px) `minutes` Minuten frei und im Bild sind. */
async function freeWindow(page: Page, label: string, hours: string[], minutes: number): Promise<{ x: number; y0: number; y1: number; hour: string }> {
  const ppm = await pxPerMin(page);
  const vh = page.viewportSize()!.height;
  const x = await dayCenterX(page, label);
  for (const hour of hours) {
    const line = await hourY(page, hour);
    const y0 = line + 6;
    const y1 = line + minutes * ppm;
    if (y0 < 220 || Math.max(y0, y1) > vh - 60) continue;
    let free = true;
    for (let y = y0; y <= Math.max(y0, y1) + 8 && free; y += 8) free = await isFree(page, x, y);
    if (free) return { x, y0, y1, hour };
  }
  throw new Error(`kein freies Fenster in ${label}`);
}

/** „13:00“ + `minutes` als „HH:MM“. */
function plus(hour: string, minutes: number): string {
  const [h, m] = hour.split(':').map(Number);
  const t = h * 60 + m + minutes;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Stunden-Raster einschalten (Kopfzeilen-Reiter am Desktop, Knopf im Kalenderkopf am Handy) und auf den Tagesbeginn warten. */
async function showHours(page: Page, _touch = false): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“ (kalenderModus taps at the touch)
  await kalenderModus(page, 'Stunden');
  // the shown view's hour label: since r14-gf9 a visited (hidden) board carries „10:00“ as a meta part of its own (data-metapart)
  await expect(page.locator('[data-tabscene="active"]').getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
}

async function cdpOf(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

/** Touch-Druck per CDP: drücken, `holdMs` halten, loslassen (ohne Bewegung). */
async function touchPress(page: Page, at: Point, holdMs = 60): Promise<void> {
  const cdp = await cdpOf(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Finger auflegen, `holdMs` ruhig halten, in Schritten à 16 ms nach `to` und loslassen. */
async function touchGesture(page: Page, from: Point, to: Point, opts: { holdMs?: number; steps?: number } = {}): Promise<void> {
  const cdp = await cdpOf(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
    const steps = opts.steps ?? 15;
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** scrollTop des Tageskörpers (der senkrechte Scroll-Container über den Seiten). */
async function bodyScrollTop(page: Page): Promise<number> {
  return page.locator(CUR).last().evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.scrollTop;
    }
    return -1;
  });
}

/** Maus drücken, in Schritten à 16 ms nach `to` ziehen – ohne loszulassen. */
async function mouseHoldDrag(page: Page, from: Point, to: Point, steps = 20): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
}

const WEEK = ['Di 6', 'Mi 7', 'Do 8', 'Mo 5', 'Sa 10', 'So 11', 'Fr 9, heute'];

/**
 * Element per Zug anlegen (KAL-06) und benennen: `hour` + `minutes` in der ersten Tagesspalte, die dort und `room` px darunter frei
 * ist (Platz für das Kantenziehen). Liefert den Block (aria-label „Titel, 13:00–14:00, …“).
 */
async function createBlock(page: Page, title: string, hour: string, minutes: number, room = 60): Promise<Locator> {
  const ppm = await pxPerMin(page);
  const line = await hourY(page, hour);
  const y0 = line + 6;
  const y1 = line + minutes * ppm;
  const x = await freeColumn(page, WEEK, y0 - 4, y1 + room);
  await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
  await page.mouse.up();
  await expect(inlineInput(page)).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  const block = page.locator(CUR).locator(`[aria-label^="${title}, Termin, ${hour}–${plus(hour, minutes)}"]`);
  await expect(block).toBeVisible();
  await expect(inlineInput(page)).toHaveCount(0);
  return block;
}

/** Breiten der Tagesspalten der sichtbaren Seite (Datumsleiste). */
async function dayWidths(page: Page): Promise<number[]> {
  return page
    .locator(CUR)
    .first()
    .evaluate((el) => Array.from(el.children).map((c) => c.getBoundingClientRect().width));
}

/** Maus an eine Stelle ohne Block und ohne Kalender-Fläche (Kalenderkopf, KW-Titel). */
async function mouseAway(page: Page): Promise<void> {
  const kw = await boxOf(page.getByText('KW 41', { exact: true }).first());
  await page.mouse.move(kw.x + kw.width / 2, kw.y + kw.height / 2, { steps: 4 });
}

// ---------------------------------------------------------------------------------------------------------------------------
// KAL-06: Dauer per Ziehen auf freier Fläche
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('KAL-06: Anlegen per Zug (Maus)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Zug 09:00 → 10:30 zeigt die Vorschau und legt „09:00–10:30“ an, Titel sofort bearbeitbar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const ppm = await pxPerMin(page);
    const y0 = (await hourY(page, '09:00')) + 6;
    const y1 = (await hourY(page, '10:00')) + 30 * ppm;
    const x = await freeColumn(page, WEEK, y0, y1 + 8);
    const before = await fresh(page).count();
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
    await expect(preview(page)).toHaveCount(1);
    await expect(preview(page)).toContainText('09:00–10:30');
    // die Vorschau deckt 09:00–10:30 ab
    const pv = await boxOf(preview(page));
    expect(Math.abs(pv.y - (await hourY(page, '09:00')))).toBeLessThan(4);
    expect(Math.abs(pv.y + pv.height - y1)).toBeLessThan(4);
    await page.mouse.up();
    await expect(inlineInput(page)).toBeFocused();
    await expect(preview(page)).toHaveCount(0);
    await page.keyboard.type('Gezogen');
    await page.keyboard.press('Enter');
    await expect(page.locator(CUR).locator('[aria-label^="Gezogen, Termin, 09:00–10:30"]')).toBeVisible();
    expect(await fresh(page).count(), 'kein zweites Element über den Klick nach dem Zug').toBe(before);
  });

  test('nach oben gezogen kehrt sich die Spanne um (der gedrückte Rasterschritt gehört dazu)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const ppm = await pxPerMin(page);
    const y0 = (await hourY(page, '12:00')) + 6; // 12:05 → Zelle 12:00–12:15
    const y1 = (await hourY(page, '11:00')) - 15 * ppm; // 10:45
    const x = await freeColumn(page, WEEK, y1 - 8, y0 + 4);
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
    await expect(preview(page)).toContainText('10:45–12:15');
    await page.mouse.up();
    await expect(inlineInput(page)).toBeFocused();
    // benennen, damit das Element eindeutig zu finden ist (seit r12s/p10 bliebe auch ein unverändertes „Neuer Termin“ stehen)
    await page.keyboard.type('Umgekehrt');
    await page.keyboard.press('Enter');
    await expect(page.locator(CUR).locator('[aria-label^="Umgekehrt, Termin, 10:45–12:15"]')).toBeVisible();
  });

  test('5-px-Zug bleibt ein Klick: Standarddauer ab dem Rasterschritt, genau ein Element', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const y0 = (await hourY(page, '14:00')) + 6;
    const x = await freeColumn(page, WEEK, y0 - 4, (await hourY(page, '15:00')) + 4);
    const before = await fresh(page).count();
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y0 + 5 }, 2);
    await expect(preview(page)).toHaveCount(0);
    await page.mouse.up();
    // r14-al2 (E51; L-78 with N283): a click chooses the place – nothing yet; „Termin“ creates the one item
    await expect(geist(page)).toHaveCount(1);
    expect(await fresh(page).count(), 'der Klick allein legt nichts an').toBe(before);
    await legeAn(page);
    await expect(inlineInput(page)).toBeFocused();
    await expect(page.locator(CUR).locator('[aria-label^="Neuer Termin, Termin, 14:00–15:00"]')).toHaveCount(1);
    await page.waitForTimeout(400);
    expect(await fresh(page).count()).toBe(before + 1);
  });

  test('Esc während des Zugs bricht ab: nichts angelegt, kein Toast', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const ppm = await pxPerMin(page);
    const y0 = (await hourY(page, '11:00')) + 6;
    const y1 = (await hourY(page, '12:00')) + 30 * ppm;
    const x = await freeColumn(page, WEEK, y0, y1 + 8);
    const before = await fresh(page).count();
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
    await expect(preview(page)).toContainText('11:00–12:30');
    await page.keyboard.press('Escape');
    await expect(preview(page)).toHaveCount(0);
    // weiterziehen nach Esc zeigt nichts mehr
    await page.mouse.move(x, y1 + 40);
    await page.waitForTimeout(100);
    await expect(preview(page)).toHaveCount(0);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await fresh(page).count()).toBe(before);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('Zeitbereich-Modus: Zug im Band legt eine Uhrzeit-Spanne innerhalb des Bands an (Raster, Vorschau = Ergebnis)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // Band „Vormittag“ 08:00–12:00: das Achsenfeld deckt das Band genau ab (gleiche Lage wie die Abschnitte der Tagesspalten)
    const band = await boxOf(page.locator('[aria-label="Vormittag, 08:00–12:00 – bearbeiten"]'));
    const y0 = band.y + band.height * 0.5;
    const y1 = band.y + band.height * 0.94;
    const x = await freeColumn(page, WEEK, y0 - 2, y1 + 2);
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
    await expect(preview(page)).toHaveCount(1);
    const text = (await preview(page).innerText()).split('\n').pop()!.trim();
    const m = /^(\d\d):(\d\d)–(\d\d):(\d\d)$/.exec(text);
    expect(m, `Vorschau „${text}“`).not.toBeNull();
    const start = Number(m![1]) * 60 + Number(m![2]);
    const end = Number(m![3]) * 60 + Number(m![4]);
    // Druck bei ≈ 10:00, Zug bis ≈ 11:45: Beginn auf dem Raster unter dem Druck, Ende am Raster, innerhalb des Bands
    expect(start % 15).toBe(0);
    expect(end % 15).toBe(0);
    expect(start).toBeGreaterThanOrEqual(9 * 60 + 45);
    expect(start).toBeLessThanOrEqual(10 * 60 + 15);
    expect(end).toBeGreaterThanOrEqual(11 * 60 + 30);
    expect(end).toBeLessThanOrEqual(12 * 60);
    await page.mouse.up();
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Im Band');
    await page.keyboard.press('Enter');
    await expect(page.locator(CUR).locator(`[aria-label^="Im Band, Termin, ${text}"]`)).toBeVisible();
  });
});

/** Alle neuen Elemente der sichtbaren Seite (Stunden- wie Band-Modus, mit und ohne Uhrzeit; r13-kd4: „Neuer Termin“ bzw. „Neue Aufgabe“). */
const anyFresh = (page: Page) => page.locator(CUR).locator('[aria-label^="Neuer Termin"], [aria-label^="Neue Aufgabe"]');

test.describe('KAL-06: Freie Fläche – Ruhezustand, Tastatur, Zug ohne Anlegen, Rand, Abbau (Maus)', { tag: ['@desktop', '@kalender'] }, () => {
  // r13-kd4: the drawn span's preview reads „Neuer Termin“ (a clock time makes an appointment; before „Neues Element“)
  test('Ruhezustand: kein „Neuer Termin“ für Bedienhilfen, keine Vorschau-Texte, die Fläche ist kein Tab-Halt', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    expect(await page.locator('body').ariaSnapshot()).not.toContain('Neuer Termin');
    const previews = page.locator(CUR).locator('[data-calcreate]');
    await expect(previews).toHaveCount(7);
    expect((await previews.evaluateAll((els) => els.map((e) => e.textContent ?? '').join(''))).trim()).toBe('');
    expect(await previews.evaluateAll((els) => els.every((e) => e.getAttribute('aria-hidden') === 'true'))).toBe(true);
    // die Anlege-Flächen (Körper und Ganztägig) tragen tabindex −1: Tab springt über sie hinweg
    expect(await page.locator(CUR).locator('[tabindex="0"]:not([data-itemid]):not([role="button"])').count()).toBe(0);
    // während des Zugs trägt nur die Vorschau der Spalte Text
    const ppm = await pxPerMin(page);
    const y0 = (await hourY(page, '13:00')) + 6;
    const y1 = (await hourY(page, '14:00')) + 30 * ppm;
    const x = await freeColumn(page, WEEK, y0, y1 + 8);
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y1 });
    await expect(preview(page)).toContainText('Neuer Termin');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(previews.filter({ hasText: 'Neuer Termin' })).toHaveCount(0);
  });

  test('Enter und Leertaste auf der fokussierten Fläche: kein Fehler, nichts angelegt', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const y = (await hourY(page, '15:00')) + 10;
    const x = await freeColumn(page, WEEK, y - 4, y + 4);
    const before = await fresh(page).count();
    // wie nach einem Klick (tabindex −1 nimmt den Fokus per Zeiger): RN-Web ruft onPress mit dem rohen KeyboardEvent
    expect(await page.evaluate(({ px, py }) => { const el = document.elementFromPoint(px, py) as HTMLElement; el.focus(); return document.activeElement === el; }, { px: x, py: y })).toBe(true);
    await page.keyboard.press('Enter');
    await page.keyboard.press(' ');
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await fresh(page).count()).toBe(before);
  });

  test('ein Zug, der kein Anlegen wird, legt nichts an: waagrecht in der Spalte und über Spaltengrenzen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const before = await anyFresh(page).count();
    // waagrecht 70 px in einer Spalte (scheitert nach 12 px)
    let y = (await hourY(page, '16:00')) + 6;
    const x = await freeColumn(page, WEEK, y - 4, y + 10);
    await mouseHoldDrag(page, { x: x - 30, y }, { x: x + 40, y: y + 2 }, 10);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    // von Di 09:05 bis So, 60 px tiefer
    y = (await hourY(page, '09:00')) + 5;
    await mouseHoldDrag(page, { x: await dayCenterX(page, 'Di 6'), y }, { x: await dayCenterX(page, 'So 11'), y: y + 60 }, 20);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await anyFresh(page).count()).toBe(before);
  });

  test('Zeitbereich-Modus: Zug aus der Lücke zwischen zwei Bändern legt nichts an (wie der Klick dort)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const am = await boxOf(page.locator('[aria-label="Vormittag, 08:00–12:00 – bearbeiten"]'));
    const pm = await boxOf(page.locator('[aria-label^="Nachmittagsschicht, "][aria-label$=" – bearbeiten"]'));
    const gapY = (am.y + am.height + pm.y) / 2;
    expect(pm.y - (am.y + am.height), 'Lücke zwischen den Bändern').toBeGreaterThan(8);
    const before = await anyFresh(page).count();
    const x = await freeColumn(page, WEEK, gapY - 2, gapY + 70);
    await mouseHoldDrag(page, { x, y: gapY }, { x, y: gapY + 60 }, 12);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await page.mouse.click(x, gapY);
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await anyFresh(page).count()).toBe(before);
  });

  test('Rand-Verweilen: am unteren Rand scrollt der Tageskörper und die Vorschau wächst mit (wie beim Block-Drag)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const scroll = await bodyScrollTop(page);
    const y0 = (await hourY(page, '10:00')) + 5;
    const vh = page.viewportSize()!.height;
    const x = await freeColumn(page, WEEK, y0 - 4, vh - 30);
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: vh - 5 }, 25);
    const first = (await preview(page).innerText()).split('\n').pop()!.trim();
    await page.waitForTimeout(1500);
    expect(await bodyScrollTop(page), 'der Tageskörper scrollt am Rand').toBeGreaterThan(scroll + 150);
    const later = (await preview(page).innerText()).split('\n').pop()!.trim();
    expect(later.slice(0, 5)).toBe('10:00');
    expect(later > first, `${first} → ${later}`).toBe(true);
    // zurück in die Mitte: kein weiteres Scrollen, die Spanne folgt dem Zeiger
    await page.mouse.move(x, vh / 2, { steps: 5 });
    const settled = await bodyScrollTop(page);
    await page.waitForTimeout(400);
    expect(Math.abs((await bodyScrollTop(page)) - settled)).toBeLessThan(2);
    await page.mouse.up();
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Lang');
    await page.keyboard.press('Enter');
    await expect(page.locator(CUR).locator('[aria-label^="Lang, Termin, 10:00–"]')).toBeVisible();
  });

  test('Abbau mitten im Zug (Seitenwechsel): nichts angelegt, Esc und Anlegen danach frei', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const ppm = await pxPerMin(page);
    const y0 = (await hourY(page, '13:00')) + 6;
    const x = await freeColumn(page, WEEK, y0 - 4, y0 + 60 * ppm + 8);
    const before = await anyFresh(page).count();
    await mouseHoldDrag(page, { x, y: y0 }, { x, y: y0 + 60 * ppm });
    await expect(preview(page)).toContainText('13:00–14:00');
    // die Spalte wird Nachbarseite, ihr Detektor wird abgebaut (RNGH Web: kein onFinalize)
    await page.evaluate(() => (document.querySelector('[aria-label="Woche vor"]') as HTMLElement).click());
    await expect(page.getByText('KW 42', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-calcreate="shown"]')).toHaveCount(0);
    await page.mouse.move(x, y0 + 90 * ppm, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    // zurück in KW 41: nichts entstanden; Esc gehört wieder der Auswahl (keine hängende Gesten-Ebene)
    await page.evaluate(() => (document.querySelector('[aria-label="Zur aktuellen KW"]') as HTMLElement).click());
    await expect(page.getByText('KW 41', { exact: true }).first()).toBeVisible();
    expect(await anyFresh(page).count()).toBe(before);
    // r13-u2 (U-E7): the click opens the block's detail card, Esc closes it; r13-kd3 (V429): the click opened the title in the block
    // too – the first Esc ends it, the second closes the card
    await (await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 260, bottom: 60 } })).click();
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    await expect(page.getByRole('button', { name: 'Detailkarte schließen', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Detailkarte schließen', exact: true })).toHaveCount(0);
  });
});

test.describe('KAL-06: Anlegen per Zug (Touch)', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  const HOURS = ['13:00', '14:00', '15:00', '16:00', '11:00', '17:00', '10:00', '09:00', '08:00'];

  // r13-kd4 (KV-19): on the phone creating opens the details page with the title marked, as on the board (before: in the block);
  // back on the calendar the span stands with the typed title
  test('300 ms halten, dann 90 min ziehen: legt die Spanne an; die Fläche scrollt dabei nicht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const w = await freeWindow(page, 'Fr 9, heute', HOURS, 90);
    const scroll = await bodyScrollTop(page);
    const before = await fresh(page).count();
    await touchGesture(page, { x: w.x, y: w.y0 }, { x: w.x, y: w.y1 }, { holdMs: 300 });
    const title = page.getByRole('textbox', { name: 'Titel', exact: true });
    await expect(title).toBeFocused();
    await page.keyboard.type('Gehalten');
    await page.goBack();
    expect(Math.abs((await bodyScrollTop(page)) - scroll), 'gehoben scrollt der Browser nicht mit').toBeLessThan(2);
    await expect(page.locator(CUR).locator(`[aria-label^="Gehalten, Termin, ${w.hour}–${plus(w.hour, 90)}"]`)).toBeVisible();
    expect(await fresh(page).count()).toBe(before);
  });

  test('ohne Halten scrollt der Finger die Fläche und legt nichts an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const w = await freeWindow(page, 'Fr 9, heute', ['15:00', '16:00', '17:00', '14:00', '13:00', '11:00'], 0);
    const scroll = await bodyScrollTop(page);
    const before = await fresh(page).count();
    await touchGesture(page, { x: w.x, y: w.y0 }, { x: w.x, y: w.y0 - 200 }, { steps: 12 });
    await page.waitForTimeout(600);
    expect(await bodyScrollTop(page), 'der Tageskörper ist gescrollt').toBeGreaterThan(scroll + 60);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await fresh(page).count()).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// KAL-12: Esc beim Kantenziehen
// ---------------------------------------------------------------------------------------------------------------------------

/** Untere Griffzone (8 px im Block, Plan §6.4) drücken und `minutes` Minuten nach unten ziehen – ohne loszulassen. */
/**
 * r13-u2 (U-E7, Robin N069): in the calendar a click opens the block's detail card, the panel opens on the key I (or „Details“ in
 * the card). These cases follow the panel – the way to it changed, what they check did not.
 */
async function openPanel(page: Page, block: Locator): Promise<void> {
  await block.click();
  await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(1);
  // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
}

async function pullEndEdge(page: Page, block: Locator, minutes: number): Promise<Point> {
  const ppm = await pxPerMin(page);
  const b = await boxOf(block);
  const grip = { x: b.x + b.width / 2, y: b.y + b.height - 3 };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(grip.x, grip.y + (minutes * ppm * i) / 12);
    await page.waitForTimeout(16);
  }
  return grip;
}

test.describe('KAL-12: Esc beim Kantenziehen', { tag: ['@desktop', '@kalender'] }, () => {
  test('Kante ziehen, Esc, loslassen: Dauer unverändert, nichts gespeichert, Auswahl bleibt; ohne Esc speichert derselbe Zug', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const ppm = await pxPerMin(page);
    const block = await createBlock(page, 'Kante', '13:00', 60);
    // ausgewählt, Details offen: Esc beim Kantenziehen darf nicht an „Auswahl aufheben“ durchfallen (r13-u2: the panel opens on I –
    // with only the card open the drag would close the card, U-E7)
    await openPanel(page, block);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await expect(block).toHaveAttribute('data-selected', 'true');
    await page.waitForTimeout(600);
    const grip = await pullEndEdge(page, block, 30);
    // live: der Block zeigt die gezogene Dauer
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:30"]')).toBeVisible();
    await page.keyboard.press('Escape');
    // sofort zurück auf die alte Dauer, auch wenn die Maus weiter zieht
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:00"]')).toBeVisible();
    await page.mouse.move(grip.x, grip.y + 50 * ppm, { steps: 5 });
    await page.waitForTimeout(100);
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:00"]')).toBeVisible();
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:00"]')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Dauer geändert' })).toHaveCount(0);
    // Esc hat nur das Kantenziehen beendet: Auswahl und Details bleiben
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:00"]')).toHaveAttribute('data-selected', 'true');

    // Gegenprobe ohne Esc: derselbe Zug speichert (Toast „Dauer geändert“)
    await pullEndEdge(page, block, 30);
    await page.mouse.up();
    await expect(page.getByRole('alert')).toContainText('Dauer geändert');
    await expect(page.locator(CUR).locator('[aria-label^="Kante, Termin, 13:00–14:30"]')).toBeVisible();
  });
});

test.describe('Griff am iPad quer 1180 (Touch) bei offenem Details-Overlay', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('Zug am Ende-Griff schließt die Detailkarte UND ändert die Dauer – ohne Seitenfehler (setPointerCapture)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const ppm = await pxPerMin(page);
    const hour = '09:00';
    const line = await hourY(page, hour);
    const y0 = line + 6;
    const y1 = line + 60 * ppm;
    // r12s/p08: the overlay keeps its side and no longer moves away from the selection – the block must stand beside its 320 px.
    // r13-g6 (G6-E1, Robin N083/V408; before on the left after N037): the overlay stands on the right, so Fr, Sa and So (right
    // edge > 860 at 1180 px) are out – the mirror of „Mo and Di“ before
    const x = await freeColumn(page, WEEK.filter((l) => !/^(Fr|Sa|So) /.test(l)), y0 - 4, y1 + 80);
    expect(x, 'Block links des Overlays').toBeLessThan(1180 - 340);
    await touchGesture(page, { x, y: y0 }, { x, y: y1 }, { holdMs: 320, steps: 12 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Griff');
    await page.keyboard.press('Enter');
    const block = page.locator(CUR).locator(`[aria-label^="Griff, Termin, ${hour}–10:00"]`);
    await expect(block).toBeVisible();
    await expect(inlineInput(page)).toHaveCount(0);
    // r13-u2 (U-E7): the tap opens the block's detail card and shows the grips at once (before: the first tap only the grips, the
    // second the overlay)
    await touchPress(page, await centerOfBox(block));
    await expect(page.locator(CUR).locator('[aria-label="Ende ändern"]')).toHaveCount(1);
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(1);
    await page.waitForTimeout(400);
    // Zug am Griff: der Zug schließt die Karte (U-E7) und wirkt am Ziel
    const grip = await centerOfBox(page.locator(CUR).locator('[aria-label="Ende ändern"]'));
    await touchGesture(page, grip, { x: grip.x, y: grip.y + 30 * ppm }, { steps: 12 });
    await expect(page.locator(CUR).locator(`[aria-label^="Griff, Termin, ${hour}–10:30"]`)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Dauer geändert');
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(0);
    // ohne Auswahl verschwinden die Griffe nach dem Zug
    await expect(page.locator(CUR).locator('[aria-label="Ende ändern"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// KAL-16: Hover-Zustände (nur Web mit Maus)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('KAL-16: Hover an Blöcken und Ablage-Chips (Maus)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Block: Hover zeigt den kräftigeren Rahmen und die Griff-Balken, auch über der Kante; Maus weg → zurück', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const block = await createBlock(page, 'Schwebe', '14:00', 60);
    // r13-kd4 (KD-E6 A): a new block is selected with its card (the state after a click) and shows its grips – Esc closes the card,
    // the block rests (before: a new block was never selected)
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(0);
    await mouseAway(page);
    const handles = page.locator(CUR).locator('[data-calhandle="shown"]');
    await expect(block).toHaveAttribute('data-calhover', 'false');
    await expect(handles).toHaveCount(0);
    const rest = await block.evaluate((el) => getComputedStyle(el).borderTopColor);
    const b = await boxOf(block);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
    await expect(block).toHaveAttribute('data-calhover', 'true');
    expect(await block.evaluate((el) => getComputedStyle(el).borderTopColor), 'Rahmen eine Stufe kräftiger').not.toBe(rest);
    // Griff-Balken an beiden Kanten des Blocks
    await expect(handles).toHaveCount(2);
    // über die Kante in die Griffzone: der Hover bleibt (die Zone meldet ihn wie der Block)
    await page.mouse.move(b.x + b.width / 2, b.y + b.height - 3, { steps: 3 });
    await expect(block).toHaveAttribute('data-calhover', 'true');
    await expect(handles).toHaveCount(2);
    await mouseAway(page);
    await expect(block).toHaveAttribute('data-calhover', 'false');
    await expect(handles).toHaveCount(0);
    expect(await block.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(rest);
  });

  test('während eines Block-Drags kein Hover-Rest; nach Esc und Loslassen bleibt nichts hängen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const block = await createBlock(page, 'Gezogen', '15:00', 60);
    const b = await boxOf(block);
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await page.mouse.move(from.x, from.y, { steps: 3 });
    await expect(block).toHaveAttribute('data-calhover', 'true');
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(from.x, from.y + 4 * i);
      await page.waitForTimeout(16);
    }
    await expect(page.locator('[data-calhover="true"]')).toHaveCount(0);
    await expect(page.locator(CUR).locator('[data-calhandle="shown"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(600);
    await mouseAway(page);
    await expect(page.locator('[data-calhover="true"]')).toHaveCount(0);
  });

  test('Ablage-Chip: Hover an, Maus weg aus', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chip = await onScreen(page.locator('[aria-label$=", Ablage"]'));
    await expect(chip).toHaveAttribute('data-calhover', 'false');
    const rest = await chip.evaluate((el) => getComputedStyle(el).borderTopColor);
    await chip.hover();
    await expect(chip).toHaveAttribute('data-calhover', 'true');
    expect(await chip.evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(rest);
    await mouseAway(page);
    await expect(chip).toHaveAttribute('data-calhover', 'false');
  });
});

test.describe('KAL-16: Touch bleibt ohne Hover', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  test('Tipp auf einen Block löst keinen Hover-Zustand aus', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 120, bottom: 80 } });
    await touchPress(page, await centerOfBox(block));
    await page.waitForTimeout(300);
    await expect(page.locator('[data-calhover="true"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// K06: Seitenleiste nur bei genug Platz
// ---------------------------------------------------------------------------------------------------------------------------

/** Ein Block der sichtbaren Seite im Tageskörper (Zeitbereich-Modus), mit Abstand zu Kopf und Rand. */
async function someBlock(page: Page, top: number): Promise<Locator> {
  return onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top, bottom: 40 } });
}

// r14-ka2 (E15 with the strip of E12, L-78): at 1440 the week keeps 115 px a day beside bar and details – the bar stays; the cases
// of a bar crowded out run at 1366 × 900 (details 328 px: 107.6 px a day). The button opens the DRAWER over the grid (überholt:
// „opens the row at the top“).
test.describe('K06: Seitenleiste 1366 × 900', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  // r12s/p08 requirement 8 (Nachbesserung P08-B9): the tray is open or none – no rail. Beside open in-flow details the open bar
  // leaves too little room (K06): the bar glides shut and the details stay open (before: a forced 52-px rail whose button closed
  // the details). P08-B15 (follow-up review): the tray then stands in the calendar's head – the tray button with its count –
  // instead of a collapsed row that came and went with the details and made the grid jump 45 px; the button opens the drawer
  test('open without details; in-flow details close the bar (the tray in the calendar head), every day column ≥ 110 px; „Ablage ausklappen“ opens the drawer, the details stay', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    const widths = await dayWidths(page);
    expect(widths).toHaveLength(7);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(110);

    // Details in-flow (Zeitbereich-Modus, Streifen 36 px): neben der offenen Leiste blieben 107,6 px je Tag → Schublade
    await openPanel(page, await someBlock(page, 200));
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    await page.waitForTimeout(600);
    expect(Math.min(...(await dayWidths(page))), 'jede Tagesspalte ≥ 110 px neben den Details').toBeGreaterThanOrEqual(110);

    // the tray button in the calendar head opens the drawer over the grid; the details stay open
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).click();
    await expect(page.locator('[data-caldrawer="open"]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(1);
    await page.waitForTimeout(600);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
  });

  test('Details schließen: die Leiste geht von selbst wieder auf (die Wahl „offen“ blieb gespeichert)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await openPanel(page, await someBlock(page, 200));
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray]')).toHaveCount(0);
  });

  // r14-ka2 (E15, L-78): closed by choice, then the details: the drawer opened by the button goes when the details close (the
  // details had lent the place) – the stored choice „closed“ stays, the button then opens the bar. Überholt (P08-B15): „a row the
  // user opened stays when the details close“
  test('closed by choice, details open: „Ablage ausklappen“ opens the drawer; the details close, the choice „zu“ stays, the button then opens the bar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Ablage einklappen' }).click();
    // closed by choice: the bar glides shut, the tray stands in the calendar's head – no rail, no row
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    await openPanel(page, await someBlock(page, 260));
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).click();
    // beside the details the bar still does not fit: the drawer opens over the grid, the details stay
    await expect(page.locator('[data-caldrawer="open"]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(1);
    await page.waitForTimeout(600);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
    await page.getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).click();
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
  });

  for (const twin of TIMING_TWINS) test(twin.title('Leiste offen ↔ zu: in jedem Frame nur die eigene Woche im Raster, keine Lücke rechts, nichts ragt hinaus'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    const WEEK_LABELS = 'Mo 5 Di 6 Mi 7 Do 8 Fr 9 Sa 10 So 11';
    const check = (name: string, frames: SideFrame[]) => {
      expect(frames.length, `${name}: Frames`).toBeGreaterThan(timingBound(20, 2));
      const foreign = frames.filter((f) => f.labels !== WEEK_LABELS);
      expect(foreign.slice(0, 3), `${name}: fremde Tage in der Datumsleiste`).toEqual([]);
      // rechts bleibt genau die 1-px-Achsenkante frei (wie im Ruhezustand)
      const off = frames.filter((f) => f.gap < 0 || f.gap > 2);
      expect(off.slice(0, 3), `${name}: Lücke bzw. Überstand rechts`).toEqual([]);
    };
    // in-flow details: open → closed (the tray in the calendar head, P08-B15), and back
    const block = await someBlock(page, 260);
    check('Details öffnen', await recordSideFrames(page, () => openPanel(page, block)));
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    check('Details schließen', await recordSideFrames(page, () => page.keyboard.press('Escape')));
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    // von Hand schließen und öffnen
    check('Ablage einklappen', await recordSideFrames(page, () => page.getByRole('button', { name: 'Ablage einklappen' }).click()));
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    check('Ablage ausklappen', await recordSideFrames(page, () => page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).click()));
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
  });
});

interface SideFrame {
  labels: string;
  /** Spur rechts minus rechte Kante der letzten Tagesspalte (px). */
  gap: number;
}

/**
 * Je Frame (rAF, im Browser) während `action` und `ms` danach: die Tage unter sieben gleich verteilten Punkten der Datumsleiste
 * (elementFromPoint – was wirklich zu sehen ist) und der Abstand der letzten Tagesspalte zum rechten Rand der Spur.
 */
async function recordSideFrames(page: Page, action: () => Promise<void>, ms = 1100): Promise<SideFrame[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __sideFrames: { labels: string; gap: number }[]; __sideOn: boolean };
    w.__sideFrames = [];
    w.__sideOn = true;
    const tick = () => {
      if (!w.__sideOn) return;
      const cur = document.querySelector('[data-calpage="current"]');
      const clipEl = cur?.parentElement?.parentElement;
      if (cur && clipEl && cur.children.length > 0) {
        const clip = clipEl.getBoundingClientRect();
        const cols = Array.from(cur.children).map((c) => c.getBoundingClientRect());
        const y = cols[0].top + cols[0].height / 2;
        const labels: string[] = [];
        for (let i = 0; i < cols.length; i++) {
          // Sammelrunde Los 1.0.2-D (R14-KR2-L1; red in 8 of 24 runs): a panel's edge (r14-sz) mounts at its end place, so for a frame
          // its zone lies over a day that is still gliding there. The zone is transparent – what is to be seen there is the day below.
          // Only while its line is not drawn: a visible edge over a day stays a foreign one
          const unseen = (e: Element) => {
            const line = e.closest('[data-paneledge]')?.querySelector('[data-paneledgeline]');
            return !!line && getComputedStyle(line).opacity === '0';
          };
          const el = document.elementsFromPoint(clip.left + (clip.width * (i + 0.5)) / cols.length, y).find((e) => !unseen(e));
          // r14-kr3 (E59, Robin N310; L-78): the day's press layer lies in its cell and has a name of its own – the cell says the day
          const cellOf = el?.closest('[data-dayopen]')?.parentElement ?? el;
          labels.push((cellOf?.closest('[aria-label]')?.getAttribute('aria-label') ?? '?').split(',')[0]);
        }
        w.__sideFrames.push({ labels: labels.join(' '), gap: Math.round(clip.right - cols[cols.length - 1].right) });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __sideFrames: { labels: string; gap: number }[]; __sideOn: boolean };
    w.__sideOn = false;
    return w.__sideFrames;
  });
}

// r14-ka2 (E15, L-78): the tray decides with the shown view's axis (the strip 36, the hours 56) – at 1440 both keep the bar beside
// the details (115 and 112.7 px a day); at 1366 × 900 the hour grid gives it up: (1366 − 328 − 248 − 56 − 1) / 7 = 104,7 px < 110.
// Überholt: „eine Achse für beide Ansichten (trayDecisionAxis), 1440“
test.describe('K06: Stundenraster 1366 × 900 mit Details', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  // r13-gk5 (Robin N195 „macht das auf jeden Fall einheitlich“, K3): beside the details the hour grid gives up the bar like
  // Zeitbereiche (the tray in the head)
  test('neben den Details steht die Ablage auch im Stundenraster im Kopf, jede Tagesspalte ≥ 110 px', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    await openPanel(page, await someBlock(page, 260));
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(0);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
  });
});

test.describe('K06: 1366 × 768 (Querformat 1,78 : 1) mit Details', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('Woche: die Spaltenbreite entscheidet – keine Leiste (Zeile oben); 3 Tage: Leiste offen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // ohne Details offen (Seitenverhältnis und Breite reichen)
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await openPanel(page, await someBlock(page, 220));
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    // r14-ka2 (E15): (1366 − 328 − 248 − 36 − 1) / 7 = 107,6 px < 110 → keine Leiste, die Ablage ist die Schublade (r12s/p08:
    // kein Schienen-Zustand mehr); the tray's handle stands in the calendar head (P08-B15)
    await expect(page.locator('[data-calside="closed"]')).toHaveCount(1);
    await expect(page.locator('[data-caltray="head"]')).toHaveCount(1);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
    // dieselbe Breite, drei Tage: die offene Leiste passt
    await page.getByRole('button', { name: '3 Tage', exact: true }).click();
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
  });
});

test.describe('K06: iPad Pro quer 1366 × 1024', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1366, height: 1024 } });

  // r14-ka2 (E15, L-78): the aspect ratio does not decide any more – without details the bar (154 px a day), with the in-flow
  // details the drawer (107,6 px beside a bar), its handle in the head. Überholt: „1,33 : 1 liegt unter 1,45 : 1 … Ablage oben“
  test('mit offenen Details in-flow: keine offene Seitenleiste (die Schublade mit ihrem Knopf im Kopf), jede Tagesspalte ≥ 110 px', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await openPanel(page, await someBlock(page, 260));
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(0);
    expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
    await expect(page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Titelbearbeitung bei montierten Reitern (Runde 11 D2): ein Feld je Bearbeitung, nur im sichtbaren Reiter
// ---------------------------------------------------------------------------------------------------------------------------

const SCENE = '[data-tabscene="active"]';
// r13-gk3 (SPEZ N187 §2.7): a view is a tab of the bar
const tabButton = (page: Page, name: 'Wochenboard' | 'Kalender') => page.locator(SCENE).getByRole('tab', { name, exact: true }).first();

test.describe('Titel bei montierten Reitern', { tag: ['@desktop', '@kalender'] }, () => {
  test('Kalender besucht, dann am Board umbenannt: der verborgene Kalender schreibt den alten Titel nicht zurück', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    await expect(page.locator(`${SCENE} ${CUR}`).first()).toBeVisible();
    await page.waitForTimeout(800);
    await tabButton(page, 'Wochenboard').click();
    // „Konzert“ (Seed, KW 41): im Board sichtbar und im verborgenen Kalender montiert
    const card = page.locator(`${SCENE} [data-itemid="it-4-col-4-3"]`);
    await expect(card).toHaveAttribute('aria-label', /^Konzert, /);
    await card.dblclick();
    await expect(inlineInput(page)).toBeFocused();
    // nur ein Titelfeld im ganzen Dokument (der verborgene Kalender montiert keines)
    expect(await page.locator('textarea[aria-label="Titel bearbeiten"]').count()).toBe(1);
    await page.keyboard.press('End');
    await page.keyboard.type('2');
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('aria-label', /^Konzert2, /);
    await page.waitForTimeout(800);
    await expect(card).toHaveAttribute('aria-label', /^Konzert2, /);
    await expect(page.getByRole('alert').filter({ hasText: 'Titel geändert' })).toHaveCount(1);
    await tabButton(page, 'Kalender').click();
    await expect(page.locator(`${SCENE} [data-itemid="it-4-col-4-3"]`).first()).toHaveAttribute('aria-label', /^Konzert2, /);
  });

  // Vorher (Blocker Datenverlust): das verborgene Wochenboard montierte für dasselbe Element ein zweites Titelfeld (Card.tsx sah
  // nur useTitleEdit.editingId) und schrieb beim Abbau seinen Stand „Neues Element“ über den im Kalender getippten Titel (seit
  // r13-kd4 „Neuer Termin“).
  // Jetzt: Titelfeld im Kasterl nur in der Szene, die die Bearbeitung festhält (useTitleEdit.scene, vom ersten Feld gesetzt);
  // der Abbau speichert nur eigene Eingaben. Den Wechsel ohne Blur und den ersten Besuch prüft round11-titel-reiter.spec.ts.
  test('Board besucht, dann im Kalender angelegt und benannt: der getippte Titel bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    await expect(page.locator(`${SCENE} ${CUR}`).first()).toBeVisible();
    await showHours(page);
    const y = (await hourY(page, '11:00')) + 6;
    const x = await freeColumn(page, WEEK, y - 4, y + 100);
    // r14-al2 (E51; L-78 with N283): the click chooses the place, „Termin“ creates
    await anlegenAmOrt(page, { x, y });
    await expect(inlineInput(page)).toBeFocused();
    // nur ein Titelfeld im ganzen Dokument (das verborgene Board montiert keines)
    expect(await page.locator('textarea[aria-label="Titel bearbeiten"]').count()).toBe(1);
    await page.keyboard.type('T1');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    const block = page.locator(`${SCENE} ${CUR}`).locator('[aria-label^="T1, Termin, 11:00–12:00"]');
    await expect(block).toBeVisible();
    expect(await page.locator(`${SCENE} ${CUR}`).locator('[aria-label^="Neuer Termin"]').count()).toBe(0);
    await expect(inlineInput(page)).toHaveCount(0);
    // auch das (verborgene) Board kennt den neuen Titel – und behält ihn nach dem Wechsel dorthin
    const id = await block.getAttribute('data-itemid');
    expect(id).toBeTruthy();
    await tabButton(page, 'Wochenboard').click();
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`)).toHaveAttribute('aria-label', /^T1, /);
    await page.waitForTimeout(500);
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`)).toHaveAttribute('aria-label', /^T1, /);
  });
});
