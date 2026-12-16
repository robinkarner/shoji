// Paket r13-u3 – Pinnwand: Bearbeiten direkt in der Karte (Auftrag runde13-oberflaeche, Paket U3; U-E4, U-E8; N061 V349
//). Anlauf = Anforderungen 1 und 2 für Notiz und Dokument im Web, geprüft nach den
// groben Kriterien der Frühprüfung:
// (a) in Notiz und Dokument schreiben ohne Leiste, nichts geht verloren: ein Klick wählt ohne Leiste und ohne ?card=, ein zweiter
//     Klick auf die gewählte Karte schreibt in ihr (der Cursor genau am getroffenen Buchstaben), ein Doppelklick ebenso; Esc und
//     ein Klick daneben speichern und lesen (gespeicherter Text in IndexedDB, auch nach dem Neuladen); ein Dokument wächst beim
//     Schreiben über die 480-px-Vorschau bis zu seiner Höchsthöhe, darin scrollt das Feld (auch mit dem Mausrad), danach wieder
//     die Größe nach Inhalt; die Leiste gibt es auf Wunsch über die Taste I und „⋯ › Details“, sie folgt dann der Auswahl;
// (b) Pan und Zoom bleiben ohne Render je Frame, während eine Karte schreibt (Mausrad und Strg+Rad: kein Render der Karten, des
//     Editors oder der Fläche im Fenster der Geste; Gegenfall: Tippen rendert den Editor);
// (c) Auswahl und Ziehen anderer Karten unverändert: ein Zug über den Text einer gewählten Karte verschiebt sie, ohne zu schreiben
//     oder Text zu markieren; während eine Notiz schreibt, zieht eine andere Karte wie vorher und das Geschriebene ist gespeichert.
// ipad (Touch 820): ein Tipp wählt ohne Leiste, ein zweiter Tipp schreibt die Notiz in der Karte.
// Rest des Pakets (nach der Frühprüfung): ein Doppelklick oder Doppeltipp auf die gewählte Karte markiert das Wort und schreibt
// (R13-U3-B1, U-E8) – der Text bleibt an seiner Stelle und in seiner Schrift (R13-U14-B5), die Werkzeugleiste schwebt über der
// Karte; die Karte im Schreiben liegt über ihren Nachbarn (R13-U3-B2); im Schreiben markiert ein Zug über den Text, am Rand und am
// Kopfband zieht er die Karte (Anf. 5); bei 50 % fährt die Kamera die Karte zum Schreiben auf 100 % (Anf. 4); die Elementkarte
// schreibt ihren Titel ohne Leiste, ihr Felder-Chip öffnet das kleine Fenster (Erledigt, Woche, Tag, Spalte, Dokumente; Anf. 3).
// Am Touch liegt der Ring des Ziehbands neben der schreibenden Karte unter den Nachbarn: ihr Rand bleibt ihrer (R13-U3-B11).
// Konsolenfehler machen jeden Fall rot (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, mouseDrag, openCanvasAt, type Point, test, timedMouse } from './fixtures';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const NOTE_2 = 'canvas-allgemein~doc~note-02';
const DOC = 'canvas-allgemein~doc~lib-1';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const writer = (page: Page): Locator => page.locator(`${SCENE} [data-cardediting]`);
const field = (page: Page): Locator => writer(page).getByRole('textbox', { name: 'Dokument' });
const overlay = (page: Page): Locator => page.locator('[data-overlay="details"][data-overlaystate="open"]');

interface CanvasUi {
  selected: string[];
  editing?: { id: string; kind: string };
}
interface GestureRecord {
  kind: string;
  renders: Record<string, number> | null;
  mountChanges: number;
  mountedNew: number;
  /** Committed renders per component (U-ABN-1: a render thrown away under load counts in `renders` only). */
  commits: Record<string, number>;
}
type Hook = { count: number; records: GestureRecord[]; ui(): CanvasUi | null; rects(): { id: string; height: number }[] };
const ui = (page: Page): Promise<CanvasUi | null> => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui());
const recordCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __appCanvas?: Hook }).__appCanvas?.count ?? 0);
const camera = (page: Page): Promise<string> => page.evaluate(() => JSON.stringify((window as unknown as { __appCanvas: { camera(): unknown } }).__appCanvas.camera()));
const drawnHeight = (page: Page, id: string) => page.evaluate((cid) => (window as unknown as { __appCanvas: Hook }).__appCanvas.rects().find((r) => r.id === cid)?.height ?? 0, id);
const cardParam = (page: Page) => new URL(page.url()).searchParams.get('card');

/** The stored Markdown of a document (IndexedDB, what a reload shows). */
function storedText(page: Page, docId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('documents', 'readonly').objectStore('documents').get(id);
          get.onsuccess = () => {
            resolve((get.result as { markdown?: string } | undefined)?.markdown ?? '');
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    docId,
  );
}

/** The stored place of a card (x or y); r14-gl6: its stored height (NaN: none, the height follows its content). */
function storedAt(page: Page, id: string, axis: 'x' | 'y' | 'height'): Promise<number> {
  return page.evaluate(
    ({ cid, k }) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('canvas_cards', 'readonly').objectStore('canvas_cards').get(cid);
          get.onsuccess = () => {
            resolve((get.result as Record<string, number> | undefined)?.[k] ?? Number.NaN);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    { cid: id, k: axis },
  );
}
const storedX = (page: Page, id: string) => storedAt(page, id, 'x');
const storedY = (page: Page, id: string) => storedAt(page, id, 'y');

/** The stored title of an item (IndexedDB items, what a reload shows). */
function storedItemTitle(page: Page, itemId: string): Promise<string | undefined> {
  return page.evaluate(
    (iid) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').get(iid);
          get.onsuccess = () => {
            resolve((get.result as { title?: string } | undefined)?.title);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    itemId,
  );
}

/** A point just inside character `offset` of the first `word` of five letters or more in the card's read text. */
async function wordIn(page: Page, id: string, offset: number): Promise<{ word: string; at: Point }> {
  const reader = card(page, id).locator('[data-reader]');
  await expect(reader).toBeVisible({ timeout: 30_000 });
  const found = await reader.evaluate((el, o) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const m = (n as Text).data.match(/[\p{L}]{5,}/u);
      if (!m || m.index === undefined) continue;
      const range = document.createRange();
      range.setStart(n, m.index + o);
      range.setEnd(n, m.index + o + 1);
      const r = range.getBoundingClientRect();
      return { word: m[0], at: { x: r.left + 1, y: r.top + r.height / 2 } };
    }
    return null;
  }, offset);
  expect(found, 'a word in the read text').not.toBeNull();
  return found!;
}

