// r12fs/fs10 (Auftrag runde12-feinschliff, Paket fs10; Befund der Leitung aus 17b/17c „Vorschau klebt Listen und Tabellen
// zusammen“; FS-E14, FS-E16 „Vorschau als Zeilen“; analysis vorschau-pinnwand.md (a)): the pinboard in the real browser.
// - Anf. 1/3: at the fit of the first visit (1440: about 86 %, the preview level) the note „Fahrrad …“ shows its two checkbox rows
//   one below the other (data-previewrow), „Jahresziele“ its done row „Steuer bis Juli“ struck through, „Leseliste“ its table
//   rows with the cells by „ · “, and a document's preview shows its title once – at 1440, 1024 and 820 (iPad, touch).
// - Anf. 2 (W30): an index row of the old format is rebuilt once at the start when the format mark is missing; with the current
//   mark it stays as it is (the index is not rebuilt at every start).
// - Anf. 3: the library row as one line – rows by „ · “, cells by „, “; on the phone the rows at the preview level (a view the user
//   zoomed out to: the phone's start view is 100 %, the full level).
// - Anf. 4: the seed in order – the notes in one row aligned at the top; a one-line note at 100 % is 44–52 px high, at 1440 also
//   at the start view's preview level, and one-paragraph notes keep their height over the switch to 100 % (FS10-PINNWAND-B4, W18).
// - Anf. 5: the first visit's start view – 390 100 % (text × zoom ≥ 13 px, the first note whole), 820 and 1024 80 % at the top-left
//   corner, 1440 the fit (86 %); „Einpassen“ (key 1) stays the fit; on the phone „Alles zeigen“ in the pinboard menu shows all 12.
//   Z13: on the phone a tap on a note's checkbox opens its route and ticks nothing; from 768 px (iPad, touch) it ticks.
// - Anf. 6: the grip pills – 6 × 24 screen px at every zoom on the choice ring (±1 px), `surface` with an edge `controlEdge` (≥ 3:1
//   on it) on a hovered card and `accent` (the ring's colour) on the chosen one; 6 × 32 while the mouse is on the band; touch 6 × 28.
// - Anf. 7 (W20): on the iPad a tap on the circle of a chosen item card ticks; a drag at its right edge above and below the circle
//   changes its width.
// - Anf. 8 is in r12-p17c.spec.ts (P17C-F1 „Ganz zeigen“ by a finger, P17C-F2 „Entfernen“ inside its card): built in 17c, it stands.
// Console errors fail every case (fixtures.ts).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, expect, installRenderCounter, openCanvasAt as openCanvasAtView, type Point, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const cards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard]`);
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const rowsOf = (scope: Locator): Locator => scope.locator('[data-previewrow]');
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const libraryRow = (page: Page, id: string): Locator => library(page).locator(`[data-docrow="${id}"]`);

const FAHRRAD = 'canvas-allgemein~doc~note-04';
const JAHRESZIELE = 'canvas-allgemein~doc~lib-1';
const LESELISTE = 'canvas-allgemein~doc~lib-2';
const FORMAT_FLAG = 'docs.metaFormat';
const OLD_PREVIEW = 'Fahrrad zur Werkstatt Reifen prüfen';

type Cam = { x: number; y: number; zoom: number };
type CanvasHook = {
  camera(): Cam | null;
  pendingFaces(): number;
  heights(): number;
  ui(): { selected: string[] } | null;
  rects(): { id: string; height: number }[];
  measured(): string[];
};
const NOTE = (n: number) => `canvas-allgemein~doc~note-0${n}`;

/**
 * Waits until no staged face waits and no height changes for 24 frames (as r12-p17b.spec.ts; the check repeated in page.evaluate
 * until it holds – waitForFunction returned after its first try, FS10-PINNWAND-B3).
 */
async function settle(page: Page): Promise<void> {
  const quiet = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const h = (window as unknown as { __appCanvas?: CanvasHook }).__appCanvas;
          if (!h) return resolve(false);
          const v = h.heights();
          let n = 0;
          const tick = () => {
            if (h.pendingFaces() > 0 || h.heights() !== v) return resolve(false);
            if (++n >= 24) return resolve(true);
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
  await expect.poll(quiet, { message: 'the surface is quiet', timeout: 20_000, intervals: [100] }).toBe(true);
}

/** Opens the pinboard directly and waits for its 12 seed cards, the fonts and quiet faces. */
async function openCanvas(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle(page);
}

const zoomOf = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.camera()!.zoom);
const cameraOf = (page: Page): Promise<Cam> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.camera()!);
const selectedOf = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.ui()?.selected ?? []);
const surfaceBox = (page: Page) => boxOf(page.locator(`${SCENE} [data-canvas]`));
const menuItem = (page: Page, name: string | RegExp): Locator => page.getByRole('menuitem', { name });

