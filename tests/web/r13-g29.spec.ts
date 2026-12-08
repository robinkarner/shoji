// r13-g29 (Auftrag runde13-gestaltung, Paket G29; V431 „datums auwahl generell zb bei wh unzufriedenstllend standard datumsfeld“):
// the date picker at the goal „bis“, the exceptions („+ Datum“) and „Pausieren … bis“ instead of the text fields „TT.MM.JJJJ“.
// Coarse criteria: (a) no text field „TT.MM.JJJJ“ at the three places, typing goes on in the window; (b) exceptions: only what can
// be skipped is pickable, one tap one undo entry; (c) goal and pause store exactly the pick, „Ohne Datum“ and „Offen“ empty.
// The decisions G29-E1 (goal: quick choices of a deadline, min = the later of today and the start, an existing routine writes at
// once), G29-E2 (exceptions: docked at the chip, every other day locked with exceptionAt's reason, a tap skips, „Nächstes Mal“; x
// times a week and a week without a day in week mode) and G29-E3 (pause: the form stays, quick choices „Offen“ first, min today).
// Test data: the default seed (today Friday 2026-10-09, KW 41) with series of the test written into the database.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, scrimArmed, test } from './fixtures';

const W41 = '2026-W41';
const TODAY = '2026-10-09';
const T = Date.UTC(2026, 9, 9, 8, 0, 0);
/** Screenshots of the changed places for the proof (only when asked: R13G29_SHOTS=<folder>). */
const SHOTS = process.env.R13G29_SHOTS;

interface Row {
  id: string;
  seriesId?: string;
  key?: string;
  skipped?: boolean;
  doneAt?: number;
  goal?: { by?: string; target?: number };
  until?: string;
  from?: string;
  recurrenceId?: string;
}

type Store = 'items' | 'recurrences' | 'recurrence_days';

async function stored(page: Page, store: Store): Promise<Row[]> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<Row[]>((ok) => {
      const r = db.transaction([name], 'readonly').objectStore(name).getAll();
      r.onsuccess = () => ok(r.result as Row[]);
    });
    db.close();
    return all;
  }, store);
}

/** Writes rows into stores of the app's database (the app reads them at its next start). */
async function put(page: Page, rows: { store: Store; row: Record<string, unknown> }[]): Promise<void> {
  await page.evaluate(async (list) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction([...new Set(list.map((r) => r.store))], 'readwrite');
      for (const r of list) tx.objectStore(r.store).put(r.row);
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, rows);
}

const rule = (id: string, over: Record<string, unknown>) => ({ store: 'recurrences' as const, row: { id, seriesId: id, title: `Serie ${id}`, columnId: 'col-1', unit: 'day', every: 1, from: '2026-10-05', createdAt: 1, updatedAt: 1, ...over } });
const entry = (sid: string, key: string, over: Record<string, unknown>) => ({ store: 'recurrence_days' as const, row: { id: `${sid}~${key}`, seriesId: sid, key, updatedAt: 1, ...over } });

/**
 * The series of the tests: „dx“ daily since Monday 5.10. (today checked, Monday 12.10. skipped, counting with a goal of 30),
 * „mf“ on Mo, Mi, Fr, „tw“ three times a week (KW 43 skipped), „nd“ weekly without a day (KW 42 skipped); then the page reloads.
 */
async function seedSeries(page: Page): Promise<void> {
  await gotoReady(page, '/');
  await put(page, [
    rule('dx', { counts: true, goal: { target: 30, since: '2026-10-05', atGoal: 'continue' } }),
    rule('mf', { unit: 'week', weekdays: [1, 3, 5] }),
    rule('tw', { unit: 'week', timesPerWeek: 3, from: '2026-09-28' }),
    rule('nd', { unit: 'week', from: '2026-09-28' }),
    entry('dx', TODAY, { doneAt: T }),
    entry('dx', '2026-10-12', { skipped: true }),
    entry('tw', '2026-W43', { skipped: true }),
    entry('nd', '2026-W42', { skipped: true }),
  ]);
  await page.reload();
  await expect.poll(async () => (await stored(page, 'items')).filter((i) => i.id.endsWith(`~${W41}`) && ['dx', 'mf', 'tw', 'nd'].includes(i.recurrenceId ?? '')).length).toBe(4);
}

