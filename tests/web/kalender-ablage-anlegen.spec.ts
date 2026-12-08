// Tasks and categories from the calendar's tray (r14-kr2, Auftrag runde14-1.0.2-teil-d Paket KR2 Abnahme (c) and (d), E57 Fassung 2;
// Robin N211 „da auf der Seitenansicht … möchte ich schon auch verschiedene Kategorien erstellen, wie bei Wochenboard“, N310: tasks in
// a column and categories, no new columns):
// - every column has its group, those without elements after the filled ones and without a count; „+ Aufgabe“ and „+ Kategorie“ stand
//   under its name without pointing or tapping first, readable, at the touch 44 px
// - one press on „+ Aufgabe“ creates one task in this column and the tray's week – filled and empty, beside the grid and in the
//   drawer; a swipe that begins on a button only scrolls
// - r14-kg2 (ME16, L-78 nach Robin N319 „Anlegen. Das ist eh dasselbe.“): „+ Kategorie“ puts a field with the focus and ✓ in place of
//   the line (24 / 44 px, the whole width, the elements under it move at most 1 px); Enter, ✓ or leaving it with a name makes the
//   category in this column with the toast „Kategorie „…“ in „…“ angelegt“; Esc or an empty name makes nothing; the same name (case
//   aside) makes none – „… gibt es schon“; at 12 „Höchstens 12 Kategorien je Spalte“; then it is chosen at an element; no way makes a
//   column. Überholt: „Kategorien …“ with the column's window beside the tray or as the sheet (r14-kr2, E57 (2)).
// - sixty elements: the buttons keep their place, a new element comes into view; hovering and opening render no chip and no calendar
// - sorting and dragging stay: an empty group is no place to sort in, a column that fills during a drag never ends it
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database; the seed's four columns stay (col-1 … col-4).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, mouseDrag, SEED_COLUMNS, test, touchDrag } from './fixtures';
import { expectNoStrayScroll } from './gestaltung';
import { loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

type Box = { x: number; y: number; width: number; height: number };
type Stored = { id: string; title: string; columnId: string; week?: string; date?: string; labelId?: string };
type StoredLabel = { id: string; name: string; columnId?: string };

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** Two in „Interessen/Projekte“, one in „Sport“; „Medizin“ and „Freunde und Unternehmungen“ have none without a day. */
const ITEMS = [
  item('aa-1', 'col-1', 'Steuer machen'),
  item('aa-2', 'col-1', 'Reifen wechseln'),
  item('aa-3', 'col-3', 'Laufschuhe kaufen'),
  item('aa-fri', 'col-2', 'Zahnarzt am Freitag', { date: '2026-10-09', start: '10:00', end: '11:00', kind: 'event' }),
];
const many = (count: number, columnIds: readonly string[]) => Array.from({ length: count }, (_, i) => item(`aa-m${i}`, columnIds[i % columnIds.length], `Liegengebliebenes ${i + 1}`));
const NAME: Record<string, string> = { 'col-1': SEED_COLUMNS[0], 'col-2': SEED_COLUMNS[1], 'col-3': SEED_COLUMNS[2], 'col-4': SEED_COLUMNS[3] };

const drawer = (page: Page) => page.locator(`${SCENE} [data-caldrawer]`);
const bar = (page: Page) => page.locator(`${SCENE} [data-calside="open"]`);
/** The shown tray: the open bar or the open drawer. */
const tray = (page: Page) => page.locator(`${SCENE} [data-calside="open"], ${SCENE} [data-caldrawer="open"]`);
const handle = (page: Page) => page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first();
const groups = (page: Page) => tray(page).locator('[data-traygroup]');
const group = (page: Page, columnId: string) => tray(page).locator(`[data-traygroup="${columnId}"]`);
const addTask = (page: Page, columnId: string) => group(page, columnId).getByRole('button', { name: `Aufgabe in ${NAME[columnId]} anlegen`, exact: true });
/** r14-kg2 (ME16): „+ Kategorie“ of a column's group. */
const openLabels = (page: Page, columnId: string) => group(page, columnId).getByRole('button', { name: `Kategorie in ${NAME[columnId]} anlegen`, exact: true });
/** The field that stands in place of the line while one writes (r14-kg2). */
const labelField = (page: Page, columnId: string) => tray(page).locator(`[data-traylabelfield="${columnId}"]`);
const word = (button: Locator) => button.locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first();
const partWindows = (page: Page) => page.getByRole('dialog', { name: /^(Fächer|Kategorien) · / });
const ids = (loc: Locator) => loc.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.traygroup));

const isTouch = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
async function press(page: Page, loc: Locator): Promise<void> {
  if (await isTouch(page)) await loc.tap();
  else await loc.click();
}

