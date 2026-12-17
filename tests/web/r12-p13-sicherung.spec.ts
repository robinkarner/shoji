// r12s/p13 requirement 0 (runde12-los-c Paket 15-0; N001, V175): upgrade only after a backup,
// in the real browser. Anlauf part: a database of version 1 (as the checked version held it then, on 8085 before N368) is lifted to the
// current version, and before that the backup with every row lies in `boardy-backups`; the normal start (same version) opens
// the main database exactly once – as before the gate –, takes no backup and asks for no version (counted).
// Main build: after the lift the one-time toast „Daten auf Version 2 gehoben · Sicherung vom … liegt bereit“; Einstellungen ›
// Daten › „Wiederherstellen …“ brings a deleted data set back over the import path (asked twice); a backup that fails lifts
// nothing – the message names the reason in one German line and says what „Trotzdem öffnen“ does (P13-B4), which then lifts.
// r12c/p15-0: the expected version is the code's (DB_VERSION), not a fixed 2 – from 15b on the same cases lift v1 → v3 and so
// check the skipped version („Version übersprungen“) in the browser without an edit here. The failure case also saves the
// offered file and reads it back (every table of the version-1 data in it).

import { readFileSync, writeFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { DB_VERSION } from '../../src/core/store/db';

import { expect, test, waitReady } from './fixtures';

const T0 = 1_760_000_000_000;

/** Rows of a version-1 database (2026-W41 = the fixed week of the suite). */
const V1_ROWS = {
  columns: [
    { id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 },
    { id: 'c2', name: 'Sport', colorKey: 'green', order: 1, createdAt: T0, updatedAt: T0 },
  ],
  time_ranges: [{ id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }],
  items: [
    { id: 'i1', title: 'Bericht schreiben', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T0, updatedAt: T0 },
    { id: 'i2', title: 'Laufen gehen', columnId: 'c2', week: '2026-W41', date: '2026-10-06', start: '07:00', end: '08:00', sortKey: 'a0', createdAt: T0, updatedAt: T0 },
    { id: 'i3', title: 'Arzttermin', columnId: 'c2', week: '2026-W41', date: '2026-10-08', timeRangeId: 'r1', sortKey: 'a1', createdAt: T0, updatedAt: T0 },
  ],
  documents: [{ id: 'd1', title: 'Notiz', markdown: '# Bericht', createdAt: T0, updatedAt: T0 }],
  item_documents: [{ itemId: 'i1', documentId: 'd1', sort: 0 }],
  settings: [
    { key: 'settings', value: JSON.stringify({ hideDone: false }) },
    { key: 'seeded', value: String(T0) },
  ],
  undo_log: [{ id: 'u1', at: T0, label: 'Erledigt', patches: '{"patches":[]}' }],
};

/** A database of version 1 with V1_ROWS, created without the app (a static file of the dev server, same origin). */
async function createV1(page: Page): Promise<void> {
  await page.goto('/manifest.json');
  await page.evaluate(async (rows) => {
      await new Promise<void>((resolve, reject) => {
        // the stores of Dexie's version(1) (src/core/store/db.ts DB_SCHEMAS[0]); IndexedDB version 10 = Dexie 1
        const req = indexedDB.open('boardy', 10);
        req.onupgradeneeded = () => {
          const db = req.result;
          const items = db.createObjectStore('items', { keyPath: 'id' });
          items.createIndex('week', 'week');
          items.createIndex('columnId', 'columnId');
          items.createIndex('date', 'date');
          items.createIndex('[week+columnId]', ['week', 'columnId']);
          db.createObjectStore('columns', { keyPath: 'id' }).createIndex('order', 'order');
          db.createObjectStore('time_ranges', { keyPath: 'id' }).createIndex('order', 'order');
          db.createObjectStore('documents', { keyPath: 'id' });
          const links = db.createObjectStore('item_documents', { keyPath: ['itemId', 'documentId'] });
          links.createIndex('itemId', 'itemId');
          links.createIndex('documentId', 'documentId');
          db.createObjectStore('settings', { keyPath: 'key' });
          db.createObjectStore('undo_log', { keyPath: 'seq', autoIncrement: true }).createIndex('at', 'at');
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const names = Object.keys(rows);
          const tx = db.transaction(names, 'readwrite');
          for (const name of names) for (const row of (rows as Record<string, unknown[]>)[name]) tx.objectStore(name).put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
  }, V1_ROWS);
  expect(await page.evaluate(async () => (await indexedDB.databases()).find((d) => d.name === 'boardy')?.version)).toBe(10);
}

/** Version of an IndexedDB database (Dexie version × 10) and the rows of one of its stores. */
async function readDb(page: Page, name: string, store: string): Promise<{ version: number | undefined; rows: unknown[] }> {
  return page.evaluate(
    async ({ name, store }) => {
      const version = (await indexedDB.databases()).find((d) => d.name === name)?.version;
      if (version === undefined) return { version, rows: [] };
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as unknown[]);
          };
          get.onerror = () => reject(get.error);
        };
      });
      return { version, rows };
    },
    { name, store },
  );
}

