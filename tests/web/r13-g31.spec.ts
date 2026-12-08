// r13-g31 (Auftrag runde13-gestaltung, Paket G31, G31-E1 to E4; Robin N098 V433 „kurznotiz zu unauffällig“ – the sign is the
// Leitung's proposal beyond his words): a card with a short note carries a quiet sign (Lucide TextAlignStart, 12 px, ink2) in its
// meta line before the paperclip; the line is there for it even without a date (one rule, core/layout/metaLine), so the board's
// layout, the landing place and the phone count it. The tooltip shows the start of the note (200 characters, „…“), the card's
// name ends with „, mit Kurznotiz“. The calendar block shows it where the block is wide enough (the label's rule), the tray chip
// before the paperclip. Writing in a note renders the card only when the note comes or goes (render window, counter cases).
// Checked: desktop 1440 × 900 (mouse; board, calendar, render window, a drag into another column), the phone 390 × 844 (touch).
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { notePreview } from '../../src/core/domain/shortNote';
import { cardHeight, type Density } from '../../src/core/layout/density';
import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const signIn = (scope: Locator): Locator => scope.locator('[data-notesign]');
const noteText = (d: Locator): Locator => d.locator('[data-notetext]');
const noteField = (d: Locator): Locator => d.getByRole('textbox', { name: 'Kurznotiz' });

const NOTED = 'g31-noted';
const PLAIN = 'g31-plain';
const DATED = 'g31-dated';
const BOTH = 'g31-both';
const BLANK = 'g31-blank';
const OURS = [NOTED, PLAIN, DATED, BOTH, BLANK] as const;
/** Words with spaces, cut to exactly `n` characters: longer than the tooltip's 200. */
const words = (n: number): string => 'Unterlagen mitnehmen: Mietvertrag, Abrechnung und Fotos vom Zähler. '.repeat(Math.ceil(n / 68) + 1).slice(0, n);
const LONG_NOTE = words(260);
const SHORT_NOTE = 'Vorher anrufen';
/** Wednesday and Thursday of KW 41 (the fixed clock stands on Friday, 9 October 2026). */
const WED = '2026-10-07';
const THU = '2026-10-08';

interface StoredItem {
  id: string;
  columnId: string;
  week: string;
  date?: string;
  note?: string;
}

async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}
const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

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

/** Removes records of a store (the app reads the rest on its next start). */
async function deleteRecords(page: Page, store: string, ids: readonly string[]): Promise<void> {
  await page.evaluate(
    ({ name, gone }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const id of gone) tx.objectStore(name).delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, gone: ids },
  );
}

async function reloadReady(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
}

interface Seeded {
  first: string;
  second: string;
}

/**
 * Five tasks of their own in KW 41, first column, short titles (one line): without a day with a long note, without anything,
 * on Wednesday without a note, on Wednesday with a short note, without a day with a note of blanks only (no note). `extra` = more
 * records of a test's own (items).
 */
async function seed(page: Page, url: string, extra: (base: object, s: Seeded) => object[] = () => []): Promise<Seeded> {
  await gotoReady(page, url);
  const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const s = { first: columns[0].id, second: columns[1].id };
  const at = Date.now();
  const base = { columnId: s.first, week: '2026-W41', createdAt: at, updatedAt: at };
  await putRecords(page, 'items', [
    { ...base, id: NOTED, title: 'Zum Amt', sortKey: 'a0', note: LONG_NOTE },
    { ...base, id: PLAIN, title: 'Zur Post', sortKey: 'a1' },
    { ...base, id: DATED, title: 'Zum Arzt', sortKey: 'a2', date: WED },
    { ...base, id: BOTH, title: 'Zur Bank', sortKey: 'a3', date: WED, note: SHORT_NOTE },
    { ...base, id: BLANK, title: 'Zum Markt', sortKey: 'a4', note: '   ' },
    ...extra(base, s),
  ]);
  await reloadReady(page);
  return s;
}

/**
 * The board at 1440 with the mouse (the describes here): the density „kompakt“, and – r13-kh1 (KH1-E2) – every card of a cell without
 * compartments at least the rest height R1 (one title line with its meta line). Before r13-kh1 the density was read from the plain
 * card's height (32 compact, 44 comfortable); raised to 48 it no longer tells.
 */
