// The day plan's timeline and its cards (Paket r14-tp3, Auftrag runde14-1.1-tagesplan TP3 Abnahme (c); TP-E4, TP-E6, TP-E13; N291
// ). Desktop, iPad and phone, on a day the spec writes into the
// test data (Friday 9 October 2026, the fixture's clock 10:00): an appointment that is over, a task that runs, a task in the morning
// range without a clock time, three of two hours in the afternoon range (too much), one without a clock time, one with a document,
// one on the pinboard and a daily routine at 20:30.
//  (a) order, free time, „zu viel“, the now line, past and running, the list without a clock time, no doubled text;
//  (b) ticking in the day plan takes effect in Wochenboard and Kalender (and „Wieder offen“), a routine day too;
//  (c) a right click (mouse) and a hold (touch) open the element's menu; „Titel bearbeiten“ writes in the card;
//  (d) the document's clip and the pinboard's sign;
//  (e) a tap from 768 px chooses, opens the details and the title in the card – card and details show the same text after every key;
//      below 768 px it opens the element's page;
//  (f) a tick of the clock renders at most the now line and the running element;
//  (g) readable at the touch (820, 390), every circle at least 44 px; (h) the same with the test profile „voll“ (long names, every field).
// Nachbesserung r14-tp3: (i) card and capsule one unit, writing keeps the card's height, a long title whole in its field (R14-TP3-G1,
//  B1); (j) no empty band of past free time, the running element's now time at its line, the timeline's width (R14-TP3-G2, G3, G4).

import type { Locator, Page, TestInfo } from '@playwright/test';

import { ansicht } from './ansicht';
import { expect, expectAddress, FIXED_NOW, gotoReady, holdPointOf, installRenderCounter, readRenderCount, startRenderCount, test } from './fixtures';
import { loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const DAY = '2026-10-09';
const W41 = '2026-W41';
const ROUTINE = 'rt-tp3';
const ROUTINE_DAY = `${ROUTINE}~${DAY}`;
const dayPage = (page: Page): Locator => page.locator(`${SCENE} [data-dayplan="live"]`);
const row = (page: Page, id: string): Locator => dayPage(page).locator(`[data-rowfor="${id}"]`);
const card = (page: Page, id: string): Locator => dayPage(page).locator(`[data-itemid="${id}"]`).first();
const check = (scope: Locator | Page, id: string): Locator => scope.locator(`[data-checkfor="${id}"]`).first();
const field = (page: Page): Locator => dayPage(page).locator('textarea[aria-label="Titel bearbeiten"]');
const openDetails = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"][data-sidestate="open"]`);
const elementMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Element:/ });
const isTouch = (testInfo: TestInfo): boolean => testInfo.project.name === 'ipad' || testInfo.project.name === 'mobile';
const isPhone = (page: Page): boolean => page.viewportSize()!.width < 768;

type Stored = Record<string, unknown> & { id: string };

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

/** Nachbesserung r14-tp3 (R14-TP3-B1): a title of 120 characters – four lines in the card at 820 beside the details. */
const LONG_TITLE = 'TP3 Angebot für die Renovierung im Erdgeschoss schreiben und mit allen Handwerkern die Termine der Woche gut abstimmen';

/**
 * The day of the spec written into the test data (the store reads it at the next load); returns the pinned element's id. `long`
 * (test (i)): two elements with a long title as well – the others keep the day as it was (the calendar's cell of (b) stays full).
 */
