// Paket r13-u2 – Kalender: Blöcke wie Google und Detailkarte (Auftrag runde13-oberflaeche, Paket U2; U-E6, U-E7; Robin N069
// Frage 1). Geprüft im Browser, Maus 1440 × 900, Stunden-Raster (64 px je Stunde), dazu iPad hoch (Touch) und Handy:
// - Blöcke (U-E6): ein 30-Minuten-Termin mit 120 Zeichen ist so hoch wie seine Dauer (± 1 px), eine Zeile in der kleineren
//   Schrift (12 px), ohne Uhrzeit, der Titel am Rand abgeschnitten; ein 1-Stunden-Termin zeigt Titel und Uhrzeit untereinander.
// - Detailkarte (U-E7): ein Klick öffnet die Karte unter dem Termin (Oberkante ≥ Unterkante des Termins, links bündig) mit dem
//   ganzen Titel (Text gleich dem Titel, nichts abgeschnitten), Tag und Zeit und der Kurznotiz; die Leiste bleibt zu, die Adresse
//   ohne ?item=; ein Termin am unteren Rand öffnet sie daneben, ganz im Bild.
// - Auswahl ohne Leiste: „Details“ in der Karte und Taste I öffnen die Leiste (Adresse mit ?item=), bei offener Leiste wechselt
//   ein Klick nur die Leiste, ohne Karte; D wirkt auf den Termin der Karte.
// - Schließen und Vorrang: Esc schließt und gibt den Fokus an den Termin zurück; ein Klick ins Leere schließt nur (kein neues
//   Element); Scrollen schließt; ein Zug am Block schließt die Karte und verschiebt ihn.
// - Kein Render der Tagesspalten beim Öffnen und Wechseln der Karte (Gegenfall: ein neuer Termin rendert seine Spalte).
// - Schreiben in der Karte (Anf. 6): Doppelklick schreibt den Titel (Cursor am Ende), Enter speichert; Enter auf einem
//   fokussierten Termin öffnet die Karte; ein Klick in die Notiz schreibt dort, ein Zug über den Text markiert nur.
// - Höhe nach Titel (Anf. 2): ein 120-Zeichen-Titel steht in Ganztägig, Abschnitt und Ablage (Seitenleiste) vollständig, der
//   Block so hoch wie seine Zeilen (eine Höhenquelle).
// - R13-U2-B1: das Mausrad über der Löschen-Rückfrage schließt weder Karte noch Rückfrage.
// - Nachbesserung: R13-U2-B3 Karte und Leiste (Taste I) lassen den Tageskörper im Stundenraster stehen, auch mit langen
//   Ganztägig-Titeln und Spalten unter 120 px neben der Leiste; R13-U2-B4 schmale Blöcke brechen nur zwischen Wörtern.

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, holdPointOf, holdUntilLifted, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test } from './fixtures';
import { anlegenAmOrt } from './kalenderFlaeche';
import { byShownText, readLineBreaks } from './trennText';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
const hull = (page: Page) => page.locator(`${SCENE} [data-side="details"]`);
const block = (page: Page, id: string) => page.locator(`${CUR} [data-itemid="${id}"]`);

/** Wednesday of KW 41 (the fixed clock stands on Friday, 9 October 2026). */
const WED = '2026-10-07';
const THU = '2026-10-08';
const LONG_TITLE = 'Anrufen bei der Hausverwaltung wegen der Heizung im Stiegenhaus. Danach gleich den Termin beim Zahnarzt auf Montag legen';
const NOTE = 'Unterlagen mitnehmen: Mietvertrag, die letzte Abrechnung und die Fotos vom Zähler. Danach kurz bei Anna melden.';

interface Seeded {
  short: string;
  hour: string;
  low: string;
  other: string;
}

/** Puts records into a store of the database (the app reads them on its next start). */
async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

/**
 * R13-KF2-B5: the seed's items of a time range without a clock time on `date` leave it (in the hour view they stand in the all-day
 * row since r13-kf2 and would share a long title's cell).
 */
