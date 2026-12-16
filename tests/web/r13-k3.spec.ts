// r13-k3 (Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b): the daily backup in the real browser, on the test build
// (a dev export: the seed loads at once). Anlauf (no surface):
// - (f) with the switch on and no input, a daily backup in parts is written after REST_MS of rest, at most about 10 s after the
//   start; its parts put together (core assembleBackup, every hash checked) pass the import check and hold every item;
// - an input before that moves the start: the backup begins REST_MS after the last input;
// - a second start on the same day reads the heads only and writes nothing (not due);
// - with the switch off – the default of the whole suite (tests/web/fixtures.ts) – nothing opens `boardy-backups`.
// Main build (Einstellungen › Daten › „Sicherungen“, 23b requirements 4 and 5):
// - the daily backup appears in the list (items, size „ohne Bilder“); after a change „Alles löschen“ takes an event backup first
//   (unchanged data would need none: the daily backup holds them); „Wiederherstellen …“ (asked once more) brings the deleted data
//   set back;
// - „Jetzt sichern“, „Herunterladen“ (<APP_FILE>-<datum>-<grund>.json, read by the import check), „Jetzt sichern“ again without a change
//   writes nothing, „Löschen …“ after a question; an import takes an event backup first.
// Nachbesserung: restoring the oldest of three event backups keeps it (R13-K3-B4) and in view, the focus back on its chip (B5).
// Desktop (mouse) and phone (touch).

import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import type { BackupMeta } from '../../src/core/store/backup';
import { assembleBackup } from '../../src/core/store/backups';
import { REST_MS } from '../../src/core/store/backupRun';
import { parseExportBundle } from '../../src/core/store/repository';

import { dailyBackupOn, expect, gotoReady, test, waitReady } from './fixtures';

interface RunLine {
  request: string;
  startedAt?: number;
  endedAt?: number;
  result?: string;
  reason?: string;
  id?: string;
  parts?: number;
  size?: number;
  pauses: number;
  steps: [number, number][];
}

interface Status {
  mode: string;
  phase: string;
  dailySince?: number;
  runs: RunLine[];
}

/** The backup state the app shows while the switch is set (src/ui/state/backupActions.ts). */
async function status(page: Page): Promise<Status | null> {
  return page.evaluate(() => {
    const s = (window as unknown as { __appBackup?: unknown }).__appBackup;
    return s ? (JSON.parse(JSON.stringify(s)) as Status) : null;
  });
}

/** Waits until the newest run has an outcome; returns it. */
async function finishedRun(page: Page, timeout = 20_000): Promise<RunLine> {
  await expect.poll(async () => (await status(page))?.runs.at(-1)?.result ?? null, { timeout, intervals: [200] }).not.toBeNull();
  return (await status(page))!.runs.at(-1)!;
}

/** Heads and part texts of `boardy-backups` read directly from IndexedDB (not through the app). */
async function readStore(page: Page): Promise<{ heads: BackupMeta[]; parts: { backupId: string; index: number; text: string }[] }> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy-backups');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['heads', 'parts'], 'readonly');
          const heads = tx.objectStore('heads').getAll();
          const parts = tx.objectStore('parts').getAll();
          tx.oncomplete = () => {
            db.close();
            resolve({ heads: heads.result, parts: parts.result });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

async function itemCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const c = req.result.transaction('items', 'readonly').objectStore('items').count();
          c.onsuccess = () => {
            req.result.close();
            resolve(c.result);
          };
        };
      }),
  );
}

