// Paket r13-g12 – zwei Knöpfe am Handy und am schwebenden „+“ (Robin V410 „Zwei Knöpfe“, V364 „ux master auch wichtig“; Auftrag
// runde13-gestaltung, Paket G12, Abnahmen). r14-al1 (Auftrag runde14-1.0.2-teil-d Paket AL1, E48, E49; L-78 mit Robin N214-12
// „ergibt logisch schon mal keinen Sinn, wieso ein Icon ein Plus ist und das andere ein Kalender Plus“, N215-8 „Du hast in einem
// leeren Zustand, hast du Aufgabe, Termin und dann in der Ecke nochmal plus Aufgabe, Termin“, N283 „weiter über das Plus unten im Eck
// zu bleiben“): das Paar „+“ und „Termin“ ist ein einziges „+“ an der Stelle des bisherigen „+“; es öffnet das Blatt „Neu“ (Spalten
// als Chips, „Aufgabe“ und „Termin“). Am Handy sind die Anlege-Knöpfe im Abschnittskopf und im leeren Abschnitt weg. Geprüft im
// Browser:
// mobile (Handy 390, Touch): das „+“ 56 px unten rechts, die letzte Zeile liegt frei darüber; das Blatt von unten, „Termin“ und
// „Aufgabe“ legen in der gewählten Spalte an (`kind: 'event'`, „Neuer Termin“ ganz markiert), auch bei einer Spalte; N und Umschalt+N
// öffnen und schließen das Blatt; Esc und Tipp aufs Abdunkeln schließen; der Abschnittskopf ohne Anlege-Knöpfe, ein leerer Abschnitt
// und ein leeres „Allgemein“ je eine ruhige Fläche ohne Knöpfe; beim Heben blendet das „+“ aus, im Modus „Auswählen“ steht die Leiste
// an seiner Stelle; Render-Probe: ein Druck, der das Blatt öffnet, rendert nur CreateFab (Gegenfall: CreateFab > 0).
// ipad (Touch 820): dasselbe „+“ am Touch-Board; ohne gewähltes Kasterl das Blatt in der Woche im Blick, mit offenen Details liegt
// das „+“ ganz außerhalb und das Blatt legt in der Zelle des gewählten Kasterls an, die Leiste bleibt offen und folgt dem neuen
// Element; Umschalt+N öffnet das Blatt; Heben, Spalten-Modus, Render-Probe; iPhone quer (844 × 390).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { ansichtMenue, fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { expect, gotoReady, holdUntilLifted, installRenderCounter, readRenderCount, SEED_COLUMNS, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