test.describe('r12s/p13 · Sicherung vor der Hebung', { tag: ['@desktop', '@sicherung'] }, () => {
  test(`Datenbank in Version 1: vor der Hebung liegt die Sicherung mit allen Zeilen vor, danach Version ${DB_VERSION} mit allen Zeilen`, { tag: '@smoke' }, async ({ page }) => {
    await createV1(page);

    await page.goto('/');
    await waitReady(page);
    // the app runs on the lifted data
    await expect(page.getByText('Bericht schreiben').first()).toBeVisible();
    const after = await page.evaluate(async () => {
      const dbs = await indexedDB.databases();
      const read = (name: string, store: string) =>
        new Promise<unknown[]>((resolve, reject) => {
          const req = indexedDB.open(name);
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const get = db.transaction(store, 'readonly').objectStore(store).getAll();
            get.onsuccess = () => {
              db.close();
              resolve(get.result as unknown[]);
            };
            get.onerror = () => reject(get.error);
          };
        });
      return { dbs, backups: await read('boardy-backups', 'backups'), items: await read('boardy', 'items') };
    });
    expect(after.dbs.find((d) => d.name === 'boardy')?.version).toBe(DB_VERSION * 10);
    expect(after.items).toHaveLength(V1_ROWS.items.length);
    expect(after.backups).toHaveLength(1);
    const backup = after.backups[0] as { name: string; kind: string; fromVersion: number; toVersion: number; counts: Record<string, number>; json: string };
    expect(backup).toMatchObject({ name: `vor-hebung-v1-v${DB_VERSION}`, kind: 'vor-hebung', fromVersion: 1, toVersion: DB_VERSION });
    expect(backup.counts).toEqual(Object.fromEntries(Object.entries(V1_ROWS).map(([k, v]) => [k, v.length])));
    const bundle = JSON.parse(backup.json) as { items: { id: string }[]; columns: unknown[]; timeRanges: unknown[]; documents: unknown[]; itemDocuments: unknown[]; flags: Record<string, string>; undoLog: unknown[]; dbVersion: number };
    expect(bundle.dbVersion).toBe(1);
    expect(bundle.items.map((i) => i.id).sort()).toEqual(['i1', 'i2', 'i3']);
    expect([bundle.columns.length, bundle.timeRanges.length, bundle.documents.length, bundle.itemDocuments.length, bundle.undoLog.length]).toEqual([2, 1, 1, 1, 1]);
    expect(bundle.flags).toEqual({ seeded: String(T0) });
  });

  test('Normalstart ohne Hebung: Dexie öffnet die Datenbank einmal, dazu eine Versionsprobe; keine Sicherung, keine Versionsabfrage (gezählt)', async ({ page }) => {
    // count every indexedDB.open by name and every indexedDB.databases() – installed before the app's code runs
    await page.addInitScript(() => {
      const w = window as unknown as { __idb: { opens: Record<string, number>; opensUnversioned: Record<string, number>; databases: number[] } };
      w.__idb = { opens: {}, opensUnversioned: {}, databases: [] };
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = ((name: string, version?: number) => {
        w.__idb.opens[name] = (w.__idb.opens[name] ?? 0) + 1;
        if (version === undefined) w.__idb.opensUnversioned[name] = (w.__idb.opensUnversioned[name] ?? 0) + 1;
        return version === undefined ? open(name) : open(name, version);
      }) as typeof indexedDB.open;
      const databases = indexedDB.databases.bind(indexedDB);
      indexedDB.databases = async () => {
        const t0 = performance.now();
        const list = await databases();
        w.__idb.databases.push(performance.now() - t0);
        return list;
      };
    });
    await page.goto('/');
    await waitReady(page); // first start: creates the database at the current version (and the seed)
    const runs: { opens: Record<string, number>; opensUnversioned: Record<string, number>; databasesMs: number[] }[] = [];
    for (let i = 0; i < 5; i++) {
      await page.reload();
      await waitReady(page);
      const r = await page.evaluate(() => (window as unknown as { __idb: { opens: Record<string, number>; opensUnversioned: Record<string, number>; databases: number[] } }).__idb);
      runs.push({ opens: r.opens, opensUnversioned: r.opensUnversioned, databasesMs: r.databases });
    }
    for (const r of runs) {
      // as before the gate: Dexie opens the main database once (with its version). Since Los 1.1-W W3 (Anforderung 1, W3-3: the
      // native version is read before Dexie opens, without changing it) one open without a version comes first – exactly one.
      expect(r.opens['boardy'], JSON.stringify(r)).toBe(2);
      expect(r.opensUnversioned['boardy'] ?? 0, JSON.stringify(r)).toBe(1);
      expect(r.opens['boardy-backups'] ?? 0).toBe(0); // no backup on a normal start
      expect(r.databasesMs).toHaveLength(0); // no version query on the start path
    }
    const result = { test: 'r12s/p13 Anlauf: Normalstart ohne Hebung (Hebung im Datenbank-Schritt abgelehnt, solange keine Sicherung)', at: new Date().toISOString(), runs };
    // into this run's output folder, never into tests/perf (L-21: a later run must not overwrite the recorded raw data,
    // tests/perf/web-chrome-2026-10-20-p13-start.json is the copy of the Anlauf's run)
    writeFileSync(test.info().outputPath('start.json'), `${JSON.stringify(result, null, 2)}\n`);
  });

  test('nach der Hebung einmal der Toast; Einstellungen › Daten › „Wiederherstellen …“ holt einen gelöschten Bestand zurück', async ({ page }) => {
    await createV1(page);
    await page.goto('/');
    await waitReady(page);
    await expect(page.getByText(new RegExp(`^Daten auf Version ${DB_VERSION} gehoben · Sicherung vom \\d{1,2}\\.\\d{1,2}\\.\\d{4}, \\d{2}:\\d{2} liegt bereit$`))).toBeVisible();
    // once: a reload (normal start) shows no such toast
    await page.reload();
    await waitReady(page);
    await expect(page.getByText(/^Daten auf Version \d+ gehoben/)).toHaveCount(0);
    // everything deleted …
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Alles löschen' }).click();
    await page.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(page.getByText('Alle Daten gelöscht')).toBeVisible();
    expect((await readDb(page, 'boardy', 'items')).rows).toHaveLength(0);
    // … and back from the backup taken before the lift: two steps (the chip, then the question)
    const restore = page.getByRole('button', { name: /^Sicherung vor Hebung vom .* wiederherstellen$/ });
    await expect(restore).toHaveCount(1);
    await expect(page.getByText(new RegExp(`Version 1 → ${DB_VERSION} · 3 Elemente`))).toBeVisible();
    await restore.click();
    await expect(page.getByText(/^Sicherung vom .* \(3 Elemente, 2 Spalten\) ersetzt den Bestand\?$/)).toBeVisible();
    await page.getByRole('button', { name: 'Ja, wiederherstellen' }).click();
    await expect(page.getByText('Sicherung wiederhergestellt')).toBeVisible();
    const items = (await readDb(page, 'boardy', 'items')).rows as { id: string }[];
    expect(items.map((i) => i.id).sort()).toEqual(['i1', 'i2', 'i3']);
    await page.goto('/');
    await waitReady(page);
    await expect(page.getByText('Bericht schreiben').first()).toBeVisible();
  });

  test('Sicherung scheitert: nichts gehoben, der Grund in einer Zeile, „Trotzdem öffnen“ sagt vorher, was es tut – und hebt dann', async ({ page }) => {
    await createV1(page);
    // the backup store cannot be opened (a full disk, simulated)
    await page.addInitScript(() => {
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = ((n: string, v?: number) => {
        if (n === 'boardy-backups') throw new DOMException('Speicher voll (simuliert)', 'QuotaExceededError');
        return v === undefined ? open(n) : open(n, v);
      }) as typeof indexedDB.open;
    });
    await page.goto('/');
    await expect(page.getByText(new RegExp(`^Deine Daten sollen auf Version ${DB_VERSION} gehoben werden\\.`))).toBeVisible();
    await expect(page.getByText('Grund: Der Speicher des Browsers ist voll.', { exact: true })).toBeVisible();
    await expect(page.getByText('„Trotzdem öffnen“ hebt die Daten ohne Sicherung – speichere vorher die Datei.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sicherung als Datei speichern' })).toBeVisible();
    // r12c/p15-0: the button saves the whole backup as a file – the only copy when „Trotzdem öffnen“ follows
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherung als Datei speichern' }).click()]);
    expect(download.suggestedFilename()).toBe(`shoji-vor-hebung-v1-v${DB_VERSION}.json`);
    const saved = JSON.parse(readFileSync(await download.path(), 'utf8')) as { version: number; dbVersion: number; items: { id: string }[]; columns: unknown[]; timeRanges: unknown[]; documents: unknown[]; itemDocuments: unknown[]; flags: Record<string, string>; undoLog: unknown[] };
    expect([saved.version, saved.dbVersion]).toEqual([1, 1]);
    expect(saved.items.map((i) => i.id).sort()).toEqual(['i1', 'i2', 'i3']);
    expect([saved.columns.length, saved.timeRanges.length, saved.documents.length, saved.itemDocuments.length, saved.undoLog.length]).toEqual([2, 1, 1, 1, 1]);
    expect(saved.flags).toEqual({ seeded: String(T0) });
    const before = await readDb(page, 'boardy', 'items');
    expect(before.version).toBe(10);
    expect(before.rows).toHaveLength(3);
    await page.getByRole('button', { name: 'Trotzdem öffnen' }).click();
    await waitReady(page);
    await expect(page.getByText('Bericht schreiben').first()).toBeVisible();
    const after = await readDb(page, 'boardy', 'items');
    expect(after.version).toBe(DB_VERSION * 10);
    expect(after.rows).toHaveLength(3);
  });
});
