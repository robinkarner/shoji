// Paket r13-s6 – Medien, Anlauf (Anforderungen 1 bis 3, grobe Kriterien a bis c): ein Bild im Web in ein Dokument einfügen.
// Geprüft im Browser bei 1440 mit der Maus: (1) ein großes Foto aus der Zwischenablage (ein paste-Ereignis mit DataTransfer – die
// Zwischenablage des Rechners bleibt unberührt) wird auf 2048 px verkleinert, als JPEG mit Vorschau 512 px gespeichert; der Text
// trägt nur `![Tafel Mathe](assets/sha256-….jpg)`; die Bytes liegen allein in der Datenbank `boardy-assets` (ArrayBuffer, ihr
// SHA-256 ist die Id), die Haupt-Datenbank `boardy` hält keinen binären Wert und keinen langen Text; der Leser zeigt das Bild,
// nach Neuladen wieder, nach Strg+Z ist der Link weg, nach Strg+Y das Bild wieder da; (2) über „Bild einfügen“ (Dateiwahl) bleibt
// ein PNG mit Transparenz PNG (ohne Vorschau, klein genug), zweimal dieselbe Datei abgelegt ist EIN Medium, ein SVG wird mit
// Hinweis abgelehnt; (3) ein Link auf ein Medium, das dieses Gerät nicht hat, zeigt „Bild fehlt auf diesem Gerät“ statt eines
// kaputten Bildes.
// Rest des Pakets: (4) als Text eingefügte data:-Bilder werden Medien (R13-S6-B4); (5) Pinnwand: ein Foto auf die Fläche gelegt
// wird eine Bildkarte im Seitenverhältnis, zeigt die 512-px-Vorschau (R13-S6-B3), übersteht Neuladen, die Breite am Griff behält
// das Seitenverhältnis, die Beschreibung in den Details ist ihr Name, Rückgängig nimmt eins nach dem anderen; (6) ein zweiter
// Browser-Kontext über das nachgestellte GitHub sieht das Bild eines Dokuments (Vorschau beim Abgleich, das Original beim Öffnen),
// im Repo nur versiegelte Dateien unter assets/; (7) iPad 820 mit Touch: die Werkzeugleiste der Details-Leiste bricht ausgewogen
// 4 + 3 um (R13-S6-B1; seit r13-g16 neun Chips, 4 + 5 mit dem Paar Einrücken/Ausrücken zusammen, R13-G16-B2); (8) Nachbesserung R13-S6-B7: ein drittes Gerät, das das Original nie geöffnet hat, exportiert das Paket mit
// dem Original – vorher aus dem Sync-Ziel geholt; (9) R13-S6-B8: am Handy öffnet eine Bildkarte ihre Route image/[id].

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { Browser, Download, Locator, Page } from '@playwright/test';
import { unzipSync } from 'fflate';

import { FakeGitHub } from '../fakes/githubFake';
import { dateiNeu, pinnwandWerkzeug } from './ansicht';
import { boxOf, expect, expectAddress, fixClock, freezeDevServer, gotoReady, mouseDrag, test, timedMouse } from './fixtures';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const field = (page: Page): Locator => pane(page).getByRole('textbox', { name: 'Dokument' });
const toast = (page: Page): Locator => page.getByRole('alert');
const readImage = (page: Page): Locator => pane(page).locator('[data-readcard] img');

const LINK = /!\[([^\]]*)\]\(assets\/(sha256-[0-9a-f]{64})\.(jpg|png)\)/g;

async function openLibrary(page: Page, query = ''): Promise<void> {
  await page.goto(`/dateien${query}`);
  await expect(library(page)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** A new document with a title and a first line, the field focused at its end; its id. */
async function newDocument(page: Page, title: string, line: string): Promise<string> {
  // r13-gk2 (N187, SPEZ §7): „Neues Dokument“ is a row of „+ Neu ▾“ in the head of the file list
  await dateiNeu(page, 'Dokument');
  await expectAddress(page, /^\/dateien\?doc=/);
  const id = new URL(page.url()).searchParams.get('doc')!;
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(line);
  return id;
}

/** Every row of an object store of a database (opened without a version: never lifts it). */
async function rows<T>(page: Page, db: string, store: string): Promise<T[]> {
  return page.evaluate(
    ([name, storeName]) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const d = req.result;
          const all = d.transaction(storeName, 'readonly').objectStore(storeName).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            d.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    [db, store] as const,
  );
}

const storedText = async (page: Page, id: string) => (await rows<{ id: string; markdown: string }>(page, 'boardy', 'documents')).find((d) => d.id === id)?.markdown;

interface AssetRow {
  id: string;
  kind: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  preview?: { mime: string; bytes: number; width: number; height: number };
  origin: { source: string; name?: string; originalBytes?: number; originalMime?: string };
}

/** The main database: no binary value and no string over 10 000 characters in any store (the place bytes would take). */
async function mainDatabaseHoldsNoBytes(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const d = req.result;
          const names = Array.from(d.objectStoreNames);
          const tx = d.transaction(names, 'readonly');
          const found: string[] = [];
          const walk = (v: unknown, path: string): void => {
            if (v instanceof ArrayBuffer || ArrayBuffer.isView(v) || v instanceof Blob) found.push(`${path}: binär`);
            else if (typeof v === 'string' && v.length > 10_000) found.push(`${path}: ${v.length} Zeichen`);
            else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
          };
          let open = names.length;
          for (const n of names) {
            const all = tx.objectStore(n).getAll();
            all.onsuccess = () => {
              walk(all.result, n);
              if (--open === 0) {
                d.close();
                resolve(found);
              }
            };
          }
        };
      }),
  );
}

