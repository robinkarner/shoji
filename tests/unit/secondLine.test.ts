// The second line of an element (r14-zz, Auftrag runde14-1.1-marke-1 Paket ZZ, acceptance (a); core/layout/secondLine): what is left
// out at which width, in the calendar's block (KE14) and on the board's card (KE15) – with the widths of the app's own fonts (Inter's
// table, JetBrains Mono 0.6 em), so the numbers are the ones the views reckon with. Also the shorter forms of a routine's rows
// (core/recurrence/face), the width of „~2 h“ and the native font size (NATIV-3).
import { describe, expect, it } from 'vitest';

import { metaParts } from '../../src/core/domain/placement';
import { type BlockLineInput, blockLine, blockLineWidth, blockSignAir, cardLineAt, type CardLineFacts, cardLineLevel, cardLineSteps, cardLineText, cardLineWidth, formLevel, type LineMeasure } from '../../src/core/layout/secondLine';
import { MONO_EM, NARROW_SPACE, nativeFontSize, nativeMonoAdvance, textWidth } from '../../src/core/layout/textWidth';
import { dayLineForms, todayHeadForms } from '../../src/core/recurrence/face';

// ------------------------------------------------------------------------------------------------------------ calendar block

const mono12 = (s: string) => s.length * MONO_EM * 12;
/** A block's time line in the compact form: „18:30–19:30“ (79.2 px), the start 36 px, signs of 12 px, gaps of 4. */
const block = (room: number, o: Partial<BlockLineInput> = {}): BlockLineInput => ({ room, air: 0, whole: mono12('18:30–19:30'), start: mono12('18:30'), sign: 12, gap: 4, labelName: 0, label: false, note: false, repeat: false, docs: false, ...o });
/** What the line shows, as a short word: „ganz“/„Beginn“ and the signs L (name), l (symbol), n (note), r (Repeat), d (documents). */
const says = (i: BlockLineInput): string => {
  const l = blockLine(i);
  return `${l.time === 'whole' ? 'ganz' : 'Beginn'}${l.label === 'name' ? ' L' : l.label === 'sign' ? ' l' : ''}${l.note ? ' n' : ''}${l.repeat ? ' r' : ''}${l.docs ? ' d' : ''}`;
};

