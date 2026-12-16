// r13-g28 (G28-E1, G28-E2): the date picker's week mode in the core – the month of a week, the field's text, the state of a row,
// the typed preview of a week (with the caller's reason) and the quick choices without blocked weeks – and the room of the
// dialog („Verschieben nach Woche“: title, text, „Abbrechen“) in the frame.

import { describe, expect, it } from 'vitest';

import { earliestText, latestText, quickChoices, weekDisabledReason, weekFieldText, weekMonth, weekPreview, weekState } from '../../src/core/domain/datePick';
import { parseDateQuery, typedPreview, type TypedContext } from '../../src/core/domain/dateQuery';
import {
  DATE_CELL_TOUCH,
  DATE_DIALOG_BUTTON_MOUSE,
  DATE_DIALOG_GAP,
  DATE_DIALOG_TEXT_LINE,
  DATE_DIALOG_TITLE_GAP,
  DATE_DIALOG_TITLE_ROW,
  DATE_PICKER_WIDTH_MOUSE,
  DATE_PICKER_WIDTH_TOUCH,
  DATE_TITLE_GAP,
  DATE_TITLE_ROW,
  datePickerFrame,
  datePickerGeometry,
  datePickerHeight,
  dialogRoom,
} from '../../src/core/layout/datePickerFrame';

// Friday 9 October 2026 (KW 41), the day of the app's seed
const TODAY = '2026-10-09';

describe('weekMonth and weekFieldText', () => {
  it('a week belongs to the month of its Thursday', () => {
    expect(weekMonth('2026-W41')).toBe('2026-10');
    // 26.10.–1.11.: Thursday 29.10.
    expect(weekMonth('2026-W44')).toBe('2026-10');
    // 2.–8.11.
    expect(weekMonth('2026-W45')).toBe('2026-11');
    // 28.12.2026–3.1.2027: Thursday 31.12.
    expect(weekMonth('2026-W53')).toBe('2026-12');
    // 29.12.2025–4.1.2026: Thursday 1.1.2026
    expect(weekMonth('2026-W01')).toBe('2026-01');
  });

  it('the field shows the week so that typed back it names the same week', () => {
    expect(weekFieldText('2026-W41')).toBe('KW 41 2026');
    expect(weekFieldText('2027-W07')).toBe('KW 7 2027');
    for (const w of ['2026-W41', '2026-W53', '2027-W01', '2027-W07']) expect(parseDateQuery(weekFieldText(w), { today: TODAY, mode: 'week' })).toEqual({ week: w });
  });
});

describe('weekState (G28-E1)', () => {
  it('picked, this week, past', () => {
    expect(weekState('2026-W41', { today: TODAY, value: '2026-W41' })).toEqual({ selected: true, current: true, past: false });
    expect(weekState('2026-W40', { today: TODAY })).toEqual({ selected: false, current: false, past: true });
    expect(weekState('2026-W42', { today: TODAY, value: '2026-W41' })).toEqual({ selected: false, current: false, past: false });
  });

  it('a week counts inside min/max when one of its days does; the caller’s reason otherwise', () => {
    // min Wednesday of KW 41: KW 41 stays pickable, KW 40 not
    expect(weekDisabledReason('2026-W41', { min: '2026-10-07' })).toBeUndefined();
    expect(weekDisabledReason('2026-W40', { min: '2026-10-07' })).toBe(earliestText('2026-10-07', 'week'));
    expect(weekDisabledReason('2026-W43', { max: '2026-10-19' })).toBeUndefined();
    expect(weekDisabledReason('2026-W44', { max: '2026-10-19' })).toBe(latestText('2026-10-19', 'week'));
    const skipped = (w: string) => (w === '2026-W42' ? 'Schon ausgelassen.' : undefined);
    expect(weekState('2026-W42', { today: TODAY, disabled: skipped }).disabledReason).toBe('Schon ausgelassen.');
    expect(weekState('2026-W43', { today: TODAY, disabled: skipped }).disabledReason).toBeUndefined();
  });
});

