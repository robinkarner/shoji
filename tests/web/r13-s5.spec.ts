// Paket r13-s5 – Mitnehmen: Export und Import als Paket (Anforderungen 2 bis 6). Geprüft im Browser: (1) „Alles exportieren
// (ZIP)“ lädt <APP_FILE>-<Datum>.zip herunter; entpackt: manifest.json (Format, Version, Zählungen, SHA-256 je Datei stimmen),
// README.txt, daten.json (Dokumente ohne Text, nur mit Pfad; keine gerätelokale Einstellung), je Dokument eine .md mit YAML-Kopf,
// pinnwaende/Allgemein.canvas (JSON Canvas), kalender.ics; (2) dieses Paket, in einem Editor geändert (ein Text ergänzt, ein
// Element dazu), mit „Importieren …“ und „Zusammenführen“: Zusammenfassung vorher, danach neues Element und Konfliktkopie im
// Bestand, EIN Rückgängig-Schritt in der Kopfzeile bringt den Stand vorher; (3) ein Obsidian-Tresor als ZIP wird zu Dokumenten,
// das Bild wird gezählt und genannt.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import type { Download, Page } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { PACKAGE_FORMAT } from '../../src/core/exchange/exportPackage';
import { expect, gotoReady, test } from './fixtures';

type Files = Record<string, Uint8Array>;

