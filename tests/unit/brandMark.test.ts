// The app's mark (r14-ze, ME8 and ME9; Auftrag runde14-1.1-marke-2, Paket ZE requirements 1 to 3 and 11 (a)): the folded sheet in
// the 22 box on whole pixels (src/core/layout/brandMark.ts), drawn by Brand.tsx in its own tones (tokens BRAND_MARK, not the
// accent), the lit side against the bar, the dark tones the same as the icon's (assets/marke/klein-32.svg), and the web's
// pictures rendered from assets/marke (scripts/app-icons.mjs, public/index.html, public/manifest.json).
// r14-ic (requirements 1 to 3 and 5 (a)–(c), (f)): the app pictures too – iOS light, dark and tinted, Android adaptive and the
// start picture – come from assets/marke with the sizes and transparency of the approved export (EINBAU.md); app.json reads them.
// Überholt durch N291 (r14-ze): the rules R1–R7 of the grid „Lichtband“ (r13-sn1) and the coupling of its colours to the accent.

import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { BRAND_MARK_W, BRAND_TEXT_W } from '../../src/core/layout/topbarFit';
import { WORDMARK_W } from '../../src/core/layout/wordmark';
import {
  MARK_BAND_H,
  MARK_BAND_TOP,
  MARK_BOX,
  MARK_FOLD,
  MARK_PAGE_COUNT,
  MARK_PAGE_H,
  MARK_PAGE_W,
  MARK_PAGES,
  MARK_SHAPES,
  pathNumbers,
} from '../../src/core/layout/brandMark';
import { APP_ICONS, readPng, RENDER_NOISE, sameRender, sized, template, WEB_ICONS } from '../../scripts/app-icons.mjs';
import { BRAND_MARK, contrast, PALETTES } from '../../src/ui/theme/tokens';

