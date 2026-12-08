// Heute im Kalender ohne Orangeton (r13-kk2; Auftrag runde13-los-m, Paket KK2; Robin N098 V419 „farbe akutelle woche in
// wocheboard bitte nicht orangeton sonder etwas dunkler als zukünftige wochen“, N110; Durchsicht §0, Abweichung 6: Ja).
// KK2-E1 – today as the board's current week: weekday and number in ink, the number on a quiet disc in the band's table tone
// (groundCurrent) instead of the filled accent circle; today's day column (head, all-day, body) in the band's lane tone
// (laneCurrent); in the range view the gaps between the bands in the band's table tone (groundCurrent) and the bands' edges in
// the band's joint (borderCurrent); the 6-px today dot in the accent beside the weekday, as beside „KW 41“ in the board.
// Abnahme in Zahlen (desktop and phone, light and dark):
// - weekday, number and disc of today ≠ accent, accentInk, accentContrast; the neighbouring day unchanged (lane, muted, no disc);
// - the grid 0 px: the tone column is today's body column (x and width), its bands are the calendar's bands (top and height);
// - painted as said: today's band, gap and hour cell carry the band's tones in the picture, the neighbour its own; the hour lines
//   stay visible over the tone; the now line stays `now`.
// Colours are read from src/ui/theme/tokens.ts (the module itself needs react-native), never copied. Every case puts a picture of
// the changed place into its output folder (vorher/nachher of the Nachweis).
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import type { Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { expect, fixClock, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const TODAY = 'Fr 9, heute';
const NEAR = 'Do 8';

type ThemeName = 'deep' | 'lite';
const NAMES = ['lane', 'ground', 'border', 'laneCurrent', 'groundCurrent', 'borderCurrent', 'accent', 'accentInk', 'accentContrast', 'ink', 'muted', 'now'] as const;
type Token = (typeof NAMES)[number];

/** The palette's values from the source of tokens.ts: each token stands once per theme in `PALETTES`, Deep first, then Lite. */
function paletteTokens(): Record<ThemeName, Record<Token, string>> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const liteAt = body.indexOf('lite: {');
  expect(body.indexOf('deep: {'), 'PALETTES: Deep first').toBeGreaterThan(0);
  expect(liteAt, 'PALETTES: then Lite').toBeGreaterThan(body.indexOf('deep: {'));
  const out = { deep: {}, lite: {} } as Record<ThemeName, Record<Token, string>>;
  for (const name of NAMES) {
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

function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * One painted pixel (1 × 1 css px; every project runs at device scale 1) as hex. The PNG of a single pixel has one row of one
 * pixel: every PNG filter predicts 0 there (no left, no upper neighbour), so the inflated bytes after the filter byte are the colour.
 */
async function pixel(page: Page, x: number, y: number): Promise<string> {
  const png = await page.screenshot({ clip: { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 }, scale: 'css', animations: 'disabled' });
  expect(png.readUInt32BE(16), 'one pixel wide').toBe(1);
  expect(png[24], '8 bit per channel').toBe(8);
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  return '#' + [raw[1], raw[2], raw[3]].map((v) => v.toString(16).padStart(2, '0')).join('');
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Head {
  box: Box;
  bg: string;
  weekday: string;
  number: string;
  disc: string;
  dot: { bg: string; w: number; h: number; right: number; left: number; mid: number } | null;
  weekdayBox: Box;
  numberBox: Box;
}

interface Day {
  head: Head;
  allDay: string | null;
  body: Box;
}

/**
 * One day of a mounted page (the current one or a neighbour): its head (date bar), its all-day cell and its body column. The
 * pages stand in three rows (date bar, all-day, body), each with the same pages in the same order.
 */
async function dayOf(page: Page, label: string): Promise<Day> {
  return page.evaluate(
    ({ scene, label }) => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(`${scene} [data-calpage]`));
      const n = all.length / 3;
      const at = all.slice(0, n).findIndex((p) => Array.from(p.children).some((h) => h.getAttribute('aria-label') === label));
      if (at < 0) throw new Error(`no day ${label}`);
      const rows = [all[at], all[n + at], all[2 * n + at]];
      const heads = Array.from(rows[0].children) as HTMLElement[];
      const index = heads.findIndex((h) => h.getAttribute('aria-label') === label);
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const head = heads[index];
      const texts = head.querySelectorAll<HTMLElement>('[dir="auto"]');
      const number = texts[texts.length - 1];
      const dot = head.querySelector<HTMLElement>('[data-todaydot]');
      const allDayCell = rows[1].children[index] as HTMLElement | undefined;
      return {
        head: {
          box: box(head),
          bg: getComputedStyle(head).backgroundColor,
          weekday: getComputedStyle(texts[0]).color,
          number: getComputedStyle(number).color,
          disc: getComputedStyle(number.parentElement!).backgroundColor,
          dot: dot ? { bg: getComputedStyle(dot).backgroundColor, w: dot.getBoundingClientRect().width, h: dot.getBoundingClientRect().height, right: dot.getBoundingClientRect().right, left: dot.getBoundingClientRect().left, mid: dot.getBoundingClientRect().top + dot.getBoundingClientRect().height / 2 } : null,
          // r14-gf6: the weekday's and the number's rectangles (the dot beside the weekday, the weekday over the number)
          weekdayBox: box(texts[0]),
          numberBox: box(number),
        },
        allDay: allDayCell ? getComputedStyle(allDayCell).backgroundColor : null,
        body: box(rows[2].children[index]),
      };
    },
    { scene: SCENE, label },
  );
}

interface Tone {
  box: Box;
  bg: string;
  /** The tone's bands (range view) and the calendar's bands beside it (the passive layer's children before the tone). */
  bands: { box: Box; bg: string; top: string; bottom: string }[];
  calendarBands: Box[];
  /** The hairlines drawn after the tone in the same layer (hour lines) inside the body's visible window, as y. */
  lines: number[];
}

/** The rows a hairline at `y` may be painted on (the browser snaps it to a whole row): the most visible of the three. */
async function lineRow(page: Page, x: number, y: number, ground: string): Promise<string> {
  const rows = [await pixel(page, x, y - 1), await pixel(page, x, y), await pixel(page, x, y + 1)];
  return rows.reduce((best, c) => (ratio(c, ground) > ratio(best, ground) ? c : best));
}

/** Today's tone column under the body (data-todaytone) overlapping `body`, with its layer's bands and lines. */
async function toneOf(page: Page, body: Box): Promise<Tone | null> {
  return page.evaluate(
    ({ scene, body }) => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const tone = Array.from(document.querySelectorAll<HTMLElement>(`${scene} [data-todaytone]`)).find((t) => {
        const r = t.getBoundingClientRect();
        return r.right > body.x + 1 && r.left < body.x + body.w - 1;
      });
      if (!tone) return null;
      // column → page → track → clip → the passive layer of the body (bands before the clip, hour lines after it)
      const clip = tone.parentElement!.parentElement!.parentElement!;
      const layer = clip.parentElement!;
      const siblings = Array.from(layer.children);
      const at = siblings.indexOf(clip);
      const thin = (e: Element) => e.getBoundingClientRect().height <= 1.01;
      // the body's scroll window: lines above or below it are not painted
      let view: HTMLElement | null = layer;
      while (view && !/(auto|scroll)/.test(getComputedStyle(view).overflowY)) view = view.parentElement;
      const win = view!.getBoundingClientRect();
      const inView = (y: number) => y > win.top + 4 && y < win.bottom - 4;
      return {
        box: box(tone),
        bg: getComputedStyle(tone).backgroundColor,
        bands: Array.from(tone.querySelectorAll<HTMLElement>('[data-todayband]')).map((b) => {
          const cs = getComputedStyle(b);
          return { box: box(b), bg: cs.backgroundColor, top: cs.borderTopColor, bottom: cs.borderBottomColor };
        }),
        calendarBands: siblings.slice(0, at).filter((e) => !thin(e)).map(box),
        lines: siblings.slice(at + 1).filter(thin).map((e) => e.getBoundingClientRect().top).filter(inView),
      };
    },
    { scene: SCENE, body },
  );
}

/** The now line of a body column: a filled hairline-high view inside it, 2 px or less. */
async function nowLineOf(page: Page, body: Box): Promise<string | null> {
  return page.evaluate(
    ({ cur, body }) => {
      const rows = Array.from(document.querySelectorAll<HTMLElement>(cur));
      const col = Array.from(rows[rows.length - 1].children).find((c) => Math.abs(c.getBoundingClientRect().left - body.x) < 1);
      const line = col && Array.from(col.querySelectorAll<HTMLElement>('div')).find((d) => {
        const r = d.getBoundingClientRect();
        return r.height > 0 && r.height <= 2.01 && r.width > body.w * 0.8 && rgbaAlpha(getComputedStyle(d).backgroundColor) > 0;
      });
      function rgbaAlpha(css: string): number {
        const m = css.match(/rgba?\(([^)]+)\)/);
        const parts = m ? m[1].split(',') : [];
        return parts.length === 4 ? Number(parts[3]) : m ? 1 : 0;
      }
      return line ? getComputedStyle(line).backgroundColor : null;
    },
    { cur: CUR, body },
  );
}

