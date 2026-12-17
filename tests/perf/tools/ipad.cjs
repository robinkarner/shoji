// The iPad profile (r14-gl1, Auftrag runde14-1.1-grundlagen Paket GL1 requirement 1; N367):
// one tool for the board at Robin's iPad in Chrome – 1180 × 820 (quer) and 820 × 1180 (hoch), touch, isMobile, CPU ×1 and ×4 (the
// throttle via CDP only inside the measuring window) – and for comparison the PC (1440 × 900 and 2560 × 1440, mouse, ×1). Taken over
// from the study's script .werkstatt/r26-analyse/leistung/leiste.cjs (with ziehen-ipad.cjs and bedienung/s3d-zeit-bis-cursor.mjs).
//
// Scenarios (SZENARIEN, comma separated):
// - leiste: a tap (PC: a click) on a card opens the element panel beside the board („auf“), a tap on another card switches it
//   („wechsel“), „Schließen“ closes it („zu“). Per action, in ms after the pointerup: „Leiste ab“ – the first frame in which the hull
//   moves (opening: has a width > 0, closing: is narrower than before), the same definition as latenz.cjs, also in frames
//   (`leisteAbBilder`: the rAF callbacks after pointerup up to and including that frame); „ganz offen“ / „ganz zu“ – the first frame
//   at the final width that keeps it for the next three frames (latenz.cjs fullyOpenIndex); the first and last move of the column
//   heads (`spaltenAbMs`, `spaltenFertigMs`) and whether they glide (`spaltenZwischenbilder`: frames with the last head between its
//   start and end; `spaltenErsterSchrittProzent`: its first step in % of the way; Nachbesserung R14-GL1-B3), the tapped card's last
//   move, „ruhig“ (nothing of hull, heads, card moves any more);
//   „verdeckt“ – how long the last head's right edge lies beyond the board's visible edge (right panel: the hull's left edge + 1 px;
//   left panel: the window's right edge + 1 px) while the board's layout says it fits (its scroll area `overflow-x: hidden`; a layout
//   that scrolls sideways shows the columns beyond the edge by scrolling), in ms and frames, whether a head is ever drawn over the hull (`ueberBilder`,
//   hit test at the hull's inner edge) and whether the end is free (`endeFrei`); missed frames in %, the longest frame and long tasks
//   from pointerdown to LAND_MS after the pointerup (lib.cjs measure). RENDERS=1: the Perf-HUD on and the render window of
//   renderProbe around each action – renders per component and, where the app counts them (Card, CardView since r14-gl1), per
//   element id; timings of such a run are not comparable with a run without HUD.
// - uebersicht (only measured, Bericht leistung „übrige Ruckler“): the board swiped up by a finger (CDP touch), board → calendar and
//   back (the topbar), the calendar „Stunden“ ↔ „Zeitbereiche“, a week forward in the calendar („… vor“), a tap on a free spot of a
//   board cell (it chooses the area, r14-al1) and on the calendar's free area (the preview „+ Termin“, then the tap that creates –
//   undone with Strg+Z). Per case: until done (its own sign), „ruhig“ (end of the last frame longer than 25 ms), missed %, longest
//   frame, long tasks.
// - ziehen: a card dragged by a finger into the next column (hold 400 ms, 40 steps over 640 ms, 200 ms, release; CDP touch) in four
//   situations – frei (nothing chosen), nachTipp (tapped before, held on its title text), daneben (tapped before, held beside the
//   text), anderes (another card's panel open): lifted, landed, missed % while dragging and landing, longest frame, long tasks.
//   r14-gl5 Sammelrunde (R14-GL8-B2): each run starts from the board's left edge (a drop had scrolled it sideways, the next run held
//   a card outside the view and tapped beside the page – in hoch), takes cards wholly in view and
//   clear of the board's paging edges (a card at the top paged the board in quer ×4 and fell on „Löschen“), with „anderes“ one
//   still in view after the other card's column scrolled in, and
//   drops on a column in view beside the details (the next, else the one before); where only the card's own column shows (hoch with
//   the details open) on the next week's cell of that column, else the one before (`ziel` spalte | woche in the result) – a card
//   near its week's end is taken first, and a week taller than the view is scrolled until the next one shows.
// - tasten: from the tap on a card's title until a title field has the caret (card or panel), and per key typed in the title (in the
//   card and in the panel; four letters and four backspaces, the title ends as it was) the time from the keydown to the end of the
//   frame that shows it (schreiben.cjs).
// - abhaken (r14-gl7, M8 of the core study; needs RENDERS=1): a tap on a card's checkbox checks it off – how many week rows render
//   (WeekRow, with CellBackground, SlotFrame, Card) against the rows mounted; the Gegenfall moves a card one week on („Woche vor“ in
//   its open panel): its old and its new row change. Each action is undone before the next run (the checkbox again, „Woche zurück“).
//
// Measuring ports only (8091–8099, `npm run perf:dist`, lib.cjs isExport – the standard data come by loadSeedProd); never 8082 (Robin's
// web version since N368), 8085, 8086. DATEN=beispiel starts the demo server (scripts/serve-werbung.mjs) on the export of BASE's port
// (`.werkstatt/perf-dist/<port>/`) on BEISPIEL_PORT itself and stops it again.
// Parameters (environment): BASE (export :8091–:8099), SZENARIEN (leiste), PROFILE (quer; also hoch, pc1440, pc2560), CPUS (1,4 –
// the iPad profiles; the PC always ×1), DATEN (std; also beispiel), SEITE (right | left; rechts | links), AKTIONEN (auf,wechsel,zu –
// leiste only), RUNS (4, plus one warm-up), RENDERS (0 | 1), LAND_MS (1800), MAX_MIN (upper limit of the whole run in minutes, 90),
// BEISPIEL_PORT (BASE's port + 1), VORHER (an earlier result file of this tool: the differences of the medians), LABEL, PAKET
// (r14-gl1), OUT. Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21) with the block `abnahme`
// (G-E10: „Leiste ab“ at most 150 ms at ×4 in the iPad profile; missed at most 5 % – Ziel; the render rule of GL1), an aborted run
// to .werkstatt/perf-tools/. Progress: one line per run on stdout (redirect it into a log).
//   set BASE=http://localhost:8091 && set PROFILE=quer && set CPUS=4 && node tests/perf/tools/ipad.cjs
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const L = require('./lib.cjs');

const BASE = L.baseUrl();
if (!L.isExport(BASE)) throw new Error(`ipad.cjs misst nur an der Messfassung (Ports 8091–8099, npm run perf:dist), nicht an ${BASE}`);
const PORT = Number(new URL(BASE).port);
const SZENARIEN = L.envList('SZENARIEN', 'leiste');
const PROFILE_KEYS = L.envList('PROFILE', 'quer');
const CPUS = L.envList('CPUS', '1,4').map(Number);
const DATEN = L.envList('DATEN', 'std');
const SEITE = { rechts: 'right', links: 'left', right: 'right', left: 'left' }[L.env('SEITE', 'right')];
const AKTIONEN = L.envList('AKTIONEN', 'auf,wechsel,zu');
const RUNS = Number(L.env('RUNS', '4'));
const RENDERS = L.env('RENDERS', '0') === '1';
const LAND_MS = Number(L.env('LAND_MS', '1800'));
const MAX_MIN = Number(L.env('MAX_MIN', '90'));
const BEISPIEL_PORT = Number(L.env('BEISPIEL_PORT', String(PORT < 8099 ? PORT + 1 : PORT - 1)));
const VORHER = L.env('VORHER', '');
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r14-gl1');
const SCENE = '[data-tabscene="active"]';
/** One glide (webTransition DURATION_MS, BM-09): the heads may lie under the hull at most this long (G-E8). */
const GLIDE_MS = 260;
/** G-E10: the first move of the panel at ×4 in the iPad profile, median at most this (the acceptance). */
const LEISTE_AB_MS = 150;
/** G-E10 (Ziel): missed frames while opening and closing at most this share. */
const AUSGELASSEN_PCT = 5;

if (!SEITE) throw new Error('SEITE: right oder left (rechts, links)');
const PROFILES = {
  quer: { key: 'ipad-quer-1180x820', viewport: { width: 1180, height: 820 }, touch: true, isMobile: true, ipad: true },
  hoch: { key: 'ipad-hoch-820x1180', viewport: { width: 820, height: 1180 }, touch: true, isMobile: true, ipad: true },
  pc1440: { key: 'pc-1440x900', viewport: { width: 1440, height: 900 }, touch: false, isMobile: false, ipad: false },
  pc2560: { key: 'pc-2560x1440', viewport: { width: 2560, height: 1440 }, touch: false, isMobile: false, ipad: false },
};
for (const p of PROFILE_KEYS) if (!PROFILES[p]) throw new Error(`PROFILE: unbekannt ${p} (quer, hoch, pc1440, pc2560)`);
for (const d of DATEN) if (d !== 'std' && d !== 'beispiel') throw new Error(`DATEN: unbekannt ${d} (std, beispiel)`);
for (const s of SZENARIEN) if (!['leiste', 'uebersicht', 'ziehen', 'tasten', 'abhaken'].includes(s)) throw new Error(`SZENARIEN: unbekannt ${s} (leiste, uebersicht, ziehen, tasten, abhaken)`);
if (SZENARIEN.includes('abhaken') && !RENDERS) throw new Error('abhaken zählt Renders: nur mit RENDERS=1');

