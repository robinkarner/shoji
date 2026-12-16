// Anlegen ohne Verlust: Tippen am Ring, eine Meldung (Paket r14-gl9, Auftrag runde14-1.1-grundlagen GL9; Gebrauchsprobe vorher
// GPV2, GPV10; Gebrauch GP-08). Geprüft im Browser:
// - Tippen am Ring (Anf. 1): Klick oder Tipp auf eine freie Fläche, sofort „Zahnarzt“, Enter – ein Eintrag „Zahnarzt“ am Ort des
//   Rings (Kalender „Zeitbereiche“: Tag und Bereich, eine Aufgabe; „Stunden“: Tag und Uhrzeit, ein Termin) bzw. der gewählten Fläche
//   im Board (Woche und Spalte, eine Aufgabe), genau eine Meldung „… angelegt“, ein Strg+Z entfernt ihn ganz. Vorher stand „arzt“
//   ganztägig. Großbuchstaben, Ziffern und „T“ gehören dem Titel; Esc nimmt den Ring weg, die Leertaste tut nichts; ohne Ring wirken
//   „n“ und „h“ wie bisher. desktop und ipad (mit Tastatur).
// - Eine Meldung, ein Rückgängig (Anf. 2): mit Maus und Finger anlegen (der Knopf der Fläche bzw. des Rings), „Zahnarzt“, Enter –
//   genau eine Meldung „… angelegt“, kein „Titel geändert“, ein Eintrag im Rückgängig-Log, ein Strg+Z entfernt das Element ganz;
//   ebenso am Handy (die Details-Seite des Neuen). Tippen am Ring prüft das Handy nicht: ohne Hardware-Tastatur kommt dort keine
//   Taste an, solange kein Feld den Fokus hat (Nachweis r14-gl9).
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, type Point, test } from './fixtures';
import { anlegenAmOrt, geist, geistArt, geistRing } from './kalenderFlaeche';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

const touch = () => test.info().project.name !== 'desktop';
let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** A few items that keep Monday, Tuesday and Friday free: a block on Wednesday, one all-day on Thursday. */
const ITEMS = [
  item('at-block', 'col-1', 'Datenanalyse mit Anna', { date: '2026-10-07', start: '10:30', end: '11:30' }),
  item('at-ganz', 'col-2', 'Geburtstag Lea', { date: '2026-10-08' }),
  item('at-tray', 'col-3', 'Steuer machen'),
];
/** The free days (header label → date), the first one in view is taken. */
const FREE_DAYS: [string, string][] = [
  ['Di 6', '2026-10-06'],
  ['Fr 9', '2026-10-09'],
  ['Mo 5', '2026-10-05'],
];

/** The calendar with the seed's columns and ranges and these items only. */
async function calendar(page: Page): Promise<void> {
  await gotoReady(page, '/calendar?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    (items) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'undo_log'], 'readwrite');
          for (const name of ['items', 'recurrences', 'recurrence_days', 'undo_log']) tx.objectStore(name).clear();
          for (const r of items) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEMS,
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(CUR).first()).toBeVisible({ timeout: 60_000 });
}

type Stored = Record<string, unknown> & { id: string; title: string };

async function storedItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').getAll();
          g.onsuccess = () => {
            db.close();
            resolve(g.result as Stored[]);
          };
        };
      }),
  );
}

async function created(page: Page, before: readonly Stored[]): Promise<Stored[]> {
  const known = new Set(before.map((i) => i.id));
  return (await storedItems(page)).filter((i) => !known.has(i.id));
}

/** The labels of the undo log's entries that touch `id` (its rows keep the patches as JSON). */
async function undoEntriesOf(page: Page, id: string): Promise<string[]> {
  return page.evaluate(
    (itemId) =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('undo_log').objectStore('undo_log').getAll();
          g.onsuccess = () => {
            db.close();
            resolve((g.result as { label: string; patches: string }[]).filter((r) => r.patches.includes(itemId)).map((r) => r.label));
          };
        };
      }),
    id,
  );
}