/** The focused field's text around its caret (`|` marks it). */
const aroundCaret = (page: Page, n: number) =>
  page.evaluate((k) => {
    const t = document.activeElement as HTMLTextAreaElement | null;
    if (!t || typeof t.selectionStart !== 'number') return '(kein Feld)';
    const at = t.selectionStart;
    return `${t.value.slice(Math.max(0, at - k), at)}|${t.value.slice(at, at + k)}`;
  }, n);

/**
 * The card's landing has settled (it rests again: z-index 0, or `rest` = WRITING_Z 4 while its title is open – R13-K1-B2, it lies
 * above the others then; lifted or landing it has 1 or 6): a press during its own landing waits for the next one.
 */
/** An item card resting with its title open (CanvasCardView WRITING_Z). */
const WRITING_REST = '4';
const landed = (page: Page, id: string, rest = '0') => expect.poll(() => card(page, id).evaluate((el) => (el as HTMLElement).style.zIndex), { message: 'the landing settled' }).toBe(rest);

/** Free space of the surface at 100 % at the origin: left of every card (they start at x 48), below the notes' row. */
async function freeSpot(page: Page): Promise<Point> {
  const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
  return { x: s.x + 14, y: s.y + 170 };
}

/** The pinboard at 100 % at the world's origin (notes in a row at y 48, documents at y 192); `hud` switches the measurement on. */
async function openAt100(page: Page, hud = false): Promise<void> {
  const measuring = () => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow === 'object');
  if (hud) {
    // the device-local HUD switch (seedSwitch) is stored once the app has started with ?hud=1
    await page.goto('/pinnwand?hud=1');
    await expect.poll(measuring, { timeout: 60_000 }).toBe(true);
  }
  await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
  if (hud) await expect.poll(measuring, { message: 'the measurement stays on after the reload' }).toBe(true);
}

