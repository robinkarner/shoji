import { describe, expect, it } from 'vitest';

import { AUTO_SCROLL, autoScrollStep, autoScrollVelocity, edgeRampSpeed, heldAtEdge } from '../../src/core/physics/autoScroll';
import { EDGE, EDGE_SPENT, type EdgeArm, edgeArmStep, edgeAt, edgePassStep, edgeProgress, edgeSideAt, type EdgeSide, type EdgeState, edgeStep } from '../../src/core/physics/edgePaging';
import { hitTest, pointInRect } from '../../src/core/physics/hitTest';
import { insertionIndex } from '../../src/core/physics/insertionIndex';
import { dampingRatio, GESTURE, settleMs, SPRINGS } from '../../src/core/physics/springs';
import { clampVelocity, tiltDeg } from '../../src/core/physics/tilt';

describe('hitTest mit Hysterese', () => {
  const rects = [
    { x: 0, y: 0, w: 100, h: 100 },
    { x: 100, y: 0, w: 100, h: 100 },
  ];
  it('Zittern ±3 px an der Grenze erzeugt keinen Wechsel', () => {
    let current = hitTest(50, 50, rects, -1, 8);
    expect(current).toBe(0);
    const xs = [98, 101, 103, 99, 102, 97, 103];
    const changes: number[] = [];
    for (const x of xs) {
      const next = hitTest(x, 50, rects, current, 8);
      if (next !== current) changes.push(next);
      current = next;
    }
    expect(changes).toEqual([]);
    expect(current).toBe(0);
  });
  it('Austritt erst 8 px hinter der Grenze', () => {
    expect(hitTest(108, 50, rects, 0, 8)).toBe(0);
    expect(hitTest(109, 50, rects, 0, 8)).toBe(1);
  });
  it('außerhalb → -1', () => {
    expect(hitTest(250, 50, rects, -1, 8)).toBe(-1);
    expect(hitTest(250, 50, rects, 1, 8)).toBe(-1);
  });
  it('ungültiger bisheriger Index wird ignoriert', () => {
    expect(hitTest(150, 50, rects, 7, 8)).toBe(1);
  });
  it('pointInRect: Kanten zählen dazu, grow vergrößert in alle Richtungen', () => {
    const r = { x: 10, y: 20, w: 100, h: 50 };
    expect(pointInRect(10, 20, r, 0)).toBe(true);
    expect(pointInRect(110, 70, r, 0)).toBe(true);
    expect(pointInRect(9, 40, r, 0)).toBe(false);
    expect(pointInRect(2, 12, r, 8)).toBe(true);
    expect(pointInRect(118, 78, r, 8)).toBe(true);
    expect(pointInRect(119, 40, r, 8)).toBe(false);
    expect(pointInRect(50, 11, r, 8)).toBe(false);
  });
});

describe('insertionIndex', () => {
  const mids = [20, 60, 100];
  it('zählt Nachbarn oberhalb', () => {
    expect(insertionIndex(10, mids, -1, 4)).toBe(0);
    expect(insertionIndex(50, mids, -1, 4)).toBe(1);
    expect(insertionIndex(200, mids, -1, 4)).toBe(3);
  });
  it('wechselt erst 4 px hinter der Nachbar-Mitte', () => {
    expect(insertionIndex(62, mids, 1, 4)).toBe(1);
    expect(insertionIndex(64, mids, 1, 4)).toBe(2);
    expect(insertionIndex(58, mids, 2, 4)).toBe(2);
    expect(insertionIndex(55, mids, 2, 4)).toBe(1);
  });
});