/** Records every toast text shown from now on (its own words, without the button). */
async function watchToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __toasts: string[]; __toastWatch?: MutationObserver };
    w.__toasts = [];
    w.__toastWatch?.disconnect();
    const seen = () => {
      for (const el of document.querySelectorAll('[role="alert"]')) {
        const text = (el.textContent ?? '').replace(/(Rückgängig|Wiederholen)$/, '').trim();
        if (text && w.__toasts[w.__toasts.length - 1] !== text) w.__toasts.push(text);
      }
    };
    w.__toastWatch = new MutationObserver(seen);
    w.__toastWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
const toastsSeen = (page: Page) => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);

/**
 * GPV10: one new item `title` – exactly one toast „<kind> angelegt“, no „Titel geändert“, one undo entry; Strg+Z removes it
 * wholly (from the database, no item left with its fresh title).
 */
async function expectOneCreation(page: Page, before: readonly Stored[], title: string, kind: 'Aufgabe' | 'Termin', where: Record<string, unknown>): Promise<void> {
  await expect.poll(async () => (await created(page, before)).map((i) => i.title), { message: `ein Eintrag „${title}“` }).toEqual([title]);
  const [made] = await created(page, before);
  expect(made, 'am Ort').toMatchObject(where);
  await expect.poll(() => undoEntriesOf(page, made.id), { message: 'ein Rückgängig-Eintrag' }).toEqual([`${kind} angelegt`]);
  await page.waitForTimeout(400);
  expect(await toastsSeen(page), 'genau eine Meldung, kein „Titel geändert“').toEqual([`${kind} angelegt`]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await created(page, before)).length, { message: 'ein Strg+Z entfernt ihn ganz' }).toBe(0);
  expect(await undoEntriesOf(page, made.id)).toEqual([]);
}