/** The pointer away from every day (no hover wash), the glides settled. */
async function rest(page: Page): Promise<void> {
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
}

async function picture(page: Page, name: string, clip: { x: number; y: number; width: number; height: number }): Promise<void> {
  const vp = page.viewportSize()!;
  const x = Math.max(0, Math.floor(clip.x));
  const y = Math.max(0, Math.floor(clip.y));
  const width = Math.min(vp.width - x, Math.ceil(clip.width));
  const height = Math.min(vp.height - y, Math.ceil(clip.height));
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), clip: { x, y, width, height }, animations: 'disabled' });
}

const ACCENTS = ['accent', 'accentInk', 'accentContrast'] as const;

/** Today's head after KK2-E1 and the neighbouring day's head unchanged. */
function expectHeads(t: Record<Token, string>, today: Head, near: Head): void {
  expect(rgb(today.bg).hex, 'today\'s head: the band\'s lane').toBe(t.laneCurrent);
  expect(rgb(today.weekday).hex, 'today\'s weekday in ink').toBe(t.ink);
  expect(rgb(today.number).hex, 'today\'s number in ink').toBe(t.ink);
  expect(rgb(today.disc).alpha, 'today\'s number on a disc').toBe(1);
  expect(rgb(today.disc).hex, 'the disc in the band\'s table tone').toBe(t.groundCurrent);
  for (const [what, css] of [['weekday', today.weekday], ['number', today.number], ['disc', today.disc]] as const) {
    for (const a of ACCENTS) expect(rgb(css).hex, `today's ${what} is not ${a}`).not.toBe(t[a]);
  }
  expect(ratio(rgb(today.number).hex, rgb(today.disc).hex), 'number on its disc ≥ 4.5:1').toBeGreaterThanOrEqual(4.5);
  expect(today.dot, 'the today dot beside the weekday').not.toBeNull();
  expect(rgb(today.dot!.bg).hex, 'the today dot in the accent (as beside „KW 41“)').toBe(t.accent);
  expect(Math.round(today.dot!.w * 10) / 10, 'dot 6 px').toBe(6);
  expect(Math.round(today.dot!.h * 10) / 10, 'dot 6 px').toBe(6);
  expect(today.dot!.right, 'the dot stays inside today\'s column').toBeLessThanOrEqual(today.box.x + today.box.w);
  // r14-gf6 (N214-6, N215-5, Robin's picture 3: natively the dot stood on the „D“ of the next day): the dot beside its own
  // weekday – 5 px after it, on its line – and the weekday still centred over the number
  const wd = today.weekdayBox;
  expect(today.dot!.left, 'the dot right after its weekday').toBeGreaterThanOrEqual(wd.x + wd.w + 3);
  expect(today.dot!.left, 'the dot right after its weekday (not a column further)').toBeLessThanOrEqual(wd.x + wd.w + 8);
  expect(today.dot!.left, 'the dot in today\'s column').toBeGreaterThanOrEqual(today.box.x);
  expect(Math.abs(today.dot!.mid - (wd.y + wd.h / 2)), 'the dot on the weekday\'s line').toBeLessThanOrEqual(1);
  const nb = today.numberBox;
  expect(Math.abs(wd.x + wd.w / 2 - (nb.x + nb.w / 2)), 'the weekday centred over the number').toBeLessThanOrEqual(1.5);
  // the neighbouring day: on the row's lane, weekday muted, number ink without a disc, no dot
  expect(rgb(near.bg).alpha, 'the neighbour\'s head lies on the row\'s lane').toBe(0);
  expect(rgb(near.weekday).hex, 'the neighbour\'s weekday muted').toBe(t.muted);
  expect(rgb(near.number).hex, 'the neighbour\'s number ink').toBe(t.ink);
  expect(rgb(near.disc).alpha, 'the neighbour without a disc').toBe(0);
  expect(near.dot, 'no dot beside the neighbour').toBeNull();
}

