// r12c/p15b (Auftrag runde12-los-c, Paket 15b „Dokument-Kern“, Anf. 9): the document in the details over the new core –
// - written in the details, the item deleted: the toast names the document that stays in the library, undo hangs it on again;
// - typed, Esc at once, reload: the text is all there (Esc never discards, C-E14 (c));
// - pasting 210 kB is refused, the text stays as it was (C-E14 (d), DOCUMENT_SIZE 200 kB);
// - a paragraph deleted, blur, Strg+Z: the paragraph is back (one undo entry per editing session, Konzept §15 „Versionen über das
//   Undo-Log“); since r13-u1 (U-E1) the blur is a click away that also reads, a click into the read text writes again;
// - a document created by typing, taken back by Strg+Z: the field empties, typing again creates a new one (P15B-B3); an undo
//   right after the redo, while the read card is still prepared, ends in the empty field too (P15B-B9);
//   r13-g10 (G10-E3, Robin V411 „Ein Feld, Umschalter weg“): the details read at rest – an item without a document shows the
//   empty area (a click writes), and so does a document taken back; the read card prepared off-stage is now the one of the
//   writing just left (Esc: the field stays until the card has its content) – an undo in that window ends in the empty area;
// - the route /doc/<id> at 390 px: the page variant with the details' title pattern (rename by click), a seed note, back.
// Console errors fail every case (fixtures.ts).

import type { Page } from '@playwright/test';