test.describe('r13-k3 · Tägliche Sicherung beim Start (Anlauf)', { tag: ['@desktop', '@mobile', '@sicherung'] }, () => {
  test('ohne Eingabe entsteht nach REST_MS Ruhe eine tägliche Sicherung in Teilen, spätestens etwa 10 s nach dem Start; zusammengesetzt besteht sie die Import-Prüfung', async ({ page }) => {
    await dailyBackupOn(page);
    await gotoReady(page, '/');
    const run = await finishedRun(page);
    expect(run).toMatchObject({ request: 'taeglich', result: 'written', pauses: 0 });
    // the first step not before REST_MS after the first frame with data (dailySince), done within about 10 s of it
    const since = (await status(page))!.dailySince!;
    const times = JSON.stringify({ since, startedAt: run.startedAt, endedAt: run.endedAt, steps: run.steps.length });
    expect(run.startedAt! - since, times).toBeGreaterThanOrEqual(REST_MS - 5);
    expect(run.endedAt! - since, times).toBeLessThan(10_000);
    const { heads, parts } = await readStore(page);
    expect(heads).toHaveLength(1);
    const head = heads[0];
    expect(head).toMatchObject({ id: run.id, kind: 'taeglich', name: 'taeglich', date: '2026-10-09' });
    expect(head.parts!.length).toBe(run.parts);
    expect(head.mark).toMatch(/^[0-9a-f]{64}$/);
    const texts = parts.filter((p) => p.backupId === head.id).sort((a, b) => a.index - b.index).map((p) => p.text);
    const bundle = parseExportBundle(JSON.stringify(assembleBackup(head, texts)));
    expect(bundle.items.length).toBe(await itemCount(page));
    expect(bundle.items.length).toBeGreaterThan(200); // the seed: more than one part of items
    expect(head.parts!.filter((p) => p.key === 'items').length).toBeGreaterThan(1);
  });

  test('eine Eingabe vor dem Beginn verschiebt ihn: die Sicherung beginnt REST_MS nach der letzten Eingabe', async ({ page }) => {
    await dailyBackupOn(page);
    await gotoReady(page, '/');
    // an input at about 2.5 s: a key nobody listens to
    await page.waitForFunction(() => performance.now() > 2500);
    const keyAt = await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
      return performance.now();
    });
    const run = await finishedRun(page);
    expect(run.result).toBe('written');
    expect(run.startedAt! - keyAt).toBeGreaterThanOrEqual(REST_MS - 5);
  });

  test('ein zweiter Start am selben Tag liest nur die Köpfe und schreibt nichts', async ({ page }) => {
    await dailyBackupOn(page);
    await gotoReady(page, '/');
    expect((await finishedRun(page)).result).toBe('written');
    await page.reload();
    await waitReady(page);
    expect(await finishedRun(page)).toMatchObject({ result: 'skipped', reason: 'not-due' });
    const { heads, parts } = await readStore(page);
    expect(heads).toHaveLength(1);
    expect(new Set(parts.map((p) => p.backupId))).toEqual(new Set([heads[0].id]));
  });

  test('Schalter aus (Standard der Suite): keine Sicherung, `boardy-backups` wird nicht geöffnet', async ({ page }) => {
    await gotoReady(page, '/');
    await page.waitForFunction(() => performance.now() > 7000, null, { timeout: 15_000 });
    const s = await status(page);
    expect(s).toMatchObject({ mode: 'aus', runs: [] });
    const names = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(names).not.toContain('boardy-backups');
  });
});

