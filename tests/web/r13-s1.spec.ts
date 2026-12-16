// Paket r13-s1 – Sync-Format v2 im Browser (Anforderungen 4, 6, 12, 13; seit r13-s2 auf der Seite „Sync & Geräte“, Speicherort
// „Ordner“, statt im Abschnitt „Sync (experimentell)“ der Einstellungen): Der Ordner-Dialog wird über das Origin Private
// File System nachgestellt (showDirectoryPicker liefert einen OPFS-Ordner – dieselbe File System Access API, die der echte
// Dialog liefert). Geprüft: anlegen (verschlüsselt, Manifest, Gerätedatei, kein Klartext im Ordner), Wiederherstellungsschlüssel
// einmal zeigen (Kopieren, Esc schluckt, „Ich habe ihn sicher aufbewahrt“), kein Klartext-Hinweis mehr, beitreten auf einem
// zweiten Gerät (eigener Browser-Kontext = eigene Datenbank und eigener OPFS; der Ordner wird wie vom Cloud-Client kopiert):
// Tippfehler mit Meldung am Feld, richtiger Schlüssel → Bestand von Gerät A. AES-GCM läuft dabei über expo-crypto im Browser
// (WebCrypto), nicht über die Vitest-Attrappe.

import type { Page } from '@playwright/test';

import { SYNC_FORMAT } from '../../src/core/sync/workspace';
import { expect, fixClock, freezeDevServer, gotoReady, test } from './fixtures';

const FOLDER = 'kalender-sync-test';

/** Ordner-Dialog: liefert einen OPFS-Unterordner (ohne Nutzergeste, ohne echten Dialog). */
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
        if (h.kind !== 'file') {
          await walk(h as Dir, `${prefix}${n}/`);
          continue;
        }
        try {
          out[prefix + n] = await (await (h as FileSystemFileHandle).getFile()).text();
        } catch (e) {
          // r13-su2: a file gone while listing (Chrome's swap file of a write that just closed) – the next look sees the folder settled
          if ((e as DOMException).name !== 'NotFoundError') throw e;
        }
      }
    };
    await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })) as Dir, '');
    return out;
  }, FOLDER);
}

/** Dateien in den Ordner eines anderen Kontexts legen (wie der Cloud-Client sie auf das zweite Gerät bringt). */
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

/** Seit r13-s2: die Seite „Sync & Geräte“ (aus den Einstellungen) und dort der Speicherort „Ordner“. */
async function pickFolderOnSyncPage(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await expect(page).toHaveURL(/\/sync$/);
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
}

