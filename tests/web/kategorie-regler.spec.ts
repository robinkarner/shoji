// Regler mit Vorschau und „Wie funktionieren Kategorien?“ (Paket r13-g20; Auftrag runde13-los-m, Paket G20; Robin N096 V413
// „Regler Stufe 1–10 (Empfehlung)“, N091 V399 „im nachhinein änderbar pro etikette … alle sollten noch zum gesamtdesign fürs
// wochenboard passen“, V401 „genaus für Etiketten jetzt Kategorien“). Geprüft im Browser, Maus 1440 × 900 (Board-Fenster der
// Spalte), dazu Handy 390 × 844 und iPad hoch 820 × 1180 (Touch, Spalten-Manager der Einstellungen und Board-Fenster):
// - Der Ton-Knopf einer Kategorie öffnet unter der Zeile das Feld „Abstufung“: Vorschau (Kasterl „Beispiel“ im Ton der Stufe) und
//   Regler mit 10 Feldern in den Tönen des Boards, Punkte unter den Stufen der anderen Kategorien, „ohne“ im Ton ohne Kategorie.
// - Klick oder Tipp auf Feld 9: Vorschau, Regler, gespeicherte Stufe und Kasterl im Board 9, Toast, „Rückgängig“ zurück.
// - Zug von 2 nach 8: die Vorschau folgt unterwegs, gespeichert wird beim Loslassen (genau ein Rückgängig-Eintrag); Render-Probe:
//   während des Zugs 0 Renders im Board (das Feld > 0), nach dem Loslassen nur die Kasterl dieser Kategorie (> 0, die übrigen 0);
//   Fenster und Seite springen und scrollen nicht.
// - Tastatur (role="slider"): ← → eine Stufe, Pos1 1, Ende 10, je Taste gespeichert; Esc schließt das Feld, Fokus am Ton-Knopf.
// - Am Touch im scrollenden Spalten-Manager: ein waagrechter Zug wählt und lässt den Scrollstand, ein senkrechter scrollt die Seite.
// - „Wie funktionieren Kategorien?“ zeigt ein stilles Bild (drei Kasterl, ein Satz; am Touch ohne Rechtsklick) und verbirgt es.

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, centerOf, expect, gotoReady, test, touchDrag } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const toast = (page: Page) => page.getByRole('alert');
// r13-fk1 (FK1-E1, FK1-E2): the categories' half of the row and their own window „Kategorien · <Spalte>“ (before: „Fächer und
// Kategorien“ for both parts)
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Kategorien von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Kategorien · / });
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
/** The fill of a board card: its CardView root carries `data-shade`. */
const fillOf = (page: Page, id: string) => cardOf(page, id).locator('[data-shade]').first();
const toneButton = (scope: Page | Locator, name: string) => scope.getByRole('button', { name: new RegExp(`^Abstufung von „${name}“`) });
const sliderOf = (scope: Page | Locator, name: string) => scope.getByRole('slider', { name: `Stufe von „${name}“` });
const previewOf = (scope: Page | Locator) => scope.locator('[data-shadepreview]');
const cell = (scope: Page | Locator, s: number) => scope.getByTestId(`shade-cell-${s}`);
const LINK = 'Wie funktionieren Kategorien?';

/** Labels of the first column, stored as G19 creates them: A „Prüfung“ 7, B „Abgabe“ 5, C „Referat“ 9; items of KW 41. */
const A = 'kr-pruefung';
const B = 'kr-abgabe';
const C = 'kr-referat';
const A_TASK = 'kr-a-task';
const A_BLOCK = 'kr-a-block';
const B_TASK = 'kr-b-task';
const C_TASK = 'kr-c-task';
const PLAIN = 'kr-plain';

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
const storedShade = async (page: Page, id: string) => (await readStore<{ id: string; shade?: number }>(page, 'labels')).find((l) => l.id === id)?.shade;

