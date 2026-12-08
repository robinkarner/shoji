// Paket r13-g3 – the words „Kategorien“ and „Fächer“, „Eigene“ on top, „Wie funktionieren Fächer?“ (Auftrag runde13-gestaltung,
// Paket G3; Robin N091 V398 „etiketten in kategorien umbenannt“, V400 „facherarten zu Fächer. eigene ganz oben.“, V401 „das fächer
// arten ansehen zu "Wie funktionieren Fächer?"“, N096 question 1 V412 „„Kategorien“, Spalten bleiben „Spalten““). Checked in the
// browser, mouse 1440 × 900 and the phone (390 × 844, touch):
// - the board's window: title „Fächer und Kategorien · <Spalte>“ (its button says so), headings „Fächer“ and „Kategorien“, the
//   question „Möchtest du sehen, wie Fächer funktionieren?“, the cards in the order Eigene · Projekt · Wochentage (a fresh column's
//   first focus on „Eigene“, the arrows follow), the link „Wie funktionieren Fächer?“ shows and hides the pictures in that order;
//   the toast of a kind „Fächer: Eigene“; nowhere „Etikett“ or „Fächer-Art“.
// - categories: „+ Kategorie“, rename, choose by the right click („Kategorie ›“, „Ohne Kategorie“), the details' section
//   „Kategorie“, delete with the question – each with its toast.
// - the settings: the ICS sentence names no „Kategorie“ for a column (G3-E5).
// - the phone: the same in the column manager of the settings, with 44-px targets.
// r13-fk1 (FK1-E1, FK1-E2, FK1-E5; Robin N159 V519): the compartments and the categories have a window each – „Fächer · <Spalte>“
// (heading „Fächer“ of the kinds) and „Kategorien · <Spalte>“ (the window's title names them, no heading of its own) –, each opened by
// its half of the row; on the phone each by its trigger, as a sheet. The old cases of the one window „Fächer und Kategorien“ follow
// that (L-78).

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const COLUMN = 'Sport';
// r13-g22 (G22-E1): the card „Heute“ at the end (it was hidden until G22)
const ORDER = ['Eigene', 'Projekt', 'Wochentage', 'Heute'];
const QUESTION = 'Möchtest du sehen, wie Fächer funktionieren?';
const LINK = 'Wie funktionieren Fächer?';
const TASK = 'g3-task';
const OLD_WORDS = /Etikett|Fächer-Art/i;

const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Fächer · / });
// r13-fk1 (FK1-E2): the categories' half and window
// r14-kf (E33, N257): the details carry a link of the same name („Kategorien …“) – the edit mode's half of the row under the heads
const labelsButton = (page: Page, name: string) => page.locator(`${SCENE} [data-headpart="labels"][aria-label="Kategorien von „${name}“ bearbeiten"]`);
const labelsDialogOf = (page: Page) => page.getByRole('dialog', { name: /^Kategorien · / });
const intro = (page: Page) => page.locator('[data-slotkindsintro]');
const scenes = (page: Page) => page.locator('[data-kindloop]');
const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const radioLabels = (scope: Locator) => scope.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

/** Records of a store of the app's database. */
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

/** Puts records into a store of the database (the app reads them on its next start). */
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

/** A picture of the changed place for the record (test output; the record keeps a copy). */
async function shot(page: Page, loc: Locator, name: string, pad = 6): Promise<void> {
  const b = await boxOf(loc);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + 2 * pad, height: b.height + 2 * pad } });
}

/** No text of the scope says „Etikett“ or „Fächer-Art“ (visible text and the names for assistive tech). */
async function noOldWords(scope: Locator, what: string): Promise<void> {
  const words = await scope.evaluate((root) => {
    const out = [(root as HTMLElement).innerText ?? ''];
    for (const el of root.querySelectorAll('[aria-label]')) out.push(el.getAttribute('aria-label') ?? '');
    return out.join('\n');
  });
  expect(words, `${what}: no old word`).not.toMatch(OLD_WORDS);
}

