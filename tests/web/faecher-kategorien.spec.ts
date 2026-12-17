// Fächer und Kategorien getrennt, Vorschlag „Prioritäten“ (Paket r13-fk1, Auftrag runde13-feinschliff Paket FK1; N159 V519:
//
// V520, N161 V525; FK1-E1 to FK1-E5).
// - The row under the heads (FK1-E1): two halves per column, „Fächer“ and „Kategorien“, each ≥ 28 px (mouse) / 44 px (touch), texts
//   readable or only the symbol with its name; the row lies over the board (cards stay where they were, ± 1 px); switching the mode
//   renders the board, its rows and cards no more than before (render counter with counter-check).
// - The windows (FK1-E2): each half opens its own window („Fächer · Sport“ without „+ Kategorie“, „Kategorien · Sport“ without „+ Fach“),
//   one at a time; Esc closes it and the focus goes back to its half.
// - The suggestion „Prioritäten“ (FK1-E3, FK1-E4): open by itself in a column without categories; „Übernehmen“ makes Hoch, Mittel,
//   Niedrig with the shades 9, 6, 2 in one undo entry (one Strg+Z takes all three); 2 and 5 levels; shut with a reason at 10
//   categories; none where „Hoch“ exists.
// - „+ Kategorie“ always in view (FK1-E5, V525, R13-G22-B2): in each window size of the Abnahme, with 0, 4, 11 and 12 categories and
//   the picture open – in view without scrolling and hit at its middle, 44 px at the touch, usable up to 11, at 12 shut with the
//   reason; „+ Fach“ likewise with the four pictures of the kinds open.
// - The settings: from 768 px both parts side by side under the row, two headings of the same rank; below 768 px two triggers per
//   column, each opening a sheet with a fixed head (title, „+ …“, „Schließen“) that shows only its part; Esc closes it, the focus
//   goes back to its trigger. Readability and touch targets at 820 and 390 (tests/web/lesbarkeit.ts).

import * as path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, installRenderCounter, readRenderCount, scrimArmed, startRenderCount, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const COLUMN = 'Sport';
// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);
const toast = (page: Page) => page.getByRole('alert');
type Part = 'slots' | 'labels';
const WORD: Record<Part, string> = { slots: 'Fächer', labels: 'Kategorien' };
const partButton = (page: Page, part: Part, name = COLUMN) => page.locator(SCENE).getByRole('button', { name: `${WORD[part]} von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page, part: Part) => page.getByRole('dialog', { name: new RegExp(`^${WORD[part]} · `) });
const addLabel = (scope: Page | Locator) => scope.getByRole('button', { name: /^Kategorie anlegen/ });
/** The open windows of the parts (RN-Web's modal around a window is a dialog over the viewport too – only the named ones). */
const partWindows = (page: Page) => page.getByRole('dialog', { name: /^(Fächer|Kategorien) · / });
async function centerOfBox(locator: Locator): Promise<[number, number]> {
  const b = await boxOf(locator);
  return [b.x + b.width / 2, b.y + b.height / 2];
}
const SHOTS = process.env.APP_SHOTS;

interface StoredLabel {
  id: string;
  name: string;
  icon: string;
  columnId?: string;
  order: number;
  shade?: number;
  createdAt: number;
  updatedAt: number;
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

/** Replaces the labels of the database by `records` and puts `columns` (the app reads them on its next start). */
async function writeStore(page: Page, { labels, columns }: { labels?: object[]; columns?: object[] }): Promise<void> {
  await page.evaluate(
    ({ labels, columns }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['labels', 'columns'], 'readwrite');
          if (labels) {
            tx.objectStore('labels').clear();
            for (const l of labels) tx.objectStore('labels').put(l);
          }
          for (const c of columns ?? []) tx.objectStore('columns').put(c);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { labels, columns },
  );
}

interface StoredColumn {
  id: string;
  name: string;
  order: number;
  slots?: { id: string; label: string; weekday?: number }[];
  slotMode?: string;
}

async function column(page: Page, name = COLUMN): Promise<StoredColumn> {
  const c = (await readStore<StoredColumn>(page, 'columns')).find((x) => x.name === name);
  expect(c, `column ${name}`).toBeTruthy();
  return c!;
}

const ICONS = ['star', 'heart', 'bookmark', 'zap', 'briefcase', 'house', 'user', 'users', 'phone', 'mail', 'book-open', 'dumbbell'];
/** `n` labels of column `columnId` („K1“ …), each a symbol of its own. */
function labelsFor(columnId: string, n: number, names?: readonly string[]): StoredLabel[] {
  const at = Date.now();
  return Array.from({ length: n }, (_, i) => ({ id: `fk1-${columnId}-${i}`, name: names?.[i] ?? `K${i + 1}`, icon: ICONS[i % ICONS.length], columnId, order: i, createdAt: at + i, updatedAt: at + i }));
}

/** The labels of the column `name` (stored), in their order. */
async function storedLabels(page: Page, name = COLUMN): Promise<StoredLabel[]> {
  const id = (await column(page, name)).id;
  return (await readStore<StoredLabel>(page, 'labels')).filter((l) => l.columnId === id).sort((a, b) => a.order - b.order);
}

/** The board in the edit mode (the heads glide in at the touch: measure after the mode settled). */
async function enterMode(page: Page, act: (l: Locator) => Promise<void>): Promise<void> {
  // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts it (the helper presses as the pointer does)
  void act;
  await spaltenBearbeitenUmschalten(page);
  await expect(editButton(page)).toHaveAccessibleName('Fertig');
  await page.waitForTimeout(450);
}

/** `el` lies wholly in the viewport and its middle hits it (nothing over it), without any scrolling. Empty = holds. */
async function outOfView(locator: Locator): Promise<string[]> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const out: string[] = [];
    if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) out.push(`at ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} of ${window.innerWidth}×${window.innerHeight}`);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !el.contains(hit)) out.push('covered at its middle');
    return out;
  });
}

/** Frames for `ms` (rAF), so a mode's fade settles without a timer as the measure. */
async function framesFor(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => new Promise<void>((resolve) => {
    const end = performance.now() + t;
    const step = () => (performance.now() >= end ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), ms);
}

async function shot(page: Page, locator: Locator, name: string, pad = 8): Promise<void> {
  if (!SHOTS) return;
  const b = await boxOf(locator);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${scheme}.png`), clip: { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + 2 * pad, height: b.height + 2 * pad } });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

