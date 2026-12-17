// Import „Zusammenführen“ lässt nichts still aus (r14-wn2, Auftrag runde14-1.1-web-nacharbeit Paket WN2 requirement 1; R14-WSCH-B3,
// the case of the web session: the demo data of 1.0.10 at a fresh Pi address, 12 of 182 items left out, only the toast said
// „14 ausgelassen“). A device with the default columns and time ranges imports the demo data (public/werbung/daten.json, unchanged
// since 1.0.10) as a JSON backup: before the import the summary names both time ranges that overlap one here and where their
// items go – for „Zusammenführen“ and „Als Kopie“, not for „Ersetzen“ –, readable at 820 and 390 px with a touch target of 44 px;
// after it every item of the file is in the database and the toast counts the ones in another range, nothing „ausgelassen“.
// Core: tests/unit/importRanges.test.ts; Robin's whole data path: tests/datenweg/.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const DEMO = readFileSync(join(__dirname, '..', '..', 'public', 'werbung', 'daten.json'));
const DEMO_IDS = (JSON.parse(DEMO.toString('utf8')) as { items: { id: string }[] }).items.map((i) => i.id);

const FIT = [
  'Zeitbereich „Nachmittag“ 13:00–17:00 überschneidet sich mit „Nachmittagsschicht“ 13:00–17:00: 6 Elemente kommen in „Nachmittagsschicht“',
  'Zeitbereich „Abend“ 18:00–21:00 überschneidet sich mit „Abendaktivität“ 18:00–22:00: 6 Elemente kommen in „Abendaktivität“',
];

/** A device like a fresh one: the four default columns, the three default time ranges, no items. */
async function freshDevice(page: Page): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=1&cols=4&perCell=0');
  await gotoReady(page, '/settings');
}

async function pickDemo(page: Page): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
  await chooser.setFiles({ name: 'sicherung-1.0.10.json', mimeType: 'application/json', buffer: DEMO });
}

/** The item ids in the app's IndexedDB (what the import wrote, not what the screen shows). */
function storedItemIds(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('boardy');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const keys = open.result.transaction('items').objectStore('items').getAllKeys();
          keys.onsuccess = () => {
            resolve(keys.result as string[]);
            open.result.close();
          };
          keys.onerror = () => reject(keys.error);
        };
      }),
  );
}

const PROJECTS = [
  { project: 'desktop', tag: '@desktop', touch: false },
  { project: 'ipad', tag: '@ipad', touch: true },
  { project: 'mobile', tag: '@mobile', touch: true },
] as const;

for (const { project, tag, touch } of PROJECTS) {
  test.describe(`Import ohne stilles Auslassen · ${project}`, { tag: [tag, '@einstellungen'] }, () => {
    test('„Zusammenführen“ nennt vorher die Zeitbereiche, die nicht passen, und wohin ihre Elemente kommen; danach sind alle da', async ({ page }) => {
      test.setTimeout(90_000);
      await freshDevice(page);
      await pickDemo(page);
      const block = page.getByTestId('import-summary');
      await expect(block.getByText(/^JSON-Sicherung: 5 Spalten, 182 Elemente, /)).toBeVisible();
      await expect(block.getByRole('button', { name: 'Art des Imports: Zusammenführen' })).toHaveAttribute('aria-pressed', 'true');
      const fit = block.getByTestId('import-fit');
      await expect(fit).toHaveText(FIT);
      if (touch) {
        for (const line of await fit.all()) await expectLesbar(line, { name: 'Hinweis vor dem Import' });
        await expectTouchZiel(block.getByRole('button', { name: 'Importieren', exact: true }), 44, { name: 'Importieren' });
      }
      // a picture for the evidence only (APP_SHOTS): the summary with the notes
      if (process.env.APP_SHOTS) await block.screenshot({ path: `${process.env.APP_SHOTS}/import-hinweis-${project}.png` });
      // „Als Kopie“ names the same; „Ersetzen“ takes the file as it is – nothing to name
      await block.getByRole('button', { name: 'Art des Imports: Als Kopie' }).click();
      await expect(fit).toHaveText(FIT);
      await block.getByRole('button', { name: 'Art des Imports: Ersetzen' }).click();
      await expect(block.getByText(/^Der Bestand wird durch die Datei ersetzt/)).toBeVisible();
      await expect(fit).toHaveCount(0);
      await block.getByRole('button', { name: 'Art des Imports: Zusammenführen' }).click();
      await expect(fit).toHaveText(FIT);

      await block.getByRole('button', { name: 'Importieren', exact: true }).click();
      const toast = page.getByText(/^Import · /);
      await expect(toast).toContainText('12 in anderem Zeitbereich');
      await expect(toast).not.toContainText('ausgelassen');
      expect(await storedItemIds(page)).toEqual(expect.arrayContaining(DEMO_IDS));
    });

    // Schluss-Nachbesserung Los 1.1-WN (R14-WN2-B2; Gebrauch: ruhig, ohne Sprünge): switching between two kinds with the same notes
    // keeps them in every frame – the buttons below never jump up and down while the new kind's answer is worked out
    test('Wechsel Zusammenführen → Als Kopie: die Hinweise stehen in jedem Frame (kein Springen)', async ({ page }) => {
      test.setTimeout(90_000);
      await freshDevice(page);
      await pickDemo(page);
      const block = page.getByTestId('import-summary');
      const fit = block.getByTestId('import-fit');
      await expect(fit).toHaveText(FIT);
      // the number of note lines in every frame from the click on (requestAnimationFrame, the frames a person sees)
      await page.evaluate(() => {
        const w = window as unknown as { __fitFrames: number[]; __fitStop: boolean };
        w.__fitFrames = [];
        w.__fitStop = false;
        const tick = () => {
          if (w.__fitStop) return;
          w.__fitFrames.push(document.querySelectorAll('[data-testid="import-fit"]').length);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await block.getByRole('button', { name: 'Art des Imports: Als Kopie' }).click();
      await expect(block.getByRole('button', { name: 'Art des Imports: Als Kopie' })).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(800); // the new kind's answer comes within a few hundred ms; here the state is „nothing moves“
      const frames = await page.evaluate(() => {
        const w = window as unknown as { __fitFrames: number[]; __fitStop: boolean };
        w.__fitStop = true;
        return w.__fitFrames;
      });
      expect(frames.length).toBeGreaterThan(5);
      expect(frames.filter((n) => n !== FIT.length), `Hinweiszeilen je Frame: ${frames.join(' ')}`).toEqual([]);
      await expect(fit).toHaveText(FIT);
    });
  });
}
