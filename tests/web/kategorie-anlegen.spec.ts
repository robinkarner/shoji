// Kategorie und Fach dort anlegen, wo man sie braucht (r14-kf, Auftrag runde14-1.0.2-teil-c Paket KF Abnahme (c) und (e), E32, E33;
// Robin N257: „man muss da Kategorien natürlich, wenn man einen Termin erstellt hat, auch erstellen können dort. Nicht nur über die
// Lanes, also über die Spaltenbearbeitungsmenü. Das ist ja hirnrissig“).
// - desktop: in den Details von Board, Kalender und Pinnwand-Element und in der Detailkarte steht „Kategorie“ auch in einer Spalte ohne
//   Kategorien, mit „Ohne“ und „+ Kategorie“; das Feld legt mit Enter, ✓ und beim Verlassen an und wählt (ein Rückgängig-Eintrag
//   nimmt beides), Esc legt nichts an; Tab erreicht „+ Kategorie“, Enter öffnet das Feld; „Neue Kategorie …“ aus dem Element-Menü
//   öffnet die Details mit dem Feld; bei 12 Kategorien ist „+ Kategorie“ gesperrt mit Hinweis; „Fächer …“ öffnet das Fenster neben
//   den Details (es deckt sie höchstens 0,5 px), ein Fach angelegt ist danach in den Details wählbar; mit Bearbeitungsmodus steht
//   immer nur ein Fenster der Spalte.
// - ipad: dasselbe am Touch (✓), das Fenster neben den Details oder – wo daneben kein Platz ist – geklemmt; Ziele 44 px, Texte ganz.
// - mobile: die Seite des Elements, „Kategorien …“ als Blatt von unten; Ziele 44 px, Texte ganz.
// - Profil „voll“ bei 1440, 820 und 390: die Namen im Abschnitt „Kategorie“ ganz (expectLesbar), am Touch jedes Ziel 44 px.
// Nachgeführt in r14-kg1 (Auftrag runde14-1.1-marke-2 Paket KG1, ME13, ME15; Robin N314 „nur hinzufügen und auswählen“, N319, N321;
// L-78): in den Details heißt „+ Kategorie“ jetzt „+“ mit dem Namen „Neue Kategorie“ (Form E; die Detailkarte behält ihr „+ Kategorie“
// bis KG2); die Links „Fächer …“ und „Kategorien …“ sind weg – die Fenster öffnen am Spaltenkopf (spaltenkopf-fenster.spec.ts); bei 12
// Kategorien sagt das gesperrte „+“ den Grund (Name und Tooltip) statt eines Hinweises unter der Reihe.

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, columnHeader, expect, fitCanvas, gotoReady, test } from './fixtures';
import { expectNoStrayScroll } from './gestaltung';
import { detailsPanel, FULL, loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
type Stored = { id: string; title: string; columnId: string; week: string; labelId?: string; slotId?: string };
type StoredLabel = { id: string; name: string; columnId?: string; order: number };
type StoredColumn = { id: string; name: string; order: number; slots?: { id: string; label: string }[] };

const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const TASK = 'kf-task';
const EVENT = 'kf-event';
const ITEMS = [
  { id: TASK, title: 'Steuer machen', columnId: 'col-1', week: W41, sortKey: 'a0', createdAt: T, updatedAt: T },
  { id: EVENT, title: 'Zahnarzt am Freitag', columnId: 'col-2', week: W41, sortKey: 'a1', date: FRIDAY, start: '10:00', end: '11:00', kind: 'event', createdAt: T, updatedAt: T },
];

const toast = (page: Page): Locator => page.getByRole('alert');
const group = (scope: Locator): Locator => scope.getByRole('group', { name: 'Kategorie', exact: true });
/** „+“ of the details (form E, r14-kg1) and „+ Kategorie“ of the calendar's detail card (until KG2). */
const addChip = (scope: Locator): Locator => scope.getByRole('button', { name: /^Neue Kategorie( –|$)/ });
const nameField = (page: Page): Locator => page.getByLabel('Name der neuen Kategorie', { exact: true }).filter({ visible: true });
const partWindows = (page: Page): Locator => page.getByRole('dialog', { name: /^(Fächer|Kategorien) · / });

async function readStore<T>(page: Page, name: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as T[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}
const stored = async (page: Page, id: string) => (await readStore<Stored>(page, 'items')).find((i) => i.id === id);
const labelsIn = async (page: Page, columnId: string) => (await readStore<StoredLabel>(page, 'labels')).filter((l) => l.columnId === columnId).sort((a, b) => a.order - b.order);
const columnOf = async (page: Page, id: string) => (await readStore<StoredColumn>(page, 'columns')).find((c) => c.id === id)!;

/** The seed's items, series and labels replaced by ITEMS (+ `labels`), then `path` loaded. */
async function scene(page: Page, path: string, labels: object[] = []): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    ({ rows, extra }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'labels'], 'readwrite');
          for (const s of ['items', 'recurrences', 'recurrence_days', 'labels']) tx.objectStore(s).clear();
          for (const r of rows) tx.objectStore('items').put(r);
          for (const l of extra) tx.objectStore('labels').put(l);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { rows: ITEMS, extra: labels },
  );
  await gotoReady(page, path);
  await page.waitForTimeout(300);
}

