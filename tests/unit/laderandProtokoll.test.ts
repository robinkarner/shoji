// The frame log evaluation of vergangenheit-laderand.spec.ts (tests/web/laderandProtokoll.ts; Nacharbeit of Los 1.1-WN): two cases
// that were red only in the whole suite under load – a touch growth frame with coalesced touch events and a wheel snap that
// glided within the run – with the logs as the suite recorded them (rebuilt from the printed steps), and their counter cases.
import { describe, expect, it } from 'vitest';

import { auswerten, type Finger, type Frame, snapBackPerGlide } from '../web/laderandProtokoll';

/** A log of one row whose top moves by `steps` (one per frame after the first, 16 ms apart); `grow` – the frame the window grew in. */
function log(steps: readonly number[], opts: { grow?: number; glide?: Record<number, number> } = {}): Frame[] {
  const frames: Frame[] = [];
  let top = 100;
  let sh = 40000;
  for (let i = 0; i <= steps.length; i++) {
    if (i > 0) top += steps[i - 1];
    if (i === opts.grow) sh += 5000;
    const g = opts.glide?.[i];
    frames.push({ t: i * 16, st: 0, sh, head: 61, rows: [{ w: '2023-W47', t: top }], ...(g === undefined ? {} : { gp: true, gn: g }) });
  }
  return frames;
}

describe('laderandProtokoll', () => {
  // the suite's case (ipad 820, Weg 2, Bild 489): „2023-W47 um 30 px, der Finger um 60 / 0 / 0 / 0 px (Schritte 30 0 0 30 0 0 0)“
  // – the compositor scrolled the first of two moves three frames before the page got both as one event
  const coalesced: Finger[] = [
    { t: 2, y: 834 },
    { t: 5 * 16 - 0.3, y: 894 },
  ];

  it('touch: a growth frame with coalesced touch events matches the finger over the frames together', () => {
    const w = auswerten(log([0, 30, 0, 0, 30, 0, 0], { grow: 5 }), Infinity, coalesced);
    expect(w.growSteps).toHaveLength(1);
    const g = w.growSteps[0];
    expect(g.dt).toBe(30);
    expect(g.finger).toEqual([60, 0, 0, 0]);
    // the per-frame check alone (before the Nacharbeit) is 30 px off – the red case of the suite
    expect(Math.min(...g.finger!.map((f) => Math.abs(g.dt - f)))).toBe(30);
    expect(g.window).toMatchObject({ m: 3, rows: 60, finger: 60 });
    expect(g.off).toBe(0);
  });

  // test:timing (iPad quer ×4, Weg 2, Bild 632): „30 px, der Finger um 0 / 60 / 0 / 0 px (Schritte 0 0 0 30 0 0 30)“ – the page got
  // both moves one frame before, the throttled scroll followed in this frame and three frames later
  it('touch, CPU ×4: the scroll following the coalesced event by up to three frames matches over the frames together', () => {
    const late: Finger[] = [
      { t: 2, y: 606 },
      { t: 4 * 16 - 0.3, y: 666 },
    ];
    const w = auswerten(log([0, 0, 0, 0, 30, 0, 0, 30, 0], { grow: 5 }), Infinity, late);
    const g = w.growSteps[0];
    expect(g.finger).toEqual([0, 60, 0, 0]);
    expect(Math.min(...g.finger!.map((f) => Math.abs(g.dt - f)))).toBe(30);
    expect(g.window).toMatchObject({ n: 3, rows: 60, finger: 60 });
    expect(g.off).toBe(0);
  });

  // targeted run after the change (iPad hoch, Weg 1, Bild 561): „0 px, der Finger um 30 px (Schritte 0 0 0 0 0 15 0, Finger
  // −171:354 −2:384)“ – the growth frame fell on a swipe's first move; Chrome scrolled only what went beyond its touch slop
  it('touch: a swipe\'s first move in the window may leave the rows up to the touch slop behind', () => {
    const start: Finger[] = [
      { t: 60, y: 354, s: true },
      { t: 78, y: 384 },
    ];
    const w = auswerten(log([0, 0, 0, 0, 0, 0, 15], { grow: 5 }), Infinity, start);
    const g = w.growSteps[0];
    expect(g.finger).toEqual([30]);
    expect(g.window).toMatchObject({ n: 2, rows: 15, finger: 30, slop: true });
    expect(g.off).toBe(0);
    // without a touchstart in the window the same 15 px stay a finding
    const moving = auswerten(log([0, 0, 0, 0, 0, 0, 15], { grow: 5 }), Infinity, [{ t: 60, y: 354 }, { t: 78, y: 384 }]);
    expect(moving.growSteps[0].off).toBe(15);
  });

  it('touch: a growth that moves the rows on its own stays a finding in every window', () => {
    const w = auswerten(log([0, 30, 0, 0, 70, 0, 0], { grow: 5 }), Infinity, coalesced);
    const g = w.growSteps[0];
    // the closest window is still 10 px off (70 against the finger's 60)
    expect(g.window!.rows - g.window!.finger).toBe(10);
    expect(g.off).toBe(10);
  });

  it('touch: the ordinary case – one event per frame – is 0 px off as before', () => {
    const finger: Finger[] = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ t: k * 16 + 8, y: 500 + 30 * k }));
    const w = auswerten(log([30, 30, 30, 30, 30, 30, 30], { grow: 4 }), Infinity, finger);
    expect(w.growSteps[0].off).toBe(0);
  });

  // the suite's case (desktop, Mausrad mit Schwung, Weg 2): „Bild 165, 2024-W18, dt −5, grew false“ – the wheel input stalled long
  // enough to end the run, the snap glided back towards a week edge until the next notch stopped it
  it('wheel: a step back while the snap glides within the run counts with the snap, not as a spring back', () => {
    const w = auswerten(log([100, 100, -5, -4, 100, 100], { glide: { 2: 1, 3: 1 } }));
    expect(w.back).toEqual([]);
    expect(w.snapBack.map((x) => x.dt)).toEqual([-5, -4]);
    expect(snapBackPerGlide(w.snapBack)).toEqual(new Map([['Gleiten 1', -9]]));
  });

  it('wheel: the same step back without a glide stays a spring back (KP-6)', () => {
    const w = auswerten(log([100, 100, -5, 100, 100]));
    expect(w.back.map((x) => x.dt)).toEqual([-5]);
    expect(w.snapBack).toEqual([]);
  });

  it('wheel: after the last notch the steps back count together, as before, also when a glide runs', () => {
    const w = auswerten(log([100, 100, -30, -50], { glide: { 3: 2, 4: 2 } }), 2 * 16 + 1);
    expect(w.back).toEqual([]);
    expect(snapBackPerGlide(w.snapBack)).toEqual(new Map([['nach dem Lauf', -80]]));
  });
});
