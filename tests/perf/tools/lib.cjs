// Shared helpers of the measuring scripts in tests/perf/tools/ (r12c/p15-mess, Auftrag runde12-los-c Paket 15-mess Anf. 4).
// Taken over from the scratch scripts of Los B (rest-11b/messer-r11b/lib.cjs, r12s/p08/latenz.cjs) and made reusable:
//
// - Sessions: Chrome headless (Playwright, channel 'chrome'; PW_CHROMIUM=<path> for a cloud container), one browser
//   context per session (own IndexedDB), Date anchored at 2026-10-09 10:00 Vienna (KW 41, like tests/web/fixtures.ts);
//   against the dev server (8088) the bundle is fetched once and the Metro sockets are muted, like freezeDevServer.
// - rAF logger and marks (pointerdown/up, key, first move) as in tests/perf/PROTOKOLL.md §6c: missed per gap =
//   max(0, round(dt / 16.67) − 1), share = missed / (frames + missed). CPU throttling via CDP only inside the window.
// - Long tasks (PerformanceObserver 'longtask') and long animation frames ('long-animation-frame': duration,
//   blockingDuration, scripts[].sourceURL/invoker as far as Chrome reports them), both buffered (LEISTUNG-16).
// - loadSeedProd(page, base, query): seed data on a production export – Perf-HUD on in the settings, the address with the
//   seed parameters, the confirmation of StoreBoot ("Ja, ersetzen"); on the dev server the parameter acts at once.
// - Render window: window.__appRenderWindow (src/dev/renderProbe.ts, only while the Perf-HUD measurement is on).
// - Daily backup (r13-k3, Auftrag runde13-kleinpaket Paket K3 Anf. 5): off in every session (src/dev/backupSwitch.ts), unless
//   newSession(…, { dailyBackup }) or setDailyBackup(S, mode) switch it on (true | 'jeder-start'); its state: backupStatus(page).
// - Snap after the mouse wheel (r13-g14, Auftrag runde13-gestaltung Paket G14, G14-E7): off in every session
//   (src/dev/wheelSnapSwitch.ts), unless newSession(…, { wheelSnap: true }) or setWheelSnap(S, true) switch it on; its state:
//   wheelSnapStatus(page) (window.__appWheelSnap, only while the switch is set).
// - Short notes in the cards (r13-g32, Auftrag runde13-gestaltung Paket G32 requirement 1): the device's choice „Kurznotizen im
//   Kasterl“ starts as KASTERL_NOTIZEN says (1/an or 0/aus; src/dev/cardNotesSwitch.ts), or newSession(…, { cardNotes }) or
//   setCardNotes(S, on); unset = the app's own choice (off). The notes themselves come with the seed: SEED=…&notes=33 (a third
//   of the items, src/dev/seedSwitch.ts).
// - Side of the details per view (r13-kl1, Auftrag runde13-los-m Paket KL1 requirement 9): LEISTE_SEITE=board=rechts (several
//   with commas: board=rechts,kalender=links; views board|kalender|pinnwand, sides links|rechts) sets the start side
//   (src/dev/panelSideSwitch.ts), or newSession(…, { panelSide: { board: 'right' } }); unset = the app's defaults (board left,
//   calendar and pinboard right). Every result file names the resolved sides and their origin (leisteSeite, R13-KL1-B3).
// - Result files tests/perf/web-chrome-<date>-<paket>[-<label>].json; an existing file is never overwritten (L-21).
//
// Ports (N368): 8088 dev server; 8091–8099 production exports of a working state (npm run perf:dist, scripts/serve-dist.mjs);
// never 8082 (Robin's checked version), 8086 (his Werbe-Version) or 8085 (his version before N368) – refused here as well.
'use strict';
/* global __dirname -- CommonJS in Node: eslint-config-expo lints .cjs without Node globals */

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const REPO = path.resolve(__dirname, '..', '..', '..');
const PERF_DIR = path.join(REPO, 'tests', 'perf');
const FIXED_NOW = new Date('2026-10-09T10:00:00+02:00').getTime();
const BUDGET = 1000 / 60;
/** Default landing: how long after the end of the action the window keeps measuring. */
const LAND_MS = 1000;
/** Standard seed of the app (src/core/store/seed.ts DEFAULT_SEED): what "Testdaten laden" loads; Los B P8+9 measured it. */
const SEED_STANDARD = 'seed=42&weeks=26&cols=4&perCell=10';
/** Perf load of Plan §0 C and §9 (≈ 1300 elements; tests/web/perf.spec.ts PERF_SEED_QUERY). */
const SEED_PERF = 'seed=42&weeks=26&cols=5&perCell=10';

