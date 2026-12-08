// Stufe und Kategorie in den Details, Form E (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME13; Robin N321 „ja gegenentwurf“,
// N319 „einfach ein Plus als immer letztes Symbol“ · „das Farbige gefällt auf gar keinen Fall“, N314 „nicht zu viel höher … flexibel
// ist von der Breite“):
// - Höhen der Tabelle im Paketabschnitt (von der Unterkante der Spalten bis zum Feld „Woche“, ± 1 px; die Ausnahme +38 / +44 für das
//   Feld in eigener Reihe), nie höher als heute;
// - Reihen: höchstens zwei, „+“ zuletzt und nie allein, „Ohne“ und die gewählte immer zu sehen, der Rest unter „n weitere“; die
//   geschätzte Breite jedes Knopfs (core choiceChipWidth) nie schmaler als der echte – Schätzung gleich Umbruch; kein Name abgeschnitten;
// - das Feld beim „+“: daneben (nichts verschiebt sich) oder in eigener Reihe, nie über einem Knopf; Tab, Enter, Esc; „n weitere“ mit
//   Pfeiltasten, Enter und Esc, der Fokus danach auf „n weitere“;
// - keine Links „Fächer …“ / „Kategorien …“ mehr; Stufe mit dem Namen links in der Spalte des Formulars; nichts Farbiges am Knopf;
// - am Touch (820, 390): Knöpfe sichtbar 32, jedes Ziel 44, Texte ganz (expectLesbar).

import type { Locator, Page } from '@playwright/test';

import { choiceChipWidth, moreChipWidth } from '../../src/core/layout/choiceRows';
import { boxOf, expect, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test } from './fixtures';
import { expectNoStrayScroll } from './gestaltung';
import { detailsPanel } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

type Box = { x: number; y: number; width: number; height: number };

const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const ITEM = 'kw-item';
const FONT = 13;
const TILE = 18;

const LONG = ['Skiurlaub', 'Balkon und Garten', 'Kundenprojekt Nordwest', 'Steuererklärung 2026', 'Wohnungsrenovierung', 'Familienfeier Großeltern', 'Musikunterricht', 'Ehrenamt Sportverein', 'Reiseplanung Portugal', 'Digitale Ordnung', 'Weiterbildung Statistik', 'Fotobuch'];
const ICONS = ['flag', 'house', 'briefcase', 'mail', 'zap', 'users', 'star', 'dumbbell', 'bookmark', 'lightbulb', 'graduation-cap', 'book-open'];

interface Case {
  /** The names of the item's column's categories, in their order. */
  labels: readonly string[];
  /** The chosen one's name (absent: „Ohne“). */
  chosen?: string;
  /** The column's compartments: stages (Plan, Do, Done) or free ones. */
  slots?: { mode: 'stages' | 'free'; names: readonly string[] };
}

const STAGES = { mode: 'stages', names: ['Plan', 'Do', 'Done'] } as const;
const labelsOf = (names: readonly string[]) => names.map((name, i) => ({ id: `kw-l${i}`, name, icon: ICONS[i % ICONS.length], columnId: 'col-1', order: i, createdAt: T + i, updatedAt: T + i }));

