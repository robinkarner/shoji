// Paket r13-s1b – Robuster Abgleich im Browser (Anforderungen 0 und 4): Der Ordner-Dialog wird wie in r13-s1.spec.ts über das
// Origin Private File System nachgestellt (seit r13-s2 verbunden über die Seite „Sync & Geräte“, Speicherort „Ordner“). Geprüft: (1) der JSON-Import (seit r13-s5 über
// „Importieren …“ mit der Wahl der Art) bietet bei verbundenem Sync „Zusammenführen“ (Standard) oder „Ersetzen (auf allen Geräten) …“ (r13-sr1), „Ersetzen“ fragt ein zweites Mal („löscht auf allen
// verbundenen Geräten“), Esc geht dort eine Stufe zurück, „Zusammenführen“ übernimmt die Datei, ohne den Bestand zu ersetzen; (2) ein verändertes Manifest (Verschlüsselung entfernt,
// R13-S1-B1) hält den Abgleich an: Meldung „Aktion nötig“, im Ordner ändert sich nichts.

import type { Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';

const FOLDER = 'kalender-sync-s1b';

async function fakeFolderPicker(page: Page): Promise<void> {
  await page.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  }, FOLDER);
}

/** Alle Dateien des Ordners als { Pfad: Text }. */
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

async function writeManifest(page: Page, text: string): Promise<void> {
  await page.evaluate(
    async ({ name, body }: { name: string; body: string }) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const w = await (await root.getFileHandle('manifest.json', { create: true })).createWritable();
      await w.write(body);
      await w.close();
    },
    { name: FOLDER, body: text },
  );
}

/**
 * Ordner wählen → neuer, verschlüsselter Arbeitsbereich; den Schlüssel bestätigen. Seit r13-s2 auf der Seite „Sync & Geräte“
 * (aus den Einstellungen über „Sync & Geräte öffnen“, Speicherort „Ordner“); die Seite bleibt offen.
 */
async function connect(page: Page): Promise<void> {
  await fakeFolderPicker(page);
  await gotoReady(page, '/settings');
  await page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
  // r13-su1 (V-4): an empty folder of a cloud client asks first (after a second look ~10 s later)
  const create = page.getByTestId('sync-create');
  await expect(create).toBeVisible({ timeout: 30_000 });
  await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
  const keyBlock = page.getByTestId('sync-recovery-key');
  await expect(keyBlock).toBeVisible();
  await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  await expect(page.getByText(/^Zuletzt /)).toBeVisible();
}

const AT = Date.UTC(2026, 9, 20, 9, 0, 0);
/** Exportdatei mit einer neuen Spalte und einem Element darin. */
const FILE = JSON.stringify({
  version: 1,
  exportedAt: AT,
  columns: [{ id: 'imp-col', name: 'Aus der Datei', colorKey: 'blue', order: 9, createdAt: AT, updatedAt: AT }],
  timeRanges: [],
  settings: {},
  items: [{ id: 'imp-1', title: 'Importiert', columnId: 'imp-col', week: '2026-W43', sortKey: 'a0', createdAt: AT, updatedAt: AT }],
  documents: [],
  itemDocuments: [],
});

test.describe('r13-s1b Import bei verbundenem Sync und verändertes Manifest', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('Import: „Zusammenführen“ oder „Ersetzen (auf allen Geräten) …“ (zweite Rückfrage, Esc zurück); Zusammenführen behält den Bestand', async ({ page }) => {
    test.setTimeout(120_000);
    await connect(page);
    await page.getByRole('button', { name: 'Schließen', exact: true }).click(); // back to the settings
    await expect(page).toHaveURL(/\/settings/);
    const columnsBefore = await page.getByRole('textbox', { name: 'Spaltenname' }).count();

    // r13-s5: one import for ZIP, JSON and Markdown; the kind is chosen in the summary, „Zusammenführen“ is the default
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles({ name: 'sicherung.json', mimeType: 'application/json', buffer: Buffer.from(FILE, 'utf8') });
    const block = page.getByTestId('import-summary');
    await expect(block.getByText(/^JSON-Sicherung: 1 Spalte, 1 Element, 0 Dokumente, 0 Pinnwände/)).toBeVisible();
    await expect(block.getByRole('button', { name: 'Art des Imports: Zusammenführen' })).toHaveAttribute('aria-pressed', 'true');

    // Ersetzen fragt ein zweites Mal; Esc geht eine Stufe zurück, nicht ganz hinaus
    await block.getByRole('button', { name: 'Art des Imports: Ersetzen' }).click();
    // r13-sr1 requirement 1: the line says first that the data set is replaced on every connected device – the chip says so too
    await expect(block.getByText(/^Der Bestand wird auf allen verbundenen Geräten durch die Datei ersetzt/)).toBeVisible();
    await block.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }).click();
    await expect(page.getByText('Ersetzen löscht auf allen verbundenen Geräten, was nicht in der Datei steht. Wirklich ersetzen?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ja, ersetzen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(block.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' })).toBeVisible();
    await expect(page).toHaveURL(/\/settings/);

    await block.getByRole('button', { name: 'Art des Imports: Zusammenführen' }).click();
    await block.getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(page.getByText(/^Import · 2 neu/)).toBeVisible();
    // eine Spalte mehr, die bisherigen bleiben
    await expect(page.getByRole('textbox', { name: 'Spaltenname' })).toHaveCount(columnsBefore + 1);
    await expect(page.getByRole('textbox', { name: 'Spaltenname' }).last()).toHaveValue('Aus der Datei');
  });

  test('R13-S1-B1: Verschlüsselung im Manifest entfernt → „Aktion nötig“, nichts geschrieben; echtes Manifest zurück → es geht weiter', async ({ page }) => {
    test.setTimeout(120_000);
    await connect(page);
    const files = await readFolder(page);
    const manifest = files['manifest.json'];
    await writeManifest(page, JSON.stringify({ ...JSON.parse(manifest), encryption: null }, null, 2));
    const tampered = await readFolder(page);

    await page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    const block = page.getByTestId('sync-tampered');
    await expect(block).toBeVisible();
    await expect(block.getByText(/Manifest im Sync-Ordner wurde verändert/)).toBeVisible();
    expect(await readFolder(page)).toEqual(tampered);

    await writeManifest(page, manifest);
    await block.getByRole('button', { name: 'Erneut prüfen' }).click();
    await expect(block).toHaveCount(0);
    await expect(page.getByText(/^Zuletzt /)).toBeVisible();
  });
});
