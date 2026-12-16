import { describe, expect, it } from 'vitest';

import { type BlockTextMetrics, blockStackMin, blockTextLayout, blockTitleRows } from '../../src/core/layout/blockTextLayout';
import { wordBoundaryLines } from '../../src/core/layout/textWrap';

// the measures DayColumn passes (tokens: LINE.block 16, time 2 + 14; cardCheckbox: border 1, padding 5, checkbox reserve 18)
const M: BlockTextMetrics = {
  border: 1,
  padY: 5,
  titleLine: 16,
  timeLine: 16,
  narrowBelow: 84,
  padX: 8,
  padXNarrow: 5,
  checkboxReserve: 18,
  minWrapWidth: 60,
};

const at = (height: number, width: number | undefined, more: { hasTime?: boolean; checkbox?: boolean } = {}) =>
  blockTextLayout(
    {
      height,
      width,
      hasTime: more.hasTime ?? true,
      checkbox: more.checkbox ?? true,
    },
    M,
  );
const wide = (height: number) => at(height, 160);

describe('blockTextLayout (r13-u2, U-E6)', () => {
  it('title and time one below the other from 44 px (border, padding, title line, time line)', () => {
    expect(blockStackMin(M)).toBe(44);
    expect(wide(44)).toMatchObject({
      form: 'stack',
      titleLines: 1,
      small: false,
      showTime: true,
    });
  });

  it('just below that one row: the title one step smaller, without the time', () => {
    expect(wide(43)).toEqual({
      form: 'line',
      titleLines: 1,
      small: true,
      showTime: false,
      textWidth: 160 - 2 - 8 - 8 - 18,
      wordsOnly: false,
    });
    // a 30-minute block at the default zoom (64 px per hour) and the smallest block (18 px)
    expect(wide(32)).toMatchObject({
      form: 'line',
      small: true,
      showTime: false,
    });
    expect(wide(18)).toMatchObject({
      form: 'line',
      small: true,
      showTime: false,
    });
  });

  it('a tall block lets the title wrap over every line that has room above the time', () => {
    // one hour at 64 px: (64 − 12 − 16) / 16 = 2 lines; two hours: (128 − 28) / 16 = 6 lines
    expect(wide(64)).toMatchObject({
      form: 'stack',
      titleLines: 2,
      showTime: true,
    });
    expect(wide(128)).toMatchObject({
      form: 'stack',
      titleLines: 6,
      showTime: true,
    });
    expect(wide(60)).toMatchObject({ titleLines: 2 });
    expect(wide(59)).toMatchObject({ titleLines: 1 });
  });

  it('a narrow block (packed beside others, under 84 px) uses the height the same way, without the time', () => {
    expect(at(64, 83)).toMatchObject({
      form: 'stack',
      titleLines: 3,
      showTime: false,
    });
    expect(at(64, 84)).toMatchObject({
      form: 'stack',
      titleLines: 2,
      showTime: true,
    });
    // narrow and short: one small row
    expect(at(32, 60)).toMatchObject({
      form: 'line',
      small: true,
      showTime: false,
    });
    // the narrow padding counts in the text width
    expect(at(64, 70).textWidth).toBe(70 - 2 - 5 - 5 - 18);
  });

  it('without a clock time the title takes the time line too', () => {
    expect(at(64, 160, { hasTime: false })).toMatchObject({
      form: 'stack',
      titleLines: 3,
      showTime: false,
    });
  });

  // r14-ks (E22, N236): no grip any more – only the checkbox narrows the text, in every input mode
  it('the checkbox narrows only the text, not the lines; nothing else takes room at the right', () => {
    const plain = at(96, 160, { checkbox: false });
    const busy = at(96, 160, { checkbox: true });
    expect(plain.titleLines).toBe(busy.titleLines);
    expect(plain.textWidth).toBe(160 - 2 - 16);
    expect(busy.textWidth).toBe(160 - 2 - 16 - 18);
  });

  it('an unknown width counts as wide and leaves the text width open', () => {
    expect(at(64, undefined)).toMatchObject({
      showTime: true,
      textWidth: undefined,
    });
  });
});

