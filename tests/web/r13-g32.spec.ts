// r13-g32 (Auftrag runde13-gestaltung, Paket G32, G32-E1 to E4; Robin N098 V433 „vl sogar in felder einblenbar machen (könnte auch
// problematisch sein …“ – „vl“: a device's choice, off by default): with „Kurznotizen im Kasterl“ on, a board or phone card with a
// short note shows exactly one line of it below its title – the start of the note in ink2, in the meta line's size and line height,
// cut with „…“ – and G31's sign goes at that card. The line is a fixed addition to the card's height through `extra` (core/layout/
// cardNote): the board's layout, the card, its ghost and its landing height count it. Off, nothing changes.
// The choice (G32-E1, E4; requirement 2): „Kurznotizen im Kasterl“ in the board's menu „Ansicht“ (a group of its own after
// „Erledigte anzeigen“; the calendar's menu has none) and in Einstellungen › Board (also on the phone); a key of the flag store
// (`view.cardNotes`, absent = off) – a reload keeps it from the first frame, the export does not carry it. Switching lays out once
// and renders only the cards with a note (render probe with counter cases). Height cases set the choice through the test switch
// `__APP_CARD_NOTES__` (src/dev/cardNotesSwitch.ts), the switch cases through menu and settings.
// Checked: desktop 1440 × 900 (mouse; heights, line, ghost and landing of a drag into another column, menu, settings, reload,
// export, renders), the phone 390 × 844 (touch; line, settings, reload). Console errors fail every case (fixtures.ts).

import { readFileSync } from 'node:fs';

import type { Download, Locator, Page } from '@playwright/test';

import { CARD_NOTES_FLAG, CARD_NOTES_LABEL, cardNoteLineHeight } from '../../src/core/layout/cardNote';
import { cardHeight, type Density } from '../../src/core/layout/density';
import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const signIn = (scope: Locator): Locator => scope.locator('[data-notesign]');
const lineIn = (scope: Locator): Locator => scope.locator('[data-cardnote]');
const bar = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
const viewButton = (page: Page): Locator => bar(page).getByRole('button', { name: /^Ansicht(?! wechseln)/ });
const viewMenu = (page: Page): Locator => page.getByRole('menu', { name: 'Ansicht' });
const notesRow = (page: Page): Locator => viewMenu(page).getByRole('menuitemcheckbox', { name: CARD_NOTES_LABEL });
const settingsButton = (page: Page, on: boolean): Locator => page.getByRole('button', { name: `${CARD_NOTES_LABEL}: ${on ? 'An' : 'Aus'}` });
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
/** Board cards (not the ghost) that show the note's line. */
const boardLines = (page: Page): Locator => page.locator(`${SCENE} [data-itemid][data-inline="1"] [data-cardnote]`);
/**
 * A card counts as on screen below the board's heads: they end at 101 px since r13-gk3 (bar 57 with its hairline, heads 44, no
 * table strip; SPEZ N187 §2.8) – 3 px of room (before: 120, when they ended at 108 and the cards of the first slot began at 116).
 */
const HEADS_END = 104;

const NOTED = 'g32-noted';
const PLAIN = 'g32-plain';
const DATED = 'g32-dated';
const BOTH = 'g32-both';
const TWO = 'g32-two';
const OURS = [NOTED, PLAIN, DATED, BOTH, TWO] as const;
const LONG_NOTE = 'Unterlagen mitnehmen: Mietvertrag, Abrechnung und Fotos vom Zähler, dazu den Ausweis und die blaue Mappe vom letzten Mal';
const SHORT_NOTE = 'Vorher anrufen';
const BROKEN_NOTE = 'Erste Zeile\nzweite Zeile';
/** Wednesday of KW 41 (the fixed clock stands on Friday, 9 October 2026). */
const WED = '2026-10-07';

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

/** A key of the flag store (IndexedDB „boardy“, table settings), read only. */
async function storedFlag(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(k);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { value?: string } | undefined)?.value);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

/**
 * From the next start on: how card `id` looks when it first comes into the DOM (line, sign, height) – the start without a jump
 * (G32-E4). Read with `firstFace`.
 */
