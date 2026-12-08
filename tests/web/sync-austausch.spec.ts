// Austausch mit Sync über einen Ordner (Paket r13-sr1, Auftrag runde13-release-1.0 Paket SR1; Muster r13-s2: zwei Kontexte, ein
// gemeinsamer Ordner). Jedes Gerät ist ein eigener Browser-Kontext (eigene Datenbank, eigener OPFS-Ordner – der Ordner-Dialog liefert
// einen OPFS-Ordner wie in r13-s1.spec.ts); der Test spielt den Cloud-Client und kopiert die Dateien zwischen den Ordnern (jedes Gerät
// schreibt nur seine eigenen Dateien, das Manifest einmal). Verschlüsselt, mit Wiederherstellungsschlüssel, AES-GCM über WebCrypto.
// Geprüft: (1) „Ersetzen“ beim Import mit verbundenem Sync sagt vorher, dass der Bestand auf allen verbundenen Geräten ersetzt wird;
// danach hat das andere Gerät den Stand der Datei, die nächsten Abgleiche laufen ohne Fehler (Anf. 1). (2) Ein ZIP mit
// „Zusammenführen“ an einem verbundenen PC kommt auf dem zweiten Gerät an: dort die Vereinigung (Prüfsumme), keine doppelten Spalten
// (Anf. 2). (3) Zurückspielen einer Sicherung bei verbundenem Sync: „Zusammenführen“ und „Ersetzen (auf allen Geräten)“, beide auf dem
// anderen Gerät (Anf. 4). (4) Beitritt mit eigenen Daten: „Zusammenführen“ vorgewählt, danach beide Stände auf beiden Geräten, keine
// Standard-Spalte des beitretenden Geräts im Ordner, vorher eine Sicherung (Anf. 5, 6). (5) Frisches Gerät tritt bei: Ordner mit
// Manifest und noch nicht gelisteten Logs – es wartet, dann übernimmt es ohne Frage (vorgewählt), gleiche Spaltenzahl wie am PC, 0 neue
// Spalten im Ordner; Gegenprobe mit einer umbenannten Spalte: „Zusammenführen“ vorgewählt (Anf. 5, P-SR1-4). (6) Am Touch (iPad
// 820 px, Handy 390 px): Wahl, Import- und Sicherungs-Rückfrage ganz lesbar, Tasten mindestens 44 px.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { Browser, Download, Page } from '@playwright/test';

import { WAITING_TEXT } from '../../src/core/sync/workspace';
import { expect, fixClock, freezeDevServer, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FOLDER = 'shoji-austausch';
const AT = Date.UTC(2026, 9, 9, 8, 0, 0);
const WEEK = '2026-W41';

interface Device {
  page: Page;
  errors: string[];
  close(): Promise<void>;
}

/** A device: own context (own IndexedDB and OPFS), the folder dialog gives its OPFS folder, clock and dev server as in fixtures.ts. */
async function device(browser: Browser, baseURL: string | undefined, viewport = { width: 1440, height: 900 }, touch = false): Promise<Device> {
  const context = await browser.newContext({ baseURL, viewport, hasTouch: touch, isMobile: touch, locale: 'de-AT', timezoneId: 'Europe/Vienna', acceptDownloads: true });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await freezeDevServer(page);
  await fixClock(page);
  await page.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  }, FOLDER);
  return { page, errors, close: () => context.close() };
}

/** All files of a device's folder as { path: text }. */
function readFolder(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async (name: string) => {
    const out: Record<string, string> = {};
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const walk = async (dir: Dir, prefix: string): Promise<void> => {
      for await (const [n, h] of dir.entries()) {
        if (h.kind === 'file') out[prefix + n] = await (await (h as FileSystemFileHandle).getFile()).text();
        else await walk(h as Dir, `${prefix}${n}/`);
      }
    };
    await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })) as Dir, '');
    return out;
  }, FOLDER);
}

