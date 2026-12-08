// „Heute“ im Tageslauf: Tages- und Wochenwechsel, „holen“ (Paket r13-g23; Auftrag runde13-los-m, Paket G23 mit G23-E1 bis E3;
// Robin V099 „ein Klick holt sie“, V390 „ergibt nur in akuteller woche sinn“, V414, V415 „Bleibt in „Heute“ mit Hinweis“).
// Die Uhr steht über fixClock kurz vor Mitternacht (23:59:48) und läuft weiter – die Tagesuhr der App dreht den Tag selbst, der
// Spec wartet mit expect.poll auf den Wechsel; nie page.clock, kein waitForTimeout (L-42). Szenen aus tests/web/heute.ts.
// Board (Maus 1440):
// - Di → Mi: die offene Di-Aufgabe bleibt in „Heute“ mit „seit Di“, die erledigte geht nach „Allgemein“, die Mi-Aufgabe kommt nach
//   „Heute“, der Rahmen heißt „Heute · Mi 4.“; gespeichert ist vorher und nachher dasselbe (0 geänderte Datensätze);
// - Render-Probe: der Tageswechsel rendert die Zeile der aktuellen Woche (> 0), keine künftige und keine vergangene (0);
// - So → Mo: „Heute“ wandert in die Zeile von KW 45, KW 44 hat keinen Rahmen mehr; darüber „1 offen aus KW 44 · holen“ (nur die
//   offene datierte Aufgabe – nicht die erledigte, nicht der Termin, nicht die ohne Datum); „holen“ bringt sie mit dem Montagsdatum
//   ans Ende von „Heute“ (ein Rückgängig-Eintrag, Toast), „Rückgängig“ bringt sie zurück in KW 44 mit ihrem Tag;
// - Mitternacht während eines Zugs: bis zum Ablegen bewegt sich kein Kasterl und der Rahmen nennt den alten Tag; nach dem Ablegen
//   kommt der Wechsel.
// Handy (390, Finger): Di → Mi wie im Board; So → Mo: die Seite geht in die neue Woche, dort „Heute“ und die Zeile „holen“ (ganz
// lesbar, 44 px), „holen“ und „Rückgängig“ wie im Board.
// iPad (820, Finger): die Zeile „holen“ über „Heute“ ganz lesbar, „holen“ 44 px, ein Tipp holt.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, test } from './fixtures';
import {
  HEUTE_COLUMN,
  HEUTE_NEXT_WEEK,
  HEUTE_PREV_WEEK,
  HEUTE_SLOT,
  HEUTE_WEEK,
  heuteItem,
  heuteScene,
  heuteSceneData,
  SPORT_COLUMN,
  storedHeuteItem,
  storedHeuteItems,
  UNI_COLUMN,
} from './heute';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const TUE = '2026-11-03';
const WED = '2026-11-04';
const SUN = '2026-11-01';
const MON = '2026-11-02';
const THU_44 = '2026-10-29';
/** Midnight Tuesday → Wednesday and Sunday → Monday (Vienna); the scenes start 12 s before it. */
const MIDNIGHT_WED = new Date('2026-11-04T00:00:00+01:00').getTime();
const MIDNIGHT_MON = new Date('2026-11-02T00:00:00+01:00').getTime();
const BEFORE = 12_000;
const DONE_AT = new Date('2026-11-03T08:00:00+01:00').getTime();

const frame = (week: string) => `${SCENE} [data-slotframe="${week}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;
const card = (id: string) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`;
const carryLine = (scope: string) => `${scope} [data-stagecarry="${HEUTE_COLUMN}"]`;
const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });

