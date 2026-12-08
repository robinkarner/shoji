// ChipField (r14-gf8, Robin N218-2 „Wieso genau eigene so viel größer ist als … 30, 45“): the duration's „eigene“ is a small chip
// of the row – the face 28 px high, radius 6, a 1-px frame in controlBorder on controlBg, mono 13 like the chips 15 to 120; at the
// touch (Jest runs as iOS) the field itself is 44 px high, the face in its middle. Focused the frame turns accent; after Esc
// (Field's onCancel) it rests again, without the blur reaching the caller.

import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { CHIP_FIELD_H, ChipField } from '@/ui/common/ChipField';

import { makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('deep');

/** The drawn face: the field's sibling before it. */
function faceOf(field: { parent: unknown }): ViewStyle {
  const wrap = field.parent as { children: { props: { style?: unknown } }[] };
  return StyleSheet.flatten(wrap.children[0].props.style as ViewStyle);
}

describe('ChipField', () => {
  // r14-fm1 (Robin N309 „maßvoll“): the chips' corner is 4 now (before 6)
  it('am Touch: das Feld 44 px hoch und durchsichtig, die Fläche eines kleinen Chips (28, Radius 4, controlBorder auf controlBg) mittig darin, Schrift 13', async () => {
    await render(<ChipField theme={theme} mono center width={73} value="" onChangeText={() => {}} placeholder="eigene" accessibilityLabel="Dauer eigene" />);
    const field = screen.getByLabelText('Dauer eigene');
    const style = StyleSheet.flatten(field.props.style as TextStyle);
    expect(style).toMatchObject({ height: 44, width: 73, fontSize: 13, borderWidth: 0, backgroundColor: 'transparent', fontFamily: 'JetBrainsMono_400Regular' });
    expect(CHIP_FIELD_H).toBe(28);
    expect(faceOf(field)).toMatchObject({ position: 'absolute', top: 8, height: 28, borderRadius: 4, borderWidth: 1, borderColor: theme.c.controlBorder, backgroundColor: theme.c.controlBg });
    expect(StyleSheet.flatten((field.parent as unknown as { props: { style?: ViewStyle } }).props.style)).toMatchObject({ width: 73, height: 44 });
  });

  it('r14-gf8 Nachbesserung (R14-GF8-G2): with the row’s height 44 at the touch the face fills the field – no smaller face in the 44-px target', async () => {
    await render(<ChipField theme={theme} mono center width={73} height={44} value="" onChangeText={() => {}} placeholder="eigene" accessibilityLabel="Dauer eigene" />);
    const field = screen.getByLabelText('Dauer eigene');
    expect(StyleSheet.flatten(field.props.style as TextStyle)).toMatchObject({ height: 44 });
    expect(faceOf(field)).toMatchObject({ top: 0, height: 44, borderRadius: 4 });
  });

  it('Fokus: der Rahmen der Fläche in accent; Esc verwirft, die Fläche ruht wieder, das Blur danach erreicht den Aufrufer nicht', async () => {
    const onBlur = jest.fn();
    const onCancel = jest.fn();
    await render(<ChipField theme={theme} mono width={73} value="90" onChangeText={() => {}} onBlur={onBlur} onCancel={onCancel} accessibilityLabel="Dauer eigene" />);
    const field = screen.getByLabelText('Dauer eigene');
    await act(async () => fireEvent(field, 'focus'));
    expect(faceOf(screen.getByLabelText('Dauer eigene')).borderColor).toBe(theme.c.accent);
    await act(async () => fireEvent(screen.getByLabelText('Dauer eigene'), 'keyPress', { nativeEvent: { key: 'Escape' } }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent(screen.getByLabelText('Dauer eigene'), 'blur'));
    expect(onBlur).not.toHaveBeenCalled();
    expect(faceOf(screen.getByLabelText('Dauer eigene')).borderColor).toBe(theme.c.controlBorder);
  });
});
