// The menu a hold asks for, as the app's menu host shows it (Paket r14-mt, Auftrag runde14-1.0.2-teil-c Paket MT requirement 1;
// E26, E24; R13-W5-B6). The drag controllers ask with the element's window rectangle (requestHoldMenu): the item menu then stands at
// the element; a routine day of the calendar is no stored item – its right click opens the day's menu, and so does the hold, at
// the day's block; while the element's title is being written nothing opens (E26: holding stays as it was).

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';

import type { CalendarDay } from '@/core/recurrence/calendarDays';
import { ItemMenuHost } from '@/ui/app/ItemMenu';
import * as routineDays from '@/ui/calendar/routineDays';
import { useAppStore } from '@/ui/state/appStore';
import { requestHoldMenu, useItemMenu, useTitleEdit } from '@/ui/state/itemUi';
import { useRoutineDayMenu } from '@/ui/state/recurrenceAsk';
import { ThemeProvider } from '@/ui/theme/useTheme';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));

const RECT = { x: 300, y: 200, width: 120, height: 40 };

afterEach(() => {
  jest.restoreAllMocks();
  useItemMenu.getState().hide();
  useRoutineDayMenu.getState().hide();
  useTitleEdit.getState().stop();
});

describe('r14-mt: the menu a hold asks for', () => {
  it('a stored element: the item menu’s request carries its rectangle (E24: at the element, never at the finger)', () => {
    requestHoldMenu('it-1', RECT, true);
    expect(useItemMenu.getState().request).toEqual({ itemId: 'it-1', x: 360, y: 220, inlineEdit: true, rect: RECT });
  });

  it('while its title is being written: no request (E26)', () => {
    useTitleEdit.getState().start('it-1', false, true);
    requestHoldMenu('it-1', RECT, true);
    expect(useItemMenu.getState().request).toBeUndefined();
  });

  it('a routine day of the calendar: the host hands it to the day’s menu at the block, with the rows of its card', async () => {
    const day = { seriesId: 's-1', key: '2026-10-09', date: '2026-10-09', week: '2026-W41', state: 'open', event: false, title: 'Laufen', columnId: 'col-1' } as unknown as CalendarDay;
    jest.spyOn(routineDays, 'routineDayOf').mockImplementation((_s, id) => (id === 's-1~2026-10-09' ? ({ id, routineDay: day } as unknown as ReturnType<typeof routineDays.routineDayOf>) : undefined));
    useAppStore.setState({ items: {} });
    await render(
      <ThemeProvider>
        <ItemMenuHost />
      </ThemeProvider>,
    );
    await act(async () => requestHoldMenu('s-1~2026-10-09', RECT, false));
    expect(useItemMenu.getState().request).toBeUndefined();
    const r = useRoutineDayMenu.getState().request;
    expect(r).toMatchObject({ seriesId: 's-1', date: '2026-10-09', pick: '2026-10-09', rect: RECT, point: { x: 360, y: 220 } });
    expect(r?.calendar?.title).toContain('Laufen');
    expect(r?.calendar?.rows.map((row) => row.label)).toEqual(['Als Termin …', 'Löschen …']);
  });
});