// tokens.ts reads Platform from react-native (font fallbacks); Node cannot load react-native
vi.mock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const bytes = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url));
/** Width and height of a PNG from its IHDR chunk. */
const pngSize = (path: string) => {
  const b = bytes(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
/** The first stop of a gradient in an SVG of the icon (the top of the page's tone). */
const gradientTop = (svg: string, id: string) => svg.match(new RegExp(`id="${id}"[^>]*><stop offset="0" stop-color="(#[0-9A-Fa-f]{6})"`))?.[1]?.toLowerCase();
const xs = (d: string) => pathNumbers(d).filter((_, i) => i % 2 === 0);
const ys = (d: string) => pathNumbers(d).filter((_, i) => i % 2 === 1);

describe('the mark: folded sheet in the 22 box (ME8, requirement 1)', () => {
  it('every corner on a whole pixel, inside the box', () => {
    const paths = [MARK_SHAPES.sheet, ...MARK_SHAPES.lit, MARK_SHAPES.band, MARK_SHAPES.edge];
    for (const d of paths) {
      for (const n of pathNumbers(d)) expect(Number.isInteger(n), `${n} in ${d}`).toBe(true);
      for (const n of pathNumbers(d)) expect(n).toBeGreaterThanOrEqual(0);
      for (const n of pathNumbers(d)) expect(n).toBeLessThanOrEqual(MARK_BOX);
    }
    expect(MARK_BOX).toBe(BRAND_MARK_W);
  });

  it('a drawing of 21 × 19: three pages of 7, the folds upright, the fold 3 px; flush left, centred upright within half a pixel', () => {
    expect([MARK_PAGE_COUNT, MARK_PAGE_W, MARK_FOLD]).toEqual([3, 7, 3]);
    expect(MARK_PAGES.map((p) => [p.x0, p.x1])).toEqual([
      [0, 7],
      [7, 14],
      [14, 21],
    ]);
    // the top edge zigzags: lit pages rise, the middle one falls, each by the fold
    for (const p of MARK_PAGES) expect(Math.abs(p.y1 - p.y0)).toBe(MARK_FOLD);
    expect(MARK_PAGES.map((p) => p.lit)).toEqual([true, false, true]);
    const sheetX = xs(MARK_SHAPES.sheet);
    const sheetY = ys(MARK_SHAPES.sheet);
    expect([Math.min(...sheetX), Math.max(...sheetX)]).toEqual([0, 21]);
    const top = Math.min(...sheetY);
    const bottom = Math.max(...sheetY);
    expect(bottom - top).toBe(19);
    expect(MARK_PAGE_H + MARK_FOLD).toBe(19);
    expect(Math.abs((top + bottom) / 2 - MARK_BOX / 2)).toBeLessThanOrEqual(0.5);
  });

  it('the band: 4 px high, 6 px below the top edge, across all three pages', () => {
    expect([MARK_BAND_TOP, MARK_BAND_H]).toEqual([6, 4]);
    const sheetTop = Math.min(...ys(MARK_SHAPES.sheet));
    const bandY = ys(MARK_SHAPES.band);
    expect(Math.min(...bandY) - sheetTop).toBe(MARK_BAND_TOP);
    expect([Math.min(...xs(MARK_SHAPES.band)), Math.max(...xs(MARK_SHAPES.band))]).toEqual([0, 21]);
    // a strip of constant height: every corner of the lower edge lies 4 below the one above
    const pts = pathNumbers(MARK_SHAPES.band);
    const n = pts.length / 2;
    for (let i = 0; i < n / 2; i++) expect(pts[2 * (n - 1 - i) + 1] - pts[2 * i + 1]).toBe(MARK_BAND_H);
  });

  it('the brand stays 22 + 9 + 47 = 78 wide', () => {
    expect(BRAND_MARK_W + 9 + WORDMARK_W).toBe(BRAND_TEXT_W);
    expect(BRAND_TEXT_W).toBe(78);
    expect(source('src/ui/app/Brand.tsx')).toMatch(/gap: 9\b/);
  });

  it('Brand.tsx draws these shapes in the tones BRAND_MARK – no own geometry, no accent', () => {
    const brand = source('src/ui/app/Brand.tsx');
    expect(brand).toContain('MARK_SHAPES.sheet');
    expect(brand).toContain('MARK_SHAPES.band');
    expect(brand).toContain('BRAND_MARK[theme.name]');
    expect(brand).not.toMatch(/c\.accent/);
    expect(brand).not.toMatch(/<Rect /);
    // the old grid is gone below src/ and, since r14-ic, from scripts/app-icons.mjs too (see „app pictures“ below)
    expect(source('src/core/layout/brandMark.ts')).not.toMatch(/MARK_FIELDS\s*[:=]/);
  });
});

describe('tones of the mark (ME8, requirements 1 and 11 (a))', () => {
  const icon = source('assets/marke/klein-32.svg');

  it('dark: the lit and the turned-away side are exactly the tones of the light icon in assets/marke/klein-32.svg', () => {
    expect(BRAND_MARK.deep.lit).toBe(gradientTop(icon, 'lit'));
    expect(BRAND_MARK.deep.shade).toBe(gradientTop(icon, 'shade'));
    // a cut edge of 1 px only in the dark
    expect(BRAND_MARK.deep.edge).toBe('#e0a592');
    expect(BRAND_MARK.lite.edge).toBeNull();
  });

  it('light: named exception – both tones darker than in the icon on purpose, reason contrast on the light bar', () => {
    const iconLit = gradientTop(icon, 'lit') as string;
    const iconShade = gradientTop(icon, 'shade') as string;
    // the icon's lit tone would stay below 3.5 on the light bar – that is why the light mark leaves the icon
    expect(contrast(iconLit, PALETTES.lite.bar)).toBeLessThan(3.5);
    expect(contrast(BRAND_MARK.lite.lit, PALETTES.lite.bar)).toBeGreaterThan(contrast(iconLit, PALETTES.lite.bar));
    expect(contrast(BRAND_MARK.lite.shade, PALETTES.lite.bar)).toBeGreaterThan(contrast(iconShade, PALETTES.lite.bar));
    expect([BRAND_MARK.lite.lit, BRAND_MARK.lite.shade]).toEqual(['#bd5641', '#93382a']);
  });

  it('the lit side against the bar ≥ 3.5:1 (light 4.11, dark 3.69)', () => {
    expect(contrast(BRAND_MARK.lite.lit, PALETTES.lite.bar)).toBeCloseTo(4.11, 2);
    expect(contrast(BRAND_MARK.deep.lit, PALETTES.deep.bar)).toBeCloseTo(3.69, 2);
    for (const t of ['lite', 'deep'] as const) expect(contrast(BRAND_MARK[t].lit, PALETTES[t].bar)).toBeGreaterThanOrEqual(3.5);
  });

  it('the mark no longer hangs on the accent', () => {
    for (const t of ['lite', 'deep'] as const) {
      expect(Object.values(BRAND_MARK[t])).not.toContain(PALETTES[t].accent);
      expect(Object.values(BRAND_MARK[t])).not.toContain(PALETTES[t].accentContrast);
    }
  });
});

describe('web pictures from assets/marke (ME9, requirement 3)', () => {
  it('every web picture comes from a template in assets/marke', () => {
    for (const i of WEB_ICONS as { from: string }[]) expect(template(i.from)).toMatch(/^<svg /);
    expect((WEB_ICONS as { file: string }[]).map((i) => i.file).sort()).toEqual(
      ['apple-touch-icon-180.png', 'favicon-16.png', 'favicon-32.png', 'favicon.png', 'favicon.svg', 'icon-1024.png', 'icon-512.png'].sort(),
    );
    expect(sized(template('favicon.svg'), 32)).toContain('width="32" height="32"');
  });

  it('the files: favicon.svg is the template, the PNGs have their sizes, assets/images/favicon.png under its name', () => {
    expect(source('public/icons/favicon.svg')).toBe(template('favicon.svg'));
    const sizes: [string, number][] = [
      ['public/icons/favicon-32.png', 32],
      ['public/icons/favicon-16.png', 16],
      ['public/icons/apple-touch-icon-180.png', 180],
      ['public/icons/icon-512.png', 512],
      ['public/icons/icon-1024.png', 1024],
      ['assets/images/favicon.png', 32],
    ];
    for (const [file, px] of sizes) expect(pngSize(file), file).toEqual([px, px]);
  });

  it('public/index.html links the SVG first, then PNG 32 and 16, then the apple-touch-icon 180', () => {
    const links = [...source('public/index.html').matchAll(/<link rel="(icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(links).toEqual(['icon /icons/favicon.svg', 'icon /icons/favicon-32.png', 'icon /icons/favicon-16.png', 'apple-touch-icon /icons/apple-touch-icon-180.png']);
  });

  it('the manifest: 512 and 1024, 512 also maskable – the sheet of color.svg lies inside the safe circle (radius 40 %)', () => {
    const manifest = JSON.parse(source('public/manifest.json')) as { icons: { src: string; sizes: string; purpose: string }[] };
    expect(manifest.icons.map((i) => `${i.src} ${i.sizes} ${i.purpose}`)).toEqual(['/icons/icon-512.png 512x512 any', '/icons/icon-1024.png 1024x1024 any', '/icons/icon-512.png 512x512 maskable']);
    const color = template('color.svg');
    const sheet = [...color.matchAll(/<path d="([^"]+)" fill="url\(#(?:lit|shade)\)"/g)].map((m) => m[1]);
    expect(sheet.length).toBeGreaterThanOrEqual(5);
    const pts = sheet.flatMap((d) => {
      const n = pathNumbers(d);
      return n.filter((_, i) => i % 2 === 0).map((x, i) => [x, n[2 * i + 1]]);
    });
    const far = Math.max(...pts.map(([x, y]) => Math.hypot(x - 512, y - 512)));
    expect(far).toBeLessThanOrEqual(0.4 * 1024);
  });
});

describe('app pictures from assets/marke (r14-ic, ME9; Robin N216, N277, N319)', () => {
  type AppIcon = { from: string; file: string; size: number; transparent: boolean };
  const app = APP_ICONS as AppIcon[];
  const png = (file: string) => readPng(bytes(`assets/images/${file}`));
  /** The farthest pixel with at least `alpha` from the centre, as a share of the width. */
  const reach = (file: string, alpha: number) => {
    const { width, height, data } = png(file);
    let far = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) if (data[4 * (y * width + x) + 3] >= alpha) far = Math.max(far, Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2));
    return far / width;
  };

  it('requirement 1: every app picture comes from a template; the script keeps no geometry and no colour of its own', () => {
    for (const i of app) expect(template(i.from), i.from).toMatch(/^<svg /);
    const script = source('scripts/app-icons.mjs');
    // the old mark V2 „Lichtband“: its fields, its corner and its colours (#b4552d, #e28a5d, #2b1409) are gone
    expect(script).not.toMatch(/#[0-9a-f]{6}\b/i);
    expect(script).not.toMatch(/<(rect|path)\b|FIELDS|ACCENT_/);
    for (const file of ['scripts/app-icons.mjs', 'app.json', 'public/index.html', 'public/manifest.json']) expect(source(file).toLowerCase(), file).not.toContain('b4552d');
  });

  it('requirement 2 and 5 (a): the pictures under their names, size and transparency as in EINBAU.md', () => {
    expect(app.map((i) => [i.file, i.from, i.size, i.transparent])).toEqual([
      ['icon.png', 'color.svg', 1024, false],
      ['icon-dark.png', 'dark.svg', 1024, false],
      ['icon-tinted.png', 'tinted.svg', 1024, false],
      ['android-icon-foreground.png', 'android-foreground.svg', 432, true],
      ['android-icon-background.png', 'android-background.svg', 432, false],
      ['android-icon-monochrome.png', 'android-monochrome.svg', 432, true],
      ['splash-icon.png', 'splash.svg', 512, true],
    ]);
    for (const i of app) {
      const p = png(i.file);
      expect([p.width, p.height], i.file).toEqual([i.size, i.size]);
      // colour type 2 = RGB without an alpha channel, 6 = RGBA
      expect(p.colorType, i.file).toBe(i.transparent ? 6 : 2);
    }
    // the transparent ones really are transparent at the edge (the corner pixel), the others fill the square
    for (const i of app.filter((a) => a.transparent)) expect(png(i.file).data[3], i.file).toBe(0);
  });

  it('requirement 5 (b): icon.png has no transparency; the Android foreground lies wholly in the safe zone', () => {
    const icon = png('icon.png');
    expect(icon.colorType).toBe(2);
    expect(icon.data.filter((_, i) => i % 4 === 3).every((a) => a === 255)).toBe(true);
    for (const file of ['android-icon-foreground.png', 'android-icon-monochrome.png']) {
      // every visible pixel inside the circle of 66 % of the width (the order's measure) …
      expect(reach(file, 1), file).toBeLessThanOrEqual(0.33);
      // … and the sheet itself (at least half opaque) even inside Android's own safe zone, the circle of 66 of 108 dp; only the
      // faint floor shadow of the foreground (under 10 % opaque) reaches beyond it
      expect(reach(file, 128), file).toBeLessThanOrEqual(33 / 108);
    }
  });

  it('requirement 3: app.json – ios.icon light, dark, tinted; Android ground the paper tone; start picture 120 wide', () => {
    const { expo } = JSON.parse(source('app.json')) as {
      expo: {
        icon: string;
        ios: { icon: Record<string, string> };
        android: { adaptiveIcon: Record<string, string> };
        plugins: (string | [string, Record<string, unknown>])[];
      };
    };
    const at = (file: string) => `./assets/images/${file}`;
    expect(expo.icon).toBe(at('icon.png'));
    expect(expo.ios.icon).toEqual({ light: at('icon.png'), dark: at('icon-dark.png'), tinted: at('icon-tinted.png') });
    const { backgroundColor, ...images } = expo.android.adaptiveIcon;
    expect(images).toEqual({ foregroundImage: at('android-icon-foreground.png'), backgroundImage: at('android-icon-background.png'), monochromeImage: at('android-icon-monochrome.png') });
    // the ground behind the foreground is the paper of android-background.svg (the middle of its gradient, ± 2 per channel)
    expect(backgroundColor).toBe('#F7F2EA');
    const stops = [...template('android-background.svg').matchAll(/stop-color="#([0-9A-Fa-f]{6})"/g)].map((m) => m[1]);
    const rgb = (hex: string) => [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const middle = rgb(stops[0]).map((c, k) => (c + rgb(stops[1])[k]) / 2);
    rgb(backgroundColor.slice(1)).forEach((c, k) => expect(Math.abs(c - middle[k])).toBeLessThanOrEqual(2));
    const splash = expo.plugins.find((p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === 'expo-splash-screen')?.[1];
    expect(splash).toEqual({ backgroundColor: '#f4f2ef', image: at('splash-icon.png'), imageWidth: 120, dark: { backgroundColor: '#1e1c17' } });
    // every picture app.json names is one the script writes
    const named = [expo.icon, ...Object.values(expo.ios.icon), ...Object.values(images), splash?.image];
    for (const p of named) expect(app.map((i) => at(i.file)), String(p)).toContain(p);
  });

  it('the render noise: a picture equals itself, two different pictures are not the same; the noise stays small', () => {
    expect(RENDER_NOISE).toEqual({ share: 0.001, step: 1 });
    expect(sameRender(bytes('assets/images/icon.png'), bytes('assets/images/icon.png'))).toBe(true);
    expect(sameRender(bytes('assets/images/icon.png'), bytes('assets/images/icon-dark.png'))).toBe(false);
    expect(sameRender(bytes('public/icons/icon-512.png'), bytes('assets/images/splash-icon.png'))).toBe(false);
  });
});
