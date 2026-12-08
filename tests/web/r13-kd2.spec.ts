// r13-kd2 (Auftrag runde13-kalender, Paket KD2 „Zeit und Ordnung ohne neue Daten“; Durchsicht CAL-19, CAL-21, CAL-25, CAL-02
// Lesarten B und C, KV-10 Zeilen 1 und 2, KV-13, KV-16; KD-E9 A vorläufig nach N099):
// - Uhrzeit bleibt (KV-10): a timed item dragged in the band mode onto the same range of another day keeps its time, onto another
//   range it moves to that range's start with the same duration; the ghost's pill names the new time before the release, the
//   landing place stands among the timed items above, where it lands (± 2 px); Umschalt at the release sets only the range;
//   the same for a routine day (moveRecurringDay); at the iPad held at the block (r14-ks: no grip).
// - Ganztägig (KV-13; r13-kd6b KD6b-E1: the sections' order – board key, id, no column groups): the same after a reload; routine days after.
// - A full section (CAL-02 reading C): the landing place is one block high at the bottom, an outline over the last row that
//   hides nothing (every block is reached at its middle, the fill under 0.2), and nothing moves (sections and blocks ± 0.5 px).
// - Fuge (KV-16, CAL-02 reading B): two blocks of the hour grid that follow each other stand 2 px apart, the time geometry stays.
// - Mitscrollen (CAL-25): an end grip drawn to the body's bottom edge scrolls the calendar one way only and the end grows with
//   it; a block drag scrolls only at the edge, never back and forth, and does not jump after the release (A62).
// Test data: the items and rules are replaced in the database (scene), the seed's four columns and three ranges stay
// (Vormittag 08–12, Nachmittagsschicht 13–17, Abendaktivität 18–22). Week KW 41: Mo 5 … So 11 Oct 2026, today Fr 9.
// `KD2_BILDER=<folder>`: pictures of the changed places for the evidence (cut-outs), nothing else changes; `KD2_BILD=vorher` names
// the joint's picture „vorher“ (taken with BLOCK_JOINT_PX 0, the rollback – its case then fails on purpose).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const toast = (page: Page) => page.getByRole('alert');

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });

/** The scene: items, rules and day entries replaced in the database, then the calendar loads again (columns and ranges stay). */
async function scene(page: Page, items: object[], rules: object[] = [], url = '/calendar'): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of a.items) tx.objectStore('items').put(r);
          for (const r of a.rules) tx.objectStore('recurrences').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items, rules },
  );
  await gotoReady(page, url);
}

async function stored(page: Page, store: 'items' | 'recurrence_days', id: string): Promise<Record<string, unknown> | undefined> {
  return page.evaluate(
    ({ s, key }) =>
      new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction(s, 'readonly').objectStore(s).get(key);
          g.onsuccess = () => {
            resolve(g.result as Record<string, unknown> | undefined);
            db.close();
          };
          g.onerror = () => reject(g.error);
        };
      }),
    { s: store, key: id },
  );
}

const storedTime = async (page: Page, id: string) => {
  const it = await stored(page, 'items', id);
  return it ? { date: it.date, start: it.start, end: it.end, timeRangeId: it.timeRangeId } : undefined;
};

interface SectionInfo {
  day: number;
  name: string;
  rect: Rect;
  blocks: { id: string; label: string; rect: Rect }[];
  more: number;
}

/** The time-range sections of the visible page per day column, with their blocks (as r12-fs-kalender). */
async function pageSections(page: Page): Promise<SectionInfo[]> {
  return page.evaluate((cur) => {
    const rectOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const pages = document.querySelectorAll(cur);
    const body = pages[pages.length - 1];
    const out: SectionInfo[] = [];
    [...(body?.children ?? [])].forEach((column, day) => {
      for (const section of column.children) {
        const name = section.getAttribute('aria-label');
        if (!name || name.includes(',')) continue;
        const blocks = [...section.querySelectorAll('[data-itemid]')].map((b) => ({ id: b.getAttribute('data-itemid')!, label: b.getAttribute('aria-label') ?? '', rect: rectOf(b) }));
        const moreLabel = [...section.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? '').find((l) => / weitere in /.test(l));
        out.push({ day, name, rect: rectOf(section), blocks, more: moreLabel ? Number(moreLabel.split(' ')[0]) : 0 });
      }
    });
    return out;
  }, CUR);
}

const sectionOf = async (page: Page, day: number, name: string) => (await pageSections(page)).find((s) => s.day === day && s.name.startsWith(name))!;

