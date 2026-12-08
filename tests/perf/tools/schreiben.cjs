// Styled writing at the production export (r13-u14, Auftrag runde13-oberflaeche Paket U14 Anf. 3 „Messung der Probe“; U-E16):
// typing and pasting in „Editor & Dateien“ (1440 × 900), once with the styled field (CodeMirror 6, since the building-in the
// default; switch localStorage['boardy.schreiben'] = 'gestaltet') and once with the textarea as the comparison ('textfeld', the
// way back), in documents of 20 kB and
// 200 kB (a document of the seed with Markdown appended through the document probe's autosave – the Perf-HUD is on):
// - Taste bis Bild: per typed key from the keydown (event.timeStamp) to the end of the first frame that shows the character (a
//   message posted in that frame's rAF runs after its style, layout and paint). Split into the time waiting for the frame to
//   start (no field can shorten it: on average half a frame at 60 Hz) and the rest – the key's work plus the frame's rendering
//   („ohne Warten“); and how many frames passed until the character showed (1 = the next one). Targets (Anf. 3): p95 ≤ 16 ms at
//   20 kB, ≤ 50 ms at 200 kB; no long task > 50 ms while typing.
// - Einfügen: 50 kB of Markdown pasted with Strg+V (the clipboard of the page; on Windows it hands out `\r\n`, both fields make
//   `\n` of it): from the keydown to the painted frame with the pasted end visible – styled (its heading line carries the
//   heading style) for the styled field, as text for the textarea. Target ≤ 500 ms.
// - frames while typing (rAF logger): longer than 1.5 frames = missed.
// r13-g10 (Auftrag runde13-gestaltung, Paket G10 Anf. 6): scenario „Leiste“ (SZENARIO=leiste) – the same documents hung first on a
// task in view (the document probe's attachFirst), its details opened over the address (the panel in-flow on the right), a click
// into the read text where a paragraph stands (writes there: since r13-g10 the details have no switch; before it, U-E1 did the
// same – a version that does not write on the click gets „Schreiben/Einfügen“ and a click into the field), End, then the same
// typing („Taste bis Bild“); no pasting. Default only the styled field (MODI); the result is named „schreiben-leiste“.
// Parameters (environment): BASE (export port 8091–8099), KEYS (60), DELAY (60 ms between keys), MODI (gestaltet,textarea; in
// „Leiste“ gestaltet), SZENARIO (dateien | leiste), LABEL, PAKET (r13-u14), LISTEN (flach | verschachtelt, r13-g16). Result:
// tests/perf/web-chrome-<date>-<paket>-schreiben[-leiste][-<label>].json (never overwrites).
//   set BASE=http://localhost:8093 & node tests/perf/tools/schreiben.cjs
//   set BASE=http://localhost:8093 & set SZENARIO=leiste & set PAKET=r13-g10 & node tests/perf/tools/schreiben.cjs
'use strict';

const { Buffer } = require('node:buffer');

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const KEYS = Number(L.env('KEYS', '60'));
const DELAY = Number(L.env('DELAY', '60'));
const SCENARIO = L.env('SZENARIO', 'dateien');
const MODES = L.envList('MODI', SCENARIO === 'leiste' ? 'gestaltet' : 'gestaltet,textarea');
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r13-u14');
/** r13-g16: LISTEN=verschachtelt – the documents' lists with sub-items 4 and 8 spaces in (drawn wider, G16-E5); default flat. */
const NESTED = L.env('LISTEN', 'flach') === 'verschachtelt';
const SCENE = '[data-tabscene="active"]';
const DETAILS = `${SCENE} [data-panel="details"]`;
const LONG = 50;
const SIZES = [
  { name: '20kB', bytes: 20_000 },
  // the document limit is 200,000 bytes (limits.ts DOCUMENT_MAX_BYTES): a little room for the typed keys and the paste-free run
  { name: '200kB', bytes: 196_000 },
];
const PASTE_BYTES = 50_000;
const PASTE_MARK = 'Ende der Einfuegung 7f3a';
const TARGETS = { tippenP95: { '20kB': 16, '200kB': 50 }, longTasksUeber50: 0, einfuegenMs: 500 };