/** The camera stands still over two reads 250 ms apart (a flight has ended). */
async function cameraStill(page: Page): Promise<Cam> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await cameraOf(page));
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [250], timeout: 10_000 },
    )
    .toBe(true);
  return cameraOf(page);
}

/** A touch tap (CDP) at `p`. */
async function tap(page: Page, p: Point): Promise<void> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** WCAG contrast of two CSS colours (rgb/rgba, the alpha ignored). */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
      const x = Number(v) / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The choice ring's colour of a chosen card (its 2-px border in `accent`). */
async function ringColour(page: Page, cardId: string): Promise<string> {
  return page.locator(`${SCENE} [data-cardcontrols="${cardId}"]`).evaluate((el) => {
    const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) >= 1.5 && !d.dataset.grippill && !d.closest('[data-checkfor]'));
    return ring ? getComputedStyle(ring).borderTopColor : '';
  });
}

/** The marks and texts of a card's preview rows, and whether each row lies below the one before (own line). */
async function previewRows(scope: Locator): Promise<{ mark: string; text: string; top: number; bottom: number }[]> {
  return rowsOf(scope).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { mark: (el as HTMLElement).dataset.previewrow ?? '', text: (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim(), top: r.top, bottom: r.bottom };
    }),
  );
}

/** One record of a store in the database, or undefined. */
async function getRecord<T>(page: Page, store: string, key: string): Promise<T | undefined> {
  return page.evaluate(
    ({ name, id }) =>
      new Promise<T | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(name, 'readonly').objectStore(name).get(id);
          get.onsuccess = () => {
            resolve(get.result as T | undefined);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    { name: store, id: key },
  );
}

/** Writes (`value` given) or deletes a record of a store behind the app's back (an older app version left it so). */
async function setRecord(page: Page, store: string, key: string, value: object | undefined): Promise<void> {
  await page.evaluate(
    ({ name, id, record }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          if (record) tx.objectStore(name).put(record);
          else tx.objectStore(name).delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, id: key, record: value },
  );
}

/** Opens the pinboard at a remembered view (the flag store of canvasViewStore): where the user left it. */
async function openCanvasAt(page: Page, cam: Cam, least: number): Promise<void> {
  await openCanvasAtView(page, cam, least);
  await settle(page);
}

/** A document's text in the database. */
async function docText(page: Page, id: string): Promise<string> {
  return (await getRecord<{ markdown: string }>(page, 'documents', id))?.markdown ?? '';
}

test.describe('r12fs/fs10: Vorschau als Zeilen auf der Pinnwand @desktop @tablet @ipad', { tag: ['@desktop', '@tablet', '@ipad', '@pinnwand'] }, () => {
  test('at the first fit the preview shows rows: checkboxes one below the other, the done row struck through, table cells by „ · “, the title once', async ({ page }, info) => {
    await openCanvas(page);
    const zoom = await zoomOf(page);
    info.annotations.push({ type: 'zoom', description: zoom.toFixed(3) });
    // the fit lies at the preview level (40–90 %) – the level the rows are for
    expect(zoom).toBeGreaterThanOrEqual(0.4);
    expect(zoom).toBeLessThan(0.9);

    const fahrrad = await previewRows(card(page, FAHRRAD));
    expect(fahrrad.map((r) => [r.mark, r.text])).toEqual([
      ['open', 'Fahrrad zur Werkstatt'],
      ['open', 'Reifen prüfen'],
    ]);
    expect(fahrrad[1].top).toBeGreaterThanOrEqual(fahrrad[0].bottom - 1);

    const ziele = card(page, JAHRESZIELE);
    const done = rowsOf(ziele).filter({ hasText: 'Steuer bis Juli' });
    await expect(done).toHaveAttribute('data-previewrow', 'done');
    const struck = await done.evaluate((el) => [...el.querySelectorAll('*')].some((n) => getComputedStyle(n).textDecorationLine.includes('line-through')));
    expect(struck, '„Steuer bis Juli“ is struck through').toBe(true);
    // the title stands once: in the head, not again as the first row
    const zieleRows = await previewRows(ziele);
    expect(zieleRows.map((r) => r.text)).not.toContain('Jahresziele');
    expect(zieleRows[0]).toMatchObject({ mark: 'open', text: 'Zehn Kilometer unter einer Stunde' });

    const lese = await previewRows(card(page, LESELISTE));
    expect(lese.map((r) => [r.mark, r.text])).toContainEqual(['table', 'Der Zauberberg · begonnen']);
    expect(lese.map((r) => r.text)).not.toContain('Leseliste');
  });
});

test.describe('r12fs/fs10: Index einmal neu berechnet (W30) @desktop', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('an index row of the old format: with the current mark it stays, without the mark it is rebuilt once at the start', async ({ page }) => {
    await openCanvas(page);
    expect((await getRecord<{ value: string }>(page, 'settings', FORMAT_FLAG))?.value).toBe('2');
    const meta = await getRecord<Record<string, unknown>>(page, 'document_meta', 'note-04');
    expect(meta?.preview).toBe('☐ Fahrrad zur Werkstatt\n☐ Reifen prüfen');

    // counter case: the old row with the current mark is read as it is – one text row after the reload
    await setRecord(page, 'document_meta', 'note-04', { ...meta, preview: OLD_PREVIEW });
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
    await settle(page);
    expect((await previewRows(card(page, FAHRRAD))).map((r) => [r.mark, r.text])).toEqual([['text', OLD_PREVIEW]]);

    // the mark missing (a database of an older version): the start rebuilds the index, the card shows rows again
    await setRecord(page, 'settings', FORMAT_FLAG, undefined);
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
    await settle(page);
    expect((await previewRows(card(page, FAHRRAD))).map((r) => [r.mark, r.text])).toEqual([
      ['open', 'Fahrrad zur Werkstatt'],
      ['open', 'Reifen prüfen'],
    ]);
    expect((await getRecord<Record<string, unknown>>(page, 'document_meta', 'note-04'))?.preview).toBe('☐ Fahrrad zur Werkstatt\n☐ Reifen prüfen');
    expect((await getRecord<{ value: string }>(page, 'settings', FORMAT_FLAG))?.value).toBe('2');
  });
});

