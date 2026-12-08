// The phone's operation by width and height (r14-fo, Auftrag runde14-1.0.2-teil-b Paket FO requirement 1 and 7 (a); E11, Robin
// N224 „Das Problem heute sieht man quer vom Kalender nichts.“, N235 Ansatz A R1): narrower than 768 px OR lower than 500 px – at
// the boundaries and in the real formats, and the details' placement and the side panel follow the same rule.

import { describe, expect, it } from 'vitest';

import { BREAKPOINT_TABLET, inspectorPlacement, isPhoneLayout, modeFor, PHONE_HEIGHT_BELOW, phoneLayoutLimits, selectionPlacement, sidePlacement } from '../../src/core/layout/breakpoints';
import { datePickerFrame } from '../../src/core/layout/datePickerFrame';
import { PANEL_SIDE_PHONE_HINT, panelSidePhoneHint, phoneLimitWords } from '../../src/core/layout/panelSide';
import { isPhoneBar } from '../../src/core/layout/topbarFit';

describe('isPhoneLayout (E11)', () => {
  it('the boundaries: 768 px wide and 500 px high', () => {
    expect(BREAKPOINT_TABLET).toBe(768);
    expect(PHONE_HEIGHT_BELOW).toBe(500);
    expect(isPhoneLayout(767, 1024)).toBe(true);
    expect(isPhoneLayout(768, 1024)).toBe(false);
    expect(isPhoneLayout(1024, 499)).toBe(true);
    expect(isPhoneLayout(1024, 500)).toBe(false);
    expect(isPhoneLayout(767, 499)).toBe(true);
    expect(isPhoneLayout(768, 500)).toBe(false);
  });

  // the formats of the Auftrag (7 a): the iPhone across and upright, the iPad's split screen at ½ and ⅔, the iPad upright and
  // across, a desktop window and a desktop window lower than 500 px
  const FORMATS: { name: string; width: number; height: number; phone: boolean }[] = [
    { name: 'iPhone quer', width: 844, height: 390, phone: true },
    { name: 'iPhone hoch', width: 390, height: 844, phone: true },
    { name: 'Split View ½', width: 590, height: 820, phone: true },
    { name: 'Split View ⅔', width: 780, height: 820, phone: false },
    { name: 'iPad hoch', width: 820, height: 1180, phone: false },
    { name: 'iPad quer', width: 1180, height: 820, phone: false },
    { name: 'Desktop', width: 1440, height: 900, phone: false },
    { name: 'Desktop niedrig', width: 1440, height: 480, phone: true },
  ];
  for (const f of FORMATS) {
    it(`${f.name} (${f.width} × ${f.height}): ${f.phone ? 'the phone' : 'not the phone'} – mode, details, bar, date sheet agree`, () => {
      expect(isPhoneLayout(f.width, f.height)).toBe(f.phone);
      expect(modeFor(f.width, f.height) === 'mobile').toBe(f.phone);
      expect(inspectorPlacement(f.width, f.height) === 'route').toBe(f.phone);
      expect(sidePlacement('selection', f.width, f.height) === 'route').toBe(f.phone);
      expect(sidePlacement('selection', f.width, f.height, true) === 'route').toBe(f.phone);
      expect(isPhoneBar(f.width, f.height)).toBe(f.phone);
      const frame = datePickerFrame({ anchor: { x: 100, y: 60, width: 120, height: 36 }, viewport: { width: f.width, height: f.height }, touch: true });
      expect(frame.kind === 'sheet').toBe(f.phone);
    });
  }

  it('the library is a page in the phone`s operation, beside the editor only from 1024 px wide and 500 px high', () => {
    expect(sidePlacement('persistent', 844, 390)).toBe('route');
    expect(sidePlacement('persistent', 1440, 480)).toBe('route');
    expect(sidePlacement('persistent', 1180, 820)).toBe('inflow');
    expect(sidePlacement('persistent', 1024, 500)).toBe('inflow');
  });

  it('not the phone: the earlier width rule of the details stands unchanged (requirement 6)', () => {
    for (const h of [500, 820, 1180]) {
      expect(inspectorPlacement(1440, h)).toBe('inflow');
      expect(inspectorPlacement(1024, h)).toBe('overlay');
      expect(inspectorPlacement(820, h)).toBe('overlay');
      // r14-sl1 (E19, L-78): the board's panel beside it from 768 px (überholt: inspectorPlacement mit Spaltenzahl, 1180 mit 4)
      expect(selectionPlacement('board', 1180, h)).toBe('inflow');
      expect(selectionPlacement('board', 820, h)).toBe('inflow');
    }
  });
});

// R14-FO-B3/G5: the settings' hints name the limit the window falls under – across the height, upright the width as before
describe('phoneLayoutLimits and the settings` hints (R14-FO-B3, R14-FO-G5)', () => {
  it('the limit that holds the phone`s operation', () => {
    expect(phoneLayoutLimits(390, 844)).toEqual({ narrow: true, low: false });
    expect(phoneLayoutLimits(844, 390)).toEqual({ narrow: false, low: true });
    expect(phoneLayoutLimits(1440, 480)).toEqual({ narrow: false, low: true });
    expect(phoneLayoutLimits(600, 400)).toEqual({ narrow: true, low: true });
    expect(phoneLayoutLimits(1180, 820)).toEqual({ narrow: false, low: false });
  });

  it('the hints: the phone upright unchanged, across „500 px Höhe“, both limits together', () => {
    expect(panelSidePhoneHint(phoneLayoutLimits(390, 844))).toBe(PANEL_SIDE_PHONE_HINT);
    expect(PANEL_SIDE_PHONE_HINT).toBe('Wirkt ab 768 px Breite');
    expect(panelSidePhoneHint(phoneLayoutLimits(844, 390))).toBe('Wirkt ab 500 px Höhe');
    expect(panelSidePhoneHint(phoneLayoutLimits(1440, 480))).toBe('Wirkt ab 500 px Höhe');
    expect(panelSidePhoneHint(phoneLayoutLimits(600, 400))).toBe('Wirkt ab 768 px Breite und 500 px Höhe');
    expect(phoneLimitWords(phoneLayoutLimits(390, 844), 'Tablet-Breite')).toBe('Tablet-Breite');
    expect(phoneLimitWords(phoneLayoutLimits(844, 390), 'Tablet-Breite')).toBe('500 px Höhe');
  });
});