const t0Run = Date.now();
const fehler = [];

// ── Demo server for DATEN=beispiel ──

const portOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.on('connect', () => {
      s.end();
      resolve(true);
    });
    s.on('error', () => resolve(false));
  });

let demo = null;
async function startDemo() {
  if (demo) return `http://localhost:${BEISPIEL_PORT}`;
  if (BEISPIEL_PORT < 8091 || BEISPIEL_PORT > 8099) throw new Error(`BEISPIEL_PORT ${BEISPIEL_PORT}: nur 8091–8099`);
  if (await portOpen(BEISPIEL_PORT)) throw new Error(`BEISPIEL_PORT ${BEISPIEL_PORT} ist belegt`);
  const dir = path.join(L.REPO, '.werkstatt', 'perf-dist', String(PORT));
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(`kein Export unter ${dir} (npm run perf:dist für Port ${PORT})`);
  demo = spawn(process.execPath, [path.join(L.REPO, 'scripts', 'serve-werbung.mjs'), '--dir', dir, '--port', String(BEISPIEL_PORT), '--neu'], { cwd: L.REPO, stdio: 'ignore' });
  for (let i = 0; i < 100 && !(await portOpen(BEISPIEL_PORT)); i++) await L.sleep(100);
  if (!(await portOpen(BEISPIEL_PORT))) throw new Error('Beispiel-Server startet nicht');
  L.log(`Beispiel-Server auf ${BEISPIEL_PORT} (Export von ${PORT})`);
  return `http://localhost:${BEISPIEL_PORT}`;
}
function stopDemo() {
  if (demo) demo.kill();
  demo = null;
}
process.on('exit', stopDemo);

// ── Session ──

/** A fresh context of `profile` with the data `daten`, on the board; the base it measures at. */
async function openSession(browser, profile, daten) {
  const ff = PROFILES[profile];
  const S = await L.newSession(browser, ff, { panelSide: { board: SEITE } });
  const base = daten === 'beispiel' ? await startDemo() : BASE;
  if (daten === 'beispiel') {
    await L.gotoReady(S.page, base, '/');
    await S.page.waitForTimeout(1500);
    if (RENDERS) {
      await L.gotoReady(S.page, base, '/settings');
      await L.setHud(S.page, true);
    }
  } else {
    await L.loadSeedProd(S.page, base, L.SEED_STANDARD, { hud: RENDERS });
  }
  await L.gotoReady(S.page, base, '/');
  await S.page.waitForTimeout(2000);
  return { S, base, ff };
}

const press = (S, ff, p) => (ff.touch ? S.page.touchscreen.tap(p.x, p.y) : L.clickAt(S.page, p));

/** CDP touch: start, moves, end (the lib's tap is Playwright's; a drag needs the single events). */
function touchOf(S) {
  return (type, p) => S.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
}

// ── leiste ──

/** Per frame: hull (width, left, right), heads (all, first left, last right and its centre), the tracked card, panel and title. */
async function trackStart(page, cardId, side) {
  await page.evaluate(
    ({ id, side }) => {
      const w = window;
      w.__trk = { on: true, frames: [] };
      const r1 = (n) => Math.round(n * 10) / 10;
      const tick = () => {
        if (!w.__trk.on) return;
        const sc = document.querySelector('[data-tabscene="active"]');
        const hullEl = sc && sc.querySelector('[data-side="details"]');
        const hr = hullEl ? hullEl.getBoundingClientRect() : null;
        const panel = sc && sc.querySelector('[data-panel="details"]');
        const headEls = sc ? [...sc.querySelectorAll('[aria-label^="Spalte "]')].filter((h) => h.getBoundingClientRect().width > 0) : [];
        const rects = headEls.map((h) => h.getBoundingClientRect());
        const heads = rects.map((r) => `${r1(r.left)}:${r1(r.width)}`).join('|');
        let li = -1;
        rects.forEach((r, i) => {
          if (li < 0 || r.right > rects[li].right) li = i;
        });
        const last = li >= 0 ? rects[li] : null;
        const first = rects.length ? rects.reduce((a, b) => (b.left < a.left ? b : a)) : null;
        // the board's scroll area (the heads are its sticky top strip): a layout that scrolls sideways shows `auto` – there the
        // columns beyond the edge are scrolled out of view by design; `hidden` says the layout fits, so a head beyond the edge is
        // a stale layout running under the hull (G-E8)
        let sideways = false;
        for (let n = li >= 0 ? headEls[li] : null; n && n !== sc; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') {
            sideways = cs.overflowX === 'auto' || cs.overflowX === 'scroll';
            break;
          }
        }
        let card = '';
        const el = id && sc ? sc.querySelector(`[data-itemid="${CSS.escape(id)}"][data-inline="1"]`) : null;
        if (el) {
          const r = el.getBoundingClientRect();
          card = `${r1(r.left)},${r1(r.top)},${r1(r.width)},${r1(r.height)}`;
        }
        const hull = hr ? r1(hr.width) : 0;
        const hl = hr ? hr.left : innerWidth;
        const hrr = hr ? hr.right : 0;
        // the board's visible edge: right panel – the hull's left edge; left panel – the window's right edge
        const edge = side === 'right' ? hl : innerWidth;
        const lr = last ? last.right : -1;
        const covered = !!last && !sideways && lr > edge + 1;
        // drawn over the hull? the hit test at the hull's inner edge, at the covered head's height (only when it overlaps the hull);
        // the mouse's edge zone of the panel (PanelEdge, data-paneledge) lies over that edge on purpose and counts as the hull
        const ofHull = '[data-side="details"], [data-paneledge="details"]';
        let over = false;
        if (covered && side === 'right' && hull >= 4) {
          const hit = document.elementFromPoint(hl + 2, last.top + last.height / 2);
          over = !!hit && !hit.closest(ofHull);
        }
        if (side === 'left' && first && hull >= 4 && first.left < hrr - 1) {
          const hit = document.elementFromPoint(hrr - 2, first.top + first.height / 2);
          over = over || (!!hit && !hit.closest(ofHull));
        }
        w.__trk.frames.push({ t: performance.now(), hull, hl: r1(hl), heads, lr: r1(lr), covered, over, card, panel: !!panel, ptext: panel ? (panel.textContent || '').slice(0, 80) : '' });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { id: cardId, side },
  );
}

const trackStop = (page) =>
  page.evaluate(() => {
    window.__trk.on = false;
    return window.__trk.frames;
  });

/** First frame at the final width that keeps it for the next three frames (latenz.cjs fullyOpenIndex, LEISTUNG-16). */
function settledIndex(frames, width) {
  for (let i = 0; i < frames.length; i++) {
    if (Math.abs(frames[i].hull - width) > 0.5) continue;
    const next = frames.slice(i + 1, i + 4);
    if (next.length === 3 && next.every((f) => Math.abs(f.hull - width) <= 0.5)) return i;
  }
  return -1;
}

/** Times (ms after `up`) from the tracked frames of one action. */
function analyse(frames, up, kind, wantText) {
  const after = frames.filter((f) => f.t >= up);
  if (after.length < 2) return { fehlt: true };
  const first = after[0];
  const last = after[after.length - 1];
  const rel = (f) => (f ? L.round(f.t - up, 0) : null);
  const moved = kind === 'auf' ? (f) => f.hull > 0.5 : kind === 'zu' ? (f) => f.hull < first.hull - 0.5 : null;
  const iStart = moved ? after.findIndex(moved) : -1;
  const iSettled = kind === 'wechsel' ? -1 : settledIndex(after, last.hull);
  let headsFirst = null;
  let headsLast = null;
  let cardLast = null;
  let lastChange = null;
  for (let k = 1; k < after.length; k++) {
    const a = after[k - 1];
    const b = after[k];
    if (a.heads !== b.heads) {
      if (!headsFirst) headsFirst = b;
      headsLast = b;
    }
    if (a.card !== b.card) cardLast = b;
    if (a.heads !== b.heads || a.card !== b.card || Math.abs(a.hull - b.hull) > 0.5) lastChange = b;
  }
  // Nachbesserung (R14-GL1-B3): do the heads glide or jump? The last head's right edge – frames strictly between its start and its
  // end (more than 1 px from both), and the first step in % of the way
  let spaltenZwischenbilder = null;
  let spaltenErsterSchrittProzent = null;
  if (headsFirst && headsLast) {
    const iA = after.indexOf(headsFirst);
    const iB = after.indexOf(headsLast);
    const from = after[iA - 1].lr;
    const to = headsLast.lr;
    spaltenZwischenbilder = after.slice(iA, iB).filter((f) => Math.abs(f.lr - from) > 1 && Math.abs(f.lr - to) > 1).length;
    if (Math.abs(to - from) > 1) spaltenErsterSchrittProzent = L.round((100 * Math.abs(headsFirst.lr - from)) / Math.abs(to - from), 0);
  }
  // covered: from the first covered frame to the first frame after the last covered one (its own frame counts whole)
  const cov = after.map((f, i) => (f.covered ? i : -1)).filter((i) => i >= 0);
  let coveredMs = 0;
  if (cov.length) {
    const end = after[cov[cov.length - 1] + 1] ?? after[cov[cov.length - 1]];
    coveredMs = L.round(end.t - after[cov[0]].t, 0);
  }
  return {
    leisteAbMs: iStart >= 0 ? rel(after[iStart]) : null,
    leisteAbBilder: iStart >= 0 ? iStart + 1 : null,
    fertigMs: iSettled >= 0 ? rel(after[iSettled]) : null,
    hullVon: first.hull,
    hullNach: last.hull,
    spaltenAbMs: rel(headsFirst),
    spaltenFertigMs: rel(headsLast),
    spaltenZwischenbilder,
    spaltenErsterSchrittProzent,
    kasterlFertigMs: rel(cardLast),
    ruhigMs: rel(lastChange),
    inhaltMs: wantText ? rel(after.find((f) => f.ptext.includes(wantText))) : rel(after.find((f) => f.panel)),
    verdecktMs: coveredMs,
    verdecktBilder: cov.length,
    ueberBilder: after.filter((f) => f.over).length,
    endeFrei: last.covered ? 0 : 1,
  };
}

/** Cards fully visible and hit at their centre, beside the future panel (right: left of it, left: right of it). */
async function cardTargets(page, ff) {
  return page.evaluate(
    ({ side, room }) => {
      const out = [];
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
        const r = el.getBoundingClientRect();
        if (r.top < 130 || r.bottom > innerHeight - 110 || r.width < 60) continue;
        if (side === 'right' ? r.right > innerWidth - room : r.left < room) continue;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !el.contains(hit)) continue;
        out.push({ id: el.getAttribute('data-itemid'), title: (el.getAttribute('aria-label') || '').split(',')[0], y: r.top, x: r.left });
      }
      out.sort((a, b) => a.y - b.y || a.x - b.x);
      return out;
    },
    { side: SEITE, room: ff.viewport.width >= 2000 ? 700 : 460 },
  );
}

