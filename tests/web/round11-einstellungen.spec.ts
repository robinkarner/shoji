// Prüfung 11 – Einstellungen und gemeinsame Bedienelemente (Entscheidungen D7, D16, D18; Befunde handy-05, handy-08,
// ipad-hoch-uhrzeit-schliessen-zweimal):
// - Touch: jedes Bedienelement ist selbst ≥ 44 × 44 px (kein hitSlop), nichts ragt am Handy über den Rand.
// - Maus: die Einstellungen bleiben kompakt (Segmente 34, Chips 32) – D7 bläht den Desktop nicht auf.
// - Uhrzeiten wie „730“, „0930“ werden beim Verlassen zu HH:MM; Unlesbares bleibt mit Meldung stehen.
// - „+ Spalte“ heißt immer so; erst die 9. Spalte meldet „Höchstens 8 Spalten“; die neue Spalte ist sofort benennbar.
// - Esc schließt nur die oberste Ebene: Feld (verwerfen) → Rückfrage → Einstellungen.
// - r13-g14 (G14-E5): Board › „Mausrad rastet an Wochen ein“ ist an; „Aus“ steht als Merker view.wheelSnap in der Flag-Ablage
//   (kein Feld in Settings) und bleibt nach dem Neuladen aus. Was das Board dann tut, prüft tests/web/r13-g14.spec.ts.
// Touch-Tipps über locator.tap() (CDP-Touch mit den Kompatibilitäts-Mausereignissen des Browsers danach).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, expectAddress, gotoReady, test } from './fixtures';

interface Rect {
  label: string;
  left: number;
  right: number;
  width: number;
  height: number;
}

/** Alle sichtbaren Bedienelemente (Tasten, Eingaben) mit Rechteck. */
async function controls(page: Page): Promise<{ innerWidth: number; scrollWidth: number; rects: Rect[] }> {
  return page.evaluate(() => {
    const rects: Rect[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[role="button"],[role="checkbox"],input,textarea')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || (el as HTMLInputElement).value || el.innerText || el.tagName;
      rects.push({ label: label.slice(0, 40), left: r.left, right: r.right, width: r.width, height: r.height });
    }
    return { innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, rects };
  });
}

async function expectTouchTargets(page: Page) {
  const { innerWidth, scrollWidth, rects } = await controls(page);
  expect(rects.length, 'Bedienelemente gefunden').toBeGreaterThan(40);
  expect(scrollWidth, 'keine waagrechte Überbreite').toBeLessThanOrEqual(innerWidth);
  const outside = rects.filter((r) => r.left < -0.5 || r.right > innerWidth + 0.5).map((r) => `${r.label} ${Math.round(r.left)}–${Math.round(r.right)}`);
  expect(outside, 'nichts ragt über den Rand').toEqual([]);
  const small = rects.filter((r) => r.width < 43.5 || r.height < 43.5).map((r) => `${r.label} ${Math.round(r.width)}×${Math.round(r.height)}`);
  expect(small, 'Touch-Ziele ≥ 44 × 44 (D7)').toEqual([]);
}

/** r13-g14: a key of the flag store (IndexedDB „boardy“, table settings), read only. */
async function storedFlag(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(k);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { value?: string } | undefined)?.value);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

const rangeName = (page: Page, nth = 0) => page.getByRole('textbox', { name: 'Name des Zeitbereichs' }).nth(nth);
const rangeField = (page: Page, range: string, which: 'Von' | 'Bis') => page.getByRole('textbox', { name: `${range}: ${which}`, exact: true });
const columnNames = (page: Page) => page.getByRole('textbox', { name: 'Spaltenname' });

/** Wert eintippen (alles ersetzen) und mit Enter verlassen (einzeilig: Enter gibt den Fokus ab → speichern). */
async function typeAndLeave(field: Locator, text: string, viaTouch: boolean) {
  if (viaTouch) await field.tap();
  else await field.click();
  // RN-Web markiert den Text erst ~20 ms nach dem Fokus (selectTextOnFocus im setTimeout): ein sofortiges Tippen
  // verlöre dabei Zeichen – darum den Wert atomar setzen, dann Enter
  await field.fill(text);
  await field.press('Enter');
  await expect(field).not.toBeFocused();
}

