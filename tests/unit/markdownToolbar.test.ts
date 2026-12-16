// The toolbar's formats as core functions (r14-gl6, G-E14; N378): every button does what its key does
// and never deletes marked text – bold is Ctrl+B (wrapSelection, also off again), list and checkbox switch the prefix of the lines
// (toggleLinePrefix), code frames a selection (backticks in one line, a fence around several) or puts a fence with „code“ marked,
// the table comes as a block after the line's end with its first cell marked (insertTable). The expectations are derived from the
// input where a text is kept (L-…: never only that a placeholder is there).

import { describe, expect, it } from 'vitest';

import { CODE_PLACEHOLDER, insertTable, TABLE_BLOCK, type TextState, toggleCode, toggleLinePrefix, wrapSelection } from '../../src/core/domain/markdownEdit';

/** A state from a text with the selection written as „[“ and „]“ (or the caret as „|“). */
function st(marked: string): TextState {
  const caret = marked.indexOf('|');
  if (caret >= 0) return { text: marked.replace('|', ''), start: caret, end: caret };
  const start = marked.indexOf('[');
  const end = marked.indexOf(']') - 1;
  return { text: marked.replace('[', '').replace(']', ''), start, end };
}

/** The state written back the same way. */
function show(s: TextState): string {
  if (s.start === s.end) return `${s.text.slice(0, s.start)}|${s.text.slice(s.start)}`;
  return `${s.text.slice(0, s.start)}[${s.text.slice(s.start, s.end)}]${s.text.slice(s.end)}`;
}

describe('toggleLinePrefix: „Liste“ and „Checkbox“ switch the lines (G-E14)', () => {
  it('1 · the caret’s line gets the list prefix, the caret stays on its letter', () => {
    expect(show(toggleLinePrefix(st('ab|c'), '- '))).toBe('- ab|c');
  });

  it('2 · a list line loses it again (Ein- und Ausschalten)', () => {
    expect(show(toggleLinePrefix(st('- ab|c'), '- '))).toBe('ab|c');
  });

  it('3 · every line of a selection gets it; the selection stays on the text', () => {
    const text = 'Milch\nBrot\nKaffee';
    const out = toggleLinePrefix({ text, start: 0, end: text.length }, '- ');
    expect(out.text).toBe(text.split('\n').map((l) => `- ${l}`).join('\n'));
    expect(show(out)).toBe('- [Milch\n- Brot\n- Kaffee]');
  });

  it('4 · all lines with it: all lose it', () => {
    expect(show(toggleLinePrefix(st('[- a\n- b]'), '- '))).toBe('[a\nb]');
  });

  it('5 · mixed: the lines without it get it, the others keep theirs', () => {
    expect(toggleLinePrefix(st('[- a\nb]'), '- ').text).toBe('- a\n- b');
  });

  it('6 · a blank line in a selection of several lines stays blank', () => {
    expect(toggleLinePrefix(st('[a\n\nb]'), '- ').text).toBe('- a\n\n- b');
  });

  it('7 · an empty line with the caret: the prefix and the caret after it', () => {
    expect(show(toggleLinePrefix(st('|'), '- '))).toBe('- |');
    expect(show(toggleLinePrefix(st('a\n|'), '- [ ] '))).toBe('a\n- [ ] |');
  });

  it('8 · indentation stays: the prefix after it, and away again', () => {
    expect(show(toggleLinePrefix(st('    ab|c'), '- '))).toBe('    - ab|c');
    expect(show(toggleLinePrefix(st('    - ab|c'), '- '))).toBe('    ab|c');
  });

  it('9 · checkbox: on and off; a done task counts as a task', () => {
    expect(show(toggleLinePrefix(st('ab|c'), '- [ ] '))).toBe('- [ ] ab|c');
    expect(show(toggleLinePrefix(st('- [ ] ab|c'), '- [ ] '))).toBe('ab|c');
    expect(show(toggleLinePrefix(st('- [x] ab|c'), '- [ ] '))).toBe('ab|c');
  });

  it('10 · the other kind switches: a list line becomes a task, a task or a numbered line a list line', () => {
    expect(show(toggleLinePrefix(st('- ab|c'), '- [ ] '))).toBe('- [ ] ab|c');
    expect(show(toggleLinePrefix(st('- [ ] ab|c'), '- '))).toBe('- ab|c');
    expect(show(toggleLinePrefix(st('12. ab|c'), '- '))).toBe('- ab|c');
  });

  it('11 · a selection that ends right after a line break leaves the next line', () => {
    expect(toggleLinePrefix(st('[a\n]b'), '- ').text).toBe('- a\nb');
  });

  it('12 · the caret mid-line before „Kaffee“: the whole line switches, nothing is cut (PW-5)', () => {
    const before = 'Milch, Brot, Kaffee';
    const at = before.indexOf('Kaffee');
    const out = toggleLinePrefix({ text: before, start: at, end: at }, '- ');
    expect(out).toEqual({ text: `- ${before}`, start: at + 2, end: at + 2 });
  });

  it('13 · lines in a code fence stay code', () => {
    expect(toggleLinePrefix(st('[a\n```\nb\n```\nc]'), '- ').text).toBe('- a\n```\nb\n```\n- c');
  });
});