describe('a block’s time line (KE14): note, category, paperclip, Repeat, then the end – the start always stands', () => {
  const full = { label: true, note: true };
  // [room, the block's content, what it shows] – the rooms of the widths in the acceptance: 1180t 97 px, 820t 82 px, 390 and 360 in
  // three days 98 and 78 px, the desktop 130 px and more
  it.each<[string, number, Partial<BlockLineInput>, string]>([
    ['everything fits: nothing changes', 111.2, full, 'ganz l n'],
    ['1180t „Laufen“ ♡ ≡ (97 px): the note’s sign goes, ♡ stands whole', 97, full, 'ganz l'],
    ['1180t „Mittag mit Jonas“ (97 px): the note’s sign alone fits', 97, { note: true }, 'ganz n'],
    ['one sign needs 95.2 px', 95.2, { note: true }, 'ganz n'],
    ['1 px less: the sign goes, the time stays whole', 94.2, { note: true }, 'ganz'],
    ['820t (82 px): note and category go, the time is whole', 82, full, 'ganz'],
    // R14-ZZ-B2, R14-ZZ-G1: Repeat and the paperclip give way before the end – every block of the week shows its whole time
    ['820t „Wocheneinkauf“ with Repeat (82 px): Repeat goes, the time is whole', 82, { repeat: true }, 'ganz'],
    ['820t with a paperclip (82 px): it goes, the time is whole', 82, { docs: true, note: true }, 'ganz'],
    ['1180t Wocheneinkauf with Repeat (97 px)', 97, { repeat: true }, 'ganz r'],
    ['1180t with Repeat and paperclip (97 px): the paperclip goes first', 97, { repeat: true, docs: true }, 'ganz r'],
    ['390 three days (98 px): the time with one sign', 98, { ...full, docs: true }, 'ganz d'],
    ['360 three days (78 px): the start alone', 78, full, 'Beginn'],
    ['360 three days with documents and Repeat (78 px): nothing comes back', 78, { repeat: true, docs: true, note: true }, 'Beginn'],
    ['a narrow block (52 px, its time is the start): the paperclip goes before Repeat', 52.5, { whole: 36, repeat: true, docs: true }, 'ganz r'],
    ['a narrow block (40 px): the start alone', 40, { whole: 36, repeat: true, docs: true }, 'ganz'],
    // R14-ZZ-G3: a sign at the line's end may stand in the padding, 4 px before the edge (a block's 8 px and its border: 5 px more)
    ['1024 „Laufen“ ♡ ≡ (107 px and 5): both stand, as before', 107, { ...full, air: 5 }, 'ganz l n'],
    ['… 1 px less than they need: the note’s sign goes', 105.2, { ...full, air: 5 }, 'ganz l'],
    ['820t (82 px and 5): no sign fits beside the time', 82, { ...full, air: 5 }, 'ganz'],
    ['the air is no room for the time itself: 78 px and 5 hold the start alone', 78, { ...full, air: 5 }, 'Beginn'],
    ['nor for the category’s name at the line’s end', 140, { label: true, labelName: 60, air: 5 }, 'ganz l'],
    ['but for a sign after it', 156, { label: true, labelName: 60, note: true, air: 5 }, 'ganz L n'],
    ['nothing fits: the start still stands', 20, { ...full, repeat: true, docs: true }, 'Beginn'],
    ['the category with its name (60 px) fits', 150, { label: true, labelName: 60 }, 'ganz L'],
    ['its name gives way to the symbol', 140, { label: true, labelName: 60 }, 'ganz l'],
  ])('%s', (_name, room, o, expected) => {
    expect(says(block(room, o))).toBe(expected);
  });

  it('what stands never needs more than the room, except the bare start; a fixed order – with less room never more', () => {
    for (const o of [full, { label: true, labelName: 70, note: true, repeat: true, docs: true }, { note: true, docs: true }]) {
      let before = Number.POSITIVE_INFINITY;
      for (let room = 180; room >= 20; room -= 0.5) {
        const i = block(room, o);
        const l = blockLine(i);
        const w = blockLineWidth(i, l);
        if (w > room + 0.1) expect(l).toEqual({ time: 'start', label: 'none', note: false, repeat: false, docs: false });
        expect(w).toBeLessThanOrEqual(before + 1e-9);
        before = w;
        // the order: a category without the note's sign never comes the other way round, no end without both
        if (l.note) expect(l.label !== 'none' || !o.label).toBe(true);
        if (l.time === 'start') expect([l.label, l.note, l.docs, l.repeat]).toEqual(['none', false, false, false]);
        // the paperclip never stands where Repeat had to go
        if (i.repeat && l.docs) expect(l.repeat).toBe(true);
      }
    }
  });

  it('the air of a block: its padding and border less 4 px; a narrow block’s padding leaves 2, a narrow day’s none', () => {
    expect([blockSignAir(8, 1), blockSignAir(5, 1), blockSignAir(1, 1)]).toEqual([5, 2, 0]);
  });
});

// ---------------------------------------------------------------------------------------------------------------- board card

const M: LineMeasure = {
  ui: (s) => textWidth(s, 'regular', 13),
  mono: (s) => s.length * MONO_EM * 13,
  estimate: (s) => s.split(' ').reduce((w, p) => w + p.length * MONO_EM * 12, 0) + (s.split(' ').length - 1) * textWidth(NARROW_SPACE, 'regular', 12),
};
const RANGES = [{ id: 'abend', name: 'Abend', from: '18:00', to: '22:00', order: 0 }, { id: 'vm', name: 'Vormittag', from: '08:00', to: '12:00', order: 1 }, { id: 'nm', name: 'Nachmittag', from: '13:00', to: '18:00', order: 2 }];
/** Thursday 3 December 2026 – the board's „heute“ in the pictures. */
const TODAY = '2026-12-03';
const FRI = '2026-12-04';
const facts = (item: Parameters<typeof metaParts>[0], o: Partial<CardLineFacts> & { since?: 1 | 2 | 3 | 4 | 5 | 6 | 7 } = {}): CardLineFacts => {
  const { since, ...rest } = o;
  return { parts: metaParts(item, RANGES, false, since, false, TODAY), gap: 8, ...rest };
};
/** What the line reads at `room`: its text, the estimate after it, and the signs l (category), n (note), c (paperclip). */
const reads = (f: CardLineFacts, room: number): string => {
  const l = cardLineAt(f, cardLineLevel(f, room, M));
  const text = cardLineText(l);
  const est = l.estimate ? `${text ? ' · ' : ''}${l.estimate}` : '';
  return `${text}${est}${f.label && l.label === 'none' ? ' −l' : ''}${f.note && !l.note ? ' −n' : ''}${f.clip && !l.clip ? ' −c' : ''}`;
};