/** The shown landing place (opacity > 0.5): its rectangle, whether it lies over the blocks, its fill's alpha and its edge. */
async function shownDock(page: Page): Promise<{ rect: Rect; over: boolean; fillAlpha: number; edge: string } | null> {
  return page.evaluate((scene) => {
    const el = [...document.querySelectorAll(`${scene} [data-caldock]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const alphaOf = (c: string) => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return c === 'transparent' ? 0 : 1;
      const parts = m[1].split(',').map((p) => Number(p.trim()));
      return parts.length > 3 ? parts[3] : 1;
    };
    const fill = el.firstElementChild;
    const fillAlpha = Math.max(alphaOf(getComputedStyle(el).backgroundColor), fill ? alphaOf(getComputedStyle(fill).backgroundColor) * Number(getComputedStyle(fill).opacity) : 0);
    return { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, over: el.hasAttribute('data-caldockover'), fillAlpha, edge: getComputedStyle(el).borderTopStyle };
  }, SCENE);
}

/** For each block: does elementsFromPoint at its middle reach the block itself first (the ghost aside)? The ids that do not. */
async function covered(page: Page, blocks: { id: string; rect: Rect }[]): Promise<string[]> {
  return page.evaluate(
    (list) =>
      list
        .filter(({ id, rect }) => {
          const hits = document.elementsFromPoint(rect.x + rect.w / 2, rect.y + rect.h / 2).filter((e) => !e.closest('[data-dragghost]'));
          return !hits[0] || hits[0].closest('[data-itemid]')?.getAttribute('data-itemid') !== id;
        })
        .map(({ id }) => id),
    blocks,
  );
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
/** The drag has ended: the ghost is gone (after the landing; a press during it would not lift). */
const settled = (page: Page) => expect(page.locator('[data-dragghost]')).toHaveCount(0);
const block = (page: Page, id: string) => page.locator(`${CUR} [data-itemid="${id}"]`).first();
const pill = (page: Page, text: string) => page.locator('[data-dragghost]').getByText(text, { exact: true });

async function rectOf(loc: Locator): Promise<Rect> {
  const b = await boxOf(loc);
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** Where the mouse takes a block: on its title, left, clear of a check at the right. */
async function grabPoint(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + Math.min(24, b.width / 4), y: b.y + Math.min(10, b.height / 2) };
}

/** A point in a section: its horizontal middle, `f` of its height down. */
const inSection = (s: SectionInfo, f = 0.5): Point => ({ x: s.rect.x + s.rect.w / 2, y: s.rect.y + s.rect.h * f });

/** `KD2_BILDER=<folder>`: a cut-out picture for the evidence. */
async function picture(page: Page, name: string, clip: Rect): Promise<void> {
  const dir = process.env.KD2_BILDER;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: Math.max(0, clip.x), y: Math.max(0, clip.y), width: clip.w, height: clip.h } });
}

/** Mouse drag in two legs with a pause at `via` (the drag stands on its target there) – `during` runs at the end, before the release. */
async function mouseHold(page: Page, from: Point, to: Point, during: () => Promise<void>): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 20, from.y + ((to.y - from.y) * i) / 20);
    await page.waitForTimeout(16);
  }
  await during();
  await page.mouse.up();
}

const MI = 2;
const FR = 4;

/** KV-10 scene: „Zahnarzt“ Di 14:30–15:15; on Mi in „Nachmittagsschicht“ a timed one (13:30) and two without a time. */
const TIME_ITEMS = () => [
  item('zahn', 'col-2', 'Zahnarzt', { kind: 'event', date: '2026-10-06', start: '14:30', end: '15:15' }),
  item('physio', 'col-2', 'Physio', { kind: 'event', date: '2026-10-07', start: '13:30', end: '14:00' }),
  item('einkauf', 'col-4', 'Einkauf', { date: '2026-10-07', timeRangeId: 'tr-nachmittag' }),
  item('lesen', 'col-1', 'Lesen', { date: '2026-10-07', timeRangeId: 'tr-nachmittag' }),
  item('tray', 'col-1', 'Ablage eins'),
];

test.describe('r13-kd2 – Uhrzeit bleibt beim Verschieben im Zeitbereiche-Modus (KV-10, CAL-19)', { tag: ['@kalender'] }, () => {
  test('same range on another day: the time stays; the pill names it, the place stands among the timed items above, the block lands there; Strg+Z', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, TIME_ITEMS());
    const target = await sectionOf(page, MI, 'Nachmittag');
    const einkauf = target.blocks.find((b) => b.id === 'einkauf')!;
    const own = await rectOf(block(page, 'zahn'));
    let dock: Rect | null = null;
    await mouseHold(page, await grabPoint(block(page, 'zahn')), inSection(target, 0.7), async () => {
      await expect(pill(page, 'Mi 7. · 14:30–15:15'), 'the pill names the time it keeps').toBeVisible();
      await expect.poll(async () => (await shownDock(page))?.over, 'the place lies over the blocks (among the timed ones)').toBe(true);
      const d = (await shownDock(page))!;
      dock = d.rect;
      // after „Physio“ (13:30), before the two without a time: where „Einkauf“ stands now
      expect(Math.abs(d.rect.y - einkauf.rect.y), `the place at the second slot (${d.rect.y} vs ${einkauf.rect.y})`).toBeLessThanOrEqual(1);
      expect(Math.abs(d.rect.h - own.h), 'as tall as the timed block').toBeLessThanOrEqual(1);
      expect(d.fillAlpha, 'a faint wash').toBeLessThan(0.2);
      expect(d.edge, 'a dashed edge').toBe('dashed');
      expect(await covered(page, target.blocks), 'nothing covered').toEqual([]);
      await picture(page, 'nachher-uhrzeit-bleibt', { x: target.rect.x - 160, y: target.rect.y - 40, w: target.rect.w + 200, h: target.rect.h + 60 });
    });
    await expect(toast(page)).toContainText('Tag geändert');
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-07', start: '14:30', end: '15:15', timeRangeId: undefined });
    await expect
      .poll(async () => {
        const r = await rectOf(block(page, 'zahn'));
        return Math.max(Math.abs(r.y - dock!.y), Math.abs(r.x - dock!.x));
      }, 'the block on its landing place (± 2 px)')
      .toBeLessThanOrEqual(2);
    const after = await sectionOf(page, MI, 'Nachmittag');
    expect(after.blocks.map((b) => b.id), 'timed first by start, then the others').toEqual(['physio', 'zahn', 'einkauf', 'lesen']);
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toContainText('Rückgängig: Tag geändert');
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-06', start: '14:30', end: '15:15', timeRangeId: undefined });
  });

  test('another range: to its start with the same duration – the pill shows the new time before the release', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, TIME_ITEMS());
    const target = await sectionOf(page, MI, 'Abend');
    let dock: Rect | null = null;
    await mouseHold(page, await grabPoint(block(page, 'zahn')), inSection(target, 0.3), async () => {
      await expect(pill(page, 'Mi 7. · 18:00–18:45')).toBeVisible();
      await expect.poll(async () => (await shownDock(page))?.rect ?? null).not.toBeNull();
      dock = (await shownDock(page))!.rect;
    });
    await expect(toast(page)).toContainText('Uhrzeit gesetzt');
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-07', start: '18:00', end: '18:45', timeRangeId: undefined });
    await expect.poll(async () => Math.abs((await rectOf(block(page, 'zahn'))).y - dock!.y), 'on its landing place').toBeLessThanOrEqual(2);
    // the same day, another range: the time follows the range too
    await settled(page);
    const vm = await sectionOf(page, MI, 'Vormittag');
    await mouseDrag(page, await grabPoint(block(page, 'zahn')), inSection(vm, 0.4), { steps: 20 });
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-07', start: '08:00', end: '08:45', timeRangeId: undefined });
  });

  test('Umschalt at the release sets only the range: the pill names it, the place moves to the end; stored without a time', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, TIME_ITEMS());
    const target = await sectionOf(page, MI, 'Nachmittag');
    const lastBottom = Math.max(...target.blocks.map((b) => b.rect.y + b.rect.h));
    await mouseHold(page, await grabPoint(block(page, 'zahn')), inSection(target, 0.7), async () => {
      await expect(pill(page, 'Mi 7. · 14:30–15:15')).toBeVisible();
      await page.keyboard.down('Shift');
      await expect(pill(page, 'Mi 7. · Nachmittagsschicht'), 'with Umschalt: the range').toBeVisible();
      await expect.poll(async () => (await shownDock(page))?.rect.y ?? 0, 'the place below the last block').toBeGreaterThanOrEqual(lastBottom - 0.5);
      expect((await shownDock(page))!.over).toBe(false);
    });
    await page.keyboard.up('Shift');
    await expect(toast(page)).toContainText('In Zeitbereich gelegt');
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-07', start: undefined, end: undefined, timeRangeId: 'tr-nachmittag' });
    const after = await sectionOf(page, MI, 'Nachmittag');
    expect(after.blocks.map((b) => b.id).at(-1), 'the last one without a time (V291-B)').toBe('zahn');
  });

  test('a routine day with a clock time: the same range of another day of its week keeps it, another range takes its start', { tag: '@desktop' }, async ({ page }) => {
    const rule = { id: 'rt-t', seriesId: 'rt-t', title: 'Morgenlauf', columnId: 'col-3', counts: true, unit: 'day', every: 1, from: '2026-09-14', start: '07:00', end: '07:30', createdAt: 1, updatedAt: 1 };
    await scene(page, [item('tray', 'col-1', 'Ablage eins')], [rule]);
    const day = (key: string) => page.locator(`${CUR} [data-routineday="rt-t|${key}"]`);
    await expect(day('2026-10-10')).toHaveCount(1);
    // Sa 10 (Vormittag, the nearest range of 07:00) → So 11, Vormittag: 07:00–07:30 stays
    const so = await sectionOf(page, 6, 'Vormittag');
    await mouseHold(page, await grabPoint(day('2026-10-10')), inSection(so, 0.75), async () => {
      await expect(pill(page, 'So 11. · 07:00–07:30')).toBeVisible();
    });
    await expect.poll(async () => (await stored(page, 'recurrence_days', 'rt-t~2026-10-10'))?.movedDate).toBe('2026-10-11');
    const entry = await stored(page, 'recurrence_days', 'rt-t~2026-10-10');
    expect(entry?.movedTimeRangeId, 'no range instead of the time').toBeUndefined();
    expect(entry?.movedStart, 'the rule’s time (no own time stored)').toBeUndefined();
    // Fr 9 (today) → Fr, Abendaktivität: 18:00–18:30
    await settled(page);
    const abend = await sectionOf(page, FR, 'Abend');
    await mouseHold(page, await grabPoint(day('2026-10-09')), inSection(abend, 0.3), async () => {
      await expect(pill(page, 'Fr 9. · 18:00–18:30')).toBeVisible();
    });
    await expect.poll(async () => (await stored(page, 'recurrence_days', 'rt-t~2026-10-09'))?.movedStart).toBe('18:00');
    expect((await stored(page, 'recurrence_days', 'rt-t~2026-10-09'))?.movedEnd).toBe('18:30');
  });
});

// r14-ks (E22, L-78): at the iPad the block is held at its body (no grip any more – before a tap showed its grip, which dragged)
test.describe('r13-kd2 – Uhrzeit bleibt am iPad (Halten, Touch)', { tag: ['@kalender'] }, () => {
  test('held at its body: the same range on another day keeps the time, the pill names it before the finger lifts', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, TIME_ITEMS());
    const zahn = block(page, 'zahn');
    const p = await grabPoint(zahn);
    await page.touchscreen.tap(p.x, p.y);
    await expect(zahn.locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
    const card = page.locator(`${SCENE} [data-detailcard]`);
    await expect(card, 'the tap opens the card').toHaveCount(1);
    await page.waitForTimeout(300);
    // a point of the block itself (the card may stand over a part of it): not its checkbox, not an edge handle
    const from = await zahn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (let y = r.top + 4; y <= r.bottom - 4; y += 3)
        for (let x = r.left + 6; x <= r.right - 6; x += 3) {
          const at = document.elementFromPoint(x, y);
          if (at && el.contains(at) && !at.closest('[data-checkfor], [data-calhandle]')) return { x, y };
        }
      return null;
    });
    expect(from, 'a point of the block beside the card').not.toBeNull();
    const target = await sectionOf(page, MI, 'Nachmittag');
    const to = inSection(target, 0.7);
    await touchDrag(page, from!, to, {
      steps: 24,
      hold: true,
      during: async () => {
        await expect(pill(page, 'Mi 7. · 14:30–15:15')).toBeVisible();
        // R13-KD2-B2: while the block is dragged at the touch the card is out of sight (it hid the landing place), still open
        await expect(card).toHaveCount(1);
        const seen = await card.evaluate((el) => {
          let o = 1;
          for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
          return o;
        });
        expect(seen, 'the card’s opacity during the touch drag').toBe(0);
      },
    });
    await expect.poll(() => storedTime(page, 'zahn')).toEqual({ date: '2026-10-07', start: '14:30', end: '15:15', timeRangeId: undefined });
    await expect(card, 'closed after the drag').toHaveCount(0);
  });
});

test.describe('r13-kd2 – Ganztägig fest geordnet (KV-13, CAL-21)', { tag: ['@kalender'] }, () => {
  test('board key, id (KD6b-E1, no column groups) – the same after a reload; routine days after the day’s own items', { tag: '@desktop' }, async ({ page }) => {
    // ids in load order g1…g4 (IndexedDB returns them by key); r13-kd6b (KD6b-E1): by key across columns – KD2 grouped by column first
    const items = [
      { ...item('g1', 'col-3', 'Sport eins', { date: '2026-10-05' }), sortKey: 'a0' },
      { ...item('g2', 'col-1', 'Projekt spät', { date: '2026-10-05' }), sortKey: 'a5' },
      { ...item('g3', 'col-2', 'Medizin', { date: '2026-10-05' }), sortKey: 'a1' },
      { ...item('g4', 'col-1', 'Projekt früh', { date: '2026-10-05' }), sortKey: 'a2' },
    ];
    const rule = { id: 'rt-u', seriesId: 'rt-u', title: 'Lesen', columnId: 'col-1', counts: true, unit: 'day', every: 1, from: '2026-09-14', createdAt: 1, updatedAt: 1 };
    await scene(page, items, [rule]);
    const order = async () => {
      const more = page.locator(`${CUR} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
      if ((await more.count()) > 0) {
        await more.click();
        await page.waitForTimeout(400);
      }
      const ids = ['g1', 'g2', 'g3', 'g4'];
      const rects = await Promise.all(ids.map(async (id) => ({ id, r: await rectOf(block(page, id)) })));
      const routine = await rectOf(page.locator(`${CUR} [data-routineday="rt-u|2026-10-05"]`));
      return { own: rects.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x).map((x) => x.id), routineLast: rects.every((x) => x.r.y < routine.y - 0.5 || (Math.abs(x.r.y - routine.y) <= 0.5 && x.r.x < routine.x)) };
    };
    const first = await order();
    expect(first.own, 'by key: g1 (a0), g3 (a1), g4 (a2), g2 (a5)').toEqual(['g1', 'g3', 'g4', 'g2']);
    expect(first.routineLast, 'the routine day after the own items').toBe(true);
    await page.reload();
    await gotoReady(page, '/calendar');
    expect((await order()).own, 'the same after a reload').toEqual(['g1', 'g3', 'g4', 'g2']);
  });
});