/** Files into a device's folder (as the cloud client brings them). */
async function writeFolder(page: Page, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    async ({ name, entries }: { name: string; entries: [string, string][] }) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of entries) {
        const parts = path.split('/');
        let dir = root;
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
        const w = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
    },
    { name: FOLDER, entries: Object.entries(files) },
  );
}

/** The cloud client: every file of `from`'s folder (optionally only some) into `to`'s. */
async function mirror(from: Device, to: Device, only: (path: string) => boolean = () => true): Promise<void> {
  const files = await readFolder(from.page);
  await writeFolder(to.page, Object.fromEntries(Object.entries(files).filter(([p]) => only(p))));
}

/** The tables of the app's database and their list in an export (like BUNDLE_LIST_OF_TABLE in src/core/store/backup.ts). */
const LIST_OF_TABLE: Record<string, string> = {
  columns: 'columns',
  time_ranges: 'timeRanges',
  items: 'items',
  documents: 'documents',
  item_documents: 'itemDocuments',
  canvases: 'canvases',
  canvas_cards: 'canvasCards',
  assets: 'assets',
  labels: 'labels',
  recurrences: 'recurrences',
  recurrence_days: 'recurrenceDays',
  canvas_edges: 'canvasEdges',
};

/** The rows of a store of the app's database (read after the app opened it). */
function rows<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open('boardy');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction(name, 'readonly').objectStore(name).getAll();
          req.onsuccess = () => {
            resolve(req.result);
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
    store,
  ) as Promise<T[]>;
}

type Row = { id: string; title: string; columnId: string };
type ColumnRow = { id: string; name: string; order: number };
const titlesOf = async (page: Page) => (await rows<Row>(page, 'items')).map((i) => i.title).sort();
const columnNamesOf = async (page: Page) => (await rows<ColumnRow>(page, 'columns')).sort((a, b) => a.order - b.order).map((c) => c.name);
const sum = (list: string[]) => createHash('sha256').update(JSON.stringify([...list].sort())).digest('hex');

/** New items in this device's column `columnName`. */
async function newItems(page: Page, titles: string[], columnName: string): Promise<object[]> {
  const columns = await rows<ColumnRow>(page, 'columns');
  const columnId = (columns.find((c) => c.name === columnName) ?? columns[0]).id;
  return titles.map((title, i) => ({ id: `${title.replace(/\W/g, '')}-${i}`, title, columnId, week: WEEK, sortKey: `a${i + 1}`, createdAt: AT, updatedAt: AT }));
}

/**
 * A JSON backup with items in this device's column `columnName` – „Importieren …“ with „Zusammenführen“ reads it; the file holds the
 * device's columns and time ranges as they are (the import checks that every item has its column), so only the items are new.
 */
async function itemsFile(page: Page, titles: string[], columnName = 'Interessen/Projekte'): Promise<object> {
  const [columns, timeRanges] = [await rows(page, 'columns'), await rows(page, 'time_ranges')];
  return { version: 1, exportedAt: AT, columns, timeRanges, settings: {}, items: await newItems(page, titles, columnName), documents: [], itemDocuments: [] };
}

/** This device's whole data set as a JSON backup, its items without `drop` and with `add` new ones – for „Ersetzen“. */
async function wholeFile(page: Page, drop: string[], add: string[] = []): Promise<object> {
  const bundle: Record<string, unknown> = { version: 1, exportedAt: AT, settings: {} };
  for (const [table, list] of Object.entries(LIST_OF_TABLE)) bundle[list] = await rows(page, table);
  bundle.items = [...(bundle.items as Row[]).filter((i) => !drop.includes(i.title)), ...(await newItems(page, add, 'Interessen/Projekte'))];
  return bundle;
}

