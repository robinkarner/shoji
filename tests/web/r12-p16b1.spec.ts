// r12c/p16b1 (Auftrag runde12-los-c, Paket 16b Anf. 1, 2, 4 and 6; Robin N001 „mehrere files sogar pro aufgabe attachted …
// zwischen den aufgaben verteilt oder ausgewählt“; Konzept §15 „Kasterl mit Dokumenten zeigen eine kleine Büroklammer mit Zahl“):
// - 1440 with the mouse: two documents on one task (chips, the paperclip „2“ on the card), „Aus Dateien“ hangs one of them on a
//   second task too (n:m, no copy); the chip menu: order by arrows, rename in place, „Lösen“ and „Löschen“ (with the question and
//   its number) each undone, „In Dateien öffnen“;
// - renders (criterion (b)): linking a document – the first one on a dated task (P16B1-B1) and a second one – renders exactly the
//   card of that task, never the board, its rows or cells (render window of the Perf-HUD, the card's render is the counter case);
// - a press on a chip right after typing in the title line switches (P16B1-B2), with the mouse and with a finger at 820 touch (a
//   swipe across a chip does not); the chips are the tabs of the editor (P16B1-B5);
// - 820 touch: a long press on a chip opens „An Aufgabe hängen …“; 390: the paperclip on the phone card.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, expectAddress, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const chipsRow = (page: Page): Locator => details(page).locator('[data-docchips="ready"]');
const tabs = (page: Page): Locator => details(page).getByRole('tab');
const docField = (page: Page): Locator => details(page).getByRole('textbox', { name: 'Dokument' });
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const toast = (page: Page): Locator => page.getByRole('alert');
const menuItem = (page: Page, name: string): Locator => page.getByRole('menuitem', { name });
const picker = (page: Page): Locator => page.locator('[data-docpicker]');

