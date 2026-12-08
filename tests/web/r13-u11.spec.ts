// Paket r13-u11 – Etiketten je Spalte (Auftrag runde13-oberflaeche, Paket U11; U-E11; Robin N061 V340, N072 Frage 12 „Etiketten je
// Spalte (Empfehlung)“: Zeichen und Name, kein Hervorheben, Stil der Kasterl unverändert). Geprüft im Browser, Maus 1440 × 900,
// dazu das Handy (390 × 844, Touch):
// - Anlegen im Fenster der Spalte (Abschnitt „Etiketten“ unter den Fächern): „+ Etikett“ legt eines mit markiertem Namen an, das
//   Zeichen kommt aus 16 festen Symbolen, umsortieren; höchstens 12 je Spalte; Löschen fragt mit der Zahl der Kasterl, Rückgängig
//   bringt Etikett und Kasterl zurück.
// - Wählen: in den Details (Zeile „Etikett“ nur, wenn die Spalte welche hat), per Rechtsklick › „Etikett“ und in der Detailkarte.
// - Sehen: Symbol (ink2) und Name in der Meta-Zeile des Kasterls, die Höhe des Kasterls trägt die Zeile (nichts abgeschnitten,
//   kein Nachbar überdeckt); im Kalender-Block und im Ablage-Chip das Symbol; auf der Pinnwand die Elementkarte wie das Kasterl.
// - Spalte wechseln: das Etikett bleibt gespeichert und erscheint nur in seiner Spalte; zurück zeigt es sich wieder.
// - Handy: die Zeile „Etikett“ auf der Details-Seite mit 44-px-Zielen, das Handy-Kasterl zeigt Symbol und Name.

import type { Locator, Page } from '@playwright/test';

import { DENSITY } from '../../src/core/layout/density';
import { restHeight } from '../../src/core/layout/restHeight';
import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, holdUntilLifted, onScreen, test } from './fixtures';

/** r13-kh1 (KH1-E2): the rest height of these cases (1440, the mouse, „kompakt“) – 48 px, one title line with its meta line. */
const REST_1440 = restHeight({ density: 'compact', finePointer: true, windowWidth: 1440 });
/** The meta line with its top margin (compact). */
const META_LINE = DENSITY.compact.metaMarginTop + DENSITY.compact.metaLineHeight;

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const toast = (page: Page) => page.getByRole('alert');
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
// r13-fk1 (FK1-E1, FK1-E2): the categories have their own half of the row and their own window „Kategorien · <Spalte>“ (until
// r13-fk1 under the compartments in the one window „Fächer und Kategorien“, R13-U11-B3)
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Kategorien von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Kategorien · / });
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const labelIn = (scope: Locator, labelId: string) => scope.locator(`[data-label="${labelId}"]`);

const TASK = 'u11-task';
const PLAIN = 'u11-plain';
const BLOCK = 'u11-block';
const PRUEFUNG = 'u11-pruefung';
const ABGABE = 'u11-abgabe';
const TRAINING = 'u11-training';

interface StoredItem {
  id: string;
  columnId: string;
  labelId?: string;
  date?: string;
}
interface StoredLabel {
  id: string;
  name: string;
  icon: string;
  columnId?: string;
  order: number;
}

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
const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);
const storedLabels = async (page: Page) => (await readStore<StoredLabel>(page, 'labels')).sort((a, b) => a.order - b.order);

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

interface Seeded {
  first: string;
  second: string;
  firstName: string;
  secondName: string;
}

/**
 * Labels and items of their own in KW 41 (Friday 9 October is today): the first column has „Prüfung“ (graduation cap) and „Abgabe“
 * (flag), the second „Training“ (dumbbell); in the first column a task without a day carrying „Prüfung“ (also the tray's chip in
 * the calendar), one without a label and a timed task on Wednesday carrying „Abgabe“ (a block in the hour grid). `extra` = more
 * labels (the limit).
 */