import { expect, expectAddress, gotoReady, test } from './fixtures';
import { expectFieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`);
const docField = (page: Page) => details(page).getByRole('textbox', { name: 'Dokument' });

/** Ids of items in the database that have no document yet (the seed links one in ten). */
async function itemsWithoutDocument(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'item_documents'], 'readonly');
          const items = tx.objectStore('items').getAll();
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
            resolve((items.result as { id: string }[]).map((i) => i.id).filter((id) => /^it-4-/.test(id) && !linked.has(id)));
            db.close();
          };
        };
      }),
  );
}

/** Text of the first document of an item in the database ('' = none). */
async function storedDocument(page: Page, itemId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['item_documents', 'documents'], 'readonly');
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const link = (links.result as { itemId: string; documentId: string; sort: number }[]).filter((l) => l.itemId === id).sort((a, b) => a.sort - b.sort)[0];
            if (!link) {
              db.close();
              resolve('');
              return;
            }
            const get = db.transaction('documents', 'readonly').objectStore('documents').get(link.documentId);
            get.onsuccess = () => {
              resolve((get.result as { markdown?: string } | undefined)?.markdown ?? '');
              db.close();
            };
          };
        };
      }),
    itemId,
  );
}

/** The empty area of the details' document (no text yet): a click writes (r13-g10, G10-E3). */
const emptyArea = (page: Page) => details(page).locator('[data-emptyread]');

/**
 * Opens the details of an item without a document over the address and writes: r13-g10 – the section reads at rest (the empty
 * area), a click on it gives the field.
 */
async function openFreshItem(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const [id] = await itemsWithoutDocument(page);
  expect(id, 'ein Element ohne Dokument in der aktuellen Woche').toBeTruthy();
  await gotoReady(page, `/?item=${id}`);
  await emptyArea(page).click();
  await expect(docField(page)).toBeFocused();
  return id;
}

test.describe('r12c/p15b: Dokument-Kern in den Details @desktop', { tag: ['@dokument', '@details'] }, () => {
  test('written in the details, item deleted: the toast names the document in the library, undo hangs it on again', async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('# Notiz aus dem Test');
    await expect.poll(() => storedDocument(page, id)).toBe('# Notiz aus dem Test');
    await details(page).getByRole('button', { name: 'Element löschen' }).click();
    // r14-ru (E30; Robin N237, L-78): the bin deletes at once (überholt: fs8 „asks first, its question … names Editor & Dateien“);
    // the toast names where the document stays (r14-ze: „unter „Markdown““, Robin N315; before „Markdown-Editor“, N187)
    await expect(page.getByRole('alert')).toContainText('Element gelöscht · 1 Dokument bleibt unter „Markdown“');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(details(page)).toHaveCount(0);
    expect(await storedDocument(page, id)).toBe(''); // the link is gone, the document stays
    await page.keyboard.press('Control+z');
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`).first()).toBeAttached();
    await expect.poll(() => storedDocument(page, id)).toBe('# Notiz aus dem Test');
    await gotoReady(page, `/?item=${id}`);
    // r12c/p16b1: the chip repeats the title taken from the first line – the text is looked for in the editor
    await expect(details(page).locator('[data-docstate]').getByText('Notiz aus dem Test')).toBeVisible();
  });

  test('typed, Esc at once, reload: the text is all there (Esc saves, never discards)', { tag: '@smoke' }, async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('Erste Zeile\nZweite Zeile');
    await page.keyboard.press('Escape');
    // Esc ends the writing: the editor reads, the details stay open (the next Esc closes them)
    await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await expect(details(page)).toHaveCount(1);
    await page.reload();
    await expect.poll(() => storedDocument(page, id)).toBe('Erste Zeile\nZweite Zeile');
    await expect(details(page).getByText('Zweite Zeile')).toBeVisible();
  });

  test('pasting 210 kB is refused: toast, the text stays as it was', async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('bleibt');
    await expect.poll(() => storedDocument(page, id)).toBe('bleibt');
    await page.keyboard.insertText('x'.repeat(210_000));
    await expect(page.getByRole('alert')).toContainText('Dokument zu groß (höchstens 200 kB)');
    await expectFieldValue(docField(page), 'bleibt');
    await page.waitForTimeout(700); // past the autosave
    expect(await storedDocument(page, id)).toBe('bleibt');
  });

  test('a paragraph deleted, blur, Strg+Z: the paragraph is back (one entry per editing session)', async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('Absatz eins\n\nAbsatz zwei');
    await expect.poll(() => storedDocument(page, id)).toBe('Absatz eins\n\nAbsatz zwei');
    // blur: the session ends (entry „Dokument angelegt“); a new session deletes the second paragraph. Since r13-u1 (U-E1) a click
    // away also turns to reading, and a click into the read text writes again. r13-g9: the click away goes on the heading „Woche“
    // (the heading „Kurznotiz“ is gone; the note itself now starts writing)
    await details(page).getByText('WOCHE', { exact: true }).click();
    await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await details(page).locator('[data-readcard="shown"]').getByText('Absatz zwei').click();
    await expect(docField(page)).toBeFocused();
    await docField(page).fill('Absatz eins');
    await expect.poll(() => storedDocument(page, id)).toBe('Absatz eins');
    await details(page).getByText('WOCHE', { exact: true }).click();
    await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Text bearbeitet: Absatz eins');
    await expect.poll(() => storedDocument(page, id)).toBe('Absatz eins\n\nAbsatz zwei');
    await expect(details(page).locator('[data-readcard="shown"]')).toContainText('Absatz zwei');
  });

  test('a new document taken back (blur, Strg+Z): the field empties, typing again creates one that survives a reload (P15B-B3)', async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('Erster Text');
    await expect.poll(() => storedDocument(page, id)).toBe('Erster Text');
    // a click away saves and reads (r13-u1, U-E1)
    await details(page).getByText('WOCHE', { exact: true }).click();
    await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Dokument angelegt');
    await expect.poll(() => storedDocument(page, id)).toBe('');
    // r13-g10 (G10-E3): no document again – the empty area, a click writes
    await expect(emptyArea(page)).toContainText('Noch kein Dokument');
    await emptyArea(page).click();
    await expect(docField(page)).toBeFocused();
    await expectFieldValue(docField(page), '');
    await page.keyboard.type('Zweiter Text');
    await expect.poll(() => storedDocument(page, id)).toBe('Zweiter Text');
    await expect(page.getByText('Dokument wurde inzwischen gelöscht', { exact: false })).toHaveCount(0);
    await page.reload();
    // since r12c/p16b1 the title stands twice: as the chip in the tab list and as the text in the active tab panel
    await expect(details(page).getByRole('tabpanel', { name: 'Dokument: Zweiter Text' }).getByText('Zweiter Text')).toBeVisible();
    await expect(details(page).getByRole('tablist', { name: 'Dokumente' }).getByText('Zweiter Text')).toBeVisible();
    expect(await storedDocument(page, id)).toBe('Zweiter Text');
  });

  test('undo while the read card is still prepared: the empty area, never a card of the gone text (P15B-B9; r13-g10)', async ({ page }) => {
    const id = await openFreshItem(page);
    await docField(page).click();
    await page.keyboard.type('Erster Text');
    await expect.poll(() => storedDocument(page, id)).toBe('Erster Text');
    // r13-g10: Esc leaves the writing – the field stays until the read card, prepared off-stage (web parses late), has its content.
    // The undo of the new document comes exactly in that window – dispatched by the page itself the moment the card mounts, so the
    // window does not depend on the test's round trip (the shortcut hook listens on window, a key event on the document reaches
    // it). Before r13-g10 the window was the read card of a redone document (Strg+Z, Strg+Y while writing in the empty field);
    // one field reads at rest, so the redo reads at once and no card is prepared there.
    const undoWhilePreparing = page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
          if (!panel) return resolve(false);
          const preparing = () => [...(panel.querySelector('[data-docstate]')?.children ?? [])].some((c) => c.getAttribute('aria-hidden') === 'true');
          const observer = new MutationObserver(() => {
            if (!preparing()) return;
            observer.disconnect();
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
            resolve(true);
          });
          observer.observe(panel, { subtree: true, childList: true, attributes: true });
          setTimeout(() => {
            observer.disconnect();
            resolve(false);
          }, 5000);
        }),
    );
    await page.keyboard.press('Escape');
    expect(await undoWhilePreparing, 'the read card of the left writing is prepared off-stage').toBe(true);
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Dokument angelegt');
    // before P15B-B9's fix a late report of that card finished it with the gone text; now: the empty area of no document
    await page.waitForTimeout(500);
    await expect(details(page).locator('[data-docstate]').first()).toHaveAttribute('data-docstate', 'read');
    await expect(emptyArea(page)).toContainText('Noch kein Dokument');
    await expect(details(page).locator('[data-readcard]')).toHaveCount(0);
    await expect(docField(page)).toHaveCount(0);
    expect(await storedDocument(page, id)).toBe('');
  });
});

