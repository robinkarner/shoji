// Design guards (N187, R9/R11; docs/runde13/n187/SPEZ.md §8.2; GEMEINSAM „Gestaltung“): four checks that measure what Robin saw
// and no agent picture could show – Playwright starts Chrome with --hide-scrollbars (L-94), so these never judge from pictures:
//
//   await expectNoStrayScroll(page, { allow });   // no field and no small box that scrolls (scrollHeight − clientHeight ≥ 1 or the
//                                                 // same sideways), no box that draws a bar, unless it carries data-scrollarea
//   await expectBarUniform(topBar(page), { allow }); // a bar: one centre line (± 0.5 px), at most two heights, radii from RADIUS
//                                                 // or half the height, font sizes from TYPE, nothing below its hairline, no overflow
//   await expectSwitchesUniform(page, { allow }); // every Segmented of a row as tall and set alike; dark: chosen lighter than its track
//   await expectApart(a, b);                      // two boxes overlap by at most 0.5 px
//   await expectRowsUniform(page, { allow });     // r14-gf12: every row of 3+ controls of one parent is of one height (± 0.5)
//   await expectNoOverflow(page, { allow });      // r14-gf12: nothing over the content edge of the details panel, the detail
//                                                 // card, the calendar's tray, a menu or a KW cell; a menu row's name never cut
//
// Each reports the measured values in its failure and as an annotation of the test („waechter“), so a reviewer reads the numbers
// without running it again. An exception is one entry of `allow` with its reason (and the finding's key where it is a finding
// for another package) – never a silent one; an entry that matched nothing is reported as „ungenutzt“.
//
// Fields are always checked, also inside a scroll area: data-scrollarea exempts only the element that carries it. A data-scrollarea
// on the board's scroll box must never hide its cards' title fields (R9 sits inside it). A field that grows and scrolls only at its
// max height carries data-growfield (R13-GK1-B6) – checked like every field, admitted by `allow` only at that height.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';

/**
 * One exception: elements that match `selector` (or lie inside it); `nurFokus` only while the element has the focus;
 * `nurBeiHoechsthoehe` (R13-GK1-B6) only while the element stands at its CSS max height (a growing field that scrolls only there –
 * without a max height never).
 */
export interface ScrollAllow {
  selector: string;
  grund: string;
  /** The finding's key where another package fixes it (e.g. R13-GK1-B1 for GK3). */
  befund?: string;
  nurFokus?: boolean;
  nurBeiHoechsthoehe?: boolean;
}

/** One finding of expectNoStrayScroll (in the page, then reported). */
export interface ScrollFinding {
  text: string;
  allowedBy: number;
}

