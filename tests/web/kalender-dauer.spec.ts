// Dauer sichtbar (r13-kd7; Auftrag runde13-los-m, Paket KD7; Robin N098 „und auch mit zeitbreichen dauer besser integrieren auch
// visuell“, N112 „Ja, wahlweise, mit Füllstand (Empfehlung)“; KV-09, KV-10 rows 3 to 5, KD-E8 A, KD7-E1 to E3):
// - „~1 h“ at the item in a section, in „Ganztägig“, in the tray, on the board and on the phone (V141); the tilde tells the estimate
//   from a fixed time;
// - each section's load on its day: a line in its bottom padding (62.5 % for 2 h 30 of 4 h, full above 100 %), the text „2 h 30 /
//   4 h“ only in a line that is free already, „+30 min“ above 100 % – never in the accent; the line is a meter for assistive tech
//   („Belegung Nachmittagsschicht“: „2 h 30 von 4 h geplant“), the section keeps its name;
// - the chip „Dauer“ in the card and the details' „Zeit“ for every stage, one undo entry per choice; setting a duration moves no
//   section and not the grid (KD7-E1, criterion (c));
// - into the hour grid an item takes its duration (the ghost's label says it before the release), a timed item keeps its duration
//   through „Ganztägig“ and back; 0 renders per drag frame (counter-check: hover).
// - R13-N209-1 (Robin N209 „Das ist auch ein Bug dieser Abstand.“): on the board the estimate after the date follows the date's
//   own separator „ · “ instead of the row's 8-px gap, the baselines level.
// The scene: the seed's columns and ranges (Vormittag 08–12, Nachmittagsschicht 13–17, Abendaktivität 18–22); KW 41, today Fr 9.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const BILDER = process.env.KD7_BILDER ?? '';
const TRACKED = ['Calendar', 'Body', 'AllDay', 'Header', 'Block', 'SectionSlot', 'DragLayer'];

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });

/** Mi 7 Nachmittag 90 + 60 (2 h 30 of 4 h), Do 8 Nachmittag 120 + 90 + 60 (+30 min), Fr 9 Vormittag 30 and two without a duration. */
const ITEMS = [
  item('lernen', 'col-1', 'Lernen', { date: '2026-10-07', timeRangeId: 'tr-nachmittag', durationMin: 90 }),
  item('lesen', 'col-2', 'Lesen', { date: '2026-10-07', timeRangeId: 'tr-nachmittag', durationMin: 60 }),
  item('bericht', 'col-1', 'Bericht', { date: '2026-10-08', timeRangeId: 'tr-nachmittag', durationMin: 120 }),
  item('folien', 'col-2', 'Folien', { date: '2026-10-08', timeRangeId: 'tr-nachmittag', durationMin: 90 }),
  item('mails', 'col-3', 'Mails', { date: '2026-10-08', timeRangeId: 'tr-nachmittag', durationMin: 60 }),
  item('anruf', 'col-2', 'Anruf', { date: '2026-10-09', timeRangeId: 'tr-vormittag', durationMin: 30 }),
  item('notiz', 'col-4', 'Notizen', { date: '2026-10-09', timeRangeId: 'tr-vormittag' }),
  item('ablage', 'col-1', 'Ablage', { date: '2026-10-09', timeRangeId: 'tr-vormittag' }),
  item('ganz', 'col-3', 'Geburtstag', { date: '2026-10-05', durationMin: 60 }),
  item('steuer', 'col-4', 'Steuer', { durationMin: 60 }),
  item('zahnarzt', 'col-1', 'Zahnarzt', { date: '2026-10-05', start: '10:00', end: '10:45', kind: 'event' }),
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const finger = () => test.info().project.name !== 'desktop';

/** The scene: items, rules and day entries replaced in the database, then the view loads again (columns and ranges stay). */
async function scene(page: Page, path = '/calendar'): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of rows) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEMS,
  );
  await gotoReady(page, path);
}

/** The stored item and the number of undo entries. */
async function stored(page: Page, id: string): Promise<{ item: Record<string, unknown>; undo: number }> {
  return page.evaluate(
    (key) =>
      new Promise<{ item: Record<string, unknown>; undo: number }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'undo_log']);
          const g = tx.objectStore('items').get(key);
          const c = tx.objectStore('undo_log').count();
          tx.oncomplete = () => {
            db.close();
            resolve({ item: (g.result as Record<string, unknown>) ?? {}, undo: c.result });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    id,
  );
}

const item$ = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
const card = (page: Page): Locator => page.locator(`${SCENE} [data-detailcard]`);

/**
 * A section of the visible page by one of its items: its rectangle, its label (the range's name), the load's meter (its label and
 * value text for assistive tech), line, fill, text and colours.
 */
