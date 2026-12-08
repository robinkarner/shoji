// Creating an appointment in the calendar at the touch, then scrolling (r14-gf6, Auftrag runde14-1.0.1 Paket GF6 requirement 6;
// Robin N214-7 „Beim Anlegen eines Termins im Kalender ist der Bildlauf kaputt oder ruckelt“). A production export, the iPad
// across (1180 × 820, touch), the standard seed, the hour grid; rAF logger as in tests/perf/PROTOKOLL.md §6c (lib.cjs measure).
// Per run, on a free spot of another day of the current page (one day per run, so every run meets the same state):
// - ruhe: the reference – the body scrolls 360 px down (3 wheel notches over a free spot, drawUp) with nothing open;
// - anlegen: the first tap showed the preview „+ Termin …“; the measured tap on it creates the appointment – its title opens
//   marked in the block, the card opens beside it; window from the touch to 1 s after;
// - bildlauf: at once (title open, card open) the same scroll as „ruhe“ – its start closes the card and ends the title (the web at
//   the wheel, natively at the scroll's begin); window from the first notch to 1 s after the last.
// One warm-up run, then RUNS measured runs per CPU step. Ziel ×1: höchstens 5 % ausgelassen, keine Long Task ab 50 ms; „bildlauf“
// höchstens so viele ausgelassene Frames wie „ruhe“ plus einen.
//
// Parameters (environment): BASE (an export :8091–:8099), RUNS (5), CPUS (1 | 1,4), LABEL, PAKET (r14-gf6), OUT.
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   BASE=http://localhost:8091 LABEL=vorher node tests/perf/tools/anlegen.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r14-gf6');
const SCENE = '[data-tabscene="active"]';
/** Robin's iPad across in the test widths (tests/web/gestaltungZustaende.ts 1180t). */
const FF = { key: 'ipad-quer-1180x820', viewport: { width: 1180, height: 820 }, touch: true, isMobile: true };
const WHEEL = { step: 15, frames: 24 };

/** The current page's day heads: centre x per day (the date bar's first current page). */
async function dayXs(page) {
  return page.evaluate((scene) => {
    const bar = document.querySelector(`${scene} [data-calpage="current"]`);
    return bar ? Array.from(bar.children).map((h) => { const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, w: r.width, bottom: r.bottom, label: h.getAttribute('aria-label') || '' }; }) : [];
  }, SCENE);
}

/** A free point of the body in the day at x: free area (data-calfree) with no item within ±70 px above and below. */
async function freePoint(page, x, top) {
  return page.evaluate(
    ({ x, top }) => {
      const free = (y) => !!document.elementFromPoint(x, y)?.closest('[data-calfree]');
      for (let y = Math.max(top + 60, 260); y < innerHeight - 60; y += 10) {
        let ok = true;
        for (let d = -40; d <= 40 && ok; d += 10) ok = free(y + d);
        if (ok) return { x, y };
      }
      return null;
    },
    { x, top },
  );
}

/** A free point in another day than `day` (from `day` + 3 on) – the open card may lie over some days. */
async function freePointBeside(page, days, day, top) {
  for (let k = 3; k < days.length + 3; k++) {
    const d = (day + k) % days.length;
    if (d === day) continue;
    const p = await freePoint(page, days[d].x, top);
    if (p) return { ...p, label: days[d].label };
  }
  return null;
}

async function withTouch(page, fn) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
    return await fn(touch);
  } finally {
    await cdp.detach();
  }
}

const tap = (page, p) =>
  withTouch(page, async (touch) => {
    await touch('touchStart', p);
    await L.sleep(40);
    await touch('touchEnd', null);
  });

/**
 * The body scrolls 360 px down over a free spot: one wheel tick starts the user's scroll (the card closes, the title ends – as the
 * scroll's begin does natively), then the body moves 15 px a frame for 24 frames. Not a finger: in the web a finger drawn on the
 * free area of the hour grid draws a new appointment (KAL-06; the probe made one 04:00–11:00), Chrome's synthetic touch scroll and
 * the emulated wheel moved nothing in the touch layout – natively the create gesture fails after 10 px and the body scrolls (that
 * dead way only the device shows: Handtest). What the web measures is the JS work at the scroll's start and the frames after it.
 */