async function readStore<R>(page: Page, name: string): Promise<R[]> {
  return page.evaluate(
    (store) =>
      new Promise<R[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as R[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}
const items = (page: Page) => readStore<Stored>(page, 'items');
const stored = async (page: Page, id: string) => (await items(page)).find((i) => i.id === id);
const columnNames = async (page: Page) => (await readStore<{ name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order).map((c) => c.name);
const labelsOf = async (page: Page, columnId: string) => (await readStore<StoredLabel>(page, 'labels')).filter((l) => l.columnId === columnId).map((l) => l.name);

/** The scene: items replaced, labels cleared, then the calendar; the drawer opened where the tray does not stand beside. */
async function scene(page: Page, rows: object[] = ITEMS, path = '/calendar'): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (list) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = ['items', 'recurrences', 'recurrence_days', 'labels'];
          const tx = db.transaction(stores, 'readwrite');
          for (const s of stores) tx.objectStore(s).clear();
          for (const r of list) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    rows,
  );
  await gotoReady(page, path);
  await expect(page.locator(`${SCENE} [data-calhead], ${SCENE} [data-calheadinline]`).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(300);
  await showTray(page);
}

async function showTray(page: Page): Promise<void> {
  if ((await tray(page).count()) === 0) {
    await press(page, handle(page));
    await expect(drawer(page)).toHaveAttribute('data-caldrawer', 'open');
    await page.waitForTimeout(400);
  }
  await expect(groups(page).first()).toBeVisible();
}

/** Presses „+ Aufgabe“ of a column once and returns the one new item (created in this column and week, without a day). */
async function createIn(page: Page, columnId: string, week = W41): Promise<Stored> {
  const before = new Set((await items(page)).map((i) => i.id));
  const fresh = async () => (await items(page)).filter((i) => !before.has(i.id));
  await press(page, addTask(page, columnId));
  await expect.poll(async () => (await fresh()).length, { message: 'ein Druck legt genau eine Aufgabe an' }).toBe(1);
  await page.waitForTimeout(300);
  const made = await fresh();
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({ columnId, week });
  expect(made[0].date, 'ohne Tag: sie steht in der Ablage').toBeUndefined();
  return made[0];
}

/** The rectangle `inner` lies whole in `outer` (± 0.5 px). */
function inside(inner: Box, outer: Box): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
}

/** Two rectangles share more than half a pixel. */
function overlaps(a: Box, b: Box): boolean {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
}

/** The list's visible box (the scroll area the groups lie in). */
const listBox = (page: Page): Promise<Box> => boxOf(tray(page).locator('[data-scrollarea]').filter({ has: page.locator('[data-traygroup]') }).first());

/** Where the buttons stand under the column's name, flush with the group's left edge. */
async function expectHeads(page: Page): Promise<void> {
  const touch = await isTouch(page);
  expect(await ids(groups(page)), 'gefüllte Spalten zuerst, dann die leeren, je in Spaltenfolge').toEqual(['col-1', 'col-3', 'col-2', 'col-4']);
  for (const id of Object.keys(NAME)) {
    const g = group(page, id);
    const task = addTask(page, id);
    const labels = openLabels(page, id);
    for (const b of [task, labels]) {
      const label = (await b.getAttribute('aria-label')) ?? '';
      await b.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await expect(b, `${label}: ohne Zeigen sichtbar`).toBeVisible();
      // nothing on the way to the root hides it (before r14-kr2 its face had opacity 0 at rest)
      expect(await b.evaluate((el) => {
        let o = 1;
        for (let e: Element | null = el.firstElementChild; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return o;
      }), `${label}: deckend`).toBe(1);
      await expectLesbar(word(b), { name: label });
      if (touch) await expectTouchZiel(b, 44, { name: label });
    }
    const gb = await boxOf(g);
    const tb = await boxOf(task);
    const lb = await boxOf(labels);
    const name = await boxOf(g.getByText(NAME[id], { exact: true }));
    // R14-KR2-G3: at rest the plus stands under the swatch, its middle under the swatch's; only the face hangs out 4 px to the left
    expect(Math.abs(gb.x - tb.x - 4), 'die Fläche von „+ Aufgabe“ ragt 4 px hinaus').toBeLessThanOrEqual(0.5);
    const middle = (b: Box) => b.x + b.width / 2;
    const swatch = await boxOf(g.locator('div').filter({ hasNot: page.locator('*') }).first());
    expect(swatch.width, 'das Farbfeld der Spalte').toBe(8);
    expect(Math.abs(middle(await boxOf(task.locator('svg'))) - middle(swatch)), 'das „+“ unter der Mitte des Farbfelds').toBeLessThanOrEqual(0.5);
    expect(Math.abs((await boxOf(word(task))).x - name.x), 'das Wort „Aufgabe“ unter dem Namen der Spalte').toBeLessThanOrEqual(1);
    expect(lb.x, '„+ Kategorie“ rechts daneben').toBeGreaterThanOrEqual(tb.x + tb.width);
    expect(Math.abs(lb.y - tb.y), 'in einer Zeile').toBeLessThanOrEqual(0.5);
    expect(lb.x + lb.width, 'innerhalb der Ablage').toBeLessThanOrEqual(gb.x + gb.width + 0.5);
    expect(Math.round(tb.height), 'Zeilenhöhe Maus 24, Touch 44').toBe(touch ? 44 : 24);
    // what one sees of the buttons begins under the name; at the touch their target reaches 10 px up beside it (R14-KR2-G2)
    for (const b of [task, labels]) expect((await boxOf(b.locator('[data-focusface]'))).y, 'die sichtbare Fläche unter dem Namen').toBeGreaterThanOrEqual(name.y + name.height - 0.5);
    expect(name.y + name.height - tb.y, 'das Ziel ragt nur am Touch in die Namenszeile').toBeLessThanOrEqual(touch ? 10 : 0.5);
    const count = g.getByText(/^\d+$/);
    if ((await count.count()) > 0) for (const b of [tb, lb]) expect(overlaps(b, await boxOf(count.first())), 'nichts liegt über der Zahl').toBe(false);
    // the head over the line: 22 with the mouse, 24 at the touch – the group's first chip follows 6 px under the line
    if (name.height < 20) expect(Math.round(tb.y - gb.y), 'Kopf').toBe(touch ? 24 : 22);
    const chips = g.locator('[data-traychip]');
    if ((await chips.count()) > 0) expect(Math.abs((await boxOf(chips.first())).y - (tb.y + tb.height) - 6), '6 px bis zum ersten Element').toBeLessThanOrEqual(1);
  }
  // R14-KR2-G2: every name belongs to the buttons under it – nearer to them than to what stands over it, and the room over it is the
  // same after elements as after an empty column (at the touch, and to 4 px with the mouse)
  const rooms: number[] = [];
  const order = (await ids(groups(page))) as string[];
  for (const [i, id] of order.entries()) {
    const name = await boxOf(group(page, id).getByText(NAME[id], { exact: true }));
    const own = (await boxOf(word(addTask(page, id)))).y - (name.y + name.height);
    expect(own, 'die Knopfzeile nah am Namen').toBeLessThanOrEqual(touch ? 12 : 8);
    if (i === 0) continue;
    const before = group(page, order[i - 1]);
    const chips = before.locator('[data-traychip]');
    const above = (await chips.count()) > 0 ? await boxOf(chips.last()) : await boxOf(word(addTask(page, order[i - 1])));
    const room = name.y - (above.y + above.height);
    expect(room, `${NAME[id]}: näher an der eigenen Knopfzeile als an dem darüber`).toBeGreaterThanOrEqual(own + (touch ? 10 : 6));
    rooms.push(room);
  }
  expect(Math.max(...rooms) - Math.min(...rooms), `gleicher Abstand über jedem Namen (${rooms.join(', ')})`).toBeLessThanOrEqual(touch ? 1 : 4.5);
  // the count: two, one, and none at the empty columns
  await expect(group(page, 'col-1').getByText('2', { exact: true })).toBeVisible();
  await expect(group(page, 'col-3').getByText('1', { exact: true })).toBeVisible();
  for (const id of ['col-2', 'col-4']) await expect(group(page, id).getByText(/^\d+$/), 'eine leere Spalte ohne Zahl').toHaveCount(0);
}

test.describe('Ablage des Kalenders: „+ Aufgabe“ und „+ Kategorie“ je Spalte (E57, ME16)', { tag: ['@kalender'] }, () => {
  test('beide Knöpfe stehen bei jeder Spalte ohne Zeigen da, ganz lesbar; gefüllte vor leeren Spalten; der Filter lässt eine', { tag: ['@desktop', '@ipad', '@mobile'] }, async ({ page }) => {
    await scene(page);
    await expectHeads(page);
    await expectNoStrayScroll(tray(page), { what: 'Ablage' });
    // the filter: one column, filled or empty
    for (const [id, name] of [
      ['col-4', NAME['col-4']],
      ['col-1', NAME['col-1']],
    ]) {
      await press(page, page.locator(`${SCENE} [data-trayfilter]`).filter({ visible: true }).first());
      const row = page.getByRole('menuitemradio', { name: `Nur ${name}`, exact: true });
      await expect(row).toBeVisible();
      await page.waitForTimeout(350);
      await press(page, row);
      await expect.poll(() => ids(groups(page))).toEqual([id]);
    }
  });

  test('beide Knöpfe auch in der Ablage daneben am Touch (1180 × 820) und in der Schublade mit der Maus (1024 × 768)', { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
    await page.setViewportSize(test.info().project.name === 'ipad' ? { width: 1180, height: 820 } : { width: 1024, height: 768 });
    await scene(page);
    if (test.info().project.name === 'ipad') await expect(bar(page), 'die Ablage steht daneben').toHaveCount(1);
    else await expect(drawer(page)).toHaveAttribute('data-caldrawer', 'open');
    await expectHeads(page);
  });

  test('ein Druck auf „+ Aufgabe“ legt sofort an: gefüllte und leere Spalte, daneben und in der Schublade; der Titel ist offen', { tag: ['@desktop', '@ipad', '@mobile'] }, async ({ page }) => {
    const sizes = { desktop: [{ width: 1440, height: 900 }, { width: 1024, height: 768 }], ipad: [{ width: 1180, height: 820 }, { width: 820, height: 1180 }], mobile: [{ width: 390, height: 844 }] }[test.info().project.name as 'desktop' | 'ipad' | 'mobile'];
    for (const size of sizes) {
      await page.setViewportSize(size);
      for (const id of ['col-1', 'col-4']) {
        await scene(page);
        const made = await createIn(page, id);
        if (size.width < 768) {
          // the phone: the element's own page, as every way to create there
          await expect(page, 'die Seite des neuen Elements').toHaveURL(new RegExp(`/item/${made.id}`));
          continue;
        }
        const chip = group(page, id).locator(`[data-itemid="${made.id}"]`).first();
        await expect(chip, 'das neue Element steht in der Gruppe seiner Spalte').toBeVisible();
        expect(await page.evaluate(() => (document.activeElement as HTMLTextAreaElement | null)?.value), 'sein Titel ist offen').toBe('Neue Aufgabe');
        // an empty column joins the filled ones in the columns' order
        if (id === 'col-4') expect(await ids(groups(page))).toEqual(['col-1', 'col-3', 'col-4', 'col-2']);
      }
    }
  });

  test('ein Wisch, der auf einem der Knöpfe beginnt, scrollt die Liste und legt nichts an', { tag: ['@ipad', '@mobile'] }, async ({ page }) => {
    await scene(page, many(60, ['col-2', 'col-3']));
    const before = (await items(page)).length;
    const list = tray(page).locator('[data-scrollarea]').filter({ has: page.locator('[data-traygroup]') }).first();
    for (const b of [addTask(page, 'col-2'), openLabels(page, 'col-2')]) {
      await list.evaluate((el) => (el.scrollTop = 0));
      const at = await boxOf(b);
      const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
      await touchDrag(page, from, { x: from.x, y: from.y - 160 }, { steps: 12 });
      await expect.poll(() => list.evaluate((el) => el.scrollTop), { message: 'die Liste scrollt' }).toBeGreaterThan(40);
      await page.waitForTimeout(400);
      await expect(partWindows(page)).toHaveCount(0);
      await expect(labelField(page, 'col-2'), 'kein Feld geöffnet').toHaveCount(0);
      expect((await items(page)).length, 'nichts angelegt').toBe(before);
    }
  });

  test('„+ Aufgabe“ mit der Tastatur: Tab erreicht beide Knöpfe, Enter legt an', { tag: ['@desktop'] }, async ({ page }) => {
    await scene(page);
    await addTask(page, 'col-2').focus();
    await page.keyboard.press('Tab');
    await expect(openLabels(page, 'col-2')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(addTask(page, 'col-2')).toBeFocused();
    const before = (await items(page)).length;
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await items(page)).length).toBe(before + 1);
    expect((await items(page)).filter((i) => i.title === 'Neue Aufgabe').map((i) => [i.columnId, i.week])).toEqual([['col-2', W41]]);
  });

  // r14-kg2 (ME16; Robin N319 „Anlegen. Das ist eh dasselbe.“): the field in place of the line – no window, no sheet
  test('„+ Kategorie“: ein Feld statt der Zeile, volle Breite, 24 / 44 px; die Elemente darunter bleiben (± 1 px); Enter legt in dieser Spalte an, mit Meldung; keine neue Spalte', { tag: ['@desktop', '@ipad', '@mobile'] }, async ({ page }) => {
    const sizes = { desktop: [{ width: 1440, height: 900 }, { width: 1024, height: 768 }], ipad: [{ width: 1180, height: 820 }, { width: 820, height: 1180 }], mobile: [{ width: 390, height: 844 }] }[test.info().project.name as 'desktop' | 'ipad' | 'mobile'];
    for (const size of sizes) {
      const at = `${size.width} × ${size.height}`;
      await page.setViewportSize(size);
      await scene(page);
      const touch = await isTouch(page);
      const button = openLabels(page, 'col-1');
      const line = await boxOf(addTask(page, 'col-1'));
      const g = await boxOf(group(page, 'col-1'));
      const chips = () => group(page, 'col-1').locator('[data-traychip]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
      const before = await chips();
      await press(page, button);
      const field = labelField(page, 'col-1');
      await expect(field).toBeVisible();
      const box = field.getByRole('textbox', { name: 'Name der neuen Kategorie' });
      await expect(box, `${at}: der Fokus im Feld`).toBeFocused();
      await expect(field.getByRole('button', { name: 'Kategorie anlegen', exact: true }), `${at}: das Häkchen`).toBeVisible();
      await expect(partWindows(page), `${at}: kein Fenster`).toHaveCount(0);
      await expect(addTask(page, 'col-1'), `${at}: das Feld steht statt der Zeile`).toHaveCount(0);
      const f = await boxOf(field);
      expect(Math.round(f.height), `${at}: Höhe Maus 24, Touch 44`).toBe(touch ? 44 : 24);
      // Sammelrunde 1.1-M (R14-KG2-G2): the field on the content's edge – the group's left edge, as the swatch and the elements
      // (before at the line's edge, 4 px further out where the face of „+ Aufgabe“ hangs out); its visible face ends where the line
      // ends and is 24 high with a mouse, 34 at the touch (the line's own height below the name; before a 24-px sliver)
      const face = await field.locator('input').evaluate((el) => (el.parentElement!.firstElementChild as HTMLElement).getBoundingClientRect().toJSON() as DOMRect);
      expect(Math.round(face.height), `${at}: sichtbar Maus 24, Touch 34`).toBe(touch ? 34 : 24);
      expect(Math.abs(face.y + face.height - (line.y + line.height)), `${at}: an der Stelle der Zeile`).toBeLessThanOrEqual(1);
      expect(Math.abs(f.x - g.x), `${at}: von der linken Kante der Gruppe`).toBeLessThanOrEqual(1);
      expect(Math.abs(f.x + f.width - (g.x + g.width)), `${at}: bis zur rechten Kante der Gruppe`).toBeLessThanOrEqual(1);
      const after = await chips();
      expect(after.length).toBe(before.length);
      for (const [i, y] of after.entries()) expect(Math.abs(y - before[i]), `${at}: Element ${i + 1} bleibt stehen`).toBeLessThanOrEqual(1);
      if (touch) await expectTouchZiel(box, 44, { name: 'Feld „Name der neuen Kategorie“' });
      await box.fill('Vorsorge');
      await box.press('Enter');
      await expect.poll(() => labelsOf(page, 'col-1')).toEqual(['Vorsorge']);
      await expect(page.getByRole('alert').filter({ hasText: `Kategorie „Vorsorge“ in „${NAME['col-1']}“ angelegt` }), `${at}: die Meldung nennt Name und Spalte`).toBeVisible();
      await expect(page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).first()).toBeVisible();
      await expect(field, `${at}: das Feld ist wieder die Zeile`).toHaveCount(0);
      await expect(openLabels(page, 'col-1')).toBeVisible();
      if (!touch) await expect(openLabels(page, 'col-1'), `${at}: der Fokus ist wieder am Knopf`).toBeFocused();
      await expect(tray(page), 'die Ablage bleibt offen').toHaveCount(1);
      expect(await columnNames(page), 'keine neue Spalte').toEqual([...SEED_COLUMNS]);
    }
  });

  // r14-kg2 (ME16, requirement 10): the rules of the field at the element – Esc and an empty name make nothing, the same name (case aside)
  // makes no second, at 12 the limit; one undo entry each; leaving it with a name makes it
  test('Feld der Ablage: Esc und leer legen nichts an, gleicher Name keine zweite, bei 12 die Grenze; Verlassen mit Namen legt an, ein Rückgängig-Schritt', { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
    await scene(page);
    const open = async () => {
      await press(page, openLabels(page, 'col-4'));
      const box = labelField(page, 'col-4').getByRole('textbox');
      await expect(box).toBeFocused();
      return box;
    };
    // Esc: nothing, the line is back
    let box = await open();
    await box.fill('Weg damit');
    await page.keyboard.press('Escape');
    await expect(labelField(page, 'col-4')).toHaveCount(0);
    // an empty name and ✓: nothing
    box = await open();
    await press(page, labelField(page, 'col-4').getByRole('button', { name: 'Kategorie anlegen', exact: true }));
    await expect(labelField(page, 'col-4')).toHaveCount(0);
    expect(await labelsOf(page, 'col-4')).toEqual([]);
    // ✓ with a name makes it; the same name again (other case) makes no second and says so
    box = await open();
    await box.fill('Reise');
    await press(page, labelField(page, 'col-4').getByRole('button', { name: 'Kategorie anlegen', exact: true }));
    await expect.poll(() => labelsOf(page, 'col-4')).toEqual(['Reise']);
    box = await open();
    await box.fill('reise');
    await box.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Kategorie „Reise“ gibt es schon' })).toBeVisible();
    await page.waitForTimeout(300);
    expect(await labelsOf(page, 'col-4'), 'keine zweite „Reise“').toEqual(['Reise']);
    // leaving the field with a name (a press beside it) makes it too
    box = await open();
    await box.fill('Konzerte');
    await press(page, group(page, 'col-1').getByText(NAME['col-1'], { exact: true }));
    // the store lists them by id, not by their order: compared sorted
    await expect.poll(async () => (await labelsOf(page, 'col-4')).sort()).toEqual(['Konzerte', 'Reise']);
    // one undo entry each: Strg+Z takes „Konzerte“ back, „Reise“ stays
    if (!(await isTouch(page))) {
      await page.keyboard.press('Control+z');
      await expect.poll(() => labelsOf(page, 'col-4')).toEqual(['Reise']);
    }
    // 12: the limit in words, nothing more
    for (let n = (await labelsOf(page, 'col-4')).length; n < 12; n++) {
      box = await open();
      await box.fill(`K${n}`);
      await box.press('Enter');
      await expect.poll(async () => (await labelsOf(page, 'col-4')).length).toBe(n + 1);
    }
    box = await open();
    await box.fill('Dreizehn');
    await box.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Höchstens 12 Kategorien je Spalte' })).toBeVisible();
    expect((await labelsOf(page, 'col-4')).length).toBe(12);
    expect(await columnNames(page), 'keine neue Spalte').toEqual([...SEED_COLUMNS]);
  });

  test('eine Kategorie aus der Ablage ist danach am Element wählbar; Strg+Z nimmt sie zurück', { tag: ['@desktop'] }, async ({ page }) => {
    await scene(page);
    // r14-kg2 (ME16): made in the group's own field
    await openLabels(page, 'col-1').click();
    await expect(labelField(page, 'col-1').getByRole('textbox')).toBeFocused();
    await page.keyboard.type('Behörde');
    await page.keyboard.press('Enter');
    await expect.poll(() => labelsOf(page, 'col-1')).toEqual(['Behörde']);
    await expect(labelField(page, 'col-1')).toHaveCount(0);
    // at the element of the same group: its card offers the category at once
    await group(page, 'col-1').locator('[data-itemid="aa-1"]').first().click();
    const card = page.locator(`${SCENE} [data-detailcard="aa-1"]`);
    await card.getByRole('button', { name: 'Kategorie: Behörde', exact: true }).click();
    const [label] = (await readStore<StoredLabel>(page, 'labels')).filter((l) => l.columnId === 'col-1');
    await expect.poll(async () => (await stored(page, 'aa-1'))?.labelId).toBe(label.id);
    await expect(group(page, 'col-1').locator('[data-itemid="aa-1"] [data-label]').first(), 'das Element in der Ablage zeigt sie').toBeVisible();
    for (let i = 0; i < 3 && (await card.count()) > 0; i++) await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    // two steps back: the choice, then the category (one entry with its name)
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, 'aa-1'))?.labelId).toBeUndefined();
    for (let i = 0; i < 3 && (await labelsOf(page, 'col-1')).length > 0; i++) {
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(200);
    }
    expect(await labelsOf(page, 'col-1')).toEqual([]);
  });


  test('kein Knopf und keine Menüzeile der Ablage legt eine Spalte an (N310)', { tag: ['@desktop', '@mobile'] }, async ({ page }) => {
    await scene(page);
    const names = await tray(page).getByRole('button').evaluateAll((els) => els.map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.textContent ?? ''}`));
    expect(names.length).toBeGreaterThan(8);
    expect(names.filter((t) => /Spalte (anlegen|hinzufügen)|Neue Spalte|\+ ?Spalte/i.test(t)), 'kein Knopf').toEqual([]);
    await press(page, page.locator(`${SCENE} [data-trayfilter]`).filter({ visible: true }).first());
    const menu = page.getByRole('menu', { name: 'Ablage filtern' });
    await expect(menu).toBeVisible();
    const rows = await menu.locator('[role^="menuitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''));
    expect(rows.map((r) => r.replace(/\d+$/, '').trim())).toEqual(['Alle Spalten', ...SEED_COLUMNS.map((c) => `Nur ${c}`)]);
    await page.keyboard.press('Escape');
    expect(await columnNames(page)).toEqual([...SEED_COLUMNS]);
  });
});

test.describe('Ablage des Kalenders: viele Elemente (E57, N211)', { tag: ['@kalender'] }, () => {
  test('sechzig Elemente: Kopf und Knöpfe jeder Gruppe an ihrem Platz; ein neues Element kommt ins Bild – Ende einer langen Gruppe und leere Spalte', { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
    await scene(page, many(60, ['col-2', 'col-3']));
    for (const id of ['col-2', 'col-3', 'col-1', 'col-4']) {
      const g = await boxOf(group(page, id));
      const t = await boxOf(addTask(page, id));
      expect(Math.round(t.y - g.y), `${NAME[id]}: direkt unter dem Kopf`).toBe((await isTouch(page)) ? 24 : 22);
    }
    // the end of a group of thirty, pressed at its head
    const made = await createIn(page, 'col-2');
    const chip = () => group(page, 'col-2').locator(`[data-itemid="${made.id}"]`).first();
    await expect(chip()).toBeVisible();
    await expect.poll(async () => inside(await boxOf(chip()), await listBox(page)), { message: 'das neue Element steht ganz im Bild' }).toBe(true);
    // an empty column at the list's end: its group moves up to the filled ones, the list follows
    await scene(page, many(60, ['col-2', 'col-3']));
    await addTask(page, 'col-1').evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    const first = await createIn(page, 'col-1');
    const top = group(page, 'col-1').locator(`[data-itemid="${first.id}"]`).first();
    await expect(top).toBeVisible();
    await expect.poll(async () => inside(await boxOf(top), await listBox(page)), { message: 'das neue Element der leeren Spalte steht ganz im Bild' }).toBe(true);
    await expect.poll(async () => inside(await boxOf(addTask(page, 'col-1')), await listBox(page)), { message: 'mit dem Kopf seiner Gruppe' }).toBe(true);
  });

  // R14-KR2-B1: an empty column between two long ones – its group moves up between them, the list follows
  for (const [label, long] of [
    ['einzeilig', ''],
    ['zweizeilig', 'Arzttermine und Vorsorge für die ganze Familie'],
  ] as const) {
    test(`leere Spalte zwischen zwei langen, Name ${label}: nach dem Anlegen stehen Name, Knöpfe und das neue Element ganz in der Liste`, { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
      await scene(page, many(60, ['col-1', 'col-3']));
      if (long) {
        await page.evaluate(
          (text) =>
            new Promise<void>((resolve, reject) => {
              const req = indexedDB.open('boardy');
              req.onerror = () => reject(req.error);
              req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction('columns', 'readwrite');
                const store = tx.objectStore('columns');
                const get = store.get('col-2');
                get.onsuccess = () => store.put({ ...get.result, name: text });
                tx.oncomplete = () => {
                  db.close();
                  resolve();
                };
                tx.onerror = () => reject(tx.error);
              };
            }),
          long,
        );
        await gotoReady(page, '/calendar');
        await page.waitForTimeout(300);
        await showTray(page);
      }
      const name = long || NAME['col-2'];
      const g = group(page, 'col-2');
      const add = g.getByRole('button', { name: `Aufgabe in ${name} anlegen`, exact: true });
      await add.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      const known = new Set((await items(page)).map((i) => i.id));
      await press(page, add);
      await expect.poll(async () => (await items(page)).length).toBe(known.size + 1);
      const made = (await items(page)).find((i) => !known.has(i.id))!;
      expect(made.columnId).toBe('col-2');
      // R14-KR2-L2: the item stands in the database before the tray has drawn it – wait for the drawn order
      await expect.poll(async () => (await ids(groups(page))).slice(0, 3), { message: 'die Gruppe steht zwischen den langen' }).toEqual(['col-1', 'col-2', 'col-3']);
      const parts = { Name: g.getByText(name, { exact: true }), '„+ Aufgabe“': add, 'das neue Element': g.locator(`[data-itemid="${made.id}"]`).first() };
      for (const [what, part] of Object.entries(parts)) await expect.poll(async () => inside(await boxOf(part), await listBox(page)), { message: `${what} ganz in der Liste` }).toBe(true);
      if (long) expect((await boxOf(parts.Name)).height, 'der Name in zwei Zeilen').toBeGreaterThan(30);
    });
  }

  test('Render-Probe: Darüberfahren und das Feld öffnen und schließen rendern keinen Chip und nicht den Kalender; Gegenfall: anlegen', { tag: ['@desktop'] }, async ({ page }) => {
    await scene(page, many(60, ['col-2', 'col-3']), '/calendar?hud=1');
    const windowStart = (label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
    const windowStop = () => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    await page.waitForTimeout(400);
    const none = (r: Record<string, number>, what: string) => {
      test.info().annotations.push({ type: `renders ${what}`, description: JSON.stringify(r) });
      for (const name of ['Calendar', 'DayColumn', 'Block', 'TrayChip', 'TrayColumnGroup']) expect(r[name] ?? 0, `${what}: ${name}`).toBe(0);
    };
    expect(await windowStart('kr2-hover')).toBe(true);
    for (const b of [addTask(page, 'col-2'), openLabels(page, 'col-2')]) {
      await b.hover();
      await page.waitForTimeout(80);
    }
    await page.mouse.move(700, 450);
    await page.waitForTimeout(150);
    none(await windowStop(), 'Darüberfahren');
    // r14-kg2 (ME16): the field is the group's own state – opening and closing it renders the group, never a chip or the calendar
    expect(await windowStart('kg2-field')).toBe(true);
    await openLabels(page, 'col-2').click();
    await expect(labelField(page, 'col-2')).toBeVisible();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await expect(labelField(page, 'col-2')).toHaveCount(0);
    await page.waitForTimeout(200);
    const opened = await windowStop();
    test.info().annotations.push({ type: 'renders Feld', description: JSON.stringify(opened) });
    for (const name of ['Calendar', 'DayColumn', 'Block', 'TrayChip']) expect(opened[name] ?? 0, `Feld: ${name}`).toBe(0);
    expect(opened.TrayColumnGroup ?? 0, 'die Gruppe rendert für ihr Feld').toBeGreaterThanOrEqual(2);
    // counter case in the same run: creating renders the calendar, the group and its chip
    expect(await windowStart('kr2-create')).toBe(true);
    await addTask(page, 'col-2').click();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
    await page.waitForTimeout(300);
    const made = await windowStop();
    for (const name of ['Calendar', 'TrayChip', 'TrayColumnGroup']) expect(made[name] ?? 0, `Gegenfall: ${name}`).toBeGreaterThanOrEqual(1);
  });
});

test.describe('Ablage des Kalenders: Ziehen neben leeren Spalten', { tag: ['@kalender', '@desktop'] }, () => {
  test('über einer leeren Spalte bleibt ein Element an seinem Platz; losgelassen ändert sich nichts', async ({ page }) => {
    await scene(page);
    const before = await items(page);
    const chip = await boxOf(group(page, 'col-3').locator('[data-itemid="aa-3"]').first());
    const empty = await boxOf(group(page, 'col-4'));
    let label = '';
    await mouseDrag(page, { x: chip.x + 40, y: chip.y + chip.height / 2 }, { x: empty.x + 60, y: empty.y + 30 }, {
      steps: 24,
      during: async () => {
        await page.waitForTimeout(200);
        label = await page.evaluate(() => [...document.querySelectorAll('[data-dragghost]')].map((e) => e.textContent ?? '').join(' '));
      },
    });
    await page.waitForTimeout(500);
    expect(label, 'keine Sortierstelle').not.toContain('Hier einsortieren');
    expect(await items(page)).toEqual(before);
    expect(await ids(groups(page))).toEqual(['col-1', 'col-3', 'col-2', 'col-4']);
  });

  test('ein Element aus der Ablage über den Rand in die nächste Woche gezogen: die Spalten davor füllen und leeren sich, der Zug läuft weiter und legt ab', async ({ page }) => {
    // this week: „Sport“ alone has an element; next week the columns before it have some
    await scene(page, [item('zz-s', 'col-3', 'Laufschuhe kaufen'), ...[1, 2, 3].map((k) => item(`zz-n${k}`, k === 2 ? 'col-2' : 'col-1', `Nächste Woche ${k}`, { week: W42 }))]);
    expect(await ids(groups(page))).toEqual(['col-3', 'col-1', 'col-2', 'col-4']);
    const chip = await boxOf(group(page, 'col-3').locator('[data-itemid="zz-s"]').first());
    const grid = await boxOf(page.locator(`${SCENE} [data-calpage="current"]`).last());
    const from = { x: chip.x + 40, y: chip.y + chip.height / 2 };
    const glide = async (a: { x: number; y: number }, b: { x: number; y: number }, steps: number) => {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
        await page.waitForTimeout(16);
      }
    };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const mid = { x: grid.x + grid.width / 2, y: grid.y + 200 };
    const edge = { x: grid.x + grid.width - 6, y: grid.y + 200 };
    await glide(from, mid, 16);
    await glide(mid, edge, 16);
    // resting in the right edge zone pages to the next week; the source stays in the filled list
    await expect.poll(() => ids(groups(page)), { message: 'die nächste Woche: die Spalten davor sind jetzt gefüllt', timeout: 8000 }).toEqual(['col-1', 'col-2', 'col-3', 'col-4']);
    await glide(edge, mid, 16);
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect.poll(async () => (await stored(page, 'zz-s'))?.date, { message: 'abgelegt auf einem Tag der nächsten Woche' }).toMatch(/^2026-10-1[2-8]$/);
    expect((await stored(page, 'zz-s'))?.week).toBe(W42);
  });
});

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['iPad hoch 820', ['@ipad']],
  ['Handy 390', ['@mobile']],
] as const) {
  test.describe(`Ablage im Profil „voll“, ${label}`, { tag: [...tags, '@kalender'] }, () => {
    test('Name jeder Spalte und beide Knöpfe ganz (expectLesbar), am Touch jedes Ziel mindestens 44 px, nichts scrollt seitlich', async ({ page }) => {
      await loadFullProfile(page);
      await page.goto('/calendar');
      await expect(page.locator(`${SCENE} [data-calhead], ${SCENE} [data-calheadinline]`).first()).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(400);
      await showTray(page);
      const touch = await isTouch(page);
      const all = await groups(page).all();
      expect(all.length, 'alle acht Spalten').toBe(8);
      for (const g of all) {
        for (const b of await g.locator('[data-trayaction]').all()) {
          await b.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
          const name = (await b.getAttribute('aria-label')) ?? '';
          await expectLesbar(word(b), { name });
          if (touch) await expectTouchZiel(b, 44, { name });
        }
        const gb = await boxOf(g);
        const [task, labels] = [await boxOf(g.locator('[data-trayaction="task"]')), await boxOf(g.locator('[data-trayaction="label"]'))];
        expect(Math.abs(task.y - labels.y), 'beide Knöpfe in einer Zeile').toBeLessThanOrEqual(0.5);
        expect(labels.x + labels.width).toBeLessThanOrEqual(gb.x + gb.width + 0.5);
      }
      await expectNoStrayScroll(tray(page), { what: 'Ablage „voll“' });
      // r14-kg2 (ME16): the field of a column, whole in view and in its group (the drawer and the bar)
      const first = groups(page).first().locator('[data-trayaction="label"]');
      const id = (await groups(page).first().getAttribute('data-traygroup')) ?? '';
      await first.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await press(page, first);
      const field = labelField(page, id);
      await expect(field).toBeVisible();
      const w = await boxOf(field);
      const vp = page.viewportSize()!;
      expect(inside(w, { x: 0, y: 0, width: vp.width, height: vp.height }), 'das Feld ganz im Bild').toBe(true);
      // Sammelrunde 1.1-M (R14-KG2-G2): on the content's edge – the group's left edge, as the swatch and the elements (before 4 px
      // further out, where the face of „+ Aufgabe“ hangs out); at the touch its face fills the line's own 34 px (before 24)
      const gb = await boxOf(groups(page).first());
      expect(inside(w, gb), 'das Feld in seiner Gruppe').toBe(true);
      expect(Math.abs(w.x - gb.x), `das Feld beginnt an der Kante der Gruppe (${w.x} / ${gb.x})`).toBeLessThanOrEqual(0.5);
      const face = await field.locator('input').evaluate((el) => (el.parentElement!.firstElementChild as HTMLElement).getBoundingClientRect().height);
      expect(Math.round(face), 'die sichtbare Höhe des Felds').toBe(touch ? 34 : 24);
      await expectNoStrayScroll(tray(page), { what: 'Ablage „voll“ mit Feld' });
      await page.keyboard.press('Escape');
    });
  });
}
