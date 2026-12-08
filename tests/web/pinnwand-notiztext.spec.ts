// Pinnwand nach langer Pause: der Notiztext füllt die Karte (Paket r13-pw1, Anf. 6; Robin N159 V521 „wenn man lange nicht
// geladen hat und auf pinnwand geht kann sein dass nur ein kleiner teil der ausgebreiteten gesamtfläche mit text befüllt, schnell
// ... max erreicht. mit einmal doppelklick -> bearbeiten -> zurück wieder normal“).
// Three notes on the default pinboard at 100 % (the full level): 40 lines with a fixed height of 600, 12 lines by content, one
// line. Each way of Anf. 6 ends quiet (`settle`) and then asks: no note shows the index's preview rows (data-previewrow) at the
// full level, the long one's text reaches its card's bottom (text bottom ≥ card bottom − padding − one line), the middle one shows
// all 12 lines without „…“. Time and load only by targeted delays (CDP, page.route, the clock, a test switch) – never a fixed
// wait (L-42):
// (a) a reload without the browser's cache straight onto the pinboard (CDP Network.setCacheDisabled);
// (b) late fonts: the font files answer 1.5 s late (page.route) – the faces lay out with the fallback font first;
// (c) a second load of the store while the note texts are read (the start's load once more, as „Erneut versuchen“ runs it; an
//     import, test data and „Alles löschen“ load it the same way): the reads are held back by the test switch
//     __APP_TEXT_READ__ until the store is loaded anew (src/dev/textReadSwitch.ts);
// (d) a late size: the window changes its size after the first frame of the pinboard;
// (e) warm, only desktop (Chromium): the clock installed before the first page, the app on the board, the page reported hidden
//     (its visibilitychange – headless Chrome keeps a page behind another one visible), the clock 16 hours on while it is hidden
//     (the timers come due), the page frozen and resumed over CDP, reported visible again, then the pinboard without a reload;
//     (e2) the same with the pinboard open while the tab was hidden. R13-PW1-B3: the order of Anf. 6 – hide, the clock on, back.
// Evidence (Befund V521): at the start view's 80 % (the preview level, 40–90 %, KONZEPT-LEINWAND §3) a note shows at most eight
// preview rows ending in „…“ in its 600-high card – a double click flies the camera to 100 % for writing (r13-u3, WRITE_TEXT_MIN)
// and after Esc the full level shows the whole text: Robin's „doppelklick -> bearbeiten -> zurück wieder normal“.
// Console errors fail every case (fixtures.ts).

import type { Page } from '@playwright/test';

import { expect, test, timedMouse } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const LONG = 'canvas-allgemein~doc~note-01';
const MID = 'canvas-allgemein~doc~note-02';
const ONE = 'canvas-allgemein~doc~note-03';
const NOTES = [LONG, MID, ONE] as const;
/** The face's padding and one line of the card step, world units (autoSize ESTIMATE, READER_STEPS.card). */
const PAD = 12;
const LINE = 20;

