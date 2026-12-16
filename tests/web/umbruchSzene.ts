// The scene of the wrap checks (specs silbentrennung, titelfeld-umbruch): items put straight into the database of the seed's four
// columns, and the titles whose words break (r14-kt): long words, words with „/“, addresses.

import type { Page } from '@playwright/test';

import { gotoReady } from './fixtures';

export const SEED = '/?seed=42&weeks=2&cols=4&perCell=1';
/** The seed's columns (core/store/seed.ts: col-1 … col-4), as the probe of the baseline read them from the database. */
export const COLUMNS = ['col-1', 'col-2', 'col-3', 'col-4'];
export const T = new Date('2026-10-09T10:00:00+02:00').getTime();

/** Words that do not fit a card's title line at any width from 390 to 1440 px (each 34 letters and more). */
export const OVERLONG = [
  'Donaudampfschifffahrtsgesellschaftskapitän',
  'Nachmittagsschichtvorbereitungsbesprechung',
  'Steuererklärungsunterlagenzusammenstellung',
  'Geburtstagsfeiervorbereitungseinkaufsliste',
  'Kraftfahrzeughaftpflichtversicherungsvertrag',
  'Elternsprechtagsterminvereinbarungsformular',
  'Wochenendeinkaufsplanungsbesprechungstermin',
  'Rindfleischetikettierungsüberwachungsaufgaben',
];

/** Titles with „/“ and addresses (KE11). */
export const SLASHED = [
  'Interessen/Projekte und Haushalt/Garten',
  'Besprechung Vormittag/Nachmittag planen',
  'Unterlagen auf https://www.mohrsiebeck.com/buch/steuererklaerung-2026 lesen',
  'Vorlage unter intern.verwaltung.beispielstadt.example.org/antraege/wohnsitz.html holen',
  'Datei Jahresabrechnung.Entwurf.Nebenkosten.Hausverwaltung.pdf ablegen',
];

/** Titles with a word that breaks: an overlong one alone or among short words, and the slashed ones. */
export const FIELD_TITLES = [...OVERLONG.map((w, i) => (i % 2 ? `Termin ${w} mit Anna` : w)), ...SLASHED];

export type Row = Record<string, unknown>;

/** Puts `items` (only them) into the database of the seed's columns, then opens `path`. */
export async function scene(page: Page, items: Row[], path: string): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of rows) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    items,
  );
  await gotoReady(page, path);
}

/** Gives the column a name in the database (read at the next start). */
export async function renameColumn(page: Page, id: string, name: string): Promise<void> {
  await page.evaluate(
    (to) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('columns', 'readwrite');
          const store = tx.objectStore('columns');
          const get = store.get(to.id);
          get.onsuccess = () => store.put({ ...(get.result as object), name: to.name });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { id, name },
  );
}

/** The titles stored in the database. */
export function storedTitles(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => {
          req.result.transaction('items').objectStore('items').getAll().onsuccess = (e) => resolve(((e.target as IDBRequest).result as { title: string }[]).map((r) => r.title));
        };
      }),
  );
}
