// r12s/p12 Nachbesserung: a lifted head let go without travel is a tap on the control under the finger (P12-B2, tap rule D4).
// r12fs/fs4: the compartments row under the heads (slotsRowFace); the legend in the KW column and its rules are gone (Robin N056
// point 8).

import { describe, expect, it } from 'vitest';

import { GLIDE_MS, scrollBackAt } from '../../src/core/layout/boardScroll';

import {
  editHeadControls,
  editHeadPadding,
  editNameStart,
  FIELD_BORDER,
  HEAD_CONTROL_FACE,
  HEAD_NAME_START,
  farthestTravel,
  headControlAt,
  INSERT_SLOT_MOUSE_W,
  INSERT_SLOT_TOUCH_W,
  INSERT_SLOT_MOUSE_END,
  insertSlotRects,
  liftReleaseIsTap,
  nameGlideFrom,
  nameGlideStartAt,
  columnPartsButtonLabel,
  columnPartTitle,
  headPartsWithText,
  headPartWidth,
  LABELS_WINDOW_TITLE,
  labelsPartFace,
  partButtonLabel,
  createSignParts,
  partCreateText,
  partNoneText,
  SHEET_REVEAL_MARGIN,
  sheetRevealY,
  SLOTS_ROW_H_MOUSE,
  SLOTS_ROW_H_TOUCH,
  SLOTS_ROW_NAME,
  slotsPartFace,
  SLOTS_WINDOW_TITLE,
} from '../../src/core/layout/columnEditor';

// a touch head of the edit mode: 18 px kept free for the „+“ field, dot 44, field, X 44, 18 px free
const SPANS = { dot: { x: 18, width: 44 }, field: { x: 62, width: 101 }, remove: { x: 163, width: 44 } };

describe('headControlAt', () => {
  it('finds the dot, the field and the X by the press position', () => {
    expect(headControlAt(18, SPANS)).toBe('dot');
    expect(headControlAt(61.9, SPANS)).toBe('dot');
    expect(headControlAt(62, SPANS)).toBe('field');
    expect(headControlAt(120, SPANS)).toBe('field');
    expect(headControlAt(163, SPANS)).toBe('remove');
    expect(headControlAt(206, SPANS)).toBe('remove');
  });

  it('free head space is no control: the padding left and right, beyond the head', () => {
    expect(headControlAt(5, SPANS)).toBeNull();
    expect(headControlAt(207, SPANS)).toBeNull();
    expect(headControlAt(-3, SPANS)).toBeNull();
    expect(headControlAt(Number.NaN, SPANS)).toBeNull();
  });

  it('a control without a layout yet (or of zero width) is never hit', () => {
    expect(headControlAt(30, { field: SPANS.field, remove: SPANS.remove })).toBeNull();
    expect(headControlAt(30, { dot: null, field: SPANS.field })).toBeNull();
    expect(headControlAt(18, { dot: { x: 18, width: 0 } })).toBeNull();
  });

  it('the buttons win where a field would overlap them (dot and X are checked first)', () => {
    expect(headControlAt(20, { dot: { x: 0, width: 24 }, field: { x: 10, width: 100 } })).toBe('dot');
    expect(headControlAt(105, { remove: { x: 100, width: 24 }, field: { x: 10, width: 100 } })).toBe('remove');
  });
});

describe('liftReleaseIsTap (D4: release without travel, whatever the duration)', () => {
  it('a lift let go on its slot within 10 px is a tap', () => {
    expect(liftReleaseIsTap(0, 2, 2, 10)).toBe(true);
    expect(liftReleaseIsTap(9.9, 2, 2, 10)).toBe(true);
  });

  it('10 px or more of travel is a drag, even back on the source slot', () => {
    expect(liftReleaseIsTap(10, 2, 2, 10)).toBe(false);
    expect(liftReleaseIsTap(250, 2, 2, 10)).toBe(false);
  });

  it('another target slot or no drag is never a tap', () => {
    expect(liftReleaseIsTap(3, 2, 3, 10)).toBe(false);
    expect(liftReleaseIsTap(0, -1, -1, 10)).toBe(false);
  });
});

