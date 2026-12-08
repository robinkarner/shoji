// Titel in den Details (TitleField), Nachbesserung r12s/p10: an edit opened from outside (autoEdit) opens only when the request
// arrives – the save of a new item's typed title clears its fresh mark in the same commit that closes the field ('all' → 'end'),
// and the field opened again at once (P10-B10, the phone kept its keyboard up). Enter and Esc report their end (onKeyEnd) – the
// details hand the focus to the card whose tap started the edit (P10-B1); a blur does not.

import { describe, expect, it, jest } from '@jest/globals';
import { useState } from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { TitleField } from '@/ui/inspector/TitleField';

import { makeTheme } from './helpers';

// density liest den Store (Dichte-Einstellung); TitleField braucht davon nur die Touch-Mindesthöhe
jest.mock('@/ui/state/appStore', () => ({ useAppStore: Object.assign(() => undefined, { getState: () => ({}) }) }));

const theme = makeTheme('lite');
const INPUT = 'Titel';

type AutoEdit = 'all' | 'end' | undefined;

/**
 * The details' title as Inspector wires it: the commit of a changed title clears the fresh mark ('all' → 'end', as `patch` does
 * with clearFresh), the end of the edit clears the request (endPanelEdit); „request“ sends one from outside (a tap on a card the
 * overlay covers).
 */
function Host({ initial, onKeyEnd, onCommitted }: { initial: AutoEdit; onKeyEnd?: () => boolean; onCommitted?: () => void }) {
  const [auto, setAuto] = useState<AutoEdit>(initial);
  const [value, setValue] = useState('Neues Element');
  return (
    <>
      <TitleField
        theme={theme}
        value={value}
        done={false}
        autoEdit={auto}
        onChange={setValue}
        onCommit={() => {
          onCommitted?.();
          setAuto((a) => (a === 'all' ? 'end' : a));
        }}
        onCancel={() => setValue('Neues Element')}
        onEditingChange={(on) => {
          if (!on) setAuto(undefined);
        }}
        onKeyEnd={onKeyEnd}
      />
      <Text onPress={() => setAuto('end')}>request</Text>
    </>
  );
}

describe('TitleField (r12s/p10 Nachbesserung)', () => {
  it('Enter on a new item’s typed title saves and closes – the fresh mark falling off does not open it again (P10-B10)', async () => {
    const committed = jest.fn();
    await render(<Host initial="all" onCommitted={committed} />);
    const input = screen.getByLabelText(INPUT);
    await fireEvent.changeText(input, 'Arzt');
    await fireEvent(input, 'submitEditing');
    expect(committed).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText(INPUT)).toBeNull();
    expect(screen.getByLabelText('Titel ändern: Arzt')).toBeOnTheScreen();
  });

  it('a request arriving while the title only shows opens the field', async () => {
    await render(<Host initial={undefined} />);
    expect(screen.queryByLabelText(INPUT)).toBeNull();
    await fireEvent.press(screen.getByText('request'));
    expect(screen.getByLabelText(INPUT)).toBeOnTheScreen();
  });

  // r14-gf5 (requirement 4, Robin N215-4): natively a new item's title is marked whole when the field takes the focus (UIKit's
  // selectAll) – no selection set before the focus (it was lost, the first letter was appended); the first change uses it up
  it('natively a new item’s title marks itself on the focus (selectTextOnFocus), until the first change; a request with the caret does not', async () => {
    await render(<Host initial="all" />);
    const input = screen.getByLabelText(INPUT);
    expect(input.props.selectTextOnFocus).toBe(true);
    expect(input.props.selection).toBeUndefined();
    await fireEvent.changeText(input, 'A');
    expect(screen.getByLabelText(INPUT).props.selectTextOnFocus).toBe(false);
    await render(<Host initial="end" />);
    expect(screen.getByLabelText(INPUT).props.selectTextOnFocus).toBe(false);
  });

  it('Enter and Esc report the end by a key (onKeyEnd), a blur does not', async () => {
    const onKeyEnd = jest.fn(() => true);
    await render(<Host initial="end" onKeyEnd={onKeyEnd} />);
    await fireEvent(screen.getByLabelText(INPUT), 'submitEditing');
    expect(onKeyEnd).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText(INPUT)).toBeNull();

    await fireEvent.press(screen.getByText('request'));
    await fireEvent(screen.getByLabelText(INPUT), 'keyPress', { nativeEvent: { key: 'Escape' } });
    expect(onKeyEnd).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText(INPUT)).toBeNull();

    await fireEvent.press(screen.getByText('request'));
    await fireEvent(screen.getByLabelText(INPUT), 'blur', { nativeEvent: {} });
    expect(screen.queryByLabelText(INPUT)).toBeNull();
    expect(onKeyEnd).toHaveBeenCalledTimes(2);
  });
});