test.describe('r13-k3 · Einstellungen › Daten › Sicherungen', { tag: ['@desktop', '@mobile', '@sicherung', '@einstellungen'] }, () => {
  test('die tägliche Sicherung steht in der Liste; „Alles löschen“ sichert vorher; „Wiederherstellen …“ holt den gelöschten Bestand zurück', async ({ page }) => {
    await dailyBackupOn(page);
    await gotoReady(page, '/');
    expect((await finishedRun(page)).result).toBe('written');
    const before = await itemCount(page);
    await gotoReady(page, '/settings');
    const daily = page.getByRole('button', { name: /^Tägliche Sicherung vom .* wiederherstellen$/ });
    await expect(daily).toHaveCount(1);
    await expect(page.getByText(new RegExp(`· ${before} Elemente · [0-9,]+ (kB|MB) ohne Bilder$`))).toBeVisible();
    // a change (a setting is part of the data), then everything deleted – an event backup of the changed data first
    await page.getByRole('button', { name: 'Erledigte ausblenden: An' }).click();
    await page.getByRole('button', { name: 'Alles löschen' }).click();
    await page.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(page.getByText('Alle Daten gelöscht')).toBeVisible();
    expect(await itemCount(page)).toBe(0);
    await expect(page.getByRole('button', { name: /^Sicherung vor „Alles löschen“ vom .* wiederherstellen$/ })).toHaveCount(1);
    // back from the daily backup: the chip, then the question
    await daily.click();
    await expect(page.getByText(new RegExp(`^Sicherung vom .* \\(${before} Elemente, \\d+ Spalten\\) ersetzt den Bestand\\?$`))).toBeVisible();
    await expect(page.getByText('Vorher sichert Shoji den jetzigen Stand.')).toBeVisible();
    await page.getByRole('button', { name: 'Ja, wiederherstellen' }).click();
    await expect(page.getByText('Sicherung wiederhergestellt')).toBeVisible();
    await expect.poll(() => itemCount(page)).toBe(before);
    // the empty state before restoring was backed up as well
    await expect(page.getByRole('button', { name: /^Sicherung vor dem Wiederherstellen vom .* wiederherstellen$/ })).toHaveCount(1);
    await gotoReady(page, '/');
    expect(await itemCount(page)).toBe(before);
  });

  test('„Jetzt sichern“, als Datei speichern, ohne Änderung nichts Neues, „Löschen …“; ein Import sichert vorher', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByText('Noch keine Sicherung – die erste entsteht heute von selbst.')).toBeVisible();
    await page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(page.getByText(/^Gesichert: \d+ Elemente, [0-9,]+ (kB|MB)$/)).toBeVisible();
    await expect(page.getByTestId('backup-row')).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Sicherung von Hand vom .* als Datei speichern$/ }).click()]);
    expect(download.suggestedFilename()).toBe('shoji-2026-10-09-von-hand.json');
    const file = await download.path();
    const saved = parseExportBundle(readFileSync(file, 'utf8'));
    expect(saved.items.length).toBe(await itemCount(page));
    // nothing changed: no second backup
    await page.getByRole('button', { name: 'Jetzt sichern' }).click();
    await expect(page.getByText(/^Nichts geändert seit der Sicherung vom /)).toBeVisible();
    await expect(page.getByTestId('backup-row')).toHaveCount(1);
    // removed after a question
    await page.getByRole('button', { name: /^Sicherung von Hand vom .* löschen$/ }).click();
    await expect(page.getByText(/^Sicherung vom .* löschen\? Sie lässt sich nicht zurückholen\.$/)).toBeVisible();
    await page.getByRole('button', { name: 'Ja, löschen' }).click();
    await expect(page.getByTestId('backup-row')).toHaveCount(0);
    // the saved file imported again: an event backup first („Vor Import“)
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: readFileSync(file) });
    await expect(page.getByTestId('import-summary')).toBeVisible();
    await page.getByTestId('import-summary').getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(page.getByTestId('import-summary')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sicherung vor dem Import vom .* wiederherstellen$/ })).toHaveCount(1);
  });

  test('R13-K3-B4/B5: die älteste von drei Sicherungen „Von Hand“ wiederherstellen – sie bleibt erhalten und sichtbar, der Fokus kehrt an ihren Chip zurück', async ({ page }) => {
    await gotoReady(page, '/settings');
    const now = page.getByRole('button', { name: 'Jetzt sichern' });
    const rows = page.getByTestId('backup-row');
    // a change between the backups: the setting „Erledigte ausblenden“ the other way round (part of the data)
    const toggle = () => page.locator('[aria-label^="Erledigte ausblenden: "][aria-pressed="false"]').click();
    const pressed = page.locator('[aria-label^="Erledigte ausblenden: "][aria-pressed="true"]');
    const stateOfOldest = await pressed.getAttribute('aria-label');
    for (let i = 0; i < 3; i++) {
      if (i > 0) await toggle();
      await now.click();
      await expect(rows).toHaveCount(i + 1);
    }
    await toggle(); // one more change: the backup before restoring is written
    const oldest = (await readStore(page)).heads.sort((a, b) => a.at - b.at)[0];
    await rows.nth(2).getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ }).click();
    await page.getByRole('button', { name: 'Ja, wiederherstellen' }).click();
    await expect(page.getByText('Sicherung wiederhergestellt')).toBeVisible();
    await expect(pressed).toHaveAttribute('aria-label', stateOfOldest!);
    // the backup before restoring came first; the restored one is still stored and still shown (the fourth row), its chip focused
    const heads = (await readStore(page)).heads.sort((a, b) => b.at - a.at);
    expect(heads.map((h) => h.name)).toEqual(['vor-wiederherstellen', 'von-hand', 'von-hand', 'von-hand']);
    expect(heads.at(-1)!.id).toBe(oldest.id);
    await expect(rows).toHaveCount(4);
    await expect(page.getByRole('button', { name: /^Alle \d+ zeigen$/ })).toHaveCount(0);
    await expect(rows.nth(3).getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ })).toBeFocused();
    // Esc and „Abbrechen“ give the focus back as well
    await rows.nth(3).getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ }).click();
    await expect(page.getByTestId('backup-question')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('backup-question')).toHaveCount(0);
    await expect(rows.nth(3).getByRole('button', { name: /^Sicherung von Hand vom .* wiederherstellen$/ })).toBeFocused();
  });
});