async function seed(page: Page, url: string, extra: object[] = []): Promise<Seeded> {
  await gotoReady(page, url);
  const columns = (await readStore<{ id: string; name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const at = Date.now();
  const [first, second] = [columns[0], columns[1]];
  const lab = { createdAt: at, updatedAt: at };
  await putRecords(page, 'labels', [
    { ...lab, id: PRUEFUNG, name: 'Prüfung', icon: 'graduation-cap', columnId: first.id, order: 0 },
    { ...lab, id: ABGABE, name: 'Abgabe', icon: 'flag', columnId: first.id, order: 1 },
    { ...lab, id: TRAINING, name: 'Training', icon: 'dumbbell', columnId: second.id, order: 0 },
    ...extra,
  ]);
  const base = { columnId: first.id, week: '2026-W41', createdAt: at, updatedAt: at };
  await putRecords(page, 'items', [
    { ...base, id: TASK, title: 'Statistik-Klausur', sortKey: 'a0', labelId: PRUEFUNG },
    { ...base, id: PLAIN, title: 'Bibliothek', sortKey: 'a1' },
    { ...base, id: BLOCK, title: 'Seminararbeit', sortKey: 'a2', date: '2026-10-07', start: '10:00', end: '11:00', labelId: ABGABE },
  ]);
  await page.reload();
  await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  return { first: first.id, second: second.id, firstName: first.name, secondName: second.name };
}

/** The label tag lies inside the card's box (its meta line is in the card's height – nothing cut off). */
async function inside(tag: Locator, card: Locator): Promise<void> {
  const t = await boxOf(tag);
  const c = await boxOf(card);
  expect(t.y, 'oben im Kasterl').toBeGreaterThanOrEqual(c.y);
  expect(t.y + t.height, 'unten im Kasterl').toBeLessThanOrEqual(c.y + c.height + 0.5);
  expect(t.x + t.width, 'rechts im Kasterl').toBeLessThanOrEqual(c.x + c.width + 0.5);
}

/** No two cards of the first column's KW 41 cell overlap (the layout gave the labelled card the meta line's room). */
async function noOverlap(page: Page, ids: readonly string[]): Promise<void> {
  const boxes = await Promise.all(ids.map((id) => boxOf(cardOf(page, id))));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const apart = a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5 || a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5;
      expect(apart, `${ids[i]} und ${ids[j]} überlappen nicht`).toBe(true);
    }
  }
}

/** A picture of the changed place for the record (test output; the record keeps a copy). */
async function shot(page: Page, loc: Locator, name: string): Promise<void> {
  const b = await boxOf(loc);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x: Math.max(0, b.x - 6), y: Math.max(0, b.y - 6), width: b.width + 12, height: b.height + 12 } });
}

test.describe('r13-u11 Maus: Etiketten im Fenster der Spalte', { tag: ['@desktop', '@spalten', '@faecher'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Anlegen: „+ Etikett“ mit markiertem Namen, Zeichen aus 16 Symbolen, umsortieren; Löschen fragt mit der Zahl der Kasterl, Rückgängig bringt beides zurück', async ({ page }) => {
    const { first, firstName } = await seed(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, firstName).click();
    const dialog = dialogOf(page);
    // r13-fk1: the window's title names the categories (before: the heading „KATEGORIEN“ under the compartments)
    await expect(dialog.getByText(`Kategorien · ${firstName}`, { exact: true })).toBeVisible();
    const names = dialog.getByRole('textbox', { name: /^Name der Kategorie/ });
    await expect(names).toHaveCount(2);
    expect(await names.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['Prüfung', 'Abgabe']);
    // a new label: its name focused and marked, typing replaces it; the first symbol the column does not use yet
    await dialog.getByRole('button', { name: 'Kategorie anlegen' }).click();
    const fresh = dialog.getByRole('textbox', { name: 'Name der Kategorie „Neue Kategorie“' });
    await expect(fresh).toBeFocused();
    await page.keyboard.type('Referat');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedLabels(page)).filter((l) => l.columnId === first).map((l) => [l.name, l.icon])).toEqual([
      ['Prüfung', 'graduation-cap'],
      ['Abgabe', 'flag'],
      ['Referat', 'star'],
    ]);
    // the symbol: 16 fixed ones as a radio group under the row
    await dialog.getByRole('button', { name: /^Zeichen von „Referat“/ }).click();
    const picker = dialog.getByRole('radiogroup', { name: 'Zeichen für „Referat“' });
    await expect(picker.getByRole('radio')).toHaveCount(16);
    await expect(picker.getByRole('radio', { name: 'Stern' })).toHaveAttribute('aria-checked', 'true');
    await shot(page, dialog, 'fenster-etiketten.png');
    await picker.getByRole('radio', { name: 'Glühbirne' }).click();
    await expect(picker).toHaveCount(0);
    await expect.poll(async () => (await storedLabels(page)).find((l) => l.name === 'Referat')?.icon).toBe('lightbulb');
    // sort: one place up
    await dialog.getByRole('button', { name: 'Kategorie „Referat“ nach oben' }).click();
    await expect.poll(async () => (await storedLabels(page)).filter((l) => l.columnId === first).map((l) => l.name)).toEqual(['Prüfung', 'Referat', 'Abgabe']);
    // remove „Prüfung“: one card carries it – the question names it; „Löschen“ takes it from the card, „Rückgängig“ brings both back
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeVisible();
    await dialog.getByRole('button', { name: 'Kategorie „Prüfung“ löschen' }).click();
    // r14-bg (E31, N237; L-78: before „1 Kasterl“)
    await expect(dialog.getByText('Kategorie „Prüfung“ löschen? 1 Element verliert sie.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
    await expect(toast(page)).toContainText('Kategorie „Prüfung“ gelöscht · 1 Element ohne Kategorie');
    await expect.poll(async () => (await storedLabels(page)).map((l) => l.id)).not.toContain(PRUEFUNG);
    expect((await storedItem(page, TASK))?.labelId).toBeUndefined();
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toHaveCount(0);
    // R13-U11-B2: the window draws the toast above its scrim – „Rückgängig“ takes the click right away (the point of its centre
    // hits the button, not the scrim), the window stays open and lists the label again
    const undoButton = toast(page).getByRole('button', { name: 'Rückgängig' });
    await expect(toast(page)).toHaveCount(1);
    const hit = await undoButton.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && (top === el || el.contains(top));
    });
    expect(hit, '„Rückgängig“ lies above the scrim').toBe(true);
    await undoButton.click();
    await expect.poll(async () => (await storedItem(page, TASK))?.labelId).toBe(PRUEFUNG);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Name der Kategorie „Prüfung“' })).toBeVisible();
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeVisible();
    expect((await storedLabels(page)).map((l) => l.id)).toContain(PRUEFUNG);
    // R13-U11-B3 (a column without labels shows the way to them): since r13-fk1 its own half „Kategorien“ and window (FK1-E2)
    await expect(dialog).toHaveAccessibleName(`Kategorien · ${firstName}`);
  });

  test('höchstens 12 je Spalte: „+ Etikett“ ruht', async ({ page }) => {
    const at = Date.now();
    await gotoReady(page, '/');
    const second = (await readStore<{ id: string; name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order)[1];
    const more = Array.from({ length: 11 }, (_, i) => ({ id: `u11-more-${i}`, name: `E${i + 1}`, icon: 'star', columnId: second.id, order: i + 1, createdAt: at, updatedAt: at }));
    await seed(page, '/', more);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, second.name).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('textbox', { name: /^Name der Kategorie/ })).toHaveCount(12);
    await expect(dialog.getByRole('button', { name: 'Kategorie anlegen' })).toBeDisabled();
  });
});