/** The tone column is today's body column to the pixel (0 px), and – in the range view – its bands are the calendar's. */
function expectGrid(tone: Tone, body: Box): void {
  expect(Math.abs(tone.box.x - body.x), `tone x ${tone.box.x} = body x ${body.x}`).toBeLessThan(0.01);
  expect(Math.abs(tone.box.w - body.w), `tone width ${tone.box.w} = body width ${body.w}`).toBeLessThan(0.01);
}

/** A day on a neighbouring page: the pager mounts the neighbours in passes after the visible page (PAGE_STAGES). */
async function mountedDay(page: Page, label: string): Promise<Day> {
  await expect.poll(() => dayOf(page, label).then(() => true, () => false), `${label} mounted`).toBe(true);
  return dayOf(page, label);
}

/** The hour view (the header's tab at the desktop). */
async function hours(page: Page): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden');
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
  const theme: ThemeName = scheme === 'light' ? 'lite' : 'deep';
  const t = TOKENS[theme];

  test.describe(`Heute im Kalender wie die aktuelle Woche im Board (${scheme})`, { tag: ['@desktop', '@kalender'] }, () => {
    test.use({ colorScheme: scheme });

    test(`${scheme}: week, range view – today's head, all-day and column in the band's tones, no accent; the grid 0 px; hour lines and now line above the tone`, async ({ page }) => {
      await gotoReady(page, '/calendar');
      await rest(page);
      const near = await dayOf(page, NEAR);
      const sa = await dayOf(page, 'Sa 10');
      await picture(page, `woche-${scheme}`, { x: near.head.box.x - 1, y: near.head.box.y - 1, width: sa.head.box.x + sa.head.box.w - near.head.box.x + 2, height: 560 });
      const today = await dayOf(page, TODAY);
      expectHeads(t, today.head, near.head);
      expect(today.allDay, 'an all-day row').not.toBeNull();
      expect(rgb(today.allDay!).hex, 'today\'s all-day cell: the band\'s lane').toBe(t.laneCurrent);
      expect(rgb(near.allDay!).alpha, 'the neighbour\'s all-day cell lies on the row\'s lane').toBe(0);
      expect(Math.abs(today.head.box.x - today.body.x), 'head and body of today in one column').toBeLessThan(0.01);

      // the tone column with its bands over the calendar's bands, below the hour lines
      const tone = await toneOf(page, today.body);
      expect(tone, 'today\'s tone column under the body').not.toBeNull();
      expectGrid(tone!, today.body);
      expect(rgb(tone!.bg).hex, 'the gaps of today\'s column: the band\'s table').toBe(t.groundCurrent);
      expect(tone!.bands.length, 'one tone band per band').toBe(tone!.calendarBands.length);
      expect(tone!.bands.length, 'the seed\'s ranges').toBeGreaterThanOrEqual(2);
      tone!.bands.forEach((b, i) => {
        const c = tone!.calendarBands[i];
        expect(Math.abs(b.box.y - c.y), `band ${i}: top ${b.box.y} = ${c.y} (0 px)`).toBeLessThan(0.01);
        expect(Math.abs(b.box.h - c.h), `band ${i}: height ${b.box.h} = ${c.h} (0 px)`).toBeLessThan(0.01);
        expect(rgb(b.bg).hex, `band ${i}: the band's lane`).toBe(t.laneCurrent);
        expect(rgb(b.top).hex, `band ${i}: the joint above`).toBe(t.borderCurrent);
        expect(rgb(b.bottom).hex, `band ${i}: the joint below`).toBe(t.borderCurrent);
      });
      // painted: at the right edge of each column (free of blocks), 8 px into the first band and in the middle of the first gap
      const xToday = today.body.x + today.body.w - 3;
      const xNear = near.body.x + near.body.w - 3;
      const [b0, b1] = tone!.calendarBands;
      const yBand = b0.y + 8;
      const yGap = (b0.y + b0.h + b1.y) / 2;
      expect(await pixel(page, xToday, yBand), 'painted: today\'s band').toBe(t.laneCurrent);
      expect(await pixel(page, xNear, yBand), 'painted: the neighbour\'s band').toBe(t.lane);
      expect(await pixel(page, xToday, yGap), 'painted: today\'s gap').toBe(t.groundCurrent);
      expect(await pixel(page, xNear, yGap), 'painted: the neighbour\'s gap').toBe(t.ground);
      // the bands' hour lines (KV-08) lie above the tone: a line's row in today's column is not the bare tone
      const inBand = tone!.lines.filter((y) => y > b0.y + 2 && y < b0.y + b0.h - 2);
      expect(inBand.length, 'hour lines in the first band').toBeGreaterThan(0);
      const nearLine = await lineRow(page, xNear, inBand[0], t.lane);
      expect(ratio(nearLine, t.lane), `the same hour line over the neighbour's band: ${nearLine}`).toBeGreaterThanOrEqual(1.05);
      const onLine = await lineRow(page, xToday, inBand[0], t.laneCurrent);
      expect(ratio(onLine, t.laneCurrent), `hour line over today's band: ${onLine}`).toBeGreaterThanOrEqual(1.05);
      expect(rgb((await nowLineOf(page, today.body)) ?? 'rgb(0, 0, 0, 0)').hex, 'the now line stays now').toBe(t.now);
    });

    test(`${scheme}: week, hour view – today's column in the band's lane under the hour lines; the grid 0 px`, async ({ page }) => {
      await gotoReady(page, '/calendar');
      await hours(page);
      await rest(page);
      const today = await dayOf(page, TODAY);
      const near = await dayOf(page, NEAR);
      await picture(page, `stunden-${scheme}`, { x: near.head.box.x - 1, y: near.head.box.y - 1, width: today.head.box.x + today.head.box.w - near.head.box.x + 2, height: 420 });
      expectHeads(t, today.head, near.head);
      expect(rgb(today.allDay!).hex, 'today\'s all-day cell: the band\'s lane').toBe(t.laneCurrent);
      const tone = await toneOf(page, today.body);
      expect(tone, 'today\'s tone column in the hour view').not.toBeNull();
      expectGrid(tone!, today.body);
      expect(rgb(tone!.bg).hex, 'the hour view: the band\'s lane').toBe(t.laneCurrent);
      expect(tone!.bands, 'no bands in the hour view').toHaveLength(0);
      const shown = tone!.lines;
      expect(shown.length, 'hour lines in view').toBeGreaterThan(1);
      const [l0, l1] = shown;
      const x = today.body.x + today.body.w - 3;
      expect(await pixel(page, x, (l0 + l1) / 2), 'painted: today\'s hour').toBe(t.laneCurrent);
      expect(await pixel(page, near.body.x + near.body.w - 3, (l0 + l1) / 2), 'painted: the neighbour\'s hour').toBe(t.lane);
      const line = await lineRow(page, x, l1, t.laneCurrent);
      expect(ratio(line, t.laneCurrent), `hour line over today's column: ${line}`).toBeGreaterThanOrEqual(1.05);
      expect(rgb((await nowLineOf(page, today.body)) ?? 'rgb(0, 0, 0, 0)').hex, 'the now line stays now').toBe(t.now);
    });
  });
}

