// r12c/p16c (Auftrag runde12-los-c, Paket 16c; Robin N001 „markdown viewer … markdown schreiben/einfügen“, Konzept §17 „Nie hinter Pro:
// Datenexport“): Markdown files in and out of „Editor & Dateien“.
// - Import: the topbar button „Importieren“ opens the file dialog (several files; .md, .markdown, .txt); two files → two documents in
//   ONE undo step with the toast „2 Dokumente importiert“, the title from the first level-1 heading or else the file name, the text
//   without BOM and with \n; the first file lies on top and opens beside the editor; undo takes both, redo (Strg+Y) brings both back.
//   A file over 200 kB is refused with a hint (the others are imported; if none is left: „Nichts importiert“ without an undo); an
//   old Windows file (no UTF-8) is read as Windows-1252, and its text counts in UTF-8 (P16C-B1).
// - Export: „Als .md speichern“ in the row's menu, in the editor's menu (a text just typed is in the file) and in the chip menu of a
//   task's details: a download named `safeDownloadName(title).md` whose content is the document's Markdown.
// - 1024 and 820 by touch: the button stays in the bar, which does not overflow; 820: import, the route opens; 390: the „+“ menu
//   has „Markdown importieren …“ (no second button in the phone bar).
// The system dialog is answered with Playwright's file chooser (setFiles on the dialog's <input type=file>); the real operating-system
// dialog and the native picker are not covered (Handtest H-5 in tests/HANDTESTS.md). The button that opens the dialog is pressed with
// click() also in the touch cases: in Chromium's touch emulation a tap (CDP touch events) calls input.click() with user activation, but
// the dialog never reaches Playwright's file chooser (probe 2026-10-23: the same press as mouse click does) – a gap of the
// emulation, not of the app; the tap on a real device is part of H-5, its case stands as `test.fixme` until then (P16C-B3).
// Console errors fail every case (fixtures.ts).

import { readFileSync } from 'node:fs';

import type { Locator, Page } from '@playwright/test';

import { dateiNeuKnopf } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const row = (page: Page, id: string): Locator => library(page).locator(`[data-docrow="${id}"]`);
const rowButton = (page: Page, id: string): Locator => row(page, id).getByRole('button', { name: /^(Dokument|Notiz): / });
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const toast = (page: Page): Locator => page.getByRole('alert');
const bar = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
/**
 * r13-gk3 (SPEZ N187 §3.2): the import is the row „Markdown importieren …“ of the menu „Ansicht“ – `importButton(page).click()`
 * opens the menu and presses it (before a button of the bar, „Markdown-Dateien importieren“).
 */
const importButton = (page: Page) => ({
  click: async () => {
    await bar(page).locator('[data-viewmenu]').click();
    await page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitem', { name: 'Markdown importieren …' }).click();
  },
});
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const menuItem = (page: Page, name: string): Locator => page.getByRole('menuitem', { name });

interface StoredDoc {
  id: string;
  title: string;
  markdown: string;
  kind?: string;
}

async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}
const storedDocs = (page: Page) => readStore<StoredDoc>(page, 'documents');
const storedLinks = (page: Page) => readStore<{ itemId: string; documentId: string; sort: number }>(page, 'item_documents');

