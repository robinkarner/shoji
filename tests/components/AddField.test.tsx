// r13-g11 (Robin V393, V410 „Zwei Knöpfe“; Auftrag runde13-gestaltung, Paket G11): the board cell's field with its two buttons
// „Aufgabe“ and „Termin“, rendered natively (jest-expo renders as iOS): what each face holds (text, symbol), the names for assistive
// tech, and which kind each press creates; at the touch a press on a field nobody could see creates nothing.
// r14-al1 (E47, L-78 with N283 and N214-12): equal halves with the symbols the elements carry (circle, calendar) – stage B is gone;
// the first tap at the touch chooses the cell's area, a press on the chosen area's button creates there (its compartment too) and
// lets the area go; in the chosen area the buttons are framed.
// Nachbesserung r14-al1 (L-78): the buttons' names carry column and week (R14-AL1-B3, Anforderung 6 „Aufgabe in Sport, KW 48
// anlegen“), the chosen area's edge is controlEdge (R14-AL1-G5), and W shows the words without symbols (R14-AL1-G3).

import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { addCellKey, type AddFaces } from '@/core/layout/addReveal';
import { chooseArea, chosenArea, clearArea } from '@/ui/board/addFieldReveal';
import { AddField } from '@/ui/board/WeekRow';
import { DragProvider } from '@/ui/drag/DragContext';

import { HIDDEN, makeTheme } from './helpers';

// as tests/components/BoardNative.test.tsx: no database in Jest, and the scene module (it pulls in expo-router) replaced
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});

const theme = makeTheme('lite');
const WEEK = '2026-W41';
const COL = 'col-a';
const CELL = addCellKey(WEEK, COL);
const press = { nativeEvent: { pageX: 10, pageY: 10 } };

function Field({ faces, touch, onAddItem }: { faces: AddFaces; touch: boolean; onAddItem: (...args: unknown[]) => void }) {
  const shift = useSharedValue(0);
  const lift = useSharedValue(0);
  return <AddField index={0} x={0} width={touch ? 150 : 168} theme={theme} touch={touch} week={WEEK} columnId={COL} column={{ shift, lift }} faces={faces} onAddItem={onAddItem} onDeselect={() => undefined} columnName="Sport" />;
}

async function renderField(faces: AddFaces, touch = false) {
  const onAddItem = jest.fn();
  await render(
    <DragProvider>
      <Field faces={faces} touch={touch} onAddItem={onAddItem} />
    </DragProvider>,
  );
  return onAddItem;
}

const task = () => screen.getByRole('button', { name: 'Aufgabe in Sport, KW 41 anlegen' });
const event = () => screen.getByRole('button', { name: 'Termin in Sport, KW 41 anlegen' });
/** The face of a button (natively marked with its kind). */
const faceOf = (kind: 'task' | 'event') => StyleSheet.flatten(screen.getByTestId(`addface-${kind}`, HIDDEN).props.style) as Record<string, unknown>;

describe('AddField: two buttons in the cell (r13-g11, r14-al1)', () => {
  it('A: „Aufgabe“ and „Termin“ with text, each the symbol its elements carry, in equal halves', async () => {
    await renderField('A');
    expect(task()).toBeOnTheScreen();
    expect(event()).toBeOnTheScreen();
    expect(screen.getByText('Aufgabe', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('Termin', HIDDEN)).toBeOnTheScreen();
    expect(screen.getAllByTestId('icon-Circle', HIDDEN)).toHaveLength(1);
    expect(screen.getAllByTestId('icon-Calendar', HIDDEN)).toHaveLength(1);
    expect(screen.queryByTestId('icon-Plus', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('icon-CalendarPlus', HIDDEN)).not.toBeOnTheScreen();
    expect(StyleSheet.flatten(task().props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(event().props.style)).toMatchObject({ flex: 1 });
  });

  it('W: the words without their symbols (the word goes before the symbol, R14-AL1-G3), in equal halves', async () => {
    await renderField('W', true);
    expect(screen.getByText('Aufgabe', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('Termin', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Circle', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Calendar', HIDDEN)).not.toBeOnTheScreen();
    expect(StyleSheet.flatten(task().props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(event().props.style)).toMatchObject({ flex: 1 });
  });

  it('the names tell the cells apart: kind, column and week (Anforderung 6, R14-AL1-B3)', async () => {
    await renderField('A', true);
    expect(task().props.accessibilityLabel).toBe('Aufgabe in Sport, KW 41 anlegen');
    expect(event().props.accessibilityLabel).toBe('Termin in Sport, KW 41 anlegen');
  });

  it('C: both bare symbols in equal halves, no text – the names stay for assistive tech', async () => {
    await renderField('C', true);
    expect(screen.queryByText('Aufgabe', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByText('Termin', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getAllByTestId('icon-Circle', HIDDEN)).toHaveLength(1);
    expect(screen.getAllByTestId('icon-Calendar', HIDDEN)).toHaveLength(1);
    expect(StyleSheet.flatten(task().props.style)).toMatchObject({ flex: 1 });
    expect(StyleSheet.flatten(event().props.style)).toMatchObject({ flex: 1 });
  });

  it('with the mouse each press creates its kind in this cell: „Termin“ an appointment, „Aufgabe“ a task', async () => {
    const onAddItem = await renderField('A');
    await fireEvent.press(event(), press);
    expect(onAddItem).toHaveBeenLastCalledWith(WEEK, COL, undefined, 'event');
    await fireEvent.press(task(), press);
    expect(onAddItem).toHaveBeenLastCalledWith(WEEK, COL, undefined, 'task');
    expect(onAddItem).toHaveBeenCalledTimes(2);
  });

  // r14-gf1: the mock keeps the shared values (stable SharedValues in jest.setup.ts); r14-al1 (E47): the first tap chooses the area
  it('at the touch a press on either button of a field nobody could see only chooses its cell; a press on the chosen one creates and lets it go', async () => {
    const onAddItem = await renderField('A', true);
    for (const button of [event, task]) {
      await act(() => clearArea());
      await fireEvent(button(), 'pressIn');
      await fireEvent.press(button(), press);
      expect(chosenArea.value).toBe(CELL);
    }
    expect(onAddItem).not.toHaveBeenCalled();
    await fireEvent(task(), 'pressIn');
    await fireEvent.press(task(), press);
    expect(onAddItem).toHaveBeenCalledTimes(1);
    expect(onAddItem).toHaveBeenLastCalledWith(WEEK, COL, undefined, 'task');
    // a quick second tap meets a field nobody can see any more: it chooses, it does not create a second item (Abnahme (e))
    expect(chosenArea.value).toBe('');
    await fireEvent(task(), 'pressIn');
    await fireEvent.press(task(), press);
    expect(onAddItem).toHaveBeenCalledTimes(1);
    await act(() => clearArea());
  });

  it('a chosen compartment of the cell takes the new item; the chosen area frames the buttons (controlEdge, R14-AL1-G5)', async () => {
    const onAddItem = await renderField('A', true);
    expect(faceOf('task').borderColor).toBe('transparent');
    await act(() => chooseArea(`${CELL}/slot-mi`));
    expect(faceOf('task').borderColor).toBe(theme.c.controlEdge);
    expect(faceOf('event').borderColor).toBe(theme.c.controlEdge);
    await fireEvent(event(), 'pressIn');
    await fireEvent.press(event(), press);
    expect(onAddItem).toHaveBeenLastCalledWith(WEEK, COL, 'slot-mi', 'event');
    expect(chosenArea.value).toBe('');
    expect(faceOf('task').borderColor).toBe('transparent');
  });
});
