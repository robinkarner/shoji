// Measuring helper for readability and touch targets (Paket r13-t4; Auftrag runde13-harness2, Paket T4, Anf. 1; Analyse2 §3
// Hebel 4, G2 Hebel 4). A spec that changes visible text or controls at the touch checks them at 820 and 390 px:
//
//   await expectLesbar(page.locator('… textarea'));                      // width ≥ 120 px, ≥ 8 characters a line, nothing cut,
//   await expectLesbar(text, { ausnahme: { pruefung: 'breite', grund: '…' } }); // no word cut in the middle; one case's exception
//   await expectTouchZiel(page.getByRole('button', { name: '…' }), 44);    // both sides ≥ 44 px, its middle not covered
//
// Both measure in the page and report the measured values in the failure and as an annotation of the test („lesbarkeit“,
// „touchziel“; in the JSON report), so a reviewer reads the numbers without running the case again. The rules themselves (lines,
// characters per line, split words, cut text) are pure and tested with Vitest: tests/web/lesbarkeitRegeln.ts.
//
// How it measures (collectText, runs in the browser):
// - The text field: a textarea or input as it is, otherwise the lowest element holding all visible text nodes under the locator
//   (pass the text element itself, e.g. getByText, not a row with several texts).
// - Characters: one Range per character, its client rects (Range.getClientRects). A textarea or input has no text nodes, so its
//   value goes into a hidden mirror with the field's computed text styles and content width (white-space, overflow-wrap,
//   hyphens, lang …), and the mirror's rects are moved onto the field; `mirror` reports both heights as a cross-check.
// - Cut: scrollWidth/scrollHeight against clientWidth/clientHeight of the field with text-overflow, -webkit-line-clamp and
//   overflow, and the clip rects of the ancestors with overflow hidden or clip up to the first scroll container.
// It never scrolls or presses anything: a touch preview closes on a scroll (createFlow), a measurement must not change the scene.
// It passes only when two measurements in a row agree (settledKey, whole pixels) and break no rule: a sheet or menu unfolds,
// and a field that is wide enough for a moment and then shrinks must not pass (R13-T4-B2).

import type { Locator } from '@playwright/test';

import { expect, test } from './fixtures';
import {
  analyse,
  applyExceptions,
  describeMeasurement,
  describeTouch,
  type Exception,
  exceptionsOf,
  type Measurement,
  type RawText,
  type ReadableOptions,
  readabilityViolations,
  settledKey,
  settledTouchKey,
  type TouchBox,
  touchViolations,
} from './lesbarkeitRegeln';

export type { Exception, Measurement, TouchBox } from './lesbarkeitRegeln';

export interface LesbarOptions extends ReadableOptions {
  /** This case's exception(s): the check it lifts and why (Anf. 1: only per case, with a reason). */
  ausnahme?: Exception | readonly Exception[];
  /** Name in the messages; default: the locator. */
  name?: string;
  /** How long the values may take to settle (the sheet grows, a menu unfolds), ms; default 5000. */
  timeout?: number;
}

