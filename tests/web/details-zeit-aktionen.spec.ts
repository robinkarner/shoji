// The details from „Zeit“ on (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ requirements 1 to 4, Abnahme (c), (d); E45, E46;
// Robin N268 „als hätte man einfach die Buttons da reingeworfen … Entweder sind die Trenner zu dezent“, N283 „C, aber etwas noch
// krasser verbessert … Aktionen schon noch bitte in einem eigenen Bereich … wie in A … so untereinander“) – an appointment with a
// clock time of the test seed, in desktop (1440, mouse, the panel beside the board), ipad (820, touch) and mobile (390, the item's
// page):
// - one form without the headings „Zeit“ and „Wiederholen“: the rows Zeitangabe, Uhrzeit, Dauer, Wiederholen; the names in their
//   column left of the controls (the time switch whole beside it), every control one height (32 / 44) at one edge;
// - a line in borderStrong above the form, „Aktionen“ and „Dokumente“ – since r14-nf (E65) above every section of the details;
// - every row operable: the switch (Zeitbereich shows the row „Bereich“), the clock fields, the duration's choice and „Eigene …“,
//   „Wiederholen“'s list; names for assistive technology say name and value („Dauer, 1 Stunde“);
// - „Aktionen“: three list rows with the whole names, with the mouse the key at their end; each press one action, one undo entry;
// - Tab reaches every control in reading order (desktop);
// - the room from „Zeit“ to the details' end: at most 10 % over the target from the mock-up (Nachweis: 561 px at 1440, 637 px at
//   390), less than before (630, 766);
// - readable at 820 and 390 (expectLesbar, expectTouchZiel).
// Nachbesserung (R14-DZ-B1, -G1, -B3, -G5, -G7): a routine's rows and the editor in the form's one grid, „Ändern …“ under a rule
// that only so stays in one line, the choices' menus at their left edge, „ohne“ as the value without a duration.
// r14-nf (E66, R14-DZ-B5): „+ Datum“ in the line of a routine's last exception, never alone – two exceptions and the button in one
// line at 1440, 1180t, 820t and 390; at 360 and with five exceptions the last one and the button break together. Nachbesserung
// (R14-NF-G1): where the row wraps, every line begins at the controls' edge.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';
/** The target room from „Zeit“ to the details' end (Nachweis r14-dz, from roh/c/* and roh/a/*) and today's (VARIANTEN.md „Platz“). */
const ROOM = { desktop: { target: 561, before: 630 }, mobile: { target: 637, before: 766 } } as const;