test.describe('r12fs/fs10: Bibliothekszeile als Einzeiler @desktop', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('„Editor & Dateien“: the rows after the title by „ · “, table cells by „, “', async ({ page }) => {
    await page.goto('/dateien');
    await expect(library(page)).toBeVisible({ timeout: 60_000 });
    await expect(libraryRow(page, 'lib-4')).toContainText('Regenjacke · Erste Hilfe · Wasser 1,5 l · Karte offline · Stirnlampe');
    await expect(libraryRow(page, 'lib-2')).toContainText('Titel, Stand · Der Zauberberg, begonnen · Stoner, offen · Middlemarch, offen');
    await expect(libraryRow(page, 'lib-1')).toContainText('Zehn Kilometer unter einer Stunde · Steuer bis Juli · Zwei Bücher je Monat · Warum · Ein Ziel je Bereich, nicht mehr.');
  });
});

test.describe('r12fs/fs10: Vorschau als Zeilen am Handy @mobile', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('390: at the preview level (a view zoomed out to 60 %) the note „Fahrrad …“ shows its two checkbox rows', async ({ page }) => {
    // note 4 („Fahrrad“) at world x 840: the view's left edge just before it
    await openCanvasAt(page, { x: 840 - 16 / 0.6, y: 48 - 16 / 0.6, zoom: 0.6 }, 3);
    const rows = await previewRows(card(page, FAHRRAD));
    expect(rows.map((r) => [r.mark, r.text])).toEqual([
      ['open', 'Fahrrad zur Werkstatt'],
      ['open', 'Reifen prüfen'],
    ]);
    expect(rows[1].top).toBeGreaterThanOrEqual(rows[0].bottom - 1);
  });
});

// ── Nachtrag der Leitung (W19, FS-E14): the title once also at the full level – the phone's normal case ──

const LIB3 = 'canvas-allgemein~doc~lib-3';
/** A first line longer than a derived title (80 characters): the title is cut with „…“ after „… oder fä“. */
const LONG_LINE = 'Was am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fällt weg, ohne schlechtes Gewissen.';

/** How often `text` stands in a card's visible text, and whether a heading element of the card reads it. */
async function titleCount(scope: Locator, text: string): Promise<{ count: number; headings: number }> {
  const all = await scope.innerText();
  return { count: all.split(text).length - 1, headings: await scope.locator('h1, h2, h3, h4, h5, h6', { hasText: text }).count() };
}

