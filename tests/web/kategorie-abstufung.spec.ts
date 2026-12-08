// Abstufung je Kategorie (Paket r13-g19; Auftrag runde13-los-m, Paket G19; Robin N091 V399 „standardmäßig eine abstufung wählbar …
// standard farbton ohne etikette bleibt so … im nachhinein änderbar pro etikette“, N096 V413 „Regler Stufe 1–10“). Geprüft im
// Browser, Maus 1440 × 900, dazu Handy 390 × 844 und iPad hoch 820 × 1180 (Touch):
// - Ein Kasterl mit Kategorie trägt die ganze Fläche im Ton ihrer Stufe (`data-shade` = Stufe), eines ohne Kategorie 0 mit dem
//   unveränderten Ton ohne Kategorie (liteSoft/deepSoft aus src/ui/theme/tokens.ts gelesen); zwei Kategorien einer Spalte haben
//   verschiedene Töne; dasselbe Element hat in Board, Kalender-Block und Ablage-Chip dieselbe Fläche (hell und dunkel).
// - Stufe ändern (Store-Aktion updateLabel über window.__appLabelShade, seit G20 nur bei eingeschalteter Messung `?hud=1`; der
//   Regler selbst: kategorie-regler.spec.ts) ändert den Ton, „Rückgängig“
//   stellt ihn her; Render-Probe: nur die Kasterl mit dieser Kategorie rendern (CardView = ihre Zahl > 0, die übrigen 0).
// - Eine neue Kategorie speichert die nächste Vorgabestufe; Löschen einer Kategorie ändert 0 andere Töne (die späteren behalten
//   ihre Vorgabe, G19-E3).
// - Die Kategorie-Chips in Details und Detailkarte zeigen vor dem Symbol einen Punkt im Ton ihrer Stufe (G19-E4), die Menüzeile
//   „Kategorie ›“ keinen; am Touch lesbar und ≥ 44 px (tests/web/lesbarkeit.ts).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { expect, gotoReady, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const toast = (page: Page) => page.getByRole('alert');
const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
/** The fill of a board card: its CardView root carries `data-shade`. */
const fillOf = (page: Page, id: string) => cardOf(page, id).locator('[data-shade]').first();

/** Labels of the first column: A stored 7, B and C of an older stand without a shade (defaults 5 and 9 by their creation). */
const A = 'ka-pruefung';
const B = 'ka-abgabe';
const C = 'ka-referat';
/** Items of KW 41 in the first column: two with A (one undated – the tray's chip –, one timed on Wednesday – a block). */
const A_TASK = 'ka-a-task';
const A_BLOCK = 'ka-a-block';
const B_TASK = 'ka-b-task';
const C_TASK = 'ka-c-task';
const PLAIN = 'ka-plain';

type ThemeName = 'deep' | 'lite';
type ColorKey = 'blue' | 'red' | 'violet' | 'green' | 'petrol' | 'pink' | 'indigo' | 'olive';

/** The tones without a category per colour, read from the source (tokens.ts needs react-native, it cannot load here). */
function softTokens(): Record<ThemeName, Record<string, string>> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const out: Record<ThemeName, Record<string, string>> = { deep: {}, lite: {} };
  for (const m of src.matchAll(/^\s+(\w+): \{ deep: '#[0-9a-f]{6}', lite: '#[0-9a-f]{6}', deepSoft: '(#[0-9a-f]{6})', liteSoft: '(#[0-9a-f]{6})'/gm)) {
    out.deep[m[1]] = m[2];
    out.lite[m[1]] = m[3];
  }
  expect(Object.keys(out.lite), 'CATEGORY: 8 colours').toHaveLength(8);
  return out;
}
const SOFT = softTokens();