async function planDay(page: Page, path = '/tagesplan', long = false): Promise<string> {
  await gotoReady(page, '/');
  const [columns, items, cards, docs] = await Promise.all([
    readStore<{ id: string; order: number }>(page, 'columns'),
    readStore<Stored>(page, 'items'),
    readStore<{ kind: string; refId: string }>(page, 'canvas_cards'),
    readStore<{ id: string }>(page, 'documents'),
  ]);
  const column = [...columns].sort((a, b) => a.order - b.order)[0].id;
  const at = FIXED_NOW - 86_400_000;
  const base = { columnId: column, week: W41, date: DAY, createdAt: at, updatedAt: at };
  const pinned = items.find((i) => !i.recurrenceId && cards.some((c) => c.kind === 'item' && c.refId === i.id));
  expect(pinned, 'an element on the pinboard').toBeDefined();
  // a clock time excludes a range and a duration (validateItem)
  const { timeRangeId: _range, durationMin: _duration, doneAt: _done, ...plain } = pinned!;
  await putRecords(page, 'items', [
    { ...base, id: 'tp3-termin', title: 'TP3 Kundentermin', kind: 'event', start: '08:15', end: '09:15', sortKey: 'a0' },
    { ...base, id: 'tp3-lauf', title: 'TP3 Angebot schreiben', start: '09:30', end: '10:45', sortKey: 'a1' },
    { ...base, id: 'tp3-aufgabe', title: 'TP3 Bericht lesen', timeRangeId: 'tr-vormittag', durationMin: 30, sortKey: 'a2' },
    ...[1, 2, 3].map((n) => ({ ...base, id: `tp3-viel-${n}`, title: `TP3 Großprojekt ${n}`, timeRangeId: 'tr-nachmittag', durationMin: 120, sortKey: `a3${n}` })),
    { ...base, id: 'tp3-ohne', title: 'TP3 Zahnarzt anrufen', sortKey: 'a4' },
    { ...base, id: 'tp3-doku', title: 'TP3 Mit Unterlagen', start: '18:15', end: '18:45', sortKey: 'a5' },
    { ...plain, week: W41, date: DAY, start: '19:00', end: '19:30', updatedAt: at },
    // Nachbesserung r14-tp3 (R14-TP3-B1): a long title without a clock time and one at 21:15 (after the routine)
    ...(long
      ? [
          { ...base, id: 'tp3-lang', title: LONG_TITLE, sortKey: 'a6' },
          { ...base, id: 'tp3-lang-zeit', title: LONG_TITLE, start: '21:15', end: '21:45', sortKey: 'a7' },
        ]
      : []),
  ]);
  await putRecords(page, 'item_documents', [{ itemId: 'tp3-doku', documentId: docs[0].id, sort: 0 }]);
  await putRecords(page, 'recurrences', [{ id: ROUTINE, seriesId: ROUTINE, title: 'TP3 Abendrunde', columnId: column, counts: true, unit: 'day', every: 1, from: '2026-10-05', start: '20:30', end: '21:00', createdAt: at, updatedAt: at }]);
  await gotoReady(page, path);
  if (path.startsWith('/tagesplan')) await expect(row(page, 'tp3-termin')).toBeVisible();
  return pinned!.id;
}

/** A click with the mouse, a tap at the touch. */
async function press(testInfo: TestInfo, target: Locator, position?: { x: number; y: number }): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  if (isTouch(testInfo)) await target.tap(position ? { position } : undefined);
  else await target.click(position ? { position } : undefined);
}

/** One finger over CDP holds still at the card's free point for 600 ms (the hold is 250 ms) and lets go there without a move. */
async function hold(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const at = await holdPointOf(target);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Waits until nothing tracked renders for ten frames. */
async function countsStill(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const before = JSON.stringify(await readRenderCount(page));
      await page.evaluate(() => new Promise<void>((r) => {
        let n = 0;
        const step = () => (++n >= 10 ? r() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }));
      return JSON.stringify(await readRenderCount(page)) === before;
    })
    .toBe(true);
}

/** The rows of the timeline in the order they stand: kind and the element or range they show. */
async function rowOrder(page: Page): Promise<string[]> {
  return dayPage(page)
    .locator('[data-dayrail] [data-dayrow]')
    .evaluateAll((els) => els.map((e) => `${e.getAttribute('data-dayrow')}:${e.getAttribute('data-rowfor') ?? e.getAttribute('data-range') ?? ''}`));
}