test.describe('r12c/p15b: Dokument als Vollbild-Route @desktop', { tag: ['@dokument', '@navigation'] }, () => {
  test('/doc/<id> at 390 px: the page with title and text of a seed note; back leads to the board', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // the route alone (no view below it on a direct load): waits for its own title, not for the board
    await gotoReady(page, '/');
    await page.goto('/doc/note-01');
    // the title pattern of the details (P15B-B7): a quiet title (here derived from the text) that a click edits
    const title = page.getByRole('button', { name: 'Titel ändern: Milch, Brot, Kaffee' });
    await expect(title).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('NOTIZ', { exact: true })).toBeVisible(); // the eyebrow writes its label in capitals
    await expect(page.getByText('Milch, Brot, Kaffee').last()).toBeVisible();
    // nothing wider than the phone
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await title.click();
    const field = page.getByRole('textbox', { name: 'Titel', exact: true });
    await expect(field).toHaveAttribute('placeholder', 'Milch, Brot, Kaffee');
    await page.keyboard.type('Einkauf');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Titel ändern: Einkauf' })).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).click();
    await expectAddress(page, '/');
    // an unknown id: a short empty state instead of an error
    await page.goto('/doc/gibt-es-nicht');
    await expect(page.getByText('Dokument nicht gefunden – vielleicht gelöscht.')).toBeVisible();
  });
});