test.describe('r12fs/Nachtrag: Titel einmal auf der vollen Stufe @mobile @ipad @desktop', { tag: ['@mobile', '@ipad', '@desktop', '@pinnwand'] }, () => {
  test('„Jahresziele“ at the full level: the head shows the title, the text not again its heading – the phone at its start view, from 768 px zoomed in', async ({ page }) => {
    const ziele = card(page, JAHRESZIELE);
    if ((page.viewportSize()?.width ?? 0) < 768) {
      // the phone's start view is 100 %: the full level from the first frame on
      await page.goto('/pinnwand');
      await expect(ziele).toBeVisible({ timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      await settle(page);
    } else {
      // the start view (80 %, 86 %) is the preview level: zoomed in over the card with Ctrl+wheel up to at least 100 %
      await openCanvas(page);
      expect(await zoomOf(page)).toBeLessThan(0.9);
      const b = await boxOf(ziele);
      await ctrlWheel(page, { x: b.x + 40, y: b.y + 20 }, -3);
      await cameraStill(page);
      await settle(page);
    }
    expect(await zoomOf(page), 'the full level').toBeGreaterThanOrEqual(0.9);
    await expect(rowsOf(ziele), 'the text, no preview rows').toHaveCount(0);
    await expect(ziele).toContainText('Zehn Kilometer unter einer Stunde');
    await expect(ziele.locator('h1, h2, h3, h4, h5, h6', { hasText: 'Warum' }), 'the reader shows the text’s later headings').toHaveCount(1);
    expect(await titleCount(ziele, 'Jahresziele'), 'the title once: in the head, not as the text’s heading').toEqual({ count: 1, headings: 0 });
  });
});

test.describe('r12fs/Nachtrag: gekürzter Titel auf der vollen Stufe @desktop', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('a first line longer than the title: at the full level its line goes on where the title stopped – the start not twice (previewBody’s rule)', async ({ page }) => {
    await openCanvas(page);
    // „Gedanken zur Wochenplanung“ (lib-3, no own title) gets a long first line behind the app's back; the index is rebuilt at the start
    const doc = await getRecord<Record<string, unknown>>(page, 'documents', 'lib-3');
    await setRecord(page, 'documents', 'lib-3', { ...doc, markdown: `${LONG_LINE}\n\nZweiter Absatz.` });
    await setRecord(page, 'settings', FORMAT_FLAG, undefined);
    await openCanvasAt(page, { x: 816 - 16, y: 192 - 16, zoom: 1 }, 3);
    const lib3 = card(page, LIB3);
    await expect(lib3).toContainText('Zweiter Absatz.');
    await expect(rowsOf(lib3)).toHaveCount(0);
    const text = await lib3.innerText();
    expect(text, 'the head: the cut title').toContain('oder fä…');
    expect(text.split('Was am Montag').length - 1, text).toBe(1);
    expect(text, 'the line goes on where the title stopped').toContain('llt weg, ohne schlechtes Gewissen.');
  });
});

// ── Anf. 4 and 5: the seed in order, the start view of the first visit, „Einpassen“ and „Alles zeigen“ ──

/** The start view per project width (Anf. 5): the phone 100 %, from 768 px 80 % where „Einpassen“ is under 0.67; 1440 the fit. */
// r13-gk2: from 768 px the first card starts 78 px below the top, under the island of the pinboards (START_TOP, SPEZ §6.1)
const START: Record<number, { zoom: number; margin: number; top: number } | undefined> = {
  390: { zoom: 1, margin: 16, top: 16 },
  820: { zoom: 0.8, margin: 48, top: 78 },
  1024: { zoom: 0.8, margin: 48, top: 78 },
};

test.describe('r12fs/fs10: Startansicht und geordneter Seed @desktop @tablet @ipad @mobile', { tag: ['@desktop', '@tablet', '@ipad', '@mobile', '@pinnwand'] }, () => {
  test('the first visit: 390 100 %, 820 and 1024 80 % at the top-left corner, 1440 the fit (86 %); readable; the notes in one row', async ({ page }, info) => {
    await page.goto('/pinnwand');
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    const width = page.viewportSize()!.width;
    const cam = await cameraStill(page);
    info.annotations.push({ type: 'zoom', description: cam.zoom.toFixed(3) });
    const want = START[width];
    const s = await surfaceBox(page);
    if (want) {
      expect(cam.zoom).toBe(want.zoom);
      // the cards' top-left corner (note 1 at 48, 48) `margin` px from the surface's left edge and `top` px below its top
      const n1 = await boxOf(card(page, NOTE(1)));
      expect(Math.abs(n1.x - s.x - want.margin), 'note 1 from the left edge').toBeLessThanOrEqual(1);
      expect(Math.abs(n1.y - s.y - want.top), 'note 1 from the top edge').toBeLessThanOrEqual(1);
      // r13-gk2: no island lies over it (the island of the pinboards stands above, the tools below)
      for (const island of await page.locator(`${SCENE} [data-canvasisland]`).filter({ visible: true }).all()) {
        const i = await boxOf(island);
        const apart = i.x >= n1.x + n1.width || i.x + i.width <= n1.x || i.y >= n1.y + n1.height || i.y + i.height <= n1.y;
        expect(apart, `note 1 free of the island at ${Math.round(i.x)}/${Math.round(i.y)}`).toBe(true);
      }
      expect(n1.x + n1.width, 'note 1 whole on screen').toBeLessThanOrEqual(s.x + s.width);
    } else {
      // 1440: „Einpassen“ reaches 0.67 – the start view is the fit as before
      expect(cam.zoom).toBeGreaterThan(0.85);
      expect(cam.zoom).toBeLessThan(0.87);
    }
    // readable: the text of note 1 on the screen (its font size × zoom; at 100 % the reader's 13/20)
    const font = await card(page, NOTE(1)).evaluate((el) => {
      const t = [...el.querySelectorAll<HTMLElement>('*')].find((n) => n.childElementCount === 0 && (n.textContent ?? '').includes('Milch'));
      return t ? parseFloat(getComputedStyle(t).fontSize) : 0;
    });
    if (width < 768) expect(font * cam.zoom, 'the phone: text × zoom ≥ 13 px').toBeGreaterThanOrEqual(13);
    else expect(font * cam.zoom, 'from 768 px: text × zoom ≥ 10 px (the fit at 820 gave 6 px)').toBeGreaterThanOrEqual(10);
    // Anf. 4: the notes in view stand in one row, aligned at the top
    const tops = await cards(page).evaluateAll((els) => els.filter((e) => (e as HTMLElement).dataset.cardkind === 'note').map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops.length).toBeGreaterThanOrEqual(1);
    expect(new Set(tops).size, `note tops ${tops.join(', ')}`).toBe(1);
  });

  test('„Einpassen“ (key 1, the phone: „Alles zeigen“) stays the fit: every card in view; a reload keeps that remembered view', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
    await settle(page);
    const start = await cameraStill(page);
    const width = page.viewportSize()!.width;
    // the phone has no keys for it: „Alles zeigen“ in the pinboard menu
    if (width < 768) {
      await page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-viewmenu]`).tap();
      await menuItem(page, 'Alles zeigen').tap();
    } else await page.keyboard.press('1');
    const fit = await cameraStill(page);
    if (START[width]) expect(fit.zoom, 'the fit is smaller than the start view').toBeLessThan(start.zoom);
    await expect.poll(() => cards(page).count()).toBe(12);
    const s = await surfaceBox(page);
    const boxes = await cards(page).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left, y: r.top, r: r.right, b: r.bottom };
      }),
    );
    for (const b of boxes) expect(b.x >= s.x - 1 && b.r <= s.x + s.width + 1 && b.y >= s.y - 1 && b.b <= s.y + s.height + 1, 'every card in view').toBe(true);
    // the fit is remembered (300 ms after the move): a reload keeps it, the start view does not come back
    await page.waitForTimeout(450);
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
    await expect.poll(() => zoomOf(page)).toBeCloseTo(fit.zoom, 6);
  });
});

/** World heights of the seed's notes as the surface draws them, by note number. */
async function noteHeights(page: Page): Promise<Record<number, number>> {
  const rects = await page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.rects());
  const out: Record<number, number> = {};
  for (let n = 1; n <= 6; n++) out[n] = rects.find((r) => r.id === NOTE(n))?.height ?? Number.NaN;
  return out;
}

test.describe('r12fs/fs10: Notizen so hoch wie ihr Inhalt, auch beim Stufenwechsel (FS10-PINNWAND-B4) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('1440: a one-line note is 44–52 px (× zoom) at the start view (86 %, preview) and at 100 %; one-paragraph notes keep their height over the switch, measured at 100 %, also after a reload', async ({ page }) => {
    await openCanvas(page);
    for (const pass of ['first visit', 'after a reload']) {
      if (pass === 'after a reload') {
        // the remembered view (86 %): the estimates again, the measurements of the first pass are gone with the page
        await page.keyboard.press('1');
        await cameraStill(page);
        await page.waitForTimeout(450);
        await page.reload();
        await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
        await page.evaluate(() => document.fonts.ready);
        await settle(page);
      }
      const start = await cameraStill(page);
      expect(start.zoom, `${pass}: the preview level`).toBeLessThan(0.9);
      const before = await noteHeights(page);
      // „Milch, Brot, Kaffee“ and „Zitat: „Weniger, aber besser.““ (30 characters – the old estimate of 29 per line made two)
      for (const n of [1, 5]) {
        const h = (await boxOf(card(page, NOTE(n)))).height / start.zoom;
        expect(h, `${pass}: note ${n} at the preview level ${h.toFixed(1)} px`).toBeGreaterThanOrEqual(44);
        expect(h).toBeLessThanOrEqual(52);
      }
      await page.locator(`${SCENE} [data-canvaszoom]`).click();
      await menuItem(page, '100 %').click();
      await expect.poll(() => zoomOf(page)).toBe(1);
      await settle(page);
      // every note's face reported its height at the full level (also where its text is as high as its preview rows)
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.measured()), { message: `${pass}: the notes measured at 100 %` })
        .toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6].map(NOTE)));
      const after = await noteHeights(page);
      // the notes of one paragraph: the estimate was the measurement (W18 – no jump between preview and full level)
      for (const n of [1, 2, 3, 5, 6]) expect(after[n], `${pass}: note ${n} ${before[n]} → ${after[n]}`).toBe(before[n]);
      for (const n of [1, 5]) {
        const h = (await boxOf(card(page, NOTE(n)))).height;
        expect(h, `${pass}: note ${n} at 100 % ${h} px`).toBeGreaterThanOrEqual(44);
        expect(h).toBeLessThanOrEqual(52);
      }
    }
  });
});

test.describe('r12fs/fs10: Handy – Notiz-Höhe, „Alles zeigen“, Tipp aufs Kästchen @mobile', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('390: a one-line note at 100 % is 44–52 px high; „Alles zeigen“ in the pinboard menu shows all 12 cards', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    expect(await zoomOf(page)).toBe(1);
    // Anf. 4: „Milch, Brot, Kaffee“ – one line and its padding, no longer padded up to 96
    const h = (await boxOf(card(page, NOTE(1)))).height;
    expect(h, `one-line note ${h} px`).toBeGreaterThanOrEqual(44);
    expect(h).toBeLessThanOrEqual(52);
    // W19, FS-E14: at the full level (the phone's normal case now) a document card shows its title once – the head, not again
    // its text's heading
    await expect(rowsOf(card(page, JAHRESZIELE)), 'the full level, no preview rows').toHaveCount(0);
    const ziele = await card(page, JAHRESZIELE).innerText();
    expect(ziele).toContain('Zehn Kilometer unter einer Stunde');
    expect(ziele.match(/Jahresziele/g)?.length, ziele).toBe(1);
    // Anf. 5 (W22): the phone has no zoom chip – „Alles zeigen“ is a row of the pinboard menu
    await page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-viewmenu]`).tap();
    await menuItem(page, 'Alles zeigen').tap();
    const fit = await cameraStill(page);
    expect(fit.zoom, 'the fit of 1560 px on 390: the least zoom').toBeLessThan(0.3);
    await expect.poll(() => cards(page).count()).toBe(12);
  });

  test('Z13: on the phone a tap on a note’s checkbox opens its route and ticks nothing', async ({ page }) => {
    // note 4 („Fahrrad“) at 100 %, the view's left edge 16 px before it
    await openCanvasAt(page, { x: 840 - 16, y: 48 - 16, zoom: 1 }, 2);
    const box = card(page, FAHRRAD).locator('input[type="checkbox"]').first();
    await expect(box).toBeVisible();
    await expect(box, 'the checkbox is shown, not ticked in the card').toHaveAttribute('aria-disabled', 'true');
    const before = await docText(page, 'note-04');
    const b = await boxOf(box);
    await tap(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    await expect(page).toHaveURL(/\/doc\/note-04\?card=/);
    expect(await docText(page, 'note-04'), 'nothing ticked').toBe(before);
  });
});