/** A computed CSS colour as #rrggbb. */
function hexOf(css: string): string {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) throw new Error(`no rgb: ${css}`);
  return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
}
const bg = async (loc: Locator) => {
  // the calendar's block reports an empty computed fill while it settles (Animated web style): its own style carries it
  const { color, what } = await loc.evaluate((el) => ({ color: getComputedStyle(el).backgroundColor || (el as HTMLElement).style.backgroundColor, what: `${el.tagName} ${el.getAttribute('style')?.slice(0, 160)}` }));
  if (!color) throw new Error(`no fill: ${what}`);
  return hexOf(color);
};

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
interface StoredLabel {
  id: string;
  name: string;
  columnId?: string;
  shade?: number;
}
const storedLabels = (page: Page) => readStore<StoredLabel>(page, 'labels');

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

interface Scene {
  first: string;
  firstName: string;
  colorKey: ColorKey;
}

/**
 * Three labels of the first column created one after the other – A with shade 7; B and C without a shade (an older stand: they
 * show the defaults 5 and 9), or with their shades stored (`stored`: every label as G19 creates them) – and five items of KW 41.
 */
async function scene(page: Page, url: string, { stored = false } = {}): Promise<Scene> {
  await gotoReady(page, url);
  const columns = (await readStore<{ id: string; name: string; order: number; colorKey: ColorKey }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const first = columns[0];
  // the app's (anchored) clock: a label created in the app later is created after these
  const at = (await page.evaluate(() => Date.now())) - 60_000;
  const lab = (id: string, name: string, icon: string, k: number, shade?: number) => ({ id, name, icon, columnId: first.id, order: k, createdAt: at + k, updatedAt: at + k, ...(shade ? { shade } : {}) });
  const base = { columnId: first.id, week: W41, createdAt: at, updatedAt: at };
  await putRecords(page, {
    labels: [lab(A, 'Prüfung', 'graduation-cap', 0, 7), lab(B, 'Abgabe', 'flag', 1, stored ? 5 : undefined), lab(C, 'Referat', 'star', 2, stored ? 9 : undefined)],
    items: [
      { ...base, id: A_TASK, title: 'Statistik-Klausur', sortKey: 'a0', labelId: A },
      { ...base, id: A_BLOCK, title: 'Mündliche', sortKey: 'a1', labelId: A, date: '2026-10-07', start: '10:00', end: '11:00' },
      { ...base, id: B_TASK, title: 'Hausübung', sortKey: 'a2', labelId: B },
      { ...base, id: C_TASK, title: 'Vortrag', sortKey: 'a3', labelId: C },
      { ...base, id: PLAIN, title: 'Bibliothek', sortKey: 'a4' },
    ],
  });
  await gotoReady(page, url);
  return { first: first.id, firstName: first.name, colorKey: first.colorKey };
}

/** The shade and the fill of each of the scene's board cards (brought on screen first). */
async function boardTones(page: Page): Promise<Record<string, { shade: string | null; fill: string }>> {
  const out: Record<string, { shade: string | null; fill: string }> = {};
  for (const id of [A_TASK, A_BLOCK, B_TASK, C_TASK, PLAIN]) {
    const f = fillOf(page, id);
    await f.scrollIntoViewIfNeeded();
    out[id] = { shade: await f.getAttribute('data-shade'), fill: await bg(f) };
  }
  return out;
}

const setShade = (page: Page, labelId: string, shade: number) =>
  page.evaluate(({ id, s }) => (window as unknown as { __appLabelShade: { set(id: string, s: number): Promise<boolean> } }).__appLabelShade.set(id, s), { id: labelId, s: shade });

test.describe('Abstufung je Kategorie: Board, Kalender, Ändern (Maus 1440)', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  for (const theme of ['lite', 'deep'] as const) {
    test(`${theme}: Kasterl mit Kategorie im Ton ihrer Stufe, ohne Kategorie 0 und unverändert; zwei Kategorien verschieden; Board, Block und Ablage-Chip gleich`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme === 'deep' ? 'dark' : 'light' });
      const { colorKey } = await scene(page, '/');
      const tones = await boardTones(page);
      expect(Object.fromEntries(Object.entries(tones).map(([id, t]) => [id, t.shade]))).toEqual({ [A_TASK]: '7', [A_BLOCK]: '7', [B_TASK]: '5', [C_TASK]: '9', [PLAIN]: '0' });
      // without a category: exactly the tone after KF1 (categorySoft)
      expect(tones[PLAIN].fill, 'ohne Kategorie = categorySoft').toBe(SOFT[theme][colorKey]);
      // one category, one tone; three categories of the column, three tones, none the base
      expect(tones[A_BLOCK].fill).toBe(tones[A_TASK].fill);
      expect(new Set([tones[A_TASK].fill, tones[B_TASK].fill, tones[C_TASK].fill, tones[PLAIN].fill]).size).toBe(4);
      // the calendar: the timed one as a block, the undated one as the tray's chip – the same fill as on the board
      await gotoReady(page, '/calendar');
      await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
      const block = page.locator(`${CUR} [data-itemid="${A_BLOCK}"]`);
      await expect(block).toBeVisible();
      await expect(block).toHaveAttribute('data-shade', '7');
      expect(await bg(block), 'Block = Board').toBe(tones[A_TASK].fill);
      const chip = page.locator(`${SCENE} [data-itemid="${A_TASK}"][data-shade]`).filter({ visible: true }).first();
      await expect(chip).toHaveAttribute('data-shade', '7');
      expect(await bg(chip), 'Ablage-Chip = Board').toBe(tones[A_TASK].fill);
      const plainChip = page.locator(`${SCENE} [data-itemid="${PLAIN}"][data-shade]`).filter({ visible: true }).first();
      await expect(plainChip).toHaveAttribute('data-shade', '0');
      expect(await bg(plainChip), 'Ablage-Chip ohne Kategorie = categorySoft').toBe(SOFT[theme][colorKey]);
      const b = await block.boundingBox();
      await page.screenshot({ path: test.info().outputPath(`kalender-${theme}.png`), clip: { x: Math.max(0, b!.x - 200), y: Math.max(0, b!.y - 40), width: 520, height: 140 } });
    });
  }

  test('Stufe ändern ändert den Ton, Rückgängig stellt ihn her; Render-Probe: nur die Kasterl mit A rendern (B 0, A > 0)', async ({ page }) => {
    await scene(page, '/?hud=1', { stored: true });
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    const before = await boardTones(page);
    const mountedA = await page.locator(`${SCENE} [data-shade] [data-label="${A}"]`).count();
    const mountedB = await page.locator(`${SCENE} [data-shade] [data-label="${B}"]`).count();
    expect(mountedA, 'Kasterl mit A montiert').toBeGreaterThan(0);
    expect(mountedB, 'Kasterl mit B montiert').toBeGreaterThan(0);
    const windowStart = (label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
    const windowStop = () => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
    expect(await windowStart('g19-shade')).toBe(true);
    expect(await setShade(page, A, 3)).toBe(true);
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '3');
    await page.waitForTimeout(300);
    const renders = await windowStop();
    test.info().annotations.push({ type: 'renders-shade', description: JSON.stringify(renders) });
    // every card with A renders (> 0), no other: the count of CardView renders is the number of A's mounted cards
    expect(renders.CardView ?? 0, 'CardView-Renders = Kasterl mit A').toBe(mountedA);
    await expect(toast(page)).toContainText('Kategorie „Prüfung“: Stufe 3');
    const changed = await boardTones(page);
    expect(changed[A_TASK].fill, 'A hat einen neuen Ton').not.toBe(before[A_TASK].fill);
    for (const id of [B_TASK, C_TASK, PLAIN]) expect(changed[id], `${id} unverändert`).toEqual(before[id]);
    // undo: the old tone, also stored
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(fillOf(page, A_TASK)).toHaveAttribute('data-shade', '7');
    expect(await boardTones(page)).toEqual(before);
    await expect.poll(async () => (await storedLabels(page)).find((l) => l.id === A)?.shade).toBe(7);
  });

  test('eine neue Kategorie speichert die nächste Vorgabestufe; Löschen einer Kategorie ändert 0 andere Töne', async ({ page }) => {
    const { first, firstName } = await scene(page, '/');
    const before = await boardTones(page);
    // r13-gk3 (SPEZ N187 §3.3, L-78): „Spalten bearbeiten“ is a row of the menu „Ansicht“, „Fertig“ ends it (before: „Bearbeiten“)
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // r13-fk1 (FK1-E1, FK1-E2): the categories' half of the row and their own window (before: „Fächer und Kategorien“)
    await page.locator(SCENE).getByRole('button', { name: `Kategorien von „${firstName}“ bearbeiten`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /^Kategorien · / });
    // A bears 7, B and C show 5 and 9: the next default is 3
    await dialog.getByRole('button', { name: 'Kategorie anlegen' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Name der Kategorie „Neue Kategorie“' })).toBeFocused();
    await page.keyboard.type('Projekt');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedLabels(page)).find((l) => l.name === 'Projekt' && l.columnId === first)?.shade).toBe(3);
    // removing B (one card carries it): only that card loses its tone; C keeps its 9, now stored
    await dialog.getByRole('button', { name: 'Kategorie „Abgabe“ löschen' }).click();
    await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
    // r14-bg (E31, N237; L-78: before „1 Kasterl“)
    await expect(toast(page)).toContainText('Kategorie „Abgabe“ gelöscht · 1 Element ohne Kategorie');
    await expect.poll(async () => (await storedLabels(page)).find((l) => l.id === C)?.shade).toBe(9);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const after = await boardTones(page);
    expect(after[B_TASK], 'B-Kasterl ohne Kategorie').toEqual(before[PLAIN]);
    const others = [A_TASK, A_BLOCK, C_TASK, PLAIN].filter((id) => after[id].fill !== before[id].fill || after[id].shade !== before[id].shade);
    expect(others, 'andere Töne geändert').toEqual([]);
  });

  // r14-kg1 (ME13 form E; Robin N319 „das Farbige gefällt auf gar keinen Fall“, N321; L-78): the dot before the symbol (G19-E4) is
  // replaced by the small tile – the category's tone as its face, the symbol in it; „Ohne“ has no sign; the chip itself stays uncoloured
  test('Kategorie-Chips in den Details: Zeichenfeld im Ton der Stufe mit dem Symbol darin („Ohne“ ohne Zeichen); die Menüzeile „Kategorie ›“ ohne Punkt', async ({ page }) => {
    await scene(page, '/');
    const tones = await boardTones(page);
    await gotoReady(page, `/?item=${PLAIN}`);
    const group = details(page).getByRole('group', { name: 'Kategorie' });
    await expect(group).toBeVisible();
    const tileOf = (name: string) => group.getByRole('button', { name: `Kategorie: ${name}` }).locator('[data-shadetile]');
    await expect(tileOf('ohne'), '„Ohne“ ohne Zeichen').toHaveCount(0);
    for (const [name, shade, fill] of [
      ['Prüfung', '7', tones[A_TASK].fill],
      ['Abgabe', '5', tones[B_TASK].fill],
      ['Referat', '9', tones[C_TASK].fill],
    ] as const) {
      await expect(tileOf(name)).toHaveAttribute('data-shadetile', shade);
      expect(await bg(tileOf(name)), `${name}: Feld im Ton`).toBe(fill);
      const box = (await tileOf(name).boundingBox())!;
      expect([Math.round(box.width), Math.round(box.height)], `${name}: 18 px`).toEqual([18, 18]);
      // the symbol inside the tile
      const glyph = (await tileOf(name).locator('svg').first().boundingBox())!;
      expect(glyph.x >= box.x && glyph.x + glyph.width <= box.x + box.width + 0.5, `${name}: Symbol im Feld`).toBe(true);
    }
    const chip = group.getByRole('button', { name: 'Kategorie: Prüfung' });
    // the chip's own face is not the category's tone (nothing coloured besides the tile)
    expect(await bg(chip.locator('xpath=./*[1]')), 'Knopf nicht farbig').not.toBe(tones[A_TASK].fill);
    const g = await group.boundingBox();
    await page.screenshot({ path: test.info().outputPath('details-chips.png'), clip: { x: g!.x - 6, y: g!.y - 6, width: g!.width + 12, height: g!.height + 12 } });
    // the item's menu: „Kategorie ›“ without a dot
    await (await onScreen(cardOf(page, PLAIN), { inset: { top: 120, bottom: 120 } })).click({ button: 'right' });
    const row = page.getByRole('menuitem', { name: /^Kategorie/ }).first();
    await expect(row).toBeVisible();
    await expect(row.locator('[data-shadedot], [data-shadetile]')).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
});