interface SectionInfo {
  rect: Rect;
  label: string;
  meter: string;
  track: Rect | null;
  fill: Rect | null;
  fillBg: string;
  text: string;
  textColor: string;
  over: string;
  overColor: string;
}

async function sectionOf(page: Page, id: string): Promise<SectionInfo> {
  return page.evaluate(
    ({ cur, key }) => {
      const pages = [...document.querySelectorAll(cur)].reverse();
      const el = pages.map((pg) => pg.querySelector(`[data-itemid="${key}"]`)).find((e) => e !== null);
      const sec = el?.parentElement?.closest('[aria-label]') as HTMLElement | null;
      if (!sec) throw new Error(`no section for ${key}`);
      const box = (e: Element | null) => {
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const track = sec.querySelector('[data-sectionload]');
      const fill = sec.querySelector('[data-loadfill]');
      const text = sec.querySelector('[data-loadtext]') as HTMLElement | null;
      const over = sec.querySelector('[data-loadover]') as HTMLElement | null;
      return {
        rect: box(sec)!,
        label: sec.getAttribute('aria-label') ?? '',
        meter: track ? `${track.getAttribute('role')} ${track.getAttribute('aria-label')}: ${track.getAttribute('aria-valuetext')}` : '',
        track: box(track),
        fill: box(fill),
        fillBg: fill ? getComputedStyle(fill).backgroundColor : '',
        text: text?.textContent ?? '',
        textColor: text ? getComputedStyle(text).color : '',
        over: over?.textContent?.trim() ?? '',
        overColor: over ? getComputedStyle(over).color : '',
      };
    },
    { cur: CUR, key: id },
  );
}

/** The rectangles of the given items on the visible page (layout + transform). */
async function rects(page: Page, ids: readonly string[]): Promise<Record<string, Rect>> {
  return page.evaluate(
    ({ cur, list }) => {
      const pages = [...document.querySelectorAll(cur)].reverse();
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const id of list) {
        const el = pages.map((pg) => pg.querySelector(`[data-itemid="${id}"]`)).find((e) => e !== null);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out[id] = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      return out;
    },
    { cur: CUR, list: ids },
  );
}

/** The accent tokens of both themes (tokens.ts PALETTES): the load is never drawn in one of them. */
function accents(): string[] {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const out: string[] = [];
  // r14-fa (N292): the two new tones of the accent family (accentWash, accentFill) belong to it as well
  for (const name of ['accent', 'accentInk', 'accentSoft', 'accentWash', 'accentFill']) for (const hit of body.matchAll(new RegExp(`\\n\\s*${name}: '(#[0-9a-f]{6})'`, 'g'))) out.push(hit[1]);
  expect(out, 'five accent tokens per theme').toHaveLength(10);
  return out;
}

function hex(css: string): string {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return css;
  return '#' + m[1].split(',').slice(0, 3).map((v) => Math.round(Number(v.trim())).toString(16).padStart(2, '0')).join('');
}

async function picture(page: Page, name: string, around: readonly Rect[]): Promise<void> {
  if (!BILDER) return;
  const x = Math.max(0, Math.min(...around.map((r) => r.x)) - 12);
  const y = Math.max(0, Math.min(...around.map((r) => r.y)) - 12);
  const right = Math.max(...around.map((r) => r.x + r.w)) + 12;
  const bottom = Math.max(...around.map((r) => r.y + r.h)) + 12;
  await page.screenshot({ path: `${BILDER}/${name}.png`, clip: { x, y, width: right - x, height: bottom - y } });
}

/** Into the hour grid. */
async function hours(page: Page): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden');
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(400);
}

async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.locator(SCENE).getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/**
 * Nacharbeit Los 1.1-K: the grid stands still – item `id` and the label 15:00 at one place over 600 ms. The calendar hands a drag
 * its geometry again 380 ms after its layout changed (Calendar publishGeometry); under the whole suite's load a drag started right
 * after the all-day row changed landed a quarter later (15:15–16:00).
 */
async function gridStill(page: Page, id: string): Promise<void> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await boxOf(item$(page, id)), await hourY(page, '15:00')]);
        const same = now === last;
        last = now;
        return same;
      },
      { message: 'the grid stands still', timeout: 10_000, intervals: [600] },
    )
    .toBe(true);
}

/** The day body's top edge (the bottom of the all-day row) and scroll. */
async function body(page: Page): Promise<{ scroll: number; edge: number }> {
  return page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let v = pages.length ? (pages[pages.length - 1] as HTMLElement | null) : null;
    while (v && !/(auto|scroll)/.test(getComputedStyle(v).overflowY)) v = v.parentElement;
    return { scroll: v?.scrollTop ?? -1, edge: v?.getBoundingClientRect().top ?? -1 };
  }, CUR);
}