describe('a card’s line (KE15): estimate, range, then the weekday – the day and the time stay whole', () => {
  // the rooms: 1440 beside the details 113 px, the iPad's least column 151 px, the desktop's least column 93 px, the phone about 280
  it.each<[string, CardLineFacts, number, string]>([
    ['1440: everything fits', facts({ date: '2026-11-30', timeRangeId: 'abend' }, { estimate: '~15 min' }), 160, 'Mo · Abend · ~15 min'],
    ['beside the details (P03 „Mo · … · ~15 min“): the estimate goes', facts({ date: '2026-11-30', timeRangeId: 'abend' }, { estimate: '~15 min' }), 113, 'Mo · Abend'],
    ['narrower: the range goes whole', facts({ date: '2026-11-30', timeRangeId: 'vm' }, { estimate: '~2 h' }), 70, 'Mo'],
    ['P03 „mor… · ~1 h 30“: 113 px hold it', facts({ date: FRI }, { estimate: '~1 h 30' }), 113, 'morgen · ~1 h 30'],
    ['„morgen“ without the estimate', facts({ date: FRI }, { estimate: '~1 h 30' }), 90, 'morgen'],
    ['„morgen“ turns into the weekday', facts({ date: FRI }, { estimate: '~1 h 30' }), 40, 'Fr'],
    ['„heute · Abend“ whole', facts({ date: TODAY, timeRangeId: 'abend' }), 113, 'heute · Abend'],
    ['„heute · Nachmittag“ without its range', facts({ date: TODAY, timeRangeId: 'nm' }), 93, 'heute'],
    ['„heute“ → „Do“', facts({ date: TODAY, timeRangeId: 'nm' }), 30, 'Do'],
    ['P03 „seit Di · Nac…“', facts({ date: '2026-12-01', timeRangeId: 'nm' }, { since: 2 }), 93, 'seit Di'],
    ['„seit Di“ → „Di“', facts({ date: '2026-12-01', timeRangeId: 'nm' }, { since: 2 }), 30, 'Di'],
    ['a clock time: whole', facts({ date: FRI, start: '12:30', end: '13:00' }), 150, 'morgen · 12:30–13:00'],
    ['the end goes first (GF9)', facts({ date: FRI, start: '12:30', end: '13:00' }), 113, 'morgen · 12:30'],
    ['then the word turns into the weekday', facts({ date: FRI, start: '12:30', end: '13:00' }), 80, 'Fr 12:30'],
    ['„seit Mo 09:00“ keeps its day as „Mo 09:00“', facts({ date: '2026-11-30', start: '09:00', end: '10:00' }, { since: 1 }), 80, 'Mo 09:00'],
    ['the day beside the time is the last to go', facts({ date: '2026-12-01', start: '09:00', end: '10:00' }), 45, '09:00'],
    ['with category and note the line gives way before its signs', facts({ date: FRI, start: '12:15', end: '13:00' }, { label: 12, note: 12 }), 97, 'Fr 12:15'],
    ['then the note’s sign, then the category’s symbol', facts({ date: FRI, start: '12:15', end: '13:00' }, { label: 12, note: 12 }), 80, 'Fr 12:15 −n'],
    ['… and the day stays', facts({ date: FRI, start: '12:15', end: '13:00' }, { label: 12, note: 12 }), 62, 'Fr 12:15 −l −n'],
    ['an estimate alone beside a category', facts({}, { estimate: '~2 h', label: 12 }), 60, '~2 h'],
    ['a routine’s pattern stands whole or not at all', facts({}, { pattern: 'jede Woche', signs: 60, after: 'ausgelassen' }), 150, 'jede Woche'],
    ['no room for it beside flame and goal', facts({}, { pattern: 'jede Woche', signs: 60 }), 100, ''],
    ['a routine’s note after the day, then before the word', facts({ date: TODAY }, { after: 'ausgelassen' }), 130, 'heute · ausgelassen'],
    ['flame and goal give way before the day (they wrap away by layout)', facts({ date: TODAY }, { signs: 70 }), 50, 'Do'],
  ])('%s', (_name, f, room, expected) => {
    expect(reads(f, room)).toBe(expected);
  });

  it('never a part cut: what stands fits the room at every width down to the shortest line; a fixed order, nothing comes back', () => {
    const many = [
      facts({ date: FRI, timeRangeId: 'nm' }, { estimate: '~1 h 30', label: 12, note: 12, clip: 23 }),
      facts({ date: TODAY, start: '09:00', end: '10:30' }, { label: 12, note: 12, after: 'ausgelassen' }),
      facts({ date: '2026-12-01', timeRangeId: 'vm' }, { since: 2, estimate: '~45 min' }),
      facts({}, { pattern: 'alle 2 Wochen', signs: 64, estimate: '~2 h' }),
    ];
    for (const f of many) {
      const last = cardLineSteps(f);
      let before = 0;
      for (let room = 320; room >= 10; room -= 0.5) {
        const level = cardLineLevel(f, room, M);
        expect(level).toBeGreaterThanOrEqual(before);
        before = level;
        if (level < last) expect(cardLineWidth(f, level, M)).toBeLessThanOrEqual(room + 0.1);
      }
      expect(before).toBe(last);
    }
  });

  it('the category’s name gives way first: the symbol alone as soon as anything else is gone – its room brings no letters back', () => {
    const f = facts({ date: FRI, start: '12:15', end: '13:00' }, { label: 12, note: 12 });
    const label = (room: number) => cardLineAt(f, cardLineLevel(f, room, M)).label;
    // everything fits beside the symbol: the name takes what is left (by layout)
    expect([300, 186].map(label)).toEqual(['name', 'name']);
    // the end is gone (47 px are free again): still the symbol alone, down to the narrowest line
    expect([180, 140, 97, 80].map(label)).toEqual(['sign', 'sign', 'sign', 'sign']);
    expect(label(62)).toBe('none');
  });

  // r14-bf (P69, KE17): „F…“ – less than four letters of the name is no name
  it('a name that would keep less than its least width gives way to its symbol first, before anything else goes', () => {
    const f = facts({ date: FRI, start: '12:15', end: '13:00' }, { label: 12, labelName: 50, note: 12 });
    const at = (room: number) => cardLineAt(f, cardLineLevel(f, room, M));
    const whole = cardLineWidth(f, 0, M);
    expect(at(whole).label).toBe('name');
    // one px less: the symbol alone, everything else still stands
    expect(at(whole - 1)).toMatchObject({ label: 'sign', end: '–13:00', note: true });
    expect(cardLineWidth(f, 0, M) - cardLineWidth(f, 1, M)).toBe(50 - 12);
    // without the least width as before: the name gives way by layout alone
    expect(cardLineAt({ ...f, labelName: undefined }, cardLineLevel({ ...f, labelName: undefined }, whole - 1, M)).label).toBe('name');
  });

  it('R14-ZZ-G4: a sign at the line’s end may reach 2 px beyond the text area (4 px to the circle); the text never', () => {
    // „☆ Di 09:00 📎2“ needs 12 + 8 + 55 + 8 + 22 px; the category came back only with the last pixel
    const f = facts({ date: '2026-12-01', start: '09:00', end: '10:00' }, { label: 12, note: 12, clip: 22.2, air: 2 });
    const needs = cardLineWidth(f, 2, M);
    expect(reads(f, needs - 1.5)).toBe('Di 09:00 −n');
    expect(reads({ ...f, air: 0 }, needs - 1.5)).toBe('Di 09:00 −l −n');
    expect(reads(f, needs - 2.5)).toBe('Di 09:00 −l −n');
    // a line that ends with text, and one that ends with flame and goal, keep the text area
    const text = facts({ date: TODAY, timeRangeId: 'abend' }, { air: 2 });
    expect(reads(text, cardLineWidth(text, 0, M) - 1)).toBe('heute');
    const live = facts({}, { pattern: 'jede Woche', note: 12, signs: 60, air: 2 });
    expect(reads(live, cardLineWidth(live, 0, M) - 1)).toBe('');
  });

  it('with room for everything the line is the meta line as before (placement metaParts)', () => {
    expect(reads(facts({ date: TODAY, start: '09:00', end: '10:00' }), 400)).toBe('heute · 09:00–10:00');
    expect(reads(facts({ date: '2026-12-01', start: '09:00', end: '10:00' }), 400)).toBe('Di 09:00–10:00');
    expect(reads(facts({ date: '2026-12-01', timeRangeId: 'abend' }, { estimate: '~45 min', label: 12, note: 12, clip: 23 }), 400)).toBe('Di · Abend · ~45 min');
    expect(reads(facts({}), 400)).toBe('');
  });
});