/** Puts records into stores of the database (the app reads them on its next start). */
async function putRecords(page: Page, rows: Record<string, object[]>): Promise<void> {
  await page.evaluate(
    (byStore) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(Object.keys(byStore), 'readwrite');
          for (const [name, list] of Object.entries(byStore)) for (const r of list) tx.objectStore(name).put(r);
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

/** The three labels of the first column and five items of KW 41; returns the first column's name. */
async function scene(page: Page, url: string, extra = 0): Promise<string> {
  await gotoReady(page, url);
  const columns = (await readStore<{ id: string; name: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const first = columns[0];
  const at = (await page.evaluate(() => Date.now())) - 60_000;
  const lab = (id: string, name: string, icon: string, k: number, shade: number) => ({ id, name, icon, columnId: first.id, order: k, createdAt: at + k, updatedAt: at + k, shade });
  const base = { columnId: first.id, week: W41, createdAt: at, updatedAt: at };
  // `extra` more categories after the three (r13-fk1: the phone's sheet gets a list that scrolls)
  const more = Array.from({ length: extra }, (_, i) => lab(`kr-extra-${i}`, `Weitere ${i + 1}`, 'heart', 3 + i, 4));
  await putRecords(page, {
    labels: [lab(A, 'Prüfung', 'graduation-cap', 0, 7), lab(B, 'Abgabe', 'flag', 1, 5), lab(C, 'Referat', 'star', 2, 9), ...more],
    items: [
      { ...base, id: A_TASK, title: 'Statistik-Klausur', sortKey: 'a0', labelId: A },
      { ...base, id: A_BLOCK, title: 'Mündliche', sortKey: 'a1', labelId: A, date: '2026-10-07', start: '10:00', end: '11:00' },
      { ...base, id: B_TASK, title: 'Hausübung', sortKey: 'a2', labelId: B },
      { ...base, id: C_TASK, title: 'Vortrag', sortKey: 'a3', labelId: C },
      { ...base, id: PLAIN, title: 'Bibliothek', sortKey: 'a4' },
    ],
  });
  await gotoReady(page, url);
  return first.name;
}

/** A computed CSS colour as #rrggbb. */
async function bg(loc: Locator): Promise<string> {
  const css = await loc.evaluate((el) => getComputedStyle(el).backgroundColor);
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) throw new Error(`no rgb: ${css}`);
  return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
}

/** Scroll positions of the page and of every scrolling ancestor of `sel` (the column manager's page, the window's panel). */
async function scrollState(page: Page, sel: string): Promise<number[]> {
  return page.evaluate((s) => {
    const out = [window.scrollX, window.scrollY];
    let n = document.querySelector(s)?.parentElement ?? null;
    while (n) {
      if (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) out.push(n.scrollTop, n.scrollLeft);
      n = n.parentElement;
    }
    return out;
  }, sel);
}

/** A picture of the changed place for the record (test output; the record keeps a copy). */
async function shot(page: Page, loc: Locator, name: string): Promise<void> {
  const b = await boxOf(loc);
  const vp = page.viewportSize()!;
  const x = Math.max(0, b.x - 6);
  const y = Math.max(0, b.y - 6);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y, width: Math.min(b.width + 12, vp.width - x), height: Math.min(b.height + 12, vp.height - y) } });
}

type RenderWindow = { start(l: string): boolean; stop(): Record<string, number> };
const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: RenderWindow }).__appRenderWindow.start(l), label);
const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: RenderWindow }).__appRenderWindow.stop());

/** Opens the board's window of the first column and the field „Abstufung“ of „Prüfung“ (mouse). */
async function openField(page: Page, column: string): Promise<{ dialog: Locator; slider: Locator }> {
  await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(300);
  await slotsButton(page, column).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await toneButton(dialog, 'Prüfung').click();
  const slider = sliderOf(dialog, 'Prüfung');
  await expect(slider).toBeVisible();
  return { dialog, slider };
}

