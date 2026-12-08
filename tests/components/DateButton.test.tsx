// DateButton (r13-g26, requirement 8; G26-E2, G26-E6, G26-E7): the date field's trigger – its label „Mi, 28.10.2026“ with and
// without a value, the accessible name „<field>: <the day spoken>“, a press opens the window (a dialog named „<field>: Datum
// wählen“, the sheet's heading), a picked day goes to the caller with a tick and closes it; the system's back and a view switch
// (a transient layer, BM-11) close it without a change; an end's window does not let a day before the start be picked. The
// window's place, Esc, the press beside and the focus are web only (Playwright, tests/web/r13-g26.spec.ts).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { closeRegisteredLayers } from '@/ui/app/transientLayers';
import { DateButton, dateButtonName } from '@/ui/common/DateButton';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const mockTick = jest.fn();
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => mockTick() } }));
// the trigger's window rectangle: Jest has no layout (natively measureInWindow answers after the frame)
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 0, y: 400, width: 160, height: 40 }, null),
}));

const TODAY = '2026-10-09';
const onPick = jest.fn();

type Host = { props: Record<string, unknown>; parent: Host | null };

/** The modal around the window (its onRequestClose is the system's back). */
function modalOf(el: Host): Host {
  let n: Host | null = el;
  while (n && typeof n.props.onRequestClose !== 'function') n = n.parent;
  if (!n) throw new Error('no modal');
  return n;
}

/** The window's panel: a dialog named by its label (a View with a role is no accessibility element to *ByRole, as ConfirmDialog). */
const dialog = (name: string) => screen.queryAllByLabelText(name, { includeHiddenElements: true }).find((e) => e.props.role === 'dialog') ?? null;

beforeEach(() => {
  onPick.mockClear();
  mockTick.mockClear();
});

describe('dateButtonName', () => {
  it('names the field and the day spoken, without a value the placeholder', () => {
    expect(dateButtonName('Beginn', '2026-10-28')).toBe('Beginn: Mittwoch, 28. Oktober 2026, KW 44');
    expect(dateButtonName('Ende', undefined, 'Datum wählen')).toBe('Ende: Datum wählen');
    expect(dateButtonName('Ende', undefined)).toBe('Ende: kein Datum');
  });
});

describe('DateButton', () => {
  it('shows the day with weekday and year; empty, the placeholder; the name for assistive technology', async () => {
    const { rerender } = await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} />);
    const button = screen.getByRole('button', { name: 'Beginn: Freitag, 9. Oktober 2026, KW 41' });
    expect(button).toHaveTextContent('Fr, 9.10.2026');
    expect(button.props.accessibilityState?.expanded ?? button.props['aria-expanded']).toBe(false);
    await rerender(<DateButton theme={mockTheme} label="Ende" today={TODAY} onPick={onPick} />);
    expect(screen.getByRole('button', { name: 'Ende: Datum wählen' })).toHaveTextContent('Datum wählen');
  });

  it('the caller’s error draws the edge in bad', async () => {
    await render(<DateButton theme={mockTheme} label="Ende" value="2026-10-01" today={TODAY} onPick={onPick} invalid />);
    const style = screen.getByRole('button', { name: /^Ende: / }).props.style as unknown;
    const flat = StyleSheet.flatten((typeof style === 'function' ? (style as (s: object) => ViewStyle)({ pressed: false, hovered: false }) : style) as ViewStyle);
    expect(flat.borderColor).toBe(mockTheme.c.bad);
  });

  it('a press opens the window on the value’s month, a picked day goes to the caller with a tick and closes it', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} />);
    expect(dialog('Beginn: Datum wählen')).toBeNull();
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    expect(dialog('Beginn: Datum wählen')).not.toBeNull();
    // the sheet's heading names the field; the month head
    expect(screen.getByText('BEGINN')).toBeTruthy();
    expect(screen.getByText('Oktober 2026')).toBeTruthy();
    await user.press(screen.getByRole('button', { name: 'Mittwoch, 14. Oktober 2026, KW 42' }));
    expect(onPick).toHaveBeenCalledWith({ date: '2026-10-14' });
    expect(mockTick).toHaveBeenCalledTimes(1);
    expect(dialog('Beginn: Datum wählen')).toBeNull();
  });

  it('the month pages forward and back; six rows of seven days in every month', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} />);
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    const days = () => screen.getAllByRole('button').filter((b) => /, KW \d+$/.test(String(b.props.accessibilityLabel)) && !/^Beginn/.test(String(b.props.accessibilityLabel)));
    expect(days()).toHaveLength(42);
    for (const month of ['November 2026', 'Dezember 2026', 'Jänner 2027', 'Februar 2027']) {
      await user.press(screen.getByRole('button', { name: 'Nächster Monat' }));
      expect(screen.getByText(month)).toBeTruthy();
      expect(days()).toHaveLength(42);
    }
    await user.press(screen.getByRole('button', { name: 'Voriger Monat' }));
    expect(screen.getByText('Jänner 2027')).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('the system’s back and a view switch close the window without a change', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} />);
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    const panel = dialog('Beginn: Datum wählen') as unknown as Host;
    await act(async () => {
      (modalOf(panel).props.onRequestClose as () => void)();
    });
    expect(dialog('Beginn: Datum wählen')).toBeNull();
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    expect(dialog('Beginn: Datum wählen')).not.toBeNull();
    await act(async () => {
      closeRegisteredLayers();
    });
    expect(dialog('Beginn: Datum wählen')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('an end: the days before the start are unpickable („vor Beginn“), a press on one changes nothing, a day from the start on is taken (the band: tests/web/r13-g26.spec.ts)', async () => {
    const user = userEvent.setup();
    const before = (d: string) => (d < '2026-10-14' ? 'vor Beginn' : undefined);
    await render(<DateButton theme={mockTheme} label="Ende" value="2026-10-20" today={TODAY} onPick={onPick} picker={{ rangeFrom: '2026-10-14', disabled: before }} />);
    await user.press(screen.getByRole('button', { name: /^Ende: / }));
    const day13 = screen.getByRole('button', { name: 'Dienstag, 13. Oktober 2026, KW 42' });
    expect(day13.props['aria-disabled'] ?? day13.props.accessibilityState?.disabled).toBe(true);
    fireEvent.press(day13);
    expect(onPick).not.toHaveBeenCalled();
    expect(dialog('Ende: Datum wählen')).not.toBeNull();
    const day14 = screen.getByRole('button', { name: 'Mittwoch, 14. Oktober 2026, KW 42' });
    expect(day14.props['aria-disabled'] ?? day14.props.accessibilityState?.disabled).toBeFalsy();
    await user.press(screen.getByRole('button', { name: 'Mittwoch, 28. Oktober 2026, KW 44' }));
    expect(onPick).toHaveBeenCalledWith({ date: '2026-10-28' });
  });
});