const DENSITY_1440: Density = 'compact';
const REST_1440 = cardHeight(1, true, DENSITY_1440);

/** The element lies inside the card's box (its meta line is in the card's height – nothing cut off). */
async function inside(el: Locator, card: Locator): Promise<void> {
  const t = await boxOf(el);
  const c = await boxOf(card);
  expect(t.y, 'oben im Kasterl').toBeGreaterThanOrEqual(c.y - 0.5);
  expect(t.y + t.height, 'unten im Kasterl').toBeLessThanOrEqual(c.y + c.height + 0.5);
  expect(t.x + t.width, 'rechts im Kasterl').toBeLessThanOrEqual(c.x + c.width + 0.5);
}

/** No two of the cards overlap (the layout gave each its height). */
async function noOverlap(page: Page, ids: readonly string[]): Promise<void> {
  const boxes = await Promise.all(ids.map((id) => boxOf(cardOf(page, id))));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const apart = a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5 || a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5;
      expect(apart, `${ids[i]} und ${ids[j]} überlappen nicht`).toBe(true);
    }
  }
}

/** A picture of the changed place for the record (test output; the record keeps a copy). */
async function shot(page: Page, loc: Locator | { x: number; y: number; width: number; height: number }, name: string): Promise<void> {
  const b = 'x' in loc ? loc : await boxOf(loc);
  const vp = page.viewportSize()!;
  const x = Math.max(0, b.x - 6);
  const y = Math.max(0, b.y - 6);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y, width: Math.min(b.width + 12, vp.width - x), height: Math.min(b.height + 12, vp.height - y) } });
}

/** The union of the cards' boxes (the cell's part with our cards). */
async function unionOf(page: Page, ids: readonly string[]): Promise<{ x: number; y: number; width: number; height: number }> {
  const boxes = await Promise.all(ids.map((id) => boxOf(cardOf(page, id))));
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const bt = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: bt - y };
}

type Counts = Record<string, number>;
const startWindow = async (page: Page, label: string) => {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
  expect(await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label)).toBe(true);
};
const stopWindow = (page: Page): Promise<Counts> => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

