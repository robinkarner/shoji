// Text with soft hyphens in specs (r13-si1): a view draws a word that does not fit its line alone with U+00AD in it
// („Nach­mit­tags­schicht“), so getByText('Nachmittagsschicht', { exact: true }) no longer finds it. These helpers find the
// text the user reads – soft hyphens anywhere between its characters – without loosening anything else (the same characters,
// in order, exactly; L-78: specs follow the new drawing, they are not softened).

import type { Locator, Page } from '@playwright/test';

const SOFT_HYPHEN = '­';

/** r14-ak (R14-AL2-B8): where the calendar's bar may break a column's name after „/“ – drawn, never stored. */
const ZERO_WIDTH_SPACE = '​';

/**
 * A regular expression for `text` that allows a soft hyphen (or a zero-width space) between any two characters – exact (as
 * getByText's exact, the default) or contained (as toContainText).
 */
export function shownTextPattern(text: string, exact = true): RegExp {
  const chars = Array.from(text).map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const body = chars.join(`[${SOFT_HYPHEN}${ZERO_WIDTH_SPACE}]?`);
  return new RegExp(exact ? `^\\s*${body}\\s*$` : body, 'u');
}

/** The element whose text is `text` as drawn (soft hyphens allowed), like getByText(text, { exact: true }). */
export function byShownText(scope: Page | Locator, text: string): Locator {
  return scope.getByText(shownTextPattern(text));
}

/** The text without soft hyphens and zero-width spaces (what the user reads, what the store holds). */
export function plainText(text: string): string {
  return text.split(SOFT_HYPHEN).join('').split(ZERO_WIDTH_SPACE).join('');
}

export interface LineBreakCheck {
  /** The lines as drawn (soft hyphens left out, a hyphen where a line ends at one). */
  lines: string[];
  /** Line ends inside a word without a soft hyphen or a dash there („Augenarz|t“). */
  hardBreaks: string[];
}

/**
 * In the page: the lines of a text element read from its characters' rects (Range.getClientRects), and every line end that falls
 * between two letters without a soft hyphen or a dash. A soft hyphen at a line's end is drawn as a hyphen („Nach‐|mittags“).
 * `visibleOnly` (R13-SI1-B2): only the lines the element shows – characters laid out below its box (a line clamp with „…“ hides
 * them) are left out.
 */
export function readLineBreaks(el: Element, visibleOnly = false): LineBreakCheck {
  const bottom = el.getBoundingClientRect().bottom;
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) nodes.push(n);
  const chars: { ch: string; top: number; height: number }[] = [];
  for (const n of nodes) {
    for (let i = 0; i < n.data.length; i++) {
      const range = document.createRange();
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      // the last rect: a character after a break at a soft hyphen also has one at the end of the line before (as wide as the hyphen)
      let r: DOMRect | null = null;
      for (const x of Array.from(range.getClientRects())) if (x.height > 0) r = x;
      const hidden = visibleOnly && r !== null && r.top + r.height / 2 > bottom;
      chars.push({ ch: n.data[i], top: r && r.height > 0 && !hidden ? r.top : Number.NaN, height: r ? r.height : 0 });
    }
  }
  const lines: string[] = [''];
  const hardBreaks: string[] = [];
  let lastTop = Number.NaN;
  let prev = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (Number.isNaN(c.top)) {
      prev = c.ch;
      continue;
    }
    const isSpace = /\s/.test(c.ch);
    if (!isSpace && !Number.isNaN(lastTop) && Math.abs(c.top - lastTop) > c.height / 2) {
      const end = lines[lines.length - 1];
      if (/[\p{L}\p{N}]/u.test(c.ch) && /[\p{L}\p{N}]/u.test(prev)) hardBreaks.push(`${end}|${c.ch}`);
      lines.push('');
    }
    if (c.ch === '­') {
      // a soft hyphen draws only at a line's end: the next visible character stands on the next line
      const next = chars.slice(i + 1).find((x) => !Number.isNaN(x.top) && x.ch !== '­');
      if (next && Math.abs(next.top - c.top) > c.height / 2) lines[lines.length - 1] += '‐';
      prev = '-';
      continue;
    }
    if (!isSpace) lastTop = c.top;
    lines[lines.length - 1] += c.ch;
    prev = c.ch;
  }
  return { lines: lines.map((l) => l.trim()).filter(Boolean), hardBreaks };
}
