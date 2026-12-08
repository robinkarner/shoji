// Rules of the readability helper (Paket r13-t4; tests/web/lesbarkeitRegeln.ts): lines from character rects, characters per line,
// split words (hyphenation or cut in the middle), cut text, exceptions per case, touch targets.
import { describe, expect, it } from 'vitest';

import {
  analyse,
  applyExceptions,
  describeMeasurement,
  describeTouch,
  exceptionsOf,
  linesOf,
  type RawText,
  readabilityViolations,
  settledKey,
  settledTouchKey,
  touchViolations,
} from '../web/lesbarkeitRegeln';

const CHAR_W = 6;
const LINE_H = 16;

/**
 * A field whose text stands in the given lines (monospaced, CHAR_W px a character, LINE_H px a line); `breaks[i]` is what stands
 * between line i and i + 1 in the text: ' ' (a wrap at a space, the space without a rect) or '' (a break inside a word).
 */
function field(lines: string[], o: { breaks?: string[]; width?: number; style?: Partial<RawText['style']>; scroll?: Partial<RawText['scroll']>; clips?: RawText['clips']; tag?: string } = {}): RawText {
  const breaks = o.breaks ?? lines.slice(1).map(() => ' ');
  let text = '';
  const chars: RawText['chars'] = [];
  lines.forEach((line, row) => {
    if (row > 0) {
      const sep = breaks[row - 1];
      text += sep;
      for (let k = 0; k < sep.length; k++) chars.push(null);
    }
    [...line].forEach((c, col) => {
      text += c;
      chars.push({ left: col * CHAR_W, right: (col + 1) * CHAR_W, top: row * LINE_H, bottom: (row + 1) * LINE_H - 2 });
    });
  });
  const width = o.width ?? Math.max(...lines.map((l) => l.length)) * CHAR_W;
  return {
    field: o.tag ?? 'div',
    text,
    chars,
    contentWidth: width,
    lineHeight: LINE_H,
    style: { hyphens: 'manual', overflowWrap: 'break-word', wordBreak: 'normal', whiteSpace: 'pre-wrap', textOverflow: 'clip', lineClamp: 'none', overflowX: 'visible', overflowY: 'visible', lang: 'de', ...o.style },
    scroll: { scrollWidth: width, clientWidth: width, scrollHeight: lines.length * LINE_H, clientHeight: lines.length * LINE_H, ...o.scroll },
    clips: o.clips ?? [],
  };
}

describe('linesOf', () => {
  it('groups the visible characters by their vertical centre, spaces and characters without a rect left out', () => {
    const raw = field(['ab cd', 'efg']);
    const { lines, lineOf } = linesOf(raw.text, raw.chars, LINE_H);
    expect(lines.map((l) => [l.first, l.last, l.chars])).toEqual([
      [0, 4, 5],
      [6, 8, 3],
    ]);
    expect(lineOf[2]).toBe(-1);
    expect(lineOf[5]).toBe(-1);
    expect(lineOf[7]).toBe(1);
  });

  it('keeps characters of one line together when their rects differ by a pixel or two (mixed fonts)', () => {
    const chars = [
      { left: 0, right: 6, top: 0, bottom: 14 },
      { left: 6, right: 12, top: 2, bottom: 15 },
      { left: 12, right: 18, top: 1, bottom: 14 },
    ];
    expect(linesOf('abc', chars, LINE_H).lines).toHaveLength(1);
  });
});

