// Sync-Seite: Arbeitsbereich und Sync-Bericht (Paket r13-sic2, Anforderung 5): Unter „Speicherort“ steht der Arbeitsbereich gekürzt
// (die ersten 8 Zeichen der ID des Manifests) mit der Zahl der Elemente; „Sync-Bericht kopieren“ legt einen Text ohne Inhalte in die
// Zwischenablage – Speicherart, Arbeitsbereich gekürzt, Elementzahl, Geräte mit Schema-Version, kein Ordnername, kein Titel, nie die
// ganze ID. Am Touch (iPad 820 px, Handy 390 px) ist die Zeile ganz lesbar und die Taste mindestens 44 px groß. Der Ordner-Dialog
// liefert einen OPFS-Ordner (dieselbe File System Access API wie der echte Dialog); die Zwischenablage ist nachgestellt.

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FOLDER = 'shoji-bericht-test';

async function fakeFolderAndClipboard(page: Page): Promise<void> {
  await page.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    const copied: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = copied;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
  }, FOLDER);
}

/** The workspace id of the manifest in the folder. */
function manifestId(page: Page): Promise<string> {
  return page.evaluate(async (name: string) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    const text = await (await (await dir.getFileHandle('manifest.json')).getFile()).text();
    return (JSON.parse(text) as { workspaceId: string }).workspaceId;
  }, FOLDER);
}

test.describe('Sync: Arbeitsbereich und Sync-Bericht', { tag: ['@desktop', '@ipad', '@mobile', '@einstellungen'] }, () => {
  test('Arbeitsbereich gekürzt mit Elementzahl; der Bericht ohne Ordnername und ohne Titel; am Touch lesbar, Taste ≥ 44 px', async ({ page }) => {
    test.setTimeout(150_000);
    await fakeFolderAndClipboard(page);
    await page.goto('/sync');
    await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Ordner', exact: true }).click();
    const create = page.getByTestId('sync-create');
    await expect(create).toBeVisible({ timeout: 30_000 });
    await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
    await expect(page.getByTestId('sync-recovery-key')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Jetzt abgleichen', exact: true })).toBeVisible({ timeout: 60_000 });

    const id = await manifestId(page);
    const row = page.getByTestId('sync-workspace');
    await expect(row).toContainText(new RegExp(`${id.slice(0, 8)}… · \\d+ Elemente?`));
    await expect(row).not.toContainText(id);
    const items = Number(/· (\d+) Element/.exec((await row.innerText()) ?? '')?.[1]);

    const copy = page.getByRole('button', { name: 'Sync-Bericht kopieren', exact: true });
    await copy.click();
    await expect(page.getByRole('button', { name: 'Kopiert', exact: true })).toBeVisible();
    const report = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? '');
    expect(report).toContain(`Arbeitsbereich: ${id.slice(0, 8)}…`);
    expect(report).toContain(`Elemente: ${items}`);
    expect(report).toContain('Speicherart: Ordner im Browser');
    expect(report).toMatch(/\(dieses Gerät\) · web · App .+ · Schema \d+/);
    // no contents: neither the folder's name nor the whole id nor any title of the data on this device
    const titles = await page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const req = indexedDB.open('boardy');
          req.onsuccess = () => {
            const all = req.result.transaction('items').objectStore('items').getAll();
            all.onsuccess = () => resolve((all.result as { title: string }[]).map((r) => r.title).filter((t) => t.length > 3));
          };
          req.onerror = () => resolve([]);
        }),
    );
    for (const secret of [FOLDER, id, ...titles]) expect(report).not.toContain(secret);
    // R13-SIC2-B4: the folder in the browser gives no upload values – the report says so, the state stays „Aktuell“
    expect(report).toContain('- Upload-Stand: vom Speicher nicht gemeldet');
    await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell');

    // R13-SIC2-B1/B4: a Windows copy of this device's own file and one of the manifest – the run goes through (no „Pfad … nicht
    // erlaubt“), the own copy goes after the own file, the manifest's copy is counted on the page and in the report
    const ownFile = (await folderFiles(page, 'devices')).find((n) => n.endsWith('.json'))!;
    await putFile(page, `devices/${ownFile.replace(/\.json$/, '')} (1).json`, await readFile(page, `devices/${ownFile}`));
    await putFile(page, 'manifest (1).json', await readFile(page, 'manifest.json'));
    await page.getByRole('button', { name: 'Jetzt abgleichen', exact: true }).click();
    await expect.poll(() => folderFiles(page, 'devices'), { timeout: 60_000 }).toEqual([ownFile]);
    await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const copies = page.getByTestId('sync-cloud-copies');
    await expect(copies).toHaveText('Im Ordner: 1 Kopie des Manifests – nichts geht verloren; jedes Gerät führt seine eigenen zusammen.');
    // the button keeps saying „Kopiert“; pressed again it copies the report anew
    await page.getByRole('button', { name: 'Kopiert', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.length)).toBe(2);
    const second = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? '');
    expect(second).toContain('- Kopien: 0 (Manifest: 1)');

    const width = page.viewportSize()?.width ?? 1440;
    if (width <= 820) {
      await expectLesbar(row.getByText(new RegExp(`${id.slice(0, 8)}… · \\d+ Elemente?`)));
      await expectLesbar(page.getByText('Zustand ohne Inhalte – für die Fehlersuche weitergeben', { exact: true }));
      await expectLesbar(copies);
      await expectTouchZiel(page.getByRole('button', { name: 'Kopiert', exact: true }));
    }
    await page.getByTestId('sync-workspace').locator('..').screenshot({ path: test.info().outputPath(`sync-bericht-${test.info().project.name}.png`) });
    await copies.locator('..').screenshot({ path: test.info().outputPath(`sync-kopien-${test.info().project.name}.png`) });
  });
});

/** The file names of a folder below the test folder (OPFS). */
function folderFiles(page: Page, dir: string): Promise<string[]> {
  return page.evaluate(
    async ([name, sub]) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const at = await root.getDirectoryHandle(sub, { create: true });
      const out: string[] = [];
      for await (const [n, h] of (at as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file') out.push(n);
      return out.sort();
    },
    [FOLDER, dir] as const,
  );
}

async function readFile(page: Page, path: string): Promise<string> {
  return page.evaluate(
    async ([name, p]) => {
      let at = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const parts = p.split('/');
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part);
      return (await (await at.getFileHandle(parts.at(-1)!)).getFile()).text();
    },
    [FOLDER, path] as const,
  );
}

async function putFile(page: Page, path: string, text: string): Promise<void> {
  await page.evaluate(
    async ([name, p, t]) => {
      let at = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const parts = p.split('/');
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true });
      const w = await (await at.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(t);
      await w.close();
    },
    [FOLDER, path, text] as const,
  );
}
