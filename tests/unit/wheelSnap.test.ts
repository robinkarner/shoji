// r13-g14 (Auftrag runde13-gestaltung Paket G14, requirement 1): where the board snaps after a run of wheel events, how long the
// glide takes, which wheel events count, and the test switch of src/dev/wheelSnapSwitch.ts.

import { describe, expect, it } from 'vitest';

import {
  WHEEL_SNAP_CAPTURE_PX,
  WHEEL_SNAP_GLIDE_MAX_MS,
  WHEEL_SNAP_FLAG,
  WHEEL_SNAP_IDLE_MS,
  WHEEL_SNAP_SCROLLEND_QUIET_MS,
  WHEEL_SNAP_VIEW_SHARE,
  scrollEndEndsRun,
  wheelCounts,
  wheelSnapCapture,
  wheelSnapFlagValue,
  wheelSnapFromFlag,
  wheelRunStart,
  wheelSnapGlideMs,
  wheelSnapTarget,
} from '@/core/layout/wheelSnap';
import { WHEEL_SNAP_SWITCH, wheelSnapSwitch } from '@/dev/wheelSnapSwitch';

/** Weeks of 300 px from 0 on, the end of the range far below. */
const TALL = [0, 300, 600, 900, 1200, 1500];
const VIEW = 830;
const snap = (start: number, rest: number, rowTops: readonly number[] = TALL, maxScroll = 5000, viewportH = VIEW) => wheelSnapTarget({ start, rest, rowTops, maxScroll, viewportH });

describe('wheelSnapTarget (G14-E3)', () => {
  it('has the constants of the order', () => {
    expect(WHEEL_SNAP_CAPTURE_PX).toBe(72);
    expect(WHEEL_SNAP_VIEW_SHARE).toBe(0.25);
    expect(WHEEL_SNAP_IDLE_MS).toBe(140);
  });

  it('one notch away from a flush boundary, next boundary 150 px away: stays', () => {
    // weeks of 270 px: 120 px down from the top of a week leaves 150 px to the next
    expect(snap(270, 390, [0, 270, 540, 810])).toBeNull();
  });

  it('one notch away from a flush boundary is never pulled back', () => {
    // the boundary it started at is 120 px back, the one before even further: none counts
    expect(snap(300, 420)).toBeNull();
    expect(snap(300, 360)).toBeNull();
    // up as well
    expect(snap(600, 540)).toBeNull();
  });

  it('a boundary 60 px ahead: glides there', () => {
    expect(snap(0, 240)).toBe(300);
    expect(snap(0, 840)).toBe(900);
  });

  it('a boundary up to 72 px behind the rest, beyond the start: glides back to it', () => {
    expect(snap(0, 370)).toBe(300);
    expect(snap(0, 372)).toBe(300);
    expect(snap(0, 373)).toBeNull();
  });

  it('never to or behind the start, even when that boundary is the nearest', () => {
    // started 10 px below a boundary, came to rest 40 px past it: the boundary lies behind the start
    expect(snap(310, 350)).toBeNull();
    // started exactly on it
    expect(snap(300, 340)).toBeNull();
  });

  it('a tall week without a near boundary: stays', () => {
    expect(snap(0, 480, [0, 1200, 2400])).toBeNull();
  });

  it('the end of the range: boundaries beyond it do not count, a run into the end stays there', () => {
    // largest offset 1450: the boundary at 1500 lies beyond it
    expect(snap(1200, 1440, TALL, 1450)).toBeNull();
    // ran into the end: no glide back up to 1200 although it is within reach
    expect(snap(1000, 1250, [0, 300, 600, 900, 1200, 1500], 1250)).toBeNull();
    // a boundary exactly at the end still counts
    expect(snap(1000, 1180, [0, 300, 600, 900, 1200], 1200)).toBe(1200);
  });

  it('up and down the same', () => {
    expect(snap(900, 660)).toBe(600);
    expect(snap(900, 540)).toBe(600);
    expect(snap(900, 520)).toBeNull();
    expect(snap(600, 240)).toBe(300);
  });

  it('equally near: the one in the scroll direction', () => {
    const tops = [0, 100, 200, 300];
    expect(snap(0, 150, tops)).toBe(200);
    expect(snap(300, 150, tops)).toBe(100);
  });

  it('already flush, or not moved: nothing to do', () => {
    expect(snap(0, 300)).toBeNull();
    expect(snap(0, 300.3)).toBeNull();
    expect(snap(500, 500)).toBeNull();
  });

  it('a short view snaps less far (a quarter of its height)', () => {
    expect(wheelSnapCapture(200)).toBe(50);
    expect(wheelSnapCapture(VIEW)).toBe(72);
    expect(wheelSnapCapture(0)).toBe(0);
    expect(snap(0, 240, TALL, 5000, 200)).toBeNull();
    expect(snap(0, 255, TALL, 5000, 200)).toBe(300);
    expect(snap(0, 255, TALL, 5000, 0)).toBeNull();
  });
});

describe('wheelSnapGlideMs (G14-E4)', () => {
  it('120 ms plus 1 ms per px, at most 200 ms', () => {
    expect(wheelSnapGlideMs(0)).toBe(120);
    expect(wheelSnapGlideMs(30)).toBe(150);
    expect(wheelSnapGlideMs(-30)).toBe(150);
    expect(wheelSnapGlideMs(72)).toBe(192);
    expect(wheelSnapGlideMs(500)).toBe(WHEEL_SNAP_GLIDE_MAX_MS);
  });
});