test.describe('r13-g31 Maus: Zeichen der Kurznotiz am Kasterl', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('mit Notiz ein Zeichen, ohne keins; ohne Datum bekommt das Kasterl die Meta-Zeile (berechnete Höhe ± 1 px), nichts überlappt; Tooltip und Bedienhilfe', async ({ page }) => {
    await seed(page, '/');
    // r13-ab (L-78): since r13-gk3 the bar is 57 px and the column heads end at 101 px – the week's first card starts at 110 px, so
    // the inset below the heads is 100 (before 120: off screen)
    const noted = await onScreen(cardOf(page, NOTED), { inset: { top: 100, bottom: 160 } });
    await expect(signIn(noted)).toHaveCount(1);
    await expect(signIn(cardOf(page, BOTH))).toHaveCount(1);
    for (const id of [PLAIN, DATED, BLANK]) await expect(signIn(cardOf(page, id)), `${id}: kein Zeichen`).toHaveCount(0);
    // heights: the one rule – a note without a date makes the line like a date; blanks only are no note
    const h = Object.fromEntries(await Promise.all(OURS.map(async (id) => [id, (await boxOf(cardOf(page, id))).height] as const)));
    const density = DENSITY_1440;
    // r13-kh1: the plain card is raised to the rest height (the cards with a meta line are that tall by themselves)
    expect(Math.abs(h[PLAIN] - Math.max(REST_1440, cardHeight(1, false, density))), `ohne alles ${h[PLAIN]}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h[NOTED] - cardHeight(1, true, density)), `Notiz ohne Datum ${h[NOTED]} = mit Meta-Zeile`).toBeLessThanOrEqual(1);
    expect(Math.abs(h[DATED] - cardHeight(1, true, density)), `Datum ${h[DATED]}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h[BOTH] - h[DATED]), 'Datum und Notiz: dieselbe Zeile, keine neue Höhe').toBeLessThanOrEqual(1);
    expect(Math.abs(h[BLANK] - h[PLAIN]), 'nur Leerzeichen: keine Notiz, keine Zeile').toBeLessThanOrEqual(1);
    await inside(signIn(noted), noted);
    await inside(signIn(cardOf(page, BOTH)), cardOf(page, BOTH));
    await noOverlap(page, OURS);
    // the sign in the line below the title, after the date text
    const title = await boxOf(noted.locator('[data-cardtitle]'));
    const sign = await boxOf(signIn(noted));
    expect(sign.y, 'unter dem Titel').toBeGreaterThanOrEqual(title.y + title.height - 0.5);
    expect(sign.width, '12 px').toBeLessThanOrEqual(13);
    const both = cardOf(page, BOTH);
    const dateText = both.getByText('Mi', { exact: true });
    expect((await boxOf(signIn(both))).x, 'nach dem Datum').toBeGreaterThan((await boxOf(dateText)).x);
    // the colour: ink2 like the date (quieter than the title)
    const look = await both.evaluate((el) => {
      const stroke = el.querySelector('[data-notesign] [stroke]')?.getAttribute('stroke') ?? '';
      const probe = document.createElement('div');
      probe.style.color = stroke;
      document.body.appendChild(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      const date = [...el.querySelectorAll<HTMLElement>('*')].find((d) => d.textContent === 'Mi' && d.children.length === 0) as HTMLElement;
      return { sign: rgb, date: getComputedStyle(date).color, title: getComputedStyle(el.querySelector('[data-cardtitle]') as HTMLElement).color };
    });
    expect(look.sign, 'Zeichen in ink2 wie das Datum').toBe(look.date);
    expect(look.sign, 'leiser als der Titel').not.toBe(look.title);
    // the tooltip: the start of the note (200 characters, „…“), read when the pointer enters
    const c = await boxOf(signIn(noted));
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await expect(signIn(noted)).toHaveAttribute('title', notePreview(LONG_NOTE));
    expect(notePreview(LONG_NOTE).endsWith('…')).toBe(true);
    expect(Array.from(notePreview(LONG_NOTE))).toHaveLength(201);
    // the card's name ends with „, mit Kurznotiz“; without a note it says nothing of one
    await expect(noted).toHaveAttribute('aria-label', /^Zum Amt, .*, mit Kurznotiz$/);
    await expect(cardOf(page, PLAIN)).not.toHaveAttribute('aria-label', /Kurznotiz/);
    await expect(cardOf(page, BLANK)).not.toHaveAttribute('aria-label', /Kurznotiz/);
    await page.mouse.move(5, 5);
    await shot(page, await unionOf(page, OURS), 'board-kasterl.png');
  });

  test('vor der Büroklammer: ein Dokument dazu, das Zeichen steht links davon in derselben Zeile', async ({ page }) => {
    await seed(page, '/');
    await gotoReady(page, `/?item=${BOTH}`);
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    await d.getByRole('button', { name: 'Neues Dokument' }).click();
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Unterlagen');
    await page.keyboard.press('Escape');
    const card = cardOf(page, BOTH);
    await expect(card.locator('[data-docclip="1"]')).toBeVisible();
    const sign = await boxOf(signIn(card));
    const clip = await boxOf(card.locator('[data-docclip="1"]'));
    expect(sign.x + sign.width, 'Zeichen vor der Büroklammer').toBeLessThanOrEqual(clip.x + 0.5);
    expect(Math.abs(sign.y + sign.height / 2 - (clip.y + clip.height / 2)), 'in derselben Zeile').toBeLessThanOrEqual(1);
    await expect(card).toHaveAttribute('aria-label', /1 Dokument, mit Kurznotiz/);
    await shot(page, card, 'board-zeichen-klammer.png');
  });
});