// ── desktop ──

test.describe('Kategorie am Ort anlegen, Maus 1440', { tag: ['@desktop', '@details', '@board'] }, () => {
  test('Board: Spalte ohne Kategorien – „Ohne“ und „+“; Tab und Enter öffnen das Feld, Enter legt an und wählt, Strg+Z nimmt beides; Esc legt nichts an', async ({ page }) => {
    await scene(page, `/?item=${TASK}`);
    const panel = detailsPanel(page);
    const choice = group(panel);
    await expect(choice.getByRole('button', { name: 'Kategorie: ohne' })).toHaveAttribute('aria-pressed', 'true');
    const add = addChip(choice);
    await expect(add).toHaveAccessibleName('Neue Kategorie');
    // the keys: Tab from „Ohne“ reaches „+“, Enter opens the field with the focus
    await choice.getByRole('button', { name: 'Kategorie: ohne' }).focus();
    await page.keyboard.press('Tab');
    await expect(add).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(nameField(page)).toBeFocused();
    await expectNoStrayScroll(panel, { what: 'Details mit offenem Feld' });
    await page.keyboard.type('Prüfung');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await labelsIn(page, 'col-1')).map((l) => l.name)).toEqual(['Prüfung']);
    const [made] = await labelsIn(page, 'col-1');
    await expect.poll(async () => (await stored(page, TASK))?.labelId).toBe(made.id);
    await expect(toast(page)).toContainText('Kategorie „Prüfung“ angelegt');
    await expect(choice.getByRole('button', { name: 'Kategorie: Prüfung' })).toHaveAttribute('aria-pressed', 'true');
    await expect(nameField(page)).toHaveCount(0);
    await expect(add, 'Enter gibt den Fokus an „+“').toBeFocused();
    // one undo entry takes the category and the choice back
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await labelsIn(page, 'col-1')).length).toBe(0);
    await expect.poll(async () => (await stored(page, TASK))?.labelId).toBeUndefined();
    await expect(choice.getByRole('button', { name: 'Kategorie: Prüfung' })).toHaveCount(0);
    // Esc: nothing, the details stay
    await add.click();
    await page.keyboard.type('Verworfen');
    await page.keyboard.press('Escape');
    await expect(nameField(page)).toHaveCount(0);
    await expect(panel).toBeVisible();
    expect(await labelsIn(page, 'col-1')).toEqual([]);
  });

  test('der gleiche Name (ohne Groß- und Kleinschreibung) wählt die vorhandene; bei 12 Kategorien ist „+“ gesperrt und sagt den Grund', async ({ page }) => {
    const labels = Array.from({ length: 11 }, (_, i) => ({ id: `kf-l${i}`, name: `Kat ${i + 1}`, icon: 'star', columnId: 'col-1', order: i, createdAt: T, updatedAt: T }));
    await scene(page, `/?item=${TASK}`, labels);
    const choice = group(detailsPanel(page));
    await addChip(choice).click();
    await page.keyboard.type('kat 3');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored(page, TASK))?.labelId).toBe('kf-l2');
    expect(await labelsIn(page, 'col-1')).toHaveLength(11);
    // the twelfth: made; then „+“ is shut and says why (its name and tooltip – form E has no hint row, r14-kg1), choosing stays
    await addChip(choice).click();
    await page.keyboard.type('Zwölf');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await labelsIn(page, 'col-1')).length).toBe(12);
    const add = addChip(choice);
    await expect(add).toBeDisabled();
    await expect(add).toHaveAccessibleName('Neue Kategorie – Höchstens 12 Kategorien je Spalte');
    await expect(add).toHaveAttribute('title', 'Neue Kategorie – Höchstens 12 Kategorien je Spalte');
    await choice.getByRole('button', { name: 'Kategorie: Kat 1', exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.labelId).toBe('kf-l0');
  });

  test('„Neue Kategorie …“ im Element-Menü einer Spalte ohne Kategorien öffnet die Details mit dem Feld', async ({ page }) => {
    await scene(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="${TASK}"][data-inline="1"]`);
    await card.click({ button: 'right', position: { x: 12, y: 10 } });
    const menu = page.getByRole('menu', { name: /^Element:/ });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Kategorie', exact: true }).click();
    await expect(page.getByRole('menuitemradio', { name: 'Ohne Kategorie' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitem', { name: 'Neue Kategorie anlegen' }).click();
    await expect(nameField(page)).toBeFocused();
    await page.keyboard.type('Finanzen');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await labelsIn(page, 'col-1')).map((l) => l.name)).toEqual(['Finanzen']);
    await expect(card.locator('[data-label]')).toHaveCount(1);
  });

  test('Kalender: in der Detailkarte „+ Kategorie“, Verlassen mit Namen legt an und wählt; die Details zeigen sie', async ({ page }) => {
    await scene(page, '/calendar');
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${EVENT}"]`).filter({ visible: true }).first();
    await block.click();
    const card = page.locator(`${SCENE} [data-detailcard]`).first();
    await expect(card).toBeVisible();
    const choice = group(card);
    // r14-kg2 (ME14, L-78 nach N319): the card takes KG1's chips – „Ohne“ and „+“ (named „Neue Kategorie“)
    await expect(choice.getByRole('button', { name: 'Kategorie: Ohne' })).toHaveText('Ohne');
    await choice.getByRole('button', { name: 'Neue Kategorie' }).click();
    await expect(nameField(page)).toBeFocused();
    await page.keyboard.type('Gesundheit');
    // the field beside „+“ (KG1's rule: in its place where there is room, never over a chip) – on the line of „Ohne“, ✓ inside it
    // (measured after typing: the card may move when its height changes)
    const ohne = await boxOf(choice.getByRole('button', { name: 'Kategorie: Ohne' }));
    const wrap = card.locator('[data-labelfield]').first();
    const fieldBox = await boxOf(wrap);
    expect(Math.abs(fieldBox.y + fieldBox.height / 2 - (ohne.y + ohne.height / 2)), 'the field on the line of „Ohne“').toBeLessThanOrEqual(1);
    const checkBox = await boxOf(card.getByRole('button', { name: 'Kategorie anlegen und wählen' }));
    expect(checkBox.x + checkBox.width, '✓ inside the field').toBeLessThanOrEqual(fieldBox.x + fieldBox.width + 0.5);
    // leaving the field (Tab: the focus goes on) makes it
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await labelsIn(page, 'col-2')).map((l) => l.name)).toEqual(['Gesundheit']);
    const [made] = await labelsIn(page, 'col-2');
    await expect.poll(async () => (await stored(page, EVENT))?.labelId).toBe(made.id);
    await expect(choice.getByRole('button', { name: 'Kategorie: Gesundheit' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Pinnwand: Details einer Element-Karte – „+ Kategorie“, ✓ legt an und wählt', async ({ page }) => {
    await gotoReady(page, '/');
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await fitCanvas(page);
    const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
    const items = await readStore<Stored & { recurrenceId?: string }>(page, 'items');
    const c = cards.find((k) => k.kind === 'item' && items.some((i) => i.id === k.refId && !i.recurrenceId))!;
    const item = items.find((i) => i.id === c.refId)!;
    const card = page.locator(`${SCENE} [data-canvascard="${c.id}"]`);
    const box = await boxOf(card);
    await card.click({ position: { x: 16, y: Math.max(12, box.height - 12) } });
    // an element card opens its title with the choice (a typed I would land in it): its „⋯ › Details“
    await page.locator(`${SCENE} [data-cardmenu="${c.id}"]`).getByRole('button', { name: 'Kartenmenü' }).click();
    await page.getByRole('menuitem', { name: /^Details/ }).filter({ visible: true }).first().click();
    const panel = detailsPanel(page);
    await expect(panel).toBeVisible();
    const before = (await labelsIn(page, item.columnId)).length;
    await addChip(group(panel)).click();
    await expect(nameField(page)).toBeFocused();
    await page.keyboard.type('Pinnwand-Test');
    await panel.getByRole('button', { name: 'Kategorie anlegen und wählen' }).click();
    await expect.poll(async () => (await labelsIn(page, item.columnId)).length).toBe(before + 1);
    const made = (await labelsIn(page, item.columnId)).find((l) => l.name === 'Pinnwand-Test')!;
    await expect.poll(async () => (await stored(page, item.id))?.labelId).toBe(made.id);
  });

  // r14-kg1 (ME15, L-78): the details' links are gone – the column head's menu opens the windows (before: „Fächer …“ in the details)
  test('„Fächer bearbeiten“ am Spaltenkopf bei offenen Details: keine Links in den Details; ein Fach angelegt ist danach in den Details wählbar', async ({ page }) => {
    await scene(page, `/?item=${TASK}`);
    const panel = detailsPanel(page);
    const name = (await columnOf(page, 'col-1')).name;
    await expect(panel.getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: `Kategorien von „${name}“ bearbeiten`, exact: true })).toHaveCount(0);
    await columnHeader(page, name).click({ button: 'right', position: { x: 60, y: 20 } });
    await page.getByRole('menu', { name: `Spalte: ${name}` }).getByRole('menuitem', { name: 'Fächer bearbeiten', exact: true }).click();
    const win = page.getByRole('dialog', { name: `Fächer · ${name}`, exact: true });
    await expect(win).toBeVisible();
    // a compartment of its own („Eigene“ makes the first), „Fertig“ – the details show the row „Fach“ at once
    await win.getByRole('radio', { name: 'Eigene' }).click();
    await expect.poll(async () => (await columnOf(page, 'col-1')).slots?.length ?? 0).toBe(1);
    await win.getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(win).toHaveCount(0);
    await expect(panel).toBeVisible();
    const slot = (await columnOf(page, 'col-1')).slots![0];
    await panel.getByRole('button', { name: `Fach: ${slot.label}`, exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.slotId).toBe(slot.id);
  });

  test('Kategorien mit Bearbeitungsmodus und am Spaltenkopf: nur ein Fenster der Spalte zugleich', async ({ page }) => {
    await scene(page, `/?item=${TASK}`);
    await spaltenBearbeitenUmschalten(page);
    const name = (await columnOf(page, 'col-1')).name;
    // the edit mode's half of the row under the heads: its window – one
    const half = page.locator(`${SCENE} [data-headpart="labels"][aria-label="Kategorien von „${name}“ bearbeiten"]`).first();
    await expect(half).toBeVisible();
    await half.click();
    await expect(partWindows(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(partWindows(page)).toHaveCount(0);
    // the mode off, the column head's menu: its own window – again one
    await spaltenBearbeitenUmschalten(page);
    await columnHeader(page, name).click({ button: 'right', position: { x: 60, y: 20 } });
    await page.getByRole('menu', { name: `Spalte: ${name}` }).getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }).click();
    await expect(page.getByRole('dialog', { name: `Kategorien · ${name}`, exact: true })).toBeVisible();
    await expect(partWindows(page)).toHaveCount(1);
  });
});

