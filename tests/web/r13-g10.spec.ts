// r13-g10 (Robin N082 V388 „die integration von dokumente naja mit leese und schrebein einfügen is noch eher suboptiomal“, N095
// V411 Frage 4 „Ein Feld, Umschalter weg (Empfehlung)“; Auftrag runde13-gestaltung, Paket G10, G10-E1 to E6): the document in the
// details is one field without a switch. At rest it reads (without text: the empty area „Noch kein Dokument – klicken zum
// Schreiben“), a click writes at the place it hit, Esc or a click beside reads again (an empty document too); reading and writing
// share the read card's frame (the border accent while writing), the toolbar stands only while writing, and the clicked line stays
// at its screen height (± 2 px, from the field's first frame on; text x ± 1 px) – also on the way back. Before its content the
// frame stands without toolbar at the empty area's height (88 px), then at most one change.
// „Neues Dokument“ and „Aus Dateien …“ are two symbols beside the heading (G10-E1, E5), the chip row stands only with documents.
// Where: desktop 1440 × 900 (mouse; panel in-flow on the right), a tall window where the panel cannot scroll (the details make
// room, and give it back – R13-G10-B1), iPad portrait 820 × 1180 (touch; overlay), phone 390 × 844 (touch; route).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const docField = (d: Locator): Locator => d.getByRole('textbox', { name: 'Dokument' });
const docState = (d: Locator) => d.locator('[data-docstate]').first().getAttribute('data-docstate');
const readCard = (d: Locator): Locator => d.locator('[data-readcard="shown"]');
const emptyArea = (d: Locator): Locator => d.locator('[data-emptyread]');
const boldTool = (d: Locator): Locator => d.getByRole('button', { name: 'Fett einfügen' });

/** Ids of the items of the current week without a document, open (KW 41 in the seed). */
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
            resolve((items.result as { id: string; week: string; doneAt?: number; date?: string }[]).filter((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id)).map((i) => i.id));
          };
        };
      }),
  );
}

/** The documents hung on an item. */
async function documentsOf(page: Page, itemId: string): Promise<string[]> {
  return page.evaluate(
    (id) =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('item_documents', 'readonly').objectStore('item_documents').getAll();
          all.onsuccess = () => {
            db.close();
            resolve((all.result as { itemId: string; documentId: string }[]).filter((l) => l.itemId === id).map((l) => l.documentId));
          };
          all.onerror = () => reject(all.error);
        };
      }),
    itemId,
  );
}

/** The details of an item without a document, standing open (the document section is ready, its empty area there). */
async function openWithoutDocument(page: Page, url: (id: string) => string = (id) => `/?item=${id}`): Promise<{ id: string; d: Locator }> {
  await gotoReady(page, '/');
  const ids = await itemsWithoutDocument(page);
  expect(ids.length, 'tasks without a document in KW 41').toBeGreaterThan(0);
  await gotoReady(page, url(ids[0]));
  const d = details(page);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  await expect(emptyArea(d)).toBeVisible();
  return { id: ids[0], d };
}

/**
 * G10-E1: the two symbols beside the heading „Dokumente“ – named, with their tooltip, on the heading's line right of it, the face
 * `face` px (28 with the mouse; at touch the button 44 px around it); no chip row without a document.
 */
async function expectSymbols(d: Locator, hit: number): Promise<void> {
  const head = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
  for (const name of ['Neues Dokument', 'Vorhandenes Dokument …']) {
    const b = d.getByRole('button', { name, exact: true });
    await expect(b, name).toHaveCount(1);
    expect(await b.getAttribute('title'), `${name}: tooltip`).toBe(name);
    const box = await boxOf(b);
    expect(Math.abs(box.y + box.height / 2 - (head.y + head.height / 2)), `${name} on the heading's line`).toBeLessThanOrEqual(2);
    expect(box.x, `${name} right of the heading`).toBeGreaterThan(head.x + head.width);
    expect(Math.round(box.width), `${name}: button`).toBe(hit);
    expect(Math.round(box.height)).toBe(hit);
  }
  await expect(d.locator('[data-docchips]'), 'no chip row without a document').toHaveCount(0);
}

/** Writes `text` into the empty document (a click on the empty area) and reads it again (Esc): the read card shows it. */
async function writeDocument(page: Page, d: Locator, text: string): Promise<void> {
  await emptyArea(d).click();
  await expect(docField(d)).toBeFocused();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Escape');
  await expect(readCard(d)).toContainText(text.split('\n').at(-1)!.slice(0, 12));
  await page.evaluate(() => document.fonts.ready);
}

