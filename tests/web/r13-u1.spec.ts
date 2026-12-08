// Paket r13-u1 – Lesen und Schreiben einheitlich (Auftrag runde13-oberflaeche, Paket U1, Anforderung 7; U-E1, U-E2; Robin V330,
// V352). Geprüft im Browser:
// desktop (Maus 1440): ein Klick in gelesenen Text schreibt genau an der Stelle – in den Details, in „Editor & Dateien“ und in
// einer Pinnwand-Notiz (dort der Doppelklick, der sie schreibt); die angeklickte Zeile bleibt in den Details auf ihrer Höhe; ein Zug
// mit der Maus markiert Text und bleibt im Lesen; ein Kästchen bleibt ein Kästchen; Wegklicken speichert und liest, ein leeres
// Dokument bleibt das Feld; die leere Lesefläche ist eine Klickfläche zum Schreiben; Strg+2 und der Überschrift-Knopf machen die
// aktuelle Zeile zur Überschrift, Enter danach beginnt normalen Text; die Kurznotiz zeigt ab 280 Zeichen den Hinweis, nimmt nach
// 1.000 nichts mehr an (Einfügen gekürzt mit Toast) und „Als Dokument anlegen“ öffnet ein neues Dokument im Schreiben.
// mobile (Touch 390): ein Tipp in den gelesenen Text der Dokument-Route schreibt an der Stelle; ein Tipp aufs Kästchen hakt ab und
// bleibt im Lesen, Wischen über langen Lesetext der Details-Route scrollt und bleibt im Lesen (R13-U1-B3); die Kurznotiz der
// Details-Route mit 300 Zeichen zeigt den Hinweis und nimmt nach 1.000 nichts mehr an.
// Gesammelte Verbesserungsrunde r13-u3: ein Klick auf das schon aktive „Schreiben“ lässt das Schreiben offen (R13-U1-B1); die
// angeklickte Zeile steht schon im ersten gezeichneten Bild an ihrer Höhe, nach Esc springt die Lesekarte nicht (R13-U1-B2).
// r13-g10 (Robin V411 „Ein Feld, Umschalter weg“, G10-E1 to E3): the details read at rest and have no switch – without a document
// a click on the empty area writes, an empty document reads after a click away too (the empty area); the case R13-U1-B1 now checks
// a second click into the writing field and Strg+E.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, openCanvasAt, type Point, test, timedMouse } from './fixtures';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`);
const docField = (scope: Locator) => scope.getByRole('textbox', { name: 'Dokument' });
const docState = (scope: Locator) => scope.locator('[data-docstate]').first().getAttribute('data-docstate');
const toast = (page: Page) => page.getByRole('alert');

/** An open task of the current week without a document (its details are opened over the address). */
async function taskWithoutDocument(page: Page): Promise<string> {
  const id = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'item_documents'], 'readonly');
          const items = tx.objectStore('items').getAll();
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
            const item = (items.result as { id: string; week: string; doneAt?: number }[]).find((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id));
            db.close();
            resolve(item?.id);
          };
        };
      }),
  );
  expect(id, 'a task without a document in KW 41').toBeTruthy();
  return id!;
}

/**
 * A point just inside the character `offset` of `word` in the rendered text of `root` (its first text node holding the word): a
 * click there puts the caret right before that character.
 */
async function pointInText(root: Locator, word: string, offset: number): Promise<Point> {
  const p = await root.evaluate(
    (el, { w, o }) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.indexOf(w);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(n, i + o);
        range.setEnd(n, i + o + 1);
        const r = range.getBoundingClientRect();
        return { x: r.left + 1, y: r.top + r.height / 2 };
      }
      return null;
    },
    { w: word, o: offset },
  );
  expect(p, `„${word}“ im gelesenen Text`).not.toBeNull();
  return p!;
}

/**
 * `pointInText` once the word stands still: the same point in two reads 150 ms apart. Under the load of the whole suite the
 * phone's document route can still settle its layout after the text is shown – a point measured before lands a letter off.
 */
async function steadyPointInText(root: Locator, word: string, offset: number): Promise<Point> {
  let last = await pointInText(root, word, offset);
  await expect
    .poll(
      async () => {
        await root.page().waitForTimeout(150);
        const now = await pointInText(root, word, offset);
        const still = Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5;
        last = now;
        return still;
      },
      { message: `„${word}“ steht still` },
    )
    .toBe(true);
  return last;
}

