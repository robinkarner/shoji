// r13-g14 (Robin V395, N088: „man scrollt am pc nämlich immer sehr ungeau und hat aktelle woche fast nie in einer linie“; V418,
// N097: „Knopf und sanftes Einrasten“; Auftrag runde13-gestaltung Paket G14): after a run of the mouse wheel the board glides
// gently to a week boundary within 72 px (never back to or behind where the run began), else it stays; every input during the
// glide stops it where it is. The snap is off in every other spec (fixtures.ts wheelSnapOff); here wheelSnapOn. The specs wait
// for the snap's decision in `window.__appWheelSnap` (src/ui/board/wheelSnap.web.ts), never for a time (L-42).
// Cases (requirement 6): the target rule at the real board (down and up, flush ± 1 px; one notch from a flush boundary is never
// pulled back); a continuous run of notches is one run (R13-G14-B1: one decision after the last notch, never a frame against the
// wheel while it turns); the inputs that stop a glide (wheel, key, pointer); keyboard, scroll bar, the app's own scroll, Shift and
// Ctrl with the wheel start no run; switched off in Einstellungen › Board it never glides, also after a reload, and on again it
// does; the render probe in the glide with its counter case. Desktop 1440 × 900 with the mouse; a finger at the iPad (820 × 1180,
// touch) starts no run.

import { chromium, type Page } from '@playwright/test';

import { WHEEL_SNAP_CAPTURE_PX, WHEEL_SNAP_SCROLLEND_QUIET_MS, wheelSnapGlideMs } from '../../src/core/layout/wheelSnap';
import { currentWeekButton, dailyBackupOff, expect, fixClock, freezeDevServer, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test, touchDrag, wheelSnapOn } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const NOTCH = 120;
/** x inside the KW column at 1440, left of the first column (the rows' free surface there only deselects). */
const KW_X = 30;

interface SnapState {
  phase: 'idle' | 'run' | 'glide';
  wheels: number;
  runs: number;
  decided: number;
  glides: number;
  landed: number;
  aborted: number;
  decidedAt: number;
  off: boolean;
  start: number | null;
  rest: number | null;
  target: number | null;
  endedBy: string | null;
  abortedBy: string | null;
  glideMs: number | null;
}

async function snapState(page: Page): Promise<SnapState> {
  const s = await page.evaluate(() => (window as unknown as { __appWheelSnap?: unknown }).__appWheelSnap ?? null);
  if (!s) throw new Error('window.__appWheelSnap fehlt – Schalter nicht gesetzt?');
  return JSON.parse(JSON.stringify(s)) as SnapState;
}

/** Waits until the snap has decided the run after `before` decisions and any glide has ended. */
async function decided(page: Page, before: number): Promise<SnapState> {
  await page.waitForFunction((n) => {
    const s = (window as unknown as { __appWheelSnap?: { decided: number; phase: string } }).__appWheelSnap;
    return !!s && s.decided > n && s.phase === 'idle';
  }, before);
  return snapState(page);
}

/** Waits (frame by frame) until a glide after `before` has started; false when the run decided without one. */
async function glideStarted(page: Page, before: { glides: number; decided: number }): Promise<boolean> {
  const handle = await page.waitForFunction((n) => {
    const s = (window as unknown as { __appWheelSnap?: { glides: number; decided: number; phase: string } }).__appWheelSnap;
    if (!s) return null;
    if (s.glides > n.glides && s.phase === 'glide') return 'glide';
    if (s.decided > n.decided && s.phase === 'idle') return 'idle';
    return null;
  }, before, { polling: 'raf' });
  return (await handle.jsonValue()) === 'glide';
}

/** The board's scroll offset, read at its scroll node. */
async function offset(page: Page): Promise<number> {
  return page.evaluate((scene) => {
    let el = document.querySelector(`${scene} [data-boardbody]`) as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('no board scroll node');
    return el.scrollTop;
  }, SCENE);
}

/** Sets the offset directly (no wheel: no run) and waits until it stands; a zero wheel first ends the start anchor (r13-g13). */
async function setOffset(page: Page, top: number): Promise<void> {
  await page.evaluate(
    ({ scene, y }) => {
      let el = document.querySelector(`${scene} [data-boardbody]`) as HTMLElement | null;
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      if (!el) throw new Error('no board scroll node');
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 0 }));
      el.scrollTop = y;
    },
    { scene: SCENE, y: top },
  );
  await expect.poll(async () => Math.abs((await offset(page)) - top)).toBeLessThanOrEqual(0.5);
}