describe('farthestTravel', () => {
  it('keeps the farthest distance: out and back stays a drag', () => {
    let t = 0;
    t = farthestTravel(t, 3, 4);
    expect(t).toBe(5);
    t = farthestTravel(t, 12, 0);
    expect(t).toBe(12);
    t = farthestTravel(t, 1, 0);
    expect(t).toBe(12);
    expect(liftReleaseIsTap(t, 0, 0, 10)).toBe(false);
  });
});

// r13-fk1 (FK1-E1): the row holds two halves per column – „Fächer“ and „Kategorien“ (until r13-fk1 one button for both, slotsRowFace,
// whose cases follow here for the compartments half). Widths: the heads of the Ist pictures – 319 px (1440, mouse), 215 (1024 touch),
// 176 (iPad upright).
describe('slotsPartFace and labelsPartFace (r13-fk1: the two halves of the row under the heads)', () => {
  // R13-FK1-B3: until the Nachbesserung both halves went symbol-only where „Anlegen“ did not fit (heads under 184 px) – the iPad
  // upright showed no state; now only where not even one character fits (heads under 100 px)
  it('the halves show text where one character fits beside the symbol, else both only their symbol', () => {
    expect(headPartWidth(319)).toBe(159.5);
    expect(headPartsWithText(319)).toBe(true);
    expect(headPartsWithText(176)).toBe(true);
    expect(headPartsWithText(100)).toBe(true);
    expect(headPartsWithText(99)).toBe(false);
    expect(slotsPartFace([], 99)).toEqual({ kind: 'icon' });
    expect(labelsPartFace(3, 99)).toEqual({ kind: 'icon' });
  });

  it('no entries: „Keine Fächer · Anlegen“ where it fits whole, else the part named („+ Fächer“, „+ Kategorien“), else „Anlegen“, else „+“', () => {
    expect(slotsPartFace([], 364)).toEqual({ kind: 'none', sayNone: true, text: 'Anlegen' });
    expect(slotsPartFace([], 363)).toEqual({ kind: 'none', sayNone: false, text: '+ Fächer' });
    // 1440 (159.5-px halves): both halves name their part (R13-FK1-B3: before, both said „Anlegen“)
    expect(slotsPartFace([], 319)).toEqual({ kind: 'none', sayNone: false, text: '+ Fächer' });
    expect(labelsPartFace(0, 319)).toEqual({ kind: 'none', sayNone: false, text: '+ Kategorien' });
    expect(labelsPartFace(0, 420)).toEqual({ kind: 'none', sayNone: true, text: 'Anlegen' });
    expect(labelsPartFace(0, 419)).toEqual({ kind: 'none', sayNone: false, text: '+ Kategorien' });
    expect(labelsPartFace(0, 254)).toEqual({ kind: 'none', sayNone: false, text: '+ Kategorien' });
    expect(labelsPartFace(0, 253)).toEqual({ kind: 'none', sayNone: false, text: 'Anlegen' });
    // 1024 touch (107.5-px halves): „+ Fächer“ fits, „+ Kategorien“ does not
    expect(slotsPartFace([], 215)).toEqual({ kind: 'none', sayNone: false, text: '+ Fächer' });
    expect(labelsPartFace(0, 215)).toEqual({ kind: 'none', sayNone: false, text: 'Anlegen' });
    expect(slotsPartFace([], 198)).toEqual({ kind: 'none', sayNone: false, text: '+ Fächer' });
    expect(slotsPartFace([], 197)).toEqual({ kind: 'none', sayNone: false, text: 'Anlegen' });
    expect(slotsPartFace([], 184)).toEqual({ kind: 'none', sayNone: false, text: 'Anlegen' });
    // the iPad upright (88-px halves): the plus beside the symbol
    expect(slotsPartFace([], 183)).toEqual({ kind: 'none', sayNone: false, text: '+' });
    expect(slotsPartFace([], 176)).toEqual({ kind: 'none', sayNone: false, text: '+' });
    expect(labelsPartFace(0, 176)).toEqual({ kind: 'none', sayNone: false, text: '+' });
    expect(partCreateText('slots', 99)).toBe('+ Fächer');
    expect(partCreateText('labels', 127)).toBe('+ Kategorien');
    expect(partCreateText('labels', 126.5)).toBe('Anlegen');
    expect(partCreateText('labels', 91.5)).toBe('+');
    // r14-kg2 (ME17): drawn with the app's plus sign before the word
    expect(createSignParts('+ Fächer')).toEqual({ sign: true, word: 'Fächer' });
    expect(createSignParts('+ Kategorien')).toEqual({ sign: true, word: 'Kategorien' });
    expect(createSignParts('+')).toEqual({ sign: true, word: '' });
    expect(createSignParts('Anlegen')).toEqual({ sign: false, word: 'Anlegen' });
    expect(partNoneText('slots')).toBe('Keine Fächer');
    expect(partNoneText('labels')).toBe('Keine Kategorien');
  });

  it('compartments: their names where they fit whole, else „Fächer · 5“, else the number', () => {
    expect(slotsPartFace(['Mo', 'Di', 'Mi', 'Do', 'Fr'], 400)).toEqual({ kind: 'names', text: 'Mo · Di · Mi · Do · Fr' });
    expect(slotsPartFace(['Einkauf'], 319)).toEqual({ kind: 'names', text: 'Einkauf' });
    expect(slotsPartFace(['Mo', 'Di', 'Mi', 'Do', 'Fr'], 319)).toEqual({ kind: 'count', text: 'Fächer · 5' });
    expect(slotsPartFace(['Mo', 'Di', 'Mi', 'Do', 'Fr'], 215)).toEqual({ kind: 'count', text: '5' });
    // R13-FK1-B3: the iPad upright shows the number too (before: only the symbol)
    expect(slotsPartFace(['Mo', 'Di', 'Mi', 'Do', 'Fr'], 176)).toEqual({ kind: 'count', text: '5' });
  });

  it('categories: their symbols where they fit (13 px and a 4-px gap each), else „Kategorien · 3“, else the number', () => {
    expect(labelsPartFace(3, 319)).toEqual({ kind: 'icons', count: 3 });
    expect(labelsPartFace(6, 319)).toEqual({ kind: 'icons', count: 6 });
    expect(labelsPartFace(7, 319)).toEqual({ kind: 'count', text: 'Kategorien · 7' });
    expect(labelsPartFace(12, 319)).toEqual({ kind: 'count', text: 'Kategorien · 12' });
    expect(labelsPartFace(3, 215)).toEqual({ kind: 'icons', count: 3 });
    expect(labelsPartFace(4, 215)).toEqual({ kind: 'count', text: '4' });
    // the iPad upright: two symbols fit (43 + 2 × 17 = 77 ≤ 88), three not – then the number; a number that does not fit whole
    // („12“ in a 55-px half) leaves only the symbol, never a cut „1…“
    expect(labelsPartFace(2, 176)).toEqual({ kind: 'icons', count: 2 });
    expect(labelsPartFace(3, 176)).toEqual({ kind: 'count', text: '3' });
    expect(labelsPartFace(12, 176)).toEqual({ kind: 'count', text: '12' });
    expect(labelsPartFace(12, 110)).toEqual({ kind: 'icon' });
  });

  // R13-FK1-B1: the phone's sheet rises over the keyboard and its list gets lower – the focused field scrolls back into view
  it('sheetRevealY: a field under the list’s lower edge scrolls up to it, one above its top down; one in view stays', () => {
    expect(SHEET_REVEAL_MARGIN).toBe(8);
    // a list 300 px high at the top: a field at 400–444 shows its bottom (444 + 8 − 300)
    expect(sheetRevealY(400, 44, 0, 300)).toBe(152);
    // the keyboard lowered the list from 500 to 200 px: the field at 300–344 was in view, now it is not
    expect(sheetRevealY(300, 44, 0, 500)).toBeNull();
    expect(sheetRevealY(300, 44, 0, 200)).toBe(152);
    // scrolled past it: back to its top (minus the margin, never below 0)
    expect(sheetRevealY(100, 44, 160, 200)).toBe(92);
    expect(sheetRevealY(4, 44, 30, 200)).toBe(0);
    // whole in view, the margin included: nothing to do
    expect(sheetRevealY(100, 44, 92, 200)).toBeNull();
    expect(sheetRevealY(100, 44, 0, 152)).toBeNull();
    expect(sheetRevealY(100, 44, 0, 151)).toBe(1);
    // taller than the view: its top
    expect(sheetRevealY(100, 300, 0, 200)).toBe(92);
    // no view yet
    expect(sheetRevealY(100, 44, 0, 0)).toBeNull();
  });

  it('FK1-E2: each part has its window – titles and the buttons opening them say the part; the settings from 768 px open both', () => {
    expect(SLOTS_WINDOW_TITLE).toBe('Fächer');
    expect(LABELS_WINDOW_TITLE).toBe('Kategorien');
    expect(columnPartTitle('slots')).toBe('Fächer');
    expect(columnPartTitle('labels')).toBe('Kategorien');
    expect(partButtonLabel('slots', 'Sport')).toBe('Fächer von „Sport“ bearbeiten');
    expect(partButtonLabel('labels', 'Sport')).toBe('Kategorien von „Sport“ bearbeiten');
    expect(partButtonLabel('labels', 'Sport', true)).toBe('Kategorien von „Sport“ schließen');
    expect(columnPartsButtonLabel('Sport')).toBe('Fächer und Kategorien von „Sport“ bearbeiten');
    expect(columnPartsButtonLabel('Sport', true)).toBe('Fächer und Kategorien von „Sport“ schließen');
    expect(SLOTS_ROW_NAME).toBe('Fächer · Kategorien');
  });

  it('row heights: 32 px with the mouse, 44 px at the touch (D7)', () => {
    expect(SLOTS_ROW_H_MOUSE).toBe(32);
    expect(SLOTS_ROW_H_TOUCH).toBe(44);
  });
});