/** A press as the project's pointer does it. */
async function press(page: Page, p: Point): Promise<void> {
  if (touch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/** Chooses an item by a press; a title the press opened ends with Esc (the focus goes back to the item, the choice stays). */
async function chooseItem(page: Page, loc: Locator): Promise<void> {
  if (touch()) await loc.tap();
  else await loc.click();
  await page.waitForTimeout(400);
  if (await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA')) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? ''), { message: 'the item has the focus' }).not.toBe('');
}

/** The first free day in view: its header's middle and its date. */
async function freeDay(page: Page): Promise<{ label: string; date: string; x: number }> {
  const width = page.viewportSize()!.width;
  for (const [label, date] of FREE_DAYS) {
    const head = page.locator(`${CUR} [aria-label^="${label}"]`).first();
    if ((await head.count()) === 0) continue;
    const b = await head.boundingBox();
    if (b && b.x >= 0 && b.x + b.width <= width) return { label, date, x: b.x + b.width / 2 };
  }
  throw new Error('kein freier Tag im Bild');
}

/** A free point in a section of a day (Zeitbereiche), from the section's middle outwards. */
async function sectionPoint(page: Page, x: number, section: string): Promise<Point> {
  const b = await boxOf(page.locator(`${CUR} [aria-label="${section}"]`).first());
  const mid = b.y + b.height / 2;
  for (let d = 0; d < b.height / 2 - 8; d += 6) {
    for (const y of [mid + d, mid - d]) {
      if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
    }
  }
  throw new Error(`keine freie Stelle in ${section}`);
}

/** The hour grid with 15:00 in the middle; the y of 15:00 a few px down. */
async function hoursAt15(page: Page): Promise<number> {
  await kalenderModus(page, 'Stunden');
  const label = page.locator(SCENE).getByText('15:00', { exact: true }).first();
  await expect(label).toBeAttached();
  await page.waitForTimeout(300);
  await label.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  const b = await boxOf(label);
  return b.y + b.height / 2 + 4;
}

/** The ring stands at a section of the free day (Zeitbereiche, the morning). */
async function ringInSection(page: Page): Promise<{ date: string }> {
  await kalenderModus(page, 'Zeitbereiche');
  await page.waitForTimeout(400);
  const day = await freeDay(page);
  await press(page, await sectionPoint(page, day.x, 'Vormittag'));
  await expect(geist(page)).toHaveCount(1);
  await expect(geistRing(page)).toHaveCount(1);
  await expect(geistArt(page), 'in a range „Aufgabe“ is preselected').toHaveAttribute('data-createkind', 'task');
  return { date: day.date };
}

test.describe('Tippen am Ring · Kalender (r14-gl9 Anf. 1, GPV2)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  test('„Zeitbereiche“: Klick auf freie Fläche, sofort „Zahnarzt“, Enter – eine Aufgabe „Zahnarzt“ an Tag und Bereich des Rings, eine Meldung, ein Strg+Z entfernt sie', async ({ page }) => {
    await calendar(page);
    const { date } = await ringInSection(page);
    const before = await storedItems(page);
    await watchToasts(page);
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', { date, timeRangeId: 'tr-vormittag' });
  });

  test('„Stunden“: Klick auf freie Fläche um 15 Uhr, sofort „Zahnarzt“, Enter – ein Termin „Zahnarzt“ am Tag zur Uhrzeit des Rings, eine Meldung, ein Strg+Z entfernt ihn', async ({ page }) => {
    await calendar(page);
    const y = await hoursAt15(page);
    const day = await freeDay(page);
    await press(page, { x: day.x, y });
    await expect(geist(page)).toHaveCount(1);
    await expect(geistArt(page), 'at a clock time „Termin“ is preselected').toHaveAttribute('data-createkind', 'event');
    const before = await storedItems(page);
    await watchToasts(page);
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Termin', { date: day.date, kind: 'event', start: expect.stringMatching(/^15:/) });
  });

  test('Großbuchstaben, Ziffern und „T“ gehören dem Titel (kein Heute, keine Ansicht); Leertaste am Ring tut nichts; Esc nimmt den Ring weg und legt nichts an', async ({ page }) => {
    await calendar(page);
    const { date } = await ringInSection(page);
    const before = await storedItems(page);
    // Space at the ring: nothing happens, the ring stays
    await page.keyboard.press(' ');
    await page.waitForTimeout(300);
    await expect(geist(page)).toHaveCount(1);
    expect(await created(page, before)).toHaveLength(0);
    // Esc: the ring goes, nothing is created
    await page.keyboard.press('Escape');
    await expect(geist(page)).toHaveCount(0);
    await expect(geistRing(page)).toHaveCount(0);
    expect(await created(page, before)).toHaveLength(0);
    // again: „T1 Zahnarzt 7“ – T (today), 1 (day view) and 7 (week view) stay in the title
    await ringInSection(page);
    await page.keyboard.type('T1 Zahnarzt 7');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await created(page, before)).map((i) => i.title)).toEqual(['T1 Zahnarzt 7']);
    expect((await created(page, before))[0]).toMatchObject({ date, timeRangeId: 'tr-vormittag' });
    await expect(page.locator(`${CUR} [aria-label^="Mo 5"], ${CUR} [aria-label^="Fr 9"]`).first(), 'the calendar shows its days as before (no day view)').toBeAttached();
  });

  test('ohne Ring wie bisher: „n“ legt ganztägig an (das Feld markiert), „h“ blendet die Spalte des gewählten Elements aus', async ({ page }) => {
    await calendar(page);
    await kalenderModus(page, 'Zeitbereiche');
    await expect(geist(page)).toHaveCount(0);
    const before = await storedItems(page);
    await page.keyboard.press('n');
    await expect.poll(async () => (await created(page, before)).length).toBe(1);
    const [made] = await created(page, before);
    expect(made).toMatchObject({ title: 'Neue Aufgabe' });
    expect(made.start ?? made.timeRangeId, 'all-day').toBeUndefined();
    await expect(page.locator('textarea[aria-label="Titel bearbeiten"]').filter({ visible: true }).first()).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    // „h“: the chosen block's column hides (the block goes from the view)
    await chooseItem(page, page.locator(`${CUR} [data-itemid="at-block"]`).first());
    await page.keyboard.press('h');
    await expect(page.locator(`${CUR} [data-itemid="at-block"]`)).toHaveCount(0);
  });
});