describe('autoScroll', () => {
  it('kubische Kurve, Richtung und Deckel', () => {
    expect(autoScrollVelocity(500, 0, 1000, 60, 1200)).toBe(0);
    expect(autoScrollVelocity(30, 0, 1000, 60, 1200)).toBeCloseTo(-1200 * 0.125);
    expect(autoScrollVelocity(0, 0, 1000, 60, 1200)).toBe(-1200);
    expect(autoScrollVelocity(1000, 0, 1000, 60, 1200)).toBe(1200);
    expect(autoScrollVelocity(-50, 0, 1000, 60, 1200)).toBe(-1200);
  });
  it('Planwerte: Zone 60/80 px, v_max 1200/900 px/s, Start nach 150 ms', () => {
    // r14-gl8 (GPV4): the plan values unchanged; the ramp's start speed and duration added (changed expectation: two new keys)
    expect(AUTO_SCROLL).toEqual({ zoneMouse: 60, zoneTouch: 80, vmaxMouse: 1200, vmaxTouch: 900, startDelayMs: 150, startSpeed: 150, rampMs: 2500 });
  });
  it('Startverzögerung: kein Scroll vor 150 ms in der Zone, danach jeder Frame', () => {
    const delay = AUTO_SCROLL.startDelayMs;
    const v = autoScrollVelocity(990, 0, 1000, 60, 1200);
    expect(v).toBeGreaterThan(0);
    let enteredAt = -1;
    const active: number[] = [];
    for (let t = 1000; t <= 1300; t += 16) {
      const s = autoScrollStep(enteredAt, v, t, delay);
      enteredAt = s.enteredAt;
      if (s.active) active.push(t);
    }
    expect(enteredAt).toBe(1000); // erster Frame in der Zone merkt sich die Zeit
    expect(active[0]).toBe(1160); // erster Frame mit t − 1000 ≥ 150
    expect(active.every((t) => t - 1000 >= delay)).toBe(true);
    expect(autoScrollStep(1000, v, 1149, delay)).toEqual({ enteredAt: 1000, active: false });
    expect(autoScrollStep(1000, v, 1150, delay)).toEqual({ enteredAt: 1000, active: true });
  });
  it('Zone verlassen setzt zurück; erneutes Betreten wartet wieder 150 ms', () => {
    const delay = AUTO_SCROLL.startDelayMs;
    expect(autoScrollStep(1000, 0, 1400, delay)).toEqual({ enteredAt: -1, active: false });
    expect(autoScrollStep(-1, 0, 1400, delay)).toEqual({ enteredAt: -1, active: false });
    const back = autoScrollStep(-1, -300, 1500, delay);
    expect(back).toEqual({ enteredAt: 1500, active: false });
    expect(autoScrollStep(back.enteredAt, -300, 1600, delay).active).toBe(false);
    expect(autoScrollStep(back.enteredAt, -300, 1650, delay).active).toBe(true);
  });
});