describe('analyse and readabilityViolations', () => {
  // R13-KD3-B3: 44 px, about six letters a line, words broken without a hyphen
  const narrow = field(['Anrufe', 'n bei', 'der', 'Hausve', 'rwaltu', 'ng'], { breaks: ['', ' ', ' ', '', ''], width: 44 });

  it('reports width, lines, characters per line and the words cut in the middle (R13-KD3-B3)', () => {
    const m = analyse(narrow);
    expect(m.width).toBe(44);
    expect(m.lines).toBe(6);
    expect(m.perLine).toEqual([6, 5, 3, 6, 6, 2]);
    expect(m.charsPerLine).toBe(5.2);
    expect(m.shortestLine).toBe(3);
    expect(m.split.map((w) => [w.parts.join('|'), w.hard])).toEqual([
      ['Anrufe|n', true],
      ['Hausve|rwaltu|ng', true],
    ]);
    expect(readabilityViolations(m).map((v) => v.check)).toEqual(['breite', 'zeichen', 'trennung']);
    expect(readabilityViolations(m)[0].text).toBe('Textfeld 44 px < 120 px bei 6 Zeilen');
    expect(readabilityViolations(m)[1].text).toBe('5,2 Zeichen je Zeile < 8 (kürzeste 3)');
  });

  it('passes a wide field: 160 px, about 20 characters a line, words whole', () => {
    const wide = field(['Anrufen bei der', 'Hausverwaltung wegen', 'der Heizung'], { width: 160 });
    const m = analyse(wide);
    expect([m.lines, m.charsPerLine, m.hardSplits]).toEqual([3, 17.5, 0]);
    expect(readabilityViolations(m)).toEqual([]);
  });

  it('a hyphenation is no cut: hyphens auto, the word fits a line; with hyphens manual or break-all it is cut', () => {
    const lines = ['Anrufen bei der Haus', 'verwaltung wegen der'];
    const auto = analyse(field(lines, { breaks: [''], width: 140, style: { hyphens: 'auto' } }));
    expect(auto.split).toEqual([{ word: 'Hausverwaltung', parts: ['Haus', 'verwaltung'], hard: false }]);
    expect(readabilityViolations(auto)).toEqual([]);
    expect(analyse(field(lines, { breaks: [''], width: 140 })).hardSplits).toBe(1);
    expect(analyse(field(lines, { breaks: [''], width: 140, style: { hyphens: 'auto', wordBreak: 'break-all' } })).hardSplits).toBe(1);
  });

  it('a word wider than the field is cut even where the field hyphenates', () => {
    const m = analyse(field(['Haus', 'verwal', 'tung'], { breaks: ['', ''], width: 40, style: { hyphens: 'auto' } }));
    expect(m.split[0].hard).toBe(true);
  });

  it('a soft hyphen separates words: a break there is no split', () => {
    expect(analyse(field(['Nachmittags­', 'schicht'], { breaks: [''] })).split).toEqual([]);
  });

  // r13-si1 (Anf. 8): the view breaks an overlong word at soft hyphens (hyphens manual) – no hard split; a break between two other
  // letters of the same word stays hard, also beside soft hyphens in it
  it('r13-si1: a word broken at U+00AD is no hard split, one broken between other letters is', () => {
    const atSoft = analyse(field(['Termin Nach­', 'mittags­', 'schicht'], { breaks: ['', ''], width: 90 }));
    expect([atSoft.split, atSoft.hardSplits, readabilityViolations(atSoft, { minBreite: 80, minZeichenJeZeile: 6 })]).toEqual([[], 0, []]);
    const between = analyse(field(['Termin Nachmit­tags­sch', 'icht'], { breaks: [''], width: 150 }));
    expect(between.split).toEqual([{ word: 'schicht', parts: ['sch', 'icht'], hard: true }]);
    expect(readabilityViolations(between).map((v) => v.check)).toContain('trennung');
  });

  it('checks width and characters per line only for wrapping text; the last line does not count', () => {
    const one = analyse(field(['Kurz'], { width: 30 }));
    expect([one.lines, one.charsPerLine]).toEqual([1, 4]);
    expect(readabilityViolations(one)).toEqual([]);
    const lastShort = analyse(field(['Anrufen bei der', 'Hausverwaltung wegen', 'x'], { width: 160 }));
    expect(lastShort.charsPerLine).toBe(17.5);
    expect(readabilityViolations(lastShort)).toEqual([]);
    expect(readabilityViolations(analyse(field(['ab cd', 'ef'], { width: 130 })), { minBreite: 120, minZeichenJeZeile: 6 }).map((v) => v.check)).toEqual(['zeichen']);
  });

  it('finds cut text: ellipsis, line clamp, overflow of a text field or behind overflow hidden, an ancestor’s clip', () => {
    const cut = (o: Parameters<typeof field>[1]) => analyse(field(['Nachmittagssch'], o)).cut;
    expect(cut({ style: { textOverflow: 'ellipsis' }, scroll: { scrollWidth: 110, clientWidth: 84 } }).ellipsis).toBe(true);
    expect(cut({ style: { textOverflow: 'ellipsis' } }).ellipsis).toBe(false);
    expect(cut({ style: { lineClamp: '2', textOverflow: 'ellipsis' }, scroll: { scrollHeight: 48, clientHeight: 32 } })).toEqual({ ellipsis: false, lineClamp: true, overflow: false, ancestor: false });
    expect(cut({ style: { overflowY: 'hidden' }, scroll: { scrollHeight: 48, clientHeight: 32 } }).overflow).toBe(true);
    expect(cut({ scroll: { scrollHeight: 48, clientHeight: 32 } }).overflow).toBe(false);
    expect(cut({ tag: 'textarea', scroll: { scrollHeight: 48, clientHeight: 32 } }).overflow).toBe(true);
    expect(cut({ clips: [{ left: -1e9, right: 1e9, top: 0, bottom: 10 }] }).ancestor).toBe(true);
    expect(cut({ clips: [{ left: -1e9, right: 1e9, top: -1, bottom: 15 }] }).ancestor).toBe(false);
    const m = analyse(field(['Nachmittagssch'], { style: { textOverflow: 'ellipsis' }, scroll: { scrollWidth: 110, clientWidth: 84 } }));
    expect(readabilityViolations(m)).toEqual([{ check: 'abgeschnitten', text: 'abgeschnitten: Ellipse' }]);
  });
});