// ── ipad ──

test.describe('Kategorie am Ort anlegen, iPad hoch 820', { tag: ['@ipad', '@details', '@board'] }, () => {
  test('Board-Details am Touch: „+“ tippen, Name, ✓ legt an; keine Links mehr (r14-kg1); Ziele 44 px, Texte ganz', async ({ page }) => {
    await scene(page, `/?item=${TASK}`);
    const panel = detailsPanel(page);
    const choice = group(panel);
    await expect(panel.locator('[data-detailspart]')).toHaveCount(0);
    await expectTouchZiel(addChip(choice), 44, { name: '+' });
    await addChip(choice).tap();
    const field = nameField(page);
    await expect(field).toBeVisible();
    await expectTouchZiel(field, 44, { name: 'Feld der neuen Kategorie' });
    const check = panel.getByRole('button', { name: 'Kategorie anlegen und wählen' });
    await expectTouchZiel(check, 44, { name: '✓' });
    // Sammelrunde Los 1.0.2-C (R14-KF-B2, Durchschlupf of expectLesbar): a name of the highest length (24) stands whole in the field
    await field.fill('Wiederholungsprüfung im ');
    expect(await field.evaluate((el) => el.scrollWidth - el.clientWidth), '24 characters whole, nothing scrolled out').toBeLessThanOrEqual(0);
    await expectTouchZiel(check, 44, { name: '✓ with a long name' });
    await field.fill('Lesen');
    await check.tap();
    await expect.poll(async () => (await labelsIn(page, 'col-1')).map((l) => l.name)).toEqual(['Lesen']);
    await expect(choice.getByRole('button', { name: 'Kategorie: Lesen' })).toHaveAttribute('aria-pressed', 'true');
  });
});

