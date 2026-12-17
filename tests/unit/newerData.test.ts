// Never an older app at a lifted database (Los 1.1-W Paket W3, W3-3; src/core/store/newerData.ts, db.ts readNativeVersion and
// watchVersionChange): the decision by data stage (tens of the native version – a repaired stage stays the same stage), the premise
// (whole Dexie versions), reading the native version without creating or changing a database, and the versionchange of another
// connection: a later stage → save first (bounded), close for good, report; the same stage (a repair) → Dexie's default.
// r14-wn3 (RV-W34-3): the bound is 15 to 30 s (a slow save of 2.5 s lands, red with the 2 s of W3), and it holds (parameter).
// Real Dexie over fake-indexeddb (tests/unit/setup.ts), own database names per case.

import { Dexie } from 'dexie';
import { describe, expect, it } from 'vitest';

import { createDb, DB_SCHEMAS, DB_VERSION, readNativeVersion, VERSIONCHANGE_SAVE_MS, watchVersionChange } from '../../src/core/store/db';
import { dataStageOfNative, isNewerData, NEWER_DATA_TITLE } from '../../src/core/store/newerData';

let n = 0;
const fresh = () => `newer-data-${Date.now()}-${n++}`;

/** Opens `name` raw at `version` (an upgrade adds `store` when given) and resolves with the connection. */
function rawOpen(name: string, version: number, store?: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      if (store && !req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function databaseNames(): Promise<string[]> {
  return (await indexedDB.databases()).map((d) => d.name ?? '');
}

describe('newerData: die Entscheidung', () => {
  it('Datenstufe = Zehner der nativen Version; erst eine spätere Stufe ist „neuer“', () => {
    expect(dataStageOfNative(60)).toBe(6);
    expect(dataStageOfNative(61)).toBe(6); // Dexie repaired the schema once (schemaPatchMode): still stage 6
    expect(dataStageOfNative(70)).toBe(7);
    expect(isNewerData(60, 6)).toBe(false);
    expect(isNewerData(61, 6)).toBe(false);
    expect(isNewerData(69, 6)).toBe(false);
    expect(isNewerData(70, 6)).toBe(true);
    expect(isNewerData(120, 6)).toBe(true);
    expect(isNewerData(50, 6)).toBe(false);
  });

  it('keine Datenbank, 0, null und Unsinn sind nie „neuer“', () => {
    expect(isNewerData(undefined, 6)).toBe(false);
    expect(isNewerData(null, 6)).toBe(false);
    expect(isNewerData(0, 6)).toBe(false);
    expect(isNewerData(Number.NaN, 6)).toBe(false);
    expect(isNewerData(-70, 6)).toBe(false);
  });

  it('Voraussetzung: jede Dexie-Version der Liste ist ganzzahlig (eine spätere Stufe beginnt bei ihrem Zehner)', () => {
    for (const s of DB_SCHEMAS) expect(Number.isInteger(s.version), `Version ${s.version}`).toBe(true);
    expect(DB_VERSION).toBe(DB_SCHEMAS[DB_SCHEMAS.length - 1].version);
  });

  it('die Meldung nennt den Produktnamen aus APP_NAME', () => {
    expect(NEWER_DATA_TITLE).toMatch(/^Deine Daten sind schon von einer neueren .+-Version\.$/);
  });
});

describe('readNativeVersion: liest, ohne etwas zu ändern', () => {
  it('ohne Datenbank: undefined, und es entsteht keine', async () => {
    const name = fresh();
    expect(await readNativeVersion(name)).toBeUndefined();
    expect(await databaseNames()).not.toContain(name);
  });

  it('eine Datenbank der eigenen Stufe: ihre native Version', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    db.close();
    expect(await readNativeVersion(name)).toBe(DB_VERSION * 10);
  });

  it('eine gehobene Datenbank (Stufe + 1): ihre Version, Inhalt und Tabellen unverändert', async () => {
    const name = fresh();
    const raw = await rawOpen(name, (DB_VERSION + 1) * 10, 'neu');
    await new Promise<void>((resolve, reject) => {
      const tx = raw.transaction('neu', 'readwrite');
      tx.objectStore('neu').put({ wert: 1 }, 'a');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    raw.close();
    const native = await readNativeVersion(name);
    expect(native).toBe((DB_VERSION + 1) * 10);
    expect(isNewerData(native, DB_VERSION)).toBe(true);
    const again = await rawOpen(name, (DB_VERSION + 1) * 10);
    expect([...again.objectStoreNames]).toEqual(['neu']);
    again.close();
  });
});

/** The setting `key` as the lifted connection reads it. */
function readSetting(conn: IDBDatabase, key: string): Promise<unknown> {
  return new Promise<unknown>((resolve) => {
    const get = conn.transaction('settings').objectStore('settings').get(key);
    get.onsuccess = () => resolve(get.result);
  });
}

describe('watchVersionChange: ein anderer Tab hebt die Datenbank', () => {
  it('spätere Stufe: erst sichern, dann für immer schließen, dann melden – die Hebung läuft danach durch', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    const order: string[] = [];
    const stop = watchVersionChange(db, DB_VERSION, {
      beforeClose: async () => {
        order.push('sichern');
        await db.settings.put({ key: 'entwurf', value: 'vor der Hebung' }); // still open: the save lands in the old stage
      },
      onClosed: ({ timedOut }) => order.push(`geschlossen${timedOut ? ' nach der Frist' : ''}`),
    });
    const lifted = await rawOpen(name, (DB_VERSION + 1) * 10, 'neu');
    expect(order).toEqual(['sichern', 'geschlossen']);
    expect(db.isOpen()).toBe(false);
    expect(await readSetting(lifted, 'entwurf')).toEqual({ key: 'entwurf', value: 'vor der Hebung' });
    lifted.close();
    // closed for good: no automatic reopening at the next access (Dexie would open the lifted database with the old code)
    await expect(db.settings.get('entwurf')).rejects.toThrow();
    stop();
  });

  it('r14-wn3 (RV-W34-3): die Frist ist 15 bis 30 s – die Hebung wartet ohnehin, bis dieser Tab schließt', () => {
    expect(VERSIONCHANGE_SAVE_MS).toBeGreaterThanOrEqual(15_000);
    expect(VERSIONCHANGE_SAVE_MS).toBeLessThanOrEqual(30_000);
  });

  it('r14-wn3 (RV-W34-3): ein langsames Sichern (2,5 s, länger als die alte Grenze von 2 s) landet noch vor dem Schließen', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    const closed: boolean[] = [];
    watchVersionChange(db, DB_VERSION, {
      beforeClose: async () => {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        await db.settings.put({ key: 'langsam', value: 'nach 2,5 s' });
      },
      onClosed: ({ timedOut }) => closed.push(timedOut),
    });
    const lifted = await rawOpen(name, (DB_VERSION + 1) * 10, 'neu');
    expect(closed).toEqual([false]);
    expect(await readSetting(lifted, 'langsam')).toEqual({ key: 'langsam', value: 'nach 2,5 s' });
    lifted.close();
  });

  it('hängt das Sichern, schließt der Tab nach der Frist trotzdem und meldet „nach der Frist“ (Obergrenze greift)', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    const closed: boolean[] = [];
    const bound = 300; // the bound as a parameter: VERSIONCHANGE_SAVE_MS (20 s) would hold the test for 20 s
    watchVersionChange(db, DB_VERSION, { beforeClose: () => new Promise<void>(() => undefined), onClosed: ({ timedOut }) => closed.push(timedOut) }, bound);
    const t0 = Date.now();
    const lifted = await rawOpen(name, (DB_VERSION + 1) * 10);
    expect(closed).toEqual([true]);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(bound - 50);
    expect(Date.now() - t0).toBeLessThan(VERSIONCHANGE_SAVE_MS);
    lifted.close();
  });

  it('dieselbe Stufe (Dexie repariert das Schema, 60 → 61): Dexies Vorgabe, keine Meldung', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    let closed = 0;
    watchVersionChange(db, DB_VERSION, { beforeClose: async () => undefined, onClosed: () => (closed += 1) });
    const repaired = await rawOpen(name, DB_VERSION * 10 + 1);
    repaired.close();
    expect(closed).toBe(0);
    // Dexie's default closed and will reopen at the next access – at the same stage, as before
    expect(await db.settings.count()).toBe(0);
    expect(db.verno).toBe(DB_VERSION);
    db.close();
  });

  it('nach dem Abmelden gilt wieder Dexies Vorgabe', async () => {
    const name = fresh();
    const db = createDb(name);
    await db.open();
    let closed = 0;
    const stop = watchVersionChange(db, DB_VERSION, { beforeClose: async () => undefined, onClosed: () => (closed += 1) });
    stop();
    const lifted = await rawOpen(name, (DB_VERSION + 1) * 10);
    lifted.close();
    expect(closed).toBe(0);
    db.close();
    await Dexie.delete(name);
  });
});
