// The short note as text (r13-g9, G9-E2 to E4; Auftrag runde13-gestaltung, Paket G9 „Jest: der Baustein nativ“): natively the
// note at rest is text, a tap writes (the field at the end, focused), the blur takes it over once, Enter takes it over once (its
// blur after it adds nothing), Esc calls onCancel and nothing else; the empty note says „Kurznotiz hinzufügen“; the panel's note
// at rest is a button „Kurznotiz bearbeiten“ with a 44-px row at the touch; the hint from 280 characters; a paste over 1.000 is
// cut with the toast. The draft is the host's (value / onChange), as in the Inspector.

import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';

import { NOTE_CUT_TOAST, NOTE_EDIT_LABEL, NOTE_EMPTY_TEXT, NoteText, type NoteTextVariant, otherNotesText, SERIES_SWITCH_LABEL } from '@/ui/common/NoteText';

import { LINE } from '@/ui/theme/tokens';

import { HIDDEN, makeTheme } from './helpers';

const mockShowToast = jest.fn();
jest.mock('@/ui/state/appStore', () => {
  const { DEFAULT_SETTINGS } = jest.requireActual<typeof import('@/core/domain/types')>('@/core/domain/types');
  const state = { settings: { ...DEFAULT_SETTINGS, density: 'comfortable', theme: 'lite' } };
  return { useAppStore: Object.assign(<T,>(sel: (s: typeof state) => T) => sel(state), { getState: () => ({ showToast: mockShowToast }) }) };
});

const theme = makeTheme('lite');

interface HostProps {
  variant?: NoteTextVariant;
  initial?: string;
  onCommit?: (draft: string) => void;
  onCancel?: () => void;
  onKeyEnd?: () => void;
}

/** The Inspector's wiring: the draft in the host, onCancel puts the stored note back. */
function Host({ variant = 'panel', initial = '', onCommit, onCancel, onKeyEnd }: HostProps) {
  const [stored, setStored] = useState(initial);
  const [draft, setDraft] = useState(initial);
  return (
    <NoteText
      theme={theme}
      variant={variant}
      value={draft}
      onChange={setDraft}
      onCommit={() => {
        onCommit?.(draft);
        setStored(draft.trim());
      }}
      onCancel={() => {
        onCancel?.();
        setDraft(stored);
      }}
      onAsDocument={() => {}}
      onKeyEnd={onKeyEnd}
    />
  );
}

const field = () => screen.queryByLabelText('Kurznotiz');