/** Waits until the offset stands still over two polls; returns it. */
async function restingOffset(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await offset(page);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return last;
}

/** Offset after two more frames (nothing should move it any more). */
async function offsetAfterFrames(page: Page): Promise<number> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  return offset(page);
}

/**
 * The week boundaries around the current week at the start: the start anchor shows KW 41 flush under the heads at offset `a`; the
 * heights of KW 40 and KW 41 from the mounted rows (the windowing mounts the rows next to the shown ones).
 */
async function boundaries(page: Page): Promise<{ a: number; h40: number; h41: number }> {
  const a = await restingOffset(page);
  const tops = await page.evaluate((scene) => {
    const out: Record<string, number> = {};
    for (const el of document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)) {
      const r = el.getBoundingClientRect();
      const w = el.dataset.boardweek!;
      if (r.height > 0 && (out[w] === undefined || r.top < out[w])) out[w] = r.top;
    }
    return out;
  }, SCENE);
  const t40 = tops['2026-W40'];
  const t41 = tops['2026-W41'];
  const t42 = tops['2026-W42'];
  expect(t40 !== undefined && t41 !== undefined && t42 !== undefined, JSON.stringify(tops)).toBe(true);
  return { a, h40: t41 - t40, h41: t42 - t41 };
}

/** n wheel notches of 120 px over the middle of the board (down > 0). */
async function notches(page: Page, n: number, dir: 1 | -1): Promise<void> {
  for (let i = 0; i < n; i++) await page.mouse.wheel(0, dir * NOTCH);
}

/** The board's scroll node gets the attribute data-g14scroll (for the page scripts below); its rectangle and scroll bar width. */
async function markScrollNode(page: Page): Promise<{ x: number; y: number; w: number; h: number; bar: number }> {
  return page.evaluate((scene) => {
    let el = document.querySelector(`${scene} [data-boardbody]`) as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('no board scroll node');
    el.setAttribute('data-g14scroll', '1');
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, bar: el.offsetWidth - el.clientWidth };
  }, SCENE);
}

/**
 * n notches through CDP, `gapMs` apart, each stamped with its moment and never sent before it (like timedMouse in fixtures.ts:
 * Playwright's wheel waits for the page, its rhythm would follow the page's speed).
 */
async function wheelSeries(page: Page, n: number, gapMs: number, dir: 1 | -1, x: number, y: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const start = Date.now();
    for (let i = 0; i < n; i++) {
      const at = start + i * gapMs;
      const ahead = at - Date.now();
      if (ahead > 0) await new Promise((r) => setTimeout(r, ahead));
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dir * NOTCH, timestamp: at / 1000 });
    }
  } finally {
    await cdp.detach();
  }
}

type Frame = [offset: number, wheels: number, decided: number];

/** Records per frame the offset and the snap's counters, and the moment of every wheel event the page handles. */
async function startRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const el = document.querySelector('[data-g14scroll]') as HTMLElement;
    const rec = { frames: [] as [number, number, number][], wheels: [] as number[], on: true, stop: () => {} };
    const onWheel = () => rec.wheels.push(performance.now());
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    rec.stop = () => {
      rec.on = false;
      window.removeEventListener('wheel', onWheel, { capture: true });
    };
    const frame = () => {
      const s = (window as unknown as { __appWheelSnap: { wheels: number; decided: number } }).__appWheelSnap;
      rec.frames.push([el.scrollTop, s.wheels, s.decided]);
      if (rec.on) requestAnimationFrame(frame);
    };
    (window as unknown as { __g14: typeof rec }).__g14 = rec;
    requestAnimationFrame(frame);
  });
}

async function stopRecorder(page: Page): Promise<{ frames: Frame[]; wheels: number[] }> {
  return page.evaluate(() => {
    const rec = (window as unknown as { __g14: { frames: [number, number, number][]; wheels: number[]; stop: () => void } }).__g14;
    rec.stop();
    return { frames: rec.frames, wheels: rec.wheels };
  });
}