test.describe('r13-u11 Maus: wählen und sehen im Board', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Details „Etikett“ und Rechtsklick › „Etikett“: Symbol in ink2 und Name in der Meta-Zeile, die Höhe trägt die Zeile; eine Spalte ohne Etiketten hat keine Zeile', async ({ page }) => {
    await seed(page, '/');
    const plain = await onScreen(cardOf(page, PLAIN), { inset: { top: 120, bottom: 120 } });
    const before = await boxOf(plain);
    await shot(page, plain, 'kasterl-vorher.png');
    await gotoReady(page, `/?item=${PLAIN}`);
    const panel = details(page);
    const group = panel.getByRole('group', { name: 'Kategorie' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('button', { name: 'Kategorie: ohne' })).toHaveAttribute('aria-pressed', 'true');
    await group.getByRole('button', { name: 'Kategorie: Abgabe' }).click();
    await expect.poll(async () => (await storedItem(page, PLAIN))?.labelId).toBe(ABGABE);
    await expect(group.getByRole('button', { name: 'Kategorie: Abgabe' })).toHaveAttribute('aria-pressed', 'true');
    const card = cardOf(page, PLAIN);
    const tag = labelIn(card, ABGABE);
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('Abgabe');
    // the symbol in the name's colour (ink2, the meta line's), quieter than the title (ink): no new colour
    const look = await card.evaluate((el, id) => {
      const tagEl = el.querySelector(`[data-label="${id}"]`) as HTMLElement;
      const stroke = tagEl.querySelector('[stroke]')?.getAttribute('stroke') ?? '';
      const probe = document.createElement('div');
      probe.style.color = stroke;
      document.body.appendChild(probe);
      const strokeRgb = getComputedStyle(probe).color;
      probe.remove();
      const name = [...tagEl.querySelectorAll<HTMLElement>('*')].find((d) => d.textContent === 'Abgabe' && d.children.length === 0) as HTMLElement;
      const title = el.querySelector('[data-cardtitle]') as HTMLElement;
      return { strokeRgb, name: getComputedStyle(name).color, title: getComputedStyle(title).color };
    }, ABGABE);
    expect(look.strokeRgb, 'Symbol wie der Name (ink2)').toBe(look.name);
    expect(look.name, 'leiser als der Titel').not.toBe(look.title);
    await expect(card).toHaveAttribute('aria-label', /Bibliothek, Kategorie Abgabe/);
    // the card's height carries its meta line (the board's layout counted it): its title's lines and the line, at least the rest
    // height – r13-kh1: a card of one title line stands at 48 px with and without the line, so it grows only from two title lines
    // on (before: by the line) – the tag inside, no neighbour covered
    const carried = async () => {
      const h = (await boxOf(card)).height;
      const titleH = await card.locator('[data-cardtitle]').evaluate((el) => el.getBoundingClientRect().height);
      const lines = Math.max(1, Math.round(titleH / DENSITY.compact.titleLineHeight));
      return Math.round(h - Math.max(REST_1440, lines * DENSITY.compact.titleLineHeight + 2 * DENSITY.compact.cardPaddingVertical + META_LINE));
    };
    await expect.poll(carried, 'height = title lines + meta line, at least the rest height').toBe(0);
    expect((await boxOf(card)).height, 'not lower than before').toBeGreaterThanOrEqual(before.height - 0.5);
    await inside(tag, card);
    await noOverlap(page, [TASK, PLAIN]);
    await shot(page, card, 'kasterl-nachher.png');
    // the right click: „Etikett ›“ with „Ohne“ and the column's labels, the own one checked
    await page.keyboard.press('Escape');
    const task = await onScreen(cardOf(page, TASK), { inset: { top: 120, bottom: 120 } });
    await task.click({ button: 'right', position: { x: 30, y: 10 } });
    await menuItem(page, 'Kategorie').click();
    await expect(page.getByRole('menuitemradio', { name: 'Prüfung' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menuitemradio', { name: 'Ohne Kategorie' })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('menuitemradio', { name: 'Abgabe' }).click();
    await expect.poll(async () => (await storedItem(page, TASK))?.labelId).toBe(ABGABE);
    await expect(toast(page)).toContainText('Kategorie: Abgabe');
    await expect(labelIn(cardOf(page, TASK), ABGABE)).toBeVisible();
    // a column without labels: r14-kf (E32; Robin N257 „man muss da Kategorien … auch erstellen können dort“, überholt: „no row in
    // the details“) – the section stands with „Ohne“ (chosen) and „+ Kategorie“, no category of another column; r14-kg1 (N319, N321,
    // L-78): „+“ is a bare plus named „Neue Kategorie“
    const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
    const third = columns[2].id;
    const at = Date.now();
    await putRecords(page, 'items', [{ id: 'u11-other', title: 'Laufen', columnId: third, week: '2026-W41', sortKey: 'a0', createdAt: at, updatedAt: at }]);
    await page.reload();
    await gotoReady(page, '/?item=u11-other');
    await expect(details(page).getByText('WOCHE', { exact: true })).toBeVisible();
    const none = details(page).getByRole('group', { name: 'Kategorie' });
    await expect(none.getByRole('button', { name: 'Kategorie: ohne' })).toHaveAttribute('aria-pressed', 'true');
    await expect(none.getByRole('button', { name: 'Neue Kategorie', exact: true })).toBeVisible();
    await expect(none.getByRole('button', { name: /^Kategorie: (Prüfung|Abgabe)$/ })).toHaveCount(0);
  });

  test('Spalte wechseln: das Etikett bleibt gespeichert, erscheint nur in seiner Spalte; zurück zeigt es sich wieder', async ({ page }) => {
    const { second, firstName, secondName } = await seed(page, '/');
    await gotoReady(page, `/?item=${TASK}`);
    const panel = details(page);
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeVisible();
    await panel.getByRole('button', { name: secondName, exact: true }).click();
    await expect.poll(async () => (await storedItem(page, TASK))?.columnId).toBe(second);
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toHaveCount(0);
    expect((await storedItem(page, TASK))?.labelId, 'gespeichert').toBe(PRUEFUNG);
    // the other column's choice: „Training“, none active
    const group = panel.getByRole('group', { name: 'Kategorie' });
    await expect(group.getByRole('button', { name: 'Kategorie: Training' })).toBeVisible();
    await expect(group.getByRole('button', { name: 'Kategorie: Prüfung' })).toHaveCount(0);
    await expect(group.getByRole('button', { name: 'Kategorie: ohne' })).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: firstName, exact: true }).click();
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Kategorie: Prüfung' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('r13-u11 Maus: Kalender und Pinnwand', { tag: ['@desktop', '@kalender', '@pinnwand'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // r13-kd3 (requirement 9, KV-14; Robin N091 V399 „nach wie vor den etiketten namen anzeigen im feld“): block and chip show the
  // label's name (before: the symbol alone) – the one-hour block has no room beside its time, the name takes one of its two title
  // lines (labelFace, DayColumn ownRow)
  test('Kalender: der Block zeigt Symbol und Namen (eigene Zeile), der Ablage-Chip ebenso; die Detailkarte zeigt Symbol und Name und wählt', async ({ page }) => {
    await seed(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    const block = page.locator(`${CUR} [data-itemid="${BLOCK}"]`);
    await expect(block).toBeVisible();
    await page.waitForTimeout(400);
    const sign = labelIn(block, ABGABE);
    await expect(sign).toBeVisible();
    // symbol and name, inside the block
    await expect(sign).toHaveText('Abgabe');
    await inside(sign, block);
    await expect(block).toHaveAttribute('aria-label', /Seminararbeit, Kategorie Abgabe/);
    const chip = page.locator(`${SCENE} [data-itemid="${TASK}"]`).filter({ visible: true }).first();
    await expect(labelIn(chip, PRUEFUNG)).toBeVisible();
    await expect(labelIn(chip, PRUEFUNG)).toContainText('Prüfung');
    await shot(page, block, 'kalender-block.png');
    // the detail card: the column's labels with symbol and name, the own one active; „Ohne Etikett“ takes it away
    const b = await boxOf(block);
    await page.mouse.click(b.x + 30, b.y + 10);
    const cardEl = page.locator(`${SCENE} [data-detailcard]`);
    await expect(cardEl).toBeVisible();
    const group = cardEl.getByRole('group', { name: 'Kategorie' });
    await expect(group.getByRole('button', { name: 'Kategorie: Abgabe' })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: 'Kategorie: Prüfung' })).toBeVisible();
    // r14-kg2 (ME14, L-78 nach N319): the card has the heading „KATEGORIE“ over its chips now – the chip of no label is „Ohne“
    // (überholt: R13-U11-B4 „Ohne Kategorie“ in a card without field labels)
    await expect(group.getByRole('button', { name: 'Kategorie: ohne' })).toHaveText('Ohne');
    await shot(page, cardEl, 'detailkarte.png');
    await group.getByRole('button', { name: 'Kategorie: Prüfung' }).click();
    await expect.poll(async () => (await storedItem(page, BLOCK))?.labelId).toBe(PRUEFUNG);
    await expect(labelIn(block, PRUEFUNG)).toBeVisible();
    await group.getByRole('button', { name: 'Kategorie: ohne' }).click();
    await expect.poll(async () => (await storedItem(page, BLOCK))?.labelId).toBeUndefined();
    await expect(block.locator('[data-label]')).toHaveCount(0);
  });

  test('Pinnwand: die Elementkarte zeigt Symbol und Name wie das Kasterl', async ({ page }) => {
    await seed(page, '/');
    await gotoReady(page, `/?item=${TASK}`);
    await details(page).getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
    await toast(page).getByRole('button', { name: 'Anzeigen' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/pinnwand');
    const tag = page.locator(`${SCENE} [data-canvascard] [data-label="${PRUEFUNG}"]`);
    await expect(tag).toBeVisible({ timeout: 15_000 });
    await expect(tag).toContainText('Prüfung');
  });
});

test.describe('r13-u11 Handy: Etikett in den Details', { tag: ['@mobile', '@handy', '@details'] }, () => {
  test('die Zeile „Etikett“ auf der Details-Seite mit 44-px-Zielen; das Handy-Kasterl zeigt Symbol und Name', async ({ page }) => {
    await seed(page, '/');
    await gotoReady(page, `/item/${PLAIN}`);
    const group = page.getByRole('group', { name: 'Kategorie' }).filter({ visible: true }).first();
    await expect(group).toBeVisible();
    const chip = group.getByRole('button', { name: 'Kategorie: Prüfung' });
    expect((await boxOf(chip)).height, 'Ziel ≥ 44 px').toBeGreaterThanOrEqual(44);
    await chip.tap();
    await expect.poll(async () => (await storedItem(page, PLAIN))?.labelId).toBe(PRUEFUNG);
    await page.goBack();
    await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 30_000 });
    // the phone card's button names title and label (the card's own a11y name)
    const card = page.locator(SCENE).getByRole('button', { name: /^Bibliothek, Kategorie Prüfung/ }).first();
    // the page scrolls inside the week pager: bring the card to the middle by the browser itself
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    const tag = labelIn(card, PRUEFUNG);
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('Prüfung');
    await inside(tag, card);
    await shot(page, card, 'handy-kasterl.png');
  });
});

