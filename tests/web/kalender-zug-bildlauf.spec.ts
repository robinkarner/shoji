// A drag in the calendar never makes the day body jump (r14-pr1, Auftrag runde14-1.1-marke-1, Paket PR1 requirement 1; V146, Robin
// N017 „scrollt auf posistion. das verhält sich noch ordentlich korrupt“). A block is lifted in the hours and in the time ranges,
// with the mouse and with the finger, with the body at the start, in the middle and at the end of its scroll way. Every frame
// counts (rAF recorder), from before the lift until 900 ms after the release:
// - pointer outside the band at the body's top or bottom (AUTO_SCROLL): the scroll moves by 0 px;
// - pointer in the band: it moves only the band's way, never back;
// - after the release it stands where it stood at the pointer's up (± 1 px) – also when let go in the band while it runs;
// - the page around it (the window, the body sideways) never moves at all;
// - paging at the day edge under the drag leaves the scroll where it is;
// - one single move into the band or out of it is enough (R14-PR1-B1, src/ui/calendar/lostMove.web.ts).
// Only in the @timing twin: no step of a frame is larger than the band's top speed times the frame's duration plus 2 px.
// The counter case moves the body by hand during a drag: the same evaluation must name it.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items and time ranges replaced in the database.

import type { CDPSession, Page } from '@playwright/test';

import { AUTO_SCROLL } from '../../src/core/physics/autoScroll';
import { type KalenderModus, kalenderModus } from './ansicht';
import { expect, gotoReady, holdUntilLifted, isTimingRun, type Point, test, TIMING_TWINS } from './fixtures';
import { CUR, SCENE, shownDays } from './kalenderWoche';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const TODAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

type Where = 'Anfang' | 'Mitte' | 'Ende';
const PLACE: Record<Where, string> = { Anfang: 'am Anfang', Mitte: 'in der Mitte', Ende: 'am Ende' };
type Kind = 'mouse' | 'touch';
const kindNow = (): Kind => (test.info().project.name === 'desktop' ? 'mouse' : 'touch');
const zoneOf = (kind: Kind) => (kind === 'mouse' ? AUTO_SCROLL.zoneMouse : AUTO_SCROLL.zoneTouch);
const vmaxOf = (kind: Kind) => (kind === 'mouse' ? AUTO_SCROLL.vmaxMouse : AUTO_SCROLL.vmaxTouch);

const two = (n: number) => String(n).padStart(2, '0');
/** 22 ranges of an hour: at least 64 px each, so the time ranges have a long scroll way in every window of the projects. */
const RANGES = Array.from({ length: 22 }, (_, i) => ({ id: `zr-${two(i)}`, name: `Abschnitt ${i + 1}`, from: `${two(1 + i)}:00`, to: `${two(2 + i)}:00`, order: i }));
const item = (id: string, i: number, extra: object) => ({ id, title: `Block ${i + 1}`, columnId: `col-${(i % 4) + 1}`, week: '2026-W41', sortKey: `a${two(i)}`, createdAt: T, updatedAt: T, date: TODAY, ...extra });
/** Hours: a block of an hour every two hours. Time ranges: one task in every second range. One is in view wherever the body stands. */
const ITEMS: Record<KalenderModus, object[]> = {
  Stunden: Array.from({ length: 12 }, (_, i) => item(`zug-h${two(i)}`, i, { start: `${two(i * 2)}:00`, end: `${two(i * 2 + 1)}:00` })),
  Zeitbereiche: Array.from({ length: 11 },(_, i) => item(`zug-z${two(i)}`, i, { timeRangeId: `zr-${two(i * 2)}` })),
};

interface Frame {
  /** The frame's own time (rAF), ms. */
  t: number;
  scroll: number;
  /** The last pointer y before this frame. */
  y: number;
  /** Everything around the body that must never move: the window, the body sideways, further scroll containers. */
  outer: number;
}