describe('toggleCode: „Code“ frames a selection or puts a fence (G-E14)', () => {
  it('1 · a selection in one line: backticks around it, the selection on the text; again: away', () => {
    const before = 'Milch, Brot, Kaffee';
    const word = 'Brot';
    const at = before.indexOf(word);
    const on = toggleCode({ text: before, start: at, end: at + word.length });
    expect(on.text).toBe(before.replace(word, `\`${word}\``));
    expect(on.text.slice(on.start, on.end)).toBe(word);
    expect(toggleCode(on).text).toBe(before);
  });

  it('2 · whitespace at the selection’s edges stays outside', () => {
    expect(show(toggleCode(st('a[ b ]c')))).toBe('a `[b]` c');
  });

  it('3 · a selection over several lines: a fence around the lines; again: away', () => {
    const before = 'x = 1\ny = 2';
    const on = toggleCode({ text: before, start: 0, end: before.length });
    expect(on.text).toBe(`\`\`\`\n${before}\n\`\`\``);
    expect(on.text.slice(on.start, on.end)).toBe(before);
    expect(toggleCode(on).text).toBe(before);
  });

  it('4 · without a selection in an empty field: a fence with „code“ marked inside', () => {
    expect(show(toggleCode(st('|')))).toBe(`\`\`\`\n[${CODE_PLACEHOLDER}]\n\`\`\``);
  });

  it('5 · without a selection on a line with text: the fence after the line, nothing cut; the text after it keeps its line', () => {
    expect(show(toggleCode(st('ab|c\ndef')))).toBe('abc\n```\n[code]\n```\ndef');
    expect(show(toggleCode(st('Milch, Brot, |Kaffee')))).toBe('Milch, Brot, Kaffee\n```\n[code]\n```');
  });

  it('6 · without a selection on a blank line: the fence there', () => {
    expect(show(toggleCode(st('a\n|\nb')))).toBe('a\n```\n[code]\n```\nb');
  });

  it('7 · a selection with a backtick inside: a longer run around it, spaced', () => {
    expect(toggleCode(st('[a`b]')).text).toBe('`` a`b ``');
  });
});

describe('insertTable: the table after the line’s end, never in place of a selection (G-E14)', () => {
  it('1 · the caret mid-line: the block after the line with a blank line before it, its first cell marked', () => {
    const before = 'Milch, Brot, Kaffee';
    const at = before.indexOf('Kaffee');
    const out = insertTable({ text: before, start: at, end: at });
    expect(out.text).toBe(`${before}\n\n${TABLE_BLOCK}`);
    expect(out.text.slice(out.start, out.end)).toBe('A');
  });

  it('2 · a selection is kept: the same block after its line', () => {
    const before = 'Milch, Brot, Kaffee';
    const at = before.indexOf('Brot');
    expect(insertTable({ text: before, start: at, end: at + 4 }).text).toBe(`${before}\n\n${TABLE_BLOCK}`);
  });

  it('3 · an empty field: the block alone, „A“ marked', () => {
    expect(show(insertTable(st('|')))).toBe(`| [A] | B |${TABLE_BLOCK.slice('| A | B |'.length)}`);
  });

  it('4 · text after the line: a blank line before and after the block', () => {
    expect(insertTable(st('|a\nb')).text).toBe(`a\n\n${TABLE_BLOCK}\n\nb`);
  });

  it('5 · a blank line there already: none doubled', () => {
    expect(insertTable(st('|a\n\nb')).text).toBe(`a\n\n${TABLE_BLOCK}\n\nb`);
    expect(insertTable(st('a\n\n|')).text).toBe(`a\n\n${TABLE_BLOCK}`);
  });

  it('6 · the last line of a selection over several lines decides', () => {
    expect(insertTable(st('[a\nb]\nc')).text).toBe(`a\nb\n\n${TABLE_BLOCK}\n\nc`);
  });
});

describe('bold = Ctrl+B (wrapSelection) for the button too (G-E14)', () => {
  it('without a selection „****“ with the caret between (PW-4: no second space, no „fett“)', () => {
    expect(show(wrapSelection(st('Anfang |'), '**'))).toBe('Anfang **|**');
  });

  it('a marked word framed, the rest kept; again: the marks away', () => {
    const before = 'Milch, Brot, Kaffee';
    const at = before.indexOf('Milch');
    const on = wrapSelection({ text: before, start: at, end: at + 5 }, '**');
    expect(on.text).toBe(before.replace('Milch', '**Milch**'));
    expect(wrapSelection(on, '**').text).toBe(before);
  });
});