const details = (page: Page) => page.locator('[data-panel="details"]');
const picker = (page: Page) => page.locator('[data-datepicker]');
const field = (page: Page) => picker(page).locator('[data-dpinput]');
const cell = (page: Page, date: string) => picker(page).locator(`[data-dpcell="${date}"]`);
const weekRow = (page: Page, week: string) => picker(page).locator(`[data-dpweek="${week}"]`);
const quick = (page: Page, key: string) => picker(page).locator(`[data-dpquick="${key}"]`);
const addChip = (page: Page) => details(page).locator('[data-exceptionadd]');
const exceptionChip = (page: Page, date: string) => details(page).locator(`[data-exception="${date}"]`);
const goalButton = (page: Page) => details(page).locator('[data-datebutton="Ziel bis"]');
const pauseButton = (page: Page) => details(page).locator('[data-routinepause="form"] [data-datebutton]');
const undo = (page: Page) => page.keyboard.press('Control+z');
const skippedKeys = async (page: Page, sid: string) => (await stored(page, 'recurrence_days')).filter((d) => d.seriesId === sid && d.skipped === true).map((d) => d.key).sort();

async function openSeries(page: Page, sid: string, path: (id: string) => string = (id) => `/?item=${id}`): Promise<void> {
  const id = `${sid}~${W41}`;
  await gotoReady(page, path(id));
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  await expect(details(page).locator(`[data-routineexceptions="${sid}"]`)).toBeVisible();
}

/** Calendar arithmetic of the test itself (UTC days; the app computes without Date). */
function plusDays(date: string, n: number): string {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) + n * 86_400_000).toISOString().slice(0, 10);
}
/** 1 = Monday … 7 = Sunday. */
const isoWeekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const dots = (date: string) => `${Number(date.slice(8))}.${Number(date.slice(5, 7))}.${date.slice(0, 4)}`;

/** Every cell's lock as the window shows it: its date, `aria-disabled` and the reason (`aria-description`). */
async function locks(page: Page): Promise<{ date: string; reason: string | null }[]> {
  return picker(page)
    .locator('[data-dpcell]')
    .evaluateAll((els) => els.map((e) => ({ date: e.getAttribute('data-dpcell') ?? '', off: e.getAttribute('aria-disabled') === 'true', reason: e.getAttribute('aria-description') })).map((c) => ({ date: c.date, reason: c.off ? (c.reason ?? '?') : null })));
}

/** (a) docked under the chip (MENU_GAP 4 ± 1) or above it; in the viewport. */
async function expectDockedAt(page: Page, trigger: Locator): Promise<void> {
  await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
  const b = await boxOf(trigger);
  const p = await boxOf(picker(page));
  const vp = page.viewportSize()!;
  if (p.y > b.y) expect(Math.abs(p.y - (b.y + b.height + 4)), 'top = chip bottom + 4').toBeLessThanOrEqual(1);
  else expect(Math.abs(p.y + p.height - (b.y - 4)), 'no room below: bottom = chip top − 4').toBeLessThanOrEqual(1);
  expect(p.x).toBeGreaterThanOrEqual(8 - 0.5);
  expect(p.x + p.width).toBeLessThanOrEqual(vp.width - 8 + 0.5);
  expect(p.y + p.height).toBeLessThanOrEqual(vp.height - 8 + 0.5);
}

/** The phone's sheet: 8 px left, right and bottom, 374 wide, its heading; every cell or row ≥ 44 px. */
async function expectSheet(page: Page, heading: string): Promise<void> {
  await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
  const vp = page.viewportSize()!;
  const p = await boxOf(picker(page));
  expect({ left: Math.round(p.x), width: Math.round(p.width), bottom: Math.round(vp.height - (p.y + p.height)) }).toEqual({ left: 8, width: 374, bottom: 8 });
  expect(p.y).toBeGreaterThanOrEqual(0);
  await expect(picker(page).getByText(heading.toUpperCase(), { exact: true })).toBeVisible();
  const targets = await picker(page)
    .locator('[data-dpweek]')
    .count()
    .then((n) => (n > 0 ? picker(page).locator('[data-dpweek]') : picker(page).locator('[data-dpcell]')));
  const sizes = await targets.evaluateAll((els) => els.map((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })));
  expect(sizes.length).toBeGreaterThanOrEqual(6);
  for (const s of sizes) {
    expect(s.w).toBeGreaterThanOrEqual(44 - 0.5);
    expect(s.h).toBeGreaterThanOrEqual(44 - 0.5);
  }
}