/** Waits until the snap has decided after the wheel event number `wheels` (its counter) and any glide has ended. */
async function decidedAfterWheel(page: Page, wheels: number): Promise<SnapState> {
  await page.waitForFunction((n) => {
    const s = (window as unknown as { __appWheelSnap?: { wheels: number; decidedAt: number; phase: string } }).__appWheelSnap;
    return !!s && s.wheels >= n && s.decidedAt === s.wheels && s.phase === 'idle';
  }, wheels);
  return snapState(page);
}

/** A key of the flag store (IndexedDB „boardy“, table settings), read only. */
async function storedFlag(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(k);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { value?: string } | undefined)?.value);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

/** Einstellungen › Board › „Mausrad rastet an Wochen ein“ on the settings page shown. */
async function switchInSettings(page: Page, on: boolean): Promise<void> {
  const button = page.getByRole('button', { name: `Mausrad rastet an Wochen ein: ${on ? 'An' : 'Aus'}` });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => storedFlag(page, 'view.wheelSnap')).toBe(on ? '1' : '0');
}
async function open(page: Page): Promise<{ a: number; h40: number; h41: number }> {
  await wheelSnapOn(page);
  await gotoReady(page, '/');
  const b = await boundaries(page);
  await page.mouse.move(720, 520);
  return b;
}

/**
 * A run that comes to rest `lead` px before the current week's top (down) or after it (up): `n` notches (3) from n × 120 + lead
 * away. The neighbouring boundary must lie farther from the rest than the current week's top, else that one is the nearest
 * (asserted). `ready` runs once the board stands at the start.
 */
async function runTowardsCurrent(page: Page, b: { a: number; h40: number; h41: number }, dir: 1 | -1, lead: number, ready?: () => Promise<void>, n = 3): Promise<SnapState> {
  const neighbour = dir > 0 ? b.h40 : b.h41;
  expect(neighbour - lead, `the other boundary is farther than ${lead} px (heights ${JSON.stringify(b)})`).toBeGreaterThan(lead);
  await setOffset(page, b.a - dir * (n * NOTCH + lead));
  if (ready) await ready();
  const before = await snapState(page);
  await notches(page, n, dir);
  return before;
}