// ── Board ──

interface CellInView {
  key: string;
  week: string;
  x: number;
  y: number;
  w: number;
  lowest: number;
  field: { x: number; y: number; w: number; h: number };
}

/** The board's cells whose field is in view below the heads. */
async function cellsInView(page: Page): Promise<CellInView[]> {
  return page.evaluate((scene) => {
    const head = document.querySelector(`${scene} [data-colhead]`)?.getBoundingClientRect().bottom ?? 100;
    const out: CellInView[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>(`${scene} [data-boardcell][data-addcell]`)) {
      const r = cell.getBoundingClientRect();
      if (r.width < 40 || r.left < 0 || r.right > innerWidth) continue;
      if (r.bottom - 8 > innerHeight - 24 || r.bottom - 50 < head) continue;
      const key = cell.getAttribute('data-addcell') ?? '';
      let lowest = r.top;
      for (const c of cell.closest('[data-boardweek]')!.querySelectorAll<HTMLElement>('[data-itemid]')) {
        const b = c.getBoundingClientRect();
        if (b.width > 0 && b.left >= r.left - 1 && b.right <= r.right + 1) lowest = Math.max(lowest, b.bottom);
      }
      const f = document.querySelector(`${scene} [data-addcell="${key}"]:not([data-boardcell])`)!.getBoundingClientRect();
      out.push({ key, week: key.split('/')[0], x: r.left, y: r.top, w: r.width, lowest, field: { x: f.left, y: f.top, w: f.width, h: f.height } });
    }
    return out;
  }, SCENE);
}

/** Scrolls the board so that the row of `week` ends at three quarters of the window's height (its fields in view). */
async function rowFootTo(page: Page, week: string): Promise<void> {
  await page.evaluate(
    ({ scene, w }) => {
      const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${w}"]`)!;
      const nodes = [...document.querySelectorAll<HTMLElement>(`${scene} div`)].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      nodes[0].scrollTop += row.getBoundingClientRect().bottom - innerHeight * 0.75;
    },
    { scene: SCENE, w: week },
  );
  await page.waitForTimeout(600);
}