async function downloadPackage(page: Page): Promise<{ name: string; files: Files }> {
  const [download] = (await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Alles als ZIP exportieren: Herunterladen' }).click()])) as [Download, unknown];
  const path = await download.path();
  return { name: download.suggestedFilename(), files: unzipSync(new Uint8Array(readFileSync(path))) };
}

const text = (files: Files, path: string) => strFromU8(files[path] ?? new Uint8Array());

interface Data {
  items: { id: string; title: string; columnId: string; week: string; sortKey: string; createdAt: number; updatedAt: number }[];
  documents: { id: string; file: string; title: string; markdown?: string }[];
  settings: Record<string, unknown>;
}

async function pickForImport(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
  await chooser.setFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
}

test.describe('r13-s5 Export und Import als Paket', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('Alles exportieren (ZIP): entpackt lesbar, Prüfsummen stimmen, der Text steht nur in den .md-Dateien', async ({ page }) => {
    await gotoReady(page, '/settings');
    const { name, files } = await downloadPackage(page);
    expect(name).toBe('shoji-2026-10-09.zip');
    const paths = Object.keys(files);
    expect(paths[0]).toBe('manifest.json');
    for (const p of ['README.txt', 'daten.json', 'kalender.ics', 'pinnwaende/Allgemein.canvas']) expect(paths).toContain(p);
    const manifest = JSON.parse(text(files, 'manifest.json')) as { format: string; formatVersion: number; minReaderVersion: number; counts: Record<string, number>; files: Record<string, string> };
    // r13-rb1 (N191): a package exported now says the neutral format name
    expect(manifest).toMatchObject({ format: PACKAGE_FORMAT, formatVersion: 2, minReaderVersion: 2 });
    expect(Object.keys(manifest.files).sort()).toEqual(paths.filter((p) => p !== 'manifest.json').sort());
    for (const [p, sum] of Object.entries(manifest.files)) expect(createHash('sha256').update(files[p]).digest('hex'), p).toBe(sum);
    const data = JSON.parse(text(files, 'daten.json')) as Data;
    expect(manifest.counts.items).toBe(data.items.length);
    expect(data.documents.length).toBeGreaterThan(0);
    for (const doc of data.documents) {
      expect(doc.markdown).toBeUndefined();
      expect(text(files, doc.file).startsWith(`---\nid: "${doc.id}"\ntitel: `)).toBe(true);
    }
    expect(Object.keys(data.settings)).not.toContain('theme');
    expect(Object.keys(data.settings)).not.toContain('hiddenColumnIds');
    expect(text(files, 'README.txt')).toMatch(/^Shoji – Export vom 09\.10\.2026, \d\d:\d\d\n/);
    expect(text(files, 'kalender.ics')).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect((JSON.parse(text(files, 'pinnwaende/Allgemein.canvas')) as { nodes: unknown[] }).nodes.length).toBeGreaterThan(0);
  });

  test('Import mit „Zusammenführen“: Zusammenfassung, neues Element und Konfliktkopie; EIN Schritt rückgängig', async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/settings');
    const before = (await downloadPackage(page)).files;
    const data = JSON.parse(text(before, 'daten.json')) as Data;
    const edited = data.documents[0];
    const added = { ...data.items[0], id: 'paket-neu', title: 'Aus dem Paket', updatedAt: data.items[0].updatedAt + 1 };
    const changed: Files = {
      ...before,
      'daten.json': strToU8(JSON.stringify({ ...data, items: [...data.items, added] })),
      [edited.file]: strToU8(`${text(before, edited.file)}\nIm Editor ergänzt.\n`),
    };
    await pickForImport(page, 'paket-2026-10-09.zip', zipSync(changed));
    const block = page.getByTestId('import-summary');
    await expect(block.getByText(new RegExp(`^Paket \\(Format 2\\): \\d+ Spalten, ${data.items.length + 1} Elemente, ${data.documents.length} Dokumente, 1 Pinnwand · vom `))).toBeVisible();
    await expect(block.getByText('2 Dateien seit dem Export verändert – der geänderte Text wird übernommen')).toBeVisible();
    await expect(block.getByRole('button', { name: 'Art des Imports: Zusammenführen' })).toHaveAttribute('aria-pressed', 'true');
    await block.getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(page.getByText('Import · 1 neu · 1 Konfliktkopie')).toBeVisible();
    await expect(block).toHaveCount(0);

    const after = (await downloadPackage(page)).files;
    const afterData = JSON.parse(text(after, 'daten.json')) as Data;
    expect(afterData.items.map((i) => i.id)).toContain('paket-neu');
    const afterDoc = afterData.documents.find((d) => d.id === edited.id);
    const body = text(after, afterDoc?.file ?? '');
    expect(body).toContain('**Konfliktkopie**');
    expect(body).toContain('Im Editor ergänzt.');

    // one step back from the topbar: the state before the import
    await page.getByRole('button', { name: 'Schließen', exact: true }).click();
    await page.getByRole('button', { name: /^Rückgängig: Import zusammengeführt/ }).click();
    await expect(page.getByText(/^Rückgängig: Import zusammengeführt/)).toBeVisible();
    await gotoReady(page, '/settings');
    const undone = JSON.parse(text((await downloadPackage(page)).files, 'daten.json')) as Data;
    expect(undone.items.map((i) => i.id)).not.toContain('paket-neu');
    const undoneDoc = undone.documents.find((d) => d.id === edited.id);
    expect(undoneDoc).toEqual(edited);
  });

  test('Obsidian-Tresor als ZIP: jede .md wird ein Dokument, das SVG-Bild bleibt als Verweis', async ({ page }) => {
    await gotoReady(page, '/settings');
    const root = join(__dirname, '..', 'fixtures', 'obsidian-tresor');
    const vault: Files = {};
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const full = join(dir, n);
        if (statSync(full).isDirectory()) walk(full);
        else vault[`Mein Tresor/${relative(root, full).split('\\').join('/')}`] = new Uint8Array(readFileSync(full));
      }
    };
    walk(root);
    await pickForImport(page, 'Mein Tresor.zip', zipSync(vault));
    const block = page.getByTestId('import-summary');
    await expect(block.getByText('4 Markdown-Dateien → 4 Dokumente')).toBeVisible();
    // r13-s6 (Robin N061 V322, media): pictures the notes point at become media; this vault's one is an SVG – it stays a reference
    await expect(block.getByText('1 SVG-Bild bleibt als Verweis (SVG wird noch nicht unterstützt)')).toBeVisible();
    await expect(block.getByRole('button', { name: 'Art des Imports: Ersetzen' })).toHaveCount(0); // Markdown only adds
    await block.getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(page.getByText('Import · 4 neu')).toBeVisible();
    const data = JSON.parse(text((await downloadPackage(page)).files, 'daten.json')) as Data;
    expect(data.documents.map((d) => d.title)).toEqual(expect.arrayContaining(['Willkommen im Tresor', 'Reiseplan Sommer (Projekte)', 'Notiz ohne Titel (Projekte › Ideen)']));
  });
});