async function dayRect(page: Page, label: string): Promise<Rect> {
  const b = await boxOf(page.locator(CUR).locator(`[aria-label="${label}"]`).first());
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** Where a drag of item `id` starts: with the mouse in its left part (clear of the checkbox). */
async function grab(page: Page, id: string): Promise<Point> {
  const box = await boxOf(item$(page, id));
  return { x: box.x + Math.min(20, box.width / 3), y: box.y + box.height / 2 };
}

/** A drag that reads the ghost's label while it holds over the target, then lets go. */
async function dragAndRead(page: Page, from: Point, to: Point): Promise<string> {
  let label = '';
  const during = async () => {
    await page.waitForTimeout(300);
    label = (await page.locator('[data-dragghost]').first().textContent()) ?? '';
  };
  if (finger()) await touchDrag(page, from, to, { steps: 24, during });
  else await mouseDrag(page, from, to, { steps: 24, during });
  await page.waitForTimeout(700);
  return label;
}

/** Esc until neither a title nor the card is open. */
async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await page.waitForTimeout(400);
}

test.describe('Dauer am Kasterl: „~1 h“ (KD7 Anf. 5)', { tag: ['@kalender', '@desktop'] }, () => {
  test('„~1 h“ in a section, in „Ganztägig“ and in the tray; the label says „Dauer etwa 1 h“; a clock time shows no estimate', async ({ page }) => {
    await scene(page);
    await expect(item$(page, 'lesen')).toBeVisible();
    for (const id of ['lesen', 'ganz', 'steuer']) {
      const sign = item$(page, id).locator('[data-duration]');
      await expect(sign, `${id}: the estimate`).toHaveText('~1 h');
      await expect(sign).toBeVisible();
      expect(await item$(page, id).getAttribute('aria-label'), `${id}: spoken`).toContain('Dauer etwa 1 h');
    }
    await expect(item$(page, 'lernen').locator('[data-duration]')).toHaveText('~1 h 30');
    await picture(page, 'nachher-kasterl-abschnitt', [...Object.values(await rects(page, ['lernen', 'lesen']))]);
    await picture(page, 'nachher-kasterl-ganztaegig-ablage', [...Object.values(await rects(page, ['ganz']))]);
    const tray = await boxOf(item$(page, 'steuer'));
    await picture(page, 'nachher-kasterl-ablage', [{ x: tray.x, y: tray.y, w: tray.width, h: tray.height }]);
    // the board: the meta line of the same items (one height source, hasMetaLine)
    await gotoReady(page, '/');
    for (const id of ['lesen', 'steuer']) await expect(page.locator(`${SCENE} [data-itemid="${id}"] [data-duration]`).filter({ visible: true }).first(), `board ${id}`).toHaveText('~1 h');
    const onBoard = await boxOf(page.locator(`${SCENE} [data-itemid="steuer"]`).filter({ visible: true }).first());
    await picture(page, 'nachher-board', [{ x: onBoard.x, y: onBoard.y, w: onBoard.width, h: onBoard.height }]);
  });
});

/**
 * R13-N209-1: a board card's meta line around its separator – the gaps beside the date's own „·“ and beside the separator before the
 * estimate (from the glyph before it to the dot, from the dot to the glyph after it), the baselines of date, separator and estimate.
 */
async function metaAroundEstimate(card: Locator) {
  return card.evaluate((el) => {
    const sep = el.querySelector<HTMLElement>('[data-metasep]');
    const dur = el.querySelector<HTMLElement>('[data-duration]')!;
    const date = sep?.parentElement?.previousElementSibling as HTMLElement | null;
    const charBox = (node: Text, i: number) => {
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + 1);
      return r.getBoundingClientRect();
    };
    const textOf = (n: HTMLElement) => {
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      const out: Text[] = [];
      for (let t = w.nextNode(); t; t = w.nextNode()) out.push(t as Text);
      return out;
    };
    const baseline = (n: HTMLElement) => {
      const s = document.createElement('span');
      s.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      n.appendChild(s);
      const y = s.getBoundingClientRect().top;
      s.remove();
      return y;
    };
    if (!sep || !date) return null;
    const d = textOf(date)[0];
    const dot = d.data.indexOf('·');
    const s = textOf(sep)[0];
    const sDot = s.data.indexOf('·');
    const e = textOf(dur)[0];
    const last = textOf(date).at(-1)!;
    return {
      sep: s.data,
      dateGaps: [charBox(d, dot).left - charBox(d, dot - 2).right, charBox(d, dot + 2).left - charBox(d, dot).right],
      sepGaps: [charBox(s, sDot).left - charBox(last, last.data.length - 1).right, charBox(e, 0).left - charBox(s, sDot).right],
      baselines: [baseline(date), baseline(sep), baseline(dur)],
      sepFont: getComputedStyle(sep).fontFamily,
      sepColor: getComputedStyle(sep).color,
      dateColor: getComputedStyle(date).color,
    };
  });
}