test.describe('Regler der Kategorie im Board-Fenster (Maus 1440)', { tag: ['@desktop', '@faecher', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Feld öffnen: Vorschau und 10 Felder in den Tönen des Boards, Punkte der anderen Kategorien, „ohne“; Feld 9 anklicken → Vorschau, Regler, gespeicherte Stufe und Kasterl 9, Rückgängig zurück; Esc schließt das Feld', async ({ page }) => {
    const column = await scene(page, '/');
    const tones = { a: await bg(fillOf(page, A_TASK)), b: await bg(fillOf(page, B_TASK)), c: await bg(fillOf(page, C_TASK)), plain: await bg(fillOf(page, PLAIN)) };
    const { dialog, slider } = await openField(page, column);
    const field = dialog.locator('[data-shadefield]');
    await expect(field).toHaveAccessibleName('Abstufung von „Prüfung“');
    // the field takes the focus where it opens; the slider speaks its value
    await expect(slider).toBeFocused();
    await expect(slider).toHaveAttribute('aria-valuenow', '7');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Stufe 7 von 10');
    await expect(slider).toHaveAttribute('aria-valuemin', '1');
    await expect(slider).toHaveAttribute('aria-valuemax', '10');
    await expect(toneButton(dialog, 'Prüfung')).toHaveAttribute('aria-expanded', 'true');
    // ten fields in the board's tones (B stands at 5, C at 9), the ring at 7, dots at 5 and 9, „ohne“ in the tone without a category
    for (let s = 1; s <= 10; s++) await expect(cell(dialog, s)).toBeVisible();
    await expect(cell(dialog, 0)).toHaveCount(0);
    await expect(cell(dialog, 11)).toHaveCount(0);
    expect(await bg(cell(dialog, 5)), 'Feld 5 = Kasterl mit B').toBe(tones.b);
    expect(await bg(cell(dialog, 9)), 'Feld 9 = Kasterl mit C').toBe(tones.c);
    expect(await bg(cell(dialog, 7)), 'Feld 7 = Kasterl mit A').toBe(tones.a);
    expect(await bg(dialog.getByTestId('shade-none')), '„ohne“ = Kasterl ohne Kategorie').toBe(tones.plain);
    expect(new Set(await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => bg(cell(dialog, s))))).size, '10 verschiedene Töne').toBe(10);
    await expect(cell(dialog, 7).getByTestId('shade-ring')).toHaveCount(1);
    await expect(dialog.getByTestId('shade-ring')).toHaveCount(1);
    expect(await dialog.locator('[data-testid^="shade-peer-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(['shade-peer-5', 'shade-peer-9']);
    // the preview: a card „Beispiel“ with the category, in the board's tone of A
    const preview = previewOf(dialog);
    await expect(preview).toHaveAttribute('data-shadepreview', '7');
    await expect(preview).toContainText('Beispiel');
    await expect(preview).toContainText('Prüfung');
    expect(await bg(preview), 'Vorschau = Kasterl mit A').toBe(tones.a);
    // the window grew with the field and stays inside the screen
    const d = await boxOf(dialog);
    expect(d.y + d.height, 'Fenster im Bild').toBeLessThanOrEqual(900 + 0.5);
    // the row with the tone button and the field under it
    await shot(page, field.locator('xpath=..'), 'regler-feld.png');
    // click field 9: preview, slider, stored shade and the board's card follow; the toast names it
    await cell(dialog, 9).click();
    await expect(preview).toHaveAttribute('data-shadepreview', '9');
    await expect(slider).toHaveAttribute('aria-valuenow', '9');
    await expect.poll(() => storedShade(page, A)).toBe(9);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '9');
    await expect(toast(page)).toContainText('Kategorie „Prüfung“: Stufe 9');
    expect(await bg(preview), 'Vorschau 9 = Kasterl mit C (9)').toBe(tones.c);
    expect(await bg(fillOf(page, A_TASK)), 'Board 9 = Vorschau').toBe(tones.c);
    // undo: back to 7, the slider too
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => storedShade(page, A)).toBe(7);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '7');
    await expect(slider).toHaveAttribute('aria-valuenow', '7');
    // Esc closes the field (its own layer), the window stays, the focus goes back to the tone button
    await slider.focus();
    await page.keyboard.press('Escape');
    await expect(slider).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(toneButton(dialog, 'Prüfung')).toBeFocused();
    // one field at a time: the symbols close the shade's field and back
    await toneButton(dialog, 'Prüfung').click();
    await expect(slider).toBeVisible();
    await dialog.getByRole('button', { name: /^Zeichen von „Prüfung“/ }).click();
    await expect(slider).toHaveCount(0);
    await expect(dialog.getByRole('radiogroup', { name: 'Zeichen für „Prüfung“' })).toBeVisible();
    await toneButton(dialog, 'Abgabe').click();
    // r13-fk1 (FK1-E2): the window of the categories holds no kinds of compartments (before: 1, their radio group) – and the symbols
    // closed with the tone's field (one field at a time)
    await expect(dialog.getByRole('radiogroup')).toHaveCount(0);
    await expect(sliderOf(dialog, 'Abgabe')).toHaveAttribute('aria-valuenow', '5');
  });

  test('Zug von 2 nach 8: die Vorschau folgt unterwegs, gespeichert beim Loslassen (ein Rückgängig-Eintrag); Render-Probe: im Zug 0 Board-Renders, danach nur Kasterl mit A; Fenster springt nicht', async ({ page }) => {
    const column = await scene(page, '/?hud=1');
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    const tones = { b: await bg(fillOf(page, B_TASK)) };
    const mountedA = await page.locator(`${SCENE} [data-shade] [data-label="${A}"]`).count();
    expect(mountedA, 'Kasterl mit A montiert').toBeGreaterThan(0);
    const { dialog, slider } = await openField(page, column);
    const preview = previewOf(dialog);
    // first a click on 2 (its own undo entry)
    await cell(dialog, 2).click();
    await expect.poll(() => storedShade(page, A)).toBe(2);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '2');
    await page.waitForTimeout(300);
    const before = { dialog: await boxOf(dialog), scroll: await scrollState(page, '[data-shadefield]') };
    // the drag: press on 2, move along the row to 8 – the preview follows on the way, nothing is stored yet
    const from = await centerOf(cell(dialog, 2));
    const mid = await centerOf(cell(dialog, 5));
    const to = await centerOf(cell(dialog, 8));
    expect(await windowStart(page, 'g20-zug')).toBe(true);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(from.x + ((mid.x - from.x) * i) / 12, from.y);
      await page.waitForTimeout(16);
    }
    await expect(preview).toHaveAttribute('data-shadepreview', '5');
    await expect(slider).toHaveAttribute('aria-valuenow', '5');
    expect(await bg(preview), 'Vorschau 5 = Kasterl mit B (5)').toBe(tones.b);
    expect(await storedShade(page, A), 'unterwegs nichts gespeichert').toBe(2);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '2');
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(mid.x + ((to.x - mid.x) * i) / 12, from.y + (i % 2 ? 3 : 0));
      await page.waitForTimeout(16);
    }
    await expect(preview).toHaveAttribute('data-shadepreview', '8');
    const during = await windowStop(page);
    test.info().annotations.push({ type: 'renders-zug', description: JSON.stringify(during) });
    for (const name of ['Board', 'WeekRow', 'Card', 'CardView']) expect(during[name] ?? 0, `${name} im Zug`).toBe(0);
    expect(during.ShadeField ?? 0, 'Feld im Zug (Gegenfall)').toBeGreaterThan(0);
    // released: stored once, only the cards with A render
    expect(await windowStart(page, 'g20-los')).toBe(true);
    await page.mouse.up();
    await expect.poll(() => storedShade(page, A)).toBe(8);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '8');
    await page.waitForTimeout(300);
    const after = await windowStop(page);
    test.info().annotations.push({ type: 'renders-los', description: JSON.stringify(after) });
    expect(after.CardView ?? 0, 'CardView-Renders = Kasterl mit A').toBe(mountedA);
    expect(after.Card ?? 0, 'Card-Renders = Kasterl mit A').toBe(mountedA);
    for (const name of ['Board', 'WeekRow', 'HeadSlotsButton']) expect(after[name] ?? 0, `${name} nach dem Loslassen`).toBe(0);
    await expect(toast(page)).toContainText('Kategorie „Prüfung“: Stufe 8');
    // the window and its panel did not jump or scroll
    const d = await boxOf(dialog);
    expect(Math.abs(d.y - before.dialog.y), 'Fenster bleibt').toBeLessThanOrEqual(0.5);
    expect(Math.abs(d.height - before.dialog.height), 'Fenster gleich hoch').toBeLessThanOrEqual(0.5);
    expect(await scrollState(page, '[data-shadefield]'), 'nichts scrollt').toEqual(before.scroll);
    // one undo entry: one „Rückgängig“ goes back to 2 (not to a shade on the way)
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => storedShade(page, A)).toBe(2);
    await expect(slider).toHaveAttribute('aria-valuenow', '2');
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '2');
  });

  test('Tastatur: → ← eine Stufe, Pos1 1, Ende 10 – je Taste gespeichert mit Toast; ein Druck ist ein Rückgängig-Eintrag', async ({ page }) => {
    const column = await scene(page, '/');
    const { slider } = await openField(page, column);
    await expect(slider).toBeFocused();
    const steps: [string, number][] = [
      ['ArrowRight', 8],
      ['ArrowLeft', 7],
      ['ArrowLeft', 6],
      ['Home', 1],
      ['End', 10],
    ];
    for (const [key, want] of steps) {
      await page.keyboard.press(key);
      await expect(slider, key).toHaveAttribute('aria-valuenow', String(want));
      await expect(slider).toHaveAttribute('aria-valuetext', `Stufe ${want} von 10`);
      await expect.poll(() => storedShade(page, A), key).toBe(want);
      await expect(toast(page)).toContainText(`Kategorie „Prüfung“: Stufe ${want}`);
    }
    // at the end: → changes nothing (still 10), the window does not scroll
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuenow', '10');
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '10');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => storedShade(page, A)).toBe(1);
  });

  test('„Wie funktionieren Kategorien?“ zeigt das Bild (ohne, Prüfung 7, Abgabe 5; Satz mit Rechtsklick) und „Bild ausblenden“ verbirgt es', async ({ page }) => {
    const column = await scene(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, column).click();
    const dialog = dialogOf(page);
    const link = dialog.getByRole('button', { name: LINK, exact: true });
    await expect(link).toBeVisible();
    await expect(dialog.locator('[data-labelsintro]')).toHaveCount(0);
    await link.click();
    const picture = dialog.locator('[data-labelsintro]');
    await expect(picture).toBeVisible();
    expect(await picture.locator('[data-labelsintrocard]').evaluateAll((els) => els.map((e) => e.getAttribute('data-labelsintrocard')))).toEqual(['0', '7', '5']);
    await expect(picture).toContainText('ohne Kategorie');
    await expect(picture).toContainText('Prüfung');
    await expect(picture).toContainText('Abgabe');
    // r14-bg (E31, N237; L-78: before „gibt Kasterl dieser Spalte“)
    await expect(picture.getByText(/^Eine Kategorie gibt Elementen dieser Spalte ein Zeichen/)).toHaveText(
      'Eine Kategorie gibt Elementen dieser Spalte ein Zeichen, einen Namen und einen eigenen Ton der Spaltenfarbe. Wählen kannst du sie in den Details oder per Rechtsklick; den Ton stellst du hier mit dem Regler ein.',
    );
    // the picture's cards are the board's tones (A 7, B 5)
    const cards = picture.locator('[data-labelsintrocard]');
    expect(await bg(cards.nth(1)), 'Bild: Prüfung = Kasterl mit A').toBe(await bg(fillOf(page, A_TASK)));
    expect(await bg(cards.nth(2)), 'Bild: Abgabe = Kasterl mit B').toBe(await bg(fillOf(page, B_TASK)));
    expect(await bg(cards.nth(0)), 'Bild: ohne = Kasterl ohne Kategorie').toBe(await bg(fillOf(page, PLAIN)));
    const d = await boxOf(dialog);
    expect(d.y + d.height, 'Fenster im Bild').toBeLessThanOrEqual(900 + 0.5);
    await shot(page, picture, 'kategorien-bild.png');
    await dialog.getByRole('button', { name: 'Bild ausblenden', exact: true }).click();
    await expect(picture).toHaveCount(0);
    await expect(link).toBeVisible();
  });
});