describe('wheelCounts (G14-E1)', () => {
  const plain = { deltaX: 0, deltaY: 120, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, buttons: 0 };
  it('a vertical wheel without keys and buttons counts', () => {
    expect(wheelCounts(plain)).toBe(true);
    expect(wheelCounts({ ...plain, deltaY: -40, deltaX: 10 })).toBe(true);
  });
  it('Ctrl (zoom), Shift (sideways), Alt and Meta do not', () => {
    expect(wheelCounts({ ...plain, ctrlKey: true })).toBe(false);
    expect(wheelCounts({ ...plain, shiftKey: true })).toBe(false);
    expect(wheelCounts({ ...plain, altKey: true })).toBe(false);
    expect(wheelCounts({ ...plain, metaKey: true })).toBe(false);
  });
  it('sideways or with a button held does not', () => {
    expect(wheelCounts({ ...plain, deltaX: 120, deltaY: 40 })).toBe(false);
    expect(wheelCounts({ ...plain, deltaX: 50, deltaY: 50 })).toBe(false);
    expect(wheelCounts({ ...plain, buttons: 1 })).toBe(false);
  });
});

describe('wheelSnapSwitch (G14-E7)', () => {
  it('absent: on, not set (the app on every device)', () => {
    expect(wheelSnapSwitch({})).toEqual({ on: true, set: false });
  });
  it('false or "aus": off; true or "an": on – both set', () => {
    expect(wheelSnapSwitch({ [WHEEL_SNAP_SWITCH]: false })).toEqual({ on: false, set: true });
    expect(wheelSnapSwitch({ [WHEEL_SNAP_SWITCH]: 'aus' })).toEqual({ on: false, set: true });
    expect(wheelSnapSwitch({ [WHEEL_SNAP_SWITCH]: true })).toEqual({ on: true, set: true });
    expect(wheelSnapSwitch({ [WHEEL_SNAP_SWITCH]: 'an' })).toEqual({ on: true, set: true });
  });
});

describe('scrollEndEndsRun (G14-E2, R13-G14-B1)', () => {
  it('a scrollend right after a notch (the browser scrolled it at once) does not end the run; the idle time does', () => {
    expect(WHEEL_SNAP_SCROLLEND_QUIET_MS).toBe(100);
    expect(WHEEL_SNAP_SCROLLEND_QUIET_MS).toBeLessThan(WHEEL_SNAP_IDLE_MS);
    expect(scrollEndEndsRun(0)).toBe(false);
    expect(scrollEndEndsRun(16)).toBe(false);
    expect(scrollEndEndsRun(99)).toBe(false);
  });
  it('a scrollend after a smooth notch has glided out ends it early', () => {
    expect(scrollEndEndsRun(100)).toBe(true);
    expect(scrollEndEndsRun(180)).toBe(true);
  });
});

describe('wheelRunStart (Nacharbeit Los 1.0.2-C: the first notch scrolled before the passive listener ran)', () => {
  it('no move since the last scroll event: the run begins where the listener reads', () => {
    expect(wheelRunStart(9330, 9330, -120)).toBe(9330);
    expect(wheelRunStart(7230, 7230.3, 120)).toBe(7230);
  });
  it('the notch already scrolled (up and down, also partly – the end of the range): the run begins before it', () => {
    expect(wheelRunStart(9210, 9330, -120)).toBe(9330);
    expect(wheelRunStart(7350, 7230, 120)).toBe(7230);
    expect(wheelRunStart(7300, 7230, 120)).toBe(7230);
    expect(wheelRunStart(7351, 7230, 120)).toBe(7230);
  });
  it('a move against the notch or farther than it is not this notch (the app’s own scroll whose event is still due): where it reads', () => {
    expect(wheelRunStart(9450, 9330, -120)).toBe(9450);
    expect(wheelRunStart(7110, 7230, 120)).toBe(7110);
    expect(wheelRunStart(9330, 7230, 120)).toBe(9330);
    expect(wheelRunStart(7352, 7230, 120)).toBe(7352);
  });
  it('nothing known (no scroll yet, lines or pages, no vertical delta): where it reads, as before', () => {
    expect(wheelRunStart(500, null, 120)).toBe(500);
    expect(wheelRunStart(620, 500, null)).toBe(620);
    expect(wheelRunStart(620, 500, 0)).toBe(620);
  });
});

describe('wheel snap flag (G14-E5)', () => {
  it('a key of its own in the flag store; absent = on, "0" = off', () => {
    expect(WHEEL_SNAP_FLAG).toBe('view.wheelSnap');
    expect(wheelSnapFromFlag(undefined)).toBe(true);
    expect(wheelSnapFromFlag('')).toBe(true);
    expect(wheelSnapFromFlag('1')).toBe(true);
    expect(wheelSnapFromFlag('0')).toBe(false);
  });
  it('stores on and off so that they read back', () => {
    expect(wheelSnapFromFlag(wheelSnapFlagValue(true))).toBe(true);
    expect(wheelSnapFromFlag(wheelSnapFlagValue(false))).toBe(false);
  });
});