/** Deterministic Markdown of about `bytes` UTF-8 bytes: headings, paragraphs with bold, italic, code and links, lists, tasks, quotes, code blocks, tables. */
function markdownOf(bytes, salt) {
  const parts = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const k = i % 8;
    let block;
    if (k === 0) block = `## Abschnitt ${salt}-${i}\n`;
    else if (k === 1) block = `Ein Absatz mit **fettem Text**, *kursiven Stellen*, \`code\` und einem [Link](https://example.org/${i}). Größe, Übung und Maß ${i}.\n`;
    else if (k === 2 && NESTED) block = `- Punkt ${i} mit Text\n    - Unterpunkt ${i}\n        - [ ] offene Aufgabe ${i}\n    - [x] erledigte Aufgabe ${i}\n`;
    else if (k === 2) block = `- Punkt ${i} mit Text\n- [ ] offene Aufgabe ${i}\n- [x] erledigte Aufgabe ${i}\n`;
    else if (k === 3) block = `> Ein Zitat mit ~~Durchgestrichenem~~ ${i}\n`;
    else if (k === 4) block = `### Unterpunkt ${i}\n`;
    else if (k === 5) block = '```\nconst x = ' + i + '; // **kein** Markdown\n```\n';
    else if (k === 6) block = `| Spalte | Wert |\n| --- | --- |\n| a${i} | **${i}** |\n`;
    else block = `Noch ein längerer Absatz ${i}, der die Zeile umbrechen lässt, damit das Dokument wie ein echtes aussieht: Planung, Termine, Gedanken und Notizen.\n`;
    block += '\n';
    parts.push(block);
    size += Buffer.byteLength(block, 'utf8');
  }
  return parts.join('');
}

const pct = (values, p) => {
  const s = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!s.length) return null;
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const summary = (values) => ({ p50: L.round(pct(values, 50)), p95: L.round(pct(values, 95)), max: L.round(pct(values, 100)), n: values.length });