/** A point just inside the character `offset` of `word` in the rendered text of `root`: a click there puts the caret before it. */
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
  expect(p, `„${word}“ in the read text`).not.toBeNull();
  return p!;
}

/** The focused field's text around its caret (`|` marks it). */
async function aroundCaret(page: Page, n = 6): Promise<string> {
  return page.evaluate((k) => {
    const t = document.activeElement as HTMLTextAreaElement | null;
    if (!t || typeof t.selectionStart !== 'number') return '(kein Feld)';
    const at = t.selectionStart;
    return `${t.value.slice(Math.max(0, at - k), at)}|${t.value.slice(at, at + k)}`;
  }, n);
}

interface WordFrame {
  st: string | null;
  src: 'read' | 'field' | '-';
  /** Centre height and left edge of the word's first character (client px). */
  y?: number;
  x?: number;
  /** The toolbar stands (its „Fett einfügen“). */
  bar: boolean;
}

/**
 * After every painted frame for `ms`: the document's state in the details, the line holding `word` – in the read card on stage
 * (visible) or in the writing field – and whether the toolbar stands.
 */
function wordFrames(page: Page, word: string, ms: number): Promise<WordFrame[]> {
  return page.evaluate(
    ({ w, span }) =>
      new Promise<WordFrame[]>((resolve) => {
        const out: WordFrame[] = [];
        const t0 = performance.now();
        const at = (root: Element | null | undefined): [number, number] | undefined => {
          if (!root) return undefined;
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const i = (n as Text).data.indexOf(w);
            if (i < 0) continue;
            const range = document.createRange();
            range.setStart(n, i);
            range.setEnd(n, i + 1);
            const r = range.getBoundingClientRect();
            return [Math.round((r.top + r.height / 2) * 10) / 10, Math.round(r.left * 10) / 10];
          }
          return undefined;
        };
        const look = (): WordFrame => {
          const p = [...document.querySelectorAll('[data-panel="details"]')].find((e) => e.getBoundingClientRect().width > 0);
          const st = p?.querySelector('[data-docstate]')?.getAttribute('data-docstate') ?? null;
          const bar = !!p?.querySelector('[aria-label="Fett einfügen"]');
          const card = p?.querySelector('[data-readcard="shown"]');
          const read = card && getComputedStyle(card).visibility === 'visible' ? at(card) : undefined;
          if (read) return { st, src: 'read', y: read[0], x: read[1], bar };
          const field = at(p?.querySelector('[data-markdownfield] .cm-content'));
          return field ? { st, src: 'field', y: field[0], x: field[1], bar } : { st, src: '-', bar };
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
    { w: word, span: ms },
  );
}

const trace = (frames: WordFrame[]) => frames.map((f) => `${f.src[0]}${f.y ?? ''}${f.bar ? 'T' : ''}`).join(' ');

/**
 * The line holding the word stays at `y` (± 2 px) and its text at `x` (± 1 px) in every drawn frame after the action – read card
 * or field, never a frame without it; the frames of `src` are there (the switch happened).
 */
function expectHeld(frames: WordFrame[], y: number, x: number, src: 'read' | 'field', label: string): void {
  const after = frames.slice(frames.findIndex((f) => f.src === src));
  expect(after.length, `${label}: frames of the ${src} (${trace(frames)})`).toBeGreaterThan(0);
  expect(after.filter((f) => f.src === '-').length, `${label}: no frame without the text (${trace(frames)})`).toBe(0);
  after.forEach((f, i) => {
    expect(Math.abs(f.y! - y), `${label}, frame ${i} (${f.src}): line at ${f.y}, before ${y} (${trace(frames)})`).toBeLessThanOrEqual(2);
    expect(Math.abs(f.x! - x), `${label}, frame ${i} (${f.src}): text x ${f.x}, before ${x}`).toBeLessThanOrEqual(1);
  });
}

/** The word's line now: in the read card or the field (centre height, left edge of its first character). */
async function wordAt(page: Page, word: string): Promise<{ y: number; x: number }> {
  const [f] = await wordFrames(page, word, 0);
  expect(f.y, `„${word}“ on screen`).toBeDefined();
  return { y: f.y!, x: f.x! };
}

/**
 * A picture of the document section: from above the heading „Dokumente“ to below the field – or, with `around` (a long document),
 * 320 px around that height; always inside the panel and the window.
 */
async function shotDocument(page: Page, d: Locator, name: string, around?: number): Promise<void> {
  const p = await boxOf(d);
  const head = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
  const body = await boxOf(d.locator('[data-docstate]').first());
  const vw = page.viewportSize()!.width;
  const vh = page.viewportSize()!.height;
  const x = Math.max(0, p.x);
  const top = Math.max(0, around === undefined ? head.y - 60 : around - 160);
  const bottom = Math.min(vh, around === undefined ? body.y + Math.min(body.height, 260) + 16 : around + 160);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y: top, width: Math.min(p.width, vw - x), height: Math.max(40, bottom - top) } });
}

