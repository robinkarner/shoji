// r13-g32 (Auftrag runde13-gestaltung Paket G32, G32-E2 and E3): the short note in the card – what a card shows of its note, the
// fixed addition of the line to the card's height (through cardHeight's `extra`, like a routine's rows), the meta line's rule with
// the line shown (the sign goes), the landing height with the line, the line's text and the test switch.

import { describe, expect, it } from 'vitest';

import { CARD_NOTE_TEXT_MAX, CARD_NOTES_FLAG, cardNoteExtra, cardNoteFace, cardNoteLineHeight, cardNotesFlagValue, cardNotesFromFlag, cardNoteText } from '../../src/core/layout/cardNote';
import { cardHeight, cardHeightOtherMeta, DENSITY, type Density } from '../../src/core/layout/density';
import { landHeight } from '../../src/core/layout/landHeight';
import { hasMetaLine, keepsMetaLine } from '../../src/core/layout/metaLine';
import { routineExtraHeight } from '../../src/core/layout/routineCard';
import { CARD_NOTES_SWITCH, cardNotesSwitch } from '../../src/dev/cardNotesSwitch';

const DENSITIES: Density[] = ['compact', 'comfortable'];
const facts = { dated: false, docs: false, routine: false, label: false };

describe('cardNoteFace: the sign (off) or the line (on), never both', () => {
  it('without a note neither, with the choice off the sign, on the line', () => {
    expect(cardNoteFace(false, false)).toEqual({ sign: false, line: false });
    expect(cardNoteFace(false, true)).toEqual({ sign: false, line: false });
    expect(cardNoteFace(true, false)).toEqual({ sign: true, line: false });
    expect(cardNoteFace(true, true)).toEqual({ sign: false, line: true });
  });
});

describe('height: the line is a fixed addition through extra', () => {
  for (const d of DENSITIES) {
    const m = DENSITY[d];
    it(`${d}: the line's height is the meta line's (margin + height)`, () => {
      expect(cardNoteLineHeight(d)).toBe(m.metaMarginTop + m.metaLineHeight);
      expect(cardNoteExtra(true, d)).toBe(cardNoteLineHeight(d));
      expect(cardNoteExtra(false, d)).toBe(0);
    });

    it(`${d}: off, every card as tall as before (the extra is 0, the sign keeps the meta line)`, () => {
      for (const lines of [1, 2, 3]) {
        for (const dated of [false, true]) {
          const note = cardNoteFace(true, false);
          const meta = hasMetaLine({ ...facts, dated, note: note.sign });
          expect(cardHeight(lines, meta, d, cardNoteExtra(note.line, d))).toBe(cardHeight(lines, true, d));
          const none = cardNoteFace(false, false);
          expect(cardHeight(lines, hasMetaLine({ ...facts, dated, note: none.sign }), d, cardNoteExtra(none.line, d))).toBe(cardHeight(lines, dated, d));
        }
      }
    });

    it(`${d}: on, a note alone is as tall as with the sign (the line takes the meta line's place)`, () => {
      for (const lines of [1, 2, 3]) {
        const on = cardNoteFace(true, true);
        expect(hasMetaLine({ ...facts, note: on.sign }), 'no meta line for the note').toBe(false);
        const h = cardHeight(lines, hasMetaLine({ ...facts, note: on.sign }), d, cardNoteExtra(on.line, d));
        expect(h).toBe(cardHeight(lines, true, d));
        // title, paddings and the line (above the least height, which a one-line card without anything fills)
        expect(h).toBe(lines * m.titleLineHeight + 2 * m.cardPaddingVertical + cardNoteLineHeight(d));
      }
    });

    it(`${d}: on, a note beside a date, documents or a label: one line more`, () => {
      const on = cardNoteFace(true, true);
      for (const extraFacts of [{ dated: true }, { docs: true }, { label: true }, { routine: true }]) {
        const meta = hasMetaLine({ ...facts, ...extraFacts, note: on.sign });
        expect(meta).toBe(true);
        expect(cardHeight(1, meta, d, cardNoteExtra(on.line, d))).toBe(cardHeight(1, true, d) + cardNoteLineHeight(d));
      }
    });

    it(`${d}: the line adds to a routine's rows (one extra for both)`, () => {
      const extra = routineExtraHeight(2, d) + cardNoteExtra(true, d);
      expect(cardHeight(2, false, d, extra)).toBe(cardHeight(2, false, d, routineExtraHeight(2, d)) + cardNoteLineHeight(d));
    });

    it(`${d}: the other height for a drop reads the title back past the line (cardHeightOtherMeta with the same extra)`, () => {
      for (const lines of [1, 2, 4]) {
        const extra = cardNoteExtra(true, d);
        const withMeta = cardHeight(lines, true, d, extra);
        const without = cardHeight(lines, false, d, extra);
        expect(cardHeightOtherMeta(withMeta, true, d, extra)).toBe(without);
        expect(cardHeightOtherMeta(without, false, d, extra)).toBe(withMeta);
      }
    });
  }

  it('landing: with the line the note no longer keeps the meta line – a date the target takes away goes, the line stays', () => {
    const d: Density = 'comfortable';
    const extra = cardNoteExtra(true, d);
    // a dated card with a note, the line on: lifted with its meta line (the date), dropped into „Allgemein“ of a column whose
    // compartment has its day (it loses the date) – it lands without the meta line, but with the note's line
    const on = cardNoteFace(true, true);
    const carried = { docs: false, routine: false, note: on.sign };
    expect(keepsMetaLine(carried)).toBe(false);
    const h = cardHeight(1, true, d, extra);
    const other = cardHeightOtherMeta(h, true, d, extra);
    const meta = { fixed: keepsMetaLine(carried), day: 3, labelColumn: '' };
    expect(landHeight(h, other, true, meta, 'col', [3], 1)).toBe(cardHeight(1, false, d, extra));
    // off, the sign keeps the line wherever it lands
    const off = cardNoteFace(true, false);
    expect(keepsMetaLine({ docs: false, routine: false, note: off.sign })).toBe(true);
  });
});