test.describe('Trenner vor der Schätzung (R13-N209-1, Robin N209)', { tag: ['@kalender', '@desktop'] }, () => {
  test('on the board the estimate after the date follows the date’s own „ · “ (Inter, ink2) instead of an 8-px gap, the baselines level; without text before it no separator', async ({ page }) => {
    await scene(page, '/');
    const lesen = page.locator(`${SCENE} [data-itemid="lesen"]`).filter({ visible: true }).first();
    await expect(lesen.locator('[data-duration]')).toHaveText('~1 h');
    const m = (await metaAroundEstimate(lesen))!;
    expect(m, 'the separator before the estimate').not.toBeNull();
    expect(m.sep.replace(/ /g, ' ')).toBe(' · ');
    expect(m.sepFont, 'Inter like the date').toBe((await lesen.locator('[data-metasep]').evaluate((n) => getComputedStyle(n.parentElement!.previousElementSibling!).fontFamily)));
    expect(m.sepColor, 'ink2 like the date').toBe(m.dateColor);
    // the same room on both sides of the dot as in the date („Mi · Nachmittagsschicht“), no 8-px gap besides
    for (const i of [0, 1]) expect(Math.abs(m.sepGaps[i] - m.dateGaps[i]), `gap ${i ? 'after' : 'before'} the dot: ${m.sepGaps[i]} vs ${m.dateGaps[i]}`).toBeLessThanOrEqual(1.5);
    expect(Math.max(...m.sepGaps), 'no gap of 8 px').toBeLessThan(7);
    // the baselines of date, separator and estimate level (Inter 13 and JetBrains Mono 12 in one 16-px line)
    expect(Math.max(...m.baselines) - Math.min(...m.baselines), `baselines ${m.baselines.join(', ')}`).toBeLessThanOrEqual(1);
    const card = await boxOf(lesen);
    await picture(page, 'nachher-n209-board', [{ x: card.x, y: card.y, w: card.width, h: card.height }]);
    // „Steuer“ (no date, only the estimate): no separator
    const steuer = page.locator(`${SCENE} [data-itemid="steuer"]`).filter({ visible: true }).first();
    await expect(steuer.locator('[data-duration]')).toHaveText('~1 h');
    await expect(steuer.locator('[data-metasep]')).toHaveCount(0);
  });
});

test.describe('Belegung je Abschnitt und Tag (KD7 Anf. 6)', { tag: ['@kalender', '@desktop'] }, () => {
  test('2 h 30 of 4 h: the line 62.5 % (± 1 px) and „2 h 30 / 4 h“; above 100 % the line full and „+30 min“ – never in the accent; the labels say it', async ({ page }) => {
    await scene(page);
    await expect(item$(page, 'lesen')).toBeVisible();
    const banned = accents();
    const mi = await sectionOf(page, 'lesen');
    // the section keeps its name (the hook of every section spec); the line is the meter assistive tech reads
    expect(mi.label).toBe('Nachmittagsschicht');
    expect(mi.meter).toBe('progressbar Belegung Nachmittagsschicht: 2 h 30 von 4 h geplant');
    expect(mi.track && mi.fill, 'the line').toBeTruthy();
    expect(Math.abs(mi.fill!.w - 0.625 * mi.track!.w), `fill ${mi.fill!.w} of ${mi.track!.w}`).toBeLessThanOrEqual(1);
    expect(mi.track!.h, 'about 4 px').toBeGreaterThanOrEqual(2);
    expect(mi.track!.y + mi.track!.h, 'at the bottom of the section').toBeLessThanOrEqual(mi.rect.y + mi.rect.h + 0.5);
    expect(mi.text.trim()).toBe('2 h 30 / 4 h');
    const doSec = await sectionOf(page, 'bericht');
    expect(doSec.meter).toBe('progressbar Belegung Nachmittagsschicht: 4 h 30 von 4 h geplant, 30 min zu viel');
    expect(Math.abs(doSec.fill!.w - doSec.track!.w), 'full').toBeLessThanOrEqual(0.5);
    expect(doSec.over).toBe('+30 min');
    const fr = await sectionOf(page, 'anruf');
    expect(fr.meter).toBe('progressbar Belegung Vormittag: 30 min von 4 h geplant, 2 ohne Dauer');
    for (const [what, css] of [['line', mi.fillBg], ['full line', doSec.fillBg], ['text', mi.textColor], ['+30 min', doSec.overColor]] as const) expect(banned, `${what}: ${hex(css)} is no accent`).not.toContain(hex(css));
    expect(hex(doSec.overColor), '„+30 min“ stronger than the amount').not.toBe(hex(doSec.textColor));
    // the line and the text are no targets: a press there goes through to the section (pointer-events none)
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { onLine: !!el?.closest('[data-sectionload]'), events: getComputedStyle(document.querySelector('[data-sectionload]')!).pointerEvents };
    }, { x: mi.track!.x + mi.track!.w / 2, y: mi.track!.y + mi.track!.h / 2 });
    expect(hit, 'the line takes no press').toEqual({ onLine: false, events: 'none' });
    await picture(page, 'nachher-belegung-mi', [mi.rect]);
    await picture(page, 'nachher-belegung-do', [doSec.rect]);
    // the day view (wide): the whole text with „· 2 ohne Dauer“
    await page.keyboard.press('1');
    await expect.poll(async () => (await sectionOf(page, 'anruf')).text.trim()).toBe('30 min / 4 h · 2 ohne Dauer');
    await picture(page, 'nachher-belegung-tag', [(await sectionOf(page, 'anruf')).rect]);
  });
});