const LONG = Array.from({ length: 24 }, (_, i) => `Absatz ${i + 1} mit etwas Text, damit die Leiste scrollt.`).join('\n\n');
const SHORT = 'Erste Zeile mit Wörtern\n\nZweiter Absatz zum Klicken, mitten im Text.';

test.describe('r13-g10: Dokument als ein Feld in den Details, Maus 1440', { tag: ['@desktop', '@details', '@dokument'] }, () => {
  test('kein Umschalter; in Ruhe lesen; ein Klick schreibt dort, die Zeile bleibt (± 2 px, x ± 1 px) ab dem ersten Bild; Werkzeugleiste nur beim Schreiben; Esc liest an derselben Stelle', async ({ page }) => {
    const { d } = await openWithoutDocument(page);
    // no switch in the details, the two symbols beside the heading (G10-E1); the empty area reads at rest
    await expectSymbols(d, 28);
    await expect(d.getByRole('button', { name: 'Lesen', exact: true })).toHaveCount(0);
    await expect(d.getByRole('button', { name: /^Schreiben/ })).toHaveCount(0);
    expect(await docState(d)).toBe('read');
    await expect(boldTool(d), 'no toolbar at rest').toHaveCount(0);
    await writeDocument(page, d, LONG);
    expect(await docState(d)).toBe('read');
    await expect(boldTool(d), 'no toolbar while reading').toHaveCount(0);
    // a paragraph in the middle, in view; the panel scrolls
    await readCard(d).getByText('Absatz 14 mit').scrollIntoViewIfNeeded();
    const at = await pointInText(readCard(d), 'Absatz 14 mit', 10);
    const before = await wordAt(page, 'Absatz 14 mit');
    await shotDocument(page, d, 'lesen-1440.png', before.y);
    const frames = wordFrames(page, 'Absatz 14 mit', 700);
    await page.mouse.click(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page, 3), 'the caret at the clicked character').toBe('14 |mit');
    expect(await docState(d)).toBe('write');
    await expect(boldTool(d), 'the toolbar while writing').toBeVisible();
    expectHeld(await frames, before.y, before.x, 'field', 'Klick');
    await shotDocument(page, d, 'schreiben-1440.png', before.y);
    // the frame: the read card's (radius 4 since r14-fm1, N309 – before 8; hairline border) – while writing its border accent
    const look = await d.locator('[data-markdownfield] .cm-editor').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { radius: cs.borderTopLeftRadius, width: cs.borderTopWidth };
    });
    expect(look).toEqual({ radius: '4px', width: '1px' });
    // Esc: saved, reading in place – the line stays, no frame without the text, no toolbar
    await page.keyboard.type('X');
    const writing = await wordAt(page, 'Absatz 14 Xmit');
    const back = wordFrames(page, 'Absatz 14 Xmit', 900);
    await page.keyboard.press('Escape');
    await expect.poll(() => docState(d)).toBe('read');
    expectHeld(await back, writing.y, writing.x, 'read', 'Esc');
    await expect(boldTool(d)).toHaveCount(0);
    await expect(readCard(d)).toContainText('Absatz 14 Xmit');
  });

  test('kurzer Inhalt, die Leiste kann nicht scrollen (1440 × 1400): die Zeile bleibt trotzdem; Klick daneben liest, der Text ist gespeichert', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1400 });
    const { id } = await openWithoutDocument(page);
    await writeDocument(page, details(page), SHORT);
    // the first writing made the document: its chip row came in above the field while it wrote (the field kept its place, the
    // panel scrolled into the room below the content and keeps the read line there) – the case starts with the panel opened anew
    await gotoReady(page, `/?item=${id}`);
    const d = details(page);
    await expect(readCard(d)).toContainText('mitten');
    await page.evaluate(() => document.fonts.ready);
    const scroller = await d.evaluate((p) => {
      const s = [...p.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 200)!;
      return { scroll: s.scrollHeight - s.clientHeight, top: s.scrollTop };
    });
    expect(scroller.scroll, 'the content fits: nothing to scroll').toBeLessThanOrEqual(1);
    const at = await pointInText(readCard(d), 'mitten', 2);
    const before = await wordAt(page, 'mitten');
    const frames = wordFrames(page, 'mitten', 700);
    await page.mouse.click(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe('en, mi|tten i');
    expectHeld(await frames, before.y, before.x, 'field', 'Klick ohne Scrollraum');
    // a click beside (the heading „Woche“): saved and read, the line stays
    await page.keyboard.type('Y');
    const writing = await wordAt(page, 'miYtten');
    const back = wordFrames(page, 'miYtten', 900);
    await d.getByText('WOCHE', { exact: true }).click();
    await expect.poll(() => docState(d)).toBe('read');
    expectHeld(await back, writing.y, writing.x, 'read', 'Klick daneben');
    await expect(readCard(d)).toContainText('miYtten');
    // R13-G10-B1: back at the top the room for the anchor is gone again – nothing to scroll below the content
    const after = await d.evaluate((p) => {
      const s = [...p.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 200)!;
      return { scroll: s.scrollHeight - s.clientHeight, top: s.scrollTop };
    });
    expect(after.top, 'at the top').toBe(0);
    expect(after.scroll, 'no room left below the content').toBeLessThanOrEqual(1);
    // saved: after a reload the text reads
    await gotoReady(page, `/?item=${id}`);
    await expect(readCard(details(page))).toContainText('miYtten');
  });

  test('ohne Dokument: die leere Fläche (88 px, Rahmen der Lesekarte) schreibt beim Klick, der Rahmen bleibt stehen; Esc ohne Text liest wieder, es entsteht kein Dokument', async ({ page }) => {
    const { id, d } = await openWithoutDocument(page);
    const area = emptyArea(d);
    await expect(area).toContainText('Noch kein Dokument – klicken zum Schreiben');
    await area.scrollIntoViewIfNeeded();
    const rest = await boxOf(area);
    expect(rest.height, 'the empty area: 88 px').toBeGreaterThanOrEqual(87.5);
    expect(rest.height).toBeLessThanOrEqual(88.5);
    // r14-fm1 (N309): the read card's corner 4 (before 8)
    expect(await area.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('4px');
    // both pictures at the same screen height: the frame stands, the toolbar comes in above it
    await shotDocument(page, d, 'leer-1440.png', rest.y + 30);
    await area.click({ position: { x: rest.width - 20, y: rest.height - 12 } });
    await expect(docField(d)).toBeFocused();
    await expect(boldTool(d)).toBeVisible();
    const frame = await boxOf(d.locator('[data-markdownfield] .cm-editor'));
    expect(Math.abs(frame.y - rest.y), `the frame's top stays (${frame.y} vs ${rest.y})`).toBeLessThanOrEqual(1);
    expect(Math.abs(frame.x - rest.x), 'the frame’s left edge stays').toBeLessThanOrEqual(0.5);
    expect(frame.height, 'the field: at least the empty area’s height').toBeGreaterThanOrEqual(87.5);
    await expect(area, 'the empty area gave way to the field').toHaveCount(0);
    await shotDocument(page, d, 'leer-schreiben-1440.png', rest.y + 30);
    // Esc without text: the empty area again, no document
    await page.keyboard.press('Escape');
    await expect(emptyArea(d)).toBeVisible();
    expect(await docState(d)).toBe('read');
    await expect(boldTool(d)).toHaveCount(0);
    expect(await documentsOf(page, id), 'no document without text').toEqual([]);
    // a click beside without text: the same
    await emptyArea(d).click();
    await expect(docField(d)).toBeFocused();
    await d.getByText('WOCHE', { exact: true }).click();
    await expect(emptyArea(d)).toBeVisible();
    expect(await documentsOf(page, id)).toEqual([]);
    // text written, then removed: the document stays, empty – it reads as the empty area (G10-E3). Its first save makes the
    // document and the chip row comes in above the field: the field keeps its place on screen (± 1 px)
    await emptyArea(d).click();
    const f0 = await boxOf(d.locator('[data-markdownfield] .cm-editor'));
    await page.keyboard.insertText('Kurz');
    await expect.poll(() => documentsOf(page, id).then((x) => x.length)).toBe(1);
    await expect(d.locator('[data-docchips="ready"]'), 'the chip row of the new document').toHaveCount(1);
    const f1 = await boxOf(d.locator('[data-markdownfield] .cm-editor'));
    expect(Math.abs(f1.y - f0.y), `the field stays where it was (${f0.y} → ${f1.y})`).toBeLessThanOrEqual(1);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await expect(emptyArea(d)).toContainText('Noch leer – klicken zum Schreiben');
    expect(await docState(d)).toBe('read');
  });

  test('kein Text geht verloren: Schließen beim Schreiben und der Wechsel zu einem anderen Element speichern', async ({ page }) => {
    const { id, d } = await openWithoutDocument(page);
    await emptyArea(d).click();
    await expect(docField(d)).toBeFocused();
    await page.keyboard.insertText('Alpha');
    await d.getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(details(page)).toHaveCount(0);
    await gotoReady(page, `/?item=${id}`);
    await expect(readCard(details(page))).toContainText('Alpha');
    // writing, then another item chosen on the board: saved; back at the first item the text reads
    await readCard(details(page)).scrollIntoViewIfNeeded();
    const at = await pointInText(readCard(details(page)), 'Alpha', 2);
    await page.mouse.click(at.x, at.y);
    await expect(docField(details(page))).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Beta');
    const other = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([data-itemid="${id}"])`), { inset: { top: 120, bottom: 120, right: 420 } });
    await other.click();
    await expect.poll(() => page.url()).not.toContain(`item=${id}`);
    await gotoReady(page, `/?item=${id}`);
    await expect(readCard(details(page))).toContainText('Alpha Beta');
  });

  test('Tastatur (R13-G10-B3): die Lesekarte ist ein Tab-Halt „Dokument – Enter schreibt“; Enter und Strg+E schreiben, nach Esc steht der Fokus wieder auf ihr', async ({ page }) => {
    const { d } = await openWithoutDocument(page);
    await writeDocument(page, d, 'Erste Zeile.\n\nZweiter Absatz.');
    const card = d.getByRole('group', { name: 'Dokument – Enter schreibt' });
    await expect(card, 'after Esc the focus is on the read card').toBeFocused();
    for (const key of ['Enter', 'Control+e']) {
      await page.keyboard.press(key);
      await expect(docField(d), `${key} writes`).toBeFocused();
      expect(await docState(d)).toBe('write');
      await page.keyboard.press('Escape');
      await expect(card, `${key}: back on the read card`).toBeFocused();
      expect(await docState(d)).toBe('read');
    }
    // reached by Tab from the control before it (the chip's menu)
    await d.getByRole('button', { name: /^Menü: / }).first().focus();
    await page.keyboard.press('Tab');
    await expect(card, 'a tab stop after the chip row').toBeFocused();
    await expect(readCard(d)).toContainText('Zweiter Absatz.');
  });

  test('„Neues Dokument“ makes one, hangs it on and writes; an empty new document reads as the empty area; „Aus Dateien …“ opens the picker', async ({ page }) => {
    const { id, d } = await openWithoutDocument(page);
    await d.getByRole('button', { name: 'Neues Dokument', exact: true }).click();
    await expect(docField(d)).toBeFocused();
    await expect(boldTool(d)).toBeVisible();
    expect(await docState(d)).toBe('write');
    await expect.poll(() => documentsOf(page, id).then((x) => x.length), 'made and hung on the item').toBe(1);
    await expect(d.locator('[data-docchips="ready"] [data-docchip]'), 'its chip').toHaveCount(1);
    await page.keyboard.insertText('Neu angelegt');
    await page.keyboard.press('Escape');
    await expect(readCard(d)).toContainText('Neu angelegt');
    // a second one beside it: written at once; left without text it reads as the empty area of an empty document (G10-E3)
    await d.getByRole('button', { name: 'Neues Dokument', exact: true }).click();
    await expect(docField(d)).toBeFocused();
    await expect(d.locator('[data-docchip]')).toHaveCount(2);
    expect(await documentsOf(page, id)).toHaveLength(2);
    await page.keyboard.press('Escape');
    await expect(emptyArea(d)).toContainText('Noch leer – klicken zum Schreiben');
    await expect(boldTool(d)).toHaveCount(0);
    // the first one's text is kept
    await d.locator('[data-docchip]').first().getByRole('tab').click();
    await expect(readCard(d)).toContainText('Neu angelegt');
    // „Aus Dateien …“: the picker of „Editor & Dateien“
    await d.getByRole('button', { name: 'Vorhandenes Dokument …', exact: true }).click();
    await expect(page.locator('[data-docpicker]').filter({ visible: true }).first()).toBeVisible();
  });

  test('beim Öffnen: der Rahmen ohne Werkzeugleiste (88 px), dann höchstens ein Wechsel zur Lesekarte; die Hinweiszeile ändert ihre Lage höchstens einmal', async ({ page }) => {
    await gotoReady(page, '/');
    const docItems: string[] = await page.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const all = db.transaction('item_documents', 'readonly').objectStore('item_documents').getAll();
            all.onsuccess = () => {
              db.close();
              resolve((all.result as { itemId: string }[]).map((l) => l.itemId));
            };
          };
        }),
    );
    const sel = docItems.map((id) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`).join(', ');
    await page.evaluate((s) => {
      const els = Array.from(document.querySelectorAll(s));
      const el = els.find((e) => e.getBoundingClientRect().right < innerWidth - 420) ?? els[0];
      el?.scrollIntoView({ block: 'center' });
    }, sel);
    await page.waitForTimeout(600);
    const card = await onScreen(page.locator(sel), { inset: { top: 120, bottom: 120, right: 420 } });
    // the reader's parser first (a lazy chunk), then the opening measured
    await card.click();
    await expect(readCard(details(page))).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(details(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const w = window as unknown as { __g10: { hint: number; frame: number; bar: boolean; field: boolean; card: boolean }[]; __g10On: boolean };
      w.__g10 = [];
      w.__g10On = true;
      const tick = () => {
        if (!w.__g10On) return;
        const p = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        const hint = p?.querySelector('[data-detailshint="1"]');
        const pending = p?.querySelector('[data-docpending="1"]');
        const card = p?.querySelector('[data-readcard="shown"]');
        w.__g10.push({
          hint: hint ? Math.round(hint.getBoundingClientRect().top) : -1,
          frame: pending ? Math.round(pending.getBoundingClientRect().height * 10) / 10 : -1,
          bar: !!p?.querySelector('[aria-label="Fett einfügen"]'),
          field: !!p?.querySelector('[data-markdownfield]'),
          card: !!card && getComputedStyle(card).visibility === 'visible',
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await card.click();
    await expect(readCard(details(page))).toBeVisible();
    await expect(details(page).locator('[data-docpending="1"]')).toHaveCount(0);
    await page.waitForTimeout(400);
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __g10: { hint: number; frame: number; bar: boolean; field: boolean; card: boolean }[]; __g10On: boolean };
      w.__g10On = false;
      return w.__g10.filter((f) => f.hint >= 0);
    });
    const t = frames.map((f) => `${f.hint}${f.frame >= 0 ? `f${f.frame}` : ''}${f.card ? 'C' : ''}${f.bar ? 'T' : ''}${f.field ? 'F' : ''}`).join(' ');
    expect(frames.some((f) => f.frame >= 0), `the frame stood first (${t})`).toBe(true);
    expect(frames.filter((f) => f.frame >= 0 && Math.abs(f.frame - 88) > 0.5), `the frame: 88 px (${t})`).toEqual([]);
    expect(frames.filter((f) => f.bar || f.field), `no toolbar, no field while reading (${t})`).toEqual([]);
    expect(frames.filter((f) => f.frame < 0 && !f.card), `frame or card in every frame (${t})`).toEqual([]);
    const changes = frames.slice(1).filter((f, i) => Math.abs(f.hint - frames[i].hint) > 1).length;
    expect(changes, `the hint line moves at most once (${t})`).toBeLessThanOrEqual(1);
    expect(await docState(details(page))).toBe('read');
  });
});

