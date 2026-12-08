// Paket r13-g1 – Pinnwand: Karte bleibt beim Schreiben groß, Text-Cursor im Feld, Auswahl nur als Rahmen (Auftrag
// runde13-gestaltung, Paket G1; Robin N098 V421 „bug md pinnwand groß gemacht klick auf bearbeitungsview plötzlich wieder klein“,
// V422 „ständig handsymbol obwohl das schreibsymbol angebracht“, V423 „auswahl … muss transparent und nur rahmen sein“; G1-E1
// bis G1-E5). Geprüft im Browser:
// (a) eine gesetzte Höhe gilt auch beim Schreiben (Dokument 720 am Griff gezogen, Notiz 400): vor, während und nach dem Schreiben
//     ± 1 px, das Feld füllt die Karte und scrollt innen;
// (b) ohne gesetzte Höhe wird keine Karte beim Beginn kleiner („Ganz zeigen“, ein Dokument mit Bild), „Ganz zeigen“ ohne Deckel;
// (c) bei 300 % bleibt der Zoom beim Schreiben (bei 50 % fliegt die Kamera weiter auf 100 %: r13-u3 „requirement 4“);
// (d) im Schreibfeld der Textcursor (Textzeile, Leerzeile, Fläche unter der letzten Zeile; auch im Textfeld-Rückfall), an
//     Kopfband und Rand die Hand;
// (e) die Rechteck-Auswahl hat keine Fläche, nur den Rahmen (1 px am Schirm, accent; hell und dunkel);
// (f) Blende und „Ganz zeigen“ nur bei echtem Überlauf; „Ganz zeigen“ wirkt auch bei gesetzter Höhe, „Vorschau“ bringt sie zurück;
// (g) eine kleine gesetzte Höhe zeigt beim Schreiben eine Zeile und kehrt danach zurück; eine Notiz ohne gesetzte Höhe hat keinen
//     Deckel;
// Render-Probe: Tippen in einer Karte mit gesetzter Höhe rendert die Fläche nicht, Gegenfall ohne gesetzte Höhe mit Zeilenwechsel.
// ipad (Touch 820): gesetzte Höhe und 300 % beim Doppeltipp.
// Konsolenfehler machen jeden Fall rot (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, mouseDrag, openCanvasAt, type Point, test, timedMouse } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const DOC = 'canvas-allgemein~doc~lib-1';
const DOC_3 = 'canvas-allgemein~doc~lib-3';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const writer = (page: Page): Locator => page.locator(`${SCENE} [data-cardediting]`);
const field = (page: Page): Locator => writer(page).getByRole('textbox', { name: 'Dokument' });
const wholeButton = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-cardwhole]`);

type Hook = {
  ui(): { editing?: { id: string; kind: string } } | null;
  rects(): { id: string; height: number }[];
  camera(): { x: number; y: number; zoom: number };
};
const editing = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui()?.editing);
const drawn = (page: Page, id: string) => page.evaluate((cid) => (window as unknown as { __appCanvas: Hook }).__appCanvas.rects().find((r) => r.id === cid)?.height ?? 0, id);
const zoomNow = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.camera().zoom);

/** Text of `n` short paragraphs (one line each at a document's width, about 1200 px for 60 lines with their gaps). */
const lines = (n: number, word = 'Zeile') => Array.from({ length: n }, (_, i) => `${word} ${i + 1} im Dokument`).join('\n\n');

/**
 * The seed changed behind the store's back (as r12-p17c): documents' Markdown and title, cards' fixed heights – in IndexedDB on a
 * first visit, read by the app on the next start (openCanvasAt reloads).
 */
async function seed(page: Page, docs: Record<string, { markdown?: string; title?: string }>, heights: Record<string, number> = {}): Promise<void> {
  await page.goto('/pinnwand');
  await expect
    .poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), {
      timeout: 60_000,
    })
    .toBeGreaterThan(0);
  await page.evaluate(
    ({ d, h }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['documents', 'document_meta', 'canvas_cards'], 'readwrite');
          const documents = tx.objectStore('documents');
          const metas = tx.objectStore('document_meta');
          for (const [id, patch] of Object.entries(d)) {
            const get = documents.get(id);
            get.onsuccess = () => documents.put({ ...(get.result as object), ...patch });
            // an own title is read from the derived library index (document_meta), not from the document
            if (patch.title === undefined) continue;
            const title = patch.title;
            const meta = metas.get(id);
            meta.onsuccess = () => metas.put({ ...(meta.result as object), title, ownTitle: title });
          }
          const cards = tx.objectStore('canvas_cards');
          for (const [id, height] of Object.entries(h)) {
            const get = cards.get(id);
            get.onsuccess = () => cards.put({ ...(get.result as object), height });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { d: docs, h: heights },
  );
}

/** The stored fixed height of a card (undefined: by content). */
function storedHeight(page: Page, id: string): Promise<number | undefined> {
  return page.evaluate(
    (cid) =>
      new Promise<number | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('canvas_cards', 'readonly').objectStore('canvas_cards').get(cid);
          get.onsuccess = () => {
            resolve((get.result as { height?: number } | undefined)?.height);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/**
 * Samples a card's height every frame for `ms`: as the surface draws it (world units) and its frame's layout height in the page.
 * `heights()` reads them; a jump of a single frame shows up there.
 */
async function sampleHeights(page: Page, id: string, ms: number): Promise<void> {
  await page.evaluate(
    ({ cid, dur, sel }) => {
      const w = window as unknown as {
        __g1: { drawn: number[]; frame: number[]; done: boolean };
        __appCanvas: Hook;
      };
      const out = { drawn: [] as number[], frame: [] as number[], done: false };
      w.__g1 = out;
      const end = performance.now() + dur;
      const step = () => {
        const r = w.__appCanvas.rects().find((x) => x.id === cid);
        if (r) out.drawn.push(r.height);
        const el = document.querySelector<HTMLElement>(sel);
        if (el) out.frame.push(el.offsetHeight);
        if (performance.now() < end) requestAnimationFrame(step);
        else out.done = true;
      };
      requestAnimationFrame(step);
    },
    { cid: id, dur: ms, sel: `${SCENE} [data-canvascard="${id}"]` },
  );
}
async function heights(page: Page): Promise<{ drawn: number[]; frame: number[] }> {
  await expect.poll(() => page.evaluate(() => (window as unknown as { __g1?: { done: boolean } }).__g1?.done ?? false), { timeout: 10_000 }).toBe(true);
  return page.evaluate(() => (window as unknown as { __g1: { drawn: number[]; frame: number[] } }).__g1);
}
const span = (xs: number[]) => ({
  min: Math.min(...xs),
  max: Math.max(...xs),
  n: xs.length,
});

/** A double click at `at` (default: 40 px in, 100 px down the card) – the double action writes the card's text in it. */
async function writeIn(page: Page, id: string, at?: Point): Promise<void> {
  const b = await boxOf(card(page, id));
  const p = at ?? { x: b.x + 40, y: b.y + Math.min(100, b.height / 2) };
  const mouse = await timedMouse(page);
  await mouse.click(p.x, p.y, 0);
  await mouse.click(p.x, p.y, 120, 2);
  await mouse.detach();
  await expect(field(page)).toBeFocused();
  await expect.poll(async () => (await editing(page))?.id).toBe(id);
}

async function stopWriting(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await editing(page))?.id).toBeUndefined();
  await expect(writer(page)).toHaveCount(0);
}

/**
 * Pulls a document's bottom pill straight down (mouse, 100 %) until the card is `target` high; the new height is stored. r14-pw
 * (E27, L-78): the bottom pill of the chosen card again – the press on the pill, its band under it pulls (überholt: r13-gk4's
 * corner grip).
 */
async function dragHeight(page: Page, id: string, target: number): Promise<void> {
  const b = await boxOf(card(page, id));
  if ((await card(page, id).getAttribute('data-chosen')) !== '1') {
    await page.mouse.click(b.x + b.width / 2, b.y + Math.min(14, b.height / 2));
    await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
  }
  const grip = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="height"]`);
  await expect(grip).toBeVisible();
  const g = await boxOf(grip);
  const from = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  const now = await drawn(page, id);
  await mouseDrag(page, from, { x: from.x, y: from.y + (target - now) * (await zoomNow(page)) }, { steps: 12 });
  await expect.poll(() => storedHeight(page, id)).toBe(target);
}