// ── mobile ──

test.describe('Kategorie am Ort anlegen, Handy 390', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('Seite des Elements: „+“, Enter legt an und wählt; keine Links mehr (r14-kg1, die Fenster am Spaltentitel); Ziele 44 px', async ({ page }) => {
    await scene(page, `/item/${TASK}`);
    await page.waitForTimeout(400); // the route's opening window (D12)
    const choice = page.getByRole('group', { name: 'Kategorie', exact: true }).filter({ visible: true }).first();
    await expect(choice.getByRole('button', { name: 'Kategorie: ohne' })).toBeVisible();
    await expectTouchZiel(addChip(choice), 44, { name: '+' });
    await addChip(choice).tap();
    await expect(nameField(page)).toBeVisible();
    await nameField(page).fill('Sport');
    await nameField(page).press('Enter');
    await expect.poll(async () => (await labelsIn(page, 'col-1')).map((l) => l.name)).toEqual(['Sport']);
    await expect(choice.getByRole('button', { name: 'Kategorie: Sport' })).toHaveAttribute('aria-pressed', 'true');
    const name = (await columnOf(page, 'col-1')).name;
    await expect(page.getByRole('button', { name: `Kategorien von „${name}“ bearbeiten`, exact: true })).toHaveCount(0);
  });
});