/** The focused field's text around its caret (`|` marks it) – `n` characters on each side. */
async function aroundCaret(page: Page, n = 6): Promise<string> {
  return page.evaluate((k) => {
    const t = document.activeElement as HTMLTextAreaElement | null;
    if (!t || typeof t.selectionStart !== 'number') return '(kein Feld)';
    const at = t.selectionStart;
    return `${t.value.slice(Math.max(0, at - k), at)}|${t.value.slice(at, at + k)}`;
  }, n);
}

/**
 * Screen height of the focused field's caret line (centre): in the styled field (r13-u14, CodeMirror 6) the drawn caret of the
 * selection; in a textarea from a mirror of the field's text before the caret.
 */
async function caretLineY(page: Page): Promise<number> {
  return page.evaluate(() => {
    const t = document.activeElement as HTMLTextAreaElement;
    const sel = window.getSelection();
    if (t.tagName !== 'TEXTAREA' && sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const r = range.getClientRects()[0] ?? range.getBoundingClientRect();
      if (r && r.height > 0) return r.top + r.height / 2;
      const node = range.startContainer;
      const line = (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)?.closest('.cm-line');
      const box = line!.getBoundingClientRect();
      return box.top + box.height / 2;
    }
    const cs = getComputedStyle(t);
    const mirror = document.createElement('div');
    mirror.style.cssText = `position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;width:${t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px;font:${cs.font};line-height:${cs.lineHeight}`;
    mirror.textContent = t.value.slice(0, t.selectionStart) + '​';
    document.body.appendChild(mirror);
    const h = mirror.getBoundingClientRect().height;
    mirror.remove();
    return t.getBoundingClientRect().top + parseFloat(cs.paddingTop) + h - parseFloat(cs.lineHeight) / 2 - t.scrollTop;
  });
}

type WordFrame = { st: string | null; src: 'read' | 'field' | '-'; y?: number };

/**
 * After every painted frame for `ms` (a message posted from requestAnimationFrame arrives once the frame is drawn): the editor's
 * state in `scope` and the screen height of the line holding `word` – in the shown read card or in the styled writing field.
 */
function wordLineFrames(page: Page, scope: string, word: string, ms: number): Promise<WordFrame[]> {
  return page.evaluate(
    ({ sel, w, span }) =>
      new Promise<WordFrame[]>((resolve) => {
        const out: WordFrame[] = [];
        const t0 = performance.now();
        const yIn = (root: Element | null | undefined): number | undefined => {
          if (!root) return undefined;
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const i = (n as Text).data.indexOf(w);
            if (i < 0) continue;
            const range = document.createRange();
            range.setStart(n, i);
            range.setEnd(n, i + 1);
            const r = range.getBoundingClientRect();
            return Math.round(r.top + r.height / 2);
          }
          return undefined;
        };
        const look = (): WordFrame => {
          const s = document.querySelector(sel);
          const st = s?.querySelector('[data-docstate]')?.getAttribute('data-docstate') ?? null;
          const read = yIn(s?.querySelector('[data-readcard="shown"]'));
          if (read !== undefined) return { st, src: 'read', y: read };
          const field = yIn(s?.querySelector('[data-markdownfield] .cm-content'));
          return field !== undefined ? { st, src: 'field', y: field } : { st, src: '-' };
        };
        const mc = new MessageChannel();
        mc.port1.onmessage = () => out.push(look());
        const tick = () => {
          mc.port2.postMessage(0);
          if (performance.now() - t0 < span) requestAnimationFrame(tick);
          else setTimeout(() => resolve(out), 30);
        };
        requestAnimationFrame(tick);
      }),
    { sel: scope, w: word, span: ms },
  );
}

/** R13-U1-B2: every drawn frame of the field holds the clicked line within `tolerance` px of `y` – from the first one on. */
function expectLineHeldFromFirstFrame(frames: WordFrame[], y: number, tolerance: number, label: string): void {
  const written = frames.filter((f) => f.src === 'field');
  expect(written.length, `${label}: frames of the field`).toBeGreaterThan(0);
  written.forEach((f, i) => expect(Math.abs(f.y! - y), `${label}, frame ${i} of the field: line at ${f.y}, clicked at ${Math.round(y)}`).toBeLessThanOrEqual(tolerance));
}