// r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 1 and 3, KE16): the now line lies under the elements in both modes – through
// a title it read as struck out, as done –, its dot at the left edge over them; the line under „TAG“ stands at today as at its neighbour.
test.describe('Jetzt-Linie hinter den Elementen, Linie unter „TAG“ am heutigen Tag', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  test.use({ colorScheme: 'light' });

  for (const mode of ['Zeitbereiche', 'Stunden'] as const) {
    test(`${mode}: im Element kein Rot, daneben die Linie, am Rand der Punkt; die Linie unter „TAG“ auch heute`, async ({ page }) => {
      const t = TOKENS.lite;
      // Fri 9 Oct 2026 08:15: inside an element from 08:00 to 09:30, the first one of „Vormittag“ (08:00–12:00)
      await fixClock(page, new Date('2026-10-09T08:15:00+02:00').getTime());
      await gotoReady(page, '/calendar');
      await page.evaluate(
        (row) =>
          new Promise<void>((resolve, reject) => {
            const req = indexedDB.open('boardy');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction('items', 'readwrite');
              tx.objectStore('items').clear();
              tx.objectStore('items').put(row);
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onerror = () => reject(tx.error);
            };
          }),
        { id: 'nl-1', title: 'Angebot vorbereiten', columnId: 'col-1', week: '2026-W41', date: '2026-10-09', start: '08:00', end: '09:30', sortKey: 'a0', createdAt: 1, updatedAt: 1 },
      );
      await gotoReady(page, '/calendar');
      await kalenderModus(page, mode);
      const block = page.locator(`${CUR} [data-itemid="nl-1"]`).first();
      await expect(block).toBeVisible({ timeout: 60_000 });
      // the switch of the mode mounts the day's elements anew: until the new one stands, scrolling may hit the old one
      await expect(async () => block.scrollIntoViewIfNeeded({ timeout: 2_000 })).toPass({ timeout: 15_000 });
      await rest(page);
      const line = page.locator(`${CUR} [data-nowline]`).first();
      const dot = page.locator(`${CUR} [data-nowdot]`).first();
      const box = async (l: typeof line) => (await l.boundingBox())!;
      const [b, l, d] = [await box(block), await box(line), await box(dot)];
      expect(l.y, 'the line crosses the element').toBeGreaterThan(b.y + 1);
      expect(l.y + l.height, 'the line crosses the element').toBeLessThan(b.y + b.height - 1);
      expect(Math.abs(d.y + d.height / 2 - (l.y + l.height / 2)), 'the dot on the line').toBeLessThanOrEqual(0.75);
      // painted: no red across the element … (a line on a fraction of a pixel is one step off its tone)
      const red = (hex: string) => [1, 3, 5].every((i) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(t.now.slice(i, i + 2), 16)) <= 24);
      for (const share of [0.15, 0.35, 0.55, 0.75, 0.95]) expect(red(await pixel(page, b.x + b.width * share, l.y + 0.5)), `red in the element at ${share}`).toBe(false);
      // … red beside it (the column's free edge) and at the dot
      expect(red(await pixel(page, l.x + l.width - 1.5, l.y + 0.5)), 'red beside the element').toBe(true);
      expect(red(await pixel(page, l.x + 1.5, l.y + 0.5)), 'red at the dot on the left edge').toBe(true);
      // the line under „TAG“: the same row of pixels at today and at the neighbour before it
      const foot = await box(page.locator(`${CUR} [data-alldayfoot]`).first());
      expect(await pixel(page, foot.x + foot.width / 2, foot.y), 'under „TAG“ at today').toBe(t.border);
      const before = await page.evaluate((cur) => {
        const row = [...document.querySelectorAll<HTMLElement>(cur)].find((p) => p.querySelector('[data-alldayfoot]'))!;
        const cell = row.querySelector('[data-alldayfoot]')!.parentElement!.previousElementSibling as HTMLElement | null;
        return cell ? cell.getBoundingClientRect().left + cell.getBoundingClientRect().width / 2 : null;
      }, CUR);
      if (before !== null) expect(await pixel(page, before, foot.y), 'under „TAG“ the day before').toBe(t.border);
    });
  }
});