// --- R13-U11-B1: a labelled card dragged into a column where its label does not apply ----------------------------------------

const NEIGHBOURS = [
  ['u11-n1', 'Laufen'],
  ['u11-n2', 'Schwimmen'],
  ['u11-n3', 'Radfahren'],
] as const;

/** Removes records of a store (the app reads the rest on its next start). */
async function deleteRecords(page: Page, store: string, ids: readonly string[]): Promise<void> {
  await page.evaluate(
    ({ name, gone }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const id of gone) tx.objectStore(name).delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, gone: ids },
  );
}

/**
 * The seed (seed()) and, in KW 41, only our cards in the first two columns: the suite's cards of those cells go, the second column
 * holds „Laufen“, „Schwimmen“, „Radfahren“ – the neighbours of a drop there.
 */
async function seedForDrag(page: Page): Promise<Seeded> {
  const seeded = await seed(page, '/');
  const ours = new Set([TASK, PLAIN, BLOCK]);
  const gone = (await readStore<{ id: string; columnId: string; week: string }>(page, 'items'))
    .filter((i) => i.week === '2026-W41' && (i.columnId === seeded.first || i.columnId === seeded.second) && !ours.has(i.id))
    .map((i) => i.id);
  await deleteRecords(page, 'items', gone);
  const at = Date.now();
  await putRecords(page, 'items', NEIGHBOURS.map(([id, title], i) => ({ id, title, columnId: seeded.second, week: '2026-W41', sortKey: `a${i}`, createdAt: at, updatedAt: at })));
  await page.reload();
  await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  return seeded;
}