/** R13-U1-B2: the line stands from the first drawn frame of the read card or the field where it stays (no jump a frame later). */
function expectStill(frames: WordFrame[], src: 'read' | 'field', label: string): void {
  const shown = frames.filter((f) => f.src === src);
  expect(shown.length, `${label}: frames of the ${src}`).toBeGreaterThan(0);
  const last = shown.at(-1)!.y!;
  shown.forEach((f, i) => expect(Math.abs(f.y! - last), `${label}, frame ${i} of the ${src}: line at ${f.y}, then ${last}`).toBeLessThanOrEqual(2));
}

const DOC = 'Erste Zeile mit Wörtern\n\n- [ ] Kästchen eins\n\nZweiter Absatz zum Klicken, mitten im Text.';

/** The details of a task without a document, with `text` written and Esc pressed: the document reads. */
async function detailsWithDocument(page: Page, text: string): Promise<{ id: string; d: Locator }> {
  await gotoReady(page, '/');
  const id = await taskWithoutDocument(page);
  await gotoReady(page, `/?item=${id}`);
  const d = details(page);
  // r13-g10 (G10-E3): at rest the empty area reads, a click on it writes
  await d.locator('[data-emptyread]').click();
  await expect(docField(d)).toBeFocused();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Escape');
  await expect(d.locator('[data-readcard="shown"]')).toContainText(text.split('\n').at(-1)!.slice(0, 12));
  await page.evaluate(() => document.fonts.ready);
  return { id, d };
}