/** The seed's items, series and labels replaced: one item in col-1 (with the case's compartments and categories); `path` loaded. */
async function scene(page: Page, c: Case, path: string, panelWidth?: number): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  const labels = labelsOf(c.labels);
  const slots = c.slots?.names.map((label, i) => ({ id: `kw-s${i}`, label }));
  const chosen = labels.find((l) => l.name === c.chosen)?.id;
  const item = { id: ITEM, title: 'Fotobuch gestalten', columnId: 'col-1', week: W41, sortKey: 'a0', createdAt: T, updatedAt: T, ...(chosen ? { labelId: chosen } : null), ...(slots ? { slotId: slots[0].id } : null) };
  await page.evaluate(
    ({ item, labels, slots, mode, panelWidth }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'labels', 'columns', 'settings'], 'readwrite');
          for (const s of ['items', 'recurrences', 'recurrence_days', 'labels']) tx.objectStore(s).clear();
          tx.objectStore('items').put(item);
          for (const l of labels) tx.objectStore('labels').put(l);
          const cols = tx.objectStore('columns');
          const get = cols.get('col-1');
          get.onsuccess = () => {
            const col = { ...get.result };
            delete col.slots;
            delete col.slotMode;
            if (slots) col.slots = slots;
            if (mode === 'stages') col.slotMode = 'stages';
            cols.put(col);
          };
          if (panelWidth) for (const cls of ['compact', 'medium', 'large']) tx.objectStore('settings').put({ key: `view.panelWidth.board.${cls}`, value: String(panelWidth) });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { item, labels, slots, mode: c.slots?.mode, panelWidth },
  );
  await gotoReady(page, path);
  await page.waitForTimeout(400);
}

const panelOf = (page: Page): Locator => detailsPanel(page);
const choiceGroup = (scope: Locator, name = 'Kategorie'): Locator => scope.getByRole('group', { name, exact: true }).filter({ visible: true }).first();
const plusOf = (scope: Locator): Locator => scope.getByRole('button', { name: /^Neue Kategorie( –|$)/ });
const nameField = (page: Page): Locator => page.getByLabel('Name der neuen Kategorie', { exact: true }).filter({ visible: true });

/** From the column chips' lower edge to the week stepper's top (the table's „Höhe“). */
async function blockHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const shown = (sel: string) => [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0 && !e.closest('[data-tabscene]:not([data-tabscene="active"])'));
    const cols = shown('[data-placepart="columns"]')!.getBoundingClientRect();
    const week = shown('[data-weekpick]')!.getBoundingClientRect();
    return Math.round((week.top - cols.bottom) * 10) / 10;
  });
}

/** The faces of the chips of a group (their visible boxes, not the 44-px targets), with their accessible names. */
async function chipFaces(group: Locator): Promise<{ name: string; box: Box; text: string }[]> {
  return group.evaluate((g) =>
    [...g.querySelectorAll('[role="button"],button')]
      .filter((b) => b.getBoundingClientRect().width > 0 && !b.closest('[aria-hidden="true"]') && !b.closest('[data-choicefield]'))
      .map((b) => {
        const face = (b.firstElementChild as HTMLElement | null) ?? (b as HTMLElement);
        const r = face.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? '', box: { x: r.x, y: r.y, width: r.width, height: r.height }, text: (b.textContent ?? '').trim() };
      }),
  );
}

/** A picture of the details (the side panel, or the phone's page) beside the test's output – for the picture sheet's review. */
async function shot(page: Page, name: string): Promise<void> {
  const panel = page.locator('[data-tabscene="active"] [data-panel="details"], [data-tabscene="active"] [data-overlay="details"]').filter({ visible: true }).first();
  const clip = (await panel.count()) > 0 ? await panel.boundingBox() : null;
  await page.mouse.move(2, 2);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), ...(clip ? { clip } : null) });
}

/** Rows of chips: their distinct tops. */
const rowsOf = (faces: { box: Box }[]): number => new Set(faces.map((f) => Math.round(f.box.y))).size;

/** Each chip's estimate (as the app reckons it) is at least its real width – the estimate never breaks less than the browser. */
async function expectEstimateHolds(group: Locator, touch: boolean): Promise<void> {
  const least = touch ? 44 : 0;
  for (const f of await chipFaces(group)) {
    if (/^Neue Kategorie/.test(f.name)) continue;
    const more = /^(\d+) weitere/.exec(f.text);
    const est = more ? moreChipWidth(Number(more[1]), FONT, least) : choiceChipWidth(f.text, FONT, /^Kategorie: /.test(f.name) && f.text !== 'Ohne' ? TILE : 0, least);
    expect(f.box.width, `geschätzt ${est} ≥ echt ${f.box.width.toFixed(1)}: ${f.name}`).toBeLessThanOrEqual(est + 0.5);
  }
}

