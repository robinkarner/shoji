// Markdown schreiben: Aufzählung im Schreibfeld (Paket r13-ms1, Auftrag runde13-feinschliff, MS1-E1; Befund R13-K5-D16; Robin
// V406 „smartphone check machen funktional alles sinnvoll intuitiv umgesetzt?“). Checked in the browser, at the four places that
// write Markdown (Editor & Dateien: a new document, a document in the details, a pinboard note, a pinboard document), with the
// mouse at 1440 and on the phone at 390 (there the library, the pinboard and the details write on their routes), light and dark:
// „- Milch“, Enter, „Brot“ is saved as „- Milch\n- Brot“; both lines show the typed „-“ as a quiet mark (MS1-E1: nothing replaced)
// with ≥ 3 : 1 against the field's ground; Enter in the empty item ends the list (G16-E4); a sub-item stands 24 ± 1 px in; the
// field writes in the face its text reads in (computed style; a note in the UI face, also on its route on the phone – documents
// in serif, so no word moves between reading and writing, r13-g10); reading shows two bullet points.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { dateiNeuKnopf } from './ansicht';
import { boxOf, expect, gotoReady, openCanvasAt, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const DOC = 'canvas-allgemein~doc~lib-1';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const docField = (scope: Page | Locator): Locator => scope.getByRole('textbox', { name: 'Dokument' });

/** Ids of the open items of the current week without a document (KW 41 in the seed). */
async function itemsWithoutDocument(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'item_documents'], 'readonly');
          const items = tx.objectStore('items').getAll();
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
            db.close();
            resolve((items.result as { id: string; week: string; doneAt?: number }[]).filter((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id)).map((i) => i.id));
          };
        };
      }),
  );
}

interface Place {
  name: string;
  /** A pinboard note: it reads and writes in the UI face (documents in serif). */
  note?: boolean;
  /** Opens the place and writes there: the field with the focus and without text. */
  write(page: Page, phone: boolean): Promise<Locator>;
  /** The reader that shows the text after Esc. */
  reader(page: Page, phone: boolean): Locator;
}

/** „Editor & Dateien“: a new document (mouse: n; phone: „Neu“ › „Neues Dokument“, the route), its title, Enter – the field. */
async function writeInFiles(page: Page, phone: boolean): Promise<Locator> {
  await page.goto('/dateien');
  await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  if (phone) {
    // r13-gk2 (N187, SPEZ §7): „+ Neu ▾“ heads the file list (before: the „+“ of the phone's top bar)
    await dateiNeuKnopf(page).tap();
    await page.getByRole('menuitem', { name: 'Neues Dokument' }).tap();
    await expect(page).toHaveURL(/\/doc\//);
  } else await page.keyboard.press('n');
  const title = page.getByRole('textbox', { name: 'Titel', exact: true }).filter({ visible: true }).first();
  await expect(title).toBeFocused();
  await page.keyboard.type('Einkaufsliste');
  await page.keyboard.press('Enter');
  const f = docField(phone ? page : pane(page));
  await expect(f).toBeFocused();
  return f;
}

/** A task's details without a document (phone: its route): a click (a tap) on the empty area writes a new one. */
async function writeInDetails(page: Page, phone: boolean): Promise<Locator> {
  await gotoReady(page, '/');
  const ids = await itemsWithoutDocument(page);
  expect(ids.length, 'tasks without a document in KW 41').toBeGreaterThan(0);
  await gotoReady(page, phone ? `/item/${ids[0]}` : `/?item=${ids[0]}`);
  const d = details(page);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  if (phone) await page.waitForTimeout(400); // the route's opening window (D12)
  const empty = d.locator('[data-emptyread]');
  await empty.scrollIntoViewIfNeeded();
  if (phone) await empty.tap();
  else await empty.click();
  const f = docField(d);
  await expect(f).toBeFocused();
  return f;
}

/**
 * A pinboard card written in, its text cleared. Mouse: chosen by a click, a second click writes in the card. Phone: the card's
 * route (as a tap on the card opens it), a tap on its text writes.
 */
async function writeInCard(page: Page, id: string, phone: boolean): Promise<Locator> {
  if (phone) {
    const doc = id.split('~')[2];
    await page.goto(`/doc/${doc}?card=${encodeURIComponent(id)}`);
    const read = page.locator('[data-readcard="shown"]');
    await expect(read).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const b = await boxOf(read);
    await page.touchscreen.tap(b.x + 24, b.y + 16);
  } else {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    const reader = card(page, id).locator('[data-reader]');
    await expect(reader).toBeVisible({ timeout: 30_000 });
    const b = await boxOf(reader);
    const at = { x: b.x + 20, y: b.y + 10 };
    await page.mouse.click(at.x, at.y);
    await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
    // out of the double-click window: the second press writes with the caret there
    await page.waitForTimeout(600);
    await page.mouse.click(at.x, at.y);
  }
  const f = docField(phone ? page : page.locator(`${SCENE} [data-cardediting]`));
  await expect(f).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expectFieldValue(f, '');
  return f;
}

const PLACES: Place[] = [
  { name: 'Editor & Dateien', write: writeInFiles, reader: (page, phone) => (phone ? page : pane(page)).locator('[data-readcard="shown"] [data-reader]').first() },
  { name: 'Dokument in den Details', write: writeInDetails, reader: (page) => details(page).locator('[data-readcard="shown"] [data-reader]').first() },
  { name: 'Pinnwand-Notiz', note: true, write: (page, phone) => writeInCard(page, NOTE, phone), reader: (page, phone) => (phone ? page.locator('[data-readcard="shown"] [data-reader]').first() : card(page, NOTE).locator('[data-reader]')) },
  { name: 'Pinnwand-Dokument', write: (page, phone) => writeInCard(page, DOC, phone), reader: (page, phone) => (phone ? page.locator('[data-readcard="shown"] [data-reader]').first() : card(page, DOC).locator('[data-reader]')) },
];

interface FieldLine {
  text: string;
  /** The line's marks: their text, size, color and the face of the line. */
  marks: { text: string; width: number; height: number; color: string; opacity: string }[];
  /** Left edge of the first character that is not a space. */
  x: number;
  font: string;
}

/** The field's lines as drawn, and the color of the ground behind them (the first ancestor with a background). */
function fieldLines(f: Locator): Promise<{ lines: FieldLine[]; ground: string; font: string }> {
  return f.evaluate((el) => {
    const lines = [...el.querySelectorAll('.cm-line')].map((line) => {
      let x = Number.NaN;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.search(/[^ ]/);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        x = r.getBoundingClientRect().left;
        break;
      }
      const marks = [...line.querySelectorAll('.cm-md-mark')].map((m) => {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        return { text: m.textContent ?? '', width: r.width, height: r.height, color: cs.color, opacity: cs.opacity };
      });
      return { text: line.textContent ?? '', marks, x, font: getComputedStyle(line).fontFamily };
    });
    let ground = 'rgb(255, 255, 255)';
    for (let n: Element | null = el; n; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && bg !== 'transparent' && !/rgba\(.*, 0\)$/.test(bg)) {
        ground = bg;
        break;
      }
    }
    return { lines, ground, font: getComputedStyle(el).fontFamily };
  });
}

