import { describe, expect, it } from 'vitest';

import {
  anchoredScrollY,
  clampHourHeight,
  HOUR_HEIGHT_MAX,
  HOUR_HEIGHT_MIN,
  HOUR_HEIGHT_STEP,
  hourGridOpenY,
  minuteAt,
  previewHourHeight,
  WHEEL_PX_PER_STEP,
  wheelDeltaPx,
  wheelZoomSteps,
  ZOOM_SETTLE_MAX_FRAMES,
  zoomScrollTarget,
  zoomSettleStep,
} from '@/core/layout/hourZoom';

describe('clampHourHeight – Klemme 48–96 und 4-px-Raster', () => {
  it('Grenzen: Literale im Rumpf = exportierte Konstanten', () => {
    expect(HOUR_HEIGHT_MIN).toBe(48);
    expect(HOUR_HEIGHT_MAX).toBe(96);
    expect(HOUR_HEIGHT_STEP).toBe(4);
    expect(clampHourHeight(0)).toBe(HOUR_HEIGHT_MIN);
    expect(clampHourHeight(1000)).toBe(HOUR_HEIGHT_MAX);
    expect(clampHourHeight(HOUR_HEIGHT_MIN + HOUR_HEIGHT_STEP)).toBe(52);
  });

  it('klemmt unter- und oberhalb, auch unendlich; NaN → 48', () => {
    expect(clampHourHeight(47)).toBe(48);
    expect(clampHourHeight(-20)).toBe(48);
    expect(clampHourHeight(97)).toBe(96);
    expect(clampHourHeight(98.5)).toBe(96);
    expect(clampHourHeight(Number.POSITIVE_INFINITY)).toBe(96);
    expect(clampHourHeight(Number.NEGATIVE_INFINITY)).toBe(48);
    expect(clampHourHeight(Number.NaN)).toBe(48);
  });

  it('rastet auf die nächste 4-px-Stufe (Mitte rundet auf)', () => {
    expect(clampHourHeight(64)).toBe(64);
    expect(clampHourHeight(65.9)).toBe(64);
    expect(clampHourHeight(66)).toBe(68);
    expect(clampHourHeight(61)).toBe(60);
    expect(clampHourHeight(50)).toBe(52);
    expect(clampHourHeight(49.9)).toBe(48);
  });

  it('jedes Ergebnis liegt im Raster und in [48, 96]; zweimal klemmen ändert nichts', () => {
    for (let px = -10; px <= 150; px += 0.25) {
      const h = clampHourHeight(px);
      expect(h % HOUR_HEIGHT_STEP).toBe(0);
      expect(h).toBeGreaterThanOrEqual(HOUR_HEIGHT_MIN);
      expect(h).toBeLessThanOrEqual(HOUR_HEIGHT_MAX);
      expect(clampHourHeight(h)).toBe(h);
      // innerhalb der Grenzen höchstens eine halbe Stufe entfernt
      if (px >= HOUR_HEIGHT_MIN && px <= HOUR_HEIGHT_MAX) expect(Math.abs(h - px)).toBeLessThanOrEqual(HOUR_HEIGHT_STEP / 2);
    }
  });
});

describe('previewHourHeight – Pinch-Vorschau ohne Raster', () => {
  it('klemmt auf 48–96, rastet nicht; NaN → 48', () => {
    expect(previewHourHeight(50.3)).toBe(50.3);
    expect(previewHourHeight(20)).toBe(48);
    expect(previewHourHeight(120)).toBe(96);
    expect(previewHourHeight(Number.NaN)).toBe(48);
  });
  it('das Loslassen rastet die Vorschau auf die nächste Stufe', () => {
    for (let px = 40; px <= 110; px += 0.5) {
      expect(clampHourHeight(previewHourHeight(px))).toBe(clampHourHeight(px));
    }
  });
});

