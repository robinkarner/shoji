// Ein gewählter Ordner, der nicht antwortet (Paket r14-ko, Auftrag runde14-1.1-marke-1, KE5; Robin N214 zum iCloud-Ordner am PC: „man
// kann es auswählen, aber dann passiert halt nichts. Also auch in der UI nicht von Sushi.“): 20 Sekunden nach dem Schließen des
// Ordner-Dialogs sagt die Seite „Sync & Geräte“ es in einem Satz; antwortet der Ordner, geht der Satz wieder weg. Während der Dialog
// offen ist, läuft keine Zeit. Nothing is cancelled: the run goes on where it stood. The folder of the test is an OPFS folder behind a
// gate (the File System Access API of the real dialog); the 20 seconds are fired by the test (its timer is caught by its length), so
// nothing waits for real time. The rule itself: tests/unit/folderSilence.test.ts.

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { expectLesbar } from './lesbarkeit';

type Probe = { __ko: { closeDialog: () => void; open: () => void; twenty: (() => void)[] } };

/** The dialog closes and the folder answers when the test says; timers of exactly 20 s wait for the test. */
async function silentFolder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const g = globalThis as unknown as Probe & { showDirectoryPicker: unknown };
    let closeDialog!: () => void;
    let open!: () => void;
    const dialog = new Promise<void>((resolve) => (closeDialog = resolve));
    const gate = new Promise<void>((resolve) => (open = resolve));
    g.__ko = { closeDialog, open, twenty: [] };
    const realTimeout = globalThis.setTimeout.bind(globalThis);
    globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms !== 20_000) return realTimeout(fn, ms, ...rest);
      g.__ko.twenty.push(fn);
      return realTimeout(() => undefined, 600_000);
    }) as typeof setTimeout;
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    /** A folder whose every answer waits for the gate. */
    const gated = (real: Dir): object => ({
      kind: 'directory',
      name: real.name,
      getDirectoryHandle: async (name: string, o?: object) => {
        await gate;
        return gated((await real.getDirectoryHandle(name, o)) as Dir);
      },
      getFileHandle: async (name: string, o?: object) => {
        await gate;
        return real.getFileHandle(name, o);
      },
      removeEntry: async (name: string) => {
        await gate;
        return real.removeEntry(name);
      },
      entries: async function* () {
        await gate;
        yield* real.entries();
      },
    });
    g.showDirectoryPicker = async () => {
      const root = (await (await navigator.storage.getDirectory()).getDirectoryHandle('shoji-still-test', { create: true })) as Dir;
      await dialog;
      return gated(root);
    };
  });
}

const call = (page: Page, what: 'closeDialog' | 'open') => page.evaluate((k) => (globalThis as unknown as Probe).__ko[k](), what);
const running = (page: Page) => page.evaluate(() => (globalThis as unknown as Probe).__ko.twenty.length);
/** The 20 seconds that run last are over. */
const pass = (page: Page) => page.evaluate(() => (globalThis as unknown as Probe).__ko.twenty.at(-1)?.());

test.describe('Sync: der gewählte Ordner antwortet nicht (KE5)', { tag: ['@desktop', '@ipad', '@mobile', '@einstellungen'] }, () => {
  test('keine Zeit, solange der Dialog offen ist; dann der Satz, der Lauf läuft weiter; mit der Antwort geht der Satz', async ({ page }) => {
    await silentFolder(page);
    await page.goto('/sync');
    await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
    const before = await running(page);
    await page.getByRole('button', { name: 'Ordner', exact: true }).click();
    // the dialog is open: no time runs, nothing is said
    await page.waitForTimeout(300);
    expect(await running(page), 'im Dialog läuft keine Zeit').toBe(before);
    const line = page.getByTestId('sync-folder-silent');
    await expect(line).toHaveCount(0);

    await call(page, 'closeDialog');
    await expect.poll(() => running(page), { message: 'mit dem Schließen läuft die Zeit' }).toBe(before + 1);
    await expect(page.getByTestId('sync-state-label')).toHaveText('Gleicht ab …');
    await expect(line).toHaveCount(0);
    await pass(page);
    await expect(line).toBeVisible();
    await expect(line).toHaveText(/^Der Ordner antwortet nicht\. Liegt er in iCloud, .+ vielleicht noch( geladen)?\. Versuch es später noch einmal\.$/);
    // nothing stopped, no advice to pick another one, no error
    await expect(page.getByTestId('sync-state-label')).toHaveText('Gleicht ab …');
    await expect(page.getByTestId('sync-error')).toHaveCount(0);
    await expect(line).not.toContainText('anderen Ordner');
    if ((page.viewportSize()?.width ?? 1440) <= 820) await expectLesbar(line, { name: 'der Satz' });

    await call(page, 'open');
    await expect(line, 'der Ordner antwortet: der Satz ist weg').toHaveCount(0);
    // the run went on from there: the empty folder's question after its second look
    await expect(page.getByTestId('sync-create')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('sync-error')).toHaveCount(0);
  });

  test('ein Ordner, der gleich antwortet: nie ein Satz, auch nach 20 Sekunden nicht', async ({ page }) => {
    await silentFolder(page);
    await page.goto('/sync');
    await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
    await call(page, 'open');
    await call(page, 'closeDialog');
    await page.getByRole('button', { name: 'Ordner', exact: true }).click();
    await expect(page.getByTestId('sync-create')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('sync-folder-silent')).toHaveCount(0);
  });
});
