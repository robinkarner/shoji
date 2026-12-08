// r13-g30 (Auftrag runde13-gestaltung, Paket G30; a proposal of the Leitung beyond V431 „datums auwahl generell zb bei wh
// unzufriedenstllend standard datumsfeld“, V074 „kein freier Datumswähler“): the middle of the details' week stepper opens the
// date picker in „week or day“ instead of the week list −4 … +4. Coarse criteria: (a) every week and every day reachable with one
// window, the result the same as through ‹ › (a week: weekday and clock time stay) or „Tag“ (a day: week and day set); (b) no
// one-click way of the old list (−1, +1, +2, +4) gets longer – ‹ › stay, „Vorige Woche“ and „In 4 Wochen“ are quick choices;
// (c) the details latency holds (measured at the production export, not here); (d) changed specs reasoned, nothing softened.
// The decisions G30-E1 (the week cell picks the week, a day week and day; the item's week a band, its day the face; ← from a
// Monday reaches the week cell; busy days dotted) and G30-E2 (docked under the stepper's middle, quick choices `weekOrDay`,
// „Woche wählen: …“ with `aria-haspopup="dialog"`).
// Test data: the default seed (today Friday 2026-10-09, KW 41); a plain open task of KW 41 with a day, given a clock time.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, scrimArmed, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const ROUTINES = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const WEEK_TOAST = 'Einzelne Tage verschiebst du im Kalender';
/** Screenshots of the changed places for the proof (only when asked: R13G30_SHOTS=<folder>). */
const SHOTS = process.env.R13G30_SHOTS;

interface Row {
  id: string;
  title: string;
  week: string;
  date?: string;
  start?: string;
  end?: string;
  doneAt?: number;
  recurrenceId?: string;
  kind?: string;
  columnId?: string;
  sortKey?: string;
}

