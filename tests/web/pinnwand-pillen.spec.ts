// Pinnwand: Pillen rechts und unten, größere Höchstbreite (Auftrag runde14-1.0.2-teil-c Paket PW, E27, E28; Robin N214 „Diese
// schönen Verzugssymbole, jeweils rechts und unten, waren eigentlich ganz schön … aber die Breite, die maximale, wieso?“, N237).
// Geprüft (Abnahme (c) bis (e)):
// - desktop: die gewählte Notiz ohne Verbindung trägt ihre Pillen mittig rechts und unten auf dem Ring, keinen Eckgriff; endet an
//   ihrer rechten Kante ein Pfeil, steht die rechte Pille neben der freien Mitte (± 16, 4 dahinter) und die Pfeilspitze bleibt
//   treffbar; ein Zug an der rechten Pille ändert die Breite, an der unteren die Höhe – je ein Rückgängig-Eintrag „Kartengröße
//   geändert“.
// - desktop (Höchstbreite, Zustand über den Testweg `window.__appSyncWidth` mit ?hud=1): Sync-Ziel und ein aktives Gerät „1.0.0“ →
//   eine Element-Karte bleibt beim Ziehen bei 480 stehen; die Bedingung gilt → sie folgt über 640 hinaus; ohne Sync-Ziel ebenso; ein
//   Import mit einer Notiz 1200 breit gelingt, und Ziehen an ihr klemmt bei der heutigen Grenze nicht unter 1200.
// - ipad: Pillen nur an der gewählten Karte, das Band 44 px (expectTouchZiel), auch das rechte Band einer einzeiligen Notiz (über
//   das Eckquadrat, R14-PW-B3); bei 1180 × 820 (Zoom 84 %) an der kurzen rechten Kante einer einzeiligen Notiz mit Pfeil keine
//   Pille, das Band zieht. Element-Karte bei 820 hoch und 1180 quer: ein Fingerzug aus der Mitte der rechten Pille dehnt sie, ein
//   Tipp auf den Haken-Kreis hakt ab (Nachbesserung R14-PW-B1, -G1).
// - mobile: nach „Größe ändern“ die Pillen, das Band 44 px.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, mouseDrag, openCanvasAt, type Point, test, touchDrag } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const pill = (page: Page, id: string, which: 'width' | 'height'): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="${which}"]`);
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const undoButton = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });
const chosenEdge = (page: Page) => page.locator(`${SCENE} [data-canvasedges] g[data-edge][data-edgechosen="1"]`);

interface Rect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
interface StoredCard {
  id: string;
  kind: string;
  width: number;
  height?: number;
  updatedAt: number;
}

async function readStore<T>(page: Page, name: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as T[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}
const stored = async (page: Page, id: string) => (await readStore<StoredCard>(page, 'canvas_cards')).find((c) => c.id === id);
const rects = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { rects(): Rect[] } }).__appCanvas.rects());

/** Lets the app settle: the fonts and two frames. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/**
 * The default pinboard at a camera; with the mouse the measurement on (`?hud=1`: the test way of the sync store) – at the touch
 * without it (its panel took the first tap).
 */
async function open(page: Page, cam = { x: 0, y: -40, zoom: 1 }): Promise<void> {
  const touch = !!test.info().project.use.hasTouch;
  await page.goto(touch ? '/pinnwand' : '/pinnwand?hud=1');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  await openCanvasAt(page, cam, (page.viewportSize()?.width ?? 1440) < 768 ? 2 : 8);
  await settle(page);
}

/** One finger's tap over CDP (as the other pinboard specs: Playwright's tap did not choose a card here). */
async function fingerTap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The pinboard again with the card `id` at 240 / 200 screen px from the top-left (room to pull to the right), at `zoom`. */
async function openAround(page: Page, id: string, zoom: number): Promise<void> {
  const r = (await rects(page)).find((x) => x.id === id)!;
  await open(page, { x: r.x - 240 / zoom, y: r.y - 200 / zoom, zoom });
}

