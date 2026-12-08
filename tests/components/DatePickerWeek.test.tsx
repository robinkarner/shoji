// DatePicker in week mode (r13-g28, G28-E1) as the app renders it natively: six weeks of the picked week's month, each row one
// button named by its preview („KW 41 · 5.–11. Okt 2026“), the picked week selected; a press on a row hands on its week; typed,
// „46“ is taken with the submit, „kw 53 2027“ names its error and hands on nothing. The pointer's light, the keys and the dialog
// around it are web only (Playwright, tests/web/r13-g28.spec.ts).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { weekPreview } from '@/core/domain/datePick';
import { DatePicker } from '@/ui/common/DatePicker';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

const TODAY = '2026-10-09';
const onPick = jest.fn();

/** The week rows (buttons named „KW n · …“; the quick choices are named by their label first). */
const weekRows = () => screen.getAllByRole('button').filter((b) => /^KW \d+ · /.test(String(b.props.accessibilityLabel)));

beforeEach(() => {
  onPick.mockClear();
});

describe('DatePicker, week mode (r13-g28)', () => {
  it('six weeks of the picked week’s month, named by their preview, the picked one selected; a press hands on the week', async () => {
    await render(<DatePicker mode="week" today={TODAY} week="2026-W41" onPick={onPick} quick="week" />);
    const rows = weekRows();
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual(['2026-W40', '2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45'].map(weekPreview));
    expect(rows[1]).toBeSelected();
    expect(rows[2]).not.toBeSelected();
    await act(async () => {
      fireEvent.press(rows[3]);
    });
    expect(onPick).toHaveBeenCalledWith({ week: '2026-W43' });
  });

  it('typed: „46“ is taken with the submit; „kw 53 2027“ names its error and hands on nothing', async () => {
    await render(<DatePicker mode="week" today={TODAY} week="2026-W41" onPick={onPick} />);
    const field = screen.getByLabelText('Woche eintippen');
    expect(field.props.value).toBe('KW 41 2026');
    await act(async () => {
      fireEvent.changeText(field, 'kw 53 2027');
    });
    expect(screen.getByText('2027 hat die Kalenderwochen 1 bis 52.')).toBeTruthy();
    await act(async () => {
      fireEvent(field, 'submitEditing');
    });
    expect(onPick).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.changeText(field, '46');
    });
    expect(screen.getByText('KW 46 · 9.–15. Nov 2026')).toBeTruthy();
    await act(async () => {
      fireEvent(field, 'submitEditing');
    });
    expect(onPick).toHaveBeenCalledWith({ week: '2026-W46' });
  });
});