async function openLibrary(page: Page): Promise<void> {
  await page.goto('/dateien');
  await expect(library(page)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

interface UploadFile {
  name: string;
  text: string;
  /** The file's bytes: UTF-8 (default), or Windows-1252 as an old Windows editor saves (latin1 for its letters). */
  encoding?: 'utf8' | 'latin1';
}

/** The trigger opens the system dialog; Playwright answers it with these files (the dialog must allow several and name the endings). */
async function pickFiles(page: Page, files: UploadFile[], trigger: () => Promise<void>): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  expect(chooser.isMultiple(), 'the import dialog takes several files').toBe(true);
  expect(await chooser.element().getAttribute('accept')).toBe('text/markdown,.md,.markdown,.txt');
  await chooser.setFiles(files.map((f) => ({ name: f.name, mimeType: 'text/markdown', buffer: Buffer.from(f.text, f.encoding ?? 'utf8') })));
}

/** File name the app derives from a title (platform/files/types.ts safeDownloadName) plus .md. */
const exportName = (title: string): string => `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`;

const PACKLISTE: UploadFile = { name: 'packliste.md', text: '# Packliste Triest\n\n- [ ] Pass\n- [ ] Regenjacke\n' };
// a Windows editor's file: byte order mark and CRLF, no heading → the title is the file name
const WOCHENENDE: UploadFile = { name: 'wochenende-plan.md', text: '﻿Ohne Überschrift\r\nzweite Zeile\r\n' };

test.describe('r12c/p16c: Markdown importieren und exportieren bei 1440 (Maus)', { tag: ['@desktop', '@dokument'] }, () => {
  test('zwei Dateien → zwei Dokumente in einem Rückgängig-Schritt; Titel aus Überschrift bzw. Dateiname; Rückgängig und Wiederholen', async ({ page }) => {
    await openLibrary(page);
    const before = await storedDocs(page);
    await pickFiles(page, [PACKLISTE, WOCHENENDE], () => importButton(page).click());
    await expect(toast(page)).toContainText('2 Dokumente importiert');
    await expect.poll(async () => (await storedDocs(page)).length).toBe(before.length + 2);
    const docs = await storedDocs(page);
    const a = docs.find((d) => d.title === 'Packliste Triest')!;
    const b = docs.find((d) => d.title === 'wochenende-plan')!;
    expect(a, 'title from the heading').toBeTruthy();
    expect(b, 'title from the file name, without the ending').toBeTruthy();
    // the text stays as the file said (BOM gone, line breaks \n); documents of their own, hanging on nothing
    expect(a).toMatchObject({ kind: 'document', markdown: PACKLISTE.text });
    expect(b).toMatchObject({ kind: 'document', markdown: 'Ohne Überschrift\nzweite Zeile\n' });
    const links = await storedLinks(page);
    expect(links.some((l) => l.documentId === a.id || l.documentId === b.id)).toBe(false);
    // the list: the first file on top, the second right below; the first stands open beside the list
    await expect(rowButton(page, a.id)).toContainText('Packliste Triest');
    await expect(rowButton(page, b.id)).toContainText('wochenende-plan');
    const order = await library(page).locator('[data-docrow]').evaluateAll((els) => els.slice(0, 2).map((e) => e.getAttribute('data-docrow')));
    expect(order).toEqual([a.id, b.id]);
    await expectAddress(page, `/dateien?doc=${a.id}`);
    await expect(pane(page)).toHaveAttribute('data-pane', a.id);

    // ONE step takes both away, and brings both back
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(row(page, a.id)).toHaveCount(0);
    await expect(row(page, b.id)).toHaveCount(0);
    expect((await storedDocs(page)).length).toBe(before.length);
    await page.keyboard.press('Control+y');
    await expect(row(page, a.id)).toHaveCount(1);
    await expect(row(page, b.id)).toHaveCount(1);
    expect((await storedDocs(page)).length).toBe(before.length + 2);
  });

  test('eine Datei über 200 kB wird mit Hinweis abgelehnt, die übrigen kommen herein; bleibt keine übrig: „Nichts importiert“ ohne Rückgängig', async ({ page }) => {
    await openLibrary(page);
    const before = (await storedDocs(page)).length;
    const huge: UploadFile = { name: 'riesig.md', text: `# Riesig\n${'x'.repeat(210_000)}` };
    const small: UploadFile = { name: 'klein.md', text: 'ein Satz' };
    await pickFiles(page, [huge, small], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert · „riesig.md“ ist zu groß (höchstens 200 kB)');
    await expect.poll(async () => (await storedDocs(page)).length).toBe(before + 1);
    const docs = await storedDocs(page);
    expect(docs.some((d) => d.title === 'klein')).toBe(true);
    expect(docs.some((d) => d.title === 'Riesig')).toBe(false);
    // a single file opens at once
    const klein = docs.find((d) => d.title === 'klein')!;
    await expectAddress(page, `/dateien?doc=${klein.id}`);

    // exactly 200 kB still goes in; nothing left → the hint alone, nothing written, no undo in the toast
    await pickFiles(page, [{ name: 'gerade.txt', text: 'y'.repeat(200_000) }], () => importButton(page).click());
    await expect.poll(async () => (await storedDocs(page)).length).toBe(before + 2);
    await pickFiles(page, [huge], () => importButton(page).click());
    await expect(toast(page)).toContainText('Nichts importiert: „riesig.md“ ist zu groß (höchstens 200 kB)');
    await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toHaveCount(0);
    expect((await storedDocs(page)).length).toBe(before + 2);
  });

  test('eine alte Windows-Datei (nicht UTF-8) kommt mit ihren Umlauten herein; ist ihr Text über 200 kB, wird sie mit Namen abgelehnt, die übrige kommt herein (P16C-B1)', async ({ page }) => {
    await openLibrary(page);
    const before = (await storedDocs(page)).length;
    await pickFiles(page, [{ name: 'gruesse.txt', text: '# Grüße aus Wien\nÄpfel, Öl, Süßes\n', encoding: 'latin1' }], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert');
    await expect.poll(async () => (await storedDocs(page)).some((d) => d.title === 'Grüße aus Wien')).toBe(true);
    expect((await storedDocs(page)).find((d) => d.title === 'Grüße aus Wien')!.markdown).toBe('# Grüße aus Wien\nÄpfel, Öl, Süßes\n');
    // 199 000 bytes as a file, 202 000 as UTF-8 text (3000 × „ä“): refused by its name, not the whole import
    const latin: UploadFile = { name: 'alt-windows.txt', text: `${'ä'.repeat(3000)}${'x'.repeat(196_000)}`, encoding: 'latin1' };
    await pickFiles(page, [{ name: 'klein.md', text: 'ein Satz' }, latin], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert · „alt-windows.txt“ ist zu groß (höchstens 200 kB)');
    await expect.poll(async () => (await storedDocs(page)).length).toBe(before + 2);
    expect((await storedDocs(page)).some((d) => d.title === 'klein')).toBe(true);
  });

  test('ein Filter oder eine Suche, die das Neue verdecken würde, wird zurückgesetzt', async ({ page }) => {
    await openLibrary(page);
    await library(page).getByRole('button', { name: 'Notizen', exact: true }).click();
    await library(page).getByRole('textbox', { name: 'Dokumente durchsuchen' }).fill('zzzz');
    await pickFiles(page, [PACKLISTE], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert');
    const id = (await storedDocs(page)).find((d) => d.title === 'Packliste Triest')!.id;
    await expect(rowButton(page, id)).toBeVisible();
    await expect(library(page).getByRole('textbox', { name: 'Dokumente durchsuchen' })).toHaveValue('');
    await expect(library(page).getByRole('button', { name: 'Alle', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Als .md speichern: Menü der Zeile und Menü des Editors – Dateiname aus dem Titel, Inhalt = Markdown, auch der eben getippte Text', async ({ page }) => {
    await openLibrary(page);
    // a title with characters a file name cannot hold
    const original: UploadFile = { name: 'rundreise.md', text: '# Rundreise: Süd/Nord?\n\nÄpfel & Birnen\n' };
    await pickFiles(page, [original], () => importButton(page).click());
    await expect.poll(async () => (await storedDocs(page)).some((d) => d.title === 'Rundreise: Süd/Nord?')).toBe(true);
    const doc = (await storedDocs(page)).find((d) => d.title === 'Rundreise: Süd/Nord?')!;

    // the row's menu
    await rowButton(page, doc.id).click({ button: 'right' });
    const [first] = await Promise.all([page.waitForEvent('download'), menuItem(page, 'Als .md speichern').click()]);
    expect(first.suggestedFilename()).toBe('Rundreise- Süd-Nord-.md');
    expect(readFileSync(await first.path(), 'utf8')).toBe(original.text);
    await expect(toast(page)).toContainText('„Rundreise- Süd-Nord-.md“ – Download gestartet');

    // the editor's menu, right after typing (the pending text is saved first)
    await pane(page).getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    const field = pane(page).getByRole('textbox', { name: 'Dokument' });
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('Letzte Zeile');
    await pane(page).getByRole('button', { name: 'Dokument-Menü' }).click();
    const [second] = await Promise.all([page.waitForEvent('download'), menuItem(page, 'Als .md speichern').click()]);
    expect(second.suggestedFilename()).toBe('Rundreise- Süd-Nord-.md');
    expect(readFileSync(await second.path(), 'utf8')).toBe(`${original.text}Letzte Zeile`);
  });

  test('Als .md speichern im Chip-Menü einer Aufgabe', async ({ page }) => {
    await gotoReady(page, '/');
    const link = (await storedLinks(page)).find((l) => l.sort === 0 && l.documentId === `doc-${l.itemId}`);
    expect(link, 'a seed document on a task').toBeTruthy();
    await gotoReady(page, `/?item=${link!.itemId}`);
    await expect(details(page).locator('[data-docchips="ready"]')).toBeVisible();
    const menuButton = details(page).getByRole('button', { name: /^Menü: / }).first();
    const title = (await menuButton.getAttribute('aria-label'))!.slice('Menü: '.length);
    await menuButton.click();
    const [download] = await Promise.all([page.waitForEvent('download'), menuItem(page, 'Als .md speichern').click()]);
    expect(download.suggestedFilename()).toBe(exportName(title));
    const stored = (await storedDocs(page)).find((d) => d.id === link!.documentId)!;
    expect(readFileSync(await download.path(), 'utf8')).toBe(stored.markdown);
  });
});

test.describe('r12c/p16c: Touch bei 1024 @tablet', { tag: ['@tablet', '@dokument'] }, () => {
  test.use({ hasTouch: true });
  // r13-gk3 neu gefasst (SPEZ §3.2): the import is a row of the menu „Ansicht“ – its button is a full target in the bar, the row
  // in the menu too (überholt: „der Knopf „Importieren“ bleibt in der Kopfzeile“)
  test('1024 Touch: „Markdown importieren …“ im Menü „Ansicht“, der Menüknopf ein volles Ziel, die Kopfzeile läuft nicht über', async ({ page }) => {
    await openLibrary(page);
    const menuButton = bar(page).locator('[data-viewmenu]');
    await expect(menuButton).toBeVisible();
    const box = await boxOf(menuButton);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(1024);
    await menuButton.click();
    const row = await boxOf(page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitem', { name: 'Markdown importieren …' }));
    expect(row.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    expect(await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
});

test.describe('r12c/p16c: unter 1024 (820 und 390)', { tag: ['@dokument'] }, () => {
  test('820 Touch: Importieren per Mausklick (Tipp: H-5), die Route des Dokuments öffnet; Zurück führt in die Bibliothek mit dem Neuen oben', { tag: '@ipad' }, async ({ page }) => {
    await openLibrary(page);
    await expect(bar(page).locator('[data-viewmenu]')).toBeVisible();
    expect(await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await pickFiles(page, [PACKLISTE], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert');
    const id = (await storedDocs(page)).find((d) => d.title === 'Packliste Triest')!.id;
    await expectAddress(page, `/doc/${id}`);
    await page.getByRole('button', { name: 'Zurück' }).tap();
    await expectAddress(page, '/dateien');
    const first = await library(page).locator('[data-docrow]').first().getAttribute('data-docrow');
    expect(first).toBe(id);
  });

  // `fixme` until Robin answers H-5 (tests/HANDTESTS.md): the finger's tap opens the dialog on the device; Chromium's touch emulation
  // calls input.click() with user activation, but the dialog never reaches Playwright's file chooser (see the header)
  test('820 Touch: Importieren per Fingertipp öffnet den Dateidialog (H-5)', { tag: '@ipad' }, async ({ page }) => {
    test.fixme(true, 'H-5: the tap reaches no file chooser in Chromium\'s touch emulation; the tap on a real device is Handtest H-5');
    await openLibrary(page);
    await pickFiles(page, [PACKLISTE], () => importButton(page).click());
    await expect(toast(page)).toContainText('1 Dokument importiert');
  });

  // r13-gk2 (N187, SPEZ §7): „+ Neu ▾“ heads the file list in every width (Neues Dokument, Neue Notiz); until GK3 the import is the
  // phone bar's one page action (then a row of the menu „Ansicht“). Überholt durch N187: das „+“ der Kopfzeile mit „Markdown
  // importieren …“ als dritter Zeile
  // r13-gk3 neu gefasst (SPEZ §3.2): the import is the row „Markdown importieren …“ of the menu „Ansicht“ on the phone too
  test('390: der Import ist eine Zeile des Menüs „Ansicht“ und öffnet den Dateidialog; „+ Neu ▾“ der Dateiliste legt Dokument und Notiz an', { tag: '@mobile' }, async ({ page }) => {
    await openLibrary(page);
    await expect(bar(page).locator('[data-viewmenu]')).toHaveCount(1);
    await expect(bar(page).getByRole('button', { name: /^Neu: / })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // Chromium's mobile emulation does not hand the dialog of a file input to Playwright (see the header): the call that asks for it is
    // watched instead – a file input that takes several files and names the endings
    await page.evaluate(() => {
      const w = window as unknown as { __dialogs: string[] };
      w.__dialogs = [];
      const original = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
        w.__dialogs.push(`${this.type}|${this.multiple}|${this.accept}`);
        original.call(this);
      };
    });
    await dateiNeuKnopf(page).tap();
    await expect(menuItem(page, 'Neues Dokument')).toBeVisible();
    await expect(menuItem(page, 'Neue Notiz')).toBeVisible();
    await expect(menuItem(page, 'Markdown importieren …')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await bar(page).locator('[data-viewmenu]').tap();
    await page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitem', { name: 'Markdown importieren …' }).tap();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __dialogs: string[] }).__dialogs)).toEqual(['file|true|text/markdown,.md,.markdown,.txt']);
    // the dialog stays open (nobody answers it): nothing changes meanwhile
    await expectAddress(page, '/dateien');
    await expect(toast(page)).toHaveCount(0);
  });
});