async function shot(page: Page, name: string, trigger: Locator): Promise<void> {
  if (!SHOTS) return;
  const p = await boxOf(picker(page));
  const b = await boxOf(trigger);
  const vp = page.viewportSize()!;
  const x = Math.max(0, Math.min(p.x, b.x) - 12);
  const y = Math.max(0, Math.min(p.y, b.y) - 12);
  const right = Math.min(vp.width, Math.max(p.x + p.width, b.x + b.width) + 12);
  const bottom = Math.min(vp.height, Math.max(p.y + p.height, b.y + b.height) + 12);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip: { x, y, width: right - x, height: bottom - y } });
}

test.describe('r13-g29: Leiste 1440 (Maus)', { tag: ['@desktop', '@details'] }, () => {
  test('(a)(b) Ausnahmen täglich: angedockt am Chip, kein Textfeld; genau die fälligen offenen Tage ab heute wählbar, die übrigen mit dem Grund; ein Klick lässt aus, ein Rückgängig; Esc, Klick daneben und gesperrte Tage ändern nichts', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'dx');
    await expect(page.getByRole('textbox', { name: 'Datum der Ausnahme' })).toHaveCount(0);
    await expect(addChip(page)).toHaveText(/Datum/);
    await addChip(page).click();
    await expectDockedAt(page, addChip(page));
    await expect(addChip(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(addChip(page)).toHaveAttribute('aria-haspopup', 'dialog');
    // typing goes on in the window (a): the field has the focus
    await expect(field(page)).toBeFocused();
    const expected = (d: string): string | null => {
      if (d < TODAY) return 'Vergangene Tage lässt du im Raster aus.';
      if (d === TODAY) return `${dots(d)} ist schon geschafft.`;
      if (d === '2026-10-12') return `${dots(d)} ist schon ausgelassen.`;
      return null;
    };
    const shown = await locks(page);
    expect(shown).toHaveLength(42);
    expect(shown).toEqual(shown.map((c) => ({ date: c.date, reason: expected(c.date) })));
    await shot(page, 'g29-1440-ausnahme', addChip(page));
    // „Nächstes Mal“: today is done, so tomorrow
    await expect(quick(page, 'next')).toHaveText('Nächstes Mal');
    await expect(quick(page, 'next')).toHaveAttribute('aria-label', 'Nächstes Mal (Samstag, 10. Oktober 2026, KW 41)');
    // a click on a locked day changes nothing, the window stays
    const off = await boxOf(cell(page, '2026-10-12'));
    await page.mouse.click(off.x + off.width / 2, off.y + off.height / 2);
    await expect(picker(page)).toBeVisible();
    expect(await skippedKeys(page, 'dx')).toEqual(['2026-10-12']);
    // Esc: closed, nothing skipped, the focus back on the chip
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(addChip(page)).toBeFocused();
    await expect(details(page)).toHaveAttribute('data-detailsitem', `dx~${W41}`);
    // a click beside (on the board): only the window closes
    await addChip(page).click();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page); // the scrim's arming window: a press right after opening is the opening press's own
    await page.mouse.click(120, 450);
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', `dx~${W41}`);
    expect(await skippedKeys(page, 'dx')).toEqual(['2026-10-12']);
    // a click on a due day: skipped, the chip „14.10. ×“, one undo entry
    await addChip(page).click();
    await cell(page, '2026-10-14').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(exceptionChip(page, '2026-10-14')).toHaveText(/14\.10\./);
    await expect.poll(() => skippedKeys(page, 'dx')).toEqual(['2026-10-12', '2026-10-14']);
    await undo(page);
    await expect(exceptionChip(page, '2026-10-14')).toHaveCount(0);
    await expect.poll(() => skippedKeys(page, 'dx')).toEqual(['2026-10-12']);
    // typed: „16.10.“ and Enter skip that day
    await addChip(page).click();
    await page.keyboard.type('16.10.');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect.poll(() => skippedKeys(page, 'dx')).toEqual(['2026-10-12', '2026-10-16']);
  });

  test('(b) Ausnahmen „Mo, Mi, Fr“: genau die fälligen Tage ab heute wählbar, „Am … ist nichts fällig.“ an den übrigen; „Nächstes Mal“ lässt heute aus, ein Rückgängig', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'mf');
    await addChip(page).click();
    await expectDockedAt(page, addChip(page));
    const expected = (d: string): string | null => {
      if (d < TODAY) return 'Vergangene Tage lässt du im Raster aus.';
      return [1, 3, 5].includes(isoWeekday(d)) ? null : `Am ${dots(d)} ist nichts fällig.`;
    };
    const shown = await locks(page);
    expect(shown).toEqual(shown.map((c) => ({ date: c.date, reason: expected(c.date) })));
    expect(shown.filter((c) => c.reason === null && c.date.startsWith('2026-10-')).map((c) => c.date)).toEqual(['2026-10-09', '2026-10-12', '2026-10-14', '2026-10-16', '2026-10-19', '2026-10-21', '2026-10-23', '2026-10-26', '2026-10-28', '2026-10-30']);
    await quick(page, 'next').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(exceptionChip(page, TODAY)).toBeVisible();
    await expect.poll(() => skippedKeys(page, 'mf')).toEqual([TODAY]);
    await undo(page);
    await expect.poll(() => skippedKeys(page, 'mf')).toEqual([]);
  });

  test('(b) Ausnahmen bei „3-mal pro Woche“ und „ohne Tag“: Wochen-Modus, genau die auslassbaren Wochen ab der aktuellen; ein Klick lässt die Woche aus („KW … ×“), ein Rückgängig', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'tw');
    await expect(addChip(page)).toHaveText(/Woche/);
    await addChip(page).click();
    await expectDockedAt(page, addChip(page));
    // week mode: six rows, a listbox of weeks – no day grid of its own
    await expect(picker(page).getByRole('listbox')).toHaveCount(1);
    await expect(picker(page).locator('[data-dpweek]')).toHaveCount(6);
    await expect(picker(page).getByRole('gridcell')).toHaveCount(0);
    const rowLock = (w: string) => weekRow(page, w).evaluate((e) => (e.getAttribute('aria-disabled') === 'true' ? (e.getAttribute('aria-description') ?? '?') : null));
    expect(await rowLock('2026-W40')).toBe('Vergangene Wochen lässt du im Raster aus.');
    expect(await rowLock('2026-W41')).toBeNull();
    expect(await rowLock('2026-W42')).toBeNull();
    expect(await rowLock('2026-W43')).toBe('KW 43 ist schon ausgelassen.');
    expect(await rowLock('2026-W44')).toBeNull();
    expect(await rowLock('2026-W45')).toBeNull();
    await expect(quick(page, 'next')).toHaveAttribute('aria-label', /^Nächstes Mal \(KW 41 · /);
    await shot(page, 'g29-1440-woche', addChip(page));
    // a click on a day of KW 42 skips that week
    await cell(page, '2026-10-14').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(exceptionChip(page, '2026-10-12')).toHaveText(/KW 42/);
    await expect.poll(() => skippedKeys(page, 'tw')).toEqual(['2026-W42', '2026-W43']);
    await undo(page);
    await expect.poll(() => skippedKeys(page, 'tw')).toEqual(['2026-W43']);
    // without a day: KW 42 locked, the row of KW 44 skips its week
    await openSeries(page, 'nd');
    await addChip(page).click();
    expect(await rowLock('2026-W42')).toBe('KW 42 ist schon ausgelassen.');
    await weekRow(page, '2026-W44').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(exceptionChip(page, '2026-10-26')).toHaveText(/KW 44/);
    await expect.poll(() => skippedKeys(page, 'nd')).toEqual(['2026-W42', '2026-W44']);
  });

  test('(c) Ziel „bis“ einer bestehenden Routine: vor heute nicht wählbar; eine Wahl = ein Schreibvorgang und ein Rückgängig; „Ohne Datum“ entfernt das Datum', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'dx');
    const goalBy = async () => (await stored(page, 'recurrences')).find((r) => r.id === 'dx')?.goal?.by ?? null;
    await expect(goalButton(page)).toHaveText(/ohne Datum/);
    await expect(details(page).getByRole('textbox', { name: 'Ziel bis (Datum, leer = ohne)' })).toHaveCount(0);
    await goalButton(page).scrollIntoViewIfNeeded();
    await goalButton(page).click();
    await expectDockedAt(page, goalButton(page));
    await expect(cell(page, '2026-10-08')).toHaveAttribute('aria-disabled', 'true');
    await expect(cell(page, '2026-10-08')).toHaveAttribute('aria-description', 'Frühestens Fr, 9.10.2026.');
    await expect(cell(page, TODAY)).not.toHaveAttribute('aria-disabled', 'true');
    // the quick choices of a deadline, „Ohne Datum“ first
    expect(await picker(page).locator('[data-dpquick]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dpquick')))).toEqual(['none', 'in30Days', 'in3Months', 'yearEnd']);
    await shot(page, 'g29-1440-ziel', goalButton(page));
    await quick(page, 'yearEnd').click();
    await expect(picker(page)).toHaveCount(0);
    await expect.poll(goalBy).toBe('2026-12-31');
    await expect(goalButton(page)).toHaveText(/Do, 31\.12\.2026/);
    await expect(goalButton(page)).toBeFocused();
    // one undo entry: one undo takes it back, and the trigger follows
    await undo(page);
    await expect.poll(goalBy).toBeNull();
    await expect(goalButton(page)).toHaveText(/ohne Datum/);
    // a day of the month, then „Ohne Datum“
    await goalButton(page).click();
    await cell(page, '2026-10-30').click();
    await expect.poll(goalBy).toBe('2026-10-30');
    await goalButton(page).click();
    await quick(page, 'none').click();
    await expect.poll(goalBy).toBeNull();
    await expect(goalButton(page)).toHaveText(/ohne Datum/);
    expect((await stored(page, 'recurrences')).find((r) => r.id === 'dx')?.goal?.target).toBe(30);
  });

  test('(c) Pausieren: die Form bleibt; „bis“ mit „Offen“ zuerst, vor heute nicht wählbar; Esc im Fenster lässt die Form offen; „2 Wochen“ + „Pausieren“ → „Pausiert bis 22.10.“; „Offen“ + „Pausieren“ → „Pausiert“', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'dx');
    const pause = details(page).locator('[data-routinepause]');
    await details(page).locator('[data-routinepauseopen]').click();
    await expect(pause).toHaveAttribute('data-routinepause', 'form');
    await expect(details(page).getByRole('textbox', { name: 'Pausieren bis (leer: bis Fortsetzen)' })).toHaveCount(0);
    await expect(pauseButton(page)).toHaveText(/offen/);
    await expect(pauseButton(page)).toBeFocused();
    await pauseButton(page).click();
    await expectDockedAt(page, pauseButton(page));
    expect(await picker(page).locator('[data-dpquick]').evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['Offen', '1 Woche', '2 Wochen', '1 Monat']);
    await expect(cell(page, '2026-10-08')).toHaveAttribute('aria-disabled', 'true');
    await shot(page, 'g29-1440-pause', pauseButton(page));
    // Esc in the window: only the window, the form stays
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(pause).toHaveAttribute('data-routinepause', 'form');
    await expect(pauseButton(page)).toBeFocused();
    // „2 Wochen“: the trigger shows it, nothing is paused before „Pausieren“
    await pauseButton(page).click();
    await quick(page, 'pause2Weeks').click();
    await expect(pauseButton(page)).toHaveText(/Do, 22\.10\.2026/);
    expect((await stored(page, 'recurrences')).filter((r) => r.seriesId === 'dx')).toHaveLength(1);
    await details(page).locator('[data-routinepausesave]').click();
    await expect(pause).toHaveAttribute('data-routinepause', 'paused');
    await expect(pause).toContainText(`Pausiert bis ${Number(plusDays(TODAY, 13).slice(8))}.10.`);
    await details(page).locator('[data-routineresume]').click();
    await expect(pause).toHaveAttribute('data-routinepause', 'running');
    // another series (a series resumed today begins today: pausing it open-ended is refused by W-E8, as before)
    await openSeries(page, 'mf');
    // Esc on the form (outside the window) closes the form, as in its field before
    await details(page).locator('[data-routinepauseopen]').click();
    await expect(pauseButton(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(pause).toHaveAttribute('data-routinepause', 'running');
    // „Offen“: until „Fortsetzen“ – a day picked first, then „Offen“ empties the trigger again
    await details(page).locator('[data-routinepauseopen]').click();
    await pauseButton(page).click();
    await quick(page, 'pause1Week').click();
    await expect(pauseButton(page)).toHaveText(/Do, 15\.10\.2026/);
    await pauseButton(page).click();
    await quick(page, 'none').click();
    await expect(pauseButton(page)).toHaveText(/offen/);
    await details(page).locator('[data-routinepausesave]').click();
    await expect(pause).toHaveAttribute('data-routinepause', 'paused');
    await expect(pause).toHaveText(/^Pausiert(?! bis)/);
  });
});

