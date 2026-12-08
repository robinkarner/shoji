// Paket r13-g4 – die aktuelle Woche dunkler statt im Akzentton (Auftrag runde13-gestaltung, Paket G4; Robin V419, N098: „farbe
// akutelle woche in wocheboard bitte nicht orangeton sonder etwas dunkler als zukünftige wochen“). Board am Desktop (1440 × 900,
// Maus), hell und dunkel (Theme „Auto“ folgt colorScheme). Szene: die erste Spalte als „Wochentage“ Mo–So, damit jede Zeile Fächer
// (Mulden) trägt.
// - In Ruhe: in KW 41 sind Bahn der Zelle, Tisch (KW-Spalte), Mulde und die Fuge über und unter dem Band genau die Token
//   laneCurrent, groundCurrent, slotFillCurrent und borderCurrent (aus src/ui/theme/tokens.ts gelesen, nicht abgeschrieben); in
//   KW 42 lane, ground, slotFill und border. Jede Fläche des Bandes ist dunkler als ihr Gegenstück in KW 42 und neutral (Rot−Blau
//   und Rot−Grün höchstens 1 über dem Gegenstück – kein Akzentton); die Fuge nie heller, in Lite eine Stufe dunkler (Deep = border).
//   Überholt durch r14-wt (E37, Robin N267, N271; L-78): die Fuge ist in jeder Woche dieselbe Linie weekLine (2 px).
// - Der Punkt „Heute“ neben „KW 41“ bleibt im Akzent (G4-E4).
// - Seitwärts gescrollt (acht Spalten): die gefrorene KW-Scheibe der KW 41 trägt denselben Tisch-Ton und die Fuge des Bandes.
// Beide Fälle legen ein Bild von KW 40 bis 42 (KW-Spalte und zwei Spalten) in ihren Ausgabeordner – Beleg für den Nachweis.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W40 = '2026-W40';
const W41 = '2026-W41';
const W42 = '2026-W42';
/** Eight columns (seed.ts), three cards per cell: the board scrolls sideways at 1440 (r12s/p11). */
const EIGHT = '/?seed=42&cols=8&perCell=3';

type ThemeName = 'deep' | 'lite';
const BAND = ['laneCurrent', 'groundCurrent', 'slotFillCurrent', 'borderCurrent', 'lane', 'ground', 'slotFill', 'border', 'accent', 'weekLine'] as const;
type BandToken = (typeof BAND)[number];

/**
 * The palette's values, read from the source of src/ui/theme/tokens.ts (the module itself needs react-native): each token stands
 * once per theme in `PALETTES`, Deep first, then Lite.
 */
function paletteTokens(): Record<ThemeName, Record<BandToken, string>> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const deepAt = body.indexOf('deep: {');
  const liteAt = body.indexOf('lite: {');
  expect(deepAt, 'PALETTES: Deep first').toBeGreaterThan(0);
  expect(liteAt, 'PALETTES: then Lite').toBeGreaterThan(deepAt);
  const out = { deep: {}, lite: {} } as Record<ThemeName, Record<BandToken, string>>;
  for (const name of BAND) {
    const hits = [...body.matchAll(new RegExp(`\\n\\s*${name}: '(#[0-9a-f]{6})'`, 'g'))];
    expect(hits, `${name}: one value per theme`).toHaveLength(2);
    for (const hit of hits) out[hit.index! < liteAt ? 'deep' : 'lite'][name] = hit[1];
  }
  return out;
}
const TOKENS = paletteTokens();

/** `rgb(r, g, b)` / `rgba(r, g, b, a)` → hex and alpha (0 = transparent). */
function rgb(css: string): { hex: string; alpha: number } {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`no colour: ${css}`);
  const [r, g, b, a] = m[1].split(',').map((v) => Number(v.trim()));
  return { hex: '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), alpha: a === undefined ? 1 : a };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Warmth of a tone in 8 bit: red − blue and red − green (the accent pulls both up). */
function warmth(hex: string): { rb: number; rg: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return { rb: r - b, rg: r - g };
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

async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

/** The board's first column as „Wochentage“ Mo–So (as r13-u9): every row carries compartments. Returns that column's id. */
async function weekdaysScene(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const col = (await page.locator(`${SCENE} [data-colhead]`).first().getAttribute('data-colhead')) ?? '';
  expect(col, 'a first column').not.toBe('');
  const stored = (await readStore<{ id: string }>(page, 'columns')).find((c) => c.id === col)!;
  const slots = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ id: `wd-${wd}`, label: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wd - 1], weekday: wd }));
  await putRecords(page, 'columns', [{ ...stored, slots, slotMode: 'weekdays' }]);
  await gotoReady(page, '/');
  return col;
}

/** How far below the board's top edge the current week starts while the case reads its colours: KW 40's foot stays in view. */
const BAND_TOP = 240;
/** The picture's width: the KW column and the first two columns at 1440. */
const PICTURE_W = 780;

