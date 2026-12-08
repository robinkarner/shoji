// r12c/p16a (Auftrag runde12-los-c, Paket 16a Anf. 6): „Editor & Dateien“ – the library beside the editor in the full width.
// At 1440 with the mouse: create, type, rename, search; hang on a task, jump to it, unhang; delete without a link (no question)
// and with one (question with the number), each undone; a document without a title shows its first line; a word in the middle of
// a text shows the excerpt (the mark inside the one line at 1440 and 1024, the title not repeated: P16A-B1); the mouse wheel
// scrolls the filter chips sideways, hidden edges fade (P16A-B2); Strg+B/I/K, lists continued and ended, Tab in a list line, HTML pasted (a paste event with a
// DataTransfer – the system clipboard of the machine stays untouched); a paragraph deleted, blur, Strg+Z: back in „Editor &
// Dateien“ (no view switch), Strg+Y deletes it again; files → task → write in the details → back → write on: no conflict copy.
// Layout: at 1180 and 1024 the library stands in flow beside the editor (no overlay, the editor column free); 1024 and 820 by
// touch; 390: list → route → back. Renders: a keystroke in the search field renders only the field; an autosave renders no board,
// calendar or card, only the list, its row and the editor's meta line (render window with counter case).

import type { Locator, Page } from '@playwright/test';

import { ansicht, dateiNeu } from './ansicht';
import { boxOf, centerOf, expect, expectAddress, gotoReady, test, timedMouse } from './fixtures';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const row = (page: Page, id: string): Locator => library(page).locator(`[data-docrow="${id}"]`);
const rowButton = (page: Page, id: string): Locator => row(page, id).getByRole('button', { name: /^(Dokument|Notiz): / });
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const field = (page: Page): Locator => pane(page).getByRole('textbox', { name: 'Dokument' });
const titleInput = (page: Page): Locator => pane(page).getByRole('textbox', { name: 'Titel', exact: true });
const searchField = (page: Page): Locator => library(page).getByRole('textbox', { name: 'Dokumente durchsuchen' });
const toast = (page: Page): Locator => page.getByRole('alert');
const bar = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
const writeSwitch = (page: Page): Locator => pane(page).getByRole('button', { name: 'Schreiben (Strg+E)' });

interface StoredDoc {
  id: string;
  title: string;
  markdown: string;
  kind?: string;
}