test.describe('r13-g31 Maus: Schreiben in der Notiz rendert das Kasterl nur beim Wechsel leer ↔ nicht leer', { tag: ['@desktop', '@board', '@details', '@messung'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Tippen: Card 0; erste Notiz übernommen: Card > 0 (Gegenfall), Zeichen und Zeile kommen; länger: Card 0; geleert: Card > 0, Zeichen weg', async ({ page }) => {
    await seed(page, '/?hud=1');
    await gotoReady(page, `/?item=${PLAIN}&hud=1`);
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    const card = cardOf(page, PLAIN);
    const h0 = (await boxOf(card)).height;
    // typing writes only the draft of the details: no card renders per key
    await noteText(d).click();
    await expect(noteField(d)).toBeFocused();
    await page.waitForTimeout(300);
    await startWindow(page, 'tippen');
    await page.keyboard.type('Brief', { delay: 30 });
    await page.waitForTimeout(300);
    const typing = await stopWindow(page);
    console.log(`renders typing: ${JSON.stringify(typing)}`);
    expect(typing.Inspector ?? 0, 'counter case: the details render per key').toBeGreaterThan(0);
    expect(typing.Card ?? 0, 'Card per key').toBe(0);
    // empty → a note: the card renders (counter case) and gains its sign and line
    await startWindow(page, 'leer-voll');
    await page.keyboard.press('Enter');
    await expect(signIn(card)).toHaveCount(1);
    await expect.poll(async () => (await storedItem(page, PLAIN))?.note).toBe('Brief');
    await page.waitForTimeout(400);
    const comes = await stopWindow(page);
    console.log(`renders note comes: ${JSON.stringify(comes)}`);
    expect(comes.Card ?? 0, 'counter case: the card renders when the note comes').toBeGreaterThan(0);
    // the card has its meta line now (the note's sign): one title line with it – r13-kh1: at 1440 the rest height kept that room
    // already (h0 = R1), so the card does not grow any more; it is exactly as tall as the rule says
    await expect.poll(async () => (await boxOf(card)).height).toBeCloseTo(Math.max(REST_1440, cardHeight(1, true, DENSITY_1440)), 0);
    const h1 = (await boxOf(card)).height;
    // a note → a longer note: no card renders, its height stays
    await noteText(d).click();
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    await startWindow(page, 'voll-voll');
    await page.keyboard.type(' einwerfen', { delay: 30 });
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedItem(page, PLAIN))?.note).toBe('Brief einwerfen');
    await page.waitForTimeout(400);
    const stays = await stopWindow(page);
    console.log(`renders note changes: ${JSON.stringify(stays)}`);
    expect(stays.Inspector ?? 0, 'counter case in the same window: the details render').toBeGreaterThan(0);
    expect(stays.Card ?? 0, 'Card while the note only changes').toBe(0);
    expect((await boxOf(card)).height).toBe(h1);
    // the tooltip shows the new text although the card did not render (read at hover)
    const s = await boxOf(signIn(card));
    await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
    await expect(signIn(card)).toHaveAttribute('title', 'Brief einwerfen');
    await page.mouse.move(5, 5);
    // a note → empty: the card renders, sign and line go
    await noteText(d).click();
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(300);
    await startWindow(page, 'voll-leer');
    await page.keyboard.press('Enter');
    await expect(signIn(card)).toHaveCount(0);
    await expect.poll(async () => (await storedItem(page, PLAIN))?.note).toBeUndefined();
    await page.waitForTimeout(400);
    const goes = await stopWindow(page);
    console.log(`renders note goes: ${JSON.stringify(goes)}`);
    expect(goes.Card ?? 0, 'counter case: the card renders when the note goes').toBeGreaterThan(0);
    await expect.poll(async () => Math.abs((await boxOf(card)).height - h0)).toBeLessThanOrEqual(1);
  });
});