// -------------------------------------------------------------------------------------------------------------- routine rows

describe('a routine’s rows: the day is never cut (KE15, „nächster: m…“)', () => {
  const ui12 = (s: string) => textWidth(s, 'regular', 12);
  const at = (forms: string[], room: number) => forms[formLevel(forms, room, ui12)];

  it('„nächster: morgen“ → „nächster: Fr“ → „Fr“', () => {
    const forms = todayHeadForms({ kind: 'note', head: 'nächster: morgen' }, TODAY);
    expect(forms).toEqual(['nächster: morgen', 'nächster: Fr', 'Fr']);
    expect([120, 85, 40].map((room) => at(forms, room))).toEqual(['nächster: morgen', 'nächster: Fr', 'Fr']);
    expect(todayHeadForms({ kind: 'note', head: 'nächster: Sa' }, TODAY)).toEqual(['nächster: Sa', 'Sa']);
  });

  it('„heute · 2/3“ → „Do · 2/3“ → „Do“; a head without a day has its short form, at the very end nothing', () => {
    expect(todayHeadForms({ kind: 'check', head: 'heute · 2/3' }, TODAY)).toEqual(['heute · 2/3', 'Do · 2/3', 'Do']);
    expect(todayHeadForms({ kind: 'check', head: 'heute' }, TODAY)).toEqual(['heute', 'Do']);
    expect(todayHeadForms({ kind: 'note', head: 'pausiert bis 4.12.' }, TODAY)).toEqual(['pausiert bis 4.12.', 'pausiert', '']);
    expect(todayHeadForms({ kind: 'note', head: 'diese Woche nichts mehr' }, TODAY)).toEqual(['diese Woche nichts mehr', 'nichts mehr', '']);
    expect(todayHeadForms({ kind: 'note', head: 'Woche geschafft' }, TODAY)).toEqual(['Woche geschafft', 'geschafft', '']);
    expect(todayHeadForms({ kind: 'note', head: 'diese Woche ausgelassen' }, TODAY)).toEqual(['diese Woche ausgelassen', 'ausgelassen', '']);
  });

  it('the days of an appointment series: weekdays, then the days alone, then their number – no half time', () => {
    const forms = dayLineForms('Di 18:00 · heute 18:00 · morgen 18:00', TODAY);
    expect(forms).toEqual(['Di 18:00 · heute 18:00 · morgen 18:00', 'Di 18:00 · Do 18:00 · Fr 18:00', 'Di · Do · Fr', '3 Tage']);
    expect([220, 170, 100, 30].map((room) => at(forms, room))).toEqual([forms[0], forms[1], forms[2], forms[3]]);
    expect(dayLineForms('heute 18:00', TODAY)).toEqual(['heute 18:00', 'Do 18:00', 'Do']);
  });
});