test.describe('r13-u3: Notiz und Dokument in der Karte schreiben, ohne Leiste (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('(a) a click chooses a note without the panel; a second click writes in the card, the caret at the letter hit; Esc saves and reads', async ({ page }) => {
    await openAt100(page);
    const { word, at } = await wordIn(page, NOTE, 2);
    await page.mouse.click(at.x, at.y);
    await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
    // no panel, no address – after the double-click window too
    await page.waitForTimeout(600);
    await expect(overlay(page)).toHaveCount(0);
    expect(cardParam(page)).toBeNull();
    expect((await ui(page))?.editing).toBeUndefined();
    // the second click on the chosen card writes in it, the caret right before the third letter of the word
    await page.mouse.click(at.x, at.y);
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing).toEqual({ id: NOTE, kind: 'note' });
    expect(await aroundCaret(page, 2)).toBe(`${word.slice(0, 2)}|${word.slice(2, 4)}`);
    await page.keyboard.insertText('XY');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
    await expect(writer(page)).toHaveCount(0);
    await expect(card(page, NOTE).locator('[data-reader]')).toContainText(`${word.slice(0, 2)}XY${word.slice(2)}`);
    await expect.poll(() => storedText(page, 'note-01')).toContain(`${word.slice(0, 2)}XY${word.slice(2)}`);
    await expect(overlay(page)).toHaveCount(0);
    // nothing lost: the reload reads it
    await page.reload();
    await expect(card(page, NOTE).locator('[data-reader]')).toContainText(`${word.slice(0, 2)}XY${word.slice(2)}`, { timeout: 30_000 });
  });

  test('(a) a double click writes a document in its card: it grows past the preview to its maximum, the field scrolls inside (also by wheel); a click beside saves, then the size by content', async ({ page }) => {
    await openAt100(page);
    const before = await storedText(page, 'lib-1');
    const h0 = await drawnHeight(page, DOC);
    expect(h0, 'the preview: at most 480').toBeLessThanOrEqual(480);
    const { at } = await wordIn(page, DOC, 1);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing).toEqual({ id: DOC, kind: 'doc' });
    await expect(overlay(page)).toHaveCount(0);
    expect(cardParam(page)).toBeNull();
    // the text, then 60 lines at its end: the card grows past 480, the field stops at its maximum and scrolls
    await expectFieldValue(field(page), before);
    await page.keyboard.press('Control+End');
    const lines = Array.from({ length: 60 }, (_, i) => `Zeile ${i + 1} im Dokument`).join('\n');
    await page.keyboard.insertText(`\n${lines}`);
    await expectFieldValue(field(page), `${before}\n${lines}`);
    await expect.poll(() => drawnHeight(page, DOC), { message: 'the card follows its writer past the preview' }).toBeGreaterThan(480);
    const scroller = writer(page).locator('.cm-scroller');
    const m = await scroller.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, top: el.scrollTop }));
    expect(m.client, 'the field stops at its maximum (560 less its border)').toBeLessThanOrEqual(560);
    expect(m.client).toBeGreaterThan(400);
    expect(m.scroll, 'and holds more text than it shows').toBeGreaterThan(m.client + 200);
    const drawn = await drawnHeight(page, DOC);
    expect(drawn, 'the card: head, toolbar and the field').toBeLessThanOrEqual(720);
    const cardBox = await boxOf(card(page, DOC));
    expect(Math.abs(cardBox.height - drawn), 'the card on screen is as high as drawn (100 %)').toBeLessThanOrEqual(1);
    // the caret line at the end is in view inside the field (it scrolled with the typing)
    expect(m.top, 'the field scrolled to the caret').toBeGreaterThan(0);
    // a click on the card's own head beside the field keeps the writing (it belongs to the card, it is no click beside)
    const eyebrow = await boxOf(card(page, DOC).getByText('DOKUMENT', { exact: true }));
    await page.mouse.click(eyebrow.x + eyebrow.width / 2, eyebrow.y + eyebrow.height / 2);
    await page.waitForTimeout(300);
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing?.kind).toBe('doc');
    // the wheel over the field scrolls the field, not the view
    const cam0 = await camera(page);
    const fb = await boxOf(scroller);
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeLessThan(m.top);
    expect(await camera(page), 'the view stays').toBe(cam0);
    // a click beside saves and reads; the card is sized by its content again (the preview up to 480)
    const free = await freeSpot(page);
    await page.mouse.click(free.x, free.y);
    await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
    await expect.poll(() => storedText(page, 'lib-1')).toBe(`${before}\n${lines}`);
    await expect.poll(() => drawnHeight(page, DOC)).toBeLessThanOrEqual(480);
    await expect(overlay(page)).toHaveCount(0);
    await page.reload();
    await expect.poll(() => storedText(page, 'lib-1'), { timeout: 30_000 }).toBe(`${before}\n${lines}`);
  });

  test('(a) the panel only on request: the key I and „⋯ › Details“ open it for the chosen card, it follows the choice, Esc closes it', async ({ page }) => {
    await openAt100(page);
    // notes 3 and 4 (x 576–1080 at 100 %): left of the overlay's place – the panel on the right since r13-g7, from x 1094 (a card
    // under it would be freed beside it, the camera would move)
    const N3 = 'canvas-allgemein~doc~note-03';
    const N4 = 'canvas-allgemein~doc~note-04';
    const cam0 = await camera(page);
    const n = await boxOf(card(page, N3));
    await page.mouse.click(n.x + n.width / 2, n.y + 12);
    await expect(card(page, N3)).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(overlay(page)).toBeVisible();
    await expect.poll(() => cardParam(page)).toBe(N3);
    expect(await camera(page), 'the card lies beside the panel: the camera stays').toBe(cam0);
    // the open panel follows the choice
    const d = await boxOf(card(page, N4));
    await page.mouse.click(d.x + d.width / 2, d.y + 12);
    await expect.poll(() => cardParam(page)).toBe(N4);
    await expect(overlay(page)).toBeVisible();
    // Esc closes the panel and lets go of the choice; the next click chooses without it again
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await page.mouse.click(n.x + n.width / 2, n.y + 12);
    await expect(card(page, N3)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    await expect(overlay(page)).toHaveCount(0);
    // „⋯ › Details“
    await page.locator(`${SCENE} [data-cardmenu="${N3}"]`).getByRole('button', { name: 'Kartenmenü' }).click();
    await page.getByRole('menuitem', { name: /^Details/ }).click();
    await expect(overlay(page)).toBeVisible();
    await expect.poll(() => cardParam(page)).toBe(N3);
  });

  test('(b) while a note or a document is written in its card, the wheel pan and Ctrl+wheel zoom render no writer, the surface and the cards only for the culling; counter case: typing renders the editor', async ({ page }) => {
    await openAt100(page, true);
    const free = await freeSpot(page);
    // the writer renders nothing; the surface and the cards only for what the culling mounted anew (r12-p17b (a))
    const writerParts = ['DocumentEditor', 'MarkdownField', 'CodeMirrorField'];
    type Access = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };
    for (const id of [NOTE, DOC]) {
      const { at } = await wordIn(page, id, 1);
      const mouse = await timedMouse(page);
      await mouse.click(at.x, at.y, 0);
      await mouse.click(at.x, at.y, 120, 2);
      await mouse.detach();
      await expect(field(page)).toBeFocused();
      expect((await ui(page))?.editing?.id).toBe(id);
      await page.waitForTimeout(700);
      // there and back, so the next card stands where it stood
      for (const [label, run] of [
        ['wheel pan', async () => {
          for (let i = 0; i < 8; i++) await page.mouse.wheel(-60, 20);
          for (let i = 0; i < 8; i++) await page.mouse.wheel(60, -20);
        }],
        ['ctrl+wheel zoom', async () => {
          await page.keyboard.down('Control');
          for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -100);
          for (let i = 0; i < 2; i++) await page.mouse.wheel(0, 100);
          await page.keyboard.up('Control');
        }],
      ] as const) {
        await page.mouse.move(free.x, free.y);
        const from = await recordCount(page);
        await run();
        await expect.poll(() => recordCount(page), { message: `${label}: its record` }).toBeGreaterThan(from);
        const recs = await page.evaluate((f) => {
          const h = (window as unknown as { __appCanvas: Hook }).__appCanvas;
          return h.records.slice(Math.max(0, h.records.length - (h.count - f)));
        }, from);
        for (const r of recs) {
          console.log(`${id} ${label}: ${JSON.stringify(r)}`);
          expect(r.renders, `${label}: the measurement is on`).not.toBeNull();
          for (const name of writerParts) expect(r.renders?.[name] ?? 0, `${id} ${label}: renders of ${name} during the gesture`).toBe(0);
          expect(r.commits?.CanvasSurface ?? 0, `${id} ${label}: the surface only for a change of the mounted cards`).toBeLessThanOrEqual(r.mountChanges);
          expect(r.commits?.CanvasCard ?? 0, `${id} ${label}: a card only when mounted anew`).toBeLessThanOrEqual(r.mountedNew);
          expect(r.commits?.CanvasCardFace ?? 0, `${id} ${label}: a face only when mounted anew`).toBeLessThanOrEqual(r.mountedNew);
        }
        // still writing: the field keeps the focus
        await expect(field(page)).toBeFocused();
      }
      // counter case in the same run: typing renders the editor
      expect(await page.evaluate(() => (window as unknown as Access).__appRenderWindow.start('u3-type'))).toBe(true);
      await page.keyboard.insertText('abc');
      await page.waitForTimeout(150);
      const typed = await page.evaluate(() => (window as unknown as Access).__appRenderWindow.stop());
      expect(typed.DocumentEditor ?? 0, `${id}: counter case – typing renders the editor`).toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
    }
  });

  test('(c) a drag over the text of a chosen card moves it without writing or marking; while a note is written another card drags as before and the text is saved', async ({ page }) => {
    await openAt100(page);
    const { at } = await wordIn(page, NOTE_2, 1);
    await page.mouse.click(at.x, at.y);
    await expect(card(page, NOTE_2)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(500);
    const x0 = await storedX(page, NOTE_2);
    await mouseDrag(page, at, { x: at.x + 96, y: at.y + 40 });
    await expect.poll(() => storedX(page, NOTE_2)).toBe(x0 + 96);
    await landed(page, NOTE_2);
    expect((await ui(page))?.editing, 'the drag did not write').toBeUndefined();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? ''), 'nothing marked').toBe('');
    // a note written in place; another note dragged meanwhile: it moves, the written text is saved
    const w = await wordIn(page, NOTE, 1);
    const mouse = await timedMouse(page);
    await mouse.click(w.at.x, w.at.y, 0);
    await mouse.click(w.at.x, w.at.y, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await page.keyboard.insertText('QQ');
    const typed = await fieldValue(field(page));
    const n2 = await boxOf(card(page, NOTE_2));
    const x1 = await storedX(page, NOTE_2);
    await mouseDrag(page, { x: n2.x + n2.width / 2, y: n2.y + 14 }, { x: n2.x + n2.width / 2 + 48, y: n2.y + 14 + 24 });
    await expect.poll(() => storedX(page, NOTE_2)).toBe(x1 + 48);
    await expect.poll(() => storedText(page, 'note-01')).toBe(typed);
  });
});