interface Recording {
  frames: Frame[];
  /** The body's scroll at the pointer's up (read before the app sees the event); the up's time. */
  upScroll: number | null;
  upAt: number | null;
}

/** What the spec puts on the page's window: the day body's scroll element, the calendar page in it, the running recording. */
interface TestWindow {
  __zugBody: () => HTMLElement;
  __zugPage: () => HTMLElement;
  __zug: Recording & { on: boolean; y: number };
}

/** The items and time ranges replaced in the database, the calendar in `mode`. */
async function scene(page: Page, mode: KalenderModus): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    ({ items, ranges }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'time_ranges'], 'readwrite');
          for (const name of ['items', 'recurrences', 'recurrence_days', 'time_ranges']) tx.objectStore(name).clear();
          for (const r of items) tx.objectStore('items').put(r);
          for (const r of ranges) tx.objectStore('time_ranges').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: ITEMS[mode], ranges: RANGES },
  );
  await gotoReady(page, '/calendar');
  await kalenderModus(page, mode);
  await expect(page.locator(`${CUR} [data-itemid^="zug-"]`).first()).toBeAttached({ timeout: 30_000 });
  await page.evaluate((cur) => {
    const w = window as unknown as TestWindow;
    w.__zugPage = () => [...document.querySelectorAll<HTMLElement>(cur)].at(-1)!;
    w.__zugBody = () => {
      let el: HTMLElement | null = w.__zugPage();
      while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
      if (!el) throw new Error('kein Bildlauf über der Seite');
      return el;
    };
  }, CUR);
  await frames(page, 400);
}

interface Body {
  top: number;
  /** Where the lower band ends while an item is lifted: the „Löschen“ bar's top edge, else the body's bottom (viewEndAbove). */
  end: number;
  left: number;
  right: number;
  scroll: number;
  max: number;
}

/** The day body: its box, where its bands lie while an item is lifted, its scroll. */
async function body(page: Page): Promise<Body> {
  return page.evaluate((sc) => {
    const w = window as unknown as TestWindow;
    const el = w.__zugBody();
    const r = el.getBoundingClientRect();
    const days = w.__zugPage().getBoundingClientRect();
    const bar = document.querySelector(`${sc} [data-deletebar]`)?.getBoundingClientRect();
    const end = bar && bar.height > 0 && bar.top < r.bottom ? bar.top : r.bottom;
    return { top: r.top, end, left: Math.max(r.left, days.left), right: Math.min(r.right, days.right), scroll: el.scrollTop, max: el.scrollHeight - el.clientHeight };
  }, SCENE);
}

/** The body scrolled to `y`, as a user leaves it before any drag. */
async function scrollBodyTo(page: Page, y: number): Promise<void> {
  await page.evaluate((to) => void ((window as unknown as TestWindow).__zugBody().scrollTop = to), y);
  await frames(page, 300);
  expect(Math.abs((await body(page)).scroll - y), 'der Bildlauf steht').toBeLessThanOrEqual(1);
}

async function scrollTo(page: Page, where: Where): Promise<void> {
  const { max } = await body(page);
  await scrollBodyTo(page, where === 'Anfang' ? 0 : where === 'Ende' ? max : Math.round(max / 2));
}