describe('r14-gl8 (GPV4): the edge speed ramps up with the time at the edge – slow start, the depth stays a factor', () => {
  const { startDelayMs: delay, startSpeed, rampMs, vmaxTouch, vmaxMouse, zoneTouch, zoneMouse } = AUTO_SCROLL;
  it('at the start at most about 150 px/s (full depth), times the depth factor below it', () => {
    for (const [zone, vmax] of [
      [zoneTouch, vmaxTouch],
      [zoneMouse, vmaxMouse],
    ]) {
      expect(edgeRampSpeed(delay, zone, zone, vmax)).toBe(startSpeed);
      expect(edgeRampSpeed(0, zone, zone, vmax)).toBe(startSpeed);
      expect(edgeRampSpeed(delay, zone / 2, zone, vmax)).toBeCloseTo(startSpeed * 0.125);
      // deeper than the band (past the edge) counts as full depth; outside the band nothing
      expect(edgeRampSpeed(delay, zone * 3, zone, vmax)).toBe(startSpeed);
      expect(edgeRampSpeed(delay, 0, zone, vmax)).toBe(0);
      expect(edgeRampSpeed(5000, -4, zone, vmax)).toBe(0);
    }
  });
  it('the full v_max not before 2 s at the edge, reached after the ramp; rising without a step', () => {
    for (const vmax of [vmaxTouch, vmaxMouse]) {
      expect(edgeRampSpeed(2000, 80, 80, vmax)).toBeLessThan(vmax * 0.65);
      expect(edgeRampSpeed(delay + rampMs, 80, 80, vmax)).toBe(vmax);
      expect(edgeRampSpeed(10_000, 80, 80, vmax)).toBe(vmax);
      let prev = 0;
      for (let t = 0; t <= 4000; t += 16) {
        const v = edgeRampSpeed(t, 80, 80, vmax);
        expect(v).toBeGreaterThanOrEqual(prev);
        // per frame at most a small step (no jump in the speed): below 1.5 % of v_max per 16 ms (the steepest, at the ramp's end: 1.1 %)
        expect(v - prev).toBeLessThan(t === 0 ? Infinity : vmax * 0.015);
        prev = v;
      }
    }
  });
  it('without a time (side scroll, the library’s chips) v_max holds at once – the curve as before', () => {
    expect(autoScrollVelocity(30, 0, 1000, 60, 1200)).toBeCloseTo(-1200 * 0.125);
    expect(autoScrollVelocity(1000, 0, 1000, 60, 1200)).toBe(1200);
    expect(edgeRampSpeed(Infinity, 30, 60, 1200)).toBeCloseTo(1200 * 0.125);
    // with a time: the same direction, the ramped size
    expect(autoScrollVelocity(0, 0, 1000, 60, 1200, delay)).toBe(-startSpeed);
    expect(autoScrollVelocity(1000, 0, 1000, 60, 1200, delay)).toBe(startSpeed);
    expect(autoScrollVelocity(500, 0, 1000, 60, 1200, delay)).toBe(0);
  });
  it('heldAtEdge: the time since the band’s entry, 0 outside it', () => {
    expect(heldAtEdge(-1, 5000)).toBe(0);
    expect(heldAtEdge(1000, 1600)).toBe(600);
    expect(heldAtEdge(1000, 900)).toBe(0);
  });
  it('the finger 12 px from the edge (touch): after 1.5 s a few hundred px, after 4 s more than twice that – frame by frame as the board does it', () => {
    const run = (ms: number, edgeOffset: number, zone: number, vmax: number) => {
      const pos = 1000 - edgeOffset;
      let enteredAt = -1;
      let y = 0;
      for (let t = 1000; t <= 1000 + ms; t += 16) {
        const v = autoScrollVelocity(pos, 0, 1000, zone, vmax, heldAtEdge(enteredAt, t));
        const s = autoScrollStep(enteredAt, v, t, delay);
        enteredAt = s.enteredAt;
        if (s.active) y += (v * 16) / 1000;
      }
      return y;
    };
    const touch15 = run(1500, 12, zoneTouch, vmaxTouch);
    const touch4 = run(4000, 12, zoneTouch, vmaxTouch);
    // (68/80)³ = 0.614: about 185 px after 1.5 s (before: 553 px/s from 150 ms on, about 750 px), about 1360 px after 4 s
    expect(touch15).toBeGreaterThan(150);
    expect(touch15).toBeLessThan(230);
    expect(touch4).toBeGreaterThan(2 * touch15);
    expect(touch4).toBeGreaterThan(1250);
    // the mouse at the edge itself: about 330 px after 1.5 s (before: about 1620 px)
    const mouse15 = run(1500, 0, zoneMouse, vmaxMouse);
    expect(mouse15).toBeGreaterThan(250);
    expect(mouse15).toBeLessThan(420);
  });
});