/**
 * The row of the mode with four columns: Sport with five compartments and three categories, the others without – each column has
 * exactly two halves, each the target size, its text readable (or only its symbol with a name); the cards stay where they were.
 */
async function rowHalves(page: Page, touch: boolean): Promise<void> {
  const act = (l: Locator) => (touch ? l.tap() : l.click());
  await gotoReady(page, '/');
  const sport = await column(page);
  await writeStore(page, { labels: labelsFor(sport.id, 3), columns: [{ ...sport, slots: ['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((d, i) => ({ id: `wd-${i + 1}`, label: d, weekday: i + 1 })), slotMode: 'weekdays' }] });
  await gotoReady(page, '/');
  const cards = () =>
    page.evaluate((scene) => {
      const out: Record<string, number[]> = {};
      for (const el of document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)) {
        const r = el.getBoundingClientRect();
        if (r.bottom > 0 && r.top < innerHeight && r.width > 0) out[el.getAttribute('data-itemid') ?? ''] = [r.left, r.top, r.width, r.height];
      }
      return out;
    }, SCENE);
  const before = await cards();
  await enterMode(page, act);
  const columns = (await readStore<StoredColumn>(page, 'columns')).sort((a, b) => a.order - b.order);
  const min = touch ? 44 : 28;
  for (const c of columns) {
    const cell = page.locator(`${SCENE} [data-headslots="${c.id}"]`);
    const halves = cell.getByRole('button');
    await expect(halves, `${c.name}: two halves`).toHaveCount(2);
    expect(await halves.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual([`Fächer von „${c.name}“ bearbeiten`, `Kategorien von „${c.name}“ bearbeiten`]);
    for (const part of ['slots', 'labels'] as const) {
      const half = cell.locator(`[data-headpart="${part}"]`);
      const b = await boxOf(half);
      expect(Math.min(b.width, b.height), `${c.name} ${part}: a ${min}-px target`).toBeGreaterThanOrEqual(min);
      await expect(half).toHaveAttribute('aria-haspopup', 'dialog');
      const text = half.locator('div[dir="auto"]');
      // a half with words: readable and whole; a half with only its symbol says its name to assistive tech
      if ((await text.count()) > 0) for (const t of await text.all()) await expectLesbar(t, { name: `${c.name} ${part}` });
      else await expect(half).toHaveAccessibleName(`${WORD[part]} von „${c.name}“ bearbeiten`);
    }
    expect((await boxOf(cell)).height, 'row height').toBe(touch ? 44 : 32);
  }
  // the KW column names the row
  await expect(page.locator(`${SCENE} [data-slotsrowlabel]`)).toBeVisible();
  // L-78 with r14-gl3 Teil E (DS-1; before: „nothing moved under the row, it lies over the board“, W24): the board moves down by
  // the row's height so the first week is no longer covered – every card straight down by exactly that much, none sideways
  const after = await cards();
  const room = (await boxOf(page.locator(`${SCENE} [data-headroom]`))).height;
  expect(room, 'the room as high as the row').toBeCloseTo(touch ? 44 : 32, 0);
  expect(Object.keys(before).length, 'cards in view').toBeGreaterThan(4);
  const bottom = page.viewportSize()!.height;
  for (const [id, b] of Object.entries(before)) {
    if (b[1] + room >= bottom - 1) continue; // pushed below the window's bottom edge
    expect(after[id], id).toBeTruthy();
    expect(Math.abs(after[id][0] - b[0]) + Math.abs(after[id][1] - b[1] - room), `${id} moved other than down by the row`).toBeLessThanOrEqual(1);
  }
  await shot(page, page.locator(`${SCENE} [data-slotsrow]`), `zeile-${touch ? 'touch' : 'maus'}-${page.viewportSize()!.width}`, 0);
}

/**
 * V525 (FK1-E5, R13-G22-B2): „+ Kategorie“ in the window (or the phone's sheet) with 0, 4, 11 and 12 categories and the picture open –
 * in view without scrolling, hit at its middle, 44 px at the touch; up to 11 it adds one, at 12 it is shut and says why. Then „+ Fach“
 * in the window of the compartments of „Eigene“ with the four pictures of the kinds open.
 */
async function addAlwaysInView(page: Page, opts: { touch: boolean; sheet?: boolean }): Promise<void> {
  const act = (l: Locator) => (opts.touch ? l.tap() : l.click());
  const where = opts.sheet ? '/settings' : '/';
  await gotoReady(page, '/');
  const sport = await column(page);
  const open = async (part: Part) => {
    if (opts.sheet) await act(page.getByRole('button', { name: `${WORD[part]} von „${COLUMN}“ bearbeiten`, exact: true }));
    else {
      await enterMode(page, act);
      await act(partButton(page, part));
    }
    const d = dialogOf(page, part);
    await expect(d).toBeVisible();
    return d;
  };
  for (const n of [0, 4, 11, 12]) {
    await writeStore(page, { labels: labelsFor(sport.id, n) });
    await gotoReady(page, where);
    const dialog = await open('labels');
    await act(dialog.getByRole('button', { name: 'Wie funktionieren Kategorien?', exact: true }));
    await expect(dialog.getByRole('button', { name: 'Bild ausblenden', exact: true })).toBeVisible();
    await framesFor(page, 300);
    const add = addLabel(dialog);
    await expect.poll(() => outOfView(add), `${n} categories: „+ Kategorie“ in view`).toEqual([]);
    if (opts.touch) await expectTouchZiel(add, 44, { name: `+ Kategorie (${n})` });
    if (n < 12) {
      await expect(add).toHaveAccessibleName('Kategorie anlegen');
      await act(add);
      await expect(toast(page).first()).toContainText('Kategorie angelegt');
      await expect.poll(async () => (await storedLabels(page)).length).toBe(n + 1);
    } else {
      await expect(add).toBeDisabled();
      await expect(add).toHaveAccessibleName('Kategorie anlegen – Höchstens 12 Kategorien je Spalte');
      await expect(dialog.getByText('Höchstens 12 Kategorien je Spalte', { exact: true })).toBeVisible();
    }
    if (n === 12) await shot(page, dialog, `plus-kategorie-12-${page.viewportSize()!.width}x${page.viewportSize()!.height}${opts.sheet ? '-blatt' : ''}`, 4);
  }
  // „+ Fach“: „Eigene“ with three compartments, the four pictures of the kinds open
  await writeStore(page, { labels: [], columns: [{ ...sport, slots: [{ id: 'f1', label: 'Uni' }, { id: 'f2', label: 'Arbeit' }, { id: 'f3', label: 'Haus' }], slotMode: 'free' }] });
  await gotoReady(page, where);
  const slots = await open('slots');
  await expect(slots.getByRole('button', { name: /^Kategorie anlegen/ })).toHaveCount(0);
  await act(slots.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true }));
  await expect(page.locator('[data-kindloop]')).toHaveCount(4);
  await framesFor(page, 300);
  const addSlot = slots.getByRole('button', { name: 'Fach anlegen', exact: true });
  await expect.poll(() => outOfView(addSlot), '„+ Fach“ in view').toEqual([]);
  if (opts.touch) await expectTouchZiel(addSlot, 44, { name: '+ Fach' });
  // R13-FK1-B2: the head is one row as the categories' – „+ Fach“ at its natural width (before: the window's whole width), the link
  // at the row's end on the same line
  const plus = await boxOf(addSlot);
  const hide = await boxOf(slots.getByRole('button', { name: 'Bilder ausblenden', exact: true }));
  expect(plus.width, '„+ Fach“ at its natural width').toBeLessThan(150);
  expect(Math.abs(plus.y + plus.height / 2 - (hide.y + hide.height / 2)), 'the link in the same row').toBeLessThanOrEqual(2);
  expect(hide.x, 'the link at the row’s end').toBeGreaterThan(plus.x + plus.width);
  await shot(page, slots, `fenster-faecher-${page.viewportSize()!.width}x${page.viewportSize()!.height}${opts.sheet ? '-blatt' : ''}`, 4);
  await act(addSlot);
  await expect.poll(async () => (await column(page)).slots?.length).toBe(4);
}

test.describe('r13-fk1 · Zeile, Fenster und Vorschlag, Maus 1440', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  test('Zeile: je Spalte zwei Hälften „Fächer“ und „Kategorien“, je mindestens 28 px, Texte lesbar; die Kasterl bleiben, wo sie waren', async ({ page }) => {
    await rowHalves(page, false);
    // the halves say what the column has: Sport its five compartments and its three categories' symbols
    const sport = await column(page);
    await expect(page.locator(`${SCENE} [data-headslots="${sport.id}"] [data-headpart="slots"]`)).toHaveText('Fächer · 5');
    await expect(page.locator(`${SCENE} [data-headslots="${sport.id}"] [data-headpart="labels"] svg`)).toHaveCount(4);
    // R13-FK1-B3: a column without either – each half names its part (until the Nachbesserung both said „Anlegen“)
    const medizin = await column(page, 'Medizin');
    // r14-kg2 (ME17, L-78 nach N319): the plus is the app's sign before the word (an svg beside the half's own symbol), no typed „+“
    await expect(page.locator(`${SCENE} [data-headslots="${medizin.id}"] [data-headpart="slots"]`)).toHaveText('Fächer');
    await expect(page.locator(`${SCENE} [data-headslots="${medizin.id}"] [data-headpart="labels"]`)).toHaveText('Kategorien');
    await expect(page.locator(`${SCENE} [data-headslots="${medizin.id}"] [data-headpart="slots"] svg`)).toHaveCount(2);
    await expect(page.locator(`${SCENE} [data-slotsrowlabel]`)).toHaveText('FÄCHER · KATEGORIEN');
    await expectLesbar(page.locator(`${SCENE} [data-slotsrowlabel] div[dir="auto"]`), {
      name: 'KW-Spalte',
      ausnahme: { pruefung: 'breite', grund: 'Name der Zeile in zwei Zeilen „FÄCHER ·“ und „KATEGORIEN“ in der KW-Spalte, kein Fließtext; jedes Wort ganz' },
    });
  });

  test('Fenster: jede Hälfte öffnet ihr eigenes Fenster, nie beide; Esc schließt, der Fokus geht an die Hälfte zurück', async ({ page }) => {
    await gotoReady(page, '/');
    await enterMode(page, (l) => l.click());
    const slots = dialogOf(page, 'slots');
    const labels = dialogOf(page, 'labels');
    await partButton(page, 'slots').click();
    await expect(slots).toHaveAccessibleName(`Fächer · ${COLUMN}`);
    await expect(slots.getByText(`Fächer · ${COLUMN}`, { exact: true })).toBeVisible();
    await expect(addLabel(slots), 'no categories in the window of the compartments').toHaveCount(0);
    await expect(slots.getByRole('radiogroup', { name: 'FÄCHER', exact: true })).toBeVisible();
    // one window (RN-Web's modal around it is a dialog too – the named ones count)
    await expect(partWindows(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(slots).toHaveCount(0);
    await expect(partButton(page, 'slots'), 'the focus is back on its half').toBeFocused();
    // keyboard: Tab from „Fächer“ reaches „Kategorien“ of the same column (dot → name → X → Fächer → Kategorien)
    await page.keyboard.press('Tab');
    await expect(partButton(page, 'labels')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(labels).toHaveAccessibleName(`Kategorien · ${COLUMN}`);
    await expect(labels.getByRole('button', { name: 'Fach anlegen' }), 'no compartments in the window of the categories').toHaveCount(0);
    await expect(labels.getByRole('radiogroup')).toHaveCount(0);
    await expect(addLabel(labels), 'the first focus: „+ Kategorie“').toBeFocused();
    await expect(partWindows(page)).toHaveCount(1);
    await shot(page, labels, 'fenster-kategorien-leer', 4);
    await page.keyboard.press('Escape');
    await expect(labels).toHaveCount(0);
    await expect(partButton(page, 'labels')).toBeFocused();
    await expect(editButton(page), 'the mode stays').toHaveAccessibleName('Fertig');
    // with the mouse: while a window is open the other half lies under its scrim – a press there closes the window and opens none
    await partButton(page, 'labels').click();
    await expect(labels).toBeVisible();
    await scrimArmed(page);
    const [cx, cy] = await centerOfBox(partButton(page, 'slots'));
    await page.mouse.click(cx, cy);
    await expect(partWindows(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(partWindows(page), 'the press opened no second window').toHaveCount(0);
  });

  test('Vorschlag „Prioritäten“: ohne Kategorien von selbst offen; „Übernehmen“ legt Hoch, Mittel, Niedrig mit 9, 6, 2 an; einmal Strg+Z nimmt alle drei; nach dem Neuladen gleich', async ({ page }) => {
    await gotoReady(page, '/');
    await enterMode(page, (l) => l.click());
    await partButton(page, 'labels').click();
    const dialog = dialogOf(page, 'labels');
    const suggestion = dialog.locator('[data-prioritysuggestion="open"]');
    await expect(suggestion, 'open without a click').toBeVisible();
    await expect(suggestion).toContainText('Vorschlag: Prioritäten');
    for (const name of ['Hoch', 'Mittel', 'Niedrig']) await expect(suggestion.getByText(name, { exact: true })).toBeVisible();
    // r14-fm2 (DURCHSICHT §3 „Neu gefunden“, requirement 4): each name carries the category's own sign – its shade with the flag
    // inside, corner 2, as in chips and menus – never an empty square with a dark edge that reads like a box to tick
    const tiles = await suggestion.locator('[data-shadetile]').evaluateAll((els) =>
      els.map((e) => ({ radius: getComputedStyle(e).borderTopLeftRadius, size: Math.round(e.getBoundingClientRect().width), sign: e.querySelectorAll('svg').length, fill: getComputedStyle(e).backgroundColor })),
    );
    expect(tiles, JSON.stringify(tiles)).toHaveLength(3);
    for (const t of tiles) {
      expect(t.radius, 'a colour square: corner 2').toBe('2px');
      expect(t.size, 'the size of the category`s tile').toBe(18);
      expect(t.sign, 'the flag inside: not an empty box').toBe(1);
    }
    expect(new Set(tiles.map((t) => t.fill)).size, 'three shades').toBe(3);
    // right under „+ Kategorie“
    const add = await boxOf(addLabel(dialog));
    const s = await boxOf(suggestion);
    expect(s.y, 'under „+ Kategorie“').toBeGreaterThanOrEqual(add.y + add.height);
    expect(s.y - (add.y + add.height), 'right under it').toBeLessThanOrEqual(12);
    await suggestion.getByRole('button', { name: 'Prioritäten übernehmen', exact: true }).click();
    await expect(toast(page).first()).toContainText('3 Kategorien angelegt');
    await expect.poll(async () => (await storedLabels(page)).map((l) => [l.name, l.icon, l.shade])).toEqual([
      ['Hoch', 'flag', 9],
      ['Mittel', 'flag', 6],
      ['Niedrig', 'flag', 2],
    ]);
    // the suggestion goes (its names are taken), the focus to „+ Kategorie“
    await expect(dialog.locator('[data-prioritysuggestion]')).toHaveCount(0);
    await expect(addLabel(dialog)).toBeFocused();
    await expect(dialog.getByRole('textbox', { name: 'Name der Kategorie „Hoch“' })).toBeVisible();
    await shot(page, dialog, 'fenster-kategorien-prioritaeten', 4);
    // one undo entry: one Strg+Z takes all three
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedLabels(page)).length).toBe(0);
    await gotoReady(page, '/');
    expect(await storedLabels(page), 'after the reload: still none').toEqual([]);
  });

  test('Vorschlag: 2 und 5 Stufen; bei 10 Kategorien „Übernehmen“ für 3 gesperrt mit Grund, für 2 frei; mit „Hoch“ kein Vorschlag', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await column(page);
    const take = async (levels: number, expected: string[]) => {
      await writeStore(page, { labels: [] });
      await gotoReady(page, '/');
      await enterMode(page, (l) => l.click());
      await partButton(page, 'labels').click();
      const dialog = dialogOf(page, 'labels');
      const suggestion = dialog.locator('[data-prioritysuggestion="open"]');
      const more = suggestion.getByRole('button', { name: 'Eine Stufe mehr' });
      const less = suggestion.getByRole('button', { name: 'Eine Stufe weniger' });
      while (Number(await suggestion.locator('[data-prioritylevels]').textContent()) !== levels) await (levels > 3 ? more : less).click();
      await expect(levels === 5 ? more : less, 'the end of the levels: shut').toBeDisabled();
      await suggestion.getByRole('button', { name: 'Prioritäten übernehmen', exact: true }).click();
      await expect.poll(async () => (await storedLabels(page)).map((l) => l.name)).toEqual(expected);
    };
    await take(2, ['Hoch', 'Niedrig']);
    expect((await storedLabels(page)).map((l) => l.shade)).toEqual([9, 2]);
    await take(5, ['Dringend', 'Hoch', 'Mittel', 'Niedrig', 'Irgendwann']);
    expect((await storedLabels(page)).map((l) => l.shade)).toEqual([9, 7, 6, 4, 2]);
    // ten categories: a line under „+ Kategorie“ that opens the suggestion; „Übernehmen“ for 3 shut with the reason, for 2 free
    await writeStore(page, { labels: labelsFor(sport.id, 10) });
    await gotoReady(page, '/');
    await enterMode(page, (l) => l.click());
    await partButton(page, 'labels').click();
    const dialog = dialogOf(page, 'labels');
    const line = dialog.locator('[data-prioritysuggestion="line"]');
    await expect(line).toBeVisible();
    await line.getByRole('button', { name: /^Vorschlag: Prioritäten/ }).click();
    const suggestion = dialog.locator('[data-prioritysuggestion="open"]');
    const takeButton = suggestion.getByRole('button', { name: /^Prioritäten übernehmen/ });
    await expect(takeButton).toBeDisabled();
    await expect(takeButton).toHaveAccessibleName('Prioritäten übernehmen – Nur noch 2 frei · Höchstens 12 Kategorien je Spalte');
    await expect(suggestion.getByText('Nur noch 2 frei · Höchstens 12 Kategorien je Spalte', { exact: true })).toBeVisible();
    await suggestion.getByRole('button', { name: 'Eine Stufe weniger' }).click();
    await expect(takeButton).toBeEnabled();
    await shot(page, dialog, 'fenster-kategorien-zehn', 4);
    // a column with „Hoch“: no suggestion
    await writeStore(page, { labels: labelsFor(sport.id, 1, ['Hoch']) });
    await gotoReady(page, '/');
    await enterMode(page, (l) => l.click());
    await partButton(page, 'labels').click();
    await expect(dialogOf(page, 'labels').getByRole('textbox', { name: 'Name der Kategorie „Hoch“' })).toBeVisible();
    await expect(dialogOf(page, 'labels').locator('[data-prioritysuggestion]')).toHaveCount(0);
  });

  test('Render-Probe: Ein- und Ausschalten des Modus rendert Board, Zeilen und Kasterl nicht mehr als vorher; die Köpfe und ihre Hälften rendern (Gegenfall)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'HeadCell', 'HeadSlotsButton']);
    await gotoReady(page, '/');
    await startRenderCount(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await framesFor(page, 400);
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveCount(0);
    await framesFor(page, 400);
    const n = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders-modus', description: JSON.stringify(n) });
    expect(n.HeadCell, 'counter-check: the heads render').toBeGreaterThan(0);
    // the cells mount with the mode and go with it – no render of a mounted cell on the way
    expect(n.HeadSlotsButton, 'the row’s cells: no render beyond their mount').toBe(0);
    // r12-p12 (r13-kb1): 0 for the board, its rows and cards before r13-fk1
    expect(n.Board, 'the board: no more than before').toBe(0);
    expect(n.WeekRowImpl + n.CardImpl, 'rows and cards: no more than before').toBe(0);
  });

  test('Einstellungen ab 768 px: Fächer und Kategorien nebeneinander, zwei Überschriften derselben Ebene auf einer Höhe; „+ Kategorie“ und „+ Fach“ oben über ihrer Liste', { tag: ['@einstellungen'] }, async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: `Fächer und Kategorien von „${COLUMN}“ bearbeiten`, exact: true }).click();
    const slots = page.locator('[data-columnpart="slots"]');
    const labels = page.locator('[data-columnpart="labels"]');
    const hSlots = slots.getByText('FÄCHER', { exact: true });
    const hLabels = labels.getByText('KATEGORIEN', { exact: true });
    await expect(hSlots).toBeVisible();
    await expect(hLabels).toBeVisible();
    const style = (l: Locator) => l.evaluate((el) => { const cs = getComputedStyle(el); return [cs.fontSize, cs.fontWeight, cs.fontFamily, cs.letterSpacing, cs.textTransform]; });
    expect(await style(hLabels), 'the same rank').toEqual(await style(hSlots));
    const a = await boxOf(slots);
    const b = await boxOf(labels);
    expect(b.x, 'side by side').toBeGreaterThanOrEqual(a.x + a.width);
    expect(Math.abs(b.y - a.y), 'side by side: the same top').toBeLessThanOrEqual(1);
    // R13-FK1-B4: the question of the introduction stands under the heading „Fächer“ (before: above it) – both headings at one height
    await expect(page.locator('[data-slotkindsintro]'), 'the column without compartments asks').toBeVisible();
    expect(Math.abs((await boxOf(hSlots)).y - (await boxOf(hLabels)).y), 'the two headings at one height').toBeLessThanOrEqual(1);
    expect((await boxOf(page.locator('[data-slotkindsintro]'))).y, 'the question under the heading').toBeGreaterThan((await boxOf(hSlots)).y);
    // „+ Kategorie“ on top of its section: right under the heading, above the hint of an empty list
    const add = await boxOf(addLabel(labels));
    expect(add.y).toBeGreaterThan((await boxOf(hLabels)).y);
    expect(add.y).toBeLessThan((await boxOf(labels.getByText(/^Noch keine Kategorien\./))).y);
    await shot(page, page.locator('[data-columnpart="slots"]').locator('..'), 'einstellungen-1440', 6);
    // R13-FK1-B4: „+ Fach“ above its list as „+ Kategorie“ (before: at the list's end), „Alle entfernen“ at the list's end
    const sport = await column(page);
    await writeStore(page, { columns: [{ ...sport, slots: [{ id: 'f1', label: 'Uni' }, { id: 'f2', label: 'Arbeit' }, { id: 'f3', label: 'Haus' }], slotMode: 'free' }] });
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: `Fächer und Kategorien von „${COLUMN}“ bearbeiten`, exact: true }).click();
    const addSlot = await boxOf(slots.getByRole('button', { name: 'Fach anlegen', exact: true }));
    const first = await boxOf(slots.getByRole('textbox', { name: 'Name des Fachs „Uni“' }));
    const lastField = await boxOf(slots.getByRole('textbox', { name: 'Name des Fachs „Haus“' }));
    expect(addSlot.y + addSlot.height, '„+ Fach“ above the list').toBeLessThanOrEqual(first.y);
    expect(addSlot.y, '„+ Fach“ under the cards of the kinds').toBeGreaterThan((await boxOf(slots.getByRole('radiogroup'))).y);
    expect((await boxOf(slots.getByRole('button', { name: 'Alle Fächer entfernen', exact: true }))).y, '„Alle entfernen“ at the list’s end').toBeGreaterThanOrEqual(lastField.y + lastField.height);
    await shot(page, page.locator('[data-columnpart="slots"]').locator('..'), 'einstellungen-eigene-1440', 6);
  });
});