/** At least `ms` by the page's own frames, and at least ten frames: what would move the body by itself has had its time. */
async function frames(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    (min) =>
      new Promise<void>((resolve) => {
        const t0 = performance.now();
        let n = 0;
        const step = () => {
          n += 1;
          if (n >= 10 && performance.now() - t0 >= min) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    ms,
  );
}

/** The block nearest to the middle of the body's view, and a point of it that takes the press (not its checkbox, not its edges). */
async function blockToLift(page: Page, b: Body, zone: number): Promise<Point> {
  const hit = await page.evaluate(
    ({ from, to }) => {
      const mid = (from + to) / 2;
      const found: { x: number; y: number; d: number }[] = [];
      for (const el of (window as unknown as TestWindow).__zugPage().querySelectorAll('[data-itemid^="zug-"]')) {
        const r = el.getBoundingClientRect();
        for (let y = r.top + 6; y <= r.bottom - 6; y += 3) {
          if (y < from || y > to) continue;
          const x = r.left + Math.min(20, r.width / 3);
          const at = document.elementFromPoint(x, y);
          if (!at || !el.contains(at) || at.closest('[data-checkfor], [data-calhandle]')) continue;
          found.push({ x, y, d: Math.abs(y - mid) });
        }
      }
      return found.sort((p, q) => p.d - q.d)[0] ?? null;
    },
    { from: b.top + zone + 24, to: b.end - zone - 24 },
  );
  if (!hit) throw new Error('kein Block außerhalb der Randzonen im Bild');
  return { x: hit.x, y: hit.y };
}

/** Starts the frame recorder: per frame the body's scroll and the last pointer y; at the pointer's up the scroll it finds. */
async function record(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    const own = w.__zugBody();
    const around: Element[] = [];
    for (let p = own.parentElement; p; p = p.parentElement) around.push(p);
    const z: TestWindow['__zug'] = { on: true, y: Number.NaN, frames: [], upScroll: null, upAt: null };
    w.__zug = z;
    const move = (e: Event) => {
      const p = e instanceof PointerEvent ? e : (e as TouchEvent).touches[0];
      if (z.on && p) z.y = p.clientY;
    };
    const up = () => {
      if (!z.on || z.upAt !== null) return;
      z.upScroll = own.scrollTop;
      z.upAt = performance.now();
    };
    for (const name of ['pointerdown', 'pointermove', 'touchstart', 'touchmove']) window.addEventListener(name, move, { capture: true, passive: true });
    for (const name of ['pointerup', 'touchend', 'pointercancel', 'touchcancel']) window.addEventListener(name, up, { capture: true, passive: true });
    const tick = (t: number) => {
      if (!z.on) return;
      const outer = around.reduce((sum, p) => sum + Math.abs(p.scrollTop) + Math.abs(p.scrollLeft), Math.abs(own.scrollLeft) + Math.abs(window.scrollX) + Math.abs(window.scrollY));
      z.frames.push({ t, scroll: own.scrollTop, y: z.y, outer });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function recorded(page: Page): Promise<Recording> {
  return page.evaluate(() => {
    const z = (window as unknown as TestWindow).__zug;
    z.on = false;
    return { frames: z.frames, upScroll: z.upScroll, upAt: z.upAt };
  });
}

/** Which band the pointer is in: -1 the top one, 1 the bottom one, 0 none (1 px of rounding counts as the band). */
function bandAt(y: number, b: Body, zone: number): -1 | 0 | 1 {
  if (!(y >= b.top - 1 && y <= b.end + 1)) return 0;
  if (y < b.top + zone + 1) return -1;
  if (y > b.end - zone - 1) return 1;
  return 0;
}

interface Result {
  /** Every movement of the body that the rules do not allow. */
  wrong: string[];
  /** Frames with the pointer outside the bands / inside, px moved up and down in the bands. */
  outside: number;
  inside: number;
  up: number;
  down: number;
  /** The largest step in a frame over what the top speed allows in it (px; negative = below it). */
  over: number;
  overAt: string;
}

/**
 * Evaluates the frames of one drag. A frame's movement comes from the app's frame loop of this frame or of the one before
 * (whichever of the two callbacks runs first), so the bands of both count, and the longer of the two frames bounds the step.
 */
function evaluate(rec: Recording, b: Body, kind: Kind): Result {
  const zone = zoneOf(kind);
  const vmax = vmaxOf(kind);
  const out: Result = { wrong: [], outside: 0, inside: 0, up: 0, down: 0, over: -Infinity, overAt: '' };
  const f = rec.frames;
  for (let i = 1; i < f.length; i++) {
    const at = `Bild ${i} (${Math.round(f[i].t - f[0].t)} ms, Zeiger y ${Math.round(f[i].y)})`;
    if (f[i].outer !== f[0].outer) out.wrong.push(`${at}: die Seite um den Tageskörper rückt (${f[0].outer} → ${f[i].outer})`);
    const d = f[i].scroll - f[i - 1].scroll;
    if (rec.upAt !== null && rec.upScroll !== null && f[i].t >= rec.upAt) {
      // after the release: where it stood at the up, ± 1 px
      if (Math.abs(f[i].scroll - rec.upScroll) > 1) out.wrong.push(`${at}: nach dem Loslassen ${rec.upScroll} → ${f[i].scroll}`);
      continue;
    }
    const bands = [bandAt(f[i - 1].y, b, zone), bandAt(f[i].y, b, zone)];
    if (bands[0] === 0 && bands[1] === 0) {
      out.outside += 1;
      if (d !== 0) out.wrong.push(`${at}: außerhalb der Randzone ${f[i - 1].scroll} → ${f[i].scroll}`);
      continue;
    }
    out.inside += 1;
    if (d > 0) out.down += d;
    else out.up -= d;
    if ((d > 0 && !bands.includes(1)) || (d < 0 && !bands.includes(-1))) out.wrong.push(`${at}: gegen die Randzone ${f[i - 1].scroll} → ${f[i].scroll}`);
    const frameMs = Math.max(f[i].t - f[i - 1].t, i > 1 ? f[i - 1].t - f[i - 2].t : 0);
    const over = Math.abs(d) - ((vmax * frameMs) / 1000 + 2);
    if (d !== 0 && over > out.over) {
      out.over = over;
      out.overAt = `${at}: ${d} px in ${Math.round(frameMs * 10) / 10} ms`;
    }
  }
  return out;
}

/** The evaluation, its numbers noted in the report, and no movement the rules do not allow. */
function expectCalm(rec: Recording, b: Body, kind: Kind): Result {
  const r = evaluate(rec, b, kind);
  test.info().annotations.push({ type: 'Messung', description: JSON.stringify({ bilder: rec.frames.length, aussen: r.outside, randzone: r.inside, hinauf: r.up, hinunter: r.down, max: b.max, schritt: r.overAt }) });
  expect(r.wrong.slice(0, 8), `unerlaubte Bewegungen (${r.wrong.length} von ${rec.frames.length} Bildern)`).toEqual([]);
  expect(rec.upAt, 'das Loslassen wurde gesehen').not.toBeNull();
  expect(r.outside, 'Bilder außerhalb der Randzone').toBeGreaterThanOrEqual(10);
  return r;
}

/** One pointer that lifts, moves and lets go: the mouse at the block, the finger after the hold (r14-ks, E22). */
class Hand {
  private cdp: CDPSession | null = null;
  private at: Point = { x: 0, y: 0 };
  /** A second finger that rests on the screen (it never leads the drag). */
  private second: Point | null = null;
  constructor(
    private readonly page: Page,
    private readonly kind: Kind,
  ) {}

  private async touch(type: 'touchStart' | 'touchMove', p: Point): Promise<void> {
    const points = [{ x: p.x, y: p.y, id: 1 }];
    if (this.second) points.push({ ...this.second, id: 2 });
    await this.cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  }

  async lift(at: Point): Promise<void> {
    this.at = at;
    if (this.kind === 'mouse') {
      await this.page.mouse.move(at.x, at.y);
      await this.page.mouse.down();
      await this.to({ x: at.x + 6, y: at.y + 4 }, 4);
    } else {
      this.cdp = await this.page.context().newCDPSession(this.page);
      await this.touch('touchStart', at);
    }
    expect(await holdUntilLifted(this.page), 'der Block ist gehoben').toBe(true);
  }

  /** To `p` in `steps` moves 16 ms apart (1 = one leap, as a fast hand whose moves the browser merges). */
  async to(p: Point, steps: number): Promise<void> {
    const from = this.at;
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((p.x - from.x) * i) / steps;
      const y = from.y + ((p.y - from.y) * i) / steps;
      if (this.kind === 'mouse') await this.page.mouse.move(x, y);
      else await this.touch('touchMove', { x, y });
      await this.page.waitForTimeout(16);
    }
    this.at = p;
  }

  /** A second finger goes down at `from` and moves to `to`; the first stays where it is. */
  async secondFinger(from: Point, to: Point): Promise<void> {
    this.second = from;
    await this.touch('touchStart', this.at);
    for (let i = 1; i <= 10; i++) {
      this.second = { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 };
      await this.touch('touchMove', this.at);
      await this.page.waitForTimeout(16);
    }
  }

  async up(): Promise<void> {
    if (this.kind === 'mouse') return this.page.mouse.up();
    await this.cdp!.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await this.cdp!.detach();
    this.cdp = null;
  }
}

/** Waits until the body has moved `px` in `dir` from `from`, or stands at its end there (its own limit, with the bar's room). */
async function scrolled(page: Page, from: number, dir: -1 | 1, px: number): Promise<void> {
  await expect
    .poll(async () => {
      const b = await body(page);
      return (b.scroll - from) * dir >= px || (dir < 0 ? b.scroll <= 1 : b.scroll >= b.max - 1);
    }, { message: `der Bildlauf läuft in der Randzone ${dir < 0 ? 'oben' : 'unten'}`, timeout: 15_000 })
    .toBe(true);
}

/** How far a stay in a band moves the body before the pointer goes deeper or leaves it (px). */
const WAY = 60;

interface DragOptions {
  /** The counter case: the test moves the body by hand while the pointer rests outside the bands. */
  jump?: boolean;
  /** The drag goes over the day edge instead of into the bands: the calendar pages on under it. */
  flip?: boolean;
}

/** One drag through the body: free, at the bands' edge, into the band, out again, and let go. Returns the recording. */
async function drag(page: Page, where: Where, kind: Kind, opts: DragOptions = {}): Promise<{ rec: Recording; b: Body }> {
  const zone = zoneOf(kind);
  const b = await body(page);
  const block = await blockToLift(page, b, zone);
  // the pointer stays clear of the day edges (they page) – the block's day and the one beside it, where there is one
  const inside = (x: number) => Math.min(Math.max(x, b.left + 56), b.right - 56);
  const x0 = inside(block.x);
  const side = inside(x0 + (x0 < (b.left + b.right) / 2 ? 160 : -160));
  const midY = (b.top + b.end) / 2;
  // 6 px inside the free middle: the band itself begins right beside it
  const highest = b.top + zone + 6;
  const lowest = b.end - zone - 6;
  const bandY = { [-1]: b.top + zone / 2, [1]: b.end - zone / 2 };
  const hand = new Hand(page, kind);
  const letGo = async () => {
    await hand.up();
    await frames(page, 900);
    return { rec: await recorded(page), b };
  };

  await record(page);
  await frames(page, 100);
  await hand.lift(block);
  // free: across the days and up and down, slow and in leaps, resting at the bands' edges
  await hand.to({ x: side, y: midY }, 12);
  await hand.to({ x: x0, y: highest }, 1);
  await frames(page, 400);
  await hand.to({ x: side, y: lowest }, 1);
  await frames(page, 400);
  await hand.to({ x: x0, y: midY }, 8);
  if (opts.jump) {
    await page.evaluate(() => void ((window as unknown as TestWindow).__zugBody().scrollTop += 12));
    await frames(page, 200);
  }
  if (opts.flip) {
    const days = await shownDays(page);
    await hand.to({ x: b.right - 8, y: midY }, 10);
    await expect.poll(() => shownDays(page), { message: 'der Kalender blättert am Tagesrand weiter' }).not.toEqual(days);
    await hand.to({ x: x0, y: midY }, 8);
    await frames(page, 500);
    return letGo();
  }

  // into the bands: from the start down, from the end up, in the middle both ways; what has no way left does not move
  const stays: (-1 | 1)[] = where === 'Anfang' ? [-1, 1] : [1, -1];
  for (const [k, dir] of stays.entries()) {
    const from = (await body(page)).scroll;
    await hand.to({ x: x0, y: bandY[dir] }, 6);
    const noWay = (where === 'Anfang' && dir < 0) || (where === 'Ende' && dir > 0);
    if (noWay) await frames(page, 500);
    else await scrolled(page, from, dir, WAY);
    // in the middle the second stay is let go in the band, while the body runs
    if (k === 1 && where === 'Mitte') return letGo();
    // nearly at the body's edge the band runs at nearly its top speed
    if (!noWay) {
      const deep = (await body(page)).scroll;
      await hand.to({ x: x0, y: dir < 0 ? b.top + 4 : b.end - 4 }, 3);
      await scrolled(page, deep, dir, WAY);
    }
    // out of the band: it stands
    await hand.to({ x: x0, y: midY }, 4);
    await frames(page, 300);
  }
  return letGo();
}

/**
 * The body scrolled so that a block's lower edge stands 10 px below the middle of the bottom band; a press point of it above the
 * band. So the band's middle lies in the block's own box.
 */
async function blockAtBand(page: Page, zone: number): Promise<{ at: Point; b: Body }> {
  await scrollTo(page, 'Mitte');
  const edge = (b: Body) => b.end - zone / 2 + 10;
  const before = await body(page);
  const way = await page.evaluate((y) => {
    const bottoms = [...(window as unknown as TestWindow).__zugPage().querySelectorAll('[data-itemid^="zug-"]')].map((el) => el.getBoundingClientRect().bottom);
    return Math.min(...bottoms.filter((bottom) => bottom > y)) - y;
  }, edge(before));
  await scrollBodyTo(page, before.scroll + way);
  const b = await body(page);
  const at = await page.evaluate((y) => {
    const boxes = [...(window as unknown as TestWindow).__zugPage().querySelectorAll('[data-itemid^="zug-"]')].map((el) => el.getBoundingClientRect());
    const r = boxes.find((box) => Math.abs(box.bottom - y) < 1.5);
    return r ? { x: r.left + Math.min(20, r.width / 3), y: r.top + 8 } : null;
  }, edge(b));
  if (!at) throw new Error('kein Block an der Randzone');
  expect(at.y, 'der Druck liegt außerhalb der Randzone').toBeLessThan(b.end - zone - 1);
  return { at, b };
}

test.describe('Kalender: ein Zug springt nicht im Bildlauf (r14-pr1, V146, N017)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  for (const mode of ['Stunden', 'Zeitbereiche'] as const) {
    for (const where of ['Anfang', 'Mitte', 'Ende'] as const) {
      for (const twin of TIMING_TWINS)
        test(twin.title(`${mode}, Bildlauf ${PLACE[where]}: außerhalb der Randzone 0 px, darin nur eine Richtung, nach dem Loslassen ± 1 px`), twin.details(), async ({ page }) => {
          const kind = kindNow();
          await scene(page, mode);
          expect((await body(page)).max, 'der Tageskörper hat genug Bildlauf').toBeGreaterThanOrEqual(2 * WAY);
          await scrollTo(page, where);
          const { rec, b } = await drag(page, where, kind);
          const r = expectCalm(rec, b, kind);
          // the bands that have a way really ran
          if (where !== 'Ende') expect(r.down, 'in der Randzone unten gelaufen').toBeGreaterThanOrEqual(WAY / 2);
          if (where !== 'Anfang') expect(r.up, 'in der Randzone oben gelaufen').toBeGreaterThanOrEqual(WAY / 2);
          if (isTimingRun()) expect(r.over, `Schritt über Höchsttempo mal Bilddauer plus 2 px (${r.overAt})`).toBeLessThanOrEqual(0);
        });
    }

    test(`${mode}: blättert der Kalender unter dem Zug weiter, bleibt der Bildlauf stehen (0 px)`, async ({ page }) => {
      const kind = kindNow();
      await scene(page, mode);
      await scrollTo(page, 'Mitte');
      const { rec, b } = await drag(page, 'Mitte', kind, { flip: true });
      expect(expectCalm(rec, b, kind).inside, 'nie in einer Randzone').toBe(0);
    });
  }

  // R14-PR1-B1: Gesture Handler (web) drops the one move that crosses the lifted block's own box. Here each of the two leaps is that
  // move, and nothing follows that would mend it (the body scrolls the block away under the resting pointer).
  test('Stunden: eine einzige Bewegung in die Randzone startet den Bildlauf, eine einzige hinaus hält ihn an – auch über den eigenen Platz des Blocks', async ({ page }) => {
    const kind = kindNow();
    const zone = zoneOf(kind);
    await scene(page, 'Stunden');
    const { at, b } = await blockAtBand(page, zone);
    const middle = { x: at.x, y: (b.top + b.end) / 2 };
    const hand = new Hand(page, kind);
    await record(page);
    await hand.lift(at);
    await hand.to(middle, 8);
    await frames(page, 300);
    await hand.to({ x: at.x, y: b.end - zone / 2 }, 1);
    await scrolled(page, b.scroll, 1, WAY);
    await hand.to(middle, 1);
    await frames(page, 700);
    await hand.up();
    await frames(page, 600);
    const r = expectCalm(await recorded(page), b, kind);
    expect(r.down, 'in der Randzone gelaufen').toBeGreaterThanOrEqual(WAY / 2);
  });

  test('Gegenfall: rückt der Tageskörper während des Zugs um 12 px, nennt die Auswertung es', async ({ page }) => {
    const kind = kindNow();
    await scene(page, 'Stunden');
    await scrollTo(page, 'Mitte');
    const { rec, b } = await drag(page, 'Mitte', kind, { jump: true });
    expect(evaluate(rec, b, kind).wrong.join('\n')).toMatch(/außerhalb der Randzone/);
  });
});

test.describe('Kalender: ein Zug am Touch folgt nur seinem Finger (r14-pr1)', { tag: ['@ipad', '@mobile', '@kalender'] }, () => {
  test('ein zweiter Finger führt den Zug nicht: der Geist bleibt beim ersten, der Bildlauf steht', async ({ page }) => {
    const kind = kindNow();
    const zone = zoneOf(kind);
    await scene(page, 'Stunden');
    await scrollTo(page, 'Mitte');
    const b = await body(page);
    const block = await blockToLift(page, b, zone);
    const hand = new Hand(page, kind);
    const ghost = () =>
      page.evaluate(() => {
        const g = [...document.querySelectorAll('[data-dragghost]')].find((el) => Number(getComputedStyle(el).opacity) > 0.01);
        const r = g?.getBoundingClientRect();
        return r ? { x: Math.round(r.x), y: Math.round(r.y) } : null;
      });
    await record(page);
    await hand.lift(block);
    const here = { x: block.x + 24, y: block.y + 20 };
    await hand.to(here, 6);
    await frames(page, 500);
    const before = await ghost();
    expect(before, 'der Geist steht').not.toBeNull();
    // free area of the same body, and down into the band there
    await hand.secondFinger({ x: b.right - 70, y: b.top + zone + 20 }, { x: b.right - 70, y: b.end - zone / 2 });
    await frames(page, 500);
    const after = await ghost();
    // the app may end the drag on a second finger (the ghost goes home) – it never goes to that finger
    if (after) expect(Math.hypot(after.x - before!.x, after.y - before!.y), 'der Geist bleibt beim ersten Finger').toBeLessThanOrEqual(30);
    await hand.up();
    await frames(page, 400);
    const rec = await recorded(page);
    const scrolls = rec.frames.map((f) => f.scroll);
    expect(Math.max(...scrolls) - Math.min(...scrolls), 'der Bildlauf steht').toBe(0);
  });
});
