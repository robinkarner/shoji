// „Editor & Dateien“ at the production export (r12c/p16a, Auftrag runde12-los-c Paket 16a Anf. 5; Konzept §15): with
// `?seed=42&docs=2000` (2000 extra documents, median 4 kB, 20 of them 50 kB) and the Perf-HUD on (the document probe
// window.__appDocProbe of src/dev/docProbe.ts):
// - first visit of the tab: from the pointerdown on „Editor & Dateien“ to the first painted frame with library rows (< 300 ms,
//   as PROTOKOLL §6c), long tasks in it;
// - a 50-kB document opened in reading: from opening it as a click on its row does (openDocument through the probe – the 20
//   big documents lie deep in a list of 2000, their rows are not drawn) to the painted read card with its text (< 100 ms);
// - switching Lesen → Schreiben and back: from the click to the painted field / read card (< 50 ms each);
// - the search over 2000 documents: from the end of the debounce (the query set as the field sets it) to the painted hit list
//   (< 50 ms), with the plain-text index built;
// - long tasks > 50 ms while typing in the search field and while typing in the 50-kB document (12 / 20 keys, 80 ms apart,
//   then the autosave): target 0.
// Parameters (environment): BASE (export port 8091–8099; the dev server only for orientation), DOCS (2000), RUNS (5), LABEL,
// PAKET (p16a). Result: tests/perf/web-chrome-<date>-<paket>-dateien[-<label>].json (never overwrites).
//   set BASE=http://localhost:8091 & node tests/perf/tools/dateien.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const DOCS = Number(L.env('DOCS', '2000'));
const RUNS = Number(L.env('RUNS', '5'));
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p16a');
const QUERIES = ['kapitel', 'übung termin', 'größe prüfen', 'zebrastreifen', 'planung'];
const LONG = 50;
const SCENE = '[data-tabscene="active"]';

/** Long tasks (ms) since the index into the page's list. */
async function longTasksSince(page, index) {
  return page.evaluate((i) => window.__perfLongTasks.slice(i).map((t) => Math.round(t.dur)), index);
}
const ltIndex = (page) => page.evaluate(() => window.__perfLongTasks.length);

/**
 * In the page: wait until `check()` holds, then for the next animation frame (the state is painted); resolves to that moment.
 * Polled per frame, never longer than `timeout`.
 */
function paintedWhen(page, check, arg, timeout = 15000) {
  return page.evaluate(
    ({ src, arg, timeout }) =>
      new Promise((resolve, reject) => {
        const fn = new Function('arg', `return (${src})(arg)`);
        const until = performance.now() + timeout;
        const tick = () => {
          if (fn(arg)) {
            requestAnimationFrame(() => resolve(performance.now()));
            return;
          }
          if (performance.now() > until) reject(new Error('timeout'));
          else requestAnimationFrame(tick);
        };
        tick();
      }),
    { src: check.toString(), arg, timeout },
  );
}

/** The moment of the next pointerdown (capture), armed before the click. */
async function armDown(page) {
  await page.evaluate(() => {
    window.__downAt = null;
    window.addEventListener('pointerdown', () => (window.__downAt = performance.now()), { capture: true, once: true });
  });
}