/** A click or tap on a card's upper part, in the middle across (never its checkbox, its „⋯“, its pills or the islands at the left). */
async function choose(page: Page, id: string, touch = false): Promise<void> {
  const b = await boxOf(card(page, id));
  const vp = page.viewportSize()!;
  const y = b.y + Math.min(14, b.height / 2);
  // the first point along its upper part where the card itself is on top (a card pulled wide lies under its neighbours)
  const xs = [0.5, 0.25, 0.1, 0.75].map((f) => Math.max(8, Math.min(vp.width - 8, b.x + b.width * f)));
  const hit = await page.evaluate(({ xs, y, id }) => xs.find((x) => document.elementFromPoint(x, y)?.closest('[data-canvascard]')?.getAttribute('data-canvascard') === id), { xs, y, id });
  const at = { x: hit ?? xs[0], y };
  if (touch) await fingerTap(page, at);
  else await page.mouse.click(at.x, at.y);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
}

/**
 * Two note or document cards side by side in view (left, right) on about one row – their facing sides are the left's right and the
 * right's left; the left one from `leastHeight` (room for a pill beside the middle) up to `mostHeight` world units high.
 */
async function notePair(page: Page, leastHeight = 0, mostHeight = Number.POSITIVE_INFINITY): Promise<{ left: string; right: string }> {
  const vp = page.viewportSize()!;
  const shown = await page.locator(`${SCENE} [data-canvascard][data-cardkind="note"], ${SCENE} [data-canvascard][data-cardkind="document"]`).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.canvascard!));
  const all = (await rects(page)).filter((r) => shown.includes(r.id));
  for (const a of all) {
    for (const b of all) {
      if (a.id === b.id || a.height < leastHeight || a.height > mostHeight || b.x < a.x + a.width + 40 || Math.abs(b.y + b.height / 2 - (a.y + a.height / 2)) > Math.max(a.height, b.height) / 2) continue;
      const ba = await boxOf(card(page, a.id));
      const bb = await boxOf(card(page, b.id));
      // below the islands at the top (the picker of the pinboards reaches to about 120 px)
      if (ba.x > 8 && bb.x + bb.width < vp.width - 60 && ba.y > 135 && bb.y > 135 && bb.y + bb.height < vp.height - 120) return { left: a.id, right: b.id };
    }
  }
  throw new Error('kein Notizpaar nebeneinander im Bild');
}

/** „⋯ › Verbinden mit …“ from `from`, then a press on `to`: one connection (its head at `to`). */
async function connect(page: Page, from: string, to: string, touch = false): Promise<void> {
  await choose(page, from, touch);
  const more = page.locator(`${SCENE} [data-cardmenu="${from}"]`).getByRole('button', { name: 'Kartenmenü' });
  if (touch) await more.tap();
  else await more.click();
  const row = page.getByRole('menuitem', { name: 'Verbinden mit …' });
  if (touch) await row.tap();
  else await row.click();
  await expect(page.locator('[data-connecthint]')).toBeVisible();
  const t = await boxOf(card(page, to));
  if (touch) await fingerTap(page, { x: t.x + 20, y: t.y + Math.min(14, t.height / 2) });
  else await page.mouse.click(t.x + 20, t.y + Math.min(14, t.height / 2));
  await expect(page.locator('[data-connecthint]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
}

/** The sync store put where a run with these device files leaves it (src/ui/canvas/cardWidthLimit.ts); returns whether it writes wide. */
async function syncWidth(page: Page, state: { folderName: string | null; versions?: string[] }): Promise<boolean> {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appSyncWidth?: unknown }).__appSyncWidth)).toBe('object');
  return page.evaluate((s) => {
    const w = (window as unknown as { __appSyncWidth: { set(v: object): void; wide(): boolean } }).__appSyncWidth;
    w.set({ folderName: s.folderName, devices: (s.versions ?? []).map((appVersion, i) => ({ deviceId: `dev-${i}`, appVersion, lastSyncAt: new Date().toISOString() })), unreadable: [] });
    return w.wide();
  }, state);
}