const FFS = {
  desktop: { key: 'desktop-1440x900', viewport: { width: 1440, height: 900 }, touch: false, isMobile: false },
  ipad: { key: 'ipad-hoch-820x1180', viewport: { width: 820, height: 1180 }, touch: true, isMobile: true },
  // r13-u9 (Auftrag runde13-oberflaeche Paket U9 Anf. 5): the phone board below 768 px, touch – as the Playwright project „mobile“
  handy: { key: 'handy-390x844', viewport: { width: 390, height: 844 }, touch: true, isMobile: true },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Environment parameter with a default (BASE, RUNS, CPUS, LABEL, SCENARIO, …). */
function env(name, fallback) {
  // eslint-disable-next-line expo/no-dynamic-env-var -- a Node tool, not app code: no build-time inlining of EXPO_PUBLIC_*
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}
const envList = (name, fallback) => String(env(name, fallback)).split(',').map((s) => s.trim()).filter(Boolean);

/** Base URL from BASE (default the dev server 8088); refuses Robin's versions (8082 since N368, 8086, and 8085 before N368). */
function baseUrl() {
  const base = String(env('BASE', 'http://localhost:8088')).replace(/\/$/, '');
  if (/:(8082|8085|8086)$/.test(base)) throw new Error(`BASE ${base} ist eine Version von Robin (8082 geprüfte Version, 8086 Werbe-Version, 8085 bis N368) – nie dagegen messen (Messports 8091–8099).`);
  return base;
}
/** Production export (measuring port 809x) or dev server. */
const isExport = (base) => /:809\d$/.test(base);

/** Median, minimum, maximum of the numbers in `values` (null entries are dropped); null when nothing is left. */
function stat(values) {
  const a = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (a.length === 0) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return { median: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, min: s[0], max: s[s.length - 1], werte: a };
}

// ── Session ──

const bundleCache = new Map();
const DROP_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

/** Slim React DevTools hook (from tests/web/round11-zeitbereich-kante.spec.ts): counts new hook lists per component name.
 *  Names only in the dev bundle; in the production export they are minified and only `commits` is meaningful – there the
 *  render window of renderProbe (renderWindowStart/Stop) is the way. */
function counterInit(names) {
  const roots = new Set();
  const renderers = new Map();
  let nextId = 1;
  let on = false;
  let tracked = [];
  let seen = new Set();
  let counts = {};
  const nameOf = (f) => (typeof f.type === 'function' ? f.type.name : undefined);
  const tally = () => {
    for (const { name, fiber } of tracked) {
      for (const f of [fiber, fiber.alternate]) {
        if (!f || f.memoizedState == null || seen.has(f.memoizedState)) continue;
        seen.add(f.memoizedState);
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers,
    supportsFiber: true,
    inject(renderer) {
      const id = nextId++;
      renderers.set(id, renderer);
      return id;
    },
    onScheduleFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      try {
        roots.add(root);
        if (!on) return;
        counts.commits = (counts.commits ?? 0) + 1;
        tally();
      } catch {
        // a measuring hook never breaks the app
      }
    },
    onPostCommitFiberRoot() {},
    onCommitFiberUnmount() {},
  };
  window.__axisRenders = {
    start() {
      tracked = [];
      seen = new Set();
      counts = {};
      for (const root of roots) {
        const stack = [root.current];
        while (stack.length) {
          const f = stack.pop();
          const name = nameOf(f);
          if (name && names.includes(name)) {
            tracked.push({ name, fiber: f });
            if (f.memoizedState != null) seen.add(f.memoizedState);
            if (f.alternate?.memoizedState != null) seen.add(f.alternate.memoizedState);
          }
          if (f.sibling) stack.push(f.sibling);
          if (f.child) stack.push(f.child);
        }
      }
      on = true;
      return tracked.length;
    },
    read() {
      const out = { commits: counts.commits ?? 0 };
      for (const n of names) out[n] = counts[n] ?? 0;
      return out;
    },
  };
}

/** In the page: rAF logger, marks, long tasks and long animation frames (both observers buffered). */
function loggerInit() {
  const w = window;
  w.__frames = [];
  w.__marks = [];
  w.__rafOn = false;
  w.__t0 = 0;
  w.__moveSeen = false;
  w.__perfLongTasks = [];
  w.__perfLoaf = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__perfLongTasks.push({ start: e.startTime, dur: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // not supported: the list stays empty (reported as such)
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const scripts = (e.scripts || []).map((s) => ({ dur: s.duration, invoker: s.invoker || '', source: s.sourceURL || '', fn: s.sourceFunctionName || '' }));
        w.__perfLoaf.push({ start: e.startTime, dur: e.duration, blocking: e.blockingDuration ?? null, scripts });
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
    w.__perfLoafSupported = true;
  } catch {
    w.__perfLoafSupported = false;
  }
  const raf = w.requestAnimationFrame.bind(w);
  let last = -1;
  const loop = (t) => {
    if (w.__rafOn) {
      if (last >= 0) w.__frames.push([t, t - last]);
      last = t;
      w.__lastT = t;
    } else last = -1;
    raf(loop);
  };
  raf(loop);
  const mark = (type) => () => {
    if (w.__rafOn) w.__marks.push([type, performance.now()]);
  };
  w.addEventListener('pointerdown', () => {
    w.__moveSeen = false;
    if (w.__rafOn) w.__marks.push(['down', performance.now()]);
  }, true);
  w.addEventListener('pointerup', mark('up'), true);
  w.addEventListener('keydown', (e) => {
    if (w.__rafOn && !e.repeat) w.__marks.push(['key', performance.now()]);
  }, true);
  w.addEventListener('pointermove', () => {
    if (w.__rafOn && !w.__moveSeen) {
      w.__moveSeen = true;
      w.__marks.push(['move1', performance.now()]);
    }
  }, true);
  w.__mark = (type) => w.__marks.push([type, performance.now()]);
}

/** In the page: the switch of the daily backup (r13-k3; src/dev/backupSwitch.ts) – false, true or 'jeder-start'. */
function backupSwitchInit(mode) {
  globalThis.__APP_DAILY_BACKUP__ = mode;
}

/**
 * The daily backup from the next navigation on: `mode` false, true or 'jeder-start' (r13-k3). A context's init scripts run in
 * the order they were added, so the latest call wins.
 */
async function setDailyBackup(S, mode) {
  await S.context.addInitScript(backupSwitchInit, mode);
}

/** State of the backups (src/ui/state/backupActions.ts, window.__appBackup; only while the switch is set), or null. */
async function backupStatus(page) {
  return page.evaluate(() => {
    const s = window.__appBackup;
    return s ? JSON.parse(JSON.stringify(s)) : null;
  });
}

/** In the page: the switch of the snap after the mouse wheel (r13-g14; src/dev/wheelSnapSwitch.ts) – false or true. */
function wheelSnapSwitchInit(on) {
  globalThis.__APP_WHEEL_SNAP__ = on;
}

/** The snap after the mouse wheel from the next navigation on (r13-g14); the latest call wins, as setDailyBackup. */
async function setWheelSnap(S, on) {
  await S.context.addInitScript(wheelSnapSwitchInit, !!on);
}

/** In the page: the start value of „Kurznotizen im Kasterl“ (r13-g32; src/dev/cardNotesSwitch.ts) – true or false. */
function cardNotesSwitchInit(on) {
  globalThis.__APP_CARD_NOTES__ = on;
}

/** KASTERL_NOTIZEN: 1/an → true, 0/aus → false, unset → null (the app's own choice). */
function cardNotesFromEnv() {
  const v = env('KASTERL_NOTIZEN', '').trim().toLowerCase();
  if (v === '1' || v === 'an' || v === 'true') return true;
  if (v === '0' || v === 'aus' || v === 'false') return false;
  return null;
}

/** „Kurznotizen im Kasterl“ from the next navigation on (r13-g32); the latest call wins, as setDailyBackup. */
async function setCardNotes(S, on) {
  await S.context.addInitScript(cardNotesSwitchInit, !!on);
}

/** In the page: the start side of the details per view (r13-kl1; src/dev/panelSideSwitch.ts) – an object such as { board: 'rechts' }. */
function panelSideSwitchInit(sides) {
  globalThis.__APP_PANEL_SIDE__ = sides;
}

/** LEISTE_SEITE: „board=rechts,kalender=links“ → { board: 'rechts', kalender: 'links' }; unset or empty → null (the defaults). */
function panelSideFromEnv() {
  const v = env('LEISTE_SEITE', '').trim().toLowerCase();
  if (!v) return null;
  const out = {};
  for (const part of v.split(',')) {
    const [view, side] = part.split('=').map((x) => (x ?? '').trim());
    if (view && side) out[view] = side;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The app's start sides without a switch (src/core/layout/breakpoints PANEL_SIDE_DEFAULTS since r13-kl1: board left, calendar and
 * pinboard right), in the German words of LEISTE_SEITE.
 */
const PANEL_SIDE_DEFAULTS = { board: 'links', kalender: 'rechts', pinnwand: 'rechts' };

/**
 * R13-KL1-B3: the sides a run resolved, with their origin – every result file names them (before r13-kl1 a file without a note
 * meant the board right, since then left; only the file name told).
 */
function resolvedPanelSides() {
  const set = panelSideFromEnv();
  return { ...PANEL_SIDE_DEFAULTS, ...(set ?? {}), quelle: set ? `LEISTE_SEITE=${env('LEISTE_SEITE', '').trim()}` : 'standard' };
}

/** State of the snap (src/ui/board/wheelSnap.web.ts, window.__appWheelSnap; only while the switch is set), or null. */
async function wheelSnapStatus(page) {
  return page.evaluate(() => {
    const s = window.__appWheelSnap;
    return s ? JSON.parse(JSON.stringify(s)) : null;
  });
}

/** The board's mounted week rows (data-boardweek) with their top on screen, sorted from the top (r13-g14). */
async function boardWeekTops(page) {
  return page.evaluate(() => {
    const scene = document.querySelector('[data-tabscene="active"]');
    const tops = new Map();
    for (const el of scene ? scene.querySelectorAll('[data-boardweek]') : []) {
      const r = el.getBoundingClientRect();
      if (r.height === 0) continue;
      const w = el.dataset.boardweek;
      if (!tops.has(w) || r.top < tops.get(w)) tops.set(w, r.top);
    }
    return [...tops.entries()].map(([week, top]) => ({ week, top })).sort((a, b) => a.top - b.top);
  });
}

/**
 * Waits until the snap has decided the run after `before` decisions and any glide has ended (r13-g14): polled every 50 ms, never
 * per frame, at most 3 s. null without the switch's state (an export without the snap).
 */
async function waitWheelSnap(page, before) {
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    const s = await wheelSnapStatus(page);
    if (!s) return null;
    if (s.decided > before && s.phase === 'idle') return s;
    await sleep(50);
  }
  return wheelSnapStatus(page);
}

/**
 * Waits until the snap has decided after the last wheel event it saw and any glide has ended (r13-g14, R13-G14-B1: one run of
 * many notches ends with one decision): polled every 50 ms, at most 3 s. null without the switch's state.
 */
async function waitWheelSnapSettled(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    const s = await wheelSnapStatus(page);
    if (!s) return null;
    if (s.decidedAt === s.wheels && s.phase === 'idle') return s;
    await sleep(50);
  }
  return wheelSnapStatus(page);
}

/** Date anchored at FIXED_NOW; timers, rAF and performance stay real (see tests/web/fixtures.ts fixClock). */
function clockInit(anchor) {
  const RealDate = Date;
  const offset = anchor - RealDate.now();
  function AnchoredDate(...args) {
    if (!new.target) return new RealDate(RealDate.now() + offset).toString();
    if (args.length === 0) return new RealDate(RealDate.now() + offset);
    return new RealDate(...args);
  }
  AnchoredDate.prototype = RealDate.prototype;
  AnchoredDate.now = () => RealDate.now() + offset;
  AnchoredDate.parse = RealDate.parse;
  AnchoredDate.UTC = RealDate.UTC;
  globalThis.Date = AnchoredDate;
}

async function launch() {
  const executablePath = env('PW_CHROMIUM', '');
  return chromium.launch(executablePath ? { executablePath, headless: true } : { channel: 'chrome', headless: true });
}

/**
 * New browser context (own IndexedDB) with clock, rAF logger and observers; `opts.counter` adds the DevTools render
 * hook for `opts.counterNames`. Dev server only: bundle cache and muted Metro sockets.
 */
async function newSession(browser, ff, opts = {}) {
  const context = await browser.newContext({
    viewport: ff.viewport,
    hasTouch: !!ff.touch,
    isMobile: !!ff.isMobile,
    locale: 'de-AT',
    timezoneId: 'Europe/Vienna',
    extraHTTPHeaders: { 'accept-encoding': 'identity' },
  });
  await context.routeWebSocket(/\/(hot|message)(\?.*)?$/, () => {});
  await context.route(/\.bundle(\?|$)/, async (route) => {
    const url = route.request().url();
    let hit = bundleCache.get(url);
    if (!hit) {
      const response = await route.fetch({ timeout: 240000, headers: { ...route.request().headers(), 'accept-encoding': 'identity' } });
      const headers = Object.fromEntries(Object.entries(response.headers()).filter(([k]) => !DROP_HEADERS.has(k.toLowerCase())));
      hit = { status: response.status(), headers, body: await response.body() };
      if (response.ok()) bundleCache.set(url, hit);
    }
    await route.fulfill(hit);
  });
  await context.addInitScript(clockInit, FIXED_NOW);
  await context.addInitScript(backupSwitchInit, opts.dailyBackup ?? false);
  await context.addInitScript(wheelSnapSwitchInit, !!opts.wheelSnap);
  const cardNotes = opts.cardNotes ?? cardNotesFromEnv();
  if (cardNotes !== null) await context.addInitScript(cardNotesSwitchInit, !!cardNotes);
  const panelSide = opts.panelSide ?? panelSideFromEnv();
  if (panelSide) await context.addInitScript(panelSideSwitchInit, panelSide);
  if (opts.counter) await context.addInitScript(counterInit, opts.counterNames ?? []);
  await context.addInitScript(loggerInit);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, errors, ff };
}

async function waitReady(page) {
  await page.waitForFunction(() => /KW \d+|Einstellungen|Nicht gefunden|gibt es nicht/i.test(document.body?.innerText ?? ''), null, { timeout: 120000 });
  await page.evaluate(() => Promise.race([document.fonts.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]));
  await page.waitForTimeout(800);
}

async function gotoReady(page, base, urlPath) {
  await page.goto(base + urlPath, { timeout: 240000 });
  await waitReady(page);
}

/** Perf-HUD chip in the settings to `on` (the page must show the settings). */
async function setHud(page, on) {
  const chip = page.getByRole('button', { name: 'Perf-HUD', exact: true });
  await chip.scrollIntoViewIfNeeded();
  if ((await chip.getAttribute('aria-pressed')) !== String(on)) await chip.click();
  await page.waitForFunction((want) => [...document.querySelectorAll('[role="button"]')].some((b) => b.textContent?.trim() === 'Perf-HUD' && b.getAttribute('aria-pressed') === String(want)), on, { timeout: 10000 });
  await page.waitForTimeout(300); // stored in Dexie before the next navigation
}

/**
 * Seed data via the address (Auftrag Anf. 4a): Perf-HUD on in the settings (on the export the parameter acts only then),
 * open `/?<query>`, confirm StoreBoot's question "Testdaten aus der Adresse laden?" with "Ja, ersetzen" (export) – on the dev
 * server the parameter loads at once. Waits for the toast "Testdaten geladen". `opts.hud` leaves the HUD on afterwards
 * (render windows need it); default off again, as in the latency measurement of Los B P8+9.
 */
async function loadSeedProd(page, base, query, opts = {}) {
  const hud = !!opts.hud;
  if (isExport(base)) {
    await gotoReady(page, base, '/settings');
    await setHud(page, true);
  }
  await page.goto(`${base}/?${query}`, { timeout: 240000 });
  if (isExport(base)) {
    const yes = page.getByRole('button', { name: 'Ja, ersetzen' });
    await yes.waitFor({ state: 'visible', timeout: 120000 });
    await yes.click();
  }
  await page.getByText(/Testdaten geladen/).first().waitFor({ state: 'visible', timeout: 120000 });
  await page.waitForTimeout(1500);
  const hudNow = isExport(base); // switched on above for the export, untouched on the dev server (off in a fresh context)
  if (hud !== hudNow) {
    await gotoReady(page, base, '/settings');
    await setHud(page, hud);
  }
}

/**
 * Categories in the scene (r13-u11 in ziehen.cjs „etiketten“; R13-G19-B1 shared with latenz.cjs KATEGORIEN=1): three labels per
 * column written to the database and every second item (by id) given one of its column's labels – the cards carry symbol and name.
 * The test data have no labels (src/core/store/seed.ts). The app must have loaded its data; the caller loads the view again
 * afterwards. Returns the number of labelled items.
 */
async function labelScene(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['columns', 'items', 'labels'], 'readwrite');
          const cols = tx.objectStore('columns').getAll();
          const items = tx.objectStore('items').getAll();
          let count = 0;
          items.onsuccess = () => {
            const at = Date.now();
            const names = ['Prüfung', 'Abgabe', 'Wichtig'];
            const icons = ['graduation-cap', 'flag', 'star'];
            const byCol = new Map();
            for (const c of cols.result) {
              byCol.set(
                c.id,
                names.map((name, k) => {
                  const id = `mess-${c.id}-${k}`;
                  tx.objectStore('labels').put({ id, name, icon: icons[k], columnId: c.id, order: k, createdAt: at, updatedAt: at });
                  return id;
                }),
              );
            }
            const sorted = [...items.result].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            sorted.forEach((it, i) => {
              const ids = byCol.get(it.columnId);
              if (i % 2 || !ids) return;
              tx.objectStore('items').put({ ...it, labelId: ids[(i / 2) % 3] });
              count++;
            });
          };
          tx.oncomplete = () => {
            db.close();
            resolve(count);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/** Number of elements in the app's database (Dexie 'boardy', table items). */
async function countItems(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const c = db.transaction('items', 'readonly').objectStore('items').count();
            c.onsuccess = () => {
              resolve(c.result);
              db.close();
            };
            c.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        };
      }),
  );
}

