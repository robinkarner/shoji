// App-Symbole erzeugen; Aufruf: node scripts/app-icons.mjs [--web | --app] (gerendert mit Playwright im System-Chrome; ohne
// Schalter schreibt ein Lauf alle Bilder, mit --web nur die der Web-Hülle, mit --app nur die der App).
//
// Eine Quelle für alle Symbole (ME9; Robin N276, Icon F3 „Faltblatt mit aufgedrucktem Wochenboard“, abgenommen N277): die
// SVG-Vorlagen des Icons in assets/marke/ (nicht im App-Bündel; nichts importiert sie). Jedes Bild entsteht aus einer Vorlage,
// nur in seiner Größe; Geometrie und Farben stehen allein in den Vorlagen.
//
// Web (r14-ze): Browser-Symbol (favicon.svg mit Vorrang, PNG 32 und 16 als Rückfall), apple-touch-icon 180 und die Bilder des
// Manifests (512 und 1024, dasselbe 512er auch als „maskable“) in public/icons/, dazu assets/images/favicon.png (Expo macht
// daraus /favicon.ico).
//
// App (r14-ic, Robin N216 „Es muss auch eine Dark-Variante geben“, N319): iOS hell, dunkel und getönt (app.json ios.icon),
// Android adaptiv (Vordergrund, Hintergrund, monochrom) und das Startbild – Größen und Transparenz wie im Exportsatz der
// Vorlage (EINBAU.md); tests/unit/brandMark.test.ts prüft Liste, Größen, Transparenz und die sichere Zone.

import { Buffer } from 'node:buffer';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'images');
const WEB = path.join(ROOT, 'public', 'icons');
/** The icon's SVG templates (ME9): the one source of every picture of the mark. */
export const MARKE = path.join(ROOT, 'assets', 'marke');

/**
 * The app pictures: { from (template in assets/marke), dir, file, size (px), transparent }. Read by app.json (icon, ios.icon,
 * android.adaptiveIcon, the expo-splash-screen plugin).
 */
export const APP_ICONS = [
  // iOS light and App Store (expo.icon, ios.icon.light): the full square without transparency – iOS rounds the corners itself
  { from: 'color.svg', dir: OUT, file: 'icon.png', size: 1024, transparent: false },
  // iOS 18 dark (ios.icon.dark): on its own dark ground, as approved (N277)
  { from: 'dark.svg', dir: OUT, file: 'icon-dark.png', size: 1024, transparent: false },
  // iOS 18 tinted (ios.icon.tinted): grey on black, the system colours it
  { from: 'tinted.svg', dir: OUT, file: 'icon-tinted.png', size: 1024, transparent: false },
  // Android adaptive: the sheet alone inside the safe zone, the paper ground, the themed icon (black on transparent)
  { from: 'android-foreground.svg', dir: OUT, file: 'android-icon-foreground.png', size: 432, transparent: true },
  { from: 'android-background.svg', dir: OUT, file: 'android-icon-background.png', size: 432, transparent: false },
  { from: 'android-monochrome.svg', dir: OUT, file: 'android-icon-monochrome.png', size: 432, transparent: true },
  // start picture: the sheet alone on transparent, on the light and the dark start ground (app.json splash backgroundColor)
  { from: 'splash.svg', dir: OUT, file: 'splash-icon.png', size: 512, transparent: true },
];

/**
 * The web pictures: { from (template in assets/marke), dir, file, size (px; none = copied as it is), transparent }. public/icons
 * is linked from public/index.html and public/manifest.json.
 */
export const WEB_ICONS = [
  { from: 'favicon.svg', dir: WEB, file: 'favicon.svg' },
  { from: 'favicon.svg', dir: WEB, file: 'favicon-32.png', size: 32, transparent: true },
  { from: 'favicon-16.svg', dir: WEB, file: 'favicon-16.png', size: 16, transparent: true },
  { from: 'color.svg', dir: WEB, file: 'apple-touch-icon-180.png', size: 180, transparent: false },
  { from: 'color.svg', dir: WEB, file: 'icon-512.png', size: 512, transparent: false },
  { from: 'color.svg', dir: WEB, file: 'icon-1024.png', size: 1024, transparent: false },
  // app.json expo.web.favicon (Expo writes /favicon.ico from it): the same 32-px form as the browser's PNG
  { from: 'favicon.svg', dir: OUT, file: 'favicon.png', size: 32, transparent: true },
];

