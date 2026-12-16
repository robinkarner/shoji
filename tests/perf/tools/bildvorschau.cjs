// Pictures onto the pinboard with an immediate preview (r13-g15, Auftrag runde13-gestaltung Paket G15 „Messfassung: Zeit vom
// Ereignis bis zum gemalten Platzhalter mit Bild für ein 4000 × 3000-JPEG, ×3, Median ≤ 150 ms“): a production export at
// 1440×900, the default pinboard; per run a 4000 × 3000 JPEG made in the page (other squares each run, so another medium) is
// dropped on the surface as the browser does for a file from the explorer (dragover and drop with the file). From the drop event:
// - bisPlatzhalterMs: the first animation frame in which its placeholder stands ([data-imageplaceholder]);
// - bisBildMs („gemalt mit Bild“, the head figure): when Chrome painted the placeholder's picture – Element Timing (`elementtiming`
//   „bildplatzhalter“ on its img, renderTime); decodiertMs beside it: img.decode() resolved (a full-size decode – slower than the
//   painting, which decodes a JPEG at the size shown);
// - bisKarteMs: the first frame with the image card in its place (no placeholder any more);
// plus the rAF logger of tests/perf/PROTOKOLL.md §6c over the whole insertion (missed frames, long tasks). Strg+Z after each
// run (the card goes). Named bildvorschau.cjs: bilder.cjs is the screenshots tool of r12fs/fs1.
//
// Parameters (environment): BASE (an export :8091–:8099), RUNS (3), CPUS (1 | 1,4), LABEL, PAKET (r13-g15), OUT.
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   set BASE=http://localhost:8091 & set LABEL=bilder & node tests/perf/tools/bildvorschau.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '3'));
const CPUS = L.envList('CPUS', '1').map(Number);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r13-g15');
const SCENE = '[data-tabscene="active"]';
const TARGET_MS = 150;

/** Makes the photo in the page (kept on window.__g15file) – before the measured window. */
async function makePhoto(page, run) {
  await page.evaluate(async (variant) => {
    const c = document.createElement('canvas');
    c.width = 4000;
    c.height = 3000;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 4000, 3000);
    g.addColorStop(0, 'navy');
    g.addColorStop(1, 'gold');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4000, 3000);
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = i % 2 ? 'white' : 'black';
      ctx.fillRect((i * 97 + variant * 13) % 4000, (i * 53 + variant * 7) % 3000, 30, 30);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    window.__g15file = new File([blob], `Foto ${variant}.jpg`, { type: 'image/jpeg' });
  }, run);
}

/** Drops the photo at the middle of the free area and follows it frame by frame until its card stands. */
async function dropAndFollow(page) {
  return page.evaluate(
    ({ scene }) =>
      new Promise((resolve) => {
        const surface = document.querySelector(`${scene} [data-canvas]`);
        const r = surface.getBoundingClientRect();
        const point = { x: r.left + r.width * 0.7, y: r.top + r.height * 0.6 };
        const before = document.querySelectorAll(`${scene} [data-canvascard*="~asset~"]`).length;
        const out = { bisPlatzhalterMs: null, bisBildMs: null, bisKarteMs: null, decodiertMs: null };
        let decoding = false;
        let t0 = 0;
        // Element Timing: the placeholder's picture painted (renderTime on the clock of performance.now)
        const painted = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.identifier !== 'bildplatzhalter' || out.bisBildMs !== null) continue;
            const at = e.renderTime || e.loadTime;
            if (at >= t0) out.bisBildMs = at - t0;
          }
        });
        painted.observe({ type: 'element', buffered: false });
        let done = false;
        const finish = (value) => {
          if (done) return;
          done = true;
          // the paint entry of the last frame arrives a moment later
          setTimeout(() => {
            for (const e of painted.takeRecords()) if (e.identifier === 'bildplatzhalter' && out.bisBildMs === null && (e.renderTime || e.loadTime) >= t0) out.bisBildMs = (e.renderTime || e.loadTime) - t0;
            painted.disconnect();
            resolve(value);
          }, 300);
        };
        const tick = (now) => {
          const ph = document.querySelector(`${scene} [data-imageplaceholder] img`);
          if (ph && out.bisPlatzhalterMs === null) out.bisPlatzhalterMs = now - t0;
          if (ph && !decoding) {
            decoding = true;
            ph.decode()
              .catch(() => undefined)
              .then(() => {
                out.decodiertMs = performance.now() - t0;
              });
          }
          const cards = document.querySelectorAll(`${scene} [data-canvascard*="~asset~"]`).length;
          if (cards > before && !document.querySelector(`${scene} [data-imageplaceholder]`)) {
            out.bisKarteMs = now - t0;
            finish(out);
            return;
          }
          if (now - t0 > 20000) {
            finish({ ...out, abbruch: 'keine Karte nach 20 s' });
            return;
          }
          requestAnimationFrame(tick);
        };
        const data = new DataTransfer();
        data.items.add(window.__g15file);
        const init = { dataTransfer: data, bubbles: true, cancelable: true, clientX: point.x, clientY: point.y };
        window.__mark?.('key');
        t0 = performance.now();
        surface.dispatchEvent(new DragEvent('dragover', init));
        surface.dispatchEvent(new DragEvent('drop', init));
        requestAnimationFrame(tick);
      }),
    { scene: SCENE },
  );
}