test.describe('r13-kd2 – Landeplatz im vollen Abschnitt (CAL-02 Lesart C)', { tag: ['@kalender'] }, () => {
  test('one block high at the bottom, an outline over the last row that hides nothing; nothing moves; „+ n weitere“ counts on', { tag: '@desktop' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 560 });
    const full = Array.from({ length: 8 }, (_, i) => item(`v${i}`, `col-${(i % 4) + 1}`, `Punkt ${i + 1}`, { date: '2026-10-07', timeRangeId: 'tr-vormittag' }));
    await scene(page, [...full, item('tray', 'col-1', 'Ablage eins')]);
    const before = await sectionOf(page, MI, 'Vormittag');
    expect(before.more, 'a full section').toBeGreaterThan(0);
    const all = async () => (await pageSections(page)).filter((s) => s.day === MI);
    const still = await all();
    const chip = page.locator(`${SCENE} [data-itemid="tray"][aria-label$=", Ablage"]`);
    const chipBox = await boxOf(chip);
    await mouseHold(page, { x: chipBox.x + Math.min(30, chipBox.width / 2), y: chipBox.y + chipBox.height / 2 }, inSection(before, 0.5), async () => {
      await expect.poll(async () => (await shownDock(page))?.rect ?? null).not.toBeNull();
      const d = (await shownDock(page))!;
      expect(d.rect.h, 'at least one block high').toBeGreaterThanOrEqual(26 - 0.5);
      expect(Math.abs(d.rect.y + d.rect.h - (before.rect.y + before.rect.h - 4)), 'at the bottom of the section').toBeLessThanOrEqual(1);
      expect(d.over, 'over the last line').toBe(true);
      // the section's last line is „+ n weitere“: the place lies over it, and it still takes its press
      const moreLine = page.locator(`${CUR} [role="button"][aria-label$=" weitere in ${before.name} zeigen"]`).first();
      const more = await rectOf(moreLine);
      expect(overlaps(d.rect, more), 'the place over the line „+ n weitere“').toBe(true);
      const atMore = await page.evaluate((r) => document.elementsFromPoint(r.x + r.w / 2, r.y + r.h / 2).filter((e) => !e.closest('[data-dragghost]'))[0]?.closest('[role="button"]')?.getAttribute('aria-label') ?? '', more);
      expect(atMore, '„+ n weitere“ reached at its middle').toMatch(/ weitere in /);
      expect(d.fillAlpha, 'a faint wash (under 0.2)').toBeLessThan(0.2);
      expect(d.edge).toBe('dashed');
      expect(await covered(page, before.blocks), 'every block reached at its middle').toEqual([]);
      const now = await all();
      for (const s of now) {
        const was = still.find((x) => x.name === s.name)!;
        expect(Math.max(Math.abs(s.rect.y - was.rect.y), Math.abs(s.rect.h - was.rect.h)), `${s.name} does not move`).toBeLessThanOrEqual(0.5);
        for (const b of s.blocks) {
          const o = was.blocks.find((x) => x.id === b.id);
          if (o) expect(Math.abs(b.rect.y - o.rect.y), `${b.label} does not move`).toBeLessThanOrEqual(0.5);
        }
      }
      await picture(page, 'nachher-voller-abschnitt', { x: before.rect.x - 40, y: before.rect.y - 30, w: before.rect.w + 80, h: before.rect.h + 50 });
    });
    await expect(toast(page)).toContainText('In Zeitbereich gelegt');
    await expect.poll(async () => (await sectionOf(page, MI, 'Vormittag')).more).toBe(before.more + 1);
  });
});

