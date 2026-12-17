// Ältere App an gehobener Datenbank (Los 1.1-W Paket W3, Anforderung 1, W3-3; N394
//): an older page never opens, lifts or writes a database a newer version already lifted – on the test build 8087 (no
// service worker), the same code as every web way.
// - (c) the database is at a later data stage (raw IndexedDB, version (DB_VERSION + 1) × 10 with a store the app does not know):
//   the app shows the message with „Neu laden“, and the database keeps its version, its stores and every record – also after
//   „Neu laden“ (there is no newer version on this server, the message stays);
// - (d) a second page lifts the database while the first has a title open: the first saves the title, closes the database and
//   shows the same message; the lift goes through with the saved title, and the first page writes nothing more (pagehide and
//   visibilitychange, the app's last saving points, change nothing);
// - r14-wn3 (RV-W34-3): a write the database refuses (also once more before the close) stands in the message under „Nicht
//   gespeichert“ with the element's title and what changed („: erledigt“, R14-WN3-B2); when everything landed, the block is not
//   there; text typed in a document whose autosave is still pending lands before the close (R14-WN3-B1);
// - 820 px (ipad) and 390 px (mobile): the message readable, „Neu laden“ ≥ 44 px; the block „Nicht gespeichert“ too (r14-wn3).
//   `W3_BILDER=<folder>`: dark cutouts of it.
// The database's name and data stage come from src/core/store/db.ts (scripts/auslieferung.mjs dataFacts).

import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { dataFacts } from '../../scripts/auslieferung.mjs';
import { NEWER_DATA_BODY, NEWER_DATA_HINT, NEWER_DATA_RELOAD, NEWER_DATA_TITLE, NEWER_DATA_UNSAVED_BODY, NEWER_DATA_UNSAVED_TITLE } from '../../src/core/store/newerData';
import { expect, gotoReady, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FACTS = dataFacts(join(__dirname, '..', '..')) as { datenstufe: number; datenbank: string };
/** The native version a later data stage writes (Dexie: version × 10). */
const LATER = (FACTS.datenstufe + 1) * 10;
const BILDER = process.env.W3_BILDER ?? '';
const SCENE = '[data-tabscene="active"]';
const DRAFT = 'Entwurf vor der Hebung';
const DOC_TITLE = 'Probe Hebung';
/** The app's toast for a held write (UNSAVED_TEXT in src/ui/state/appStore.ts; the spec does not load the UI code). */
const UNSAVED_TOAST = 'Nicht gespeichert';

interface Snapshot {
  version: number;
  stores: string[];
  records: Record<string, unknown[]>;
}

/** Every store with every record, read raw (no Dexie); the page must not hold the database open. */
function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(
    (name) =>
      new Promise<Snapshot>((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = [...db.objectStoreNames].sort();
          const records: Record<string, unknown[]> = {};
          const tx = db.transaction(stores, 'readonly');
          for (const s of stores) {
            const all = tx.objectStore(s).getAll();
            all.onsuccess = () => (records[s] = all.result);
          }
          tx.oncomplete = () => {
            db.close();
            resolve({ version: db.version, stores, records });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    FACTS.datenbank,
  );
}

/** A database of a later stage as a newer app would leave it: own items, a store this app does not know. */
function makeLater(page: Page): Promise<void> {
  return page.evaluate(
    ({ name, version }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore('items', { keyPath: 'id' }).put({ id: 'it-zukunft', title: 'Aus der neueren Version', updatedAt: 1 });
          db.createObjectStore('zukunft', { keyPath: 'id' }).put({ id: 'z1', wert: 42 });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      }),
    { name: FACTS.datenbank, version: LATER },
  );
}

/** Lifts the database to the later stage from another page, as a newer version would (waits until the other page closed it). */
function liftFrom(page: Page): Promise<void> {
  return page.evaluate(
    ({ name, version }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => req.result.createObjectStore('zukunft', { keyPath: 'id' });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      }),
    { name: FACTS.datenbank, version: LATER },
  );
}

/** R14-WN3-B1: the text of the document titled `title`, read raw from the database; undefined while it is not stored. */
async function markdownOf(page: Page, title: string): Promise<string | undefined> {
  const docs = (await snapshot(page)).records.documents as { title?: string; markdown?: string }[] | undefined;
  return docs?.find((d) => d.title === title)?.markdown;
}

const message = (page: Page): Locator => page.getByText(NEWER_DATA_TITLE, { exact: true });
const reload = (page: Page): Locator => page.getByRole('button', { name: NEWER_DATA_RELOAD, exact: true });
/** r14-wn3 (RV-W34-3): the block „Nicht gespeichert“ of the message. */
const unsavedBlock = (page: Page): Locator => page.getByRole('alert', { name: NEWER_DATA_UNSAVED_TITLE });

/**
 * r14-wn3: from now on this page's database refuses every write (as a full disk does: QuotaExceededError) – reading stays. Only
 * this page: another page of the origin (the one that lifts) writes as always.
 */
function refuseWrites(page: Page): Promise<void> {
  return page.evaluate(() => {
    const refuse = () => {
      throw new DOMException('Speicher voll (Test r14-wn3)', 'QuotaExceededError');
    };
    for (const name of ['put', 'add', 'delete', 'clear'] as const) (IDBObjectStore.prototype as unknown as Record<string, unknown>)[name] = refuse;
    (IDBCursor.prototype as unknown as Record<string, unknown>).update = refuse;
    (IDBCursor.prototype as unknown as Record<string, unknown>).delete = refuse;
  });
}

/**
 * r14-wn3: ticks an open task while the database refuses the write – the app holds it („Nicht gespeichert“ with „Erneut
 * versuchen“); returns its id and title.
 */
async function heldTick(page: Page): Promise<{ id: string; title: string }> {
  const box = await onScreen(page.locator(`${SCENE} [data-checkfor^="it-"][role="checkbox"][aria-checked="false"]`), { inset: { top: 200, bottom: 220 } });
  const id = (await box.getAttribute('data-checkfor'))!;
  // the title from the device's database: the phone's week has no card with data-itemid and its aria-label
  const title = await page.evaluate(
    (itemId) =>
      new Promise<string>((done, fail) => {
        const open = indexedDB.open('boardy'); // DB_NAME (src/core/store/db.ts), opened without a version: nothing changes
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction('items').objectStore('items').get(itemId);
          get.onsuccess = () => {
            db.close();
            done((get.result as { title: string }).title);
          };
          get.onerror = () => fail(get.error);
        };
      }),
    id,
  );
  await refuseWrites(page);
  await box.click();
  await expect(page.getByRole('alert').filter({ hasText: UNSAVED_TOAST })).toBeVisible({ timeout: 10_000 });
  return { id, title };
}

