// The element panel's width in stages per class (r14-sl1, Auftrag runde14-1.0.2-teil-b Paket SL1 requirement 1 and 7 (a); E17,
// E20; N214, N218, N222, N235 Wahl B): classes and their boundaries, the stages, stored values and the precedence when room
// runs short (E17 a to e). The board's room beside the panel: tests/unit/inspectorWidth.test.ts; the tray's stages and place:
// tests/unit/calendarSidebar.test.ts.

import { describe, expect, it } from 'vitest';

import {
  boardLeastArea,
  BREAKPOINT_LARGE,
  CALENDAR_WIDEST_AXIS,
  calendarLeastArea,
  canvasLeastArea,
  DAY_REACH_MAX,
  DAY_TRACK_NEED,
  dayTrackReach,
  PANEL_CLASSES,
  PANEL_MAX_WIDTH,
  PANEL_STAGE_WIDTHS,
  PANEL_WIDTH_VIEWS,
  panelClassFor,
  panelMaxFor,
  panelMaxOver,
  panelMaxWidth,
  panelStageToggled,
  panelWidthAt,
  panelToggleLabel,
  panelWidthFlag,
  panelWidthFlagValue,
  panelWidthFor,
  panelWidthFromFlag,
  trayStageOf,
  trayToggleLabel,
  wideStageFills,
} from '../../src/core/layout/panelWidth';
import { selectionPlacement } from '../../src/core/layout/breakpoints';
import { trayPlace } from '../../src/core/layout/calendarSidebar';
import { RANGE_STRIP } from '../../src/core/layout/timeRangeLayout';

describe('panelClassFor (E17): compact 768–1023, medium 1024–1679, large from 1680; none in the phone’s operation', () => {
  it('the boundaries 767, 768, 1023, 1024, 1679, 1680', () => {
    expect(panelClassFor(767, 900)).toBeUndefined();
    expect(panelClassFor(768, 900)).toBe('compact');
    expect(panelClassFor(1023, 900)).toBe('compact');
    expect(panelClassFor(1024, 900)).toBe('medium');
    expect(panelClassFor(1679, 900)).toBe('medium');
    expect(panelClassFor(1680, 900)).toBe('large');
    expect(BREAKPOINT_LARGE).toBe(1680);
  });

  it('E11: lower than 500 px is the phone at every width', () => {
    expect(panelClassFor(1440, 499)).toBeUndefined();
    expect(panelClassFor(844, 390)).toBeUndefined();
    expect(panelClassFor(1440, 500)).toBe('medium');
  });
});