interface StoredItem {
  id: string;
  title: string;
  week: string;
  date?: string;
  doneAt?: number;
}
interface StoredLink {
  itemId: string;
  documentId: string;
  sort: number;
}
interface StoredDoc {
  id: string;
  title: string;
  markdown: string;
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
const storedLinks = (page: Page) => readStore<StoredLink>(page, 'item_documents');
const storedDocs = (page: Page) => readStore<StoredDoc>(page, 'documents');

/** Tasks of the current week (KW 41) with a date and without a document, open (their cards stand in the first rows). */
async function plainTasks(page: Page, n: number): Promise<StoredItem[]> {
  const [items, links] = await Promise.all([readStore<StoredItem>(page, 'items'), storedLinks(page)]);
  const linked = new Set(links.map((l) => l.itemId));
  const out = items.filter((i) => i.week === '2026-W41' && !!i.date && !i.doneAt && !linked.has(i.id)).slice(0, n);
  expect(out.length, 'seed tasks without documents in KW 41').toBe(n);
  return out;
}

/**
 * The details of a task, opened over the address (no title edit in the card); waits for the document section (after the glide;
 * r13-g10: a task without documents has no chip row).
 */
async function openDetails(page: Page, itemId: string, query = ''): Promise<void> {
  await gotoReady(page, `/?item=${itemId}${query}`);
  await expect(details(page).locator('[data-docsection="ready"]')).toBeVisible();
}

/** „Neues Dokument“ in the details (r13-g10: the symbol beside the heading), type a line, Esc (saves, reading). */
async function newDocument(page: Page, text: string): Promise<void> {
  await details(page).getByRole('button', { name: 'Neues Dokument' }).click();
  await expect(docField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
  await expect(tabs(page).filter({ hasText: text })).toHaveCount(1);
}

/** A task of the current week with one document, made through its details (the seed links none in KW 41). */
async function taskWithDocument(page: Page, text = 'Notizen zur Aufgabe'): Promise<{ item: StoredItem; documentId: string }> {
  const [item] = await plainTasks(page, 1);
  await openDetails(page, item.id, page.url().includes('hud=1') ? '&hud=1' : '');
  await newDocument(page, text);
  const doc = (await storedDocs(page)).find((d) => d.markdown.includes(text));
  expect(doc, 'the new document is stored').toBeTruthy();
  return { item, documentId: doc!.id };
}

const tabNames = (page: Page) => tabs(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

test.describe('r12c/p16b1: mehrere Dokumente je Aufgabe bei 1440 (Maus)', { tag: ['@desktop', '@dokument', '@details'] }, () => {
  test('zwei Dokumente an einer Aufgabe: Chips, Büroklammer „2“; „Aus Dateien“ hängt eines an eine zweite Aufgabe (n:m)', async ({ page }) => {
    await gotoReady(page, '/');
    const [a, b] = await plainTasks(page, 2);
    await openDetails(page, a.id);
    // without documents: no chip row, the two symbols beside the heading (r13-g10, G10-E1; before: the labelled chips)
    await expect(details(page).locator('[data-docchips]')).toHaveCount(0);
    await expect(details(page).getByRole('button', { name: 'Vorhandenes Dokument …' })).toBeVisible();
    await expect(tabs(page)).toHaveCount(0);
    await newDocument(page, 'Packliste Herbst');
    await newDocument(page, 'Route Hochschwab');
    await expect.poll(() => tabNames(page)).toEqual(['Dokument: Packliste Herbst', 'Dokument: Route Hochschwab']);
    // the new one is the active chip, its text below
    await expect(details(page).getByRole('tab', { name: 'Dokument: Route Hochschwab' })).toHaveAttribute('aria-selected', 'true');
    await expect(details(page).getByText('Route Hochschwab').last()).toBeVisible();
    // a press shows the other one
    await details(page).getByRole('tab', { name: 'Dokument: Packliste Herbst' }).click();
    await expect(details(page).getByRole('tab', { name: 'Dokument: Packliste Herbst' })).toHaveAttribute('aria-selected', 'true');
    // the paperclip with „2“ in the card's meta line; the card names its documents
    await card(page, a.id).scrollIntoViewIfNeeded();
    await expect(card(page, a.id).locator('[data-docclip="2"]')).toBeVisible();
    await expect(card(page, a.id)).toHaveAttribute('aria-label', /, 2 Dokumente/);
    const route = (await storedDocs(page)).find((d) => d.markdown.includes('Route Hochschwab'))!;

    // a second task: „Aus Dateien“ – search, tick, done
    await openDetails(page, b.id);
    await details(page).getByRole('button', { name: 'Vorhandenes Dokument …' }).click();
    await expect(picker(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Dokument suchen' })).toBeFocused();
    await page.keyboard.type('Hochschwab');
    const row = picker(page).locator(`[data-pickdoc="${route.id}"]`);
    await expect(row).toBeVisible();
    await row.click();
    await expect(row).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Dokument angehängt');
    await picker(page).getByRole('button', { name: 'Fertig' }).click();
    await expect(picker(page)).toHaveCount(0);
    await expect(tabs(page)).toHaveCount(1);
    await expect(details(page).getByRole('tab', { name: 'Dokument: Route Hochschwab' })).toBeVisible();
    // n:m – the same document on both tasks, no copy
    const links = (await storedLinks(page)).filter((l) => l.documentId === route.id).map((l) => l.itemId).sort();
    expect(links).toEqual([a.id, b.id].sort());
    expect((await storedDocs(page)).filter((d) => d.markdown.includes('Route Hochschwab'))).toHaveLength(1);
    await card(page, b.id).scrollIntoViewIfNeeded();
    await expect(card(page, b.id).locator('[data-docclip="1"]')).toBeVisible();
    await expect(card(page, a.id).locator('[data-docclip="2"]')).toBeVisible();
  });

  test('Chip-Menü: Reihenfolge, Umbenennen, Lösen und Löschen (mit Rückfrage und Zahl) je mit Rückgängig, In Dateien öffnen', async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await plainTasks(page, 1);
    await openDetails(page, a.id);
    await newDocument(page, 'Erstes Blatt');
    await newDocument(page, 'Zweites Blatt');
    const menu = (title: string) => details(page).getByRole('button', { name: `Menü: ${title}` });

    // order by arrows: the active (second) one to the left
    await menu('Zweites Blatt').click();
    await expect(menuItem(page, 'Nach rechts')).toBeDisabled();
    await menuItem(page, 'Nach links').click();
    await expect.poll(() => tabNames(page)).toEqual(['Dokument: Zweites Blatt', 'Dokument: Erstes Blatt']);
    await expect(toast(page)).toContainText('Dokumente umsortiert');

    // rename in place
    await menu('Zweites Blatt').click();
    await menuItem(page, 'Umbenennen').click();
    const field = details(page).getByRole('textbox', { name: 'Dokument umbenennen' });
    await expect(field).toBeFocused();
    await field.fill('Wegbeschreibung');
    await field.press('Enter');
    await expect(details(page).getByRole('tab', { name: 'Dokument: Wegbeschreibung' })).toBeVisible();

    // „Lösen“: off this task, back with undo
    await menu('Wegbeschreibung').click();
    await menuItem(page, 'Lösen – das Dokument bleibt unter „Markdown“').click();
    await expect(tabs(page)).toHaveCount(1);
    await expect(toast(page)).toContainText('Dokument abgehängt');
    await expect(card(page, a.id).locator('[data-docclip="1"]')).toBeVisible();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(tabs(page)).toHaveCount(2);
    await expect(card(page, a.id).locator('[data-docclip="2"]')).toBeVisible();

    // „Löschen“: the one deletion rule – it hangs on this task, so it asks and counts
    await details(page).getByRole('tab', { name: 'Dokument: Wegbeschreibung' }).click();
    await menu('Wegbeschreibung').click();
    await menuItem(page, 'Löschen').click();
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('Hängt an 1 Aufgabe – trotzdem löschen?');
    await ask.getByRole('button', { name: 'Löschen' }).click();
    await expect(tabs(page)).toHaveCount(1);
    await expect(toast(page)).toContainText('Dokument gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(tabs(page)).toHaveCount(2);
    const doc = (await storedDocs(page)).find((d) => d.title === 'Wegbeschreibung');
    expect(doc, 'the document is back').toBeTruthy();

    // „In Dateien öffnen“: the view „Editor & Dateien“ with the document
    await details(page).getByRole('tab', { name: 'Dokument: Wegbeschreibung' }).click();
    await menu('Wegbeschreibung').click();
    await menuItem(page, 'In Markdown öffnen').click();
    await expectAddress(page, `/dateien?doc=${doc!.id}`);
    await expect(page.locator(`${SCENE} [data-pane]`)).toHaveAttribute('data-pane', doc!.id);
  });

  test('ein Druck auf einen Chip wechselt auch gleich nach dem Tippen in der Titelzeile, obwohl das Speichern ihn verschiebt (P16B1-B2); Reiter und Panel', async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await plainTasks(page, 1);
    await openDetails(page, a.id);
    await newDocument(page, 'Alpha');
    await newDocument(page, 'Beta');
    const alpha = details(page).getByRole('tab', { name: 'Dokument: Alpha', exact: true });
    const beta = details(page).getByRole('tab', { name: 'Dokument: Beta' });
    await alpha.click();
    await expect(alpha).toHaveAttribute('aria-selected', 'true');
    // P16B1-B5: the tab list holds the chips (and the active chip's own „⋯“), never „+“ or „Aus Dateien …“; the editor is the
    // tab panel, named by the active chip
    const list = details(page).getByRole('tablist', { name: 'Dokumente' });
    await expect(list.getByRole('tab')).toHaveCount(2);
    await expect(list.getByRole('button', { name: 'Neues Dokument' })).toHaveCount(0);
    await expect(list.getByRole('button', { name: 'Vorhandenes Dokument …' })).toHaveCount(0);
    await expect(details(page).getByRole('tabpanel', { name: 'Dokument: Alpha' })).toHaveCount(1);
    // typing at the end of the first line (the title); r13-g10: no switch – a click into the read text writes
    await details(page).locator('[data-readcard="shown"]').click();
    await expect(docField(page)).toBeFocused();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('End');
    await page.keyboard.type(' mehr');
    const at = await boxOf(beta);
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    // the press took the focus from the editor, which saved: the first chip carries the longer title, the second moved right –
    // the release no longer lands on it (before: the click was lost, „Alpha mehr“ stayed active)
    await expect(details(page).getByRole('tab', { name: 'Dokument: Alpha mehr' })).toBeVisible();
    await expect.poll(async () => (await boxOf(beta)).x).toBeGreaterThan(at.x + 4);
    await page.mouse.up();
    await expect(beta).toHaveAttribute('aria-selected', 'true');
    await expect(details(page).getByRole('tab', { name: 'Dokument: Alpha mehr' })).toHaveAttribute('aria-selected', 'false');
    await expect(details(page).getByRole('tabpanel', { name: 'Dokument: Beta' })).toHaveCount(1);
    await expect.poll(async () => (await storedDocs(page)).some((d) => d.markdown.startsWith('Alpha mehr'))).toBe(true);
  });

  test('die Chip-Reihe steht beim Öffnen in der Höhe ihres Platzhalters: kein Sprung, wenn die Chips nach dem Gleiten kommen; ohne Dokument keine Reihe', async ({ page }) => {
    await gotoReady(page, '/');
    const [item] = await plainTasks(page, 1);
    // r13-g10 (requirement 3): a task without documents has no row in any frame of the opening – its number stands in the first
    const record = () =>
      page.evaluate(() => {
        const w = window as unknown as { __rows: { state: string; h: number }[]; __rowsOn: boolean };
        w.__rows = [];
        w.__rowsOn = true;
        const tick = () => {
          if (!w.__rowsOn) return;
          const p = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
          const row = p?.querySelector('[data-docchips]');
          if (row) w.__rows.push({ state: row.getAttribute('data-docchips') ?? '', h: Math.round(row.getBoundingClientRect().height * 10) / 10 });
          else if (p) w.__rows.push({ state: 'none', h: 0 });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    const recorded = () =>
      page.evaluate(() => {
        const w = window as unknown as { __rows: { state: string; h: number }[]; __rowsOn: boolean };
        w.__rowsOn = false;
        return w.__rows;
      });
    await card(page, item.id).scrollIntoViewIfNeeded();
    await record();
    await card(page, item.id).click();
    await expect(details(page).locator('[data-docsection="ready"]')).toBeVisible();
    await page.waitForTimeout(200);
    const none = await recorded();
    expect(none.length, 'frames of the opening').toBeGreaterThan(0);
    expect([...new Set(none.map((r) => r.state))], 'no row in any frame without a document').toEqual(['none']);
    // with a document: the placeholder first, then the chips, one height
    await openDetails(page, item.id);
    await newDocument(page, 'Reihe beim Öffnen');
    await gotoReady(page, '/');
    await card(page, item.id).scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const w = window as unknown as { __rows: { state: string; h: number }[]; __rowsOn: boolean };
      w.__rows = [];
      w.__rowsOn = true;
      const tick = () => {
        if (!w.__rowsOn) return;
        const row = document.querySelector('[data-tabscene="active"] [data-panel="details"] [data-docchips]');
        if (row) w.__rows.push({ state: row.getAttribute('data-docchips') ?? '', h: Math.round(row.getBoundingClientRect().height * 10) / 10 });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await card(page, item.id).click();
    await expect(chipsRow(page)).toBeVisible();
    await page.waitForTimeout(200);
    const rows = await page.evaluate(() => {
      const w = window as unknown as { __rows: { state: string; h: number }[]; __rowsOn: boolean };
      w.__rowsOn = false;
      return w.__rows;
    });
    expect(rows.some((r) => r.state === 'pending'), 'the placeholder stood first').toBe(true);
    expect(rows.some((r) => r.state === 'ready'), 'then the chips').toBe(true);
    expect([...new Set(rows.map((r) => r.h))], 'one height from the first frame on (32 px with the mouse)').toEqual([32]);
  });
});

// ── Renders (criterion (b)): linking renders exactly the card of the task; render window of the Perf-HUD, counter case the card ──

type Counts = Record<string, number>;
const startWindow = async (page: Page, label: string) => {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
  expect(await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label)).toBe(true);
};
const stopWindow = (page: Page): Promise<Counts> => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

const SPARED = ['BoardScreen', 'Board', 'WeekRow', 'CellBackground', 'AddField', 'SlotFrame', 'CurrentWeekCorner', 'Topbar', 'DragLayer'];

test.describe('r12c/p16b1: Verknüpfen rendert genau das betroffene Kasterl @desktop', { tag: ['@desktop', '@dokument', '@messung'] }, () => {
  test('ein erstes Dokument an einer Aufgabe mit Datum: Card 1 (Gegenfall), Board, Zeilen und Zellen 0 (P16B1-B1)', async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    const [item] = await plainTasks(page, 1);
    await openDetails(page, item.id, '&hud=1');
    await card(page, item.id).scrollIntoViewIfNeeded();
    const h0 = (await boxOf(card(page, item.id))).height;
    await details(page).getByRole('button', { name: 'Vorhandenes Dokument …' }).click();
    await expect(page.getByRole('textbox', { name: 'Dokument suchen' })).toBeFocused();
    await page.keyboard.type('Jahresziele');
    const row = picker(page).locator('[data-pickdoc="lib-1"]');
    await expect(row).toBeVisible();
    await page.waitForTimeout(300);
    await startWindow(page, 'erstes-dokument');
    await row.click();
    await expect(card(page, item.id).locator('[data-docclip="1"]')).toBeVisible();
    await page.waitForTimeout(300);
    const counts = await stopWindow(page);
    console.log(`renders first link: ${JSON.stringify(counts)}`);
    expect(counts.Card ?? 0, 'counter case: the card of the task renders').toBe(1);
    for (const name of SPARED) expect(counts[name] ?? 0, `${name} per first link`).toBe(0);
    // the date's meta line stood already: the paperclip joins it, the card keeps its height
    expect((await boxOf(card(page, item.id))).height).toBe(h0);
  });

  test('ein zweites Dokument verknüpft: Card 1 (Gegenfall), Board, Zeilen und Zellen 0', async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    const { item } = await taskWithDocument(page);
    await card(page, item.id).scrollIntoViewIfNeeded();
    await expect(card(page, item.id).locator('[data-docclip="1"]')).toBeVisible();
    await details(page).getByRole('button', { name: 'Vorhandenes Dokument …' }).click();
    await page.keyboard.type('Jahresziele');
    const row = picker(page).locator('[data-pickdoc="lib-1"]');
    await expect(row).toBeVisible();
    await page.waitForTimeout(300);
    await startWindow(page, 'verknuepfen');
    await row.click();
    await expect(card(page, item.id).locator('[data-docclip="2"]')).toBeVisible();
    await page.waitForTimeout(300);
    const counts = await stopWindow(page);
    console.log(`renders link: ${JSON.stringify(counts)}`);
    expect(counts.Card ?? 0, 'counter case: the card of the task renders').toBe(1);
    for (const name of SPARED) expect(counts[name] ?? 0, `${name} per link`).toBe(0);
  });
});

test.describe('r12c/p16b1: Touch und Handy', { tag: ['@dokument'] }, () => {
  test('820 Touch: Chip lange halten öffnet „An Aufgabe hängen …“; Chips sind Touch-Ziele', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    const { documentId } = await taskWithDocument(page);
    // P16B1-B4: the section's name stands whole in the 320-px panel – r13-g10 (G10-E1): beside the two symbols (no switch any
    // more), each 44 px to hit
    const head = details(page).getByText('DOKUMENTE', { exact: true });
    await expect(head).toBeVisible();
    expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const name of ['Neues Dokument', 'Vorhandenes Dokument …']) expect((await boxOf(details(page).getByRole('button', { name, exact: true }))).height, name).toBeGreaterThanOrEqual(43.5);
    await expect(details(page).getByText('Schreiben', { exact: true })).toHaveCount(0);
    const chip = details(page).getByRole('tab').first();
    const b = await boxOf(chip);
    expect(b.height, 'touch target').toBeGreaterThanOrEqual(44);
    const cdp = await page.context().newCDPSession(page);
    try {
      const at = { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(450);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    const dialog = page.locator(`[data-picker="${documentId}"]`);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('An Aufgabe hängen')).toBeVisible();
    await dialog.getByRole('button', { name: 'Fertig' }).tap();
    await expect(dialog).toHaveCount(0);
  });

  test('820 Touch: ein Fingertipp auf einen Chip wechselt auch gleich nach dem Tippen in der Titelzeile (P16B1-B2); ein Wischen wechselt nicht', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await plainTasks(page, 1);
    await openDetails(page, a.id);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (from: { x: number; y: number }, to = from, holdMs = 80) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      if (to !== from) {
        for (let i = 1; i <= 4; i++) {
          await page.waitForTimeout(16);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 4, y: from.y + ((to.y - from.y) * i) / 4, id: 1 }] });
        }
      }
      await page.waitForTimeout(holdMs);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    try {
      for (const text of ['Alpha', 'Beta']) {
        await details(page).getByRole('button', { name: 'Neues Dokument' }).tap();
        await expect(docField(page)).toBeFocused();
        await page.keyboard.type(text);
        await page.keyboard.press('Escape');
        await expect(tabs(page).filter({ hasText: text })).toHaveCount(1);
      }
      const alpha = details(page).getByRole('tab', { name: 'Dokument: Alpha', exact: true });
      const beta = details(page).getByRole('tab', { name: 'Dokument: Beta' });
      const ab = await boxOf(alpha);
      await touch({ x: ab.x + Math.min(30, ab.width / 2), y: ab.y + ab.height / 2 });
      await expect(alpha).toHaveAttribute('aria-selected', 'true');
      // typing at the end of the first line (the title); r13-g10: no switch – a tap into the read text writes
      await details(page).locator('[data-readcard="shown"]').tap();
      await expect(docField(page)).toBeFocused();
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('End');
      await page.keyboard.type(' mehr');
      // the hard case (Prüfung 2 of 16b1): the first chip does not carry the new title yet – a tap on Beta takes the focus from the
      // editor, which saves, the first chip widens and pushes Beta aside before the browser's click; the finger's release switches
      // all the same (before: the click landed beside Beta, „Alpha mehr“ stayed active)
      await expect(details(page).getByRole('tab', { name: 'Dokument: Alpha', exact: true })).toHaveCount(1);
      const at = await boxOf(beta);
      await touch({ x: at.x + at.width / 2, y: at.y + at.height / 2 });
      await expect(beta).toHaveAttribute('aria-selected', 'true');
      await expect(details(page).getByRole('tab', { name: 'Dokument: Alpha mehr' })).toHaveAttribute('aria-selected', 'false');
      await expect(details(page).getByRole('tabpanel', { name: 'Dokument: Beta' })).toHaveCount(1);
      await expect.poll(async () => (await storedDocs(page)).some((d) => d.markdown.startsWith('Alpha mehr'))).toBe(true);
      // counter case: a finger moved 30 px across the first chip is no tap – nothing switches
      const am = await boxOf(details(page).getByRole('tab', { name: 'Dokument: Alpha mehr' }));
      const c = { x: am.x + am.width / 2, y: am.y + am.height / 2 };
      await touch({ x: c.x - 15, y: c.y }, { x: c.x + 15, y: c.y });
      await page.waitForTimeout(300);
      await expect(details(page).getByRole('tab', { name: 'Dokument: Alpha mehr' })).toHaveAttribute('aria-selected', 'false');
      await expect(beta).toHaveAttribute('aria-selected', 'true');
    } finally {
      await cdp.detach();
    }
  });

  test('390: die Büroklammer am Handy-Kasterl', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/');
    const [item] = await plainTasks(page, 1);
    await gotoReady(page, `/item/${item.id}`);
    await page.getByRole('button', { name: 'Neues Dokument' }).tap();
    await expect(page.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Handy-Notiz');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tab', { name: 'Dokument: Handy-Notiz' })).toBeVisible();
    await gotoReady(page, '/');
    const phoneCard = page.locator(`[data-mpage="2026-W41"] [role="button"][aria-label^="${item.title}"][aria-label*=", 1 Dokument"]`).first();
    await phoneCard.scrollIntoViewIfNeeded();
    await expect(phoneCard).toBeVisible();
    await expect(phoneCard.locator('[data-docclip="1"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