/** RADIUS and TYPE read from src/ui/theme/tokens.ts (the file imports react-native, so it cannot be imported here). */
function tokenValues(name: 'RADIUS' | 'TYPE'): number[] {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const block = src.match(new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\} as const`));
  if (!block) throw new Error(`${name} not found in tokens.ts`);
  const body = block[1].replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  // ≥ 2: RADIUS.part is 2 (r14-kz, E39; r14-fm1); the bound only keeps TYPE's line factor (inputLineHeight 1.62) out. Since r14-fm2
  // RADIUS has only the numbers of form language B (8, 6, 12, 4, 2) – 11 and 14 are gone with `panel` and the old `fab`
  return [...body.matchAll(/\b\w+:\s*([\d.]+)/g)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n >= 2);
}
export const RADII = tokenValues('RADIUS');
export const FONT_SIZES = tokenValues('TYPE');

function note(type: string, description: string): void {
  try {
    test.info().annotations.push({ type, description });
  } catch {
    // outside a test (the picture sheet): nothing to annotate
  }
}

/**
 * The stray scrolls under `root` (in the page): candidates are visible textareas and text inputs and every element with
 * overflow-x or -y auto or scroll. A field counts when its content overflows by ≥ 1 px; a box when it draws a bar (offset minus
 * client minus borders) or overflows while smaller than 160 px in one direction. data-scrollarea on the element itself exempts it.
 */
export async function findStrayScroll(root: Page | Locator, allow: readonly ScrollAllow[] = []): Promise<ScrollFinding[]> {
  const scope = 'evaluate' in root && 'goto' in root ? (root as Page).locator('body') : (root as Locator);
  return scope.evaluate((base: Element, rules: ScrollAllow[]) => {
    const TEXT_INPUT = /^(text|search|email|url|tel|password|number|)$/;
    const px = (v: string) => parseFloat(v) || 0;
    const out: ScrollFinding[] = [];
    const all = [base, ...base.querySelectorAll('*')];
    for (const node of all) {
      if (!(node instanceof HTMLElement)) continue;
      const el = node;
      const field = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUT.test(el.type));
      const cs = getComputedStyle(el);
      const scrolls = /auto|scroll/.test(cs.overflowY) || /auto|scroll/.test(cs.overflowX);
      if (!field && !scrolls) continue;
      if (el.hasAttribute('data-scrollarea')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const dy = el.scrollHeight - el.clientHeight;
      const dx = el.scrollWidth - el.clientWidth;
      const over = dy >= 1 || dx >= 1;
      const barY = el.offsetWidth - el.clientWidth - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
      const barX = el.offsetHeight - el.clientHeight - px(cs.borderTopWidth) - px(cs.borderBottomWidth);
      const bar = !field && (barY > 0.5 || barX > 0.5);
      const small = r.width < 160 || r.height < 160;
      // a one-line field at rest that ends its text in „…“ cuts it on purpose and says so (SPEZ §8.3: column names without the
      // focus); with the focus its text scrolls, which only `allow` with nurFokus admits
      const ellipsis = el instanceof HTMLInputElement && cs.textOverflow === 'ellipsis' && el !== document.activeElement && dy < 1;
      const finding = field ? over && !ellipsis : bar || (over && small);
      if (!finding) continue;
      const max = parseFloat(cs.maxHeight);
      const atMax = Number.isFinite(max) && el.offsetHeight >= max - 0.5;
      const allowedBy = rules.findIndex(
        (a) => (el.matches(a.selector) || !!el.closest(a.selector)) && (!a.nurFokus || el === document.activeElement || el.contains(document.activeElement)) && (!a.nurBeiHoechsthoehe || atMax),
      );
      const label = el.getAttribute('aria-label') ?? (field ? (el as HTMLInputElement).value : el.textContent) ?? '';
      const what = field ? 'Feld' : bar ? 'Balken' : 'Überlauf';
      out.push({
        text: `${el.tagName.toLowerCase()} „${label.replace(/\s+/g, ' ').trim().slice(0, 30)}“ ${what} ${Math.round(r.width)}×${Math.round(r.height)} client ${el.clientWidth}×${el.clientHeight} scroll ${el.scrollWidth}×${el.scrollHeight}${bar ? ` Balken ${Math.round(Math.max(barX, barY))}` : ''} overflow ${cs.overflowX}/${cs.overflowY}`,
        allowedBy,
      });
    }
    return out;
  }, allow as ScrollAllow[]);
}

/** Report the exceptions that took a finding and those that took none. */
function reportAllow(kind: string, allow: readonly { grund: string; befund?: string }[], used: Set<number>, found: string[]): void {
  for (const [i, a] of allow.entries()) {
    if (used.has(i)) note(`waechter ${kind}`, `ausgenommen (${a.befund ?? 'Grund'}): ${a.grund} – ${found.filter((f) => f.endsWith(`#${i}`)).map((f) => f.replace(/ #\d+$/, '')).join('; ')}`);
  }
}

/** No stray scroll under `root` (SPEZ §8.2): fails with every finding's tag, text, size and client/scroll values. */
export async function expectNoStrayScroll(root: Page | Locator, opts: { allow?: readonly ScrollAllow[]; what?: string } = {}): Promise<void> {
  const allow = opts.allow ?? [];
  const found = await findStrayScroll(root, allow);
  const open = found.filter((f) => f.allowedBy < 0).map((f) => f.text);
  reportAllow('Bildlauf', allow, new Set(found.filter((f) => f.allowedBy >= 0).map((f) => f.allowedBy)), found.map((f) => `${f.text} #${f.allowedBy}`));
  note('waechter Bildlauf', `${opts.what ?? ''} ${found.length} Kandidaten mit Befund, ${open.length} offen`.trim());
  expect.soft(open, `unerwartete Bildlaufleiste oder Überlauf${opts.what ? ` (${opts.what})` : ''}`).toEqual([]);
}

/** One exception of a bar or switch check: which check, which elements (none: all) and why. */
export interface CheckAllow {
  pruefung: 'mittellinie' | 'hoehen' | 'radius' | 'schrift' | 'unterkante' | 'ueberlauf' | 'gleich' | 'heller' | 'rahmen' | 'reihe' | 'rand' | 'gekuerzt';
  selector?: string;
  grund: string;
  befund?: string;
}

interface BarItem {
  check: CheckAllow['pruefung'];
  text: string;
  /** The element as selector-free path to match `allow` in the page. */
  allowedBy: number;
}

/**
 * The bar's rules (SPEZ §8.2 expectBarUniform): its visible controls (button, role button/tab/radio/menuitem, links, inputs; the
 * outermost of nested ones) share one centre line (± 0.5 px around the median), have at most two heights (surfaces and the
 * account circle), draw radii from RADIUS or half their height and set text in a size of TYPE; no visible element of the bar
 * reaches below its hairline (bottom − 1 + 0.5) and the bar does not overflow.
 */
export async function barFindings(bar: Locator, allow: readonly CheckAllow[] = []): Promise<BarItem[]> {
  await expect(bar).toBeVisible();
  return bar.evaluate(
    (root: Element, args: { allow: CheckAllow[]; radii: number[]; sizes: number[] }) => {
      const out: BarItem[] = [];
      const near = (a: number, b: number, t = 0.5) => Math.abs(a - b) <= t;
      const name = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).replace(/\s+/g, ' ').trim().slice(0, 24);
      const shown = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width >= 1 && r.height >= 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      };
      const add = (check: CheckAllow['pruefung'], el: Element | null, text: string) => {
        const allowedBy = args.allow.findIndex((a) => a.pruefung === check && (!a.selector || (el !== null && (el.matches(a.selector) || !!el.closest(a.selector)))));
        out.push({ check, text, allowedBy });
      };
      const CONTROL = 'button, [role="button"], [role="tab"], [role="radio"], [role="menuitem"], a[href], input';
      const controls = [...root.querySelectorAll(CONTROL)].filter((el) => shown(el) && !el.parentElement?.closest(CONTROL));
      const box = root.getBoundingClientRect();
      const centres = controls.map((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      const sorted = [...centres].sort((a, b) => a - b);
      const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      controls.forEach((el, i) => {
        if (!near(centres[i], median)) add('mittellinie', el, `„${name(el)}“ Mitte ${centres[i].toFixed(1)} statt ${median.toFixed(1)}`);
      });
      const heights = new Map<number, string[]>();
      for (const el of controls) {
        const h = Math.round(el.getBoundingClientRect().height * 2) / 2;
        heights.set(h, [...(heights.get(h) ?? []), name(el)]);
      }
      if (heights.size > 2) {
        const sortedH = [...heights.entries()].sort((a, b) => b[1].length - a[1].length);
        for (const [h, names] of sortedH.slice(2)) {
          const el = controls.find((c) => Math.round(c.getBoundingClientRect().height * 2) / 2 === h) ?? null;
          add('hoehen', el, `Höhe ${h} (${names.join(', ')}) neben ${sortedH.slice(0, 2).map(([x]) => x).join(' und ')}`);
        }
      }
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (!(el instanceof HTMLElement) || !shown(el)) continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const drawn = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0;
        const radius = parseFloat(cs.borderTopLeftRadius) || 0;
        if (el !== root && drawn && radius > 0 && !args.radii.some((x) => near(radius, x)) && !near(radius, Math.min(r.width, r.height) / 2, 1) && radius < 999)
          add('radius', el, `„${name(el)}“ Radius ${radius} (${Math.round(r.width)}×${Math.round(r.height)})`);
        const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
        const size = parseFloat(cs.fontSize);
        if (ownText && !args.sizes.some((x) => near(size, x, 0.05))) add('schrift', el, `„${name(el)}“ Schrift ${size} px`);
        if (el !== root && r.bottom > box.bottom - 1 + 0.5) add('unterkante', el, `„${name(el)}“ unten ${r.bottom.toFixed(1)} > Leiste ${(box.bottom - 1).toFixed(1)} + 0,5`);
      }
      const bar = root as HTMLElement;
      if (bar.scrollWidth > bar.clientWidth) add('ueberlauf', bar, `Leiste scrollWidth ${bar.scrollWidth} > clientWidth ${bar.clientWidth}`);
      return out;
    },
    { allow: allow as CheckAllow[], radii: RADII, sizes: FONT_SIZES },
  );
}

/** The bar is uniform (SPEZ §8.2, A2/A3): every finding with the measured values; exceptions only through `allow`. */
export async function expectBarUniform(bar: Locator, opts: { allow?: readonly CheckAllow[]; what?: string } = {}): Promise<void> {
  const allow = opts.allow ?? [];
  const found = await barFindings(bar, allow);
  const open = found.filter((f) => f.allowedBy < 0).map((f) => `${f.check}: ${f.text}`);
  reportAllow('Leiste', allow, new Set(found.filter((f) => f.allowedBy >= 0).map((f) => f.allowedBy)), found.map((f) => `${f.check}: ${f.text} #${f.allowedBy}`));
  expect.soft(open, `Leiste nicht einheitlich${opts.what ? ` (${opts.what})` : ''}`).toEqual([]);
}

/**
 * The switches (SPEZ §8.2 expectSwitchesUniform): every visible Segmented (data-segmented) – grouped in rows by their centre –
 * has the height and the label size of the others in its row; in the dark the chosen cell's surface is lighter than the track.
 */
export async function expectSwitchesUniform(page: Page, opts: { allow?: readonly CheckAllow[]; dark?: boolean; what?: string } = {}): Promise<void> {
  const allow = opts.allow ?? [];
  const found = await page.evaluate(
    (args: { allow: CheckAllow[]; dark: boolean }) => {
      const out: BarItem[] = [];
      const add = (check: CheckAllow['pruefung'], el: Element, text: string) => {
        const allowedBy = args.allow.findIndex((a) => a.pruefung === check && (!a.selector || el.matches(a.selector) || !!el.closest(a.selector)));
        out.push({ check, text, allowedBy });
      };
      const lum = (css: string): number | null => {
        const m = css.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
        if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null;
        const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
        return 0.2126 * lin(Number(m[1])) + 0.7152 * lin(Number(m[2])) + 0.0722 * lin(Number(m[3]));
      };
      /** The first drawn surface at or below `el` (the chosen cell's face may be a child). */
      const surface = (el: Element): string | null => {
        for (const n of [el, ...el.querySelectorAll('*')]) {
          const bg = getComputedStyle(n).backgroundColor;
          if (lum(bg) !== null) return bg;
        }
        return null;
      };
      const switches = [...document.querySelectorAll('[data-segmented]')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 1 && r.height >= 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      });
      // a row: the same surface (bar, panel, overlay, card, dialog, menu – or the page) and the same centre line (± 12 px); the
      // details' „Aufgabe | Termin“ beside the calendar head's „Tag | 3 Tage | Woche“ is no row
      const SURFACE = '[role="toolbar"], [data-panel], [data-overlay], [data-detailcard], [role="dialog"], [role="menu"]';
      const rows: Element[][] = [];
      for (const el of switches) {
        const r = el.getBoundingClientRect();
        const c = r.top + r.height / 2;
        const surface = el.closest(SURFACE);
        const row = rows.find((g) => {
          const q = g[0].getBoundingClientRect();
          return g[0].closest(SURFACE) === surface && Math.abs(q.top + q.height / 2 - c) <= 12;
        });
        if (row) row.push(el);
        else rows.push([el]);
      }
      const label = (el: Element) => [...el.querySelectorAll('[role="button"]')].map((b) => (b.textContent ?? '').trim() || b.getAttribute('aria-label') || '').join('|').slice(0, 40);
      // r13-gk5 (R7-E2, fashion b): every track carries a 1-px frame, the same in every switch of the app (one recipe)
      const frameOf = (el: Element) => {
        const cs = getComputedStyle(el);
        return `${cs.borderTopWidth} ${cs.borderTopColor}`;
      };
      const frame0 = switches.length ? frameOf(switches[0]) : '';
      for (const el of switches) {
        const f = frameOf(el);
        if (!f.startsWith('1px')) add('rahmen', el, `„${label(el)}“ ohne 1-px-Rahmen (${f})`);
        else if (f !== frame0) add('rahmen', el, `„${label(el)}“ Rahmen ${f} neben ${frame0}`);
      }
      for (const row of rows) {
        const first = row[0];
        const h0 = first.getBoundingClientRect().height;
        const text0 = first.querySelector('[role="button"] *') ?? first;
        const f0 = getComputedStyle(text0).fontSize;
        for (const el of row.slice(1)) {
          const h = el.getBoundingClientRect().height;
          if (Math.abs(h - h0) > 0.5) add('gleich', el, `„${label(el)}“ ${h.toFixed(1)} hoch neben „${label(first)}“ ${h0.toFixed(1)}`);
          const t = el.querySelector('[role="button"] *') ?? el;
          const f = getComputedStyle(t).fontSize;
          if (f !== f0) add('gleich', el, `„${label(el)}“ Schrift ${f} neben „${label(first)}“ ${f0}`);
        }
        if (!args.dark) continue;
        for (const el of row) {
          const track = lum(getComputedStyle(el).backgroundColor);
          const chosen = el.querySelector('[role="button"][aria-pressed="true"]');
          const face = chosen ? surface(chosen) : null;
          const lf = face ? lum(face) : null;
          if (track !== null && lf !== null && !(lf > track)) add('heller', el, `„${label(el)}“ gewählt ${face} nicht heller als die Spur ${getComputedStyle(el).backgroundColor}`);
        }
      }
      return out;
    },
    { allow: allow as CheckAllow[], dark: !!opts.dark },
  );
  const open = found.filter((f) => f.allowedBy < 0).map((f) => `${f.check}: ${f.text}`);
  reportAllow('Umschalter', allow, new Set(found.filter((f) => f.allowedBy >= 0).map((f) => f.allowedBy)), found.map((f) => `${f.check}: ${f.text} #${f.allowedBy}`));
  expect.soft(open, `Umschalter nicht gleich${opts.what ? ` (${opts.what})` : ''}`).toEqual([]);
}