test.describe('Heute im Kalender: Tag und 3 Tage', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ colorScheme: 'light' });

  test('light: day and 3 days – today\'s head and column in the band\'s tones, the neighbour unchanged, the grid 0 px', async ({ page }) => {
    const t = TOKENS.lite;
    await gotoReady(page, '/calendar');
    for (const view of ['Tag', '3 Tage'] as const) {
      await page.locator(SCENE).getByRole('button', { name: view, exact: true }).click();
      await expect.poll(async () => page.locator(CUR).first().evaluate((el) => el.children.length), `${view}: days on the page`).toBe(view === 'Tag' ? 1 : 3);
      await rest(page);
      const today = await dayOf(page, TODAY);
      if (view === 'Tag') await picture(page, 'tag-light', { x: today.head.box.x - 90, y: today.head.box.y - 1, width: today.head.box.w + 92, height: 380 });
      // the day view's neighbour stands on the next page (mounted beside it), the 3-day view's on the same page
      expectHeads(t, today.head, (await mountedDay(page, 'Sa 10')).head);
      expect(rgb(today.allDay!).hex, `${view}: today's all-day cell`).toBe(t.laneCurrent);
      const tone = await toneOf(page, today.body);
      expect(tone, `${view}: the tone column`).not.toBeNull();
      expectGrid(tone!, today.body);
      expect(await pixel(page, today.body.x + today.body.w - 3, tone!.calendarBands[0].y + 8), `${view}: painted band`).toBe(t.laneCurrent);
    }
  });
});