/** At most two rows, „+“ last and never alone in its row, nothing reaches out of the panel, no label cut. */
async function expectRows(panel: Locator, group: Locator, opts: { plus?: boolean } = {}): Promise<{ names: string[]; rows: number }> {
  const faces = await chipFaces(group);
  const rows = rowsOf(faces);
  expect(rows, 'höchstens zwei Reihen').toBeLessThanOrEqual(2);
  const p = await boxOf(panel);
  for (const f of faces) expect(f.box.x + f.box.width, `${f.name} ragt nicht über den Rand`).toBeLessThanOrEqual(p.x + p.width - 15.5);
  if (opts.plus !== false) {
    const last = faces[faces.length - 1];
    expect(last.name, '„+“ ist der letzte Knopf').toMatch(/^Neue Kategorie/);
    const inRow = faces.filter((f) => Math.abs(f.box.y - last.box.y) < 1);
    expect(inRow.length, '„+“ steht nie allein in seiner Reihe').toBeGreaterThan(1);
  }
  const cut = await group.evaluate((g) => [...g.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && (e.textContent ?? '').trim() && e.scrollWidth > e.clientWidth + 0.5).map((e) => e.textContent));
  expect(cut, 'kein Name abgeschnitten').toEqual([]);
  return { names: faces.map((f) => f.name), rows };
}

// ── desktop: the side panel at 384 (1440 × 900) ──