/** A finding of the row and overflow guards (r14-gf12): its check, the text with the measured values, the exception that took it. */
export interface GuardFinding {
  check: CheckAllow['pruefung'];
  text: string;
  allowedBy: number;
}

/**
 * r14-gf12 (Auftrag runde14-1.0.1 Paket GF12 requirement 3; Robin N218-2 „Wieso genau eigene so viel größer ist als … 30, 45“):
 * every row of three or more controls of equal rank under `root` – the visible controls (the outermost of nested ones) that
 * share a parent, also when the row wraps – has one height (± 0.5 px around the most common one). An outlier is a finding with
 * its height and the row's.
 */
export async function rowFindings(root: Page | Locator, allow: readonly CheckAllow[] = []): Promise<GuardFinding[]> {
  const scope = 'evaluate' in root && 'goto' in root ? (root as Page).locator('body') : (root as Locator);
  return scope.evaluate((base: Element, rules: CheckAllow[]) => {
    const CONTROL = 'button, [role="button"], [role="tab"], [role="radio"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="checkbox"], [role="switch"], a[href], input, textarea, select';
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width >= 1 && r.height >= 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    };
    const name = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).replace(/\s+/g, ' ').trim().slice(0, 30);
    const controls = [...base.querySelectorAll(CONTROL)].filter((el) => shown(el) && !el.parentElement?.closest(CONTROL));
    const rows = new Map<Element, Element[]>();
    for (const el of controls) if (el.parentElement) rows.set(el.parentElement, [...(rows.get(el.parentElement) ?? []), el]);
    const out: { check: 'reihe'; text: string; allowedBy: number }[] = [];
    for (const [parent, els] of rows) {
      if (els.length < 3) continue;
      const heights = els.map((e) => e.getBoundingClientRect().height);
      const count = new Map<number, number>();
      for (const h of heights) count.set(Math.round(h * 2) / 2, (count.get(Math.round(h * 2) / 2) ?? 0) + 1);
      const mode = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      els.forEach((el, i) => {
        if (Math.abs(heights[i] - mode) <= 0.5) return;
        const allowedBy = rules.findIndex((a) => a.pruefung === 'reihe' && (!a.selector || el.matches(a.selector) || !!el.closest(a.selector)));
        const where = parent.getAttribute('aria-label') ?? els.map(name).slice(0, 3).join(' | ');
        out.push({ check: 'reihe', text: `Reihe „${where}“ (${els.length} Knöpfe, ${mode} px): „${name(el)}“ ${heights[i].toFixed(1)} px`, allowedBy });
      });
    }
    return out;
  }, allow as CheckAllow[]);
}