/** Opens the column manager's compartments and categories of `column` in the settings and the field of „Prüfung“ (touch). */
async function openInSettings(page: Page, column: string): Promise<{ editor: Locator; slider: Locator }> {
  // r13-fk1 (FK1-E2, FK1-E5): from 768 px one button opens both parts side by side, on the phone the trigger „Kategorien“ its sheet
  await page.getByRole('button', { name: new RegExp(`^(Fächer und Kategorien|Kategorien) von „${column}“ bearbeiten$`) }).tap();
  const editor = page.locator('[data-labeleditor]').filter({ visible: true }).first();
  await expect(editor).toBeVisible();
  const tone = toneButton(editor, 'Prüfung');
  await tone.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await tone.tap();
  const slider = sliderOf(editor, 'Prüfung');
  await expect(slider).toBeVisible();
  await slider.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  return { editor, slider };
}

/** A horizontal finger along the row (2 → 8) keeps every scroll position and chooses 8; a vertical one scrolls the page. */
async function fingerAlongAndAcross(page: Page, scope: Locator, slider: Locator): Promise<void> {
  const before = await scrollState(page, '[data-shadefield]');
  const from = await centerOf(cell(scope, 2));
  const to = await centerOf(cell(scope, 8));
  await touchDrag(page, from, to, { steps: 24 });
  await expect.poll(() => storedShade(page, A)).toBe(8);
  await expect(slider).toHaveAttribute('aria-valuenow', '8');
  await expect(previewOf(scope)).toHaveAttribute('data-shadepreview', '8');
  await page.waitForTimeout(300);
  expect(await scrollState(page, '[data-shadefield]'), 'waagrechter Zug: nichts scrollt').toEqual(before);
  // a vertical finger on the slider gives the move to the page: it scrolls, the shade stays
  const mid = await centerOf(cell(scope, 5));
  await touchDrag(page, mid, { x: mid.x, y: mid.y - 160 }, { steps: 16 });
  await page.waitForTimeout(400);
  expect(await scrollState(page, '[data-shadefield]'), 'senkrechter Zug: die Seite scrollt').not.toEqual(before);
  expect(await storedShade(page, A), 'senkrechter Zug wählt nichts').toBe(8);
}