async function readItems(page: Page): Promise<Row[]> {
  return page.evaluate(
    () =>
      new Promise<Row[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items', 'readonly').objectStore('items').getAll();
          all.onsuccess = () => {
            resolve(all.result as Row[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}
const stored = async (page: Page, id: string) => (await readItems(page)).find((i) => i.id === id);

async function putItems(page: Page, rows: Row[]): Promise<void> {
  await page.evaluate(
    (list) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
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
}

/** Calendar arithmetic of the test itself (UTC days; the app computes without Date). */
function plusDays(date: string, n: number): string {
  const t = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
/** The picker's text for a day: „9.10.2026“. */
const fieldText = (date: string) => `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}.${date.slice(0, 4)}`;

/** A plain open task of KW 41 with a day, given the clock time 09:30–10:15 (then the page reloads: the app reads it at its start). */
async function timedTask(page: Page, path = '/?item=<id>'): Promise<Row> {
  await gotoReady(page, '/');
  const it = (await readItems(page)).filter((i) => i.week === W41 && !!i.date && !i.doneAt && !i.recurrenceId).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  expect(it, 'a plain seed task of KW 41 with a day').toBeDefined();
  const row = { ...it, start: '09:30', end: '10:15' };
  await putItems(page, [row]);
  await gotoReady(page, path.replace('<id>', it.id));
  return row;
}

const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const pickButton = (page: Page) => details(page).getByRole('button', { name: /^Woche wählen: / });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Woche wählen' });
const picker = (page: Page) => page.locator('[data-datepicker]');
const field = (page: Page) => picker(page).locator('[data-dpinput]');
const preview = (page: Page) => picker(page).locator('[data-dppreview]');
const monthHead = (page: Page) => picker(page).locator('[data-dpmonth]');
const kwCell = (page: Page, week: string) => picker(page).locator(`[data-dpkw="${week}"]`);
const pickRow = (page: Page, week: string) => picker(page).locator(`[data-dprow="${week}"]`);
const dayCell = (page: Page, date: string) => picker(page).locator(`[data-dpcell="${date}"]`);
const quick = (page: Page, key: string) => picker(page).locator(`[data-dpquick="${key}"]`);
const toast = (page: Page) => page.getByRole('alert');
const active = (page: Page) => page.evaluate(() => {
  const d = (document.activeElement as HTMLElement | null)?.dataset;
  return d?.dpkw ? `kw:${d.dpkw}` : d?.dpcell ? `day:${d.dpcell}` : null;
});
/** The band of a row: its first child's face (accentWash for the picked week since r14-fa, controlHover under the pointer, else none). */
const band = (page: Page, week: string) => pickRow(page, week).evaluate((el) => getComputedStyle(el.firstElementChild as Element).backgroundColor);

/** Scrolls the details' content (their scrolling node) up by `dy` px. */
async function scrollDetailsBy(page: Page, dy: number): Promise<void> {
  await details(page).evaluate((panel, by) => {
    for (const el of panel.querySelectorAll<HTMLElement>('*')) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + by) {
        el.scrollTop += by;
        return;
      }
    }
    throw new Error('no scrolling node in the details');
  }, dy);
}

type Press = 'click' | 'tap';
const press = (l: Locator, how: Press) => (how === 'tap' ? l.tap() : l.click());

/** Undo: the toast's „Rückgängig“ at the touch (no keyboard), Strg+Z with the mouse. */
async function undo(page: Page, how: Press): Promise<void> {
  if (how === 'tap') await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
  else await page.keyboard.press('Control+z');
}

/** Opens the picker from the stepper's middle; at the touch the opening tap's ghost click must not close it. */
async function openPicker(page: Page, how: Press): Promise<void> {
  await press(pickButton(page), how);
  await expect(dialog(page)).toBeVisible();
  if (how === 'tap') {
    await scrimArmed(page);
    await expect(dialog(page), 'the opening tap does not close it').toBeVisible();
  }
}

/** The weekday and clock time stay: the same day of the week in the target week, the same start and end. */
async function expectShifted(page: Page, before: Row, weeks: number): Promise<void> {
  await expect.poll(async () => (await stored(page, before.id))?.date).toBe(plusDays(before.date!, weeks * 7));
  const after = (await stored(page, before.id))!;
  expect({ start: after.start, end: after.end }).toEqual({ start: before.start, end: before.end });
}

/** Back as before: week and day. */
async function expectBack(page: Page, before: Row): Promise<void> {
  await expect.poll(async () => (await stored(page, before.id))?.week).toBe(before.week);
  expect((await stored(page, before.id))?.date).toBe(before.date);
}

/**
 * The acceptance of requirement 1 on every platform: the week cell six weeks on (weekday and clock time stay), a day in another
 * month (week and day), „Vorige Woche“ and „In 4 Wochen“ as the list's rows −1 and +4 (the item lies in this week) – each one
 * undo entry that brings back both.
 */
async function acceptance(page: Page, item: Row, how: Press): Promise<void> {
  // the week cell of KW 47 (six weeks on, in November)
  await openPicker(page, how);
  await press(picker(page).locator('[data-dpnext]'), how);
  await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2026-11');
  await press(kwCell(page, '2026-W47'), how);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W47');
  await expectShifted(page, item, 6);
  await expect(toast(page)).toContainText('KW 47');
  await undo(page, how);
  await expectBack(page, item);
  // a day in another month: Wednesday 18 November – week and day, the clock time stays
  await openPicker(page, how);
  await press(picker(page).locator('[data-dpnext]'), how);
  await press(dayCell(page, '2026-11-18'), how);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-11-18');
  const there = (await stored(page, item.id))!;
  expect({ week: there.week, start: there.start, end: there.end }).toEqual({ week: '2026-W47', start: item.start, end: item.end });
  await undo(page, how);
  await expectBack(page, item);
  // „Vorige Woche“ and „In 4 Wochen“: the old list's rows −1 and +4 (the item lies in this week)
  for (const [key, weeks] of [
    ['lastWeek', -1],
    ['in4Weeks', 4],
  ] as const) {
    await openPicker(page, how);
    await press(quick(page, key), how);
    await expect(dialog(page)).toHaveCount(0);
    await expectShifted(page, item, weeks);
    await undo(page, how);
    await expectBack(page, item);
  }
}

test.describe('r13-g30: Maus 1440', { tag: ['@desktop', '@details', '@board'] }, () => {
  test('(a) angedockt unter der Mitte, Feld mit dem Tag, sieben Schnellwahlen, Woche als Band und Tag als Fläche; KW-Zelle in sechs Wochen, Tag im anderen Monat, Vorige Woche und In 4 Wochen – je ein Rückgängig', async ({ page }) => {
    const item = await timedTask(page);
    const pick = pickButton(page);
    await expect(pick).toHaveAccessibleName(/^Woche wählen: KW 41 · /);
    await expect(pick).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(pick).toHaveAttribute('aria-expanded', 'false');
    // Nacharbeit Los 1.0.2-C (L-78): since r14-kf (E32) the section „Kategorie“ stands above „Woche“ also without categories, the
    // stepper at 1440 × 900 lower – as the details open, the window (454 px) has no room under it any more (437 + 4 + 454 > 892)
    // and none above: datePickerFrame stands it whole at the window's bottom edge, under the stepper (side „clamped“). Where it
    // fits – here with the details scrolled up by 80 px – it docks 4 px under the middle.
    await pick.click();
    await expect(dialog(page)).toBeVisible();
    await expect(pick).toHaveAttribute('aria-expanded', 'true');
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    let pb = await boxOf(pick);
    let box = await boxOf(dialog(page));
    expect(box.width).toBe(280);
    if (pb.y + pb.height + 4 + box.height <= 900 - 8) expect(Math.abs(box.y - (pb.y + pb.height + 4)), 'under the middle').toBeLessThanOrEqual(1.5);
    else {
      expect(Math.abs(box.y + box.height - (900 - 8)), 'no room under it: at the bottom edge').toBeLessThanOrEqual(0.5);
      expect(box.y, 'not over the stepper').toBeGreaterThanOrEqual(pb.y + pb.height - 0.5);
    }
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await scrollDetailsBy(page, 80);
    await expect.poll(async () => (await boxOf(pick)).y, 'the details scrolled up').toBeLessThanOrEqual(pb.y - 79);
    await pick.click();
    await expect(dialog(page)).toBeVisible();
    // docked under the middle (4 px), whole in the window, 280 wide
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    pb = await boxOf(pick);
    box = await boxOf(dialog(page));
    expect(box.width).toBe(280);
    expect(Math.abs(box.y - (pb.y + pb.height + 4)), 'under the middle').toBeLessThanOrEqual(1.5);
    expect(box.x + box.width).toBeLessThanOrEqual(1440 - 8 + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(900 - 8 + 0.5);
    // the field: the item's day, marked; the quick choices of „week or day“
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(fieldText(item.date!));
    await expect(picker(page).locator('[data-dpquick]')).toHaveCount(7);
    expect(await picker(page).locator('[data-dpquick]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dpquick')))).toEqual(['today', 'tomorrow', 'lastWeek', 'thisWeek', 'nextWeek', 'in2Weeks', 'in4Weeks']);
    // the item's week a band (accentWash, r14-fa), its number accentInk; its day the face; the other rows plain
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2026-10');
    await expect(pickRow(page, W41)).toHaveAttribute('data-dpstate', /\bselected\b/);
    await expect(kwCell(page, W41)).toHaveAttribute('aria-selected', 'true');
    await expect(dayCell(page, item.date!)).toHaveAttribute('data-dpstate', /\bselected\b/);
    const plain = await band(page, '2026-W42');
    expect(await band(page, W41), 'the picked week’s band').not.toBe(plain);
    // the pointer on a week cell lights its row (what a press there picks), the other rows stay
    await kwCell(page, '2026-W43').hover();
    await expect.poll(() => band(page, '2026-W43')).not.toBe(plain);
    expect(await band(page, '2026-W42')).toBe(plain);
    expect((await boxOf(kwCell(page, '2026-W43'))).height).toBe(32);
    if (SHOTS) await dialog(page).screenshot({ path: `${SHOTS}/1440-fenster.png` });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await acceptance(page, item, 'click');
  });

  test('Esc schließt nur das Fenster (Fokus an „Woche wählen“, Details offen); ein Klick daneben schließt nur das Fenster; ein Tag derselben Woche setzt nur den Tag', async ({ page }) => {
    const item = await timedTask(page);
    const pick = pickButton(page);
    await pick.click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(pick).toBeFocused();
    await expect(details(page)).toHaveAttribute('data-detailsitem', item.id);
    expect((await stored(page, item.id))?.week).toBe(W41);
    // a click beside – on another card, which it would choose without the window – closes only the window
    const other = await boxOf(await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([data-itemid="${item.id}"])`), { inset: { top: 200, bottom: 160, right: 420 } }));
    await pick.click();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
    await expect(dialog(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', item.id);
    // a day of the same week: the day only, as „Tag“ (the week stays, no toast of a move)
    const sameWeek = [0, 1, 2, 3, 4].map((n) => plusDays('2026-10-05', n)).find((d) => d !== item.date)!;
    await pick.click();
    await dayCell(page, sameWeek).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe(sameWeek);
    const after = (await stored(page, item.id))!;
    expect({ week: after.week, start: after.start, end: after.end }).toEqual({ week: W41, start: item.start, end: item.end });
    await page.keyboard.press('Control+z');
    await expectBack(page, item);
  });

  test('Tastatur (G30-E1): ↓ aus dem Feld auf den Tag, ← vom Montag auf die KW-Zelle, ↑/↓ wochenweise, → auf den Montag, Enter auf der KW verschiebt; getippt „kw 46“ rahmt die Woche, „15.11.“ den Tag', async ({ page }) => {
    const item = await timedTask(page);
    await pickButton(page).click();
    await expect(field(page)).toBeFocused();
    // typed: a week names its row, a day its cell – nothing is taken yet
    await field(page).fill('kw 46');
    await expect(preview(page)).toHaveText('KW 46 · 9.–15. Nov 2026');
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2026-11');
    await expect(pickRow(page, '2026-W46')).toHaveAttribute('data-dpcandidate', '1');
    await field(page).fill('15.11.');
    await expect(preview(page)).toHaveText('Sonntag, 15. November 2026 · KW 46');
    await expect(dayCell(page, '2026-11-15')).toHaveAttribute('data-dpcandidate', '1');
    if (SHOTS) await dialog(page).screenshot({ path: `${SHOTS}/1440-getippt.png` });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect((await stored(page, item.id))?.date).toBe(item.date);
    // the keys, opened afresh
    await pickButton(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => active(page)).toBe(`day:${item.date}`);
    const keys: [string, string][] = [
      ['Home', 'day:2026-10-05'],
      ['ArrowLeft', `kw:${W41}`],
      ['ArrowDown', 'kw:2026-W42'],
      ['ArrowRight', 'day:2026-10-12'],
      ['ArrowLeft', 'kw:2026-W42'],
      ['ArrowUp', `kw:${W41}`],
      ['ArrowDown', 'kw:2026-W42'],
    ];
    for (const [key, at] of keys) {
      await page.keyboard.press(key);
      await expect.poll(() => active(page), key).toBe(at);
    }
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W42');
    await expectShifted(page, item, 1);
    await expect(pickButton(page)).toBeFocused();
    // typed and Enter: „kw 46“ moves the week (weekday and clock time stay)
    await page.keyboard.press('Control+z');
    await expectBack(page, item);
    await pickButton(page).click();
    await field(page).fill('kw 46');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W46');
    await expectShifted(page, item, 5);
  });

  test('Belegung (G30-E1): ein Punkt genau an den Tagen mit offenem anderem Element – keiner am eigenen Tag allein, keiner an einem erledigten', async ({ page }) => {
    await gotoReady(page, '/');
    const all = await readItems(page);
    const it = all.filter((i) => i.week === W41 && !!i.date && !i.doneAt && !i.recurrenceId && !i.kind).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    // known days in March 2027: the item alone on Wednesday 17, an open task on Wednesday 10, a done one on Thursday 11
    const own: Row = { ...it, week: '2027-W11', date: '2027-03-17' };
    const open: Row = { ...it, id: 'g30-open', title: 'G30 offen', week: '2027-W10', date: '2027-03-10', sortKey: 'a0' };
    const done: Row = { ...it, id: 'g30-done', title: 'G30 erledigt', week: '2027-W10', date: '2027-03-11', sortKey: 'a1', doneAt: Date.UTC(2026, 9, 9) };
    await putItems(page, [own, open, done]);
    await gotoReady(page, `/?item=${it.id}`);
    await pickButton(page).click();
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2027-03');
    const dotted = () => picker(page).locator('[data-dpcell]').evaluateAll((els) => els.filter((e) => e.querySelector('[data-dpmark]')).map((e) => e.getAttribute('data-dpcell')));
    const grid = () => picker(page).locator('[data-dpcell]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dpcell')!));
    const expected = async () => {
      const days = new Set(await grid());
      const items = await readItems(page);
      return [...new Set(items.filter((i) => i.id !== it.id && !i.doneAt && !!i.date && days.has(i.date)).map((i) => i.date!))].sort();
    };
    const marked = (await dotted()).sort();
    test.info().annotations.push({ type: 'marks-march', description: JSON.stringify(marked) });
    expect(marked).toEqual(await expected());
    expect(marked).toContain('2027-03-10');
    expect(marked, 'a done item marks nothing').not.toContain('2027-03-11');
    expect(marked, 'the item alone on its day: no dot').not.toContain('2027-03-17');
    // the dot: 4 px, ink2 (on the picked day accentContrast)
    const dot = await dayCell(page, '2027-03-10').locator('[data-dpmark]').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, color: getComputedStyle(el).backgroundColor };
    });
    expect({ w: dot.w, h: dot.h }).toEqual({ w: 4, h: 4 });
    if (SHOTS) await dialog(page).screenshot({ path: `${SHOTS}/1440-belegung.png` });
    // paging: each month read at its first look, the same rule (the seed's own days in the months back)
    for (const month of ['2027-02', '2027-01', '2026-12']) {
      await picker(page).locator('[data-dpprev]').click();
      await expect(monthHead(page)).toHaveAttribute('data-dpmonth', month);
      expect((await dotted()).sort(), month).toEqual(await expected());
    }
  });

  test('Routine-Kasterl mit Punkten: dieselbe Rückmeldung wie ‹ › – der Toast, keine Änderung (KW-Zelle, Schnellwahl, Tag einer anderen Woche)', async ({ page }) => {
    const id = `rt-1~${W41}`;
    await gotoReady(page, ROUTINES);
    await expect(page.locator(`${SCENE} [data-routinecheck="rt-1"]`)).toHaveCount(1);
    await page.locator(`${SCENE} [data-itemid="${id}"]`).click({ position: { x: 12, y: 8 } });
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    const before = (await stored(page, id))!;
    // ‹ ›: the toast, nothing changes
    await details(page).getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(toast(page)).toContainText(WEEK_TOAST);
    expect((await stored(page, id))?.week).toBe(W41);
    // the picker: the same answer on each way that changes the week
    for (const choose of [() => kwCell(page, '2026-W43').click(), () => quick(page, 'nextWeek').click(), () => dayCell(page, '2026-10-21').click()]) {
      // the toast before goes first (5 s), so the answer below is this way's own
      await expect(toast(page)).toHaveCount(0, { timeout: 8000 });
      await pickButton(page).click();
      await expect(dialog(page)).toBeVisible();
      await choose();
      await expect(dialog(page)).toHaveCount(0);
      await expect(toast(page)).toContainText(WEEK_TOAST);
      const now = (await stored(page, id))!;
      expect({ week: now.week, date: now.date }).toEqual({ week: before.week, date: before.date });
    }
  });

  test('Render-Probe: bei offenem Fenster 3× blättern und 10 Fokusschritte – Inspector 0 (das Fenster selbst > 0); Gegenfall: eine Wahl rendert die Details', async ({ page }) => {
    const item = await timedTask(page, '/?item=<id>&hud=1');
    await expect(details(page)).toHaveAttribute('data-detailsitem', item.id);
    const windowStart = (label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
    const windowStop = () => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    await pickButton(page).click();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page);
    expect(await windowStart('g30-paging')).toBe(true);
    for (const month of ['2026-11', '2026-12', '2027-01']) {
      await picker(page).locator('[data-dpnext]').click();
      await expect(monthHead(page)).toHaveAttribute('data-dpmonth', month);
    }
    // ten focus steps in the grid (from the field into it, then the arrows, one onto a week cell)
    await field(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => active(page)).not.toBeNull();
    // each key moves the stop (an ← on a Monday onto its week cell, a → there onto the Monday)
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      const at = await active(page);
      await page.keyboard.press(key);
      await expect.poll(() => active(page), key).not.toBe(at);
    }
    await page.waitForTimeout(300);
    const paging = await windowStop();
    test.info().annotations.push({ type: 'renders-paging', description: JSON.stringify(paging) });
    expect(paging.Inspector ?? 0, 'Inspector').toBe(0);
    expect(paging.DatePicker ?? 0, 'the window itself renders (paging, the stop)').toBeGreaterThanOrEqual(13);
    // counter case in the same run: a pick (Enter on the focused day) renders the details
    expect(await windowStart('g30-pick')).toBe(true);
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    const picked = await windowStop();
    test.info().annotations.push({ type: 'renders-pick', description: JSON.stringify(picked) });
    expect(picked.Inspector ?? 0, 'Inspector after a pick').toBeGreaterThanOrEqual(1);
    await expect.poll(async () => (await stored(page, item.id))?.week).not.toBe(W41);
  });
});

test.describe('r13-g30: iPad hoch 820 (Touch)', { tag: ['@ipad', '@details'] }, () => {
  // r14-sl1 (E19, L-78): the board's details stand beside it from 768 px (überholt: the overlay)
  test('Leiste neben dem Board: angedockt, 376 breit, kein Fokus im Feld, KW-Zellen und Tage ≥ 44 px; KW-Zelle in sechs Wochen, Tag im anderen Monat, Vorige Woche und In 4 Wochen – je ein Rückgängig', async ({ page }) => {
    const item = await timedTask(page);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await openPicker(page, 'tap');
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    const box = await boxOf(dialog(page));
    expect(box.width).toBe(376);
    expect(box.x).toBeGreaterThanOrEqual(8 - 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(820 - 8 + 0.5);
    expect(box.y).toBeGreaterThanOrEqual(8 - 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(1180 - 8 + 0.5);
    await expect(field(page)).not.toBeFocused();
    for (const w of ['2026-W40', W41, '2026-W42', '2026-W43', '2026-W44', '2026-W45']) {
      const b = await boxOf(kwCell(page, w));
      expect(Math.min(b.width, b.height), w).toBeGreaterThanOrEqual(44);
    }
    for (const d of ['2026-10-05', '2026-10-21', '2026-11-08']) {
      const b = await boxOf(dayCell(page, d));
      expect(Math.min(b.width, b.height), d).toBeGreaterThanOrEqual(44);
    }
    if (SHOTS) await dialog(page).screenshot({ path: `${SHOTS}/820-fenster.png` });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await acceptance(page, item, 'tap');
  });
});

test.describe('r13-g30: Handy 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('Handy-Seite: Blatt unten (8 px rundum, 374 breit) mit der Überschrift „Woche“, KW-Zellen 44 px; KW-Zelle in sechs Wochen, Tag im anderen Monat, Vorige Woche und In 4 Wochen – je ein Rückgängig', async ({ page }) => {
    const item = await timedTask(page, '/item/<id>');
    await page.waitForTimeout(400); // the route's opening window (D12)
    await openPicker(page, 'tap');
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    const box = await boxOf(dialog(page));
    const vp = page.viewportSize()!;
    expect({ left: box.x, width: box.width, bottom: Math.round(vp.height - (box.y + box.height)) }).toEqual({ left: 8, width: 374, bottom: 8 });
    expect(box.y, 'whole in the view').toBeGreaterThanOrEqual(8);
    await expect(dialog(page)).toContainText(/woche/i);
    await expect(field(page)).not.toBeFocused();
    for (const w of [W41, '2026-W42', '2026-W44']) {
      const b = await boxOf(kwCell(page, w));
      expect(Math.min(b.width, b.height), w).toBeGreaterThanOrEqual(44);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/390-blatt.png`, clip: { x: 0, y: box.y - 8, width: vp.width, height: box.height + 16 } });
    await press(picker(page).locator('[data-dpnext]'), 'tap');
    await press(picker(page).locator('[data-dpprev]'), 'tap');
    // close by a tap beside (above the sheet): nothing changes, the page stays
    await page.touchscreen.tap(195, Math.max(20, box.y - 40));
    await expect(dialog(page)).toHaveCount(0);
    await acceptance(page, item, 'tap');
  });
});