test.describe('r13-u1: Lesen und Schreiben in den Details, Maus 1440', { tag: ['@desktop', '@details', '@dokument'] }, () => {
  test('ein Klick in den gelesenen Text schreibt genau dort; ein Zug markiert und bleibt im Lesen; das Kästchen bleibt ein Kästchen', async ({ page }) => {
    const { d } = await detailsWithDocument(page, DOC);
    const read = d.locator('[data-readcard="shown"]');
    // a drag selects text and stays in reading
    const from = await pointInText(read, 'Erste Zeile', 0);
    const to = await pointInText(read, 'Wörtern', 3);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('Zeile mit W');
    expect(await docState(d)).toBe('read');
    // the checkbox ticks and the text stays read
    await read.getByRole('checkbox').click();
    await expect(read.getByRole('checkbox')).toBeChecked();
    expect(await docState(d)).toBe('read');
    // a click without movement writes right there
    const at = await pointInText(read, 'mitten', 2);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => docState(d)).toBe('write');
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe('en, mi|tten i');
  });

  test('die angeklickte Zeile bleibt auf ihrer Höhe (der Text springt nicht weg), schon im ersten Bild; nach Esc springt die Lesekarte nicht (R13-U1-B2)', async ({ page }) => {
    const paras = Array.from({ length: 30 }, (_, i) => `Absatz ${i + 1} mit etwas Text, damit die Leiste scrollt.`).join('\n\n');
    const { d } = await detailsWithDocument(page, paras);
    const read = d.locator('[data-readcard="shown"]');
    await read.getByText('Absatz 20 mit').scrollIntoViewIfNeeded();
    const at = await pointInText(read, 'Absatz 20 mit', 7);
    const scope = `${SCENE} [data-panel="details"]`;
    const frames = wordLineFrames(page, scope, 'Absatz 20 mit', 700);
    await page.mouse.click(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page, 4)).toBe('atz |20 m');
    // the caret line within about a line of the click (the field's lines are a shade tighter than the reader's) – in every drawn
    // frame of the field, the first one included
    expectLineHeldFromFirstFrame(await frames, at.y, 30, 'Details');
    await expect.poll(async () => Math.abs((await caretLineY(page)) - at.y), { timeout: 3000 }).toBeLessThanOrEqual(30);
    const back = wordLineFrames(page, scope, 'Absatz 20 mit', 900);
    await page.keyboard.press('Escape');
    expectStill(await back, 'read', 'Details nach Esc');
  });

  // R13-G16-B1 follow-up: since typing ends the switch's anchor, the panel follows the caret to the end of the pasted text, and the
  // case above clicks near the end of the scroll range (there the first frame of the field pulled the offset back: the line stood
  // 104 px low). This one keeps the click far from both ends, as the case above clicked before.
  test('the clicked line holds its height far from the end of the scroll range too (R13-U1-B2)', async ({ page }) => {
    const paras = Array.from({ length: 30 }, (_, i) => `Absatz ${i + 1} mit etwas Text, damit die Leiste scrollt.`).join('\n\n');
    const { d } = await detailsWithDocument(page, paras);
    const read = d.locator('[data-readcard="shown"]');
    await read.getByText('Absatz 1 mit').scrollIntoViewIfNeeded();
    await read.getByText('Absatz 12 mit').scrollIntoViewIfNeeded();
    const room = await read.evaluate((el) => {
      let n: Element | null = el;
      while (n && !(n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== 'visible')) n = n.parentElement;
      return n ? n.scrollHeight - n.clientHeight - n.scrollTop : 0;
    });
    expect(room, 'room left below the scroll offset').toBeGreaterThan(300);
    const at = await pointInText(read, 'Absatz 12 mit', 7);
    const frames = wordLineFrames(page, `${SCENE} [data-panel="details"]`, 'Absatz 12 mit', 700);
    await page.mouse.click(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expectLineHeldFromFirstFrame(await frames, at.y, 30, 'Details');
  });

  // r13-g10 (G10-E1, Robin V411 „Ein Feld, Umschalter weg“): the details have no switch any more – R13-U1-B1's concern (asking for
  // the writing again while writing keeps field and caret) stays as a second click into the writing field; Strg+E reads (G10-E5)
  test('R13-U1-B1: ein zweiter Klick ins schreibende Feld lässt das Schreiben offen, Feld und Cursor an der Stelle; Strg+E liest', async ({ page }) => {
    const { d } = await detailsWithDocument(page, DOC);
    const at = await pointInText(d.locator('[data-readcard="shown"]'), 'mitten', 2);
    await page.mouse.click(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe('en, mi|tten i');
    const again = await pointInText(d.locator('[data-markdownfield]'), 'mitten', 4);
    await page.mouse.click(again.x, again.y);
    await page.waitForTimeout(400);
    expect(await docState(d)).toBe('write');
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe(', mitt|en im ');
    await page.keyboard.press('Control+e');
    await expect.poll(() => docState(d)).toBe('read');
    await expect(d.getByRole('button', { name: 'Lesen', exact: true })).toHaveCount(0);
  });

  test('Wegklicken speichert und liest – auch ein leeres Dokument (r13-g10: die leere Fläche); die leere Lesefläche schreibt beim Klick', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    // empty: a click away reads again – the empty area (r13-g10, G10-E3: overrules U-E1's „ein leeres Dokument bleibt Feld“ in
    // the details; the toolbar belongs to the writing only). r13-g9: the click goes on the heading „Woche“ (the note itself would
    // start writing)
    await d.locator('[data-emptyread]').click();
    await expect(docField(d)).toBeFocused();
    await d.getByText('WOCHE', { exact: true }).click();
    await expect.poll(() => docState(d)).toBe('read');
    await expect(docField(d)).toHaveCount(0);
    await expect(d.locator('[data-emptyread]')).toBeVisible();
    // with text: a click away saves and reads
    await d.locator('[data-emptyread]').click();
    await expect(docField(d)).toBeFocused();
    await page.keyboard.type('Weggeklickt');
    await d.getByText('WOCHE', { exact: true }).click();
    await expect.poll(() => docState(d)).toBe('read');
    await expect(d.locator('[data-readcard="shown"]')).toContainText('Weggeklickt');
    await page.reload();
    await expect(details(page).locator('[data-readcard="shown"]')).toContainText('Weggeklickt');
    // the empty reading (Esc in an empty document): its whole area writes
    const fresh = await (async () => {
      await gotoReady(page, '/');
      return taskWithoutDocument(page);
    })();
    await gotoReady(page, `/?item=${fresh}`);
    await details(page).locator('[data-emptyread]').click();
    await expect(docField(details(page))).toBeFocused();
    await page.keyboard.press('Escape');
    const area = details(page).locator('[data-emptyread]');
    await expect(area).toContainText('Noch kein Dokument – klicken zum Schreiben');
    expect((await boxOf(area)).height).toBeGreaterThanOrEqual(88);
    // r13-kd7 (requirement 4: „Zeit“ for every stage) put a row above „Dokumente“ – at 1440×900 the area's lower end now stands
    // below the window (838 + 88 > 900); a person scrolls the details first, as r13-g10 does before its click on the area
    await area.scrollIntoViewIfNeeded();
    const b = await boxOf(area);
    expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.mouse.move(b.x - 40, b.y - 40);
    await page.screenshot({ path: test.info().outputPath('leere-lesefläche.png'), clip: { x: b.x - 12, y: b.y - 40, width: b.width + 24, height: b.height + 52 } });
    await page.mouse.click(b.x + b.width - 12, b.y + b.height - 10);
    await expect(docField(details(page))).toBeFocused();
  });

  test('Überschriften: Strg+2 und der Knopf machen die aktuelle Zeile zur Überschrift; Enter danach beginnt normalen Text', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    const field = docField(details(page));
    // r13-g10 (G10-E3): at rest the empty area reads, a click on it writes
    await details(page).locator('[data-emptyread]').click();
    await expect(field).toBeFocused();
    await page.keyboard.insertText('Einleitung\nAbschnitt');
    await page.keyboard.press('Control+2');
    await expectFieldValue(field, 'Einleitung\n## Abschnitt');
    await page.keyboard.press('Control+2');
    await expectFieldValue(field, 'Einleitung\nAbschnitt');
    // the button steps the line: text → H1 → H2 (no new line „## Überschrift“)
    // (r13-g10: the press comes before the first autosave – the blur saves, the item's first document is made and the chip row
    // comes in above the field; the field keeps its place, so the release still lands on the button)
    const button = details(page).getByRole('button', { name: /^Überschrift/ });
    await button.click();
    await expectFieldValue(field, 'Einleitung\n# Abschnitt');
    await button.click();
    await expectFieldValue(field, 'Einleitung\n## Abschnitt');
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Text darunter');
    await expectFieldValue(field, 'Einleitung\n## Abschnitt\nText darunter');
    // the browser's own undo in the field takes the typing back step by step (one native edit per change)
    await page.keyboard.press('Control+z');
    await expect.poll(() => fieldValue(field)).not.toBe('Einleitung\n## Abschnitt\nText darunter');
  });
});