async function drawUp(page, p) {
  await page.mouse.move(p.x, p.y);
  // the user's scroll begins (the app's listeners see a wheel: the card closes, the title ends) …
  await page.mouse.wheel(0, 1);
  // … and the body moves 360 px over 24 frames (the emulated wheel did not move the body of the touch layout in the probe)
  await page.evaluate(
    ({ scene, step, frames }) =>
      new Promise((resolve) => {
        let el = null;
        for (const free of document.querySelectorAll(`${scene} [data-calpage="current"] [data-calfree]`)) {
          for (let n = free; n && !el; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 10) el = n;
          if (el) break;
        }
        if (!el) return resolve(null);
        let n = 0;
        const tick = () => {
          el.scrollTop += step;
          if (++n < frames) requestAnimationFrame(tick);
          else resolve(null);
        };
        requestAnimationFrame(tick);
      }),
    { scene: SCENE, step: WHEEL.step, frames: WHEEL.frames },
  );
}

const bodyScroll = (page) =>
  page.evaluate((scene) => {
    // the hour grid's body: the scroller around a free spot (the first free spots are the all-day row's, outside it)
    for (const free of document.querySelectorAll(`${scene} [data-calpage="current"] [data-calfree]`))
      for (let el = free; el; el = el.parentElement) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10) return el.scrollTop;
    return null;
  }, SCENE);

/** Until the body stands (a drawn finger leaves a fling; a tap meanwhile only stops it) and the ghost-click window has passed. */
async function settle(page) {
  await L.sleep(800);
  let last = await bodyScroll(page);
  for (let i = 0; i < 30; i++) {
    await L.sleep(150);
    const now = await bodyScroll(page);
    if (now === last) return;
    last = now;
  }
}

/**
 * The first tap on the free area shows the preview; a tap that only ends something (a selection left from the run before, a title,
 * D6) or is swallowed (ghost window, a fling) is repeated – at most four. Returns the taps it took.
 */
async function showPreview(page, p) {
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(await state(page));
    await tap(page, p);
    try {
      await page.locator(`${SCENE} [data-createspot]`).first().waitFor({ state: 'visible', timeout: 2000 });
      return i + 1;
    } catch {
      await settle(page);
    }
  }
  const shot = require('node:path').join(L.REPO, '.werkstatt', 'perf-tools', `anlegen-fehler-${Date.now()}.png`);
  await page.screenshot({ path: shot }).catch(() => undefined);
  throw new Error(`keine Vorschau nach vier Tipps: ${JSON.stringify(seen)} (Bild ${shot})`);
}

const state = (page) =>
  page.evaluate((scene) => ({
    card: !!document.querySelector(`${scene} [data-detailcard]`),
    spot: !!document.querySelector(`${scene} [data-createspot]`),
    title: document.activeElement?.tagName === 'TEXTAREA' && !!document.activeElement.closest('[data-itemid]'),
  }), SCENE);

function pick(m) {
  return { missedPct: m.missedPct, missed: m.missed, frames: m.frames, longestRun: m.longestRun, p95: m.p95, max: m.max, windowMs: m.windowMs, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), triggerError: m.triggerError };
}