/** Every row of three or more controls is of one height (r14-gf12 requirement 3); exceptions only through `allow`. */
export async function expectRowsUniform(root: Page | Locator, opts: { allow?: readonly CheckAllow[]; what?: string } = {}): Promise<void> {
  const allow = opts.allow ?? [];
  const found = await rowFindings(root, allow);
  const open = found.filter((f) => f.allowedBy < 0).map((f) => f.text);
  reportAllow('Reihe', allow, new Set(found.filter((f) => f.allowedBy >= 0).map((f) => f.allowedBy)), found.map((f) => `${f.text} #${f.allowedBy}`));
  note('waechter Reihe', `${opts.what ?? ''} ${found.length} Funde, ${open.length} offen`.trim());
  expect.soft(open, `Reihe nicht einheitlich${opts.what ? ` (${opts.what})` : ''}`).toEqual([]);
}

/** The containers the overflow guard looks into (r14-gf12 requirement 3). */
export const OVERFLOW_AREAS = {
  // the shown view's panel and the item's own page (no tab scene there); a hidden scene's panel is not visible
  details: '[data-panel="details"], [data-overlay="details"]',
  karte: '[data-detailcard]',
  menue: '[role="menu"]',
  // r14-gf3 (R14-GF12-B2): the calendar's tray – the open side bar and the open row at the top (its filters ran over its edge
  // with a mouse until r14-gf8, `data-trayfilters`)
  ablage: '[data-tabscene="active"] [data-calside="open"], [data-tabscene="active"] [data-caltray="open"]',
} as const;