describe('panelWidthFor (E17): the stages, clamped to the most where the panel stands', () => {
  const at = (w: number, value: 'narrow' | 'wide' | number | undefined, maxWidth = PANEL_MAX_WIDTH) => panelWidthFor({ cls: panelClassFor(w, 900)!, value, viewWidth: w, maxWidth });

  it('the table: compact 384 / whole view, medium 384 / 480, large 432 / 576; without a value narrow', () => {
    expect(PANEL_STAGE_WIDTHS).toEqual({ compact: { narrow: 384, wide: 'full' }, medium: { narrow: 384, wide: 480 }, large: { narrow: 432, wide: 576 } });
    expect(at(900, undefined)).toEqual({ width: 384, stage: 'narrow', full: false });
    expect(at(900, 'wide')).toEqual({ width: 900, stage: 'wide', full: true });
    expect(at(1440, 'narrow')).toEqual({ width: 384, stage: 'narrow', full: false });
    expect(at(1440, 'wide')).toEqual({ width: 480, stage: 'wide', full: false });
    expect(at(1920, undefined)).toEqual({ width: 432, stage: 'narrow', full: false });
    expect(at(1920, 'wide')).toEqual({ width: 576, stage: 'wide', full: false });
  });

  it('at every boundary the class’s stages (767 has none – the phone)', () => {
    for (const [w, narrow, wide] of [
      [768, 384, 768],
      [1023, 384, 1023],
      [1024, 384, 480],
      [1679, 384, 480],
      [1680, 432, 576],
    ] as const) {
      expect(at(w, 'narrow').width, `${w}`).toBe(narrow);
      expect(at(w, 'wide').width, `${w}`).toBe(wide);
    }
  });

  it('a stored px width (r14-sz) between narrow and the most; never under narrow; the switch shows it as wide', () => {
    expect(at(1440, 544)).toEqual({ width: 544, stage: 'wide', full: false });
    expect(at(1440, 300)).toEqual({ width: 384, stage: 'narrow', full: false });
    expect(at(1440, 999, 720)).toEqual({ width: 720, stage: 'wide', full: false });
  });

  it('E17 c: compact „wide“ is the whole view only through the switch – a dragged width there stays beside, at most min(800, window − least area)', () => {
    const max = panelMaxWidth(900, boardLeastArea(false));
    expect(max).toBe(660);
    expect(panelWidthFor({ cls: 'compact', value: 'wide', viewWidth: 900, maxWidth: max })).toEqual({ width: 900, stage: 'wide', full: true });
    expect(panelWidthFor({ cls: 'compact', value: 700, viewWidth: 900, maxWidth: max })).toEqual({ width: 660, stage: 'wide', full: false });
  });

  it('E17 e: compact wide fills the view under the topbar – its own width, not a centred column (the view less its safe sides)', () => {
    expect(panelWidthFor({ cls: 'compact', value: 'wide', viewWidth: 820, maxWidth: 400 })).toEqual({ width: 820, stage: 'wide', full: true });
    expect(panelWidthFor({ cls: 'compact', value: 'wide', viewWidth: 780 - 2 * 10, maxWidth: 400 }).width).toBe(760);
  });

  it('the stored value is never changed – a narrower window clamps, a wider one shows the stage again', () => {
    expect(at(1440, 'wide', 420).width).toBe(420);
    expect(at(1440, 'wide').width).toBe(480);
  });
});

describe('the most where the panel stands (E17, E17 b)', () => {
  it('beside the board: min(800, window − 240 mouse / 280 touch)', () => {
    expect(panelMaxWidth(1440, boardLeastArea(false))).toBe(800);
    expect(panelMaxWidth(1024, boardLeastArea(false))).toBe(784);
    expect(panelMaxWidth(820, boardLeastArea(true))).toBe(540);
    expect(panelMaxWidth(768, boardLeastArea(true))).toBe(488);
  });

  it('beside the calendar: min(800, window − axis − 1 − days × 110)', () => {
    expect(calendarLeastArea(RANGE_STRIP.mouse, 7)).toBe(807);
    expect(panelMaxWidth(1440, calendarLeastArea(RANGE_STRIP.mouse, 7))).toBe(633);
    expect(panelMaxWidth(1440, calendarLeastArea(56, 1))).toBe(800);
  });

  it('E17 b: over the calendar (768–1327 px) min(800, window − 88) – 1024 with the details over the grid: 800; 820: 732', () => {
    expect(panelMaxOver(1024)).toBe(800);
    expect(panelMaxOver(820)).toBe(732);
    expect(panelWidthFor({ cls: 'medium', value: 2000, viewWidth: 1024, maxWidth: panelMaxOver(1024) }).width).toBe(800);
  });

  it('beside the pinboard: half the window (G7)', () => {
    expect(canvasLeastArea(1440)).toBe(720);
    expect(panelMaxWidth(1440, canvasLeastArea(1440))).toBe(720);
    expect(panelMaxWidth(1024, canvasLeastArea(1024))).toBe(512);
    // the stages always fit: medium wide 480 ≤ 512, compact narrow 384 ≤ 384
    expect(panelMaxWidth(768, canvasLeastArea(768))).toBe(384);
  });

  it('Kompakt 900 with the mouse (Abnahme a): wide = the whole view only through the switch; dragging at most min(800, 900 − least area)', () => {
    for (const least of [boardLeastArea(false), calendarLeastArea(RANGE_STRIP.mouse, 3), canvasLeastArea(900)]) {
      const max = panelMaxWidth(900, least);
      expect(max).toBe(Math.min(800, Math.floor(900 - least)));
      expect(panelWidthFor({ cls: 'compact', value: 'wide', viewWidth: 900, maxWidth: max }).full).toBe(true);
      expect(panelWidthFor({ cls: 'compact', value: 900, viewWidth: 900, maxWidth: max }).width).toBe(Math.max(384, max));
    }
  });
});

