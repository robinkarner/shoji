// Equality probe („Gleichheitsprobe“, Auftrag runde14-1.0.2-teil-b, „Für alle Pakete“): compares two picture sheets of the
// same views (scripts/bildblatt.mjs, stand „vorher“ and „nachher“) in the parts a package must NOT change, and prints a table.
// Robin N235 („Hast du kein Verständnis?“): what did not stand for choice looks exactly as before in the app.
//
// Usage (repo root):
//   node <this file> <vorher-ordner> <nachher-ordner> [--breiten 1920,1440,1024,1180t,820t] [--ansichten wochenboard,kalender]
//        [--teile kopf,leiste] [--schwelle 0.5] [--toleranz 16] [--seite links|rechts] [--rechts <px>] [--aus <datei.md>]
//
// What it checks, per picture name present in both folders (`<ansicht>-<zustand>-<breite>-<schema>.png`):
// - kopf (every picture): the app's top bar. Its height is the row of its bottom hairline (found per picture); vorher and
//   nachher must have the same height (± 0 px), and in the band from the top to that line at most `--schwelle` % of the
//   pixels may differ by more than `--toleranz` in any channel (antialiasing).
// - leiste (pictures with an open element panel): the panel's head (48 px, bottom border; Inspector.tsx `styles.head`). The
//   switch „Aufgabe | Termin“ is cut flush left (from the head's left edge up to the right group, without the slot of a new
//   button left of the bin), bin and X flush right (`--rechts`, default 76 px with a mouse, 94 px at the touch: 2 buttons of
//   32/44 px, 2 px gap and the head's right padding). Each part at most `--schwelle` %; the head's height ± 0 px.
//   The head is found from its bottom border: the first line below the top bar that runs in from the panel's edge (side from
//   the state: board Z2 left, calendar and pinboard Z2 right, „…b“ states the other side; the picture's title „links“ /
//   „rechts“ wins; `--seite` overrides). A sidecar `gleichheit-boxen.json` in a folder overrides the search per picture:
//   { "<datei.png>": { "leistenkopf": { "x": 0, "y": 57, "w": 346, "h": 48 }, "<name>": { … } } } – further named boxes are
//   compared as they are (anchored top left, same size required). `boxenMessen(page)` below measures them in a live page.
// Exit 0 when every check passed, 1 when one failed or a part was not found, 2 on a usage error.
// Reads only; writes nothing but `--aus`. Needs pngjs from node_modules (no new package).

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import pngjs from 'pngjs';

const { PNG } = pngjs;

/** The app's top bar: 56/60 px inside plus the 1-px hairline (src/core/layout/topbarFit.ts BAR_INNER_H, BAR_HAIRLINE). */
export const KOPF_ERWARTET = { maus: 57, touch: 61, handy: 57 };
/** Panel head (src/ui/inspector/Inspector.tsx styles.head: height 48 with its bottom border). */
export const LEISTENKOPF_H = 48;
/** Head buttons: TITLE_BTN 32 with a mouse, 44 at the touch (controlSize); gap 2; right padding 16 + 10 − btn / 2. */
const KNOPF = { maus: 32, touch: 44 };
const rechteGruppe = (touch) => 2 * KNOPF[touch ? 'touch' : 'maus'] + 2 + (16 + 10 - KNOPF[touch ? 'touch' : 'maus'] / 2);

/** Side of the element panel without the device's choice (V481 board left, V389 calendar and pinboard right). */
const STANDARD_SEITE = { wochenboard: 'links', kalender: 'rechts', pinnwand: 'rechts' };