async function dropRangeItemsOf(page: Page, date: string): Promise<void> {
  await page.evaluate(
    (day) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          const all = tx.objectStore('items').getAll();
          all.onsuccess = () => {
            for (const r of all.result as { id: string; date?: string; timeRangeId?: string; start?: string }[]) if (r.date === day && r.timeRangeId && !r.start) tx.objectStore('items').delete(r.id);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    date,
  );
}

/** Id of the seed's first column (shown in the calendar). */
async function firstColumnId(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('columns', 'readonly').objectStore('columns').getAll();
          all.onsuccess = () => {
            const cols = (all.result as { id: string; order: number }[]).sort((a, b) => a.order - b.order);
            db.close();
            resolve(cols[0].id);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

/**
 * Four events of their own in KW 41 (Wednesday, Thursday): 30 minutes with a 120-character title, one hour with a note, one in the
 * evening (moved to the lower edge in the test) and a second one-hour event for switching; `extra` adds records of a test's own.
 * Then the hour grid.
 */
async function openWithEvents(page: Page, extra: (base: object) => object[] = () => [], alone?: string): Promise<Seeded> {
  await gotoReady(page, '/calendar');
  const columnId = await firstColumnId(page);
  const at = Date.now();
  const base = { columnId, week: '2026-W41', createdAt: at, updatedAt: at };
  const ids: Seeded = {
    short: 'u2-short',
    hour: 'u2-hour',
    low: 'u2-low',
    other: 'u2-other',
  };
  expect(LONG_TITLE.length).toBe(120);
  await putRecords(page, 'items', [
    {
      ...base,
      id: ids.short,
      title: LONG_TITLE,
      date: WED,
      start: '09:00',
      end: '09:30',
      sortKey: 'a0',
    },
    {
      ...base,
      id: ids.hour,
      title: 'Datenanalyse',
      note: NOTE,
      date: WED,
      start: '10:30',
      end: '11:30',
      sortKey: 'a1',
    },
    {
      ...base,
      id: ids.low,
      title: 'Abendlauf',
      date: THU,
      start: '19:00',
      end: '20:00',
      sortKey: 'a2',
    },
    {
      ...base,
      id: ids.other,
      title: 'Lesekreis',
      date: THU,
      start: '09:00',
      end: '10:00',
      sortKey: 'a3',
    },
    ...extra(base),
  ]);
  if (alone) await dropRangeItemsOf(page, alone);
  await page.reload();
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden', { timeout: 60_000 });
  await expect(block(page, ids.hour)).toBeVisible();
  await page.waitForTimeout(400);
  return ids;
}

/** The day body's scroll element (overflow auto) around the visible page. */
async function scrollBodyTo(page: Page, top: number): Promise<void> {
  await page.evaluate(
    ({ cur, y }) => {
      const pages = document.querySelectorAll(cur);
      let n = pages[pages.length - 1] as HTMLElement | null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      if (n) n.scrollTop = y;
    },
    { cur: CUR, y: top },
  );
  await page.waitForTimeout(200);
}

/** A point of the day body's free area (its click creates), clear of every event, grip and of the card. */
async function freeGridPoint(page: Page): Promise<Point> {
  const p = await page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let n = pages[pages.length - 1] as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const r = n!.getBoundingClientRect();
    const cardEl = document.querySelector('[data-detailcard]');
    const c = cardEl?.getBoundingClientRect();
    for (let y = r.top + 40; y < r.bottom - 40; y += 24) {
      for (let x = r.left + 80; x < r.right - 40; x += 30) {
        if (c && x > c.left - 40 && x < c.right + 40 && y > c.top - 40 && y < c.bottom + 40) continue;
        const ok = [-12, 0, 12].every((dy) => [-12, 0, 12].every((dx) => !!document.elementFromPoint(x + dx, y + dy)?.closest('[data-calfree]')));
        if (ok) return { x, y };
      }
    }
    return null;
  }, CUR);
  expect(p, 'eine freie Stelle im Raster').not.toBeNull();
  return p!;
}

async function centre(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Clicks an event a little below its top (on the title, clear of the checkbox at the right). */
async function clickEvent(page: Page, loc: Locator): Promise<void> {
  const b = await boxOf(loc);
  await page.mouse.click(b.x + Math.min(30, b.width / 3), b.y + Math.min(10, b.height / 2));
}

/** The details hull has stopped gliding, and the event (whose column glides along with it) stands still over three frames. */
async function standing(page: Page, loc: Locator): Promise<void> {
  await expect.poll(() => hull(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  await expect
    .poll(() =>
      loc.evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            const a = el.getBoundingClientRect();
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  const b = el.getBoundingClientRect();
                  resolve(Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5);
                }),
              ),
            );
          }),
      ),
    )
    .toBe(true);
}

/** Top of the day body (the scroll element around the visible page). */
async function bodyTop(page: Page): Promise<number> {
  return page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let n = pages[pages.length - 1] as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return n!.getBoundingClientRect().top;
  }, CUR);
}