/**
 * Starts sampling the top edge of the elements matching `selectors` right before each paint (read back with stopTops): in a
 * ResizeObserver callback, after the frame's animation callbacks and layout – a read at the start of a rAF callback can come before
 * Reanimated's mapper of that frame and see a state that is never painted (as r12-p13's paint sampler).
 */
async function startTops(page: Page, selectors: Record<string, string>): Promise<void> {
  await page.evaluate((sel) => {
    const w = window as unknown as { __tops: Record<string, number>[]; __topsStop?: () => void };
    w.__tops = [];
    const read = () => {
      const s: Record<string, number> = {};
      for (const [name, css] of Object.entries(sel)) {
        // the copy on screen (the phone mounts the neighbouring pages beside it)
        const el = [...document.querySelectorAll(css)].find((e) => {
          const r = e.getBoundingClientRect();
          return r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom > 0 && r.top < innerHeight;
        });
        if (el) s[name] = Math.round(el.getBoundingClientRect().top * 10) / 10;
      }
      w.__tops.push(s);
    };
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(probe);
    const ro = new ResizeObserver(read);
    ro.observe(probe);
    let on = true;
    let flip = false;
    const tick = () => {
      if (!on) return;
      flip = !flip;
      probe.style.width = flip ? '2px' : '1px';
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    w.__topsStop = () => {
      on = false;
      ro.disconnect();
      probe.remove();
    };
  }, selectors);
}

async function stopTops(page: Page): Promise<Record<string, number>[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __tops: Record<string, number>[]; __topsStop?: () => void };
    w.__topsStop?.();
    return w.__tops;
  });
}

