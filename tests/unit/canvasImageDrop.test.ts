// Pictures onto the pinboard (r13-g15, Auftrag runde13-gestaltung Paket G15 „Vitest: Reihe um den Punkt (1 und 3 Bilder, Bilder
// schmaler als 320, Raster), Mitte der freien Fläche neben einer Leiste links und rechts, imageCardWidth im Kern, Erkennung nach
// G15-E6, fromWebPage“): the row about a point (G15-E1), the card size from a decoded picture (G15-E2, the same as from its stored
// size), the free area beside the panel, the drags the window guard takes (G15-E4) and those out of a web page (G15-E5), pasted
// file names (G15-E6). Property tests with fast-check, a fixed seed.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CARD_SIZES, IMAGE_CARD_GAP, imageAspect, imageCardHeight, imageCardSize, imageCardWidth } from '../../src/core/canvas/autoSize';
import { CANVAS_GRID } from '../../src/core/canvas/cardRules';
import {
  carriesFiles,
  freeAreaCentre,
  fromWebPage,
  guardsDrag,
  imageRow,
  isImageFileName,
  namesImageFile,
  newImageCardSize,
  TAKE_WEB_PAGE_FILES,
  takesDroppedFiles,
} from '../../src/core/canvas/imageDrop';
import { storedSize } from '../../src/core/media/imageRules';

const opts = (n = 300) => ({ numRuns: n, seed: 20261105 });
const onGrid = (v: number) => Math.abs(v % CANVAS_GRID) === 0;

describe('r13-g15: image card size in the core', () => {
  it('imageCardWidth: the default 320, a smaller picture at its own width on the grid, never below 96', () => {
    expect(imageCardWidth(undefined)).toBe(320);
    expect(imageCardWidth(4000)).toBe(320);
    expect(imageCardWidth(320)).toBe(320);
    expect(imageCardWidth(200)).toBe(200);
    expect(imageCardWidth(203)).toBe(200);
    expect(imageCardWidth(205)).toBe(208);
    expect(imageCardWidth(40)).toBe(CARD_SIZES.image.minWidth);
  });

  it('imageCardSize: width by imageCardWidth, height from the aspect; without a size 320 × 240', () => {
    expect(imageCardSize(undefined)).toEqual({ width: 320, height: 240 });
    expect(imageCardSize({ width: 2048, height: 1536 })).toEqual({ width: 320, height: 240 });
    expect(imageCardSize({ width: 2048, height: 1024 })).toEqual({ width: 320, height: 160 });
    expect(imageCardSize({ width: 150, height: 300 })).toEqual({ width: 152, height: 304 });
  });

  it('a decoded picture gives the card its stored picture will have (placeholder and card agree)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12_000 }), fc.integer({ min: 1, max: 12_000 }), (width, height) => {
        const stored = storedSize({ width, height });
        const card = newImageCardSize({ width, height });
        expect(card).toEqual(imageCardSize(stored));
        expect(card.height).toBe(imageCardHeight(card.width, imageAspect(stored)));
      }),
      opts(),
    );
    // a tall narrow photo: its stored width (41 px) decides, not the file's (100 px)
    expect(newImageCardSize({ width: 100, height: 5000 }).width).toBe(imageCardWidth(storedSize({ width: 100, height: 5000 }).width));
    expect(newImageCardSize(undefined)).toEqual({ width: 320, height: 240 });
  });
});

describe('r13-g15: the row about a point (G15-E1)', () => {
  it('one picture: its middle at the point (within half the grid), its corner on the grid', () => {
    const [r] = imageRow({ x: 1000, y: 500 }, [{ width: 320, height: 240 }]);
    expect(r).toEqual({ x: 840, y: 384, width: 320, height: 240 });
    fc.assert(
      fc.property(fc.double({ min: -5000, max: 5000, noNaN: true }), fc.double({ min: -5000, max: 5000, noNaN: true }), fc.integer({ min: 12, max: 160 }), fc.integer({ min: 32, max: 1200 }), (x, y, w8, h) => {
        const width = w8 * 8;
        const [rect] = imageRow({ x, y }, [{ width, height: h }]);
        expect(onGrid(rect.x) && onGrid(rect.y)).toBe(true);
        expect(Math.abs(rect.x + width / 2 - x)).toBeLessThanOrEqual(CANVAS_GRID / 2);
        expect(Math.abs(rect.y + h / 2 - y)).toBeLessThanOrEqual(CANVAS_GRID / 2);
      }),
      opts(),
    );
  });

  it('three pictures of different aspects: side by side 24 apart, tops aligned, the row mid at the point', () => {
    const sizes = [newImageCardSize({ width: 4000, height: 3000 }), newImageCardSize({ width: 1200, height: 1800 }), newImageCardSize({ width: 3000, height: 1000 })];
    expect(sizes).toEqual([
      { width: 320, height: 240 },
      { width: 320, height: 480 },
      { width: 320, height: 107 },
    ]);
    const row = imageRow({ x: 0, y: 0 }, sizes);
    expect(row.map((r) => r.x)).toEqual([-504, -160, 184]);
    expect(new Set(row.map((r) => r.y))).toEqual(new Set([-240]));
    for (let i = 1; i < row.length; i++) expect(row[i].x - (row[i - 1].x + row[i - 1].width)).toBe(IMAGE_CARD_GAP);
    const left = row[0].x;
    const right = row[2].x + row[2].width;
    expect((left + right) / 2).toBe(0);
  });

  it('pictures narrower than 320 and any row: every corner on the grid, gaps of 24, middle within half the grid', () => {
    const size = fc.record({ width: fc.integer({ min: 1, max: 4000 }), height: fc.integer({ min: 1, max: 4000 }) }).map((s) => newImageCardSize(s));
    fc.assert(
      fc.property(fc.array(size, { minLength: 1, maxLength: 6 }), fc.double({ min: -3000, max: 3000, noNaN: true }), fc.double({ min: -3000, max: 3000, noNaN: true }), (sizes, x, y) => {
        const row = imageRow({ x, y }, sizes);
        expect(row).toHaveLength(sizes.length);
        row.forEach((r, i) => {
          expect(onGrid(r.x) && onGrid(r.y)).toBe(true);
          expect(r.width).toBe(sizes[i].width);
          expect(r.y).toBe(row[0].y);
          if (i > 0) expect(r.x - (row[i - 1].x + row[i - 1].width)).toBe(IMAGE_CARD_GAP);
        });
        const mid = (row[0].x + row[row.length - 1].x + row[row.length - 1].width) / 2;
        expect(Math.abs(mid - x)).toBeLessThanOrEqual(CANVAS_GRID / 2);
        const tallest = Math.max(...sizes.map((s) => s.height));
        expect(Math.abs(row[0].y + tallest / 2 - y)).toBeLessThanOrEqual(CANVAS_GRID / 2);
      }),
      opts(),
    );
    expect(imageRow({ x: 0, y: 0 }, [])).toEqual([]);
  });
});