test.describe('Dauer setzen in Karte und Leiste (KD7 Anf. 4, KD-E8 A)', { tag: ['@kalender', '@desktop'] }, () => {
  test('the card’s chip „Dauer“ and the details’ chips: one undo entry each; the sections and the grid stay (0 px)', async ({ page }) => {
    await scene(page);
    await expect(item$(page, 'lesen')).toBeVisible();
    const ids = ['lernen', 'lesen', 'bericht', 'folien', 'mails', 'anruf', 'notiz', 'ablage'];
    const before = await rects(page, ids);
    const secBefore = (await sectionOf(page, 'lesen')).rect;
    const edge = (await body(page)).edge;
    // the card: a click opens it (and the title in the block); the chip „Dauer“ says the estimate
    const b = await boxOf(item$(page, 'lesen'));
    await page.mouse.click(b.x + 16, b.y + 8);
    await expect(card(page)).toHaveAttribute('data-detailcard', 'lesen');
    const chip = card(page).getByRole('button', { name: 'Dauer: etwa 1 h' });
    await expect(chip).toBeVisible();
    // the stage chip says the range's load (KV-09) – the sentence for assistive tech, the chip as long as it stays whole
    const stage = card(page).getByRole('button', { name: 'Zeit: Nachmittagsschicht, 2 h 30 von 4 h geplant' });
    await expect(stage).toBeVisible();
    // r14-gf8: name and load are two texts of the chip (the chip's gap between them, no space in its text content)
    await expect(stage).toContainText(/Nachmittagsschicht\s*· 2 h 30( von | \/ )4 h/);
    const s0 = await stored(page, 'lesen');
    await chip.click();
    await page.getByRole('menuitemradio', { name: /^45 min/ }).click();
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin).toBe(45);
    expect((await stored(page, 'lesen')).undo - s0.undo, 'one undo entry').toBe(1);
    await expect(card(page).getByRole('button', { name: 'Zeit: Nachmittagsschicht, 2 h 15 von 4 h geplant' })).toBeVisible();
    await picture(page, 'nachher-karte-dauer', [await (async () => { const c = await boxOf(card(page)); return { x: c.x, y: c.y, w: c.width, h: c.height }; })()]);
    // nothing moved: the blocks, the section and the grid's top (KD7-E1)
    const after = await rects(page, ids);
    for (const id of ids) expect([Math.round(after[id].x - before[id].x), Math.round(after[id].y - before[id].y), Math.round(after[id].h - before[id].h)], `${id} stays`).toEqual([0, 0, 0]);
    const secAfter = (await sectionOf(page, 'lesen')).rect;
    expect([secAfter.y - secBefore.y, secAfter.h - secBefore.h], 'the section: 0 px').toEqual([0, 0]);
    expect((await body(page)).edge - edge, 'the grid: 0 px').toBe(0);
    expect((await sectionOf(page, 'lesen')).text.trim()).toBe('2 h 15 / 4 h');
    // „Ohne Dauer“ clears it (one entry), the item counts „ohne Dauer“ then
    await card(page).getByRole('button', { name: 'Dauer: etwa 45 min' }).click();
    await page.getByRole('menuitemradio', { name: /^Ohne Dauer/ }).click();
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin ?? null).toBe(null);
    expect((await stored(page, 'lesen')).undo - s0.undo).toBe(2);
    await expect.poll(async () => (await sectionOf(page, 'lesen')).meter).toBe('progressbar Belegung Nachmittagsschicht: 1 h 30 von 4 h geplant, 1 ohne Dauer');
    // the details: „Zeit“ with the duration for every stage – 30 min, one entry. r14-dz (E45, Robin N283; L-78, überholt: the
    // duration's chips and the field „eigene“ in their row): the choice „Dauer, …“ with its menu and „Eigene …“
    await card(page).getByRole('button', { name: 'Details' }).click();
    const details = page.locator(`${SCENE} [data-inspector="lesen"], [data-inspector="lesen"]`).first();
    const pick = page.getByRole('button', { name: /^Dauer, / }).filter({ visible: true }).first();
    await expect(pick).toBeVisible();
    await pick.click();
    await page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitemradio', { name: '30 Minuten', exact: true }).click();
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin).toBe(30);
    expect((await stored(page, 'lesen')).undo - s0.undo).toBe(3);
    // an own duration: „1:15“ in the field → 75 min, one entry; a wrong one is named, nothing changes
    const ownField = async () => {
      await pick.click();
      await page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitem', { name: 'Eigene …' }).click();
      const f = page.getByRole('textbox', { name: 'Dauer eigene' }).first();
      await expect(f).toBeFocused();
      return f;
    };
    let field = await ownField();
    await field.fill('1:15');
    await field.press('Enter');
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin).toBe(75);
    expect((await stored(page, 'lesen')).undo - s0.undo).toBe(4);
    field = await ownField();
    await field.fill('viel');
    await field.press('Enter');
    await expect(page.getByText('Dauer wie 90, 1:30, 1 h 30 oder 1,5 h eingeben.').first()).toBeVisible();
    expect((await stored(page, 'lesen')).item.durationMin).toBe(75);
    void details;
    // undo: back step by step
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin).toBe(30);
  });

  test('a tray item: the chip „Dauer“ in its card; the details show „Zeit“ with the duration only (no day)', async ({ page }) => {
    await scene(page);
    const b = await boxOf(item$(page, 'steuer'));
    await page.mouse.click(b.x + 16, b.y + b.height / 2);
    await expect(card(page)).toHaveAttribute('data-detailcard', 'steuer');
    await card(page).getByRole('button', { name: 'Dauer: etwa 1 h' }).click();
    await page.getByRole('menuitemradio', { name: /^2 h/ }).click();
    await expect.poll(async () => (await stored(page, 'steuer')).item.durationMin).toBe(120);
    await expect(item$(page, 'steuer').locator('[data-duration]')).toHaveText('~2 h');
    await card(page).getByRole('button', { name: 'Details' }).click();
    await expect(page.getByRole('group', { name: 'Dauer' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Uhrzeit', exact: true })).toHaveCount(0);
  });
});

test.describe('Ins Stundenraster mit der Dauer (KD7 Anf. 3, KV-10 Zeilen 3 bis 5)', { tag: ['@kalender', '@desktop'] }, () => {
  test('a task of 90 min from „Ganztägig“ into the grid → a block of 90 min, the label says it before the release; 0 renders per drag frame (counter-check: hover)', async ({ page }) => {
    await installRenderCounter(page, TRACKED);
    await scene(page);
    await hours(page);
    const mi = await dayRect(page, 'Mi 7');
    const from = await grab(page, 'lernen');
    const y14 = await hourY(page, '14:00');
    const top = (await boxOf(item$(page, 'lernen'))).y;
    const to = { x: from.x + (mi.x - from.x) + mi.w / 2 - 20, y: y14 + (from.y - top) + 4 };
    // the render count runs from the lift: the drag frames render nothing
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(from.x, from.y + i * 3);
    await page.waitForTimeout(250);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(5);
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 24, from.y + 18 + ((to.y - from.y - 18) * i) / 24);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    const label = (await page.locator('[data-dragghost]').first().textContent()) ?? '';
    const travel = await readRenderCount(page);
    expect(label, 'the ghost names its 90 minutes').toContain('14:00–15:30');
    // the calendar renders nothing on the way; only the ghost's label renders, once per grid step (KV-06: never per frame)
    expect({ ...travel, DragLayer: 0, commits: 0 }, `renders on the way ${JSON.stringify(travel)}`).toEqual({ Calendar: 0, Body: 0, AllDay: 0, Header: 0, Block: 0, SectionSlot: 0, DragLayer: 0, commits: 0 });
    expect(travel.DragLayer, 'the label: fewer renders than frames').toBeLessThan(30);
    // ten drag frames inside one grid step: 0 renders, 0 commits
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(to.x + (i % 2), to.y + (i % 3));
      await page.waitForTimeout(16);
    }
    const still = await readRenderCount(page);
    expect({ ...still, DragLayer: still.DragLayer - travel.DragLayer, commits: still.commits - travel.commits }, `renders per drag frame ${JSON.stringify(still)}`).toEqual({ Calendar: 0, Body: 0, AllDay: 0, Header: 0, Block: 0, SectionSlot: 0, DragLayer: 0, commits: 0 });
    await page.mouse.up();
    await expect.poll(async () => (await stored(page, 'lernen')).item.start).toBe('14:00');
    expect((await stored(page, 'lernen')).item.end).toBe('15:30');
    await page.waitForTimeout(600);
    const blk = await boxOf(item$(page, 'lernen'));
    const y1530 = (await hourY(page, '15:00')) + ((await hourY(page, '16:00')) - (await hourY(page, '15:00'))) / 2;
    expect(Math.abs(blk.y + blk.height - y1530), 'the block ends at 15:30').toBeLessThanOrEqual(3);
    await picture(page, 'nachher-raster-90', [{ x: blk.x, y: blk.y, w: blk.width, h: blk.height }]);
    // counter-check in the same window: the hover of a block renders it
    await page.mouse.move(blk.x + blk.width / 2, blk.y + 6);
    await expect.poll(async () => (await readRenderCount(page)).Block, 'the hover renders the block (counter-check)').toBeGreaterThan(0);
  });

  test('a timed item of 45 min to „Ganztägig“ keeps 45 as its estimate, and back into the grid it is 45 min again', async ({ page }) => {
    await scene(page);
    await hours(page);
    const mo = await dayRect(page, 'Mo 5');
    // the appointment Mo 10:00–10:45 onto Monday's all-day row
    const from = await grab(page, 'zahnarzt');
    const label = await dragAndRead(page, from, { x: from.x, y: mo.y + mo.h + 14 });
    expect(label).toContain('ganztägig');
    await expect.poll(async () => (await stored(page, 'zahnarzt')).item.durationMin).toBe(45);
    expect((await stored(page, 'zahnarzt')).item.start).toBeUndefined();
    // two side by side in Monday's cell: too narrow for the sign (durationSignFits) – the label says it
    await expect.poll(async () => (await item$(page, 'zahnarzt').getAttribute('aria-label')) ?? '').toContain('Dauer etwa 45 min');
    // back into the grid at 15:00: 15:00–15:45 – once the grid stands still (gridStill)
    await gridStill(page, 'zahnarzt');
    const again = await grab(page, 'zahnarzt');
    const top = (await boxOf(item$(page, 'zahnarzt'))).y;
    const back = await dragAndRead(page, again, { x: again.x, y: (await hourY(page, '15:00')) + (again.y - top) + 4 });
    expect(back).toContain('15:00–15:45');
    await expect.poll(async () => (await stored(page, 'zahnarzt')).item.end).toBe('15:45');
    expect((await stored(page, 'zahnarzt')).item.start).toBe('15:00');
  });
});