/** The cursor CSS shows at a page point (what the mouse shows there). */
const cursorAt = (page: Page, p: Point) =>
  page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? getComputedStyle(el).cursor : '(nichts)';
  }, p);

/** Points in the writer: on the first text line, on an empty line, below the last line (inside the field). */
async function fieldSpots(page: Page): Promise<{ text: Point; empty: Point | null; below: Point | null }> {
  return writer(page).evaluate((root) => {
    const editor = root.querySelector('.cm-editor, textarea') as HTMLElement;
    const e = editor.getBoundingClientRect();
    const rows = [...root.querySelectorAll<HTMLElement>('.cm-line')];
    if (!rows.length) {
      // the textarea of the plain field: its first line, and the free space below its text (no line boxes to read)
      return {
        text: { x: e.left + 12, y: e.top + 8 },
        empty: null,
        below: { x: e.left + 20, y: e.bottom - 8 },
      };
    }
    const full = rows.find((r) => r.textContent?.trim())!;
    const range = document.createRange();
    range.selectNodeContents(full);
    const t = range.getClientRects()[0];
    const blank = rows.find((r) => !r.textContent?.trim());
    const last = rows[rows.length - 1].getBoundingClientRect();
    const b = blank?.getBoundingClientRect();
    return {
      text: { x: t.left + Math.min(20, t.width / 2), y: t.top + t.height / 2 },
      empty: b ? { x: b.left + 30, y: b.top + b.height / 2 } : null,
      below: e.bottom - last.bottom > 8 ? { x: e.left + 30, y: (last.bottom + e.bottom) / 2 } : null,
    };
  });
}