test.describe('r13-g10: Dokument als ein Feld, iPad hoch 820 (Touch, Overlay)', { tag: ['@ipad', '@details', '@dokument'] }, () => {
  test('ein Tipp in den Text schreibt dort, die Zeile bleibt (± 2 px); ein Tipp daneben liest; keine Umschalter', async ({ page }) => {
    const { d } = await openWithoutDocument(page);
    await expect(d.getByRole('button', { name: 'Lesen', exact: true })).toHaveCount(0);
    await expectSymbols(d, 44);
    await emptyArea(d).scrollIntoViewIfNeeded();
    // R13-G10-B2: the label wraps in the narrow overlay with its own line height (18 px), its lines close together
    const label = await emptyArea(d).evaluate((el) => {
      const t = el.querySelector('[dir]') ?? el;
      const r = document.createRange();
      r.selectNodeContents(t);
      const lines = [...r.getClientRects()].map((x) => Math.round(x.top));
      return { line: getComputedStyle(t).lineHeight, lines: [...new Set(lines)] };
    });
    expect(label.line, 'the label’s line height').toBe('18px');
    if (label.lines.length > 1) expect(label.lines[1] - label.lines[0], 'its second line close below the first').toBeLessThanOrEqual(19);
    await shotDocument(page, d, 'leer-820.png');
    const area = await boxOf(emptyArea(d));
    await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2);
    await expect(docField(d)).toBeFocused();
    await page.keyboard.insertText(SHORT);
    const w0 = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
    await page.touchscreen.tap(w0.x + 4, w0.y + w0.height / 2);
    await expect.poll(() => docState(d)).toBe('read');
    await expect(readCard(d)).toContainText('mitten');
    await page.evaluate(() => document.fonts.ready);
    const at = await pointInText(readCard(d), 'mitten', 2);
    const before = await wordAt(page, 'mitten');
    const frames = wordFrames(page, 'mitten', 700);
    await page.touchscreen.tap(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe('en, mi|tten i');
    await expect(boldTool(d)).toBeVisible();
    expectHeld(await frames, before.y, before.x, 'field', 'Tipp');
    await shotDocument(page, d, 'schreiben-820.png');
    const writing = await wordAt(page, 'mitten');
    const back = wordFrames(page, 'mitten', 900);
    const w = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
    await page.touchscreen.tap(w.x + 4, w.y + w.height / 2);
    await expect.poll(() => docState(d)).toBe('read');
    expectHeld(await back, writing.y, writing.x, 'read', 'Tipp daneben');
    await expect(boldTool(d)).toHaveCount(0);
  });
});