test.describe('Ältere App an gehobener Datenbank (W3-3)', { tag: ['@desktop', '@sicherung'] }, () => {
  test('Daten einer neueren Version: klare Meldung, Datenbank bleibt in Version und Inhalt', async ({ page }) => {
    await page.goto('/manifest.json'); // same origin, no app: the database of a newer version
    await makeLater(page);
    const before = await snapshot(page);
    expect(before.version).toBe(LATER);

    await page.goto('/');
    await expect(message(page)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(NEWER_DATA_BODY, { exact: true })).toBeVisible();
    await expect(reload(page)).toBeVisible();
    await expect(page.getByText(/KW \d+/)).toHaveCount(0); // the app itself does not start
    expect(await snapshot(page)).toEqual(before);

    // „Neu laden“: this server has no newer version – the message comes again, the database stays as it is
    const loaded = page.waitForEvent('load');
    await reload(page).click();
    await loaded;
    await expect(message(page)).toBeVisible({ timeout: 60_000 });
    await expect(reload(page)).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
  });

  test('andere Seite hebt die Datenbank: offener Titel gespeichert, Datenbank zu, Meldung, nichts mehr geschrieben', async ({ page }) => {
    await gotoReady(page, '/');
    const box = await onScreen(page.locator(`${SCENE} [data-checkfor^="it-"][role="checkbox"][aria-checked="false"]`), { inset: { top: 200, bottom: 220 } });
    const id = (await box.getAttribute('data-checkfor'))!;
    await page.locator(`${SCENE} [data-itemid="${id}"]`).first().click();
    const title = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(title).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(DRAFT); // open, not saved with Enter

    const other = await page.context().newPage();
    await other.goto('/manifest.json');
    await liftFrom(other);
    const lifted = await snapshot(other);
    expect(lifted.version).toBe(LATER);
    expect(lifted.stores).toContain('zukunft');
    const item = (lifted.records.items as { id: string; title: string }[]).find((r) => r.id === id);
    expect(item?.title, 'der offene Titel ist vor dem Schließen gespeichert').toBe(DRAFT);

    await expect(message(page)).toBeVisible({ timeout: 10_000 });
    await expect(reload(page)).toBeVisible();
    // the app's last saving points (leaving the page, going to the background) write nothing into the lifted database
    await page.evaluate(() => {
      window.dispatchEvent(new Event('pagehide'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });
    await page.waitForTimeout(1500); // a write would come within a few hundred ms (no fixed wait for a state: here the state is „nothing happens“)
    expect(await snapshot(other)).toEqual(lifted);
    // r14-wn3 (RV-W34-3): everything landed, so the message names nothing as not saved
    await expect(unsavedBlock(page)).toHaveCount(0);
    await other.close();
  });

  // r14-wn3 (Auftrag runde14-1.1-web-nacharbeit Paket WN3 requirement 1, RV-W34-3): a change the database refused, still refused
  // when the other page lifts it, is not lost without a word – the message names it under „Nicht gespeichert“
  test('andere Seite hebt die Datenbank, ein Schreiben bleibt abgelehnt: die Meldung nennt es unter „Nicht gespeichert“', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, title } = await heldTick(page);

    const other = await page.context().newPage();
    await other.goto('/manifest.json');
    await liftFrom(other);
    const lifted = await snapshot(other);
    expect(lifted.version).toBe(LATER);
    const item = (lifted.records.items as { id: string; done?: boolean }[]).find((r) => r.id === id);
    expect(item?.done ?? false, 'the refused tick is not in the database').toBe(false);

    await expect(message(page)).toBeVisible({ timeout: 15_000 });
    await expect(unsavedBlock(page)).toBeVisible();
    await expect(unsavedBlock(page).getByText(NEWER_DATA_UNSAVED_BODY, { exact: true })).toBeVisible();
    // R14-WN3-B2: the line says what to change again, not only the element
    await expect(unsavedBlock(page).getByText(`· „${title}“: erledigt`, { exact: true })).toBeVisible();
    await expect(reload(page)).toBeVisible();
    await other.close();
  });

  // r14-wn3 Nachbesserung (R14-WN3-B1, Querweg Heben × Dokument): text typed in the document in the last 500 ms (its autosave still
  // pending) while this tab stays visible (two windows side by side) – the lift writes it first, nothing is lost and nothing named
  test('andere Seite hebt die Datenbank, eben im Dokument getippt: der Text landet in der gehobenen Datenbank', async ({ page }) => {
    await page.goto('/dateien');
    await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('n');
    await expect(page.getByRole('textbox', { name: 'Titel', exact: true }).filter({ visible: true }).first()).toBeFocused();
    await page.keyboard.type(DOC_TITLE);
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [data-pane]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Milch Brot');
    // the autosave of the first words landed (the document exists with them); then two words more, and at once the lift
    await expect.poll(() => markdownOf(page, DOC_TITLE), { timeout: 10_000 }).toBe('Milch Brot');
    await page.keyboard.type(' Butter');

    const other = await page.context().newPage();
    await other.goto('/manifest.json');
    await liftFrom(other);
    expect(await markdownOf(other, DOC_TITLE), 'the pending text is written before the close').toBe('Milch Brot Butter');
    await expect(message(page)).toBeVisible({ timeout: 15_000 });
    await expect(unsavedBlock(page)).toHaveCount(0);
    await other.close();
  });

  // Schluss-Nachbesserung Los 1.1-WN (R14-WN3-B5, Querweg Heben × Dokument-Editor): a document text the database refuses, still
  // refused at the lift – its last try after the close (unsavedAfterLift) fails on the closed database while the real editor stays
  // mounted; the message names it, and the page has no unhandled error (the fixture fails the test on any pageerror)
  test('andere Seite hebt die Datenbank, der Dokument-Text bleibt abgelehnt: genannt, ohne Seitenfehler', async ({ page }) => {
    await page.goto('/dateien');
    await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('n');
    await expect(page.getByRole('textbox', { name: 'Titel', exact: true }).filter({ visible: true }).first()).toBeFocused();
    await page.keyboard.type(DOC_TITLE);
    await page.keyboard.press('Enter');
    const pane = page.locator(`${SCENE} [data-pane]`);
    await expect(pane.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Milch Brot');
    await expect.poll(() => markdownOf(page, DOC_TITLE), { timeout: 10_000 }).toBe('Milch Brot');
    await refuseWrites(page);
    await page.keyboard.type(' Käse');
    // the autosave failed: the editor holds the draft („Nicht gespeichert“ with „Erneut versuchen“)
    await expect(pane.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible({ timeout: 10_000 });

    const other = await page.context().newPage();
    await other.goto('/manifest.json');
    await liftFrom(other);
    expect(await markdownOf(other, DOC_TITLE), 'the refused text is not in the database').toBe('Milch Brot');
    await expect(message(page)).toBeVisible({ timeout: 15_000 });
    await expect(unsavedBlock(page).getByText(`· Dokument „${DOC_TITLE}“: Text`, { exact: true })).toBeVisible();
    await page.waitForTimeout(1000); // a read on the closed database fails within a few hundred ms (here the state is „nothing happens“)
    await other.close();
  });
});

test.describe('Ältere App an gehobener Datenbank: Meldung lesbar (W3-3, Anforderung 7)', { tag: ['@ipad', '@mobile', '@sicherung'] }, () => {
  test('Meldung und „Neu laden“ lesbar, Touch-Ziel ≥ 44 px', async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/manifest.json');
    await makeLater(page);
    await page.goto('/');
    await expect(message(page)).toBeVisible({ timeout: 60_000 });
    await expectLesbar(message(page), { name: 'Meldung: Titel' });
    await expectLesbar(page.getByText(NEWER_DATA_BODY, { exact: true }), { name: 'Meldung: Erklärung' });
    await expectLesbar(page.getByText(NEWER_DATA_HINT, { exact: true }), { name: 'Meldung: Hinweis' });
    await expectLesbar(reload(page), { name: '„Neu laden“' });
    await expectTouchZiel(reload(page), 44, { name: '„Neu laden“' });
    if (BILDER) {
      const top = (await message(page).boundingBox())!;
      const button = (await reload(page).boundingBox())!;
      const width = page.viewportSize()!.width;
      const y = Math.max(0, Math.floor(top.y - 24));
      await page.screenshot({ path: join(BILDER, `neuere-daten-${testInfo.project.name}.png`), clip: { x: 0, y, width, height: Math.ceil(button.y + button.height + 24 - y) } });
    }
  });

  // r14-wn3 (RV-W34-3): the block „Nicht gespeichert“ readable at 820 px and 390 px, dark; the button still ≥ 44 px below it
  test('„Nicht gespeichert“ in der Meldung lesbar, „Neu laden“ ≥ 44 px darunter', async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/');
    const { title } = await heldTick(page);
    const other = await page.context().newPage();
    await other.goto('/manifest.json');
    await liftFrom(other);
    await other.close();
    await expect(unsavedBlock(page)).toBeVisible({ timeout: 15_000 });
    await expectLesbar(unsavedBlock(page).getByText(NEWER_DATA_UNSAVED_TITLE, { exact: true }), { name: 'Meldung: „Nicht gespeichert“' });
    await expectLesbar(unsavedBlock(page).getByText(NEWER_DATA_UNSAVED_BODY, { exact: true }), { name: 'Meldung: was zu tun ist' });
    await expectLesbar(unsavedBlock(page).getByText(`· „${title}“: erledigt`, { exact: true }), { name: 'Meldung: die Änderung' });
    await expectLesbar(message(page), { name: 'Meldung: Titel' });
    await expectTouchZiel(reload(page), 44, { name: '„Neu laden“' });
    const [block, button] = [(await unsavedBlock(page).boundingBox())!, (await reload(page).boundingBox())!];
    expect(button.y, 'the button below the block').toBeGreaterThanOrEqual(block.y + block.height);
    expect(button.y + button.height, 'the button on the screen').toBeLessThanOrEqual(page.viewportSize()!.height);
    if (BILDER) await page.screenshot({ path: join(BILDER, `nicht-gespeichert-${testInfo.project.name}.png`) });
  });
});