test.describe('r13-g1: Karte bleibt beim Schreiben groß (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('(a) a document pulled to 720 at its grip stays 720 before, while and after it is written; the field fills it and scrolls inside', async ({ page }) => {
    await seed(page, { 'lib-1': { markdown: lines(60) } });
    await openCanvasAt(page, { x: 0, y: 150, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, DOC), { message: 'the preview' }).toBe(480);
    await dragHeight(page, DOC, 720);
    expect(await drawn(page, DOC)).toBe(720);
    await page.waitForTimeout(400);
    await sampleHeights(page, DOC, 1500);
    await writeIn(page, DOC);
    const during = await heights(page);
    console.log(`(a) doc 720 while writing: drawn ${JSON.stringify(span(during.drawn))} frame ${JSON.stringify(span(during.frame))}`);
    expect(span(during.drawn).min, 'never smaller').toBeGreaterThanOrEqual(719);
    expect(span(during.drawn).max, 'never larger').toBeLessThanOrEqual(721);
    expect(span(during.frame).min).toBeGreaterThanOrEqual(719);
    expect(span(during.frame).max).toBeLessThanOrEqual(721);
    const c = await boxOf(card(page, DOC));
    expect(Math.abs(c.height - 720), 'on the screen (100 %)').toBeLessThanOrEqual(1);
    const e = await boxOf(writer(page).locator('.cm-editor'));
    const gap = c.y + c.height - (e.y + e.height);
    console.log(`(a) doc: field bottom ${gap.toFixed(1)} px above the card's bottom`);
    expect(gap, 'the field reaches down to the padding').toBeLessThanOrEqual(13);
    expect(gap).toBeGreaterThanOrEqual(0);
    const scroller = writer(page).locator('.cm-scroller');
    const m = await scroller.evaluate((el) => ({
      client: el.clientHeight,
      scroll: el.scrollHeight,
      top: el.scrollTop,
    }));
    expect(m.scroll, 'the field scrolls inside').toBeGreaterThan(m.client + 100);
    const fb = await boxOf(scroller);
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await page.mouse.wheel(0, 300);
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop), {
        message: 'also by the wheel',
      })
      .toBeGreaterThan(m.top);
    await sampleHeights(page, DOC, 800);
    await stopWriting(page);
    const after = await heights(page);
    console.log(`(a) doc after Esc: drawn ${JSON.stringify(span(after.drawn))}`);
    expect(span(after.drawn).min).toBeGreaterThanOrEqual(719);
    expect(span(after.drawn).max).toBeLessThanOrEqual(721);
    expect(await storedHeight(page, DOC), 'the fixed height is only read').toBe(720);
  });

  test('(a) a note with a fixed height of 400 and a short text: the field fills the card, 400 before, while and after', async ({ page }) => {
    await seed(page, {}, { [NOTE]: 400 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, NOTE)).toBe(400);
    await sampleHeights(page, NOTE, 1500);
    await writeIn(page, NOTE);
    const during = await heights(page);
    console.log(`(a) note 400 while writing: drawn ${JSON.stringify(span(during.drawn))} frame ${JSON.stringify(span(during.frame))}`);
    expect(span(during.drawn).min).toBeGreaterThanOrEqual(399);
    expect(span(during.drawn).max).toBeLessThanOrEqual(401);
    expect(span(during.frame).min).toBeGreaterThanOrEqual(399);
    const c = await boxOf(card(page, NOTE));
    const e = await boxOf(writer(page).locator('.cm-editor'));
    expect(c.y + c.height - (e.y + e.height), 'the field fills the card').toBeLessThanOrEqual(13);
    await sampleHeights(page, NOTE, 800);
    await stopWriting(page);
    const after = await heights(page);
    expect(span(after.drawn).min).toBeGreaterThanOrEqual(399);
    expect(span(after.drawn).max).toBeLessThanOrEqual(401);
  });

  test('(b) a document shown whole is never smaller while written and its field does not scroll; Esc gives back its height', async ({ page }) => {
    await seed(page, { 'lib-1': { markdown: lines(60) } });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect(wholeButton(page, DOC)).toBeVisible();
    await wholeButton(page, DOC).click();
    await expect.poll(() => drawn(page, DOC), { message: 'shown whole' }).toBeGreaterThan(1000);
    await page.waitForTimeout(400);
    const h0 = await drawn(page, DOC);
    await sampleHeights(page, DOC, 1500);
    await writeIn(page, DOC);
    const during = await heights(page);
    console.log(`(b) whole ${h0} while writing: drawn ${JSON.stringify(span(during.drawn))} frame ${JSON.stringify(span(during.frame))}`);
    expect(span(during.drawn).min, 'never smaller than before').toBeGreaterThanOrEqual(h0 - 1);
    expect(span(during.frame).min).toBeGreaterThanOrEqual(h0 - 1);
    const m = await writer(page)
      .locator('.cm-scroller')
      .evaluate((el) => ({
        client: el.clientHeight,
        scroll: el.scrollHeight,
      }));
    expect(m.scroll - m.client, 'no scrolling inside: the whole text shows').toBeLessThanOrEqual(1);
    await stopWriting(page);
    await expect.poll(() => drawn(page, DOC)).toBeGreaterThanOrEqual(h0 - 1);
    expect(Math.abs((await drawn(page, DOC)) - h0)).toBeLessThanOrEqual(1);
  });

  test('(b) a document with a picture (its read card higher than its text) is not smaller when the writing starts', async ({ page }) => {
    await page.goto('/dateien?doc=lib-3');
    const pane = page.locator(`${SCENE} [data-pane]`);
    await expect(pane).toHaveAttribute('data-pane', 'lib-3', {
      timeout: 60_000,
    });
    // Nacharbeit Los 1.0.2-C: Strg+E only once the document's editor stands and reads (its useModeKey listens from its mount) – in
    // the suite's load the key came earlier, did nothing, and the field never showed
    await expect(pane.locator('[data-docstate]')).toHaveAttribute('data-docstate', 'read', { timeout: 30_000 });
    await page.keyboard.press('Control+e');
    const paneField = pane.getByRole('textbox', { name: 'Dokument' });
    await expect(paneField).toBeFocused();
    await paneField.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
    await paneField.evaluate(async (el) => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 800;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'teal';
      ctx.fillRect(0, 0, 800, 800);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob!], 'Quadrat.png', { type: 'image/png' }));
      el.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect
      .poll(() => paneField.evaluate((el: HTMLTextAreaElement) => el.value), {
        timeout: 20_000,
      })
      .toMatch(/!\[Quadrat\]\(assets\//);
    await page.keyboard.press('Escape');
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    const img = card(page, DOC_3).locator('img');
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await page.waitForTimeout(500);
    const h0 = await drawn(page, DOC_3);
    expect(h0, 'the picture makes the read card high').toBeGreaterThan(250);
    await sampleHeights(page, DOC_3, 1500);
    const b = await boxOf(card(page, DOC_3));
    await writeIn(page, DOC_3, { x: b.x + 30, y: b.y + 20 });
    const during = await heights(page);
    console.log(`(b) picture ${h0} while writing: drawn ${JSON.stringify(span(during.drawn))} frame ${JSON.stringify(span(during.frame))}`);
    expect(span(during.drawn).min, 'never smaller than its read card').toBeGreaterThanOrEqual(h0 - 1);
    expect(span(during.frame).min).toBeGreaterThanOrEqual(h0 - 1);
    await stopWriting(page);
  });

  test('(c) at 300 % the zoom stays when the writing starts (the text is large – G1-E2)', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 3 }, 1);
    const b = await boxOf(card(page, NOTE));
    await writeIn(page, NOTE, {
      x: b.x + b.width / 2,
      y: b.y + Math.min(b.height / 2, 200),
    });
    await page.waitForTimeout(1000);
    const z = await zoomNow(page);
    console.log(`(c) zoom 1 s after the double click at 300 %: ${z}`);
    expect(Math.abs(z - 3), 'the camera stays at 300 %').toBeLessThanOrEqual(0.01);
    await expect(field(page)).toBeFocused();
  });

  test('(g) a small fixed height shows one line while written and comes back; a note without a fixed height has no cap', async ({ page }) => {
    const longTitle = 'Ein sehr langer eigener Titel des Dokuments, der über drei Zeilen der Karte reicht und noch weiter geht';
    await seed(
      page,
      {
        'lib-3': {
          title: longTitle,
          markdown: 'Erste Zeile.\n\nZweiter Absatz.',
        },
        'note-02': {
          markdown: Array.from({ length: 30 }, (_, i) => `Notizzeile ${i + 1}`).join('\n'),
        },
      },
      { [NOTE]: 48, [DOC_3]: 120 },
    );
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    for (const [id, h] of [
      [NOTE, 48],
      [DOC_3, 120],
    ] as const) {
      await expect.poll(() => drawn(page, id)).toBe(h);
      const b = await boxOf(card(page, id));
      await writeIn(page, id, { x: b.x + 40, y: b.y + h / 2 });
      await page.waitForTimeout(400);
      const f = await writer(page)
        .locator('.cm-scroller')
        .evaluate((el) => ({
          client: el.clientHeight,
          line: parseFloat(getComputedStyle(el.querySelector('.cm-line')!).lineHeight),
        }));
      const during = await drawn(page, id);
      console.log(`(g) ${id} fixed ${h}: field ${f.client} px, line ${f.line} px, card ${during}`);
      expect(f.client, `${id}: at least one line shows`).toBeGreaterThanOrEqual(f.line);
      expect(during, `${id}: never lower than its fixed height`).toBeGreaterThanOrEqual(h);
      if (id === DOC_3) await expect(card(page, id).getByText(longTitle), 'the own title stands in the head').toBeVisible();
      await stopWriting(page);
      await expect
        .poll(() => drawn(page, id), {
          message: `${id}: back to its fixed height`,
        })
        .toBe(h);
    }
    // the note without a fixed height grows with its 30 lines, nothing scrolls inside it
    const n2 = 'canvas-allgemein~doc~note-02';
    const b = await boxOf(card(page, n2));
    await writeIn(page, n2, { x: b.x + 40, y: b.y + 30 });
    await page.waitForTimeout(400);
    const s = await writer(page)
      .locator('.cm-scroller')
      .evaluate((el) => ({
        client: el.clientHeight,
        scroll: el.scrollHeight,
      }));
    expect(s.scroll - s.client, 'no cap: the whole note shows').toBeLessThanOrEqual(1);
    expect(await drawn(page, n2), 'as high as its 30 lines').toBeGreaterThan(30 * 18);
  });
});