test.describe('Form E in der Leiste, Maus 1440', { tag: ['@desktop', '@details', '@board'] }, () => {
  const CASES: { title: string; c: Case; most: number; rows?: number }[] = [
    { title: 'Stufe, eine Kategorie', c: { labels: ['Fotobuch'], chosen: 'Fotobuch', slots: STAGES }, most: 204 },
    { title: 'Stufe, zwei Kategorien', c: { labels: ['Fotobuch', 'Skiurlaub'], chosen: 'Fotobuch', slots: STAGES }, most: 204 },
    { title: 'Stufe, zwölf lange Namen', c: { labels: LONG, chosen: 'Familienfeier Großeltern', slots: STAGES }, most: 242 },
    { title: 'eine Kategorie, kein Fach', c: { labels: ['Fotobuch'], chosen: 'Fotobuch' }, most: 147 },
    { title: 'drei Kategorien, kein Fach', c: { labels: ['Verein', 'Wettkampf', 'Fest'], chosen: 'Verein' }, most: 185 },
    { title: 'noch keine Kategorie', c: { labels: [] }, most: 147 },
    { title: 'vier Fächer, zwei Kategorien', c: { labels: ['Verein', 'Wettkampf'], slots: { mode: 'free', names: ['Kraft', 'Ausdauer', 'Dehnen'] } }, most: 242 },
    { title: 'sechs Fächer, eine Kategorie', c: { labels: ['Fest'], slots: { mode: 'free', names: ['Eltern', 'Großeltern', 'Freundeskreis', 'Nachbarn', 'Patenkinder'] } }, most: 242 },
  ];
  for (const { title, c, most } of CASES) {
    test(`Höhe ${title}: höchstens ${most} px, höchstens zwei Reihen, „+“ zuletzt, Schätzung gleich Umbruch`, async ({ page }) => {
      await scene(page, c, `/?item=${ITEM}`);
      const panel = panelOf(page);
      const group = choiceGroup(panel);
      await expect(group).toBeVisible();
      expect(await blockHeight(page), title).toBeLessThanOrEqual(most + 1);
      const { names } = await expectRows(panel, group);
      expect(names[0], '„Ohne“ zuerst oder neben der gewählten').toMatch(/^Kategorie: (Ohne|.+)$/);
      expect(names.some((n) => n === 'Kategorie: Ohne')).toBe(true);
      if (c.chosen) {
        await expect(group.getByRole('button', { name: `Kategorie: ${c.chosen}`, exact: true })).toHaveAttribute('aria-pressed', 'true');
      }
      await expectEstimateHolds(group, false);
      // no links, no coloured chip face: the chosen one wears the chips' own choice (since r14-fa ME4 an accent outline on
      // controlBg) – the same face as „Ohne“ chosen
      await expect(panel.locator('[data-detailspart]')).toHaveCount(0);
      if (c.slots) {
        const word = c.slots.mode === 'stages' ? 'Stufe' : 'Fach';
        const row = panel.locator(`[data-formrow="${word}"]`);
        await expect(row).toBeVisible();
        // the name left, in the form's column – on one line with the rows from „Zeit“ on
        const nameBox = await boxOf(row.getByText(word, { exact: true }));
        const timeName = await boxOf(panel.locator('[data-formrow="Zeitangabe"], [data-formrow="Dauer"]').first().locator('div[dir="auto"]').first());
        expect(Math.abs(nameBox.x - timeName.x), 'Name in der Spalte des Formulars').toBeLessThanOrEqual(0.5);
      }
      await expectNoStrayScroll(panel, { what: title });
      await shot(page, title);
    });
  }

  test('Leiste 576, zwölf lange Namen: höchstens 242 px', async ({ page }) => {
    await scene(page, { labels: LONG, chosen: 'Fotobuch', slots: STAGES }, `/?item=${ITEM}`, 576);
    const panel = panelOf(page);
    expect(Math.round((await boxOf(panel)).width)).toBe(576);
    expect(await blockHeight(page)).toBeLessThanOrEqual(243);
    await expectRows(panel, choiceGroup(panel));
    await expectEstimateHolds(choiceGroup(panel), false);
  });

  test('breite Leiste mit zwei Spalten: bis zum Ende der Knöpfe höchstens 206 px, „+“ nie allein', async ({ page }) => {
    await scene(page, { labels: ['Fotobuch', 'Skiurlaub'], chosen: 'Skiurlaub', slots: STAGES }, `/?item=${ITEM}`, 688);
    const panel = panelOf(page);
    await expect(panel.locator('[data-detailscolumn="left"]')).toBeVisible();
    const group = choiceGroup(panel);
    await expectRows(panel, group);
    const h = await page.evaluate(() => {
      const shown = (sel: string) => [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0 && !e.closest('[data-tabscene]:not([data-tabscene="active"])'));
      const cols = shown('[data-placepart="columns"]')!.getBoundingClientRect();
      const g = shown('[role="group"][aria-label="Kategorie"]')!.getBoundingClientRect();
      return g.bottom - cols.bottom;
    });
    expect(h).toBeLessThanOrEqual(207);
  });

  test('„n weitere“: Liste genau der verborgenen, Pfeiltasten und Enter wählen, Esc schließt; der Fokus danach auf „n weitere“', async ({ page }) => {
    await scene(page, { labels: LONG, chosen: 'Skiurlaub', slots: STAGES }, `/?item=${ITEM}`);
    const panel = panelOf(page);
    const group = choiceGroup(panel);
    const more = group.getByRole('button', { name: /^\d+ weitere Kategorien zeigen$/ });
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute('aria-haspopup', 'menu');
    const shown = (await chipFaces(group)).map((f) => f.name.replace(/^Kategorie: /, '')).filter((n) => !/weitere|Neue Kategorie/.test(n));
    const n = Number(/^(\d+)/.exec((await more.getAttribute('aria-label')) ?? '')![1]);
    await more.click();
    const menu = page.getByRole('menu', { name: 'Weitere Kategorien' });
    await expect(menu).toBeVisible();
    const rows = (await menu.getByRole('menuitemradio').allInnerTexts()).map((t) => t.trim());
    expect(rows).toHaveLength(n);
    expect(rows.filter((r) => shown.includes(r)), 'nur die verborgenen').toEqual([]);
    expect(shown.length + n).toBe(LONG.length + 1);
    await page.screenshot({ path: test.info().outputPath('n-weitere-offen.png') });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
    // keys: open with Enter, down one row, Enter chooses it – the focus stays on „n weitere“ although it was built anew
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await page.keyboard.press('ArrowDown');
    const pick = (await menu.locator('[role="menuitemradio"]:focus').innerText()).trim();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(group.getByRole('button', { name: `Kategorie: ${pick}`, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: /^\d+ weitere Kategorien zeigen$/ })).toBeFocused();
    await expectRows(panel, group);
  });

  test('das Öffnen von „n weitere“ zeichnet das Board nicht neu (Render-Probe; Gegenfall: die Knöpfe zeichnen)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'ChoiceChips']);
    await scene(page, { labels: LONG, chosen: 'Skiurlaub', slots: STAGES }, `/?item=${ITEM}`);
    const more = choiceGroup(panelOf(page)).getByRole('button', { name: /^\d+ weitere Kategorien zeigen$/ });
    await expect(more).toBeVisible();
    await startRenderCount(page);
    await more.click();
    await expect(page.getByRole('menu', { name: 'Weitere Kategorien' })).toBeVisible();
    const n = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders-n-weitere', description: JSON.stringify(n) });
    expect(n.ChoiceChips ?? 0, 'Gegenfall: die Knöpfe zeichnen').toBeGreaterThan(0);
    expect(n.Board ?? 0, 'das Board nicht').toBe(0);
    expect(n.WeekRowImpl ?? 0).toBe(0);
    expect(n.CardImpl ?? 0).toBe(0);
  });

  test('„+“: das Feld daneben, nichts verschiebt sich; Enter legt an und wählt, der Fokus auf „+“; erneuter Druck auf „+“ in eigener Reihe schließt', async ({ page }) => {
    await scene(page, { labels: ['Fotobuch'], chosen: 'Fotobuch', slots: STAGES }, `/?item=${ITEM}`);
    const panel = panelOf(page);
    const group = choiceGroup(panel);
    const before = await chipFaces(group);
    const h0 = await blockHeight(page);
    const plus = plusOf(group);
    await expect(plus).toHaveAccessibleName('Neue Kategorie');
    // Tab order as seen: „Ohne“, „Fotobuch“, „+“
    await group.getByRole('button', { name: 'Kategorie: Ohne', exact: true }).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(plus).toBeFocused();
    const plusBox = (await chipFaces(group)).find((f) => /^Neue Kategorie/.test(f.name))!.box;
    await page.keyboard.press('Enter');
    const field = nameField(page);
    await expect(field).toBeFocused();
    const beside = panel.locator('[data-choicefield="beside"]');
    await expect(beside).toBeVisible();
    const fb = await boxOf(beside);
    expect(Math.abs(fb.x - plusBox.x), 'das Feld beginnt am „+“').toBeLessThanOrEqual(0.5);
    expect(Math.abs(fb.y - plusBox.y), 'auf der Höhe des „+“').toBeLessThanOrEqual(0.5);
    // nothing moved, no chip under the field
    const after = await chipFaces(group);
    for (const f of before.filter((b) => !/^Neue Kategorie/.test(b.name))) {
      const now = after.find((a) => a.name === f.name)!;
      expect(Math.abs(now.box.x - f.box.x) + Math.abs(now.box.y - f.box.y), `${f.name} bleibt stehen`).toBeLessThanOrEqual(0.5);
      expect(now.box.x + now.box.width <= fb.x + 0.5 || now.box.y + now.box.height <= fb.y + 0.5 || now.box.y >= fb.y + fb.height - 0.5, `${f.name} liegt nicht unter dem Feld`).toBe(true);
    }
    expect(await blockHeight(page)).toBe(h0);
    await shot(page, 'feld-daneben');
    // „+“ is out of the tab order (and hidden under the field) while the field is open
    await expect(group.locator('[data-labeladd="1"]')).toHaveAttribute('tabindex', '-1');
    await page.keyboard.type('Reise');
    await page.keyboard.press('Enter');
    await expect(group.getByRole('button', { name: 'Kategorie: Reise', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(plusOf(group)).toBeFocused();
    // Esc: nothing
    await page.keyboard.press('Enter');
    await page.keyboard.type('Weg');
    await page.keyboard.press('Escape');
    await expect(nameField(page)).toHaveCount(0);
    await expect(group.getByRole('button', { name: 'Kategorie: Weg', exact: true })).toHaveCount(0);
  });

  test('„+“ ohne Platz daneben: das Feld in eigener Reihe (+38 px), Knöpfe und „+“ bleiben stehen; ein Druck auf „+“ schließt es', async ({ page }) => {
    // „Ohne“, two categories and „+“ fill the row: „+“ stands at its end with less than 100 px beside it
    await scene(page, { labels: ['Fotobuch', 'Skiurlaub'], chosen: 'Fotobuch', slots: STAGES }, `/?item=${ITEM}`);
    const panel = panelOf(page);
    const group = choiceGroup(panel);
    const before = await chipFaces(group);
    const h0 = await blockHeight(page);
    const plus = plusOf(group);
    const pb = before.find((f) => /^Neue Kategorie/.test(f.name))!.box;
    const p = await boxOf(panel);
    expect(p.x + p.width - 16 - pb.x, 'weniger als 100 px ab dem „+“').toBeLessThan(100);
    await plus.click();
    await expect(nameField(page)).toBeFocused();
    const row = panel.locator('[data-choicefield="row"]');
    await expect(row).toBeVisible();
    expect(await blockHeight(page), 'die eigene Reihe: 38 px').toBe(h0 + 38);
    const after = await chipFaces(group);
    for (const f of before) {
      const now = after.find((a) => a.name === f.name)!;
      expect(Math.abs(now.box.x - f.box.x) + Math.abs(now.box.y - f.box.y), `${f.name} bleibt stehen`).toBeLessThanOrEqual(0.5);
    }
    const fieldBox = await boxOf(row);
    for (const f of after) expect(f.box.y + f.box.height, `${f.name} liegt über dem Feld`).toBeLessThanOrEqual(fieldBox.y + 0.5);
    await expect(plus).toBeVisible();
    await shot(page, 'feld-eigene-reihe');
    // empty: the press on „+“ closes the field and makes nothing (with a name it would count as left with a name)
    await plus.click();
    await expect(nameField(page)).toHaveCount(0);
    expect(await blockHeight(page)).toBe(h0);
  });

  test('Tab-Reihenfolge wie zu sehen: Spalte, Stufe, Kategorie, Woche', async ({ page }) => {
    await scene(page, { labels: ['Fotobuch'], chosen: 'Fotobuch', slots: STAGES }, `/?item=${ITEM}`);
    const panel = panelOf(page);
    const stufe = panel.locator('[data-formrow="Stufe"]');
    await stufe.getByRole('button').first().focus();
    const order: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? '') + '|' + (document.activeElement?.closest('[data-formrow]')?.getAttribute('data-formrow') ?? '')));
    }
    const firstKat = order.findIndex((o) => o.startsWith('Kategorie:'));
    const week = order.findIndex((o) => /Woche/.test(o));
    expect(firstKat, order.join(' / ')).toBeGreaterThan(0);
    expect(week, order.join(' / ')).toBeGreaterThan(firstKat);
  });

  test('gesperrte Stufen gedimmt und ohne Druck: ein Termin nie „Done“', async ({ page }) => {
    await scene(page, { labels: ['Fotobuch'], slots: STAGES }, `/?item=${ITEM}`);
    // the item as an appointment with a time: its last stage is shut
    await page.evaluate(
      (id) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('items', 'readwrite');
            const s = tx.objectStore('items');
            const g = s.get(id);
            g.onsuccess = () => s.put({ ...g.result, kind: 'event', date: '2026-10-09', start: '10:00', end: '11:00' });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
      ITEM,
    );
    await gotoReady(page, `/?item=${ITEM}`);
    const done = panelOf(page).locator('[data-formrow="Stufe"]').getByRole('button', { name: 'Stufe: Done', exact: true });
    await expect(done).toBeVisible();
    await expect(done).toBeDisabled();
  });
});