describe('editHeadControls (Sammel-Nachbesserung Los B, P12-B3/B4): the dot inside the name field, hit areas over the field’s ends', () => {
  const textStart = (touch: boolean, padLeft: number) => padLeft + FIELD_BORDER + editHeadControls(touch, padLeft).textInset;
  it('mouse: the name text begins where it begins outside the mode (± 2 px) – no jump; the dot’s face where the square stands', () => {
    expect(Math.abs(textStart(false, 4) - HEAD_NAME_START)).toBeLessThanOrEqual(2);
    const c = editHeadControls(false, 4);
    // the square outside the mode: 12 … 20 (centre 16); the dot’s 24-px area from the padding, its face centred in it
    expect(4 + c.dotHit / 2).toBe(16);
    // the face fits in front of the text
    expect(c.textInset).toBeGreaterThanOrEqual(HEAD_CONTROL_FACE + 1);
    expect(c.removeOverlap).toBe(0);
  });
  it('touch: 44-px areas for dot and X; the text moves 16 px instead of 41', () => {
    const c = editHeadControls(true, 16);
    expect(c.dotHit).toBe(44);
    expect(c.removeHit).toBe(44);
    expect(textStart(true, 16) - HEAD_NAME_START).toBeLessThanOrEqual(16);
  });
  it('touch, iPad portrait (column 178 px, 16 px for the „+“ fields each side): „Medizin“ (67 px) fits whole; the areas do not overlap', () => {
    const inner = 178 - 2;
    const padL = 16;
    const padR = 16;
    const c = editHeadControls(true, padL);
    const fieldW = inner - padL - padR - (c.removeHit - c.removeOverlap);
    const textRoom = fieldW - 2 * FIELD_BORDER - c.textInset - 8;
    expect(textRoom).toBeGreaterThanOrEqual(67);
    const dot = { from: padL, to: padL + c.dotHit };
    const remove = { from: padL + fieldW - c.removeOverlap, to: padL + fieldW - c.removeOverlap + c.removeHit };
    expect(dot.to).toBeLessThanOrEqual(remove.from);
    expect(remove.to).toBeLessThanOrEqual(inner - padR);
    // before: dot 44 + X 44 as widths left the field 58 px – its text room 41 px
    expect(inner - padL - padR - 88 - 2 - 16).toBeLessThan(67);
  });
});