async function watchFirstFace(page: Page, id: string): Promise<void> {
  await page.addInitScript((itemId) => {
    const w = window as unknown as { __g32First?: { line: boolean; sign: boolean; h: number } };
    const check = () => {
      if (w.__g32First) return;
      const el = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-itemid="${itemId}"][data-inline="1"]`);
      if (!el) return;
      w.__g32First = { line: !!el.querySelector('[data-cardnote]'), sign: !!el.querySelector('[data-notesign]'), h: el.getBoundingClientRect().height };
      observer.disconnect();
    };
    const observer = new MutationObserver(check);
    observer.observe(document, { childList: true, subtree: true });
  }, id);
}
const firstFace = (page: Page) => page.evaluate(() => (window as unknown as { __g32First?: { line: boolean; sign: boolean; h: number } }).__g32First);

type Counts = Record<string, number>;
/** The render window of the measuring probe (src/dev/renderProbe.ts; the app runs with `?hud=1`). */
const startWindow = async (page: Page, label: string) => {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
  expect(await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label)).toBe(true);
};
const stopWindow = (page: Page): Promise<Counts> => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

/** Two frames: what a switch lays out has reached the screen. */
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** „Kurznotizen im Kasterl“ from the next start on (the test switch: the app reads it when it starts). */
async function cardNotes(page: Page, on: boolean): Promise<void> {
  await page.addInitScript((v) => {
    (globalThis as Record<string, unknown>).__APP_CARD_NOTES__ = v;
  }, on);
}

interface Seeded {
  first: string;
  second: string;
}

/**
 * Five tasks of their own in KW 41, first column, short titles (one line): without a day with a long note, without anything,
 * on Wednesday without a note, on Wednesday with a short note, without a day with a note of two lines. `extra` = more records.
 */
async function seed(page: Page, extra: (base: object, s: Seeded) => object[] = () => [], url = '/'): Promise<Seeded> {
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
    { ...base, id: TWO, title: 'Zum Markt', sortKey: 'a4', note: BROKEN_NOTE },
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

/** The board's mounted cards. */
async function mountedCards(page: Page): Promise<string[]> {
  return page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)].map((e) => e.getAttribute('data-itemid') ?? ''), SCENE);
}

/** The weeks whose rows have cards mounted (the board's window: ±1 row around the visible ones). */
async function mountedWeeks(page: Page): Promise<string> {
  return page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-boardweek]`)].filter((r) => r.querySelector('[data-itemid]')).map((r) => r.getAttribute('data-boardweek')).join(','), SCENE);
}

/**
 * R13-KH1-B2: scrolls the board so that its view ends 40 px inside the row of `week` (the default data has four weeks above KW 41):
 * the row stays visible, the rows after it stay outside the view however much it grows – no row crosses the board's window.
 */