// ------------------------------------------------------------------------------------------------------- widths of the fonts

describe('the widths the line is reckoned with', () => {
  it('a narrow space is drawn narrower than a space and far narrower than one in mono („~2 h“, P39)', () => {
    expect(textWidth(NARROW_SPACE, 'regular', 12)).toBeCloseTo(2.18, 2);
    expect(textWidth(' ', 'regular', 12)).toBeGreaterThan(3);
    expect(MONO_EM * 12).toBeCloseTo(7.2, 5);
  });

  it('Android draws 13 dp at 2.625 px/dp with 35 px: „12:30“ is 40 dp wide, not 39 (NATIV-3 „12:…“); iOS as reckoned', () => {
    const android = { fontScale: 1, pixelRatio: 2.625, android: true };
    expect(nativeFontSize(13, android)).toBeCloseTo(35 / 2.625, 6);
    expect(5 * nativeMonoAdvance(13, android)).toBeCloseTo(40, 6);
    const ios = { fontScale: 1, pixelRatio: 3, android: false };
    expect(5 * nativeMonoAdvance(13, ios)).toBeCloseTo(39, 6);
    // the system's text size enlarges both
    expect(nativeFontSize(12, { ...ios, fontScale: 1.2 })).toBeCloseTo(14.4, 6);
    expect(nativeFontSize(12, { fontScale: 1, pixelRatio: 3, android: true })).toBe(12);
  });
});