interface Stored {
  id: string;
  title: string;
  columnId: string;
  week?: string;
  kind?: string;
  slotId?: string;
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
async function writeStore(page: Page, store: string, records: object[]): Promise<void> {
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
/** Removes the items of one cell from the stored data (an empty section after the next load). */
async function clearCell(page: Page, week: string, columnId: string): Promise<void> {
  await page.evaluate(
    ({ w, col }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          const store = tx.objectStore('items');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const it of all.result as { id: string; week?: string; columnId: string }[]) if (it.week === w && it.columnId === col) store.delete(it.id);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { w: week, col: columnId },
  );
}
const columnsInOrder = async (page: Page) => (await readStore<{ id: string; name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
const itemsTitled = async (page: Page, title: string) => (await readStore<Stored>(page, 'items')).filter((i) => i.title === title);

interface PlusInfo {
  /** The wrapper (`data-createfab="pair"`, r14-al1: the one „+“ alone): its box and fade. */
  box: Box;
  opacity: number;
  label: string;
  title: string;
  button: Box;
  /** The button is what a tap at its centre reaches. */
  hit: boolean;
  /** r14-al1: the pair's „Termin“ is gone – any button left beside the „+“. */
  others: number;
}

/** The floating „+“: its box and fade, name, tooltip, and whether a tap at the centre reaches it. */
async function plus(page: Page): Promise<PlusInfo> {
  return page.evaluate((scene) => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const p = document.querySelector(`${scene} [data-createfab="pair"]`) as HTMLElement;
    const b = p.querySelector('[data-createnew] [role="button"]') as HTMLElement;
    const r = b.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      box: box(p),
      opacity: Number(getComputedStyle(p).opacity),
      label: b.getAttribute('aria-label') ?? '',
      title: b.getAttribute('title') ?? '',
      button: box(b),
      hit: !!at && b.contains(at),
      others: p.querySelectorAll('[role="button"]').length - 1,
    };
  }, SCENE);
}

/** The „+“ once its fade has settled. */
async function restingPlus(page: Page): Promise<PlusInfo> {
  await expect.poll(async () => (await plus(page)).opacity, 'the „+“ at rest').toBe(1);
  return plus(page);
}

const plusButton = (page: Page) => page.locator(`${SCENE} [data-createnew] [role="button"]`);
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Neu', exact: true });
const kindButton = (page: Page, word: 'Aufgabe' | 'Termin', column: string) => sheet(page).getByRole('button', { name: new RegExp(`^${word} in ${column.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}, KW \\d+ anlegen$`) });

async function tapOn(page: Page, target: Locator | Box): Promise<void> {
  const b = 'w' in target ? target : await target.boundingBox().then((r) => ({ x: r!.x, y: r!.y, w: r!.width, h: r!.height }));
  const m = mid(b);
  await page.touchscreen.tap(m.x, m.y);
}

/**
 * The „+“ at rest: one button 56 px (r14-al1, E48 – before the pair with „Termin“ 44 px left of it), a whole touch target, at its
 * place: 16 px from the right edge (r14-gf7, N215-6).
 */
function expectPlusAtRest(p: PlusInfo, vpWidth: number, right = 16): void {
  expect(p.opacity, 'the „+“ shows').toBe(1);
  expect(p.label).toBe('Neu anlegen');
  expect(p.title).toBe('Neu (N)');
  expect([p.button.w, p.button.h], 'the „+“ keeps its size').toEqual([56, 56]);
  expect(Math.round(vpWidth - (p.button.x + p.button.w)), 'the „+“ at its place').toBe(right);
  expect(Math.round(p.box.w), 'one button only').toBe(56);
  expect(p.others, 'no „Termin“ beside it').toBe(0);
  expect(p.hit, 'free to tap').toBe(true);
}

/** The open sheet „Neu“: a chip per column, the chosen one pressed, the two buttons for it. */
async function expectSheetOpen(page: Page, columnNames: readonly string[], chosen?: string): Promise<void> {
  await expect(sheet(page)).toBeVisible();
  for (const name of columnNames) await expect(sheet(page).getByRole('button', { name, exact: true })).toBeVisible();
  if (chosen) {
    await expect(sheet(page).getByRole('button', { name: chosen, exact: true })).toHaveAttribute('aria-pressed', 'true');
    for (const word of ['Aufgabe', 'Termin'] as const) await expect(kindButton(page, word, chosen)).toBeVisible();
  }
}

/** Chooses `column` in the open sheet and presses `word`. */
async function createIn(page: Page, word: 'Aufgabe' | 'Termin', column: string): Promise<void> {
  await tapOn(page, sheet(page).getByRole('button', { name: column, exact: true }));
  await tapOn(page, kindButton(page, word, column));
}

/** The details' route of the new item: its title field focused with the whole title marked. */
async function expectFreshRoute(page: Page, title: string): Promise<string> {
  await expect(page).toHaveURL(/\/item\//);
  const input = page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
  await expect(input).toBeFocused();
  await expect.poll(() => input.evaluate((el) => [(el as HTMLTextAreaElement).value, (el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([title, 0, title.length]);
  return decodeURIComponent(new URL(page.url()).pathname.split('/').pop() ?? '');
}

async function backToBoard(page: Page): Promise<void> {
  await page.goBack();
  await expect(page).not.toHaveURL(/\/item\//);
  await page.waitForTimeout(400);
}

// ── phone ──

test.describe('r13-g12 Handy 390: das eine „+“ mit dem Blatt „Neu“, Abschnittskopf, leere Flächen (r14-al1)', { tag: ['@mobile', '@handy'] }, () => {
  test('in Ruhe: ein „+“ 56 px rechts, kein „Termin“ daneben; die letzte Zeile liegt frei darüber', async ({ page }) => {
    await gotoReady(page, '/');
    const vp = page.viewportSize()!;
    const p = await restingPlus(page);
    expectPlusAtRest(p, vp.width);
    // scrolled to its end, the page's last content ends above the „+“
    const end = await page.evaluate(
      ({ week, top }) => {
        const pageEl = document.querySelector(`[data-mpage="${week}"]`) as HTMLElement;
        let scroller: HTMLElement | null = null;
        for (const el of pageEl.querySelectorAll<HTMLElement>('*')) {
          if (el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
            scroller = el;
            break;
          }
        }
        if (!scroller) return { ok: false, bottom: 0, top };
        scroller.scrollTop = scroller.scrollHeight;
        return new Promise<{ ok: boolean; bottom: number; top: number }>((resolve) =>
          setTimeout(() => {
            const bottoms = [...scroller!.querySelectorAll<HTMLElement>('[role="button"]')].map((b) => b.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.bottom);
            resolve({ ok: true, bottom: Math.max(...bottoms), top });
          }, 500),
        );
      },
      { week: W41, top: p.button.y },
    );
    expect(end.ok, 'the page scrolls').toBe(true);
    expect(end.bottom, 'the last row ends above the „+“').toBeLessThanOrEqual(end.top);
  });

  test('das „+“ öffnet das Blatt „Neu“; „Termin“ in einer Spalte legt einen Termin an, „Neuer Termin“ ganz markiert', async ({ page }) => {
    await gotoReady(page, '/');
    const columns = await columnsInOrder(page);
    await tapOn(page, plusButton(page));
    await expectSheetOpen(page, SEED_COLUMNS);
    for (const c of await sheet(page).getByRole('button').all()) expect((await c.boundingBox())!.height, 'every target ≥ 44 px').toBeGreaterThanOrEqual(44);
    await createIn(page, 'Termin', SEED_COLUMNS[2]);
    const id = await expectFreshRoute(page, 'Neuer Termin');
    await expect.poll(async () => (await readStore<Stored>(page, 'items')).find((i) => i.id === id)?.kind).toBe('event');
    const made = (await readStore<Stored>(page, 'items')).find((i) => i.id === id)!;
    expect(made).toMatchObject({ title: 'Neuer Termin', week: W41, columnId: columns.find((c) => c.name === SEED_COLUMNS[2])!.id });
    await backToBoard(page);
    // closed again: the „+“ back
    expectPlusAtRest(await restingPlus(page), page.viewportSize()!.width);
  });

  test('„Aufgabe“ im Blatt legt „Neue Aufgabe“ ohne Art an', async ({ page }) => {
    await gotoReady(page, '/');
    await tapOn(page, plusButton(page));
    await expectSheetOpen(page, SEED_COLUMNS);
    await createIn(page, 'Aufgabe', SEED_COLUMNS[1]);
    const id = await expectFreshRoute(page, 'Neue Aufgabe');
    await expect.poll(async () => (await readStore<Stored>(page, 'items')).find((i) => i.id === id)?.title).toBe('Neue Aufgabe');
    expect((await readStore<Stored>(page, 'items')).find((i) => i.id === id)?.kind, 'a task stores no kind').toBeUndefined();
  });

  test('eine Spalte: das Blatt mit ihr gewählt, beide legen an, jeder seine Art', async ({ page }) => {
    await gotoReady(page, '/?seed=42&cols=1&perCell=4');
    await gotoReady(page, '/');
    const [only] = await columnsInOrder(page);
    await tapOn(page, plusButton(page));
    await expectSheetOpen(page, [only.name], only.name);
    await tapOn(page, kindButton(page, 'Termin', only.name));
    const ev = await expectFreshRoute(page, 'Neuer Termin');
    expect((await readStore<Stored>(page, 'items')).find((i) => i.id === ev)).toMatchObject({ kind: 'event', columnId: only.id, week: W41 });
    await backToBoard(page);
    await tapOn(page, plusButton(page));
    // the sheet placed (until then it stands unseen at the top) – and its column still the only one
    await expectSheetOpen(page, [only.name], only.name);
    await tapOn(page, kindButton(page, 'Aufgabe', only.name));
    const task = await expectFreshRoute(page, 'Neue Aufgabe');
    expect((await readStore<Stored>(page, 'items')).find((i) => i.id === task)?.kind).toBeUndefined();
  });

  // r14-al1: the sheet is a modal dialog – while it is open the board's keys rest (layerAbove), Esc closes it (until then a second
  // N closed the pair's choice)
  test('N und Umschalt+N öffnen das Blatt wie das „+“; im offenen Blatt ruhen die Tasten; Esc schließt (R13-G11-B1)', async ({ page }) => {
    await gotoReady(page, '/');
    await page.keyboard.press('Shift+N');
    await expectSheetOpen(page, SEED_COLUMNS);
    await page.keyboard.press('Shift+N');
    await expect(sheet(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press('n');
    await expectSheetOpen(page, SEED_COLUMNS);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press('Shift+N');
    await expect(sheet(page)).toBeVisible();
    await createIn(page, 'Termin', SEED_COLUMNS[0]);
    const id = await expectFreshRoute(page, 'Neuer Termin');
    await expect.poll(async () => (await readStore<Stored>(page, 'items')).find((i) => i.id === id)?.kind).toBe('event');
  });

  // r14-al1: the sheet is modal – closed by a tap beside (a pointer), the „+“ gets its focus back as from its own press and N and
  // Umschalt+N go on working (closed with Esc the focus comes back from the keyboard: a control reached by keys keeps its keys)
  test('nach einem Tipp auf „+“ (der Knopf behält den Fokus) wirken N und Umschalt+N weiter (R13-G12-B2)', async ({ page }) => {
    await gotoReady(page, '/');
    for (const key of ['Shift+N', 'n']) {
      await tapOn(page, plusButton(page));
      await expect(sheet(page)).toBeVisible();
      await page.waitForTimeout(350);
      await page.touchscreen.tap(40, 200);
      await expect(sheet(page)).toHaveCount(0);
      await page.waitForTimeout(300);
      await page.keyboard.press(key);
      await expectSheetOpen(page, SEED_COLUMNS);
      await page.waitForTimeout(350);
      await page.touchscreen.tap(40, 200);
      await expect(sheet(page)).toHaveCount(0);
    }
  });

  test('Esc und Tipp aufs Abdunkeln schließen das Blatt', async ({ page }) => {
    await gotoReady(page, '/');
    await tapOn(page, plusButton(page));
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    expectPlusAtRest(await restingPlus(page), page.viewportSize()!.width);
    await tapOn(page, plusButton(page));
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(350);
    await page.touchscreen.tap(40, 200);
    await expect(sheet(page)).toHaveCount(0);
  });

  // r14-al1 (E49, N215-8 „in dieser Zeile von den Spaltenüberschriften weg damit“; until then Plus and CalendarPlus, 44 px each)
  test('Abschnittskopf: keine Anlege-Knöpfe mehr, der Titel bis an den Rand', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(`[data-mpage="${W41}"] [data-headadds]`)).toHaveCount(0);
    const heads = page.locator(`[data-mpage="${W41}"] [role="button"][aria-label$="geklappt"]`);
    expect(await heads.count(), 'one head per column').toBe((await columnsInOrder(page)).length);
    for (const head of await heads.all()) {
      const row = head.locator('xpath=..');
      await expect(row.getByRole('button', { name: /anlegen/ })).toHaveCount(0);
    }
  });

  // r14-al1 (E49; until then two dashed areas „+ Aufgabe“ and „+ Termin“, r13-g12 G12-E4)
  test('leerer Abschnitt und leeres „Allgemein“: je eine ruhige Fläche (48 px, gefüllt wie eine leere Stufe) ohne Knöpfe; ein Tipp darauf legt nichts an', async ({ page }) => {
    await gotoReady(page, '/');
    const columns = await columnsInOrder(page);
    const [plain, slotted] = [columns[0], columns[1]];
    await clearCell(page, W41, plain.id);
    await clearCell(page, W41, slotted.id);
    await writeStore(page, 'columns', [{ ...slotted, slots: [{ id: 'g12-mo', label: 'Mo', weekday: 1 }], slotMode: 'weekdays', updatedAt: T }]);
    await gotoReady(page, '/');
    await expect(page.locator(`[data-mpage="${W41}"] [data-emptyadds]`)).toHaveCount(0);
    const areas = page.locator(`[data-mpage="${W41}"] [data-emptysection]`);
    await expect(areas, 'the empty section and the empty „Allgemein“').toHaveCount(2);
    const count = (await readStore<Stored>(page, 'items')).length;
    for (const a of await areas.all()) {
      await a.scrollIntoViewIfNeeded();
      const b = (await a.boundingBox())!;
      expect(b.height).toBe(48);
      // R14-AL1-G6 (L-78; G4 „kein Rahmen im Rahmen“): filled like an empty stage, no dashed edge (until then dashed)
      expect(await a.evaluate((el) => ({ edge: parseFloat(getComputedStyle(el).borderTopWidth) || 0, filled: getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)' }))).toEqual({ edge: 0, filled: true });
      await expect(a.getByRole('button')).toHaveCount(0);
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForTimeout(400);
    }
    expect((await readStore<Stored>(page, 'items')).length, 'nothing created').toBe(count);
    await expect(page).not.toHaveURL(/\/item\//);
  });

  test('beim Heben blendet das „+“ aus (die Löschleiste an seiner Stelle); im Modus „Auswählen“ steht die Leiste an seiner Stelle', async ({ page }) => {
    await gotoReady(page, '/');
    const grip = await page.evaluate((week) => {
      // a card's own title (the gap's placeholder draws one too, without a button), reached at the point the finger goes down – the
      // hold on the body lifts (r14-ks, E22: no grip any more, before its 44-px grip)
      for (const g of document.querySelectorAll(`[data-tabscene="active"] [data-mpage="${week}"] [role="button"] [data-cardtitle]`)) {
        const r = g.getBoundingClientRect();
        if (!(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 160 && r.bottom < innerHeight - 240)) continue;
        if (!g.parentElement?.closest('[role="button"]')?.getAttribute('aria-label')) continue;
        const at = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
        if (!at || !g.contains(at)) continue;
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      return null;
    }, W41);
    expect(grip, 'a grip in view').not.toBeNull();
    const cdp: CDPSession = await page.context().newCDPSession(page);
    try {
      // as r12-p05: the card lifted and carried onto the „Löschen“ bar (released there, it is deleted)
      const from = { x: grip!.x + 10, y: grip!.y + grip!.h / 2 };
      const barBox = (await page.locator(`${SCENE} [data-deletebar]`).boundingBox())!;
      const to = { x: barBox.x + barBox.width / 2, y: barBox.y + barBox.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      for (let i = 1; i <= 24; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 24, y: from.y + ((to.y - from.y) * i) / 24, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(300);
      await expect.poll(async () => (await plus(page)).opacity, 'the „+“ fades while a card is lifted').toBe(0);
      await expect.poll(() => page.locator(`${SCENE} [data-deletebar]`).evaluate((el) => Number(getComputedStyle(el).opacity)), 'the „Löschen“ bar at its place').toBe(1);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await plus(page)).opacity, 'back after the drop').toBe(1);
    // the mode „Auswählen“: the bar at the „+“'s place, the „+“ gone; „Fertig“ brings it back
    await page.waitForTimeout(400);
    const before = await plus(page);
    // r13-gk3 (SPEZ N187 §3.2): „Mehrere auswählen“ is a row of the menu „Ansicht“
    await ansichtMenue(page, 'Mehrere auswählen');
    await expect(page.locator(`${SCENE} [data-selectionbar]`)).toBeVisible();
    await expect(page.locator(`${SCENE} [data-createfab]`)).toHaveCount(0);
    const bar = (await page.locator(`${SCENE} [data-selectionbar]`).boundingBox())!;
    expect(Math.abs(bar.x + bar.width - (before.button.x + before.button.w)), 'the bar ends where the „+“ ends').toBeLessThanOrEqual(1);
    await tapOn(page, page.locator(`${SCENE} [data-selectionaction="finish"]`));
    await expect(page.locator(`${SCENE} [data-createfab="pair"]`)).toHaveCount(1);
    expectPlusAtRest(await restingPlus(page), page.viewportSize()!.width);
  });

  // r14-al1: the one „+“ is CreateFab's child OneFab (it owns whether the sheet is open)
  test('Render-Probe: ein Druck, der das Blatt öffnet, rendert nur das „+“ (OneFab) – nicht das Handy-Board und nicht die Seite (Gegenfall: OneFab)', async ({ page }) => {
    await installRenderCounter(page, ['OneFab', 'MobileBoard', 'MobilePageImpl', 'SectionImpl']);
    await gotoReady(page, '/');
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(3);
    await tapOn(page, plusButton(page));
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    const counts = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify(counts) });
    expect(counts.OneFab, `the „+“ renders (${JSON.stringify(counts)})`).toBeGreaterThan(0);
    expect(counts.MobileBoard, `renders ${JSON.stringify(counts)}`).toBe(0);
    expect(counts.MobilePageImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    expect(counts.SectionImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
  });
});

// ── touch board ──

/** The first card fully in view on the board, away from the heads and the foot, and left of `maxRight`. */
async function cardInView(page: Page, maxRight: number): Promise<{ id: string; week: string; columnId: string; box: Box }> {
  const found = await page.evaluate(
    ({ scene, right }) => {
      for (const el of document.querySelectorAll<HTMLElement>(`${scene} [data-itemid][data-inline]`)) {
        const r = el.getBoundingClientRect();
        if (r.width < 60 || r.top < 170 || r.bottom > innerHeight - 220 || r.left < 0 || r.right > right) continue;
        const at = document.elementFromPoint(r.left + 20, r.top + r.height / 2);
        if (!at || !el.contains(at)) continue;
        const cell = el.closest('[data-boardweek]');
        return { id: el.getAttribute('data-itemid') ?? '', week: cell?.getAttribute('data-boardweek') ?? '', box: { x: r.left, y: r.top, w: r.width, h: r.height } };
      }
      return null;
    },
    { scene: SCENE, right: maxRight },
  );
  expect(found, 'a card in view').not.toBeNull();
  const stored = (await readStore<Stored>(page, 'items')).find((i) => i.id === found!.id)!;
  return { ...found!, week: stored.week ?? found!.week, columnId: stored.columnId };
}

/** r14-sl1 (E19, L-78): the board's open details – beside it from 768 px (überholt: the overlay `[data-overlay="details"]`). */
const overlayOpen = (page: Page) => page.locator(`${SCENE} [data-side="details"][data-sidestate="open"]`);

test.describe('r13-g12 iPad (Touch 820): das eine „+“ am Touch-Board (r14-al1)', { tag: ['@ipad', '@board'] }, () => {
  test('in Ruhe das „+“ unten rechts; ohne gewähltes Kasterl öffnet es das Blatt, „Termin“ in einer Spalte legt in der Woche im Blick an', async ({ page }) => {
    await gotoReady(page, '/');
    const vp = page.viewportSize()!;
    const p = await restingPlus(page);
    expectPlusAtRest(p, vp.width, Math.round(vp.width - (p.button.x + p.button.w)));
    expect(p.button.x + p.button.w, 'at the right, clear of the edge').toBeLessThanOrEqual(vp.width - 16);
    expect(p.button.y + p.button.h).toBeLessThanOrEqual(vp.height - 16);
    const columns = await columnsInOrder(page);
    await tapOn(page, plusButton(page));
    await expectSheetOpen(page, columns.map((c) => c.name), columns[0].name);
    await createIn(page, 'Termin', columns[2].name);
    await expect.poll(async () => (await itemsTitled(page, 'Neuer Termin')).length).toBe(1);
    expect((await itemsTitled(page, 'Neuer Termin'))[0]).toMatchObject({ kind: 'event', week: W41, columnId: columns[2].id });
    await expect(sheet(page)).toHaveCount(0);
  });

  test('offene Details: das „+“ ganz außerhalb; das Blatt mit der Spalte des gewählten Kasterls legt in dessen Zelle an, die Leiste bleibt offen und folgt', async ({ page }) => {
    await gotoReady(page, '/');
    const p0 = await plus(page);
    const card = await cardInView(page, p0.button.x - 20);
    await page.touchscreen.tap(card.box.x + 20, card.box.y + card.box.h / 2);
    await expect(page).toHaveURL(new RegExp(`\\?item=${card.id}$`));
    await expect(overlayOpen(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    const overlay = (await overlayOpen(page).boundingBox())!;
    const p = await plus(page);
    const b = p.button;
    const outside = b.x >= overlay.x + overlay.width || b.x + b.w <= overlay.x || b.y >= overlay.y + overlay.height || b.y + b.h <= overlay.y;
    expect(outside, 'the „+“ wholly outside the details').toBe(true);
    expect(p.hit, 'free to tap').toBe(true);
    const columns = await columnsInOrder(page);
    const name = columns.find((c) => c.id === card.columnId)!.name;
    for (const [word, title] of [['Termin', 'Neuer Termin'], ['Aufgabe', 'Neue Aufgabe']] as const) {
      await tapOn(page, plusButton(page));
      await expectSheetOpen(page, columns.map((c) => c.name), name);
      await tapOn(page, kindButton(page, word, name));
      await expect.poll(async () => (await itemsTitled(page, title)).length, `${word} created`).toBe(1);
      const made = (await itemsTitled(page, title))[0];
      expect(made, 'in the chosen card’s cell').toMatchObject({ week: card.week, columnId: card.columnId });
      expect(made.kind).toBe(word === 'Termin' ? 'event' : undefined);
      await expect(page, 'the details follow the new item').toHaveURL(new RegExp(`\\?item=${made.id}$`));
      await expect(overlayOpen(page), 'the details stay open').toHaveCount(1);
      await expect(sheet(page)).toHaveCount(0);
      await page.waitForTimeout(500);
    }
  });

  test('Umschalt+N ohne gewähltes Kasterl wie das „+“: das Blatt; Esc schließt es', async ({ page }) => {
    await gotoReady(page, '/');
    const columns = await columnsInOrder(page);
    await page.keyboard.press('Shift+N');
    await expectSheetOpen(page, columns.map((c) => c.name));
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
  });

  test('beim Heben blendet das „+“ aus; im Spalten-Modus beendet das „+“ nur den Modus', async ({ page }) => {
    await gotoReady(page, '/');
    const p0 = await plus(page);
    const card = await cardInView(page, p0.button.x - 20);
    const cdp: CDPSession = await page.context().newCDPSession(page);
    try {
      const from = { x: card.box.x + 20, y: card.box.y + card.box.h / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      await page.waitForTimeout(400);
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + i * 3, y: from.y + i * 3, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await expect.poll(async () => (await plus(page)).opacity, 'the „+“ fades while a card is lifted').toBe(0);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      await page.waitForTimeout(100);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await plus(page)).opacity, 'back after the drop').toBe(1);
    await page.waitForTimeout(500);
    // the column edit mode: a press on the „+“ ends only the mode
    const count = (await readStore<Stored>(page, 'items')).length;
    // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ starts the mode, „Fertig“ shows while it runs
    const edit = fertigKnopf(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(edit).toHaveAccessibleName('Fertig');
    await page.waitForTimeout(400);
    await tapOn(page, plusButton(page));
    await expect(edit).toHaveCount(0);
    await page.waitForTimeout(500);
    expect((await readStore<Stored>(page, 'items')).length, 'nothing created').toBe(count);
    await expect(sheet(page)).toHaveCount(0);
  });

  test('Render-Probe: ein Druck, der das Blatt öffnet, rendert das Board nicht (Gegenfall: OneFab)', async ({ page }) => {
    await installRenderCounter(page, ['OneFab', 'Board']);
    await gotoReady(page, '/');
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThanOrEqual(2);
    await tapOn(page, plusButton(page));
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    const counts = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify(counts) });
    expect(counts.OneFab, `the „+“ renders (${JSON.stringify(counts)})`).toBeGreaterThan(0);
    expect(counts.Board, `renders ${JSON.stringify(counts)}`).toBe(0);
  });

  // r14-fo (E11, L-78): 844 × 390 is the phone's form – one page per week instead of the touch board (überholt: „Touch-Board“ and
  // its last week row); the page's last card scrolls free above the „+“
  test('iPhone quer (844 × 390, Handy-Form): das „+“ ganz im Bild, das letzte Kasterl der Wochenseite scrollt frei darüber', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/');
    const p = await plus(page);
    expect(p.box.x, 'in the picture').toBeGreaterThanOrEqual(0);
    expect(p.box.y + p.box.h).toBeLessThanOrEqual(390);
    expect([p.button.w, p.button.h, p.others]).toEqual([56, 56, 0]);
    await page.mouse.move(400, 250);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 20000);
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(600);
    const bottom = await page.evaluate((scene) => {
      const cards = [...document.querySelectorAll<HTMLElement>(`${scene} [data-mpage="2026-W41"] [role="button"]:has([data-cardtitle])`)];
      return cards.length ? Math.max(...cards.map((c) => c.getBoundingClientRect().bottom)) : Number.NaN;
    }, SCENE);
    expect(bottom, 'the week page’s last card ends above the „+“').toBeLessThanOrEqual(p.button.y);
  });
});