/** The card's rectangle once its unfolding has ended (opacity 1, no transform). */
async function settledCard(page: Page): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
  side: string;
}> {
  await expect(card(page)).toBeVisible();
  await expect.poll(() => card(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const b = await boxOf(card(page));
  return { ...b, side: (await card(page).getAttribute('data-side')) ?? '' };
}

test.describe('r13-u2 Maus: Blöcke wie Google, Klick öffnet die Detailkarte', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Blöcke: Höhe = Dauer; 30 Minuten eine kleine Zeile ohne Uhrzeit, abgeschnitten; 1 Stunde Titel und Uhrzeit untereinander', async ({ page }) => {
    const ids = await openWithEvents(page);
    const short = block(page, ids.short);
    const hour = block(page, ids.hour);
    const s = await boxOf(short);
    const h = await boxOf(hour);
    // 64 px per hour (the default zoom): 30 minutes = 32 px, one hour = 64 px
    expect(Math.abs(s.height - 32), `30 min: ${s.height}px`).toBeLessThanOrEqual(1);
    expect(Math.abs(h.height - 64), `1 h: ${h.height}px`).toBeLessThanOrEqual(1);
    const shortText = await short.evaluate((el) => {
      const title = [...el.querySelectorAll('div, span')].find((n) => n.childElementCount === 0 && (n.textContent ?? '').startsWith('Anrufen')) as HTMLElement;
      const cs = getComputedStyle(title);
      return {
        text: el.textContent ?? '',
        size: cs.fontSize,
        cut: title.scrollWidth > title.clientWidth + 1,
        lines: Math.round(title.getBoundingClientRect().height / parseFloat(cs.lineHeight)),
      };
    });
    expect(shortText.size, 'eine Schriftstufe kleiner (12 px statt 13 px)').toBe('12px');
    expect(shortText.lines, 'eine Zeile').toBe(1);
    expect(shortText.cut, 'am Rand abgeschnitten').toBe(true);
    expect(shortText.text, 'keine Uhrzeit').not.toContain('09:00');
    const hourText = await hour.evaluate((el) => {
      const leaves = [...el.querySelectorAll('div, span')].filter((n) => n.childElementCount === 0 && (n.textContent ?? '').trim());
      const title = leaves.find((n) => n.textContent === 'Datenanalyse') as HTMLElement;
      const time = leaves.find((n) => n.textContent === '10:30–11:30') as HTMLElement | undefined;
      return {
        titleSize: getComputedStyle(title).fontSize,
        titleBottom: title.getBoundingClientRect().bottom,
        timeTop: time?.getBoundingClientRect().top ?? -1,
      };
    });
    expect(hourText.titleSize).toBe('13px');
    expect(hourText.timeTop, 'Uhrzeit unter dem Titel').toBeGreaterThanOrEqual(hourText.titleBottom - 0.5);
  });

  test('Klick öffnet die Karte unter dem Termin mit dem ganzen Titel, Zeit und Notiz; die Leiste bleibt zu', async ({ page }) => {
    // Nacharbeit Los 1.0.2-A (L-78, after r14-kl R14-KL-G1): the whole card – its sections „Wiederholen“ and „Aktionen“ and the title
    // it gets back – chooses its place; at 900 px it is 483 px high and no longer fits below the 10:30 event (bottom at 518 px) and
    // stands beside it, as N069 wants („wenn unmöglich dann einfach wie google“). A taller window keeps this case „below“
    await page.setViewportSize({ width: 1440, height: 1400 });
    const ids = await openWithEvents(page);
    const hour = block(page, ids.hour);
    await clickEvent(page, hour);
    const c = await settledCard(page);
    const b = await boxOf(hour);
    expect(c.side).toBe('below');
    expect(c.y, 'Oberkante der Karte unter der Unterkante des Termins').toBeGreaterThanOrEqual(b.y + b.height - 0.5);
    expect(Math.abs(c.x - b.x), 'links bündig').toBeLessThanOrEqual(1);
    // r13-kd3 (requirement 8, KV-04): day and time as chips that change them (before one line „Mittwoch, 7. Oktober · 10:30–11:30“)
    await expect(card(page).getByRole('button', { name: 'Tag oder Woche: Mittwoch, 7. Oktober' })).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Zeit: 10:30–11:30' })).toBeVisible();
    await expect(card(page).locator('[data-cardnote]')).toHaveText(NOTE);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(page.url()).not.toContain('item=');
    // r13-kd3 (V429): the click opens the title in the block as on the board – the focus is there (before: in the card)
    await expect(page.locator(`${CUR} [data-itemid="${ids.hour}"] textarea`)).toBeFocused();

    // the 120-character title: whole in the card once the block's title is closed (Esc; while it is open the sheet shows it),
    // nothing cut
    await clickEvent(page, block(page, ids.short));
    await settledCard(page);
    await page.keyboard.press('Escape');
    const title = card(page).locator('[data-cardtitle]');
    await expect(title).toHaveText(LONG_TITLE);
    const cut = await title.evaluate((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 || getComputedStyle(el).webkitLineClamp !== 'none');
    expect(cut, 'Titel nicht abgeschnitten').toBe(false);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
  });

  test('Termin am unteren Rand: die Karte steht daneben, ganz im Bild', async ({ page }) => {
    const ids = await openWithEvents(page);
    const low = block(page, ids.low);
    // the evening event just above the body's lower edge
    const grid = await page.evaluate((cur) => {
      const pages = document.querySelectorAll(cur);
      let n = pages[pages.length - 1] as HTMLElement | null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const r = n!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, scroll: n!.scrollTop };
    }, CUR);
    const before = await boxOf(low);
    await scrollBodyTo(page, grid.scroll + (before.y + before.height) - (grid.bottom - 30));
    const b = await boxOf(low);
    expect(grid.bottom - (b.y + b.height)).toBeLessThan(80);
    await clickEvent(page, low);
    const c = await settledCard(page);
    expect(['right', 'left']).toContain(c.side);
    const vp = page.viewportSize()!;
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.x + c.width).toBeLessThanOrEqual(vp.width);
    expect(c.y + c.height).toBeLessThanOrEqual(vp.height);
    // beside, not over the event
    expect(c.x >= b.x + b.width || c.x + c.width <= b.x, 'die Karte verdeckt den Termin nicht').toBe(true);
  });

  // r13-kd3 (V429): the first Esc ends the title the click opened in the block (the card stays), the second closes the card
  test('Esc: erst endet der Titel im Block, dann schließt die Karte und gibt den Fokus an den Termin; Klick ins Leere schließt nur; Scrollen schließt', async ({ page }) => {
    const ids = await openWithEvents(page);
    const hour = block(page, ids.hour);
    await clickEvent(page, hour);
    await settledCard(page);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await expect(hour).toBeFocused();

    // a click into the empty grid closes only – no new item
    const count = () => page.locator(`${CUR} [data-itemid]`).count();
    await clickEvent(page, hour);
    await settledCard(page);
    const n = await count();
    const free = await freeGridPoint(page);
    await page.mouse.click(free.x, free.y);
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await count(), 'kein neues Element').toBe(n);
    await expect(page.locator(`${CUR} [data-itemid] textarea, ${CUR} [data-itemid] input`)).toHaveCount(0);

    // the wheel over the grid closes it
    await clickEvent(page, hour);
    await settledCard(page);
    // over the grid beside the card
    const off = await freeGridPoint(page);
    await page.mouse.move(off.x, off.y);
    await page.mouse.wheel(0, 120);
    await expect(card(page)).toHaveCount(0);
  });

  test('Ziehen bei offener Karte schließt sie und verschiebt den Termin', async ({ page }) => {
    const ids = await openWithEvents(page);
    const hour = block(page, ids.hour);
    await clickEvent(page, hour);
    await settledCard(page);
    const from = await centre(hour);
    // one hour later (64 px)
    await mouseDrag(page, from, { x: from.x, y: from.y + 64 }, { during: async () => expect(card(page)).toHaveCount(0) });
    await expect(card(page)).toHaveCount(0);
    await expect(hour).toHaveAttribute('aria-label', /11:30–12:30/);
  });

  test('Leiste nur über „Details“ und Taste I; bei offener Leiste wechselt der Klick nur die Leiste', async ({ page }) => {
    const ids = await openWithEvents(page);
    await clickEvent(page, block(page, ids.hour));
    await settledCard(page);
    await card(page).getByRole('button', { name: 'Details', exact: true }).click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveAttribute('data-detailsitem', ids.hour);
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => page.url()).toContain(`item=${ids.hour}`);
    // with the panel open a click switches the panel, no card – once the hull stands (R13-U2-B5: a click while it glided hit the
    // event moving under the pointer)
    await standing(page, block(page, ids.other));
    await clickEvent(page, block(page, ids.other));
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveAttribute('data-detailsitem', ids.other);
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => page.url()).toContain(`item=${ids.other}`);
    // Esc clears the selection and closes the panel; the next click shows the card again. r13-kd3 (V429): the click opened the
    // title in the block as on the board – the first Esc ends it, the second closes (BM-02)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    // the hull glides shut (260 ms) and the grid widens under it: click once it stands
    await expect.poll(() => hull(page).evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(0);
    await page.waitForTimeout(100);
    await clickEvent(page, block(page, ids.hour));
    await settledCard(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    // the key I opens the panel for the card's event
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveAttribute('data-detailsitem', ids.hour);
    await expect(card(page)).toHaveCount(0);
    // the address with ?item= (a link, a reload) opens the panel with that event, no card
    await expect.poll(() => page.url()).toContain(`item=${ids.hour}`);
    await page.reload();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open', { timeout: 60_000 });
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveAttribute('data-detailsitem', ids.hour);
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => page.url()).toContain(`item=${ids.hour}`);
  });

  test('Tasten wirken auf den Termin der Karte: D schaltet Erledigt', async ({ page }) => {
    const ids = await openWithEvents(page);
    await clickEvent(page, block(page, ids.hour));
    await settledCard(page);
    const done = card(page).getByRole('checkbox', { name: 'Erledigt' });
    await expect(done).not.toBeChecked();
    // r13-kd3 (V429): the click opened the title in the block – Esc ends it, then D acts on the event
    await page.keyboard.press('Escape');
    await page.keyboard.press('d');
    await expect(done).toBeChecked();
    await expect(card(page)).toBeVisible();
  });

  test('R13-U2-B3: Karte und Leiste (Taste I) lassen den Tageskörper im Stundenraster stehen, auch mit langen Ganztägig-Titeln', async ({ page }) => {
    // a long all-day title alone on Thursday (full width: several lines) and two all-day items on Wednesday (the row reserves two);
    // R13-KF2-B5: the seed's range items of Thursday leave it – in the hour view they stand in the all-day row since r13-kf2 and the
    // long title would share its cell (half the width, one line with „…“)
    // r13-ab (L-78): since r13-gk5 the tray folds away beside the details, so at 1440 the columns stay 127 px wide; 1360 px (the
    // details still in the flow from 1328) gives the narrow columns this case is about again (about 116 px)
    await page.setViewportSize({ width: 1360, height: 900 });
    const ids = await openWithEvents(
      page,
      (base) => [
        { ...base, id: 'u2-allday-a', title: LONG_TITLE, date: THU, sortKey: 'a4' },
        { ...base, id: 'u2-allday-b', title: 'Feiertag', date: WED, sortKey: 'a5' },
        { ...base, id: 'u2-allday-c', title: 'Urlaub', date: WED, sortKey: 'a6' },
      ],
      THU,
    );
    // the case is real: the long title itself wraps over several lines, the row is taller than one line
    const long = page.locator(`${SCENE} [data-itemid="u2-allday-a"]`).filter({ visible: true }).first();
    await expect(long).toBeVisible();
    expect((await long.boundingBox())?.height ?? 0, 'der lange Ganztägig-Titel über mehrere Zeilen').toBeGreaterThan(26 + 15);
    const rest = await bodyTop(page);
    const hour = block(page, ids.hour);
    await clickEvent(page, hour);
    await settledCard(page);
    expect(Math.abs((await bodyTop(page)) - rest), 'Karte offen').toBeLessThanOrEqual(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await standing(page, hour);
    // beside the panel the columns are narrower – where the collapsed row used to stack its items. The blocks take their width
    // deferred (Calendar: useDeferredValue, then their own glide); under the load of a full suite that render can come after the
    // panel's glide and a still moment, so wait for it rather than read once. r14-ka1 (E12; L-78): the hours' axis is 56 px (before
    // at least 96), so at 1360 the columns beside the panel keep about 134 px instead of 116 – narrower than at rest is the case
    await expect.poll(async () => (await boxOf(hour)).width, { message: 'Spalte neben der Leiste schmaler als in Ruhe' }).toBeLessThan(140);
    await standing(page, hour);
    expect(Math.abs((await bodyTop(page)) - rest), 'Leiste offen (Taste I)').toBeLessThanOrEqual(1);
    // r13-si1 (L-78): in the narrow column the long all-day title breaks a word too wide for its line at its syllables, never
    // between two letters without a hyphen (before: „Hausverw|altung“) – R13-SI1-B2: also where it is cut with „…“, in the lines
    // it shows (the block hyphenates wherever that shows no fewer characters, SI-E2; here „Hausver‐|waltung“ shows as many)
    const longText = byShownText(long, LONG_TITLE);
    const fitsLines = await longText.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
    const breaks = await longText.evaluate(readLineBreaks, true);
    test.info().annotations.push({ type: 'Ganztägig-Titel neben der Leiste', description: `${fitsLines ? 'ganz' : 'mit „…“'}: ${breaks.lines.join(' / ')}` });
    // R13-SI1-B7: the counter-check – the lines were read at all (an empty read would pass the check below without checking anything)
    expect(breaks.lines.length, 'langer Ganztägig-Titel: mehrere sichtbare Zeilen gelesen').toBeGreaterThanOrEqual(3);
    expect(breaks.hardBreaks, 'langer Ganztägig-Titel: kein Bruch zwischen Buchstaben in den sichtbaren Zeilen').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await standing(page, hour);
    expect(Math.abs((await bodyTop(page)) - rest), 'Leiste zu (Esc)').toBeLessThanOrEqual(1);
  });

  test('R13-U2-B4: schmale Blöcke nebeneinander brechen nur zwischen Wörtern, jede Zeile bleibt eine Zeile', async ({ page }) => {
    const titles: Record<string, string> = {
      'u2-n1': 'Parallel eins Hausverwaltung',
      'u2-n2': 'Parallel zwei',
      'u2-n3': 'Parallel drei',
      'u2-k1': 'Kochen mit Anna',
      'u2-k2': 'Zwei Stunden Workshop mit einem langen Titel',
    };
    // three side by side on Wednesday (37 px each), two on Thursday (77 px), two hours each (128 px)
    await openWithEvents(page, (base) =>
      Object.entries(titles).map(([id, title], i) => ({ ...base, id, title, date: id.startsWith('u2-n') ? WED : THU, start: '13:00', end: '15:00', sortKey: `b${i}` })),
    );
    for (const [id, title] of Object.entries(titles)) {
      const r = await block(page, id).evaluate((el) => {
        const leaves = [...el.querySelectorAll('div, span')].filter((n) => n.childElementCount === 0 && (n.textContent ?? '').trim()) as HTMLElement[];
        return {
          width: el.getBoundingClientRect().width,
          rows: leaves.map((n) => ({ text: n.textContent ?? '', lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)) })),
        };
      });
      const trace = r.rows.map((x) => x.text).join('|');
      expect(r.width, `${id}: schmal (${r.width} px)`).toBeLessThan(84);
      expect(r.rows.length, `${id}: mehrere Zeilen (${trace})`).toBeGreaterThan(1);
      // every row holds whole words of the title in their order (a word too wide for the row is cut there with „…“)
      const shown = r.rows.map((x) => x.text.trim().replace(/…$/, '')).join(' ').split(' ');
      expect(shown, `${id}: ganze Wörter (${trace})`).toEqual(title.split(' ').slice(0, shown.length));
      for (const row of r.rows) expect(row.lines, `${id}: „${row.text}“ eine Zeile`).toBe(1);
    }
  });
});