/** Pulls a card's right pill by `dx` screen px (the mouse); the press lies on the pill, its band under it takes it. */
async function pullRight(page: Page, id: string, dx: number): Promise<void> {
  const g = centre(await boxOf(pill(page, id, 'width')));
  await mouseDrag(page, g, { x: g.x + dx, y: g.y }, { steps: Math.max(8, Math.round(Math.abs(dx) / 20)) });
}

test.describe('Pinnwand-Pillen (E27) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('gewählte Notiz: Pillen mittig rechts und unten, kein Eckgriff; mit Pfeil rechts neben der Mitte, die Spitze treffbar; Ziehen ändert Breite und Höhe, je ein Rückgängig', async ({ page }) => {
    await open(page);
    const { left, right } = await notePair(page, 90);
    await choose(page, left);
    const b = await boxOf(card(page, left));
    await expect(page.locator(`${SCENE} [data-cardcontrols="${left}"] [data-grip="corner"]`), 'kein Eckgriff').toHaveCount(0);
    const r = await boxOf(pill(page, left, 'width'));
    const u = await boxOf(pill(page, left, 'height'));
    expect([Math.round(r.width), Math.round(r.height)], 'rechts 6 × 24').toEqual([6, 24]);
    expect([Math.round(u.width), Math.round(u.height)], 'unten 24 × 6').toEqual([24, 6]);
    expect(Math.abs(centre(r).x - (b.x + b.width + 2)), 'rechts auf der Mittellinie des Rings').toBeLessThanOrEqual(1);
    expect(Math.abs(centre(r).y - (b.y + b.height / 2)), 'rechts mittig').toBeLessThanOrEqual(1);
    expect(Math.abs(centre(u).y - (b.y + b.height + 2)), 'unten auf der Mittellinie des Rings').toBeLessThanOrEqual(1);
    expect(Math.abs(centre(u).x - (b.x + b.width / 2)), 'unten mittig').toBeLessThanOrEqual(1);
    // the mouse on the band: the pill 32 long about its middle (CSS; the pill is the band piece's child)
    const band = await boxOf(page.locator(`${SCENE} [data-cardcontrols="${left}"] [data-grip="width"]`));
    await page.mouse.move(band.x + band.width / 2, b.y + 4);
    await expect.poll(async () => Math.round((await boxOf(pill(page, left, 'width'))).height)).toBe(32);
    expect(Math.abs(centre(await boxOf(pill(page, left, 'width'))).y - (b.y + b.height / 2)), 'um seine Mitte').toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    // a connection from the right note ends at the left note's right edge (its head there)
    await connect(page, right, left);
    await choose(page, left);
    const b2 = await boxOf(card(page, left));
    const r2 = await boxOf(pill(page, left, 'width'));
    const mid = b2.y + b2.height / 2;
    expect(r2.y - mid, 'die Pille beginnt 16 + 4 hinter der Mitte').toBeGreaterThanOrEqual(19.5);
    expect(r2.y + r2.height, `auf dem geraden Teil des Rings (vor dem Bogen der Ecke): Pille ${JSON.stringify(r2)}, Karte ${JSON.stringify(b2)}`).toBeLessThanOrEqual(b2.y + b2.height - 8 + 0.5);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${left}"] [data-grip="width"]`), 'das Band in zwei Stücken um die freie Mitte').toHaveCount(2);
    const u2 = await boxOf(pill(page, left, 'height'));
    expect(Math.abs(centre(u2).x - (b2.x + b2.width / 2)), 'unten ohne Pfeil weiter mittig').toBeLessThanOrEqual(1);
    // the head stays hittable: a click just outside the free middle chooses the connection, no grip pulls
    const w0 = (await stored(page, left))!.width;
    await page.mouse.click(b2.x + b2.width + 10, mid);
    await expect(chosenEdge(page)).toHaveCount(1);
    expect((await stored(page, left))!.width).toBe(w0);
    await page.keyboard.press('Escape');
    // a pull at the right pill: the width, one entry „Kartengröße geändert“
    await choose(page, left);
    await pullRight(page, left, 80);
    await expect.poll(async () => (await stored(page, left))!.width).toBe(Math.round((w0 + 80) / 8) * 8);
    await expect(undoButton(page)).toHaveAccessibleName(/^Rückgängig: Kartengröße geändert/);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, left))!.width).toBe(w0);
    // a pull at the bottom pill: a fixed height, one entry
    const h0 = (await stored(page, left))!.height;
    expect(h0, 'eine Notiz folgt ihrem Text').toBeUndefined();
    const g = centre(await boxOf(pill(page, left, 'height')));
    await mouseDrag(page, g, { x: g.x, y: g.y + 60 }, { steps: 10 });
    await expect.poll(async () => (await stored(page, left))!.height ?? 0).toBeGreaterThan(b2.height + 40);
    await expect(undoButton(page)).toHaveAccessibleName(/^Rückgängig: Kartengröße geändert/);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, left))!.height).toBeUndefined();
  });
});