const paragraphs = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} ${i + 1}`).join('\n\n');
const TEXTS: Record<string, string> = {
  'note-01': paragraphs(40, 'Lange Notiz, Zeile'),
  'note-02': paragraphs(12, 'Mittlere Notiz, Zeile'),
  'note-03': 'Eine Zeile',
};

type Cam = { x: number; y: number; zoom: number };
type Hook = { camera(): Cam | null; pendingFaces(): number; heights(): number; ui(): { editing?: { id: string } } | null };
type RenderWindow = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };

/** No staged face waits and no height changes for 24 frames (as the other pinboard specs). */
async function settle(page: Page): Promise<void> {
  const quiet = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const h = (window as unknown as { __appCanvas?: Hook }).__appCanvas;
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
  await expect.poll(quiet, { message: 'the surface is quiet', timeout: 30_000, intervals: [100] }).toBe(true);
}

const camera = (page: Page): Promise<Cam | null> => page.evaluate(() => (window as unknown as { __appCanvas?: Hook }).__appCanvas?.camera() ?? null);
const cardCount = (page: Page) => page.locator(`${SCENE} [data-canvascard]`).count();

/** The remembered view of the default pinboard in the flag store ('' while none is stored). */
const storedView = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get('canvas.viewport.canvas-allgemein');
          get.onsuccess = () => {
            resolve((get.result as { value?: string } | undefined)?.value ?? '');
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );

/**
 * The seed changed behind the store's back (as r13-g1 and r12-fs-pinnwand W30): the three notes' Markdown, the long one's fixed
 * height 600, the index's format mark removed (the next start builds the index rows again from the texts) and the remembered
 * view at 100 % with the three notes in view. Read by the app at its next start.
 */
async function prepare(page: Page, zoom = 1): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => cardCount(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  // the app's own first write of the view (300 ms after placing it) must not overwrite this one: wait until it is stored
  await expect.poll(() => storedView(page), { timeout: 10_000 }).not.toBe('');
  await page.evaluate(
    ({ texts, view }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['documents', 'canvas_cards', 'settings'], 'readwrite');
          const documents = tx.objectStore('documents');
          for (const [id, markdown] of Object.entries(texts)) {
            const get = documents.get(id);
            get.onsuccess = () => documents.put({ ...(get.result as object), markdown });
          }
          const cards = tx.objectStore('canvas_cards');
          const long = cards.get('canvas-allgemein~doc~note-01');
          long.onsuccess = () => cards.put({ ...(long.result as object), height: 600 });
          const settings = tx.objectStore('settings');
          settings.delete('docs.metaFormat');
          settings.put({ key: 'canvas.viewport.canvas-allgemein', value: JSON.stringify(view) });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { texts: TEXTS, view: { x: 0, y: -8, zoom } },
  );
}

/** After a way: quiet, then the three notes as Anf. 6 wants them at the full level (with the measured values in the message). */
async function expectWholeText(page: Page, way: string): Promise<void> {
  await expect.poll(() => cardCount(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  await settle(page);
  const cam = await camera(page);
  expect(cam?.zoom ?? 0, 'the full level (100 %)').toBeGreaterThanOrEqual(0.9);
  const zoom = cam!.zoom;
  const seen = await page.evaluate(
    ({ scene, ids }) =>
      ids.map((id) => {
        const el = document.querySelector<HTMLElement>(`${scene} [data-canvascard="${CSS.escape(id)}"]`);
        if (!el) return { id, missing: true, rows: 0, text: '', textBottom: 0, cardBottom: 0 };
        let textBottom = -Infinity;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) textBottom = Math.max(textBottom, r.bottom);
        }
        return { id, missing: false, rows: el.querySelectorAll('[data-previewrow]').length, text: el.innerText, textBottom, cardBottom: el.getBoundingClientRect().bottom };
      }),
    { scene: SCENE, ids: [...NOTES] },
  );
  test.info().annotations.push({ type: `V521 ${way}`, description: JSON.stringify(seen.map((s) => ({ id: s.id.split('~')[2], rows: s.rows, textBottom: Math.round(s.textBottom), cardBottom: Math.round(s.cardBottom) }))) });
  for (const s of seen) {
    expect(s.missing, `${s.id} mounted`).toBe(false);
    expect(s.rows, `${way}: ${s.id} shows no preview rows at the full level`).toBe(0);
  }
  const [long, mid, one] = seen;
  expect(long.textBottom, `${way}: the long note's text reaches the bottom of its card (padding and one line)`).toBeGreaterThanOrEqual(long.cardBottom - (PAD + LINE) * zoom);
  expect(mid.text, `${way}: the middle note shows its 12th line`).toContain('Mittlere Notiz, Zeile 12');
  expect(mid.text, `${way}: … no ellipsis`).not.toContain('…');
  expect(one.text).toContain('Eine Zeile');
}