/** Tuesday 3 Nov in KW 45: an open and a done task of Tuesday, Wednesday's task, one without a date; KW 44 and KW 46 one each. */
function tuesdayData() {
  const data = heuteSceneData();
  data.items = [
    heuteItem('h-di', HEUTE_COLUMN, HEUTE_WEEK, 'Steuer abgeben', { date: TUE }),
    heuteItem('h-di-done', HEUTE_COLUMN, HEUTE_WEEK, 'Müll raus', { date: TUE, doneAt: DONE_AT }),
    heuteItem('h-mi', HEUTE_COLUMN, HEUTE_WEEK, 'Arzt anrufen', { date: WED }),
    heuteItem('h-free', HEUTE_COLUMN, HEUTE_WEEK, 'Bücher zurück'),
    heuteItem('h-prev', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Rad putzen'),
    heuteItem('h-next', HEUTE_COLUMN, HEUTE_NEXT_WEEK, 'Geschenk kaufen'),
    heuteItem('u-1', UNI_COLUMN, HEUTE_WEEK, 'Skript lesen'),
    heuteItem('u-2', UNI_COLUMN, HEUTE_NEXT_WEEK, 'Übung 3'),
    heuteItem('s-1', SPORT_COLUMN, HEUTE_WEEK, 'Laufen'),
  ];
  return data;
}

/**
 * Sunday 1 Nov in KW 44: an open task of Thursday (in „Heute“ with „seit Do“), Sunday's done task, a Friday appointment, one
 * without a date; Monday's task in KW 45.
 */
function sundayData() {
  const data = heuteSceneData();
  data.items = [
    heuteItem('h-do44', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Rad putzen', { date: THU_44 }),
    heuteItem('h-so', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Müll raus', { date: SUN, doneAt: DONE_AT - 86_400_000 * 2 }),
    heuteItem('h-fr', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Kino', { date: '2026-10-30', kind: 'event', start: '20:00', end: '22:00' }),
    heuteItem('h-free44', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Bücher zurück'),
    heuteItem('h-mo', HEUTE_COLUMN, HEUTE_WEEK, 'Arzt anrufen', { date: MON }),
    heuteItem('u-1', UNI_COLUMN, HEUTE_WEEK, 'Skript lesen'),
    heuteItem('s-1', SPORT_COLUMN, HEUTE_PREV_WEEK, 'Laufen'),
  ];
  return data;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
async function box(locator: Locator): Promise<Box> {
  const b = await boxOf(locator);
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}
const within = (c: Box, f: Box) => c.y >= f.y - 0.5 && c.y + c.h <= f.y + f.h + 0.5;

/** Does the board card stand inside the frame „Heute“ of `week`? */
async function inFrame(page: Page, id: string, week = HEUTE_WEEK): Promise<boolean> {
  return within(await box(page.locator(card(id))), await box(page.locator(frame(week))));
}

/** The page's clock (the anchored Date of fixClock). */
const pageNow = (page: Page) => page.evaluate(() => Date.now());

/** The scene was set up before midnight (else it took longer than the margin and the case says nothing). */
async function stillBefore(page: Page, midnight: number): Promise<void> {
  expect(await pageNow(page), 'the scene stood before midnight (it loaded within the margin)').toBeLessThan(midnight);
}

/**
 * Renders of WeekRow per week (r13-g23 render probe): a slim React-DevTools hook like installRenderCounter (tests/web/fixtures.ts),
 * but counted per row by its `row.week` – a new hook list is a render. Call before the page loads.
 */
async function installRowCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Fiber = { type?: unknown; child?: Fiber | null; sibling?: Fiber | null; alternate?: Fiber | null; memoizedState?: unknown; memoizedProps?: { row?: { week?: string } } };
    type Root = { current: Fiber };
    const roots = new Set<Root>();
    let nextId = 1;
    let on = false;
    let fibers: Fiber[] = [];
    let seen = new Set<unknown>();
    let counts: Record<string, number> = {};
    const isRow = (f: Fiber) => typeof f.type === 'function' && (f.type as { name?: string }).name === 'WeekRowImpl';
    const hook = {
      renderers: new Map<number, unknown>(),
      supportsFiber: true,
      inject(renderer: unknown) {
        const id = nextId++;
        hook.renderers.set(id, renderer);
        return id;
      },
      onScheduleFiberRoot() {},
      onCommitFiberRoot(_id: number, root: Root) {
        try {
          roots.add(root);
          if (!on) return;
          for (const fiber of fibers) {
            for (const f of [fiber, fiber.alternate]) {
              if (!f || f.memoizedState == null || seen.has(f.memoizedState)) continue;
              seen.add(f.memoizedState);
              const week = f.memoizedProps?.row?.week ?? '?';
              counts[week] = (counts[week] ?? 0) + 1;
            }
          }
        } catch {
          // a measuring error must never disturb React
        }
      },
      onPostCommitFiberRoot() {},
      onCommitFiberUnmount() {},
    };
    const w = window as unknown as Record<string, unknown>;
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
    w.__rowCounter = {
      start() {
        fibers = [];
        seen = new Set();
        counts = {};
        const weeks: string[] = [];
        for (const root of roots) {
          const stack: Fiber[] = [root.current];
          while (stack.length) {
            const f = stack.pop()!;
            if (isRow(f)) {
              fibers.push(f);
              weeks.push(f.memoizedProps?.row?.week ?? '?');
              if (f.memoizedState != null) seen.add(f.memoizedState);
              if (f.alternate?.memoizedState != null) seen.add(f.alternate.memoizedState);
            }
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
          }
        }
        on = true;
        return weeks;
      },
      read: () => ({ ...counts }),
    };
  });
}
const startRowCount = (page: Page) => page.evaluate(() => (window as unknown as { __rowCounter: { start(): string[] } }).__rowCounter.start());
const readRowCount = (page: Page) => page.evaluate(() => (window as unknown as { __rowCounter: { read(): Record<string, number> } }).__rowCounter.read());

/** Board at rest on Tuesday: „Heute · Di 3.“ with Tuesday's open and done task, Wednesday's task below it. */
async function expectTuesday(page: Page): Promise<void> {
  await expect(page.locator(frame(HEUTE_WEEK))).toHaveText('Heute · Di 3.');
  expect(await inFrame(page, 'h-di'), 'Tuesday’s open task in „Heute“').toBe(true);
  expect(await inFrame(page, 'h-di-done'), 'Tuesday’s done task in „Heute“').toBe(true);
  expect(await inFrame(page, 'h-mi'), 'Wednesday’s task waits in „Allgemein“').toBe(false);
  await expect(page.locator(card('h-di'))).not.toContainText('seit');
}

/** Board at rest on Wednesday (after the change): the cards where the derivation puts them, glided to their places. */
async function expectWednesday(page: Page): Promise<void> {
  await expect.poll(() => page.locator(frame(HEUTE_WEEK)).textContent(), { message: 'the day turned', timeout: 20_000 }).toBe('Heute · Mi 4.');
  await expect.poll(() => inFrame(page, 'h-mi'), { message: 'Wednesday’s task came into „Heute“' }).toBe(true);
  await expect.poll(() => inFrame(page, 'h-di-done'), { message: 'the done Tuesday task went to „Allgemein“' }).toBe(false);
  expect(await inFrame(page, 'h-di'), 'the open Tuesday task stays in „Heute“').toBe(true);
  await expect(page.locator(card('h-di'))).toContainText('seit Di');
  await expect(page.locator(card('h-di'))).toHaveAttribute('aria-label', /, seit Dienstag/);
  await expect(page.locator(card('h-mi'))).not.toContainText('seit');
}

test.describe('„Heute“ im Tageslauf im Wochenboard (Maus 1440)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('Di → Mi: offene Di-Aufgabe bleibt mit „seit Di“, erledigte nach „Allgemein“, Mi-Aufgabe nach „Heute“; 0 geänderte Datensätze', async ({ page }) => {
    await heuteScene(page, tuesdayData(), { now: MIDNIGHT_WED - BEFORE });
    await expectTuesday(page);
    const stored = await storedHeuteItems(page);
    await stillBefore(page, MIDNIGHT_WED);
    await page.locator(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`).screenshot({ path: test.info().outputPath('tageslauf-di.png') });
    await expectWednesday(page);
    expect(await storedHeuteItems(page), 'a new day writes nothing').toEqual(stored);
    // only KW 45 has the compartment, before and after
    for (const week of [HEUTE_PREV_WEEK, HEUTE_NEXT_WEEK]) await expect(page.locator(frame(week))).toHaveCount(0);
    await page.locator(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`).screenshot({ path: test.info().outputPath('tageslauf-mi.png') });
  });

  test('Render-Probe: der Tageswechsel rendert die Zeile der aktuellen Woche, keine künftige und keine vergangene', async ({ page }) => {
    await installRowCounter(page);
    await heuteScene(page, tuesdayData(), { now: MIDNIGHT_WED - BEFORE });
    await expectTuesday(page);
    const mounted = await startRowCount(page);
    expect(mounted, 'the current week and a later one are mounted').toEqual(expect.arrayContaining([HEUTE_WEEK, HEUTE_NEXT_WEEK]));
    await stillBefore(page, MIDNIGHT_WED);
    await expectWednesday(page);
    const counts = await readRowCount(page);
    expect(counts[HEUTE_WEEK] ?? 0, `the current row renders ${JSON.stringify(counts)}`).toBeGreaterThan(0);
    for (const week of mounted.filter((w) => w !== HEUTE_WEEK)) expect(counts[week] ?? 0, `${week} does not render ${JSON.stringify(counts)}`).toBe(0);
  });

  test('So → Mo: „Heute“ in der neuen Zeile, „1 offen aus KW 44 · holen“; holen → Montagsdatum am Ende von „Heute“; Rückgängig zurück', async ({ page }) => {
    await heuteScene(page, sundayData(), { now: MIDNIGHT_MON - BEFORE, week: HEUTE_PREV_WEEK });
    await expect(page.locator(frame(HEUTE_PREV_WEEK))).toHaveText('Heute · So 1.');
    expect(await inFrame(page, 'h-do44', HEUTE_PREV_WEEK), 'Thursday’s open task in „Heute“ on Sunday').toBe(true);
    await expect(page.locator(card('h-do44'))).toContainText('seit Do');
    await expect(page.locator(frame(HEUTE_WEEK))).toHaveCount(0);
    await expect(page.locator(carryLine(SCENE))).toHaveCount(0);
    const stored = await storedHeuteItems(page);
    await stillBefore(page, MIDNIGHT_MON);
    // Monday: the compartment in KW 45 with Monday's task, KW 44 a cell without compartments – its open task stays there
    await expect.poll(() => page.locator(frame(HEUTE_WEEK)).textContent(), { message: 'the week turned', timeout: 20_000 }).toBe('Heute · Mo 2.');
    await expect(page.locator(frame(HEUTE_PREV_WEEK))).toHaveCount(0);
    await expect.poll(() => inFrame(page, 'h-mo'), { message: 'Monday’s task in „Heute“' }).toBe(true);
    expect((await storedHeuteItem(page, 'h-do44'))?.week, 'nothing lands in the new week without „holen“').toBe(HEUTE_PREV_WEEK);
    await expect(page.locator(card('h-do44'))).not.toContainText('seit');
    expect(await storedHeuteItems(page), 'a new week writes nothing').toEqual(stored);
    // the line above „Heute“: only the open task with a date (not the done one, the appointment or the one without a date)
    const line = page.locator(carryLine(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`));
    await expect(line).toHaveText('1 offen aus KW 44 · holen');
    // once the row has settled: the line mounts with the week's change, the compartment takes its place below it a frame or a few
    // later (under load the measurement once caught it 5 px short)
    const overlap = async () => {
      const lb = await box(line);
      const fb = await box(page.locator(frame(HEUTE_WEEK)));
      return lb.y + lb.h - fb.y;
    };
    await expect.poll(overlap, { message: 'the line stands above „Heute“' }).toBeLessThanOrEqual(0.5);
    await line.screenshot({ path: test.info().outputPath('tageslauf-holen-zeile.png') });
    await line.getByRole('button', { name: '1 offen aus KW 44 holen' }).click();
    await expect(toast(page)).toContainText('1 aus KW 44 geholt');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-do44'))?.week).toBe(HEUTE_WEEK);
    expect(await storedHeuteItem(page, 'h-do44')).toMatchObject({ date: MON });
    // at the end of „Heute“, after Monday's own task
    await expect.poll(() => inFrame(page, 'h-do44'), { message: 'fetched into „Heute“' }).toBe(true);
    expect((await box(page.locator(card('h-do44')))).y).toBeGreaterThan((await box(page.locator(card('h-mo')))).y);
    await expect(page.locator(carryLine(SCENE))).toHaveCount(0);
    for (const id of ['h-so', 'h-fr', 'h-free44']) expect((await storedHeuteItem(page, id))?.week, `${id} stays`).toBe(HEUTE_PREV_WEEK);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => await storedHeuteItem(page, 'h-do44')).toMatchObject({ week: HEUTE_PREV_WEEK, date: THU_44 });
    await expect(line).toHaveText('1 offen aus KW 44 · holen');
  });

  test('Mitternacht während eines Zugs: bis zum Ablegen bewegt sich kein Kasterl, danach kommt der Wechsel', async ({ page }) => {
    await heuteScene(page, tuesdayData(), { now: MIDNIGHT_WED - BEFORE });
    await expectTuesday(page);
    // lift „Skript lesen“ (Uni) with the mouse and hold it in the middle of the board, clear of the edges' auto-scroll
    const u = await box(page.locator(card('u-1')));
    const grip = { x: u.x + u.w * 0.25, y: u.y + u.h / 2 };
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(grip.x, grip.y + 2 * i);
    await expect(page.locator('[data-dragghost]'), 'the card is lifted').toHaveCount(1);
    const hold = { x: grip.x, y: 480 };
    for (let i = 1; i <= 10; i++) await page.mouse.move(grip.x, grip.y + 12 + ((hold.y - grip.y - 12) * i) / 10);
    // the cards of „Alltag“ relative to their row (a scroll or a gap elsewhere is no move of theirs)
    const ids = ['h-di', 'h-di-done', 'h-mi', 'h-free'];
    const row = page.locator(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`);
    const places = async () => {
      const r = await box(row);
      return Promise.all(ids.map(async (id) => ((b) => ({ x: b.x - r.x, y: b.y - r.y }))(await box(page.locator(card(id))))));
    };
    const before = await places();
    await stillBefore(page, MIDNIGHT_WED);
    // past midnight (the day clock ticked at 00:00:00) with the card still held
    await expect.poll(() => pageNow(page), { message: 'midnight passed', timeout: 20_000 }).toBeGreaterThan(MIDNIGHT_WED + 1500);
    await expect(page.locator('[data-dragghost]'), 'still held').toHaveCount(1);
    await expect(page.locator(frame(HEUTE_WEEK)), 'the frame still names Tuesday').toHaveText('Heute · Di 3.');
    const during = await places();
    for (let i = 0; i < ids.length; i++) {
      expect(Math.abs(during[i].y - before[i].y), `${ids[i]} did not move`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(during[i].x - before[i].x), `${ids[i]} did not move`).toBeLessThanOrEqual(0.5);
    }
    // the drop: now the day turns
    await page.mouse.up();
    await expect(page.locator('[data-dragghost]'), 'dropped').toHaveCount(0);
    await expectWednesday(page);
  });
});

// --- phone ---------------------------------------------------------------------------------------------------------------------

const PAGE = (week: string) => `${SCENE} [data-mpage="${week}"]`;
const phoneFrame = (week: string) => `${PAGE(week)} [data-mslotframe="${week}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;
const phoneCard = (page: Page, week: string, title: string) => page.locator(`${PAGE(week)} [role="button"][aria-label^="${title}"]`).first();
async function inPhoneFrame(page: Page, week: string, title: string): Promise<boolean> {
  return within(await box(phoneCard(page, week, title)), await box(page.locator(phoneFrame(week))));
}

test.describe('„Heute“ im Tageslauf am Handy (390, Finger)', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('Di → Mi: „Heute · Mi 4.“, die offene Di-Aufgabe mit „seit Di“, die erledigte nach „Allgemein“, die Mi-Aufgabe nach „Heute“', async ({ page }) => {
    await heuteScene(page, tuesdayData(), { now: MIDNIGHT_WED - BEFORE });
    await expect(page.locator(phoneFrame(HEUTE_WEEK))).toHaveText('Heute · Di 3.');
    expect(await inPhoneFrame(page, HEUTE_WEEK, 'Steuer abgeben')).toBe(true);
    expect(await inPhoneFrame(page, HEUTE_WEEK, 'Arzt anrufen')).toBe(false);
    const stored = await storedHeuteItems(page);
    await stillBefore(page, MIDNIGHT_WED);
    await expect.poll(() => page.locator(phoneFrame(HEUTE_WEEK)).textContent(), { message: 'the day turned', timeout: 20_000 }).toBe('Heute · Mi 4.');
    await expect.poll(() => inPhoneFrame(page, HEUTE_WEEK, 'Arzt anrufen'), { message: 'Wednesday’s task in „Heute“' }).toBe(true);
    await expect.poll(() => inPhoneFrame(page, HEUTE_WEEK, 'Müll raus'), { message: 'the done one in „Allgemein“' }).toBe(false);
    expect(await inPhoneFrame(page, HEUTE_WEEK, 'Steuer abgeben')).toBe(true);
    await expect(phoneCard(page, HEUTE_WEEK, 'Steuer abgeben')).toContainText('seit Di');
    expect(await storedHeuteItems(page), 'a new day writes nothing').toEqual(stored);
  });

  test('So → Mo: die Seite der neuen Woche mit „Heute“ und „1 offen aus KW 44 · holen“ (ganz lesbar, 44 px); holen, Rückgängig', async ({ page }) => {
    await heuteScene(page, sundayData(), { now: MIDNIGHT_MON - BEFORE, week: HEUTE_PREV_WEEK });
    await expect(page.locator(phoneFrame(HEUTE_PREV_WEEK))).toHaveText('Heute · So 1.');
    await expect(page.locator(carryLine(SCENE))).toHaveCount(0);
    await stillBefore(page, MIDNIGHT_MON);
    await expect.poll(() => page.locator(phoneFrame(HEUTE_WEEK)).textContent(), { message: 'the week turned', timeout: 20_000 }).toBe('Heute · Mo 2.');
    await expect(page.locator(phoneFrame(HEUTE_PREV_WEEK))).toHaveCount(0);
    // the page followed the week (it stood on the current one)
    const line = page.locator(carryLine(PAGE(HEUTE_WEEK)));
    await expect(line).toHaveText('1 offen aus KW 44 · holen');
    const fetch = line.getByRole('button', { name: '1 offen aus KW 44 holen' });
    await expect.poll(async () => {
      const b = await boxOf(fetch);
      return b.x >= 0 && b.x + b.width <= 390;
    }, { message: 'the page of KW 45 is in view' }).toBe(true);
    await expectLesbar(line, { name: 'Zeile „holen“ am Handy' });
    await expectTouchZiel(fetch, 44, { name: '„holen“ am Handy' });
    await line.screenshot({ path: test.info().outputPath('tageslauf-handy-holen.png') });
    await fetch.click();
    await expect(toast(page)).toContainText('1 aus KW 44 geholt');
    await expect.poll(async () => await storedHeuteItem(page, 'h-do44')).toMatchObject({ week: HEUTE_WEEK, date: MON });
    await expect.poll(() => inPhoneFrame(page, HEUTE_WEEK, 'Rad putzen'), { message: 'fetched into „Heute“' }).toBe(true);
    await expect(page.locator(carryLine(SCENE))).toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => await storedHeuteItem(page, 'h-do44')).toMatchObject({ week: HEUTE_PREV_WEEK, date: THU_44 });
    await expect(line).toHaveText('1 offen aus KW 44 · holen');
  });
});

test.describe('„Heute“: die Zeile „holen“ am iPad (820, Finger)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  test('Montag: „1 offen aus KW 44 · holen“ über „Heute“ ganz lesbar, „holen“ 44 px; ein Tipp holt mit dem Montagsdatum', async ({ page }) => {
    await heuteScene(page, sundayData(), { now: new Date('2026-11-02T10:00:00+01:00').getTime() });
    const line = page.locator(carryLine(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`));
    await expect(line).toHaveText('1 offen aus KW 44 · holen');
    const fetch = line.getByRole('button', { name: '1 offen aus KW 44 holen' });
    await expectLesbar(line, { name: 'Zeile „holen“ am iPad' });
    await expectTouchZiel(fetch, 44, { name: '„holen“ am iPad' });
    await line.screenshot({ path: test.info().outputPath('tageslauf-ipad-holen.png') });
    await fetch.click();
    await expect.poll(async () => await storedHeuteItem(page, 'h-do44')).toMatchObject({ week: HEUTE_WEEK, date: MON });
    await expect.poll(() => inFrame(page, 'h-do44'), { message: 'fetched into „Heute“' }).toBe(true);
  });

  test('R13-G23-B3: die lange Zeile „12 offen aus früheren Wochen · holen“ ganz lesbar, „holen“ 44 px', async ({ page }) => {
    // open dated tasks of two past weeks: the line names „früheren Wochen“ with a two-digit number (the longest form)
    const data = sundayData();
    for (let i = 0; i < 5; i++) data.items.push(heuteItem(`p44-${i}`, HEUTE_COLUMN, HEUTE_PREV_WEEK, `Offen ${i}`, { date: THU_44 }));
    for (let i = 0; i < 6; i++) data.items.push(heuteItem(`p43-${i}`, HEUTE_COLUMN, '2026-W43', `Alt ${i}`, { date: '2026-10-22' }));
    await heuteScene(page, data, { now: new Date('2026-11-02T10:00:00+01:00').getTime() });
    const line = page.locator(carryLine(`${SCENE} [data-boardweek="${HEUTE_WEEK}"]`));
    await expect(line).toHaveText(/^\d\d offen aus früheren Wochen · holen$/);
    const fetch = line.getByRole('button', { name: /offen aus früheren Wochen holen$/ });
    await expectLesbar(line, { name: 'lange Zeile „holen“ am iPad' });
    await expectTouchZiel(fetch, 44, { name: '„holen“ am iPad (lange Zeile)' });
    await line.screenshot({ path: test.info().outputPath('tageslauf-ipad-holen-lang.png') });
  });
});
