// The document core at the production export (r12c/p15b, Auftrag runde12-los-c Paket 15b Anf. 9 „Messfassung“): with
// `?seed=42&docs=2000` (2000 extra documents, median 4 kB, 20 of them 50 kB) and the Perf-HUD on, the page's measuring access
// window.__appDocProbe (src/dev/docProbe.ts) runs the same store actions the library (16a) and the editor use:
// - building the plain-text index (in portions of ≤ 100 documents or 8 ms): duration, long tasks > 50 ms during it, the size of
//   the index (characters) and the JS heap retained by it (CDP: garbage collected, then Runtime.getHeapUsage before and after;
//   the folded text is Latin-1, V8 keeps it in one byte per character);
// - the search in the core (index + plain text) for several queries, RUNS times each: ms per search (target < 50 ms,
//   Konzept §15; the drawn hit list follows with the library in 16a);
// - an autosave in a 50-kB document, RUNS times: long tasks > 50 ms from the save to 1 s after it (target 0);
// - the reader with a 50-kB document: the document hung first on a card, the card clicked, the details open and render it –
//   long tasks > 50 ms from the click to 1.5 s after the read card has its text (target 0, requirement 4 (e)).
// - neubau (r12fs/fs10 requirement 10, W30; only with SZENARIEN=neubau): the one rebuild of the document index at the first start
//   of a version with a new preview format – the format mark set to an older value, then the repository's list() as at the start
//   (window.__appDocProbe.rebuildIndex): ms per run (target with DOCS=5000: < 2 s), long tasks during it (noted), the rows.
// Parameters (environment): BASE (export, e.g. http://localhost:8091 via npm run perf:dist; the dev server works but its
// numbers do not count), DOCS (2000), RUNS (5), SZENARIEN (index,suche,autosave,leser; or neubau), LABEL, PAKET (p15b).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites).
//   BASE=http://localhost:8091 node tests/perf/tools/dokumente.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const DOCS = Number(L.env('DOCS', '2000'));
const RUNS = Number(L.env('RUNS', '5'));
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p15b');
const QUERIES = ['kapitel', 'übung termin', 'größe prüfen', 'zebrastreifen', 'e'];
const LONG = 50;
const SCENARIOS = L.envList('SZENARIEN', 'index,suche,autosave,leser');
/** Target of the one rebuild of the index (r12fs/fs10 requirement 10: „Index-Neubau mit ?docs=5000 < 2 s“). */
const REBUILD_TARGET_MS = 2000;

async function longTasksSince(page, index) {
  return page.evaluate((i) => window.__perfLongTasks.slice(i).map((t) => Math.round(t.dur)), index);
}