/** In the page: per key the keydown, the end of its processing (after the input event's microtasks), the frame that shows it. */
function typingRecorder() {
  const w = window;
  w.__typing = [];
  w.__typingOn = false;
  let cur = null;
  w.addEventListener(
    'keydown',
    (e) => {
      if (!w.__typingOn || e.repeat) return;
      const r = { t0: e.timeStamp, key: e.key, processed: null, frame: null, painted: null, frames: 0 };
      w.__typing.push(r);
      cur = r;
      const onFrame = (ts) => {
        r.frames++;
        // the character is not in yet (its input comes in a later task): the next frame
        if (r.processed === null && r.frames < 10) {
          requestAnimationFrame(onFrame);
          return;
        }
        r.frame = ts;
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
  // processed: after the input event (the textarea and its host) or after a change of the focused field's DOM (CodeMirror may
  // take a key itself, without an input event) – each time after the microtasks of that moment (the field's own handling)
  const done = () => {
    const r = cur;
    if (r && r.processed === null) queueMicrotask(() => r.processed === null && (r.processed = performance.now()));
  };
  w.addEventListener('input', done);
  new MutationObserver((records) => {
    const a = document.activeElement;
    if (w.__typingOn && a && records.some((m) => a.contains(m.target))) done();
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

/** The keys must land in the field (else the shortcuts take them: N = new document). */
async function expectFieldFocused(page) {
  const focused = await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a.getAttribute('aria-label') === 'Dokument';
  });
  if (!focused) throw new Error('Der Klick hat das Feld nicht fokussiert');
}

/** Types KEYS characters at the caret and returns „Taste bis Bild“ and its frames (the field has the focus). */
async function measureTyping(page, mode, name) {
  const text = 'Ein Satz zum Messen mit vielen Woertern und etwas mehr Text. '.repeat(Math.ceil(KEYS / 60)).slice(0, KEYS);
  const lt0 = await page.evaluate(() => window.__perfLongTasks.length);
  const f0 = await page.evaluate(() => {
    window.__typing = [];
    window.__frames = [];
    window.__rafOn = true;
    window.__typingOn = true;
    return performance.now();
  });
  await page.keyboard.type(text, { delay: DELAY });
  await L.sleep(1200);
  const typed = await page.evaluate(() => {
    window.__typingOn = false;
    window.__rafOn = false;
    // the line of the caret (styled field) or the text before the caret (textarea): the typed text arrived whole
    const a = document.activeElement;
    const line = a && typeof a.value === 'string' ? a.value.slice(Math.max(0, a.selectionStart - 80), a.selectionStart) : getSelection()?.anchorNode?.parentElement?.closest('.cm-line')?.textContent ?? '';
    return { keys: window.__typing, frames: window.__frames, line };
  });
  if (!typed.line.includes(text.trimEnd())) throw new Error(`Getippter Text nicht vollständig in der Zeile: ${typed.line.slice(-90)}`);
  const longTasks = await page.evaluate(({ i }) => window.__perfLongTasks.slice(i).map((t) => Math.round(t.dur)), { i: lt0 });
  const keys = typed.keys.filter((k) => k.painted !== null);
  const bisBild = keys.map((k) => k.painted - k.t0);
  const ohneWarten = keys.map((k) => k.painted - k.t0 - Math.max(0, k.frame - k.processed));
  const frames = keys.map((k) => k.frames);
  const missed = typed.frames.filter(([, dt]) => dt > 1.5 * L.BUDGET).length;
  const tippen = {
    bisBildMs: summary(bisBild),
    ohneWartenMs: summary(ohneWarten),
    framesBisBild: { eins: frames.filter((n) => n === 1).length, mehr: frames.filter((n) => n > 1).length },
    longTasks,
    ueber50: longTasks.filter((d) => d > LONG).length,
    frames: { gesamt: typed.frames.length, verpasst: missed },
    startMs: L.round(f0),
    rohdaten: keys.map((k) => ({ key: k.key, bisBild: L.round(k.painted - k.t0), warten: L.round(Math.max(0, k.frame - k.processed)), frames: k.frames })),
  };
  const worst = [...tippen.rohdaten].sort((a, b) => b.bisBild - a.bisBild).slice(0, 3);
  L.log(mode, name, 'Tippen bis Bild', JSON.stringify(tippen.bisBildMs), 'ohne Warten', JSON.stringify(tippen.ohneWartenMs), 'Frames >1:', tippen.framesBisBild.mehr, 'Long Tasks:', JSON.stringify(longTasks), 'langsamste:', JSON.stringify(worst), 'verpasst:', missed);
  return { tippen, line: typed.line };
}

/** 50 kB pasted with Strg+V: from the keydown to the painted frame with the pasted end visible. */
async function measurePaste(page, mode, name, styled) {
  const paste = `${markdownOf(PASTE_BYTES - 200, 'E')}\n## ${PASTE_MARK}\n\nletzte Zeile\n`;
  await page.evaluate((t) => navigator.clipboard.writeText(t), paste);
  const lt1 = await page.evaluate(() => window.__perfLongTasks.length);
  await page.evaluate(
    ({ mark, styledField }) => {
      window.__paste = null;
      const onKey = (e) => {
        // the Control key comes first: wait for the V
        if (!(e.ctrlKey && e.key.toLowerCase() === 'v')) return;
        window.removeEventListener('keydown', onKey, true);
        const t0 = e.timeStamp;
        const shown = () => {
          if (styledField) return [...document.querySelectorAll('[data-tabscene="active"] .cm-md-l-h2')].some((l) => (l.textContent || '').includes(mark));
          const a = document.activeElement;
          return !!a && typeof a.value === 'string' && a.value.includes(mark);
        };
        const tick = () => {
          if (shown())
            requestAnimationFrame(() => {
              const ch = new MessageChannel();
              ch.port1.onmessage = () => (window.__paste = { ms: performance.now() - t0 });
              ch.port2.postMessage(0);
            });
          else if (performance.now() - t0 < 10000) requestAnimationFrame(tick);
          else window.__paste = { ms: null, timeout: true };
        };
        requestAnimationFrame(tick);
      };
      window.addEventListener('keydown', onKey, true);
    },
    { mark: PASTE_MARK, styledField: styled },
  );
  await page.keyboard.press('Control+V');
  await page.waitForFunction(() => window.__paste !== null, null, { timeout: 15000 });
  await L.sleep(1200);
  const p = await page.evaluate(() => window.__paste);
  const plt = await page.evaluate(({ i }) => window.__perfLongTasks.slice(i).map((t) => Math.round(t.dur)), { i: lt1 });
  const einfuegen = { bytes: Buffer.byteLength(paste, 'utf8'), ms: p.ms === null ? null : L.round(p.ms), timeout: !!p.timeout, longTasks: plt };
  L.log(mode, name, 'Einfügen', JSON.stringify(einfuegen));
  return einfuegen;
}

/** „Editor & Dateien“ (r13-u14): each document opened in the library, „Schreiben (Strg+E)“, a click at a line end, typing, pasting. */
async function scenarioFiles(page, mode, sized, out) {
  await page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: 'Editor & Dateien', exact: true }).click();
  await page.locator(`${SCENE} [data-library]`).waitFor();
  for (const s of sized) {
    L.log(mode, s.name, s.size, 'Bytes');
    await page.evaluate((docId) => window.__appDocProbe.libraryOpen(docId), s.id);
    const pane = page.locator(`${SCENE} [data-pane="${s.id}"]`);
    await pane.locator('[data-docstate="read"]').waitFor({ timeout: 20000 });
    await L.sleep(500);
    await pane.getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    const field = pane.getByRole('textbox', { name: 'Dokument' });
    await field.waitFor({ timeout: 20000 });
    const styled = (await pane.locator('[data-markdowninput="styled"]').count()) > 0;
    await L.sleep(800);
    // the caret at the end of a line in the visible part of the field
    const box = await field.boundingBox();
    if (box.y < 0 || box.y > 600) throw new Error(`Feld nicht oben im Bild (y ${Math.round(box.y)})`);
    await page.mouse.click(box.x + 160, box.y + 130);
    await page.keyboard.press('End');
    await L.sleep(600);
    await expectFieldFocused(page);
    const { tippen, line } = await measureTyping(page, mode, s.name);
    // pasting 50 kB (only in the 20-kB document: 200 kB + 50 kB is over the limit)
    const einfuegen = s.bytes < 100_000 ? await measurePaste(page, mode, s.name, styled) : null;
    // save and read (Esc), then the next document
    await page.keyboard.press('Escape');
    await L.sleep(1500);
    out.dokumente[s.name] = { id: s.id, bytes: s.size, gestaltet: styled, zeileNachTippen: line.slice(-120), tippen, einfuegen };
  }
}

/**
 * The point of a paragraph line in the details' read text, in view (between the panel's head and the window's foot): the middle
 * of a word of „Ein Absatz mit“ or „Noch ein längerer Absatz“ – a click there writes in the paragraph, End reaches its line's end.
 */
async function paragraphPoint(page) {
  return page.evaluate((sel) => {
    const panel = document.querySelector(sel);
    const card = panel?.querySelector('[data-readcard="shown"]');
    if (!card) return null;
    const top = panel.getBoundingClientRect().top + 140;
    const bottom = Math.min(innerHeight, panel.getBoundingClientRect().bottom) - 80;
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.data.search(/Ein Absatz mit|Noch ein längerer Absatz/);
      if (i < 0) continue;
      const range = document.createRange();
      range.setStart(n, i + 4);
      range.setEnd(n, i + 5);
      const r = range.getBoundingClientRect();
      if (r.top >= top && r.bottom <= bottom) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return null;
  }, DETAILS);
}

/**
 * r13-g10 „Leiste“: each document hung first on a task in view, its details opened over the address (in-flow on the right at
 * 1440), a click into a paragraph of the read text (into writing there), End, typing.
 */
async function scenarioPanel(page, mode, sized, out) {
  const targets = await L.boardTargets(page);
  if (!targets.length) throw new Error('kein Kasterl im Bild');
  const itemId = targets[0].id;
  out.aufgabe = itemId;
  for (const s of sized) {
    L.log(mode, 'Leiste', s.name, s.size, 'Bytes');
    const hung = await page.evaluate(({ item, doc }) => window.__appDocProbe.attachFirst(item, doc), { item: itemId, doc: s.id });
    if (!hung) throw new Error(`Dokument ${s.name} nicht an die Aufgabe gehängt`);
    await L.gotoReady(page, BASE, `/?item=${itemId}`);
    const panel = page.locator(DETAILS);
    await panel.locator('[data-readcard="shown"]').waitFor({ timeout: 30000 });
    await page.waitForFunction((sel) => {
      const c = document.querySelector(`${sel} [data-readcard="shown"]`);
      return !!c && getComputedStyle(c).visibility === 'visible' && c.getBoundingClientRect().height > 100;
    }, DETAILS, { timeout: 30000 });
    await panel.locator('[data-readcard="shown"]').scrollIntoViewIfNeeded();
    await L.sleep(800);
    const at = await paragraphPoint(page);
    if (!at) throw new Error('kein Absatz der Lesekarte im Bild');
    await page.mouse.click(at.x, at.y);
    await L.sleep(500);
    const field = panel.getByRole('textbox', { name: 'Dokument' });
    // a version whose click does not write: its switch, then a click into the field at the same height
    let weg = 'Klick in den Text';
    if ((await field.count()) === 0) {
      weg = 'Schreiben/Einfügen';
      await panel.getByRole('button', { name: /^Schreiben/ }).first().click();
      await field.waitFor({ timeout: 20000 });
      await L.sleep(500);
      await page.mouse.click(at.x, at.y);
    }
    await field.waitFor({ timeout: 20000 });
    const styled = (await panel.locator('[data-markdowninput="styled"]').count()) > 0;
    await page.keyboard.press('End');
    await L.sleep(800);
    await expectFieldFocused(page);
    const { tippen, line } = await measureTyping(page, mode, `Leiste ${s.name}`);
    await page.keyboard.press('Escape');
    await L.sleep(1500);
    out.dokumente[s.name] = { id: s.id, bytes: s.size, gestaltet: styled, weg, zeileNachTippen: line.slice(-120), tippen };
  }
}

async function main() {
  const browser = await L.launch();
  const result = { werkzeug: 'tests/perf/tools/schreiben.cjs', szenario: SCENARIO, paket: PAKET, base: BASE, export: L.isExport(BASE), stand: await L.readStand(BASE).catch(() => null), viewport: L.FFS.desktop.viewport, keys: KEYS, delayMs: DELAY, ziele: TARGETS, modi: {} };
  const stem = `schreiben${SCENARIO === 'leiste' ? '-leiste' : ''}${LABEL ? `-${LABEL}` : ''}`;
  try {
    if (SCENARIO !== 'dateien' && SCENARIO !== 'leiste') throw new Error(`SZENARIO ${SCENARIO}: dateien oder leiste`);
    for (const mode of MODES) {
      L.log('Modus', mode, 'Szenario', SCENARIO);
      const S = await L.newSession(browser, L.FFS.desktop);
      const { page, context } = S;
      await context.addInitScript((on) => {
        try {
          if (on) localStorage.setItem('boardy.schreiben', 'gestaltet');
          else localStorage.setItem('boardy.schreiben', 'textfeld');
        } catch {
          // no storage: the textarea
        }
      }, mode === 'gestaltet');
      await context.addInitScript(typingRecorder);
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
      await L.loadSeedProd(page, BASE, `${L.SEED_STANDARD}&docs=40`, { hud: true });
      await L.gotoReady(page, BASE, '/');
      await page.waitForFunction(() => !!window.__appDocProbe, null, { timeout: 30000 });
      await page.mouse.move(700, 500);

      // two documents of the seed brought to 20 kB and 200 kB (appended Markdown, saved as an autosave saves)
      const docs = await page.evaluate(() => window.__appDocProbe.documents().sort((a, b) => a.size - b.size));
      const picks = [docs[0], docs[1]];
      const sized = [];
      for (let i = 0; i < SIZES.length; i++) {
        const add = markdownOf(Math.max(0, SIZES[i].bytes - picks[i].size), SIZES[i].name);
        const saved = await page.evaluate(({ id, suffix }) => window.__appDocProbe.autosave(id, suffix), { id: picks[i].id, suffix: `\n\n${add}` });
        if (!saved.ok) throw new Error(`Dokument ${SIZES[i].name} nicht gespeichert`);
        sized.push({ ...SIZES[i], id: picks[i].id });
      }
      await L.sleep(800);
      const after = await page.evaluate(() => window.__appDocProbe.documents());
      for (const s of sized) s.size = after.find((d) => d.id === s.id).size;

      const out = { dokumente: {} };
      result.modi[mode] = out;
      if (SCENARIO === 'leiste') await scenarioPanel(page, mode, sized, out);
      else await scenarioFiles(page, mode, sized, out);
      out.errors = S.errors;
      result.modi[mode] = out;
      await S.context.close();
    }
    const file = L.writeResult(L.resultPath(PAKET, stem), result);
    L.log('Ergebnis:', file);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e).slice(0, 2000);
    const file = L.writeResult(L.abortPath(PAKET, stem), result);
    L.log('Abbruch:', file);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

if (require.main === module) main();
module.exports = { typingRecorder, markdownOf };