test.describe('r13-g1: Blende nur bei echtem Überlauf, „Ganz zeigen“ bei gesetzter Höhe (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('(f) a fixed height above the text: no fade, no „Ganz zeigen“; below it: the fade, „Ganz zeigen“ grows the card to its text, „Vorschau“ gives back the fixed height', async ({ page }) => {
    await seed(page, { 'lib-1': { markdown: lines(16) } }, { [DOC]: 900 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, DOC)).toBe(900);
    await page.waitForTimeout(800);
    await expect(wholeButton(page, DOC), 'the text fits: no „Ganz zeigen“').toHaveCount(0);
    await expect(card(page, DOC).locator('linearGradient[id^="fade-"]'), 'and no fade').toHaveCount(0);
    // the same text in a card of 300
    await seed(page, {}, { [DOC]: 300 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, DOC)).toBe(300);
    await expect(wholeButton(page, DOC)).toBeVisible();
    await expect(card(page, DOC).locator('linearGradient[id^="fade-"]')).toHaveCount(1);
    await wholeButton(page, DOC).click();
    await expect
      .poll(() => drawn(page, DOC), {
        message: '„Ganz zeigen“ grows the card',
      })
      .toBeGreaterThan(500);
    const whole = await drawn(page, DOC);
    // as high as its text: the reader ends a padding above the card's bottom
    const r = await boxOf(card(page, DOC).locator('[data-reader]').first());
    const c = await boxOf(card(page, DOC));
    console.log(`(f) whole ${whole}: reader bottom ${(c.y + c.height - (r.y + r.height)).toFixed(1)} px above the card's bottom`);
    expect(Math.abs(c.y + c.height - (r.y + r.height) - 12), 'the card is as high as its text').toBeLessThanOrEqual(2);
    await expect(card(page, DOC).locator('linearGradient[id^="fade-"]')).toHaveCount(0);
    await card(page, DOC).click({
      button: 'right',
      position: { x: 60, y: 60 },
    });
    await page.getByRole('menuitem', { name: 'Vorschau' }).click();
    await expect
      .poll(() => drawn(page, DOC), {
        message: '„Vorschau“: the fixed height again',
      })
      .toBe(300);
  });

  test('(f) a pull at the height grip ends „Ganz zeigen“ and sets the new height', async ({ page }) => {
    await seed(page, { 'lib-1': { markdown: lines(16) } }, { [DOC]: 300 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await wholeButton(page, DOC).click();
    await expect.poll(() => drawn(page, DOC)).toBeGreaterThan(500);
    await dragHeight(page, DOC, 400);
    await expect
      .poll(() => drawn(page, DOC), {
        message: 'the new height, not the whole text',
      })
      .toBe(400);
    await expect(wholeButton(page, DOC), 'the text runs past it: „Ganz zeigen“ again').toBeVisible();
  });
});