test.describe('Regler am Handy im Spalten-Manager (Touch 390)', { tag: ['@mobile', '@handy', '@spalten', '@faecher'] }, () => {
  test('Ton-Knopf und Regler 44 px; waagrechter Zug wählt ohne Scrollen, senkrechter scrollt; Feld 9 antippen speichert, Rückgängig zurück; Bild ohne Rechtsklick, lesbar; Handy-Kasterl im Ton', async ({ page }) => {
    // r13-fk1 (FK1-E5): on the phone the categories stand in their own sheet, whose list scrolls under its head – not the page; with
    // eight more categories the list is longer than the sheet, so the vertical finger has something to scroll (before: the page)
    const column = await scene(page, '/settings', 8);
    const { editor, slider } = await openInSettings(page, column);
    await expectTouchZiel(toneButton(editor, 'Prüfung'), 44, { name: 'Ton-Knopf (Handy 390)' });
    // the name beside the new button stays readable
    await expectLesbar(editor.getByRole('textbox', { name: 'Name der Kategorie „Prüfung“' }), { name: 'Name (Handy 390)' });
    await expectTouchZiel(slider, 44, { name: 'Regler (Handy 390)' });
    expect((await boxOf(slider)).height, 'Regler 44 px hoch').toBeCloseTo(44, 0);
    const b = await boxOf(slider);
    expect(b.x + b.width, 'Regler im Bild').toBeLessThanOrEqual(390);
    await shot(page, editor.locator('[data-shadefield]').locator('xpath=..'), 'regler-handy.png');
    await fingerAlongAndAcross(page, editor, slider);
    // a tap on field 9 stores 9; „Rückgängig“ goes back to 8
    await slider.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    await cell(editor, 9).tap();
    await expect.poll(() => storedShade(page, A)).toBe(9);
    await expect(previewOf(editor)).toHaveAttribute('data-shadepreview', '9');
    await expect(toast(page)).toContainText('Kategorie „Prüfung“: Stufe 9');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(() => storedShade(page, A)).toBe(8);
    await expect(slider).toHaveAttribute('aria-valuenow', '8');
    // the link: the picture without the right click, readable at 390
    const link = editor.getByRole('button', { name: LINK, exact: true });
    await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await expectTouchZiel(link, 44, { name: 'Link (Handy 390)' });
    await link.tap();
    // r14-bg (E31, N237; L-78: before „gibt Kasterl dieser Spalte“)
    const sentence = editor.locator('[data-labelsintro]').getByText(/^Eine Kategorie gibt Elementen/);
    await expect(sentence).toHaveText('Eine Kategorie gibt Elementen dieser Spalte ein Zeichen, einen Namen und einen eigenen Ton der Spaltenfarbe. Wählen kannst du sie in den Details; den Ton stellst du hier mit dem Regler ein.');
    await expectLesbar(sentence, { name: 'Satz des Bilds (Handy 390)' });
    await expectLesbar(editor.getByRole('button', { name: 'Bild ausblenden', exact: true }), { name: 'Link (Handy 390)' });
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1), 'kein seitliches Scrollen').toBe(true);
    // R13-G20-B1: a name of 24 characters (the most a category takes) reads whole – the name keeps the line beside symbol and
    // tone, ↑ ↓ X stand under it (Esc takes the draft back, nothing is stored)
    const longName = editor.getByRole('textbox', { name: 'Name der Kategorie „Referat“' });
    await longName.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await longName.fill('Seminararbeit Stochastik');
    await expectLesbar(longName, { name: 'langer Name (Handy 390)' });
    const nameBox = await boxOf(longName);
    const upBox = await boxOf(editor.getByRole('button', { name: 'Kategorie „Referat“ nach oben' }));
    expect(upBox.y, '↑ ↓ X unter dem Namen').toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 0.5);
    await shot(page, longName.locator('xpath=ancestor::*[@role="listitem"][1]'), 'regler-handy-langer-name.png');
    await longName.press('Escape');
    await expect(longName).toHaveValue('Referat');
    // the phone's board: the card with A in shade 8
    await gotoReady(page, '/');
    const card = page.locator(SCENE).getByRole('button', { name: /^Statistik-Klausur, Kategorie Prüfung/ }).first();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(card.locator('xpath=ancestor-or-self::*[@data-shade][1]')).toHaveAttribute('data-shade', '8');
  });
});

