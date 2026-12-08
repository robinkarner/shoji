// Paket r13-g15 – Bilder auf die Pinnwand: Einfügen und Hineinziehen mit sofortiger Vorschau (Auftrag runde13-gestaltung, Paket
// G15; Robin N083 V391 „pinnwand bilder läassen sicht da nicht flawless wie bei joplin etc einfügen“, N097 V417 „Einfügen und
// Hineinziehen (Empfehlung)“). Geprüft im Browser bei 1440 mit der Maus, Dateien synthetisch wie in r13-s6.spec.ts; je Frame liest
// ein rAF-Schreiber die Rechtecke der Platzhalter und der Bildkarten:
// (a) ein 4000 × 3000-JPEG an einem Punkt abgelegt: zuerst ein Platzhalter mit dem Bild (blob:), seine Mitte am Punkt, sein
//     Rechteck vom ersten Frame bis zur Karte unverändert; dann genau eine Bildkarte mit demselben Rechteck, im selben Frame ohne
//     Platzhalter, ein Rückgängig-Eintrag; in der Datenbank nur die Karte und das Medium neu, nirgends eine blob:-Adresse; auf
//     einer leeren Pinnwand mit noch ausstehender Startansicht bleibt die Kamera (G15-E7);
// (b) Einfügen: Mitte am Zeiger über der Fläche; ohne Zeiger bei offener Leiste die Mitte der freien Fläche neben ihr, die Kamera
//     bleibt; ohne Leiste die Mitte der Ansicht;
// (c) drei Bilder verschiedener Seitenverhältnisse: drei Platzhalter im selben Frame in einer Reihe mittig am Zeiger, keiner
//     verschiebt sich, drei Karten an denselben Stellen, ein Eintrag;
// (d) L3 / G15-E3: ein Bild auf das Feld einer Notiz im Schreiben landet nur im Text, nie zusätzlich als Bildkarte;
// (e) abgelehnte Dateien (SVG, über 30 MB) ohne Platzhalter und Karte, Toast wie bisher; eine nicht lesbare Datei (HEIC) als ruhige
//     Fläche, bis ihr Toast kommt;
// (f) eingefügter Text, der nur eine Bilddatei nennt: keine Notiz, ein Hinweis; anderer Text: eine Notiz wie bisher;
// (g) der Fenster-Wächter (G15-E4): Dateien und Links ohne Abnehmer „nicht erlaubt“ über Kopfzeile, Leiste und Wochenboard; Fläche
//     und Schreibfeld nehmen weiter an; ein echter Link-Zug ins Titelfeld und ins Suchfeld kommt dort an; eine Datei aufs Titelfeld
//     wird abgefangen;
// (h) aus einer Webseite (G15-E5): Datei mit Adresse und HTML wird eine Bildkarte, Adresse und HTML ohne Datei bewirken nichts;
// Render-Probe: die Platzhalter-Ebene rendert einmal beim Zugang und einmal beim Abgang, beim Mausrad-Pan mit stehendem Platzhalter
// nicht (Gegenfall: der Zugang im selben Lauf).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, openCanvasAt, readRenderCount, startRenderCount, test } from './fixtures';
import { fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);
const imageCards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard*="~asset~"]`);
const placeholders = (page: Page): Locator => page.locator(`${SCENE} [data-imageplaceholder]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`);
const writer = (page: Page): Locator => page.locator(`${SCENE} [data-cardediting]`);
const writeField = (page: Page): Locator => writer(page).getByRole('textbox', { name: 'Dokument' });
const toast = (page: Page): Locator => page.getByRole('alert');
const bar = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });

type Hook = { rects(): { id: string; x: number; y: number; width: number; height: number }[]; camera(): { x: number; y: number; zoom: number } };
const cardIds = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.rects().map((r) => r.id));
const camera = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.camera());
const LINK = /!\[[^\]]*\]\(assets\/sha256-[0-9a-f]{64}\.(jpg|png)\)/;
/** G15-E1: the middle at the point, ± 8 px (the grid of 8 world units). */
const NEAR = 8;
/** The rectangles agree to one px (G15-E2). */
const PX = 1;

/** An image made in the page (canvas) as a File: a gradient photo with squares (as r13-s6). */
const IMAGE_MAKER = `async (spec) => {
  if (spec.raw) return new File([new Uint8Array(spec.raw).fill(7)], spec.name, { type: spec.type });
  if (spec.svg) return new File(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'], spec.name, { type: 'image/svg+xml' });
  const c = document.createElement('canvas');
  c.width = spec.width;
  c.height = spec.height;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, spec.width, spec.height);
  g.addColorStop(0, 'navy');
  g.addColorStop(1, 'gold');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, spec.width, spec.height);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = i % 2 ? 'white' : 'black';
    ctx.fillRect((i * 97) % spec.width, (i * 53) % spec.height, 30, 30);
  }
  const blob = await new Promise((r) => c.toBlob(r, spec.type, 0.95));
  return new File([blob], spec.name, { type: spec.type });
}`;

interface ImageSpec {
  name: string;
  type: string;
  width?: number;
  height?: number;
  /** A file of this many bytes that is no picture (an unreadable HEIC, a file over the limit). */
  raw?: number;
  svg?: boolean;
}

const photo = (name: string, width = 4000, height = 3000): ImageSpec => ({ name, type: 'image/jpeg', width, height });

interface DragExtra {
  /** Further types of the drag besides the files (a drag out of a web page). */
  data?: Record<string, string>;
}

/** Drops files (and data) on an element at a page point – its middle without one – as the browser does; dragover's outcome. */
async function dropOn(target: Locator, specs: ImageSpec[], at?: { x: number; y: number }, extra: DragExtra = {}): Promise<{ prevented: boolean; effect: string }> {
  return target.evaluate(
    async (el, { maker, list, point, data }) => {
      const make = (0, eval)(maker) as (s: ImageSpec) => Promise<File>;
      const files: File[] = [];
      for (const s of list) files.push(await make(s));
      const transfer = new DataTransfer();
      for (const f of files) transfer.items.add(f);
      for (const [type, value] of Object.entries(data ?? {})) transfer.setData(type, value);
      // a DataTransfer made by a script keeps no drop effect (Chrome sets it only in a real drag): what the page sets is kept here
      let effect = 'none';
      Object.defineProperty(transfer, 'dropEffect', { configurable: true, get: () => effect, set: (v: string) => (effect = v) });
      const r = el.getBoundingClientRect();
      const p = point ?? { x: r.left + r.width / 2, y: r.top + Math.min(20, r.height / 2) };
      const init = { dataTransfer: transfer, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y };
      const over = new DragEvent('dragover', init);
      el.dispatchEvent(over);
      const outcome = { prevented: over.defaultPrevented, effect: transfer.dropEffect };
      // a drag the page turned away („nicht erlaubt“) has no drop in the browser
      if (outcome.prevented && outcome.effect !== 'none') el.dispatchEvent(new DragEvent('drop', init));
      return outcome;
    },
    { maker: IMAGE_MAKER, list: specs, point: at, data: extra.data },
  );
}

/** dragover of a drag (files and/or data) over an element: whether something took it and the drop effect it left. */
async function dragOverOutcome(target: Locator, kind: { files?: boolean; data?: Record<string, string> }): Promise<{ prevented: boolean; effect: string; dropPrevented: boolean }> {
  return target.evaluate(
    (el, { files, data }) => {
      const transfer = new DataTransfer();
      if (files) transfer.items.add(new File([new Uint8Array(64)], 'Foto.jpg', { type: 'image/jpeg' }));
      for (const [type, value] of Object.entries(data ?? {})) transfer.setData(type, value);
      let effect = 'none';
      Object.defineProperty(transfer, 'dropEffect', { configurable: true, get: () => effect, set: (v: string) => (effect = v) });
      const r = el.getBoundingClientRect();
      const init = { dataTransfer: transfer, bubbles: true, cancelable: true, clientX: r.left + Math.min(10, r.width / 2), clientY: r.top + Math.min(10, r.height / 2) };
      const over = new DragEvent('dragover', init);
      el.dispatchEvent(over);
      const drop = new DragEvent('drop', init);
      el.dispatchEvent(drop);
      return { prevented: over.defaultPrevented, effect: transfer.dropEffect, dropPrevented: drop.defaultPrevented };
    },
    { files: kind.files ?? false, data: kind.data },
  );
}

/** A paste of image files (or a text) on the page, as the browser fires it with the focus on the page. */
async function paste(page: Page, specs: ImageSpec[], text?: string): Promise<void> {
  await page.evaluate(
    async ({ maker, list, plain }) => {
      const make = (0, eval)(maker) as (s: ImageSpec) => Promise<File>;
      const data = new DataTransfer();
      for (const s of list) data.items.add(await make(s));
      if (plain !== undefined) data.setData('text/plain', plain);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { maker: IMAGE_MAKER, list: specs, plain: text },
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Frame {
  ph: (Box & { kind: string | null; img: string | null })[];
  cards: (Box & { id: string; img: boolean })[];
}

/** Starts the per-frame writer: in each animation frame the placeholders and the image cards on the page. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate((scene) => {
    const w = window as unknown as { __g15: { frames: unknown[]; on: boolean } };
    w.__g15 = { frames: [], on: true };
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const tick = () => {
      if (!w.__g15.on) return;
      const ph = [...document.querySelectorAll(`${scene} [data-imageplaceholder]`)].map((el) => ({ ...box(el), kind: el.getAttribute('data-imageplaceholder'), img: el.querySelector('img')?.getAttribute('src') ?? null }));
      const cards = [...document.querySelectorAll(`${scene} [data-canvascard*="~asset~"]`)].map((el) => ({ ...box(el), id: el.getAttribute('data-canvascard') ?? '', img: !!el.querySelector('img[src^="blob:"]') }));
      w.__g15.frames.push({ ph, cards });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SCENE);
}

async function stopFrames(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __g15: { frames: Frame[]; on: boolean } };
    w.__g15.on = false;
    return w.__g15.frames;
  });
}

const same = (a: Box, b: Box) => Math.abs(a.x - b.x) <= PX && Math.abs(a.y - b.y) <= PX && Math.abs(a.w - b.w) <= PX && Math.abs(a.h - b.h) <= PX;
const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/**
 * The handover of `n` pictures as the frames saw it (G15-E2): placeholders first – all `n` in their first frame, with the picture
 * (blob:) unless `quiet` –, unchanged until their cards; then the cards at the same rectangles in a frame without placeholders;
 * no frame in between with neither. The placeholders' rectangles, left to right.
 */
function expectHandover(frames: Frame[], n: number): Box[] {
  const first = frames.findIndex((f) => f.ph.length > 0);
  expect(first, 'a placeholder was painted').toBeGreaterThanOrEqual(0);
  const firstCard = frames.findIndex((f) => f.cards.length > 0);
  expect(firstCard, 'the cards came after the placeholders').toBeGreaterThan(first);
  const start = [...frames[first].ph].sort((a, b) => a.x - b.x);
  expect(start, `all ${n} placeholders in the same frame`).toHaveLength(n);
  for (const p of start) expect(p.img ?? '', 'the picture itself from the file').toMatch(/^blob:/);
  for (let i = first; i < firstCard; i++) {
    const now = [...frames[i].ph].sort((a, b) => a.x - b.x);
    expect(now.length, `frame ${i}: no gap between placeholder and card`).toBe(n);
    now.forEach((p, k) => expect(same(p, start[k]), `frame ${i}: placeholder ${k} unchanged (${JSON.stringify(p)} vs ${JSON.stringify(start[k])})`).toBe(true));
    expect(now.every((p) => p.kind === '1'), 'no quiet surface for a JPEG or PNG').toBe(true);
  }
  const cards = [...frames[firstCard].cards].sort((a, b) => a.x - b.x);
  expect(frames[firstCard].ph, 'the placeholders go in the frame the cards come').toHaveLength(0);
  expect(cards).toHaveLength(n);
  cards.forEach((c, k) => expect(same(c, start[k]), `card ${k} at its placeholder's rectangle (${JSON.stringify(c)} vs ${JSON.stringify(start[k])})`).toBe(true));
  for (const f of frames.slice(firstCard)) expect(f.ph, 'no placeholder after the cards').toHaveLength(0);
  return start;
}