test.describe('r13-u2 Maus: Öffnen und Wechseln der Karte rendert keine Tagesspalte', { tag: ['@desktop', '@kalender'] }, () => {
  test('Karte auf, wechseln, zu: 0 Renders der Tagesspalten (Body, AllDay) und des Kalenders (Gegenfall: neuer Termin)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // the day column's parts as the counter knows them (function names, as in r12-fs-kalender)
    await installRenderCounter(page, ['Body', 'AllDay', 'Calendar', 'DetailCardLayer']);
    const ids = await openWithEvents(page);
    await startRenderCount(page);
    // Nacharbeit Los 1.0.2-A (L-78, after r14-kl R14-KL-G1): the card with its sections stands beside Wednesday 10:30 at 900 px and
    // covers Thursday 09:00 – Thursday first (its card stands right of Thursday, clear of Wednesday), then Wednesday
    await clickEvent(page, block(page, ids.other));
    await settledCard(page);
    await clickEvent(page, block(page, ids.hour));
    await expect(card(page)).toHaveAttribute('data-detailcard', ids.hour);
    // r13-kd3 (KD-E3 A): the click opened the title in the block – the first Esc ends it, the second closes the card
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    const open = await readRenderCount(page);
    expect(open.DetailCardLayer, 'die Ebene der Karte rendert (Gegenfall im selben Fenster)').toBeGreaterThan(0);
    expect(open.Body, 'kein Tageskörper beim Öffnen, Wechseln und Schließen').toBe(0);
    expect(open.AllDay, 'keine Ganztägig-Zelle').toBe(0);
    expect(open.Calendar, 'der Kalender rendert nicht').toBe(0);
    // counter case: a new event renders its day column (r14-al2, E51; L-78 with N283: the click chooses, „Termin“ creates)
    await startRenderCount(page);
    const free = await freeGridPoint(page);
    await anlegenAmOrt(page, free);
    await expect(page.locator(`${CUR} [data-itemid] textarea, ${CUR} [data-itemid] input`).first()).toBeVisible();
    expect((await readRenderCount(page)).Body, 'ein neuer Termin rendert seinen Tageskörper').toBeGreaterThan(0);
  });
});