test.describe('r12fs/fs10: Kästchen ab 768 px abhaken @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('Z13: from 768 px (iPad, touch) a tap on a note’s checkbox at the full level ticks it in the card', async ({ page }) => {
    await openCanvasAt(page, { x: 840 - 48, y: 48 - 48, zoom: 1 }, 2);
    const box = card(page, FAHRRAD).locator('input[type="checkbox"]').first();
    await expect(box).toBeVisible();
    const b = await boxOf(box);
    await tap(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    await expect.poll(() => docText(page, 'note-04')).toContain('- [x] Fahrrad zur Werkstatt');
    expect(page.url(), 'no route from 768 px').not.toMatch(/\/doc\//);
  });
});

// ── Anf. 6: the grips; Anf. 7 (W20): the circle before the grip band ──

// r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E27; Robin N214 „Diese schönen Verzugssymbole, jeweils rechts und unten, waren
// eigentlich ganz schön“; L-78): the two pills on the ring again (fs10 Anf. 6) – überholt: r13-gk4's corner grip of the chosen card
// (N187, SPEZ §6.3 „ein Eckgriff … Er ersetzt die zwei Griff-Pillen“). The ring's middle line now lies 2 px outside (ring 2 px wide,
// 3 px out since GK4).

/** A card's size pill as drawn (the controls' `[data-grippill]`), its edge and fill colour. */
async function pillOf(page: Page, cardId: string, which: 'width' | 'height') {
  const pill = page.locator(`${SCENE} [data-cardcontrols="${cardId}"] [data-grippill="${which}"]`);
  await expect(pill).toBeVisible();
  return pill.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.left, y: r.top, width: r.width, height: r.height, edge: cs.borderTopColor, fill: cs.backgroundColor };
  });
}