async function anchorViewEndIn(page: Page, week: string): Promise<void> {
  const place = (scroll: boolean) =>
    page.evaluate(
      ({ scene, w, move }) => {
        const row = document.querySelector(`${scene} [data-boardweek="${w}"]`)!;
        let s: HTMLElement | null = row.parentElement;
        while (s && !(s.scrollHeight > s.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
        const r = row.getBoundingClientRect();
        const end = s!.getBoundingClientRect().bottom;
        if (move) {
          // a key at the scroll area ends the board's start anchor as a user's input does (Board.tsx: wheel, keydown, pointerdown) –
          // else the next layout pins the current week to the top again and the rows move through the window
          s!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
          s!.scrollTop += r.top + 40 - end;
        }
        return { top: r.top, bottom: r.bottom, end };
      },
      { scene: SCENE, w: week, move: scroll },
    );
  await place(true);
  await frames(page);
  await page.waitForTimeout(300);
  const at = await place(false);
  expect(at.end - at.top, `the view ends inside ${week} (${JSON.stringify(at)})`).toBeGreaterThan(20);
  expect(at.bottom - at.end, `${week} reaches below the view`).toBeGreaterThan(20);
}

async function inside(el: Locator, card: Locator): Promise<void> {
  const t = await boxOf(el);
  const c = await boxOf(card);
  expect(t.y, 'oben im Kasterl').toBeGreaterThanOrEqual(c.y - 0.5);
  expect(t.y + t.height, 'unten im Kasterl').toBeLessThanOrEqual(c.y + c.height + 0.5);
  expect(t.x + t.width, 'rechts im Kasterl').toBeLessThanOrEqual(c.x + c.width + 0.5);
}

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

async function unionOf(page: Page, ids: readonly string[]): Promise<{ x: number; y: number; width: number; height: number }> {
  const boxes = await Promise.all(ids.map((id) => boxOf(cardOf(page, id))));
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const bt = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: bt - y };
}

/** The line's text element: its text, whether it is cut („…“: text-overflow ellipsis and wider than its box), colour and size. */
async function lineFace(line: Locator) {
  return line.evaluate((el) => {
    const t = (el.querySelector('div,span') ?? el) as HTMLElement;
    const cs = getComputedStyle(t);
    return { text: t.textContent ?? '', cut: t.scrollWidth > t.clientWidth + 0.5, ellipsis: cs.textOverflow, nowrap: cs.whiteSpace, color: cs.color, size: cs.fontSize, lineHeight: cs.lineHeight, height: el.getBoundingClientRect().height };
  });
}

test.describe('r13-g32 Maus: Kurznotiz im Kasterl einblendbar (Anlauf: Höhen, Zeile)', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('aus (Standard): keine Zeile, das Zeichen wie bisher, jede Höhe wie vorher (± 0 px gegen die Rechnung)', async ({ page }) => {
    await seed(page);
    await onScreen(cardOf(page, NOTED), { inset: { top: HEADS_END, bottom: 160 } });
    await expect(page.locator('[data-cardnote]')).toHaveCount(0);
    for (const id of [NOTED, BOTH, TWO]) await expect(signIn(cardOf(page, id)), `${id}: das Zeichen`).toHaveCount(1);
    const h = Object.fromEntries(await Promise.all(OURS.map(async (id) => [id, (await boxOf(cardOf(page, id))).height] as const)));
    const density = DENSITY_1440;
    // r13-kh1: the plain card raised to the rest height (the others are that tall by themselves)
    const want = { [PLAIN]: Math.max(REST_1440, cardHeight(1, false, density)), [NOTED]: cardHeight(1, true, density), [DATED]: cardHeight(1, true, density), [BOTH]: cardHeight(1, true, density), [TWO]: cardHeight(1, true, density) };
    for (const id of OURS) expect(Math.abs(h[id] - want[id]), `${id}: ${h[id]} = ${want[id]}`).toBeLessThanOrEqual(0.5);
    await noOverlap(page, OURS);
    await shot(page, await unionOf(page, OURS), 'board-zeile-aus.png');
  });

  test('an: eine Zeile mit „…“ unter dem Titel statt des Zeichens; Höhe = Rechnung mit Zuschlag, nichts überlappt', async ({ page }) => {
    await cardNotes(page, true);
    await seed(page);
    const noted = await onScreen(cardOf(page, NOTED), { inset: { top: HEADS_END, bottom: 160 } });
    // the line instead of the sign, only at cards with a note
    for (const id of [NOTED, BOTH, TWO]) {
      await expect(lineIn(cardOf(page, id)), `${id}: die Zeile`).toHaveCount(1);
      await expect(signIn(cardOf(page, id)), `${id}: kein Zeichen`).toHaveCount(0);
    }
    for (const id of [PLAIN, DATED]) await expect(lineIn(cardOf(page, id)), `${id}: keine Zeile`).toHaveCount(0);
    // heights: a note alone is as tall as with the sign (the line takes the meta line's place); beside a date one line more
    const h = Object.fromEntries(await Promise.all(OURS.map(async (id) => [id, (await boxOf(cardOf(page, id))).height] as const)));
    const density = DENSITY_1440;
    const line = cardNoteLineHeight(density);
    // r13-kh1: the plain card raised to the rest height
    expect(Math.abs(h[PLAIN] - Math.max(REST_1440, cardHeight(1, false, density))), `ohne alles ${h[PLAIN]}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(h[DATED] - cardHeight(1, true, density)), `nur Datum ${h[DATED]}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(h[NOTED] - cardHeight(1, false, density, line)), `nur Notiz ${h[NOTED]}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(h[NOTED] - cardHeight(1, true, density)), 'nur Notiz: so hoch wie mit dem Zeichen').toBeLessThanOrEqual(0.5);
    expect(Math.abs(h[BOTH] - (cardHeight(1, true, density) + line)), `Datum und Notiz ${h[BOTH]} = Meta-Zeile + Zuschlag`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(h[TWO] - h[NOTED]), 'zwei Zeilen Notiz: trotzdem genau eine Zeile').toBeLessThanOrEqual(0.5);
    await noOverlap(page, OURS);
    // the line: right below the title, above the date, inside the card, one line of the meta line's size, cut with „…“, ink2
    for (const id of [NOTED, BOTH, TWO]) await inside(lineIn(cardOf(page, id)), cardOf(page, id));
    const title = await boxOf(noted.locator('[data-cardtitle]'));
    const l = await boxOf(lineIn(noted));
    expect(l.y, 'unter dem Titel').toBeGreaterThanOrEqual(title.y + title.height - 0.5);
    expect(l.y - (title.y + title.height), 'mit dem Abstand der Meta-Zeile').toBeLessThanOrEqual(line - 16 + 0.5);
    const both = cardOf(page, BOTH);
    const dateText = both.getByText('Mi', { exact: true });
    expect((await boxOf(dateText)).y, 'die Meta-Zeile unter der Notiz').toBeGreaterThanOrEqual((await boxOf(lineIn(both))).y + 15.5);
    const face = await lineFace(lineIn(noted));
    expect(face.text.startsWith('Unterlagen mitnehmen')).toBe(true);
    expect(face.cut, 'die lange Notiz ist abgeschnitten').toBe(true);
    expect(face.ellipsis, 'mit „…“').toBe('ellipsis');
    expect(face.nowrap).toBe('nowrap');
    expect(face.height, 'eine Zeile').toBeLessThanOrEqual(16.5);
    expect(face.lineHeight).toBe('16px');
    expect((await lineFace(lineIn(cardOf(page, TWO)))).text, 'Umbrüche als Leerzeichen').toBe('Erste Zeile zweite Zeile');
    const dateColor = await dateText.evaluate((el) => getComputedStyle(el).color);
    const dateSize = await dateText.evaluate((el) => getComputedStyle(el).fontSize);
    expect(face.color, 'ink2 wie das Datum').toBe(dateColor);
    expect(face.size, 'Größe der Meta-Zeile').toBe(dateSize);
    // the card's name still says it has a note (the line is hidden from assistive tech)
    await expect(noted).toHaveAttribute('aria-label', /, mit Kurznotiz$/);
    await expect(lineIn(noted)).toHaveAttribute('aria-hidden', 'true');
    await shot(page, await unionOf(page, OURS), 'board-zeile-an.png');
    // the same place in the dark theme (the app follows the system's scheme by default)
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(600);
    await shot(page, await unionOf(page, OURS), 'board-zeile-an-dunkel.png');
  });
});

test.describe('r13-g32 Maus: ein Kasterl mit Zeile in eine andere Spalte gezogen', { tag: ['@desktop', '@board', '@ziehen'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Geist mit Zeile in der Höhe des Kasterls; ohne die Kategorie der Quellspalte landet es ohne Meta-Zeile, mit Zeile: Lücke = Höhe nach dem Drop', async ({ page }) => {
    const LABEL = 'g32-pruefung';
    const NEIGHBOURS = ['g32-n1', 'g32-n2', 'g32-n3'];
    await cardNotes(page, true);
    const seeded = await seed(page, (base, s) => [...NEIGHBOURS.map((id, i) => ({ ...base, id, title: ['Laufen', 'Schwimmen', 'Radfahren'][i], columnId: s.second, sortKey: `a${i}` }))]);
    const at = Date.now();
    await putRecords(page, 'labels', [{ id: LABEL, name: 'Prüfung', icon: 'graduation-cap', columnId: seeded.first, order: 0, createdAt: at, updatedAt: at }]);
    // the task without a day: its label (bound to the first column) gives the meta line there; its note shows as the line
    const noted = (await readStore<StoredItem>(page, 'items')).find((i) => i.id === NOTED)!;
    await putRecords(page, 'items', [{ ...noted, labelId: LABEL }]);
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
    await expect(lineIn(src)).toHaveCount(1);
    const s = await boxOf(src);
    const density = DENSITY_1440;
    const line = cardNoteLineHeight(density);
    expect(Math.abs(s.height - (cardHeight(1, true, density) + line)), `Kategorie und Notiz: ${s.height}`).toBeLessThanOrEqual(0.5);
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
    // the ghost draws the card as it is – with its line, at the card's height
    const ghost = page.locator('[data-dragghost]');
    await expect(ghost.locator('[data-cardnote]')).toHaveCount(1);
    await expect(ghost.locator('[data-notesign]')).toHaveCount(0);
    const gb = await boxOf(ghost.locator('[data-cardnote]'));
    const ghostCard = await boxOf(ghost);
    expect(gb.y + gb.height, 'die Zeile im Geist').toBeLessThanOrEqual(ghostCard.y + ghostCard.height + 0.5);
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
    // the label does not show there and the note keeps no meta line any more (its line is below the title): one line less
    await expect(cardOf(page, NOTED).locator(`[data-label="${LABEL}"]`)).toHaveCount(0);
    await expect(lineIn(cardOf(page, NOTED))).toHaveCount(1);
    await expect(signIn(cardOf(page, NOTED))).toHaveCount(0);
    expect(Math.abs(after.card.height - cardHeight(1, false, density, line)), `lands with its line, without the meta line: ${after.card.height}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(during.place.height - after.card.height), `gap ${during.place.height} = card after the drop ${after.card.height}`).toBeLessThanOrEqual(1);
    expect(Math.abs(during.place.y - after.card.y), 'landing place where the card stands').toBeLessThanOrEqual(1);
    expect(Math.abs(after.below.y - during.below.y), '„Schwimmen“ stays after the release').toBeLessThanOrEqual(1);
    await noOverlap(page, [NOTED, ...NEIGHBOURS]);
  });
});