/** The bytes of a medium in `boardy-assets`: type, size, whether they are an ArrayBuffer, and their SHA-256 (the id). */
async function storedBytes(page: Page, id: string, variant: 'full' | 'preview') {
  return page.evaluate(
    ([assetId, v]) =>
      new Promise<{ mime: string; size: number; arrayBuffer: boolean; hash: string } | null>((resolve, reject) => {
        const req = indexedDB.open('boardy-assets');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const d = req.result;
          const get = d.transaction('bytes', 'readonly').objectStore('bytes').get(`${assetId}|${v}`);
          get.onsuccess = async () => {
            d.close();
            const row = get.result as { mime: string; data: ArrayBuffer } | undefined;
            if (!row) return resolve(null);
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', row.data));
            const hash = `sha256-${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`;
            resolve({ mime: row.mime, size: row.data.byteLength, arrayBuffer: row.data instanceof ArrayBuffer, hash });
          };
        };
      }),
    [id, variant] as const,
  );
}

/** An image made in the page (canvas) as a File: a gradient photo, or a logo with a transparent border. */
const IMAGE_MAKER = `async (spec) => {
  const c = document.createElement('canvas');
  c.width = spec.width;
  c.height = spec.height;
  const ctx = c.getContext('2d');
  if (spec.transparent) {
    ctx.fillStyle = 'teal';
    ctx.fillRect(40, 20, spec.width - 80, spec.height - 40);
  } else {
    const g = ctx.createLinearGradient(0, 0, spec.width, spec.height);
    g.addColorStop(0, 'navy');
    g.addColorStop(1, 'gold');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, spec.width, spec.height);
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = i % 2 ? 'white' : 'black';
      ctx.fillRect((i * 97) % spec.width, (i * 53) % spec.height, 30, 30);
    }
  }
  const blob = await new Promise((r) => c.toBlob(r, spec.type, 0.95));
  return new File([blob], spec.name, { type: spec.type });
}`;

interface ImageSpec {
  name: string;
  type: string;
  width: number;
  height: number;
  transparent?: boolean;
}

/** Fires a paste (or a drop) of image files on the writing field, as the browser does. */
async function pasteImages(page: Page, specs: ImageSpec[], kind: 'paste' | 'drop' = 'paste'): Promise<void> {
  await field(page).evaluate(
    async (el, { maker, list, how }) => {
      const make = (0, eval)(maker) as (s: ImageSpec) => Promise<File>;
      const data = new DataTransfer();
      for (const s of list) data.items.add(await make(s));
      if (how === 'paste') el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      else {
        el.dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }));
        el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
      }
    },
    { maker: IMAGE_MAKER, list: specs, how: kind },
  );
}

/** The bytes of an image made in the page, for the file chooser. */
async function imageBuffer(page: Page, spec: ImageSpec): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ maker, s }) => {
      const file = await ((0, eval)(maker) as (x: ImageSpec) => Promise<File>)(s);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    { maker: IMAGE_MAKER, s: spec },
  );
  return Buffer.from(base64, 'base64');
}

/** The image the read card shows: its address kind and its natural size once loaded. */
async function shownImage(page: Page): Promise<{ scheme: string; width: number; height: number; alt: string }> {
  const img = readImage(page).first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  return img.evaluate((el: HTMLImageElement) => ({ scheme: el.src.slice(0, el.src.indexOf(':')), width: el.naturalWidth, height: el.naturalHeight, alt: el.alt }));
}