test.describe('r13-g1: Mauszeiger im Schreiben und Rechteck-Auswahl (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  /** The note's fixed height in the cursor cases: note-01 (y 48) ends above lib-1 (y 192), which would cover its lower part. */
  const NOTE_FIXED = 140;
  test('(d) the text cursor over the whole field (a text line, an empty line, below the last line), the hand at the head band and the edge – note and document', async ({ page }) => {
    await seed(
      page,
      {
        'note-01': { markdown: 'Erste Zeile\n\nDritte Zeile' },
        'lib-3': {
          markdown: 'Gedanken zur Wochenplanung\n\nWas am Montag feststeht, hält.',
        },
      },
      { [NOTE]: NOTE_FIXED, [DOC_3]: 400 },
    );
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    for (const id of [NOTE, DOC_3]) {
      const b = await boxOf(card(page, id));
      await writeIn(page, id, { x: b.x + 40, y: b.y + (id === NOTE ? 24 : 300) });
      await page.waitForTimeout(300);
      const spots = await fieldSpots(page);
      const c = await boxOf(card(page, id));
      const seen = {
        text: await cursorAt(page, spots.text),
        empty: spots.empty ? await cursorAt(page, spots.empty) : '(keine Leerzeile)',
        below: spots.below ? await cursorAt(page, spots.below) : '(kein Platz)',
        left: await cursorAt(page, { x: c.x + 5, y: c.y + c.height / 2 }),
        head:
          id === DOC_3
            ? await cursorAt(
                page,
                await (async () => {
                  const e = await boxOf(card(page, id).getByText('DOKUMENT', { exact: true }));
                  return { x: e.x + e.width / 2, y: e.y + e.height / 2 };
                })(),
              )
            : await cursorAt(page, { x: c.x + c.width / 2, y: c.y + 5 }),
        tool: await page
          .locator(`${SCENE} [data-cardtoolbar] [role="button"]`)
          .first()
          .evaluate((el) => getComputedStyle(el).cursor),
      };
      console.log(`(d) ${id}: ${JSON.stringify(seen)}`);
      expect(seen, `${id}: text in the field, the hand at the head band and the edge`).toEqual({
        text: 'text',
        empty: 'text',
        below: 'text',
        left: 'grab',
        head: 'grab',
        tool: 'pointer',
      });
      await stopWriting(page);
    }
  });

  test('(d) the plain field (textarea fallback) shows the text cursor too, the hand beside it', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boardy.schreiben', 'textfeld'));
    await seed(page, {}, { [NOTE]: NOTE_FIXED, [DOC_3]: 400 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    for (const id of [NOTE, DOC_3]) {
      const b = await boxOf(card(page, id));
      await writeIn(page, id, { x: b.x + 40, y: b.y + (id === NOTE ? 24 : 300) });
      await expect(writer(page).locator('textarea')).toHaveCount(1);
      const spots = await fieldSpots(page);
      const c = await boxOf(card(page, id));
      const seen = {
        text: await cursorAt(page, spots.text),
        below: await cursorAt(page, spots.below!),
        left: await cursorAt(page, { x: c.x + 5, y: c.y + c.height / 2 }),
      };
      console.log(`(d) textarea ${id}: ${JSON.stringify(seen)}`);
      expect(seen).toEqual({ text: 'text', below: 'text', left: 'grab' });
      await stopWriting(page);
    }
  });

  test('(a) the plain field (textarea fallback) of a fixed height scrolls its own text by the wheel; the camera stays (R13-G1-B2)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boardy.schreiben', 'textfeld'));
    await seed(page, { 'note-01': { markdown: lines(30) } }, { [NOTE]: 200 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, NOTE)).toBe(200);
    const b = await boxOf(card(page, NOTE));
    await writeIn(page, NOTE, { x: b.x + 40, y: b.y + 60 });
    const area = writer(page).locator('textarea');
    await expect(area).toHaveCount(1);
    const m = await area.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, top: el.scrollTop }));
    expect(m.scroll, 'the field scrolls inside').toBeGreaterThan(m.client + 100);
    const cam0 = await page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.camera());
    const fb = await boxOf(area);
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(() => area.evaluate((el) => el.scrollTop), { message: 'the wheel scrolls the field' }).toBeGreaterThan(m.top);
    const cam1 = await page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.camera());
    expect(cam1, 'the view does not move').toEqual(cam0);
    await stopWriting(page);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`(e) the marquee has no fill, only its frame: 1 px on the screen in accent at 100 % and 200 % (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      for (const zoom of [1, 2]) {
        await openCanvasAt(page, { x: 0, y: 0, zoom }, 1);
        const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
        const from = { x: s.x + 14, y: s.y + 20 };
        let seen: { fill: string; edge: string; screen: number; computed: string } | undefined;
        await mouseDrag(
          page,
          from,
          { x: from.x + 160, y: from.y + 240 },
          {
            during: async () => {
              seen = await page.locator(`${SCENE} [data-canvasmarquee]`).evaluate((el) => {
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                const box = el as HTMLElement;
                // the border on the screen: its layout width times the scale its ancestors draw it at (none, or the world's zoom)
                const scale = r.width / box.offsetWidth;
                return {
                  fill: cs.backgroundColor,
                  edge: cs.borderTopColor,
                  screen: Math.round((((box.offsetWidth - box.clientWidth) / 2) * scale) * 100) / 100,
                  computed: cs.borderTopWidth,
                };
              });
            },
          },
        );
        console.log(`(e) ${scheme} ${zoom * 100} %: ${JSON.stringify(seen)}`);
        expect(seen!.fill, 'no fill').toBe('rgba(0, 0, 0, 0)');
        // r14-fa (Robin N292 „Bengara ruhig“, L-78): the accent is Bengara #AE4230 in Lite, the rosé #E7A794 in Deep
        expect(seen!.edge).toBe(scheme === 'light' ? 'rgb(174, 66, 48)' : 'rgb(231, 167, 148)');
        expect(Math.abs(seen!.screen - 1), '1 px on the screen').toBeLessThanOrEqual(0.05);
      }
    });
  }
});

test.describe('r13-g1: Render-Probe beim Tippen (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('typing three lines in a card with a fixed height renders no surface; counter case: the same in a note without one renders it', async ({ page }) => {
    type Access = {
      __appRenderWindow: {
        start(l: string): boolean;
        stop(): Record<string, number>;
      };
    };
    await page.goto('/pinnwand?hud=1');
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow === 'object'), { timeout: 60_000 }).toBe(true);
    await seed(page, {}, { [NOTE]: 400 });
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow === 'object')).toBe(true);
    const counts: Record<string, Record<string, number>> = {};
    for (const [label, id] of [
      ['fixed', NOTE],
      ['by content', 'canvas-allgemein~doc~note-02'],
    ] as const) {
      const b = await boxOf(card(page, id));
      await writeIn(page, id, { x: b.x + 40, y: b.y + 24 });
      await page.keyboard.press('Control+End');
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => (window as unknown as Access).__appRenderWindow.start('g1-type'))).toBe(true);
      for (const t of ['eins', 'zwei', 'drei']) {
        await page.keyboard.press('Enter');
        await page.keyboard.insertText(t);
      }
      // past the autosave (500 ms): a saved revision renders no surface either
      await page.waitForTimeout(900);
      counts[label] = await page.evaluate(() => (window as unknown as Access).__appRenderWindow.stop());
      console.log(`render probe ${label}: ${JSON.stringify(counts[label])}`);
      await stopWriting(page);
    }
    expect(counts.fixed.CanvasSurface ?? 0, 'a fixed height: the field keeps its height, the surface does not render').toBe(0);
    expect(counts.fixed.DocumentEditor ?? 0, 'the typing itself renders the editor').toBeGreaterThan(0);
    expect(counts['by content'].CanvasSurface ?? 0, 'counter case: a note by content grows, the surface renders').toBeGreaterThanOrEqual(1);
  });
});

test.describe('r13-g1: gesetzte Höhe und großer Zoom beim Doppeltipp (Touch 820) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  /** Two taps 100 ms apart (CDP: the second waits for nothing the page does). */
  async function doubleTap(page: Page, at: Point): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const pause of [100, 0]) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: at.x, y: at.y, id: 1 }],
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        if (pause) await page.waitForTimeout(pause);
      }
    } finally {
      await cdp.detach();
    }
  }

  test('a document with a fixed height of 720 stays 720 when double-tapped and after; at 300 % the zoom stays', async ({ page }) => {
    await seed(page, { 'lib-1': { markdown: lines(60) } }, { [DOC]: 720 });
    await openCanvasAt(page, { x: 0, y: 150, zoom: 1 }, 6);
    await expect.poll(() => drawn(page, DOC)).toBe(720);
    const b = await boxOf(card(page, DOC));
    await sampleHeights(page, DOC, 1500);
    await doubleTap(page, { x: b.x + 40, y: b.y + 100 });
    await expect(field(page)).toBeFocused();
    const during = await heights(page);
    console.log(`ipad doc 720: drawn ${JSON.stringify(span(during.drawn))}`);
    expect(span(during.drawn).min).toBeGreaterThanOrEqual(719);
    expect(span(during.drawn).max).toBeLessThanOrEqual(721);
    await stopWriting(page);
    expect(Math.abs((await drawn(page, DOC)) - 720)).toBeLessThanOrEqual(1);
    // 300 %
    await openCanvasAt(page, { x: 0, y: 0, zoom: 3 }, 1);
    const n = await boxOf(card(page, NOTE));
    await doubleTap(page, {
      x: n.x + Math.min(n.width / 2, 300),
      y: n.y + Math.min(n.height / 2, 200),
    });
    await expect(field(page)).toBeFocused();
    await page.waitForTimeout(1000);
    expect(Math.abs((await zoomNow(page)) - 3), 'the camera stays at 300 %').toBeLessThanOrEqual(0.01);
  });
});