/** State of a production export (scripts/serve-dist.mjs writes /stand.json); null on the dev server. */
async function readStand(base) {
  if (!isExport(base)) return null;
  try {
    const res = await fetch(`${base}/stand.json`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// ── Render window (src/dev/renderProbe.ts, window.__appRenderWindow) ──

/** Opens the render window; false when the global is missing (measurement off) – then nothing is counted. */
async function renderWindowStart(page, label) {
  return page.evaluate((l) => {
    const w = window.__appRenderWindow;
    return w ? w.start(l) : false;
  }, label);
}

/** Closes the render window; null when the global is missing. */
async function renderWindowStop(page) {
  return page.evaluate(() => {
    const w = window.__appRenderWindow;
    return w ? w.stop() : null;
  });
}

// ── Evaluation ──

function frameStats(frames) {
  // frames: [[t, dt], ...]
  let missed = 0;
  let longest = 0;
  let run = 0;
  let max = 0;
  const dts = frames.map((f) => f[1]);
  for (const dt of dts) {
    const m = Math.max(0, Math.round(dt / BUDGET) - 1);
    missed += m;
    if (m > 0) {
      run += m;
      if (run > longest) longest = run;
    } else run = 0;
    if (dt > max) max = dt;
  }
  const s = [...dts].sort((a, b) => a - b);
  const p95 = s.length ? s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] : 0;
  return { frames: dts.length, missed, missedPct: dts.length + missed > 0 ? round((100 * missed) / (dts.length + missed), 1) : 0, longestRun: longest, p95: round(p95, 1), max: round(max, 1) };
}

/** Count, sum and the three most expensive entries of a list of long animation frames (LEISTUNG-16). */
function loafSummary(list) {
  const top = [...list].sort((a, b) => b.durMs - a.durMs).slice(0, 3);
  return { zahl: list.length, summeMs: round(list.reduce((a, e) => a + e.durMs, 0), 0), teuerste: top };
}

/**
 * One measurement: throttle the CPU → logger on → action → landing (opts.landMs) → logger off → CPU back. The window
 * starts at the first mark (down/key/move1; opts.startOn 'move1' = first pointer move) and ends landMs after the later of
 * the end of the action and the last pointerup. Long tasks and long animation frames that overlap it, relative to its start.
 */
async function measure(S, trigger, opts = {}) {
  const { page, cdp } = S;
  const cpu = opts.cpu ?? 1;
  const landMs = opts.landMs ?? LAND_MS;
  if (cpu > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await sleep(150);
  }
  await page.evaluate(() => {
    window.__frames.length = 0;
    window.__marks.length = 0;
    window.__moveSeen = false;
    window.__ltIdx = window.__perfLongTasks.length;
    window.__loafIdx = window.__perfLoaf.length;
    window.__rafOn = true;
    window.__t0 = performance.now();
  });
  let triggerError = null;
  let extra = null;
  try {
    extra = await trigger();
  } catch (e) {
    triggerError = String(e).slice(0, 400);
  }
  await page.evaluate(() => window.__mark('actionEnd'));
  await sleep(landMs);
  const raw = await page.evaluate(() => {
    window.__rafOn = false;
    const now = performance.now();
    return {
      tail: window.__lastT ? now - window.__lastT : 0,
      tailAt: now,
      t0: window.__t0,
      frames: window.__frames.slice(),
      marks: window.__marks.slice(),
      longTasks: window.__perfLongTasks.slice(window.__ltIdx),
      loaf: window.__perfLoaf.slice(window.__loafIdx),
      loafSupported: window.__perfLoafSupported,
    };
  });
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const startOn = opts.startOn ?? 'first';
  const firstMark = (types) => raw.marks.find((m) => types.includes(m[0]));
  const startMark = startOn === 'move1' ? (firstMark(['move1']) ?? firstMark(['down', 'key'])) : firstMark(['down', 'key', 'move1']);
  const start = startMark ? startMark[1] : raw.t0;
  const actionEnd = raw.marks.find((m) => m[0] === 'actionEnd')?.[1] ?? raw.t0;
  const up = raw.marks.filter((m) => m[0] === 'up' && m[1] >= start).map((m) => m[1]).pop();
  const end = Math.max(actionEnd, up ?? 0) + landMs;
  const inWin = raw.frames.filter(([t]) => t > start && t <= end);
  // tail: was the main thread still blocked when the window ended, the gap since the last frame counts as well
  const tailMs = raw.tail > 25 ? raw.tail : 0;
  if (tailMs) inWin.push([raw.tailAt, tailMs]);
  const total = frameStats(inWin);
  const overlaps = (s, d) => s + d >= start && s <= end;
  const out = {
    ...total,
    windowMs: round(end - start, 0),
    schweifMs: tailMs ? round(tailMs, 0) : 0,
    startMark: startMark ? startMark[0] : 't0',
    startAt: start,
    gestureMs: round(actionEnd - start, 0),
    triggerError,
    longTasks: raw.longTasks.filter((e) => overlaps(e.start, e.dur)).map((e) => ({ atMs: round(e.start - start, 0), durMs: round(e.dur, 0) })),
    loafSupported: raw.loafSupported,
    loaf: raw.loaf
      .filter((e) => overlaps(e.start, e.dur))
      .map((e) => ({ atMs: round(e.start - start, 0), durMs: round(e.dur, 0), blockingMs: e.blocking === null ? null : round(e.blocking, 0), scripts: e.scripts.slice(0, 3).map((s) => ({ ...s, dur: round(s.dur, 0) })) })),
  };
  if (up !== undefined) {
    const during = inWin.filter(([t]) => t <= up);
    const after = inWin.filter(([t]) => t > up);
    out.ziehen = frameStats(during);
    out.landung = frameStats(after);
    out.upAtMs = round(up - start, 0);
    out.upAt = up;
  }
  if (extra) out.extra = extra;
  return out;
}

// ── Calendar helpers ──

/** Visible blocks of the current calendar page whose centre hits the block itself, with rectangle. */
async function blocksOnScreen(page, opts = {}) {
  const { top = 230, bottom = 30, min = 14 } = opts;
  return page.evaluate(
    ({ top, bottom, min }) => {
      const out = [];
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < min || r.top < top || r.bottom > innerHeight - bottom || r.left < 0 || r.right > innerWidth) continue;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        if (!hit || !el.contains(hit)) continue;
        out.push({ x: cx, y: cy, id: el.getAttribute('data-itemid'), label: el.getAttribute('aria-label'), left: r.left, top: r.top, width: r.width, height: r.height });
      }
      return out;
    },
    { top, bottom, min },
  );
}