describe('minuteAt / anchoredScrollY – Scroll-Anker', () => {
  it('Minute unter dem Zeiger: Scroll + Viewport-Höhe in Minuten', () => {
    expect(minuteAt(7 * 64, 0, 64)).toBe(420); // 07:00 an der Oberkante
    expect(minuteAt(7 * 64, 32, 64)).toBe(450); // halbe Stunde tiefer
    expect(minuteAt(0, 48, 96)).toBe(30);
    expect(minuteAt(10, 0, 0)).toBe(600); // Stundenhöhe 0 → wie 1 px (keine Division durch 0)
  });

  it('Scroll nach dem Zoom: Minute an der Viewport-Höhe, nie negativ', () => {
    expect(anchoredScrollY(420, 0, 96)).toBe(672);
    expect(anchoredScrollY(450, 32, 96)).toBe(688);
    expect(anchoredScrollY(10, 40, 48)).toBe(0); // ganz oben herausgezoomt: Scroll klemmt auf 0
  });

  it('der Anker bleibt unter dem Zeiger (jede Höhe auf jede Höhe, ungeklemmte Fälle)', () => {
    for (const from of [48, 52, 64, 80, 96]) {
      for (const to of [48, 60, 64, 76, 96]) {
        for (const scrollY of [0, 120, 448, 900]) {
          for (const anchorY of [0, 17, 250, 600]) {
            const minute = minuteAt(scrollY, anchorY, from);
            const y = anchoredScrollY(minute, anchorY, to);
            if (y > 0) expect(minuteAt(y, anchorY, to)).toBeCloseTo(minute, 9);
            else expect((minute * to) / 60).toBeLessThanOrEqual(anchorY + 1e-9);
          }
        }
      }
    }
  });

  it('Rad-Folge wie im Web: nach jeder Stufe steht dieselbe Minute unter dem Zeiger', () => {
    // Zeiger 300 px unter der Oberkante des Tageskörpers, Start 64 px/h mit 09:00 an der Oberkante
    const anchorY = 300;
    let hour = 64;
    let scrollY = 9 * 64;
    const minute = minuteAt(scrollY, anchorY, hour);
    for (const steps of [3, 3, 3, 3, -3, -3, -3, -3, -3, -3]) {
      const next = clampHourHeight(hour + steps * HOUR_HEIGHT_STEP);
      const anchored = minuteAt(scrollY, anchorY, hour);
      scrollY = anchoredScrollY(anchored, anchorY, next);
      hour = next;
      expect(minuteAt(scrollY, anchorY, hour)).toBeCloseTo(minute, 9);
    }
    expect(hour).toBe(48); // 64 → 96 (geklemmt) → 48 (geklemmt)
  });
});

describe('zoomScrollTarget / zoomSettleStep – erreichbarer Anker-Scroll, nativ Frame für Frame gesetzt', () => {
  it('ungeklemmt = anchoredScrollY; nie über dem größten Scroll des neuen Rasters, nie negativ', () => {
    expect(zoomScrollTarget(450, 32, 96, 600)).toBe(anchoredScrollY(450, 32, 96));
    expect(zoomScrollTarget(10, 40, 48, 600)).toBe(0);
    // ganz unten herausgezoomt (96 → 48, Viewport 600, Finger auf Höhe 100): frei wären 802, Inhalt 1152 → größter Scroll 552
    expect(anchoredScrollY(minuteAt(24 * 96 - 600, 100, 96), 100, 48)).toBe(802);
    expect(zoomScrollTarget(minuteAt(24 * 96 - 600, 100, 96), 100, 48, 600)).toBe(552);
    // Viewport höher als der Inhalt: kein Scroll
    expect(zoomScrollTarget(600, 0, 48, 2000)).toBe(0);
    // Viewport noch nicht gemessen (0 oder negativ): nur die Inhaltshöhe klemmt
    expect(zoomScrollTarget(24 * 60, 0, 64, 0)).toBe(24 * 64);
    expect(zoomScrollTarget(24 * 60, 0, 64, -5)).toBe(24 * 64);
  });

  it('Befund Android: 64 → 96 px ganz unten, Finger auf Höhe 300 – Ziel ≈ 1554 liegt über dem alten größten Scroll 936', () => {
    const viewport = 600;
    const oldMax = 24 * 64 - viewport;
    const minute = minuteAt(oldMax, 300, 64);
    const y = zoomScrollTarget(minute, 300, 96, viewport);
    expect(oldMax).toBe(936);
    expect(y).toBeCloseTo(1554, 0);
    expect(y).toBeGreaterThan(oldMax);
    expect(y).toBeLessThanOrEqual(24 * 96 - viewport);
    expect(minuteAt(y, 300, 96)).toBeCloseTo(minute, 9); // die Minute unter den Fingern bleibt stehen
  });

  it('jedes Ziel ist im neuen Raster erreichbar; ungeklemmt hält es den Anker', () => {
    for (const from of [48, 64, 80, 96]) {
      for (const to of [48, 52, 64, 88, 96]) {
        for (const viewport of [300, 600, 900]) {
          const maxFrom = Math.max(0, 24 * from - viewport);
          for (const scrollY of [0, maxFrom / 2, maxFrom]) {
            for (const anchorY of [0, viewport / 2, viewport]) {
              const minute = minuteAt(scrollY, anchorY, from);
              const y = zoomScrollTarget(minute, anchorY, to, viewport);
              expect(y).toBeGreaterThanOrEqual(0);
              expect(y).toBeLessThanOrEqual(Math.max(0, 24 * to - viewport));
              const free = anchoredScrollY(minute, anchorY, to);
              if (y === free && y > 0) expect(minuteAt(y, anchorY, to)).toBeCloseTo(minute, 9);
            }
          }
        }
      }
    }
  });

  it('Settle: erreicht auf 1 px; sonst neu setzen bis zur Frame-Grenze, dann aufgeben (Literal = Konstante)', () => {
    expect(zoomSettleStep(1554, 1554, 0)).toBe(0);
    expect(zoomSettleStep(1554.4, 1554, 3)).toBe(0); // Android rundet auf physische Pixel
    expect(zoomSettleStep(1552.9, 1554, 0)).toBe(1);
    expect(zoomSettleStep(936, 1554, 0)).toBe(1); // erster Versuch auf die alte Inhaltshöhe geklemmt
    expect(zoomSettleStep(936, 1554, ZOOM_SETTLE_MAX_FRAMES - 1)).toBe(1);
    expect(zoomSettleStep(936, 1554, ZOOM_SETTLE_MAX_FRAMES)).toBe(2);
    expect(zoomSettleStep(1554, 1554, ZOOM_SETTLE_MAX_FRAMES + 3)).toBe(0); // erreicht gewinnt immer
  });

  it('Ablauf: Versuch geklemmt, bis die neue Höhe montiert ist – danach meldet der Handler das Ziel', () => {
    const target = 1554;
    let reported = 936; // gemeldeter Scroll (Handler); kein onScroll, solange sich nichts ändert
    let maxY = 936; // montierte Inhaltshöhe − Viewport
    let frame = 0;
    const mountAt = 2; // die neue Inhaltshöhe ist erst im dritten Frame montiert
    let step = zoomSettleStep(reported, target, frame);
    while (step === 1) {
      if (frame === mountAt) maxY = 24 * 96 - 600;
      reported = Math.min(maxY, target); // scrollTo klemmt auf die montierte Höhe
      frame++;
      step = zoomSettleStep(reported, target, frame);
    }
    expect(step).toBe(0);
    expect(reported).toBe(target);
    expect(frame).toBe(mountAt + 1);
  });
});

