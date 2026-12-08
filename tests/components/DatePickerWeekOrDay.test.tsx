// DatePicker in „week or day“ (r13-g30, G30-E1) as the app renders it natively: the month of the picked day, each week cell a
// button named by its week's preview („KW 41 · 5.–11. Okt 2026“), the picked week selected, each day a button named by its day; a
// press on a week cell hands on the week, a press on a day the date; typed, „kw 46“ is a week and „15.11.“ a day. The busy dots
// (marks) stand on exactly the days the caller names. The pointer's light, the keys and the frame are web only (Playwright,
// tests/web/r13-g30.spec.ts).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { weekPreview } from '@/core/domain/datePick';
import { DatePicker } from '@/ui/common/DatePicker';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

const TODAY = '2026-10-09';
const onPick = jest.fn();

/** The week cells (buttons named „KW n · …“; the quick choices are named by their label first). */
const weekCells = () => screen.getAllByRole('button').filter((b) => /^KW \d+ · /.test(String(b.props.accessibilityLabel)));

beforeEach(() => {
  onPick.mockClear();
});

describe('DatePicker, week or day (r13-g30)', () => {
  it('the picked day’s month: six week cells named by their preview, the picked week selected; a week cell hands on its week, a day its date', async () => {
    await render(<DatePicker mode="weekOrDay" today={TODAY} value="2026-10-07" week="2026-W41" onPick={onPick} quick="weekOrDay" />);
    const cells = weekCells();
    expect(cells.map((c) => c.props.accessibilityLabel)).toEqual(['2026-W40', '2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45'].map(weekPreview));
    expect(cells[1]).toBeSelected();
    expect(cells[2]).not.toBeSelected();
    expect(screen.getByLabelText('Mittwoch, 7. Oktober 2026, KW 41')).toBeSelected();
    await act(async () => {
      fireEvent.press(cells[3]);
    });
    expect(onPick).toHaveBeenLastCalledWith({ week: '2026-W43' });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Mittwoch, 28. Oktober 2026, KW 44'));
    });
    expect(onPick).toHaveBeenLastCalledWith({ date: '2026-10-28' });
  });

  // r14-fa (ME2, ME3; Robin N292 „Bengara ruhig“): the picked day is a filled face (accentFill, its number accentContrast), the
  // picked week a band that says it alone (accentWash); no accentSoft any more in the picker
  it('r14-fa: the picked day filled in accentFill, the picked week’s band in accentWash, no accentSoft', async () => {
    await render(<DatePicker mode="weekOrDay" today={TODAY} value="2026-10-07" week="2026-W41" onPick={onPick} />);
    const fills = (hex: string) => screen.container.queryAll((i) => i.type === 'View' && StyleSheet.flatten(i.props.style)?.backgroundColor === hex);
    // one picked day, one picked week's band, no accentSoft
    expect(fills(mockTheme.c.accentFill)).toHaveLength(1);
    expect(fills(mockTheme.c.accentWash)).toHaveLength(1);
    expect(fills(mockTheme.c.accentSoft)).toHaveLength(0);
    // the 7th of October (the 7th of the next month shows too): its number white on the fill
    expect(screen.getAllByText('7').filter((t) => StyleSheet.flatten(t.props.style)?.color === mockTheme.c.accentContrast)).toHaveLength(1);
  });

  it('without a day: the field shows the week, the week’s month opens; typed „kw 46“ is the week, „15.11.“ the day', async () => {
    await render(<DatePicker mode="weekOrDay" today={TODAY} week="2026-W44" onPick={onPick} />);
    const field = screen.getByLabelText('Woche oder Tag eintippen');
    expect(field.props.value).toBe('KW 44 2026');
    expect(weekCells()[4]).toBeSelected();
    await act(async () => {
      fireEvent.changeText(field, 'kw 46');
    });
    expect(screen.getByText('KW 46 · 9.–15. Nov 2026')).toBeTruthy();
    await act(async () => {
      fireEvent(field, 'submitEditing');
    });
    expect(onPick).toHaveBeenLastCalledWith({ week: '2026-W46' });
    await act(async () => {
      fireEvent.changeText(field, '15.11.');
    });
    await act(async () => {
      fireEvent(field, 'submitEditing');
    });
    expect(onPick).toHaveBeenLastCalledWith({ date: '2026-11-15' });
  });

  it('the quick choices of „week or day“: Heute and Morgen as days, the weeks from last week on', async () => {
    await render(<DatePicker mode="weekOrDay" today={TODAY} value="2026-10-07" week="2026-W41" onPick={onPick} quick="weekOrDay" />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/^Vorige Woche \(KW 40 · /));
    });
    expect(onPick).toHaveBeenLastCalledWith({ week: '2026-W40' });
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/^Morgen \(Samstag, 10\. Oktober 2026/));
    });
    expect(onPick).toHaveBeenLastCalledWith({ date: '2026-10-10' });
  });

  it('busy dots: on exactly the days `marks` names, none without marks', async () => {
    const busy = new Set(['2026-10-05', '2026-10-20']);
    const marks = jest.fn((d: string) => busy.has(d));
    const { toJSON, rerender } = await render(<DatePicker mode="weekOrDay" today={TODAY} value="2026-10-07" week="2026-W41" onPick={onPick} marks={marks} />);
    // a dot is a 4 × 4 view with the radius 2 inside a day's face
    const dots = (tree: unknown): number => {
      let n = 0;
      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        const el = node as { props?: { style?: unknown }; children?: unknown };
        const flat = [el.props?.style].flat(4).filter(Boolean) as { width?: number; height?: number; borderRadius?: number }[];
        if (flat.some((st) => st.width === 4) && flat.some((st) => st.height === 4) && flat.some((st) => st.borderRadius === 2)) n += 1;
        walk(el.children);
      };
      walk(tree);
      return n;
    };
    expect(dots(toJSON())).toBe(2);
    expect(marks).toHaveBeenCalledWith('2026-10-05');
    await rerender(<DatePicker mode="weekOrDay" today={TODAY} value="2026-10-07" week="2026-W41" onPick={onPick} />);
    expect(dots(toJSON())).toBe(0);
  });
});