test.describe('r13-g31 Maus: ein Kasterl mit Notiz in eine andere Spalte gezogen', { tag: ['@desktop', '@board', '@ziehen'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('es behält seine Meta-Zeile (auch wenn seine Kategorie dort nicht gilt): Lücke = Höhe nach dem Drop, kein Nachbar bewegt sich danach', async ({ page }) => {
    const LABEL = 'g31-pruefung';
    const NEIGHBOURS = ['g31-n1', 'g31-n2', 'g31-n3'];
    const seeded = await seed(page, '/', (base, s) => [
      ...NEIGHBOURS.map((id, i) => ({ ...base, id, title: ['Laufen', 'Schwimmen', 'Radfahren'][i], columnId: s.second, sortKey: `a${i}` })),
    ]);
    const at = Date.now();
    await putRecords(page, 'labels', [{ id: LABEL, name: 'Prüfung', icon: 'graduation-cap', columnId: seeded.first, order: 0, createdAt: at, updatedAt: at }]);
    // the task without a day: its label (bound to the first column) and its note – out of the column only the note keeps the line
    const noted = (await readStore<StoredItem>(page, 'items')).find((i) => i.id === NOTED)!;
    await putRecords(page, 'items', [{ ...noted, labelId: LABEL }]);
    // only our cards in KW 41 of the first two columns
    const ours = new Set<string>([...OURS, ...NEIGHBOURS]);
    const gone = (await readStore<StoredItem>(page, 'items')).filter((i) => i.week === '2026-W41' && (i.columnId === seeded.first || i.columnId === seeded.second) && !ours.has(i.id)).map((i) => i.id);
    await deleteRecords(page, 'items', gone);
    await reloadReady(page);
    for (let i = 0; i < 6; i++) {
      const box = await boxOf(cardOf(page, NOTED));
      if (box.y > 300 && box.y < 480) break;
      await page.mouse.move(800, 500);
      await page.mouse.wheel(0, box.y - 390);
      await page.waitForTimeout(500);
    }
    const src = await onScreen(cardOf(page, NOTED), { inset: { top: 280, bottom: 300 } });
    await expect(src.locator(`[data-label="${LABEL}"]`)).toBeVisible();
    const s = await boxOf(src);
    const [a, b] = [await boxOf(cardOf(page, NEIGHBOURS[0])), await boxOf(cardOf(page, NEIGHBOURS[1]))];
    const from = { x: s.x + 30, y: s.y + 12 };
    const to = { x: a.x + a.width / 2 - (s.width / 2 - 30), y: (a.y + a.height + b.y) / 2 - (s.height / 2 - 12) };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x + 3 * i, from.y + 2 * i);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    // the ghost draws the card as it is – with its sign
    await expect(page.locator('[data-dragghost] [data-notesign]')).toHaveCount(1);
    const lift = { x: from.x + 12, y: from.y + 8 };
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(lift.x + ((to.x - lift.x) * i) / 40, lift.y + ((to.y - lift.y) * i) / 40);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(700);
    const during = { place: await boxOf(cardOf(page, NOTED)), below: await boxOf(cardOf(page, NEIGHBOURS[1])) };
    expect(during.below.y, '„Schwimmen“ made room').toBeGreaterThan(b.y + 8);
    await page.mouse.up();
    await page.waitForTimeout(900);
    await expect.poll(async () => (await storedItem(page, NOTED))?.columnId).toBe(seeded.second);
    const after = { card: await boxOf(cardOf(page, NOTED)), below: await boxOf(cardOf(page, NEIGHBOURS[1])) };
    // the label does not show there, the note keeps the meta line: the same height as before, the gap had it
    await expect(cardOf(page, NOTED).locator(`[data-label="${LABEL}"]`)).toHaveCount(0);
    await expect(signIn(cardOf(page, NOTED))).toHaveCount(1);
    expect(Math.abs(after.card.height - s.height), `keeps its line: ${after.card.height} = ${s.height}`).toBeLessThanOrEqual(1);
    expect(Math.abs(during.place.height - after.card.height), `gap ${during.place.height} = card after the drop ${after.card.height}`).toBeLessThanOrEqual(1);
    expect(Math.abs(during.place.y - after.card.y), 'landing place where the card stands').toBeLessThanOrEqual(1);
    expect(Math.abs(after.below.y - during.below.y), '„Schwimmen“ stays after the release').toBeLessThanOrEqual(1);
    await noOverlap(page, [NOTED, ...NEIGHBOURS]);
  });
});