describe('edgePaging', () => {
  it('Countdown 0..1 über 350 ms, Kanten-Erkennung', () => {
    expect(edgeProgress(-1, 1000, 350)).toBe(-1);
    expect(edgeProgress(1000, 1175, 350)).toBeCloseTo(0.5);
    expect(edgeProgress(1000, 2000, 350)).toBe(1);
    expect(edgeProgress(1000, 900, 350)).toBe(0);
    expect(edgeAt(10, 390, 44)).toBe('left');
    expect(edgeAt(380, 390, 44)).toBe('right');
    expect(edgeAt(200, 390, 44)).toBeNull();
    expect(edgeAt(44, 390, 44)).toBe('left');
    expect(edgeAt(346, 390, 44)).toBe('right');
    expect(edgeAt(45, 390, 44)).toBeNull();
  });
  it('edgeSideAt liefert -1 / 0 / 1', () => {
    expect(edgeSideAt(10, 390, EDGE.activeWidth)).toBe(-1);
    expect(edgeSideAt(200, 390, EDGE.activeWidth)).toBe(0);
    expect(edgeSideAt(380, 390, EDGE.activeWidth)).toBe(1);
  });

  // r13-k5 (R13-K5-D1, R13-K5-B1): the phone card's grip spans x 322–366 at 390 px, the right zone starts at 346 – lifted on the
  // grip's right half, a push to the edge has to count; a finger resting where it lifted, or sorting up and down with a thumb
  // that drifts towards the edge, must not
  describe('edgeArmStep', () => {
    const tol = GESTURE.holdToleranceMobile;
    const side = (x: number) => edgeSideAt(x, 390, EDGE.activeWidth);
    /**
     * Runs pointer positions through edgeArmStep from a lift at `lift` on a screen whose last pixel is `maxX` (390 px wide);
     * the index of the first armed frame, -1 = never.
     */
    function armedAt(lift: [number, number], path: [number, number][], sideOf: (x: number) => EdgeSide = side, maxX = 389): number {
      let arm: EdgeArm = { armed: false, refX: lift[0], refY: lift[1] };
      for (let i = 0; i < path.length; i++) {
        const [x, y] = path[i];
        arm = edgeArmStep(arm, sideOf(x), x, y, tol, 0, maxX);
        if (arm.armed) return i;
      }
      return -1;
    }
    /** `steps` evenly spaced points from `a` to `b` (without `a`). */
    const line = (a: [number, number], b: [number, number], steps: number): [number, number][] =>
      Array.from({ length: steps }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / steps, a[1] + ((b[1] - a[1]) * (i + 1)) / steps]);

    it('lifted outside every zone it arms at once; leaving the zone arms; once armed it stays armed', () => {
      expect(armedAt([334, 400], [[334, 400]])).toBe(0);
      expect(armedAt([352, 400], [[349, 400], [300, 400]])).toBe(1);
      const armed: EdgeArm = { armed: true, refX: 352, refY: 400 };
      expect(edgeArmStep(armed, 1, 352, 400, tol, 0, 389)).toBe(armed);
    });

    it('a finger resting where it lifted (jitter below the tolerance) never arms', () => {
      const jitter: [number, number][] = [[352, 400], [355, 402], [359, 398], [349, 404], [346, 397], [358, 401], [352, 400]];
      expect(armedAt([352, 400], [...jitter, ...jitter, ...jitter])).toBe(-1);
    });

    it('a straight push towards the edge arms after the tolerance, whatever part of the grip it took', () => {
      expect(armedAt([352, 400], line([352, 400], [386, 400], 8))).toBe(1); // 4 px a step: armed at 360
      expect(armedAt([364, 400], line([364, 400], [386, 400], 8))).toBe(2); // the grip's right end: armed at 372.25
      // up to 45° off the horizontal counts as a push, steeper does not
      expect(armedAt([352, 400], line([352, 400], [386, 434], 8))).toBe(1);
      expect(armedAt([352, 400], line([352, 400], [370, 452], 8))).toBe(-1);
    });

    it('a vertical drag whose thumb drifts 12–20 px towards the edge never arms (R13-K5-B1: board, calendar, desktop mouse)', () => {
      for (const drift of [6, 12, 20]) {
        // board: lifted at x 354, 260 px down in 30 moves
        expect(armedAt([354, 300], line([354, 300], [354 + drift, 560], 30)), `board drift ${drift}`).toBe(-1);
        // calendar day: lifted at x 376, 190 px up
        expect(armedAt([376, 500], line([376, 500], [376 + drift, 310], 30)), `day drift ${drift}`).toBe(-1);
        // drift all at the end of the stroke (a thumb's arc): the last 60 px of 260 carry it
        const arc = [...line([354, 300], [354, 500], 24), ...line([354, 500], [354 + drift, 560], 8)];
        expect(armedAt([354, 300], arc), `arc drift ${drift}`).toBe(-1);
      }
      // desktop calendar with the mouse: the grid ends at 1440, edge zone 24 px; lifted at 1433, 150 px down, 10 px drift
      const desk = (x: number): EdgeSide => (x >= 1416 ? 1 : 0);
      expect(armedAt([1433, 200], line([1433, 200], [1443, 350], 30), desk, 1439)).toBe(-1);
      // one fast frame mostly along the edge does not count either
      expect(armedAt([354, 300], [[364, 340]])).toBe(-1);
    });

    it('after sorting up or down (or back from the edge) inside the zone, a push to the edge still arms', () => {
      const down = line([354, 300], [358, 520], 30);
      const push = line([358, 520], [386, 522], 7);
      const at = armedAt([354, 300], [...down, ...push]);
      expect(at, 'armed during the push').toBeGreaterThanOrEqual(down.length);
      expect(at).toBeLessThanOrEqual(down.length + 2);
      // lifted deep in the zone, back to its inner side (still inside), then to the edge
      const back = line([380, 400], [350, 400], 10);
      const again = line([350, 400], [386, 400], 9);
      const k = armedAt([380, 400], [...back, ...again]) - back.length;
      expect(k, 'armed during the push').toBeGreaterThanOrEqual(0);
      expect(again[k][0], 'within twice the tolerance of where it turned').toBeLessThanOrEqual(350 + 2 * tol);
    });

    // R13-K5-B4: the calendar's day grip reaches x 384 of 390 (zone from 358); a thumb that drifted towards the edge while sorting
    // has less than the tolerance left to the screen edge, so the push needs only the room that is left (at least half the
    // tolerance)
    it('near the screen edge the push needs only the room left, at least half the tolerance (R13-K5-B4: calendar day)', () => {
      const day = (x: number): EdgeSide => (x > 358 ? 1 : 0);
      // lifted at 376, sorted 150 px up with 6 px drift (finger at 382), then pushed to the last pixel: arms during the push
      const up = line([376, 500], [382, 350], 24);
      const push = line([382, 350], [389, 350], 6);
      expect(armedAt([376, 500], [...up, ...push], day), 'sorted with 6 px drift, then pushed').toBe(up.length + push.length - 1);
      // a 4 px push from 382 is not enough (room 7)
      expect(armedAt([376, 500], [...up, ...line([382, 350], [386, 350], 4)], day)).toBe(-1);
      // lifted at the grip's right end (384, room 5): a push to the last pixel arms
      expect(armedAt([384, 400], line([384, 400], [389, 400], 5), day)).toBe(4);
      // a finger resting there (jitter under half the tolerance) still never arms
      const jitter: [number, number][] = [[386, 402], [387, 398], [383, 401], [385, 403], [384, 400]];
      expect(armedAt([384, 400], [...jitter, ...jitter], day)).toBe(-1);
      // drifted to 388 (room 1): even the last pixel is not a push; a step back by the tolerance and a new push arm
      const far = line([376, 500], [388, 350], 24);
      expect(armedAt([376, 500], [...far, [389, 350]], day), 'at the edge').toBe(-1);
      const back = line([388, 350], [380, 350], 4);
      const again = line([380, 350], [389, 350], 4);
      expect(armedAt([376, 500], [...far, ...back, ...again], day) - far.length - back.length, 'stepped back, pushed again').toBeGreaterThanOrEqual(0);
      // the bound only shortens the push: far from the screen edge it stays the tolerance
      expect(armedAt([352, 400], line([352, 400], [359, 400], 7))).toBe(-1);
    });

    it('the left zone mirrored: deeper means smaller x', () => {
      expect(armedAt([38, 400], line([38, 400], [4, 400], 8))).toBe(1);
      expect(armedAt([38, 400], [[36, 400], [41, 402], [35, 398]])).toBe(-1);
      expect(armedAt([38, 300], line([38, 300], [26, 560], 30))).toBe(-1);
    });
  });

  /** Fährt eine Folge von (Zeit, Kante) durch edgeStep und sammelt Blätter-Zeitpunkte und Fortschritte. */
  function run(frames: [number, EdgeSide][], lockMs: number, start: EdgeState = { side: 0, enteredAt: -1, lockUntil: 0 }) {
    let state = start;
    const flips: [number, EdgeSide][] = [];
    const progress: number[] = [];
    for (const [t, side] of frames) {
      const step = edgeStep(state, side, t, EDGE.dwellMs, lockMs);
      state = step.state;
      progress.push(step.progress);
      if (step.flip !== 0) flips.push([t, step.flip]);
    }
    return { state, flips, progress };
  }
  const hold = (side: EdgeSide, from: number, to: number, dt = 10): [number, EdgeSide][] => {
    const out: [number, EdgeSide][] = [];
    for (let t = from; t <= to; t += dt) out.push([t, side]);
    return out;
  };

  // r14-gf3 (GF3 requirement 2, N215-2
  //): one flip per visit of the edge. Before, the countdown restarted after each flip and a finger that waited at the edge
  // to see the new week landed two or three weeks on (these cases expected a flip every 350 ms).
  it('Kante betreten → progress 0 → 1 in 350 ms → Blättern; danach bleibt die Kante verbraucht, solange der Finger bleibt (eine Woche je Besuch)', () => {
    const { flips, progress, state } = run(hold(1, 1000, 2500), EDGE.flipLockMs);
    expect(flips).toEqual([[1350, 1]]);
    expect(progress[0]).toBe(0); // Betreten
    expect(progress[1]).toBeCloseTo(10 / 350); // 1010
    expect(progress[34]).toBeCloseTo(340 / 350); // 1340
    expect(progress.slice(35).every((p) => p === 0)).toBe(true); // 1350 on: flipped, no new countdown
    expect(Math.max(...progress)).toBeLessThan(1); // der Indikator steht nie voll, ohne dass geblättert wird
    expect(state).toEqual({ side: 1, enteredAt: EDGE_SPENT, lockUntil: 1350 + EDGE.flipLockMs });
    expect(run(hold(1, 1000, 2500), 0).flips).toEqual(flips); // ohne Sperre dasselbe
  });
  it('verlassen und wieder betreten blättert erneut – nach dem vollen Verweilen', () => {
    const { flips } = run([...hold(1, 1000, 1500), ...hold(0, 1510, 1600), ...hold(1, 1610, 2100)], EDGE.flipLockMs);
    expect(flips).toEqual([
      [1350, 1],
      [1960, 1], // 1610 + 350
    ]);
  });
  it('die andere Kante ist ein neuer Besuch', () => {
    const { flips } = run([...hold(1, 1000, 1500), ...hold(-1, 1510, 2000)], EDGE.flipLockMs);
    expect(flips).toEqual([
      [1350, 1],
      [1860, -1], // 1510 + 350
    ]);
  });
  it('Sperre ≤ Verweilzeit: Pager-Feder (≈ 250 ms) abgewartet', () => {
    expect(EDGE.flipLockMs).toBeLessThanOrEqual(EDGE.dwellMs);
    expect(EDGE.flipLockMs).toBe(Math.round(settleMs(SPRINGS.pager))); // 4 / (ζ·ω) = 4 / 16 s
  });
  it('Sperre länger als das neue Verweilen: progress bleibt bei 1, das Blättern des neuen Besuchs wartet auf lockUntil', () => {
    const lockMs = 600; // nur hier, um den Sperr-Zweig zu prüfen (etwa bei verkürzter Verweilzeit)
    const { flips, progress, state } = run([...hold(-1, 1000, 1400), ...hold(0, 1410, 1420), ...hold(-1, 1430, 2100)], lockMs);
    expect(flips).toEqual([
      [1350, -1],
      [1950, -1], // 1350 + 600 statt 1430 + 350 = 1780
    ]);
    expect(progress[(1800 - 1430) / 10 + 41 + 2]).toBe(1); // 1800: dwelt, still locked
    expect(state).toEqual({ side: -1, enteredAt: EDGE_SPENT, lockUntil: 2550 });
  });
  it('Verlassen → 0 ohne Blättern; Seitenwechsel startet den Countdown neu', () => {
    const left = run([...hold(-1, 1000, 1300), ...hold(0, 1310, 1400)], 0);
    expect(left.flips).toEqual([]);
    expect(left.state).toEqual({ side: 0, enteredAt: -1, lockUntil: 0 });
    expect(left.progress.at(-1)).toBe(0);
    const flip = run([...hold(-1, 1000, 1300), ...hold(1, 1310, 1700)], 0);
    expect(flip.flips).toEqual([[1660, 1]]); // 1310 + 350, nicht 1000 + 350
  });
  it('inkonsistenter Zustand (Kante ohne Eintrittszeit) zählt als frisches Betreten', () => {
    const step = edgeStep({ side: 1, enteredAt: -1, lockUntil: 0 }, 1, 500, EDGE.dwellMs, 0);
    expect(step).toEqual({ state: { side: 1, enteredAt: 500, lockUntil: 0 }, progress: 0, flip: 0 });
  });

  // Nachbesserung r14-ks (R14-KS-B3): a chip drawn from the tray beside the day view (iPad 820) crosses the left zone (x 232–324:
  // the time axis and the day's first 32 px) – at a careful pace in more than 350 ms, and the calendar paged to the day before under
  // the moving finger. Passing a zone towards the grid is no dwelling; resting there or pushing to the edge still pages.
  describe('edgePassStep (R14-KS-B3)', () => {
    const tol = GESTURE.holdToleranceMobile;
    const leftZone = (x: number): EdgeSide => (x >= 232 && x < 324 ? -1 : 0);
    /** Frames (t, x) through arming-free paging as the calendar runs them: edgePassStep, then edgeStep with the restarted visit. */
    function pass(frames: [number, number][], side: (x: number) => EdgeSide, ref0: number) {
      let state: EdgeState = { side: 0, enteredAt: -1, lockUntil: 0 };
      let ref = ref0;
      const flips: number[] = [];
      for (const [t, x] of frames) {
        const s = side(x);
        const p = edgePassStep(s, x, ref, tol);
        ref = p.refX;
        const enteredAt = p.restart && state.side === s && state.enteredAt >= 0 ? t : state.enteredAt;
        const step = edgeStep({ ...state, enteredAt }, s, t, EDGE.dwellMs, EDGE.flipLockMs);
        state = step.state;
        if (step.flip !== 0) flips.push(t);
      }
      return flips;
    }
    /** Frames every 10 ms from `t0` to `t1` (the frame callback runs on while the finger stands), the pointer at `xAt(t)`. */
    const ticks = (t0: number, t1: number, xAt: (t: number) => number): [number, number][] => {
      const out: [number, number][] = [];
      for (let t = t0; t <= t1; t += 10) out.push([t, xAt(t)]);
      return out;
    };
    /** A finger from `a` to `b` in `n` equal steps, one every `dt` ms from t = 0 (it stands between them). */
    const steps = (a: number, b: number, n: number, dt: number) => ticks(0, n * dt, (t) => a + ((b - a) * Math.min(n, Math.floor(t / dt))) / n);

    it('a chip from the tray (x 46) into the day (x 556) at 80 ms a step stands 400 ms in the zone – no flip (before: the day before)', () => {
      const frames = steps(46, 556, 24, 80);
      expect(pass(frames, leftZone, 46)).toEqual([]);
      // without the passage rule the same frames flip: five steps in the zone, 720 → 1120 ms
      expect(run(frames.map(([t, x]): [number, EdgeSide] => [t, leftZone(x)]), EDGE.flipLockMs).flips).toEqual([[1070, -1]]);
      // slower still (5 px every 50 ms: 100 px/s, 900 ms in the zone) – still a passage
      expect(pass(steps(220, 340, 24, 50), leftZone, 220)).toEqual([]);
    });

    it('resting in the zone pages after 350 ms; so does pushing towards the edge, and jitter under the tolerance', () => {
      // into the zone from the day (moving left, in at t 70), then resting at x 300
      expect(pass([...steps(400, 300, 5, 16), ...ticks(90, 600, () => 300)], leftZone, 400)).toEqual([420]);
      // a push left through the zone (in at t 30) keeps counting
      expect(pass(steps(330, 240, 40, 10), leftZone, 330)).toEqual([380]);
      // jitter of 7 px at x 290 keeps counting
      expect(pass(ticks(0, 500, (t) => (t / 10) % 2 === 0 ? 294 : 287), leftZone, 290)).toEqual([350]);
    });

    it('going the tolerance back towards the grid inside the zone starts the countdown anew; the reference is the outermost point', () => {
      expect(edgePassStep(-1, 280, 290, tol)).toEqual({ refX: 280, restart: false }); // further out (left): the reference follows
      expect(edgePassStep(-1, 287, 280, tol)).toEqual({ refX: 280, restart: false }); // 7 px back in: under the tolerance
      expect(edgePassStep(-1, 288, 280, tol)).toEqual({ refX: 288, restart: true }); // 8 px back in: a new visit
      expect(edgePassStep(1, 700, 710, tol)).toEqual({ refX: 700, restart: true }); // the right zone mirrored
      expect(edgePassStep(1, 715, 710, tol)).toEqual({ refX: 715, restart: false });
      expect(edgePassStep(0, 500, 280, tol)).toEqual({ refX: 500, restart: false }); // outside every zone: the pointer
    });
  });
});