/** The key of the area whose ring shows ('' = none). */
const chosenKey = (page: Page) =>
  page.evaluate((scene) => [...document.querySelectorAll<HTMLElement>(`${scene} [data-arearing]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5)?.getAttribute('data-arearing') ?? '', SCENE);

/** Chooses a free area of a cell of the current week (mouse: the room under its cards; touch: its hidden field) – its key. */
async function chooseArea(page: Page): Promise<string> {
  await gotoReady(page, '/');
  await rowFootTo(page, W41);
  const head = await page.locator(`${SCENE} [data-colhead]`).first().boundingBox();
  const top = (head ? head.y + head.height : 100) + 4;
  const cells = (await cellsInView(page)).filter((c) => c.week === W41);
  const c = touch() ? cells[0] : cells.find((x) => x.field.y - x.lowest >= 14 && (x.lowest + x.field.y) / 2 >= top);
  expect(c, 'a cell of KW 41 with free room in view').toBeDefined();
  const p = touch() ? { x: c!.field.x + c!.field.w / 2, y: c!.field.y + c!.field.h / 2 } : { x: c!.x + c!.w / 2, y: Math.round((c!.lowest + c!.field.y) / 2) };
  await press(page, p);
  await expect.poll(() => chosenKey(page)).not.toBe('');
  const key = await chosenKey(page);
  expect(key === c!.key || key.startsWith(`${c!.key}/`), `the area of ${c!.key}`).toBe(true);
  return key;
}

const areaPlace = (key: string) => {
  const [week, columnId, slotId] = key.split('/');
  return { week, columnId, ...(slotId ? { slotId } : {}) };
};

test.describe('Tippen an der gewählten Fläche · Board (r14-gl9 Anf. 1, GPV2)', { tag: ['@desktop', '@ipad', '@board'] }, () => {
  test('Fläche wählen, sofort „Zahnarzt“, Enter – eine Aufgabe „Zahnarzt“ in Woche und Spalte der Fläche, eine Meldung, ein Strg+Z entfernt sie', async ({ page }) => {
    const key = await chooseArea(page);
    const before = await storedItems(page);
    await watchToasts(page);
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', areaPlace(key));
    await expect.poll(() => chosenKey(page), { message: 'the choice is gone' }).toBe('');
  });

  test('Esc hebt die Wahl auf und legt nichts an; „Hd7“ an der Fläche wird der Titel (kein Ausblenden, kein Erledigt)', async ({ page }) => {
    await chooseArea(page);
    const before = await storedItems(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => chosenKey(page)).toBe('');
    expect(await created(page, before)).toHaveLength(0);
    const key = await chooseArea(page);
    const columns = await page.locator(`${SCENE} [data-colhead]`).count();
    await page.keyboard.type('Hd7');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await created(page, before)).map((i) => i.title)).toEqual(['Hd7']);
    expect((await created(page, before))[0]).toMatchObject(areaPlace(key));
    expect(await page.locator(`${SCENE} [data-colhead]`).count(), 'no column hidden').toBe(columns);
  });

  test('ohne Fläche wie bisher: „n“ legt in der Zelle der gewählten Karte an, „h“ blendet ihre Spalte aus', async ({ page }) => {
    await gotoReady(page, '/');
    await rowFootTo(page, W41);
    const card = page.locator(`${SCENE} [data-boardweek="${W41}"] [data-itemid]`).filter({ visible: true }).first();
    const id = (await card.getAttribute('data-itemid'))!;
    const anchor = (await storedItems(page)).find((i) => i.id === id)!;
    await chooseItem(page, card);
    const before = await storedItems(page);
    await page.keyboard.press('n');
    await expect.poll(async () => (await created(page, before)).length).toBe(1);
    expect((await created(page, before))[0]).toMatchObject({ title: 'Neue Aufgabe', week: anchor.week, columnId: anchor.columnId });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const columns = await page.locator(`${SCENE} [data-colhead]`).count();
    await chooseItem(page, page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first());
    await page.keyboard.press('h');
    await expect.poll(() => page.locator(`${SCENE} [data-colhead]`).count(), { message: 'its column hides' }).toBe(columns - 1);
  });
});

// r14-gl5 Sammelrunde (R14-GL9-B1; GEMEINSAM „Tests“: Board oder Kalender berührt – iPad quer als Block im Projekt ipad): the
// ring in „Zeitbereiche“ and the board's chosen area with a finger at 1180 × 820, as at 820 × 1180 above
test.describe('Tippen am Ring und an der Fläche · iPad quer 1180 × 820 (r14-gl9 Anf. 1, GPV2)', { tag: ['@ipad', '@kalender', '@board'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('Kalender „Zeitbereiche“: Tipp auf freie Fläche, sofort „Zahnarzt“, Enter – eine Aufgabe „Zahnarzt“ an Tag und Bereich des Rings, eine Meldung, ein Strg+Z entfernt sie', async ({ page }) => {
    await calendar(page);
    const { date } = await ringInSection(page);
    const before = await storedItems(page);
    await watchToasts(page);
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', { date, timeRangeId: 'tr-vormittag' });
  });

  test('Board: Fläche wählen, sofort „Zahnarzt“, Enter – eine Aufgabe „Zahnarzt“ in Woche und Spalte der Fläche, eine Meldung, ein Strg+Z entfernt sie', async ({ page }) => {
    const key = await chooseArea(page);
    const before = await storedItems(page);
    await watchToasts(page);
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', areaPlace(key));
    await expect.poll(() => chosenKey(page), { message: 'the choice is gone' }).toBe('');
  });
});

test.describe('Eine Meldung, ein Rückgängig: Anlegen mit Maus und Finger (r14-gl9 Anf. 2, GPV10)', { tag: ['@desktop', '@ipad'] }, () => {
  test('Board: „Aufgabe“ der Fläche, „Zahnarzt“, Enter – genau „Aufgabe angelegt“, kein „Titel geändert“, ein Strg+Z entfernt sie', { tag: '@board' }, async ({ page }) => {
    const key = await chooseArea(page);
    const before = await storedItems(page);
    await watchToasts(page);
    const add = page.locator(`${SCENE} [data-addcell="${key.split('/').slice(0, 2).join('/')}"]:not([data-boardcell]) [data-addkind="task"]`).first();
    if (touch()) {
      await page.waitForTimeout(400);
      await add.tap();
    } else await add.click();
    await expect(page.locator('textarea[aria-label="Titel bearbeiten"]').filter({ visible: true }).first()).toBeFocused();
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', { week: W41 });
  });

  test('Kalender: „Aufgabe“ am Ring, „Zahnarzt“, Enter – genau „Aufgabe angelegt“, kein „Titel geändert“, ein Strg+Z entfernt sie', { tag: '@kalender' }, async ({ page }) => {
    await calendar(page);
    await kalenderModus(page, 'Zeitbereiche');
    await page.waitForTimeout(400);
    const day = await freeDay(page);
    const p = await sectionPoint(page, day.x, 'Vormittag');
    const before = await storedItems(page);
    await watchToasts(page);
    await anlegenAmOrt(page, p, { kind: 'task', touch: touch() });
    await expect(page.locator('textarea[aria-label="Titel bearbeiten"]').filter({ visible: true }).first()).toBeFocused();
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expectOneCreation(page, before, 'Zahnarzt', 'Aufgabe', { date: day.date, timeRangeId: 'tr-vormittag' });
  });
});

test.describe('Eine Meldung, ein Rückgängig · Handy (r14-gl9 Anf. 2, GPV10)', { tag: ['@mobile', '@kalender'] }, () => {
  test('Tipp ins Leere, „Aufgabe“, auf der Details-Seite „Zahnarzt“, Enter – genau „Aufgabe angelegt“, ein Rückgängig-Eintrag mit dem Titel', async ({ page }) => {
    await calendar(page);
    const before = await storedItems(page);
    const head = await boxOf(page.locator(`${CUR} [aria-label^="Fr 9"]`).first());
    const sec = await boxOf(page.locator(`${CUR} [aria-label="Abendaktivität"]`).first());
    await watchToasts(page);
    await anlegenAmOrt(page, { x: head.x + head.width / 2, y: sec.y + sec.height - 12 }, { kind: 'task', touch: true });
    await expect.poll(async () => (await created(page, before)).length).toBe(1);
    const [made] = await created(page, before);
    await expect(page).toHaveURL(new RegExp(`/item/${made.id}`));
    const title = page.getByRole('textbox', { name: /Titel/ }).first();
    await expect(title).toBeFocused();
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await created(page, before)).map((i) => i.title)).toEqual(['Zahnarzt']);
    await expect.poll(() => undoEntriesOf(page, made.id), { message: 'ein Rückgängig-Eintrag' }).toEqual(['Aufgabe angelegt']);
    await page.waitForTimeout(400);
    expect(await toastsSeen(page), 'genau eine Meldung').toEqual(['Aufgabe angelegt']);
  });
});