/** Calendar: switch the grid to hours ("Stunden anzeigen"); the default mode shows the time ranges. */
async function showHours(page) {
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
  await page.getByText('10:00', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(700);
}

// ── Targets and input (shared by latenz.cjs and messen.cjs) ──

/** Address of a view; `calendar-hours` is the calendar with the hour grid (switched after loading). */
const VIEW_PATH = { board: '/', calendar: '/calendar', 'calendar-hours': '/calendar' };
const isCalendarView = (view) => view === 'calendar' || view === 'calendar-hours';

/** Board cards right of the future side panel (it opens on the left, ≈ 346 px), fully visible and hit at their centre. */
async function boardTargets(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 120 || r.width < 100 || r.left < 430 || r.right > innerWidth - 20) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !el.contains(hit)) continue;
      out.push({ id: el.getAttribute('data-itemid'), title: (el.getAttribute('aria-label') || '').split(',')[0], x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left });
    }
    out.sort((a, b) => a.y - b.y || a.left - b.left);
    return out;
  });
}

/** Calendar blocks right of the future side panel. */
async function calendarTargets(page) {
  const list = await blocksOnScreen(page, { top: 260, bottom: 40 });
  return list
    .filter((b) => b.left > 440 && b.width > 60)
    .map((b) => ({ id: b.id, title: (b.label || '').split(',')[0], x: b.x, y: b.y, left: b.left }))
    .sort((a, b) => a.y - b.y || a.left - b.left);
}