/** Row counts of every store of the main database, and whether any value holds a blob: address. */
async function databaseFacts(page: Page): Promise<{ counts: Record<string, number>; blob: string[] }> {
  return page.evaluate(
    () =>
      new Promise<{ counts: Record<string, number>; blob: string[] }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const names = [...db.objectStoreNames];
          const tx = db.transaction(names, 'readonly');
          const counts: Record<string, number> = {};
          const blob: string[] = [];
          for (const name of names) {
            const all = tx.objectStore(name).getAll();
            all.onsuccess = () => {
              counts[name] = all.result.length;
              if (JSON.stringify(all.result).includes('blob:')) blob.push(name);
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve({ counts, blob });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/** The default pinboard at its start view, the faces drawn. */
async function openPinboard(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
}

/** A free spot of the start view: right of the seed's cards, below the middle (as r13-s6). */
async function freePoint(page: Page): Promise<{ x: number; y: number }> {
  const s = await boxOf(surface(page));
  return { x: Math.round(s.x + s.width - 300), y: Math.round(s.y + s.height - 230) };
}

test.describe('r13-g15: Bilder hineinziehen und einfügen, sofortige Vorschau (Maus 1440)', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('(a) a 4000 × 3000 JPEG dropped at a point: its placeholder with the picture first, middle at the point, unchanged until the card takes its rectangle; one undo entry', async ({ page }) => {
    await openPinboard(page);
    const at = await freePoint(page);
    const before = await databaseFacts(page);
    await recordFrames(page);
    await dropOn(surface(page), [photo('Hafen.jpg')], at);
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    await expect(placeholders(page)).toHaveCount(0);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const frames = await stopFrames(page);
    const [ph] = expectHandover(frames, 1);
    const m = mid(ph);
    expect(Math.abs(m.x - at.x), 'middle at the drop point (x)').toBeLessThanOrEqual(NEAR);
    expect(Math.abs(m.y - at.y), 'middle at the drop point (y)').toBeLessThanOrEqual(NEAR);
    // the card shows its picture (the preview) in the frame it came
    const firstCard = frames.find((f) => f.cards.length > 0)!;
    expect(firstCard.cards[0].img, 'the card shows its picture in its first frame').toBe(true);
    await expect(toast(page)).toContainText('Bild auf die Pinnwand gelegt');
    await expect(imageCards(page)).toHaveAttribute('data-chosen', '1');
    // the placeholders were never data: only the card and the medium are new, nowhere a blob: address
    await expect.poll(async () => (await databaseFacts(page)).counts.canvas_cards).toBe(before.counts.canvas_cards + 1);
    const after = await databaseFacts(page);
    expect(after.counts.assets).toBe(before.counts.assets + 1);
    expect(after.blob).toEqual([]);
    // one undo entry: Strg+Z takes the card
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect(imageCards(page)).toHaveCount(0);
  });

  test('(a) G15-E7 on an empty pinboard whose start view is still pending: the first picture lands at the point, the camera stays', async ({ page }) => {
    await openPinboard(page);
    await surface(page).focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await cardIds(page)).length).toBe(0);
    // the remembered view forgotten: after the reload the start view waits for the first card (it would fit it)
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('settings', 'readwrite');
            tx.objectStore('settings').delete('canvas.viewport.canvas-allgemein');
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await page.reload();
    await expect(page.locator(`${SCENE} [data-canvasempty]`)).toBeVisible({ timeout: 60_000 });
    const cam = await camera(page);
    const at = await freePoint(page);
    await dropOn(surface(page), [photo('Erstes.jpg', 2400, 1600)], at);
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 600)));
    expect(await camera(page), 'the camera stays').toEqual(cam);
    const c = mid(await boxOfCard(imageCards(page)));
    expect(Math.abs(c.x - at.x)).toBeLessThanOrEqual(NEAR);
    expect(Math.abs(c.y - at.y)).toBeLessThanOrEqual(NEAR);
  });

  test('(b) paste: the middle at the pointer over the surface; without it beside the open panel (the camera stays); without a panel the middle of the view', async ({ page }) => {
    await openPinboard(page);
    const s = await boxOf(surface(page));
    const at = await freePoint(page);
    await page.mouse.move(at.x, at.y);
    await paste(page, [photo('Zeiger.jpg', 2400, 1600)]);
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    const c1 = mid(await boxOfCard(imageCards(page).first()));
    expect(Math.abs(c1.x - at.x)).toBeLessThanOrEqual(NEAR);
    expect(Math.abs(c1.y - at.y)).toBeLessThanOrEqual(NEAR);
    // the panel open (the new card chosen, I), the pointer over the topbar: the middle of the free area left of the panel
    await surface(page).focus();
    await page.keyboard.press('i');
    await expect(overlay(page)).toBeVisible();
    await expect.poll(async () => Math.round((await boxOf(overlay(page))).x + (await boxOf(overlay(page))).width)).toBe(Math.round(s.x + s.width));
    const o = await boxOf(overlay(page));
    await page.mouse.move(s.x + 40, s.y - 20);
    // the panel may free the chosen card first (G7-E2): wait until the camera stands
    let last = '';
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await camera(page));
          const still = now === last;
          last = now;
          return still;
        },
        { intervals: [250], timeout: 10_000 },
      )
      .toBe(true);
    const cam = await camera(page);
    await paste(page, [photo('Leiste.jpg', 1600, 1600)]);
    await expect(imageCards(page)).toHaveCount(2, { timeout: 30_000 });
    const second = page.locator(`${SCENE} [data-canvascard*="~asset~"][data-chosen="1"]`);
    await expect(second).toHaveCount(1);
    const c2 = mid(await boxOfCard(second));
    expect(Math.abs(c2.x - (s.x + o.x) / 2), 'middle of the free area left of the panel (x)').toBeLessThanOrEqual(NEAR);
    expect(Math.abs(c2.y - (s.y + s.height / 2)), 'middle of the free area (y)').toBeLessThanOrEqual(NEAR);
    await expect(overlay(page), 'the panel stays open').toBeVisible();
    expect(await camera(page), 'the camera stays').toEqual(cam);
    // without a panel: the middle of the view
    await surface(page).focus();
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await page.mouse.move(s.x + 40, s.y - 20);
    await paste(page, [photo('Mitte.jpg', 1200, 1600)]);
    await expect(imageCards(page)).toHaveCount(3, { timeout: 30_000 });
    const third = page.locator(`${SCENE} [data-canvascard*="~asset~"][data-chosen="1"]`);
    const c3 = mid(await boxOfCard(third));
    expect(Math.abs(c3.x - (s.x + s.width / 2))).toBeLessThanOrEqual(NEAR);
    expect(Math.abs(c3.y - (s.y + s.height / 2))).toBeLessThanOrEqual(NEAR);
  });

  test('(c) three pictures of different aspects at once: three placeholders in one frame in a row about the pointer, none moves; three cards at their places, one entry', async ({ page }) => {
    await openPinboard(page);
    const s = await boxOf(surface(page));
    const at = { x: Math.round(s.x + s.width / 2), y: Math.round(s.y + s.height - 280) };
    await recordFrames(page);
    await dropOn(surface(page), [photo('Quer.jpg', 4000, 3000), { name: 'Hoch.png', type: 'image/png', width: 1200, height: 1800 }, photo('Breit.jpg', 3000, 1000)], at);
    await expect(imageCards(page)).toHaveCount(3, { timeout: 45_000 });
    await expect(placeholders(page)).toHaveCount(0);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const row = expectHandover(await stopFrames(page), 3);
    // a row: tops aligned, gaps alike, its middle at the pointer
    expect(Math.max(...row.map((r) => r.y)) - Math.min(...row.map((r) => r.y))).toBeLessThanOrEqual(PX);
    const gaps = [row[1].x - (row[0].x + row[0].w), row[2].x - (row[1].x + row[1].w)];
    expect(Math.abs(gaps[0] - gaps[1])).toBeLessThanOrEqual(PX);
    expect(Math.abs((row[0].x + row[2].x + row[2].w) / 2 - at.x), 'the row mid at the pointer').toBeLessThanOrEqual(NEAR);
    const tallest = Math.max(...row.map((r) => r.h));
    expect(Math.abs(row[0].y + tallest / 2 - at.y)).toBeLessThanOrEqual(NEAR);
    await expect(toast(page)).toContainText('3 Bilder auf die Pinnwand gelegt');
    await surface(page).focus();
    await page.keyboard.press('Control+z');
    await expect(imageCards(page), 'one entry takes all three').toHaveCount(0);
  });

  test('(e) refused files: an SVG and a file over 30 MB get no placeholder and no card, the toast as before; an unreadable HEIC shows a quiet surface until its toast', async ({ page }) => {
    await openPinboard(page);
    const at = await freePoint(page);
    await recordFrames(page);
    await dropOn(surface(page), [{ name: 'Logo.svg', type: 'image/svg+xml', svg: true }], at);
    await expect(toast(page)).toContainText('SVG-Bilder werden noch nicht unterstützt');
    await dropOn(surface(page), [{ name: 'Riesig.jpg', type: 'image/jpeg', raw: 31_000_000 }], at);
    await expect(toast(page)).toContainText('Bild zu groß (höchstens 30 MB)');
    let frames = await stopFrames(page);
    expect(frames.some((f) => f.ph.length > 0), 'no placeholder for a file refused before decoding').toBe(false);
    await expect(imageCards(page)).toHaveCount(0);
    // a HEIC the browser cannot decode beside a photo: a quiet surface (no picture) in its place, gone with its toast
    await recordFrames(page);
    await dropOn(surface(page), [{ name: 'Urlaub.heic', type: 'image/heic', raw: 4000 }, photo('Strand.jpg', 3000, 2000)], at);
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    await expect(toast(page)).toContainText('Bild konnte nicht gelesen werden');
    await expect(placeholders(page)).toHaveCount(0);
    frames = await stopFrames(page);
    const both = frames.find((f) => f.ph.length === 2);
    expect(both, 'both placeholders stood').toBeTruthy();
    const quiet = both!.ph.find((p) => p.kind === 'leer')!;
    expect(quiet.img, 'the quiet surface has no picture').toBeNull();
    const z = (await camera(page)).zoom;
    expect(Math.abs(quiet.w - 320 * z), '320 wide at the zoom').toBeLessThanOrEqual(PX);
    expect(Math.abs(quiet.h - 240 * z), '240 high at the zoom').toBeLessThanOrEqual(PX);
  });

  test('(f) a pasted text that only names a picture file makes no note but a hint; another text a note as before', async ({ page }) => {
    await openPinboard(page);
    const at = await freePoint(page);
    await page.mouse.move(at.x, at.y);
    const before = (await cardIds(page)).length;
    await paste(page, [], 'C:\\Users\\x\\Bilder\\Foto.jpg');
    await expect(toast(page)).toContainText('Kopierte Dateien kommen im Browser nicht an – zieh das Bild hinein');
    expect((await cardIds(page)).length, 'no note').toBe(before);
    await paste(page, [], 'Einkauf am Samstag');
    await expect.poll(async () => (await cardIds(page)).length, { message: 'a note as before' }).toBe(before + 1);
  });

  test('(h) a drag out of a web page: a file with its address and HTML becomes an image card; address and HTML without a file do nothing', async ({ page }) => {
    await openPinboard(page);
    const at = await freePoint(page);
    const url = page.url();
    const web = { 'text/uri-list': 'https://example.com/bild.jpg', 'text/html': '<img src="https://example.com/bild.jpg">' };
    const bare = await dropOn(surface(page), [], at, { data: web });
    expect(bare, 'nothing takes a bare link: „nicht erlaubt“').toEqual({ prevented: true, effect: 'none' });
    await expect(placeholders(page)).toHaveCount(0);
    expect(page.url()).toBe(url);
    const withFile = await dropOn(surface(page), [photo('Netz.jpg', 1600, 1000)], at, { data: web });
    expect(withFile).toEqual({ prevented: true, effect: 'copy' });
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    expect(page.url()).toBe(url);
  });
});