test.describe('r13-g32 Maus: der Schalter im Menü „Ansicht“ und in Einstellungen › Board', { tag: ['@desktop', '@board', '@kopfzeile', '@einstellungen'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Menü „Ansicht“: eigene Gruppe nach „Erledigte anzeigen“, aus als Standard; umgeschaltet im offenen Menü, Merker in der Flag-Ablage; Neuladen behält ihn ab dem ersten Bild; der Kalender zeigt die Zeile nicht; der Export enthält ihn nicht', async ({ page }) => {
    await seed(page);
    await onScreen(cardOf(page, NOTED), { inset: { top: HEADS_END, bottom: 160 } });
    expect(await storedFlag(page, CARD_NOTES_FLAG), 'nothing stored: off').toBeUndefined();
    await viewButton(page).click();
    await expect(viewMenu(page)).toBeVisible();
    // the order: done items, the notes (a group of its own), then the columns
    const names = await viewMenu(page).getByRole('menuitemcheckbox').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''));
    expect(names[0]).toMatch(/^Erledigte anzeigen/);
    // r14-bg (E31, N237; L-78: before „Kurznotizen im Kasterl“)
    expect(names[1]).toMatch(/^Kurznotizen im Element/);
    expect(names.slice(2).every((n) => n.startsWith('Spalte ')), JSON.stringify(names)).toBe(true);
    await expect(notesRow(page)).toHaveAttribute('aria-checked', 'false');
    const done = await boxOf(viewMenu(page).getByRole('menuitemcheckbox').first());
    const row = await boxOf(notesRow(page));
    // r13-gk3 (SPEZ N187 §3.2 „Erledigte anzeigen · Kurznotizen im Kasterl · ─“): one group with the done items, no rule between
    // (überholt: „a rule between the groups“, r13-g32)
    expect(Math.abs(row.y - (done.y + done.height)), 'the notes right under the done items').toBeLessThanOrEqual(0.5);
    await expect(notesRow(page)).toContainText(CARD_NOTES_LABEL);
    // on: the menu stays open (a switch), the lines come instead of the signs, the choice is stored
    await notesRow(page).click();
    await expect(viewMenu(page)).toBeVisible();
    await expect(notesRow(page)).toHaveAttribute('aria-checked', 'true');
    for (const id of [NOTED, BOTH, TWO]) {
      await expect(lineIn(cardOf(page, id)), `${id}: die Zeile`).toHaveCount(1);
      await expect(signIn(cardOf(page, id)), `${id}: kein Zeichen`).toHaveCount(0);
    }
    await expect.poll(() => storedFlag(page, CARD_NOTES_FLAG)).toBe('1');
    await page.mouse.move(5, 5);
    await shot(page, viewMenu(page), 'menue-ansicht-an.png');
    await page.keyboard.press('Escape');
    await expect(viewMenu(page)).toHaveCount(0);
    // it hides nothing: no dot, the button's name as before
    await expect(viewButton(page).locator('[data-menudot]')).toHaveCount(0);
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht');
    const onHeight = (await boxOf(cardOf(page, BOTH))).height;
    // reload: read with the data – the card comes into the DOM with its line and its final height (no jump)
    await watchFirstFace(page, BOTH);
    await reloadReady(page);
    const first = await firstFace(page);
    expect(first, 'the card was seen when it came').toBeTruthy();
    expect(first!.line, 'with its line from the first frame').toBe(true);
    expect(first!.sign).toBe(false);
    expect(Math.abs(first!.h - onHeight), `first height ${first!.h} = ${onHeight}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs((await boxOf(cardOf(page, BOTH))).height - onHeight)).toBeLessThanOrEqual(0.5);
    await expect(lineIn(cardOf(page, NOTED))).toHaveCount(1);
    // the calendar's menu has no such row (its blocks keep the sign)
    await gotoReady(page, '/calendar');
    await viewButton(page).click();
    await expect(viewMenu(page).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ })).toBeVisible();
    await expect(notesRow(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Einstellungen › Board says the same; the export (JSON backup) carries no trace of the choice
    await gotoReady(page, '/settings');
    await expect(settingsButton(page, true)).toHaveAttribute('aria-pressed', 'true');
    const [download] = (await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherung als JSON: Herunterladen' }).click()])) as [Download, unknown];
    const json = readFileSync(await download.path(), 'utf8');
    expect(json.length, 'an export with the data').toBeGreaterThan(1000);
    expect(json).toContain(NOTED);
    expect(json).not.toContain(CARD_NOTES_FLAG);
    expect(json).not.toContain('cardNotes');
  });

  test('Einstellungen › Board: gleichlautend, an zeigt die Zeilen im Board, aus wieder die Zeichen; das Menü sagt dasselbe', async ({ page }) => {
    await seed(page);
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expect(settingsButton(page, false)).toHaveAttribute('aria-pressed', 'true');
    await settingsButton(page, true).click();
    await expect(settingsButton(page, true)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => storedFlag(page, CARD_NOTES_FLAG)).toBe('1');
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(settingsButton(page, true)).toHaveCount(0);
    await onScreen(cardOf(page, NOTED), { inset: { top: HEADS_END, bottom: 160 } });
    for (const id of [NOTED, BOTH, TWO]) await expect(lineIn(cardOf(page, id)), `${id}: die Zeile`).toHaveCount(1);
    await viewButton(page).click();
    await expect(notesRow(page)).toHaveAttribute('aria-checked', 'true');
    // off again in the menu: the signs come back, the settings say off
    await notesRow(page).click();
    await expect(notesRow(page)).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(boardLines(page)).toHaveCount(0);
    for (const id of [NOTED, BOTH, TWO]) await expect(signIn(cardOf(page, id)), `${id}: das Zeichen`).toHaveCount(1);
    await expect.poll(() => storedFlag(page, CARD_NOTES_FLAG)).toBe('0');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expect(settingsButton(page, false)).toHaveAttribute('aria-pressed', 'true');
  });

  test('Render-Probe: Umschalten = ein neues Layout, nur Kasterl mit Notiz rendern (je einmal; Gegenfall > 0); Tippen in der Notiz rendert die Zeile, kein Kasterl', async ({ page }) => {
    await seed(page, undefined, '/?hud=1');
    // R13-KH1-B2: the board anchored so that no row crosses its window (±1 row around the visible ones) when the notes' lines move the
    // rows below KW 41 – the view ends inside KW 41's row, the rows after it stay outside, on and off. Before (r13-kh1) the case
    // allowed one more board render and the mount renders of a row entering the window; the exact count is the rule again
    await anchorViewEndIn(page, '2026-W41');
    await viewButton(page).click();
    await expect(notesRow(page)).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(300);
    // on: the board lays out once, every mounted card with a note renders once, no other card
    const weeksBefore = await mountedWeeks(page);
    const cardsBefore = await mountedCards(page);
    await startWindow(page, 'an');
    await notesRow(page).click();
    await expect(lineIn(cardOf(page, NOTED))).toHaveCount(1);
    await frames(page);
    await page.waitForTimeout(400);
    const on = await stopWindow(page);
    expect(await mountedWeeks(page), 'anchored: the window keeps its rows').toBe(weeksBefore);
    expect(await mountedCards(page), 'and its cards').toEqual(cardsBefore);
    const noted = await boardLines(page).count();
    const mounted = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).count();
    test.info().annotations.push({ type: 'renders an', description: JSON.stringify({ on, noted, mounted }) });
    console.log(`renders on: ${JSON.stringify({ on, noted, mounted })}`);
    expect(noted, 'cards with a note are mounted').toBeGreaterThanOrEqual(3);
    expect(mounted, 'and more without').toBeGreaterThan(noted);
    expect(on.Board ?? 0, 'one new layout').toBe(1);
    expect(on.Card ?? 0, 'counter case: each card with a note once, none without').toBe(noted);
    expect(on.CardNoteLine ?? 0, 'each line once').toBe(noted);
    // off again: once more one layout, the same cards
    await startWindow(page, 'aus');
    await notesRow(page).click();
    await expect(boardLines(page)).toHaveCount(0);
    await frames(page);
    await page.waitForTimeout(400);
    const off = await stopWindow(page);
    console.log(`renders off: ${JSON.stringify({ off })}`);
    expect(await mountedWeeks(page), 'anchored: the window keeps its rows (off)').toBe(weeksBefore);
    expect(off.Board ?? 0, 'one new layout').toBe(1);
    expect(off.Card ?? 0, 'each card with a note once').toBe(noted);
    await notesRow(page).click();
    await expect(lineIn(cardOf(page, BOTH))).toHaveCount(1);
    await page.keyboard.press('Escape');
    // writing in a note with the line shown: the line renders (counter case), no card – its height stays
    await gotoReady(page, `/?item=${BOTH}&hud=1`);
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    const card = cardOf(page, BOTH);
    const h = (await boxOf(card)).height;
    await d.locator('[data-notetext]').click();
    await expect(d.getByRole('textbox', { name: 'Kurznotiz' })).toBeFocused();
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    await startWindow(page, 'tippen');
    await page.keyboard.type(' und nachfragen', { delay: 30 });
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedItem(page, BOTH))?.note).toBe(`${SHORT_NOTE} und nachfragen`);
    await expect.poll(async () => (await lineFace(lineIn(card))).text).toBe(`${SHORT_NOTE} und nachfragen`);
    await page.waitForTimeout(400);
    const typing = await stopWindow(page);
    console.log(`renders typing: ${JSON.stringify(typing)}`);
    expect(typing.CardNoteLine ?? 0, 'counter case: the line renders with its new text').toBeGreaterThan(0);
    expect(typing.Card ?? 0, 'no card').toBe(0);
    expect((await boxOf(card)).height).toBe(h);
  });
});

test.describe('r13-g32 Handy: Kurznotiz im Handy-Kasterl', { tag: ['@mobile', '@handy'] }, () => {
  const named = (page: Page, title: string) => page.locator(`[data-mpage="2026-W41"] [role="button"][aria-label^="${title}"]`).first();

  test('aus: keine Zeile, das Zeichen wie bisher', async ({ page }) => {
    await seed(page);
    const noted = named(page, 'Zum Amt');
    await noted.scrollIntoViewIfNeeded();
    await expect(noted).toBeVisible();
    await expect(page.locator('[data-cardnote]')).toHaveCount(0);
    await expect(signIn(noted)).toHaveCount(1);
  });

  test('an: eine Zeile unter dem Titel statt des Zeichens; nur Notiz so hoch wie mit Datum, Datum und Notiz eine Zeile mehr; nichts ragt hinaus', async ({ page }) => {
    await cardNotes(page, true);
    await seed(page);
    const noted = named(page, 'Zum Amt');
    await noted.scrollIntoViewIfNeeded();
    await expect(noted).toBeVisible();
    await expect(lineIn(noted)).toHaveCount(1);
    await expect(signIn(noted)).toHaveCount(0);
    await expect(lineIn(named(page, 'Zur Post'))).toHaveCount(0);
    await inside(lineIn(noted), noted);
    const face = await lineFace(lineIn(noted));
    expect(face.cut, 'abgeschnitten').toBe(true);
    expect(face.ellipsis).toBe('ellipsis');
    const h = {
      noted: (await boxOf(noted)).height,
      plain: (await boxOf(named(page, 'Zur Post'))).height,
      dated: (await boxOf(named(page, 'Zum Arzt'))).height,
      both: (await boxOf(named(page, 'Zur Bank'))).height,
    };
    const line = cardNoteLineHeight('comfortable');
    expect(Math.abs(h.noted - h.dated), `nur Notiz ${h.noted} = nur Datum ${h.dated}`).toBeLessThanOrEqual(1);
    expect(Math.abs(h.both - (h.dated + line)), `Datum und Notiz ${h.both} = Datum ${h.dated} + ${line}`).toBeLessThanOrEqual(1);
    const both = named(page, 'Zur Bank');
    await inside(lineIn(both), both);
    await inside(both.getByText('Mi', { exact: true }), both);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(page, noted, 'handy-zeile-an.png');
    await both.scrollIntoViewIfNeeded();
    await shot(page, both, 'handy-zeile-datum-an.png');
  });

  test('Einstellungen › Board am Handy (kein Menü „Ansicht“): an zeigt die Zeile im Handy-Board, Neuladen behält sie, aus wieder das Zeichen', async ({ page }) => {
    await seed(page);
    await gotoReady(page, '/settings');
    const on = settingsButton(page, true);
    await on.scrollIntoViewIfNeeded();
    await expect(settingsButton(page, false)).toHaveAttribute('aria-pressed', 'true');
    await on.click();
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => storedFlag(page, CARD_NOTES_FLAG)).toBe('1');
    // the row fits the phone: nothing sticks out sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const label = await boxOf(page.getByText(CARD_NOTES_LABEL, { exact: true }));
    const button = await boxOf(on);
    expect(button.height, 'touch target').toBeGreaterThanOrEqual(44);
    await shot(page, { x: 6, y: label.y - 4, width: 378, height: button.y + button.height - label.y + 8 }, 'handy-einstellungen-an.png');
    await page.getByRole('button', { name: 'Schließen' }).click();
    const noted = named(page, 'Zum Amt');
    await noted.scrollIntoViewIfNeeded();
    await expect(lineIn(noted)).toHaveCount(1);
    await expect(signIn(noted)).toHaveCount(0);
    // a reload keeps it
    await reloadReady(page);
    await named(page, 'Zum Amt').scrollIntoViewIfNeeded();
    await expect(lineIn(named(page, 'Zum Amt'))).toHaveCount(1);
    // off again
    await gotoReady(page, '/settings');
    await settingsButton(page, false).scrollIntoViewIfNeeded();
    await settingsButton(page, false).click();
    await expect.poll(() => storedFlag(page, CARD_NOTES_FLAG)).toBe('0');
    await gotoReady(page, '/');
    await named(page, 'Zum Amt').scrollIntoViewIfNeeded();
    await expect(signIn(named(page, 'Zum Amt'))).toHaveCount(1);
    await expect(page.locator('[data-cardnote]')).toHaveCount(0);
  });
});