/** Targets of a view (board cards or calendar blocks). */
const targetsOf = (page, view) => (isCalendarView(view) ? calendarTargets(page) : boardTargets(page));

/** A plain mouse click at the centre of a target (move, down, up – the marks of the logger see each). */
async function clickAt(page, p) {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
}

/**
 * Since Los B P10 a click on a card also puts the caret into its title: the first Esc ends that editing and keeps the
 * selection, only the second closes the details. Ends the editing outside a measurement; true when there was one.
 */
async function endTitleEditing(page) {
  const editing = await page.evaluate(() => {
    const el = document.activeElement;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  });
  if (editing) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  return editing;
}

// ── Result files ──

function today() {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 10);
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** First free `<dir>/<stem>[-2|-3 …].json`. */
function freePath(dir, stem) {
  let file = path.join(dir, `${stem}.json`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem}-${n}.json`);
  return file;
}

/** tests/perf/web-chrome-<date>-<paket>[-<label>].json; an existing file gets the next free suffix -2, -3, … (L-21). */
function resultPath(paket, label) {
  return freePath(PERF_DIR, `web-chrome-${today()}-${slug(paket)}${label ? `-${slug(label)}` : ''}`);
}

/** Aborted runs: .werkstatt/perf-tools/web-chrome-<date>-<paket>[-<label>]-abbruch.json (workshop, not a result). */
function abortPath(paket, label) {
  const dir = path.join(REPO, '.werkstatt', 'perf-tools');
  fs.mkdirSync(dir, { recursive: true });
  return freePath(dir, `web-chrome-${today()}-${slug(paket)}${label ? `-${slug(label)}` : ''}-abbruch`);
}

/** Writes `data` as JSON to `file`; refuses an existing file (L-21: a historical result is never overwritten). */
function writeResult(file, data) {
  // r13-g32: a run with KASTERL_NOTIZEN says so in its file (the scripts know nothing of it)
  const cardNotes = cardNotesFromEnv();
  let out = cardNotes === null || data === null || typeof data !== 'object' || 'kasterlNotizen' in data ? data : { ...data, kasterlNotizen: cardNotes };
  // r13-kl1: and a run with LEISTE_SEITE (else the defaults: board left, calendar and pinboard right)
  if (out !== null && typeof out === 'object' && !Array.isArray(out) && !('leisteSeite' in out)) out = { ...out, leisteSeite: resolvedPanelSides() };
  fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n', { flag: 'wx' });
  return file;
}

module.exports = {
  REPO,
  BUDGET,
  FFS,
  SEED_STANDARD,
  SEED_PERF,
  sleep,
  round,
  log,
  env,
  envList,
  baseUrl,
  isExport,
  stat,
  launch,
  newSession,
  setDailyBackup,
  backupStatus,
  setWheelSnap,
  setCardNotes,
  wheelSnapStatus,
  waitWheelSnap,
  waitWheelSnapSettled,
  boardWeekTops,
  waitReady,
  gotoReady,
  setHud,
  loadSeedProd,
  labelScene,
  countItems,
  readStand,
  renderWindowStart,
  renderWindowStop,
  frameStats,
  loafSummary,
  measure,
  blocksOnScreen,
  showHours,
  VIEW_PATH,
  isCalendarView,
  boardTargets,
  calendarTargets,
  targetsOf,
  clickAt,
  endTitleEditing,
  today,
  resultPath,
  abortPath,
  writeResult,
};