test.describe('r13-g3 · words and order in the board window, mouse 1440', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // r13-fk1 (FK1-E2): before „title „Fächer und Kategorien“, headings „Fächer“ and „Kategorien““ – one window for both
  test('title „Fächer · Sport“ with the heading „Fächer“ (the window „Kategorien · Sport“ apart), Eigene first with focus and arrows, the link shows and hides the pictures', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, COLUMN).click();
    const dialog = dialogOf(page);
    await expect(dialog).toHaveAccessibleName(`Fächer · ${COLUMN}`);
    await expect(dialog.getByText(`Fächer · ${COLUMN}`, { exact: true })).toBeVisible();
    await expect(dialog.getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(dialog.getByText('KATEGORIEN', { exact: true }), 'the categories have their own window').toHaveCount(0);
    await expect(dialog.getByRole('radiogroup', { name: 'FÄCHER', exact: true })).toBeVisible();
    // the introduction asks with the link's words (G3-E2)
    await expect(intro(page)).toContainText(QUESTION);
    await expect(intro(page).getByRole('button', { name: 'Später', exact: true })).toBeVisible();
    await expect(intro(page).getByRole('button', { name: 'Ansehen', exact: true })).toBeVisible();
    // G3-E3: Eigene · Projekt · Wochentage; a fresh column's first focus is „Eigene“, the arrows follow the order
    expect(await radioLabels(dialog)).toEqual(ORDER);
    const card = (name: string) => dialog.getByRole('radio', { name, exact: true });
    await expect(card('Eigene')).toBeFocused();
    expect(await dialog.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('tabindex')))).toEqual(['0', '-1', '-1', '-1']);
    await page.keyboard.press('ArrowRight');
    await expect(card('Projekt')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(card('Wochentage')).toBeFocused();
    // r13-g22: „Heute“ is the last card now – the arrow reaches it, the next one wraps around
    await page.keyboard.press('ArrowRight');
    await expect(card('Heute')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(card('Eigene'), 'wraps around').toBeFocused();
    await page.keyboard.press('End');
    await expect(card('Heute')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(card('Eigene')).toBeFocused();
    expect(await dialog.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-checked'))), 'the arrows choose nothing').toEqual(['false', 'false', 'false', 'false']);
    await noOldWords(dialog, 'window');
    await shot(page, dialog, 'g3-fenster.png', 0);
    // „Später“ – the link „Wie funktionieren Fächer?“ (in the window's head row since R13-FK1-B2, before beside the heading) shows the
    // pictures in the cards' order, „Bilder ausblenden“ hides them
    await intro(page).getByRole('button', { name: 'Später', exact: true }).click();
    await expect(intro(page)).toHaveCount(0);
    const link = dialog.getByRole('button', { name: LINK, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveText(LINK);
    await link.click();
    await expect(scenes(page)).toHaveCount(4);
    expect(await scenes(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kindloop')))).toEqual(['free', 'stages', 'weekdays', 'today']);
    expect(await radioLabels(dialog)).toEqual(ORDER);
    await expect(dialog.getByRole('button', { name: LINK, exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Bilder ausblenden', exact: true })).toBeVisible();
    const head = await boxOf(dialog.getByText('FÄCHER', { exact: true }));
    const cards = await boxOf(dialog.getByRole('radiogroup'));
    await page.screenshot({ path: test.info().outputPath('g3-bilder.png'), clip: { x: cards.x - 6, y: head.y - 6, width: cards.width + 12, height: cards.y + cards.height - head.y + 12 } });
    await dialog.getByRole('button', { name: 'Bilder ausblenden', exact: true }).click();
    await expect(scenes(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: LINK, exact: true })).toBeVisible();
    // the choice of a kind: the toast says „Fächer: Eigene“ (G3-E2), the column holds one compartment
    await card('Eigene').focus();
    await page.keyboard.press(' ');
    await expect(toast(page)).toContainText('Fächer: Eigene');
    await expect(card('Eigene')).toHaveAttribute('aria-checked', 'true');
    // the column button in the edit mode names the window as well
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(slotsButton(page, COLUMN)).toBeVisible();
    // r13-fk1: the categories' window – its title names them; its list is labelled by the title
    await labelsButton(page, COLUMN).click();
    const labels = labelsDialogOf(page);
    await expect(labels).toHaveAccessibleName(`Kategorien · ${COLUMN}`);
    await expect(labels.getByText(`Kategorien · ${COLUMN}`, { exact: true })).toBeVisible();
    await noOldWords(labels, 'window of the categories');
  });

  test('categories: „+ Kategorie“, rename, the menu „Kategorie ›“, the details „Kategorie“ and delete with the question – each with its toast', async ({ page }) => {
    await gotoReady(page, '/');
    const first = (await readStore<{ id: string; name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order)[0];
    const at = Date.now();
    await putRecords(page, 'items', [{ id: TASK, title: 'Statistik-Klausur', columnId: first.id, week: '2026-W41', sortKey: 'a0', createdAt: at, updatedAt: at }]);
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // r13-fk1 (FK1-E2): the categories' own window
    await labelsButton(page, first.name).click();
    const dialog = labelsDialogOf(page);
    // r14-bg (E31, N237; L-78: before „je Kasterl eine“)
    await expect(dialog.getByText(/^Noch keine Kategorien\. Ein Zeichen und ein Name, etwa „Prüfung“ – je Element eine,/)).toBeVisible();
    const add = dialog.getByRole('button', { name: 'Kategorie anlegen', exact: true });
    // r14-bf (P37; L-78: before „+ Kategorie“): in the window the „+“ is the app's symbol
    await expect(add).toHaveText('Kategorie');
    await expect(add.locator('svg')).toHaveCount(1);
    await add.click();
    await expect(toast(page)).toContainText('Kategorie angelegt');
    const fresh = dialog.getByRole('textbox', { name: 'Name der Kategorie „Neue Kategorie“' });
    await expect(fresh).toBeFocused();
    await expect(fresh).toHaveValue('Neue Kategorie');
    await page.keyboard.type('Prüfung');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Kategorie umbenannt: Prüfung');
    await expect(dialog.getByRole('button', { name: 'Kategorie „Prüfung“ nach oben' })).toBeVisible();
    await noOldWords(dialog, 'window with a category');
    await shot(page, dialog, 'g3-kategorien.png', 0);
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    // the right click: „Kategorie ›“ with „Ohne Kategorie“ and the column's categories
    // r13-gk3 (SPEZ N187 §2.8): the board's heads end at 101 px (before 108) – the inset from the top follows (before 120)
    const task = await onScreen(cardOf(page, TASK), { inset: { top: 104, bottom: 120 } });
    await task.click({ button: 'right', position: { x: 30, y: 10 } });
    const row = page.getByRole('menuitem', { name: 'Kategorie', exact: true });
    await expect(row).toBeVisible();
    await noOldWords(page.getByRole('menu').first(), 'menu');
    await shot(page, page.getByRole('menu').first(), 'g3-menue.png');
    await row.click();
    await expect(page.getByRole('menuitemradio', { name: 'Ohne Kategorie' })).toHaveAttribute('aria-checked', 'true');
    await noOldWords(page.getByRole('menu').last(), 'submenu');
    await shot(page, page.getByRole('menu').last(), 'g3-menue-kategorie.png');
    await page.getByRole('menuitemradio', { name: 'Prüfung' }).click();
    await expect(toast(page)).toContainText('Kategorie: Prüfung');
    await expect(cardOf(page, TASK)).toHaveAttribute('aria-label', /^Statistik-Klausur, Kategorie Prüfung/);
    // the details: the section „Kategorie“ with „Ohne“ and the categories
    await gotoReady(page, `/?item=${TASK}`);
    const panel = details(page);
    await expect(panel.getByText('KATEGORIE', { exact: true })).toBeVisible();
    const group = panel.getByRole('group', { name: 'Kategorie', exact: true });
    await expect(group.getByRole('button', { name: 'Kategorie: Prüfung' })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: 'Kategorie: ohne' })).toHaveText('Ohne');
    await noOldWords(panel, 'details');
    const g = await boxOf(group);
    await page.screenshot({ path: test.info().outputPath('g3-details.png'), clip: { x: g.x - 12, y: g.y - 30, width: g.width + 24, height: g.height + 40 } });
    await page.keyboard.press('Escape');
    // delete: the question counts the cards that lose it („sie“), the toast says what happened
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await labelsButton(page, first.name).click();
    await dialog.getByRole('button', { name: 'Kategorie „Prüfung“ löschen' }).click();
    // r14-bg (E31, N237; L-78: before „1 Kasterl“)
    await expect(dialog.getByText('Kategorie „Prüfung“ löschen? 1 Element verliert sie.', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(toast(page)).toContainText('Kategorie „Prüfung“ gelöscht · 1 Element ohne Kategorie');
    await expect.poll(async () => (await readStore<{ id: string; labelId?: string }>(page, 'items')).find((i) => i.id === TASK)?.labelId).toBeUndefined();
  });

  test('G3-E5: the ICS sentence of one column names no „Kategorie“', { tag: ['@einstellungen'] }, async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Eine Spalte', exact: true }).click();
    await expect(page.getByText('Als eigenen Kalender importieren – so steht die Spalte in Google als eigener Kalender mit eigener Farbe.', { exact: true })).toBeVisible();
    await expect(page.getByText(/zur Kategorie/)).toHaveCount(0);
  });
});

test.describe('r13-g3 · the column manager on the phone, touch 390', { tag: ['@mobile', '@faecher', '@handy', '@spalten'] }, () => {
  test('the same words and order in the settings, 44-px targets; the link shows the pictures; „+ Kategorie“ with its toast', async ({ page }) => {
    await gotoReady(page, '/settings');
    // r13-fk1 (FK1-E5): below 768 px each part has its trigger and its sheet (before: one button „Fächer und Kategorien“ for both)
    const open = page.getByRole('button', { name: `Fächer von „${COLUMN}“ bearbeiten`, exact: true });
    await open.tap();
    await expect(page.getByRole('button', { name: `Fächer von „${COLUMN}“ schließen`, exact: true })).toBeVisible();
    await expect(intro(page)).toContainText(QUESTION);
    const group = page.getByRole('radiogroup', { name: 'FÄCHER', exact: true });
    await expect(group).toBeVisible();
    expect(await radioLabels(group)).toEqual(ORDER);
    for (const name of ORDER) expect((await boxOf(group.getByRole('radio', { name, exact: true }))).height, `${name}: a 44-px target`).toBeGreaterThanOrEqual(44);
    await intro(page).getByRole('button', { name: 'Später', exact: true }).tap();
    const link = page.getByRole('button', { name: LINK, exact: true });
    const l = await boxOf(link);
    expect(Math.min(l.width, l.height), 'the link: a 44-px target').toBeGreaterThanOrEqual(44);
    expect(l.x + l.width, 'the link fits the phone').toBeLessThanOrEqual(page.viewportSize()!.width);
    await shot(page, group, 'g3-handy-karten.png', 40);
    await link.tap();
    await expect(scenes(page)).toHaveCount(4);
    expect(await scenes(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kindloop')))).toEqual(['free', 'stages', 'weekdays', 'today']);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1), 'no sideways scroll').toBe(true);
    await page.getByRole('button', { name: 'Bilder ausblenden', exact: true }).tap();
    await expect(scenes(page)).toHaveCount(0);
    // r13-fk1: the categories in their own sheet „Kategorien · Sport“ (its title names them)
    await page.getByRole('button', { name: `Fächer von „${COLUMN}“ schließen`, exact: true }).tap();
    await page.getByRole('button', { name: `Kategorien von „${COLUMN}“ bearbeiten`, exact: true }).tap();
    const editor = page.getByRole('dialog', { name: `Kategorien · ${COLUMN}` });
    await expect(editor.getByText(`Kategorien · ${COLUMN}`, { exact: true })).toBeVisible();
    const add = editor.getByRole('button', { name: 'Kategorie anlegen', exact: true });
    // r14-bf (P37; L-78): the symbol in the phone's sheet too
    await expect(add).toHaveText('Kategorie');
    await expect(add.locator('svg')).toHaveCount(1);
    expect((await boxOf(add)).height, '„+ Kategorie“: a 44-px target').toBeGreaterThanOrEqual(44);
    await add.tap();
    await expect(toast(page)).toContainText('Kategorie angelegt');
    await expect(editor.getByRole('textbox', { name: 'Name der Kategorie „Neue Kategorie“' })).toBeVisible();
    await noOldWords(page.locator('body'), 'settings');
  });
});