test.describe('r13-s6 Medien: Bild im Dokument (Web)', { tag: ['@desktop', '@dokument'] }, () => {
  test('Foto einfügen: verkleinert gespeichert, Bytes nur in `boardy-assets`, sichtbar nach Neuladen, Strg+Z und Strg+Y', async ({ page }) => {
    await openLibrary(page);
    const id = await newDocument(page, 'Tafelbild', 'Vom Montag.');
    // the typing ends as its own undo step (Esc saves and reads), then writing again for the image
    await page.keyboard.press('Escape');
    await expect.poll(() => storedText(page, id)).toBe('Vom Montag.');
    await page.keyboard.press('Control+e');
    await expect(field(page)).toBeFocused();
    await field(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));

    await pasteImages(page, [{ name: 'Tafel Mathe.jpg', type: 'image/jpeg', width: 3000, height: 1500 }]);
    await expectFieldValue(field(page), /^Vom Montag\.\n\n!\[Tafel Mathe\]\(assets\/sha256-[0-9a-f]{64}\.jpg\)$/);
    const text = await fieldValue(field(page));
    const assetId = [...text.matchAll(LINK)][0][2];
    await expect.poll(() => storedText(page, id)).toBe(text);

    // the record: made smaller (long edge 2048), JPEG with a 512 px preview; nothing of the bytes in it
    const asset = (await rows<AssetRow>(page, 'boardy', 'assets')).find((a) => a.id === assetId)!;
    expect(asset).toMatchObject({ kind: 'image', mime: 'image/jpeg', width: 2048, height: 1024, preview: { mime: 'image/jpeg', width: 512, height: 256 }, origin: { source: 'paste', name: 'Tafel Mathe.jpg', originalMime: 'image/jpeg' } });
    expect(asset.bytes).toBeLessThan(2_000_000);
    expect(await rows(page, 'boardy', 'asset_refs')).toContainEqual({ ownerKind: 'document', ownerId: id, assetId });
    // the bytes: only in `boardy-assets`, as ArrayBuffer, their hash is the id
    expect(await storedBytes(page, assetId, 'full')).toEqual({ mime: 'image/jpeg', size: asset.bytes, arrayBuffer: true, hash: assetId });
    expect(await storedBytes(page, assetId, 'preview')).toMatchObject({ mime: 'image/jpeg', size: asset.preview!.bytes, arrayBuffer: true });
    expect(await mainDatabaseHoldsNoBytes(page)).toEqual([]);

    // the reader shows it from the store
    await page.keyboard.press('Escape');
    expect(await shownImage(page)).toEqual({ scheme: 'blob', width: 2048, height: 1024, alt: 'Tafel Mathe' });

    // after reloading: the same document, the image again
    await page.reload();
    await expect(library(page)).toBeVisible({ timeout: 60_000 });
    await expect(pane(page)).toHaveAttribute('data-pane', id);
    expect(await shownImage(page)).toEqual({ scheme: 'blob', width: 2048, height: 1024, alt: 'Tafel Mathe' });

    // Strg+Z takes the insertion back (the link goes, the medium stays for its cleanup); Strg+Y brings it back with the image
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toContainText('Rückgängig: Text bearbeitet');
    await expect.poll(() => storedText(page, id)).toBe('Vom Montag.');
    await expect(readImage(page)).toHaveCount(0);
    expect((await rows<AssetRow>(page, 'boardy', 'assets')).map((a) => a.id)).toContain(assetId);
    await page.keyboard.press('Control+y');
    await expect.poll(() => storedText(page, id)).toBe(text);
    expect(await shownImage(page)).toEqual({ scheme: 'blob', width: 2048, height: 1024, alt: 'Tafel Mathe' });
    expect(await mainDatabaseHoldsNoBytes(page)).toEqual([]);
  });

  test('„Bild einfügen“ und Ablegen: PNG mit Transparenz bleibt PNG, dieselbe Datei zweimal ist ein Medium, SVG wird abgelehnt', async ({ page }) => {
    await openLibrary(page);
    const id = await newDocument(page, 'Logos', 'Oben.');
    // the file dialog of the image button
    const logo = await imageBuffer(page, { name: 'logo-firma.png', type: 'image/png', width: 300, height: 120, transparent: true });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pane(page).getByRole('button', { name: 'Bild einfügen' }).click()]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles({ name: 'logo-firma.png', mimeType: 'image/png', buffer: logo });
    await expectFieldValue(field(page), /^Oben\.\n\n!\[logo firma\]\(assets\/sha256-[0-9a-f]{64}\.png\)$/);
    const logoId = [...(await fieldValue(field(page))).matchAll(LINK)][0][2];
    const logoRow = (await rows<AssetRow>(page, 'boardy', 'assets')).find((a) => a.id === logoId)!;
    expect(logoRow).toMatchObject({ mime: 'image/png', width: 300, height: 120, origin: { source: 'picker', name: 'logo-firma.png' } });
    expect(logoRow.preview).toBeUndefined(); // no larger than a preview
    expect(await storedBytes(page, logoId, 'preview')).toBeNull();

    // the same photo dropped twice: two links, one medium (its id is the hash of the stored bytes)
    const before = (await rows(page, 'boardy', 'assets')).length;
    const photo = { name: 'IMG_0001.jpg', type: 'image/jpeg', width: 1200, height: 900 };
    await pasteImages(page, [photo], 'drop');
    await expect.poll(async () => [...(await fieldValue(field(page))).matchAll(LINK)].length).toBe(2);
    await pasteImages(page, [photo], 'drop');
    await expect.poll(async () => [...(await fieldValue(field(page))).matchAll(LINK)].length).toBe(3);
    const links = [...(await fieldValue(field(page))).matchAll(LINK)];
    expect(links[1][1]).toBe('Bild'); // a camera's name says nothing about the picture
    expect(links[1][2]).toBe(links[2][2]);
    expect((await rows(page, 'boardy', 'assets')).length).toBe(before + 1);
    expect((await rows<AssetRow>(page, 'boardy', 'assets')).find((a) => a.id === links[1][2])).toMatchObject({ mime: 'image/jpeg', width: 1200, height: 900, origin: { source: 'drop' } });

    // an SVG is refused with a note; the text stays as it was
    const kept = await fieldValue(field(page));
    await field(page).evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'zeichen.svg', { type: 'image/svg+xml' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(toast(page)).toContainText('SVG-Bilder werden noch nicht unterstützt');
    await expectFieldValue(field(page), kept);
    await expect.poll(() => storedText(page, id)).toBe(kept);
    expect(await mainDatabaseHoldsNoBytes(page)).toEqual([]);
    // reading: a small image keeps its own size (never enlarged to the text width), a large one is as wide as the text
    await page.keyboard.press('Escape');
    const logoShown = await shownImage(page);
    expect(logoShown).toMatchObject({ scheme: 'blob', width: 300, height: 120, alt: 'logo firma' });
    const widths = await readImage(page).evaluateAll((list) => list.map((el) => Math.round(el.getBoundingClientRect().width)));
    const text = await pane(page).locator('[data-readcard]').first().evaluate((el) => el.getBoundingClientRect().width);
    expect(widths[0]).toBe(300);
    expect(widths[1]).toBeLessThan(text);
    expect(widths[1]).toBeGreaterThan(300);
  });

  test('ein Link auf ein Medium, das dieses Gerät nicht hat: „Bild fehlt auf diesem Gerät“ statt eines kaputten Bildes', async ({ page }) => {
    await openLibrary(page);
    await newDocument(page, 'Von anderswo', `![Skizze](assets/sha256-${'0'.repeat(64)}.jpg)`);
    await page.keyboard.press('Escape');
    const img = readImage(page);
    await expect(img).toHaveAttribute('alt', 'Skizze');
    await expect.poll(() => img.getAttribute('src')).toMatch(/^data:image\/svg\+xml;charset=utf-8,.*Bild%20fehlt%20auf%20diesem%20Ger%C3%A4t/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  });
});