/** „Editor & Dateien“: a new document (n, Enter) with `text` written and Esc pressed – the pane reads it. */
async function filesWithDocument(page: Page, text: string): Promise<Locator> {
  await page.goto('/dateien');
  await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press('n');
  const pane = page.locator(`${SCENE} [data-pane]`);
  await expect(pane.getByRole('textbox', { name: 'Titel', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(docField(pane)).toBeFocused();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Escape');
  await expect(pane.locator('[data-readcard="shown"]')).toContainText(text.split('\n').at(-1)!.slice(0, 12));
  return pane;
}

// r13-ms1 (MS1-E2; R13-U1-B2, rest): after Esc the caret's paragraph stands where its writing line stood – the anchor per block
// (web: the reader's block of the caret, from the DOM). Before: 58 px (details) and 72 px (files) off, the anchor hung on the share
// of the text. Limit ± 8 px (the acceptance of MS1); the read card stands from its first frame (expectStill).
test.describe('r13-u1: nach Esc steht der Absatz auf der Höhe der Schreibzeile, Maus 1440', { tag: ['@desktop', '@details', '@dokument'] }, () => {
  // 30 paragraphs of different lengths, a heading before every sixth: the share of the text is far from a paragraph's place
  const PARAS = Array.from({ length: 30 }, (_, i) => `${i % 6 === 5 ? `## Teil ${(i + 1) / 6}\n\n` : ''}Absatz ${i + 1} mit etwas Text${' und noch mehr Text, der die Zeile füllt'.repeat(i % 4)}.`).join('\n\n');
  const PLACES = [
    { name: 'Details', scope: `${SCENE} [data-panel="details"]`, open: async (page: Page) => (await detailsWithDocument(page, PARAS)).d },
    { name: 'Editor & Dateien', scope: `${SCENE} [data-pane]`, open: (page: Page) => filesWithDocument(page, PARAS) },
  ];
  // R13-MS1-B1: Strg+E (the switch „Lesen | Schreiben“ from the keyboard) keeps the paragraph like Esc – without Esc's own blur the
  // still focused field is removed in the commit that reads, and its blur must not take the place anew (that was 62–113 px off)
  const KEYS = [
    { name: 'Esc', key: 'Escape' },
    { name: 'Strg+E', key: 'Control+e' },
  ];
  const CASES = PLACES.flatMap((place) => KEYS.flatMap(({ name: keyName, key }) => [3, 15, 28].map((n) => ({ place, keyName, key, n }))));
  for (const { place, keyName, key, n } of CASES) {
    test(`${place.name}: Cursor in Absatz ${n}, ${keyName} – der Absatz steht ± 8 px auf der Höhe der Schreibzeile, die Lesekarte ab dem ersten Bild still`, async ({ page }) => {
      const host = await place.open(page);
      const read = host.locator('[data-readcard="shown"]');
      const word = `Absatz ${n} mit`;
      await read.getByText(word).scrollIntoViewIfNeeded();
      const at = await steadyPointInText(read, word, 7);
      await page.mouse.click(at.x, at.y);
      await expect(docField(host)).toBeFocused();
      expect(await aroundCaret(page, 4)).toBe(`atz |${`${n} mit`.slice(0, 4)}`);
      // the writing line, once the field stands still
      let caretY = await caretLineY(page);
      await expect
        .poll(async () => {
          await page.waitForTimeout(150);
          const now = await caretLineY(page);
          const still = Math.abs(now - caretY) < 0.5;
          caretY = now;
          return still;
        })
        .toBe(true);
      const back = wordLineFrames(page, place.scope, word, 900);
      await page.keyboard.press(key);
      const frames = await back;
      expectStill(frames, 'read', `${place.name} nach ${keyName}`);
      const readY = (await pointInText(read, word, 0)).y;
      test.info().annotations.push({ type: `${place.name} ${keyName} Absatz ${n}`, description: `Schreibzeile ${caretY.toFixed(1)}, gelesen ${readY.toFixed(1)}, Versatz ${(readY - caretY).toFixed(1)} px` });
      expect(Math.abs(readY - caretY), `paragraph ${n}: read at ${readY.toFixed(1)}, written at ${caretY.toFixed(1)}`).toBeLessThanOrEqual(8);
    });
  }

  test('Editor & Dateien, Cursor ganz oben: Esc ohne Sprung (Platz über dem Lesetext), der Platz geht beim Scrollen weg, ohne dass der Text springt', async ({ page }) => {
    const host = await filesWithDocument(page, PARAS);
    const read = host.locator('[data-readcard="shown"]');
    const word = 'Absatz 1 mit';
    // writing with the caret at the start: the pane at its top, the toolbar above the text
    await read.getByText('Absatz 30 mit').scrollIntoViewIfNeeded();
    const at = await steadyPointInText(read, 'Absatz 30 mit', 7);
    await page.mouse.click(at.x, at.y);
    await expect(docField(host)).toBeFocused();
    await page.keyboard.press('Control+Home');
    await expect.poll(() => aroundCaret(page, 4)).toBe('|Absa');
    const fb = await boxOf(host.locator('[data-markdownfield]'));
    await page.mouse.move(fb.x + 40, Math.max(fb.y, 200));
    await page.mouse.wheel(0, -5000);
    await page.waitForTimeout(300);
    const caretY = await caretLineY(page);
    await page.keyboard.press('Escape');
    await expect.poll(async () => Math.abs((await pointInText(read, word, 0)).y - caretY)).toBeLessThanOrEqual(8);
    // the room the toolbar left (the top of the pane: no scroll could keep the line)
    const room = () => read.evaluate((el) => parseFloat(getComputedStyle(el.parentElement!).marginTop) || 0);
    const before = await room();
    test.info().annotations.push({ type: 'Platz oben', description: `Schreibzeile ${caretY.toFixed(1)}, Platz ${before} px` });
    expect(before, 'room above the read text (the toolbar’s row less the card’s own padding)').toBeGreaterThan(20);
    const y0 = (await pointInText(read, word, 0)).y;
    // scrolled past it: the room goes and the text moved by the wheel's step only
    const b = await boxOf(read);
    await page.mouse.move(b.x + 40, b.y + 40);
    await page.mouse.wheel(0, 300);
    await expect.poll(room).toBe(0);
    await expect.poll(async () => Math.abs(y0 - (await pointInText(read, word, 0)).y - 300), { message: 'the text moved by the wheel step' }).toBeLessThanOrEqual(2);
    // back at the top: the text where it reads without the toolbar's push
    await page.mouse.wheel(0, -2000);
    await expect.poll(async () => Math.abs((await pointInText(read, word, 0)).y - (y0 - before))).toBeLessThanOrEqual(2);
  });
});

test.describe('r13-u1: Kurznotiz bis 1.000 Zeichen, Maus 1440', { tag: ['@desktop', '@details'] }, () => {
  test('ab 280 Zeichen der Hinweis; nach 1.000 nimmt das Feld nichts mehr an, Einfügen kürzt mit Toast; „Als Dokument anlegen“ schreibt', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    const note = d.getByRole('textbox', { name: 'Kurznotiz' });
    const hint = d.locator('[data-notehint]');
    // r13-g9 (G9-E2, V434 „nicht permantentne schreibfeld“): the note is text at rest – a click on it writes
    await d.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true }).click();
    await expect(note).toBeFocused();
    await page.keyboard.insertText('x'.repeat(279));
    await expect(hint).toHaveCount(0);
    await page.keyboard.type('y');
    await expect(hint).toContainText('Länger?');
    await expect(hint.getByRole('button', { name: 'Als Dokument anlegen' })).toBeVisible();
    await page.keyboard.insertText('z'.repeat(20));
    expect((await note.inputValue()).length).toBe(300);
    // a paste over the limit: cut to 1,000, a toast says so
    await page.keyboard.insertText('p'.repeat(900));
    await expect(note).toHaveValue('x'.repeat(279) + 'y' + 'z'.repeat(20) + 'p'.repeat(700));
    await expect(toast(page)).toContainText('Kurznotiz gekürzt – höchstens 1.000 Zeichen');
    await expect(hint).toContainText('Höchstens 1.000 Zeichen. Länger?');
    const nb = await boxOf(note);
    await page.screenshot({ path: test.info().outputPath('kurznotiz-grenze.png'), clip: { x: nb.x - 12, y: nb.y - 36, width: nb.width + 24, height: nb.height + 84 } });
    // typing at the limit is not taken
    await page.keyboard.type('q');
    expect((await note.inputValue()).length).toBe(1000);
    expect(await note.inputValue()).not.toContain('q');
    // the field grew with its text, at most six lines
    expect((await boxOf(note)).height).toBeGreaterThan(100);
    expect((await boxOf(note)).height).toBeLessThan(6 * 25 + 40);
    // the blur takes it over; „Als Dokument anlegen“ makes a new document of the item, in writing – the note stays
    await hint.getByRole('button', { name: 'Als Dokument anlegen' }).click();
    await expect(docField(d)).toBeFocused();
    await page.reload();
    // r13-g9: at rest the note is text (its whole text in the element, four lines shown)
    await expect(details(page).locator('[data-notetext]')).toHaveText('x'.repeat(279) + 'y' + 'z'.repeat(20) + 'p'.repeat(700));
    await expect(details(page).getByRole('tab')).toHaveCount(1);
  });
});

test.describe('r13-u1: dasselbe Muster in „Editor & Dateien“ und auf der Pinnwand, Maus 1440', { tag: ['@desktop', '@dokument', '@pinnwand'] }, () => {
  test('Editor & Dateien: ein Klick in den gelesenen Text schreibt dort; Wegklicken liest', async ({ page }) => {
    await page.goto('/dateien?doc=lib-1');
    const pane = page.locator(`${SCENE} [data-pane]`);
    const read = pane.locator('[data-readcard="shown"]');
    await expect(read).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const at = await pointInText(read, 'Kilometer', 4);
    const frames = wordLineFrames(page, `${SCENE} [data-pane]`, 'Kilometer', 700);
    await page.mouse.click(at.x, at.y);
    await expect(docField(pane)).toBeFocused();
    expect(await aroundCaret(page, 4)).toBe('Kilo|mete');
    // R13-U1-B2: the line stands from the field's first drawn frame where it stays (this short document does not scroll – the
    // toolbar above the field moves the text down and no page above can take it back; the details case checks the height)
    expectStill(await frames, 'field', 'Dateien');
    // R13-U1-B1: the active „Schreiben“ keeps the writing, the field and its caret
    await pane.getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    await page.waitForTimeout(400);
    expect(await docState(pane)).toBe('write');
    await expect(docField(pane)).toBeFocused();
    expect(await aroundCaret(page, 4)).toBe('Kilo|mete');
    const back = wordLineFrames(page, `${SCENE} [data-pane]`, 'Kilometer', 900);
    await page.keyboard.press('Escape');
    expectStill(await back, 'read', 'Dateien nach Esc');
    // a click away reads (U-E1)
    const again = await pointInText(read, 'Kilometer', 4);
    await page.mouse.click(again.x, again.y);
    await expect(docField(pane)).toBeFocused();
    await pane.getByText(/geändert/).click();
    await expect.poll(() => docState(pane)).toBe('read');
  });

  test('Pinnwand: der Doppelklick auf eine Notiz schreibt in der Karte, das Wort an der Stelle markiert', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 4);
    const id = 'canvas-allgemein~doc~note-01';
    const card = page.locator(`${SCENE} [data-canvascard="${id}"]`);
    const reader = card.locator('[data-reader]');
    await expect(reader).toBeVisible({ timeout: 30_000 });
    // a word of four letters or more in the note's text, clicked inside after its second letter
    const word = await reader.evaluate((el) => (el.textContent ?? '').match(/[\p{L}]{5,}/u)?.[0] ?? '');
    expect(word.length).toBeGreaterThanOrEqual(5);
    const at = await pointInText(reader, word, 2);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    const field = page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' });
    await expect(field).toBeFocused();
    // r13-u3 (U-E8 „Doppelklick (Wort)“, Robin N069): the double click marks the word it hit – before, the caret stood in it
    const marked = () =>
      page.evaluate(() => {
        const t = document.activeElement as HTMLTextAreaElement | null;
        return t && typeof t.selectionStart === 'number' ? t.value.slice(t.selectionStart, t.selectionEnd) : '';
      });
    await expect.poll(marked).toBe(word);
  });
});

