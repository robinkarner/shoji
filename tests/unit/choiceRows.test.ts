// r14-kg1 (Auftrag runde14-1.1-marke-2 Paket KG1, ME13 form E; Robin N319, N321): the chips of one choice in at most two rows,
// „+“ last and never alone, the rest under „n weitere“, „Ohne“ and the chosen one always shown; the chosen one moves next to „Ohne“
// only where that shows more chips. Widths of the details at 384, 576, 650 (two columns), 390 and 360 px.

import { describe, expect, it } from 'vitest';

import {
  CHOICE_FIELD_MAX,
  CHOICE_FIELD_MIN,
  CHOICE_GAP,
  choiceChipWidth,
  choiceFieldSpot,
  choiceUnits,
  moreChipWidth,
  rowCount,
  shownChoices,
  shownTied,
  slotsAsSwitch,
  tiedCount,
} from '../../src/core/layout/choiceRows';
import { columnMenuLines } from '../../src/core/layout/columnEditor';

/** The chips' type (TYPE.chip) and the sign's tile (TILE). */
const FONT = 13;
const TILE = 18;
/** The plus: a square of the chips' height (32). */
const ADD = 32;

/** The room of the category chips in the details: the side panel's content less its edge, the phone's page, a column of two. */
const ROOM = { 'Leiste 384': 351, 'Leiste 576': 543, 'zweispaltig 650': 296, 'Handy 390': 358, 'Handy 360': 328 } as const;

const LONG = [
  'Skiurlaub',
  'Balkon und Garten',
  'Kundenprojekt Nordwest',
  'Steuererklärung 2026',
  'Wohnungsrenovierung',
  'Musikunterricht',
  'Ehrenamt Sportverein',
  'Reiseplanung Portugal',
  'Digitale Ordnung',
  'Weiterbildung Statistik',
  'Fotobuch',
  'Familienfeier Großeltern',
];

function input(names: readonly string[], chosen: number, room: number, touch = false) {
  const least = touch ? 44 : 0;
  const widths = [choiceChipWidth('Ohne', FONT, 0, least), ...names.map((n) => choiceChipWidth(n, FONT, TILE, least))];
  return { widths, current: chosen, add: ADD, room, more: (n: number) => moreChipWidth(n, FONT, least) };
}

/** What stands: the chips, „n weitere“ where some are hidden, „+“ – as units that wrap. */
function layoutOf(names: readonly string[], chosen: number, room: number, touch = false) {
  const i = input(names, chosen, room, touch);
  const shown = shownChoices(i);
  const rest = i.widths.length - shown.length;
  const widths = [...shown.map((k) => i.widths[k]), ...(rest > 0 ? [i.more(rest)] : [])];
  return { i, shown, rest, rows: rowCount(choiceUnits(widths, ADD, room), room), tied: shownTied(i, shown) };
}

