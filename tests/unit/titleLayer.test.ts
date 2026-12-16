// The drawn title over its unchanged field (r14-kt, KE2; core/layout/titleLayer): where a point falls in the plain title, where its
// caret stands, what Pos1, Ende, up and down mean in the drawn lines; natively the characters' boxes from the reported lines.

import { describe, expect, it } from 'vitest';

import { BREAK_MARK, SOFT_HYPHEN } from '@/core/layout/hyphenation';
import { caretAtPoint, caretBox, caretByKey, type CharBox, layerLines, markedBoxes, reportedChars } from '@/core/layout/titleLayer';

/** Characters 10 px wide in lines 20 px high; `lines` as the title's parts. */
function boxes(lines: readonly string[]): CharBox[] {
  return lines.flatMap((line, y) => Array.from({ length: line.length }, (_, x) => ({ left: x * 10, right: x * 10 + 10, top: y * 20, bottom: y * 20 + 16 })));
}
// „Nach‐ / mittag am / Montag“: the soft hyphen is no character of the title, the space hangs over the second line's end
const LINES = ['Nach', 'mittag am ', 'Montag'];
const TEXT = LINES.join('');
const CHARS = boxes(LINES);

describe('the lines and the caret at a point', () => {
  it('the lines are those of the boxes', () => {
    expect(layerLines(CHARS).map((l) => [l.start, l.end])).toEqual([[0, 4], [4, 14], [14, 20]]);
  });
  it('left half of a character: before it, right half: after it – in every line, also right behind a break in the word', () => {
    for (const [x, y, at] of [[2, 8, 0], [8, 8, 1], [12, 8, 1], [2, 28, 4], [8, 28, 5], [54, 28, 9], [56, 28, 10], [2, 48, 14], [58, 48, 20]] as const) {
      expect(caretAtPoint(TEXT, CHARS, x, y).at, `${x}|${y}`).toBe(at);
    }
  });
  it('behind a line’s end: its end, drawn there – not before the next line; the hanging space is left out', () => {
    expect(caretAtPoint(TEXT, CHARS, 300, 8)).toEqual({ at: 4, lineEnd: true });
    expect(caretAtPoint(TEXT, CHARS, 300, 28)).toEqual({ at: 13, lineEnd: true });
    expect(caretAtPoint(TEXT, CHARS, 300, 48)).toEqual({ at: 20, lineEnd: false });
  });
  it('above the first and below the last line: the nearest one; between two lines: the nearer one', () => {
    expect(caretAtPoint(TEXT, CHARS, 2, -50).at).toBe(0);
    expect(caretAtPoint(TEXT, CHARS, 2, 500).at).toBe(14);
    expect(caretAtPoint(TEXT, CHARS, 2, 17).at).toBe(0);
    expect(caretAtPoint(TEXT, CHARS, 2, 19.5).at).toBe(4);
  });
  it('never inside an emoji', () => {
    const text = 'a👍b';
    const chars = boxes(['a👍b']);
    for (let x = 0; x < 40; x += 1) expect([0, 1, 3, 4]).toContain(caretAtPoint(text, chars, x, 8).at);
  });
  it('no characters: the beginning', () => {
    expect(caretAtPoint('', [], 5, 5)).toEqual({ at: 0, lineEnd: false });
    expect(caretBox('', [], { at: 0, lineEnd: false })).toBeUndefined();
  });
});

describe('where the caret is drawn', () => {
  it('a place between two lines: at the end of the first or the beginning of the second', () => {
    expect(caretBox(TEXT, CHARS, { at: 4, lineEnd: true })).toEqual({ x: 40, top: 0, bottom: 16 });
    expect(caretBox(TEXT, CHARS, { at: 4, lineEnd: false })).toEqual({ x: 0, top: 20, bottom: 36 });
  });
  it('inside, at the end and at the beginning', () => {
    expect(caretBox(TEXT, CHARS, { at: 0, lineEnd: false })).toEqual({ x: 0, top: 0, bottom: 16 });
    expect(caretBox(TEXT, CHARS, { at: 9, lineEnd: false })).toEqual({ x: 50, top: 20, bottom: 36 });
    expect(caretBox(TEXT, CHARS, { at: 20, lineEnd: false })).toEqual({ x: 60, top: 40, bottom: 56 });
  });
  it('a marked stretch: one rectangle per line, without the hanging space', () => {
    expect(markedBoxes(TEXT, CHARS, 2, 16)).toEqual([
      { left: 20, right: 40, top: 0, bottom: 16 },
      { left: 0, right: 90, top: 20, bottom: 36 },
      { left: 0, right: 20, top: 40, bottom: 56 },
    ]);
    expect(markedBoxes(TEXT, CHARS, 5, 5)).toEqual([]);
  });
});

describe('the keys follow the drawn lines', () => {
  const at = (n: number, lineEnd = false) => ({ at: n, lineEnd });
  it('Pos1 and Ende', () => {
    expect(caretByKey(TEXT, CHARS, at(9), 'Home')).toEqual(at(4));
    expect(caretByKey(TEXT, CHARS, at(9), 'End')).toEqual(at(13, true));
    expect(caretByKey(TEXT, CHARS, at(4, true), 'Home')).toEqual(at(0));
    expect(caretByKey(TEXT, CHARS, at(16), 'End')).toEqual(at(20));
  });
  it('up and down keep the place in the line; beyond the first and last line the beginning and the end', () => {
    expect(caretByKey(TEXT, CHARS, at(6), 'ArrowUp')).toEqual(at(2));
    expect(caretByKey(TEXT, CHARS, at(6), 'ArrowDown')).toEqual(at(16));
    expect(caretByKey(TEXT, CHARS, at(2), 'ArrowUp')).toEqual(at(0));
    expect(caretByKey(TEXT, CHARS, at(16), 'ArrowDown')).toEqual(at(20));
    expect(caretByKey(TEXT, CHARS, at(12), 'ArrowUp')).toEqual(at(4, true));
  });
  it('every other key is the field’s', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'a', 'Enter', 'Escape', 'Delete']) expect(caretByKey(TEXT, CHARS, at(6), key)).toBeUndefined();
  });
});

describe('natively: the boxes from the reported lines', () => {
  const isMark = (c: string) => c === SOFT_HYPHEN || c === BREAK_MARK;
  const widthOf = (s: string) => s.length * 8;
  it('a line’s width shared out by the characters’ widths, the marks left out', () => {
    const chars = reportedChars(
      TEXT,
      [
        { text: `Nach${SOFT_HYPHEN}`, x: 0, y: 0, width: 40, height: 18 },
        { text: 'mittag am ', x: 0, y: 18, width: 90, height: 18 },
        { text: `Mon${SOFT_HYPHEN}tag`, x: 0, y: 36, width: 60, height: 18 },
      ],
      widthOf,
      isMark,
    )!;
    expect(chars).toHaveLength(TEXT.length);
    expect(chars[0]).toEqual({ left: 0, right: 10, top: 0, bottom: 18 });
    expect(chars[4]).toEqual({ left: 0, right: 10, top: 18, bottom: 36 });
    // the hanging space ends at the line's end
    expect(chars[13].right).toBe(90);
    expect(caretAtPoint(TEXT, chars, 52, 40).at).toBe(19);
  });
  it('another text’s report counts for nothing', () => {
    expect(reportedChars(TEXT, [{ text: 'Anders', x: 0, y: 0, width: 40, height: 18 }], widthOf, isMark)).toBeUndefined();
    expect(reportedChars(TEXT, [], widthOf, isMark)).toBeUndefined();
  });
});
