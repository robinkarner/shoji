// Field (Plan §7.2, Entscheidungen D7/D18): am Touch 44 px hoch; Esc mit onCancel verwirft den Entwurf und gibt den Fokus ab,
// ohne dass das Blur dieses Abgebens speichert. normalizeTimeInput: übliche Uhrzeit-Schreibweisen → HH:MM (Befund
// ipad-hoch-uhrzeit-schliessen-zweimal: „0930“ und „930“ wurden abgelehnt und die Eingabe verworfen).

import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type TextStyle } from 'react-native';

import { Field, normalizeTimeInput } from '@/ui/common/Field';

import { makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');

describe('normalizeTimeInput', () => {
  it.each([
    ['930', '09:30'],
    ['0930', '09:30'],
    ['9:30', '09:30'],
    ['09:30', '09:30'],
    ['9.30', '09:30'],
    ['9,30', '09:30'],
    ['9h30', '09:30'],
    ['21 30', '21:30'],
    ['2130', '21:30'],
    ['9', '09:00'],
    ['21', '21:00'],
    ['0', '00:00'],
    ['123', '01:23'],
    ['  7:05 ', '07:05'],
    ['12:30 Uhr', '12:30'],
    ['12.30uhr', '12:30'],
    ['23:59', '23:59'],
  ])('„%s“ → %s', (raw, expected) => {
    expect(normalizeTimeInput(raw)).toBe(expected);
  });

  it.each(['', 'abc', '24:00', '2400', '9:5', '9:60', '12345', '-1', '9:30:00', 'Uhr'])('„%s“ ist keine Uhrzeit', (raw) => {
    expect(normalizeTimeInput(raw)).toBeNull();
  });
});

describe('Field', () => {
  it('am Touch 44 px hoch (D7)', async () => {
    await render(<Field theme={theme} value="09:00" accessibilityLabel="Von" />);
    const style = StyleSheet.flatten(screen.getByLabelText('Von').props.style as TextStyle);
    expect(style.height).toBe(44);
  });

  it('Esc mit onCancel: verwirft (onCancel), das folgende Blur geht nicht an den Aufrufer', async () => {
    const onCancel = jest.fn();
    const onBlur = jest.fn();
    await render(<Field theme={theme} value="Entwurf" onCancel={onCancel} onBlur={onBlur} accessibilityLabel="Kurznotiz" />);
    const input = screen.getByLabelText('Kurznotiz');
    await fireEvent(input, 'focus');
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await fireEvent(input, 'blur');
    expect(onBlur).not.toHaveBeenCalled();
    // das nächste Verlassen nach erneutem Fokus speichert wieder
    await fireEvent(input, 'focus');
    await fireEvent(input, 'blur');
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('ohne onCancel bleibt Esc wirkungslos; andere Tasten gehen an onKeyPress', async () => {
    const onKeyPress = jest.fn();
    const onBlur = jest.fn();
    await render(<Field theme={theme} value="x" onKeyPress={onKeyPress} onBlur={onBlur} accessibilityLabel="Titel" />);
    const input = screen.getByLabelText('Titel');
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'a' }, preventDefault: () => {} });
    expect(onKeyPress).toHaveBeenCalledTimes(2);
    await fireEvent(input, 'blur');
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});