test.describe('r13-g15: Bild in das Schreibfeld einer Karte (Maus 1440)', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('(d) an image dropped on the field of a note being written goes into its text only, never also as an image card', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await card(page, NOTE).click({ position: { x: 20, y: 12 } });
    await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('Enter');
    await expect(writeField(page)).toBeFocused();
    const before = await cardIds(page);
    await dropOn(writeField(page), [photo('Hafen.jpg', 1600, 1200)]);
    // the link arrives in the text
    await expect.poll(async () => await fieldValue(writeField(page)), { timeout: 20_000 }).toMatch(LINK);
    // and no image card besides (the media are made first, then a card would be placed: a moment for it to come)
    await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
    const after = await cardIds(page);
    expect(after.filter((id) => id.includes('~asset~')), 'no image card').toEqual([]);
    expect(after.length, 'the number of cards stays').toBe(before.length);
    await expect(placeholders(page)).toHaveCount(0);
  });
});

test.describe('r13-g15: Fenster-Wächter für Dateien und Links ohne Abnehmer (Maus 1440)', { tag: ['@desktop', '@pinnwand'] }, () => {
  const LINK_DATA = { 'text/uri-list': 'https://example.com/g15', 'text/plain': 'https://example.com/g15' };
  const turnedAway = { prevented: true, effect: 'none', dropPrevented: true };

  test('(g) files and links that nothing takes are „nicht erlaubt“ over the topbar, the open panel and the week board; the surface and a writing field still take files', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    // the topbar
    expect(await dragOverOutcome(bar(page), { files: true })).toEqual(turnedAway);
    expect(await dragOverOutcome(bar(page), { data: { 'text/uri-list': 'https://example.com/g15' } })).toEqual(turnedAway);
    // the surface takes files (these 64 bytes are no picture: refused with its toast, no card)
    expect((await dragOverOutcome(surface(page), { files: true })).effect).toBe('copy');
    // the open panel outside its fields
    await card(page, NOTE).click({ position: { x: 20, y: 12 } });
    await page.keyboard.press('i');
    await expect(overlay(page)).toBeVisible();
    expect(await dragOverOutcome(overlay(page), { files: true })).toEqual(turnedAway);
    expect(await dragOverOutcome(overlay(page), { data: LINK_DATA })).toEqual(turnedAway);
    await page.keyboard.press('Escape');
    // a writing field takes files itself
    await card(page, NOTE).click({ position: { x: 20, y: 12 } });
    await page.keyboard.press('Enter');
    await expect(writeField(page)).toBeFocused();
    const field = await dragOverOutcome(writeField(page), { files: true });
    expect(field.prevented && field.effect).toBe('copy');
    await page.keyboard.press('Escape');
    // the week board
    await gotoReady(page, '/');
    const board = page.locator(`${SCENE}`).first();
    expect(await dragOverOutcome(board, { files: true })).toEqual(turnedAway);
    expect(await dragOverOutcome(board, { data: LINK_DATA })).toEqual(turnedAway);
    expect(new URL(page.url()).pathname).toBe('/');
  });

  // The title field ends its editing when the pointer presses elsewhere – a real drag would start outside it (and Chrome starts no
  // drag from a press that keeps the focus): there the guard is checked with the events of a link drag (it stays the browser's),
  // the text's arrival in a field with Chrome's own drag and drop on the search field.
  test("(g) a link over the details title field stays the browser's, a real link drag onto the search field arrives there; a file on the title field is caught", async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await card(page, NOTE).click({ position: { x: 20, y: 12 } });
    await page.keyboard.press('i');
    await expect(overlay(page)).toBeVisible();
    await overlay(page)
      .getByRole('button', { name: /^Titel ändern/ })
      .click();
    const title = overlay(page).getByRole('textbox', { name: 'Titel', exact: true });
    await expect(title).toBeFocused();
    // a file on the title field: caught („nicht erlaubt“), nothing leaves the app, the title stays
    const value = await title.inputValue();
    expect(await dragOverOutcome(title, { files: true })).toEqual(turnedAway);
    await expect(title).toHaveValue(value);
    // a link over it: neither its dragover nor its drop is taken – the browser puts it into the field as before
    expect(await dragOverOutcome(title, { data: LINK_DATA })).toEqual({ prevented: false, effect: 'none', dropPrevented: false });
    await page.keyboard.press('Escape');
    // the search field of „Editor & Dateien“
    await page.goto('/dateien');
    const search = page.getByRole('textbox', { name: 'Dokumente durchsuchen' }).first();
    await expect(search).toBeVisible({ timeout: 60_000 });
    await linkDrag(page, search);
    await expect(search).toHaveValue(/https:\/\/example\.com\/g15/);
    expect(await lastDropPrevented(page)).toBe(false);
    expect(new URL(page.url()).pathname).toBe('/dateien');
  });
});

