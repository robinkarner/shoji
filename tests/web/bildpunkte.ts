// Picture points of a screenshot, read in the page (R13-GK2-B6, R13-GK3-B5): what a computed style cannot tell – whether a ring is
// seen over a filled face, whether a shadow changes a bar's tone – is checked on the pixels Playwright took. The PNG is decoded by
// the browser itself (an <img> drawn into a canvas): no image library in the specs.

import type { Page } from '@playwright/test';

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, row by row. */
  data: number[];
}

/** Decodes a screenshot (PNG) in the page. */
export async function pixelsOf(page: Page, png: Buffer): Promise<Pixels> {
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const g = canvas.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { width: canvas.width, height: canvas.height, data: Array.from(g.getImageData(0, 0, canvas.width, canvas.height).data) };
  }, `data:image/png;base64,${png.toString('base64')}`);
}

/** The colour at (x, y) as [r, g, b]. */
export function pixelAt(p: Pixels, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * p.width + Math.round(x)) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2]];
}

/** Largest channel difference of two colours. */
export function colourDistance(a: readonly number[], b: readonly number[]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

/** `rgb(r, g, b)` (a computed colour) as [r, g, b]. */
export function rgbOf(css: string): [number, number, number] {
  const m = css.match(/\d+(\.\d+)?/g) ?? [];
  return [Number(m[0] ?? 0), Number(m[1] ?? 0), Number(m[2] ?? 0)];
}

/** How many pixels of two equally large pictures differ, and by how much at most (largest channel difference). */
export function pixelDiff(a: Pixels, b: Pixels): { count: number; max: number } {
  if (a.width !== b.width || a.height !== b.height) return { count: Infinity, max: 255 };
  let count = 0;
  let max = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (d > 0) count++;
    if (d > max) max = d;
  }
  return { count, max };
}