const median = (values) => {
  const s = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  return s.length ? L.round(s[Math.floor((s.length - 1) / 2)], 1) : null;
};

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'bildvorschau.cjs', base: BASE, stand, runs: RUNS, bild: '4000 × 3000 JPEG (0,95)', zielMs: TARGET_MS, ergebnisse: {} };
  const browser = await L.launch();
  try {
    const S = await L.newSession(browser, L.FFS.desktop);
    // the board first (its ready mark „KW …“), then the pinboard
    await L.gotoReady(S.page, BASE, '/');
    await S.page.goto(`${BASE}/pinnwand`, { timeout: 240000 });
    await S.page.locator(`${SCENE} [data-canvas]`).waitFor({ state: 'visible', timeout: 120000 });
    await L.sleep(1500);
    // warm-up: one picture (the code paths, the byte store's database opened), then undone
    await makePhoto(S.page, 0);
    await dropAndFollow(S.page);
    await L.sleep(800);
    await S.page.keyboard.press('Control+z');
    await L.sleep(800);
    for (const cpu of CPUS) {
      const runs = [];
      for (let r = 1; r <= RUNS; r++) {
        await makePhoto(S.page, r + cpu * 10);
        await L.sleep(500);
        const m = await L.measure(S, () => dropAndFollow(S.page), { cpu, landMs: 500 });
        const extra = m.extra ?? {};
        runs.push({ ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, typeof v === 'number' ? L.round(v, 1) : v])), verpasstProzent: m.missedPct, frames: m.frames, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf) });
        await S.page.locator(`${SCENE} [data-canvas]`).focus();
        await S.page.keyboard.press('Control+z');
        await L.sleep(800);
      }
      const head = median(runs.map((x) => x.bisBildMs));
      result.ergebnisse[`x${cpu}`] = {
        bisBildMs: { median: head, werte: runs.map((x) => x.bisBildMs) },
        bisPlatzhalterMs: { median: median(runs.map((x) => x.bisPlatzhalterMs)), werte: runs.map((x) => x.bisPlatzhalterMs) },
        bisKarteMs: { median: median(runs.map((x) => x.bisKarteMs)), werte: runs.map((x) => x.bisKarteMs) },
        decodiertMs: { median: median(runs.map((x) => x.decodiertMs)), werte: runs.map((x) => x.decodiertMs) },
        zielErreicht: head !== null && head <= TARGET_MS,
        laeufe: runs,
      };
      L.log(`bildvorschau x${cpu}`, JSON.stringify({ bisBild: result.ergebnisse[`x${cpu}`].bisBildMs, bisPlatzhalter: result.ergebnisse[`x${cpu}`].bisPlatzhalterMs.median, bisKarte: result.ergebnisse[`x${cpu}`].bisKarteMs.median }));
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