/** „Editor & Dateien“ loaded directly (the board is not mounted then): waits for the library. */
async function openLibrary(page: Page, query = ''): Promise<void> {
  await page.goto(`/dateien${query}`);
  await expect(library(page)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** From the board through the view switch (the board stays mounted beside). */
async function switchToLibrary(page: Page): Promise<void> {
  await ansicht(page, 'Markdown');
  await expectAddress(page, /^\/dateien/);
  await expect(library(page)).toBeVisible();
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
const storedDoc = async (page: Page, id: string) => (await readStore<StoredDoc>(page, 'documents')).find((d) => d.id === id);
const storedLinks = (page: Page) => readStore<{ itemId: string; documentId: string; sort: number }>(page, 'item_documents');
const storedItem = async (page: Page, id: string) => (await readStore<{ id: string; title: string }>(page, 'items')).find((i) => i.id === id);

/**
 * Late frames (a busy machine): every requestAnimationFrame callback runs `ms` later, until the returned function restores the
 * page's own. Makes the race between a key typed at once and work the next frame does deterministic (S-ABN-1).
 */
async function lateFrames(page: Page, ms: number): Promise<() => Promise<void>> {
  await page.evaluate((delay) => {
    const w = window as unknown as { __frames?: { raf: typeof requestAnimationFrame; caf: typeof cancelAnimationFrame } };
    const raf = window.requestAnimationFrame.bind(window);
    const caf = window.cancelAnimationFrame.bind(window);
    w.__frames = { raf, caf };
    const late = new Map<number, ReturnType<typeof setTimeout>>();
    let next = 1e9;
    window.requestAnimationFrame = (cb) => {
      const id = next++;
      late.set(
        id,
        setTimeout(() => {
          late.delete(id);
          raf(cb);
        }, delay),
      );
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      if (typeof id !== 'number') return;
      const timer = late.get(id);
      if (timer === undefined) caf(id);
      else {
        clearTimeout(timer);
        late.delete(id);
      }
    };
  }, ms);
  return async () => {
    await page.evaluate(() => {
      const w = window as unknown as { __frames?: { raf: typeof requestAnimationFrame; caf: typeof cancelAnimationFrame } };
      if (!w.__frames) return;
      window.requestAnimationFrame = w.__frames.raf;
      window.cancelAnimationFrame = w.__frames.caf;
      delete w.__frames;
    });
  };
}

/** A seed document on a task (the task's first document: the details show it). */
async function linkedDocument(page: Page): Promise<{ itemId: string; documentId: string; title: string }> {
  const link = (await storedLinks(page)).find((l) => l.sort === 0 && l.documentId === `doc-${l.itemId}`);
  expect(link, 'a seed document on a task').toBeTruthy();
  const item = await storedItem(page, link!.itemId);
  return { itemId: link!.itemId, documentId: link!.documentId, title: item!.title };
}

test.describe('r12c/p16a: Bibliothek und Editor bei 1440 (Maus)', { tag: ['@desktop', '@dokument'] }, () => {
  test('anlegen, tippen, umbenennen und suchen', async ({ page }) => {
    await openLibrary(page);
    // r13-gk2 (N187, SPEZ §7): „Neues Dokument“ is a row of „+ Neu ▾“ in the head of the file list (before: a button of the top bar)
    await expect(bar(page).getByRole('button', { name: 'Neues Dokument' })).toHaveCount(0);
    await dateiNeu(page, 'Dokument');
    await expectAddress(page, /^\/dateien\?doc=/);
    const id = new URL(page.url()).searchParams.get('doc')!;
    // the new document is selected, its title open for typing; Enter in an empty document goes on into the text
    await expect(titleInput(page)).toBeFocused();
    await page.keyboard.type('Reiseplan');
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('Mit dem Zug nach Triest.');
    await expect.poll(() => storedDoc(page, id)).toMatchObject({ title: 'Reiseplan', markdown: 'Mit dem Zug nach Triest.', kind: 'document' });
    await expect(rowButton(page, id)).toContainText('Reiseplan');
    // „Umbenennen“ from the row's menu: the title opens fully selected – typing replaces it, also when the frames come late: the
    // first key typed at once neither lands behind the old title nor is swallowed by a selection made again a frame later (S-ABN-1)
    await rowButton(page, id).click({ button: 'right' });
    const restoreFrames = await lateFrames(page, 150);
    await page.getByRole('menuitem', { name: 'Umbenennen' }).click();
    await expect(titleInput(page)).toBeFocused();
    await page.keyboard.type('Reise Herbst');
    await restoreFrames();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedDoc(page, id))?.title).toBe('Reise Herbst');
    await expect(rowButton(page, id)).toContainText('Reise Herbst');
    // search: a word of the text finds the document, the row shows the excerpt around it
    await searchField(page).click();
    await page.keyboard.type('triest');
    await expect(library(page).getByText('1 Treffer')).toBeVisible();
    await expect(library(page).locator('[data-docrow]')).toHaveCount(1);
    await expect(row(page, id).getByText('Triest', { exact: true })).toBeVisible();
    // Esc empties the search, the list is whole again
    await page.keyboard.press('Escape');
    await expect(searchField(page)).toHaveValue('');
    await expect.poll(() => library(page).locator('[data-docrow]').count()).toBeGreaterThan(5);
  });

  test('an Aufgabe hängen (Picker), Sprung zum Element, zurück, lösen', async ({ page }) => {
    await gotoReady(page, '/');
    const item = await storedItem(page, 'it-4-col-1-0');
    expect(item, 'the first task of the current week in the first column').toBeTruthy();
    await switchToLibrary(page);
    await rowButton(page, 'lib-1').click();
    await expectAddress(page, '/dateien?doc=lib-1');
    await pane(page).getByRole('button', { name: 'An Aufgabe hängen' }).click();
    const picker = page.getByRole('dialog', { name: 'An Aufgabe hängen' });
    await expect(picker).toBeVisible();
    await expect(picker.getByText('NÄCHSTE 4 WOCHEN')).toBeVisible();
    await picker.getByRole('textbox', { name: 'Aufgabe suchen' }).fill(item!.title);
    const choice = picker.locator('[data-pickitem="it-4-col-1-0"]');
    await choice.click();
    await expect(choice).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Dokument angehängt');
    await picker.getByRole('button', { name: 'Fertig' }).click();
    await expect(picker).toHaveCount(0);
    expect(await storedLinks(page)).toContainEqual(expect.objectContaining({ itemId: 'it-4-col-1-0', documentId: 'lib-1' }));
    // the chip in the head and in the row
    const jump = pane(page).getByRole('link', { name: `Zur Aufgabe: ${item!.title}` });
    await expect(jump).toBeVisible();
    await expect(row(page, 'lib-1')).toContainText(item!.title);
    // the jump: the board with the task's details (the selection comes along)
    await jump.click();
    await expectAddress(page, '/?item=it-4-col-1-0');
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    // back: the library with the same document open
    await page.goBack();
    await expectAddress(page, '/dateien?doc=lib-1');
    await expect(pane(page)).toHaveAttribute('data-pane', 'lib-1');
    // „×“ unhangs it
    await pane(page).getByRole('button', { name: `Von „${item!.title}“ lösen` }).click();
    await expect(toast(page)).toContainText('Dokument abgehängt');
    await expect(jump).toHaveCount(0);
    expect(await storedLinks(page)).not.toContainEqual(expect.objectContaining({ itemId: 'it-4-col-1-0', documentId: 'lib-1' }));
  });

  test('löschen: ohne Verknüpfung ohne Rückfrage, mit Verknüpfung mit Rückfrage und Zahl – je mit Rückgängig', async ({ page }) => {
    // r12c/p17b: lib-1 to lib-3 and note-01 to note-06 lie on the default pinboard (seed since 17a), and a pinboard counts as a
    // link (deleteDocumentPrompt) – lib-4 lies nowhere
    await openLibrary(page, '?doc=lib-4');
    await rowButton(page, 'lib-4').click();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(toast(page)).toContainText('Dokument gelöscht');
    await expect(row(page, 'lib-4')).toHaveCount(0);
    expect(await storedDoc(page, 'lib-4')).toBeUndefined();
    // the neighbour in the list is open now
    await expectAddress(page, /^\/dateien\?doc=(?!lib-4)/);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(row(page, 'lib-4')).toHaveCount(1);
    expect(await storedDoc(page, 'lib-4')).toBeTruthy();

    // a document on a pinboard asks first and names it (r12c/p17b); Esc keeps it
    await rowButton(page, 'lib-2').click();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alertdialog')).toContainText('Liegt auf 1 Pinnwand – trotzdem löschen?');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await storedDoc(page, 'lib-2')).toBeTruthy();

    // a document on a task asks first and names the number
    const linked = await linkedDocument(page);
    await searchField(page).fill(linked.title);
    await rowButton(page, linked.documentId).click();
    await page.keyboard.press('Delete');
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('Hängt an 1 Aufgabe – trotzdem löschen?');
    // the safe choice has the focus: Esc keeps the document
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    expect(await storedDoc(page, linked.documentId)).toBeTruthy();
    await rowButton(page, linked.documentId).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Löschen' }).click();
    await ask.getByRole('button', { name: 'Löschen' }).click();
    await expect(toast(page)).toContainText('Dokument gelöscht');
    expect(await storedDoc(page, linked.documentId)).toBeUndefined();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => !!(await storedDoc(page, linked.documentId))).toBe(true);
    expect(await storedLinks(page)).toContainEqual(expect.objectContaining({ itemId: linked.itemId, documentId: linked.documentId }));
  });

  test('ein Dokument ohne Titel erscheint mit seiner ersten Zeile; ein Wort mitten im Text zeigt den Ausschnitt', async ({ page }) => {
    await openLibrary(page);
    await expect(rowButton(page, 'lib-3')).toContainText('Gedanken zur Wochenplanung');
    await searchField(page).click();
    await page.keyboard.type('FREITAG');
    const hit = row(page, 'lib-3').getByText('Freitag', { exact: true });
    await expect(hit).toBeVisible();
    // the excerpt instead of the beginning: cut in front („…“), the hit marked
    await expect(rowButton(page, 'lib-3')).toContainText('…');
    expect(await hit.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline');
    await expect(rowButton(page, 'lib-3')).toContainText('Gedanken zur Wochenplanung');
  });

  // P16A-B1: the marked hit stands inside the one visible preview line (before, ± 60 characters put it behind the line's end in
  // every content hit), at the widest and the narrowest library in flow; the excerpt does not repeat the title
  for (const width of [1440, 1024]) {
    test(`${width} px: die markierte Fundstelle im Ausschnitt liegt sichtbar in der Zeile, der Titel steht nicht noch einmal davor`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openLibrary(page, '?doc=note-01');
      for (const query of ['freitag', 'stirnlampe', 'steuer', 'kilometer']) {
        await searchField(page).fill(query);
        // the list of this query stands (one render: once one of its marks shows, all rows belong to it)
        await expect(library(page).locator('[data-hit="snippet"]', { hasText: new RegExp(`^${query}$`, 'i') }).first()).toBeVisible();
        const marks = await library(page).evaluate((lib) =>
          Array.from(lib.querySelectorAll('[data-hit="snippet"]')).map((mark) => {
            const a = mark.getBoundingClientRect();
            const line = mark.parentElement!.getBoundingClientRect(); // the preview line (one line, cut with „…“)
            return { row: mark.closest('[data-docrow]')?.getAttribute('data-docrow'), left: a.left - line.left, right: line.right - a.right };
          }),
        );
        expect(marks.length, query).toBeGreaterThan(0);
        for (const m of marks) {
          expect(m.left, `${query} in ${m.row}`).toBeGreaterThanOrEqual(-0.5);
          expect(m.right, `${query} in ${m.row}: the mark ends inside the line`).toBeGreaterThanOrEqual(-0.5);
        }
      }
      // „Jahresziele“ begins with its title as a heading: the excerpt starts after it
      await searchField(page).fill('kilometer');
      const preview = row(page, 'lib-1').locator('[data-hit="snippet"]').locator('xpath=..');
      await expect(preview).toContainText('Kilometer');
      await expect(preview).not.toContainText('Jahresziele');
    });
  }

  test('Filter-Chips mit der Maus: das Rad schiebt die Reihe waagrecht bis „Lose“, verdeckte Ränder blenden aus (P16A-B2)', async ({ page }) => {
    await openLibrary(page);
    const chips = library(page).getByRole('toolbar', { name: 'Filter' });
    const lose = chips.getByRole('button', { name: 'Lose', exact: true });
    const all = chips.getByRole('button', { name: 'Alle', exact: true });
    const panel = await boxOf(library(page));
    /** Which edges of the row fade (its mask: the first and the last stop transparent). */
    const fades = () =>
      chips.evaluate((el) => {
        const s = getComputedStyle(el);
        const m = s.maskImage && s.maskImage !== 'none' ? s.maskImage : s.webkitMaskImage;
        const stops = (m ?? '').match(/transparent|rgba?\([^)]*\)/g) ?? [];
        const clear = (c: string | undefined) => !!c && (c === 'transparent' || /^rgba\(0, 0, 0, 0\)$/.test(c));
        return `${clear(stops[0]) ? 'links' : ''}${clear(stops[stops.length - 1]) ? 'rechts' : ''}` || 'keiner';
      });
    // at 1440 the row is wider than the 317 px panel: „Lose“ lies beyond its right edge, which fades
    expect((await boxOf(lose)).x + (await boxOf(lose)).width).toBeGreaterThan(panel.x + panel.width);
    await expect.poll(fades).toBe('rechts');
    const c = await boxOf(chips);
    await page.mouse.move(c.x + 60, c.y + c.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => {
      const b = await boxOf(lose);
      return b.x + b.width <= panel.x + panel.width;
    }).toBe(true);
    // at its end the left edge fades, the right one no more
    await expect.poll(fades).toBe('links');
    await lose.click();
    await expect(lose).toHaveAttribute('aria-pressed', 'true');
    // the wheel the other way brings the start back
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await boxOf(all)).x >= panel.x).toBe(true);
  });

  test('Schreibkomfort: Strg+B/I/K, Listen fortsetzen und beenden, Tab in Listenzeilen, HTML einfügen, Strg+E', async ({ page }) => {
    await openLibrary(page);
    await page.keyboard.press('n');
    await expect(titleInput(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    const id = new URL(page.url()).searchParams.get('doc')!;
    await page.keyboard.type('wort');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('Control+b');
    await expectFieldValue(field(page), '**wort**');
    await page.keyboard.press('Control+i');
    await expectFieldValue(field(page), '***wort***');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Siehe Handbuch');
    for (let i = 0; i < 'Handbuch'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Control+k');
    // the caret stands in the address
    await page.keyboard.type('https://example.org');
    await expectFieldValue(field(page), '***wort***\nSiehe [Handbuch](https://example.org)');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- eins');
    await page.keyboard.press('Enter');
    await page.keyboard.type('zwei');
    await page.keyboard.press('Tab');
    // r13-g16 (G16-E2, Robin N098 V420): a sub-item stands 4 spaces in (2 were not enough under „1. “ – CommonMark)
    await expectFieldValue(field(page), '***wort***\nSiehe [Handbuch](https://example.org)\n\n- eins\n    - zwei');
    await expect(field(page)).toBeFocused(); // Tab in a list line keeps the focus
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[ ] drei');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // the empty item ends the list
    await page.keyboard.type('Ende');
    await expectFieldValue(field(page), '***wort***\nSiehe [Handbuch](https://example.org)\n\n- eins\n- zwei\n- [ ] drei\n\nEnde');
    // HTML from the clipboard becomes Markdown
    await field(page).evaluate((el) => {
      const data = new DataTransfer();
      data.setData('text/html', '<h2>Kapitel</h2><p>Ein <b>fetter</b> und <a href="https://beispiel.test">verlinkter</a> Satz.</p><ul><li>a</li><li>b</li></ul>');
      data.setData('text/plain', 'Kapitel Ein fetter und verlinkter Satz. a b');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expectFieldValue(field(page), /Ende## Kapitel\n\nEin \*\*fetter\*\* und \[verlinkter\]\(https:\/\/beispiel\.test\) Satz\.\n\n- a\n- b$/);
    await expect.poll(async () => (await storedDoc(page, id))?.markdown).toBe(await fieldValue(field(page)));
    // Strg+E: reading, again writing (the caret in the text)
    await page.keyboard.press('Control+e');
    await expect(pane(page).locator('[data-docstate]')).toHaveAttribute('data-docstate', 'read');
    await page.keyboard.press('Control+e');
    await expect(pane(page).locator('[data-docstate]')).toHaveAttribute('data-docstate', 'write');
    await expect(field(page)).toBeFocused();
  });

  test('einen Absatz löschen, Blur, Strg+Z: der Absatz ist in Dateien wieder da (kein Ansichtswechsel), Strg+Y löscht ihn erneut', async ({ page }) => {
    await openLibrary(page);
    const before = (await storedDoc(page, 'lib-3'))!.markdown;
    const first = before.split('\n\n')[0];
    // a double click on the row opens in writing
    await rowButton(page, 'lib-3').scrollIntoViewIfNeeded();
    const at = await centerOf(rowButton(page, 'lib-3'));
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 150, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await field(page).fill(first);
    await expect.poll(async () => (await storedDoc(page, 'lib-3'))?.markdown).toBe(first);
    // blur: the editing session ends (one undo entry for it); since r13-u1 (U-E1) the click away also reads
    await library(page).getByText(/^DATEIEN · \d+$/).click();
    await expect(pane(page).locator('[data-docstate]')).toHaveAttribute('data-docstate', 'read');
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toContainText('Rückgängig: Text bearbeitet');
    await expectAddress(page, '/dateien?doc=lib-3');
    await expect.poll(async () => (await storedDoc(page, 'lib-3'))?.markdown).toBe(before);
    // the read card shows the paragraphs again (a word of the second one)
    await expect(pane(page).locator('[data-readcard="shown"]')).toContainText(before.split('\n\n')[1].match(/\p{L}{4,}/u)![0]);
    await page.keyboard.press('Control+y');
    await expect.poll(async () => (await storedDoc(page, 'lib-3'))?.markdown).toBe(first);
    await expectAddress(page, '/dateien?doc=lib-3');
  });

  test('Dateien → Aufgabe → in den Details schreiben → zurück → weiterschreiben: keine Konfliktkopie', async ({ page }) => {
    await gotoReady(page, '/');
    const linked = await linkedDocument(page);
    await switchToLibrary(page);
    await searchField(page).fill(linked.title);
    await rowButton(page, linked.documentId).click();
    await writeSwitch(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' Eins');
    await expect.poll(async () => (await storedDoc(page, linked.documentId))?.markdown.endsWith(' Eins')).toBe(true);
    await pane(page).getByRole('link', { name: `Zur Aufgabe: ${linked.title}` }).click();
    await expectAddress(page, `/?item=${linked.itemId}`);
    const details = page.locator(`${SCENE} [data-panel="details"]`);
    // the details' document stands once the panel has glided open (a document with text reads; while it loads the frame stands);
    // since r13-u1 (U-E1) the click on the link took the library's editor out of writing (a click away saves and reads): nobody
    // else writes the document now
    await expect(details.locator('[data-docstate="read"]')).toHaveCount(1);
    await expect(details.getByText('Wird an anderer Stelle bearbeitet')).toHaveCount(0);
    // r13-g10 (G10-E1): no switch in the details – a click into the read text writes
    await details.locator('[data-readcard="shown"]').click();
    await expect(details.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Zwei');
    await expect.poll(async () => (await storedDoc(page, linked.documentId))?.markdown.endsWith(' Eins Zwei')).toBe(true);
    await page.goBack();
    await expectAddress(page, `/dateien?doc=${linked.documentId}`);
    await writeSwitch(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' Drei');
    await expect.poll(async () => (await storedDoc(page, linked.documentId))?.markdown.endsWith(' Eins Zwei Drei')).toBe(true);
    const text = (await storedDoc(page, linked.documentId))!.markdown;
    expect(text).not.toContain('Konfliktkopie');
    await expect(page.getByText('anderen Gerät', { exact: false })).toHaveCount(0);
  });
});

test.describe('r12c/p16a: Bibliothek im Fluss bei 1180 und 1024 @desktop', { tag: ['@desktop', '@dokument'] }, () => {
  for (const width of [1180, 1024]) {
    test(`${width} px: die Bibliothek steht neben dem Editor, kein Overlay, die Editor-Spalte frei`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLibrary(page, '?doc=lib-1');
      const hull = page.locator(`${SCENE} [data-side="details"]`);
      await expect(hull).toHaveAttribute('data-sidestate', 'open');
      await expect.poll(async () => Math.round((await boxOf(hull)).width)).toBe(Math.round(Math.min(360, Math.max(280, width * 0.22))));
      await expect(page.locator('[data-overlay]')).toHaveCount(0);
      // the library has no X (it is the place, not a selection)
      await expect(library(page).getByRole('button', { name: /Schließen/ })).toHaveCount(0);
      const h = await boxOf(hull);
      const title = pane(page).getByRole('button', { name: /^Titel ändern/ });
      const t = await boxOf(title);
      expect(t.x, 'the editor column starts right of the library').toBeGreaterThanOrEqual(h.x + h.width);
      // a point on the title and one on the text belong to the pane – nothing lies over them
      const free = await page.evaluate(
        ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-pane]'),
        { x: t.x + 4, y: t.y + t.height / 2 },
      );
      expect(free).toBe(true);
      const text = await boxOf(pane(page).getByText('Jahresziele').last());
      expect(text.x).toBeGreaterThanOrEqual(h.x + h.width);
    });
  }
});

test.describe('r12c/p16a: Touch bei 1024 (im Fluss) @tablet', { tag: ['@tablet', '@dokument'] }, () => {
  test.use({ hasTouch: true });
  test('1024 Touch: ein Tipp öffnet das Dokument im Editor neben der Bibliothek', async ({ page }) => {
    await openLibrary(page);
    await rowButton(page, 'lib-4').tap();
    await expectAddress(page, '/dateien?doc=lib-4');
    await expect(pane(page)).toHaveAttribute('data-pane', 'lib-4');
    await expect(pane(page).getByText('Regenjacke')).toBeVisible();
    // rows are touch targets
    expect((await boxOf(rowButton(page, 'lib-4'))).height).toBeGreaterThanOrEqual(44);
  });
});

test.describe('r12c/p16a: unter 1024 ist die Bibliothek die Seite', { tag: ['@dokument'] }, () => {
  test('820 Touch: ein Tipp öffnet die Route, Zurück führt in die Bibliothek', { tag: '@ipad' }, async ({ page }) => {
    await openLibrary(page);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveCount(0);
    await rowButton(page, 'lib-1').tap();
    await expectAddress(page, '/doc/lib-1');
    await expect(page.getByRole('button', { name: 'Titel ändern: Jahresziele' })).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).tap();
    await expectAddress(page, '/dateien');
    await expect(library(page)).toBeVisible();
  });

  test('820 Touch: in der Route gelöscht – die Route schließt, die Bibliothek bleibt die Seite, Rückgängig bringt es zurück', { tag: '@ipad' }, async ({ page }) => {
    await openLibrary(page);
    // note-07: on no pinboard (note-01 to note-06 lie on the default pinboard since 17a and would ask first)
    await rowButton(page, 'note-07').tap();
    await expectAddress(page, '/doc/note-07');
    await page.getByRole('button', { name: 'Dokument-Menü' }).tap();
    await page.getByRole('menuitem', { name: 'Löschen' }).tap();
    await expectAddress(page, '/dateien');
    await expect(toast(page)).toContainText('Notiz gelöscht');
    await expect(row(page, 'note-07')).toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect(row(page, 'note-07')).toHaveCount(1);
    await expectAddress(page, '/dateien');
  });

  test('390: Liste → Route → Zurück', { tag: '@mobile' }, async ({ page }) => {
    await openLibrary(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await rowButton(page, 'note-01').tap();
    await expectAddress(page, '/doc/note-01');
    await expect(page.getByText('NOTIZ', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Zurück' }).tap();
    await expectAddress(page, '/dateien');
    await expect(rowButton(page, 'note-01')).toBeVisible();
  });
});

// ── Renders (requirement 5, criterion (a)): render window of the Perf-HUD (?hud=1), every 0 next to a counter case ──

type Counts = Record<string, number>;
const startWindow = async (page: Page, label: string) => {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
  expect(await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label)).toBe(true);
};
const stopWindow = (page: Page): Promise<Counts> => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

test.describe('r12c/p16a: Renders beim Tippen @desktop', { tag: ['@desktop', '@dokument', '@messung'] }, () => {
  test('Tasten im Suchfeld rendern nur das Suchfeld; ein Autosave rendert kein Board, nur Liste, Zeile und Meta-Zeile', async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    await switchToLibrary(page);
    await rowButton(page, 'lib-1').click();
    await searchField(page).click();
    await startWindow(page, 'suche');
    await page.keyboard.type('wochen');
    // the debounce (150 ms) ends after the last key: the list renders once for the query, never per key
    await expect(library(page).getByText(/Treffer/)).toBeVisible();
    await page.waitForTimeout(300);
    const search = await stopWindow(page);
    console.log(`renders search (6 keys): ${JSON.stringify(search)}`);
    expect(search.LibrarySearch ?? 0, 'counter case: the field renders per key').toBeGreaterThanOrEqual(6);
    expect(search.Library ?? 0, 'the list: once for the debounced query').toBe(1);

    await page.keyboard.press('Escape');
    await writeSwitch(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('x');
    await startWindow(page, 'autosave');
    await expect.poll(async () => (await storedDoc(page, 'lib-1'))?.markdown.endsWith('x')).toBe(true);
    await page.waitForTimeout(300);
    const save = await stopWindow(page);
    console.log(`renders autosave: ${JSON.stringify(save)}`);
    expect(save.Library ?? 0, 'counter case: the list renders for the save').toBeGreaterThanOrEqual(1);
    for (const name of ['BoardScreen', 'Board', 'Card', 'WeekRow', 'CellBackground', 'CalendarScreen', 'Calendar', 'DayColumn', 'Block', 'Inspector', 'Topbar', 'DocumentPane', 'DateienScreen']) {
      expect(save[name] ?? 0, `${name} per autosave`).toBe(0);
    }
    const rendered = Object.keys(save).filter((k) => save[k] > 0);
    expect(rendered.every((k) => ['Library', 'LibraryRow', 'DocumentMetaLine'].includes(k)), `rendered: ${rendered.join(', ')}`).toBe(true);
    expect(save.LibraryRow ?? 0, 'the row of this document').toBeLessThanOrEqual(1);
  });
});