/**
 * r14-gf12 (requirement 3; Robin N222 „diese Overflows … brutale Schlitzer“): nothing reaches over the content edge of the
 * details panel, the calendar's detail card, the calendar's tray (r14-gf3, R14-GF12-B2), a menu and a KW cell of the board. What
 * counts, so that a design choice is no finding:
 * - text by its glyphs (a Range), not by its element's box (a text button's box reaches into the padding for its touch area);
 *   text the app cuts on purpose (`text-overflow: ellipsis`, a line clamp) is no overflow; a space that hangs past a line's end
 *   (white-space pre-wrap before a soft break) has no glyph (r14-gf8);
 * - drawn boxes (a background or border with colour, an image);
 * - an icon by its strokes, not by its box: a lucide icon's box has an empty rim (Nacharbeit Los 1.0.2-D: the plus of the tray's „+
 *   Aufgabe“ stands under the swatch, R14-KR2-G3 – its box 2 px over the content edge, its stroke at the edge);
 * - the edge: inside a vertical scroll view its content container's inner edge, inside another clipping box that box's own
 *   (its padding is its own for a drawn child), else the guarded container's content box; inside a sideways scroller nothing
 *   (it scrolls). Tolerance 1 px (a trailing space or a subpixel); an element inside a reported one is not reported again.
 * - KW cells also downwards: the week's range must stay inside its row (GF15, Robin's pictures 4 and 9).
 * - menus: a row's name is never cut (GF17: „der Zeilenname wird nie gekürzt“) – its first text with `scrollWidth > clientWidth`.
 * The page's mouse should rest outside (a hover plate is drawn only under the pointer).
 */
