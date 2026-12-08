import { describe, expect, it } from 'vitest';

import {
  AXIS_EDGE_PX,
  DAY_COLUMN_MIN,
  dayWidthBeside,
  DRAWER_REST_PX,
  drawerWidthFor,
  drawerYieldsTo,
  SIDEBAR_MAX_W,
  SIDEBAR_MIN_W,
  sidebarWidthFor,
  trayAfterSwitch,
  trayDrawerWidth,
  TRAY_WIDE_WIDTH,
  type TrayPlaceInput,
  trayPlace,
  trayStageWidth,
} from '@/core/layout/calendarSidebar';
import { PANEL_STAGE_WIDTHS } from '@/core/layout/panelWidth';
import { RANGE_STRIP } from '@/core/layout/timeRangeLayout';

/** r14-sl1 (E17): the in-flow details at 1366 and 1440 – the medium class's narrow stage (überholt: 24 % of the window, 328 / 346). */
const DETAILS = PANEL_STAGE_WIDTHS.medium.narrow;

// r14-ka2 (E15, Robin N214, N224, N235 Wahl A, Frage 3): the tray stands beside the grid while every day of the shown view keeps
// 110 px, otherwise as the drawer over it; in the phone's operation always the drawer. L-78: the window rule (1280 px, 1.45), the
// row at the top and the head place are gone – their old expectations (sidebarPossible, trayPlacement, trayToggle) went with them.
const HOURS_AXIS = 56;
const TOUCH = RANGE_STRIP.touch;
const MOUSE = RANGE_STRIP.mouse;

/** A format of ENTWURF.md (Ansatz A): window, touch, phone's operation, the start view of E14. */
function at(windowWidth: number, touch: boolean, phone: boolean, dayCount = 7, details = 0): TrayPlaceInput {
  return { windowWidth, width: windowWidth - details, axisWidth: touch ? TOUCH : MOUSE, dayCount, phone };
}

describe('sidebarWidthFor and drawerWidthFor – 17 % of the window, 248–320 px; the drawer at most the window − 88', () => {
  it('clamps at both ends', () => {
    expect(sidebarWidthFor(1280)).toBe(SIDEBAR_MIN_W);
    expect(sidebarWidthFor(1600)).toBe(272);
    expect(sidebarWidthFor(2560)).toBe(SIDEBAR_MAX_W);
  });

  it('the drawer is as wide as the bar, never wider than the window less 88 px', () => {
    expect(drawerWidthFor(820)).toBe(248);
    expect(drawerWidthFor(390)).toBe(248);
    expect(drawerWidthFor(320)).toBe(320 - DRAWER_REST_PX);
    for (let w = 200; w <= 2600; w += 10) {
      expect(drawerWidthFor(w)).toBeLessThanOrEqual(w - DRAWER_REST_PX);
      expect(drawerWidthFor(w)).toBeLessThanOrEqual(sidebarWidthFor(w));
    }
  });
});

describe('dayWidthBeside – day column beside bar and axis', () => {
  it('subtracts bar, axis and the axis edge, per day', () => {
    expect(dayWidthBeside(1440, 248, HOURS_AXIS, 7)).toBeCloseTo((1440 - 248 - HOURS_AXIS - AXIS_EDGE_PX) / 7, 6);
    expect(dayWidthBeside(1000, 0, 100, 3)).toBeCloseTo(299.666, 2);
    expect(dayWidthBeside(500, 0, 99, 0)).toBe(400);
  });
});