/** WCAG contrast of two computed `rgb(…)` colors. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The bullet list „- Milch / - Brot“ written as in R13-K5-D16 – checked in the field, then as read. */
async function d16(page: Page, place: Place, phone: boolean, scheme: string): Promise<void> {
  const f = await place.write(page, phone);
  await page.keyboard.type('- Milch');
  await page.keyboard.press('Enter');
  await expectFieldValue(f, '- Milch\n- ', { timeout: 3000 });
  await page.keyboard.type('Brot');
  await expectFieldValue(f, '- Milch\n- Brot');
  await expect(f, 'the focus stays in the field').toBeFocused();
  const { lines, ground, font } = await fieldLines(f);
  test.info().annotations.push({ type: `${place.name} (${scheme})`, description: `Schrift ${font}; Grund ${ground}; ${lines.map((l) => `„${l.text}“: ${l.marks.map((m) => `„${m.text}“ ${m.width.toFixed(1)}×${m.height.toFixed(1)} ${m.color} ${contrast(m.color, ground).toFixed(2)}:1`).join(', ') || 'kein Zeichen'}`).join(' · ')}` });
  await f.screenshot({ path: test.info().outputPath(`d16-${place.name.replace(/\W+/g, '-')}-${scheme}.png`) });
  // MS1-E1: the typed „-“ stays, quiet and readable – in both lines, ≥ 3 : 1 against the field's ground
  for (const t of ['- Milch', '- Brot']) {
    const line = lines.find((l) => l.text === t);
    expect(line, `line „${t}“ in the field`).toBeTruthy();
    const mark = line!.marks.find((m) => m.text.trim() === '-');
    expect(mark, `„${t}“ shows its mark`).toBeTruthy();
    expect(mark!.width, 'the mark is drawn').toBeGreaterThan(2);
    expect(Number(mark!.opacity)).toBe(1);
    expect(contrast(mark!.color, ground), `mark ${mark!.color} on ${ground}`).toBeGreaterThanOrEqual(3);
  }
  // a pinboard note writes in the UI face, on its card and on its route (the route wrote it in serif before)
  if (place.note) expect(font, 'a note writes in the UI face').toMatch(/Inter/);
  expect(
    lines.every((l) => l.font === font),
    'every line in the field’s face',
  ).toBe(true);
  // read: two bullet points, the text unchanged – in the face the field wrote in (no word moves between both, r13-g10)
  await page.keyboard.press('Escape');
  const reader = place.reader(page, phone);
  await expect(reader.locator('ul > li')).toHaveCount(2);
  await expect(reader.locator('ul > li').first()).toHaveText('Milch');
  await expect(reader.locator('ul > li').nth(1)).toHaveText('Brot');
  const readFont = await reader.locator('ul > li').first().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font, 'the field writes in the face its text reads in').toBe(readFont);
}