(async () => {
  const browser = await L.launch();
  const result = { paket: PAKET, base: BASE, export: L.isExport(BASE), docs: DOCS, runs: RUNS, szenarien: SCENARIOS, stand: await L.readStand(BASE).catch(() => null) };
  try {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { page } = S;
    L.log('Testdaten laden', DOCS, 'Dokumente');
    await L.loadSeedProd(page, BASE, `seed=42&weeks=26&cols=4&perCell=10&docs=${DOCS}`, { hud: true });
    await L.gotoReady(page, BASE, '/');
    await page.waitForFunction(() => !!window.__appDocProbe, null, { timeout: 30000 });
    result.documents = await page.evaluate(() => window.__appDocProbe.documents().length);

    if (SCENARIOS.includes('neubau')) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        const lt0 = await page.evaluate(() => window.__perfLongTasks.length);
        const r = await page.evaluate(() => window.__appDocProbe.rebuildIndex());
        await L.sleep(300);
        runs.push({ ms: L.round(r.ms), docs: r.docs, mark: r.mark, longTasks: await longTasksSince(page, lt0) });
      }
      result.neubau = { ms: L.stat(runs.map((r) => r.ms)), ziel: REBUILD_TARGET_MS, unterZiel: runs.every((r) => r.ms < REBUILD_TARGET_MS), laeufe: runs };
      L.log('Neubau', JSON.stringify({ ms: runs.map((r) => r.ms), docs: runs[0] && runs[0].docs, mark: runs.map((r) => r.mark) }));
    }

    let lt = 0;
    if (SCENARIOS.includes('index')) {
    // 1. the plain-text index
    const heap = async () => {
      await S.cdp.send('HeapProfiler.collectGarbage');
      return (await S.cdp.send('Runtime.getHeapUsage')).usedSize;
    };
    const heapBefore = await heap();
    lt = await page.evaluate(() => window.__perfLongTasks.length);
    const buildMs = await page.evaluate(() => window.__appDocProbe.buildTextIndex());
    await L.sleep(500);
    const buildLong = await longTasksSince(page, lt);
    const stats = await page.evaluate(() => window.__appDocProbe.textStats());
    const heapAfter = await heap();
    result.index = { ms: L.round(buildMs), longTasks: buildLong, over50: buildLong.filter((d) => d > LONG).length, ...stats, heapDeltaMB: L.round((heapAfter - heapBefore) / 1e6, 2), charsMB: L.round(stats.chars / 1e6, 2) };
    L.log('Index', JSON.stringify(result.index));
    }

    if (SCENARIOS.includes('suche')) {
    // 2. the search in the core
    result.search = {};
    for (const q of QUERIES) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) runs.push(await page.evaluate((query) => window.__appDocProbe.search(query), q));
      result.search[q] = { ms: L.stat(runs.map((r) => r.ms)), hits: runs[0].hits, pending: runs.some((r) => r.pending) };
    }
    L.log('Suche', JSON.stringify(Object.fromEntries(Object.entries(result.search).map(([q, v]) => [q, v.ms.median ?? v.ms]))));
    }

    const big = await page.evaluate(() => window.__appDocProbe.documents().filter((d) => d.size >= 50000).map((d) => d.id));
    if (SCENARIOS.includes('autosave')) {
    // 3. an autosave in a 50-kB document
    const saves = [];
    for (let i = 0; i < RUNS; i++) {
      lt = await page.evaluate(() => window.__perfLongTasks.length);
      const r = await page.evaluate(({ id, i }) => window.__appDocProbe.autosave(id, `\nZeile ${i}`), { id: big[i % big.length], i });
      await L.sleep(1000);
      saves.push({ ...r, ms: L.round(r.ms), longTasks: await longTasksSince(page, lt) });
    }
    result.autosave = { bigDocuments: big.length, runs: saves, over50: saves.reduce((n, s) => n + s.longTasks.filter((d) => d > LONG).length, 0) };
    L.log('Autosave', JSON.stringify(result.autosave));
    }
    if (SCENARIOS.includes('leser')) {
    // 4. the reader with a 50-kB document in the details (a fresh card per run: each first render counts)
    const targets = await L.boardTargets(page);
    const reads = [];
    for (let i = 0; i < Math.min(RUNS, targets.length, big.length); i++) {
      const t = targets[i];
      await page.evaluate(({ item, doc }) => window.__appDocProbe.attachFirst(item, doc), { item: t.id, doc: big[i] });
      await L.sleep(300);
      lt = await page.evaluate(() => window.__perfLongTasks.length);
      const t0 = await page.evaluate(() => performance.now());
      await L.clickAt(page, t);
      // the read card stands with the text of the document (its first heading), then 1.5 s more
      await page.waitForFunction(() => {
        const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        const read = panel && panel.querySelector('[data-docstate="read"]');
        return !!read && (read.textContent || '').length > 20000;
      }, null, { timeout: 15000 });
      const shownAt = await page.evaluate(() => performance.now());
      await L.sleep(1500);
      reads.push({ item: t.id, doc: big[i], shownMs: L.round(shownAt - t0), longTasks: await longTasksSince(page, lt) });
      await L.endTitleEditing(page);
      await page.keyboard.press('Escape');
      await L.sleep(500);
    }
    result.reader = { runs: reads, over50: reads.reduce((n, r) => n + r.longTasks.filter((d) => d > LONG).length, 0) };
    L.log('Leser', JSON.stringify(result.reader));
    }
    result.errors = S.errors;
    await S.context.close();
    const file = L.writeResult(L.resultPath(PAKET, LABEL || 'dokumente'), result);
    L.log('Ergebnis:', file);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e).slice(0, 2000);
    const file = L.writeResult(L.abortPath(PAKET, LABEL || 'dokumente'), result);
    L.log('Abbruch:', file);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