test.describe('r13-g10: Dokument als ein Feld auf der Details-Seite am Handy 390 (Touch)', { tag: ['@mobile', '@details', '@dokument', '@handy'] }, () => {
  test('in Ruhe lesen, ein Tipp schreibt dort, die Zeile bleibt (± 2 px); ein Tipp daneben liest', async ({ page }) => {
    const { d } = await openWithoutDocument(page, (id) => `/item/${id}`);
    await page.waitForTimeout(400); // the route's opening window (D12)
    expect(await docState(d)).toBe('read');
    await expect(d.getByRole('button', { name: 'Lesen', exact: true })).toHaveCount(0);
    await expectSymbols(d, 44);
    await emptyArea(d).scrollIntoViewIfNeeded();
    const area = await boxOf(emptyArea(d));
    await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2);
    await expect(docField(d)).toBeFocused();
    await page.keyboard.insertText(SHORT);
    const w0 = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
    await page.touchscreen.tap(w0.x + 4, w0.y + w0.height / 2);
    await expect.poll(() => docState(d)).toBe('read');
    await page.evaluate(() => document.fonts.ready);
    await readCard(d).getByText(/mitten/).scrollIntoViewIfNeeded();
    const at = await pointInText(readCard(d), 'mitten', 2);
    const before = await wordAt(page, 'mitten');
    const frames = wordFrames(page, 'mitten', 700);
    await page.touchscreen.tap(at.x, at.y);
    await expect(docField(d)).toBeFocused();
    expect(await aroundCaret(page)).toBe('en, mi|tten i');
    expectHeld(await frames, before.y, before.x, 'field', 'Tipp');
    await shotDocument(page, d, 'schreiben-390.png');
    const writing = await wordAt(page, 'mitten');
    const back = wordFrames(page, 'mitten', 900);
    const w = await boxOf(d.getByText('DOKUMENTE', { exact: true }));
    await page.touchscreen.tap(w.x + 4, w.y + w.height / 2);
    await expect.poll(() => docState(d)).toBe('read');
    expectHeld(await back, writing.y, writing.x, 'read', 'Tipp daneben');
  });
});