test.describe('Tagesplan: Zeitstrahl und Kasterl (r14-tp3)', { tag: ['@desktop', '@ipad', '@mobile', '@tagesplan'] }, () => {
  test('(a) Reihenfolge, freie Zeit, zu viel, Jetzt-Linie, vergangen und laufend, ohne Uhrzeit, kein doppelter Text', async ({ page }) => {
    await planDay(page);
    const order = await rowOrder(page);
    const at = (s: string) => order.indexOf(s);
    // the ranges in time order, the elements in theirs: the task without a clock time in its range, the routine in the evening
    for (const s of ['range:tr-vormittag', 'item:tp3-termin', 'item:tp3-lauf', 'item:tp3-aufgabe', 'range:tr-nachmittag', 'item:tp3-viel-1', 'range:tr-abend', 'item:tp3-doku', `item:${ROUTINE_DAY}`]) expect(at(s), `${s} steht im Strahl (${order.join(' ')})`).toBeGreaterThanOrEqual(0);
    expect(at('range:tr-vormittag')).toBeLessThan(at('item:tp3-termin'));
    expect(at('item:tp3-termin')).toBeLessThan(at('item:tp3-lauf'));
    expect(at('item:tp3-aufgabe')).toBeLessThan(at('range:tr-nachmittag'));
    expect(at('range:tr-nachmittag')).toBeLessThan(at('item:tp3-viel-1'));
    expect(at('range:tr-abend')).toBeLessThan(at('item:tp3-doku'));
    expect(at('item:tp3-doku')).toBeLessThan(at(`item:${ROUTINE_DAY}`));
    // free time: a quiet row with its text; too much: the afternoon's load in its own words
    await expect(dayPage(page).locator('[data-dayrow="gap"]').filter({ hasText: /^frei · / }).first()).toBeVisible();
    const load = dayPage(page).locator('[data-range="tr-nachmittag"] [data-rangeload]');
    await expect(load).toHaveAttribute('data-rangeload', 'over');
    await expect(load).toHaveText(/^zu viel: \d+ h in 4 h$/);
    // the now at the fixture's clock: the task across it runs and carries it (no line of its own – TP1's rule; the line in the free
    // time: test (f)) – Nachbesserung r14-tp3 (R14-TP3-G3): with the now time on the left, the one on the page; test (j) its place
    await expect(row(page, 'tp3-lauf')).toHaveAttribute('data-run', /^\d+$/);
    await expect(row(page, 'tp3-lauf').locator('[data-runtick]')).toHaveCount(1);
    await expect(dayPage(page).locator('[data-daynow]')).toHaveCount(1);
    await expect(row(page, 'tp3-lauf').locator('[data-daynow]')).toHaveAttribute('data-daynow', '10:00');
    await expect(row(page, 'tp3-lauf').locator('[data-daynow]')).toContainText('10:00');
    // R14-TP3-G5: the head names what it counts – tasks (the ranges count appointments too)
    await expect(dayPage(page).locator('[data-dayprogress]')).toContainText(/^\d+ von \d+ Aufgaben erledigt/);
    await expect(row(page, 'tp3-termin')).toHaveAttribute('data-past', '1');
    await expect(row(page, 'tp3-lauf')).not.toHaveAttribute('data-past', '1');
    // the routine: a square capsule and the repeat sign; the task without a clock time: a dot
    await expect(row(page, ROUTINE_DAY).locator('[data-capsule="routine"]')).toHaveCount(1);
    await expect(row(page, ROUTINE_DAY).locator('[data-dayroutine]')).toHaveCount(1);
    await expect(row(page, 'tp3-aufgabe').locator('[data-daydot]')).toHaveCount(1);
    // without a clock time: the list „Heute ohne Uhrzeit“ with its count
    const loose = dayPage(page).locator('[data-dayloose]');
    await expect(loose).toContainText('Heute ohne Uhrzeit');
    await expect(loose.locator('[data-itemid="tp3-ohne"]')).toHaveCount(1);
    // no doubled text: the card draws neither the day nor the clock time (the timeline does), its spoken name keeps both
    const appointment = card(page, 'tp3-termin');
    await expect(appointment).not.toContainText('08:15');
    await expect(appointment).not.toContainText(/\bFr\b|heute/);
    await expect(row(page, 'tp3-termin')).toContainText('08:15');
    await expect(appointment).toHaveAttribute('aria-label', /08:15/);
  });

  test('(b) Abhaken im Tagesplan wirkt im Wochenboard und im Kalender, „Wieder offen“ ebenso; ein Routinetag', async ({ page }, testInfo) => {
    await planDay(page);
    const scene = page.locator(SCENE);
    // a task with a clock time (the calendar shows it on every device; the phone's folds the morning's untimed task into „+ 1 weitere“)
    await press(testInfo, check(dayPage(page), 'tp3-doku'));
    await expect(check(dayPage(page), 'tp3-doku')).toHaveAttribute('aria-checked', 'true');
    // done: struck through in the card
    await expect(card(page, 'tp3-doku').getByText('TP3 Mit Unterlagen', { exact: true })).toHaveCSS('text-decoration-line', 'line-through');
    await ansicht(page, 'Wochenboard');
    await expect(check(scene, 'tp3-doku')).toHaveAttribute('aria-checked', 'true');
    await ansicht(page, 'Kalender');
    await expect(check(scene, 'tp3-doku')).toHaveAttribute('aria-checked', 'true');
    await ansicht(page, 'Tagesplan');
    // „Wieder offen“: the same circle in the day plan, open in the board at once
    await press(testInfo, check(dayPage(page), 'tp3-doku'));
    await expect(check(dayPage(page), 'tp3-doku')).toHaveAttribute('aria-checked', 'false');
    await ansicht(page, 'Wochenboard');
    await expect(check(scene, 'tp3-doku')).toHaveAttribute('aria-checked', 'false');
    await ansicht(page, 'Tagesplan');
    // the task in a range without a clock time: checked in the board as well
    await press(testInfo, check(dayPage(page), 'tp3-aufgabe'));
    await expect(check(dayPage(page), 'tp3-aufgabe')).toHaveAttribute('aria-checked', 'true');
    await ansicht(page, 'Wochenboard');
    await expect(check(scene, 'tp3-aufgabe')).toHaveAttribute('aria-checked', 'true');
    await ansicht(page, 'Tagesplan');
    // today's routine day (toggleRoutineDayFromView): stored at once, checked in the calendar's circle (the phone's calendar draws
    // routine days without one)
    await press(testInfo, check(dayPage(page), ROUTINE_DAY));
    await expect(check(dayPage(page), ROUTINE_DAY)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await readStore<{ id: string; doneAt?: number }>(page, 'recurrence_days')).find((d) => d.id === ROUTINE_DAY)?.doneAt).toBeDefined();
    if (!isPhone(page)) {
      await ansicht(page, 'Kalender');
      await expect(check(scene, ROUTINE_DAY)).toHaveAttribute('aria-checked', 'true');
    }
  });

  test('(c) Rechtsklick (Maus) und Halten (Touch) öffnen das Menü des Elements; „Titel bearbeiten“ schreibt im Kasterl', async ({ page }, testInfo) => {
    await planDay(page);
    const target = card(page, 'tp3-aufgabe');
    if (isTouch(testInfo)) await hold(page, target);
    else {
      await target.scrollIntoViewIfNeeded();
      await target.click({ button: 'right', position: { x: 24, y: 10 } });
    }
    const menu = elementMenu(page);
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Verschieben nach …' })).toBeVisible();
    await press(testInfo, menu.getByRole('menuitem', { name: 'Titel bearbeiten' }));
    await expect(menu).toHaveCount(0);
    await expect(field(page)).toBeVisible();
    await expect(field(page)).toHaveValue('TP3 Bericht lesen');
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Escape');
    // a routine day: its own menu (the day's), at the card
    const routine = card(page, ROUTINE_DAY);
    if (isTouch(testInfo)) await hold(page, routine);
    else {
      await routine.scrollIntoViewIfNeeded();
      await routine.click({ button: 'right', position: { x: 24, y: 10 } });
    }
    await expect(page.getByRole('menu').first()).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('(d) Dokument-Klammer und Pinnwand-Zeichen im Kasterl', async ({ page }) => {
    const pinned = await planDay(page);
    await expect(card(page, 'tp3-doku').locator('[data-docclip]')).toHaveCount(1);
    const sign = card(page, pinned).locator('[data-pinsign]');
    await expect(sign).toHaveCount(1);
    await expect(card(page, pinned)).toHaveAttribute('aria-label', /auf der Pinnwand /);
    // the other cards carry no pinboard sign
    await expect(card(page, 'tp3-doku').locator('[data-pinsign]')).toHaveCount(0);
  });

  test('(e) Tipp: ab 768 px gewählt, Details und Titel im Kasterl – Kasterl und Leiste zeigen denselben Text; darunter die Seite', async ({ page }, testInfo) => {
    await planDay(page);
    await press(testInfo, card(page, 'tp3-aufgabe'), { x: 24, y: 10 });
    if (isPhone(page)) {
      await expectAddress(page, /^\/item\/tp3-aufgabe/);
      return;
    }
    await expect(openDetails(page)).toBeVisible();
    await expect(field(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    // the caret at the end of the title
    await expect.poll(() => field(page).evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd])).toEqual([17, 17]);
    for (const key of [' A', 'B']) {
      await page.keyboard.type(key);
      const text = await field(page).inputValue();
      await expect(openDetails(page).locator('[aria-label^="Titel ändern"]').first()).toHaveAttribute('aria-label', `Titel ändern: ${text}`);
    }
    await expect(field(page)).toHaveValue('TP3 Bericht lesen AB');
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveCount(0);
    await expect(card(page, 'tp3-aufgabe')).toContainText('TP3 Bericht lesen AB');
  });

  test('(f) ein Takt der Uhr rendert höchstens die Jetzt-Linie und das laufende Element; die Jetzt-Linie in der freien Zeit', async ({ page }) => {
    // the browser's clock moves on demand (over the fixture's): a minute forward, then the day plan reads it as its timer would
    await page.addInitScript(() => {
      const Prior = Date;
      let shift = 0;
      function Shifted(this: unknown, ...args: unknown[]): unknown {
        if (!new.target) return new Prior(Prior.now() + shift).toString();
        if (args.length === 0) return new Prior(Prior.now() + shift);
        return new (Prior as unknown as new (...a: unknown[]) => Date)(...args);
      }
      Shifted.prototype = Prior.prototype;
      Shifted.now = () => Prior.now() + shift;
      Shifted.parse = Prior.parse;
      Shifted.UTC = Prior.UTC;
      const g = globalThis as unknown as Record<string, unknown>;
      g.Date = Shifted;
      g.__tp3Shift = (ms: number) => {
        shift += ms;
      };
    });
    const quiet = ['DayPage', 'DayHeaderImpl', 'DayRail', 'DayLoose', 'LooseCard', 'DayCardBody', 'CardView'];
    await installRenderCounter(page, [...quiet, 'DayRowView', 'ItemRow']);
    await planDay(page);
    /** The clock `ms` on, read by the day plan at once; returns the new minute „HH:MM“. */
    const tick = (ms: number) =>
      page.evaluate((by) => {
        const g = globalThis as unknown as { __tp3Shift(ms: number): void; __appDayTick(): void };
        g.__tp3Shift(by);
        g.__appDayTick();
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }, ms);
    const expectQuiet = async (what: string, rows: number, items: number) => {
      await countsStill(page);
      const counts = await readRenderCount(page);
      console.log(`[tp3] renders for ${what}: ${JSON.stringify(counts)}`);
      expect(counts.DayRowView ?? 0, `${what}: the row that shows the minute`).toBeGreaterThan(0);
      expect(counts.DayRowView ?? 0, `${what}: at most the now line and the running element`).toBeLessThanOrEqual(rows);
      expect(counts.ItemRow ?? 0, `${what}: at most the running element`).toBeLessThanOrEqual(items);
      for (const name of quiet) expect(counts[name] ?? 0, `${what}: ${name} renders nothing for a tick`).toBe(0);
    };
    // 1) a minute on while the task runs: its tick moves, nothing else
    const run = row(page, 'tp3-lauf');
    await expect(run.locator('[data-runtick]')).toHaveCount(1);
    const share = (await run.getAttribute('data-run'))!;
    await countsStill(page);
    await startRenderCount(page);
    await tick(60_000);
    await expect(run).not.toHaveAttribute('data-run', share);
    await expectQuiet('einen Takt mit laufendem Element', 2, 1);
    // 2) past the task's end: the now line lies in the free time after it, its time on the left; the task is past
    const later = await tick(50 * 60_000);
    await expect(run).toHaveAttribute('data-past', '1');
    await expect(dayPage(page).locator('[data-daynow]')).toHaveAttribute('data-daynow', later);
    await expect(dayPage(page).locator('[data-dayrow="gap"][data-now]').locator('[data-daynow]')).toHaveCount(1);
    // 3) a minute on in the free time: the now line moves, no element renders
    await countsStill(page);
    await startRenderCount(page);
    const next = await tick(60_000);
    await expect(dayPage(page).locator('[data-daynow]')).toHaveAttribute('data-daynow', next);
    await expectQuiet('einen Takt in der freien Zeit', 2, 0);
  });

  // Nachbesserung r14-tp3 (R14-TP3-G1, B1; N372): card and capsule one unit; writing keeps the height
  test('(i) Kasterl so hoch wie seine Kapsel; Tipp und Schreiben ändern seine Höhe nicht, ein langer Titel ganz im Feld', async ({ page }, testInfo) => {
    await planDay(page, '/tagesplan', true);
    const box = async (l: Locator) => (await l.boundingBox())!;
    // a row with a clock time: the card's top and bottom on its capsule's (± 1 px), also a long title's taller row
    for (const id of ['tp3-termin', 'tp3-doku', 'tp3-lang-zeit']) {
      await row(page, id).scrollIntoViewIfNeeded();
      const cap = await box(row(page, id).locator('[data-capsule]'));
      const face = await box(card(page, id));
      expect(Math.abs(face.y - cap.y), `${id}: Oberkante wie die Kapsel`).toBeLessThanOrEqual(1);
      expect(Math.abs(face.y + face.height - (cap.y + cap.height)), `${id}: Unterkante wie die Kapsel`).toBeLessThanOrEqual(1);
    }
    if (isPhone(page)) return;
    /** The card's height and the timeline's top while `id` writes, and at rest after Esc (the details stay open). */
    const writeAndRest = async (id: string) => {
      await press(testInfo, card(page, id), { x: 24, y: 10 });
      await expect(field(page)).toBeFocused();
      const writing = { card: (await box(card(page, id))).height, rail: (await box(dayPage(page).locator('[data-dayrail]'))).y };
      const scroll = await field(page).evaluate((t: HTMLTextAreaElement) => ({ client: t.clientHeight, scroll: t.scrollHeight }));
      await page.keyboard.press('Escape');
      await expect(field(page)).toHaveCount(0);
      const rest = { card: (await box(card(page, id))).height, rail: (await box(dayPage(page).locator('[data-dayrail]'))).y };
      return { writing, rest, scroll };
    };
    // one line in „Heute ohne Uhrzeit“: before the tap (details closed), writing and after it the same height, the timeline stays
    await card(page, 'tp3-ohne').scrollIntoViewIfNeeded();
    const before = (await box(card(page, 'tp3-ohne'))).height;
    const one = await writeAndRest('tp3-ohne');
    expect(Math.abs(one.writing.card - before), 'eine Zeile: das Kasterl wächst beim Schreiben nicht').toBeLessThanOrEqual(1);
    expect(Math.abs(one.rest.card - before)).toBeLessThanOrEqual(1);
    expect(Math.abs(one.writing.rail - one.rest.rail), 'der Strahl rutscht beim Schreiben nicht').toBeLessThanOrEqual(1);
    expect(one.scroll.scroll).toBeLessThanOrEqual(one.scroll.client);
    // the long title, in the list and in the timeline: every line in the field (nothing cut off), the same height writing and at rest
    for (const id of ['tp3-lang', 'tp3-lang-zeit']) {
      await card(page, id).scrollIntoViewIfNeeded();
      const long = await writeAndRest(id);
      expect(long.scroll.scroll, `${id}: das Feld zeigt jede Zeile`).toBeLessThanOrEqual(long.scroll.client);
      if (testInfo.project.name === 'ipad') expect(long.scroll.client, `${id}: am iPad neben den Details drei Zeilen und mehr`).toBeGreaterThanOrEqual(3 * 18);
      expect(Math.abs(long.writing.card - long.rest.card), `${id}: schreibend so hoch wie in Ruhe`).toBeLessThanOrEqual(1);
    }
  });

  // Nachbesserung r14-tp3 (R14-TP3-G2, G3, G4): no empty band of past free time; the now time of a running element at its line, the
  // line up to the card; the timeline as wide as the head where the week's pool does not fit beside it, the bar's lane kept
  test('(j) vergangene freie Zeit ohne leeres Band; Jetzt-Zeit des laufenden Elements auf Höhe der Linie; Breite des Strahls', async ({ page }, testInfo) => {
    await planDay(page);
    // the morning as a picture beside the report (the picture sheet's demo day has no running element at its time)
    await testInfo.attach('vormittag-laufend', { body: await dayPage(page).locator('[data-dayrail]').screenshot(), contentType: 'image/png' });
    const past = await dayPage(page).locator('[data-dayrow="gap"][data-past="1"]').all();
    expect(past.length, 'the spec’s day has free time before now').toBeGreaterThan(0);
    for (const g of past) expect((await g.boundingBox())!.height, 'vergangene freie Zeit nur ein Schritt am Strahl').toBeLessThanOrEqual(21);
    const run = row(page, 'tp3-lauf');
    await run.scrollIntoViewIfNeeded();
    const share = Number(await run.getAttribute('data-run')) / 100;
    const cap = (await run.locator('[data-capsule]').boundingBox())!;
    const line = (await run.locator('[data-daynow]').boundingBox())!;
    const time = (await run.locator('[data-daynow] div[dir="auto"]').first().boundingBox())!;
    const face = (await card(page, 'tp3-lauf').boundingBox())!;
    const at = cap.y + share * cap.height;
    expect(Math.abs(line.y + line.height / 2 - at), 'die Linie auf dem Anteil der Kapsel').toBeLessThanOrEqual(2);
    expect(Math.abs(time.y + time.height / 2 - at), 'die Jetzt-Zeit auf Höhe der Linie').toBeLessThanOrEqual(2);
    expect(time.x + time.width, 'die Jetzt-Zeit links vom Strahl').toBeLessThanOrEqual(cap.x + 1);
    expect(line.x + line.width, 'die Linie reicht bis an die Kante des Kasterls').toBeGreaterThanOrEqual(face.x - 1);
    // the page keeps its bar's lane (scrollbar-gutter where bars take room: scrollArea.ts SCROLL_AREA_STABLE)
    await expect(dayPage(page).locator('[data-scrollarea][data-scrollgutter]')).toHaveCount(1);
    // the width: as wide as the head below the width where the pool fits beside (1024), at most 800 beside it (1440)
    const main = dayPage(page).locator('[data-daymain]');
    const head = dayPage(page).locator('[data-dayprogress]');
    const width = page.viewportSize()!.width;
    if (width >= 1440) expect((await main.boundingBox())!.width).toBeLessThanOrEqual(800);
    else expect((await main.boundingBox())!.width, 'der Strahl so breit wie der Kopf').toBeGreaterThanOrEqual((await head.boundingBox())!.width - 1);
    if (width >= 1440) {
      await page.setViewportSize({ width: 1024, height: 768 });
      await expect.poll(async () => (await main.boundingBox())!.width - (await head.boundingBox())!.width).toBeGreaterThanOrEqual(-1);
    }
  });
});

test.describe('Tagesplan: Zeitstrahl lesbar am Touch (r14-tp3)', { tag: ['@ipad', '@mobile', '@tagesplan'] }, () => {
  test('(g) Bereiche, Zeiten, freie Zeit und Kasterl ganz lesbar, jeder Kreis mindestens 44 px', async ({ page }) => {
    await planDay(page);
    const w = page.viewportSize()!.width;
    for (const id of ['tr-vormittag', 'tr-nachmittag']) {
      const range = dayPage(page).locator(`[data-range="${id}"]`);
      await range.scrollIntoViewIfNeeded();
      for (const text of await range.locator('div[dir="auto"]').all()) await expectLesbar(text, { name: `${w} Bereich ${id}` });
    }
    await expectLesbar(dayPage(page).locator('[data-dayrow="gap"]').filter({ hasText: /^frei · / }).first().locator('div[dir="auto"]').first(), { name: `${w} freie Zeit` });
    await expectLesbar(dayPage(page).locator('[data-dayloose] div[dir="auto"]').first(), { name: `${w} ohne Uhrzeit` });
    for (const id of ['tp3-termin', 'tp3-lauf', 'tp3-aufgabe', 'tp3-viel-1', 'tp3-doku', ROUTINE_DAY]) {
      const r = row(page, id);
      await r.scrollIntoViewIfNeeded();
      for (const text of await r.locator('div[dir="auto"]').all()) if (await text.isVisible()) await expectLesbar(text, { name: `${w} ${id}` });
      // an appointment has no circle (its sign is inert)
      if (id !== 'tp3-termin') await expectTouchZiel(check(r, id), 44, { name: `${w} Kreis ${id}` });
    }
  });

  test('(h) Profil „voll“: lange Namen in Bereichen, Liste und Strahl ganz lesbar, jeder Kreis mindestens 44 px', async ({ page }) => {
    await loadFullProfile(page);
    await gotoReady(page, '/tagesplan');
    await expect(dayPage(page).locator('[data-dayrail]')).toBeVisible();
    const w = page.viewportSize()!.width;
    const ranges = await dayPage(page).locator('[data-range]').all();
    expect(ranges.length, 'the profile has ranges').toBeGreaterThan(0);
    for (const range of ranges) {
      await range.scrollIntoViewIfNeeded();
      for (const text of await range.locator('div[dir="auto"]').all()) await expectLesbar(text, { name: `${w} Bereich ${await range.getAttribute('data-range')}` });
    }
    // the cards of the list and of the timeline (at most eight each: the profile's long titles and full meta lines)
    for (const scope of [dayPage(page).locator('[data-dayloose]'), dayPage(page).locator('[data-dayrail]')]) {
      const cards = (await scope.locator('[data-checkfor]').all()).slice(0, 8);
      for (const circle of cards) {
        const id = (await circle.getAttribute('data-checkfor'))!;
        const host = scope.locator(`[data-itemid="${id}"], [data-routineday="${id}"]`).first();
        await host.scrollIntoViewIfNeeded();
        for (const text of await host.locator('div[dir="auto"]').all()) {
          if (!(await text.isVisible())) continue;
          // the profile's 80-letter word is longer than any line of the phone's card: it breaks where the board's card breaks it
          const word = /Donaudampfschifffahrtselektrizitäten/.test((await text.textContent()) ?? '');
          await expectLesbar(text, { name: `${w} voll ${id}`, ...(word ? { ausnahme: { pruefung: 'trennung', grund: 'ein Wort länger als die Zeile (Profil „voll“), wie im Kasterl des Wochenboards' } } : {}) });
        }
        await expectTouchZiel(circle, 44, { name: `${w} voll Kreis ${id}` });
      }
    }
  });
});
