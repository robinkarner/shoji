// Pictures of the main views and their mean luminance (r12fs/fs1-hell Anf. 0 b and Anf. 6, Auftrag runde12-feinschliff: the
// before and after pictures of the light design „Stein und Papier“, Z11 „über alle Pixel“). Board, calendar, pinboard and
// „Editor & Dateien“ at 1440 × 900 (mouse), 820 × 1180 (iPad portrait, touch) and 390 × 844 (phone, touch), in light and dark
// (theme „Auto“ follows the emulated colour scheme, as in tests/web/visual.spec.ts). Standard seed via the address, clock KW 41.
//
// Per picture: a PNG (lossless, for the numbers) and the mean relative luminance over all pixels (WCAG weights on linear sRGB,
// 0 = black, 1 = white) – written to `bilder.json` in OUT_DIR. With VORHER=<folder of an earlier run> the result also holds,
// per picture of the same name, the change of the mean luminance in % and the number of pixels that differ at all (a
// "0 pixels" claim for the dark pictures rests on this exact comparison, not on a tolerance).
// DOC_DIR=<folder>: also a copy per picture for a proof folder (the same pixels as JPEG quality 0.85, unless DOC_PNG=1), only of
// THEMES_DOC; with KOPIE_VON=<folder of an earlier run> only these copies of its PNGs, no new pictures.
//
// Parameters (environment): BASE (an export :8091–:8099), OUT_DIR (required, must be empty or missing), VIEWS
// (board,calendar,pinnwand,dateien), WIDTHS (1440,820,390), THEMES (light,dark), SEED (standard seed), VORHER, DOC_DIR,
// THEMES_DOC (light,dark), DOC_PNG, KOPIE_VON.
//   set BASE=http://localhost:8091 & set OUT_DIR=.werkstatt\bilder-vorher & node tests/perf/tools/bilder.cjs
'use strict';

const fs = require('fs');
const path = require('path');
const { Buffer } = require('buffer');
const { PNG } = require('pngjs');
const L = require('./lib.cjs');

const BASE = L.baseUrl();
const OUT_DIR = path.resolve(L.REPO, L.env('OUT_DIR', ''));
const VIEWS = L.envList('VIEWS', 'board,calendar,pinnwand,dateien');
const WIDTHS = L.envList('WIDTHS', '1440,820,390').map(Number);
const THEMES = L.envList('THEMES', 'light,dark');
const SEED = L.env('SEED', L.SEED_STANDARD);
const VORHER = L.env('VORHER', '');
const DOC_DIR = L.env('DOC_DIR', '');
const THEMES_DOC = L.envList('THEMES_DOC', 'light,dark');
const DOC_PNG = L.env('DOC_PNG', '') === '1';

const FORM = {
  1440: { key: 'desktop', viewport: { width: 1440, height: 900 }, touch: false, isMobile: false },
  820: { key: 'ipad', viewport: { width: 820, height: 1180 }, touch: true, isMobile: true },
  390: { key: 'mobile', viewport: { width: 390, height: 844 }, touch: true, isMobile: true },
};

/**
 * Opens a view and waits until it stands still (the same waits as tests/web/visual.spec.ts). A wait that does not fit a
 * narrow layout (the pinboard as a list, the documents without the library beside them) is noted, not fatal.
 */
async function show(page, view) {
  const notes = [];
  const soft = (p, what) => p.catch(() => notes.push(`${what}: nicht erreicht`));
  if (view === 'board') await L.gotoReady(page, BASE, '/');
  else if (view === 'calendar') await L.gotoReady(page, BASE, '/calendar');
  else if (view === 'pinnwand') {
    await page.goto(`${BASE}/pinnwand`, { timeout: 120000 });
    await page.waitForSelector('[data-tabscene="active"]', { timeout: 60000 });
    await soft(page.waitForFunction(() => document.querySelectorAll('[data-tabscene="active"] [data-canvascard]').length > 0, null, { timeout: 15000 }), 'Karten der Pinnwand');
    await soft(
      page.waitForFunction(() => {
        const c = window.__appCanvas;
        return !c || typeof c.pendingFaces !== 'function' || c.pendingFaces() === 0;
      }, null, { timeout: 15000 }),
      'Kartenflächen',
    );
  } else if (view === 'dateien') {
    await page.goto(`${BASE}/dateien?doc=lib-1`, { timeout: 120000 });
    await page.waitForSelector('[data-tabscene="active"]', { timeout: 60000 });
    await soft(page.locator('[data-tabscene="active"] [data-docstate="read"]').first().waitFor({ state: 'visible', timeout: 15000 }), 'Dokument im Lesen');
  } else throw new Error(`VIEWS: unbekannte Ansicht ${view}`);
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]));
  return notes;
}