describe('trayPlace – beside or drawer (E15)', () => {
  it('the formats of ENTWURF.md: 1180t beside, 820t, 780t, 590t, 844q, 390 drawer, 1440 week beside', () => {
    expect(trayPlace(at(1180, true, false))).toMatchObject({ place: 'bar', width: 248 });
    expect(trayPlace(at(1180, true, false)).dayWidth).toBeCloseTo((1180 - 248 - TOUCH - 1) / 7, 6); // ≈ 127 px (ENTWURF: 127)
    expect(trayPlace(at(820, true, false)).place).toBe('drawer');
    expect(trayPlace(at(780, true, false)).place).toBe('drawer');
    expect(trayPlace(at(590, true, true, 3)).place).toBe('drawer');
    expect(trayPlace(at(844, true, true)).place).toBe('drawer');
    expect(trayPlace(at(390, true, true, 3)).place).toBe('drawer');
    expect(trayPlace(at(1440, false, false))).toMatchObject({ place: 'bar', width: 248 });
  });

  it('beside the in-flow details (from 1328 px): 1440 keeps the bar (≈ 110 px a day beside the 384-px details, r14-sl1), 1366 takes the drawer', () => {
    const at1440 = trayPlace(at(1440, false, false, 7, DETAILS));
    expect(at1440.place).toBe('bar');
    expect(at1440.dayWidth).toBeGreaterThanOrEqual(DAY_COLUMN_MIN);
    expect(at1440.dayWidth).toBeLessThan(120);
    expect(trayPlace(at(1366, false, false, 7, DETAILS)).place).toBe('drawer');
  });

  it('the shown view counts: at 820 the day and 3 days keep the bar, the week takes the drawer', () => {
    expect(trayPlace(at(820, true, false, 1)).place).toBe('bar');
    expect(trayPlace(at(820, true, false, 3)).place).toBe('bar');
    expect(trayPlace(at(820, true, false, 7)).place).toBe('drawer');
    expect(trayPlace(at(1024, true, false, 7)).place).toBe('drawer');
    expect(trayPlace(at(1024, true, false, 3)).place).toBe('bar');
  });

  it('the phone\'s operation is always the drawer, even where a bar would fit', () => {
    expect(trayPlace(at(844, true, true, 1)).place).toBe('drawer');
    expect(trayPlace(at(1280, false, true, 1)).place).toBe('drawer');
  });

  it('the strip enters: hours (56) and strip (36 / 44) decide by the shown axis', () => {
    // a window where the mouse's strip still fits and the hours' axis no longer does
    const w = 7 * DAY_COLUMN_MIN + 248 + MOUSE + AXIS_EDGE_PX;
    expect(trayPlace({ windowWidth: w, width: w, axisWidth: MOUSE, dayCount: 7, phone: false }).place).toBe('bar');
    expect(trayPlace({ windowWidth: w, width: w, axisWidth: HOURS_AXIS, dayCount: 7, phone: false }).place).toBe('drawer');
  });

  it('boundary exactly at 110 px: 110 fits, below it the drawer', () => {
    const exact = DAY_COLUMN_MIN * 7 + 248 + HOURS_AXIS + AXIS_EDGE_PX;
    expect(trayPlace({ windowWidth: 1300, width: exact, axisWidth: HOURS_AXIS, dayCount: 7, phone: false })).toMatchObject({ place: 'bar', dayWidth: DAY_COLUMN_MIN });
    expect(trayPlace({ windowWidth: 1300, width: exact - 1, axisWidth: HOURS_AXIS, dayCount: 7, phone: false }).place).toBe('drawer');
  });

  it('invariant: beside, every day keeps 110 px; the drawer is never wider than the window − 88 px', () => {
    for (let windowWidth = 320; windowWidth <= 2560; windowWidth += 40) {
      for (const details of [0, 320, 460]) {
        for (const axisWidth of [MOUSE, TOUCH, HOURS_AXIS]) {
          for (const dayCount of [1, 3, 7]) {
            for (const phone of [false, true]) {
              for (const stage of ['narrow', 'wide'] as const) {
                const s = trayPlace({ windowWidth, width: Math.max(1, windowWidth - details), axisWidth, dayCount, phone, stage });
                if (s.place === 'bar') {
                  expect(phone).toBe(false);
                  expect(s.dayWidth).toBeGreaterThanOrEqual(DAY_COLUMN_MIN);
                  expect(s.width).toBe(trayStageWidth(windowWidth, s.stage));
                  // r14-sl1 (E17 a, d): never wider than chosen
                  if (stage === 'narrow') expect(s.stage).toBe('narrow');
                } else expect(s.width).toBeLessThanOrEqual(windowWidth - DRAWER_REST_PX);
              }
            }
          }
        }
      }
    }
  });
});