test.describe('r12fs/fs10: Griffe auf dem Ring (Maus, 1440) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('the pills: 6 × 24 at every zoom, on the ring’s middle ±1 px; the edge controlEdge (≥ 3:1 on surface) when hovered, accent when chosen; 6 × 32 on the band; no corner grip', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    const id = NOTE(5);
    const c = await boxOf(card(page, id));
    // hovered (E27: with the mouse also on hover, as before GK4)
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    const hv = await pillOf(page, id, 'width');
    expect([Math.round(hv.width), Math.round(hv.height)], 'hovered: 6 × 24 screen px').toEqual([6, 24]);
    expect(contrast(hv.edge, hv.fill), `edge ${hv.edge} on ${hv.fill}`).toBeGreaterThanOrEqual(3);
    // the middle on the ring's middle: 2 px outside the card's right edge, in the middle of the edge
    expect(Math.abs(hv.x + hv.width / 2 - (c.x + c.width + 2)), 'on the ring (x)').toBeLessThanOrEqual(1);
    expect(Math.abs(hv.y + hv.height / 2 - (c.y + c.height / 2)), 'in the middle of the edge').toBeLessThanOrEqual(1);
    const hb = await pillOf(page, id, 'height');
    expect([Math.round(hb.width), Math.round(hb.height)], 'the bottom one 24 × 6').toEqual([24, 6]);
    expect(Math.abs(hb.y + hb.height / 2 - (c.y + c.height + 2)), 'on the ring (y)').toBeLessThanOrEqual(1);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="corner"]`), 'no corner grip (E27)').toHaveCount(0);
    // chosen: the edge in the ring's colour
    await card(page, id).click({ position: { x: 24, y: 16 } });
    await expect.poll(() => selectedOf(page)).toEqual([id]);
    await page.mouse.move(c.x + c.width / 2, c.y - 60);
    const ring = await ringColour(page, id);
    expect(ring).not.toBe('');
    await expect.poll(async () => (await pillOf(page, id, 'width')).edge).toBe(ring);
    expect(contrast((await pillOf(page, id, 'width')).edge, hv.fill), 'chosen: accent on surface').toBeGreaterThanOrEqual(3);
    expect(hv.edge, 'hovered and chosen differ').not.toBe(ring);
    // the mouse on the band: 6 × 32 (CSS, no render), about its middle
    const band = await boxOf(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="width"]`));
    await page.mouse.move(band.x + band.width / 2, c.y + 4);
    await expect.poll(async () => Math.round((await pillOf(page, id, 'width')).height)).toBe(32);
    const grown = await pillOf(page, id, 'width');
    expect(Math.abs(grown.y + grown.height / 2 - (c.y + c.height / 2)), 'it grows about its middle').toBeLessThanOrEqual(1);
    // zoom-independent: at 100 % (the zoom menu) still 6 × 24 – the card hovered again where it stands now
    await page.mouse.move(c.x + c.width / 2, c.y - 60);
    await page.locator(`${SCENE} [data-canvaszoom]`).click();
    await menuItem(page, '100 %').click();
    await cameraStill(page);
    expect(await zoomOf(page)).toBe(1);
    const c100 = await boxOf(card(page, id));
    await page.mouse.move(c100.x + c100.width / 2, c100.y + c100.height / 2);
    const z1 = await pillOf(page, id, 'width');
    expect([Math.round(z1.width), Math.round(z1.height)], 'at 100 %: 6 × 24 screen px').toEqual([6, 24]);
  });
});