/** The largest distance of `name`'s sampled tops from `at` (0 when it never moved). */
function largestShift(samples: Record<string, number>[], name: string, at: number): number {
  const v = samples.map((s) => s[name]).filter((x): x is number => x !== undefined);
  expect(v.length, `${name}: sampled frames`).toBeGreaterThan(5);
  return Math.max(...v.map((x) => Math.abs(x - at)));
}

test.describe('r13-u11 Maus: in eine Spalte ziehen, in der das Etikett nicht gilt (R13-U11-B1)', { tag: ['@desktop', '@board', '@ziehen'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('der Landeplatz zeigt das Etikett nur in seiner Spalte und hat die Höhe nach dem Drop; nach dem Loslassen bewegt sich kein Nachbar', async ({ page }) => {
    const { second } = await seedForDrag(page);
    // KW 41 to the middle of the window: no auto-scroll band under the hand on the way (else it scrolls to KW 40)
    for (let i = 0; i < 6; i++) {
      const at = await boxOf(cardOf(page, TASK));
      if (at.y > 300 && at.y < 480) break;
      await page.mouse.move(800, 500);
      await page.mouse.wheel(0, at.y - 390);
      await page.waitForTimeout(500);
    }
    const src = await onScreen(cardOf(page, TASK), { inset: { top: 280, bottom: 300 } });
    const s = await boxOf(src);
    const [a, b] = [await boxOf(cardOf(page, NEIGHBOURS[0][0])), await boxOf(cardOf(page, NEIGHBOURS[1][0]))];
    // grabbed 30 px in, 12 px down: the ghost's centre lies between „Laufen“ and „Schwimmen“ in the second column
    const from = { x: s.x + 30, y: s.y + 12 };
    const to = { x: a.x + a.width / 2 - (s.width / 2 - 30), y: (a.y + a.height + b.y) / 2 - (s.height / 2 - 12) };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x + 3 * i, from.y + 2 * i);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    // lifted in its own column: the landing place shows its label (counter case)
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeVisible();
    const lift = { x: from.x + 12, y: from.y + 8 };
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(lift.x + ((to.x - lift.x) * i) / 40, lift.y + ((to.y - lift.y) * i) / 40);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(700);
    // in the second column the label does not apply: the landing place shows none (hidden by the drag, no render)
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toBeHidden();
    const during = { place: await boxOf(cardOf(page, TASK)), below: await boxOf(cardOf(page, NEIGHBOURS[1][0])) };
    expect(during.below.y, '„Schwimmen“ made room').toBeGreaterThan(b.y + 8);
    await startTops(page, { below: `${SCENE} [data-itemid="${NEIGHBOURS[1][0]}"][data-inline="1"]` });
    await page.mouse.up();
    await page.waitForTimeout(900);
    const tops = await stopTops(page);
    await expect.poll(async () => (await storedItem(page, TASK))?.columnId).toBe(second);
    expect((await storedItem(page, TASK))?.labelId, 'stays stored').toBe(PRUEFUNG);
    const after = { card: await boxOf(cardOf(page, TASK)), below: await boxOf(cardOf(page, NEIGHBOURS[1][0])) };
    // the card lost its meta line there; the gap had exactly its height after the drop, at the same place – r13-kh1: in a cell
    // without frames at least the rest height (one title line: 48 px with and without the line, before 32 without)
    expect(Math.abs(after.card.height - Math.max(REST_1440, s.height - META_LINE)), `without the label ${after.card.height} = max(rest ${REST_1440}, ${s.height} − meta line)`).toBeLessThanOrEqual(1);
    expect(Math.abs(during.place.height - after.card.height), `gap ${during.place.height} = card after the drop ${after.card.height}`).toBeLessThanOrEqual(1);
    expect(Math.abs(during.place.y - after.card.y), 'landing place where the card stands').toBeLessThanOrEqual(1);
    await expect(labelIn(cardOf(page, TASK), PRUEFUNG)).toHaveCount(0);
    // no neighbour moves after the release
    expect(Math.abs(after.below.y - during.below.y), '„Schwimmen“ stays').toBeLessThanOrEqual(1);
    expect(largestShift(tops, 'below', during.below.y), '„Schwimmen“ never moved after the release').toBeLessThanOrEqual(1);
  });

  test('R13-U11-B5: ein Kasterl ohne Datum ins Wochentag-Fach einer fremden Spalte – die Lücke hat die Höhe mit der Datumszeile, mit und ohne Etikett', async ({ page }) => {
    const { second } = await seedForDrag(page);
    // the second column with the compartments Mo and Di; its three cards stand on Monday (in „Mo“)
    const col = (await readStore<{ id: string }>(page, 'columns')).find((c) => c.id === second)!;
    await putRecords(page, 'columns', [{ ...col, slots: [{ id: 'u11-mo', label: 'Mo', weekday: 1 }, { id: 'u11-di', label: 'Di', weekday: 2 }], slotMode: 'weekdays' }]);
    const at = Date.now();
    await putRecords(page, 'items', NEIGHBOURS.map(([id, title], i) => ({ id, title, columnId: second, week: '2026-W41', sortKey: `a${i}`, date: '2026-10-05', createdAt: at, updatedAt: at })));
    await page.reload();
    await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    // with the label of the first column (it hides there) and without one: both gain the date line „Mo“
    for (const id of [TASK, PLAIN]) {
      for (let i = 0; i < 6; i++) {
        const box = await boxOf(cardOf(page, id));
        if (box.y > 300 && box.y < 480) break;
        await page.mouse.move(800, 500);
        await page.mouse.wheel(0, box.y - 390);
        await page.waitForTimeout(500);
      }
      const s = await boxOf(await onScreen(cardOf(page, id), { inset: { top: 280, bottom: 300 } }));
      const [a, b] = [await boxOf(cardOf(page, NEIGHBOURS[0][0])), await boxOf(cardOf(page, NEIGHBOURS[1][0]))];
      const from = { x: s.x + 30, y: s.y + 12 };
      const to = { x: a.x + a.width / 2 - (s.width / 2 - 30), y: (a.y + a.height + b.y) / 2 - (s.height / 2 - 12) };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(from.x + 3 * i, from.y + 2 * i);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(300);
      const lift = { x: from.x + 12, y: from.y + 8 };
      for (let i = 1; i <= 40; i++) {
        await page.mouse.move(lift.x + ((to.x - lift.x) * i) / 40, lift.y + ((to.y - lift.y) * i) / 40);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(700);
      const during = { place: await boxOf(cardOf(page, id)), below: await boxOf(cardOf(page, NEIGHBOURS[1][0])) };
      expect(during.below.y, `${id}: „Schwimmen“ made room`).toBeGreaterThan(b.y + 8);
      await startTops(page, { below: `${SCENE} [data-itemid="${NEIGHBOURS[1][0]}"][data-inline="1"]` });
      await page.mouse.up();
      await page.waitForTimeout(900);
      const tops = await stopTops(page);
      await expect.poll(async () => (await storedItem(page, id))?.date).toBe('2026-10-05');
      const after = { card: await boxOf(cardOf(page, id)), below: await boxOf(cardOf(page, NEIGHBOURS[1][0])) };
      // the date line came with the compartment: the gap had that height, nothing moved after the release
      await expect(cardOf(page, id)).toContainText('Mo');
      expect(Math.abs(during.place.height - after.card.height), `${id}: gap ${during.place.height} = card after the drop ${after.card.height}`).toBeLessThanOrEqual(1);
      expect(Math.abs(after.below.y - during.below.y), `${id}: „Schwimmen“ stays`).toBeLessThanOrEqual(1);
      expect(largestShift(tops, 'below', during.below.y), `${id}: „Schwimmen“ never moved after the release`).toBeLessThanOrEqual(1);
    }
  });
});

test.describe('r13-u11 Handy: in eine Spalte ziehen, in der das Etikett nicht gilt (R13-U11-B1)', { tag: ['@mobile', '@handy', '@ziehen'] }, () => {
  test('die Lücke zeigt kein fremdes Etikett und hat die Höhe nach dem Drop; nach dem Loslassen bewegt sich kein Nachbar', async ({ page }) => {
    const { second } = await seedForDrag(page);
    const named = (title: string) => page.locator(SCENE).getByRole('button', { name: new RegExp(`^${title}`) });
    // the page scrolls inside the week pager: the source to the middle of the window
    const source = await onScreen(named('Statistik-Klausur, Kategorie Prüfung'), { hitTest: false }).catch(() => named('Statistik-Klausur, Kategorie Prüfung').first());
    await source.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    // r14-ks (E22, L-78): the finger holds the card's body (its title) – no grip any more
    const grip = await boxOf((await onScreen(named('Statistik-Klausur, Kategorie Prüfung'), { hitTest: false })).locator('[data-cardtitle]'));
    const target = async () => {
      const a = await boxOf(await onScreen(named(NEIGHBOURS[0][1]), { hitTest: false }));
      const b = await boxOf(await onScreen(named(NEIGHBOURS[1][1]), { hitTest: false }));
      return { x: a.x + a.width / 2, y: (a.y + a.height + b.y) / 2 };
    };
    const cdp = await page.context().newCDPSession(page);
    let during: { y: number } | undefined;
    let tops: Record<string, number>[] = [];
    try {
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
      const move = async (p: { x: number; y: number }, q: { x: number; y: number }, steps: number) => {
        for (let i = 1; i <= steps; i++) {
          await touch('touchMove', { x: p.x + ((q.x - p.x) * i) / steps, y: p.y + ((q.y - p.y) * i) / steps });
          await page.waitForTimeout(16);
        }
      };
      const from = { x: grip.x + 10, y: grip.y + grip.height / 2 };
      await touch('touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      const first = await target();
      await move(from, first, 30);
      await page.waitForTimeout(400);
      // the source closed meanwhile: on to where the target stands now
      await move(first, await target(), 10);
      await page.waitForTimeout(600);
      // no label of the first column is to be seen on the page – the gap draws the card as it lands in the second column (only
      // the ghost, which carries the card as it is, shows it)
      const shown = await page.evaluate(
        ({ scene, id }) =>
          [...document.querySelectorAll(`${scene} [data-label="${id}"]`)].filter(
            (e) => !e.closest('[data-dragghost]') && (e as Element & { checkVisibility(o: object): boolean }).checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          ).length,
        { scene: SCENE, id: PRUEFUNG },
      );
      expect(shown, 'no foreign label at the gap').toBe(0);
      during = await boxOf(await onScreen(named(NEIGHBOURS[1][1]), { hitTest: false }));
      await startTops(page, { below: `${SCENE} [role="button"][aria-label^="${NEIGHBOURS[1][1]}"]` });
      await touch('touchEnd');
      await page.waitForTimeout(900);
      tops = await stopTops(page);
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await storedItem(page, TASK))?.columnId).toBe(second);
    const after = await boxOf(await onScreen(named(NEIGHBOURS[1][1]), { hitTest: false }));
    expect(Math.abs(after.y - during!.y), '„Schwimmen“ stays').toBeLessThanOrEqual(1);
    expect(largestShift(tops, 'below', during!.y), '„Schwimmen“ never moved after the release').toBeLessThanOrEqual(1);
    // the card stands in the second column without its label (stored, it comes back in the first column)
    expect((await storedItem(page, TASK))?.labelId).toBe(PRUEFUNG);
    await expect(page.locator(SCENE).getByRole('button', { name: /^Statistik-Klausur, Kategorie/ })).toHaveCount(0);
  });
});