describe('E17 a: precedence in the calendar – the tray gives way first, then the panel is clamped (the app’s way: panelWidthAt, then trayPlace beside it)', () => {
  // Nachbesserung R14-SL1-B6: the functions the app calls – useSidePanel's panelWidthAt gives the panel and the room the calendar
  // keeps beside it in the flow (the shell's areaTargetWidth), the calendar's trayPlace decides the tray in that room (Calendar
  // decisionW). Überholt: calendarSidePlan (a second way only this test called).
  const plan = (w: number, panelValue: 'narrow' | 'wide' | number, trayValue: 'narrow' | 'wide', dayCount = 7, axis: number = RANGE_STRIP.mouse, lane = 0) => {
    const { shown, beside } = panelWidthAt('calendar', w, 900, w, panelValue, false);
    const inflow = selectionPlacement('calendar', w, 900) === 'inflow';
    const placed = trayPlace({ windowWidth: w, width: w - (inflow ? beside : 0), axisWidth: axis, dayCount, phone: false, stage: trayStageOf(trayValue), lane });
    return { panel: shown, tray: { place: placed.place, stage: placed.stage, width: placed.width } };
  };

  it('Abnahme (a): 1440, week, tray open, panel wide → the tray as the drawer, the panel 480', () => {
    const p = plan(1440, 'wide', 'narrow');
    expect(p.panel).toEqual({ width: 480, stage: 'wide', full: false });
    expect(p.tray.place).toBe('drawer');
  });

  it('1440 week with the panel narrow: the narrow tray fits beside (1440 − 807 − 384 = 249 ≥ 248); the wide one gives way to narrow', () => {
    expect(plan(1440, 'narrow', 'narrow').tray).toEqual({ place: 'bar', stage: 'narrow', width: 248 });
    expect(plan(1440, 'narrow', 'wide').tray).toEqual({ place: 'bar', stage: 'narrow', width: 248 });
  });

  it('Nachbesserung R14-SL1-G7: a scroll bar lane of the day body counts against the 110 px – 1440 beside 384-px details with a 10-px lane: the drawer', () => {
    // (1440 − 384 − 10 − 248 − 36 − 1) / 7 = 108.7 < 110 (before: the bar stood beside, every day 108.9 px on the screen)
    expect(plan(1440, 'narrow', 'narrow', 7, RANGE_STRIP.mouse, 10).tray).toEqual({ place: 'drawer', stage: 'narrow', width: 248 });
    // without details 1440 keeps the bar with the lane (163 px a day)
    expect(trayPlace({ windowWidth: 1440, width: 1440, axisWidth: RANGE_STRIP.mouse, dayCount: 7, phone: false, lane: 10 }).place).toBe('bar');
  });

  it('1920 week: the wide tray beside the wide panel (1920 − 807 − 576 = 537 ≥ 384)', () => {
    expect(plan(1920, 'wide', 'wide')).toEqual({ panel: { width: 576, stage: 'wide', full: false }, tray: { place: 'bar', stage: 'wide', width: 384 } });
  });

  it('a dragged panel wider than the room: the tray as the drawer, then the panel clamped to min(800, window − the widest least area); stored values stay', () => {
    const p = plan(1440, 790, 'wide');
    expect(p.tray.place).toBe('drawer');
    expect(p.tray.stage).toBe('wide');
    // the app reckons the most with the hours' axis (CALENDAR_WIDEST_AXIS 56): 1440 − (56 + 1 + 7 × 110) = 613 – every view keeps 110 px a day
    expect(CALENDAR_WIDEST_AXIS).toBe(56);
    expect(p.panel.width).toBe(613);
    expect(panelMaxFor('calendar', 'inflow', 1440, false)).toBe(613);
  });

  it('E17 b: 1024 with the details over the grid – the tray decides without them, the panel at most min(800, 1024 − 88)', () => {
    const p = plan(1024, 2000, 'narrow', 3);
    expect(p.panel.width).toBe(800);
    expect(p.tray.place).toBe('bar');
  });
});