/** The hour grid: switch, then the y of an hour label's middle (the line of that hour) and px per minute. */
async function hours(page: Page, touch = false): Promise<void> {
  const btn = page.getByRole('button', { name: 'Stunden anzeigen' }).first();
  if (touch) {
    const b = await boxOf(btn);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  } else await btn.click();
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
}

async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.locator(SCENE).getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/** The day body's scroll element: its scrollTop and its box. */
async function body(page: Page): Promise<{ top: number; bottom: number; scroll: number }> {
  return page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let el = pages[pages.length - 1] as HTMLElement | null;
    while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10)) el = el.parentElement;
    const r = el!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, scroll: el!.scrollTop };
  }, CUR);
}

async function scrollBodyTo(page: Page, top: number): Promise<void> {
  await page.evaluate(
    ({ cur, y }) => {
      const pages = document.querySelectorAll(cur);
      let el = pages[pages.length - 1] as HTMLElement | null;
      while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10)) el = el.parentElement;
      if (el) el.scrollTop = y;
    },
    { cur: CUR, y: top },
  );
  await page.waitForTimeout(300);
}

test.describe('r13-kd2 – Fuge zwischen Terminen im Stundenraster (KV-16, CAL-02 Lesart B)', { tag: ['@kalender'] }, () => {
  test('09–10 and 10–11 stand 2 px apart, the time geometry stays; a block after a gap stands on its line', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, [
      item('lauf', 'col-3', 'Lauf', { kind: 'event', date: '2026-10-08', start: '09:00', end: '10:00' }),
      item('dehnen', 'col-3', 'Dehnen', { kind: 'event', date: '2026-10-08', start: '10:00', end: '11:00' }),
      item('duschen', 'col-3', 'Duschen', { kind: 'event', date: '2026-10-08', start: '11:30', end: '12:00' }),
    ]);
    await hours(page);
    const ppm = ((await hourY(page, '11:00')) - (await hourY(page, '10:00'))) / 60;
    await scrollBodyTo(page, Math.round(8.5 * 60 * ppm));
    const y = async (h: string) => hourY(page, h);
    const lauf = await rectOf(block(page, 'lauf'));
    const dehnen = await rectOf(block(page, 'dehnen'));
    const duschen = await rectOf(block(page, 'duschen'));
    // the picture first: KD2_BILD=vorher takes the state with BLOCK_JOINT_PX 0 (the rollback) for the evidence
    await picture(page, `${process.env.KD2_BILD ?? 'nachher'}-fuge`, { x: lauf.x - 70, y: lauf.y - 16, w: lauf.w + 90, h: duschen.y + duschen.h - lauf.y + 32 });
    const gap = dehnen.y - (lauf.y + lauf.h);
    expect(gap, `a visible gap of 2 px (${gap})`).toBeGreaterThanOrEqual(1.5);
    expect(gap).toBeLessThanOrEqual(2.5);
    expect(Math.abs(lauf.y + lauf.h - (await y('10:00'))), 'the first ends on 10:00').toBeLessThanOrEqual(1);
    expect(Math.abs(dehnen.y + dehnen.h - (await y('11:00'))), 'the second still ends on 11:00').toBeLessThanOrEqual(1);
    expect(Math.abs(duschen.y - (await y('11:00')) - 30 * ppm), 'after a gap: on its line (11:30)').toBeLessThanOrEqual(1);
    // R13-KD2-B3: drawn up to 11:00 (the end of „Dehnen“) the time window of the drop stands with the joint – where the block lands
    const from = await grabPoint(block(page, 'duschen'));
    let snap: Rect | undefined;
    await mouseHold(page, from, { x: from.x, y: from.y - 30 * ppm }, async () => {
      await page.waitForTimeout(250);
      await expect(pill(page, 'Do 8. · 11:00–11:30')).toBeVisible();
      snap = await page.evaluate((cur) => {
        const el = [...document.querySelectorAll(`${cur} [data-calsnap]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5);
        const r = el?.getBoundingClientRect();
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : undefined;
      }, CUR);
    });
    await settled(page);
    await expect.poll(() => storedTime(page, 'duschen')).toMatchObject({ start: '11:00', end: '11:30' });
    const landed = await rectOf(block(page, 'duschen'));
    expect(snap, 'the time window shows').toBeDefined();
    expect(Math.abs(landed.y - (await y('11:00')) - 2), 'the block stands 2 px below 11:00 (joint)').toBeLessThanOrEqual(1);
    expect(Math.abs((snap?.y ?? 0) - landed.y), `the time window's top is the block's top (${snap?.y} vs ${landed.y})`).toBeLessThanOrEqual(0.5);
    expect(Math.abs((snap?.y ?? 0) + (snap?.h ?? 0) - (landed.y + landed.h)), 'and its bottom the block’s bottom').toBeLessThanOrEqual(0.5);
  });
});

test.describe('r13-kd2 – Mitscrollen am Griff, Block-Ziehen ohne Hin und Her (CAL-25, A62)', { tag: ['@kalender'] }, () => {
  const SCENE_ITEMS = () => [item('frueh', 'col-1', 'Früh', { kind: 'event', date: '2026-10-05', start: '08:00', end: '09:00' })];

  test('the end grip drawn to the bottom edge: the calendar scrolls one way, the end grows with it, the block renders once per snap step at most (no column, no calendar); saved; Strg+Z', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, ['Calendar', 'Body', 'Block']);
    await scene(page, SCENE_ITEMS());
    await hours(page);
    const ppm = ((await hourY(page, '11:00')) - (await hourY(page, '10:00'))) / 60;
    await scrollBodyTo(page, Math.round(7.5 * 60 * ppm));
    const b0 = await body(page);
    const blk = block(page, 'frueh');
    const r = await rectOf(blk);
    await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2);
    const grips = page.locator(`${CUR} [aria-label="Ende ändern"]`);
    const grip = await grips.evaluateAll(
      (els, rb) =>
        els
          .map((e) => e.getBoundingClientRect())
          .map((g) => ({ x: g.left + g.width / 2, y: g.top + g.height / 2 }))
          .find((g) => g.x > rb.x && g.x < rb.x + rb.w && Math.abs(g.y - (rb.y + rb.h)) < 8) ?? null,
      r,
    );
    expect(grip, 'the block’s end grip').not.toBeNull();
    // the minute at the bottom edge before the drag: the end must reach beyond it
    const bottomMin = (b0.scroll + (b0.bottom - b0.top)) / ppm;
    await page.mouse.move(grip!.x, grip!.y);
    await page.mouse.down();
    const edgeY = b0.bottom - 20;
    for (let i = 1; i <= 16; i++) {
      await page.mouse.move(grip!.x, grip!.y + ((edgeY - grip!.y) * i) / 16);
      await page.waitForTimeout(16);
    }
    // renders from here (the lift of the grip renders the Esc layer and the first step): the hold at the edge only
    await page.waitForTimeout(150);
    const label0 = (await blk.getAttribute('aria-label')) ?? '';
    await startRenderCount(page);
    const samples: number[] = [];
    for (let i = 0; i < 14; i++) {
      samples.push((await body(page)).scroll);
      await page.waitForTimeout(100);
    }
    const label = (await blk.getAttribute('aria-label')) ?? '';
    const counts = await readRenderCount(page);
    await page.mouse.up();
    const minOf = (l: string) => {
      const m = /–(\d\d):(\d\d)/.exec(l);
      return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
    };
    const steps = (minOf(label) - minOf(label0)) / 15;
    expect(steps, `snap steps while held (${label0} → ${label})`).toBeGreaterThan(2);
    expect(counts.Body + counts.Calendar, `no column, no calendar renders (${JSON.stringify(counts)})`).toBe(0);
    expect(counts.Block, `the block once per snap step at most (${steps} steps, ${JSON.stringify(counts)})`).toBeLessThanOrEqual(steps + 1);
    expect(samples[samples.length - 1] - samples[0], `it scrolls (${samples.join(', ')})`).toBeGreaterThan(40);
    for (let i = 1; i < samples.length; i++) expect(samples[i], 'never back').toBeGreaterThanOrEqual(samples[i - 1] - 0.5);
    await expect(toast(page)).toContainText('Dauer geändert');
    const end = String((await storedTime(page, 'frueh'))?.end ?? '00:00');
    const endMin = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
    expect(endMin, `the end beyond the old bottom edge (${end}, ${label})`).toBeGreaterThan(bottomMin);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedTime(page, 'frueh'))?.end).toBe('09:00');
  });

  test('a block drag: in the middle no scrolling, at the bottom edge one way only, back in the middle it stops; no jump after the release', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, SCENE_ITEMS());
    await hours(page);
    const ppm = ((await hourY(page, '11:00')) - (await hourY(page, '10:00'))) / 60;
    await scrollBodyTo(page, Math.round(7.5 * 60 * ppm));
    const b0 = await body(page);
    const from = await grabPoint(block(page, 'frueh'));
    const mid = (b0.top + b0.bottom) / 2;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    let last = from.y;
    const go = async (y: number, steps = 12) => {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x, last + ((y - last) * i) / steps);
        await page.waitForTimeout(16);
      }
      last = y;
    };
    const watch = async (count: number) => {
      const out: number[] = [];
      for (let i = 0; i < count; i++) {
        out.push((await body(page)).scroll);
        await page.waitForTimeout(100);
      }
      return out;
    };
    await go(mid);
    const still = await watch(5);
    expect(Math.max(...still) - Math.min(...still), `no scrolling in the middle (${still.join(', ')})`).toBeLessThanOrEqual(0.5);
    await go(b0.bottom - 20, 16);
    const down = await watch(10);
    expect(down[down.length - 1] - down[0], `scrolls at the edge (${down.join(', ')})`).toBeGreaterThan(20);
    for (let i = 1; i < down.length; i++) expect(down[i], 'never back').toBeGreaterThanOrEqual(down[i - 1] - 0.5);
    await go(mid, 16);
    await page.waitForTimeout(300);
    const stopped = await watch(5);
    expect(Math.max(...stopped) - Math.min(...stopped), `stops in the middle (${stopped.join(', ')})`).toBeLessThanOrEqual(0.5);
    const meta = await page.locator('[data-dragghost]').innerText();
    await page.mouse.up();
    await expect(toast(page)).toContainText('Uhrzeit gesetzt');
    await page.waitForTimeout(400);
    expect(Math.abs((await body(page)).scroll - stopped[stopped.length - 1]), 'no jump after the release').toBeLessThanOrEqual(1);
    const t = await storedTime(page, 'frueh');
    expect(meta, 'the pill named the time it got').toContain(`${t?.start}–${t?.end}`);
  });

  test('iPad: the end grip of the chosen block drawn to the bottom edge by the finger scrolls one way and grows the end', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, SCENE_ITEMS());
    await hours(page, true);
    const ppm = ((await hourY(page, '11:00')) - (await hourY(page, '10:00'))) / 60;
    await scrollBodyTo(page, Math.round(7.5 * 60 * ppm));
    const b0 = await body(page);
    const blk = block(page, 'frueh');
    const r = await rectOf(blk);
    await page.touchscreen.tap(r.x + r.w / 2, r.y + Math.min(14, r.h / 2));
    const grip = page.locator(`${CUR} [aria-label="Ende ändern"]`);
    await expect(grip).toHaveCount(1);
    await page.waitForTimeout(400);
    const g = await boxOf(grip);
    // the top of the grip's zone (inside the block): the detail card below the block may reach over its lower part
    const from = { x: g.x + g.width / 2, y: g.y + 4 };
    const hit = await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.closest('[aria-label]')?.getAttribute('aria-label') ?? '', from);
    expect(hit, 'the finger lands on the end grip').toBe('Ende ändern');
    const samples: number[] = [];
    // small steps (about 14 px): RNGH Web reports a touch move only near the grip's zone, which follows the end – a CDP step of
    // 40 px left the last positions unreported until the finger lifted (a real finger moves continuously)
    await touchDrag(page, from, { x: from.x, y: b0.bottom - 24 }, {
      steps: 48,
      during: async () => {
        for (let i = 0; i < 14; i++) {
          samples.push((await body(page)).scroll);
          await page.waitForTimeout(100);
        }
      },
    });
    expect(samples[samples.length - 1] - samples[0], `it scrolls (${samples.join(', ')})`).toBeGreaterThan(40);
    for (let i = 1; i < samples.length; i++) expect(samples[i], 'never back').toBeGreaterThanOrEqual(samples[i - 1] - 0.5);
    await expect(toast(page)).toContainText('Dauer geändert');
    const end = String((await storedTime(page, 'frueh'))?.end ?? '00:00');
    expect(Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5)), `the end beyond the old bottom edge (${end})`).toBeGreaterThan((b0.scroll + (b0.bottom - b0.top)) / ppm);
  });
});