/** The marked text of the focused field. */
const marked = (page: Page) =>
  page.evaluate(() => {
    const t = document.activeElement as HTMLTextAreaElement | null;
    return t && typeof t.selectionStart === 'number' ? t.value.slice(t.selectionStart, t.selectionEnd) : '(kein Feld)';
  });

/** The page rectangle of the first appearance of `word` in the elements under `root` (a reader or the writer's lines). */
function wordRect(page: Page, root: string, word: string) {
  return page.evaluate(
    ({ sel, w }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.indexOf(w);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(n, i);
        range.setEnd(n, i + w.length);
        const r = range.getBoundingClientRect();
        const cs = getComputedStyle((n as Text).parentElement!);
        return { x: r.left, y: r.top, width: r.width, height: r.height, font: `${cs.fontFamily} ${cs.fontSize}` };
      }
      return null;
    },
    { sel: root, w: word },
  );
}

/** The camera's zoom (canvasProbe). */
const zoomNow = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { camera(): { zoom: number } } }).__appCanvas.camera().zoom);

test.describe('r13-u3: Rest – Doppelklick, Leiste über der Karte, Ziehen im Schreiben, Zoom, Elementkarte (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('(a) R13-U3-B1: a double click on the chosen note or document marks the word there and writes it; the note keeps its text in place, its toolbar floats above the card', async ({ page }) => {
    await openAt100(page);
    for (const [id, docId] of [[NOTE, 'note-01'], [DOC, 'lib-1']] as const) {
      const before = await storedText(page, docId);
      const { word, at } = await wordIn(page, id, 2);
      const read = (await wordRect(page, `${SCENE} [data-canvascard="${id}"] [data-reader]`, word))!;
      const cardRead = await boxOf(card(page, id));
      await page.mouse.click(at.x, at.y);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      await page.waitForTimeout(600);
      const mouse = await timedMouse(page);
      await mouse.click(at.x, at.y, 0);
      await mouse.click(at.x, at.y, 120, 2);
      await mouse.detach();
      await expect(field(page)).toBeFocused();
      await expect.poll(() => marked(page), { message: `${id}: the double click marks „${word}“` }).toBe(word);
      expect((await ui(page))?.editing?.id).toBe(id);
      if (id === NOTE) {
        // the text stays where it was read: the same word, the same place in its card (the field has no frame, the toolbar floats
        // above; r14-gl6 Nachbesserung, R14-GL6-G1/G2: the camera may move the card a few px down to give the toolbar its room
        // above it – measured against the card, the text never moves in it)
        const written = (await wordRect(page, `${SCENE} [data-canvascard="${id}"] [data-cardediting]`, word))!;
        const cardWritten = await boxOf(card(page, id));
        expect(Math.abs(written.x - cardWritten.x - (read.x - cardRead.x)), 'the word keeps its x').toBeLessThanOrEqual(2);
        expect(Math.abs(written.y - cardWritten.y - (read.y - cardRead.y)), 'the word keeps its y').toBeLessThanOrEqual(2);
        // R13-U14-B5: it writes in the face and size it reads in (the UI face, not the documents' serif)
        expect(written.font, 'the note writes in the face it reads in').toBe(read.font);
        expect(written.font).toMatch(/^Inter/);
      }
      // r14-gl6 Nachbesserung (Grund N378, R14-GL6-G1, G2, G4): the toolbar floats above the card, 6 to 8 px above its top and at
      // least 6 px below the area's top – where the card lies too near the area's top the camera makes that room; never on the
      // card's text, its edge or its ring, never below it (the note at 48 px below the area's top: the mouse's toolbar fits)
      const area = await boxOf(page.locator(`${SCENE} [data-canvas]`));
      await expect
        .poll(
          async () => {
            const bar = await boxOf(page.locator(`${SCENE} [data-cardtoolbar="${id}"]`));
            const c = await boxOf(card(page, id));
            const gap = c.y - (bar.y + bar.height);
            return `gap ${gap >= 6 - 0.5 && gap <= 8 + 0.5 ? 'ok' : gap.toFixed(1)}, top ${bar.y >= area.y + 6 - 0.5 ? 'ok' : (bar.y - area.y).toFixed(1)}`;
          },
          { message: `${id}: the toolbar 6 to 8 px above the card, in the area` },
        )
        .toBe('gap ok, top ok');
      // typing replaces the marked word; Esc saves
      await page.keyboard.insertText('ZZ');
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
      await expect.poll(() => storedText(page, docId)).toBe(before.replace(word, 'ZZ'));
    }
  });

  // r14-gl6 (Grund N378, G-E14): the marked word is framed, the rest kept – the expectation from the input (before
  // only that „**fett**“ was there: the button replaced the word with its snippet and the test passed)
  test('(a) the toolbar above the card formats the marked word and the writing goes on', async ({ page }) => {
    await openAt100(page);
    const before = await storedText(page, 'note-01');
    const { word, at } = await wordIn(page, NOTE, 1);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    await expect.poll(() => marked(page)).toBe(word);
    await page.locator(`${SCENE} [data-cardtoolbar="${NOTE}"]`).getByRole('button', { name: 'Fett einfügen' }).click();
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing?.kind).toBe('note');
    await page.keyboard.press('Escape');
    await expect.poll(() => storedText(page, 'note-01')).toBe(before.replace(word, `**${word}**`));
  });

  test('(a) R13-U3-B2: the note written in lies above its neighbours – the caret line of a grown note is the writer\'s, not the card below', async ({ page }) => {
    await openAt100(page);
    const { at } = await wordIn(page, NOTE, 1);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(['', 'Zeile zwei', 'Zeile drei', 'Zeile vier', 'Zeile fuenf', 'Zeile sechs', 'Zeile sieben', 'Zeile acht', 'Zeile neun'].join('\n'));
    // the note grew down over the documents' row (y 192): the caret's line is drawn by the writer
    await expect.poll(() => drawnHeight(page, NOTE)).toBeGreaterThan(192);
    const hit = await page.evaluate(() => {
      const sel = document.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      const node = sel.focusNode;
      const el = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
      const r = (el?.closest('.cm-line') ?? el)?.getBoundingClientRect();
      if (!r) return null;
      const top = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
      return { writer: !!top?.closest('[data-cardediting]'), card: top?.closest('[data-canvascard]')?.getAttribute('data-canvascard') ?? null };
    });
    expect(hit, 'the caret line is found').not.toBeNull();
    expect(hit!.writer, `the caret line is the writer's (found: ${hit!.card})`).toBe(true);
  });

  test('(c) requirement 5: while a document is written a pull over its text marks it; a pull at its edge or head moves the card and the writing goes on', async ({ page }) => {
    await openAt100(page);
    const { at } = await wordIn(page, DOC, 1);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await page.waitForTimeout(500);
    const x0 = await storedX(page, DOC);
    // over the text: it marks, the card stays
    const line = await boxOf(writer(page).locator('.cm-line').nth(2));
    await mouseDrag(page, { x: line.x + 8, y: line.y + line.height / 2 }, { x: line.x + 140, y: line.y + line.height / 2 });
    expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0), 'the pull marked text').toBeGreaterThan(3);
    expect(await storedX(page, DOC), 'the card stayed').toBe(x0);
    // at the left edge band: the card moves, the writing goes on
    const c = await boxOf(card(page, DOC));
    await mouseDrag(page, { x: c.x + 5, y: c.y + c.height / 2 }, { x: c.x + 5 + 48, y: c.y + c.height / 2 + 24 });
    await expect.poll(() => storedX(page, DOC)).toBe(x0 + 48);
    // landed where it was dropped and at rest (a press during its own landing waits for the next one): its transform stands still
    await expect.poll(async () => Math.round((await boxOf(card(page, DOC))).x), { message: 'the landing arrived' }).toBe(Math.round(c.x + 48));
    const transform = () => card(page, DOC).evaluate((el) => (el as HTMLElement).style.transform);
    await expect
      .poll(async () => {
        const a = await transform();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        return a === (await transform());
      }, { message: 'the landing settled' })
      .toBe(true);
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing?.kind).toBe('doc');
    // at the head band (the eyebrow): the card moves again
    const eyebrow = await boxOf(card(page, DOC).getByText('DOKUMENT', { exact: true }));
    await mouseDrag(page, { x: eyebrow.x + eyebrow.width / 2, y: eyebrow.y + eyebrow.height / 2 }, { x: eyebrow.x + eyebrow.width / 2 + 64, y: eyebrow.y + eyebrow.height / 2 });
    await expect.poll(() => storedX(page, DOC)).toBe(x0 + 48 + 64);
    await expect(field(page)).toBeFocused();
  });

  test('(a) requirement 4: writing at 50 % flies the card to 100 %; at 100 % the camera stays', async ({ page }) => {
    // r13-gk2 (N187, SPEZ §6.1): the pinboard's name stands as an island at the surface's top left (16 px in, 46 px high) – at
    // 50 % the first note would lie half under it, so the view starts 200 px further left and up (the card clear of the island)
    await openCanvasAt(page, { x: -200, y: -200, zoom: 0.5 }, 6);
    expect(await zoomNow(page)).toBeCloseTo(0.5, 2);
    const n = await boxOf(card(page, NOTE));
    const mouse = await timedMouse(page);
    await mouse.click(n.x + n.width / 2, n.y + n.height / 2, 0);
    await mouse.click(n.x + n.width / 2, n.y + n.height / 2, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await expect.poll(() => zoomNow(page), { message: 'the camera flies to 100 %' }).toBeCloseTo(1, 2);
    await expect(field(page)).toBeFocused();
    const v = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    const after = await boxOf(card(page, NOTE));
    expect(after.x >= v.x && after.y >= v.y && after.x + after.width <= v.x + v.width, 'the card is in view').toBe(true);
    await page.keyboard.press('Escape');
    // at 100 % nothing moves
    const cam = await camera(page);
    const m2 = await timedMouse(page);
    await m2.click(after.x + after.width / 2, after.y + after.height / 2, 0);
    await m2.click(after.x + after.width / 2, after.y + after.height / 2, 120, 2);
    await m2.detach();
    await expect(field(page)).toBeFocused();
    await page.waitForTimeout(800);
    expect(await camera(page)).toBe(cam);
  });

  test('(d) requirement 3: an item card writes its title in the card without the panel; its chip opens the small window – Erledigt ticks, Spalte moves it', async ({ page }) => {
    await openAt100(page);
    const item = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    const id = (await item.getAttribute('data-canvascard'))!;
    const itemId = id.split('~')[2];
    await item.click({ position: { x: 60, y: 12 } });
    await expect(page.locator(`${SCENE} [data-cardtitlefield]`)).toBeFocused();
    await page.waitForTimeout(400);
    await expect(overlay(page)).toHaveCount(0);
    const chip = page.locator(`${SCENE} [data-cardfields="${id}"]`).getByRole('button', { name: /^Felder: / });
    await expect(chip).toBeVisible();
    const chipBox = await boxOf(chip);
    // R13-GK4-G1 (Leitung 2026-11-15; überholt: always above): above the card's top-left corner, or below it where the card is too
    // narrow to keep the middle of its top edge free – never on the card
    const itemBox = await boxOf(item);
    expect(chipBox.y + chipBox.height <= itemBox.y || chipBox.y >= itemBox.y + itemBox.height, 'the chip stands above or below the card').toBe(true);
    const storedItem = () =>
      page.evaluate(
        (iid) =>
          new Promise<{ doneAt?: number; columnId?: string }>((resolve, reject) => {
            const req = indexedDB.open('boardy');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const get = db.transaction('items', 'readonly').objectStore('items').get(iid);
              get.onsuccess = () => {
                resolve((get.result as { doneAt?: number; columnId?: string }) ?? {});
                db.close();
              };
              get.onerror = () => reject(get.error);
            };
          }),
        itemId,
      );
    const start = await storedItem();
    await chip.click();
    const done = page.locator('[role^="menuitem"]').filter({ hasText: /^Erledigt/ });
    await expect(done.first()).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Woche/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Tag/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Dokumente/ })).toBeVisible();
    await done.first().click();
    await expect.poll(async () => !!(await storedItem()).doneAt).toBe(!start.doneAt);
    // Spalte › another column: the item moves there (one store action)
    await chip.click();
    await page.getByRole('menuitem', { name: /^Spalte/ }).click();
    const columns = page.getByRole('menu').last().locator('[role^="menuitem"]:not([aria-checked="true"])');
    await expect(columns.first()).toBeVisible();
    await columns.first().click();
    await expect.poll(async () => (await storedItem()).columnId).not.toBe(start.columnId);
    await expect(overlay(page)).toHaveCount(0);
  });

  test('(d) R13-U3-B9: „Dokumente › Neues Dokument“ in the small window lays a new document of the item beside the card and writes it there', async ({ page }) => {
    await openAt100(page);
    const item = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    const id = (await item.getAttribute('data-canvascard'))!;
    const itemCard = card(page, id);
    await itemCard.click({ position: { x: 60, y: 12 } });
    const chip = page.locator(`${SCENE} [data-cardfields="${id}"]`).getByRole('button', { name: /^Felder: / });
    await chip.click();
    await page.getByRole('menuitem', { name: /^Dokumente/ }).click();
    await page.getByRole('menuitem', { name: 'Neues Dokument neben der Karte' }).click();
    await expect(field(page)).toBeFocused();
    const editing = (await ui(page))?.editing;
    expect(editing?.kind).toBe('doc');
    expect(editing?.id).toMatch(/^canvas-allgemein~doc~/);
    // beside the item card (stored places: the camera flies to show the new card meanwhile)
    const itemX = await storedX(page, id);
    await expect.poll(() => storedX(page, editing!.id), { message: 'beside the item card' }).toBeGreaterThanOrEqual(itemX + (await boxOf(itemCard)).width);
    await page.keyboard.insertText('Neu angelegt');
    await page.keyboard.press('Escape');
    await expect.poll(() => storedText(page, editing!.id.split('~')[2])).toBe('Neu angelegt');
    // the item has it: its window lists the new document
    await itemCard.click({ position: { x: 60, y: 12 } });
    await chip.click();
    await page.getByRole('menuitem', { name: /^Dokumente/ }).click();
    await expect(page.getByRole('menuitem', { name: 'Neu angelegt neben die Karte legen' })).toBeVisible();
    await expect(overlay(page)).toHaveCount(0);
  });

  // R13-K1-N1 (r13-ts1, TS1-E4): the pull beside the text ends as on the board (r13-u4 „R13-K1-N1“): the card is dragged, the title
  // saved and closed – before, this case said the title stayed open and never checked it
  test('(d) R13-U3-B7: an item card\'s title after the click is „gewählt“ – a pull over it drags; once typed in, a pull over its text marks and the card stays, a pull beside the text drags the card and saves and closes the title, as on the board (R13-K1-N1)', async ({ page }) => {
    await openAt100(page);
    const item = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    const id = (await item.getAttribute('data-canvascard'))!;
    const itemId = id.split('~')[2];
    const itemCard = card(page, id);
    await itemCard.click({ position: { x: 60, y: 12 } });
    const title = page.locator(`${SCENE} [data-cardtitlefield]`);
    await expect(title).toBeFocused();
    await page.waitForTimeout(400);
    const before = await title.inputValue();
    // gewählt: a pull over the title drags the card, nothing is marked
    let t = await boxOf(title);
    const x0 = await storedX(page, id);
    await mouseDrag(page, { x: t.x + 6, y: t.y + t.height / 2 }, { x: t.x + 6 + 48, y: t.y + t.height / 2 });
    await expect.poll(() => storedX(page, id)).toBe(x0 + 48);
    await landed(page, id, WRITING_REST);
    expect(await marked(page)).toBe('');
    // a character typed: it writes – a pull over the text marks it, the card stays
    await expect(title).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type('Q');
    t = await boxOf(title);
    await mouseDrag(page, { x: t.x + 4, y: t.y + t.height / 2 }, { x: t.x + 70, y: t.y + t.height / 2 });
    await expect.poll(() => marked(page).then((m) => m.length), { message: 'the pull marked the title' }).toBeGreaterThan(3);
    expect(await storedX(page, id), 'the card stayed').toBe(x0 + 48);
    // beside the text (the card's left padding): the card drags; the title is saved and closed, as on the board (R13-K1-N1)
    const c = await boxOf(itemCard);
    await mouseDrag(page, { x: c.x + 5, y: t.y + t.height / 2 }, { x: c.x + 5 - 48, y: t.y + t.height / 2 });
    await expect.poll(() => storedX(page, id)).toBe(x0);
    // resting without the open title (z-index 0, not WRITING_REST)
    await landed(page, id);
    await expect(title, 'the title is closed after the pull').toHaveCount(0);
    await expect.poll(() => storedItemTitle(page, itemId), { message: 'the typed character is saved' }).toBe(`${before}Q`);
    await expect(itemCard).toContainText(`${before}Q`);
  });

  test('(a) R13-U3-B8: the camera keeps the caret line in view while lines are typed fast', async ({ page }) => {
    await openAt100(page);
    const { at } = await wordIn(page, NOTE, 1);
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Control+End');
    const surface = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    const caretBottom = () =>
      page.evaluate(() => {
        const s = document.getSelection();
        const el = s?.focusNode?.nodeType === 1 ? (s.focusNode as Element) : s?.focusNode?.parentElement;
        return (el?.closest('.cm-line') ?? el)?.getBoundingClientRect().bottom ?? Number.NaN;
      });
    // 30 lines at once: the caret line reaches the view's bottom, one flight brings it back; then the camera stands
    await page.keyboard.insertText(Array.from({ length: 30 }, (_, i) => `\nZeile ${i}`).join(''));
    await expect.poll(caretBottom).toBeLessThanOrEqual(surface.y + surface.height);
    await expect.poll(async () => {
      const a = await camera(page);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      return a === (await camera(page));
    }).toBe(true);
    // 10 more lines one right after the other: every line after the first asks while the camera still flies
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Enter');
      await page.keyboard.insertText(`Schnell ${i}`);
    }
    await expect.poll(caretBottom, { message: 'the caret line comes back into view after the flight' }).toBeLessThanOrEqual(surface.y + surface.height);
    await expect(field(page)).toBeFocused();
  });
});