test.describe('r13-u1: Tipp in den gelesenen Text, Handy 390', { tag: ['@mobile', '@dokument', '@details'] }, () => {
  test('Dokument-Route: ein Tipp schreibt an der Stelle', async ({ page }) => {
    await page.goto('/doc/lib-1');
    const read = page.locator('[data-readcard="shown"]');
    await expect(read).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const at = await steadyPointInText(read, 'Bereich', 3);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    expect(await aroundCaret(page, 3)).toBe('Ber|eic');
  });

  test('R13-U1-B3: ein Tipp aufs Kästchen hakt ab und bleibt im Lesen; Wischen über langen Lesetext scrollt und bleibt im Lesen', async ({ page }) => {
    // the document route: a tap on a checkbox ticks it, the text stays read
    await page.goto('/doc/lib-1');
    const read = page.locator('[data-readcard="shown"]');
    await expect(read).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const box = read.getByRole('checkbox').first();
    const was = await box.isChecked();
    const b = await boxOf(box);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await expect.poll(() => box.isChecked()).toBe(!was);
    await page.waitForTimeout(400);
    await expect(page.locator('[data-docstate]').first()).toHaveAttribute('data-docstate', 'read');
    await expect(page.getByRole('textbox', { name: 'Dokument' })).toHaveCount(0);

    // the details route with a long document (it scrolls there): a finger wiped up over the read text scrolls and stays read
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/item/${id}`);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await page.waitForTimeout(400); // the route's opening window (D12)
    // r13-g10 (G10-E3): the details read at rest – a tap on the empty area writes
    await d.locator('[data-emptyread]').tap();
    await expect(docField(d)).toBeFocused();
    await page.keyboard.insertText(Array.from({ length: 26 }, (_, i) => `Absatz ${i + 1} mit Text zum Wischen, damit die Seite scrollt.`).join('\n\n'));
    // a tap away saves and reads (U-E1; r13-g9: on the heading „Woche“ – the note itself would now start writing)
    await d.getByText('WOCHE', { exact: true }).tap();
    await expect.poll(() => docState(d)).toBe('read');
    const text = d.locator('[data-readcard="shown"]');
    await expect(text).toContainText('Absatz 26');
    /** The largest offset of any scrolling box (the route scrolls in its own view). */
    const scrolled = () =>
      page.evaluate(() => Math.max(window.scrollY, ...[...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollTop)));
    await text.getByText('Absatz 3 mit').scrollIntoViewIfNeeded();
    const before = await scrolled();
    const from = await pointInText(text, 'Absatz 3 mit', 4);
    const y0 = Math.min(780, from.y + 300);
    // CDP touch: start, moves, end – a real wipe (Playwright's touchscreen only taps)
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: y0 }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: y0 - 35 * i }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.waitForTimeout(600);
    expect(await scrolled(), 'the wipe scrolled the page').toBeGreaterThan(before + 100);
    expect(await docState(d)).toBe('read');
    await expect(docField(d)).toHaveCount(0);
  });

  test('Details-Route: Kurznotiz mit 300 Zeichen zeigt den Hinweis und nimmt nach 1.000 nichts mehr an', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/item/${id}`);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    const note = d.getByRole('textbox', { name: 'Kurznotiz' });
    await page.waitForTimeout(400); // the route's opening window (D12)
    // r13-g9: the note is text at rest – a tap on it writes
    await d.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true }).tap();
    await expect(note).toBeFocused();
    await page.keyboard.insertText('n'.repeat(300));
    await expect(d.locator('[data-notehint]')).toContainText('Länger?');
    expect((await boxOf(d.locator('[data-notehint]').getByRole('button', { name: 'Als Dokument anlegen' }))).height).toBeGreaterThanOrEqual(43.5);
    await page.keyboard.insertText('m'.repeat(800));
    expect((await note.inputValue()).length).toBe(1000);
  });
});
