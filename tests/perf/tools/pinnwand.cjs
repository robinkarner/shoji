// The pinboard at a production export (r12c/p17b, Auftrag runde12-los-c Paket 17b Abnahme 9
//): 1440×900, the standard seed with 500 cards on „Allgemein“ (`seed=42&canvas=500`), rAF logger as in
// tests/perf/PROTOKOLL.md §6c (lib.cjs measure): missed frames, p95, longest gap, long tasks and long animation frames.
// Scenarios (SZENARIEN, comma separated; drag, pan and zoom also at CPUS 4, which is only noted):
// - erster: the first visit of the pinboard (from the board, a click on the tab): time from the click to the first painted
//   frame with cards (requirement).
// - ziehen: a card in view lifted (4 × 3 px), drawn 40 moves over 640 ms, held 200 ms, released; Strg+Z.
// - ziehen-verbindungen (r13-z0 requirement 10; only when named in SZENARIEN, with SEED=seed=42&canvas=500&links=200): the knot
//   card – the card with the most connections (the hook's edges()) – drawn like „ziehen“; besides the frames the connections in the
//   live layer during the drag (`liveEdges`, its lines follow the card) and in the resting layer.
// - gruppe-verbindungen (r13-z0 requirement 10; only when named, with links=200): the knot and the 9 mounted cards with the most
//   connections next, chosen by Umschalt+click (about 20 connections together), drawn by the knot like „ziehen“; Strg+Z.
// - groesse (r14-pw, Gate A „Größe ziehen“; only when named in SZENARIEN): a card in view chosen, its right pill pulled 200 px
//   over 640 ms, held 200 ms, released; Strg+Z. r14-gl6: with PROFIL=ipad-quer (1180 × 820, touch) chosen by a tap and pulled by
//   a finger (CDP touch events), also at CPUS 4 – the other scenarios keep the mouse.
// - pfeil (r13-gk4, SPEZ §9 A13; only when named in SZENARIEN): the tool „Pfeil“ (key P), a pull from the body of a card in view
//   drawn like „ziehen“ (the dashed draft follows, `entwurf` notes that it showed), held 200 ms, Esc before the release.
// - pan: the wheel pans fast over about 3 screens (40 events of 100 px sideways, one per frame budget) and back; besides the
//   frames, in every frame the cards that lie in the visible part by the store (rects of the hook, world units) against the
//   cards mounted in the DOM or drawn over the budget – the frames with a visible card missing („keine leere Fläche“, V144).
// - pan-vorschau (r12fs/fs10, FS10-PINNWAND-B2): the same pan at the preview level (key 0, then two notches out: about 69 %),
//   where the cards show their preview rows (PreviewRows) – the standard pan runs at the fit (25 %, the title level).
// - pan-voll (r12fs/fs10, FS10-PINNWAND-B3; only when named in SZENARIEN): the same pan at 100 % (key 0, the full level), where
//   the cards mounted anew measure their faces.
// - zoom: Ctrl+wheel in steps across 40 % and 90 % (out from about 100 % to 30 %, then back in), the staged switch of the
//   faces after each end included: long tasks over 50 ms (target 0).
// - einpassen: the key 1 after a zoom-in (a camera move), frames of the move.
// - anfahren: Tab walks to the next card in reading order that lies outside the view – the camera moves to it (goToCard).
// - freilegen: a click on a card at the right edge and the key I (r13-u3: a click chooses without the panel) – its panel opens
//   over it and the camera frees it: time from the click until no part of the card lies under the panel (target ≤ 600 ms), frames of the move.
//   r13-g7 (G7-E2): mirrored – the panel stands on the right since G7, the card lies at the right edge and is freed to the left
//   of it (before: a card at the left edge, the panel on the left; files up to …-r13-g7-vorher.json).
// - loeschen: a card drawn onto the delete zone and released (it vanishes), Strg+Z.
// - pan-schreiben, zoom-schreiben (r13-u3; only when named in SZENARIEN): at 100 % a note written in its card (clicked twice, its
//   field focused) while the view pans as in „pan“ or zooms two Ctrl+wheel notches in and out; `nochImSchreiben` = the field
//   still holds the focus afterwards. ziehen-schreiben (R13-U3-B10): that note itself drawn at its bottom band as in „ziehen“.
// - details: the details latency of the pinboard (GEMEINSAM „Details-Latenz“, ab 17b Pinnwand): a click on a card in view; per
//   frame from pointerup the choice on the card (data-chosen), the overlay mounted, the card's title readable in it and the
//   overlay's right edge – „ganz offen“ = the final edge three frames in a row; long tasks from pointerdown to 1 s after; then a
//   switch to another card while the overlay is open (title readable, does it close?). Targets: reaction ≤ 50 ms, ganz offen
//   ≤ 300 ms, switch ≤ 50 ms without closing, no long task > 50 ms.
// Since r12fs/fs10 the first visit shows the start view (startCamera: 80 % at the top-left corner for 500 cards at 1440); every
// scenario but „erster“ starts from „Einpassen“ (the key 1 after the cards stand) as before – the numbers stay comparable.
// Parameters (environment): BASE (an export :8091–:8099), RUNS (3), CPUS (1 | 1,4), SZENARIEN, LABEL, PAKET (p17b), OUT,
// PROFIL (desktop | ipad-quer; r14-gl6, for groesse).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   BASE=http://localhost:8091 LABEL=pinnwand node tests/perf/tools/pinnwand.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '3'));
const CPUS = L.envList('CPUS', '1').map(Number);
const SCENARIOS = L.envList('SZENARIEN', 'erster,details,ziehen,pan,pan-vorschau,zoom,einpassen,anfahren,freilegen,loeschen');
const SEED = L.env('SEED', 'seed=42&canvas=500');
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p17b');
const SCENE = '[data-tabscene="active"]';
// r14-gl6 (Fassung 3, V4: GL6 changes the pull of a size mostly at the touch): the iPad held sideways, as the block 1180 × 820
const IPAD_QUER = { key: 'ipad-quer-1180x820', viewport: { width: 1180, height: 820 }, touch: true, isMobile: true };
const FF = L.env('PROFIL', 'desktop') === 'ipad-quer' ? IPAD_QUER : L.FFS.desktop;