test.describe('Pinnwand-Höchstbreite (E28) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('Sync-Ziel mit einem aktiven Gerät 1.0.0: ein Element bleibt bei 480; gilt die Bedingung, folgt es über 640 hinaus; ohne Sync-Ziel ebenso', async ({ page }) => {
    await open(page);
    const item = await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard');
    expect(item).toBeTruthy();
    const id = item!;
    await openAround(page, id, 1);
    expect(await syncWidth(page, { folderName: null }), 'ohne Sync-Ziel: breit').toBe(true);
    expect(await syncWidth(page, { folderName: 'Sync-Test', versions: ['1.0.0'] }), 'ein iPad auf 1.0.0').toBe(false);
    await choose(page, id);
    const w0 = (await stored(page, id))!.width;
    await pullRight(page, id, 600);
    await expect.poll(async () => (await stored(page, id))!.width).toBe(480);
    // the pull stood at 480 on the screen too (no jump at the release)
    expect(Math.round((await boxOf(card(page, id))).width)).toBe(480);
    // every device from 1.0.2 on: on past 640
    expect(await syncWidth(page, { folderName: 'Sync-Test', versions: ['1.0.2', '1.0.10'] })).toBe(true);
    await pullRight(page, id, 300);
    await expect.poll(async () => (await stored(page, id))!.width).toBe(784);
    // without a sync target: on as well
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, id))!.width).toBe(w0);
    expect(await syncWidth(page, { folderName: null })).toBe(true);
    await choose(page, id);
    await pullRight(page, id, 600);
    await expect.poll(async () => (await stored(page, id))!.width).toBe(Math.round((w0 + 600) / 8) * 8);
  });

  test('ein Import mit einer Notiz 1200 breit gelingt; bei der heutigen Grenze klemmt Ziehen nicht unter 1200, schmaler geht es', async ({ page }) => {
    await open(page);
    const { left } = await notePair(page);
    const before = (await stored(page, left))!;
    // the import („Zusammenführen“): this device's columns and pinboards, the note card 1200 wide and younger
    const bundle = {
      version: 1,
      exportedAt: Date.now(),
      settings: {},
      columns: await readStore(page, 'columns'),
      timeRanges: await readStore(page, 'time_ranges'),
      items: [],
      documents: [],
      itemDocuments: [],
      canvases: await readStore(page, 'canvases'),
      canvasCards: [{ ...before, width: 1200, updatedAt: before.updatedAt + 60_000 }],
    };
    await page.goto('/settings');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles({ name: 'daten.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle), 'utf8') });
    const block = page.getByTestId('import-summary');
    await expect(block).toBeVisible();
    await block.getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(block).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(async () => (await stored(page, left))!.width).toBe(1200);
    // back on the pinboard with the limit of today (a sync target, an iPad on 1.0.0)
    await open(page);
    await openAround(page, left, 0.5);
    expect(await syncWidth(page, { folderName: 'Sync-Test', versions: ['1.0.0'] })).toBe(false);
    await choose(page, left);
    await pullRight(page, left, 100);
    await page.waitForTimeout(300);
    expect((await stored(page, left))!.width, 'nie schmaler: bleibt 1200').toBe(1200);
    await pullRight(page, left, -100);
    await expect.poll(async () => (await stored(page, left))!.width, 'schmaler, so weit die Hand geht').toBe(1000);
  });
});