/** „Importieren …“ in the settings: the file, then the kind; with sync „Ersetzen“ asks twice. */
async function importFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, mode: 'merge' | 'replace' = 'merge'): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
  await chooser.setFiles(file);
  const block = page.getByTestId('import-summary');
  await expect(block).toBeVisible();
  if (mode === 'replace') {
    await block.getByRole('button', { name: 'Art des Imports: Ersetzen' }).click();
    await block.getByRole('button', { name: /^Ersetzen/ }).click();
    const yes = page.getByRole('button', { name: 'Ja, ersetzen' });
    if (await yes.isVisible().catch(() => false)) await yes.click();
  } else await block.getByRole('button', { name: 'Importieren', exact: true }).click();
  await expect(block).toHaveCount(0, { timeout: 30_000 });
}

const jsonFile = (bundle: object) => ({ name: 'daten.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle), 'utf8') });

/**
 * The settings of a device with nothing but the defaults: the test build loads its test data on the first start – „Alles löschen“
 * leaves the default columns and time ranges, and the device has never synced (a fresh device by requirement 5's rule).
 */
async function freshSettings(page: Page): Promise<void> {
  await gotoReady(page, '/settings');
  await page.getByRole('button', { name: 'Alles löschen' }).click();
  await page.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(page.getByText('Alle Daten gelöscht')).toBeVisible();
  await expect.poll(async () => (await rows(page, 'items')).length).toBe(0);
}

/** From the settings to „Sync & Geräte“ (r13-s2: the settings row leads to the page). */
async function openSync(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await expect(page).toHaveURL(/\/sync$/);
}

/** Back from „Sync & Geräte“ to the settings. */
async function closeSync(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(page).toHaveURL(/\/settings/);
}

/** Device A picks the empty folder: a new encrypted workspace (r13-su1: after the second look), the key confirmed; returns it. */
async function createWorkspace(d: Device): Promise<string> {
  const { page } = d;
  await openSync(page);
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
  const create = page.getByTestId('sync-create');
  await expect(create).toBeVisible({ timeout: 30_000 });
  await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
  const keyBlock = page.getByTestId('sync-recovery-key');
  await expect(keyBlock).toBeVisible();
  const code = (await page.getByTestId('sync-recovery-code').innerText()).trim();
  await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  await expect(page.getByText(/^Zuletzt /)).toBeVisible();
  return code;
}

/** Device B picks the folder (its files came by the cloud client) and joins with the key. */
async function joinWorkspace(d: Device, code: string): Promise<void> {
  const { page } = d;
  await openSync(page);
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
  const join = page.getByTestId('sync-join');
  await expect(join).toBeVisible();
  await page.getByTestId('sync-join-input').fill(code);
  await join.getByRole('button', { name: 'Beitreten' }).click();
  await expect(join).toHaveCount(0);
}

/** „Jetzt abgleichen“ on the open sync page: afterwards „Aktuell“ – no error, no question. */
async function syncNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
}

/** A and B on one workspace: A with `titles` creates it, B (fresh) joins and takes A's state without a question. */
async function pair(A: Device, B: Device, titles: string[]): Promise<void> {
  await freshSettings(A.page);
  await importFile(A.page, jsonFile(await itemsFile(A.page, titles)));
  const code = await createWorkspace(A);
  await freshSettings(B.page);
  await mirror(A, B);
  await joinWorkspace(B, code);
  await expect(B.page.getByText(/^Zuletzt /)).toBeVisible();
  await expect(B.page.getByTestId('sync-choice')).toHaveCount(0);
  await expect.poll(() => titlesOf(B.page)).toEqual([...titles].sort());
}

test.describe('Sync: Austausch über den Ordner', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('„Ersetzen“ beim Import mit verbundenem Sync sagt es vorher; das andere Gerät hat danach den Stand der Datei, die nächsten Abgleiche laufen ohne Fehler', async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const A = await device(browser, baseURL);
    const B = await device(browser, baseURL);
    await pair(A, B, ['Eins', 'Zwei', 'Drei']);

    await closeSync(A.page);
    const [chooser] = await Promise.all([A.page.waitForEvent('filechooser'), A.page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles(jsonFile(await wholeFile(A.page, ['Drei'], ['Vier'])));
    const block = A.page.getByTestId('import-summary');
    await block.getByRole('button', { name: 'Art des Imports: Ersetzen' }).click();
    // requirement 1: before anything happens the dialog says the data set is replaced on every connected device
    await expect(block.getByText('Der Bestand wird auf allen verbundenen Geräten durch die Datei ersetzt – was nicht in der Datei steht, wird überall gelöscht.')).toBeVisible();
    await block.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }).click();
    await A.page.getByRole('button', { name: 'Ja, ersetzen' }).click();
    await expect(A.page.getByText(/^Import · 1 neu · 1 entfernt/)).toBeVisible();
    await expect(A.page.getByText(/noch nicht übertragen/)).toHaveCount(0);
    await expect.poll(() => titlesOf(A.page)).toEqual(['Eins', 'Vier', 'Zwei']);
    // requirement 6: the replaced state lies in a backup with its reason
    await expect(A.page.getByRole('button', { name: /^Sicherung vor dem Import vom .* wiederherstellen$/ }).first()).toBeVisible();

    await mirror(A, B);
    await syncNow(B.page);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Eins', 'Vier', 'Zwei']);
    await mirror(B, A);
    await openSync(A.page);
    await syncNow(A.page);
    await expect(A.page.getByTestId('sync-choice')).toHaveCount(0);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('ein ZIP mit „Zusammenführen“ an einem verbundenen PC kommt auf dem zweiten Gerät an: dort die Vereinigung (Prüfsumme), keine doppelten Spalten', async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const A = await device(browser, baseURL);
    const B = await device(browser, baseURL);
    const old = await device(browser, baseURL); // the old iPad app: its own default columns, two items in „Sport“
    await pair(A, B, ['Eins', 'Zwei']);
    await freshSettings(old.page);
    await importFile(old.page, jsonFile(await itemsFile(old.page, ['Altes iPad 1', 'Altes iPad 2'], 'Sport')));
    const [download] = (await Promise.all([old.page.waitForEvent('download'), old.page.getByRole('button', { name: 'Alles als ZIP exportieren: Herunterladen' }).click()])) as [Download, unknown];
    const zip = readFileSync(await download.path());

    await closeSync(A.page);
    const columnsBefore = await columnNamesOf(A.page);
    await importFile(A.page, { name: download.suggestedFilename(), mimeType: 'application/zip', buffer: zip });
    await expect(A.page.getByText(/^Import · 2 neu/)).toBeVisible();
    const union = ['Altes iPad 1', 'Altes iPad 2', 'Eins', 'Zwei'];
    await expect.poll(() => titlesOf(A.page)).toEqual(union);
    expect(await columnNamesOf(A.page)).toEqual(columnsBefore); // the old app's default columns did not come in a second time
    const sport = (await rows<ColumnRow>(A.page, 'columns')).find((c) => c.name === 'Sport')!.id;
    expect((await rows<Row>(A.page, 'items')).filter((i) => i.title.startsWith('Altes iPad')).map((i) => i.columnId)).toEqual([sport, sport]);

    await mirror(A, B);
    await syncNow(B.page);
    await expect.poll(async () => sum(await titlesOf(B.page))).toBe(sum(union));
    expect(await columnNamesOf(B.page)).toEqual(columnsBefore);
    for (const d of [A, B, old]) expect(d.errors).toEqual([]);
    for (const d of [A, B, old]) await d.close();
  });

  test('Beitritt mit eigenen Daten: „Zusammenführen“ vorgewählt; danach beide Stände auf beiden Geräten, ohne Doppelte, keine Standard-Spalte des beitretenden Geräts im Ordner, vorher eine Sicherung', async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const A = await device(browser, baseURL);
    const B = await device(browser, baseURL);
    await freshSettings(A.page);
    const firstColumn = A.page.getByRole('textbox', { name: 'Spaltenname' }).first();
    await firstColumn.fill('Arbeit');
    await firstColumn.press('Enter');
    await importFile(A.page, jsonFile(await itemsFile(A.page, ['Vom PC'], 'Arbeit')));
    const code = await createWorkspace(A);
    const pcColumns = await columnNamesOf(A.page);

    // B: its own item in its (unchanged) default column „Medizin“
    await freshSettings(B.page);
    await importFile(B.page, jsonFile(await itemsFile(B.page, ['Vom iPad'], 'Medizin')));
    await mirror(A, B);
    await joinWorkspace(B, code);
    const choice = B.page.getByTestId('sync-choice');
    await expect(choice).toBeVisible();
    await expect(choice.locator('[data-preset]')).toHaveAttribute('data-preset', 'merge');
    await expect(choice.getByText(/^Vorgewählt: „Zusammenführen“\./)).toBeVisible();
    await choice.getByRole('button', { name: 'Zusammenführen (vorgewählt)' }).click();
    await expect(choice.getByText(/Vorher sichert Shoji den Stand dieses Geräts\.$/)).toBeVisible();
    await choice.getByRole('button', { name: 'Ja, zusammenführen' }).click();
    await expect(choice).toHaveCount(0);
    await expect(B.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await expect.poll(() => titlesOf(B.page)).toEqual(['Vom PC', 'Vom iPad']);
    expect(await columnNamesOf(B.page)).toEqual(pcColumns);
    const medizin = (await rows<ColumnRow>(A.page, 'columns')).find((c) => c.name === 'Medizin')!.id;
    expect((await rows<Row>(B.page, 'items')).find((i) => i.title === 'Vom iPad')?.columnId).toBe(medizin);

    // the PC: both items, still its columns – 0 new columns in the folder
    await mirror(B, A);
    await syncNow(A.page);
    await expect.poll(() => titlesOf(A.page)).toEqual(['Vom PC', 'Vom iPad']);
    expect(await columnNamesOf(A.page)).toEqual(pcColumns);

    // requirement 6: before merging, B backed up its own state (Einstellungen › Daten › Sicherungen)
    await closeSync(B.page);
    await expect(B.page.getByText('Vor Zusammenführen mit dem Sync')).toBeVisible();
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('frisches Gerät tritt bei: Manifest da, Logs noch nicht gelistet – es wartet; dann übernimmt es ohne Frage: gleiche Spaltenzahl wie am PC, 0 neue Spalten im Ordner; Gegenprobe: mit einer umbenannten Spalte ist „Zusammenführen“ vorgewählt', async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const A = await device(browser, baseURL);
    const B = await device(browser, baseURL);
    const C = await device(browser, baseURL);
    await freshSettings(A.page);
    for (const [i, name] of ['Arbeit', 'Familie'].entries()) {
      const field = A.page.getByRole('textbox', { name: 'Spaltenname' }).nth(i);
      await field.fill(name);
      await field.press('Enter');
    }
    await importFile(A.page, jsonFile(await itemsFile(A.page, ['Vom PC'], 'Arbeit')));
    const code = await createWorkspace(A);
    const pcColumns = await columnNamesOf(A.page);

    // B, fresh: only the manifest and devices/ have arrived (iCloud lists log/ and snapshot/ later)
    await freshSettings(B.page);
    await mirror(A, B, (p) => p === 'manifest.json' || p.startsWith('devices/'));
    const arrived = await readFolder(B.page);
    await joinWorkspace(B, code);
    await expect(B.page.getByTestId('sync-waiting').getByText(WAITING_TEXT)).toBeVisible({ timeout: 30_000 });
    expect(await readFolder(B.page)).toEqual(arrived); // nothing of B went up – no default columns in the folder
    await mirror(A, B);
    await syncNow(B.page);
    await expect(B.page.getByTestId('sync-choice')).toHaveCount(0); // „übernehmen“ preselected – and nothing to lose, so no question
    await expect.poll(() => columnNamesOf(B.page)).toEqual(pcColumns);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Vom PC']);
    await mirror(B, A);
    await syncNow(A.page); // A is still on „Sync & Geräte“
    expect(await columnNamesOf(A.page)).toEqual(pcColumns); // 0 new columns in the folder

    // counter-check: a device with one renamed column has data of its own – „Zusammenführen“ is preselected
    await freshSettings(C.page);
    const field = C.page.getByRole('textbox', { name: 'Spaltenname' }).first();
    await field.fill('Job');
    await field.press('Enter');
    await mirror(A, C);
    await joinWorkspace(C, code);
    await expect(C.page.getByTestId('sync-choice').locator('[data-preset]')).toHaveAttribute('data-preset', 'merge');
    for (const d of [A, B, C]) expect(d.errors).toEqual([]);
    for (const d of [A, B, C]) await d.close();
  });
});

test.describe('Sync: Sicherung zurückspielen über den Ordner', { tag: ['@desktop', '@einstellungen', '@sicherung'] }, () => {
  test('Zurückspielen einer Sicherung bei verbundenem Sync bietet „Zusammenführen“ und „Ersetzen (auf allen Geräten)“ – beide kommen auf dem anderen Gerät an', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const A = await device(browser, baseURL);
    const B = await device(browser, baseURL);
    await pair(A, B, ['Eins', 'Zwei', 'Drei']);
    await closeSync(A.page);
    await A.page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(A.page.getByText(/^Gesichert: 3 Elemente/)).toBeVisible();

    // afterwards „Drei“ goes (on both devices)
    await importFile(A.page, jsonFile(await wholeFile(A.page, ['Drei'])), 'replace');
    await expect.poll(() => titlesOf(A.page)).toEqual(['Eins', 'Zwei']);
    await mirror(A, B);
    await syncNow(B.page);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Eins', 'Zwei']);

    // „Zusammenführen“: what is missing comes back – here and on B
    const restore = () => A.page.getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ }).first().click();
    await restore();
    const question = A.page.getByText(/– wie wiederherstellen\?$/);
    await expect(question).toBeVisible();
    await expect(A.page.getByRole('button', { name: 'Wiederherstellen: Zusammenführen' })).toHaveAttribute('aria-pressed', 'true');
    await A.page.getByRole('button', { name: 'Zusammenführen', exact: true }).click();
    await expect(A.page.getByText(/^Sicherung zusammengeführt/)).toBeVisible();
    await expect.poll(() => titlesOf(A.page)).toEqual(['Drei', 'Eins', 'Zwei']);
    await mirror(A, B);
    await syncNow(B.page);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Drei', 'Eins', 'Zwei']);

    // B adds „Fünf“; „Ersetzen (auf allen Geräten)“ at A brings the backup's state to both
    await closeSync(B.page);
    await importFile(B.page, jsonFile(await itemsFile(B.page, ['Fünf'])));
    await mirror(B, A);
    await openSync(A.page);
    await syncNow(A.page);
    await expect.poll(() => titlesOf(A.page)).toEqual(['Drei', 'Eins', 'Fünf', 'Zwei']);
    await closeSync(A.page);
    await restore();
    await A.page.getByRole('button', { name: 'Wiederherstellen: Ersetzen' }).click();
    await expect(A.page.getByText('Der Bestand wird auf allen verbundenen Geräten durch die Sicherung ersetzt – was nicht in ihr steht, wird überall gelöscht.')).toBeVisible();
    await A.page.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }).click();
    await A.page.getByRole('button', { name: 'Ja, ersetzen' }).click();
    await expect(A.page.getByText(/^Sicherung wiederhergestellt/)).toBeVisible();
    await expect.poll(() => titlesOf(A.page)).toEqual(['Drei', 'Eins', 'Zwei']);
    // requirement 6: the replaced state lies in a backup with its reason
    await expect(A.page.getByRole('button', { name: /^Sicherung vor dem Wiederherstellen vom .* wiederherstellen$/ }).first()).toBeVisible();
    await mirror(A, B);
    await openSync(B.page);
    await syncNow(B.page);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Drei', 'Eins', 'Zwei']);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });
});