/** Collects the raw values of one text field in the page (self-contained: runs through locator.evaluate). */
function collectText(target: Element): RawText {
  const px = (v: string) => parseFloat(v) || 0;
  const big = 1e9;
  const isField = target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
  let holder = target as HTMLElement;
  const nodes: Text[] = [];
  if (!isField) {
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.length) nodes.push(n as Text);
    let lca: HTMLElement | null = nodes.length ? nodes[0].parentElement : null;
    while (lca && !nodes.every((n) => lca!.contains(n))) lca = lca.parentElement;
    if (lca && target.contains(lca)) holder = lca;
  }
  const cs = getComputedStyle(holder);
  const fontSize = px(cs.fontSize);
  const lineHeight = cs.lineHeight === 'normal' ? fontSize * 1.2 : px(cs.lineHeight);
  const lang = holder.closest('[lang]')?.getAttribute('lang') ?? (document.documentElement.lang || null);
  const style = {
    hyphens: cs.hyphens || cs.getPropertyValue('-webkit-hyphens'),
    overflowWrap: cs.overflowWrap,
    wordBreak: cs.wordBreak,
    whiteSpace: cs.whiteSpace,
    textOverflow: cs.textOverflow,
    lineClamp: cs.getPropertyValue('-webkit-line-clamp') || 'none',
    overflowX: cs.overflowX,
    overflowY: cs.overflowY,
    lang,
  };
  const contentWidth = holder.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  const scroll = { scrollWidth: holder.scrollWidth, clientWidth: holder.clientWidth, scrollHeight: holder.scrollHeight, clientHeight: holder.clientHeight };

  // the characters' rects, from text nodes or from a mirror of the field
  const chars: RawText['chars'] = [];
  let text = '';
  const range = document.createRange();
  const rectsOf = (node: Text, dx: number, dy: number) => {
    const d = node.data;
    for (let i = 0; i < d.length; ) {
      const n = (d.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
      range.setStart(node, i);
      range.setEnd(node, i + n);
      // r13-si1: the character after a break at a soft hyphen has two rects – one at the end of the line before (as wide as the
      // drawn hyphen) and its own on the next line; the last one is where it is drawn (the first one put „t|en“ of
      // „vorberei‐|ten“ on two lines)
      let r: RawText['chars'][number] = null;
      for (const x of Array.from(range.getClientRects())) {
        if (x.height > 0) r = { left: x.left + dx, top: x.top + dy, right: x.right + dx, bottom: x.bottom + dy };
      }
      for (let k = 0; k < n; k++) chars.push(r);
      i += n;
    }
    text += d;
  };
  let mirror: RawText['mirror'];
  if (isField) {
    const field = holder as HTMLTextAreaElement | HTMLInputElement;
    const m = document.createElement('div');
    const copy = ['font-family', 'font-size', 'font-style', 'font-weight', 'font-variant', 'font-stretch', 'font-kerning', 'font-feature-settings', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform', 'text-indent', 'text-align', 'tab-size', 'white-space', 'word-break', 'overflow-wrap', 'hyphens', '-webkit-hyphens', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'direction', 'text-rendering'];
    for (const p of copy) m.style.setProperty(p, cs.getPropertyValue(p));
    if (field instanceof HTMLInputElement) m.style.setProperty('white-space', 'pre');
    m.style.setProperty('position', 'absolute');
    m.style.setProperty('visibility', 'hidden');
    m.style.setProperty('left', '0px');
    m.style.setProperty('top', '0px');
    m.style.setProperty('box-sizing', 'border-box');
    m.style.setProperty('border', '0');
    m.style.setProperty('width', `${field.clientWidth}px`);
    m.style.setProperty('height', 'auto');
    if (lang) m.setAttribute('lang', lang);
    m.textContent = field.value;
    document.body.appendChild(m);
    try {
      const fr = field.getBoundingClientRect();
      const mr = m.getBoundingClientRect();
      const dx = fr.left + field.clientLeft - mr.left - field.scrollLeft;
      const dy = fr.top + field.clientTop - mr.top - field.scrollTop;
      if (m.firstChild) rectsOf(m.firstChild as Text, dx, dy);
      mirror = { height: m.scrollHeight, fieldHeight: field.scrollHeight };
    } finally {
      m.remove();
    }
  } else {
    for (const node of nodes) rectsOf(node, 0, 0);
  }

  // the ancestors' clips up to the first scroll container (a scrolled-away line is not cut)
  const clips: RawText['clips'] = [];
  for (let a = holder.parentElement; a && a !== document.body; a = a.parentElement) {
    const s = getComputedStyle(a);
    const hx = s.overflowX === 'hidden' || s.overflowX === 'clip';
    const hy = s.overflowY === 'hidden' || s.overflowY === 'clip';
    if (hx || hy) {
      const r = a.getBoundingClientRect();
      const left = r.left + a.clientLeft;
      const top = r.top + a.clientTop;
      clips.push({ left: hx ? left : -big, right: hx ? left + a.clientWidth : big, top: hy ? top : -big, bottom: hy ? top + a.clientHeight : big });
    }
    if (/(auto|scroll)/.test(`${s.overflowX} ${s.overflowY}`)) break;
  }
  return { field: holder.tagName.toLowerCase(), text, chars, contentWidth, lineHeight, style, scroll, clips, mirror };
}

/** Collects a touch target's box and whether the point in its middle belongs to it (self-contained). */
function collectTouch(el: Element): TouchBox {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const inView = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const top = inView ? document.elementFromPoint(x, y) : null;
  return { width: r.width, height: r.height, hit: !!top && (top === el || el.contains(top)) };
}

/** The raw values and the measurement of one text field, without a check (waits at most `timeout` ms for the element). */
export async function messeText(locator: Locator, timeout = 5000): Promise<{ raw: RawText; messung: Measurement }> {
  const raw = await locator.evaluate(collectText, undefined, { timeout });
  return { raw, messung: analyse(raw) };
}

const annotate = (type: string, description: string) => test.info().annotations.push({ type, description });

/**
 * Checks a text field for readability (Anf. 1): wrapping text at least `minBreite` px wide (default 120) with at least
 * `minZeichenJeZeile` characters a line (default 8); no word cut in the middle; nothing cut (ellipsis, line clamp, overflow,
 * an ancestor's clip). `ausnahme` lifts one check for this case, with its reason. Retries until two measurements in a row are
 * equal and break no rule, else fails with the measured values; returns the measurement.
 */
export async function expectLesbar(locator: Locator, opts: LesbarOptions = {}): Promise<Measurement> {
  const exceptions = exceptionsOf(opts.ausnahme);
  const name = opts.name ?? String(locator);
  const timeout = opts.timeout ?? 5000;
  let last: Measurement | undefined;
  let outcome: ReturnType<typeof applyExceptions> | undefined;
  let before: string | undefined;
  try {
    await expect(async () => {
      last = (await messeText(locator, timeout)).messung;
      const key = settledKey(last);
      const settled = key === before;
      before = key;
      outcome = applyExceptions(readabilityViolations(last, opts), exceptions.filter((e) => e.pruefung !== 'ziel'));
      expect(outcome.remaining.map((v) => v.text), `Lesbarkeit verfehlt (${name}). Gemessen: ${describeMeasurement(last)}`).toEqual([]);
      expect(settled, `Werte noch nicht stabil (${name}): zwei Messungen hintereinander verschieden. Zuletzt: ${describeMeasurement(last)}`).toBe(true);
    }).toPass({ timeout, intervals: [100, 250, 500] });
  } finally {
    if (last) {
      const lifted = outcome?.lifted.length ? ` · Ausnahme: ${outcome.lifted.map((v) => `${v.text} – ${exceptions.find((e) => e.pruefung === v.check)?.grund}`).join('; ')}` : '';
      annotate('lesbarkeit', `${name} · ${describeMeasurement(last)}${lifted}`);
      for (const e of outcome?.unused ?? []) annotate('lesbarkeit-ausnahme-ohne-anlass', `${name} · ${e.pruefung}: ${e.grund}`);
    }
  }
  return last!;
}

/**
 * Checks a touch target (Anf. 1; CLAUDE.md „Touch-Ziele mindestens 44 px“): width and height at least `min` px, the point in
 * its middle belongs to it. Pass the element that takes the press (the zone, not a smaller drawn circle in it). Passes, like
 * expectLesbar, only after two equal measurements in a row.
 */
export async function expectTouchZiel(locator: Locator, min = 44, opts: Pick<LesbarOptions, 'ausnahme' | 'name' | 'timeout'> = {}): Promise<TouchBox> {
  const exceptions = exceptionsOf(opts.ausnahme).filter((e) => e.pruefung === 'ziel');
  const name = opts.name ?? String(locator);
  const timeout = opts.timeout ?? 5000;
  let last: TouchBox | undefined;
  let outcome: ReturnType<typeof applyExceptions> | undefined;
  let before: string | undefined;
  try {
    await expect(async () => {
      last = await locator.evaluate(collectTouch, undefined, { timeout });
      const key = settledTouchKey(last);
      const settled = key === before;
      before = key;
      outcome = applyExceptions(touchViolations(last, min), exceptions);
      expect(outcome.remaining.map((v) => v.text), `Touch-Ziel verfehlt (${name}). Gemessen: ${describeTouch(last)}`).toEqual([]);
      expect(settled, `Werte noch nicht stabil (${name}): zwei Messungen hintereinander verschieden. Zuletzt: ${describeTouch(last)}`).toBe(true);
    }).toPass({ timeout, intervals: [100, 250, 500] });
  } finally {
    if (last) {
      const lifted = outcome?.lifted.length ? ` · Ausnahme: ${exceptions[0]?.grund}` : '';
      annotate('touchziel', `${name} · ${describeTouch(last)}${lifted}`);
      for (const e of outcome?.unused ?? []) annotate('lesbarkeit-ausnahme-ohne-anlass', `${name} · ${e.pruefung}: ${e.grund}`);
    }
  }
  return last!;
}