test.describe('r13-g14 snap after the mouse wheel', { tag: ['@desktop', '@board'] }, () => {
  test('a run that ends near a week boundary glides there flush (± 1 px), down and up; the decision as the core rule says', async ({ page }) => {
    const b = await open(page);
    for (const dir of [1, -1] as const) {
      const before = await runTowardsCurrent(page, b, dir, 40);
      const s = await decided(page, before.decided);
      expect(Math.abs(s.rest! - (b.a - dir * 40)), JSON.stringify(s)).toBeLessThanOrEqual(1);
      expect(Math.abs(s.target! - b.a), JSON.stringify(s)).toBeLessThanOrEqual(1);
      expect(s.glides).toBe(before.glides + 1);
      expect(s.landed).toBe(before.landed + 1);
      expect(Math.abs(s.glideMs! - wheelSnapGlideMs(40)), JSON.stringify(s)).toBeLessThanOrEqual(1);
      expect(Math.abs((await offsetAfterFrames(page)) - b.a), `${dir > 0 ? 'down' : 'up'}: flush at the boundary`).toBeLessThanOrEqual(1);
    }
  });

  test('one notch away from a flush boundary is never pulled back; a far boundary leaves the board where it rests', async ({ page }) => {
    const b = await open(page);
    // down from the flush current week: its own top lies behind the start; the next one counts only within 72 px
    for (const dir of [1, -1] as const) {
      await setOffset(page, b.a);
      const before = await snapState(page);
      await notches(page, 1, dir);
      const s = await decided(page, before.decided);
      const rest = b.a + dir * NOTCH;
      expect(Math.abs(s.rest! - rest), JSON.stringify(s)).toBeLessThanOrEqual(1);
      const ahead = dir > 0 ? b.a + b.h41 : b.a - b.h40;
      const expected = Math.abs(ahead - rest) <= WHEEL_SNAP_CAPTURE_PX ? ahead : null;
      test.info().annotations.push({ type: 'eine Raste', description: JSON.stringify({ dir, rest, ahead, expected, state: s }) });
      expect(s.target === null ? null : Math.round(s.target), JSON.stringify({ b, s })).toBe(expected === null ? null : Math.round(expected));
      const end = await offsetAfterFrames(page);
      // never back towards the start
      expect(dir * (end - rest), `${dir > 0 ? 'down' : 'up'}: not pulled back (end ${end}, rest ${rest})`).toBeGreaterThanOrEqual(-1);
      if (expected === null) expect(Math.abs(end - rest)).toBeLessThanOrEqual(1);
    }
  });

  test('a continuous run of 10 notches (16 and 50 ms apart) is one run: one decision after the last notch, never a frame against the wheel', async ({ page }) => {
    const b = await open(page);
    const box = await markScrollNode(page);
    for (const [gap, dir, from] of [
      [16, 1, b.a + 300],
      [50, -1, b.a + 2400],
    ] as const) {
      await setOffset(page, from);
      const before = await snapState(page);
      await startRecorder(page);
      await wheelSeries(page, 10, gap, dir, box.x + box.w / 2, box.y + box.h / 2);
      const s = await decidedAfterWheel(page, before.wheels + 10);
      const rec = await stopRecorder(page);
      const gaps = rec.wheels.slice(1).map((t, i) => Math.round(t - rec.wheels[i]));
      const decisions = s.decided - before.decided;
      // a run can only end between two notches after a pause of at least WHEEL_SNAP_SCROLLEND_QUIET_MS (the idle time is longer):
      // with the page as quick as usual (gaps of about 16 resp. 50 ms) that is never, so exactly one decision
      const pauses = gaps.filter((g) => g >= WHEEL_SNAP_SCROLLEND_QUIET_MS).length;
      test.info().annotations.push({ type: `Folge ${gap} ms ${dir > 0 ? 'runter' : 'rauf'}`, description: JSON.stringify({ decisions, pauses, gaps, state: s }) });      expect(rec.wheels.length, 'all 10 notches reached the page').toBe(10);
      expect(decisions, JSON.stringify({ gaps, s })).toBeGreaterThanOrEqual(1);
      expect(decisions, `one decision per pause of at least ${WHEEL_SNAP_SCROLLEND_QUIET_MS} ms, plus the end: ${JSON.stringify({ gaps, s })}`).toBeLessThanOrEqual(1 + pauses);
      if (pauses === 0) {
        // the one run began at the first notch – also where the busy page let the browser scroll it before the passive listener ran
        // (Nacharbeit Los 1.0.2-C: start one notch late in 3 of 6 runs; wheelRunStart)
        expect(Math.abs(s.start! - from), JSON.stringify(s)).toBeLessThanOrEqual(1);
        expect(dir * (s.rest! - from), JSON.stringify(s)).toBeGreaterThan(9 * NOTCH);
      }
      // until the first decision the board only moves with the wheel (a glide only starts after a decision)
      const firstDecision = rec.frames.findIndex((f) => f[2] > before.decided);
      const turning = rec.frames.slice(0, firstDecision < 0 ? rec.frames.length : firstDecision);
      const against = turning.slice(1).filter((f, i) => dir * (f[0] - turning[i][0]) < -0.5);
      expect(against, `frames against the wheel while it turns (${turning.length} frames)`).toEqual([]);
    }
  });

  test('keyboard (PageDown, arrows) starts no run', async ({ page }) => {
    await open(page);
    // a press on the free KW column makes the board the scroller of the keys (no wheel → no run)
    await page.mouse.click(KW_X, 600);
    const before = await snapState(page);
    const t0 = await offset(page);
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => offset(page), { message: 'the keys scroll the board' }).toBeGreaterThan(t0 + 100);
    const t1 = await restingOffset(page);
    const s = await snapState(page);
    test.info().annotations.push({ type: 'Tastatur', description: JSON.stringify({ von: t0, nach: t1, state: s }) });
    expect(s.wheels, JSON.stringify(s)).toBe(before.wheels);
    expect(s.runs).toBe(before.runs);
    expect(s.glides).toBe(before.glides);
  });

  test('switched off in Einstellungen › Board a run never glides, also after a reload; switched on again it does', async ({ page }) => {
    await wheelSnapOn(page);
    await gotoReady(page, '/settings');
    await switchInSettings(page, false);
    // reload: the board reads the flag at the start
    const b = await open(page);
    let before = await runTowardsCurrent(page, b, 1, 40);
    let s = await decided(page, before.decided);
    expect(s.off, JSON.stringify(s)).toBe(true);
    expect(s.target, JSON.stringify(s)).toBeNull();
    expect(s.glides).toBe(before.glides);
    expect(Math.abs((await offsetAfterFrames(page)) - s.rest!), 'stays where the wheel left it').toBeLessThanOrEqual(0.5);
    // on again in the settings (in the app, no reload): the next run glides
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expect(page.getByRole('button', { name: 'Mausrad rastet an Wochen ein: Aus' })).toHaveAttribute('aria-pressed', 'true');
    await switchInSettings(page, true);
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page.getByRole('button', { name: 'Mausrad rastet an Wochen ein: An' })).toHaveCount(0);
    // the board stayed as it was (same layout: the boundaries measured at the start hold; it rests where the last run left it)
    await page.mouse.move(720, 520);
    before = await runTowardsCurrent(page, b, -1, 40);
    s = await decided(page, before.decided);
    expect(s.off, JSON.stringify(s)).toBe(false);
    expect(Math.abs(s.target! - b.a), JSON.stringify(s)).toBeLessThanOrEqual(1);
    expect(s.landed).toBe(before.landed + 1);
    expect(Math.abs((await offsetAfterFrames(page)) - b.a)).toBeLessThanOrEqual(1);
  });

  test('every input during the glide stops it where it is: wheel, key, pointer press (the position follows the input)', async ({ page }) => {
    const b = await open(page);
    // the longest glide there is (70 px, 190 ms): the input must arrive while it runs; a glide that landed before the input came
    // proves nothing and is tried again (at most 3 times)
    const lead = 70;
    const inputs: { name: string; reason: string; act: () => Promise<void> }[] = [
      { name: 'wheel', reason: 'wheel', act: () => page.mouse.wheel(0, NOTCH) },
      { name: 'key', reason: 'key', act: () => page.keyboard.press('Shift') },
      {
        name: 'pointer',
        reason: 'pointer',
        act: async () => {
          // a press on the KW column beside the rows (a free surface: it only deselects)
          await page.mouse.move(KW_X, 600);
          await page.mouse.down();
          await page.mouse.up();
          await page.mouse.move(720, 520);
        },
      },
    ];
    for (const input of inputs) {
      let caught = false;
      for (let attempt = 0; attempt < 3 && !caught; attempt++) {
        const before = await runTowardsCurrent(page, b, 1, lead);
        expect(await glideStarted(page, { glides: before.glides, decided: before.decided }), `${input.name}: a glide starts`).toBe(true);
        await input.act();
        const s = await snapState(page);
        if (s.landed > before.landed && s.aborted === before.aborted) continue;
        // stopped in the glide's last frames, already within 0.5 px of the boundary: "stopped" and "landed" look the same there –
        // the input came too late to prove anything (seen once in the whole suite under load: 5688 = the boundary); tried again. A
        // glide that does not stop at all still fails: it lands every time and no try counts
        if (input.name !== 'wheel' && s.aborted > before.aborted && (await offset(page)) >= b.a - 0.5) continue;
        caught = true;
        expect(s.abortedBy, JSON.stringify(s)).toBe(input.reason);
        expect(s.aborted).toBeGreaterThan(before.aborted);
        if (input.name === 'wheel') {
          // the wheel went on from where the glide stood: the new run comes to rest past the boundary, never pulled back to it
          const next = await decided(page, before.decided + 1);
          const end = await offsetAfterFrames(page);
          test.info().annotations.push({ type: 'Rad in der Fahrt', description: JSON.stringify({ a: b.a, end, next }) });
          expect(end, JSON.stringify(next)).toBeGreaterThan(b.a + NOTCH - lead - 1);
          expect(next.target === null || next.target > next.rest!, JSON.stringify(next)).toBe(true);
        } else {
          // stopped between the rest and the boundary, and nothing moves it on
          const stopped = await offset(page);
          expect(stopped, JSON.stringify(s)).toBeLessThan(b.a - 0.5);
          expect(stopped, JSON.stringify(s)).toBeGreaterThanOrEqual(b.a - lead - 1);
          expect(s.phase).toBe('idle');
          const later = await offsetAfterFrames(page);
          expect(later).toBe(stopped);
          expect((await snapState(page)).landed).toBe(before.landed);
        }
      }
      expect(caught, `${input.name}: an input arrived during the glide in one of 3 tries`).toBe(true);
    }
  });

  test('the app’s own scroll, Shift and Ctrl with the wheel start no run', async ({ page }) => {
    const b = await open(page);
    // far away and back with "Aktuelle KW": a smooth scroll of the app itself, no wheel
    await setOffset(page, b.a + 3000);
    await expect(currentWeekButton(page)).toHaveCount(1);
    const before = await snapState(page);
    await currentWeekButton(page).click();
    await expect.poll(async () => Math.abs((await offset(page)) - b.a)).toBeLessThanOrEqual(1);
    let s = await snapState(page);
    expect(s.runs, JSON.stringify(s)).toBe(before.runs);
    expect(s.glides).toBe(before.glides);
    // Shift + wheel (sideways) and Ctrl + wheel (zoom): no run
    await page.mouse.move(720, 520);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, NOTCH);
    await page.keyboard.up('Shift');
    s = await snapState(page);
    expect(s.runs, JSON.stringify(s)).toBe(before.runs);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, NOTCH);
    await page.keyboard.up('Control');
    s = await snapState(page);
    expect(s.runs, JSON.stringify(s)).toBe(before.runs);
    expect(s.phase).toBe('idle');
  });

  test('render probe: the glide renders no row, card or head and the board only for a row window change – the corner turning to "aligned" is the counter case', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'ColumnHeaderImpl', 'CurrentWeekCorner']);
    const b = await open(page);
    // the pointer rests over the KW column: a card or checkbox under a resting pointer changes its hover when content moves under
    // it (any scroll does that); the KW column has none. The wheel there scrolls the board as well.
    await page.mouse.move(KW_X, 520);
    const usableAlign = page.locator(`${SCENE} [data-weekalign][tabindex="0"]:not([aria-hidden="true"])`);
    for (const dir of [1, -1] as const) {
      // the corner shows its align button before the run (the current week in view, not flush); after the landing it goes again.
      // One notch from 160 px away: upwards from 400 px the current week shows too little for the button (the pill instead)
      const before = await runTowardsCurrent(page, b, dir, 40, () => expect(usableAlign).toHaveCount(1), 1);
      expect(await glideStarted(page, { glides: before.glides, decided: before.decided })).toBe(true);
      // every change of the mounted rows while the glide runs (the windowing renders the board once per change, as for any scroll)
      await page.evaluate((scene) => {
        const set = () => [...new Set([...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((el) => el.dataset.boardweek))].sort().join(',');
        const w = window as unknown as { __rowSets: string[]; __rowObserver?: MutationObserver };
        w.__rowObserver?.disconnect();
        w.__rowSets = [set()];
        w.__rowObserver = new MutationObserver(() => {
          const now = set();
          if (now !== w.__rowSets[w.__rowSets.length - 1]) w.__rowSets.push(now);
        });
        w.__rowObserver.observe(document.querySelector(scene)!, { childList: true, subtree: true });
      }, SCENE);
      expect(await startRenderCount(page)).toBeGreaterThanOrEqual(1);
      const s = await decided(page, before.decided);
      expect(s.landed).toBe(before.landed + 1);
      // the corner shows "WOCHE" again once the current week stands flush (r13-g13): its state changes after the landing
      await expect(usableAlign).toHaveCount(0);
      const counts = await readRenderCount(page);
      const rowSets = await page.evaluate(() => (window as unknown as { __rowSets: string[] }).__rowSets);
      const windowChanges = rowSets.length - 1;
      test.info().annotations.push({ type: `renders ${dir > 0 ? 'down' : 'up'}`, description: JSON.stringify({ counts, rowSets }) });
      // a 40-px glide crosses at most one row edge at the top and one at the bottom of the view (a mount and an unmount can also
      // reach the DOM as two steps of one window change: measured Board 1 for 2 steps)
      expect(windowChanges, JSON.stringify(rowSets)).toBeLessThanOrEqual(2);
      expect(counts.Board, JSON.stringify({ counts, rowSets })).toBeLessThanOrEqual(windowChanges);
      expect(counts.WeekRowImpl, JSON.stringify(counts)).toBe(0);
      expect(counts.CardImpl, JSON.stringify(counts)).toBe(0);
      expect(counts.ColumnHeaderImpl, JSON.stringify(counts)).toBe(0);
      expect(counts.CurrentWeekCorner, `counter case: ${JSON.stringify(counts)}`).toBeGreaterThan(0);
    }
  });
});