describe('shownChoices: the rows of „Kategorie“', () => {
  it('no category: „Ohne“ and „+“ in one row', () => {
    for (const room of Object.values(ROOM)) {
      const l = layoutOf([], 0, room);
      expect(l.shown).toEqual([0]);
      expect(l.rows).toBe(1);
    }
  });

  it('one and three short categories: all shown with „+“ – one category in one row, three in one row from 543 px, else two', () => {
    for (const [where, room] of Object.entries(ROOM)) {
      expect(layoutOf(['Fotobuch'], 1, room).rows).toBe(1);
      const three = layoutOf(['Verein', 'Wettkampf', 'Fest'], 2, room);
      expect(three.rest).toBe(0);
      expect(three.rows, where).toBe(room >= 543 ? 1 : 2);
      // the mock-up's row: „Ohne“, „Fotobuch“, „Skiurlaub“, „+“ in one row at 384
      if (room === ROOM['Leiste 384']) expect(layoutOf(['Fotobuch', 'Skiurlaub'], 1, room).rows).toBe(1);
    }
  });

  it('twelve long names: at most two rows at every width, „Ohne“ and the chosen one shown, the rest under „n weitere“', () => {
    for (const [where, room] of Object.entries(ROOM)) {
      for (const touch of [false, true]) {
        for (const chosen of [0, 1, 5, 12]) {
          const l = layoutOf(LONG, chosen, room, touch);
          expect(l.rows, `${where} ${touch ? 'touch' : 'mouse'} chosen ${chosen}`).toBeLessThanOrEqual(2);
          expect(l.shown).toContain(0);
          expect(l.shown).toContain(chosen);
          expect(l.rest).toBeGreaterThan(0);
          // each hidden one would not fit any more: no row stays half empty
          for (let k = 0; k <= LONG.length; k += 1) {
            if (l.shown.includes(k)) continue;
            const more = [...l.shown, k].sort((a, b) => a - b);
            const widths = [...more.map((m) => l.i.widths[m]), ...(l.i.widths.length - more.length > 0 ? [l.i.more(l.i.widths.length - more.length)] : [])];
            const keepsOwnOrder = l.shown.every((v, idx) => idx === 0 || v > l.shown[idx - 1]);
            if (keepsOwnOrder) expect(rowCount(choiceUnits(widths, ADD, room), room), `${where}: ${LONG[k - 1]} would fit`).toBeGreaterThan(2);
          }
        }
      }
    }
  });

  it('a name of 24 characters stands whole in each row (its chip narrower than the room)', () => {
    const w = choiceChipWidth('Familienfeier Großeltern', FONT, TILE);
    for (const room of Object.values(ROOM)) expect(w).toBeLessThanOrEqual(room);
  });

  it('the own order stays where the chosen one is near the front', () => {
    const l = layoutOf(LONG, 1, ROOM['Leiste 384']);
    expect(l.shown[0]).toBe(0);
    expect(l.shown[1]).toBe(1);
    expect([...l.shown].sort((a, b) => a - b)).toEqual(l.shown);
  });

  it('a long chosen name far back moves next to „Ohne“ only where that shows more chips (384 and 360)', () => {
    for (const room of [ROOM['Leiste 384'], ROOM['Handy 360']]) {
      const i = input(LONG, 12, room);
      const l = layoutOf(LONG, 12, room);
      // the same filling in the own order only: „Ohne“ and the chosen one, then the others one after the other where they fit
      const fits = (shown: number[]) => {
        const rest = i.widths.length - shown.length;
        return rowCount(choiceUnits([...shown.map((k) => i.widths[k]), ...(rest > 0 ? [i.more(rest)] : [])], ADD, room), room) <= 2;
      };
      let own = [0, 12];
      for (let k = 1; k < 12; k += 1) {
        const next = [...own, k].sort((a, b) => a - b);
        if (fits(next)) own = next;
      }
      const moved = l.shown.some((v, idx) => idx > 0 && v < l.shown[idx - 1]);
      // 384: the own order shows as many – it stays; 360: right behind „Ohne“ two more chips fit in the two rows
      expect(moved).toBe(room === ROOM['Handy 360']);
      if (moved) {
        // right before or behind „Ohne“, and only because it shows more chips
        expect(Math.abs(l.shown.indexOf(12) - l.shown.indexOf(0))).toBe(1);
        expect(l.shown.length).toBeGreaterThan(own.length);
      } else expect(l.shown).toEqual(own);
    }
  });

  it('the chosen one moves only for more chips: on a tie the own order wins', () => {
    // two equal names: nothing to gain by moving
    const names = ['Aaaa', 'Bbbb', 'Cccc'];
    const l = layoutOf(names, 3, 1000);
    expect(l.shown).toEqual([0, 1, 2, 3]);
  });

  it('room unknown (0): every choice stands (the first frame before the measure)', () => {
    expect(shownChoices(input(LONG, 3, 0))).toHaveLength(13);
  });
});