test.describe('r13-fk1 · „+ Kategorie“ im Bild, Maus 1440 × 900', { tag: ['@desktop', '@faecher'] }, () => {
  test('V525: mit 0, 4, 11 und 12 Kategorien und offenem Bild „+ Kategorie“ ohne Scrollen im Bild; „+ Fach“ mit den vier Bildern', async ({ page }) => {
    await addAlwaysInView(page, { touch: false });
  });
});

test.describe('r13-fk1 · „+ Kategorie“ im Bild, Maus 1440 × 760', { tag: ['@desktop', '@faecher'] }, () => {
  test.use({ viewport: { width: 1440, height: 760 } });
  test('V525: mit 0, 4, 11 und 12 Kategorien und offenem Bild „+ Kategorie“ ohne Scrollen im Bild; „+ Fach“ mit den vier Bildern', async ({ page }) => {
    await addAlwaysInView(page, { touch: false });
  });
});

test.describe('r13-fk1 · Touch 1024 × 768 (iPad quer)', { tag: ['@tablet', '@faecher', '@spalten'] }, () => {
  test.use({ hasTouch: true });
  test('Zeile: je Spalte zwei Hälften, je 44 px, Texte lesbar', async ({ page }) => {
    await rowHalves(page, true);
    // R13-FK1-B3: the 108-px halves – Sport the number of its compartments and its three symbols; without either „+ Fächer“ beside
    // „Anlegen“ („+ Kategorien“ does not fit whole)
    const sport = await column(page);
    await expect(page.locator(`${SCENE} [data-headslots="${sport.id}"] [data-headpart="slots"]`)).toHaveText('5');
    await expect(page.locator(`${SCENE} [data-headslots="${sport.id}"] [data-headpart="labels"] svg`)).toHaveCount(4);
    const medizin = await column(page, 'Medizin');
    // r14-kg2 (ME17): „+ Fächer“ with the plus as a sign
    await expect(page.locator(`${SCENE} [data-headslots="${medizin.id}"] [data-headpart="slots"]`)).toHaveText('Fächer');
    await expect(page.locator(`${SCENE} [data-headslots="${medizin.id}"] [data-headpart="labels"]`)).toHaveText('Anlegen');
  });
  test('V525: mit 0, 4, 11 und 12 Kategorien und offenem Bild „+ Kategorie“ ohne Scrollen im Bild; „+ Fach“ mit den vier Bildern', async ({ page }) => {
    await addAlwaysInView(page, { touch: true });
  });
});