describe('wheelDeltaPx / wheelZoomSteps – Strg+Rad', () => {
  it('deltaMode: Pixel, Zeilen (16 px), Seiten', () => {
    expect(wheelDeltaPx(-100, 0, 800)).toBe(-100);
    expect(wheelDeltaPx(3, 1, 800)).toBe(48);
    expect(wheelDeltaPx(-1, 2, 800)).toBe(-800);
  });

  it('ein Maus-Rast nach oben (−100 px) = 3 Stufen, Rest zählt weiter', () => {
    expect(WHEEL_PX_PER_STEP).toBe(30);
    const a = wheelZoomSteps(0, -100);
    expect(a).toEqual({ steps: 3, acc: 10 });
    const b = wheelZoomSteps(a.acc, -20);
    expect(b).toEqual({ steps: 1, acc: 0 });
    expect(wheelZoomSteps(0, 100)).toEqual({ steps: -3, acc: -10 });
  });

  it('Trackpad fein: Stufe erst nach 30 px; Richtungswechsel zehrt den Rest auf; nie −0', () => {
    let acc = 0;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const r = wheelZoomSteps(acc, -4);
      acc = r.acc;
      total += r.steps;
    }
    expect(total).toBe(1); // 40 px → eine Stufe, 10 px Rest
    expect(acc).toBeCloseTo(10, 9);
    const back = wheelZoomSteps(acc, 15);
    expect(Object.is(back.steps, 0)).toBe(true);
    expect(back.acc).toBeCloseTo(-5, 9);
    expect(wheelZoomSteps(0, 0)).toEqual({ steps: 0, acc: 0 });
  });
});

describe('hourGridOpenY – where the hour grid opens (r13-kf2, Anf. 5d: without the room of R13-KD8-B5)', () => {
  const at = 66 / 60; // the default hour height: 30 min = 33 px

  it('30 min above the first range at every hour height – the first range stands 33 px under the grid’s top, not 68 or 88', () => {
    expect(hourGridOpenY(8 * 60, at, 30)).toBeCloseTo(7.5 * 66, 9);
    expect(8 * 60 * at - hourGridOpenY(8 * 60, at, 30)).toBeCloseTo(33, 9);
    expect(8 * 60 * 3 - hourGridOpenY(8 * 60, 3, 30)).toBeCloseTo(90, 9);
  });

  it('never negative (a range right after midnight)', () => {
    expect(hourGridOpenY(15, at, 30)).toBe(0);
    expect(hourGridOpenY(0, at, 30)).toBe(0);
  });
});