export async function overflowFindings(page: Page, allow: readonly CheckAllow[] = []): Promise<GuardFinding[]> {
  return page.evaluate(
    (args: { allow: CheckAllow[]; areas: typeof OVERFLOW_AREAS }) => {
      const out: { check: 'rand' | 'gekuerzt'; text: string; allowedBy: number }[] = [];
      const px = (v: string) => parseFloat(v) || 0;
      const shown = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width >= 1 && r.height >= 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      };
      const name = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).replace(/\s+/g, ' ').trim().slice(0, 30);
      const add = (check: 'rand' | 'gekuerzt', el: Element, text: string) => {
        const allowedBy = args.allow.findIndex((a) => a.pruefung === check && (!a.selector || el.matches(a.selector) || !!el.closest(a.selector)));
        out.push({ check, text, allowedBy });
      };
      type Edge = { l: number; r: number; t: number; b: number };
      const inner = (el: Element): Edge => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { l: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), r: r.right - px(cs.borderRightWidth) - px(cs.paddingRight), t: r.top + px(cs.borderTopWidth) + px(cs.paddingTop), b: r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom) };
      };
      const padBox = (el: Element): Edge => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { l: r.left + px(cs.borderLeftWidth), r: r.right - px(cs.borderRightWidth), t: r.top + px(cs.borderTopWidth), b: r.bottom - px(cs.borderBottomWidth) };
      };
      const alpha = (css: string) => {
        const m = css.match(/rgba?\(([^)]+)\)/);
        if (!m) return css === 'transparent' ? 0 : 1;
        const p = m[1].split(/[\s,/]+/).filter(Boolean);
        return p.length > 3 ? Number(p[3]) : 1;
      };
      const scrolls = (v: string) => /auto|scroll/.test(v);
      /** What an icon draws: its shapes with their strokes, cut at its box (the box itself where there is no shape). */
      const drawnRect = (el: Element): DOMRect => {
        const own = el.getBoundingClientRect();
        if (el.tagName !== 'svg') return own;
        const shapes = [...el.querySelectorAll('path, line, polyline, polygon, rect, circle, ellipse')].filter((s) => {
          const cs = getComputedStyle(s);
          return cs.stroke !== 'none' || cs.fill !== 'none';
        });
        // a shape's client rect is its geometry without the stroke (a line's is empty across its direction)
        const half = (s: Element) => (px(getComputedStyle(s).strokeWidth) / 2) * ((s as SVGGraphicsElement).getScreenCTM?.()?.a ?? 1);
        const rects = shapes.map((s) => {
          const r = s.getBoundingClientRect();
          const w = getComputedStyle(s).stroke === 'none' ? 0 : half(s);
          return { l: r.left - w, t: r.top - w, r: r.right + w, b: r.bottom + w };
        });
        if (!rects.length) return own;
        const l = Math.max(own.left, Math.min(...rects.map((r) => r.l)));
        const t = Math.max(own.top, Math.min(...rects.map((r) => r.t)));
        const r = Math.min(own.right, Math.max(...rects.map((x) => x.r)));
        const b = Math.min(own.bottom, Math.max(...rects.map((x) => x.b)));
        return new DOMRect(l, t, Math.max(0, r - l), Math.max(0, b - t));
      };
      const check = (box: Element, axes: 'x' | 'xy', label: string) => {
        const yAxis = axes === 'xy';
        const flagged = new Set<Element>();
        const ownerOf = (el: Element): Element | null => {
          for (let a = el.parentElement; a && a !== box; a = a.parentElement) {
            const acs = getComputedStyle(a);
            if (acs.overflowX === 'visible' && (!yAxis || acs.overflowY === 'visible')) continue;
            return scrolls(acs.overflowX) ? null : a;
          }
          return box;
        };
        const isScroller = (a: Element) => scrolls(getComputedStyle(a).overflowY);
        const textEdge = (o: Element) => (isScroller(o) ? inner(o.firstElementChild ?? o) : inner(o));
        const boxEdge = (o: Element) => (isScroller(o) ? inner(o.firstElementChild ?? o) : o === box ? inner(o) : padBox(o));
        const designedCut = (el: Element, owner: Element) => {
          for (let a: Element | null = el; a && a !== owner; a = a.parentElement) {
            const cs = getComputedStyle(a) as CSSStyleDeclaration & { webkitLineClamp?: string };
            if (cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) return true;
          }
          return false;
        };
        const test = (el: Element, e: DOMRect, c: Edge, what: string) => {
          if (e.width < 1 || e.height < 1) return;
          const bad: string[] = [];
          if (e.right > c.r + 1) bad.push(`rechts +${(e.right - c.r).toFixed(1)}`);
          if (e.left < c.l - 1) bad.push(`links +${(c.l - e.left).toFixed(1)}`);
          if (yAxis && e.bottom > c.b + 1) bad.push(`unten +${(e.bottom - c.b).toFixed(1)}`);
          if (!bad.length) return;
          flagged.add(el);
          add('rand', el, `${label}: ${what} „${name(el)}“ ${Math.round(e.width)}×${Math.round(e.height)} ${bad.join(' ')}`);
        };
        for (const el of box.querySelectorAll('*')) {
          if (!shown(el)) continue;
          const ecs = getComputedStyle(el);
          if (ecs.position === 'fixed') continue;
          let inFlagged = false;
          for (let a = el.parentElement; a && a !== box && !inFlagged; a = a.parentElement) inFlagged = flagged.has(a);
          if (inFlagged) continue;
          const owner = ownerOf(el);
          if (!owner) continue;
          const drawn = alpha(ecs.backgroundColor) > 0.02 || (px(ecs.borderTopWidth) > 0 && alpha(ecs.borderTopColor) > 0.02) || (px(ecs.borderLeftWidth) > 0 && alpha(ecs.borderLeftColor) > 0.02) || el.tagName === 'svg' || el.tagName === 'IMG';
          if (drawn) test(el, drawnRect(el), boxEdge(owner), el.tagName.toLowerCase());
          if (flagged.has(el)) continue;
          for (const n of el.childNodes) {
            if (n.nodeType !== 3 || !(n.textContent ?? '').trim() || designedCut(el, owner)) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const edge = textEdge(owner);
            let rect = range.getBoundingClientRect();
            // r14-gf8: a space has no glyph – with white-space pre-wrap (RN-Web's Text) the space before a soft break hangs past the
            // line's end (3 px at 12 px); where the node reaches over, it is measured again by its visible characters only
            if (rect.right > edge.r + 1 || rect.left < edge.l - 1) {
              const text = n.textContent ?? '';
              let l = Infinity;
              let r = -Infinity;
              let t = Infinity;
              let b = -Infinity;
              for (let i = 0; i < text.length; i++) {
                if (/\s/.test(text[i])) continue;
                range.setStart(n, i);
                range.setEnd(n, i + 1);
                const c = range.getBoundingClientRect();
                if (c.width <= 0) continue;
                l = Math.min(l, c.left);
                r = Math.max(r, c.right);
                t = Math.min(t, c.top);
                b = Math.max(b, c.bottom);
              }
              if (r > l) rect = new DOMRect(l, t, r - l, b - t);
            }
            test(el, rect, edge, 'Text');
            if (flagged.has(el)) break;
          }
        }
      };
      const outermost = (sel: string) => [...document.querySelectorAll(sel)].filter((p) => shown(p) && !p.parentElement?.closest(sel));
      for (const p of outermost(args.areas.details)) check(p, 'x', 'Details-Leiste');
      for (const p of outermost(args.areas.karte)) check(p, 'x', 'Detailkarte');
      for (const p of outermost(args.areas.ablage)) check(p, 'x', 'Ablage');
      for (const p of outermost(args.areas.menue)) {
        check(p, 'x', 'Menü');
        for (const row of p.querySelectorAll('[role^="menuitem"]')) {
          const label = [...row.querySelectorAll('*')].find((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim()));
          if (label && label.scrollWidth > label.clientWidth + 1) add('gekuerzt', label, `Menü: Zeilenname gekürzt „${(label.textContent ?? '').trim()}“ ${label.clientWidth} von ${label.scrollWidth} px`);
        }
      }
      // the KW cell: the label „KW n“ sits in its line, the line and the week's range in the cell (WeekRow kwCell)
      for (const t of document.querySelectorAll('[data-tabscene="active"] [data-boardweek] *, [data-tabscene="active"] [data-kwpane] *')) {
        if (t.childElementCount || !/^KW \d+$/.test((t.textContent ?? '').trim()) || !shown(t)) continue;
        const cell = t.parentElement?.parentElement;
        if (cell) check(cell, 'xy', `KW-Zelle ${(t.textContent ?? '').trim()}`);
      }
      return out;
    },
    { allow: allow as CheckAllow[], areas: OVERFLOW_AREAS },
  );
}