/** The title part of a card (its left third): a tap on the checkbox would check it off. */
async function titlePoint(page, id) {
  return page.evaluate((i) => {
    const el = document.querySelector(`[data-tabscene="active"] [data-itemid="${CSS.escape(i)}"][data-inline="1"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + Math.min(r.width / 3, 60), y: r.top + Math.min(r.height / 2, 22) };
  }, id);
}

async function closeButton(page) {
  return page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const panel = sc && sc.querySelector('[data-panel="details"]');
    const b = panel && [...panel.querySelectorAll('[role="button"],button')].find((x) => x.getAttribute('aria-label') === 'Schließen');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

/** Renders per element id of the last closed window (renderProbe keys, r14-gl1); null where the app does not count them. */
const keyedRenders = (page) => page.evaluate(() => (window.__appRenderWindow && typeof window.__appRenderWindow.keyed === 'function' ? window.__appRenderWindow.keyed() : null));

async function leisteAction(S, ff, cpu, kind, p, trackId, wantText) {
  const { page } = S;
  if (RENDERS) await L.renderWindowStart(page, kind);
  await trackStart(page, trackId, SEITE);
  const m = await L.measure(S, () => press(S, ff, p), { cpu, landMs: LAND_MS });
  const frames = await trackStop(page);
  const renders = RENDERS ? await L.renderWindowStop(page) : null;
  const keyed = RENDERS ? await keyedRenders(page) : null;
  const a = analyse(frames, m.upAt ?? m.startAt, kind, wantText);
  const lt = m.longTasks || [];
  return {
    kind,
    cpu,
    ...a,
    ausgelassenProzent: m.missedPct,
    ausgelassen: m.missed,
    bilder: m.frames,
    laengstesBildMs: m.max,
    longTasks: lt.length,
    longTaskSummeMs: lt.reduce((x, e) => x + e.durMs, 0),
    longTaskMaxMs: lt.reduce((x, e) => Math.max(x, e.durMs), 0),
    renders: renders ? (renders.renders ?? renders) : undefined,
    rendersJeId: keyed ?? undefined,
    fehler: m.triggerError || undefined,
  };
}

function summarize(list) {
  const keys = new Set();
  for (const r of list) for (const k of Object.keys(r)) keys.add(k);
  const out = {};
  for (const k of keys) {
    const vals = list.map((r) => r[k]).filter((v) => typeof v === 'number');
    if (vals.length === 0) continue;
    const s = L.stat(vals);
    out[k] = { median: L.round(s.median, 1), min: L.round(s.min, 1), max: L.round(s.max, 1) };
  }
  return out;
}

/**
 * Card renders of a window per element id: the board's cards (Card) that rendered besides the allowed ones, and the sums of Card and
 * CardView. CardView ids are listed apart (`cardViewIds`): CardView also draws the drag layer's resting ghost (DragLayer, opacity 0),
 * which is no card of the board – it counts in the sum only.
 */
function renderVerdict(r, allowed) {
  const per = r.rendersJeId || {};
  const cardIds = Object.keys(per.Card || {});
  return { card: (r.renders || {}).Card ?? 0, cardView: (r.renders || {}).CardView ?? 0, ids: cardIds, cardViewIds: Object.keys(per.CardView || {}), andere: cardIds.filter((id) => !allowed.includes(id)), jeIdGezaehlt: !!r.rendersJeId };
}

async function scenarioLeiste(browser, profile, daten, cpus) {
  const { S, ff } = await openSession(browser, profile, daten);
  const { page } = S;
  const items = await page.evaluate(() => document.querySelectorAll('[data-tabscene="active"] [data-itemid]').length);
  const heads = await page.evaluate(() => [...document.querySelectorAll('[data-tabscene="active"] [aria-label^="Spalte "]')].map((h) => (h.getAttribute('aria-label') || '').split(',')[0]));
  const targets = await cardTargets(page, ff);
  L.log(`leiste ${profile} ${daten} Seite ${SEITE}: Kasterl im DOM ${items}, Spalten ${heads.length}, Ziele ${targets.length}`);
  if (targets.length < 4) throw new Error(`leiste ${profile} ${daten}: zu wenige Ziele (${targets.length})`);
  const results = [];
  let ti = 0;
  for (const cpu of cpus) {
    for (let run = 0; run <= RUNS; run++) {
      checkLimit();
      const a = targets[ti % targets.length];
      const b = targets[(ti + 3) % targets.length];
      ti++;
      const pa = await titlePoint(page, a.id);
      if (!pa) throw new Error(`Ziel ${a.id} nicht im Bild`);
      const open = await leisteAction(S, ff, cpu, 'auf', pa, a.id, a.title);
      await page.waitForTimeout(400);
      let sw = null;
      if (AKTIONEN.includes('wechsel')) {
        const pb = await titlePoint(page, b.id);
        sw = pb ? await leisteAction(S, ff, cpu, 'wechsel', pb, b.id, b.title) : null;
        await page.waitForTimeout(400);
      }
      const x = await closeButton(page);
      const closedId = sw ? b.id : a.id;
      const cl = x ? await leisteAction(S, ff, cpu, 'zu', x, closedId, null) : null;
      await page.waitForTimeout(700);
      if (run === 0) {
        L.log(`  ×${cpu} Aufwärmlauf verworfen`);
        continue;
      }
      const verdicts = {};
      if (RENDERS) {
        verdicts.auf = renderVerdict(open, [a.id]);
        if (sw) verdicts.wechsel = renderVerdict(sw, [a.id, b.id]);
        if (cl) verdicts.zu = renderVerdict(cl, [closedId]);
      }
      for (const r of [open, sw, cl]) if (r && AKTIONEN.includes(r.kind)) results.push({ run, ziel: r.kind === 'auf' ? a.id : r.kind === 'wechsel' ? b.id : closedId, ...r, renderUrteil: verdicts[r.kind] });
      L.log(`  ×${cpu} Lauf ${run}: auf ab ${open.leisteAbMs} ms, ruhig ${open.ruhigMs}, aus ${open.ausgelassenProzent} %, verdeckt ${open.verdecktMs} ms | zu ab ${cl && cl.leisteAbMs}, aus ${cl && cl.ausgelassenProzent} %${RENDERS ? ` | Card auf ${verdicts.auf.card} (${verdicts.auf.andere.length} andere), zu ${verdicts.zu ? verdicts.zu.card : '–'}` : ''}`);
    }
  }
  await S.context.close();
  const zusammen = {};
  for (const cpu of cpus)
    for (const kind of AKTIONEN) {
      const list = results.filter((r) => r.cpu === cpu && r.kind === kind).map(({ renders, rendersJeId, renderUrteil, ziel, kind: _k, cpu: _c, run, fehler: _f, ...rest }) => rest);
      if (list.length) zusammen[`${kind}-x${cpu}`] = summarize(list);
    }
  return { kasterlImDom: items, spalten: heads, zusammen, einzel: results, fehler: S.errors.slice(0, 10) };
}

// ── uebersicht ──

/** Per frame: rAF time, the board's scroll offset (for the swipe) and the case's sign (`ok`: the action's result is on screen). */
async function frameTrack(page, doneExpr) {
  await page.evaluate((expr) => {
    const w = window;
    // the sign of a case, written in this tool (a string: page.evaluate passes no functions)
    const done = new Function(`return (${expr});`);
    w.__ov = { on: true, frames: [] };
    // the view's main scroll area, once: the tallest element of the active scene that scrolls vertically (from a card's ancestors it
    // missed the board's body in the probe – the swipe scrolled 519 px, the tool read 0)
    let s = null;
    for (const el of document.querySelectorAll('[data-tabscene="active"] *')) {
      if (el.scrollHeight > el.clientHeight + 10 && (!s || el.scrollHeight > s.scrollHeight) && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) s = el;
    }
    const tick = () => {
      if (!w.__ov.on) return;
      const t = performance.now();
      let ok = false;
      try {
        ok = !!done();
      } catch {
        // a sign that cannot be read yet counts as not done
      }
      w.__ov.frames.push({ t, top: s ? s.scrollTop : -1, ok });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, doneExpr);
}

const frameStop = (page) =>
  page.evaluate(() => {
    window.__ov.on = false;
    return window.__ov;
  });

/** The scroll offset's way from the last frame before `start` to the last frame (px). */
function bildlaufWay(frames, start) {
  const before = frames.filter((f) => f.t < start);
  const first = before.length ? before[before.length - 1] : frames[0];
  const last = frames[frames.length - 1];
  return first && last ? L.round(last.top - first.top, 0) : null;
}

/** One case of the overview: the action, then its numbers from `from` (pointerup or the action's start). */
async function overviewCase(S, cpu, name, action, doneExpr, opts = {}) {
  const { page } = S;
  await frameTrack(page, doneExpr);
  const m = await L.measure(S, action, { cpu, landMs: opts.landMs ?? 1500 });
  const ov = await frameStop(page);
  const from = m.upAt ?? m.startAt;
  const fr = ov.frames.filter((f) => f.t >= from);
  // the sign must be false before the action (else it says nothing) and true from some frame after it
  const before = ov.frames.filter((f) => f.t < m.startAt);
  const signBefore = before.length > 0 && before[before.length - 1].ok;
  const doneAt = signBefore ? null : fr.find((f) => f.ok);
  let lastLong = null;
  for (let i = 1; i < fr.length; i++) if (fr[i].t - fr[i - 1].t > 25) lastLong = fr[i];
  let lastScroll = null;
  for (let i = 1; i < fr.length; i++) if (Math.abs(fr[i].top - fr[i - 1].top) > 0.5) lastScroll = fr[i];
  const lt = m.longTasks || [];
  // a scroll is done when it stands (its last move)
  const fertigMs = opts.scroll ? (lastScroll ? L.round(lastScroll.t - from, 0) : null) : doneAt ? L.round(doneAt.t - from, 0) : null;
  return {
    fall: name,
    cpu,
    fertigMs,
    zeichenVorher: signBefore || undefined,
    // „ruhig“: the result stands and no frame after it is longer than 25 ms (the end of the last long one)
    ruhigMs: Math.max(fertigMs ?? 0, lastLong ? L.round(lastLong.t - from, 0) : 0),
    bildlaufEndeMs: opts.scroll ? (lastScroll ? L.round(lastScroll.t - from, 0) : null) : undefined,
    // the whole way from the touch's start (the finger's part and the fling)
    bildlaufPx: opts.scroll ? bildlaufWay(ov.frames, m.startAt) : undefined,
    ausgelassenProzent: m.missedPct,
    laengstesBildMs: m.max,
    longTasks: lt.length,
    longTaskSummeMs: lt.reduce((x, e) => x + e.durMs, 0),
    longTaskMaxMs: lt.reduce((x, e) => Math.max(x, e.durMs), 0),
    fehler: m.triggerError || undefined,
  };
}

async function boxOfRole(page, name, exact = true) {
  const loc = page.locator(SCENE).getByRole('button', { name, exact }).first();
  const b = await loc.boundingBox({ timeout: 10000 }).catch(() => null);
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
}

/** A view's tab in the topbar („Ansichten“: role tab). */
async function topbarButton(page, name) {
  const b = await page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('tab', { name, exact: true }).first().boundingBox({ timeout: 10000 });
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
}

/**
 * Where the calendar's mode `name` („Stunden anzeigen“) is pressed: its switch in the head, or – where the head has no room for it –
 * its row in the menu „Ansicht“ (opened here, outside the measurement).
 */
async function modePoint(page, name) {
  const direct = await boxOfRole(page, name);
  if (direct) return direct;
  const menuBtn = page.locator(`${SCENE} [data-viewmenu]`).first();
  if (!(await menuBtn.count())) return null;
  await menuBtn.click();
  const row = page.getByRole('menu', { name: 'Ansicht', exact: true }).getByRole('menuitemradio', { name, exact: true });
  const b = await row.boundingBox({ timeout: 5000 }).catch(() => null);
  return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
}

/** A free point in a board cell of the current week (no card, no field under it) in the middle of the screen. */
async function freeCellPoint(page) {
  return page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const cells = sc ? [...sc.querySelectorAll('[data-boardcell]')] : [];
    for (const c of cells) {
      const r = c.getBoundingClientRect();
      if (r.top < 160 || r.bottom > innerHeight - 80 || r.width < 80 || r.left < 100 || r.right > innerWidth - 20) continue;
      for (let y = r.bottom - 12; y > r.top + 10; y -= 8) {
        const x = r.left + r.width / 2;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !c.contains(hit) && !hit.closest('[data-boardcell]')) continue;
        if (hit.closest('[data-itemid]') || hit.closest('[data-addfaces]') || hit.closest('[role="button"]')) continue;
        return { x, y };
      }
    }
    return null;
  });
}

/** A free point of the calendar's current page (data-calfree with ±40 px free) in a day from the third on. */
async function freeCalendarPoint(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-tabscene="active"] [data-calpage="current"]');
    const days = bar ? [...bar.children].map((h) => h.getBoundingClientRect()) : [];
    const free = (x, y) => !!document.elementFromPoint(x, y)?.closest('[data-calfree]');
    for (let d = 2; d < days.length + 2; d++) {
      const day = days[d % days.length];
      if (!day) continue;
      const x = day.left + day.width / 2;
      for (let y = 300; y < innerHeight - 80; y += 10) {
        let ok = true;
        for (let k = -40; k <= 40 && ok; k += 10) ok = free(x, y + k);
        if (ok) return { x, y };
      }
    }
    return null;
  });
}

async function esc(page, n = 2) {
  for (let i = 0; i < n; i++) await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

async function scenarioUebersicht(browser, profile, daten, cpus) {
  const { S, ff } = await openSession(browser, profile, daten);
  if (!ff.touch) throw new Error('uebersicht: nur die iPad-Profile (quer, hoch)');
  const { page } = S;
  const touch = touchOf(S);
  const tap = async (p) => {
    await touch('touchStart', p);
    await L.sleep(40);
    await touch('touchEnd', null);
  };
  const results = [];
  for (const cpu of cpus) {
    for (let run = 0; run <= RUNS; run++) {
      checkLimit();
      const row = [];
      // board: swipe up by a finger in the lower part of the board (card or cell: pan-y, the browser scrolls), then back to the top
      await esc(page);
      const card = await page.evaluate(() => {
        const x = innerWidth * 0.35;
        const y = innerHeight * 0.75;
        const hit = document.elementFromPoint(x, y);
        return hit && hit.closest('[data-tabscene="active"]') ? { x, y } : null;
      });
      if (card) {
        row.push(
          await overviewCase(
            S,
            cpu,
            'board-wischen',
            // single CDP touch events, 12 moves of 30 px (the probe: the board scrolls about 510 px with its fling; Chrome's
            // Input.synthesizeScrollGesture with touch moved nothing here)
            async () => {
              await touch('touchStart', card);
              for (let i = 1; i <= 12; i++) {
                await touch('touchMove', { x: card.x, y: card.y - i * 30 });
                await L.sleep(16);
              }
              await touch('touchEnd', null);
            },
            'false',
            { scroll: true, landMs: 2000 },
          ),
        );
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          const c = document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]');
          for (let el = c; el; el = el.parentElement) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10) return void (el.scrollTop = 0);
        });
        await page.waitForTimeout(500);
      }
      // board: a tap on a free spot of a cell chooses it (r14-al1)
      const fp = await freeCellPoint(page);
      if (fp) {
        // the ring of the chosen area (data-arearing, its opacity says whether it shows)
        row.push(await overviewCase(S, cpu, 'board-flaeche', () => tap(fp), "[...document.querySelectorAll('[data-tabscene=\"active\"] [data-arearing]')].some((e) => Number(getComputedStyle(e).opacity) > 0.5)"));
        await esc(page);
      }
      // board → calendar
      const toCal = await topbarButton(page, 'Kalender');
      row.push(await overviewCase(S, cpu, 'board-zu-kalender', () => tap(toCal), "location.pathname === '/calendar' && !!document.querySelector('[data-tabscene=\"active\"] [data-calpage=\"current\"]')", { landMs: 2000 }));
      await page.waitForTimeout(500);
      // calendar: hours, back to the ranges – done when the grid shows the mode (the section „Vormittag“ goes or comes, as the study's
      // kalender/lauf.mjs read it)
      const sections = "document.querySelectorAll('[data-tabscene=\"active\"] [data-calpage=\"current\"] [aria-label=\"Vormittag\"]').length";
      const hours = await modePoint(page, 'Stunden anzeigen');
      if (hours) {
        row.push(await overviewCase(S, cpu, 'kalender-stunden', () => tap(hours), `${sections} === 0`, { landMs: 1500 }));
        await page.waitForTimeout(400);
        await esc(page, 1);
        const ranges = await modePoint(page, 'Zeitbereiche anzeigen');
        if (ranges) row.push(await overviewCase(S, cpu, 'kalender-zeitbereiche', () => tap(ranges), `${sections} > 0`, { landMs: 1500 }));
        await page.waitForTimeout(400);
        await esc(page, 1);
      }
      // calendar: a week forward, then back outside the measurement
      const kw = await page.evaluate(() => (document.querySelector('[data-tabscene="active"]')?.textContent?.match(/KW \d+/) ?? [''])[0]);
      const next = await boxOfRole(page, / vor$/, false);
      if (next) {
        row.push(await overviewCase(S, cpu, 'kalender-woche', () => tap(next), `(document.querySelector('[data-tabscene="active"]')?.textContent?.match(/KW \\d+/) ?? [''])[0] !== ${JSON.stringify(kw)}`, { landMs: 1500 }));
        await page.waitForTimeout(400);
        const prev = await boxOfRole(page, / zurück$/, false);
        if (prev) await tap(prev);
        await page.waitForTimeout(800);
      }
      // calendar: the first tap on free area shows the preview, the tap on it creates (undone with Strg+Z)
      await esc(page);
      const cp = await freeCalendarPoint(page);
      if (cp) {
        row.push(await overviewCase(S, cpu, 'kalender-vorschau', () => tap(cp), "!!document.querySelector('[data-tabscene=\"active\"] [data-createspot]')"));
        await page.waitForTimeout(600);
        const kind = await page.locator(`${SCENE} [data-createspot] [data-createkind]`).first().boundingBox().catch(() => null);
        if (kind) {
          row.push(await overviewCase(S, cpu, 'kalender-anlegen', () => tap({ x: kind.x + kind.width / 2, y: kind.y + kind.height / 2 }), "!!document.querySelector('[data-tabscene=\"active\"] [data-detailcard]')"));
          await page.waitForTimeout(500);
          await esc(page);
          await page.keyboard.press('Control+z');
          await page.waitForTimeout(500);
        }
        await esc(page);
      }
      // calendar → board
      const toBoard = await topbarButton(page, 'Wochenboard');
      row.push(await overviewCase(S, cpu, 'kalender-zu-board', () => tap(toBoard), "location.pathname === '/' && !!document.querySelector('[data-tabscene=\"active\"] [aria-label^=\"Spalte \"]')", { landMs: 2000 }));
      await page.waitForTimeout(600);
      if (run === 0) {
        L.log(`  uebersicht ×${cpu} Aufwärmlauf verworfen`);
        continue;
      }
      for (const r of row) results.push({ run, ...r });
      L.log(`  uebersicht ×${cpu} Lauf ${run}: ${row.map((r) => `${r.fall} ${r.ruhigMs} ms/${r.ausgelassenProzent} %`).join(' · ')}`);
    }
  }
  await S.context.close();
  const zusammen = {};
  for (const cpu of cpus)
    for (const fall of [...new Set(results.map((r) => r.fall))]) {
      const list = results.filter((r) => r.cpu === cpu && r.fall === fall).map(({ fall: _f, cpu: _c, run, fehler: _e, ...rest }) => rest);
      zusammen[`${fall}-x${cpu}`] = summarize(list);
    }
  return { zusammen, einzel: results, fehler: S.errors.slice(0, 10) };
}

// ── ziehen ──

const DRAG_STEPS = 40;
const DRAG_STEP_MS = 16;

async function boardCards(page) {
  return page.evaluate(() => {
    const heads = [...document.querySelectorAll('[data-tabscene="active"] [aria-label^="Spalte "]')].map((h) => {
      const r = h.getBoundingClientRect();
      return { left: r.left, right: r.right };
    });
    const out = [];
    const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
    const right = panel ? panel.getBoundingClientRect().left : innerWidth;
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      // wholly in view, left of the details (R14-GL8-B2: a card scrolled out sideways was held beside the page), clear of the
      // board's edges where a held card pages the board (GL8 „Randblättern“: a card at the top in quer ×4 paged it and fell on
      // „Löschen“ – „Element gelöscht“ instead of landing)
      if (r.top < 240 || r.bottom > innerHeight - 160 || r.width < 60 || r.left < 0 || r.right > right) continue;
      const cx = r.left + r.width / 2;
      const row = el.closest('[data-boardweek]');
      const toRowEnd = row ? row.getBoundingClientRect().bottom - r.bottom : Infinity;
      out.push({ id: el.getAttribute('data-itemid'), col: heads.findIndex((h) => cx >= h.left && cx <= h.right), toRowEnd });
    }
    return { heads, cards: out };
  });
}

async function cardAt(page, id) {
  return page.evaluate((i) => {
    const heads = [...document.querySelectorAll('[data-tabscene="active"] [aria-label^="Spalte "]')].map((h) => h.getBoundingClientRect());
    const el = document.querySelector(`[data-tabscene="active"] [data-itemid="${CSS.escape(i)}"][data-inline="1"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const t = el.querySelector('textarea, [data-cardtitle]');
    const tr = t ? t.getBoundingClientRect() : null;
    const row = el.closest('[data-boardweek]');
    return { col: heads.findIndex((h) => cx >= h.left && cx <= h.right), week: row ? row.getAttribute('data-boardweek') : null, text: { x: r.left + 24, y: tr ? tr.top + Math.min(tr.height / 2, 10) : r.top + 16 }, beside: { x: r.right - 60, y: r.top + r.height - 10 } };
  }, id);
}

/** R14-GL8-B2: the board back at its left edge (a drop or the details may have scrolled it sideways). */
async function boardToLeft(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-tabscene="active"] div')) {
      if (el.scrollWidth > el.clientWidth + 50 && /(auto|scroll)/.test(getComputedStyle(el).overflowX) && el.scrollLeft > 0) el.scrollLeft = 0;
    }
  });
}