/** A template drawn at `size` px: the templates are 1024 × 1024 with a viewBox, so only the outer size changes. */
export function sized(template, size) {
  if (!template.includes('width="1024" height="1024"')) throw new Error('Vorlage ohne width="1024" height="1024"');
  return template.replace('width="1024" height="1024"', `width="${size}" height="${size}"`);
}

/** The text of a template in assets/marke. */
export function template(name) {
  return readFileSync(path.join(MARKE, name), 'utf8');
}

/** The PNG Paeth predictor (filter type 4). */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * A PNG as RGBA pixels: { width, height, colorType, data }. Only what Chrome writes – 8 bits, colour type 2 (RGB) or 6 (RGBA),
 * not interlaced; colour type 2 gets alpha 255.
 */
export function readPng(buf) {
  const [width, height, depth, colorType, interlace] = [buf.readUInt32BE(16), buf.readUInt32BE(20), buf[24], buf[25], buf[28]];
  const ch = { 2: 3, 6: 4 }[colorType];
  if (depth !== 8 || !ch || interlace !== 0) throw new Error(`PNG nicht lesbar: Tiefe ${depth}, Farbtyp ${colorType}, Zeilensprung ${interlace}`);
  const idat = [];
  for (let at = 8; at < buf.length; at += 12 + buf.readUInt32BE(at)) {
    if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') idat.push(buf.subarray(at + 8, at + 8 + buf.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[row + x - ch] : 0;
      const b = y > 0 ? px[row - stride + x] : 0;
      const c = x >= ch && y > 0 ? px[row - stride + x - ch] : 0;
      px[row + x] = (raw[src + x] + (filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    for (let k = 0; k < 3; k++) data[4 * i + k] = px[ch * i + k];
    data[4 * i + 3] = ch === 4 ? px[4 * i + 3] : 255;
  }
  return { width, height, colorType, data };
}

/**
 * Chrome's GPU raster now and then draws a filtered template (grain, fibre, blur) a little differently: a few up to about 20
 * pixels, never more than one step per channel (r14-ic, `.werkstatt/r24/r14-ic/determinismus-2.log`, `rauschen.log`); without
 * the GPU it is repeatable but differs from the approved export in 65–87 % of the pixels. So a fresh picture within this noise
 * counts as the same picture and the file stays as it is: `npm run icons` twice gives the same files. A real change to a
 * template moves colours by more than one step and is written.
 */
export const RENDER_NOISE = { share: 0.001, step: 1 };

/** Two PNGs show the same picture: same size, every channel within RENDER_NOISE.step, at most RENDER_NOISE.share of pixels off. */
export function sameRender(a, b) {
  const [p, q] = [readPng(a), readPng(b)];
  if (p.width !== q.width || p.height !== q.height || p.colorType !== q.colorType) return false;
  let off = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(p.data[i + k] - q.data[i + k]));
    if (d > RENDER_NOISE.step) return false;
    if (d > 0) off++;
  }
  return off <= RENDER_NOISE.share * p.width * p.height;
}

/**
 * `--web` / `--app`: only that half (the other pictures stay untouched). Every picture gets a fresh page (as the export of the
 * approved set did), so it does not depend on what was drawn before it.
 */
async function main(argv) {
  const icons = [...(argv.includes('--web') ? [] : APP_ICONS), ...(argv.includes('--app') ? [] : WEB_ICONS)];
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const icon of icons) {
    const target = path.join(icon.dir, icon.file);
    let note = '(Kopie)';
    if (icon.size === undefined) copyFileSync(path.join(MARKE, icon.from), target);
    else {
      const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
      await page.setContent(`<html><body style="margin:0;background:transparent">${sized(template(icon.from), icon.size)}</body></html>`);
      const shot = await page.locator('svg').first().screenshot({ omitBackground: icon.transparent });
      await page.close();
      const kept = existsSync(target) && sameRender(readFileSync(target), shot);
      if (!kept) writeFileSync(target, shot);
      note = `${icon.size}×${icon.size}${kept ? ', unverändert' : ''}`;
    }
    console.log(`${path.relative(ROOT, target)} ${note} aus assets/marke/${icon.from}`);
  }
  await browser.close();
}

// only when run as a script (the test imports the lists without rendering)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