describe('requirement 1: the day choice in one row at every stage (dayTrackReach)', () => {
  it('the touch at the narrow stage: 384 − 2 × 16 − 1 px edge = 351 < 8 × 44 + 2 – the track reaches 2 px into the padding', () => {
    expect(DAY_TRACK_NEED).toBe(354);
    expect(dayTrackReach(384 - 32 - 1, true)).toBe(2);
    // the rows that result: (351 + 4 − 2) / 44 → 8 in one row
    expect(Math.floor((351 + 2 * dayTrackReach(351, true) - 2) / 44)).toBe(8);
  });

  it('nothing with the mouse, where it fits (wide, the phone page at 390), and where more than 2 px were needed (360: 4 + 4)', () => {
    expect(dayTrackReach(351, false)).toBe(0);
    expect(dayTrackReach(480 - 32 - 1, true)).toBe(0);
    expect(dayTrackReach(390 - 32, true)).toBe(0);
    expect(dayTrackReach(360 - 32, true)).toBe(0);
    expect(DAY_REACH_MAX).toBe(2);
  });
});

describe('the switch (requirement 3): narrow ↔ wide, a dragged width back to narrow', () => {
  it('toggles and names', () => {
    expect(panelStageToggled('narrow')).toBe('wide');
    expect(panelStageToggled('wide')).toBe('narrow');
    expect(panelToggleLabel('narrow')).toBe('Leiste breiter');
    expect(panelToggleLabel('wide')).toBe('Leiste schmaler');
    expect(trayToggleLabel('narrow')).toBe('Ablage breiter');
    expect(trayToggleLabel('wide')).toBe('Ablage schmaler');
    expect(trayStageOf(undefined)).toBe('narrow');
    expect(trayStageOf('wide')).toBe('wide');
    expect(trayStageOf(300)).toBe('narrow');
    expect(trayStageOf(384)).toBe('wide');
  });

  it('1.1-WN-GP1 (N370): where „wide“ fills the whole view (compact, the iPad upright) the switch is „Vollbild“ / „Vollbild beenden“', () => {
    expect(wideStageFills(panelClassFor(820, 1180))).toBe(true);
    expect(wideStageFills(panelClassFor(1180, 820))).toBe(false);
    expect(wideStageFills(panelClassFor(1920, 1080))).toBe(false);
    expect(wideStageFills(panelClassFor(390, 844))).toBe(false);
    expect(panelToggleLabel('narrow', true)).toBe('Vollbild');
    expect(panelToggleLabel('wide', true)).toBe('Vollbild beenden');
    expect(panelToggleLabel('narrow', false)).toBe('Leiste breiter');
  });
});

describe('E20: the flag store – `view.panelWidth.<view>.<class>`, `narrow`, `wide` or whole px', () => {
  // r14-tp2 (TP-E10, L-78; before „twelve keys“): the day plan's three appended
  it('fifteen keys', () => {
    expect(PANEL_WIDTH_VIEWS).toEqual(['board', 'calendar', 'canvas', 'tray', 'dayplan']);
    expect(panelWidthFlag('dayplan', 'large')).toBe('view.panelWidth.dayplan.large');
    expect(PANEL_CLASSES).toEqual(['compact', 'medium', 'large']);
    expect(panelWidthFlag('board', 'medium')).toBe('view.panelWidth.board.medium');
    expect(panelWidthFlag('tray', 'compact')).toBe('view.panelWidth.tray.compact');
  });

  it('values: stages, whole px as a string; anything else is none (the default narrow holds)', () => {
    expect(panelWidthFromFlag('narrow')).toBe('narrow');
    expect(panelWidthFromFlag('wide')).toBe('wide');
    expect(panelWidthFromFlag('544')).toBe(544);
    for (const bad of [undefined, '', 'breit', '0', '-5', '54.4', '12345', 'wide ']) expect(panelWidthFromFlag(bad), String(bad)).toBeUndefined();
    expect(panelWidthFlagValue('wide')).toBe('wide');
    expect(panelWidthFlagValue(544.4)).toBe('544');
    expect(panelWidthFromFlag(panelWidthFlagValue(612))).toBe(612);
  });
});