test.describe('r13-s1 Sync-Format v2: anlegen, Schlüssel zeigen, beitreten', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('Gerät A legt verschlüsselt an und zeigt den Schlüssel einmal; Gerät B tritt mit dem Schlüssel bei und bekommt den Bestand', async ({ page, browser, baseURL }) => {
    test.setTimeout(180_000);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await fakeFolderPicker(page);
    await gotoReady(page, '/settings');

    // A: eine erkennbare Änderung, dann den (leeren) Ordner wählen → neuer Arbeitsbereich
    const firstColumn = page.getByRole('textbox', { name: 'Spaltenname' }).first();
    await firstColumn.fill('Sync-Probe');
    await firstColumn.press('Enter');
    // r13-s2: kein Klartext-Hinweis, stattdessen der Hinweis auf die Verschlüsselung – auf der Seite „Sync & Geräte“
    await page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await expect(page.getByText(/unverschlüsselt/)).toHaveCount(0);
    await expect(page.getByText(/Alles wird auf diesem Gerät verschlüsselt/)).toBeVisible();
    await page.getByRole('button', { name: 'Ordner', exact: true }).click();
    // r13-su1 (V-4): the folder of a cloud client is empty only after a second look (~10 s), then it asks before creating
    const create = page.getByTestId('sync-create');
    await expect(create).toBeVisible({ timeout: 30_000 });
    await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
    const keyBlock = page.getByTestId('sync-recovery-key');
    await expect(keyBlock).toBeVisible();
    const code = (await page.getByTestId('sync-recovery-code').innerText()).trim();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);

    // Kopieren legt genau den Schlüssel in die Zwischenablage
    await keyBlock.getByRole('button', { name: 'Kopieren' }).click();
    await expect(keyBlock.getByRole('button', { name: 'Kopiert' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
    // Esc schluckt: der Schlüssel bleibt stehen (er wird nur dieses eine Mal gezeigt), die Seite bleibt offen
    await page.keyboard.press('Escape');
    await expect(keyBlock).toBeVisible();
    await expect(page).toHaveURL(/\/sync$/);

    // Ordner: Manifest (verschlüsselt), Log, Snapshot, Gerätedatei – nirgends Klartext des Bestands, nirgends der Schlüssel
    // r13-su2 (P-SU2-2, L-78): the log may come in sections (`<id>.<n>.jsonl` before the current `<id>.jsonl`)
    await expect.poll(async () => Object.keys(await readFolder(page)).sort().join(' ')).toMatch(/^devices\/\S+\.json( log\/\S+\.jsonl)+ manifest\.json snapshot\/\S+\.json$/);
    const files = await readFolder(page);
    const manifest = JSON.parse(files['manifest.json']) as { format: string; formatVersion: number; encryption: { alg: string } | null };
    // r13-rb1 (N191): a workspace made now says the neutral format name
    expect(manifest).toMatchObject({ format: SYNC_FORMAT, formatVersion: 2, encryption: { alg: 'AES-256-GCM' } });
    const all = JSON.stringify(files);
    for (const secret of ['Sync-Probe', 'Medizin', 'Sport', code, code.replace(/-/g, '')]) expect(all).not.toContain(secret);

    await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
    await expect(keyBlock).toHaveCount(0);

    // B: eigener Kontext (eigene Datenbank, eigener OPFS), der Ordner kommt wie über den Cloud-Client
    const contextB = await browser.newContext({ baseURL, viewport: page.viewportSize() ?? undefined });
    const pageB = await contextB.newPage();
    const errorsB: string[] = [];
    pageB.on('pageerror', (err) => errorsB.push(err.message));
    await freezeDevServer(pageB);
    await fixClock(pageB);
    await fakeFolderPicker(pageB);
    await gotoReady(pageB, '/settings');
    await writeFolder(pageB, files);
    await pickFolderOnSyncPage(pageB);
    const join = pageB.getByTestId('sync-join');
    await expect(join).toBeVisible();
    const input = pageB.getByTestId('sync-join-input');

    // Tippfehler: Meldung am Feld, nichts gebunden
    const typo = `${code.slice(0, -1)}${code.endsWith('0') ? '2' : '0'}`;
    await input.fill(typo);
    await join.getByRole('button', { name: 'Beitreten' }).click();
    await expect(join.getByText(/Tippfehler/)).toBeVisible();

    // richtig, tolerant eingegeben (klein, Leerzeichen statt Bindestrichen)
    await input.fill(code.toLowerCase().replace(/-/g, ' '));
    await join.getByRole('button', { name: 'Beitreten' }).click();
    await expect(join).toHaveCount(0);
    // gleicher Seed auf beiden Geräten: je nach Stand die Wahl – dann den Stand aus dem Ordner übernehmen
    const adopt = pageB.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
    await expect(adopt.or(pageB.getByText(/^Zuletzt /)).first()).toBeVisible();
    if (await adopt.isVisible()) {
      await adopt.click();
      await pageB.getByRole('button', { name: 'Ja, übernehmen' }).click();
    }
    await expect(pageB.getByText(/^Zuletzt /)).toBeVisible();
    await pageB.getByRole('button', { name: 'Schließen', exact: true }).click(); // back to the settings
    await expect(pageB.getByRole('textbox', { name: 'Spaltenname' }).first()).toHaveValue('Sync-Probe', { timeout: 15_000 });
    await expect(pageB.getByTestId('sync-recovery-key')).toHaveCount(0); // B zeigt keinen Schlüssel (nur das anlegende Gerät)
    expect(errorsB).toEqual([]);
    await contextB.close();
  });
});