describe('r13-g15: the middle of the free area beside the panel', () => {
  const size = { width: 1440, height: 836 };
  it('without a panel the middle of the view', () => {
    expect(freeAreaCentre(size, undefined)).toEqual({ x: 720, y: 418 });
  });
  it('a panel on the right (since r13-g7): the middle left of its inner edge', () => {
    expect(freeAreaCentre(size, { edge: 'right', inner: 1094 })).toEqual({ x: 547, y: 418 });
  });
  it('a panel on the left: the middle right of its inner edge', () => {
    expect(freeAreaCentre(size, { edge: 'left', inner: 346 })).toEqual({ x: 893, y: 418 });
  });
  it('a panel without room beside it counts as none', () => {
    expect(freeAreaCentre(size, { edge: 'right', inner: 0 })).toEqual({ x: 720, y: 418 });
    expect(freeAreaCentre(size, { edge: 'left', inner: 1440 })).toEqual({ x: 720, y: 418 });
  });
});

describe('r13-g15: drags (G15-E4, G15-E5)', () => {
  const explorer = ['Files'];
  const webPage = ['Files', 'text/uri-list', 'text/html'];
  const link = ['text/uri-list', 'text/plain'];
  it('fromWebPage: a file with an address or HTML comes from a web page, a file alone from the explorer', () => {
    expect(fromWebPage(webPage)).toBe(true);
    expect(fromWebPage(['Files', 'text/uri-list'])).toBe(true);
    expect(fromWebPage(['Files', 'text/html'])).toBe(true);
    expect(fromWebPage(explorer)).toBe(false);
    expect(fromWebPage(link)).toBe(false);
    expect(fromWebPage(['text/uri-list', 'text/html'])).toBe(false);
  });
  it('the surface takes files – from a web page too while TAKE_WEB_PAGE_FILES – never a bare link', () => {
    expect(TAKE_WEB_PAGE_FILES).toBe(true);
    expect(takesDroppedFiles(explorer)).toBe(true);
    expect(takesDroppedFiles(webPage)).toBe(TAKE_WEB_PAGE_FILES);
    expect(takesDroppedFiles(link)).toBe(false);
    expect(takesDroppedFiles([])).toBe(false);
    expect(carriesFiles(['text/plain', 'Files'])).toBe(true);
  });
  it('the window guard: files everywhere, links and text only outside fields', () => {
    expect(guardsDrag(explorer, false)).toBe(true);
    expect(guardsDrag(explorer, true)).toBe(true);
    expect(guardsDrag(webPage, true)).toBe(true);
    expect(guardsDrag(link, false)).toBe(true);
    expect(guardsDrag(link, true)).toBe(false);
    expect(guardsDrag(['text/plain'], true)).toBe(false);
    expect(guardsDrag(['text/plain'], false)).toBe(true);
  });
});

describe('r13-g15: a pasted name or path of a picture file (G15-E6)', () => {
  it('one line ending like a picture: a name, a Windows path, a quoted path („Als Pfad kopieren“), a POSIX path, a file address', () => {
    for (const text of ['Foto.jpg', 'C:\\Users\\x\\Bilder\\Foto.jpg', '"C:\\Users\\x\\Bilder\\Urlaub 2026.JPEG"', '/home/x/Bild.png', 'scan.webp', 'IMG_0042.HEIC', 'a.gif', 'b.bmp', '  Foto.jpeg  \n', 'file:///C:/Bilder/x.png']) {
      expect(namesImageFile(text), text).toBe(true);
    }
  });
  it('anything else stays a note: other endings, several lines, a web address, a bare ending, empty', () => {
    for (const text of ['Einkauf', 'Notiz.txt', 'Foto.jpg\nZweite Zeile', 'https://example.com/bild.png', '.jpg', 'Foto.jpg.', '', '   ', undefined, `${'x'.repeat(1100)}.jpg`]) {
      expect(namesImageFile(text), String(text)).toBe(false);
    }
  });
  it('isImageFileName: the endings of picture files, case-insensitive, with a stem', () => {
    expect(['a.jpg', 'B.JPG', 'c.heif', 'd.avif', 'e.webp'].every(isImageFileName)).toBe(true);
    expect(['a.pdf', 'jpg', '.png', '', undefined].some((n) => isImageFileName(n))).toBe(false);
  });
});