test.describe('Einstellungen am Handy (D7, handy-05, handy-08)', { tag: ['@mobile', '@einstellungen', '@handy'] }, () => {
  test('nichts ragt über den Rand, jedes Bedienelement ist mindestens 44 × 44 px', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/settings');
    await expectTouchTargets(page);
  });

  test('Zeitbereiche und Spalten zweizeilig: Zeiten unter dem Namen, Knöpfe unter dem Spaltennamen', async ({ page }) => {
    await gotoReady(page, '/settings');
    const name = await boxOf(rangeName(page));
    const from = await boxOf(rangeField(page, 'Vormittag', 'Von'));
    const to = await boxOf(rangeField(page, 'Vormittag', 'Bis'));
    expect(from.y, 'Von unter dem Namen').toBeGreaterThanOrEqual(name.y + name.height - 1);
    expect(Math.abs(to.y - from.y), 'Von und Bis auf einer Zeile').toBeLessThan(2);
    const col = await boxOf(columnNames(page).first());
    const up = await boxOf(page.getByRole('button', { name: 'Nach oben' }).first());
    expect(up.y, 'Knöpfe unter dem Spaltennamen').toBeGreaterThanOrEqual(col.y + col.height - 1);
    // Sammelrunde Los 1.0.1 (R14-GF17-G3): the count shows the number alone, its accessible name keeps the word
    const count = page.getByLabel(/^\d+ Elemente?$/).first();
    await expect(count).toBeVisible();
    await expect(count).toHaveText(/^\d+$/);
  });

  test('„730“ wird beim Verlassen zu „07:30“ gespeichert', async ({ page }) => {
    await gotoReady(page, '/settings');
    const from = rangeField(page, 'Vormittag', 'Von');
    await from.scrollIntoViewIfNeeded();
    await typeAndLeave(from, '730', true);
    await expect(from).toHaveValue('07:30');
    await expect(page.getByText(/HH:MM/)).toHaveCount(0);
  });

  test('Zeitbereich löschen: „Rückgängig“ im Toast ist 44 × 44 und ein Tipp holt ihn zurück', async ({ page }) => {
    await gotoReady(page, '/settings');
    const remove = page.getByRole('button', { name: 'Zeitbereich Abendaktivität löschen' });
    await remove.scrollIntoViewIfNeeded();
    await remove.tap();
    // r12c/p18 (V068): the range holds items, so it asks first and names how many fall back to their day
    await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).tap();
    await expect(rangeField(page, 'Abendaktivität', 'Von')).toHaveCount(0);
    const undo = page.getByRole('button', { name: 'Rückgängig', exact: true });
    await expect(undo).toBeVisible();
    const box = await boxOf(undo);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    // ohne FAB (Einstellungen): 24 px über dem unteren Rand
    const viewport = page.viewportSize();
    expect(viewport!.height - (box.y + box.height)).toBeLessThan(40);
    await undo.tap();
    await expect(rangeField(page, 'Abendaktivität', 'Von')).toHaveValue('18:00');
  });
});