describe('tilt und Federn', () => {
  it('Neigung gedeckelt auf ±4°, Geschwindigkeit auf 2000 px/s', () => {
    expect(tiltDeg(100)).toBeCloseTo(1.2);
    expect(tiltDeg(1000)).toBe(4);
    expect(tiltDeg(-1000)).toBe(-4);
    expect(clampVelocity(5000)).toBe(2000);
    expect(clampVelocity(-5000)).toBe(-2000);
  });
  it('Dämpfungsgrade und Setzzeiten wie geplant (±10 %)', () => {
    expect(dampingRatio(SPRINGS.reflow)).toBeCloseTo(0.85, 2);
    expect(dampingRatio(SPRINGS.drop)).toBeCloseTo(0.77, 2);
    expect(dampingRatio(SPRINGS.tilt)).toBeCloseTo(1.0, 2);
    expect(settleMs(SPRINGS.reflow)).toBeGreaterThan(190);
    expect(settleMs(SPRINGS.reflow)).toBeLessThan(230);
    expect(settleMs(SPRINGS.tilt)).toBeLessThan(90);
  });
  it('checkbox spring (r12s/p04): critically damped (an opacity must not overshoot), 99 % of the way within 160 ms', () => {
    expect(dampingRatio(SPRINGS.toggle)).toBeCloseTo(1.0, 2);
    // critically damped: the remaining share (1 + ω₀t)·e^(−ω₀t) falls below 1 % at ω₀t ≈ 6.64
    const omega = Math.sqrt(SPRINGS.toggle.stiffness / SPRINGS.toggle.mass);
    const t99 = 6.64 / omega;
    expect((1 + omega * t99) * Math.exp(-omega * t99)).toBeLessThan(0.0101);
    expect(t99 * 1000).toBeLessThanOrEqual(160);
  });
});