test.describe('r13-g14 snap after the mouse wheel · finger', { tag: ['@ipad', '@board'] }, () => {
  test('a finger scroll at the iPad (820 × 1180, touch) starts no run', async ({ page }) => {
    await wheelSnapOn(page);
    await gotoReady(page, '/');
    const box = await markScrollNode(page);
    const before = await snapState(page);
    const t0 = await restingOffset(page);
    // a finger on the KW column (free surface) moves up by 300 px in 20 steps (CDP touch events), the board scrolls down.
    // (Input.synthesizeScrollGesture does not scroll the board here: measured, .werkstatt/r13g/r13-g14/rest/finger.log)
    const y = box.y + box.h / 2;
    await touchDrag(page, { x: box.x + KW_X, y }, { x: box.x + KW_X, y: y - 300 });
    await expect.poll(() => offset(page), { message: 'the finger scrolls the board' }).toBeGreaterThan(t0 + 100);
    const t1 = await restingOffset(page);
    const s = await snapState(page);
    test.info().annotations.push({ type: 'Finger', description: JSON.stringify({ von: t0, nach: t1, state: s }) });
    expect(s.wheels, JSON.stringify(s)).toBe(before.wheels);
    expect(s.runs).toBe(before.runs);
    expect(s.glides).toBe(before.glides);
  });
});