/**
 * A picture of KW 40 to 42 – the foot of KW 40, the whole current week, the head of KW 42; the KW column and the first two columns –
 * into the case's output folder (Nachweis). Taken in a viewport 2400 px tall (the rows with compartments are taller than 900 px),
 * then back to the case's own size; the current week stays BAND_TOP below the board's top edge, so KW 40 to 42 are mounted and the
 * pointer rests on the KW column's foot (no hover on a card or a field).
 */
async function pictureOfBand(page: Page, name: string): Promise<void> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 2400 });
  await page.waitForTimeout(400);
  await page.evaluate(
    ({ scene, week, below }) => {
      const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${week}"]`)!;
      let area = row.parentElement;
      while (area && !/(auto|scroll)/.test(getComputedStyle(area).overflowY)) area = area.parentElement;
      area!.scrollTop += row.getBoundingClientRect().top - area!.getBoundingClientRect().top - below;
    },
    { scene: SCENE, week: W41, below: BAND_TOP },
  );
  await page.mouse.move(8, size.height - 8);
  await page.waitForTimeout(700);
  const box = await page.evaluate(
    ({ scene, weeks, width }) => {
      const [past, now, next] = weeks.map((w) => document.querySelector(`${scene} [data-boardweek="${w}"]`)!.getBoundingClientRect());
      const top = Math.max(past.top, now.top - 180);
      const bottom = Math.min(innerHeight, next.top + 220);
      return { x: 0, y: top, width: Math.min(innerWidth, width), height: Math.max(1, bottom - top) };
    },
    { scene: SCENE, weeks: [W40, W41, W42], width: PICTURE_W },
  );
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), clip: box, animations: 'disabled' });
  await page.setViewportSize(size);
  await page.waitForTimeout(500);
}

interface WeekStyles {
  cell: string;
  table: string;
  hollow: string;
  joint: string | null;
  dot: string | null;
}

/** Computed colours of one row: its first cell, its table (TableTap), its first compartment, its joint and the today dot. */
async function weekStyles(page: Page, week: string, col: string): Promise<WeekStyles> {
  return page.evaluate(
    ({ scene, week, col }) => {
      const r = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${week}"]`)!;
      const cell = r.querySelector<HTMLElement>('[data-boardcell]')!;
      // the table view (TableTap) – on the web the gesture detector wraps it in a static element
      let table = r.firstElementChild as HTMLElement;
      while (table && getComputedStyle(table).position !== 'absolute') table = table.firstElementChild as HTMLElement;
      const hollow = r.querySelector<HTMLElement>(`[data-slotframe^="${week}/${col}/"]:not([data-slottoday])`)!;
      // the joint: a direct child of the row, filled (r14-wt: marked `data-weekjoint`, 2 px)
      const joint = r.querySelector<HTMLElement>(':scope > [data-weekjoint]');
      const dot = r.querySelector<HTMLElement>('[aria-label="Heute"]');
      return {
        cell: getComputedStyle(cell).backgroundColor,
        table: getComputedStyle(table).backgroundColor,
        hollow: getComputedStyle(hollow).backgroundColor,
        joint: joint ? getComputedStyle(joint).backgroundColor : null,
        dot: dot ? getComputedStyle(dot).backgroundColor : null,
      };
    },
    { scene: SCENE, week, col },
  );
}

/** The lane strip under the cells (a future cell is transparent over it) and the scroll area's ground (a future table). */
async function boardGrounds(page: Page): Promise<{ lane: string; ground: string }> {
  return page.evaluate((scene) => {
    const lane = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!;
    let n = lane.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return { lane: getComputedStyle(lane).backgroundColor, ground: getComputedStyle(n!).backgroundColor };
  }, SCENE);
}

/** The band's surface is darker than its future counterpart and neutral – red−blue and red−green at most 1 above it. */
function expectDarkerNeutral(band: string, future: string, what: string): void {
  expect(luminance(band), `${what}: ${band} darker than ${future}`).toBeLessThan(luminance(future));
  const [b, f] = [warmth(band), warmth(future)];
  expect(b.rb, `${what}: red−blue ${b.rb} vs ${f.rb} – no accent tone`).toBeLessThanOrEqual(f.rb + 1);
  expect(b.rg, `${what}: red−green ${b.rg} vs ${f.rg} – no accent tone`).toBeLessThanOrEqual(f.rg + 1);
}