describe('nameGlideFrom (r13-kb1, KB1-E2, P12-B4 rest): at the touch the name glides into place instead of jumping', () => {
  it('touch: into the mode the content starts 16 px left of its place (where the name stood), out of it 16 px right', () => {
    const inMode = editNameStart(true, 16);
    expect(inMode - HEAD_NAME_START).toBe(16);
    expect(nameGlideFrom(true, HEAD_NAME_START, inMode)).toBe(-16);
    expect(nameGlideFrom(true, inMode, HEAD_NAME_START)).toBe(16);
  });
  it('mouse: nothing glides (the name stands within 2 px, unchanged since P12-B4); a change of 2 px or less never glides', () => {
    expect(Math.abs(editNameStart(false, 4) - HEAD_NAME_START)).toBeLessThanOrEqual(2);
    expect(nameGlideFrom(false, HEAD_NAME_START, editNameStart(false, 4))).toBe(0);
    expect(nameGlideFrom(false, 28, 60)).toBe(0);
    expect(nameGlideFrom(true, 28, 30)).toBe(0);
    expect(nameGlideFrom(true, 28, 28)).toBe(0);
  });
  it('editNameStart is the field’s padding, frame and inset (the same sum the mouse test above uses)', () => {
    expect(editNameStart(true, 16)).toBe(16 + FIELD_BORDER + editHeadControls(true, 16).textInset);
  });
});