test.describe('r13-fk1 · iPad hoch 820 × 1180', { tag: ['@ipad', '@faecher', '@spalten'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });
  // R13-FK1-B3 (L-78): before „beide Hälften nur mit Symbol und Namen“ – the halves showed no state on the iPad upright.
  // r14-ks (E21, L-78): the touch columns are at least 208 px – at 820 three whole columns of 241 px, halves of 121 px (measured):
  // the state with its word („Fächer · 5“, the three symbols), „+ Fächer“ and „Anlegen“ as at the tablet (überholt: the narrow form
  // „5“, „3“, „+“ of the halves below 100 px, at the touch no longer reached)
  test('Zeile: Spalten zu 241 px – jede Hälfte mit ihrem Stand oder „+“, je 44 px; die KW-Spalte zeigt die zwei Symbole', async ({ page }) => {
    await rowHalves(page, true);
    const sport = await column(page);
    const medizin = await column(page, 'Medizin');
    await expect(page.locator(`${SCENE} [data-headslots="${sport.id}"] [data-headpart="labels"] svg`), 'Sport: its three symbols and the half’s own').toHaveCount(4);
    for (const [c, part, text] of [
      [sport, 'slots', 'Fächer · 5'],
      [sport, 'labels', ''],
      // r14-kg2 (ME17): „+ Fächer“ with the plus as a sign
      [medizin, 'slots', 'Fächer'],
      [medizin, 'labels', 'Anlegen'],
    ] as const) {
      const half = page.locator(`${SCENE} [data-headslots="${c.id}"] [data-headpart="${part}"]`);
      await expect(half, `${c.name} ${part}`).toHaveText(text);
      await expect(half).toHaveAccessibleName(`${WORD[part]} von „${c.name}“ bearbeiten`);
      await expectTouchZiel(half, 44, { name: `${WORD[part]} (${c.name})` });
    }
    await expect(page.locator(`${SCENE} [data-slotsrowlabel] svg`)).toHaveCount(2);
  });
  test('V525 und Lesbarkeit: „+ Kategorie“ im Bild mit 0, 4, 11 und 12 Kategorien; der Vorschlag lesbar, seine Knöpfe 44 px', async ({ page }) => {
    await addAlwaysInView(page, { touch: true });
    await writeStore(page, { labels: [] });
    await gotoReady(page, '/');
    await enterMode(page, (l) => l.tap());
    await partButton(page, 'labels').tap();
    const suggestion = dialogOf(page, 'labels').locator('[data-prioritysuggestion="open"]');
    await expect(suggestion).toBeVisible();
    await expectLesbar(suggestion.getByText('Vorschlag: Prioritäten', { exact: true }), { name: 'Titel des Vorschlags' });
    for (const name of ['Eine Stufe mehr', 'Eine Stufe weniger', 'Prioritäten übernehmen']) await expectTouchZiel(suggestion.getByRole('button', { name, exact: true }), 44, { name });
  });
});