async function oneRun(S, cpu, day, days, top) {
  const { page } = S;
  const at = days[day];
  // nothing open from the run before (a selection, a title, the card): Esc twice, the body still
  for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
  // every run from the same place (the hour grid at 07:00 – the calendar's start)
  await page.evaluate((scene) => {
    for (const free of document.querySelectorAll(`${scene} [data-calpage="current"] [data-calfree]`))
      for (let el = free; el; el = el.parentElement) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10) return void (el.scrollTop = 480);
  }, SCENE);
  await settle(page);
  // reference: a plain drag in another day
  const p0 = await freePointBeside(page, days, day, top);
  if (!p0) throw new Error(`kein freier Punkt neben ${at.label}`);
  const s0 = await bodyScroll(page);
  const ruhe = await L.measure(S, () => drawUp(page, p0), { cpu });
  const ruhePx = (await bodyScroll(page)) - s0;
  await settle(page);
  // the preview, then the measured tap that creates
  const p = await freePoint(page, at.x, top);
  if (!p) throw new Error(`kein freier Punkt am ${at.label}`);
  const tipps = await showPreview(page, p);
  await L.sleep(800);
  // r14-ak (E62): the kind that fits the place, in the bar at the ring
  const box = await page.locator(`${SCENE} [data-createspot] [data-createkind]`).first().boundingBox();
  const anlegen = await L.measure(S, async () => {
    await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await page.locator(`${SCENE} [data-detailcard]`).first().waitFor({ state: 'visible', timeout: 5000 });
  }, { cpu });
  const offen = await state(page);
  await L.sleep(300);
  // at once: the same drag with the title and the card open (in another day, on its free area)
  const p2 = await freePointBeside(page, days, day, top);
  if (!p2) throw new Error(`kein freier Punkt neben ${at.label} nach dem Anlegen`);
  const s1 = await bodyScroll(page);
  const bildlauf = await L.measure(S, () => drawUp(page, p2), { cpu });
  const bildlaufPx = (await bodyScroll(page)) - s1;
  const danach = await state(page);
  await settle(page);
  return { tag: at.label, tipps, ruhe: { ...pick(ruhe), px: ruhePx }, anlegen: { ...pick(anlegen), offen }, bildlauf: { ...pick(bildlauf), px: bildlaufPx, danach } };
}

async function main() {
  const browser = await L.launch();
  const file = L.env('OUT', '') || L.resultPath(PAKET, LABEL ? `anlegen-${LABEL}` : 'anlegen');
  const result = { werkzeug: 'tests/perf/tools/anlegen.cjs', base: BASE, stand: await L.readStand(BASE), formfaktor: FF.key, runs: RUNS, cpus: CPUS, wheel: WHEEL, start: new Date().toISOString(), ergebnisse: {} };
  try {
    const S = await L.newSession(browser, FF);
    await L.loadSeedProd(S.page, BASE, L.SEED_STANDARD);
    await L.gotoReady(S.page, BASE, '/calendar');
    await S.page.getByRole('button', { name: 'Stunden anzeigen' }).first().tap();
    await S.page.getByText('10:00', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
    await L.sleep(800);
    const days = await dayXs(S.page);
    if (days.length < 4) throw new Error(`nur ${days.length} Tage im Bild`);
    const top = Math.max(...days.map((d) => d.bottom));
    result.tage = days.map((d) => d.label);
    // warm-up (fonts, the card's first mount, the title field)
    await oneRun(S, 1, 0, days, top);
    let day = 1;
    for (const cpu of CPUS) {
      const runs = [];
      for (let r = 0; r < RUNS; r++) {
        runs.push(await oneRun(S, cpu, day % days.length, days, top));
        day++;
      }
      const sum = (k) => ({ verpasstProzent: L.stat(runs.map((x) => x[k].missedPct)), verpasst: L.stat(runs.map((x) => x[k].missed)), p95: L.stat(runs.map((x) => x[k].p95)), max: L.stat(runs.map((x) => x[k].max)), longTasksAb50: runs.reduce((a, x) => a + x[k].longTasks.filter((t) => t.durMs >= 50).length, 0) });
      result.ergebnisse[`x${cpu}`] = { ruhe: sum('ruhe'), anlegen: sum('anlegen'), bildlauf: sum('bildlauf'), laeufe: runs };
      L.log(`x${cpu}`, JSON.stringify({ ruhe: sum('ruhe').verpasstProzent, anlegen: sum('anlegen').verpasstProzent, bildlauf: sum('bildlauf').verpasstProzent, lt: [sum('ruhe').longTasksAb50, sum('anlegen').longTasksAb50, sum('bildlauf').longTasksAb50], px: runs.map((x) => `${x.ruhe.px}/${x.bildlauf.px}`) }));
    }
    result.fehler = S.errors;
    await S.context.close();
  } finally {
    await browser.close();
  }
  L.writeResult(file, result);
  L.log(`Ergebnis: ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