// R13-U2-B4: two or three blocks side by side leave 15 to 50 px of text – the browser broke every word letter by letter there
describe('narrow text breaks only between words (R13-U2-B4)', () => {
  it('below 60 px of text width a title of several lines is words-only; from 60 px it wraps as before', () => {
    // 77 px wide (two side by side at 1440): 77 − 2 − 5 − 5 − 18 = 47 px of text
    expect(at(128, 77)).toMatchObject({ form: 'stack', titleLines: 7, showTime: false, textWidth: 47, wordsOnly: true });
    // 37.5 px (three side by side), too narrow for the checkbox
    expect(at(128, 37.5, { checkbox: false })).toMatchObject({ textWidth: 25.5, wordsOnly: true });
    // the bound itself: 60 px of text wraps, 59 px is words-only
    // (wide padding 8, checkbox 18: text = width − 36)
    expect(at(128, 96).wordsOnly).toBe(false);
    expect(at(128, 95).wordsOnly).toBe(true);
    expect(wide(128).wordsOnly).toBe(false);
  });

  it('one line only (short, or one line of room) keeps the plain cut with „…“; an unknown width is never words-only', () => {
    expect(at(32, 40, { checkbox: false })).toMatchObject({ form: 'line', wordsOnly: false });
    // narrow, 44 px: (44 − 12) / 16 = 2 lines without the time
    expect(at(44, 60, { checkbox: false })).toMatchObject({ titleLines: 2, wordsOnly: true });
    expect(at(43.9, 60, { checkbox: false }).wordsOnly).toBe(false);
    expect(at(128, undefined).wordsOnly).toBe(false);
  });

  it('the rows: the first lines; cut when more follow', () => {
    expect(blockTitleRows(['Parallel', 'eins', 'Hausverwaltung'], 7)).toEqual({ rows: ['Parallel', 'eins', 'Hausverwaltung'], cut: false });
    expect(blockTitleRows(['Zwei', 'Stunden', 'Workshop', 'mit', 'einem'], 3)).toEqual({ rows: ['Zwei', 'Stunden', 'Workshop'], cut: true });
    expect(blockTitleRows(['Zwei', 'Stunden'], 0.5)).toEqual({ rows: ['Zwei'], cut: true });
  });
});

// a monospaced measure: 7 px per character
const mono = (t: string) => Array.from(t).length * 7;

describe('wordBoundaryLines – never inside a word (R13-U2-B4)', () => {
  it('packs whole words greedily; a word wider than the line stands alone (the view cuts it)', () => {
    expect(wordBoundaryLines('Kochen mit Anna', 47, mono)).toEqual(['Kochen', 'mit', 'Anna']);
    expect(wordBoundaryLines('Kochen mit Anna', 63, mono)).toEqual(['Kochen', 'mit Anna']);
    expect(wordBoundaryLines('Parallel eins Hausverwaltung', 25, mono)).toEqual(['Parallel', 'eins', 'Hausverwaltung']);
    expect(wordBoundaryLines('Datenanalyse', 200, mono)).toEqual(['Datenanalyse']);
  });

  it('breaks after a dash before a letter, as the browser; leading and trailing spaces drop, line feeds force a line', () => {
    expect(wordBoundaryLines('App-Konzept', 40, mono)).toEqual(['App-', 'Konzept']);
    expect(wordBoundaryLines('App-Konzept', 100, mono)).toEqual(['App-Konzept']);
    expect(wordBoundaryLines('  zu   Ikea ', 100, mono)).toEqual(['zu   Ikea']);
    expect(wordBoundaryLines('Einkauf\nMilch', 200, mono)).toEqual(['Einkauf', 'Milch']);
    expect(wordBoundaryLines('', 50, mono)).toEqual(['']);
  });
});