async function glide(page, a, b, steps, stepMs = 16) {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await L.sleep(stepMs);
  }
}

/**
 * The surface's rectangle and a card fully in view (not under the panel's place at the right since r13-g7 – `panel` px, 380 by
 * default; 0: anywhere), as page points.
 */
async function cardInView(page, opts = {}) {
  return page.evaluate(
    ({ scene, right }) => {
      const s = document.querySelector(`${scene} [data-canvas]`).getBoundingClientRect();
      for (const el of document.querySelectorAll(`${scene} [data-canvascard]`)) {
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.left < s.left + 40 || r.top < s.top + 40 || r.right > s.right - right || r.bottom > s.bottom - 120) continue;
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
        if (!at || !el.contains(at)) continue;
        return { id: el.dataset.canvascard, x: r.left + r.width / 2, y: r.top + Math.min(20, r.height / 2), left: r.left, w: r.width, s: { x: s.left, y: s.top, w: s.width, h: s.height } };
      }
      return null;
    },
    { scene: SCENE, right: Math.max(40, opts.panel ?? 380) },
  );
}

/** In the page: per frame, the cards the store places in the view (≥ 4 px of them) that the DOM does not show. */
async function holesStart(page) {
  await page.evaluate((scene) => {
    const w = window;
    w.__holes = { frames: 0, bad: 0, worst: 0, on: true };
    const tick = () => {
      if (!w.__holes.on) return;
      const h = w.__appCanvas;
      const surf = document.querySelector(`${scene} [data-canvas]`);
      if (h && surf) {
        const cam = h.camera();
        const r = surf.getBoundingClientRect();
        const view = { x: cam.x, y: cam.y, w: r.width / cam.zoom, h: r.height / cam.zoom };
        // mounted, or drawn as a shape over the budget (P17B-B2): both show the card
        const mounted = new Set([...document.querySelectorAll(`${scene} [data-canvascard]`)].map((e) => e.dataset.canvascard));
        for (const id of h.sketched ? h.sketched() : []) mounted.add(id);
        let missing = 0;
        const m = 4 / cam.zoom;
        for (const c of h.rects()) {
          const inView = c.x + m < view.x + view.w && c.x + c.width - m > view.x && c.y + m < view.y + view.h && c.y + c.height - m > view.y;
          if (inView && !mounted.has(c.id)) missing += 1;
        }
        w.__holes.frames += 1;
        if (missing > 0) w.__holes.bad += 1;
        w.__holes.worst = Math.max(w.__holes.worst, missing);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SCENE);
}
async function holesStop(page) {
  return page.evaluate(() => {
    window.__holes.on = false;
    return { frames: window.__holes.frames, framesWithMissing: window.__holes.bad, mostMissing: window.__holes.worst };
  });
}

const camera = (page) => page.evaluate(() => window.__appCanvas.camera());

async function settle(page, ms = 700) {
  await page.waitForFunction(() => window.__appCanvas && window.__appCanvas.pendingFaces() === 0, null, { timeout: 30000 });
  await L.sleep(ms);
}

async function openCanvas(S) {
  // the pinboard shows no week („KW …“, lib.cjs waitReady): ready = its cards stand
  await S.page.goto(BASE + '/pinnwand', { timeout: 240000 });
  // r14-gl6: the iPad profile (1180 × 820) shows 42 cards of the seed at its start view, the desktop over 50
  const least = FF.touch ? 30 : 50;
  await S.page.waitForFunction(([scene, n]) => document.querySelectorAll(`${scene} [data-canvascard]`).length > n, [SCENE, least], { timeout: 120000 });
  await settle(S.page, 1200);
  // r12fs/fs10: from the start view to „Einpassen“ (25 % with 500 cards) – where the scenarios have always started
  await S.page.keyboard.press('1');
  await settle(S.page, 1000);
}

/** The pan of the scenarios „pan“ and „pan-vorschau“: about 3 screens sideways and back, with the hole check per frame. */
async function panRun(S, cpu) {
  const { page } = S;
  const c = await camera(page);
  const s = (await cardInView(page, { panel: 0 })).s;
  await page.mouse.move(s.x + s.w / 2, s.y + s.h / 2);
  const previewRows = await page.evaluate((scene) => document.querySelectorAll(`${scene} [data-previewrow]`).length, SCENE);
  await holesStart(page);
  const m = await L.measure(
    S,
    async () => {
      for (const dir of [1, -1]) {
        for (let i = 0; i < 40; i++) {
          await page.mouse.wheel(dir * 100, 0);
          await L.sleep(16);
        }
      }
    },
    { cpu, landMs: 500, startOn: 'first' },
  );
  const holes = await holesStop(page);
  const c1 = await camera(page);
  return { missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), holes, backPx: Math.round((c1.x - c.x) * c1.zoom), zoom: L.round(c1.zoom, 3), previewRows };
}

/** Zoom with Ctrl+wheel at the surface's middle by `notches` (negative = in), one event per frame budget. */
async function wheelZoom(page, s, notches) {
  await page.mouse.move(s.x + s.w / 2 + 40, s.y + s.h / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < Math.abs(notches); i++) {
    await page.mouse.wheel(0, notches < 0 ? -100 : 100);
    await L.sleep(16);
  }
  await page.keyboard.up('Control');
}

/** Per frame from now: the choice on the card, the overlay mounted, the title in it, the overlay's right edge. */
async function trackStart(page, id, title) {
  await page.evaluate(
    ({ scene, id, title }) => {
      const w = window;
      w.__lat = { on: true, frames: [] };
      const tick = () => {
        if (!w.__lat.on) return;
        const card = document.querySelector(`${scene} [data-canvascard="${CSS.escape(id)}"]`);
        const panel = document.querySelector(`${scene} [data-overlay="details"]`);
        const edge = panel ? panel.getBoundingClientRect().right : 0;
        w.__lat.frames.push({ t: performance.now(), selected: card?.getAttribute('data-chosen') === '1', mounted: !!panel, titleIn: !!panel && (panel.textContent || '').includes(title), edge: Math.round(edge * 10) / 10, open: panel?.getAttribute('data-overlaystate') === 'open' });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { scene: SCENE, id, title },
  );
}
async function trackStop(page) {
  return page.evaluate(() => {
    window.__lat.on = false;
    return window.__lat.frames;
  });
}
function latencies(frames, up) {
  const after = frames.filter((f) => f.t >= up);
  const first = (pred) => {
    const f = after.find(pred);
    return f ? L.round(f.t - up, 0) : null;
  };
  const final = after.length ? after[after.length - 1].edge : 0;
  let openAt = null;
  for (let i = 0; i < after.length; i++) {
    if (Math.abs(after[i].edge - final) > 0.5 || final <= 0) continue;
    const next = after.slice(i + 1, i + 4);
    if (next.length === 3 && next.every((f) => Math.abs(f.edge - final) <= 0.5)) {
      openAt = L.round(after[i].t - up, 0);
      break;
    }
  }
  return { auswahl: first((f) => f.selected), montiert: first((f) => f.mounted), titel: first((f) => f.titleIn), ganzOffen: openAt, rand: final };
}
async function lastUp(page) {
  return page.evaluate(() => {
    const m = window.__marks.filter((x) => x[0] === 'up');
    return m.length ? m[m.length - 1][1] : null;
  });
}
/** Cards in view left of the panel's place (on the right since r13-g7), with their titles (aria-label „Notiz: …“). */
async function targets(page) {
  return page.evaluate((scene) => {
    const s = document.querySelector(`${scene} [data-canvas]`).getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll(`${scene} [data-canvascard]`)) {
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.left < s.left + 20 || r.top < s.top + 40 || r.right > s.right - 420 || r.bottom > s.bottom - 40) continue;
      const at = document.elementFromPoint(r.left + 20, r.top + 12);
      if (!at || !el.contains(at)) continue;
      const label = el.getAttribute('aria-label') || '';
      out.push({ id: el.dataset.canvascard, x: r.left + 20, y: r.top + 12, title: label.replace(/^[^:]+: /, '').replace(/, KW \d+$/, '').slice(0, 20) });
    }
    return out;
  }, SCENE);
}
async function detailsRuns(S, cpu) {
  const { page } = S;
  const runs = [];
  for (let r = -1; r < RUNS; r++) {
    const list = await targets(page);
    if (list.length < 2) throw new Error('zu wenige Karten rechts der Leiste');
    const a = list[0];
    const b = list.find((c) => c.id !== a.id && Math.abs(c.y - a.y) > 30) || list[1];
    await trackStart(page, a.id, a.title);
    // r13-u3 (U-E4): a click chooses without the panel – the key I opens it right after the click (measured from its pointerup)
    const mOpen = await L.measure(S, async () => {
      await page.mouse.click(a.x, a.y);
      await page.keyboard.press('i');
    }, { cpu, landMs: 1600 });
    const fOpen = await trackStop(page);
    const upOpen = await lastUp(page);
    const lat = upOpen !== null ? latencies(fOpen, upOpen) : null;
    const ltEnd = mOpen.upAtMs !== undefined && lat?.ganzOffen != null ? mOpen.upAtMs + lat.ganzOffen + 1000 : Infinity;
    const longTasks = mOpen.longTasks.filter((e) => e.atMs <= ltEnd);
    await L.sleep(300);
    // an item card's click opens its title in the card: Esc ends that edit first (outside the measurement)
    const editing = await page.evaluate(() => !!document.activeElement && document.activeElement.tagName === 'TEXTAREA');
    if (editing) await page.keyboard.press('Escape');
    await trackStart(page, b.id, b.title);
    const mSwitch = await L.measure(S, () => page.mouse.click(b.x, b.y), { cpu, landMs: 900 });
    const fSwitch = await trackStop(page);
    const upSwitch = await lastUp(page);
    const latSwitch = upSwitch !== null ? latencies(fSwitch, upSwitch) : null;
    const closed = fSwitch.some((f) => !f.open);
    await L.sleep(300);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await L.sleep(700);
    if (r >= 0) runs.push({ open: { ...lat, longTasks, missedPct: mOpen.missedPct }, switch: { ...latSwitch, closed, longTasks: mSwitch.longTasks } });
  }
  return {
    auswahl: L.stat(runs.map((x) => x.open.auswahl)),
    montiert: L.stat(runs.map((x) => x.open.montiert)),
    titel: L.stat(runs.map((x) => x.open.titel)),
    ganzOffen: L.stat(runs.map((x) => x.open.ganzOffen)),
    wechselTitel: L.stat(runs.map((x) => x.switch.titel)),
    wechselZu: runs.some((x) => x.switch.closed),
    longTasks: runs.reduce((n, x) => n + x.open.longTasks.length + x.switch.longTasks.length, 0),
    laeufe: runs,
  };
}

const sum = (runs) => ({ verpasstProzent: L.stat(runs.map((r) => r.missedPct)), p95: L.stat(runs.map((r) => r.p95)), max: L.stat(runs.map((r) => r.max)), longTasks: runs.reduce((a, r) => a + r.longTasks.length, 0), laeufe: runs });

async function scenario(S, name, cpu) {
  const { page } = S;
  const runs = [];
  for (let r = 0; r < RUNS; r++) {
    if (name === 'ziehen-verbindungen') {
      // the knot: the card with the most connections, mounted at „Einpassen“ (it lies in the middle of the load)
      const c = await page.evaluate((scene) => {
        const degree = new Map();
        for (const e of window.__appCanvas.edges()) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) || 0) + 1);
        const [id, n] = [...degree.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0] || [];
        const el = id && document.querySelector(`${scene} [data-canvascard="${CSS.escape(id)}"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { id, degree: n, x: r.left + r.width / 2, y: r.top + Math.min(8, r.height / 2) };
      }, SCENE);
      if (!c) throw new Error('Knotenkarte nicht montiert');
      let live = 0;
      const m = await L.measure(
        S,
        async () => {
          await page.mouse.move(c.x, c.y);
          await page.mouse.down();
          await glide(page, c, { x: c.x + 12, y: c.y + 8 }, 4);
          await glide(page, { x: c.x + 12, y: c.y + 8 }, { x: c.x + 220, y: c.y + 140 }, 40);
          live = await page.locator(`${SCENE} [data-edgelive]`).count();
          await L.sleep(200);
          await page.mouse.up();
        },
        { cpu },
      );
      const resting = await page.evaluate((scene) => Number(document.querySelector(`${scene} [data-canvasedges]`)?.dataset.canvasedges || 0), SCENE);
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), knoten: c.id, verbindungen: c.degree, liveEdges: live, restingEdges: resting });
      await page.keyboard.press('Control+z');
      await settle(page, 500);
    } else if (name === 'gruppe-verbindungen') {
      // r13-z0 requirement 10: 10 chosen cards with together about 20 connections – the knot and the 9 mounted cards with the most
      // connections next, chosen by Umschalt+click; the knot is drawn and carries them
      const pick = await page.evaluate((scene) => {
        const degree = new Map();
        const edges = window.__appCanvas.edges();
        for (const e of edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) || 0) + 1);
        const s = document.querySelector(`${scene} [data-canvas]`).getBoundingClientRect();
        const shown = [...degree.entries()]
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
          .map(([id]) => ({ id, el: document.querySelector(`${scene} [data-canvascard="${CSS.escape(id)}"]`) }))
          .filter((x) => x.el)
          .map(({ id, el }) => ({ id, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.left > s.left + 4 && r.top > s.top + 4 && r.right < s.right - 240 && r.bottom < s.bottom - 160 && r.width > 8 && r.height > 6)
          .slice(0, 10);
        const ids = new Set(shown.map((x) => x.id));
        const touching = edges.filter((e) => ids.has(e.from) || ids.has(e.to)).length;
        return { cards: shown.map(({ id, r }) => ({ id, x: r.left + r.width / 2, y: r.top + Math.min(4, r.height / 2) })), touching };
      }, SCENE);
      if (pick.cards.length < 10) throw new Error(`nur ${pick.cards.length} Karten mit Verbindungen im Bild`);
      await page.keyboard.press('Escape');
      await page.mouse.click(pick.cards[0].x, pick.cards[0].y);
      await page.keyboard.down('Shift');
      for (const c of pick.cards.slice(1)) await page.mouse.click(c.x, c.y);
      await page.keyboard.up('Shift');
      await L.sleep(500);
      const chosen = await page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).count();
      const lead = pick.cards[0];
      let live = 0;
      const m = await L.measure(
        S,
        async () => {
          await page.mouse.move(lead.x, lead.y);
          await page.mouse.down();
          await glide(page, lead, { x: lead.x + 12, y: lead.y + 8 }, 4);
          await glide(page, { x: lead.x + 12, y: lead.y + 8 }, { x: lead.x + 200, y: lead.y + 120 }, 40);
          live = await page.locator(`${SCENE} [data-edgelive]`).count();
          await L.sleep(200);
          await page.mouse.up();
        },
        { cpu },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), gewaehlt: chosen, verbindungen: pick.touching, liveEdges: live });
      await page.keyboard.press('Control+z');
      await settle(page, 500);
      await page.keyboard.press('Escape');
    } else if (name === 'ziehen') {
      const c = await cardInView(page);
      if (!c) throw new Error('keine Karte im Bild');
      const m = await L.measure(
        S,
        async () => {
          await page.mouse.move(c.x, c.y);
          await page.mouse.down();
          await glide(page, c, { x: c.x + 12, y: c.y + 8 }, 4);
          await glide(page, { x: c.x + 12, y: c.y + 8 }, { x: c.x + 220, y: c.y + 140 }, 40);
          await L.sleep(200);
          await page.mouse.up();
        },
        { cpu },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf) });
      await page.keyboard.press('Control+z');
      await settle(page, 500);
    } else if (name === 'groesse') {
      // r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, Abnahme (g) „Gate A … Größe ziehen“; only when named in SZENARIEN): a card in
      // view chosen (a click), its right pill (E27) pulled like „ziehen“ – 40 moves over 640 ms to the right, held 200 ms, released
      // (one resizeCard); Strg+Z. `pille` notes that the pill was there
      const c = await cardInView(page);
      if (!c) throw new Error('keine Karte im Bild');
      await page.keyboard.press('Escape');
      if (FF.touch) await page.touchscreen.tap(c.x, c.y);
      else await page.mouse.click(c.x, c.y);
      await settle(page, 400);
      const g = await page.evaluate(({ scene, id }) => {
        const el = document.querySelector(`${scene} [data-cardcontrols="${CSS.escape(id)}"] [data-grippill="width"]`);
        if (!el || getComputedStyle(el).opacity === '0') return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, { scene: SCENE, id: c.id });
      if (!g) throw new Error('keine rechte Pille an der gewählten Karte');
      // the finger: CDP touch events, 40 moves over 640 ms like the mouse's glide
      const touch = (type, p) => S.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
      const m = await L.measure(
        S,
        async () => {
          if (FF.touch) {
            await touch('touchStart', g);
            for (let i = 1; i <= 40; i++) {
              await touch('touchMove', { x: g.x + (200 * i) / 40, y: g.y });
              await L.sleep(16);
            }
            await L.sleep(200);
            await touch('touchEnd');
            return;
          }
          await page.mouse.move(g.x, g.y);
          await page.mouse.down();
          await glide(page, g, { x: g.x + 200, y: g.y }, 40);
          await L.sleep(200);
          await page.mouse.up();
        },
        { cpu },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), pille: true, profil: FF.key });
      await page.keyboard.press('Control+z');
      await settle(page, 500);
    } else if (name === 'pfeil') {
      // r13-gk4 (SPEZ §9 A13): the tool „Pfeil“ on (the key P), a card in view under the mouse (its points and pad mount), then a
      // pull from its body drawn like „ziehen“ – 40 moves over 640 ms, held 200 ms; Esc takes the pull back before the release
      // (nothing is written, the next run starts alike); the tool stays on between the runs
      // the card is looked for with the tool off (in the tool the pads lie over the cards), then the tool goes on
      if ((await page.evaluate(() => window.__appCanvas.ui()?.tool)) === 'arrow') {
        await page.keyboard.press('v');
        await settle(page, 300);
      }
      const c = await cardInView(page);
      if (!c) throw new Error('keine Karte im Bild');
      await page.keyboard.press('p');
      await page.mouse.move(c.x, c.y + 2);
      await settle(page, 300);
      let drawn = false;
      const m = await L.measure(
        S,
        async () => {
          await page.mouse.move(c.x, c.y);
          await page.mouse.down();
          await glide(page, c, { x: c.x + 12, y: c.y + 8 }, 4);
          await glide(page, { x: c.x + 12, y: c.y + 8 }, { x: c.x + 220, y: c.y + 140 }, 40);
          drawn = await page.evaluate((scene) => getComputedStyle(document.querySelector(`${scene} [data-edgedraft="line"]`)).opacity === '1', SCENE);
          await L.sleep(200);
          await page.keyboard.press('Escape');
          await page.mouse.up();
        },
        { cpu },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), entwurf: drawn });
      await settle(page, 400);
    } else if (name === 'pan') {
      runs.push(await panRun(S, cpu));
      await settle(page, 400);
    } else if (name === 'pan-voll') {
      // the full level (FS10-PINNWAND-B3): 100 % (key 0), where every card mounted anew by the pan measures its face; the pan,
      // back to „Einpassen“
      await page.keyboard.press('0');
      await settle(page, 1200);
      runs.push(await panRun(S, cpu));
      await page.keyboard.press('1');
      await settle(page, 800);
    } else if (name === 'pan-schreiben' || name === 'zoom-schreiben' || name === 'ziehen-schreiben') {
      // r13-u3 (Auftrag runde13-oberflaeche, Paket U3 Anf. 7): a note written in its card while the view moves – at 100 % (key 0)
      // a note in view clicked twice (it writes, its field focused), then the pan of „pan“ or Ctrl+wheel two notches in and out
      // about the middle, or (R13-U3-B10) the note itself drawn at its bottom band as in „ziehen“; Esc ends the writing (the drag:
      // Strg+Z takes the move back), back to „Einpassen“
      await page.keyboard.press('0');
      await settle(page, 1000);
      const note = await page.evaluate((scene) => {
        const s = document.querySelector(`${scene} [data-canvas]`).getBoundingClientRect();
        for (const el of document.querySelectorAll(`${scene} [data-canvascard][data-cardkind="note"]`)) {
          const r = el.getBoundingClientRect();
          if (r.left < s.left + 40 || r.top < s.top + 40 || r.right > s.right - 40 || r.bottom > s.bottom - 160) continue;
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
          if (at && el.contains(at)) return { x: r.left + r.width / 2, y: r.top + Math.min(20, r.height / 2) };
        }
        return null;
      }, SCENE);
      if (!note) throw new Error('keine Notiz im Bild');
      await page.mouse.click(note.x, note.y);
      await L.sleep(120);
      await page.mouse.click(note.x, note.y);
      await page.waitForFunction((scene) => !!document.activeElement?.closest(`${scene} [data-cardediting]`), SCENE, { timeout: 10000 });
      await settle(page, 600);
      if (name === 'pan-schreiben') runs.push(await panRun(S, cpu));
      else if (name === 'ziehen-schreiben') {
        // the card written in: pressed 5 px above its bottom edge (its drag band, inside the card), lifted and drawn as in „ziehen“
        const b = await page.evaluate((scene) => {
          const el = document.querySelector(`${scene} [data-cardediting]`)?.closest('[data-canvascard]');
          const r = el?.getBoundingClientRect();
          return r ? { x: r.left + r.width / 2, y: r.bottom - 5 } : null;
        }, SCENE);
        if (!b) throw new Error('keine Karte im Schreiben');
        const m = await L.measure(
          S,
          async () => {
            await page.mouse.move(b.x, b.y);
            await page.mouse.down();
            await glide(page, b, { x: b.x + 12, y: b.y + 8 }, 4);
            await glide(page, { x: b.x + 12, y: b.y + 8 }, { x: b.x + 220, y: b.y + 140 }, 40);
            await L.sleep(200);
            await page.mouse.up();
          },
          { cpu },
        );
        runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf) });
        await settle(page, 600);
      } else {
        const s = (await cardInView(page, { panel: 0 })).s;
        const m = await L.measure(
          S,
          async () => {
            await wheelZoom(page, s, -2);
            await L.sleep(400);
            await wheelZoom(page, s, 2);
          },
          { cpu, landMs: 800, startOn: 'first' },
        );
        runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), zoomBack: L.round((await camera(page)).zoom, 3) });
      }
      const writing = await page.evaluate((scene) => !!document.activeElement?.closest(`${scene} [data-cardediting]`), SCENE);
      runs[runs.length - 1].nochImSchreiben = writing;
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      if (name === 'ziehen-schreiben') {
        await page.keyboard.press('Control+z');
        await settle(page, 500);
      }
      await page.keyboard.press('1');
      await settle(page, 800);
    } else if (name === 'pan-vorschau') {
      // the preview level: 100 % (key 0), two notches out (× 1/1.44 ≈ 69 %), the pan, back to „Einpassen“
      await page.keyboard.press('0');
      await settle(page, 800);
      const s = (await cardInView(page, { panel: 0 })).s;
      await wheelZoom(page, s, 2);
      await settle(page, 900);
      runs.push(await panRun(S, cpu));
      await page.keyboard.press('1');
      await settle(page, 800);
    } else if (name === 'zoom') {
      const s = (await cardInView(page, { panel: 0 })).s;
      const z0 = (await camera(page)).zoom;
      const m = await L.measure(
        S,
        async () => {
          // from the fit (about 25 %) in to about 100 % (across 40 % and 90 %), wait for the switch, back out
          await wheelZoom(page, s, -8);
          await L.sleep(900);
          await wheelZoom(page, s, 8);
        },
        { cpu, landMs: 1500, startOn: 'first' },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), zoomFrom: L.round(z0, 3), zoomBack: L.round((await camera(page)).zoom, 3) });
      await settle(page, 600);
    } else if (name === 'einpassen') {
      const s = (await cardInView(page, { panel: 0 })).s;
      await wheelZoom(page, s, -6);
      await settle(page, 600);
      const m = await L.measure(S, () => page.keyboard.press('1'), { cpu, landMs: 900 });
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), zoom: L.round((await camera(page)).zoom, 3) });
      await settle(page, 600);
    } else if (name === 'anfahren') {
      // zoom in to 100 % (key 0), then Tab through the reading order until the camera moves
      await page.keyboard.press('0');
      await settle(page, 600);
      await page.locator(`${SCENE} [data-canvas]`).focus();
      await page.keyboard.press('Tab');
      await settle(page, 600);
      let moved = null;
      for (let k = 0; k < 12 && !moved; k++) {
        const before = await camera(page);
        const m = await L.measure(S, () => page.keyboard.press('Tab'), { cpu, landMs: 700 });
        const after = await camera(page);
        if (Math.abs(after.x - before.x) + Math.abs(after.y - before.y) > 1) moved = m;
      }
      if (!moved) throw new Error('Tab bewegte die Kamera nicht');
      runs.push({ missedPct: moved.missedPct, frames: moved.frames, p95: moved.p95, max: moved.max, longTasks: moved.longTasks, loaf: L.loafSummary(moved.loaf) });
      await page.keyboard.press('Escape');
      await page.keyboard.press('1');
      await settle(page, 800);
    } else if (name === 'freilegen') {
      // at 100 %: a card at the right edge (r13-g7: the panel on the right), clicked; its panel opens over it, the camera frees it
      await page.keyboard.press('0');
      await settle(page, 600);
      // r13-g7: the card whose right edge lies nearest the surface's right edge, more than half under the panel's place
      // (inspectorWidthFor: 24 % of the window, 320–520 px) and its left part clickable – at 100 % the load grid's right column
      // reaches a few px beyond the edge (the mirror of the left one, which started a few px inside)
      const target = await page.evaluate((scene) => {
        const s = document.querySelector(`${scene} [data-canvas]`).getBoundingClientRect();
        const panelLeft = s.right - Math.round(Math.min(520, Math.max(320, innerWidth * 0.24)));
        let best = null;
        for (const el of document.querySelectorAll(`${scene} [data-canvascard]`)) {
          const r = el.getBoundingClientRect();
          if (r.left + 20 < s.right - 8 && r.right - r.width / 2 > panelLeft + 8 && r.top > s.top + 60 && r.bottom < s.bottom - 80 && r.width > 150 && (!best || Math.abs(r.right - s.right) < best.off)) best = { id: el.dataset.canvascard, x: r.left + 20, y: r.top + 14, off: Math.abs(r.right - s.right), item: el.dataset.cardkind === 'item' };
        }
        return best;
      }, SCENE);
      if (!target) throw new Error('keine Karte am rechten Rand');
      let freeMs = null;
      const m = await L.measure(
        S,
        async () => {
          const t0 = Date.now();
          await page.mouse.click(target.x, target.y);
          // r13-g7: the right column at 100 % holds item cards – a click puts the caret into an item card's title (U-E8), Esc ends
          // that edit and keeps the choice (else the key I would be typed into the title)
          if (target.item) await page.keyboard.press('Escape');
          // r13-u3 (U-E4): the panel only on request – the key I right after the click
          await page.keyboard.press('i');
          freeMs = await page.evaluate(
            ({ scene, id, t }) =>
              new Promise((resolve) => {
                const start = performance.now();
                const tick = () => {
                  const card = document.querySelector(`${scene} [data-canvascard="${CSS.escape(id)}"]`);
                  const panel = document.querySelector(`${scene} [data-overlay="details"]`);
                  if (card && panel) {
                    // the panel's end place (offsetLeft ignores its glide's transform), in page px
                    const left = panel.offsetLeft + (panel.offsetParent ? panel.offsetParent.getBoundingClientRect().left : 0);
                    // free: no part of it under the panel any more (its place, 24 px beside, follows within the spring's tail)
                    if (card.getBoundingClientRect().right <= left) return resolve(Math.round(performance.now() - start + t));
                  }
                  if (performance.now() - start > 3000) return resolve(null);
                  requestAnimationFrame(tick);
                };
                tick();
              }),
            { scene: SCENE, id: target.id, t: Date.now() - t0 },
          );
        },
        { cpu, landMs: 400 },
      );
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), freiNachMs: freeMs });
      await page.keyboard.press('Escape');
      await page.keyboard.press('1');
      await settle(page, 800);
    } else if (name === 'loeschen') {
      const c = await cardInView(page);
      if (!c) throw new Error('keine Karte im Bild');
      const zone = { x: c.s.x + c.s.w / 2, y: c.s.y + c.s.h - 52 };
      const m = await L.measure(
        S,
        async () => {
          await page.mouse.move(c.x, c.y);
          await page.mouse.down();
          await glide(page, c, { x: c.x + 12, y: c.y + 8 }, 4);
          await glide(page, { x: c.x + 12, y: c.y + 8 }, zone, 30);
          await L.sleep(200);
          await page.mouse.up();
        },
        { cpu },
      );
      const gone = await page.evaluate(({ scene, id }) => !document.querySelector(`${scene} [data-canvascard="${CSS.escape(id)}"]`), { scene: SCENE, id: c.id });
      runs.push({ missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), entfernt: gone });
      await page.keyboard.press('Control+z');
      await settle(page, 600);
    }
  }
  return sum(runs);
}

async function firstVisit(browser) {
  const S = await L.newSession(browser, L.FFS.desktop);
  try {
    await L.loadSeedProd(S.page, BASE, SEED);
    const results = [];
    for (let r = 0; r < RUNS; r++) {
      await L.gotoReady(S.page, BASE, '/');
      await L.sleep(800);
      const tab = S.page.locator(SCENE).getByRole('button', { name: 'Pinnwand', exact: true });
      const ms = await S.page.evaluate(() => {
        window.__firstPaint = null;
        return true;
      });
      void ms;
      const t = await Promise.all([
        S.page.evaluate(
          () =>
            new Promise((resolve) => {
              const start = performance.now();
              const tick = () => {
                const n = document.querySelectorAll('[data-tabscene="active"] [data-canvascard]').length;
                if (n > 0) {
                  // the next frame is the first painted one with the cards
                  requestAnimationFrame(() => resolve(Math.round(performance.now() - start)));
                  return;
                }
                if (performance.now() - start > 5000) return resolve(null);
                requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            }),
        ),
        tab.click(),
      ]);
      results.push(t[0]);
    }
    return { msBisErstesBild: results, ziel: 300, fehler: S.errors };
  } finally {
    await S.context.close();
  }
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'pinnwand.cjs', base: BASE, stand, seed: SEED, runs: RUNS, profil: FF.key, ergebnisse: {} };
  const browser = await L.launch();
  try {
    if (SCENARIOS.includes('erster')) {
      result.ergebnisse.erster = await firstVisit(browser);
      L.log('erster Besuch', JSON.stringify(result.ergebnisse.erster.msBisErstesBild));
    }
    const rest = SCENARIOS.filter((s) => s !== 'erster');
    if (rest.length) {
      const S = await L.newSession(browser, FF);
      await L.loadSeedProd(S.page, BASE, SEED);
      await openCanvas(S);
      // warm-up: a pan and a zoom (fonts, faces, the first measured heights)
      const s0 = (await cardInView(S.page, { panel: 0 })).s;
      await wheelZoom(S.page, s0, -3);
      await settle(S.page, 600);
      await wheelZoom(S.page, s0, 3);
      await settle(S.page, 600);
      if (rest.includes('details')) {
        // the details latency at 100 % (cards large enough to click right of the panel), as the board's at 1440 × 900
        await S.page.keyboard.press('0');
        await settle(S.page, 800);
        try {
          result.ergebnisse['details-x1'] = await detailsRuns(S, 1);
          const d = result.ergebnisse['details-x1'];
          L.log('details x1', JSON.stringify({ auswahl: d.auswahl, titel: d.titel, ganzOffen: d.ganzOffen, wechsel: d.wechselTitel, zu: d.wechselZu, longTasks: d.longTasks }));
        } catch (e) {
          result.ergebnisse['details-x1'] = { fehler: String(e).slice(0, 300) };
          L.log('details Fehler', String(e).slice(0, 200));
        }
        await S.page.keyboard.press('1');
        await settle(S.page, 800);
      }
      for (const name of rest.filter((n) => n !== 'details')) {
        const cpus = ['ziehen', 'pan', 'zoom'].includes(name) || (name === 'groesse' && FF.touch) ? CPUS : [1];
        for (const cpu of cpus) {
          try {
            const r = await scenario(S, name, cpu);
            result.ergebnisse[`${name}-x${cpu}`] = r;
            const extra = name === 'pan' || name === 'pan-vorschau' || name === 'pan-voll' || name === 'pan-schreiben' ? { holes: r.laeufe.map((x) => x.holes), zoom: r.laeufe.map((x) => x.zoom), vorschauZeilen: r.laeufe.map((x) => x.previewRows), schreibt: r.laeufe.map((x) => x.nochImSchreiben) } : name === 'freilegen' ? { freiNachMs: r.laeufe.map((x) => x.freiNachMs) } : name === 'loeschen' ? { entfernt: r.laeufe.map((x) => x.entfernt) } : name === 'ziehen-verbindungen' ? { verbindungen: r.laeufe.map((x) => x.verbindungen), live: r.laeufe.map((x) => x.liveEdges), ruhend: r.laeufe.map((x) => x.restingEdges) } : name === 'gruppe-verbindungen' ? { gewaehlt: r.laeufe.map((x) => x.gewaehlt), verbindungen: r.laeufe.map((x) => x.verbindungen), live: r.laeufe.map((x) => x.liveEdges) } : name.endsWith('-schreiben') ? { schreibt: r.laeufe.map((x) => x.nochImSchreiben) } : {};
            L.log(`${name} x${cpu}`, JSON.stringify({ verpasst: r.verpasstProzent, longTasks: r.longTasks, ...extra }));
          } catch (e) {
            result.ergebnisse[`${name}-x${cpu}`] = { fehler: String(e).slice(0, 300) };
            L.log(`${name} x${cpu} Fehler`, String(e).slice(0, 200));
          }
        }
      }
      result.fehler = S.errors;
      await S.context.close();
    }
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