test.describe('Sync: Wahl, Import und Sicherung am Touch', { tag: ['@ipad', '@mobile', '@einstellungen'] }, () => {
  test('Wahl beim Beitritt, „Ersetzen (auf allen Geräten)“ beim Import und beim Zurückspielen: ganz lesbar, Tasten mindestens 44 px', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const use = test.info().project.use;
    const viewport = use.viewport ?? { width: 820, height: 1180 };
    const A = await device(browser, baseURL, viewport, true);
    const B = await device(browser, baseURL, viewport, true);
    await freshSettings(A.page);
    await importFile(A.page, jsonFile(await itemsFile(A.page, ['Eins'])));
    const code = await createWorkspace(A);
    await closeSync(A.page);

    // the import's question with a sync target: line and chip
    const [chooser] = await Promise.all([A.page.waitForEvent('filechooser'), A.page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles(jsonFile(await itemsFile(A.page, ['Zwei'])));
    const block = A.page.getByTestId('import-summary');
    await block.getByRole('button', { name: 'Art des Imports: Ersetzen' }).click();
    await expectLesbar(block.getByText(/^Der Bestand wird auf allen verbundenen Geräten durch die Datei ersetzt/));
    await expectTouchZiel(block.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }));
    await block.getByRole('button', { name: 'Abbrechen' }).click();

    // restoring with a sync target: line and chip
    await A.page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(A.page.getByText(/^Gesichert: 1 Element/)).toBeVisible();
    await A.page.getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ }).first().click();
    await A.page.getByRole('button', { name: 'Wiederherstellen: Ersetzen' }).click();
    await expectLesbar(A.page.getByText(/^Der Bestand wird auf allen verbundenen Geräten durch die Sicherung ersetzt/));
    await expectTouchZiel(A.page.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }));
    await A.page.getByRole('button', { name: 'Abbrechen' }).click();

    // the first-sync choice of a device with data of its own
    await freshSettings(B.page);
    await importFile(B.page, jsonFile(await itemsFile(B.page, ['Vom iPad'], 'Medizin')));
    await mirror(A, B);
    await joinWorkspace(B, code);
    const choice = B.page.getByTestId('sync-choice');
    await expect(choice).toBeVisible();
    await expectLesbar(choice.getByText(/^Im Ordner liegt schon ein Stand/));
    await expectLesbar(choice.getByText(/^Vorgewählt: „Zusammenführen“\./));
    for (const name of ['Zusammenführen (vorgewählt)', 'Stand aus dem Ordner übernehmen', 'Diesen Stand hochladen', 'Abbrechen']) await expectTouchZiel(choice.getByRole('button', { name, exact: true }));
    await B.page.mouse.move(1, 1); // the picture without the hover of the last press
    await choice.screenshot({ path: test.info().outputPath(`sync-wahl-${test.info().project.name}.png`) });
    await choice.getByRole('button', { name: 'Zusammenführen (vorgewählt)' }).click();
    await expectLesbar(choice.getByText(/Vorher sichert Shoji den Stand dieses Geräts\.$/));
    for (const name of ['Ja, zusammenführen', 'Zurück']) await expectTouchZiel(choice.getByRole('button', { name, exact: true }));
    await choice.getByRole('button', { name: 'Ja, zusammenführen' }).click();
    await expect(choice).toHaveCount(0);
    await expect.poll(() => titlesOf(B.page)).toEqual(['Eins', 'Vom iPad']);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });
});
