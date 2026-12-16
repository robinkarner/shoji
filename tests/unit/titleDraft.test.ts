// r13-k1 (N093, K-E1): what a title field takes from its input, and the line count the board lays out while a card's title
// is typed – a new count only when the lines change, never per character (core/layout/titleDraft).
import { describe, expect, it } from 'vitest';

import { TITLE_MAX_CHARS } from '../../src/core/domain/limits';
import { type DraftCount, draftLayoutTitle, lineBreaksToSpaces, nextDraftCount, normalizeTitle, opensDetailsOnInput, titleEdit, titleInput, titleInputCaret } from '../../src/core/layout/titleDraft';
import { wrapLineCount } from '../../src/core/layout/textWrap';

/** Monospaced stand-in for the browser's measure: 7 px per character. */
const measure = (s: string) => Array.from(s).length * 7;
/** Lines of a title at a width, wrapped like the board (core textWrap). */
const linesOf = (title: string, width: number) => wrapLineCount(title, width, measure);

describe('normalizeTitle', () => {
  it('collapses white space and trims, as the save does', () => {
    expect(normalizeTitle('  Arzt   anrufen \t morgen ')).toBe('Arzt anrufen morgen');
    expect(normalizeTitle('   ')).toBe('');
  });
});

// r14-gl4: the rule of r14-gl2's followStoredTitle went into the title session (tests/unit/titleSession.test.ts, followStoredInSession)

