// ItemKindSwitch (r13-u6, U-E10): the details' switch „Aufgabe · Termin“ – two segments, the item's kind chosen; a press on the
// other reports it, a press on the chosen one reports nothing (no empty undo step); the group is named for what it chooses.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';

import type { KindChoice } from '@/core/domain/itemKind';
import { ItemKindSwitch, KIND_SWITCH_TITLE } from '@/ui/common/ItemKindSwitch';

import { makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');

describe('ItemKindSwitch', () => {
  it('shows „Aufgabe“ and „Termin“, the item’s kind chosen', async () => {
    await render(<ItemKindSwitch theme={theme} value="task" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aufgabe' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Termin' })).not.toBeSelected();
    await screen.rerender(<ItemKindSwitch theme={theme} value="event" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Termin' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Aufgabe' })).not.toBeSelected();
  });

  it('a press on the other kind reports it; a press on the chosen one reports nothing', async () => {
    const onChange = jest.fn<(c: KindChoice) => void>();
    const user = userEvent.setup();
    await render(<ItemKindSwitch theme={theme} value="task" onChange={onChange} />);
    await user.press(screen.getByRole('button', { name: 'Termin' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('event');
    await user.press(screen.getByRole('button', { name: 'Aufgabe' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('the tooltip names the key K', () => {
    expect(KIND_SWITCH_TITLE).toBe('Aufgabe oder Termin (Taste K)');
  });
});