/** The details' chips at the touch: the tile changes the chips (r14-kg1; before: the dot) – readable, ≥ 44 px (tests/web/lesbarkeit.ts). */
async function touchChips(page: Page, url: string): Promise<void> {
  const group = page.getByRole('group', { name: 'Kategorie' }).filter({ visible: true }).first();
  await expect(group).toBeVisible();
  for (const name of ['ohne', 'Prüfung', 'Abgabe', 'Referat']) {
    const chip = group.getByRole('button', { name: `Kategorie: ${name}` });
    await expect(chip.locator('[data-shadetile]')).toHaveCount(name === 'ohne' ? 0 : 1);
    await expectTouchZiel(chip, 44, { name: `Chip ${name} (${url})` });
    await expectLesbar(chip.getByText(name === 'ohne' ? 'Ohne' : name, { exact: true }), {
      name: `Chip ${name}`,
      ausnahme: { pruefung: 'breite', grund: 'ein Chip-Name ist ein Wort auf einer Zeile (bricht nie um); seine Breite ist die des Worts' },
    });
  }
}

test.describe('Abstufung je Kategorie am Handy (Touch 390)', { tag: ['@mobile', '@handy', '@details'] }, () => {
  test('Handy-Kasterl im Ton der Stufe, ohne Kategorie unverändert; Chips der Details-Seite mit Zeichenfeld, lesbar, ≥ 44 px', async ({ page }) => {
    const { colorKey } = await scene(page, '/');
    const card = page.locator(SCENE).getByRole('button', { name: /^Statistik-Klausur, Kategorie Prüfung/ }).first();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    const fill = card.locator('xpath=ancestor-or-self::*[@data-shade][1]');
    await expect(fill).toHaveAttribute('data-shade', '7');
    const plain = page.locator(SCENE).getByRole('button', { name: /^Bibliothek/ }).first().locator('xpath=ancestor-or-self::*[@data-shade][1]');
    await expect(plain).toHaveAttribute('data-shade', '0');
    expect(await bg(plain), 'ohne Kategorie = categorySoft').toBe(SOFT.lite[colorKey]);
    expect(await bg(fill), 'Stufe 7 ≠ Ton ohne Kategorie').not.toBe(SOFT.lite[colorKey]);
    const b = await card.boundingBox();
    await page.screenshot({ path: test.info().outputPath('handy-kasterl.png'), clip: { x: 0, y: Math.max(0, b!.y - 8), width: 390, height: b!.height + 16 } });
    await gotoReady(page, `/item/${PLAIN}`);
    await touchChips(page, 'Handy 390');
  });
});

test.describe('Abstufung je Kategorie am iPad (Touch 820)', { tag: ['@ipad', '@details'] }, () => {
  test('Chips der Details mit Zeichenfeld: lesbar, ≥ 44 px', async ({ page }) => {
    await scene(page, '/');
    await gotoReady(page, `/?item=${PLAIN}`);
    await touchChips(page, 'iPad 820');
  });
});