test.describe('r13-u3: Tipp wählt ohne Leiste, zweiter Tipp schreibt (Touch 820) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('a tap chooses a note without the panel; a second tap writes in the card', async ({ page }) => {
    await openAt100(page);
    const { at } = await wordIn(page, NOTE, 2);
    await page.touchscreen.tap(at.x, at.y);
    await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(600);
    await expect(overlay(page)).toHaveCount(0);
    expect(cardParam(page)).toBeNull();
    await page.touchscreen.tap(at.x, at.y);
    await expect(field(page)).toBeFocused();
    expect((await ui(page))?.editing).toEqual({ id: NOTE, kind: 'note' });
    await expect(overlay(page)).toHaveCount(0);
  });
  test('R13-U3-B1: a double tap on the chosen note marks the word there and writes it', async ({ page }) => {
    await openAt100(page);
    const before = await storedText(page, 'note-01');
    const { word, at } = await wordIn(page, NOTE, 2);
    await page.touchscreen.tap(at.x, at.y);
    await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(600);
    // two taps 100 ms apart (CDP: the second one waits for nothing the page does)
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const pause of [100, 0]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        if (pause) await page.waitForTimeout(pause);
      }
    } finally {
      await cdp.detach();
    }
    await expect(field(page)).toBeFocused();
    await expect.poll(() => marked(page), { message: `the double tap marks „${word}“` }).toBe(word);
    await page.keyboard.insertText('ZZ');
    await page.keyboard.press('Escape');
    await expect.poll(() => storedText(page, 'note-01')).toBe(before.replace(word, 'ZZ'));
  });

  test('R13-U3-B5: a single second tap on the chosen note or document puts the caret at the letter hit, nothing marked; typing inserts', async ({ page }) => {
    await openAt100(page);
    for (const [id, docId] of [[NOTE, 'note-01'], [DOC, 'lib-1']] as const) {
      const before = await storedText(page, docId);
      const { word, at } = await wordIn(page, id, 2);
      await page.touchscreen.tap(at.x, at.y);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      await page.waitForTimeout(600);
      await page.touchscreen.tap(at.x, at.y);
      await expect(field(page)).toBeFocused();
      expect((await ui(page))?.editing?.id).toBe(id);
      // the tap's own compatibility mousedown is no second press: the caret stands before the third letter, nothing is marked
      await page.waitForTimeout(400);
      expect(await marked(page), `${id}: nothing marked`).toBe('');
      expect(await aroundCaret(page, 2)).toBe(`${word.slice(0, 2)}|${word.slice(2, 4)}`);
      await page.keyboard.insertText('XY');
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
      await expect.poll(() => storedText(page, docId)).toBe(before.replace(word, `${word.slice(0, 2)}XY${word.slice(2)}`));
    }
  });

  // r14-gl6 (Grund E27, N378, G-E16): the bottom pill stays while writing – its band (12 px
  // into the card, 22 out) is the height grip's, no longer the move ring's: there a pull down sets the height, the card stays put
  // (before: the bottom band and below the card moved it); head band, left band and left of the card move it as before
  test('R13-U3-B6: while writing, holding and pulling at the head band and the left edge – and just outside it – moves the note and the document, at the bottom band and below the card the height pill pulls; a tap on the band keeps the writing', async ({ page }) => {
    await openAt100(page);
    for (const [id, docId] of [[NOTE, 'note-01'], [DOC, 'lib-1']] as const) {
      const before = await storedText(page, docId);
      const { at } = await wordIn(page, id, 1);
      await page.touchscreen.tap(at.x, at.y);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      await page.waitForTimeout(600);
      await page.touchscreen.tap(at.x, at.y);
      await expect(field(page)).toBeFocused();
      await page.waitForTimeout(500);
      // inside: the head band (a note's top padding, a document's eyebrow line), the bottom and the left padding; outside: the
      // ring of the 44-px target below and left of the card (the right edge is the width grip)
      const spots: [string, (c: { x: number; y: number; width: number; height: number }) => Point][] = [
        ['head band', (c) => ({ x: c.x + c.width / 2, y: c.y + 5 })],
        ['left band', (c) => ({ x: c.x + 5, y: c.y + c.height / 2 })],
        ['left of the card', (c) => ({ x: c.x - 20, y: c.y + c.height / 2 })],
      ];
      for (const [i, [name, spot]] of spots.entries()) {
        const c = await boxOf(card(page, id));
        const from = spot(c);
        const x0 = await storedX(page, id);
        // there and back (it stays clear of its neighbours' edges, nothing snaps)
        const dx = i % 2 === 0 ? 40 : -40;
        await hold(page, from, { x: from.x + dx, y: from.y });
        await expect.poll(() => storedX(page, id), { message: `${id} ${name}: the card moved` }).toBe(x0 + dx);
        await settled(page, id);
        await expect(field(page), `${id} ${name}: still writing`).toBeFocused();
        expect((await ui(page))?.editing?.id).toBe(id);
      }
      // the bottom band (inside, within the padding: the note) and below the card (the document): the height pill's – a pull down
      // gives the card a fixed height 30 px more, it stays where it is, the writing goes on (the finger rests 450 ms first: before
      // R14-GL6-B1 the surface's hold took that below the card as a hold on free space and the pull did nothing). Below the card
      // 12 px out (the band reaches 22): a finger 2 px inside the band's outer rim that leaves the band before the pull's least
      // way (8 px) began about 4 px late on the web (R14-GL6-B2, open)
      for (const [name, spot] of [
        ['bottom band', (c: { x: number; y: number; width: number; height: number }) => ({ x: c.x + c.width / 2, y: c.y + c.height - 5 })],
        ['below the card', (c: { x: number; y: number; width: number; height: number }) => ({ x: c.x + c.width / 2, y: c.y + c.height + 12 })],
      ] as const) {
        const c = await boxOf(card(page, id));
        const from = spot(c);
        const [x0, y0] = [await storedX(page, id), await storedY(page, id)];
        await hold(page, from, { x: from.x, y: from.y + 30 });
        await expect.poll(() => storedAt(page, id, 'height'), { message: `${id} ${name}: the height pill pulled` }).toBeCloseTo(c.height + 30, -0.5);
        expect([await storedX(page, id), await storedY(page, id)], `${id} ${name}: the card stayed`).toEqual([x0, y0]);
        await expect(field(page), `${id} ${name}: still writing`).toBeFocused();
        expect((await ui(page))?.editing?.id).toBe(id);
      }
      // a tap on the head band is the card's: the writing goes on, nothing is placed under the finger
      const c = await boxOf(card(page, id));
      await page.touchscreen.tap(c.x + c.width / 2, c.y + 5);
      await page.waitForTimeout(400);
      await expect(field(page)).toBeFocused();
      expect((await ui(page))?.editing?.id).toBe(id);
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await ui(page))?.editing).toBeUndefined();
      expect(await storedText(page, docId), 'nothing typed by the drags').toBe(before);
    }
  });

  test('R13-U3-B11: while a note is written, the neighbour beside it is chosen and dragged at its near edge – the band ring lies below the other cards', async ({ page }) => {
    await openAt100(page);
    const own = await boxOf(card(page, NOTE));
    const nb = await boxOf(card(page, NOTE_2));
    const gap = nb.x - own.x - own.width;
    // the ring reaches 44 − 12 = 32 screen px beyond the card at 100 %: the neighbour's near edge lies within its reach
    expect(gap, 'the neighbour lies within the ring’s reach').toBeLessThan(32 - 6);
    const edge = (b: { x: number; y: number; height: number }) => ({ x: b.x + 6, y: b.y + b.height / 2 });
    const writeNote = async () => {
      const { at } = await wordIn(page, NOTE, 1);
      await page.touchscreen.tap(at.x, at.y);
      await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
      await page.waitForTimeout(600);
      await page.touchscreen.tap(at.x, at.y);
      await expect(field(page)).toBeFocused();
      await page.waitForTimeout(500);
      await expect(page.locator(`${SCENE} [data-cardband="ring"]`)).toHaveCount(1);
    };
    // a tap 6 px inside the neighbour's near edge chooses the neighbour (the writing ends with it)
    await writeNote();
    const p = edge(nb);
    const under = await page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.closest('[data-canvascard]')?.getAttribute('data-canvascard') ?? null, p);
    expect(under, 'the neighbour’s edge is the neighbour’s, not the ring’s').toBe(NOTE_2);
    await page.touchscreen.tap(p.x, p.y);
    await expect.poll(async () => (await ui(page))?.selected).toEqual([NOTE_2]);
    expect((await ui(page))?.editing).toBeUndefined();
    // holding and pulling there moves the neighbour, the note written in stays where it is
    await writeNote();
    const [y1, y2] = [await storedY(page, NOTE), await storedY(page, NOTE_2)];
    const q = edge(await boxOf(card(page, NOTE_2)));
    await hold(page, q, { x: q.x, y: q.y + 40 });
    await expect.poll(() => storedY(page, NOTE_2), { message: 'the neighbour moved' }).toBe(y2 + 40);
    expect(await storedY(page, NOTE), 'the note written in stayed').toBe(y1);
  });
});

/** One finger held over CDP 450 ms (longer than the app's hold timer GESTURE.holdMs – real time), then moved to `to` and lifted. */
async function hold(page: Page, from: Point, to: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    await page.waitForTimeout(450);
    for (let i = 1; i <= 16; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 16, y: from.y + ((to.y - from.y) * i) / 16, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The card's landing has settled: its transform stands still over two frames (the card written in keeps its raised z-index). */
async function settled(page: Page, id: string): Promise<void> {
  const transform = () => card(page, id).evaluate((el) => (el as HTMLElement).style.transform);
  await expect
    .poll(async () => {
      const a = await transform();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      return a === (await transform());
    }, { message: 'the landing settled' })
    .toBe(true);
}