test.describe('r13-fk1 · Spalten-Manager am Handy 390 × 844', { tag: ['@mobile', '@faecher', '@spalten', '@einstellungen'] }, () => {
  test('je Spalte zwei Auslöser derselben Ebene; ihre Blätter „Fächer“ und „Kategorien“ zeigen nur ihren Teil; Esc und „Schließen“ schließen, der Fokus geht an den Auslöser', async ({ page }) => {
    await gotoReady(page, '/settings');
    const trigger = (part: Part) => page.getByRole('button', { name: `${WORD[part]} von „${COLUMN}“ bearbeiten`, exact: true });
    // the column's row in view (the measuring helper never scrolls)
    await trigger('slots').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const a = await boxOf(trigger('slots'));
    const b = await boxOf(trigger('labels'));
    expect([a.width, a.height], 'the same rank: the same size').toEqual([b.width, b.height]);
    expect(Math.abs(a.y - b.y), 'side by side in the row').toBeLessThanOrEqual(1);
    for (const part of ['slots', 'labels'] as const) await expectTouchZiel(trigger(part), 44, { name: `Auslöser ${WORD[part]}` });
    await expect(page.getByRole('button', { name: `Fächer und Kategorien von „${COLUMN}“ bearbeiten` })).toHaveCount(0);
    // „Fächer“: its sheet shows only the compartments
    await trigger('slots').tap();
    const slots = dialogOf(page, 'slots');
    await expect(slots).toHaveAccessibleName(`Fächer · ${COLUMN}`);
    await expect(page.locator('[data-partsheet]')).toHaveCount(1);
    await expect(slots.getByRole('radiogroup', { name: 'FÄCHER', exact: true })).toBeVisible();
    await expect(addLabel(slots)).toHaveCount(0);
    const sheet = await boxOf(slots);
    expect(sheet.x, 'a sheet over the width').toBeLessThanOrEqual(8);
    expect(sheet.x + sheet.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 8);
    expect(sheet.y + sheet.height, 'at the bottom edge').toBeGreaterThanOrEqual(page.viewportSize()!.height - 9);
    await page.keyboard.press('Escape');
    await expect(slots).toHaveCount(0);
    await expect(trigger('slots'), 'the focus back on its trigger').toBeFocused();
    // „Kategorien“: its sheet shows only the categories, with „Schließen“ in its head
    await trigger('labels').tap();
    const labels = dialogOf(page, 'labels');
    await expect(labels).toHaveAccessibleName(`Kategorien · ${COLUMN}`);
    await expect(labels.getByRole('radiogroup')).toHaveCount(0);
    await expect(labels.getByRole('button', { name: 'Fach anlegen' })).toHaveCount(0);
    const close = labels.getByRole('button', { name: `Kategorien von „${COLUMN}“ schließen`, exact: true });
    await expectTouchZiel(close, 44, { name: 'Schließen' });
    await expectTouchZiel(addLabel(labels), 44, { name: '+ Kategorie' });
    await expectLesbar(labels.getByText(/^Noch keine Kategorien\./), { name: 'Hinweis ohne Kategorien' });
    await expectLesbar(labels.locator('[data-prioritysuggestion="open"]').getByText('Vorschlag: Prioritäten', { exact: true }), { name: 'Vorschlag' });
    for (const name of ['Eine Stufe mehr', 'Eine Stufe weniger', 'Prioritäten übernehmen']) await expectTouchZiel(labels.getByRole('button', { name, exact: true }), 44, { name });
    await shot(page, labels, 'blatt-kategorien-390', 0);
    await close.tap();
    await expect(labels).toHaveCount(0);
    await expect(trigger('labels')).toBeFocused();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1), 'no sideways scroll').toBe(true);
  });
  test('V525: im Blatt „+ Kategorie“ ohne Scrollen im Bild mit 0, 4, 11 und 12 Kategorien und offenem Bild; „+ Fach“ mit den vier Bildern', async ({ page }) => {
    await addAlwaysInView(page, { touch: true, sheet: true });
  });
});

test.describe('r13-fk1 · Spalten-Manager am Handy 390 × 640', { tag: ['@mobile', '@faecher'] }, () => {
  test.use({ viewport: { width: 390, height: 640 } });
  test('V525: im niedrigen Blatt „+ Kategorie“ ohne Scrollen im Bild mit 0, 4, 11 und 12 Kategorien und offenem Bild; „+ Fach“ mit den vier Bildern', async ({ page }) => {
    await addAlwaysInView(page, { touch: true, sheet: true });
  });
});