test.describe('Dauer am iPad: Karte und Abschnitt lesbar (KD7, Lesbarkeit am Touch)', { tag: ['@kalender', '@ipad'] }, () => {
  test('the chip „Dauer“ is a readable touch target, its menu sets the duration (one undo entry); the load text reads whole', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await scene(page);
    await expect(item$(page, 'lesen')).toBeVisible();
    const mi = await sectionOf(page, 'lesen');
    expect(mi.meter).toBe('progressbar Belegung Nachmittagsschicht: 2 h 30 von 4 h geplant');
    const text = page.locator(`${CUR} [data-loadtext]`).first();
    if (await text.count()) await expectLesbar(text, { name: 'Belegung im Abschnitt (iPad)' });
    await item$(page, 'lesen').tap();
    await expect(card(page)).toHaveAttribute('data-detailcard', 'lesen');
    const chip = card(page).getByRole('button', { name: 'Dauer: etwa 1 h' });
    await expectTouchZiel(chip, 44, { name: 'Chip „Dauer“' });
    await expectLesbar(chip.getByText('~1 h'), { name: 'Chip „Dauer“' });
    // r14-gf8 (Überläufe Fund 5): the range's name and its load are two texts – the name gives way first, the load stays whole.
    // Nacharbeit Los 1.1-M (L-78 with r14-kg2 requirement 6, „der Name des Zeitbereichs gibt nach, das „+“ bleibt ganz“): beside
    // the card's name column „Nachmittagsschicht“ ends in „…“ – allowed for the name only, every other rule still applies
    const when = card(page).getByRole('button', { name: 'Zeit: Nachmittagsschicht, 2 h 30 von 4 h geplant' });
    await expectLesbar(when.getByText('Nachmittagsschicht', { exact: true }), {
      name: 'Wann mit Belegung: Name',
      ausnahme: { pruefung: 'abgeschnitten', grund: 'r14-kg2 Anf. 6: der Name des Zeitbereichs gibt neben der Namensspalte nach, die Belegung bleibt ganz' },
    });
    // the sentence where it fits the card, else the short form (rangeLoadText) – whole either way
    await expectLesbar(when.getByText(/^· 2 h 30( von | \/ )4 h/), { name: 'Wann mit Belegung: Belegung' });
    const s0 = await stored(page, 'lesen');
    await chip.tap();
    const half = page.getByRole('menuitemradio', { name: /^30 min/ });
    await expectTouchZiel(half, 44, { name: 'Menü „Dauer“' });
    await half.tap();
    await expect.poll(async () => (await stored(page, 'lesen')).item.durationMin).toBe(30);
    expect((await stored(page, 'lesen')).undo - s0.undo).toBe(1);
    await picture(page, 'nachher-ipad-karte', [await (async () => { const c = await boxOf(card(page)); return { x: c.x, y: c.y, w: c.width, h: c.height }; })()]);
    await closeAll(page);
  });
});