test.describe('r13-g15: Render-Probe der Platzhalter-Ebene (Maus 1440)', { tag: ['@desktop', '@pinnwand', '@messung'] }, () => {
  test('the placeholder layer renders once when they come and once when they go; a wheel pan with a standing placeholder renders it 0 times (counter case: the coming)', async ({ page }) => {
    await installRenderCounter(page, ['CanvasImagePlaceholders']);
    await openPinboard(page);
    const at = await freePoint(page);
    // one picture: the coming and the going
    expect(await startRenderCount(page)).toBe(1);
    await dropOn(surface(page), [photo('Eins.jpg')], at);
    await expect(imageCards(page)).toHaveCount(1, { timeout: 30_000 });
    await expect(placeholders(page)).toHaveCount(0);
    expect((await readRenderCount(page)).CanvasImagePlaceholders, 'one render coming, one going').toBe(2);
    // three large pictures (other sizes: other media) stand a while – the processing slowed down (CPU 8×) so they stand through
    // the pan (the counts are no times): the coming counted, then a wheel pan while they stand
    const cdp = await page.context().newCDPSession(page);
    await page.mouse.move(at.x - 400, at.y - 200);
    await startRenderCount(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });
    await dropOn(surface(page), [photo('A.jpg', 6000, 4000), photo('B.jpg', 6000, 3900), photo('C.jpg', 4500, 6000)], at);
    await expect(placeholders(page)).toHaveCount(3, { timeout: 30_000 });
    const coming = (await readRenderCount(page)).CanvasImagePlaceholders;
    expect(coming, 'counter case: the coming renders').toBeGreaterThanOrEqual(1);
    await startRenderCount(page);
    const cam0 = await camera(page);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(60, 40);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const panned = await readRenderCount(page);
    const standing = await placeholders(page).count();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    expect(standing, 'the placeholders still stood during the pan').toBe(3);
    expect(await camera(page), 'the pan ran').not.toEqual(cam0);
    expect(panned.CanvasImagePlaceholders, 'no render of the layer per pan frame').toBe(0);
    await expect(imageCards(page)).toHaveCount(4, { timeout: 45_000 });
  });
});

/** The rectangle of a card element as a Box. */
async function boxOfCard(l: Locator): Promise<Box> {
  const b = await boxOf(l);
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** A real drag (Chrome's own drag and drop) of a link placed on the page onto a field; the drop's defaultPrevented is noted. */
async function linkDrag(page: Page, target: Locator): Promise<void> {
  await page.evaluate(() => {
    document.getElementById('g15-link')?.remove();
    const a = document.createElement('a');
    a.id = 'g15-link';
    a.href = 'https://example.com/g15';
    a.textContent = 'Beispiel-Link';
    Object.assign(a.style, { position: 'fixed', left: '640px', top: '6px', zIndex: '2147483647', background: 'white', padding: '4px' });
    document.body.appendChild(a);
    const w = window as unknown as { __g15drop?: boolean | null };
    w.__g15drop = null;
    window.addEventListener('drop', (e) => (w.__g15drop = e.defaultPrevented), { once: true });
  });
  await page.locator('#g15-link').dragTo(target);
}

const lastDropPrevented = (page: Page) => page.evaluate(() => (window as unknown as { __g15drop?: boolean | null }).__g15drop ?? null);