test.describe('Regler am iPad (Touch 820)', { tag: ['@ipad', '@spalten', '@faecher'] }, () => {
  test('Spalten-Manager: waagrechter Zug wählt ohne Scrollen, senkrechter scrollt; 44 px; Bild lesbar ohne Rechtsklick', async ({ page }) => {
    const column = await scene(page, '/settings');
    const { editor, slider } = await openInSettings(page, column);
    await expectTouchZiel(toneButton(editor, 'Prüfung'), 44, { name: 'Ton-Knopf (iPad 820)' });
    await expectTouchZiel(slider, 44, { name: 'Regler (iPad 820)' });
    await fingerAlongAndAcross(page, editor, slider);
    const link = editor.getByRole('button', { name: LINK, exact: true });
    await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await link.tap();
    // r14-bg (E31, N237; L-78: before „gibt Kasterl“)
    const sentence = editor.locator('[data-labelsintro]').getByText(/^Eine Kategorie gibt Elementen/);
    await expect(sentence).not.toContainText('Rechtsklick');
    await expectLesbar(sentence, { name: 'Satz des Bilds (iPad 820)' });
  });

  test('Board-Fenster: Feld 9 antippen → Vorschau, Stufe und Kasterl 9; ein waagrechter Zug lässt das Fenster stehen', async ({ page }) => {
    const column = await scene(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    await slotsButton(page, column).tap();
    const dialog = dialogOf(page);
    await expect(dialog).toBeVisible();
    await toneButton(dialog, 'Prüfung').tap();
    const slider = sliderOf(dialog, 'Prüfung');
    await expect(slider).toBeVisible();
    await slider.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    await page.waitForTimeout(400);
    await expectTouchZiel(slider, 44, { name: 'Regler im Fenster (iPad 820)' });
    await cell(dialog, 9).tap();
    await expect(previewOf(dialog)).toHaveAttribute('data-shadepreview', '9');
    await expect.poll(() => storedShade(page, A)).toBe(9);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '9');
    await page.waitForTimeout(300);
    const before = { dialog: await boxOf(dialog), scroll: await scrollState(page, '[data-shadefield]') };
    await touchDrag(page, await centerOf(cell(dialog, 9)), await centerOf(cell(dialog, 3)), { steps: 20 });
    await expect.poll(() => storedShade(page, A)).toBe(3);
    await page.waitForTimeout(300);
    const d = await boxOf(dialog);
    expect(Math.abs(d.y - before.dialog.y), 'Fenster bleibt').toBeLessThanOrEqual(0.5);
    expect(await scrollState(page, '[data-shadefield]'), 'nichts scrollt').toEqual(before.scroll);
    await shot(page, dialog.locator('[data-shadefield]'), 'regler-ipad.png');
  });
});