describe('nameGlideStartAt (r13-kb1 Nachbesserung, R13-KB1-B1): the glide survives a remount of the head’s content', () => {
  const inMode = editNameStart(true, 16);
  it('without a running glide it starts where the name stood (the same as nameGlideFrom), also for the wider first head', () => {
    expect(nameGlideStartAt(true, HEAD_NAME_START, inMode, null)).toBe(-16);
    expect(nameGlideStartAt(true, inMode, HEAD_NAME_START, null)).toBe(16);
    expect(nameGlideStartAt(true, HEAD_NAME_START, HEAD_NAME_START + 36, null)).toBe(-36);
  });
  it('a glide that ended counts no more; one still running adds where it stands now (along GLIDE_CURVE)', () => {
    expect(nameGlideStartAt(true, inMode, HEAD_NAME_START, { from: -16, elapsedMs: GLIDE_MS, durationMs: GLIDE_MS })).toBe(16);
    const half = { from: -16, elapsedMs: GLIDE_MS / 2, durationMs: GLIDE_MS };
    expect(nameGlideStartAt(true, inMode, HEAD_NAME_START, half)).toBeCloseTo(scrollBackAt(-16, 0, GLIDE_MS / 2, GLIDE_MS) + 16, 6);
    // switched back at once: the content stands where it was – no jump
    expect(nameGlideStartAt(true, inMode, HEAD_NAME_START, { from: -16, elapsedMs: 0, durationMs: GLIDE_MS })).toBe(0);
  });
  it('no change of the start, or the mouse: no new glide, even while one runs', () => {
    const running = { from: -16, elapsedMs: 40, durationMs: GLIDE_MS };
    expect(nameGlideStartAt(true, inMode, inMode, running)).toBe(0);
    expect(nameGlideStartAt(false, HEAD_NAME_START, 60, running)).toBe(0);
  });
});