(async () => {
  const browser = await L.launch();
  const result = { werkzeug: 'tests/perf/tools/dateien.cjs', paket: PAKET, base: BASE, export: L.isExport(BASE), docs: DOCS, runs: RUNS, stand: await L.readStand(BASE).catch(() => null), viewport: L.FFS.desktop.viewport };
  result.ziele = { ersterBesuchMs: 300, lesenMs: 100, umschaltenMs: 50, sucheMs: 50, longTasksUeber50: 0 };
  try {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { page } = S;
    L.log('Testdaten laden', DOCS, 'Dokumente');
    await L.loadSeedProd(page, BASE, `seed=42&weeks=26&cols=4&perCell=10&docs=${DOCS}`, { hud: true });
    await L.gotoReady(page, BASE, '/');
    await page.waitForFunction(() => !!window.__appDocProbe, null, { timeout: 30000 });
    await page.mouse.move(700, 500);
    result.documents = await page.evaluate(() => window.__appDocProbe.documents().length);

    // 1. first visit of the tab
    await armDown(page);
    let lt = await ltIndex(page);
    await page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: 'Editor & Dateien', exact: true }).click();
    const firstPaint = await paintedWhen(page, () => !!document.querySelector('[data-tabscene="active"] [data-library] [data-docrow]'));
    const downAt = await page.evaluate(() => window.__downAt);
    await L.sleep(1000);
    result.ersterBesuch = { ms: L.round(firstPaint - downAt), longTasks: await longTasksSince(page, lt) };
    L.log('Erster Besuch', JSON.stringify(result.ersterBesuch));

    // the plain-text index (as on the first focus of the search field), then the big documents
    await page.evaluate(() => window.__appDocProbe.buildTextIndex());
    const bigDocs = await page.evaluate(() => window.__appDocProbe.documents().filter((d) => d.size >= 50000));
    const big = bigDocs.map((d) => d.id);
    const titleOf = (id) => bigDocs.find((d) => d.id === id).title;
    result.bigDocuments = big.length;
    const search = page.locator(`${SCENE} [data-library]`).getByRole('textbox', { name: 'Dokumente durchsuchen' });

    // 2.–3. open a 50-kB document in reading (click on its row, found by its id), then Schreiben and Lesen
    const opens = [];
    const toWrite = [];
    const toRead = [];
    for (let i = 0; i < Math.min(RUNS, big.length); i++) {
      const id = big[i];
      const title = titleOf(id);
      await L.sleep(400);
      lt = await ltIndex(page);
      const opened = await page.evaluate((docId) => window.__appDocProbe.libraryOpen(docId), id);
      const read = await paintedWhen(page, (docId) => {
        const pane = document.querySelector(`[data-tabscene="active"] [data-pane="${docId}"]`);
        const card = pane && pane.querySelector('[data-docstate="read"]');
        return !!card && (card.textContent || '').length > 20000 && ![...card.children].some((c) => c.getAttribute('aria-hidden') === 'true');
      }, id);
      await L.sleep(800);
      opens.push({ id, title, ms: L.round(read - opened), longTasks: await longTasksSince(page, lt) });

      await armDown(page);
      lt = await ltIndex(page);
      await page.locator(`${SCENE} [data-pane]`).getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
      const wrote = await paintedWhen(page, (docId) => !!document.querySelector(`[data-tabscene="active"] [data-pane="${docId}"] textarea[aria-label="Dokument"]`), id);
      const down2 = await page.evaluate(() => window.__downAt);
      await L.sleep(600);
      toWrite.push({ ms: L.round(wrote - down2), longTasks: await longTasksSince(page, lt) });

      await armDown(page);
      lt = await ltIndex(page);
      await page.locator(`${SCENE} [data-pane]`).getByRole('button', { name: 'Lesen (Strg+E)' }).click();
      const back = await paintedWhen(page, (docId) => {
        const card = document.querySelector(`[data-tabscene="active"] [data-pane="${docId}"] [data-docstate="read"]`);
        return !!card && (card.textContent || '').length > 20000 && ![...card.children].some((c) => c.getAttribute('aria-hidden') === 'true');
      }, id);
      const down3 = await page.evaluate(() => window.__downAt);
      await L.sleep(600);
      toRead.push({ ms: L.round(back - down3), longTasks: await longTasksSince(page, lt) });
    }
    const summary = (list) => ({ ms: L.stat(list.map((r) => r.ms)), over50: list.reduce((n, r) => n + r.longTasks.filter((d) => d > LONG).length, 0), runs: list });
    result.lesen = summary(opens);
    result.schreiben = summary(toWrite);
    result.zurueckLesen = summary(toRead);
    L.log('Lesen', JSON.stringify(result.lesen.ms), 'Schreiben', JSON.stringify(result.schreiben.ms), 'Lesen zurück', JSON.stringify(result.zurueckLesen.ms));

    // 4. the search: from the end of the debounce to the painted hit list
    await search.fill('');
    await L.sleep(500);
    result.suche = {};
    for (const q of QUERIES) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        await page.evaluate(() => window.__appDocProbe.libraryQuery(''));
        await paintedWhen(page, () => !/Treffer/.test(document.querySelector('[data-tabscene="active"] [data-library]')?.textContent || ''));
        await L.sleep(150);
        lt = await ltIndex(page);
        const t0 = await page.evaluate((query) => window.__appDocProbe.libraryQuery(query), q);
        const t1 = await paintedWhen(page, () => /Treffer/.test(document.querySelector('[data-tabscene="active"] [data-library]')?.textContent || ''));
        const status = await page.locator(`${SCENE} [data-library]`).getByText(/Treffer/).first().textContent();
        runs.push({ ms: L.round(t1 - t0), status, longTasks: await longTasksSince(page, lt) });
      }
      result.suche[q] = { ms: L.stat(runs.map((r) => r.ms)), hits: runs[0].status, over50: runs.reduce((n, r) => n + r.longTasks.filter((d) => d > LONG).length, 0) };
    }
    await page.evaluate(() => window.__appDocProbe.libraryQuery(''));
    L.log('Suche', JSON.stringify(Object.fromEntries(Object.entries(result.suche).map(([q, v]) => [q, v.ms.median]))));

    // 5. long tasks while typing: in the search field, then in the 50-kB document
    await search.click();
    await search.fill('');
    lt = await ltIndex(page);
    await page.keyboard.type('wochenplanung', { delay: 80 });
    await L.sleep(1000);
    result.tippenSuche = { keys: 13, longTasks: await longTasksSince(page, lt) };
    await search.fill('');
    await page.keyboard.press('Escape');
    await page.evaluate((docId) => window.__appDocProbe.libraryOpen(docId), big[0]);
    await page.locator(`${SCENE} [data-pane="${big[0]}"]`).waitFor();
    await page.locator(`${SCENE} [data-pane]`).getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    await page.locator(`${SCENE} [data-pane] textarea[aria-label="Dokument"]`).waitFor();
    await L.sleep(500);
    lt = await ltIndex(page);
    await page.keyboard.type(' neue Zeile im Text', { delay: 80 });
    await L.sleep(1500); // the autosave (500 ms) and its write
    result.tippenDokument = { keys: 19, longTasks: await longTasksSince(page, lt) };
    L.log('Tippen', JSON.stringify({ suche: result.tippenSuche.longTasks, dokument: result.tippenDokument.longTasks }));

    result.errors = S.errors;
    await S.context.close();
    const file = L.writeResult(L.resultPath(PAKET, LABEL || 'dateien'), result);
    L.log('Ergebnis:', file);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e).slice(0, 2000);
    const file = L.writeResult(L.abortPath(PAKET, LABEL || 'dateien'), result);
    L.log('Abbruch:', file);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
