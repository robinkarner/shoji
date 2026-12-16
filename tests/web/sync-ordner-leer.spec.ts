// Leerer Ordner eines Cloud-Diensts (Paket r13-su1, V-4; ADR 0023): Der Ordner im Browser wird von einem Cloud-Dienst gefüllt
// (iCloud für Windows, OneDrive, Dropbox …) und listet verzögert. Ist er leer, sieht der Abgleich nach etwa 10 s ein zweites
// Mal nach und fragt erst dann „Der Ordner ist leer – neuen Arbeitsbereich anlegen?“ – vorher steht nichts im Ordner, auch
// nicht beim Rest der iOS-Probe (`shoji-probe/`). „Neu anlegen“ legt an und zeigt den Wiederherstellungsschlüssel. Am Touch
// (iPad 820 px, Handy 390 px) ist der Block ganz lesbar und jede Taste mindestens 44 px groß. Der Ordner-Dialog liefert einen
// OPFS-Ordner (dieselbe File System Access API wie der echte Dialog).

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FOLDER = 'shoji-leer-test';

/** Ordner-Dialog: liefert einen OPFS-Unterordner mit dem Rest einer iOS-Probe (shoji-probe/x/ping.json). */
async function fakeFolderPicker(page: Page): Promise<void> {
  await page.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      const probe = await (await root.getDirectoryHandle('shoji-probe', { create: true })).getDirectoryHandle('x', { create: true });
      const w = await (await probe.getFileHandle('ping.json', { create: true })).createWritable();
      await w.write('{"ping":1}');
      await w.close();
      return root;
    };
  }, FOLDER);
}

/** Namen der Dateien im Ordner (Pfade). */
function folderFiles(page: Page): Promise<string[]> {
  return page.evaluate(async (name: string) => {
    const out: string[] = [];
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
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

test.describe('Sync: leerer Ordner eines Cloud-Diensts', { tag: ['@desktop', '@ipad', '@mobile', '@einstellungen'] }, () => {
  test('erst nach zweitem Blick und Bestätigung ein neuer Arbeitsbereich; am Touch lesbar, Tasten ≥ 44 px', async ({ page }) => {
    test.setTimeout(120_000);
    await fakeFolderPicker(page);
    await page.goto('/sync');
    await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Ordner', exact: true }).click();

    // two looks about 10 s apart, then the question – nothing written before it
    const create = page.getByTestId('sync-create');
    await expect(create).toBeVisible({ timeout: 30_000 });
    expect(await folderFiles(page)).toEqual(['shoji-probe/x/ping.json']);
    await expect(page.getByTestId('sync-recovery-key')).toHaveCount(0);
    // r13-st1 (R13-L-1): the harmless key first – „Neu anlegen“ is never the first
    expect(await create.getByRole('button').allInnerTexts()).toEqual(['Erneut prüfen', 'Neu anlegen', 'Anderen Ordner wählen']);

    const width = page.viewportSize()?.width ?? 1440;
    if (width <= 820) {
      await expectLesbar(create.getByText('Der Ordner ist leer – neuen Arbeitsbereich anlegen?'));
      await expectLesbar(create.getByText(/vielleicht noch nicht ganz hier angekommen/));
      for (const name of ['Neu anlegen', 'Erneut prüfen', 'Anderen Ordner wählen']) await expectTouchZiel(create.getByRole('button', { name, exact: true }));
    }
    // the block as an image for the Nachweis (test-results, per project)
    await create.screenshot({ path: test.info().outputPath(`sync-leer-${test.info().project.name}.png`) });

    await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
    await expect(page.getByTestId('sync-recovery-key')).toBeVisible({ timeout: 30_000 });
    await expect(create).toHaveCount(0);
    // r13-su2 (P-SU2-2, L-78): the log may come in sections (`<id>.<n>.jsonl` before the current `<id>.jsonl`)
    await expect.poll(async () => (await folderFiles(page)).filter((p) => !p.startsWith('shoji-probe/')).join(' ')).toMatch(/^devices\/\S+\.json( log\/\S+\.jsonl)+ manifest\.json snapshot\/\S+\.json$/);
    expect(await folderFiles(page)).toContain('shoji-probe/x/ping.json');
  });
});