function parseArgs(argv) {
  const o = { ordner: [], breiten: null, ansichten: null, teile: ['kopf', 'leiste'], schwelle: 0.5, toleranz: 16, seite: null, rechts: null, aus: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} ohne Wert`);
      return v;
    };
    if (a === '--breiten') o.breiten = next().split(',').filter(Boolean);
    else if (a === '--ansichten') o.ansichten = next().split(',').filter(Boolean);
    else if (a === '--teile') o.teile = next().split(',').filter(Boolean);
    else if (a === '--schwelle') o.schwelle = Number(next());
    else if (a === '--toleranz') o.toleranz = Number(next());
    else if (a === '--seite') o.seite = next();
    else if (a === '--rechts') o.rechts = Number(next());
    else if (a === '--aus') o.aus = next();
    else if (a.startsWith('--')) throw new Error(`unbekannt: ${a}`);
    else o.ordner.push(a);
  }
  if (o.ordner.length !== 2) throw new Error('zwei Ordner nötig: <vorher> <nachher>');
  if (o.seite && !['links', 'rechts'].includes(o.seite)) throw new Error('--seite links|rechts');
  return o;
}

/** Picture metadata: from bildblatt.json of the folder, else from the file name. */
function bilderVon(ordner) {
  const out = new Map();
  const json = path.join(ordner, 'bildblatt.json');
  const meta = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf8')) : null;
  for (const b of meta?.bilder ?? []) out.set(b.datei, { ansicht: b.ansicht, zustand: b.zustand, breite: b.breite, schema: b.schema, titel: b.titel ?? '' });
  for (const f of fs.readdirSync(ordner)) {
    if (!f.endsWith('.png') || f.startsWith('kontaktbogen') || out.has(f)) continue;
    const teile = f.slice(0, -4).split('-');
    if (teile.length < 4) continue;
    out.set(f, { ansicht: teile[0], zustand: teile.slice(1, -2).join('-'), breite: teile.at(-2), schema: teile.at(-1), titel: '' });
  }
  return out;
}

function boxenVon(ordner) {
  const f = path.join(ordner, 'gleichheit-boxen.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
}

const lesen = (f) => PNG.sync.read(fs.readFileSync(f));

function px(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
const nah = (a, b, tol) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

/** Device of a width key: „…t“/„…q“ touch, phone widths (below 768) „handy“, else mouse (tests/web/gestaltungZustaende.ts WIDTHS). */
function geraet(breite) {
  const n = parseInt(breite, 10);
  if (n < 768) return 'handy';
  return /[tq]$/.test(breite) ? 'touch' : 'maus';
}

/**
 * A horizontal line in row y over [x0, x1): at least 90 % of its pixels within 6 of their median and different (> 4) from the
 * pixels right above and right below it – a hairline, not an even area and not the first row after a line.
 */
function istLinie(img, y, x0, x1) {
  if (y <= 0 || y >= img.height - 1) return false;
  const n = x1 - x0;
  if (n < 40) return false;
  const ref = px(img, x0 + Math.floor(n / 2), y);
  let gleich = 0;
  let anders = 0;
  for (let x = x0; x < x1; x += 2) {
    const p = px(img, x, y);
    if (nah(p, ref, 6)) gleich++;
    if (!nah(p, px(img, x, y - 1), 4) && !nah(p, px(img, x, y + 1), 4)) anders++;
  }
  const schritte = Math.ceil(n / 2);
  return gleich >= 0.9 * schritte && anders >= 0.9 * schritte;
}

/** Height of the top bar (rows above its bottom hairline plus the line), or null. */
export function kopfHoehe(img) {
  for (let y = 30; y < Math.min(110, img.height); y++) if (istLinie(img, y, 0, img.width)) return y + 1;
  return null;
}

/**
 * Run of the line in row y from the edge inwards (left: from x 0, right: from the last column); length in px. A pixel belongs
 * to the line when it has the line's color and differs from the pixel above it (a vertical border or shadow of the same color
 * at the panel's inner edge runs through both rows and ends the line).
 */
function laufVomRand(img, y, seite) {
  const start = seite === 'links' ? 0 : img.width - 1;
  const step = seite === 'links' ? 1 : -1;
  const ref = px(img, start + step * 2, y);
  const teil = (x) => nah(px(img, x, y), ref, 8) && !nah(px(img, x, y), px(img, x, y - 1), 4);
  let n = 0;
  for (let x = start; x >= 0 && x < img.width; x += step) {
    // a short break (an antialiased corner, a scroll bar's edge) does not end the line
    if (!teil(x)) {
      let weiter = false;
      for (let k = 1; k <= 3; k++) {
        const xx = x + step * k;
        if (xx >= 0 && xx < img.width && teil(xx)) weiter = true;
      }
      if (!weiter) break;
    }
    n++;
  }
  return n;
}

/** The panel head below the top bar at `seite`: its box, or null. */
export function leistenkopf(img, kopf, seite) {
  for (let y = kopf + 20; y < Math.min(kopf + 100, img.height - 1); y++) {
    const n = laufVomRand(img, y, seite);
    if (n < 200) continue;
    const x0 = seite === 'links' ? 0 : img.width - n;
    if (!istLinie(img, y, x0 + 2, x0 + n - 2)) continue;
    return { x: x0, y: kopf, w: n, h: y + 1 - kopf };
  }
  return null;
}

/** Share (%) of the pixels in two equal-sized crops that differ by more than `tol` in a channel. */
function abweichung(a, ba, b, bb, tol) {
  const w = Math.min(ba.w, bb.w);
  const h = Math.min(ba.h, bb.h);
  let diff = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!nah(px(a, ba.x + x, ba.y + y), px(b, bb.x + x, bb.y + y), tol)) diff++;
    }
  }
  return { pixel: w * h, prozent: w * h ? (100 * diff) / (w * h) : 0 };
}

function seiteFuer(meta, o) {
  if (o.seite) return o.seite;
  if (/rechts/.test(meta.titel)) return 'rechts';
  if (/links/.test(meta.titel)) return 'links';
  const std = STANDARD_SEITE[meta.ansicht];
  if (!std) return null;
  return /^Z\d+b(?![a-zäöü])/i.test(meta.zustand) ? (std === 'links' ? 'rechts' : 'links') : std;
}

export function vergleiche(o) {
  const [ordV, ordN] = o.ordner;
  const bilderV = bilderVon(ordV);
  const bilderN = bilderVon(ordN);
  const boxenV = boxenVon(ordV);
  const boxenN = boxenVon(ordN);
  const zeilen = [];
  const add = (bild, teil, hv, hn, erg, urteil, notiz = '') => zeilen.push({ bild, teil, hv, hn, pixel: erg?.pixel ?? 0, prozent: erg?.prozent ?? null, urteil, notiz });
  const namen = [...bilderV.keys()].filter((f) => bilderN.has(f)).sort();
  for (const datei of namen) {
    const meta = bilderV.get(datei);
    if (o.breiten && !o.breiten.includes(meta.breite)) continue;
    if (o.ansichten && !o.ansichten.includes(meta.ansicht)) continue;
    const a = lesen(path.join(ordV, datei));
    const b = lesen(path.join(ordN, datei));
    if (a.width !== b.width || a.height !== b.height) {
      add(datei, 'Bildgröße', `${a.width}×${a.height}`, `${b.width}×${b.height}`, null, 'Befund');
      continue;
    }
    const dev = geraet(meta.breite);
    const kv = kopfHoehe(a);
    const kn = kopfHoehe(b);
    if (o.teile.includes('kopf')) {
      if (kv === null || kn === null) add(datei, 'Kopfzeile', kv ?? '–', kn ?? '–', null, 'nicht gefunden', `erwartet ${KOPF_ERWARTET[dev]} px`);
      else {
        const erg = abweichung(a, { x: 0, y: 0, w: a.width, h: kv }, b, { x: 0, y: 0, w: b.width, h: kn }, o.toleranz);
        add(datei, 'Kopfzeile', kv, kn, erg, kv === kn && erg.prozent <= o.schwelle ? 'gleich' : 'Befund');
      }
    }
    // named boxes of the sidecars (besides the head of the panel)
    const eigeneV = boxenV[datei] ?? {};
    const eigeneN = boxenN[datei] ?? {};
    for (const name of Object.keys(eigeneV)) {
      if (name === 'leistenkopf' || !eigeneN[name]) continue;
      const bv = eigeneV[name];
      const bn = eigeneN[name];
      const erg = abweichung(a, bv, b, bn, o.toleranz);
      const gleichGross = bv.w === bn.w && bv.h === bn.h;
      add(datei, name, `${bv.w}×${bv.h}`, `${bn.w}×${bn.h}`, erg, gleichGross && erg.prozent <= o.schwelle ? 'gleich' : 'Befund');
    }
    if (!o.teile.includes('leiste') || !/^Z2/.test(meta.zustand) || dev === 'handy' || kv === null || kn === null) continue;
    const seite = seiteFuer(meta, o);
    const hv = eigeneV.leistenkopf ?? (seite ? leistenkopf(a, kv, seite) : null);
    const hn = eigeneN.leistenkopf ?? (seite ? leistenkopf(b, kn, seite) : null);
    if (!hv || !hn) {
      add(datei, 'Leistenkopf', hv ? hv.h : '–', hn ? hn.h : '–', null, 'nicht gefunden', `Seite ${seite ?? '?'}`);
      continue;
    }
    const touch = dev === 'touch';
    const r = o.rechts ?? rechteGruppe(touch);
    const neuerKnopf = KNOPF[touch ? 'touch' : 'maus'] + 2;
    const l = Math.max(0, Math.min(hv.w - r, hn.w - r - neuerKnopf) - 2);
    const hoehe = Math.min(hv.h, hn.h);
    const links = abweichung(a, { x: hv.x, y: hv.y, w: l, h: hoehe }, b, { x: hn.x, y: hn.y, w: l, h: hoehe }, o.toleranz);
    const rechts = abweichung(a, { x: hv.x + hv.w - r, y: hv.y, w: r, h: hoehe }, b, { x: hn.x + hn.w - r, y: hn.y, w: r, h: hoehe }, o.toleranz);
    const notiz = `${seite}, Breite ${hv.w} → ${hn.w}`;
    add(datei, `Leistenkopf links (Umschalter, ${l} px)`, hv.h, hn.h, links, hv.h === hn.h && links.prozent <= o.schwelle ? 'gleich' : 'Befund', notiz);
    add(datei, `Leistenkopf rechts (Mülleimer, X, ${r} px)`, hv.h, hn.h, rechts, hv.h === hn.h && rechts.prozent <= o.schwelle ? 'gleich' : 'Befund', notiz);
  }
  return zeilen;
}

export function tabelle(zeilen, o) {
  const kopf = `Gleichheitsprobe: ${o.ordner[0]} → ${o.ordner[1]} · höchstens ${o.schwelle} % abweichende Pixel (Toleranz ${o.toleranz}), Höhen ± 0 px\n\n| Bild | Teil | Höhe vorher | Höhe nachher | Pixel | abweichend | Urteil | Notiz |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n`;
  const body = zeilen.map((z) => `| ${z.bild} | ${z.teil} | ${z.hv} | ${z.hn} | ${z.pixel} | ${z.prozent === null ? '–' : z.prozent.toFixed(3) + ' %'} | ${z.urteil} | ${z.notiz} |`).join('\n');
  const befunde = zeilen.filter((z) => z.urteil !== 'gleich').length;
  return `${kopf}${body}\n\n${zeilen.length} Prüfungen, ${befunde ? befunde + ' nicht gleich oder nicht gefunden' : 'alle gleich'}.\n`;
}

/**
 * Measures the boxes of a live page for `gleichheit-boxen.json` (Playwright `page`, CSS px × devicePixelRatio): the panel's
 * head and, inside it, the switch, the bin and X. Use: `boxen[datei] = await boxenMessen(page)` right after the picture.
 */
export async function boxenMessen(page) {
  return page.evaluate(() => {
    const dpr = window.devicePixelRatio || 1;
    const box = (el) => {
      if (!el) return undefined;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left * dpr), y: Math.round(r.top * dpr), w: Math.round(r.width * dpr), h: Math.round(r.height * dpr) };
    };
    const head = [...document.querySelectorAll('[data-detailshead="1"]')].find((e) => e.getBoundingClientRect().width > 0);
    if (!head) return {};
    return {
      leistenkopf: box(head),
      umschalter: box(head.querySelector('[aria-label="Aufgabe oder Termin"]')),
      muelleimer: box(head.querySelector('[aria-label="Element löschen"]')),
      schliessen: box(head.querySelector('[aria-label="Schließen"]')),
    };
  });
}

async function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(2);
  }
  const zeilen = vergleiche(o);
  const text = tabelle(zeilen, o);
  process.stdout.write(text);
  if (o.aus) fs.writeFileSync(o.aus, text);
  process.exit(zeilen.length && zeilen.every((z) => z.urteil === 'gleich') ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