test.describe('r13-u2 Maus: Schreiben in der Karte, Enter, Rückfrage', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // r13-kd3 (V429, KD3-E3, requirement 5): the title writes in the block – one click opens it there, the card has no title field
  // (before: a double click wrote it in the card); the card's note writes in the card as before (U-E1)
  test('Klick öffnet den Titel im Block (Cursor am Ende), Enter speichert; Klick in die Notiz schreibt in der Karte; ein Zug über den Lesetitel markiert nur', async ({ page }) => {
    const ids = await openWithEvents(page);
    const hour = block(page, ids.hour);
    const b = await boxOf(hour);
    await page.mouse.click(b.x + 20, b.y + 8);
    await settledCard(page);
    const title = page.locator(`${CUR} [data-itemid="${ids.hour}"] textarea`);
    await expect(title).toBeFocused();
    expect(await title.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).value.length])).toEqual([12, 12]);
    await expect(card(page).locator('textarea, input'), 'kein Titelfeld in der Karte').toHaveCount(0);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await page.keyboard.type(' neu');
    await page.keyboard.press('Enter');
    await expect(title).toHaveCount(0);
    await expect(hour).toHaveAttribute('aria-label', /^Datenanalyse neu, 10:30–11:30/);
    await expect(card(page)).toBeVisible();
    // a click into the note's text writes there (the caret at the clicked character, not at the end)
    const note = card(page).locator('[data-cardnote]');
    const nb = await boxOf(note);
    await page.mouse.click(nb.x + 40, nb.y + 10);
    const field = card(page).getByRole('textbox', { name: 'Kurznotiz' });
    await expect(field).toBeFocused();
    const caret = await field.evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
    expect(caret, 'Cursor an der Klickstelle').toBeGreaterThan(0);
    expect(caret).toBeLessThan(NOTE.length);
    // Esc saves and reads (U-E1), the card stays; the next Esc closes it
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    // a drag over the title marks text and writes nothing
    const t = await boxOf(card(page).locator('[data-cardtitle]'));
    await mouseDrag(page, { x: t.x + 2, y: t.y + t.height / 2 }, { x: t.x + 80, y: t.y + t.height / 2 }, { steps: 8 });
    await expect(card(page).locator('textarea')).toHaveCount(0);
    expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
  });

  test('Enter auf einem fokussierten Termin öffnet die Karte (nicht die Leiste)', async ({ page }) => {
    const ids = await openWithEvents(page);
    await block(page, ids.hour).focus();
    await page.keyboard.press('Enter');
    await expect(card(page)).toHaveAttribute('data-detailcard', ids.hour);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(page.url()).not.toContain('item=');
  });

  // r14-ru (E30; Robin N237, L-78): the card's bin no longer asks for a single element – the question over the open card is Entf's
  // now (U-E9, V331, the card focused as in r13-u4); the regression stays the same: the question is not tied to the card
  test('R13-U2-B1: das Mausrad über der Löschen-Rückfrage schließt weder Karte noch Rückfrage; Esc schließt nur die Rückfrage', async ({ page }) => {
    const ids = await openWithEvents(page);
    await clickEvent(page, block(page, ids.hour));
    await settledCard(page);
    // r13-kd3 (V429): the click opened the title in the block – Esc ends it, the focused card then takes the keys (as r13-u4)
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeVisible();
    await card(page).focus();
    await expect(card(page)).toBeFocused();
    await page.keyboard.press('Delete');
    const ask = page.getByRole('alertdialog');
    await expect(ask).toBeVisible();
    const a = await boxOf(ask);
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(200);
    await expect(ask).toBeVisible();
    await expect(card(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    await expect(card(page)).toBeVisible();
  });
});