// r14-pw (E27, L-78): the pill 6 × 28 and the 44-px band along the right edge again (überholt: r13-gk4's corner grip, 44 px to hit)
test.describe('r12fs/fs10: Griffe und Kreis am Touch (820) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('touch: the chosen card’s pill 6 × 28, its band 44 px; W20: a tap on the circle of a chosen item card ticks, a drag at the edge above and below it changes the width', async ({ page }) => {
    // the item cards at x 1200 (y 192, 280, 368) at 100 %, the view's left edge 400 px before them
    await openCanvasAt(page, { x: 800, y: 140, zoom: 1 }, 3);
    const items = await cards(page).evaluateAll((els) => els.filter((e) => (e as HTMLElement).dataset.cardkind === 'item').map((e) => (e as HTMLElement).dataset.canvascard!));
    expect(items.length).toBeGreaterThanOrEqual(2);
    const id = items[0];
    const refId = id.split('~')[2];
    // choose it: a tap on its title (the caret goes there, 17b requirement 6)
    const c = await boxOf(card(page, id));
    await tap(page, { x: c.x + 20, y: c.y + 16 });
    await expect.poll(() => selectedOf(page)).toEqual([id]);
    const pill = await pillOf(page, id, 'width');
    expect([Math.round(pill.width), Math.round(pill.height)], 'touch, chosen: 6 × 28').toEqual([6, 28]);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="height"]`), 'an item card: the width grip only').toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="corner"]`), 'no corner grip (E27)').toHaveCount(0);
    const band = await boxOf(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="width"]`));
    expect(Math.round(band.width), 'touch: the band 44 px').toBe(44);
    // the circle: a tap on its right part (which the 44-px band covered before, W20) ticks
    const ringBox = await page.locator(`${SCENE} [data-checkfor="${refId}"]`).evaluate((el) => {
      const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0)!;
      const r = ring.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    expect(ringBox.x + ringBox.width, 'the circle reaches into the band (22 px inside the edge)').toBeGreaterThan(c.x + c.width - 22);
    const doneBefore = (await getRecord<{ doneAt?: number }>(page, 'items', refId))?.doneAt;
    await page.waitForTimeout(400);
    await tap(page, { x: ringBox.x + ringBox.width - 3, y: ringBox.y + ringBox.height / 2 });
    await expect.poll(async () => (await getRecord<{ doneAt?: number }>(page, 'items', refId))?.doneAt, 'the tap ticked').not.toBe(doneBefore);
    const w0 = (await getRecord<{ width: number }>(page, 'canvas_cards', id))!.width;
    expect(w0, 'the tap changed no width').toBe(220);
    // a drag at the edge above the circle, then below it: the width changes each time. R14-PW-B1 (L-78; überholt: the band 22 px
    // into an item card, a drag 20 px in): the band reaches into an item card only up to its drawn circle (17 px at 100 %) and lies
    // above the circle's hit there – the drag 8 px inside the edge
    const x = c.x + c.width - 8;
    expect(x, 'right of the drawn circle').toBeGreaterThan(ringBox.x + ringBox.width);
    await touchDrag(page, { x, y: c.y + 3 }, { x: x + 48, y: c.y + 3 });
    await expect.poll(async () => (await getRecord<{ width: number }>(page, 'canvas_cards', id))!.width, 'above the circle').toBeGreaterThan(w0);
    const w1 = (await getRecord<{ width: number }>(page, 'canvas_cards', id))!.width;
    const c1 = await boxOf(card(page, id));
    const x1 = c1.x + c1.width - 8;
    await touchDrag(page, { x: x1, y: c1.y + c1.height - 3 }, { x: x1 + 48, y: c1.y + c1.height - 3 });
    await expect.poll(async () => (await getRecord<{ width: number }>(page, 'canvas_cards', id))!.width, 'below the circle').toBeGreaterThan(w1);
  });
});

// ── Anf. 10: the preview rows cost no render per zoom frame (GEMEINSAM „Messen“: a 0 counts with a counter case > 0) ──

/** The faces' components (function names in the test build), counted by the DevTools hook of fixtures.ts – no app code. */
const FACE_PARTS = ['CanvasCardFaceImpl', 'NoteFace', 'DocumentFace', 'PreviewRowsImpl'] as const;

async function ctrlWheel(page: Page, at: Point, notches: number): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down('Control');
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, notches < 0 ? -100 : 100);
  await page.keyboard.up('Control');
}

/** Renders of the face parts over a Ctrl+wheel zoom and its aftermath: the level switch at its end and the staged faces. */
async function zoomRenders(page: Page, at: Point, notches: number): Promise<Record<string, number>> {
  expect(await startRenderCount(page), 'face parts mounted (the counter sees them)').toBeGreaterThan(0);
  await ctrlWheel(page, at, notches);
  await cameraStill(page);
  await page.waitForTimeout(600);
  await settle(page);
  return readRenderCount(page);
}

test.describe('r12fs/fs10: Vorschauzeilen ohne Render je Zoom-Frame (1440) @desktop', { tag: ['@desktop', '@pinnwand', '@messung'] }, () => {
  test('a zoom within the preview level renders no card face (during and after it); across to the title level every face once (counter case)', async ({ page }) => {
    await installRenderCounter(page, FACE_PARTS);
    await page.goto('/pinnwand');
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    const s = await surfaceBox(page);
    const mid = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    expect(await zoomOf(page), 'the start view at 1440: the fit, the preview level').toBeLessThan(0.9);
    // two notches out: 86 % → 60 %, still the preview level (40–90 %) – the rows stand, their frames keep their world height
    const within = await zoomRenders(page, mid, 2);
    expect(await zoomOf(page)).toBeGreaterThan(0.4);
    for (const name of FACE_PARTS) expect(within[name] ?? 0, `${name} within the preview level`).toBe(0);
    // counter case in the same run with the same counter: four notches more, below 40 % – every face renders for the title level
    const across = await zoomRenders(page, mid, 4);
    expect(await zoomOf(page)).toBeLessThan(0.4);
    expect(across.CanvasCardFaceImpl ?? 0, 'counter case: the 12 faces render for the new level').toBeGreaterThanOrEqual(12);
  });
});