test.describe('Dauer am Handy: Kasterl und Abschnitt (KD7 Anf. 5, V141)', { tag: ['@kalender', '@mobile'] }, () => {
  test('the phone board’s card shows „~1 h“ readable; the phone calendar’s section reads its load', async ({ page }) => {
    await scene(page, '/');
    // at the touch the card's view is the button itself (no data-itemid wrapper): found by its name
    const phoneCard = page.locator(SCENE).getByRole('button', { name: /^Steuer, Dauer etwa 1 h/ }).first();
    const est = phoneCard.locator('[data-duration]');
    await expect(est).toHaveText('~1 h');
    await phoneCard.scrollIntoViewIfNeeded();
    await expectLesbar(est, { name: '„~1 h“ am Handy-Kasterl' });
    const cardBox = await boxOf(phoneCard);
    await picture(page, 'nachher-handy-kasterl', [{ x: cardBox.x, y: cardBox.y, w: cardBox.width, h: cardBox.height }]);
    await gotoReady(page, '/calendar');
    // the phone shows one day (today, Fr 9): Vormittag with 30 min and two without a duration
    await expect(item$(page, 'anruf')).toBeVisible();
    const fr = await sectionOf(page, 'anruf');
    expect(fr.meter).toBe('progressbar Belegung Vormittag: 30 min von 4 h geplant, 2 ohne Dauer');
    expect(fr.fill && fr.track && Math.abs(fr.fill.w - fr.track.w / 8) <= 1, 'the line 12.5 %').toBe(true);
    const text = page.locator(`${CUR} [data-loadtext]`).first();
    if (await text.count()) await expectLesbar(text, { name: 'Belegung im Abschnitt (Handy)' });
    await picture(page, 'nachher-handy-abschnitt', [fr.rect]);
  });
});