// --- Rest des Pakets ---------------------------------------------------------------------------------------------------

const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);
const imageCards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard^="canvas-allgemein~asset~"]`);

interface CardRow {
  id: string;
  kind: string;
  refId: string;
  width: number;
  height?: number;
}

/** Drops image files on the pinboard's surface at a page point, as the browser does for files dragged from the system. */
async function dropOnSurface(page: Page, specs: ImageSpec[], at: { x: number; y: number }): Promise<void> {
  await surface(page).evaluate(
    async (el, { maker, list, point }) => {
      const make = (0, eval)(maker) as (s: ImageSpec) => Promise<File>;
      const data = new DataTransfer();
      for (const s of list) data.items.add(await make(s));
      const init = { dataTransfer: data, bubbles: true, cancelable: true, clientX: point.x, clientY: point.y };
      el.dispatchEvent(new DragEvent('dragover', init));
      el.dispatchEvent(new DragEvent('drop', init));
    },
    { maker: IMAGE_MAKER, list: specs, point: at },
  );
}

test.describe('r13-s6 Medien: data:-Bilder als Text (Web)', { tag: ['@desktop', '@dokument'] }, () => {
  test('ein als Text eingefügtes data:-Bild wird ein Medium: im Text nur der Link, kein data: gespeichert', async ({ page }) => {
    await openLibrary(page);
    const id = await newDocument(page, 'Aus dem Netz', 'Kopiert:');
    await page.keyboard.press('Enter');
    // a small PNG as a data: link, pasted as plain text
    const dataUrl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 40;
      c.height = 20;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'crimson';
      ctx.fillRect(0, 0, 40, 20);
      return c.toDataURL('image/png');
    });
    await field(page).evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, `vorher ![Punkt](${dataUrl}) nachher`);
    await expectFieldValue(field(page), /^Kopiert:\nvorher !\[Punkt\]\(assets\/sha256-[0-9a-f]{64}\.png\) nachher$/);
    await expect.poll(async () => (await storedText(page, id)) ?? '').toMatch(/assets\/sha256-/);
    expect(await storedText(page, id)).not.toContain('data:');
    expect(await mainDatabaseHoldsNoBytes(page)).toEqual([]);
    await expect(pane(page).locator('[data-imagebusy]')).toHaveCount(0);
  });
});

test.describe('r13-s6 Medien: Bildkarte auf der Pinnwand (Web)', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('Foto auf die Fläche: Bildkarte im Seitenverhältnis mit Vorschau, Neuladen, nur Breitengriff, Beschreibung, Rückgängig', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    const s = await boxOf(surface(page));
    // a free spot at the bottom right of the start view
    await dropOnSurface(page, [{ name: 'Hafen.jpg', type: 'image/jpeg', width: 3000, height: 1500 }], { x: s.x + s.width - 420, y: s.y + s.height - 260 });
    await expect(imageCards(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(toast(page)).toContainText('Bild auf die Pinnwand gelegt');
    // the placed card is chosen – r13-u3 (U-E4): without the details panel (its description on „⋯ › Details“ or I)
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '1');
    await expect(page.locator('[data-imagepane]')).toHaveCount(0);
    const cardId = (await imageCards(page).getAttribute('data-canvascard'))!;
    const assetId = cardId.split('~')[2];
    const stored = async () => (await rows<CardRow>(page, 'boardy', 'canvas_cards')).find((c) => c.id === cardId);
    await expect.poll(async () => (await stored())?.kind).toBe('image');
    expect(await stored()).toMatchObject({ kind: 'image', refId: assetId, width: 320 });
    expect((await stored())!.height).toBeUndefined();
    // the face: the 512-px preview (never the stored image), filling a card of the picture's aspect (2 : 1)
    const img = imageCards(page).locator('img').first();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(512);
    const b = await boxOf(imageCards(page));
    expect(Math.abs(b.width / b.height - 2)).toBeLessThan(0.05);
    await expect(imageCards(page)).toHaveAttribute('aria-label', 'Bild: ohne Beschreibung');
    // after reloading: still there, still the preview
    await page.reload();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 60_000 });
    await expect.poll(() => imageCards(page).locator('img').first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(512);
    // r13-u3: a choice without the panel stays out of the address – after the reload nothing is chosen, no details open
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '0');
    await expect(page.locator('[data-imagepane]')).toHaveCount(0);
    // the chosen image card has the width pill only, „Breite ändern“ (its height follows the aspect) – r14-pw (E27, L-78: the pills
    // again, as before GK4; überholt: r13-gk4's ONE corner grip „Größe ändern“)
    await imageCards(page).click();
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '1');
    await expect(page.locator(`${SCENE} [data-cardcontrols="${cardId}"] [data-grip="width"]`)).toHaveAccessibleName('Breite ändern');
    await expect(page.locator(`${SCENE} [data-cardcontrols="${cardId}"] [data-grip]`)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${cardId}"] [data-grippill="height"]`), 'no height pill: the aspect').toHaveCount(0);
    // the description: in the details of the chosen card (r13-u3: the click chooses, I opens them), its accessible name after
    // Enter; one undo entry
    await page.keyboard.press('i');
    const desc = page.getByRole('textbox', { name: 'Beschreibung des Bildes' });
    await expect(desc).toBeVisible();
    await desc.fill('Hafen am Abend');
    await desc.press('Enter');
    await expect(imageCards(page)).toHaveAttribute('aria-label', 'Bild: Hafen am Abend');
    await expect.poll(async () => (await rows<{ id: string; alt?: string }>(page, 'boardy', 'assets')).find((a) => a.id === assetId)?.alt).toBe('Hafen am Abend');
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect(imageCards(page)).toHaveAttribute('aria-label', 'Bild: ohne Beschreibung');
    // Strg+Z once more: the card itself; Strg+Y brings it back
    await page.keyboard.press('Control+z');
    await expect(imageCards(page)).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await expect(imageCards(page)).toHaveCount(1);
    expect(await mainDatabaseHoldsNoBytes(page)).toEqual([]);
  });

  // R13-S6-B6 (fixed in the Nachbesserung): a grip's band is 12 px with a mouse; Gesture Handler on the web does not count a first
  // move that leaves the band, and the surface's marquee (4 px) took the press and cancelled the grip – whether it happened hung on
  // a fraction of a pixel (the middle of the band + one step of 6 px). Now the grips block the marquee. Each drag here makes its
  // first step clearly out of the band (20 px, a quick hand): the image card's width (the aspect stays), a note's width and height.
  test('Breite am Griff einer Bildkarte: die Höhe folgt dem Seitenverhältnis, keine feste Höhe; ein schneller erster Schritt aus dem Griff zählt', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    const s = await boxOf(surface(page));
    await dropOnSurface(page, [{ name: 'Hafen.jpg', type: 'image/jpeg', width: 3000, height: 1500 }], { x: s.x + s.width - 420, y: s.y + s.height - 260 });
    await expect(imageCards(page)).toHaveCount(1, { timeout: 20_000 });
    const cardId = (await imageCards(page).getAttribute('data-canvascard'))!;
    const cards = async () => await rows<CardRow>(page, 'boardy', 'canvas_cards');
    const stored = async (id: string) => (await cards()).find((c) => c.id === id);
    await expect.poll(async () => (await stored(cardId))?.width).toBe(320);
    // the common way: the image placed and chosen (r13-u3, U-E4: without its details), Esc, then the grip
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '1');
    await expect(page.locator('[data-imagepane]')).toHaveCount(0);
    await surface(page).focus();
    await page.keyboard.press('Escape');
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '0');
    // r13-gk4 (SPEZ §6.3; überholt: the width or the height grip of the hovered card): the corner grip of the chosen card, pulled
    // to the side (width) or down (height)
    const quickDrag = async (id: string, which: 'width' | 'height', by: number) => {
      const c = page.locator(`${SCENE} [data-canvascard="${id}"]`);
      const b = await boxOf(c);
      if ((await c.getAttribute('data-chosen')) !== '1') {
        // R13-GK4-B5 (L-42: no timer): the choosing press stamped past the double-tap window (DOUBLE_TAP_MS 350) of the release
        // before it, so it is never taken for that release's second press
        const mouse = await timedMouse(page);
        await mouse.click(b.x + b.width / 2, b.y + Math.min(14, b.height / 2), 400);
        await mouse.detach();
        await expect(c).toHaveAttribute('data-chosen', '1');
      }
      // r14-pw (E27, L-78): the right or the bottom pill (its band under it pulls; überholt: r13-gk4's corner grip)
      const grip = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="${which}"]`);
      await expect(grip).toBeVisible();
      const g = await boxOf(grip);
      const from = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
      await mouseDrag(page, from, which === 'width' ? { x: from.x + by, y: from.y } : { x: from.x, y: from.y + by }, { steps: by / 20 });
    };
    await quickDrag(cardId, 'width', 120);
    await expect.poll(async () => (await stored(cardId))!.width, { timeout: 5_000 }).toBeGreaterThan(320);
    expect((await stored(cardId))!.height).toBeUndefined();
    const after = await boxOf(imageCards(page));
    expect(Math.abs(after.width / after.height - 2)).toBeLessThan(0.05);
    // no marquee came of it: only the image card is chosen, if any
    const ui = await page.evaluate(() => (window as unknown as { __appCanvas?: { ui(): { selected: string[] } } }).__appCanvas?.ui().selected ?? []);
    expect(ui.filter((id) => id !== cardId)).toEqual([]);
    // the same for a note's width and a document's (fixed) height with a quick first step (r13-gk4: a note's height follows its
    // text, SPEZ §6.3 – überholt: the note's fixed height)
    const note = 'canvas-allgemein~doc~note-03';
    const n0 = (await stored(note))!;
    await quickDrag(note, 'width', 80);
    await expect.poll(async () => (await stored(note))!.width, { timeout: 5_000 }).toBeGreaterThan(n0.width);
    const doc = 'canvas-allgemein~doc~lib-2';
    await quickDrag(doc, 'height', 60);
    await expect.poll(async () => (await stored(doc))!.height ?? 0, { timeout: 5_000 }).toBeGreaterThan(0);
  });
});

// R13-S6-B8 (Nachbesserung): below 768 px an image card opens its details as the route image/[id], like a note, a document or an
// item card their routes – the picture, its description (editable), the card menu; „Zurück“ and a tap on the card again.
test.describe('r13-s6 Medien: Bildkarte am Handy (390)', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('ein eingefügtes Bild öffnet seine Route: Bild, Beschreibung, Kartenmenü; Zurück; ein Tipp auf die Karte öffnet sie wieder', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    // „Bild einfügen“ – r13-gk2 (N187, SPEZ §6.1): a tool of the pinboard's toolbar on the surface (before: a row of the pinboards'
    // menu; the phone has no drop); in Chrome's touch emulation the file dialog opens on a click, not on a tap (Prüfung 1; H-22
    // asks about the first tap on the device)
    const row = pinnwandWerkzeug(page, 'Bild einfügen');
    await expect(row).toBeVisible();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), row.click()]);
    await chooser.setFiles([{ name: 'Hafen.jpg', mimeType: 'image/jpeg', buffer: await imageBuffer(page, { name: 'Hafen.jpg', type: 'image/jpeg', width: 3000, height: 1500 }) }]);
    // placed and chosen: at the phone its details open as a route (as „+“ opens a new note's)
    await expect(page).toHaveURL(/\/image\/sha256-[0-9a-f]{64}\?card=/, { timeout: 20_000 });
    const pane = page.locator('[data-imagepane]');
    await expect(pane).toBeVisible();
    await expect.poll(() => pane.locator('img').first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 20_000 }).toBe(2048);
    // Sammelrunde 1.1-M (R14-BF-N2): the card menu stands in the route's head beside „Zurück“, the pane has no title of its own
    await expect(page.getByRole('button', { name: 'Kartenmenü' })).toBeVisible();
    await expect(pane.getByRole('button', { name: 'Kartenmenü' })).toHaveCount(0);
    // the route's head has „Zurück“: no second „Schließen“ in the pane
    await expect(pane.getByRole('button', { name: 'Schließen' })).toHaveCount(0);
    const desc = page.getByRole('textbox', { name: 'Beschreibung des Bildes' });
    await desc.fill('Hafen am Abend');
    await desc.press('Enter');
    await page.getByRole('button', { name: 'Zurück' }).tap();
    await expect(page).toHaveURL(/\/pinnwand/);
    await expect(imageCards(page)).toHaveAttribute('aria-label', 'Bild: Hafen am Abend');
    // a tap on the card: its route again, the description kept
    await imageCards(page).tap();
    await expect(page).toHaveURL(/\/image\//);
    await expect(page.getByRole('textbox', { name: 'Beschreibung des Bildes' })).toHaveValue('Hafen am Abend');
  });
});

// --- zweiter Browser-Kontext über das nachgestellte GitHub ---------------------------------------------------------------

const API = 'https://api.github.com/';

interface Device {
  page: Page;
  errors: string[];
  close(): Promise<void>;
}

/** A device: own context (own IndexedDB), the GitHub stand-in behind page.route, clock and dev server as in fixtures.ts (r13-s2). */
async function device(browser: Browser, baseURL: string | undefined, gh: FakeGitHub): Promise<Device> {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    // expected API answers: 404 of a folder or file not there yet, 422 of a media file there already
    if (/^Failed to load resource/.test(msg.text()) && msg.location().url.startsWith(API)) return;
    errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await freezeDevServer(page);
  await fixClock(page);
  await page.route(`${API}**`, async (route) => {
    const req = route.request();
    const r = gh.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
  return { page, errors, close: () => context.close() };
}

/** A further device joins with the key and takes the folder's state. */
async function joinGitHub(page: Page, token: string, code: string): Promise<void> {
  await connectGitHub(page, token);
  const join = page.getByTestId('sync-join');
  await expect(join).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('sync-join-input').fill(code);
  await join.getByRole('button', { name: 'Beitreten' }).click();
  const adopt = page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
  await expect(adopt.or(page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible({ timeout: 60_000 });
  if (await adopt.isVisible()) {
    await adopt.click();
    await page.getByRole('button', { name: 'Ja, übernehmen' }).click();
  }
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell');
}

async function connectGitHub(page: Page, token: string): Promise<void> {
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden', { timeout: 60_000 });
  await page.getByRole('button', { name: 'GitHub', exact: true }).click();
  await page.getByLabel('Repo', { exact: true }).fill('anna/kalender-sync');
  await page.getByLabel('Zugriffsschlüssel', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click();
}

test.describe('r13-s6 Medien: zweites Gerät über GitHub', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('ein Bild erreicht den zweiten Browser-Kontext: Vorschau beim Abgleich, Original beim Öffnen; im Repo nur versiegelte Dateien', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const gh = new FakeGitHub();
    const A = await device(browser, baseURL, gh);
    const B = await device(browser, baseURL, gh);
    // A: a document with a photo
    await openLibrary(A.page);
    const id = await newDocument(A.page, 'Urlaubsfoto', 'Am Meer.');
    await pasteImages(A.page, [{ name: 'Meer.jpg', type: 'image/jpeg', width: 2400, height: 1600 }]);
    await expectFieldValue(field(A.page), /assets\/sha256-/, { timeout: 20_000 });
    const assetId = [...(await fieldValue(field(A.page))).matchAll(LINK)][0][2];
    await A.page.keyboard.press('Escape');
    await expect.poll(async () => (await storedText(A.page, id)) ?? '').toMatch(/assets\/sha256-/);
    // A connects: the workspace, the log – and the media files
    await connectGitHub(A.page, gh.token);
    const keyBlock = A.page.getByTestId('sync-recovery-key');
    await expect(keyBlock).toBeVisible({ timeout: 60_000 });
    const code = (await A.page.getByTestId('sync-recovery-code').innerText()).trim();
    await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    // r13-sic2 requirement 7 (L-78: was the old name): a new GitHub connection's default folder is „shoji“
    const mediaFiles = () => [...gh.files.keys()].filter((p) => p.startsWith('shoji/assets/'));
    await expect.poll(() => mediaFiles().length, { timeout: 30_000 }).toBe(2);
    for (const p of mediaFiles()) expect(p).toMatch(/^shoji\/assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/);
    const repo = JSON.stringify([...gh.files]);
    expect(repo).not.toContain(assetId);
    expect(repo).not.toContain('Am Meer');
    // B joins with the key and takes the folder's state
    await joinGitHub(B.page, gh.token, code);
    // the preview came along with the run, the stored image not yet
    await expect.poll(() => storedBytes(B.page, assetId, 'preview'), { timeout: 30_000 }).toMatchObject({ mime: 'image/jpeg', arrayBuffer: true });
    expect(await storedBytes(B.page, assetId, 'full')).toBeNull();
    // B opens the document: the reader fetches the stored image from the target and shows it
    await B.page.goto(`/dateien?doc=${id}`);
    await expect(library(B.page)).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => readImage(B.page).first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 30_000 }).toBe(2048);
    expect(await storedBytes(B.page, assetId, 'full')).toMatchObject({ mime: 'image/jpeg', hash: assetId });
    // R13-S6-B7: C joins too and never opens the document – its export fetches the stored image from the target first
    const C = await device(browser, baseURL, gh);
    await joinGitHub(C.page, gh.token, code);
    await expect.poll(() => storedBytes(C.page, assetId, 'preview'), { timeout: 30_000 }).toMatchObject({ mime: 'image/jpeg' });
    expect(await storedBytes(C.page, assetId, 'full')).toBeNull();
    await C.page.goto('/settings');
    const exportChip = C.page.getByRole('button', { name: 'Alles als ZIP exportieren: Herunterladen' });
    await expect(exportChip).toBeVisible({ timeout: 60_000 });
    const [download] = (await Promise.all([C.page.waitForEvent('download'), exportChip.click()])) as [Download, unknown];
    const zip = unzipSync(new Uint8Array(readFileSync(await download.path())));
    const inZip = zip[`assets/${assetId}.jpg`];
    expect(inZip, 'the stored image in the package').toBeDefined();
    expect(`sha256-${createHash('sha256').update(inZip!).digest('hex')}`).toBe(assetId);
    await expect(toast(C.page)).toBeVisible();
    await expect(toast(C.page)).not.toContainText('fehl');
    await expect(C.page.getByTestId('export-fetching')).toHaveCount(0);
    expect(await storedBytes(C.page, assetId, 'full')).toMatchObject({ hash: assetId });
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    expect(C.errors).toEqual([]);
    await A.close();
    await B.close();
    await C.close();
  });
});

test.describe('r13-s6 Medien: Werkzeugleiste am iPad', { tag: ['@ipad', '@details'] }, () => {
  // r13-g16 (G16-E6) added „Einrücken“ and „Ausrücken“ by touch: nine chips; R13-G16-B2 keeps the pair together – 4 + 5
  test('Details-Leiste am iPad 820 (Touch): neun Chips ausgewogen 4 + 5, das Paar Einrücken/Ausrücken zusammen, nie einer allein', async ({ page }) => {
    await gotoReady(page, '/');
    const item = await page.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const all = req.result.transaction('items', 'readonly').objectStore('items').getAll();
            all.onsuccess = () => {
              const it = (all.result as { id: string; week: string; doneAt?: number }[]).find((i) => i.week === '2026-W41' && !i.doneAt);
              req.result.close();
              resolve(it!.id);
            };
          };
        }),
    );
    await gotoReady(page, `/?item=${item}`);
    const d = page.locator(`${SCENE} [data-panel="details"]`);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    await d.getByRole('button', { name: 'Neues Dokument' }).tap();
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    const button = d.getByRole('button', { name: 'Bild einfügen' });
    await expect(button).toBeVisible();
    // every chip of the toolbar (the image chip's row holds the pair in a group of its own)
    const chips = await button
      .locator('..')
      .getByRole('button')
      .evaluateAll((list) => list.map((el) => ({ name: el.getAttribute('aria-label') ?? '', top: Math.round(el.getBoundingClientRect().top) })));
    expect(chips).toHaveLength(9);
    const tops = chips.map((c) => c.top);
    const rowsOfBar = [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
    expect(rowsOfBar).toEqual([4, 5]);
    const top = (name: string) => chips.find((c) => c.name === name)?.top;
    expect(top('Einrücken'), 'the pair in one row').toBe(top('Ausrücken'));
  });
});

// --- Messung: Pinnwand mit 50 Bildkarten ziehen und zoomen (Anf. 5, Gate A ≤ 5 % ausgelassene Frames) ---------------------

interface FrameResult {
  frames: number;
  missed: number;
  missedPct: number;
  p95: number;
  max: number;
  longTasks: number[];
}

/** Starts the rAF logger (dt per frame) and a long-task observer in the page. */
async function startFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __fr: number[]; __lt: number[]; __frOn: boolean; __ltObs?: PerformanceObserver };
    w.__fr = [];
    w.__lt = [];
    w.__frOn = true;
    let last = performance.now();
    const tick = (t: number) => {
      if (!w.__frOn) return;
      w.__fr.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame((t) => {
      last = t;
      requestAnimationFrame(tick);
    });
    try {
      w.__ltObs?.disconnect();
      w.__ltObs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__lt.push(Math.round(e.duration));
      });
      w.__ltObs.observe({ type: 'longtask', buffered: false });
    } catch {
      // no long-task timing in this browser
    }
  });
}

/** Stops the logger: frames, missed frames (dt / 16.7 − 1, rounded, summed), p95 and max of dt, long tasks over 50 ms. */
async function stopFrames(page: Page): Promise<FrameResult> {
  const { fr, lt } = await page.evaluate(() => {
    const w = window as unknown as { __fr: number[]; __lt: number[]; __frOn: boolean; __ltObs?: PerformanceObserver };
    w.__frOn = false;
    w.__ltObs?.disconnect();
    return { fr: w.__fr.slice(), lt: w.__lt.slice() };
  });
  const missed = fr.reduce((n, dt) => n + Math.max(0, Math.round(dt / (1000 / 60)) - 1), 0);
  const sorted = [...fr].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] : 0;
  return {
    frames: fr.length,
    missed,
    missedPct: fr.length + missed ? Math.round((1000 * missed) / (fr.length + missed)) / 10 : 0,
    p95: Math.round(p95 * 10) / 10,
    max: Math.round(Math.max(0, ...fr) * 10) / 10,
    longTasks: lt.filter((d) => d > 50),
  };
}

test.describe('r13-s6 Messung: Pinnwand mit 50 Bildkarten', { tag: ['@desktop', '@pinnwand', '@timing'] }, () => {
  test('50 Bildkarten: ziehen und zoomen mit höchstens 5 % ausgelassenen Frames (Rohdaten .werkstatt/perf)', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    const s = await boxOf(surface(page));
    // zoomed out (Strg+wheel, four notches: about 40 %) so five rows of ten fit below the seed's cards
    await page.mouse.move(s.x + 20, s.y + 20);
    await page.keyboard.down('Control');
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(60);
    }
    await page.keyboard.up('Control');
    await page.waitForTimeout(500);
    // 50 photos in five drops of ten (each its own picture: other size, other content), one row per drop
    for (let row = 0; row < 5; row++) {
      const specs = Array.from({ length: 10 }, (_, i) => ({ name: `Foto ${row}-${i}.jpg`, type: 'image/jpeg', width: 1600 + row * 40 + i * 8, height: 1000 + i * 30 }));
      await dropOnSurface(page, specs, { x: s.x + 30, y: s.y + 270 + row * 110 });
      await expect(imageCards(page)).toHaveCount((row + 1) * 10, { timeout: 60_000 });
    }
    await surface(page).focus();
    await page.keyboard.press('Escape');
    // „Einpassen“: every card in view, then wait until the faces stand
    await page.keyboard.press('1');
    await expect.poll(() => imageCards(page).locator('img').count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(40);
    await page.waitForTimeout(1500);
    // (1) drag an image card: lifted, 40 moves over about 640 ms, held, released; then Strg+Z
    const card = imageCards(page).nth(25);
    const b = await boxOf(card);
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await startFrames(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(from.x + i * 3, from.y);
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(from.x + 12 + i * 8, from.y - i * 4);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(600);
    const drag = await stopFrames(page);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(800);
    // (2) zoom: Strg+wheel, 8 notches out and 8 back in over the cards (the faces switch their level on the way)
    const centre = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    await page.mouse.move(centre.x, centre.y);
    await startFrames(page);
    await page.keyboard.down('Control');
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(40);
    }
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Control');
    await page.waitForTimeout(800);
    const zoom = await stopFrames(page);
    const result = {
      werkzeug: 'tests/web/r13-s6.spec.ts (@timing, Testfassung)',
      szenario: 'Pinnwand mit 50 Bildkarten (+ 12 der Standard-Testdaten), 1440 × 900, ×1',
      ziel: 'höchstens 5 % ausgelassene Frames (Gate A)',
      ziehen: drag,
      zoom,
      karten: await page.locator(`${SCENE} [data-canvascard]`).count(),
      bilderImBild: await imageCards(page).locator('img').count(),
    };
    // R13-H2-L1: one fixed raw file in the workshop, overwritten per run – a measuring run leaves the tree clean; the
    // versioned files in tests/perf/ stay as evidence, the lead copies a new one there only when an acceptance cites it
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const dir = resolve(process.cwd(), '.werkstatt/perf');
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'r13-s6-bildkarten.json'), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`MESSUNG ${JSON.stringify(result)}`);
    expect(drag.missedPct).toBeLessThanOrEqual(5);
    expect(zoom.missedPct).toBeLessThanOrEqual(5);
  });
});