// r13-g27 (G27-E2, G27-E3): the text field with its preview and the quick choices – natively Enter is the field's submit
describe('DateButton: typing and quick choices (r13-g27)', () => {
  const field = () => screen.getByLabelText('Datum eintippen');

  it('the field shows the value; typed, the preview names the day, the submit takes it and closes the window', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} picker={{ quick: 'start' }} />);
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    expect(field().props.value).toBe('9.10.2026');
    await act(async () => {
      fireEvent.changeText(field(), 'morgen');
    });
    expect(screen.getByText('Samstag, 10. Oktober 2026 · KW 41')).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent(field(), 'submitEditing');
    });
    expect(onPick).toHaveBeenCalledWith({ date: '2026-10-10' });
    expect(dialog('Beginn: Datum wählen')).toBeNull();
  });

  it('an error stays open and names its reason; nothing is taken', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today={TODAY} onPick={onPick} />);
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    await act(async () => {
      fireEvent.changeText(field(), '15');
    });
    await act(async () => {
      fireEvent(field(), 'submitEditing');
    });
    expect(screen.getByText('Monat fehlt – z. B. 15.11.')).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
    expect(dialog('Beginn: Datum wählen')).not.toBeNull();
  });

  it('the quick choices of a start; what lies outside min is left out; a press takes one', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Beginn" value="2026-10-12" today={TODAY} onPick={onPick} picker={{ quick: 'start', min: '2026-10-12' }} />);
    await user.press(screen.getByRole('button', { name: /^Beginn: / }));
    expect(screen.queryByRole('button', { name: /^Heute \(/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Morgen \(/ })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'In 1 Woche (Freitag, 16. Oktober 2026, KW 42)' }));
    expect(onPick).toHaveBeenCalledWith({ date: '2026-10-16' });
    expect(mockTick).toHaveBeenCalledTimes(1);
    expect(dialog('Beginn: Datum wählen')).toBeNull();
  });

  it('an end’s quick choices count from its start', async () => {
    const user = userEvent.setup();
    await render(<DateButton theme={mockTheme} label="Ende" value="2026-10-20" today={TODAY} onPick={onPick} picker={{ quick: 'end', rangeFrom: '2026-10-14' }} />);
    await user.press(screen.getByRole('button', { name: /^Ende: / }));
    await user.press(screen.getByRole('button', { name: /^3 Monate lang \(/ }));
    expect(onPick).toHaveBeenCalledWith({ date: '2027-01-13' });
  });
});