test.describe('r13-g29: Handy-Seite 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('alle drei Stellen als Blatt mit Zellen ≥ 44 px: „+ Datum“ lässt einen Tag aus, „+ Woche“ eine Woche, Ziel „bis“ und „Pausieren bis“ übernehmen die Wahl', async ({ page }) => {
    await seedSeries(page);
    await openSeries(page, 'dx', (id) => `/item/${id}`);
    await addChip(page).scrollIntoViewIfNeeded();
    await addChip(page).tap();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page); // the scrim's arming window: the opening tap's compatibility click must not close it
    await expectSheet(page, 'Tag auslassen');
    // at the touch no keyboard springs up: the field has no focus
    await expect(field(page)).not.toBeFocused();
    if (SHOTS) {
      const p = await boxOf(picker(page));
      await page.screenshot({ path: `${SHOTS}/g29-390-blatt.png`, clip: { x: 0, y: p.y - 12, width: page.viewportSize()!.width, height: page.viewportSize()!.height - p.y + 12 } });
    }
    await cell(page, '2026-10-20').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect(exceptionChip(page, '2026-10-20')).toBeVisible();
    await expect.poll(() => skippedKeys(page, 'dx')).toEqual(['2026-10-12', '2026-10-20']);
    // the goal „bis“
    await goalButton(page).scrollIntoViewIfNeeded();
    await goalButton(page).tap();
    await expect(picker(page)).toBeVisible();
    await expectSheet(page, 'Ziel bis');
    await quick(page, 'in30Days').tap();
    await expect.poll(async () => (await stored(page, 'recurrences')).find((r) => r.id === 'dx')?.goal?.by).toBe(plusDays(TODAY, 30));
    // „Pausieren bis“
    await details(page).locator('[data-routinepauseopen]').scrollIntoViewIfNeeded();
    await details(page).locator('[data-routinepauseopen]').tap();
    await pauseButton(page).tap();
    await expect(picker(page)).toBeVisible();
    await expectSheet(page, 'Pausieren bis');
    await quick(page, 'pause1Week').tap();
    await expect(pauseButton(page)).toHaveText(/Do, 15\.10\.2026/);
    // the week mode as a sheet: rows ≥ 44 px
    await openSeries(page, 'tw', (id) => `/item/${id}`);
    await addChip(page).scrollIntoViewIfNeeded();
    await addChip(page).tap();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page);
    await expectSheet(page, 'Woche auslassen');
    await weekRow(page, '2026-W44').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect.poll(() => skippedKeys(page, 'tw')).toEqual(['2026-W43', '2026-W44']);
  });
});