// ── the profile „voll“: names whole, targets 44 px ──

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['iPad hoch 820', ['@ipad']],
  ['Handy 390', ['@mobile']],
] as const) {
  test.describe(`Abschnitt „Kategorie“ im Profil „voll“, ${label}`, { tag: [...tags, '@details'] }, () => {
    test('jede Kategorie und „n weitere“ ganz (expectLesbar), am Touch jedes Ziel mindestens 44 px („+“ auch); keine Links', async ({ page }) => {
      await loadFullProfile(page);
      const phone = page.viewportSize()!.width < 768;
      await page.goto(phone ? `/item/${FULL.item}` : `/?item=${FULL.item}`);
      const choice = page.getByRole('group', { name: 'Kategorie', exact: true }).filter({ visible: true }).first();
      await expect(choice).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(400);
      const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      for (const chip of await choice.getByRole('button').all()) {
        await chip.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
        const name = (await chip.getAttribute('aria-label')) ?? (await chip.innerText());
        // „+“ is a bare symbol (form E): no text to read, only its target
        const text = chip.locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first();
        if ((await text.count()) > 0) await expectLesbar(text, { name });
        if (touch) await expectTouchZiel(chip, 44, { name });
      }
      // r14-kg1 (N314): the links „Fächer …“ and „Kategorien …“ are gone
      await expect(page.locator('[data-detailspart]')).toHaveCount(0);
    });
  });
}