describe('cardNoteText: the start of the note as it reads', () => {
  it('trimmed, white space and line breaks one space', () => {
    expect(cardNoteText('  Vorher anrufen  ')).toBe('Vorher anrufen');
    expect(cardNoteText('Erste Zeile\nzweite\t\tZeile')).toBe('Erste Zeile zweite Zeile');
    expect(cardNoteText('   ')).toBe('');
  });

  it(`at most ${CARD_NOTE_TEXT_MAX} characters, then „…“ (the card cuts earlier)`, () => {
    const long = 'ä'.repeat(CARD_NOTE_TEXT_MAX + 40);
    const t = cardNoteText(long);
    expect(Array.from(t)).toHaveLength(CARD_NOTE_TEXT_MAX + 1);
    expect(t.endsWith('…')).toBe(true);
    expect(cardNoteText('x'.repeat(CARD_NOTE_TEXT_MAX))).toBe('x'.repeat(CARD_NOTE_TEXT_MAX));
  });
});

describe('the flag of the choice (G32-E1): a key of the flag store, absent = off', () => {
  it('only „1“ is on; absent, „0“ and anything else off; the value written reads back', () => {
    expect(CARD_NOTES_FLAG).toBe('view.cardNotes');
    expect(cardNotesFromFlag(undefined)).toBe(false);
    expect(cardNotesFromFlag('')).toBe(false);
    expect(cardNotesFromFlag('0')).toBe(false);
    expect(cardNotesFromFlag('ja')).toBe(false);
    expect(cardNotesFromFlag('1')).toBe(true);
    for (const on of [false, true]) expect(cardNotesFromFlag(cardNotesFlagValue(on))).toBe(on);
  });
});

describe('cardNotesSwitch: the test switch gives the start value', () => {
  it('absent = the device decides (null); true/„an“ on; false/„aus“ off; anything else null', () => {
    expect(cardNotesSwitch({})).toBeNull();
    expect(cardNotesSwitch({ [CARD_NOTES_SWITCH]: true })).toBe(true);
    expect(cardNotesSwitch({ [CARD_NOTES_SWITCH]: 'an' })).toBe(true);
    expect(cardNotesSwitch({ [CARD_NOTES_SWITCH]: false })).toBe(false);
    expect(cardNotesSwitch({ [CARD_NOTES_SWITCH]: 'aus' })).toBe(false);
    expect(cardNotesSwitch({ [CARD_NOTES_SWITCH]: 1 })).toBeNull();
  });
});