/** Enter in the empty item ends the list (G16-E4); a sub-item stands one level (24 ± 1 px) in. */
async function endAndIndent(page: Page, place: Place, phone: boolean): Promise<void> {
  const f = await place.write(page, phone);
  await page.keyboard.type('- Milch');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  // the list ends with a blank line before what follows (markdownEdit continueList)
  await expectFieldValue(f, '- Milch\n\n');
  await page.keyboard.type('Danach');
  await expectFieldValue(f, '- Milch\n\nDanach');
  // a sub-item: the level drawn 24 ± 1 px in, the text byte-equal (the four spaces stay)
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('- Milch\n    - fettarm\n- Brot');
  await expectFieldValue(f, '- Milch\n    - fettarm\n- Brot');
  const { lines } = await fieldLines(f);
  const at = (t: string) => lines.find((l) => l.text === t)!;
  const step = at('    - fettarm').x - at('- Milch').x;
  test.info().annotations.push({ type: `${place.name} Ebene`, description: `${step.toFixed(2)} px` });
  expect(Math.abs(step - 24), `level step ${step}`).toBeLessThanOrEqual(1);
  expect(await fieldValue(f)).toBe('- Milch\n    - fettarm\n- Brot');
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Markdown schreiben: Aufzählung (Maus 1440, ${scheme === 'light' ? 'hell' : 'dunkel'})`, { tag: ['@desktop', '@dokument'] }, () => {
    test.use({ colorScheme: scheme });
    for (const place of PLACES) {
      test(`D16 ${place.name}: „- Milch“, Enter, „Brot“ – beide Zeilen mit leisem Zeichen ≥ 3:1, Schrift wie beim Lesen, gelesen zwei Punkte`, async ({ page }) => {
        await d16(page, place, false, scheme);
      });
    }
  });

  test.describe(`Markdown schreiben: Aufzählung (Handy 390, ${scheme === 'light' ? 'hell' : 'dunkel'})`, { tag: ['@mobile', '@dokument'] }, () => {
    test.use({ colorScheme: scheme });
    for (const place of PLACES) {
      test(`D16 ${place.name}: „- Milch“, Enter, „Brot“ – beide Zeilen mit leisem Zeichen ≥ 3:1, Schrift wie beim Lesen, gelesen zwei Punkte`, async ({ page }) => {
        await d16(page, place, true, scheme);
      });
    }
  });
}

// R13-MS1-B3: a pinboard note hung on a task reads and writes in the details in the UI face, as on its card, in „Editor & Dateien“
// and on its route (the details gave the editor no face: serif)
test.describe('Markdown schreiben: Notiz an einer Aufgabe (Maus 1440)', { tag: ['@desktop', '@dokument', '@details'] }, () => {
  test('Notiz in den Details: Lesen und Schreiben in der UI-Schrift wie auf ihrer Karte', async ({ page }) => {
    await gotoReady(page, '/');
    const [id] = await itemsWithoutDocument(page);
    expect(id, 'a task without a document in KW 41').toBeTruthy();
    // the note hung on the task (as „Dokument anhängen“ does), then the app loads it from the database
    await page.evaluate(
      (itemId) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('item_documents', 'readwrite');
            tx.objectStore('item_documents').put({ itemId, documentId: 'note-01', sort: 0 });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      id,
    );
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    const reader = d.locator('[data-readcard="shown"] [data-reader]').first();
    await expect(reader).toContainText('Milch');
    const readFont = await reader.evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) return getComputedStyle(n.parentElement!).fontFamily;
      return '';
    });
    expect(readFont, 'the note reads in the UI face').toMatch(/^"?Inter/);
    await reader.getByText('Milch').first().click();
    const f = docField(d);
    await expect(f).toBeFocused();
    const { font } = await fieldLines(f);
    test.info().annotations.push({ type: 'Notiz in den Details', description: `gelesen ${readFont} · geschrieben ${font}` });
    expect(font, 'the field writes in the face the note reads in').toBe(readFont);
  });
});

test.describe('Markdown schreiben: Ende der Liste und Ebene (Maus 1440)', { tag: ['@desktop', '@dokument'] }, () => {
  for (const place of PLACES) {
    test(`${place.name}: Enter im leeren Punkt beendet die Liste; ein Unterpunkt steht 24 ± 1 px weiter innen`, async ({ page }) => {
      await endAndIndent(page, place, false);
    });
  }
});

test.describe('Markdown schreiben: Ende der Liste und Ebene, lesbar (Handy 390)', { tag: ['@mobile', '@dokument'] }, () => {
  for (const place of PLACES) {
    test(`${place.name}: Enter im leeren Punkt beendet die Liste; ein Unterpunkt steht 24 ± 1 px weiter innen`, async ({ page }) => {
      await endAndIndent(page, place, true);
    });
  }

  test('Dokument-Route: das Schreibfeld mit Aufzählung ist lesbar, „Zurück“ ≥ 44 px', async ({ page }) => {
    const f = await writeInFiles(page, true);
    await page.keyboard.type('- Milch');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Brot');
    await expectLesbar(f.locator('.cm-line').first(), { name: 'Zeile „- Milch“' });
    await expectTouchZiel(page.getByRole('button', { name: 'Zurück' }), 44, { name: 'Zurück' });
  });
});
