// r13-u1 (Anforderung 6): the short note up to 1,000 characters (code points), the hint from 280; the field takes no more – a
// paste is cut, typing beyond is refused – while a note already longer (import, older device) loses nothing.

import { describe, expect, it } from 'vitest';

import { NOTE_MAX_CHARS } from '../../src/core/domain/limits';
import { limitNoteChange, NOTE_HINT_CHARS, noteChars, noteLimitState } from '../../src/core/domain/noteLimit';

const x = (n: number) => 'x'.repeat(n);

describe('noteLimitState', () => {
  it('free below 280, the hint from 280, the limit at 1,000', () => {
    expect(NOTE_MAX_CHARS).toBe(1000);
    expect(NOTE_HINT_CHARS).toBe(280);
    expect(noteLimitState('')).toBe('free');
    expect(noteLimitState(x(279))).toBe('free');
    expect(noteLimitState(x(280))).toBe('hint');
    expect(noteLimitState(x(999))).toBe('hint');
    expect(noteLimitState(x(1000))).toBe('limit');
    expect(noteLimitState(x(1500))).toBe('limit');
  });

  it('counts code points: an emoji is one character, like the title', () => {
    expect(noteChars('👍🏽a')).toBe(3);
    expect(noteLimitState('😀'.repeat(280))).toBe('hint');
    expect(noteLimitState('😀'.repeat(999))).toBe('hint');
  });
});

describe('limitNoteChange', () => {
  it('within the limit: taken as it is', () => {
    expect(limitNoteChange('ab', 'abc')).toEqual({ text: 'abc', inserted: 1, dropped: 0 });
    expect(limitNoteChange(x(999), x(1000))).toEqual({ text: x(1000), inserted: 1, dropped: 0 });
  });

  it('typing at the limit is refused; a paste is cut to the limit at its place', () => {
    expect(limitNoteChange(x(1000), x(1001))).toEqual({ text: x(1000), inserted: 1, dropped: 1 });
    const prev = `${x(990)}END`;
    const r = limitNoteChange(prev, `${x(500)}0123456789ABCDEF${x(490)}END`);
    expect(r.text).toBe(`${x(500)}0123456${x(490)}END`);
    expect(noteChars(r.text)).toBe(1000);
    expect(r).toMatchObject({ inserted: 16, dropped: 9 });
  });

  it('a paste replacing a selection counts what goes', () => {
    const prev = `${x(995)}abcde`;
    expect(limitNoteChange(prev, `${x(995)}0123456789`).text).toBe(`${x(995)}01234`);
  });

  it('never cuts inside an emoji', () => {
    const r = limitNoteChange(x(998), `${x(998)}😀😀😀`);
    expect(r.text).toBe(`${x(998)}😀😀`);
    expect(r.dropped).toBe(1);
  });

  it('a note already longer (import, older device): shortening and replacing are taken, growing is not', () => {
    const long = x(1500);
    expect(limitNoteChange(long, x(1499)).text).toBe(x(1499));
    expect(limitNoteChange(long, `${x(1499)}y`).text).toBe(`${x(1499)}y`);
    expect(limitNoteChange(long, `${long}y`)).toEqual({ text: long, inserted: 1, dropped: 1 });
  });
});