/** Mean relative luminance over all pixels of a PNG buffer, and the decoded image. */
function luminanceOf(buffer) {
  const png = PNG.sync.read(buffer);
  const lin = new Float64Array(256);
  for (let v = 0; v < 256; v++) {
    const s = v / 255;
    lin[v] = s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  let sum = 0;
  const d = png.data;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * lin[d[i]] + 0.7152 * lin[d[i + 1]] + 0.0722 * lin[d[i + 2]];
  const n = d.length / 4;
  return { png, mean: sum / n, pixels: n };
}

/** Pixels whose RGBA differs at all between two PNGs of the same size; null when the sizes differ. */
function differingPixels(a, b) {
  if (a.width !== b.width || a.height !== b.height) return null;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
}

/** The proof copy of a picture: the same pixels as JPEG (quality 0.85, encoded by Chrome's canvas) or, with DOC_PNG=1, the PNG. */
async function docCopy(page, name, buffer) {
  const file = path.resolve(L.REPO, DOC_DIR, `${name}.${DOC_PNG ? 'png' : 'jpg'}`);
  if (DOC_PNG) return fs.writeFileSync(file, buffer, { flag: 'wx' });
  const b64 = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }, buffer.toString('base64'));
  fs.writeFileSync(file, Buffer.from(b64, 'base64'), { flag: 'wx' });
}

/** KOPIE_VON=<folder of an earlier run>: only the proof copies (DOC_DIR) of its PNGs, no new pictures. */
async function copyOnly(from) {
  const browser = await L.launch();
  const page = await browser.newPage();
  const names = fs.readdirSync(from).filter((f) => f.endsWith('.png') && THEMES_DOC.some((t) => f.endsWith(`-${t}.png`)));
  for (const f of names) await docCopy(page, f.replace(/\.png$/, ''), fs.readFileSync(path.join(from, f)));
  await browser.close();
  L.log(`${names.length} Kopien nach ${DOC_DIR}`);
}

async function main() {
  if (DOC_DIR) fs.mkdirSync(path.resolve(L.REPO, DOC_DIR), { recursive: true });
  if (L.env('KOPIE_VON', '')) return copyOnly(path.resolve(L.REPO, L.env('KOPIE_VON', '')));
  if (!L.env('OUT_DIR', '')) throw new Error('OUT_DIR fehlt (Zielordner der Bilder)');
  if (fs.existsSync(OUT_DIR) && fs.readdirSync(OUT_DIR).length > 0) throw new Error(`OUT_DIR ${OUT_DIR} ist nicht leer – nie überschreiben`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await L.launch();
  const result = { werkzeug: 'tests/perf/tools/bilder.cjs', base: BASE, stand: await L.readStand(BASE), seed: SEED, datum: L.today(), methode: 'Ansicht frisch geladen (Adresse), Schriften geladen, Zeiger in der Ecke; Bildschirmfoto des Fensters; mittlere relative Leuchtdichte (WCAG-Gewichte auf linearem sRGB) über alle Pixel', bilder: [] };
  try {
    for (const width of WIDTHS) {
      const ff = FORM[width];
      if (!ff) throw new Error(`WIDTHS: ${width} unbekannt (1440, 820, 390)`);
      for (const theme of THEMES) {
        const S = await L.newSession(browser, ff);
        const { page } = S;
        await page.emulateMedia({ colorScheme: theme });
        await L.loadSeedProd(page, BASE, SEED);
        for (const view of VIEWS) {
          const notes = await show(page, view);
          if (!ff.touch) await page.mouse.move(width - 10, ff.viewport.height - 10);
          await page.waitForTimeout(800);
          const name = `${view}-${width}-${theme}`;
          const buffer = await page.screenshot({ animations: 'disabled' });
          fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), buffer);
          const { png, mean, pixels } = luminanceOf(buffer);
          const entry = { name, view, width, theme, pixels, leuchtdichte: L.round(mean, 4), hinweise: notes, errors: S.errors.slice(0, 3) };
          if (VORHER) {
            const prevFile = path.resolve(L.REPO, VORHER, `${name}.png`);
            if (fs.existsSync(prevFile)) {
              const prev = luminanceOf(fs.readFileSync(prevFile));
              entry.vorher = L.round(prev.mean, 4);
              entry.aenderungProzent = L.round((100 * (mean - prev.mean)) / prev.mean, 1);
              entry.abweichendePixel = differingPixels(prev.png, png);
            }
          }
          if (DOC_DIR && THEMES_DOC.includes(theme)) await docCopy(page, name, buffer);
          result.bilder.push(entry);
          L.log(`${name}: Leuchtdichte ${entry.leuchtdichte}${entry.vorher !== undefined ? ` (vorher ${entry.vorher}, ${entry.aenderungProzent} %, abweichende Pixel ${entry.abweichendePixel})` : ''}`);
        }
        await S.context.close();
      }
    }
  } catch (e) {
    result.abbruch = String(e).slice(0, 500);
    L.log('Abbruch:', result.abbruch);
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT_DIR, 'bilder.json'), JSON.stringify(result, null, 1) + '\n', { flag: 'wx' });
  L.log('Ergebnis:', path.join(OUT_DIR, 'bilder.json'));
  if (result.abbruch) process.exit(1);
}

main();
