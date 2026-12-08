// Measuring helper for the second line of elements (r14-zz, Auftrag runde14-1.1-marke-1 Paket ZZ; KE14, KE15): what a person would call
// half a sign or half a time. `lineFindings` looks at every drawn element in `scope` (its face carries `data-shade`: board and phone
// card, calendar block, tray chip) and at a routine's rows over its card, and lists
// - a day or a clock time with „…“ in its text, ended by the browser with „…“ (text-overflow), or cut by a box that hides its overflow;
// - a clock time in a calendar block that is neither „10:00“ nor „10:00–11:00“;
// - a range's name below a title in the hour view's row „TAG“ that does not stand whole („Nachmitt…“, R14-ZZ-G2);
// - a sign (svg) in an element that is cut by such a box or ends less than 4 px before the element's right edge.
// A part that a wrapping box hides as a whole (its line lies below the box) is not drawn, so it is no finding.
// It reads the page as it stands (Range.getClientRects against the boxes of the ancestors up to the element) and changes nothing.

import type { Page } from '@playwright/test';

/** Least distance between a sign and its element's right edge, px (KE14). */
export const SIGN_AIR = 4;

export interface LineReport {
  findings: string[];
  /** Counted, so a run that saw nothing is no pass: elements, texts with a day or a time, signs. */
  elements: number;
  texts: number;
  signs: number;
  /** The second lines as they read (for annotations). */
  lines: string[];
  /** The range names below a title in the hour view's row „TAG“ (R14-ZZ-G2: whole or not at all). */
  ranges: string[];
}

export async function lineReport(page: Page, scope: string): Promise<LineReport> {
  return page.evaluate(
    ({ scope: sel, air }) => {
      const DAY_OR_TIME = /\d{2}:\d{2}|^(Mo|Di|Mi|Do|Fr|Sa|So|heute|morgen|seit |nächster)(\b|\s|$)/;
      const TIME = /^\d{2}:\d{2}(–\d{2}:\d{2})?$/;
      const out = { findings: [] as string[], elements: 0, texts: 0, signs: 0, lines: [] as string[], ranges: [] as string[] };
      const W = window.innerWidth;
      const H = window.innerHeight;
      const onScreen = (r: DOMRect) => r.width > 0.5 && r.height > 0.5 && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H;
      const shown = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      /** The boxes around `from` up to `root` that hide their overflow. */
      const clips = (from: Element | null, root: Element) => {
        const boxes: DOMRect[] = [];
        for (let el = from; el; el = el.parentElement) {
          const s = getComputedStyle(el);
          if (s.overflowX === 'hidden' || s.overflowX === 'clip') boxes.push(el.getBoundingClientRect());
          if (el === root) break;
        }
        return boxes;
      };
      const roots = [...document.querySelectorAll<HTMLElement>(`${sel} [data-shade], ${sel} [data-routinetoday], ${sel} [data-routinedays]`)].filter((el) => onScreen(el.getBoundingClientRect()) && shown(el));
      for (const root of roots) {
        const face = root.hasAttribute('data-shade');
        const box = root.getBoundingClientRect();
        const name = (root.closest('[data-itemid]')?.getAttribute('aria-label') ?? root.getAttribute('aria-label') ?? root.textContent ?? '').slice(0, 60);
        if (face) out.elements++;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const line: string[] = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = (n.textContent ?? '').replace(/ /g, ' ').trim();
          const host = n.parentElement;
          if (!text || !host || host.closest('[data-cardtitle]') || !DAY_OR_TIME.test(text)) continue;
          const inBlock = !!host.closest('[data-blocktime]');
          // a block's title is no second line (it may say „Mo“ or hold a time); its time carries the mark
          if (face && root.hasAttribute('data-calhover') && !inBlock) continue;
          if (!shown(host)) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const r = range.getBoundingClientRect();
          if (!onScreen(r)) continue;
          const boxes = clips(host, root);
          if (boxes.some((b) => r.top >= b.bottom - 1 || r.bottom <= b.top + 1)) continue;
          out.texts++;
          line.push(text);
          const what = `„${text}“ in „${name}“`;
          if (text.includes('…')) out.findings.push(`${what}: „…“ im Text`);
          if (inBlock && !TIME.test(text)) out.findings.push(`${what}: keine ganze Uhrzeit`);
          const cut = boxes.reduce((most, b) => Math.max(most, r.right - b.right, b.left - r.left), 0);
          if (cut > 0.6) out.findings.push(`${what}: um ${cut.toFixed(1)} px abgeschnitten`);
          const style = getComputedStyle(host);
          if (style.textOverflow === 'ellipsis' && host.scrollWidth > host.clientWidth + 0.5 && host.clientWidth > 0) out.findings.push(`${what}: endet mit „…“`);
        }
        if (line.length > 0) out.lines.push(line.join(''));
        for (const range of root.querySelectorAll<HTMLElement>('[data-blockmeta]')) {
          if (!shown(range) || !onScreen(range.getBoundingClientRect())) continue;
          out.ranges.push(range.textContent ?? '');
          if (range.scrollWidth > range.clientWidth + 0.5) out.findings.push(`Zeitbereich „${range.textContent}“ in „${name}“: nicht ganz`);
          if (range.getBoundingClientRect().right > box.right - air + 0.6) out.findings.push(`Zeitbereich „${range.textContent}“ in „${name}“: über dem Rand`);
        }
        if (!face) continue;
        for (const svg of root.querySelectorAll('svg')) {
          const r = svg.getBoundingClientRect();
          if (!onScreen(r) || !shown(svg)) continue;
          const boxes = clips(svg.parentElement, root);
          if (boxes.some((b) => r.top >= b.bottom - 1 || r.bottom <= b.top + 1)) continue;
          out.signs++;
          const what = `Zeichen (${svg.parentElement?.closest('[data-notesign], [data-docclip], [data-label], [data-blockrepeat]') ? 'Notiz, Dokument, Kategorie oder Wiederholung' : 'anderes'}) in „${name}“`;
          const cut = boxes.reduce((most, b) => Math.max(most, r.right - b.right), 0);
          if (cut > 0.6) out.findings.push(`${what}: um ${cut.toFixed(1)} px abgeschnitten`);
          if (r.right > box.right - air + 0.6) out.findings.push(`${what}: ${(box.right - r.right).toFixed(1)} px vor dem rechten Rand`);
        }
      }
      return out;
    },
    { scope, air: SIGN_AIR },
  );
}