test.describe('r13-g31 Maus: Kalender-Block und Ablage-Chip', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('ein breiter Block zeigt das Zeichen, zwei schmale nebeneinander keins; der Ablage-Chip zeigt es vor der Büroklammer', async ({ page }) => {
    const WIDE = 'g31-wide';
    const NARROW = ['g31-narrow-a', 'g31-narrow-b'];
    const seeded = await seed(page, '/calendar', (base) => [
      { ...base, id: WIDE, title: 'Ausflug', date: THU, sortKey: 'b0', note: SHORT_NOTE },
      ...NARROW.map((id, i) => ({ ...base, id, title: ['Feiertag', 'Urlaub'][i], date: '2026-10-06', sortKey: `b${i + 1}`, note: SHORT_NOTE })),
    ]);
    void seeded;
    // the all-day cells of Tuesday and Thursday hold only ours: every other dated item of those days goes
    const keep = new Set([WIDE, ...NARROW]);
    const gone = (await readStore<StoredItem>(page, 'items')).filter((i) => (i.date === THU || i.date === '2026-10-06') && !keep.has(i.id)).map((i) => i.id);
    await deleteRecords(page, 'items', gone);
    // the dated tasks of the board's seed stand on Wednesday: out of the way of the all-day row too (only the tray's chips stay)
    await deleteRecords(page, 'items', [DATED, BOTH]);
    await reloadReady(page);
    const wide = page.locator(`${CUR} [data-itemid="${WIDE}"]`).filter({ visible: true }).first();
    await expect(wide).toBeVisible();
    await page.waitForTimeout(400);
    const wb = await boxOf(wide);
    expect(wb.width, 'alone in its cell: wide').toBeGreaterThanOrEqual(84);
    await expect(signIn(wide)).toHaveCount(1);
    await inside(signIn(wide), wide);
    await expect(wide).toHaveAttribute('aria-label', /^Ausflug, .*mit Kurznotiz$/);
    for (const id of NARROW) {
      const blk = page.locator(`${CUR} [data-itemid="${id}"]`).filter({ visible: true }).first();
      await expect(blk).toBeVisible();
      expect((await boxOf(blk)).width, `${id}: side by side, narrow`).toBeLessThan(84);
      await expect(signIn(blk), `${id}: no sign in a narrow block`).toHaveCount(0);
      // the name still says it
      await expect(blk).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    }
    await shot(page, wide, 'kalender-block-breit.png');
    const n0 = await boxOf(page.locator(`${CUR} [data-itemid="${NARROW[0]}"]`).filter({ visible: true }).first());
    const n1 = await boxOf(page.locator(`${CUR} [data-itemid="${NARROW[1]}"]`).filter({ visible: true }).first());
    await shot(page, { x: n0.x, y: Math.min(n0.y, n1.y), width: n1.x + n1.width - n0.x, height: Math.max(n0.height, n1.height) }, 'kalender-block-schmal.png');
    // the tray: the undated task with a note shows its sign; the one without none
    const chip = page.locator(`${SCENE} [data-itemid="${NOTED}"]`).filter({ visible: true }).first();
    await expect(chip).toBeVisible();
    await expect(signIn(chip)).toHaveCount(1);
    await expect(chip).toHaveAttribute('aria-label', /Ablage, mit Kurznotiz$/);
    await expect(signIn(page.locator(`${SCENE} [data-itemid="${PLAIN}"]`).filter({ visible: true }).first())).toHaveCount(0);
    const cs = await boxOf(signIn(chip));
    await page.mouse.move(cs.x + cs.width / 2, cs.y + cs.height / 2);
    await expect(signIn(chip)).toHaveAttribute('title', notePreview(LONG_NOTE));
    await page.mouse.move(5, 5);
    await shot(page, chip, 'ablage-chip.png');
  });
});

test.describe('r13-g31 Handy: Zeichen am Handy-Kasterl', { tag: ['@mobile', '@handy'] }, () => {
  test('mit Notiz ein Zeichen in der Meta-Zeile, ohne Datum so hoch wie mit Datum; ohne Notiz keins', async ({ page }) => {
    await seed(page, '/');
    const named = (title: string) => page.locator(`[data-mpage="2026-W41"] [role="button"][aria-label^="${title}"]`).first();
    const noted = named('Zum Amt');
    await noted.scrollIntoViewIfNeeded();
    await expect(noted).toBeVisible();
    await expect(noted).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    await expect(signIn(noted)).toHaveCount(1);
    await inside(signIn(noted), noted);
    await expect(signIn(named('Zur Post'))).toHaveCount(0);
    await expect(signIn(named('Zum Markt'))).toHaveCount(0);
    const h = {
      noted: (await boxOf(noted)).height,
      plain: (await boxOf(named('Zur Post'))).height,
      dated: (await boxOf(named('Zum Arzt'))).height,
      both: (await boxOf(named('Zur Bank'))).height,
    };
    expect(h.noted, 'the meta line').toBeGreaterThan(h.plain + 8);
    expect(Math.abs(h.noted - h.dated), `ohne Datum mit Notiz ${h.noted} = mit Datum ${h.dated}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h.both - h.dated), 'Datum und Notiz: dieselbe Zeile').toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(page, noted, 'handy-kasterl.png');
  });
});