describe('„+“ never alone, the last two together without „+“', () => {
  it('„+“ goes with the chip before it where both fit a row', () => {
    expect(tiedCount([100, 80], ADD, 300)).toBe(1);
    expect(choiceUnits([100, 80], ADD, 300)).toEqual([100, 80 + CHOICE_GAP + ADD]);
  });

  it('without „+“ the last two of three or more break together', () => {
    expect(tiedCount([60, 70, 80], 0, 300)).toBe(2);
    expect(tiedCount([60, 70], 0, 300)).toBe(0);
  });

  it('at the narrow row, where the last chip and „+“ do not fit together, nothing ties', () => {
    expect(tiedCount([300], ADD, 320)).toBe(0);
  });

  it('every shown layout ties „+“ to the chip before it', () => {
    for (const room of Object.values(ROOM)) for (const n of [1, 3, 12]) expect(layoutOf(LONG.slice(0, n), 1, room).tied).toBe(1);
  });

  it('rowCount wraps as a flex row', () => {
    expect(rowCount([100, 100, 100], 310)).toBe(2);
    expect(rowCount([100, 100, 100], 312)).toBe(1);
    expect(rowCount([], 100)).toBe(0);
  });
});

describe('choiceFieldSpot: the field beside „+“ or in a row of its own', () => {
  it('beside „+“ where at least 100 px are left, up to the row end, at most 224', () => {
    expect(choiceFieldSpot(200, 0, 351)).toEqual({ left: 200, top: 0, width: 151 });
    expect(choiceFieldSpot(20, 38, 351)).toEqual({ left: 20, top: 38, width: CHOICE_FIELD_MAX });
    expect(choiceFieldSpot(351 - CHOICE_FIELD_MIN, 0, 351)?.width).toBe(CHOICE_FIELD_MIN);
  });

  it('a row of its own where less is left (it never lies over a chip: it starts at „+“, the last one)', () => {
    expect(choiceFieldSpot(260, 0, 351)).toBeNull();
  });
});

describe('slotsAsSwitch: a switch only with 10 px of air beside every word', () => {
  it('„Plan · Do · Done“ beside the name column at 384 is a switch', () => {
    expect(slotsAsSwitch(['Plan', 'Do', 'Done'], FONT, false, 239)).toBe(true);
    expect(slotsAsSwitch(['Plan', 'Do', 'Done'], FONT, true, 239)).toBe(true);
  });

  it('five compartments with long names are chips', () => {
    expect(slotsAsSwitch(['Allgemein', 'Eltern', 'Großeltern', 'Freundeskreis', 'Nachbarn', 'Verein', 'Schule'], FONT, false, 239)).toBe(false);
    expect(slotsAsSwitch(['Allgemein', 'Kraft', 'Ausdauer', 'Dehnen', 'Technik'], FONT, false, 239)).toBe(false);
  });

  it('no compartments: no switch', () => {
    expect(slotsAsSwitch([], FONT, false, 500)).toBe(false);
  });
});

describe('columnMenuLines: the column head menu (ME15)', () => {
  it('from 768 px: Umbenennen, Spalte ausblenden · Fächer, Kategorien bearbeiten · Spalten bearbeiten, verwalten', () => {
    const lines = columnMenuLines(true);
    expect(lines.map((l) => l.label)).toEqual(['Umbenennen', 'Spalte ausblenden', 'Fächer bearbeiten', 'Kategorien bearbeiten', 'Spalten bearbeiten', 'Spalten verwalten']);
    expect(lines.filter((l) => l.ruleBefore).map((l) => l.key)).toEqual(['slots', 'edit']);
    expect(lines.some((l) => l.label.includes('…'))).toBe(false);
  });

  it('on the phone without „Spalten bearbeiten“, the line before „Spalten verwalten“', () => {
    const lines = columnMenuLines(false);
    expect(lines.map((l) => l.key)).toEqual(['rename', 'hide', 'slots', 'labels', 'manage']);
    expect(lines.filter((l) => l.ruleBefore).map((l) => l.key)).toEqual(['slots', 'manage']);
  });
});