describe('titleInput', () => {
  it('turns each pasted line break into a space – the words stay apart (before: removed, „einszwei“)', () => {
    expect(titleInput('eins\nzwei')).toBe('eins zwei');
    expect(titleInput(`eins\r\nzwei\rdrei${String.fromCharCode(0x2028)}vier${String.fromCharCode(0x2029)}fünf`)).toBe('eins zwei drei vier fünf');
  });

  it('turns a run of line breaks with the white space around it into ONE space – a pasted list with blank lines (R13-K1-B1)', () => {
    expect(lineBreaksToSpaces('a\n\nb')).toBe('a b');
    expect(lineBreaksToSpaces('Einkauf\r\n\r\nMilch \n \n Brot\n')).toBe('Einkauf Milch Brot ');
    expect(titleInput('Einkauf\n\nMilch\n\nBrot')).toBe('Einkauf Milch Brot');
    // the field then shows what the save writes: nothing for the layout to miss
    expect(normalizeTitle(titleInput('Einkauf\n\nMilch\n\nBrot'))).toBe(titleInput('Einkauf\n\nMilch\n\nBrot'));
  });

  it('keeps spaces typed side by side (no keystroke is lost) and makes any other white space a space (a tab drew wide)', () => {
    expect(lineBreaksToSpaces('a  b')).toBe('a  b');
    expect(lineBreaksToSpaces(`a\tb${String.fromCharCode(0xa0)}c`)).toBe('a b c');
    expect(lineBreaksToSpaces('a\t\tb')).toBe('a  b');
  });

  it('is linear in a long run of white space (a paste of many blank lines)', () => {
    const run = `a${' '.repeat(50_000)}\n${' '.repeat(50_000)}b`;
    const t0 = performance.now();
    expect(lineBreaksToSpaces(run)).toBe('a b');
    expect(lineBreaksToSpaces(`a${' '.repeat(100_000)}b`)).toHaveLength(100_002);
    // generous bound: a quadratic scan of these runs takes seconds
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('keeps at most 120 characters: 300 pasted become 120', () => {
    const pasted = 'x'.repeat(300);
    expect(titleInput(pasted)).toHaveLength(TITLE_MAX_CHARS);
    expect(titleInput('y'.repeat(TITLE_MAX_CHARS))).toHaveLength(TITLE_MAX_CHARS);
    expect(titleInput('kurz')).toBe('kurz');
  });

  it('counts code points like validateItem: an emoji is one character', () => {
    const emoji = '🙂'.repeat(130);
    const cut = titleInput(emoji);
    expect(Array.from(cut)).toHaveLength(TITLE_MAX_CHARS);
    expect(cut.length).toBe(2 * TITLE_MAX_CHARS);
  });
});

describe('titleInputCaret', () => {
  it('puts the caret after a cleaned paste where the paste ended, each collapsed run counted once', () => {
    // „Arzt |“ + pasted „anrufen\n\nmorgen“ → caret at the end of the paste
    const raw = 'Arzt anrufen\n\nmorgen';
    const clean = titleInput(raw);
    expect(clean).toBe('Arzt anrufen morgen');
    expect(titleInputCaret(raw, raw.length, clean)).toBe(clean.length);
    // a paste in the middle: „Arzt| Termin“ + „\n\nanrufen\n“ → before „ Termin“'s word
    const mid = 'Arzt\n\nanrufen\n Termin';
    const midClean = titleInput(mid);
    expect(midClean).toBe('Arzt anrufen Termin');
    expect(titleInputCaret(mid, 'Arzt\n\nanrufen\n'.length, midClean)).toBe('Arzt anrufen '.length);
  });

  it('never beyond the cut text (300 pasted become 120)', () => {
    const raw = 'x'.repeat(300);
    const clean = titleInput(raw);
    expect(titleInputCaret(raw, 300, clean)).toBe(TITLE_MAX_CHARS);
    expect(titleInputCaret(raw, -3, clean)).toBe(0);
  });
});

describe('titleEdit', () => {
  const full = 'a'.repeat(TITLE_MAX_CHARS);

  it('counts the limit after the cleaning: a pasted list with blank lines keeps every word (maxLength cut it early, R13-K1-B1)', () => {
    const list = Array.from({ length: 30 }, (_, i) => `W${i}`).join('\n\n');
    expect(list.length).toBeGreaterThan(TITLE_MAX_CHARS);
    const edit = titleEdit(list, list.length);
    expect(edit.text).toBe(list.replace(/\n+/g, ' '));
    expect(Array.from(edit.text).length).toBeLessThanOrEqual(TITLE_MAX_CHARS);
    expect(edit.caret).toBe(edit.text.length);
  });

  it('within the limit: the cleaned text, the caret where the input ended', () => {
    expect(titleEdit('Arzt\n\nanrufen Termin', 'Arzt\n\nanrufen'.length)).toEqual({ text: 'Arzt anrufen Termin', caret: 'Arzt anrufen'.length });
  });

  it('beyond the limit only what was put in before the caret is cut – the text after it stays', () => {
    // 300 pasted at the end of „Arzt “: 120 in all, the caret at the end
    const end = titleEdit(`Arzt ${'x'.repeat(300)}`, 305);
    expect(end.text).toBe(`Arzt ${'x'.repeat(TITLE_MAX_CHARS - 5)}`);
    expect(end.caret).toBe(TITLE_MAX_CHARS);
    // pasted in the middle: „Arzt | morgen“ – „ morgen“ stays at the end
    const mid = titleEdit(`Arzt ${'y'.repeat(300)} morgen`, 305);
    expect(mid.text).toBe(`Arzt ${'y'.repeat(TITLE_MAX_CHARS - 12)} morgen`);
    expect(Array.from(mid.text)).toHaveLength(TITLE_MAX_CHARS);
    expect(mid.caret).toBe(TITLE_MAX_CHARS - 7);
  });

  it('refuses a keystroke into a full title, wherever the caret is', () => {
    expect(titleEdit(`${full}b`, TITLE_MAX_CHARS + 1).text).toBe(full);
    const before = `${'a'.repeat(60)}${'c'.repeat(60)}`;
    const typed = `${'a'.repeat(60)}b${'c'.repeat(60)}`;
    expect(titleEdit(typed, 61)).toEqual({ text: before, caret: 60 });
  });

  it('counts code points: 120 emoji fit, the 121st is refused', () => {
    const emoji = '🙂'.repeat(TITLE_MAX_CHARS);
    expect(titleEdit(emoji, emoji.length).text).toBe(emoji);
    expect(titleEdit(`${emoji}🙂`, emoji.length + 2).text).toBe(emoji);
  });

  it('more after the caret than fits (never from a field): cut at the end, as titleInput', () => {
    const edit = titleEdit('z'.repeat(200), 0);
    expect(edit.text).toBe('z'.repeat(TITLE_MAX_CHARS));
    expect(edit.caret).toBe(0);
  });
});

describe('draftLayoutTitle', () => {
  // 70 px: ten characters a line
  const w = 70;

  it('lays the draft out as it will be saved while that has as many lines as the field shows', () => {
    expect(draftLayoutTitle('Arzt  anrufen ', 'Arzt', w, linesOf)).toBe('Arzt anrufen');
    // spaces at the end hang over the line: no more lines, the save's text
    expect(draftLayoutTitle('abcd efghi     ', 'Arzt', w, linesOf)).toBe('abcd efghi');
  });

  it('counts the field’s own text where its spaces add a line – the field never scrolls (R13-K1-B1)', () => {
    // „abcd  efghi“ is eleven characters wide with both spaces: two lines in the field, one after the save
    const shown = 'abcd  efghi';
    expect(linesOf(shown, w)).toBe(2);
    expect(linesOf(normalizeTitle(shown), w)).toBe(1);
    expect(draftLayoutTitle(shown, 'Arzt', w, linesOf)).toBe(shown);
    // a space before the first word as well
    expect(draftLayoutTitle(' abcd efghi', 'Arzt', w, linesOf)).toBe(' abcd efghi');
    expect(linesOf(' abcd efghi', w)).toBe(2);
  });

  it('keeps the saved title while the field is empty (the save keeps it too)', () => {
    expect(draftLayoutTitle('  ', 'Arzt anrufen', w, linesOf)).toBe('Arzt anrufen');
  });
});

describe('nextDraftCount', () => {
  // 70 px: ten characters a line
  const width = 70;
  const input = (text: string, saved = 'Arzt') => ({ id: 'a', text, saved, width });

  it('stays null while the typed title has the saved title’s line count – nothing renders', () => {
    expect(nextDraftCount(null, input('Arzt'), linesOf)).toBeNull();
    expect(nextDraftCount(null, input('Arzt an'), linesOf)).toBeNull();
  });

  it('gives a new count when the line count changes, and keeps that object while it stays', () => {
    const two = nextDraftCount(null, input('Arzt anrufen'), linesOf);
    expect(two).toEqual({ id: 'a', title: 'Arzt anrufen' });
    expect(linesOf(two!.title, width)).toBe(2);
    // one more character, still two lines: the same object (React keeps the state, the board does not render)
    expect(nextDraftCount(two, input('Arzt anrufen!'), linesOf)).toBe(two);
    // a third line
    const three = nextDraftCount(two, input('Arzt anrufen wegen'), linesOf);
    expect(three).not.toBe(two);
    expect(linesOf(three!.title, width)).toBe(3);
    // back to the saved title's one line: a new count (the layout counts two lines until then)
    const one = nextDraftCount(three, input('Arzt'), linesOf);
    expect(one).toEqual({ id: 'a', title: 'Arzt' });
  });

  it('counts the draft cleaned as the save cleans it: spaces at the end add no line', () => {
    const saved = 'abcd efghi';
    // „abcd efghi“ fills one line of ten; trailing spaces hang over
    expect(nextDraftCount(null, input('abcd efghi     ', saved), linesOf)).toBeNull();
  });

  it('counts the field’s own lines where its spaces add one (R13-K1-B1: before, the card stayed a line short and scrolled)', () => {
    const saved = 'abcd efghi';
    // three spaces between the words: twelve characters, two lines in the field – the layout counts two, not the save's one
    const two = nextDraftCount(null, input('abcd   efghi', saved), linesOf);
    expect(two).toEqual({ id: 'a', title: 'abcd   efghi' });
    expect(linesOf(two!.title, width)).toBe(2);
    // the spaces typed away again: back to the save's one line
    expect(nextDraftCount(two, input('abcd efghi', saved), linesOf)).toEqual({ id: 'a', title: 'abcd efghi' });
  });

  it('ends with the edit: no field of this board (id undefined), the item gone or not on this board', () => {
    const two: DraftCount = { id: 'a', title: 'Arzt anrufen' };
    expect(nextDraftCount(two, { id: undefined, text: '', saved: undefined, width: undefined }, linesOf)).toBeNull();
    expect(nextDraftCount(two, { id: 'a', text: 'Arzt anrufen', saved: undefined, width }, linesOf)).toBeNull();
    expect(nextDraftCount(two, { id: 'a', text: 'Arzt anrufen', saved: 'Arzt', width: undefined }, linesOf)).toBeNull();
  });

  it('a count kept for another item does not count for this one', () => {
    const other: DraftCount = { id: 'b', title: 'ein sehr langer Titel' };
    expect(nextDraftCount(other, input('Arzt'), linesOf)).toBeNull();
    expect(nextDraftCount(other, input('Arzt anrufen'), linesOf)).toEqual({ id: 'a', title: 'Arzt anrufen' });
  });

  it('a changed width (details opened) compares at the new width', () => {
    const two = nextDraftCount(null, input('Arzt anrufen'), linesOf)!;
    // at 140 px the same draft fits one line, like the saved title: the count the layout uses is the kept draft's – one line now
    expect(nextDraftCount(two, { id: 'a', text: 'Arzt anrufen', saved: 'Arzt', width: 140 }, linesOf)).toBe(two);
  });
});

describe('opensDetailsOnInput (r13-ts1, N148 V500, TS1-E1)', () => {
  const typed = { id: 'n1', text: 'M', saved: 'Neue Aufgabe', fresh: true, openedFor: undefined };
  it('the first change of a new card’s title opens the details: a character, a paste, a deletion, an appointment’s title', () => {
    expect(opensDetailsOnInput(typed)).toBe(true);
    expect(opensDetailsOnInput({ ...typed, text: 'Milchreis kochen' })).toBe(true);
    expect(opensDetailsOnInput({ ...typed, text: '' })).toBe(true);
    expect(opensDetailsOnInput({ ...typed, text: 'X', saved: 'Neuer Termin' })).toBe(true);
  });
  it('no change of the text opens nothing: the field still shows the title it opened with (a measure of its lines, natively)', () => {
    expect(opensDetailsOnInput({ ...typed, text: 'Neue Aufgabe' })).toBe(false);
  });
  it('once per item: after the details opened for it, further keys do not open them again – another new card opens them anew', () => {
    expect(opensDetailsOnInput({ ...typed, text: 'Mi', openedFor: 'n1' })).toBe(false);
    expect(opensDetailsOnInput({ ...typed, id: 'n2', openedFor: 'n1' })).toBe(true);
  });
  it('only a card just created, only a title of this board, only an item that exists', () => {
    expect(opensDetailsOnInput({ ...typed, fresh: false }), 'an existing card typed in after a click').toBe(false);
    expect(opensDetailsOnInput({ ...typed, id: undefined }), 'a title of another view or none').toBe(false);
    expect(opensDetailsOnInput({ ...typed, saved: undefined }), 'the item is gone').toBe(false);
  });
});
