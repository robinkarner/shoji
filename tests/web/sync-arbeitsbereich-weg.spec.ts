// Arbeitsbereich im Ordner gelöscht oder geleert (Paket r13-sr2, Anforderung 4, P-SR2-4): Ein verbundenes Gerät legt nie still
// einen neuen Arbeitsbereich an. Ist der Ordner leer, fragt die Sync-Seite „Der Arbeitsbereich ist nicht mehr im Ordner –
// gelöscht oder geleert.“ mit „Neu anlegen“, „Erneut prüfen“, „Anderen Ordner wählen“ und „Trennen“; bis zur Antwort steht nichts
// im Ordner, der Bestand bleibt. „Trennen“ beendet den Abgleich ohne Manifest. Am Touch (iPad 820 px, Handy 390 px) ist der Block
// ganz lesbar und jede Taste mindestens 44 px groß. Liegt ein anderer Arbeitsbereich im Ordner (R13-SR2-B4), nennt es der Block
// „fremder Arbeitsbereich“; „Trennen“ lässt dessen Manifest unverändert, am Touch ebenso lesbar und groß genug. Der Ordner-Dialog liefert einen OPFS-Ordner (dieselbe File System Access API
// wie der echte Dialog).

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FOLDER = 'shoji-weg-test';

async function fakeFolderPicker(page: Page): Promise<void> {
  await page.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  }, FOLDER);
}

type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };

/** Namen der Dateien im Ordner (Pfade). */
function folderFiles(page: Page): Promise<string[]> {
  return page.evaluate(async (name: string) => {
    const out: string[] = [];
    const walk = async (dir: Dir, prefix: string): Promise<void> => {
      for await (const [n, h] of dir.entries()) {
        if (h.kind === 'file') out.push(prefix + n);
        else await walk(h as Dir, `${prefix}${n}/`);
      }
    };
    await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })) as Dir, '');
    return out.sort();
  }, FOLDER);
}

/** Leert den Ordner (ein anderes Gerät: „Trennen und Cloud-Daten löschen“, oder von Hand geleert). */
function emptyFolder(page: Page): Promise<void> {
  return page.evaluate(async (name: string) => {
    const dir = (await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })) as Dir;
    const names: string[] = [];
    for await (const [n] of dir.entries()) names.push(n);
    for (const n of names) await dir.removeEntry(n, { recursive: true });
  }, FOLDER);
}

/** Der Inhalt von manifest.json im Ordner. */
function readManifest(page: Page): Promise<string> {
  return page.evaluate(async (name: string) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
    return (await (await dir.getFileHandle('manifest.json')).getFile()).text();
  }, FOLDER);
}

/** Schreibt manifest.json (ein anderes Gerät legt im selben Ordner einen anderen Arbeitsbereich an). */
function writeManifest(page: Page, text: string): Promise<void> {
  return page.evaluate(
    async ([name, t]) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const w = await (await dir.getFileHandle('manifest.json', { create: true })).createWritable();
      await w.write(t);
      await w.close();
    },
    [FOLDER, text] as const,
  );
}