interface StoredItem {
  id: string;
  title: string;
  columnId: string;
  week: string;
  date?: string;
  start?: string;
  end?: string;
  kind?: string;
  doneAt?: number;
  recurrenceId?: string;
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

const stored = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

/** A plain task of KW 41 with a day (no documents, on no pinboard) turned into an appointment 10:00–11:00 (the mock-up's). */
async function appointment(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const [items, links, cards] = await Promise.all([readStore<StoredItem>(page, 'items'), readStore<{ itemId: string }>(page, 'item_documents'), readStore<{ kind: string; refId: string }>(page, 'canvas_cards')]);
  const busy = new Set([...links.map((l) => l.itemId), ...cards.filter((c) => c.kind === 'item').map((c) => c.refId)]);
  const it = items.find((i) => i.week === W41 && !!i.date && !i.doneAt && !i.recurrenceId && !busy.has(i.id));
  expect(it, 'a plain seed task of KW 41').toBeDefined();
  // a clock time excludes a time range (validateItem): the range goes
  const { timeRangeId: _range, ...plain } = it! as StoredItem & { timeRangeId?: string };
  await putRecords(page, 'items', [{ ...plain, kind: 'event', start: '10:00', end: '11:00' }]);
  return it!.id;
}

/** The item's details: from 768 px the panel beside the board, at the phone the item's page. */
async function openDetails(page: Page, id: string, phone: boolean): Promise<Locator> {
  await gotoReady(page, phone ? `/item/${id}` : `/?item=${id}`);
  const panel = page.locator(phone ? '[data-panel="details"]' : `${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await expect(panel.locator('[data-timeform]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // the opening's glide and (phone) the route's first moments (D12)
  await page.waitForTimeout(500);
  return panel;
}

async function press(target: Locator, touch: boolean): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  if (touch) await target.tap();
  else await target.click();
}

const rowOf = (panel: Locator, name: string): Locator => panel.locator(`[data-formrow="${name}"]`);
const durationPick = (panel: Locator): Locator => panel.getByRole('button', { name: /^Dauer, / });
const toast = (page: Page): Locator => page.getByRole('alert');

/** The border-top colour of an element (a section's or the form's line). */
const lineColor = (l: Locator): Promise<string> => l.evaluate((el) => getComputedStyle(el).borderTopColor);

/** borderStrong per theme, read from the source of tokens.ts (Deep first, then Lite; the module itself needs react-native). */
const BORDER_STRONG = ((): Record<'deep' | 'lite', string> => {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const hits = [...src.slice(src.indexOf('export const PALETTES')).matchAll(/\n\s*borderStrong: '#([0-9a-f]{6})'/g)].map((m) => {
    const n = parseInt(m[1], 16);
    return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
  });
  expect(hits, 'borderStrong: one value per theme').toHaveLength(2);
  return { deep: hits[0], lite: hits[1] };
})();

/**
 * The colours of all section lines of the details: a 1-px line above a block of at least half the panel's width, no other edge (a
 * frame has four; a transparent one is no line – the first block's).
 */
const sectionLines = (panel: Locator): Promise<string[]> =>
  panel.evaluate((root) => {
    const half = root.getBoundingClientRect().width / 2;
    return [...root.querySelectorAll<HTMLElement>('*')]
      .map((el) => ({ el, s: getComputedStyle(el) }))
      .filter(({ el, s }) => s.borderTopWidth === '1px' && s.borderBottomWidth === '0px' && s.borderLeftWidth === '0px' && s.borderRightWidth === '0px' && el.getBoundingClientRect().width >= half)
      .map(({ s }) => s.borderTopColor)
      .filter((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent');
  });

const PROJECTS: readonly { project: string; tag: string; touch: boolean; phone: boolean }[] = [
  { project: 'desktop', tag: '@desktop', touch: false, phone: false },
  { project: 'ipad', tag: '@ipad', touch: true, phone: false },
  { project: 'mobile', tag: '@mobile', touch: true, phone: true },
];

for (const { project, tag, touch, phone } of PROJECTS) {
  test.describe(`Details ab „Zeit“ · ${project}`, { tag: [tag, '@details'] }, () => {
    test('die Form: Zeilen mit Namensspalte, eine Höhe und eine Kante, keine Überschriften Zeit und Wiederholen, Linien borderStrong', async ({ page }) => {
      const id = await appointment(page);
      const panel = await openDetails(page, id, phone);
      const form = panel.locator('[data-timeform]');
      await form.scrollIntoViewIfNeeded();
      // the rows in their order; no headings „ZEIT“ and „WIEDERHOLEN“ any more
      expect(await form.locator('[data-formrow]').evaluateAll((els) => els.map((e) => e.getAttribute('data-formrow')))).toEqual(['Zeitangabe', 'Uhrzeit', 'Dauer', 'Wiederholen']);
      await expect(panel.getByText('ZEIT', { exact: true })).toHaveCount(0);
      await expect(panel.getByText('WIEDERHOLEN', { exact: true })).toHaveCount(0);
      // the names left of the controls at 384 and 390 (the switch keeps its labels whole beside the column)
      await expect(form).toHaveAttribute('data-timeform', 'left');
      const rowH = touch ? 44 : 32;
      const controls: [string, Locator][] = [
        ['Zeitangabe', rowOf(panel, 'Zeitangabe').locator('[data-segmented]')],
        ['Uhrzeit', panel.getByRole('textbox', { name: 'Von', exact: true })],
        ['Dauer', durationPick(panel)],
        ['Wiederholen', panel.locator('[data-repeatpick]')],
      ];
      const lefts: number[] = [];
      for (const [name, control] of controls) {
        const c = await boxOf(control);
        // a chip's visible face is its button's first child (44 at the touch, as the switch and the fields)
        const faceH = name === 'Dauer' || name === 'Wiederholen' ? await control.evaluate((el) => (el.firstElementChild as HTMLElement).getBoundingClientRect().height) : c.height;
        expect(Math.abs(faceH - rowH), `${name}: Höhe ${faceH}`).toBeLessThanOrEqual(0.5);
        const label = await boxOf(rowOf(panel, name).getByText(name, { exact: true }).first());
        expect(label.x + label.width, `${name}: der Name links der Steuerung`).toBeLessThanOrEqual(c.x);
        expect(Math.abs(label.y + label.height / 2 - (c.y + c.height / 2)), `${name}: Name auf der Mittellinie der Steuerung`).toBeLessThanOrEqual(1);
        lefts.push(c.x);
        if (touch) {
          await expectLesbar(rowOf(panel, name).getByText(name, { exact: true }).first(), { name: `Name „${name}“` });
          await expectTouchZiel(control, 44, { name });
        }
      }
      for (const x of lefts) expect(Math.abs(x - lefts[0]), 'alle Steuerungen an einer Kante').toBeLessThanOrEqual(0.5);
      // the choices carry the field's edge (controlEdge) like the clock fields
      const edge = (l: Locator) => l.evaluate((el) => getComputedStyle(el.firstElementChild as HTMLElement).borderTopColor);
      const fieldEdge = await panel.getByRole('textbox', { name: 'Von', exact: true }).evaluate((el) => getComputedStyle(el).borderTopColor);
      expect(await edge(durationPick(panel)), 'Dauer: die Kante der Felder').toBe(fieldEdge);
      expect(await edge(panel.locator('[data-repeatpick]')), 'Wiederholen: die Kante der Felder').toBe(fieldEdge);
      if (touch) await expectLesbar(durationPick(panel).locator('div[dir="auto"]').first(), { name: 'Wert der Dauer' });
      // the lines: r14-nf (E65, Robin N268; L-78 – until then the hairline `border` above „Tag“): every section's line borderStrong
      const strong = BORDER_STRONG[await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'deep' : 'lite'))];
      for (const heading of ['KATEGORIE', 'WOCHE', 'TAG', 'AKTIONEN', 'DOKUMENTE']) {
        expect(await lineColor(panel.getByText(heading, { exact: true }).first().locator('xpath=../..')), `Linie über „${heading}“`).toBe(strong);
      }
      expect(await lineColor(form), 'Linie über der Form').toBe(strong);
      const lines = await sectionLines(panel);
      expect(lines.length, 'Kategorie, Woche, Tag, die Form, Aktionen, Dokumente').toBeGreaterThanOrEqual(6);
      expect(lines.filter((l) => l !== strong), 'keine Abschnittslinie in einem anderen Ton').toEqual([]);
      // the names for assistive technology say name and value
      await expect(durationPick(panel)).toHaveAccessibleName('Dauer, 1 Stunde');
      await expect(rowOf(panel, 'Dauer')).toHaveAttribute('aria-label', 'Dauer');
    });

    test('jede Zeile bedienbar: Zeitangabe, Uhrzeit, Dauer über die Auswahl und „Eigene …“, Wiederholen', async ({ page }) => {
      test.setTimeout(120_000);
      const id = await appointment(page);
      const panel = await openDetails(page, id, phone);
      // Zeitangabe: „Zeitbereich“ shows the row „Bereich“ with the ranges, „Uhrzeit“ the clock fields again
      await press(rowOf(panel, 'Zeitangabe').getByRole('button', { name: 'Zeitbereich', exact: true }), touch);
      await expect(rowOf(panel, 'Bereich')).toBeVisible();
      await expect(rowOf(panel, 'Uhrzeit')).toHaveCount(0);
      await expect.poll(async () => (await stored(page, id))?.start).toBeUndefined();
      await press(rowOf(panel, 'Zeitangabe').getByRole('button', { name: 'Uhrzeit', exact: true }), touch);
      await expect(rowOf(panel, 'Uhrzeit')).toBeVisible();
      await expect.poll(async () => !!(await stored(page, id))?.start).toBe(true);
      // Uhrzeit: a typed start moves the end with the duration
      const von = panel.getByRole('textbox', { name: 'Von', exact: true });
      await press(von, touch);
      await von.fill('09:00');
      await von.press('Enter');
      await von.evaluate((el) => (el as HTMLElement).blur());
      await expect.poll(async () => (await stored(page, id))?.start).toBe('09:00');
      const startEnd = await stored(page, id);
      // Dauer: the choice's menu (one level) – 30 min
      await press(durationPick(panel), touch);
      const menu = page.getByRole('menu', { name: 'Dauer' });
      await expect(menu).toBeVisible();
      // Nachbesserung (R14-DZ-G5): the list starts at the choice's left edge – not over the names left of it
      expect(Math.abs((await boxOf(menu)).x - (await boxOf(durationPick(panel))).x), 'Dauer: Menü an der linken Kante der Auswahl').toBeLessThanOrEqual(0.5);
      for (const row of await menu.getByRole('menuitemradio').all()) if (touch) await expectTouchZiel(row, 44);
      await press(menu.getByRole('menuitemradio', { name: '30 Minuten', exact: true }), touch);
      await expect.poll(async () => (await stored(page, id))?.end).toBe('09:30');
      await expect(durationPick(panel)).toHaveAccessibleName('Dauer, 30 Minuten');
      // „Eigene …“: the field takes the focus, Enter takes „1:15“
      await press(durationPick(panel), touch);
      await press(page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitem', { name: 'Eigene …' }), touch);
      const own = panel.getByRole('textbox', { name: 'Dauer eigene' });
      await expect(own).toBeFocused();
      await own.fill('1:15');
      await own.press('Enter');
      await expect.poll(async () => (await stored(page, id))?.end).toBe('10:15');
      await expect(durationPick(panel)).toHaveAccessibleName('Dauer, 1 Stunde 15 Minuten');
      expect(startEnd?.start).toBe('09:00');
      // a wrong entry is named under the row, nothing changes
      await press(durationPick(panel), touch);
      await press(page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitem', { name: 'Eigene …' }), touch);
      await panel.getByRole('textbox', { name: 'Dauer eigene' }).fill('abc');
      await panel.getByRole('textbox', { name: 'Dauer eigene' }).press('Enter');
      await expect(rowOf(panel, 'Dauer').locator('[aria-live="polite"]')).toBeVisible();
      expect((await stored(page, id))?.end).toBe('10:15');
      // Wiederholen: the list's first template makes the series, the row shows the rule with „Ändern …“
      await press(panel.locator('[data-repeatpick]'), touch);
      const list = page.getByRole('menu', { name: 'Wiederholen' });
      await expect(list).toBeVisible();
      // at its choice's left edge – or, where it would leave the window there (the phone: 288 px from x 108), held 8 px inside
      // the window's right edge (placeMenuInRoom keeps every menu in the window)
      const lb = await boxOf(list);
      const rb = await boxOf(panel.locator('[data-repeatpick]'));
      const held = Math.abs(lb.x + lb.width - (page.viewportSize()!.width - 8)) <= 0.5 && lb.x < rb.x;
      expect(Math.abs(lb.x - rb.x) <= 0.5 || held, `Wiederholen: Menü an der linken Kante der Auswahl (${lb.x} / ${rb.x}) oder im Fenster gehalten`).toBe(true);
      await press(list.getByRole('menuitem').first(), touch);
      await expect(panel.locator('[data-repeat="routine"]')).toBeVisible();
      await expect(rowOf(panel, 'Wiederholen').locator('[data-repeatsummary]')).toBeVisible();
      await expect(rowOf(panel, 'Wiederholen').locator('[data-repeatchange]')).toBeVisible();
    });

    // Nachbesserung r14-dz (R14-DZ-B1, -G1, -B3, -G2, -G7): a task without a clock time says „ohne“ as its duration; made a routine,
    // its rows stand in the form's one grid – „Serie“, „Rekord“, „Quote“, „Ausnahmen“ in the name column, their values, „Als Routine
    // zählen“, „Ziel“ and „Pausieren …“ at the controls' edge; the rule in one line where „Ändern …“ stands under it; the editor's
    // „Beginn“ and „Ende“ in the same grid
    test('Routine: Zeilen und Editor im Raster der Form, Dauer „ohne“', async ({ page }) => {
      test.setTimeout(150_000);
      await gotoReady(page, '/');
      const [items, links, cards] = await Promise.all([readStore<StoredItem>(page, 'items'), readStore<{ itemId: string }>(page, 'item_documents'), readStore<{ kind: string; refId: string }>(page, 'canvas_cards')]);
      const busy = new Set([...links.map((l) => l.itemId), ...cards.filter((c) => c.kind === 'item').map((c) => c.refId)]);
      const task = items.find((i) => i.week === W41 && !!i.date && !i.start && !i.doneAt && !i.recurrenceId && i.kind !== 'event' && !busy.has(i.id));
      expect(task, 'a plain seed task of KW 41 with a day').toBeDefined();
      // without a time range and a duration: the row „Dauer“ says „ohne“
      const { timeRangeId: _range, durationMin: _duration, ...plain } = task! as StoredItem & { timeRangeId?: string; durationMin?: number };
      await putRecords(page, 'items', [plain]);
      const panel = await openDetails(page, task!.id, phone);
      // R14-DZ-G7: without a duration the choice says „ohne“, quietly in the names' tone
      const pick = durationPick(panel);
      await pick.scrollIntoViewIfNeeded();
      await expect(pick).toHaveAccessibleName('Dauer, ohne');
      const value = pick.getByText('ohne', { exact: true });
      await expect(value).toBeVisible();
      const nameColor = await rowOf(panel, 'Dauer').getByText('Dauer', { exact: true }).evaluate((el) => getComputedStyle(el).color);
      expect(await value.evaluate((el) => getComputedStyle(el).color), '„ohne“ im Ton der Namen').toBe(nameColor);
      if (touch) await expectLesbar(value, { name: 'Wert „ohne“' });
      // a routine: the list's first template, „Als Routine zählen“
      await press(panel.locator('[data-repeatpick]'), touch);
      await press(page.getByRole('menu', { name: 'Wiederholen' }).getByRole('menuitem').first(), touch);
      await expect(panel.locator('[data-repeat="routine"]')).toBeVisible();
      const counts = panel.locator('[data-repeatcounts]');
      await press(counts, touch);
      await expect(counts).toHaveAttribute('aria-pressed', 'true');
      await expect(panel.locator('[data-routinenumber]').first()).toBeVisible();
      await expect(panel.locator('[data-routineexceptions]')).toBeVisible();
      const form = panel.locator('[data-timeform]');
      await expect(form).toHaveAttribute('data-timeform', 'left');
      const edge = (await boxOf(pick)).x;
      const nameX = (await boxOf(rowOf(panel, 'Dauer').getByText('Dauer', { exact: true }))).x;
      const near = (a: number, b: number, what: string, tol = 0.5) => expect(Math.abs(a - b), `${what}: ${a.toFixed(1)} / ${b.toFixed(1)}`).toBeLessThanOrEqual(tol);
      // the rule: in one line where „Ändern …“ stands under it, else beside it
      const summary = await boxOf(rowOf(panel, 'Wiederholen').locator('[data-repeatsummary]'));
      const change = rowOf(panel, 'Wiederholen').locator('[data-repeatchange]');
      const cb = await boxOf(change);
      near(summary.x, edge, 'Regel an der Kante der Steuerungen');
      if (cb.y >= summary.y + summary.height - 0.5) {
        // one line of 18 px, set on the name's middle line (its padding above: half of the row height less the line)
        const rowH = touch ? 44 : 32;
        expect(summary.height, 'Regel einzeilig, wo „Ändern …“ darunter steht').toBeLessThanOrEqual((rowH - 18) / 2 + 18 + 0.5);
        near((await boxOf(change.getByText('Ändern …', { exact: true }))).x, edge, '„Ändern …“: sein Text an der Kante', 1);
      }
      if (touch) await expectTouchZiel(change, 44, { name: 'Ändern …' });
      // „Als Routine zählen“ and „Ziel“ at the controls' edge
      near((await boxOf(counts)).x, edge, '„Als Routine zählen“');
      near((await boxOf(panel.locator('[data-repeatgoal]'))).x, edge, '„Ziel“');
      // the numbers: their names in the name column, their values at the controls' edge
      for (const row of await panel.locator('[data-routinenumber]').all()) {
        const [label, val] = await row.locator('div[dir="auto"]').all();
        near((await boxOf(label)).x, nameX, `Zahl „${await label.textContent()}“: Name in der Namensspalte`);
        near((await boxOf(val)).x, edge, `Zahl „${await label.textContent()}“: Wert an der Kante`);
      }
      // „Ausnahmen“ in the name column, its first entry at the controls' edge
      const exceptions = panel.locator('[data-routineexceptions]');
      near((await boxOf(exceptions.getByText('Ausnahmen', { exact: true }))).x, nameX, '„Ausnahmen“ in der Namensspalte');
      near((await boxOf(exceptions.getByText('keine', { exact: true }))).x, edge, 'Ausnahmen: „keine“ an der Kante');
      if (touch) await expectLesbar(exceptions.getByText('Ausnahmen', { exact: true }), { name: '„Ausnahmen“' });
      // „Pausieren …“ (only while the routine runs on the test's today): its text at the controls' edge (a text button aligns by
      // its text)
      const pause = panel.locator('[data-routinepauseopen]');
      if ((await pause.count()) > 0) {
        await pause.scrollIntoViewIfNeeded();
        near((await boxOf(pause.getByText('Pausieren …', { exact: true }))).x, edge, '„Pausieren …“: sein Text an der Kante', 1);
        if (touch) await expectTouchZiel(pause, 44, { name: 'Pausieren …' });
      }
      // the week's grid with a mouse: its cells at the controls' edge, the week labels in the name column
      if (!touch) {
        const grid = panel.locator('[data-routinegrid]');
        near((await boxOf(grid.locator('[data-gridcell]').first())).x, edge, 'Raster: erste Zelle an der Kante');
        near((await boxOf(grid.locator('[data-gridweek]').first().locator('div[dir="auto"]').first())).x, nameX, 'Raster: KW in der Namensspalte');
      }
      // the editor („Ändern …“): „Beginn“ and „Ende“ in the name column, their controls at the controls' edge
      await press(change, touch);
      const editor = panel.locator('[data-repeateditor]');
      await expect(editor).toBeVisible();
      for (const label of ['Beginn', 'Ende']) near((await boxOf(editor.getByText(label, { exact: true }))).x, nameX, `Editor: „${label}“ in der Namensspalte`);
      near((await boxOf(editor.getByRole('button', { name: /^Beginn/ }))).x, edge, 'Editor: Datum „Beginn“ an der Kante');
      near((await boxOf(editor.getByLabel(/^Alle wie viele/))).x, edge, 'Editor: Feld „Alle“ an der Kante');
      await press(editor.getByRole('button', { name: 'Abbrechen', exact: true }), touch);
      await expect(editor).toHaveCount(0);
    });

    // r14-nf (E66; Robin N268, R14-DZ-B5): the dates of the demo data (next year, the long form)
    for (const { n, sizes } of [
      { n: 2, sizes: phone ? [390, 360] : touch ? [820, 1180] : [1440, 1920] },
      { n: 3, sizes: phone ? [390] : touch ? [820] : [1440, 1920] },
      { n: 5, sizes: phone ? [390, 360] : touch ? [820] : [1440, 1920] },
      { n: 0, sizes: phone ? [390] : touch ? [820] : [1440] },
    ]) {
      test(`Ausnahmen: „+ Datum“ steht nie allein – ${n} Ausnahmen bei ${sizes.join(' und ')}`, async ({ page }) => {
        const days = ['2027-01-13', '2027-02-05', '2027-02-17', '2027-03-03', '2027-03-19'].slice(0, n);
        await gotoReady(page, '/');
        await putRecords(page, 'recurrences', [{ id: 'nf', seriesId: 'nf', title: 'Laufen', columnId: 'col-1', unit: 'week', every: 1, weekdays: [1, 3, 5], from: '2026-09-28', createdAt: 1, updatedAt: 1 }]);
        if (n > 0) await putRecords(page, 'recurrence_days', days.map((key) => ({ id: `nf~${key}`, seriesId: 'nf', key, skipped: true, updatedAt: 1 })));
        await page.reload();
        await expect.poll(async () => (await readStore<StoredItem>(page, 'items')).some((i) => i.id === `nf~${W41}`)).toBe(true);
        for (const width of sizes) {
          await page.setViewportSize({ width, height: width === 1180 ? 820 : width === 820 ? 1180 : phone ? 844 : 900 });
          const panel = await openDetails(page, `nf~${W41}`, phone);
          const row = panel.locator('[data-routineexceptions]');
          await expect(row).toBeVisible();
          await row.scrollIntoViewIfNeeded();
          const add = row.locator('[data-exceptionadd]');
          const entries = await row.locator('[data-exception]').all();
          expect(entries).toHaveLength(n);
          const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
          const a = await boxOf(add);
          const label = await boxOf(row.getByText('Ausnahmen', { exact: true }));
          const last = n > 0 ? await boxOf(entries[n - 1]) : await boxOf(row.getByText('keine', { exact: true }));
          const at = `${n} Ausnahmen bei ${width}`;
          expect(Math.abs(mid(a) - mid(last)), `${at}: „+ Datum“ in der Zeile der letzten Ausnahme`).toBeLessThanOrEqual(0.5);
          expect(a.x, `${at}: „+ Datum“ nach der letzten Ausnahme`).toBeGreaterThanOrEqual(last.x + last.width + 4 - 0.5);
          const block = await boxOf(row);
          expect(a.x + a.width, `${at}: nichts ragt über den Block`).toBeLessThanOrEqual(block.x + block.width + 0.5);
          // one line where the dates fit: the name, two exceptions and the button (0: always)
          if (n === 0 || (n === 2 && width !== 360)) for (const e of entries) expect(Math.abs(mid(await boxOf(e)) - mid(label)), `${at}: eine Zeile`).toBeLessThanOrEqual(0.5);
          if (n === 0 || (n === 2 && width !== 360)) expect(Math.abs(mid(a) - mid(label)), `${at}: eine Zeile`).toBeLessThanOrEqual(0.5);
          // at the controls' edge where they fit there (no exception; the wide stage), else the row begins at the block's edge
          if (n === 2 && width !== 1920) expect(Math.abs((await boxOf(entries[0])).x - (label.x + label.width) - (width === 390 || width === 360 ? 6 : 4)), `${at}: dicht nach dem Namen`).toBeLessThanOrEqual(0.5);
          if (n >= 3) {
            // Nachbesserung (R14-NF-G1): more than one line – every line at the controls' edge, in the order of the dates, and no line
            // more than from the block's edge on; at 360 (no edge of its own) the next lines begin at the block's edge
            const boxes = await Promise.all(entries.map(boxOf));
            const lines = boxes.filter((b, i) => i === 0 || Math.abs(mid(b) - mid(boxes[i - 1])) > 0.5);
            expect(lines.length, `${at}: Zeilen`).toBe(n === 3 || width === 1920 ? 2 : 3);
            expect(Math.abs(mid(boxes[0]) - mid(label)), `${at}: die erste Zeile neben dem Namen`).toBeLessThanOrEqual(0.5);
            if (width !== 360) {
              const edge = (await boxOf(rowOf(panel, 'Wiederholen').locator('[data-repeatsummary]'))).x;
              for (const l of lines) expect(Math.abs(l.x - edge), `${at}: Zeile bei y ${l.y.toFixed(0)} an der Kante der Steuerungen (${l.x.toFixed(1)} / ${edge.toFixed(1)})`).toBeLessThanOrEqual(0.5);
              expect(Math.abs(label.x - block.x), `${at}: der Name an der Blockkante`).toBeLessThanOrEqual(0.5);
            }
            if (width === 360) for (const l of lines.slice(1)) expect(Math.abs(l.x - block.x), `${at}: an der Blockkante`).toBeLessThanOrEqual(0.5);
          }
          if (touch) {
            await expectTouchZiel(add, 44, { name: '„+ Datum“' });
            for (const e of entries) await expectTouchZiel(e, 44, { name: 'Ausnahme' });
            await expectLesbar(add.getByText('Datum', { exact: true }), { name: '„+ Datum“' });
            if (n > 0) await expectLesbar(entries[0].locator('div[dir="auto"]').first(), { name: 'Datum der Ausnahme' });
          }
        }
      });
    }

    test('Aktionen: drei Listenzeilen untereinander mit ganzem Namen, je ein Druck eine Aktion und ein Rückgängig', async ({ page }) => {
      test.setTimeout(120_000);
      const id = await appointment(page);
      let panel = await openDetails(page, id, phone);
      const list = panel.locator('[data-actionlist]');
      await list.scrollIntoViewIfNeeded();
      const names = ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …'];
      const boxes = [];
      for (const name of names) {
        const row = list.getByRole('button', { name, exact: true });
        await expect(row).toContainText(name);
        const b = await boxOf(row);
        boxes.push(b);
        expect(Math.abs(b.height - (touch ? 44 : 36)), `${name}: Zeile ${b.height}`).toBeLessThanOrEqual(0.5);
        if (touch) {
          await expectTouchZiel(row, 44, { name });
          await expectLesbar(row.getByText(name, { exact: true }), { name });
        }
      }
      // under each other, at one left edge
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].y, 'untereinander').toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 0.5);
        expect(Math.abs(boxes[i].x - boxes[0].x), 'eine Kante').toBeLessThanOrEqual(0.5);
      }
      // the keys with the mouse only
      // (r14-bf, P33; L-78: before „⇧D“)
      if (touch) await expect(list.getByText('Umschalt+D', { exact: true })).toHaveCount(0);
      else {
        await expect(list.getByRole('button', { name: 'Duplizieren', exact: true })).toContainText('Strg+D');
        await expect(list.getByRole('button', { name: 'Kopie nächste Woche', exact: true })).toContainText('Umschalt+D');
      }
      const known = new Set((await readStore<StoredItem>(page, 'items')).map((i) => i.id));
      const copies = async () => (await readStore<StoredItem>(page, 'items')).filter((i) => !known.has(i.id));
      // Kopie nächste Woche: one copy in KW 42, the toast names it, one undo
      await press(list.getByRole('button', { name: 'Kopie nächste Woche', exact: true }), touch);
      await expect(toast(page)).toContainText('In KW 42 dupliziert');
      await expect.poll(async () => (await copies()).map((i) => i.week)).toEqual([W42]);
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touch);
      await expect.poll(async () => (await copies()).length).toBe(0);
      // Duplizieren: one copy in the item's cell, one undo
      panel = await openDetails(page, id, phone);
      await press(panel.locator('[data-actionlist]').getByRole('button', { name: 'Duplizieren', exact: true }), touch);
      await expect.poll(async () => (await copies()).map((i) => i.week)).toEqual([W41]);
      await page.keyboard.press('Escape');
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touch);
      await expect.poll(async () => (await copies()).length).toBe(0);
      // Auf Pinnwand legen …: with the one pinboard at once, one undo
      panel = await openDetails(page, id, phone);
      const cardsBefore = (await readStore<{ refId: string }>(page, 'canvas_cards')).filter((c) => c.refId === id).length;
      await press(panel.locator('[data-actionlist]').getByRole('button', { name: 'Auf Pinnwand legen …', exact: true }), touch);
      await expect.poll(async () => (await readStore<{ refId: string }>(page, 'canvas_cards')).filter((c) => c.refId === id).length).toBe(cardsBefore + 1);
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touch);
      await expect.poll(async () => (await readStore<{ refId: string }>(page, 'canvas_cards')).filter((c) => c.refId === id).length).toBe(cardsBefore);
    });

    if (!touch)
      test('Tab erreicht jede Steuerung in Lesefolge: Zeitangabe, Uhrzeit, Dauer, Wiederholen, Aktionen', async ({ page }) => {
        const id = await appointment(page);
        const panel = await openDetails(page, id, phone);
        await rowOf(panel, 'Zeitangabe').getByRole('button', { name: 'Nur Tag', exact: true }).focus();
        const seen: string[] = [];
        for (let i = 0; i < 14; i++) {
          await page.keyboard.press('Tab');
          seen.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim() ?? ''));
        }
        const want = ['Zeitbereich', 'Uhrzeit', 'Von', 'Bis', 'Dauer, 1 Stunde', 'Wiederholen: nicht wiederholen', 'Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …'];
        let at = 0;
        for (const s of seen) if (at < want.length && s === want[at]) at++;
        expect(at, `Lesefolge: ${seen.join(' → ')}`).toBe(want.length);
      });

    if (project !== 'ipad')
      test('Platz von „Zeit“ bis zum Ende: höchstens 10 % über dem Zielwert und kürzer als vorher', async ({ page }) => {
        const id = await appointment(page);
        const panel = await openDetails(page, id, phone);
        const room = await panel.locator('[data-timeform]').evaluate((form) => {
          let box = form.parentElement;
          while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
          if (!box) return -1;
          const top = form.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
          return Math.round(box.scrollHeight - top);
        });
        const { target, before } = ROOM[phone ? 'mobile' : 'desktop'];
        test.info().annotations.push({ type: 'platz', description: JSON.stringify({ project, room, target, before }) });
        expect(room, 'gemessen').toBeGreaterThan(0);
        expect(room, `höchstens 10 % über ${target}`).toBeLessThanOrEqual(Math.round(target * 1.1));
        expect(room, `kürzer als vorher (${before})`).toBeLessThan(before);
      });
  });
}