// ── touch: the iPad upright (820) and the phone (390) ──

for (const [label, tags, phone] of [
  ['iPad hoch 820', ['@ipad'], false],
  ['Handy 390', ['@mobile'], true],
] as const) {
  test.describe(`Form E am Touch, ${label}`, { tag: [...tags, '@details'] }, () => {
    test('zwei Kategorien mit Stufe: höchstens 228 px; Knöpfe sichtbar 32, jedes Ziel 44, Texte ganz', async ({ page }) => {
      await scene(page, { labels: ['Fotobuch', 'Skiurlaub'], chosen: 'Fotobuch', slots: STAGES }, phone ? `/item/${ITEM}` : `/?item=${ITEM}`);
      await page.waitForTimeout(400);
      const panel = phone ? page.locator('body') : panelOf(page);
      const group = choiceGroup(panel);
      await expect(group).toBeVisible();
      expect(await blockHeight(page)).toBeLessThanOrEqual(229);
      await expectRows(phone ? page.locator('[data-panel="details"], body').first() : panel, group);
      for (const f of await chipFaces(group)) expect(Math.round(f.box.height), `${f.name} sichtbar 32`).toBe(32);
      for (const b of await group.getByRole('button').all()) {
        const name = (await b.getAttribute('aria-label')) ?? 'Knopf';
        await expectTouchZiel(b, 44, { name });
        const text = b.locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first();
        if ((await text.count()) > 0) await expectLesbar(text, { name });
      }
      await expectEstimateHolds(group, true);
      // the switch of the stages: 44 high
      const sw = page.locator('[data-formrow="Stufe"]').filter({ visible: true }).first().getByRole('button').first();
      await expectTouchZiel(sw, 44, { name: 'Stufe' });
      await shot(page, 'zwei-kategorien-stufe');
    });

    if (phone) {
      test('Handy: eine Kategorie höchstens 159 px, zwölf lange Namen höchstens 272 px', async ({ page }) => {
        await scene(page, { labels: ['Fotobuch'], chosen: 'Fotobuch' }, `/item/${ITEM}`);
        await page.waitForTimeout(400);
        expect(await blockHeight(page)).toBeLessThanOrEqual(160);
        await scene(page, { labels: LONG, chosen: 'Familienfeier Großeltern', slots: STAGES }, `/item/${ITEM}`);
        await page.waitForTimeout(400);
        expect(await blockHeight(page)).toBeLessThanOrEqual(273);
        const group = choiceGroup(page.locator('body'));
        await expectRows(page.locator('body'), group);
        await expectEstimateHolds(group, true);
        await shot(page, 'zwoelf-lange-namen');
      });
    }

    // Sammelrunde 1.1-M (R14-KG1-G1): with one category and the stages „+“ has room beside it – the field stands there, its face on
    // the line of „Ohne“ and „Fotobuch“ (± 0.5 px), 32 high; before it sat 6 px lower and left 6 px to the line below
    test('„+“ tippen mit einer Kategorie: das Feld neben dem „+“ auf der Linie der Knöpfe, sichtbar 32', async ({ page }) => {
      await scene(page, { labels: ['Fotobuch'], chosen: 'Fotobuch', slots: STAGES }, phone ? `/item/${ITEM}` : `/?item=${ITEM}`);
      await page.waitForTimeout(400);
      const group = choiceGroup(page.locator('body'));
      const before = await chipFaces(group);
      await plusOf(group).tap();
      await expect(nameField(page)).toBeVisible();
      await expect(page.locator('[data-choicefield="beside"]')).toBeVisible();
      const face = await page.locator('[data-choicefield="beside"] input').first().evaluate((el) => {
        const r = (el.parentElement!.firstElementChild as HTMLElement).getBoundingClientRect();
        return { y: r.y, height: r.height };
      });
      for (const name of ['Kategorie: Ohne', 'Kategorie: Fotobuch']) {
        const chip = before.find((b) => b.name === name)!.box;
        expect(Math.abs(face.y - chip.y), `the field's face at ${face.y}, ${name} at ${chip.y}`).toBeLessThanOrEqual(0.5);
      }
      expect(Math.round(face.height)).toBe(32);
      await shot(page, 'feld-daneben-eine-kategorie');
    });

    test('„+“ tippen: das Feld neben dem „+“ oder in eigener Reihe (+44), nie über einem Knopf; ✓ legt an', async ({ page }) => {
      await scene(page, { labels: ['Fotobuch', 'Skiurlaub'], chosen: 'Fotobuch', slots: STAGES }, phone ? `/item/${ITEM}` : `/?item=${ITEM}`);
      await page.waitForTimeout(400);
      const group = choiceGroup(page.locator('body'));
      const before = await chipFaces(group);
      const h0 = await blockHeight(page);
      await plusOf(group).tap();
      const field = nameField(page);
      await expect(field).toBeVisible();
      const own = (await page.locator('[data-choicefield="row"]').count()) > 0;
      if (own) expect(await blockHeight(page), 'eigene Reihe am Touch: 44 px').toBe(h0 + 44);
      else expect(await blockHeight(page)).toBe(h0);
      await shot(page, own ? 'feld-eigene-reihe' : 'feld-daneben');
      if (!own) {
        // Sammelrunde 1.1-M (R14-KG1-G1): beside „+“ the field's face takes the place of „+“'s face – the same top, 32 high, on the
        // chips' line (before it sat 6 px lower, its 44-px target shifted once more by the half of 44 − 32)
        const plusFace = before.find((b) => /^Neue Kategorie/.test(b.name))!.box;
        const face = await page.locator('[data-choicefield="beside"] input').first().evaluate((el) => {
          const r = (el.parentElement!.firstElementChild as HTMLElement).getBoundingClientRect();
          return { y: r.y, height: r.height };
        });
        expect(Math.abs(face.y - plusFace.y), `the field's face at ${face.y}, „+“'s at ${plusFace.y}`).toBeLessThanOrEqual(0.5);
        expect(Math.round(face.height), 'the field visibly 32 like the chips').toBe(32);
      }
      const fb = await boxOf(page.locator('[data-choicefield]').first());
      for (const f of before.filter((b) => !/^Neue Kategorie/.test(b.name))) {
        const apart = f.box.x + f.box.width <= fb.x + 0.5 || f.box.y + f.box.height <= fb.y + 0.5 || f.box.y >= fb.y + fb.height - 0.5;
        expect(apart, `${f.name} liegt nicht unter dem Feld`).toBe(true);
      }
      await expectTouchZiel(page.getByRole('button', { name: 'Kategorie anlegen und wählen' }).filter({ visible: true }).first(), 44, { name: '✓' });
      await field.fill('Lesen');
      await page.getByRole('button', { name: 'Kategorie anlegen und wählen' }).filter({ visible: true }).first().tap();
      await expect(group.getByRole('button', { name: 'Kategorie: Lesen', exact: true })).toHaveAttribute('aria-pressed', 'true');
    });
  });
}