/** Verbindet den OPFS-Ordner und legt einen neuen Arbeitsbereich an; der erste Lauf ist durch. */
async function connectNewWorkspace(page: Page): Promise<void> {
  await fakeFolderPicker(page);
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
  // a new workspace in the empty folder (after the second look and the confirmation)
  const create = page.getByTestId('sync-create');
  await expect(create).toBeVisible({ timeout: 30_000 });
  await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
  await expect(page.getByTestId('sync-recovery-key')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt', exact: true }).click();
  // the first upload is done (on the touch projects the seed has many records): the run ended, the device file is there
  await expect.poll(async () => (await folderFiles(page)).some((p) => p.startsWith('devices/')), { timeout: 60_000 }).toBe(true);
  await expect(page.getByRole('button', { name: 'Jetzt abgleichen', exact: true })).toBeVisible({ timeout: 60_000 });
}

test.describe('Sync: Arbeitsbereich im Ordner gelöscht', { tag: ['@desktop', '@ipad', '@mobile', '@einstellungen'] }, () => {
  test('nie still neu angelegt: die Wahl „Neu anlegen“ oder „Trennen“, Bestand bleibt; am Touch lesbar, Tasten ≥ 44 px', async ({ page }) => {
    test.setTimeout(150_000);
    await connectNewWorkspace(page);
    const create = page.getByTestId('sync-create');

    // the workspace goes – the next run asks, writes nothing
    await emptyFolder(page);
    await page.getByRole('button', { name: 'Jetzt abgleichen', exact: true }).click();
    await expect(create).toBeVisible({ timeout: 40_000 });
    await expect(create.getByText('Der Arbeitsbereich ist nicht mehr im Ordner – gelöscht oder geleert.')).toBeVisible();
    expect(await folderFiles(page)).toEqual([]);
    // r13-st1 (R13-L-1): the harmless key first – a folder iCloud still loads looks gone; „Neu anlegen“ is never the first
    expect(await create.getByRole('button').allInnerTexts()).toEqual(['Erneut prüfen', 'Neu anlegen', 'Anderen Ordner wählen', 'Trennen']);

    const width = page.viewportSize()?.width ?? 1440;
    if (width <= 820) {
      await expectLesbar(create.getByText('Der Arbeitsbereich ist nicht mehr im Ordner – gelöscht oder geleert.'));
      await expectLesbar(create.getByText(/Neu anlegen legt einen neuen Arbeitsbereich/));
      for (const name of ['Neu anlegen', 'Erneut prüfen', 'Anderen Ordner wählen', 'Trennen']) await expectTouchZiel(create.getByRole('button', { name, exact: true }));
    }
    await create.screenshot({ path: test.info().outputPath(`sync-weg-${test.info().project.name}.png`) });

    // „Trennen“: no manifest, the sync ends
    await create.getByRole('button', { name: 'Trennen', exact: true }).click();
    await expect(create).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ordner', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await folderFiles(page)).toEqual([]);
  });

  // R13-SR2-B4: the folder now holds another workspace (ForeignBlock, „Trennen“ new in r13-sr2)
  test('fremder Arbeitsbereich im Ordner: der Block nennt es, „Trennen“ lässt das fremde Manifest unverändert; am Touch lesbar, Tasten ≥ 44 px', async ({ page }) => {
    test.setTimeout(150_000);
    await connectNewWorkspace(page);
    const own = JSON.parse(await readManifest(page)) as { workspaceId: string };
    // the folder is emptied and another device makes a workspace of its own there
    await emptyFolder(page);
    await writeManifest(page, `${JSON.stringify({ ...own, workspaceId: '1e1e1e1e-1e1e-4e1e-8e1e-1e1e1e1e1e1e' }, null, 2)}\n`);
    await page.getByRole('button', { name: 'Jetzt abgleichen', exact: true }).click();
    const foreign = page.getByTestId('sync-foreign');
    await expect(foreign).toBeVisible({ timeout: 40_000 });
    const text = foreign.getByText(/Dieser Ordner gehört zu einem anderen Arbeitsbereich als bisher/);
    await expect(text).toBeVisible();
    expect(await foreign.getByRole('button').allInnerTexts()).toEqual(['Mit diesem Ordner neu verbinden', 'Trennen', 'Abbrechen']);
    const width = page.viewportSize()?.width ?? 1440;
    if (width <= 820) {
      await expectLesbar(text);
      for (const name of ['Mit diesem Ordner neu verbinden', 'Trennen', 'Abbrechen']) await expectTouchZiel(foreign.getByRole('button', { name, exact: true }));
    }
    await foreign.screenshot({ path: test.info().outputPath(`sync-fremd-${test.info().project.name}.png`) });
    const before = await readManifest(page);

    // „Trennen“: the sync ends, the foreign workspace stays as it is
    await foreign.getByRole('button', { name: 'Trennen', exact: true }).click();
    await expect(foreign).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ordner', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await folderFiles(page)).toEqual(['manifest.json']);
    expect(await readManifest(page)).toBe(before);
  });
});