/**
 * R13-KD7-B1: the field „eigene“ shows its placeholder and „1 h 30“ whole – the text's width (a canvas in the field's own font)
 * fits the content box, and the typed value does not scroll (scrollWidth ≤ clientWidth). Not expectLesbar: its 120-px rule is for
 * fields of words, this one holds six characters by design.
 */
async function expectDurationFieldWhole(page: Page, path: string): Promise<void> {
  // r14-dz (E45, Robin N283; L-78): the field opens from the choice's „Eigene …“ (before: it stood in the duration's row)
  const pick = page.getByRole('button', { name: /^Dauer, / }).filter({ visible: true }).first();
  await pick.scrollIntoViewIfNeeded();
  await pick.tap();
  await page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitem', { name: 'Eigene …' }).tap();
  const field = page.getByRole('textbox', { name: 'Dauer eigene' }).filter({ visible: true }).first();
  await expect(field).toBeVisible();
  const fit = (f: Locator, text: string) =>
    f.evaluate((el, t) => {
      const input = el as HTMLInputElement;
      const cs = getComputedStyle(input);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // the content box: the field's width less border and padding (an input's clientWidth in Chrome is no help here: it gave the
      // content width already, 66 of 92 px)
      const px = (v: string) => parseFloat(v) || 0;
      const box = input.getBoundingClientRect().width;
      const room = box - px(cs.borderLeftWidth) - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight);
      return { text: t, need: Math.ceil(ctx.measureText(t).width), room, box, scroll: input.scrollWidth, client: input.clientWidth };
    }, text);
  const placeholder = await fit(field, 'eigene');
  expect(placeholder.need, `${path}: placeholder ${JSON.stringify(placeholder)}`).toBeLessThanOrEqual(placeholder.room);
  await field.fill('1 h 30');
  const typed = await fit(field, '1 h 30');
  expect(typed.need, `${path}: „1 h 30“ ${JSON.stringify(typed)}`).toBeLessThanOrEqual(typed.room);
  expect(typed.scroll, `${path}: „1 h 30“ does not scroll ${JSON.stringify(typed)}`).toBeLessThanOrEqual(typed.client);
  await field.fill('');
}

test.describe('Dauer: Feld „eigene“ ganz lesbar (R13-KD7-B1)', { tag: ['@kalender', '@details'] }, () => {
  test('iPad 820: the details’ field „eigene“ shows its placeholder and „1 h 30“ whole', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, '/?item=steuer');
    await expectDurationFieldWhole(page, 'iPad 820');
  });
  test('Handy 390: the details page’s field „eigene“ shows its placeholder and „1 h 30“ whole', { tag: '@mobile' }, async ({ page }) => {
    await scene(page, '/item/steuer');
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expectDurationFieldWhole(page, 'Handy 390');
  });
});