describe('exceptions per case', () => {
  it('need a known check and a reason', () => {
    expect(() => exceptionsOf({ pruefung: 'breite', grund: '' })).toThrow(/ohne Grund/);
    expect(() => exceptionsOf({ pruefung: 'breite', grund: 'zu schmal' })).toThrow(/ohne Grund/);
    expect(() => exceptionsOf({ pruefung: 'hoehe' as never, grund: 'ein langer genug Grund' })).toThrow(/unbekannter Prüfung/);
    expect(exceptionsOf(undefined)).toEqual([]);
    expect(exceptionsOf({ pruefung: 'breite', grund: 'steht in der Tagesspalte' })).toHaveLength(1);
  });

  it('lift only their own check; one without a violation is reported as unused', () => {
    const v = readabilityViolations(analyse(field(['Anrufe', 'n bei', 'der'], { breaks: ['', ' '], width: 44 })));
    const out = applyExceptions(v, [
      { pruefung: 'breite', grund: 'steht in der Tagesspalte' },
      { pruefung: 'abgeschnitten', grund: 'hier nichts abgeschnitten' },
    ]);
    expect(out.lifted.map((x) => x.check)).toEqual(['breite']);
    expect(out.remaining.map((x) => x.check)).toEqual(['zeichen', 'trennung']);
    expect(out.unused.map((x) => x.pruefung)).toEqual(['abgeschnitten']);
  });
});

describe('touch targets', () => {
  it('both sides at least the minimum (half a pixel of rounding), the middle not covered (R13-KD4-B1: 31 px)', () => {
    expect(touchViolations({ width: 99.4, height: 31, hit: true })).toEqual([{ check: 'ziel', text: 'Ziel 99,4 × 31 px < 44 px' }]);
    expect(touchViolations({ width: 44, height: 43.6, hit: true })).toEqual([]);
    expect(touchViolations({ width: 30, height: 60, hit: true }, 44)).toHaveLength(1);
    expect(touchViolations({ width: 99, height: 44, hit: false }).map((x) => x.text)).toEqual(['Ziel in der Mitte verdeckt (elementFromPoint trifft ein anderes Element)']);
    expect(describeTouch({ width: 99.4, height: 44, hit: true })).toBe('Ziel 99,4 × 44 px, Mitte frei');
  });
});

describe('settled values (R13-T4-B2)', () => {
  it('two measurements count as the same only with the same lines, words and cut, widths to the whole pixel', () => {
    const wide = field(['Anrufen bei der', 'Hausverwaltung wegen'], { width: 160 });
    expect(settledKey(analyse(wide))).toBe(settledKey(analyse({ ...wide, contentWidth: 160.3 })));
    // the field shrinks after a first good measurement: other width, other lines – not settled
    expect(settledKey(analyse(wide))).not.toBe(settledKey(analyse(field(['Anrufen bei', 'der', 'Hausverwaltung', 'wegen'], { width: 100 }))));
    expect(settledKey(analyse(wide))).not.toBe(settledKey(analyse({ ...wide, contentWidth: 150 })));
    expect(settledTouchKey({ width: 44.2, height: 48, hit: true })).toBe(settledTouchKey({ width: 43.9, height: 48.4, hit: true }));
    expect(settledTouchKey({ width: 60, height: 48, hit: true })).not.toBe(settledTouchKey({ width: 44, height: 48, hit: true }));
    expect(settledTouchKey({ width: 60, height: 48, hit: true })).not.toBe(settledTouchKey({ width: 60, height: 48, hit: false }));
  });
});

describe('describeMeasurement', () => {
  it('names every measured value, the split words marked', () => {
    const raw = { ...field(['Anrufe', 'n bei'], { breaks: [''], width: 44 }), field: 'textarea', mirror: { height: 36, fieldHeight: 36 } };
    expect(describeMeasurement(analyse(raw))).toBe('textarea: Breite 44 px, 2 Zeilen, Zeichen je Zeile 6 (kürzeste 6), abgeschnitten nein, hyphens manual, lang de, Spiegel 36/36 px; getrennt „Anrufe|n“ (mitten)');
  });
});