test.describe('r13-g14 snap after the mouse wheel · classic scroll bars (Windows Chrome), mouse 1440', { tag: ['@desktop', '@board'] }, () => {
  // Playwright hides the scroll bars (--hide-scrollbars); Robin's Chrome on Windows draws 15-px bars. A launch option cannot change
  // inside a describe (it forces a new worker): this test starts its own Chrome with the bars, as r12-p11 does.
  test('dragging the scroll bar starts no run', async ({ baseURL }) => {
    const own = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
    const errors: string[] = [];
    try {
      const context = await own.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
      await dailyBackupOff(context);
      const page = await context.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await wheelSnapOn(page);
      await freezeDevServer(page);
      await fixClock(page);
      const b = await open(page);
      const box = await markScrollNode(page);
      test.info().annotations.push({ type: 'Bildlaufleiste', description: JSON.stringify({ breite: box.bar }) });
      // a Chrome that draws overlay bars has nothing to drag beside the content: reported as skipped, not as passed
      test.skip(box.bar === 0, 'overlay scroll bars: no bar to drag');
      const before = await snapState(page);
      const geo = await page.evaluate(() => {
        const el = document.querySelector('[data-g14scroll]') as HTMLElement;
        return { top: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight };
      });
      // the thumb's middle (the bar runs the node's full height), dragged down by 80 px
      const thumbH = Math.max(20, (geo.ch / geo.sh) * geo.ch);
      const x = box.x + box.w - box.bar / 2;
      const y = box.y + (geo.top / geo.sh) * geo.ch + thumbH / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 40, { steps: 4 });
      await page.mouse.move(x, y + 80, { steps: 4 });
      await page.mouse.up();
      await page.mouse.move(720, 520);
      await expect.poll(() => offset(page), { message: 'the scroll bar scrolls the board' }).toBeGreaterThan(b.a + 100);
      const t1 = await restingOffset(page);
      const s = await snapState(page);
      test.info().annotations.push({ type: 'Bildlaufleiste gezogen', description: JSON.stringify({ von: b.a, nach: t1, state: s }) });
      expect(s.wheels, JSON.stringify(s)).toBe(before.wheels);
      expect(s.runs).toBe(before.runs);
      expect(s.glides).toBe(before.glides);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    } finally {
      await own.close();
    }
    expect(errors, 'console or page errors').toEqual([]);
  });
});