describe('NoteText native (r13-g9)', () => {
  it('at rest no field; a tap on the text opens the field focused with the note, the blur takes it over once', async () => {
    const commit = jest.fn();
    await render(<Host initial="Halle 2" onCommit={commit} />);
    expect(field()).toBeNull();
    expect(screen.getByText('Halle 2')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    const input = screen.getByLabelText('Kurznotiz');
    expect(input.props.autoFocus).toBe(true);
    expect(input.props.value).toBe('Halle 2');
    await fireEvent.changeText(input, 'Halle 3');
    await fireEvent(input, 'blur');
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith('Halle 3');
    expect(field()).toBeNull();
    expect(screen.getByText('Halle 3')).toBeTruthy();
  });

  it('Enter takes it over once (its blur after adds nothing) and reports the key end', async () => {
    const commit = jest.fn();
    const keyEnd = jest.fn();
    await render(<Host initial="" onCommit={commit} onKeyEnd={keyEnd} />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    const input = screen.getByLabelText('Kurznotiz');
    await fireEvent.changeText(input, 'Neu');
    await fireEvent(input, 'submitEditing');
    await fireEvent(input, 'blur');
    expect(commit).toHaveBeenCalledTimes(1);
    expect(keyEnd).toHaveBeenCalledTimes(1);
    expect(field()).toBeNull();
  });

  it('Esc (hardware keyboard) calls onCancel only – the draft is gone, nothing is taken over', async () => {
    const commit = jest.fn();
    const cancel = jest.fn();
    await render(<Host initial="Alt" onCommit={commit} onCancel={cancel} />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    const input = screen.getByLabelText('Kurznotiz');
    await fireEvent.changeText(input, 'Verworfen');
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Escape' } });
    await fireEvent(input, 'blur');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByText('Alt')).toBeTruthy();
  });

  it('the empty note says „Kurznotiz hinzufügen“; the panel row is at least 44 px high at the touch', async () => {
    await render(<Host initial="" />);
    expect(screen.getByText(NOTE_EMPTY_TEXT)).toBeTruthy();
    const row = StyleSheet.flatten(screen.getByRole('button', { name: NOTE_EDIT_LABEL }).props.style as ViewStyle);
    expect(Number(row.paddingVertical) * 2 + LINE.body).toBeGreaterThanOrEqual(44);
  });

  it('the card: the text itself is the press (as before r13-g9), no sign row', async () => {
    const commit = jest.fn();
    await render(<Host variant="card" initial="Mit Anna" onCommit={commit} />);
    expect(screen.queryByRole('button', { name: NOTE_EDIT_LABEL })).toBeNull();
    await fireEvent.press(screen.getByText('Mit Anna'));
    const input = screen.getByLabelText('Kurznotiz');
    await fireEvent(input, 'blur');
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('without `series` (an ordinary item) no switch while writing (r13-g24)', async () => {
    await render(<Host initial="Halle 2" />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    expect(screen.queryByRole('button', { name: SERIES_SWITCH_LABEL })).toBeNull();
  });

  it('from 280 characters the hint; a paste over 1.000 is cut with the toast', async () => {
    mockShowToast.mockClear();
    await render(<Host initial={'x'.repeat(280)} />);
    expect(screen.getByText('Länger?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    await fireEvent.changeText(screen.getByLabelText('Kurznotiz'), 'x'.repeat(280) + 'p'.repeat(900));
    expect((screen.getByLabelText('Kurznotiz').props.value as string).length).toBe(1000);
    expect(mockShowToast).toHaveBeenCalledWith(NOTE_CUT_TOAST);
    expect(screen.getByText('Höchstens 1.000 Zeichen. Länger?')).toBeTruthy();
  });
});

interface SeriesHostProps {
  variant?: NoteTextVariant;
  initial?: string;
  /** The note shown is the series' (the switch starts on, `Repeat` at rest). */
  shown?: boolean;
  others?: number;
  onCommit?: (draft: string, on: boolean, replace: boolean) => void;
}

/** The details' wiring of a week item (r13-g24): the switch and the answer are drafts of the host, reset by a take-over. */
function SeriesHost({ variant = 'panel', initial = '', shown = false, others = 0, onCommit }: SeriesHostProps) {
  const [draft, setDraft] = useState(initial);
  const [on, setOn] = useState(shown);
  const [replace, setReplace] = useState(false);
  return (
    <NoteText
      theme={theme}
      variant={variant}
      value={draft}
      onChange={setDraft}
      onCommit={() => onCommit?.(draft, on, replace)}
      onCancel={() => setDraft(initial)}
      onAsDocument={() => {}}
      series={{ shown, on, onToggle: setOn, others: on ? others : 0, replace, onReplace: setReplace }}
    />
  );
}

describe('NoteText: the switch „Für alle Wochen“ (r13-g24, G24-E2, E5)', () => {
  it('at rest a series’ note has `Repeat` before it instead of the note’s sign, an own note the sign', async () => {
    await render(<SeriesHost initial="Gilt immer" shown />);
    expect(screen.getByTestId('icon-Repeat', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('icon-TextAlignStart', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: SERIES_SWITCH_LABEL })).toBeNull();
    await screen.rerender(<SeriesHost initial="Nur diese Woche" />);
    expect(screen.getByTestId('icon-TextAlignStart', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Repeat', HIDDEN)).not.toBeOnTheScreen();
  });

  it('while writing: off by default for an own note, on for the series’ note; a press toggles it and the writing goes on', async () => {
    const commit = jest.fn();
    await render(<SeriesHost initial="Nur diese Woche" onCommit={commit} />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    const toggle = screen.getByRole('button', { name: SERIES_SWITCH_LABEL });
    expect(toggle).not.toBeSelected();
    await fireEvent.press(toggle);
    expect(screen.getByRole('button', { name: SERIES_SWITCH_LABEL })).toBeSelected();
    // the field is still there: the press ended nothing, nothing was taken over
    expect(field()).not.toBeNull();
    expect(commit).not.toHaveBeenCalled();
    await fireEvent(screen.getByLabelText('Kurznotiz'), 'submitEditing');
    expect(commit).toHaveBeenCalledWith('Nur diese Woche', true, false);
  });

  it('starts on for the series’ note; the touch target is at least 44 × 44 px around a 28-px face', async () => {
    await render(<SeriesHost initial="Gilt immer" shown />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    const toggle = screen.getByRole('button', { name: SERIES_SWITCH_LABEL });
    expect(toggle).toBeSelected();
    const hit = StyleSheet.flatten(toggle.props.style as ViewStyle);
    expect(Number(hit.minHeight)).toBeGreaterThanOrEqual(44);
    expect(Number(hit.minWidth)).toBeGreaterThanOrEqual(44);
    const face = StyleSheet.flatten((toggle as unknown as { children: { props: { style?: unknown } }[] }).children[0].props.style as ViewStyle);
    expect(face.minHeight).toBe(28);
  });

  it('on with other weeks’ own notes: the question, „Behalten“ chosen first, „Ersetzen“ on a press (G24-E5)', async () => {
    const commit = jest.fn();
    await render(<SeriesHost initial="Gilt immer" shown others={2} onCommit={commit} />);
    await fireEvent.press(screen.getByRole('button', { name: NOTE_EDIT_LABEL }));
    expect(screen.getByText(otherNotesText(2))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eigene Notizen behalten' })).toBeSelected();
    await fireEvent.press(screen.getByRole('button', { name: 'Eigene Notizen ersetzen' }));
    expect(screen.getByRole('button', { name: 'Eigene Notizen ersetzen' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Eigene Notizen behalten' })).not.toBeSelected();
    await fireEvent(screen.getByLabelText('Kurznotiz'), 'submitEditing');
    expect(commit).toHaveBeenCalledWith('Gilt immer', true, true);
    expect(otherNotesText(1)).toBe('1 Woche hat eine eigene Notiz:');
  });

  it('switched off, no question; the card shows the switch under its field too', async () => {
    await render(<SeriesHost variant="card" initial="Gilt immer" shown others={1} />);
    await fireEvent.press(screen.getByText('Gilt immer'));
    expect(screen.getByText(otherNotesText(1))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: SERIES_SWITCH_LABEL }));
    expect(screen.queryByText(otherNotesText(1))).toBeNull();
    expect(field()).not.toBeNull();
  });
});