/** Reloads the page (the way's own conditions are set before) and waits for the pinboard. */
async function reloadToPinboard(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => cardCount(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
}

/** Switches to a view by the header's view track (no reload). */
async function toView(page: Page, name: 'Wochenboard' | 'Pinnwand', touch: boolean): Promise<void> {
  // r13-gk3 (SPEZ N187 §2.7): a view is a tab of the bar (desktop and iPad)
  const button = page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).getByRole('tab', { name, exact: true });
  if (touch) await button.tap();
  else await button.click();
}

for (const project of [
  { tag: '@desktop', touch: false },
  { tag: '@ipad', touch: true },
] as const) {
  test.describe(`Pinnwand: Notiztext nach langer Pause (V521) ${project.tag}`, { tag: [project.tag, '@pinnwand', '@dokument'] }, () => {
    test('(a) a reload without the browser cache straight onto the pinboard: every note shows its text in its whole card', async ({ page }) => {
      await prepare(page);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await reloadToPinboard(page);
      await expectWholeText(page, '(a)');
      await cdp.detach();
    });

    test('(b) late fonts (1.5 s): the faces measured with the fallback font first still show the whole text', async ({ page }) => {
      await prepare(page);
      await page.route(/\.(ttf|otf|woff2?)(\?|$)/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      await reloadToPinboard(page);
      await expectWholeText(page, '(b)');
    });

    test('(c) a second load of the store while the note texts are read: they arrive anyway', async ({ page }) => {
      // the reads of the texts wait until the switch lets them go – after the store was loaded anew (init(), as the start and
      // „Erneut versuchen“ load it)
      await page.addInitScript(() => {
        (globalThis as unknown as Record<string, unknown>).__APP_TEXT_READ__ = { hold: true };
      });
      await prepare(page);
      await reloadToPinboard(page);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __appTextRead?: { held(): number } }).__appTextRead?.held() ?? 0), { message: 'reads held back' }).toBeGreaterThanOrEqual(3);
      const count = await page.evaluate(() => (window as unknown as { __appTextRead: { reloadStore(): Promise<number> } }).__appTextRead.reloadStore());
      expect(count, 'the store was loaded anew').toBeGreaterThan(0);
      await page.evaluate(() => (window as unknown as { __appTextRead: { release(): void } }).__appTextRead.release());
      await expectWholeText(page, '(c)');
    });

    test('render probe: switching to the pinboard renders its cards and faces (the counter case > 0), the numbers in the report', async ({ page }) => {
      await prepare(page);
      await page.goto('/?hud=1');
      await expect(page.locator('[data-tabscene="active"][data-view="board"]')).toHaveCount(1, { timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      const on = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('pw1-pinnwand-laden'));
      expect(on, 'the measurement is on (?hud=1)').toBe(true);
      await toView(page, 'Pinnwand', project.touch);
      await expectWholeText(page, 'Ansichtswechsel');
      const counts = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
      const mounted = await cardCount(page);
      test.info().annotations.push({ type: 'V521 Renders beim Laden', description: JSON.stringify({ mounted, CanvasCard: counts.CanvasCard ?? 0, CanvasCardFace: counts.CanvasCardFace ?? 0, CanvasSurface: counts.CanvasSurface ?? 0 }) });
      expect(counts.CanvasCard ?? 0, 'the cards render when the pinboard loads (counter case)').toBeGreaterThan(0);
      expect(counts.CanvasCardFace ?? 0, 'the faces render when the pinboard loads (counter case)').toBeGreaterThan(0);
    });

    test('(d) a late size: the window changes its size after the pinboard’s first frame; the texts fill their cards', async ({ page }) => {
      await prepare(page);
      const size = page.viewportSize()!;
      await page.goto('/pinnwand');
      await expect(page.locator(`${SCENE} [data-canvascard="${LONG}"]`)).toHaveCount(1, { timeout: 60_000 });
      await page.setViewportSize({ width: size.width - 160, height: size.height - 120 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.setViewportSize(size);
      await expectWholeText(page, '(d)');
    });
  });
}