/**
 * R14-GL8-B2: where a card held at `from` is dropped – a column in view beside the details (its centre left of the panel): the
 * next one, else the one before; where only the card's own column shows (hoch with the details open) the next week's cell of that
 * column, in view. Null when neither is in view.
 */
async function dropTarget(page, id, from) {
  return page.evaluate(
    ({ i, y }) => {
      const sc = document.querySelector('[data-tabscene="active"]');
      const panel = sc.querySelector('[data-panel="details"]');
      const right = panel ? panel.getBoundingClientRect().left : innerWidth;
      const heads = [...sc.querySelectorAll('[aria-label^="Spalte "]')].map((h) => h.getBoundingClientRect());
      const el = sc.querySelector(`[data-itemid="${CSS.escape(i)}"][data-inline="1"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const col = heads.findIndex((h) => cx >= h.left && cx <= h.right);
      const seen = (h) => !!h && h.left + h.width / 2 > 0 && h.left + h.width / 2 < right - 10;
      for (const k of [col + 1, col - 1]) if (seen(heads[k])) return { ziel: 'spalte', col: k, x: heads[k].left + heads[k].width / 2, y: y + 20 };
      // the week after, else the week before: a drop point in its cell, clear of the paging edges
      const row = el.closest('[data-boardweek]');
      const rows = [...sc.querySelectorAll('[data-boardweek]')]
        .map((e) => {
          const b = e.getBoundingClientRect();
          return { week: e.getAttribute('data-boardweek'), top: b.top, bottom: b.bottom };
        })
        .sort((a, b) => a.top - b.top);
      const at = rows.findIndex((w) => row && w.week === row.getAttribute('data-boardweek'));
      for (const w of at >= 0 ? [rows[at + 1], rows[at - 1]] : []) {
        if (!w) continue;
        const lo = Math.max(w.top + 40, 240);
        const hi = Math.min(w.bottom - 40, innerHeight - 160);
        if (lo <= hi) return { ziel: 'woche', week: w.week, x: cx, y: (lo + hi) / 2 };
      }
      // a week row taller than the view (hoch: up to 1100 px): the board scrolled up until the next week's top stands at 55 % of the
      // view, the card still in it – then the caller asks again
      // (or down until the week before ends at 45 %)
      const next = at >= 0 ? rows[at + 1] : undefined;
      const prev = at >= 1 ? rows[at - 1] : undefined;
      let box = el.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      const down = next ? next.top - innerHeight * 0.55 : 0;
      const up = prev ? prev.bottom - innerHeight * 0.45 : 0;
      for (const delta of [down, up]) {
        if (box && delta !== 0 && r.top - delta >= 240 && r.bottom - delta <= innerHeight - 160) {
          box.scrollTop += delta;
          return { ziel: null, geschoben: Math.round(delta) };
        }
      }
      return { ziel: null, karte: { top: r.top, bottom: r.bottom, col }, zeilen: rows.map((w) => `${w.week} ${Math.round(w.top)}–${Math.round(w.bottom)}`), at };
    },
    { i: id, y: from.y },
  );
}

async function scenarioZiehen(browser, profile, daten, cpus) {
  const { S, ff } = await openSession(browser, profile, daten);
  if (!ff.touch) throw new Error('ziehen: nur die iPad-Profile (quer, hoch)');
  const { page } = S;
  const touch = touchOf(S);
  const results = [];
  const used = new Set();
  for (const cpu of cpus) {
    for (const lage of ['frei', 'nachTipp', 'daneben', 'anderes']) {
      for (let run = 0; run < Math.max(1, Math.min(RUNS, 2)); run++) {
        checkLimit();
        await boardToLeft(page);
        await page.waitForTimeout(200);
        const { cards } = await boardCards(page);
        // a card not dragged yet in column 1 or 2 near its week's end (the next week reachable where only its column shows), else
        // anywhere in column 1 or 2, else in any column, else one dragged before (each drop was undone)
        const fresh = (k) => (k.col === 0 || k.col === 1) && !used.has(k.id);
        let c = cards.find((k) => fresh(k) && k.toRowEnd < 300) || cards.find(fresh) || cards.find((k) => !used.has(k.id)) || cards.find((k) => k.col === 0 || k.col === 1);
        if (!c) throw new Error('ziehen: kein Kasterl ganz im Bild');
        const other = cards.find((k) => k.id !== c.id && k.col !== c.col);
        if (lage === 'nachTipp' || lage === 'daneben') {
          const p0 = await cardAt(page, c.id);
          await page.touchscreen.tap(p0.text.x, p0.text.y);
          await page.waitForTimeout(900);
        }
        if (lage === 'anderes' && other) {
          const po = await cardAt(page, other.id);
          await page.touchscreen.tap(po.text.x, po.text.y);
          await page.waitForTimeout(900);
          // R14-GL8-B2: the chosen card's column scrolls into view (hoch) – the card to drag is one still in view beside it
          const inView = (await boardCards(page)).cards.filter((k) => k.id !== other.id && !used.has(k.id));
          if (!inView.some((k) => k.id === c.id) && inView.length) c = inView[0];
        }
        used.add(c.id);
        let before = await cardAt(page, c.id);
        let from = lage === 'daneben' ? before.beside : before.text;
        let target = await dropTarget(page, c.id, from);
        if (target && target.geschoben) {
          await page.waitForTimeout(500);
          before = await cardAt(page, c.id);
          from = lage === 'daneben' ? before.beside : before.text;
          target = await dropTarget(page, c.id, from);
        }
        if (!target || !target.ziel) throw new Error(`ziehen ${lage}: keine Spalte und keine Woche neben dem Kasterl im Bild (${JSON.stringify(target)})`);
        const to = { x: target.x, y: target.y };
        let lifted = false;
        const m = await L.measure(
          S,
          async () => {
            await touch('touchStart', from);
            await L.sleep(400);
            for (let i = 1; i <= DRAG_STEPS; i++) {
              await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / DRAG_STEPS, y: from.y + ((to.y - from.y) * i) / DRAG_STEPS });
              if (i === 10) lifted = await page.evaluate(() => !!document.documentElement.getAttribute('data-itemdrag') || [...document.querySelectorAll('[data-dragghost]')].some((g) => g.getBoundingClientRect().width > 20 && g.childElementCount > 0));
              await L.sleep(DRAG_STEP_MS);
            }
            await L.sleep(200);
            await touch('touchEnd', null);
          },
          { cpu, landMs: 1000 },
        );
        await page.waitForTimeout(400);
        const after = await cardAt(page, c.id);
        const landed = !!after && (target.ziel === 'spalte' ? after.col === target.col : after.week === target.week);
        const lt = m.longTasks || [];
        const r = { cpu, lage, run, id: c.id, ziel: target.ziel, gehoben: lifted, gelandet: landed, ziehenAusgelassenProzent: m.ziehen ? m.ziehen.missedPct : null, ziehenLaengstesBildMs: m.ziehen ? m.ziehen.max : null, landungAusgelassenProzent: m.landung ? m.landung.missedPct : null, landungLaengstesBildMs: m.landung ? m.landung.max : null, longTasks: lt.length, longTaskSummeMs: lt.reduce((x, e) => x + e.durMs, 0), fehler: m.triggerError || undefined };
        results.push(r);
        L.log(`  ziehen ×${cpu} ${lage}: gehoben ${lifted}, gelandet ${landed} (${target.ziel}), ziehen ${r.ziehenAusgelassenProzent} %, Landung ${r.landungAusgelassenProzent} %`);
        if (landed) {
          await page.keyboard.press('Control+z').catch(() => undefined);
          await page.waitForTimeout(500);
        }
        const x = await closeButton(page);
        if (x) await page.touchscreen.tap(x.x, x.y);
        await page.waitForTimeout(600);
        await esc(page);
      }
    }
  }
  await S.context.close();
  const zusammen = {};
  for (const cpu of cpus)
    for (const lage of ['frei', 'nachTipp', 'daneben', 'anderes']) {
      const list = results.filter((r) => r.cpu === cpu && r.lage === lage);
      zusammen[`${lage}-x${cpu}`] = { ...summarize(list.map(({ lage: _l, cpu: _c, run, id, ziel: _z, gehoben, gelandet, fehler: _e, ...rest }) => rest)), ziel: [...new Set(list.map((r) => r.ziel))].join(','), gehoben: `${list.filter((r) => r.gehoben).length}/${list.length}`, gelandet: `${list.filter((r) => r.gelandet).length}/${list.length}` };
    }
  return { zusammen, einzel: results, fehler: S.errors.slice(0, 10) };
}

// ── tasten ──

/** In the page: per key the keydown, the end of its processing, the end of the frame that shows it (schreiben.cjs). */
async function typingRecorder(page) {
  await page.evaluate(() => {
    const w = window;
    if (w.__typingInit) return;
    w.__typingInit = true;
    w.__typing = [];
    w.__typingOn = false;
    let cur = null;
    w.addEventListener(
      'keydown',
      (e) => {
        if (!w.__typingOn || e.repeat) return;
        const r = { t0: e.timeStamp, key: e.key, processed: null, painted: null, frames: 0 };
        w.__typing.push(r);
        cur = r;
        const onFrame = () => {
          r.frames++;
          if (r.processed === null && r.frames < 10) {
            requestAnimationFrame(onFrame);
            return;
          }
          const ch = new MessageChannel();
          ch.port1.onmessage = () => {
            r.painted = performance.now();
          };
          ch.port2.postMessage(0);
        };
        requestAnimationFrame(onFrame);
      },
      true,
    );
    const done = () => {
      const r = cur;
      if (r && r.processed === null) queueMicrotask(() => r.processed === null && (r.processed = performance.now()));
    };
    w.addEventListener('input', done);
  });
}

async function typeKeys(page, cpu, S) {
  await page.evaluate(() => {
    window.__typing.length = 0;
    window.__typingOn = true;
  });
  if (cpu > 1) await S.cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  for (const k of ['a', 'b', 'c', 'd', 'Backspace', 'Backspace', 'Backspace', 'Backspace']) {
    await page.keyboard.press(k);
    await L.sleep(150);
  }
  await L.sleep(300);
  if (cpu > 1) await S.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return page.evaluate(() => {
    window.__typingOn = false;
    return window.__typing.map((r) => (r.painted === null ? null : Math.round(r.painted - r.t0)));
  });
}

/** From the tap until a title field has the caret: per frame the focused field (card, panel or another). */
async function caretTime(S, ff, cpu, p) {
  const { page } = S;
  await page.evaluate(() => {
    const w = window;
    w.__fokus = { on: true, log: [] };
    const tick = () => {
      if (!w.__fokus.on) return;
      const a = document.activeElement;
      const what = a && a.tagName === 'TEXTAREA' ? (a.closest('[data-panel="details"]') ? 'Leiste' : a.closest('[data-itemid]') ? 'Kasterl' : 'Feld') : null;
      const last = w.__fokus.log[w.__fokus.log.length - 1];
      if (!last || last.what !== what) w.__fokus.log.push({ t: performance.now(), what });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const m = await L.measure(S, () => press(S, ff, p), { cpu, landMs: 1200 });
  const log = await page.evaluate(() => {
    window.__fokus.on = false;
    return window.__fokus.log;
  });
  const up = m.upAt ?? m.startAt;
  const hit = log.find((e) => e.what && e.t >= up - 1);
  return { schreibmarkeMs: hit ? L.round(hit.t - up, 0) : null, wo: hit ? hit.what : null, longTaskSummeMs: (m.longTasks || []).reduce((x, e) => x + e.durMs, 0) };
}

async function scenarioTasten(browser, profile, daten, cpus) {
  const { S, ff } = await openSession(browser, profile, daten);
  const { page } = S;
  await typingRecorder(page);
  const targets = await cardTargets(page, ff);
  if (targets.length < 2) throw new Error('tasten: zu wenige Ziele');
  const results = [];
  let ti = 0;
  for (const cpu of cpus) {
    for (let run = 0; run <= RUNS; run++) {
      checkLimit();
      const a = targets[ti++ % targets.length];
      await esc(page);
      const p = await titlePoint(page, a.id);
      const caret = await caretTime(S, ff, cpu, p);
      await page.waitForTimeout(500);
      // keys in the card's title (the first tap writes there, N310 A; with the mouse the click edits it as well)
      const inCard = await page.evaluate(() => {
        const t = document.activeElement;
        return !!t && t.tagName === 'TEXTAREA' && !t.closest('[data-panel="details"]');
      });
      const karte = inCard ? await typeKeys(page, cpu, S) : null;
      await esc(page, 1);
      // keys in the panel's title: its button „Titel ändern: …“ opens the field there
      const btn = page.locator(`${SCENE} [data-panel="details"]`).getByRole('button', { name: /^Titel ändern:/ }).first();
      let leiste = null;
      if (await btn.count()) {
        const b = await btn.boundingBox();
        if (b) {
          await press(S, ff, { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 });
          await page.waitForTimeout(500);
          const inPanel = await page.evaluate(() => !!document.activeElement && document.activeElement.tagName === 'TEXTAREA' && !!document.activeElement.closest('[data-panel="details"]'));
          if (inPanel) leiste = await typeKeys(page, cpu, S);
        }
      }
      await esc(page, 3);
      await page.waitForTimeout(500);
      if (run === 0) {
        L.log(`  tasten ×${cpu} Aufwärmlauf verworfen`);
        continue;
      }
      const stat = (arr) => {
        const s = arr ? L.stat(arr.filter((v) => typeof v === 'number')) : null;
        return s ? { median: s.median, max: s.max } : null;
      };
      const r = { cpu, run, ziel: a.id, ...caret, tasteKasterl: stat(karte), tasteLeiste: stat(leiste), tastenKasterl: karte, tastenLeiste: leiste };
      results.push(r);
      L.log(`  tasten ×${cpu} Lauf ${run}: Schreibmarke ${caret.schreibmarkeMs} ms (${caret.wo}), Taste Kasterl ${JSON.stringify(r.tasteKasterl)}, Leiste ${JSON.stringify(r.tasteLeiste)}`);
    }
  }
  await S.context.close();
  const zusammen = {};
  for (const cpu of cpus) {
    const list = results.filter((r) => r.cpu === cpu);
    const all = (key) => list.flatMap((r) => r[key] || []).filter((v) => typeof v === 'number');
    const s = (vals) => {
      const st = L.stat(vals);
      return st ? { median: st.median, min: st.min, max: st.max, n: vals.length } : null;
    };
    zusammen[`x${cpu}`] = { schreibmarkeMs: s(list.map((r) => r.schreibmarkeMs).filter((v) => typeof v === 'number')), wo: [...new Set(list.map((r) => r.wo))], tasteKasterlMs: s(all('tastenKasterl')), tasteLeisteMs: s(all('tastenLeiste')) };
  }
  return { zusammen, einzel: results, fehler: S.errors.slice(0, 10) };
}

// ── abhaken (r14-gl7, M8) ──

/**
 * Cards wholly in view left of a future panel with a checkbox hit at its centre (`data-checkfor`; it lies over the card, not inside
 * its element), and whether it is checked.
 */
async function checkTargets(page) {
  return page.evaluate(() => {
    const out = [];
    const sc = document.querySelector('[data-tabscene="active"]');
    for (const el of sc.querySelectorAll('[data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 130 || r.bottom > innerHeight - 60 || r.width < 60 || r.left < 0 || r.right > innerWidth - 460) continue;
      const id = el.getAttribute('data-itemid');
      const box = sc.querySelector(`[data-checkfor="${CSS.escape(id)}"]`);
      if (!box) continue;
      const b = box.getBoundingClientRect();
      const p = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      const hit = document.elementFromPoint(p.x, p.y);
      if (!hit || !box.contains(hit)) continue;
      out.push({ id, p, checked: box.getAttribute('aria-checked') === 'true' });
    }
    return out;
  });
}

/** The card's checkbox state (null: not in the DOM), its week row and the week rows mounted in the active scene. */
async function checkState(page, id) {
  return page.evaluate((i) => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const box = sc.querySelector(`[data-checkfor="${CSS.escape(i)}"]`);
    const el = sc.querySelector(`[data-itemid="${CSS.escape(i)}"][data-inline="1"]`);
    const row = el ? el.closest('[data-boardweek]') : null;
    const weeks = new Set([...sc.querySelectorAll('[data-boardweek]')].map((e) => e.getAttribute('data-boardweek')));
    return { checked: box ? box.getAttribute('aria-checked') === 'true' : null, week: row ? row.getAttribute('data-boardweek') : null, zeilen: weeks.size };
  }, id);
}

/** Centre of a button of the details panel by its name. */
async function panelButton(page, name) {
  return page.evaluate((n) => {
    const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
    const b = panel && [...panel.querySelectorAll('[role="button"],button')].find((x) => x.getAttribute('aria-label') === n);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
}

/** One counted action: the render window around `p`'s press, renders per probe name, the frame numbers. */
async function countedPress(S, ff, cpu, label, p) {
  await L.renderWindowStart(S.page, label);
  const m = await L.measure(S, () => press(S, ff, p), { cpu, landMs: 800 });
  const renders = (await L.renderWindowStop(S.page)) || {};
  const r = renders.renders ?? renders;
  const lt = m.longTasks || [];
  return { weekRow: r.WeekRow ?? 0, cellBackground: r.CellBackground ?? 0, slotFrame: r.SlotFrame ?? 0, card: r.Card ?? 0, board: r.Board ?? 0, renders: r, ausgelassenProzent: m.missedPct, laengstesBildMs: m.max, longTaskSummeMs: lt.reduce((x, e) => x + e.durMs, 0), fehler: m.triggerError || undefined };
}

async function scenarioAbhaken(browser, profile, daten, cpus) {
  const { S, ff } = await openSession(browser, profile, daten);
  const { page } = S;
  const results = [];
  const used = new Set();
  let startTop = null;
  for (const cpu of cpus) {
    for (let run = 0; run <= RUNS; run++) {
      checkLimit();
      // each run from the board's left edge at the offset it opened with (the open panel may have scrolled it to its card)
      await boardToLeft(page);
      startTop = await page.evaluate((top) => {
        const c = document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]');
        for (let el = c; el; el = el.parentElement) {
          if (!(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 10)) continue;
          if (top === null) return el.scrollTop;
          el.scrollTop = top;
          return top;
        }
        return top;
      }, startTop);
      await page.waitForTimeout(500);
      const all = await checkTargets(page);
      const targets = all.filter((x) => !x.checked);
      const t = targets.find((x) => !used.has(x.id)) || targets[0];
      if (!t) throw new Error(`abhaken: kein offenes Kasterl mit Haken ganz im Bild (${all.length} mit Haken, alle abgehakt)`);
      used.add(t.id);
      const vorher = await checkState(page, t.id);
      const ab = await countedPress(S, ff, cpu, 'abhaken', t.p);
      await page.waitForTimeout(300);
      const nach = await checkState(page, t.id);
      // undone: the checkbox again where the card still shows, else Strg+Z
      const again = (await checkTargets(page)).find((x) => x.id === t.id);
      if (again) await press(S, ff, again.p);
      else await page.keyboard.press('Control+z').catch(() => undefined);
      await page.waitForTimeout(600);
      // Gegenfall: the card's panel open, „Woche vor“ – its old and its new week row change
      let woche = null;
      const pt = await titlePoint(page, t.id);
      if (pt) {
        await press(S, ff, pt);
        await page.waitForTimeout(900);
        const vor = await panelButton(page, 'Woche vor');
        if (vor) {
          const w0 = await checkState(page, t.id);
          woche = await countedPress(S, ff, cpu, 'woche', vor);
          await page.waitForTimeout(300);
          const w1 = await checkState(page, t.id);
          woche = { ...woche, wocheVon: w0.week, wocheNach: w1.week, zeilenVorher: w0.zeilen, zeilenNachher: w1.zeilen };
          const back = await panelButton(page, 'Woche zurück');
          if (back) await press(S, ff, back);
          await page.waitForTimeout(500);
        }
        const x = await closeButton(page);
        if (x) await press(S, ff, x);
        await page.waitForTimeout(700);
        await esc(page);
      }
      if (run === 0) {
        L.log(`  ×${cpu} Aufwärmlauf verworfen`);
        continue;
      }
      const r = { cpu, run, id: t.id, zeilen: vorher.zeilen, abgehakt: !vorher.checked && nach.checked === true, abhaken: ab, woche };
      results.push(r);
      L.log(`  abhaken ×${cpu} Lauf ${run}: Zeilen ${vorher.zeilen}, abgehakt ${r.abgehakt}, WeekRow ${ab.weekRow} (CellBackground ${ab.cellBackground}, Card ${ab.card}) | Woche vor ${woche ? `${woche.wocheVon} → ${woche.wocheNach}: WeekRow ${woche.weekRow}` : '–'}`);
    }
  }
  await S.context.close();
  const zusammen = {};
  for (const cpu of cpus) {
    const list = results.filter((r) => r.cpu === cpu);
    const pick = (f) => list.map(f).filter((v) => typeof v === 'number');
    const st = (vals) => (vals.length ? { median: L.round(L.stat(vals).median, 1), min: Math.min(...vals), max: Math.max(...vals) } : null);
    zusammen[`x${cpu}`] = {
      zeilen: st(pick((r) => r.zeilen)),
      abgehakt: `${list.filter((r) => r.abgehakt).length}/${list.length}`,
      abhakenWeekRow: st(pick((r) => r.abhaken.weekRow)),
      abhakenCellBackground: st(pick((r) => r.abhaken.cellBackground)),
      abhakenSlotFrame: st(pick((r) => r.abhaken.slotFrame)),
      abhakenCard: st(pick((r) => r.abhaken.card)),
      abhakenAusgelassenProzent: st(pick((r) => r.abhaken.ausgelassenProzent)),
      abhakenLaengstesBildMs: st(pick((r) => r.abhaken.laengstesBildMs)),
      wocheWeekRow: st(pick((r) => (r.woche ? r.woche.weekRow : undefined))),
      wocheVerschoben: `${list.filter((r) => r.woche && r.woche.wocheVon && r.woche.wocheNach && r.woche.wocheVon !== r.woche.wocheNach).length}/${list.length}`,
    };
  }
  return { zusammen, einzel: results, fehler: S.errors.slice(0, 10) };
}

// ── run ──

let partial = null;
let outFile = null;
function checkLimit() {
  if ((Date.now() - t0Run) / 60000 <= MAX_MIN) return;
  const file = L.abortPath(PAKET, LABEL);
  L.writeResult(file, { ...partial, abbruch: `Obergrenze ${MAX_MIN} min erreicht` });
  L.log('Obergrenze erreicht – Teilergebnis', file);
  stopDemo();
  process.exit(2);
}

/** Verdicts of a leiste configuration (G-E10, GL1 Abnahme in Zahlen). */
function leisteVerdicts(conf, profile, cpu) {
  const out = {};
  const ipad = PROFILES[profile].ipad;
  for (const kind of ['auf', 'zu']) {
    const z = conf.zusammen[`${kind}-x${cpu}`];
    if (!z) continue;
    const ab = z.leisteAbMs?.median ?? null;
    if (ipad && cpu === 4) out[`${kind}LeisteAbHoechstens${LEISTE_AB_MS}`] = ab === null ? null : ab <= LEISTE_AB_MS;
    out[`${kind}AusgelassenHoechstens${AUSGELASSEN_PCT}`] = z.ausgelassenProzent ? z.ausgelassenProzent.median <= AUSGELASSEN_PCT : null;
    out[`${kind}VerdecktHoechstens${GLIDE_MS}`] = z.verdecktMs ? z.verdecktMs.max <= GLIDE_MS : null;
    out[`${kind}NieUeberDerHuelle`] = z.ueberBilder ? z.ueberBilder.max === 0 : null;
    out[`${kind}EndeFrei`] = z.endeFrei ? z.endeFrei.min === 1 : null;
  }
  if (RENDERS) {
    const runs = conf.einzel.filter((r) => r.cpu === cpu && r.renderUrteil);
    for (const kind of ['auf', 'zu', 'wechsel']) {
      const list = runs.filter((r) => r.kind === kind).map((r) => r.renderUrteil);
      if (!list.length) continue;
      const maxCard = Math.max(...list.map((v) => v.card));
      const maxView = Math.max(...list.map((v) => v.cardView));
      const counted = list.every((v) => v.jeIdGezaehlt);
      const others = list.some((v) => v.andere.length > 0);
      const counter = list.every((v) => v.card > 0);
      out[`${kind}Renders`] = { cardMax: maxCard, cardViewMax: maxView, jeIdGezaehlt: counted, andereKasterl: others, gegenfallUeber0: counter };
      if (kind === 'wechsel') out.wechselNurDieBeiden = counted ? !others && maxCard <= 4 : null;
      else out[`${kind}NurDasEine`] = counted ? !others && maxCard <= 2 && maxView <= 3 && counter : null;
    }
  }
  return out;
}

/** Differences of the medians against an earlier file of this tool (VORHER). */
function compare(now, before) {
  const out = {};
  for (const [key, conf] of Object.entries(now.konfigurationen)) {
    const old = before.konfigurationen?.[key];
    if (!old) continue;
    const diff = {};
    for (const [step, vals] of Object.entries(conf.zusammen || {})) {
      const o = old.zusammen?.[step];
      if (!o) continue;
      const d = {};
      for (const [k, v] of Object.entries(vals)) if (v && typeof v.median === 'number' && o[k] && typeof o[k].median === 'number') d[k] = { vorher: o[k].median, nachher: v.median, diff: L.round(v.median - o[k].median, 1) };
      diff[step] = d;
    }
    out[key] = diff;
  }
  return out;
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  outFile = file;
  const stand = await L.readStand(BASE);
  const result = {
    werkzeug: 'ipad.cjs',
    base: BASE,
    stand,
    paket: PAKET,
    label: LABEL,
    szenarien: SZENARIEN,
    profile: PROFILE_KEYS,
    cpus: CPUS,
    daten: DATEN,
    seite: SEITE,
    aktionen: AKTIONEN,
    laeufe: RUNS,
    renders: RENDERS,
    landMs: LAND_MS,
    beschreibung:
      'iPad-Profil (r14-gl1): Chrome headless, 1180 × 820 bzw. 820 × 1180 mit Touch und isMobile, CPU-Drosselung per CDP nur im Messfenster; PC 1440 × 900 und 2560 × 1440 mit Maus, ×1. „Leiste ab“ und „ganz offen/zu“ wie latenz.cjs (erste Bewegung der Hülle nach pointerup; erster Frame mit der Endbreite, die drei Frames bleibt), Zeiten in ms nach pointerup; „verdeckt“ = der letzte Spaltenkopf liegt über den sichtbaren Rand des Boards hinaus (Leiste rechts: linke Kante der Hülle + 1 px; links: rechter Fensterrand + 1 px), während das Layout sagt, dass alles passt (Bildlaufbereich overflow-x hidden; scrollt das Board seitwärts, liegen die übrigen Spalten gewollt außerhalb); ausgelassene Bilder, längstes Bild und Long Tasks von pointerdown bis LAND_MS nach pointerup (lib.cjs measure). Je Konfiguration 1 Aufwärmlauf + RUNS Läufe.',
    konfigurationen: {},
    abnahme: {},
  };
  partial = result;
  const browser = await L.launch();
  try {
    for (const scenario of SZENARIEN) {
      for (const profile of PROFILE_KEYS) {
        const cpus = PROFILES[profile].ipad ? CPUS : [1];
        for (const daten of DATEN) {
          const key = `${scenario}|${profile}|${daten}|${SEITE}`;
          L.log(`== ${key} ×${cpus.join(',')}`);
          try {
            const conf =
              scenario === 'leiste'
                ? await scenarioLeiste(browser, profile, daten, cpus)
                : scenario === 'uebersicht'
                  ? await scenarioUebersicht(browser, profile, daten, cpus)
                  : scenario === 'ziehen'
                    ? await scenarioZiehen(browser, profile, daten, cpus)
                    : scenario === 'abhaken'
                      ? await scenarioAbhaken(browser, profile, daten, cpus)
                      : await scenarioTasten(browser, profile, daten, cpus);
            result.konfigurationen[key] = conf;
            if (scenario === 'leiste') for (const cpu of cpus) result.abnahme[`${key}|x${cpu}`] = leisteVerdicts(conf, profile, cpu);
          } catch (e) {
            fehler.push(`${key}: ${String(e).slice(0, 300)}`);
            L.log('FEHLER', key, String(e).slice(0, 300));
          }
        }
      }
    }
  } finally {
    await browser.close();
    stopDemo();
  }
  result.fehler = fehler;
  result.dauerS = Math.round((Date.now() - t0Run) / 1000);
  if (VORHER) result.vergleich = { vorher: VORHER, unterschiede: compare(result, JSON.parse(fs.readFileSync(VORHER, 'utf8'))) };
  L.writeResult(file, result);
  L.log('Ergebnis', file);
  for (const [k, v] of Object.entries(result.abnahme)) L.log('Abnahme', k, JSON.stringify(v));
}

main().catch((e) => {
  console.error(e);
  stopDemo();
  if (partial && outFile) {
    try {
      L.writeResult(L.abortPath(PAKET, LABEL), { ...partial, abbruch: String(e).slice(0, 400) });
    } catch {
      // the error itself is what counts
    }
  }
  process.exit(1);
});