/** A whole title in a compact block: its text node shows every line (no clamp cut), the block as tall as those lines. */
async function wholeTitle(loc: Locator): Promise<{ text: string; cut: boolean; lines: number; height: number; time: boolean }> {
  return loc.evaluate((el) => {
    const leaves = [...el.querySelectorAll('div, span')].filter((n) => n.childElementCount === 0 && (n.textContent ?? '').length > 40) as HTMLElement[];
    const t = leaves[0];
    const lh = parseFloat(getComputedStyle(t).lineHeight);
    const time = [...el.querySelectorAll('div, span')].some((n) => n.childElementCount === 0 && /^\d\d:\d\d/.test(n.textContent ?? ''));
    return { text: t.textContent ?? '', cut: t.scrollHeight > t.clientHeight + 1, lines: Math.round(t.getBoundingClientRect().height / lh), height: el.getBoundingClientRect().height, time };
  });
}

test.describe('r13-u2 Maus: lange Titel in Ganztägig, Abschnitt und Ablage (Höhe nach Titel)', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein 120-Zeichen-Titel steht ganz da (3 Tage, Zeitbereiche), der Block so hoch wie seine Zeilen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page, '/calendar');
    const columnId = await firstColumnId(page);
    const at = Date.now();
    const base = { columnId, week: '2026-W41', createdAt: at, updatedAt: at };
    await putRecords(page, 'items', [
      { ...base, id: 'u2-allday', title: LONG_TITLE, date: '2026-10-09', sortKey: 'a0' },
      { ...base, id: 'u2-range', title: LONG_TITLE, date: '2026-10-09', start: '08:00', end: '08:15', sortKey: 'a1' },
      { ...base, id: 'u2-tray', title: LONG_TITLE, sortKey: 'a2' },
    ]);
    await page.reload();
    await expect(page.getByRole('button', { name: '3 Tage', exact: true }).first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: '3 Tage', exact: true }).first().click();
    await page.waitForTimeout(500);
    for (const id of ['u2-allday', 'u2-range', 'u2-tray']) {
      const loc = page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
      await expect(loc, id).toBeVisible();
      const w = await wholeTitle(loc);
      expect(w.text, `${id}: der ganze Titel`).toBe(LONG_TITLE);
      expect(w.cut, `${id}: nichts abgeschnitten`).toBe(false);
      expect(w.lines, `${id}: mehrere Zeilen, höchstens sechs`).toBeGreaterThan(1);
      expect(w.lines).toBeLessThanOrEqual(6);
      // the one height source: frame 2 + padding 8 + 16 per line (+ the time line 16) – the tray chip has its own padding
      if (id !== 'u2-tray') expect(Math.abs(w.height - (10 + 16 * w.lines + (w.time ? 16 : 0))), `${id}: Höhe ${w.height} bei ${w.lines} Zeilen`).toBeLessThanOrEqual(1);
    }
  });
});