/** Nothing reaches over the content edge (r14-gf12 requirement 3); exceptions only through `allow`. */
export async function expectNoOverflow(page: Page, opts: { allow?: readonly CheckAllow[]; what?: string } = {}): Promise<void> {
  const allow = opts.allow ?? [];
  const found = await overflowFindings(page, allow);
  const open = found.filter((f) => f.allowedBy < 0).map((f) => f.text);
  reportAllow('Überlauf', allow, new Set(found.filter((f) => f.allowedBy >= 0).map((f) => f.allowedBy)), found.map((f) => `${f.text} #${f.allowedBy}`));
  note('waechter Überlauf', `${opts.what ?? ''} ${found.length} Funde, ${open.length} offen`.trim());
  expect.soft(open, `Überlauf über den Inhaltsrand${opts.what ? ` (${opts.what})` : ''}`).toEqual([]);
}

/** Two boxes overlap by at most 0.5 px (SPEZ §8.2 expectApart: top bar and element panel). */
export async function expectApart(a: Locator, b: Locator, opts: { what?: string } = {}): Promise<void> {
  const ra = await a.boundingBox();
  const rb = await b.boundingBox();
  expect(ra, 'erstes Element sichtbar').not.toBeNull();
  expect(rb, 'zweites Element sichtbar').not.toBeNull();
  const w = Math.min(ra!.x + ra!.width, rb!.x + rb!.width) - Math.max(ra!.x, rb!.x);
  const h = Math.min(ra!.y + ra!.height, rb!.y + rb!.height) - Math.max(ra!.y, rb!.y);
  const overlap = w > 0 && h > 0 ? Math.min(w, h) : 0;
  note('waechter frei', `${opts.what ?? ''} Überschneidung ${overlap.toFixed(1)} px (a ${JSON.stringify(ra)}, b ${JSON.stringify(rb)})`.trim());
  expect.soft(overlap, `Überschneidung ${opts.what ?? ''}`.trim()).toBeLessThanOrEqual(0.5);
}