describe('r14-sl1 (E17 d): the tray in two stages – narrow 248–320 px, wide 384 px; wide only where every day keeps 110 px', () => {
  it('the stage widths: narrow sidebarWidthFor, wide 384 (never narrower than narrow); the drawer the same stage, at most the window − 88', () => {
    expect(TRAY_WIDE_WIDTH).toBe(384);
    expect(trayStageWidth(1440, 'narrow')).toBe(248);
    expect(trayStageWidth(1440, 'wide')).toBe(384);
    expect(trayStageWidth(1920, 'narrow')).toBe(SIDEBAR_MAX_W);
    expect(trayDrawerWidth(820, 'wide')).toBe(384);
    expect(trayDrawerWidth(820, 'narrow')).toBe(drawerWidthFor(820));
    expect(trayDrawerWidth(420, 'wide')).toBe(420 - DRAWER_REST_PX);
  });

  it('wide beside where the days keep 110 px, else narrow (the stored stage stays wide), else the drawer in the chosen stage', () => {
    // 1920 week with the mouse, no details: 1920 − 384 − 37 = 1499 for 7 days → wide
    expect(trayPlace({ ...at(1920, false, false), stage: 'wide' })).toMatchObject({ place: 'bar', stage: 'wide', width: 384 });
    // 1180t week: 1180 − 384 − 45 = 751 < 770 → narrow (248) fits: 1180 − 248 − 45 = 887
    expect(trayPlace({ ...at(1180, true, false), stage: 'wide' })).toMatchObject({ place: 'bar', stage: 'narrow', width: 248 });
    // 1180t with 3 days: wide fits
    expect(trayPlace({ ...at(1180, true, false, 3), stage: 'wide' })).toMatchObject({ place: 'bar', stage: 'wide', width: 384 });
    // 820t week: the drawer, in the chosen stage
    expect(trayPlace({ ...at(820, true, false), stage: 'wide' })).toMatchObject({ place: 'drawer', stage: 'wide', width: 384 });
    // the phone's drawer: always narrow
    expect(trayPlace({ ...at(390, true, true, 3), stage: 'wide' })).toMatchObject({ place: 'drawer', stage: 'narrow', width: drawerWidthFor(390) });
  });

  it('without a stage: narrow, exactly as before r14-sl1', () => {
    for (const w of [820, 1024, 1180, 1440, 1920]) for (const touch of [false, true]) expect(trayPlace(at(w, touch, false))).toMatchObject({ ...trayPlace({ ...at(w, touch, false), stage: 'narrow' }), stage: 'narrow' });
  });
});

describe('trayAfterSwitch – open or closed across bar and drawer (requirement 7)', () => {
  it('turning the iPad keeps what was shown: an open bar becomes an open drawer and back', () => {
    const toDrawer = trayAfterSwitch({ from: 'bar', to: 'drawer', cause: 'other', collapsed: false, drawerOpen: false });
    expect(toDrawer).toEqual({ drawerOpen: true, collapsed: false });
    const back = trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'other', collapsed: false, drawerOpen: toDrawer.drawerOpen });
    expect(back).toEqual({ drawerOpen: false, collapsed: false });
  });

  it('a closed bar stays closed as the drawer; a drawer the user closed or opened carries its state back to the bar', () => {
    expect(trayAfterSwitch({ from: 'bar', to: 'drawer', cause: 'other', collapsed: true, drawerOpen: false })).toEqual({ drawerOpen: false, collapsed: true });
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'other', collapsed: false, drawerOpen: false, drawerChosen: true })).toEqual({ drawerOpen: false, collapsed: true });
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'other', collapsed: true, drawerOpen: true, drawerChosen: true })).toEqual({ drawerOpen: false, collapsed: false });
  });

  it('a drawer nobody touched (closed by the details or at the start) never overwrites the stored „open“ – e.g. 3 days chosen beside the details', () => {
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'other', collapsed: false, drawerOpen: false })).toEqual({ drawerOpen: false, collapsed: false });
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'other', collapsed: false, drawerOpen: false, drawerChosen: false })).toEqual({ drawerOpen: false, collapsed: false });
  });

  it('the in-flow details never open the drawer over the grid; closing them brings the stored bar back (P08-B15)', () => {
    expect(trayAfterSwitch({ from: 'bar', to: 'drawer', cause: 'details', collapsed: false, drawerOpen: false })).toEqual({ drawerOpen: false, collapsed: false });
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'details', collapsed: false, drawerOpen: false })).toEqual({ drawerOpen: false, collapsed: false });
    expect(trayAfterSwitch({ from: 'drawer', to: 'bar', cause: 'details', collapsed: true, drawerOpen: true })).toEqual({ drawerOpen: false, collapsed: true });
  });

  it('no switch, no change', () => {
    for (const place of ['bar', 'drawer'] as const) {
      for (const collapsed of [false, true]) {
        for (const drawerOpen of [false, true]) expect(trayAfterSwitch({ from: place, to: place, cause: 'other', collapsed, drawerOpen })).toEqual({ drawerOpen, collapsed });
      }
    }
  });
});

describe('drawerYieldsTo – the details on the drawer\'s side close it (requirement 3)', () => {
  it('left closes, right or none keeps it', () => {
    expect(drawerYieldsTo('left')).toBe(true);
    expect(drawerYieldsTo('right')).toBe(false);
    expect(drawerYieldsTo(undefined)).toBe(false);
  });
});