// In the iPad's browser the block lifts by the hold at its body as in the app (r14-ks, E22, ADR 0024, L-78: before at its grip,
// Plan §6.7 Nr. 2); the app's hold-to-lift is Handtest H-29.
test.describe('r13-u2 iPad hoch (Touch): Tipp öffnet die Karte, Halten hebt den Block', { tag: ['@ipad', '@kalender'] }, () => {
  test('Tipp öffnet die Karte am Termin; Halten am Block hebt ihn, schließt die Karte und verschiebt ihn', async ({ page }) => {
    const ids = await openWithEvents(page);
    const hour = block(page, ids.hour);
    const b = await boxOf(hour);
    await page.touchscreen.tap(b.x + Math.min(30, b.width / 3), b.y + 10);
    const c = await settledCard(page);
    await expect(card(page)).toHaveAttribute('data-detailcard', ids.hour);
    expect(['below', 'right', 'left']).toContain(c.side);
    // at 820 px the details are an overlay – it stays shut
    await expect(page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`)).toHaveCount(0);
    // held at a point of the block beside the card, it moves one hour down (64 px)
    await expect(hour.locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
    const from = await holdPointOf(hour);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    expect(await holdUntilLifted(page), 'the hold lifts the block').toBe(true);
    for (let i = 1; i <= 16; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + (64 * i) / 16, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    // in the browser at the touch the card (= the selection) closes when the drag ends (Calendar closeOnRelease)
    await expect(card(page)).toHaveCount(0);
    await expect(hour).toHaveAttribute('aria-label', /11:30–12:30/);
  });
});

test.describe('r13-u2 Handy: Tipp öffnet die Details-Seite, Blöcke nach den neuen Regeln', { tag: ['@mobile', '@kalender'] }, () => {
  test('30 Minuten halb so hoch wie eine Stunde, eine kleine Zeile; der Tipp zeigt die Griffe, der zweite öffnet die Details-Seite wie heute', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const columnId = await firstColumnId(page);
    const at = Date.now();
    const base = { columnId, week: '2026-W41', createdAt: at, updatedAt: at };
    await putRecords(page, 'items', [
      { ...base, id: 'u2-m-short', title: LONG_TITLE, date: '2026-10-09', start: '09:00', end: '09:30', sortKey: 'a0' },
      { ...base, id: 'u2-m-hour', title: 'Datenanalyse', date: '2026-10-09', start: '10:30', end: '11:30', sortKey: 'a1' },
    ]);
    await page.reload();
    // r14-ka1 (requirement 5; L-78): the phone's head has no room for the pair – the menu „Ansicht“
    await kalenderModus(page, 'Stunden', { timeout: 60_000 });
    const short = page.locator(`${CUR} [data-itemid="u2-m-short"]`);
    const hour = page.locator(`${CUR} [data-itemid="u2-m-hour"]`);
    // the grid switches in a deferred render (D15): until then both blocks still stand in their range section, and the switch
    // mounts them anew in the hour grid – wait for the hour axis (same commit as the grid's blocks) before measuring them
    await expect(page.locator(SCENE).getByText('10:00', { exact: true }).first()).toBeVisible();
    await expect(hour).toBeVisible();
    await expect(short).toBeVisible();
    const s = await boxOf(short);
    const h = await boxOf(hour);
    expect(Math.abs(s.height * 2 - h.height), `30 min ${s.height} px, 1 h ${h.height} px`).toBeLessThanOrEqual(2);
    const size = await short.evaluate((el) => {
      const t = [...el.querySelectorAll('div, span')].find((n) => n.childElementCount === 0 && (n.textContent ?? '').startsWith('Anrufen')) as HTMLElement;
      return { font: getComputedStyle(t).fontSize, lines: Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)) };
    });
    expect(size).toEqual({ font: '12px', lines: 1 });
    // as before (Plan §6.4): the first tap shows the grips, the second opens the details page
    await hour.tap();
    await expect(page.locator(`${CUR} [aria-label="Ende ändern"]`)).toHaveCount(1);
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(450);
    await hour.tap();
    await expectAddress(page, '/item/u2-m-hour');
    await expect(card(page)).toHaveCount(0);
  });
});
