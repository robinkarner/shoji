// The shade slider of a category (r13-g20, Auftrag runde13-los-m Paket G20, G20-E2): ten fields in the real tones of the shades 1–10
// of the column's colour (left the quietest), the chosen one with a ring in `accent`, a dot under each field where another category
// of the column stands, the narrow field „ohne“ in the tone without a category; natively an adjustable with the value spoken
// („Stufe 6 von 10“), increment and decrement step it.

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { describe, expect, it, jest } from '@jest/globals';
import { StyleSheet } from 'react-native';

import { ShadeSlider } from '@/ui/common/ShadeSlider';
import { categoryShade, categorySoft } from '@/ui/theme/tokens';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');

async function slider(value = 6, peers: number[] = [5, 9]) {
  const onPreview = jest.fn();
  const onChange = jest.fn();
  await render(<ShadeSlider value={value} peers={peers} colorKey="blue" theme={theme} name="Prüfung" touch onPreview={onPreview} onChange={onChange} />);
  return { onPreview, onChange };
}
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, HIDDEN).props.style);
const action = (actionName: string) => fireEvent(screen.getByTestId('shade-slider'), 'accessibilityAction', { nativeEvent: { actionName } });

describe('ShadeSlider', () => {
  it('ten fields in the tones of shades 1–10 of the column colour, all different, none the tone without a category', async () => {
    await slider();
    const tones = Array.from({ length: 10 }, (_, i) => styleOf(`shade-cell-${i + 1}`).backgroundColor);
    expect(tones).toEqual(Array.from({ length: 10 }, (_, i) => categoryShade('blue', 'lite', i + 1)));
    expect(new Set(tones).size).toBe(10);
    expect(tones).not.toContain(categorySoft('blue', 'lite'));
    expect(screen.queryByTestId('shade-cell-0', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('shade-cell-11', HIDDEN)).toBeNull();
  });

  it('the chosen field carries the ring in accent – only it', async () => {
    await slider(6);
    expect(screen.getAllByTestId('shade-ring', HIDDEN)).toHaveLength(1);
    expect(within(screen.getByTestId('shade-cell-6', HIDDEN)).getByTestId('shade-ring', HIDDEN)).toBeOnTheScreen();
    expect(styleOf('shade-ring').borderColor).toBe(theme.c.accent);
  });

  it('a dot under each shade another category stands at, no other', async () => {
    await slider(6, [5, 9]);
    expect(screen.getByTestId('shade-peer-5', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByTestId('shade-peer-9', HIDDEN)).toBeOnTheScreen();
    for (const s of [1, 2, 3, 4, 6, 7, 8, 10]) expect(screen.queryByTestId(`shade-peer-${s}`, HIDDEN)).toBeNull();
  });

  it('the narrow field „ohne“ in the tone without a category, 12 px wide, hidden from assistive technology', async () => {
    await slider();
    const style = styleOf('shade-none');
    expect(style.backgroundColor).toBe(categorySoft('blue', 'lite'));
    expect(style.width).toBe(12);
    expect(screen.queryByTestId('shade-none')).toBeNull();
  });

  it('natively an adjustable „Stufe von „Prüfung““ with „Stufe 6 von 10“; increment and decrement choose the next shade', async () => {
    const { onChange } = await slider(6);
    const band = screen.getByTestId('shade-slider');
    expect(band.props.accessibilityRole).toBe('adjustable');
    expect(band.props.accessibilityLabel).toBe('Stufe von „Prüfung“');
    expect(band.props.accessibilityValue).toEqual({ min: 1, max: 10, now: 6, text: 'Stufe 6 von 10' });
    await action('increment');
    await action('decrement');
    expect(onChange.mock.calls).toEqual([[7], [5]]);
  });

  it('at shade 10 increment chooses nothing (the ring stays at 10)', async () => {
    const { onChange } = await slider(10, []);
    await action('increment');
    expect(onChange).not.toHaveBeenCalled();
    expect(within(screen.getByTestId('shade-cell-10', HIDDEN)).getByTestId('shade-ring', HIDDEN)).toBeOnTheScreen();
  });
});