test.describe('Einstellungen am iPad hoch (Touch)', { tag: ['@tablet', '@einstellungen'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('einzeilige Zeitbereiche und Spalten, alle Bedienelemente ≥ 44 × 44', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expectTouchTargets(page);
    const name = await boxOf(rangeName(page));
    const from = await boxOf(rangeField(page, 'Vormittag', 'Von'));
    expect(Math.abs(from.y + from.height / 2 - (name.y + name.height / 2)), 'Name und Zeiten auf einer Zeile').toBeLessThan(3);
  });

  test('Uhrzeit „0930“ → „09:30“, „9.30“ → „09:30“; „abc“ bleibt mit Meldung stehen und geht nicht verloren', async ({ page }) => {
    await gotoReady(page, '/settings');
    const from = rangeField(page, 'Vormittag', 'Von');
    await from.scrollIntoViewIfNeeded();
    await typeAndLeave(from, '0930', true);
    await expect(from).toHaveValue('09:30');
    const fromAfternoon = rangeField(page, 'Nachmittagsschicht', 'Von');
    await typeAndLeave(fromAfternoon, '13.30', true);
    await expect(fromAfternoon).toHaveValue('13:30');
    await typeAndLeave(from, 'abc', true);
    await expect(from).toHaveValue('abc');
    await expect(page.getByText(/HH:MM/)).toBeVisible();
    // korrigiert: die Meldung geht, gespeichert wird die gelesene Form
    await typeAndLeave(from, '1000', true);
    await expect(from).toHaveValue('10:00');
    await expect(page.getByText(/HH:MM/)).toHaveCount(0);
  });

  // r14-fs (requirement 2, L-78): the segments are named „Darstellung: …“ as in the account menu, „System“ is „wie das Gerät“
  test('Segment-Tipp wirkt sofort: „Dunkel“ ist gewählt, die Zelle ist 44 hoch', async ({ page }) => {
    await gotoReady(page, '/settings');
    const dark = page.getByRole('button', { name: 'Darstellung: Dunkel' });
    expect((await boxOf(dark)).height).toBeGreaterThanOrEqual(44);
    await dark.tap();
    await expect(dark).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Darstellung: wie das Gerät' })).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Einstellungen mit Maus (Desktop)', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('D7 bläht den Desktop nicht auf: Segmente 34, Chips 32, Schließen 40', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/settings');
    expect((await boxOf(page.getByRole('button', { name: 'Darstellung: Hell' }))).height).toBeCloseTo(34, 0); // r14-fs: „Darstellung: …“
    expect((await boxOf(page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }))).height).toBeCloseTo(32, 0); // r13-s5: one import for ZIP, JSON, Markdown
    const close = await boxOf(page.getByRole('button', { name: 'Schließen' }));
    expect(close.width).toBeCloseTo(40, 0);
    expect(close.height).toBeCloseTo(40, 0);
  });

  test('r13-g14: „Mausrad rastet an Wochen ein“ unter Board ist an; „Aus“ wird als Merker gespeichert und bleibt nach dem Neuladen', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByText('Mausrad rastet an Wochen ein', { exact: true })).toBeVisible();
    await expect(page.getByText('Nach dem Scrollen mit dem Mausrad an die nächste Wochengrenze', { exact: true })).toBeVisible();
    const on = page.getByRole('button', { name: 'Mausrad rastet an Wochen ein: An' });
    const off = page.getByRole('button', { name: 'Mausrad rastet an Wochen ein: Aus' });
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    // absent = on; after the first start's test data the device's choice is written again ("1", wheelSnapPref.ts)
    expect([undefined, '1'], 'absent or "1" = on').toContain(await storedFlag(page, 'view.wheelSnap'));
    expect((await boxOf(off)).height).toBeCloseTo(34, 0);
    // under „Board“, after the rows of the board
    expect((await boxOf(off)).y).toBeGreaterThan((await boxOf(page.getByRole('button', { name: /^Standardbreite: 640/ }))).y);
    await off.click();
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => storedFlag(page, 'view.wheelSnap')).toBe('0');
    await gotoReady(page, '/settings');
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    await expect(on).toHaveAttribute('aria-pressed', 'false');
    await on.click();
    await expect.poll(() => storedFlag(page, 'view.wheelSnap')).toBe('1');
  });

  test('D16: „+ Spalte“ bleibt so beschriftet; die 9. Spalte meldet „Höchstens 8 Spalten“', async ({ page }) => {
    await gotoReady(page, '/settings');
    const add = page.getByRole('button', { name: 'Spalte anlegen' });
    await expect(columnNames(page)).toHaveCount(4);
    for (let n = 5; n <= 8; n++) {
      await add.click();
      await expect(columnNames(page)).toHaveCount(n);
      await page.keyboard.press('Enter'); // neue Spalte: Namensfeld hat den Fokus – unverändert verlassen
    }
    // r14-kg2 (ME17, L-78 nach N319): the plus is the app's sign before the word
    await expect(add).toHaveText('Spalte');
    await expect(add.locator('svg').first()).toBeVisible();
    await expect(page.getByText(/Maximal/)).toHaveCount(0);
    await add.click();
    await expect(page.getByText('Höchstens 8 Spalten')).toBeVisible();
    await expect(columnNames(page)).toHaveCount(8);
  });

  test('neue Spalte: Name sofort fokussiert und markiert, Tippen ersetzt „Neue Spalte“', async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Spalte anlegen' }).click();
    const fresh = columnNames(page).nth(4);
    await expect(fresh).toBeFocused();
    await expect(fresh).toHaveValue('Neue Spalte');
    expect(await fresh.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'Neue Spalte'.length]);
    await page.keyboard.type('Lesen');
    await page.keyboard.press('Enter');
    await expect(fresh).toHaveValue('Lesen');
    await expect(fresh).not.toBeFocused();
  });

  test('Esc: erst die Rückfrage (Fokus zurück auf „Alles löschen“), dann die Einstellungen', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expectAddress(page, '/settings');
    const reset = page.getByRole('button', { name: 'Alles löschen' });
    await reset.scrollIntoViewIfNeeded();
    await reset.click();
    await expect(page.getByText('Wirklich alles löschen?')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Wirklich alles löschen?')).toHaveCount(0);
    await expectAddress(page, '/settings');
    await expect(page.getByRole('button', { name: 'Alles löschen' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expectAddress(page, '/');
  });

  test('Esc im Feld verwirft den Entwurf und bleibt in den Einstellungen; das nächste Esc schließt', async ({ page }) => {
    await gotoReady(page, '/settings');
    const name = rangeName(page);
    await name.scrollIntoViewIfNeeded();
    await name.click();
    await name.press('ControlOrMeta+a');
    await name.pressSequentially('Frühstück');
    await page.keyboard.press('Escape');
    await expect(name).toHaveValue('Vormittag');
    await expect(name).not.toBeFocused();
    await expectAddress(page, '/settings');
    // Name blieb gespeichert, wie er war (auch nach einem Neuladen)
    await page.reload();
    await gotoReady(page, '/settings');
    await expect(rangeName(page)).toHaveValue('Vormittag');
    await page.keyboard.press('Escape');
    await expectAddress(page, '/');
  });

  test('Esc bricht die Frage „wohin?“ beim Löschen einer Spalte ab, ohne die Einstellungen zu verlassen', async ({ page }) => {
    await gotoReady(page, '/settings');
    const del = page.getByRole('button', { name: 'Spalte löschen' }).first();
    await del.scrollIntoViewIfNeeded();
    await del.click();
    await expect(page.getByText(/Elemente? — wohin\?/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(/Elemente? — wohin\?/)).toHaveCount(0);
    await expectAddress(page, '/settings');
    await expect(columnNames(page)).toHaveCount(4);
  });
});