test.describe('Heute im Kalender am Handy (390 × 844)', { tag: ['@mobile', '@kalender'] }, () => {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(scheme, () => {
      test.use({ colorScheme: scheme });

      test(`${scheme}: the phone's day – today's head and column in the band's tones, no accent, the next day unchanged; the grid 0 px`, async ({ page }) => {
        const t = TOKENS[scheme === 'light' ? 'lite' : 'deep'];
        await gotoReady(page, '/calendar');
        await rest(page);
        const today = await dayOf(page, TODAY);
        await picture(page, `handy-${scheme}`, { x: 0, y: today.head.box.y - 1, width: 390, height: 520 });
        // the phone shows one day; the next day stands mounted on the neighbouring page
        expectHeads(t, today.head, (await mountedDay(page, 'Sa 10')).head);
        expect(rgb(today.allDay!).hex, 'today\'s all-day cell').toBe(t.laneCurrent);
        const tone = await toneOf(page, today.body);
        expect(tone, 'the tone column').not.toBeNull();
        expectGrid(tone!, today.body);
        expect(rgb(tone!.bg).hex, 'the gaps: the band\'s table').toBe(t.groundCurrent);
        const [b0, b1] = tone!.calendarBands;
        const x = today.body.x + today.body.w - 3;
        expect(await pixel(page, x, b0.y + 8), 'painted: today\'s band').toBe(t.laneCurrent);
        expect(await pixel(page, x, (b0.y + b0.h + b1.y) / 2), 'painted: today\'s gap').toBe(t.groundCurrent);
      });
    });
  }
});
