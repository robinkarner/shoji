// Sammelrunde 1.1-M (NATIV-7): the name column of the details (and of the calendar's detail card, Form E of KG1/KG2) natively as
// the device draws its names. On the Android emulator (2.625 px/dp) „Wiederholen“ stood as „Wiederhol…“: the column came from the
// plain table width (80 px), Android draws 13 dp with 35 device pixels (13.33 dp) – 79.8 px in the regular face, 81.1 in medium.

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { PixelRatio, Platform } from 'react-native';

import { nameColumnWidth, TIME_FORM_NAMES } from '@/core/layout/detailsForm';
import { nativeFontSize, textWidth } from '@/core/layout/textWidth';
import { drawnNameColumn, timeFormLayout } from '@/ui/inspector/DetailsForm';
import { MAX_FONT_SCALE, TYPE } from '@/ui/theme/tokens';

const os = Platform.OS;

afterEach(() => {
  (Platform as { OS: string }).OS = os;
  jest.restoreAllMocks();
});

/** The widest name as drawn at this pixel ratio and text size (medium: the column never cuts the regular face either). */
function widest(names: readonly string[], pixelRatio: number, fontScale: number, android: boolean): number {
  const size = nativeFontSize(TYPE.chip, { fontScale, pixelRatio, android });
  return Math.max(...names.map((n) => textWidth(n, 'medium', size)));
}

describe('the details’ name column natively (NATIV-7)', () => {
  it('Android (2.625 px/dp): „Wiederholen“, „Zeitangabe“ and „Kategorie“ fit whole', () => {
    (Platform as { OS: string }).OS = 'android';
    jest.spyOn(PixelRatio, 'get').mockReturnValue(2.625);
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
    const column = drawnNameColumn(TIME_FORM_NAMES);
    expect(widest(['Wiederholen'], 2.625, 1, true)).toBeGreaterThan(nameColumnWidth(TIME_FORM_NAMES, TYPE.chip));
    expect(column).toBeGreaterThanOrEqual(widest(TIME_FORM_NAMES, 2.625, 1, true));
    expect(drawnNameColumn(['Kategorie', 'Stufe', 'Fach'])).toBeGreaterThanOrEqual(widest(['Kategorie'], 2.625, 1, true));
    expect(timeFormLayout(358, true).column).toBe(column);
  });

  it('a larger system text size widens the column with the names (capped like AppText)', () => {
    (Platform as { OS: string }).OS = 'ios';
    jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.5);
    expect(drawnNameColumn(TIME_FORM_NAMES)).toBeGreaterThanOrEqual(widest(TIME_FORM_NAMES, 3, MAX_FONT_SCALE, false));
  });
});