test.describe('Pinnwand-Pillen am Touch (E27) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('Pillen nur an der gewählten Karte, das Band 44 px; bei 1180 × 820 (84 %) an der kurzen Kante mit Pfeil keine Pille, das Band zieht', async ({ page }) => {
    await open(page, { x: 0, y: -40, zoom: 0.6 });
    const { left } = await notePair(page);
    await expect(page.locator(`${SCENE} [data-grippill]`), 'in Ruhe keine Pille').toHaveCount(0);
    await choose(page, left, true);
    const pills = page.locator(`${SCENE} [data-grippill]`);
    await expect(pills).toHaveCount(2);
    for (const p of await pills.all()) await expect(p.locator(`xpath=ancestor::*[@data-cardcontrols="${left}"]`)).toHaveCount(1);
    const r = await boxOf(pill(page, left, 'width'));
    expect([Math.round(r.width), Math.round(r.height)], 'am Touch 6 × 28').toEqual([6, 28]);
    await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${left}"] [data-grip="width"]`), 44, { name: 'Band rechts' });
    await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${left}"] [data-grip="height"]`), 44, { name: 'Band unten' });
    // iPad across: 1180 × 820, the start zoom 84 %; a note of one line (48 high: 40 px at 84 %) and a card to its right (facing
    // sides: its right edge), both in view – a connection from that card ends at the note's right edge
    await page.setViewportSize({ width: 1180, height: 820 });
    const all = await rects(page);
    let low = '';
    let to = '';
    for (const a of all.filter((x) => x.height <= 50 && x.id.includes('~doc~note-'))) {
      const b = all.find((x) => x.id !== a.id && x.x - (a.x + a.width) >= 40 && x.x - (a.x + a.width) <= 500 && Math.max(x.y - (a.y + a.height), a.y - (x.y + x.height)) < x.x - (a.x + a.width));
      if (b) {
        low = a.id;
        to = b.id;
        break;
      }
    }
    expect(low, 'eine einzeilige Notiz mit einer Karte rechts davon').not.toBe('');
    const at = all.find((x) => x.id === low)!;
    await open(page, { x: at.x - 120 / 0.84, y: at.y - 240 / 0.84, zoom: 0.84 });
    // R14-PW-B3: the right band of a note of one line (40 px high here) runs on over the square below its corner – 44 long too
    await choose(page, low, true);
    await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${low}"] [data-grip="width"]`), 44, { name: 'Band rechts einer einzeiligen Notiz' });
    await connect(page, to, low, true);
    await choose(page, low, true);
    const shown = await pill(page, low, 'width').evaluate((el) => getComputedStyle(el).opacity);
    expect(shown, 'keine Pille: unter 10 px Platz').toBe('0');
    // the band still pulls (the longer of its two pieces)
    const band = page.locator(`${SCENE} [data-cardcontrols="${low}"] [data-grip="width"]`);
    await expect(band).toHaveCount(2);
    const boxes = await Promise.all((await band.all()).map((p) => boxOf(p)));
    const best = boxes.reduce((a, c) => (c.height > a.height ? c : a));
    const w0 = (await stored(page, low))!.width;
    const from = centre(best);
    await touchDrag(page, from, { x: from.x + 60, y: from.y });
    await expect.poll(async () => (await stored(page, low))!.width).toBeGreaterThan(w0);
  });

  // R14-PW-B1, -G1 (Robin N214 „am iPad auch nicht so optimal“): an element card's circle (W20) stands right beside its right pill.
  // A finger on the pill pulls (the band lies above the circle's hit up to the drawn circle, and Chrome's touch adjustment keeps
  // the press in the band, CanvasSurface ensureCanvasCss); a tap on the circle still ticks.
  for (const vp of [
    { name: '820 hoch', width: 820, height: 1180, zoom: 0.8 },
    { name: '1180 quer', width: 1180, height: 820, zoom: 0.84 },
  ]) {
    test(`Element-Karte (${vp.name}): ein Fingerzug aus der Mitte der rechten Pille dehnt sie, ein Tipp auf den Kreis hakt ab`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await open(page);
      const items = (await readStore<StoredCard>(page, 'canvas_cards')).filter((c) => c.kind === 'item');
      let id = '';
      for (const c of items.slice(0, 6)) {
        await openAround(page, c.id, vp.zoom);
        await choose(page, c.id, true);
        // a task (an appointment shows its sign instead of the circle)
        if ((await page.locator(`${SCENE} [data-cardcontrols="${c.id}"] [role="checkbox"]`).count()) > 0) {
          id = c.id;
          break;
        }
      }
      expect(id, 'eine Element-Karte mit Haken-Kreis').not.toBe('');
      const w0 = (await stored(page, id))!.width;
      const p = centre(await boxOf(pill(page, id, 'width')));
      const b = await boxOf(card(page, id));
      expect(p.x - (b.x + b.width), 'die Pille auf dem Ring, 2 px außen').toBeCloseTo(2, 0);
      await touchDrag(page, p, { x: p.x + 80, y: p.y });
      await expect.poll(async () => (await stored(page, id))!.width, 'der Zug aus der Pillenmitte dehnt die Karte').toBeGreaterThan(w0);
      await expect(undoButton(page)).toHaveAccessibleName(/^Rückgängig: Kartengröße geändert/);
      await undoButton(page).tap();
      await expect.poll(async () => (await stored(page, id))!.width).toBe(w0);
      // a tap on the drawn circle (27 world units in from the right edge, in the middle of the card) ticks it
      await choose(page, id, true);
      const box = page.locator(`${SCENE} [data-cardcontrols="${id}"] [role="checkbox"]`).first();
      const before = await box.getAttribute('aria-checked');
      const c = await boxOf(card(page, id));
      await fingerTap(page, { x: c.x + c.width - 27 * vp.zoom, y: c.y + c.height / 2 });
      await expect(box).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
      expect((await stored(page, id))!.width, 'der Tipp ändert die Breite nicht').toBe(w0);
    });
  }
});

test.describe('Pinnwand-Pillen am Handy (390) @mobile', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('nach „Größe ändern“ die Pillen, das Band 44 px', async ({ page }) => {
    await open(page);
    // an item card's page (its head carries „Kartenmenü“, as in kartenmenue-pinnwand.spec.ts); the pinboard keeps the card in view
    const id = (await readStore<StoredCard>(page, 'canvas_cards')).find((c) => c.kind === 'item')!.id;
    const r = (await rects(page)).find((x) => x.id === id)!;
    await open(page, { x: r.x - 60, y: r.y - 240, zoom: 1 });
    // a tap opens the card's page (the phone), its „Schließen“ goes back to the pinboard
    const b = await boxOf(card(page, id));
    await fingerTap(page, { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) });
    await expect(page).toHaveURL(/\/item\//);
    await page.waitForTimeout(400); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    await page.getByRole('menuitem', { name: 'Größe ändern' }).tap();
    // back on the pinboard (in the app – a reload forgets the mode): the card chosen with its pills
    await page.getByRole('button', { name: /^(Schließen|Zurück)$/ }).filter({ visible: true }).first().tap();
    await expect(pill(page, id, 'width')).toBeVisible();
    await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="width"]`).first(), 44, { name: 'Band rechts' });
  });
});