/**
 * The tab in the background (headless Chrome keeps a page visible behind another one): the page reports itself hidden – the
 * document's visibility as the browser would set it, with its visibilitychange (react-native-web's AppState: the sync's and the
 * day clock's return to the foreground) – `whileHidden` runs then (R13-PW1-B3: the clock goes on while the page is hidden) – and CDP
 * freezes it (Page.setWebLifecycleState: no task runs, as in a frozen background tab). `hidden` false brings it back: active again,
 * then visible.
 */
async function background(page: Page, cdp: import('@playwright/test').CDPSession, hidden: boolean, whileHidden?: () => Promise<void>): Promise<void> {
  if (!hidden) await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  if (!hidden) return;
  await whileHidden?.();
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
}

test.describe('Pinnwand: Notiztext nach langer Pause, warm (V521) @desktop', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  for (const open of [false, true]) {
    test(`(e${open ? '2' : ''}) the tab in the background for 16 hours ${open ? 'with the pinboard open' : 'on the board'}, then the pinboard without a reload: the texts fill their cards`, async ({ page }) => {
      await page.clock.install();
      await prepare(page);
      // the app starts again from the prepared data (the index rebuilt), on the board or on the pinboard
      await page.goto(open ? '/pinnwand' : '/');
      if (open) await expectWholeText(page, `(e2) before hiding`);
      else await expect(page.locator('[data-tabscene="active"][data-view="board"]')).toHaveCount(1, { timeout: 60_000 });
      const cdp = await page.context().newCDPSession(page);
      // the night passes while the page is hidden: every timer comes due at once (Playwright: „closing the laptop lid“); the
      // foreground handlers (the sync's syncNow, the day clock) run only after it, on the way back (R13-PW1-B3: before, the clock went
      // on after the page was visible again)
      await background(page, cdp, true, () => page.clock.fastForward('16:00:00'));
      await background(page, cdp, false);
      await cdp.detach();
      if (!open) await toView(page, 'Pinnwand', false);
      await expectWholeText(page, open ? '(e2)' : '(e)');
    });
  }
});

test.describe('Pinnwand: Vorschau-Stufe bei 80 % (Beleg zu V521) @desktop', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  test('at 80 % a 600-high note shows only the first eight of its 40 lines (the preview level); a double click writes at 100 % and after Esc the whole text shows', async ({ page }) => {
    await prepare(page, 0.8);
    await reloadToPinboard(page);
    await settle(page);
    expect((await camera(page))?.zoom).toBeCloseTo(0.8, 3);
    const long = page.locator(`${SCENE} [data-canvascard="${LONG}"]`);
    const rows = await long.locator('[data-previewrow]').count();
    expect(rows, 'the preview level shows the index rows (at most eight)').toBeGreaterThan(0);
    expect(rows).toBeLessThanOrEqual(8);
    await expect(long).toContainText('Lange Notiz, Zeile 8');
    await expect(long).not.toContainText('Lange Notiz, Zeile 9');
    const b = (await long.boundingBox())!;
    const mouse = await timedMouse(page);
    await mouse.click(b.x + 40, b.y + 30, 0);
    await mouse.click(b.x + 40, b.y + 30, 120, 2);
    await mouse.detach();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui()?.editing?.id)).toBe(LONG);
    // 13 px × 80 % is below 12 px on the screen: the camera flies to 100 % for the writing (r13-u3 requirement 4)
    await expect.poll(async () => (await camera(page))?.zoom ?? 0).toBeCloseTo(1, 3);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui()?.editing?.id)).toBeUndefined();
    await expectWholeText(page, '80 % → Doppelklick → Esc');
  });
});