for (const scheme of ['light', 'dark'] as const) {
  const theme: ThemeName = scheme === 'light' ? 'lite' : 'deep';
  const t = TOKENS[theme];

  test.describe(`r13-g4 current week a step darker, no accent tone (${scheme})`, { tag: ['@desktop', '@board'] }, () => {
    test.use({ colorScheme: scheme });

    test(`${scheme}: KW 41's lane, table, hollow and joint are the band's tokens, darker and neutral against KW 42; the today dot stays in the accent`, async ({ page }) => {
      const col = await weekdaysScene(page);
      await pictureOfBand(page, `kw40-42-${scheme}`);
      const grounds = await boardGrounds(page);
      const now = await weekStyles(page, W41, col);
      const next = await weekStyles(page, W42, col);
      const past = await weekStyles(page, W40, col);

      // KW 41: exactly the band's tokens
      expect(rgb(now.cell).alpha, 'the current cell paints the band').toBe(1);
      expect(rgb(now.cell).hex, 'lane of the band').toBe(t.laneCurrent);
      expect(rgb(now.table).hex, 'table (KW column) of the band').toBe(t.groundCurrent);
      expect(rgb(now.hollow).hex, 'hollow of the band').toBe(t.slotFillCurrent);
      // r14-wt (E37, Robin N267, N271; L-78 – before: borderCurrent above and below the band, border elsewhere): one line for
      // every week, weekLine
      expect(now.joint, 'a joint at the band\'s foot').not.toBeNull();
      expect(rgb(now.joint!).hex, 'joint below the band').toBe(t.weekLine);
      expect(past.joint, 'a joint at the foot of the last past week').not.toBeNull();
      expect(rgb(past.joint!).hex, 'joint above the band').toBe(t.weekLine);

      // KW 42: the future's own tones – the cell and the table transparent over the lane strip and the board's ground
      expect(rgb(next.cell).alpha, 'a future cell is transparent over the lane').toBe(0);
      expect(rgb(next.table).alpha, 'a future table is the board\'s ground').toBe(0);
      const lane = rgb(grounds.lane).hex;
      const ground = rgb(grounds.ground).hex;
      expect(lane, 'lane strip').toBe(t.lane);
      expect(ground, 'board ground').toBe(t.ground);
      expect(rgb(next.hollow).hex, 'future hollow').toBe(t.slotFill);
      expect(next.joint, 'a joint at the foot of KW 42').not.toBeNull();
      expect(rgb(next.joint!).hex, 'future joint').toBe(t.weekLine);

      // darker, neutral – no accent left in the band (V419, G4-E1/E2)
      expectDarkerNeutral(rgb(now.cell).hex, lane, 'lane');
      expectDarkerNeutral(rgb(now.table).hex, ground, 'table');
      expectDarkerNeutral(rgb(now.hollow).hex, rgb(next.hollow).hex, 'hollow');
      // the joint: the same line as the future's (r14-wt, L-78 – before: never lighter, in Lite a step darker than border)
      expect(rgb(now.joint!).hex, 'joint as in KW 42').toBe(rgb(next.joint!).hex);

      // the today dot stays the day's mark in the accent (G4-E4); no other week has one
      expect(now.dot, 'KW 41 carries the today dot').not.toBeNull();
      expect(rgb(now.dot!).hex, 'today dot in the accent').toBe(t.accent);
      expect(next.dot, 'KW 42 has no today dot').toBeNull();
    });

    test(`${scheme}: scrolled sideways, the frozen KW pane of KW 41 keeps the band's table tone and joint`, async ({ page }) => {
      await gotoReady(page, EIGHT);
      // sideways as the scroll bar does (the DOM's scroll, not RN-Web's scrollTo), then let the pane freeze
      const maxLeft = await page.evaluate((scene) => {
        let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
        while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
        n!.scroll({ left: 150, behavior: 'auto' });
        return n!.scrollWidth - n!.clientWidth;
      }, SCENE);
      expect(maxLeft, 'eight columns scroll sideways at 1440').toBeGreaterThan(100);
      await expect(page.locator(`${SCENE} [data-boardweek="${W41}"] [data-kwpane]`)).toHaveCount(1);
      await pictureOfBand(page, `kw40-42-seitwaerts-${scheme}`);
      const panes = await page.evaluate(
        ({ scene, weeks }) =>
          weeks.map((w) => {
            const pane = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${w}"] [data-kwpane]`)!;
            const cs = getComputedStyle(pane);
            return { bg: cs.backgroundColor, edge: cs.borderBottomColor, edgeW: cs.borderBottomWidth };
          }),
        { scene: SCENE, weeks: [W41, W42] },
      );
      const [now, next] = panes;
      expect(rgb(now.bg).hex, 'frozen pane of KW 41: the band\'s table').toBe(t.groundCurrent);
      expect(rgb(next.bg).hex, 'frozen pane of KW 42: the ground').toBe(t.ground);
      // r14-wt (E37; L-78 – before: 1 px in borderCurrent)
      expect(now.edgeW, 'the pane carries the joint').toBe('2px');
      expect(rgb(now.edge).hex, 'its joint below the band').toBe(t.weekLine);
      expectDarkerNeutral(rgb(now.bg).hex, rgb(next.bg).hex, 'frozen table');
    });
  });
}