describe('insertSlotRects and editHeadPadding (edit mode „+“ fields; r12s/p11: none under the frozen KW pane, P11-B4)', () => {
  // 1024 touch: KW 88, margin 16, eight columns of 168 px
  const cellX = Array.from({ length: 8 }, (_, i) => 88 + 16 + i * (168 + 12));
  const end = cellX[7] + 168;
  it('without sideways scroll as before: 44-px fields centred on the gaps, the first left of the first column, the last at the edge', () => {
    const r = insertSlotRects(true, 16, cellX, 168, 0);
    expect(r).toHaveLength(9);
    expect(r[0]).toEqual({ left: 104 - 6 - 22, width: INSERT_SLOT_TOUCH_W });
    expect(r[3]).toEqual({ left: cellX[3] - 28, width: 44 });
    expect(r[8]).toEqual({ left: end + 16 - 44, width: 44 });
    // the heads keep free what the fields cover: 16 px at each gap, the last one 28 px at its right edge
    expect(editHeadPadding(true, 0, cellX, 168, r)).toEqual({ left: 16, right: 16 });
    expect(editHeadPadding(true, 7, cellX, 168, r)).toEqual({ left: 16, right: 28 });
  });
  it("frozen (1024): the first field begins at the pane's edge – all its 44 px are reachable – and the first head keeps 28 px free", () => {
    const r = insertSlotRects(true, 16, cellX, 168, 88);
    expect(r[0]).toEqual({ left: 88, width: 44 });
    expect(r.slice(1)).toEqual(insertSlotRects(true, 16, cellX, 168, 0).slice(1));
    expect(editHeadPadding(true, 0, cellX, 168, r)).toEqual({ left: 28, right: 16 });
    for (const rect of r) expect(rect.left).toBeGreaterThanOrEqual(88);
  });
  it('frozen on the narrow board (820: KW 56, margin 8): the first field from 56, the first head keeps 36 px free', () => {
    const x = Array.from({ length: 6 }, (_, i) => 56 + 8 + i * 180);
    const r = insertSlotRects(true, 8, x, 168, 56);
    expect(r[0]).toEqual({ left: 56, width: 44 });
    expect(editHeadPadding(true, 0, x, 168, r).left).toBe(36);
    expect(editHeadPadding(true, 5, x, 168, r).right).toBe(36);
  });
  it('mouse: the first field fills the margin beside the KW column, frozen or not; 20-px fields over the gaps; 4 px padding', () => {
    for (const frozen of [0, 88]) {
      const r = insertSlotRects(false, 16, cellX, 168, frozen);
      expect(r[0]).toEqual({ left: 88, width: 16 });
      expect(r[1]).toEqual({ left: cellX[1] - INSERT_SLOT_MOUSE_W / 2 - 6, width: INSERT_SLOT_MOUSE_W });
      expect(r[8]).toEqual({ left: end, width: 16 });
      expect(editHeadPadding(false, 0, cellX, 168, r)).toEqual({ left: 4, right: 4 });
    }
  });
  // r14-bf (P09): where the scroll bar takes 10 px of the board (1440 px, Windows) half of the last „+“ lay under its lane
  it('mouse with a scroll bar of 10 px: the last field ends where the content does, 16 px wide; the last head keeps that part free', () => {
    const seen = end + 16 - 10;
    const r = insertSlotRects(false, 16, cellX, 168, 0, seen);
    expect(r[8]).toEqual({ left: seen - 16, width: INSERT_SLOT_MOUSE_END });
    expect(r[8].left + r[8].width).toBeLessThanOrEqual(seen);
    expect(r.slice(0, 8), 'the others unchanged').toEqual(insertSlotRects(false, 16, cellX, 168, 0).slice(0, 8));
    // (end − (end + 6 − 16) = 10 px of the last head)
    expect(editHeadPadding(false, 7, cellX, 168, r)).toEqual({ left: 4, right: 10 });
    expect(editHeadPadding(false, 6, cellX, 168, r)).toEqual({ left: 4, right: 4 });
  });
  it('mouse, a margin of 8 px (a board under 1024 px): the last field is 16 px wide – its „+“ stands whole – and ends at the board`s edge', () => {
    const x = Array.from({ length: 4 }, (_, i) => 56 + 8 + i * 180);
    const last = x[3] + 168;
    const r = insertSlotRects(false, 8, x, 168, 0, last + 8);
    expect(r[4]).toEqual({ left: last - 8, width: 16 });
    expect(editHeadPadding(false, 3, x, 168, r).right).toBe(8);
  });
  it('no columns: no fields', () => {
    expect(insertSlotRects(true, 16, [], 168, 88)).toEqual([]);
  });
});