describe('typedPreview in week mode (G28-E2)', () => {
  const ctx = (over: Partial<TypedContext> = {}): TypedContext => ({ today: TODAY, mode: 'week', initial: 'KW 41 2026', ...over });

  it('unchanged as opened; „46“, „kw 7 2027“ and „15.11.“ name their week with its days', () => {
    expect(typedPreview('KW 41 2026', ctx())).toEqual({ kind: 'unchanged' });
    expect(typedPreview('46', ctx())).toEqual({ kind: 'pick', value: { week: '2026-W46' }, text: 'KW 46 · 9.–15. Nov 2026' });
    expect(typedPreview('kw 7 2027', ctx())).toEqual({ kind: 'pick', value: { week: '2027-W07' }, text: weekPreview('2027-W07') });
    expect(typedPreview('15.11.', ctx())).toEqual({ kind: 'pick', value: { week: '2026-W46' }, text: 'KW 46 · 9.–15. Nov 2026' });
    expect(typedPreview('nächste woche', ctx())).toEqual({ kind: 'pick', value: { week: '2026-W42' }, text: weekPreview('2026-W42') });
  });

  it('a number the year does not have is an error with its reason, nothing guessed', () => {
    expect(typedPreview('kw 53 2027', ctx())).toEqual({ kind: 'error', text: '2027 hat die Kalenderwochen 1 bis 52.' });
    expect(typedPreview('99', ctx())).toEqual({ kind: 'error', text: '2026 hat die Kalenderwochen 1 bis 53.' });
    expect(typedPreview('quatsch', ctx()).kind).toBe('error');
  });

  it('a week the caller blocks is an error with the caller’s reason', () => {
    const skipped = (w: string) => (w === '2026-W46' ? 'Schon ausgelassen.' : undefined);
    expect(typedPreview('46', ctx({ disabledWeek: skipped }))).toEqual({ kind: 'error', text: 'Nicht wählbar – schon ausgelassen.' });
    expect(typedPreview('47', ctx({ disabledWeek: skipped })).kind).toBe('pick');
  });
});

describe('quickChoices „week“ without blocked weeks (r13-g28)', () => {
  it('the four weeks from this one; a week the caller blocks is left out', () => {
    const keys = (over = {}) => quickChoices('week', { today: TODAY, ...over }).map((c) => c.key);
    expect(keys()).toEqual(['thisWeek', 'nextWeek', 'in2Weeks', 'in4Weeks']);
    expect(keys({ disabledWeek: (w: string) => (w === '2026-W42' ? 'gesperrt' : undefined) })).toEqual(['thisWeek', 'in2Weeks', 'in4Weeks']);
  });
});

describe('the dialog in the frame (G28-E2)', () => {
  const mouse = datePickerGeometry(DATE_PICKER_WIDTH_MOUSE, false);
  const touch = datePickerGeometry(DATE_PICKER_WIDTH_TOUCH, true);

  it('head: title, text lines and the room below; foot: the room above and „Abbrechen“ (32, at the touch 44)', () => {
    expect(mouse.button).toBe(DATE_DIALOG_BUTTON_MOUSE);
    expect(touch.button).toBe(DATE_CELL_TOUCH);
    expect(dialogRoom({ textLines: 2 }, mouse)).toEqual({ head: DATE_DIALOG_TITLE_ROW + DATE_DIALOG_TITLE_GAP + 2 * DATE_DIALOG_TEXT_LINE + DATE_DIALOG_GAP, foot: DATE_DIALOG_GAP + 32 });
    expect(dialogRoom({ textLines: 0 }, touch)).toEqual({ head: DATE_DIALOG_TITLE_ROW + DATE_DIALOG_TITLE_GAP + DATE_DIALOG_TEXT_LINE + DATE_DIALOG_GAP, foot: DATE_DIALOG_GAP + 44 });
    const parts = { field: true, quickWidths: [80, 90, 80, 80] };
    const room = dialogRoom({ textLines: 2 }, mouse);
    expect(datePickerHeight(mouse, false, { ...parts, dialog: { textLines: 2 } }) - datePickerHeight(mouse, false, parts)).toBe(room.head + room.foot);
  });

  it('centred from 768 px with the dialog’s room; below a sheet whose heading is the dialog’s title', () => {
    const desk = { width: 1440, height: 900 };
    const parts = { field: true, quickWidths: [80, 90, 80, 80] };
    const plain = datePickerFrame({ viewport: desk, touch: false, parts });
    const dialog = datePickerFrame({ viewport: desk, touch: false, parts: { ...parts, dialog: { textLines: 2 } } });
    expect(dialog.kind).toBe('centred');
    expect(dialog.height - plain.height).toBe(dialogRoom({ textLines: 2 }, mouse).head + dialogRoom({ textLines: 2 }, mouse).foot);
    expect(dialog.top).toBe(Math.round((900 - dialog.height) / 2));
    const phone = { width: 390, height: 844 };
    const sheet = datePickerFrame({ viewport: phone, touch: true, parts: { ...parts, dialog: { textLines: 1 } } });
    const titledSheet = datePickerFrame({ viewport: phone, touch: true, parts });
    expect(sheet).toMatchObject({ kind: 'sheet', titled: false, scroll: false });
    expect(titledSheet.titled).toBe(true);
    const g = sheet.geometry;
    expect(sheet.height - titledSheet.height).toBe(dialogRoom({ textLines: 1 }, g).head + dialogRoom({ textLines: 1 }, g).foot - DATE_TITLE_ROW - DATE_TITLE_GAP);
  });
});
