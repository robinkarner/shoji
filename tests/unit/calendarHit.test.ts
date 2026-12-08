import { describe, expect, it } from 'vitest';

import { hhmmOf, minutesOf } from '../../src/core/domain/isoWeek';
import { resizeEnd, resizeStart } from '../../src/core/domain/moveRules';
import type { Item } from '../../src/core/domain/types';
import { MIN_DURATION_MIN } from '../../src/core/domain/validate';
import {
  CAL_ALL_DAY,
  CAL_NONE,
  CAL_RANGE,
  CAL_TIME,
  CAL_TRAY,
  DAY_LAST_MIN,
  NO_CALENDAR_TARGET,
  calendarDock,
  calendarEdgeSide,
  calendarSnapHeight,
  calendarSnapTop,
  calendarTarget,
  dayAtX,
  DRAG_CREATE_MIN_PX,
  dragCreateMoved,
  dragCreateSpan,
  drawerLetsGo,
  inDrawer,
  openSectionAt,
  pressTravelled,
  sameCalendarTarget,
  sectionMinuteAtY,
  sectionYAtMinute,
  snapJoint,
  snapResizeEnd,
  snapResizeStart,
  snapStartMinute,
  type CalendarHitGeometry,
  type CalendarTarget,
} from '../../src/core/physics/calendarHit';
import { EDGE, edgeStep, type EdgeState } from '../../src/core/physics/edgePaging';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';

const PPM = 64 / 60; // Stundenhöhe 64 px

// Woche, 7 Spalten à 100 px ab x = 60; Ablage 40–100, Ganztägig 160–200, Tageskörper ab 200 (600 px hoch)
const hours: CalendarHitGeometry = {
  dayCount: 7,
  columnWidth: 100,
  gridLeft: 60,
  gridTop: 200,
  gridHeight: 600,
  allDayTop: 160,
  allDayHeight: 40,
  trayTop: 40,
  trayHeight: 60,
  timeRangesEnabled: false,
  sectionTops: [],
  sectionHeights: [],
  sectionCount: 0,
  pxPerMin: PPM,
  snapMinutes: 15,
  durationMin: 60,
};

// Zeitbänder 08–12, 13–17, 18–22 (Seed), Tageskörper 1000 px hoch; Lücke zwischen Band 0 und 1: 272–300 px ≙ 12:00–13:00
const bands: CalendarHitGeometry = {
  ...hours,
  timeRangesEnabled: true,
  gridHeight: 1000,
  sectionTops: [16, 300, 600],
  sectionHeights: [256, 256, 200],
  sectionCount: 3,
};

/** Trefferfolge abspielen (prev = letztes Ergebnis) und Zielwechsel zählen. */
function play(g: CalendarHitGeometry, points: [number, number, number?][], start: CalendarTarget): { changes: number; last: CalendarTarget } {
  let cur = start;
  let changes = 0;
  for (const [px, py, box] of points) {
    const next = calendarTarget(g, px, py, box ?? py, 0, cur, HYSTERESIS_PX, INSERT_DEADZONE_PX);
    if (!sameCalendarTarget(next, cur)) changes++;
    cur = next;
  }
  return { changes, last: cur };
}

describe('dayAtX – Tagesspalte mit Hysterese', () => {
  it('Spalte per x, außerhalb −1', () => {
    expect(dayAtX(310, 60, 100, 7, -1, HYSTERESIS_PX)).toBe(2);
    expect(dayAtX(30, 60, 100, 7, -1, HYSTERESIS_PX)).toBe(-1);
    expect(dayAtX(760, 60, 100, 7, -1, HYSTERESIS_PX)).toBe(-1);
    expect(dayAtX(310, 60, 0, 7, -1, HYSTERESIS_PX)).toBe(-1);
    expect(dayAtX(Number.NaN, 60, 100, 7, -1, HYSTERESIS_PX)).toBe(-1);
  });
  it('Austritt erst 8 px hinter der Spaltengrenze, auch am Rasterrand', () => {
    expect(dayAtX(368, 60, 100, 7, 2, HYSTERESIS_PX)).toBe(2);
    expect(dayAtX(368.5, 60, 100, 7, 2, HYSTERESIS_PX)).toBe(3);
    expect(dayAtX(52, 60, 100, 7, 0, HYSTERESIS_PX)).toBe(0);
    expect(dayAtX(51, 60, 100, 7, 0, HYSTERESIS_PX)).toBe(-1);
    expect(dayAtX(768, 60, 100, 7, 6, HYSTERESIS_PX)).toBe(6);
    expect(dayAtX(769, 60, 100, 7, 6, HYSTERESIS_PX)).toBe(-1);
    expect(dayAtX(310, 60, 100, 2, 5, HYSTERESIS_PX)).toBe(-1); // veralteter Tag nach Ansichtswechsel
  });
  it('Zittern ±3 px an der Spaltengrenze → 0 Wechsel', () => {
    let cur = dayAtX(340, 60, 100, 7, -1, HYSTERESIS_PX);
    const seen = new Set<number>();
    for (const x of [357, 363, 360, 358, 362, 359, 363]) {
      cur = dayAtX(x, 60, 100, 7, cur, HYSTERESIS_PX);
      seen.add(cur);
    }
    expect([...seen]).toEqual([2]);
  });
});

describe('snapStartMinute – Raster und Klemme (Ende ≤ 23:59, Entscheidung 7)', () => {
  it('rastet auf das nächste Raster: 847 → 840, 848 → 855', () => {
    expect(snapStartMinute(847, 15, 60, -1, 0)).toBe(840);
    expect(snapStartMinute(848, 15, 60, -1, 0)).toBe(855);
    expect(snapStartMinute(-30, 15, 60, -1, 0)).toBe(0);
  });
  it('maxStart = ⌊(23:59 − Dauer) / Raster⌋ · Raster: 60 min → 22:45, 15 min → 23:30', () => {
    expect(snapStartMinute(2000, 15, 60, -1, 0)).toBe(22 * 60 + 45);
    expect(snapStartMinute(1425, 15, 15, -1, 0)).toBe(23 * 60 + 30); // 23:45 + 15 min wäre 24:00
    expect(snapStartMinute(2000, 30, 30, -1, 0)).toBe(23 * 60);
    expect(snapStartMinute(500, 15, 1500, -1, 0)).toBe(0); // länger als ein Tag → 0
  });
  it('Ende nie nach 23:59, Start immer auf dem Raster', () => {
    for (const snap of [5, 10, 15, 30]) {
      for (let dur = 15; dur <= 300; dur += 5) {
        for (let raw = 1200; raw <= 1500; raw += 7) {
          const s = snapStartMinute(raw, snap, dur, -1, 0);
          expect(s + dur).toBeLessThanOrEqual(DAY_LAST_MIN);
          expect(s % snap).toBe(0);
        }
      }
    }
  });
  it('Hysterese: Wechsel erst die Totzone hinter der Rastergrenze (beide Richtungen)', () => {
    const dz = INSERT_DEADZONE_PX / PPM; // 3,75 min
    expect(snapStartMinute(851, 15, 60, 840, dz)).toBe(840);
    expect(snapStartMinute(851.3, 15, 60, 840, dz)).toBe(855);
    expect(snapStartMinute(844, 15, 60, 855, dz)).toBe(855);
    expect(snapStartMinute(843.7, 15, 60, 855, dz)).toBe(840);
    expect(snapStartMinute(900, 15, 60, 840, dz)).toBe(900); // weit weg → sofort
    expect(snapStartMinute(851, 15, 60, 2000, dz)).toBe(855); // bisheriger Start ungültig → ignoriert
  });
  it('Zittern ±3 px an einer Rastergrenze → 0 Wechsel', () => {
    const boundaryPx = 847.5 * PPM;
    let cur = snapStartMinute((boundaryPx - 3) / PPM, 15, 60, -1, INSERT_DEADZONE_PX / PPM);
    let changes = 0;
    for (const d of [3, -2, 1, -3, 2, 3, -1]) {
      const next = snapStartMinute((boundaryPx + d) / PPM, 15, 60, cur, INSERT_DEADZONE_PX / PPM);
      if (next !== cur) changes++;
      cur = next;
    }
    expect(changes).toBe(0);
  });
});

describe('snapResizeEnd – unterer Rand', () => {
  it('Raster, ≤ 23:59, Mindestdauer', () => {
    expect(snapResizeEnd(1450, 600, 15, 15)).toBe(DAY_LAST_MIN);
    expect(snapResizeEnd(1437, 600, 15, 15)).toBe(DAY_LAST_MIN); // 24:00 → 23:59
    expect(snapResizeEnd(668, 600, 15, 15)).toBe(675);
    expect(snapResizeEnd(600, 590, 15, 15)).toBe(605); // Mindestdauer schlägt das Raster
    expect(snapResizeEnd(700, 600, 0, 15)).toBe(700);
  });
});

/** Termin am 7.10. mit Uhrzeit (nur start/end zählen für die Extended-Regeln). */
function timedItem(startMin: number, endMin: number): Item {
  return { id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: 1, updatedAt: 1, date: '2026-10-07', start: hhmmOf(startMin), end: hhmmOf(endMin) };
}

describe('snapResizeStart – oberer Rand', () => {
  it('Raster, ≥ 00:00, Ende fix', () => {
    expect(snapResizeStart(547, 660, 15, 15)).toBe(540); // 09:07 → 09:00
    expect(snapResizeStart(548, 660, 15, 15)).toBe(555); // 09:08 → 09:15
    expect(snapResizeStart(-40, 660, 15, 15)).toBe(0);
    expect(snapResizeStart(5, 660, 15, 15)).toBe(0);
    expect(snapResizeStart(533.4, 660, 0, 15)).toBe(533); // ohne Raster: ganze Minuten
    expect(snapResizeStart(612, 660, 30, 15)).toBe(600);
  });

  it('Mindestdauer: höchstens Ende − 15 min, auch gegen das Raster', () => {
    expect(snapResizeStart(655, 660, 15, 15)).toBe(645);
    expect(snapResizeStart(900, 660, 15, 15)).toBe(645); // über das Ende hinaus gezogen
    expect(snapResizeStart(600, 605, 15, 15)).toBe(590); // 09:50 statt 10:00 – Mindestdauer schlägt das Raster
    expect(snapResizeStart(30, 20, 15, 15)).toBe(5);
  });

  it('gleiche Semantik wie moveRules.resizeStart (gerasteter Wert), Ende bleibt, Dauer ≥ Mindestdauer', () => {
    for (const snap of [5, 10, 15, 30]) {
      for (const end of [15, 20, 605, 660, 23 * 60 + 59]) {
        const it0 = timedItem(Math.max(0, end - 60), end);
        for (let raw = -30; raw <= end + 60; raw += 7) {
          const s = snapResizeStart(raw, end, snap, MIN_DURATION_MIN);
          const ref = resizeStart(it0, Math.round(raw / snap) * snap);
          expect(ref.start && minutesOf(ref.start)).toBe(s);
          expect(end - s).toBeGreaterThanOrEqual(MIN_DURATION_MIN);
          expect(s).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('snapResizeEnd ebenso wie moveRules.resizeEnd', () => {
    for (const snap of [5, 15, 30]) {
      for (const start of [0, 600, 23 * 60 + 30]) {
        const it0 = timedItem(start, Math.min(DAY_LAST_MIN, start + 15));
        for (let raw = start - 40; raw <= 1500; raw += 11) {
          const e = snapResizeEnd(raw, start, snap, MIN_DURATION_MIN);
          const ref = resizeEnd(it0, Math.round(raw / snap) * snap);
          expect(ref.end && minutesOf(ref.end)).toBe(e);
        }
      }
    }
  });
});

describe('dragCreateSpan – Anlegen per Zug auf freier Fläche (KAL-06)', () => {
  const H = (h: number, m = 0) => h * 60 + m;

  it('Raster: Beginn = Rasterschritt unter dem Druck, Ende = nächste Rasterlinie am Zeiger', () => {
    expect(dragCreateSpan(H(9, 4), H(10, 30), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(10, 30) });
    expect(dragCreateSpan(H(9, 4), H(10, 37), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(10, 30) });
    expect(dragCreateSpan(H(9, 4), H(10, 38), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(10, 45) });
    expect(dragCreateSpan(H(9, 14), H(11, 20), 30, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(11, 30) });
    expect(dragCreateSpan(H(9, 2), H(9, 41), 5, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(9, 40) });
  });

  it('Umkehr: nach oben gezogen gehört der gedrückte Rasterschritt dazu, der Beginn folgt dem Zeiger', () => {
    expect(dragCreateSpan(H(10, 5), H(9), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(10, 15) });
    expect(dragCreateSpan(H(10, 5), H(8, 53), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9), endMin: H(10, 15) });
    expect(dragCreateSpan(H(10, 5), H(8, 52), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(8, 45), endMin: H(10, 15) });
    // stetig am Druckpunkt: knapp darüber und knapp darunter dieselbe Zelle
    expect(dragCreateSpan(H(10, 5), H(10, 4), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(10), endMin: H(10, 15) });
    expect(dragCreateSpan(H(10, 5), H(10, 6), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(10), endMin: H(10, 15) });
  });

  it('Mindestdauer und mindestens ein Rasterschritt', () => {
    expect(dragCreateSpan(H(10, 2), H(10, 6), 5, 15, DAY_LAST_MIN)).toEqual({ startMin: H(10), endMin: H(10, 15) });
    expect(dragCreateSpan(H(10, 2), H(10, 40), 30, 15, DAY_LAST_MIN)).toEqual({ startMin: H(10), endMin: H(10, 30) });
    // ohne Raster: ganze Minuten, die Zelle ist die gedrückte Minute
    expect(dragCreateSpan(H(10, 2), H(9, 58), 0, 15, DAY_LAST_MIN)).toEqual({ startMin: H(9, 48), endMin: H(10, 3) });
    for (const snap of [5, 10, 15, 30]) {
      for (let a = 0; a <= DAY_LAST_MIN; a += 37) {
        for (let c = -40; c <= 1480; c += 53) {
          const s = dragCreateSpan(a, c, snap, MIN_DURATION_MIN, DAY_LAST_MIN);
          expect(s.endMin - s.startMin).toBeGreaterThanOrEqual(Math.max(snap, MIN_DURATION_MIN));
          expect(s.startMin).toBeGreaterThanOrEqual(0);
          expect(s.endMin).toBeLessThanOrEqual(DAY_LAST_MIN);
        }
      }
    }
  });

  it('Klemme 23:59 und 00:00: die andere Kante rückt nach', () => {
    expect(dragCreateSpan(H(23, 20), H(25), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: H(23, 15), endMin: DAY_LAST_MIN });
    expect(dragCreateSpan(H(23, 50), H(23, 58), 15, 15, DAY_LAST_MIN)).toEqual({ startMin: DAY_LAST_MIN - 15, endMin: DAY_LAST_MIN });
    expect(dragCreateSpan(H(0, 20), -90, 15, 15, DAY_LAST_MIN)).toEqual({ startMin: 0, endMin: H(0, 30) });
  });

  it('im Zeitband: geklemmt auf Von–Bis des Bandes; ein Band kürzer als die Mindestdauer wird gefüllt', () => {
    expect(dragCreateSpan(H(8, 20), H(14), 15, 15, H(12), H(8))).toEqual({ startMin: H(8, 15), endMin: H(12) });
    expect(dragCreateSpan(H(9), H(6), 15, 15, H(12), H(8, 10))).toEqual({ startMin: H(8, 10), endMin: H(9, 15) });
    expect(dragCreateSpan(H(8, 2), H(8, 9), 5, 15, H(8, 10), H(8))).toEqual({ startMin: H(8), endMin: H(8, 10) });
  });

  it('dragCreateMoved: erst ab einem Rasterschritt ist der Zug ein Zug (darunter ein Klick)', () => {
    expect(dragCreateMoved(H(9, 4), H(9, 10), 15)).toBe(false);
    expect(dragCreateMoved(H(9, 4), H(9, 19), 15)).toBe(true);
    expect(dragCreateMoved(H(9, 4), H(8, 49), 15)).toBe(true);
    expect(dragCreateMoved(H(9, 4), H(9, 8), 5)).toBe(false);
    expect(dragCreateMoved(H(9, 4), H(9, 5), 0)).toBe(true);
  });

  it('dragCreateMoved: zusätzlich mindestens DRAG_CREATE_MIN_PX Pixel – feines Raster bei kleiner Stundenhöhe bleibt ein Klick', () => {
    // 48 px/h, Raster 5 min: ein Schritt sind 4 px (= Aktivierung) – erst 8 px (10 min) machen den Zug
    const ppm48 = 48 / 60;
    expect(dragCreateMoved(H(9), H(9, 5), 5, ppm48)).toBe(false);
    expect(dragCreateMoved(H(9), H(9, 9), 5, ppm48)).toBe(false);
    expect(dragCreateMoved(H(9), H(9, 10), 5, ppm48)).toBe(true);
    expect(dragCreateMoved(H(9), H(8, 50), 5, ppm48)).toBe(true);
    // 64 px/h, Raster 10 min: 10 min ≈ 10,7 px liegen über 8 px – der Rasterschritt entscheidet
    expect(dragCreateMoved(H(9), H(9, 9), 10, 64 / 60)).toBe(false);
    expect(dragCreateMoved(H(9), H(9, 10), 10, 64 / 60)).toBe(true);
    // Standard 15 min bei 60 px/h: 15 px, unverändert
    expect(dragCreateMoved(H(9), H(9, 14), 15, 1)).toBe(false);
    expect(dragCreateMoved(H(9), H(9, 15), 15, 1)).toBe(true);
    // ohne Raster: 8 px bei 1 px/min = 8 min
    expect(dragCreateMoved(H(9), H(9, 7), 0, 1)).toBe(false);
    expect(dragCreateMoved(H(9), H(9, 8), 0, 1)).toBe(true);
    expect(DRAG_CREATE_MIN_PX).toBe(8);
  });

  it('pressTravelled: ab der Tipp-Grenze (Kreis um den Druckpunkt) ist es kein Klick mehr', () => {
    expect(pressTravelled(0, 0, 10)).toBe(false);
    expect(pressTravelled(9, 0, 10)).toBe(false);
    expect(pressTravelled(6, 7, 10)).toBe(false);
    expect(pressTravelled(10, 0, 10)).toBe(true);
    expect(pressTravelled(-6, -8, 10)).toBe(true);
    expect(pressTravelled(810, 60, 10)).toBe(true);
    expect(pressTravelled(0, -70, 10)).toBe(true);
  });

  it('sectionMinuteAtY/sectionYAtMinute: linear im Band, geklemmt, gegenseitig umkehrbar', () => {
    expect(sectionMinuteAtY(100, 100, 200, H(8), H(12))).toBe(H(8));
    expect(sectionMinuteAtY(200, 100, 200, H(8), H(12))).toBe(H(10));
    expect(sectionMinuteAtY(500, 100, 200, H(8), H(12))).toBe(H(12));
    expect(sectionMinuteAtY(20, 100, 200, H(8), H(12))).toBe(H(8));
    expect(sectionMinuteAtY(150, 100, 0, H(8), H(12))).toBe(H(8));
    expect(sectionYAtMinute(H(9), 100, 200, H(8), H(12))).toBe(150);
    expect(sectionYAtMinute(H(7), 100, 200, H(8), H(12))).toBe(100);
    expect(sectionYAtMinute(H(9), 100, 200, H(8), H(8))).toBe(100);
    for (let y = 100; y <= 300; y += 13) expect(sectionYAtMinute(sectionMinuteAtY(y, 100, 200, H(8), H(12)), 100, 200, H(8), H(12))).toBeCloseTo(y, 6);
  });
});

describe('calendarTarget – Ablage, Ganztägig, Stundenraster', () => {
  it('Ablage über die volle Breite, Ganztägig und Raster nur über einer Tagesspalte', () => {
    expect(calendarTarget(hours, 10, 70, 70, 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_TRAY, day: -1, section: -1, startMin: -1 });
    expect(calendarTarget(hours, 310, 180, 170, 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_ALL_DAY, day: 2, section: -1, startMin: -1 });
    expect(calendarTarget(hours, 30, 180, 170, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE);
    expect(calendarTarget(hours, 310, 130, 120, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE); // Datumsleiste
    expect(calendarTarget(hours, 310, 900, 890, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE);
  });

  it('Ablage als Seitenleiste links (breiter Bildschirm): nur über ihrer Breite, mit Hysterese beim Verlassen', () => {
    // Seitenleiste x 0–280, y 40–900; das Raster beginnt rechts davon
    const side: CalendarHitGeometry = { ...hours, trayTop: 40, trayHeight: 860, trayLeft: 0, trayWidth: 280, gridLeft: 340 };
    expect(calendarTarget(side, 100, 500, 490, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_TRAY);
    expect(calendarTarget(side, 300, 500, 490, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE); // Zeitachse
    expect(calendarTarget(side, 400, 500, 490, 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_TIME); // Raster, nicht Ablage
    const inTray = calendarTarget(side, 270, 500, 490, 0, NO_CALENDAR_TARGET, 8, 4);
    expect(calendarTarget(side, 286, 500, 490, 0, inTray, 8, 4).kind).toBe(CAL_TRAY); // 6 px hinter der Kante: hält
    expect(calendarTarget(side, 289, 500, 490, 0, inTray, 8, 4).kind).toBe(CAL_NONE);
  });

  it('Uhrzeit aus der Box-Oberkante plus Scroll, auf 15 min gerastet', () => {
    const boxTop = 200 + 540 * PPM; // 09:00
    expect(calendarTarget(hours, 310, boxTop + 10, boxTop, 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_TIME, day: 2, section: -1, startMin: 540 });
    const scrolled = calendarTarget(hours, 310, boxTop + 10, boxTop, 300, NO_CALENDAR_TARGET, 8, 4);
    expect(scrolled.startMin).toBe(825); // (576 + 300) / (64/60) = 821,25 → 825
  });

  it('Klemme am Tagesende: 60 min Dauer → spätestens 22:45', () => {
    const t = calendarTarget(hours, 310, 790, 790, 1000, NO_CALENDAR_TARGET, 8, 4);
    expect(t).toEqual({ kind: CAL_TIME, day: 2, section: -1, startMin: 22 * 60 + 45 });
  });

  it('Gebietsgrenze Ganztägig ↔ Raster mit Hysterese', () => {
    const allDay: CalendarTarget = { kind: CAL_ALL_DAY, day: 2, section: -1, startMin: -1 };
    expect(calendarTarget(hours, 310, 207, 207, 0, allDay, 8, 4).kind).toBe(CAL_ALL_DAY);
    expect(calendarTarget(hours, 310, 208.5, 208.5, 0, allDay, 8, 4).kind).toBe(CAL_TIME);
    const time: CalendarTarget = { kind: CAL_TIME, day: 2, section: -1, startMin: 0 };
    expect(calendarTarget(hours, 310, 193, 193, 0, time, 8, 4).kind).toBe(CAL_TIME);
    expect(calendarTarget(hours, 310, 191, 191, 0, time, 8, 4).kind).toBe(CAL_ALL_DAY);
  });

  it('Zittern ±3 px an Tages- und Gebietsgrenze → 0 Zielwechsel', () => {
    const start = calendarTarget(hours, 357, 205, 205, 0, NO_CALENDAR_TARGET, 8, 4);
    expect(start.kind).toBe(CAL_TIME);
    expect(start.day).toBe(2);
    const r = play(
      hours,
      [
        [360, 202, 205],
        [363, 198, 205],
        [358, 203, 205],
        [362, 197, 205],
      ],
      start,
    );
    expect(r.changes).toBe(0);
  });

  it('Tageswechsel am Raster sofort nach 8 px (Nachbarspalte sofort Ziel)', () => {
    const t = calendarTarget(hours, 368.5, 500, 500, 0, { kind: CAL_TIME, day: 2, section: -1, startMin: 300 }, 8, 4);
    expect(t.day).toBe(3);
  });
});

describe('calendarTarget – Zeitbänder', () => {
  const y = (local: number) => 200 + local; // scrollY 0

  it('Treffer im Band', () => {
    expect(calendarTarget(bands, 310, y(100), y(100), 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_RANGE, day: 2, section: 0, startMin: -1 });
    expect(calendarTarget(bands, 310, y(650), y(650), 0, NO_CALENDAR_TARGET, 8, 4).section).toBe(2);
  });

  it('Lücke ist neutral: nächstes Band, Grenze Lückenmitte (286) + 8 px', () => {
    expect(calendarTarget(bands, 310, y(285), y(285), 0, NO_CALENDAR_TARGET, 8, 4).section).toBe(0);
    expect(calendarTarget(bands, 310, y(286), y(286), 0, NO_CALENDAR_TARGET, 8, 4).section).toBe(1);
    const in0: CalendarTarget = { kind: CAL_RANGE, day: 2, section: 0, startMin: -1 };
    expect(calendarTarget(bands, 310, y(294), y(294), 0, in0, 8, 4).section).toBe(0);
    expect(calendarTarget(bands, 310, y(294.5), y(294.5), 0, in0, 8, 4).section).toBe(1);
    // nie eine Uhrzeit im Zeitband-Modus (kein Stundenraster, Drop = placeInTimeRange)
    for (let local = 0; local <= 1000; local += 3) {
      expect(calendarTarget(bands, 310, y(local), y(local), 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_RANGE);
    }
  });

  it('R13-KD6B-B4: over an open section card the target is that section, not the band beneath; other days and below the card unchanged', () => {
    // day 2: section 0 open, its card 420 px tall from its top 16 → over band 1 down to 436
    const open: CalendarHitGeometry = { ...bands, openSections: [-1, -1, 0, -1, -1, -1, -1], openHeights: [0, 0, 420, 0, 0, 0, 0] };
    expect(openSectionAt(open, 2, 400, 3)).toBe(0);
    expect(openSectionAt(open, 2, 436, 3)).toBe(-1);
    expect(openSectionAt(open, 1, 400, 3)).toBe(-1);
    expect(calendarTarget(open, 310, y(400), y(400), 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_RANGE, day: 2, section: 0, startMin: -1 });
    // held against the previous section's hysteresis too: the card wins
    const in1: CalendarTarget = { kind: CAL_RANGE, day: 2, section: 1, startMin: -1 };
    expect(calendarTarget(open, 310, y(330), y(330), 0, in1, 8, 4).section).toBe(0);
    expect(calendarTarget(open, 310, y(450), y(450), 0, NO_CALENDAR_TARGET, 8, 4).section).toBe(1);
    expect(calendarTarget(open, 210, y(400), y(400), 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_RANGE, day: 1, section: 1, startMin: -1 });
    // a stale index (fewer sections) or a short table: no card
    expect(openSectionAt({ ...open, openSections: [-1, -1, 5] }, 2, 400, 3)).toBe(-1);
    expect(openSectionAt({ ...open, openHeights: [0] }, 2, 400, 3)).toBe(-1);
  });

  it('ober- und unterhalb aller Bänder: nächstes Band', () => {
    expect(calendarTarget(bands, 310, y(5), y(5), 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_RANGE, day: 2, section: 0, startMin: -1 });
    expect(calendarTarget(bands, 310, y(850), y(850), 0, NO_CALENDAR_TARGET, 8, 4)).toEqual({ kind: CAL_RANGE, day: 2, section: 2, startMin: -1 });
  });

  it('veraltete Abschnittsliste: sectionCount begrenzt; ohne Bänder kein Ziel', () => {
    expect(calendarTarget({ ...bands, sectionCount: 2 }, 310, y(650), y(650), 0, NO_CALENDAR_TARGET, 8, 4).section).toBe(1);
    expect(calendarTarget({ ...bands, sectionCount: 0 }, 310, y(100), y(100), 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE);
    // noch nicht gemessene Bänder (Höhe 0) sind kein Ziel
    const unmeasured = { ...bands, sectionHeights: [0, 0, 0] };
    expect(calendarTarget(unmeasured, 310, y(100), y(100), 0, NO_CALENDAR_TARGET, 8, 4).kind).toBe(CAL_NONE);
  });

  it('Zittern ±3 px an einer Bandgrenze → 0 Zielwechsel', () => {
    const start = calendarTarget(bands, 310, y(283), y(283), 0, NO_CALENDAR_TARGET, 8, 4);
    const r = play(
      bands,
      [
        [310, y(286)],
        [310, y(289)],
        [310, y(284)],
        [310, y(288)],
        [310, y(283)],
      ],
      start,
    );
    expect(r.changes).toBe(0);
    expect(r.last.section).toBe(0);
  });
});

describe('calendarSnapTop/calendarSnapHeight – Snap-Geist im Tageskörper', () => {
  it('Band: Oberkante und Höhe des Bands (Inhaltskoordinaten)', () => {
    const t = calendarTarget(bands, 310, 200 + 286, 200 + 286, 0, NO_CALENDAR_TARGET, 8, 4);
    expect(t.section).toBe(1);
    expect(calendarSnapTop(bands, t)).toBe(300);
    expect(calendarSnapHeight(bands, t)).toBe(256);
  });

  it('Stundenraster: startMin · pxPerMin und Dauer · pxPerMin', () => {
    const boxTop = 200 + 540 * PPM; // 09:00
    const t = calendarTarget(hours, 310, boxTop + 10, boxTop, 0, NO_CALENDAR_TARGET, 8, 4);
    expect(calendarSnapTop(hours, t)).toBeCloseTo(576, 9);
    expect(calendarSnapHeight(hours, t)).toBeCloseTo(64, 9);
  });

  it('Ablage, Ganztägig, kein Ziel und veraltetes Band → −1 / 0', () => {
    for (const t of [NO_CALENDAR_TARGET, { kind: CAL_TRAY, day: -1, section: -1, startMin: -1 }, { kind: CAL_ALL_DAY, day: 2, section: -1, startMin: -1 }]) {
      expect(calendarSnapTop(hours, t)).toBe(-1);
      expect(calendarSnapHeight(hours, t)).toBe(0);
    }
    const stale: CalendarTarget = { kind: CAL_RANGE, day: 2, section: 5, startMin: -1 };
    expect(calendarSnapTop(bands, stale)).toBe(-1);
    expect(calendarSnapHeight(bands, stale)).toBe(0);
  });

  it('R13-KD2-B3: a clock time that starts a joint (jointStarts) stands jointPx lower and that much shorter – as the block will', () => {
    const g: CalendarHitGeometry = { ...hours, jointStarts: [2 * 1440 + 600, 3 * 1440 + 540], jointPx: 2 };
    const at10 = { kind: CAL_TIME, day: 2, section: -1, startMin: 600 };
    expect(calendarSnapTop(g, at10)).toBeCloseTo(600 * PPM + 2, 9);
    expect(calendarSnapHeight(g, at10)).toBeCloseTo(g.durationMin * PPM - 2, 9);
    expect(snapJoint(g, at10)).toBe(2);
    // the same minute on another day, another minute on that day, no table, a range target: no joint
    for (const t of [{ ...at10, day: 3 }, { ...at10, startMin: 615 }]) {
      expect(snapJoint(g, t)).toBe(0);
      expect(calendarSnapTop(g, t)).toBeCloseTo(t.startMin * PPM, 9);
    }
    expect(snapJoint(hours, at10)).toBe(0);
    expect(snapJoint(g, { kind: CAL_RANGE, day: 2, section: 0, startMin: 600 })).toBe(0);
  });
});

describe('calendarDock – landing place of a time-range target (r12fs/fs3 Anf. 2)', () => {
  // 7 days × 3 bands, flat by day · 3 + band: day d, band b → top 1000·d + 100·b, left 4, width 92, height 26 (band 2 empty: 0)
  const size = 7 * 3;
  const docked: CalendarHitGeometry = {
    ...bands,
    dockTops: Array.from({ length: size }, (_, k) => 1000 * Math.floor(k / 3) + 100 * (k % 3)),
    dockLefts: Array.from({ length: size }, () => 4),
    dockWidths: Array.from({ length: size }, () => 92),
    dockHeights: Array.from({ length: size }, (_, k) => (k % 3 === 2 ? 0 : 26)),
  };

  it('a time-range target gets the rectangle published for its day and band', () => {
    const t = calendarTarget(docked, 310, 200 + 286, 200 + 286, 0, NO_CALENDAR_TARGET, 8, 4);
    expect(t).toEqual({ kind: CAL_RANGE, day: 2, section: 1, startMin: -1 });
    expect(calendarDock(docked, t)).toEqual({ top: 2100, left: 4, width: 92, height: 26, split: 0, over: 0 });
    expect(calendarDock(docked, { kind: CAL_RANGE, day: 6, section: 0, startMin: -1 })).toEqual({ top: 6000, left: 4, width: 92, height: 26, split: 0, over: 0 });
  });

  it('the split preview (rangeDockRect split): 1 where the table says so, 0 without a table or beyond it', () => {
    const split = { ...docked, dockSplits: Array.from({ length: size }, (_, k) => (k === 2 * 3 + 1 ? 1 : 0)) };
    expect(calendarDock(split, { kind: CAL_RANGE, day: 2, section: 1, startMin: -1 })?.split).toBe(1);
    expect(calendarDock(split, { kind: CAL_RANGE, day: 2, section: 0, startMin: -1 })?.split).toBe(0);
    expect(calendarDock({ ...docked, dockSplits: [1] }, { kind: CAL_RANGE, day: 2, section: 1, startMin: -1 })?.split).toBe(0);
  });

  it('no place: other targets, a place of height 0, a stale day or band, no or a short table', () => {
    for (const t of [NO_CALENDAR_TARGET, { kind: CAL_TRAY, day: -1, section: -1, startMin: -1 }, { kind: CAL_ALL_DAY, day: 2, section: -1, startMin: -1 }, { kind: CAL_TIME, day: 2, section: -1, startMin: 540 }]) {
      expect(calendarDock(docked, t)).toBeNull();
    }
    expect(calendarDock(docked, { kind: CAL_RANGE, day: 2, section: 2, startMin: -1 })).toBeNull();
    expect(calendarDock(docked, { kind: CAL_RANGE, day: 7, section: 0, startMin: -1 })).toBeNull();
    expect(calendarDock(docked, { kind: CAL_RANGE, day: 1, section: 3, startMin: -1 })).toBeNull();
    expect(calendarDock(bands, { kind: CAL_RANGE, day: 1, section: 1, startMin: -1 })).toBeNull();
    expect(calendarDock({ ...docked, dockHeights: [26, 26] }, { kind: CAL_RANGE, day: 1, section: 1, startMin: -1 })).toBeNull();
  });
});

describe('Rand-Verweilen am Tagesraster', () => {
  it('Zonen links/rechts: innen 24 px, außen 60 px, nur über Ganztägig und Tageskörper', () => {
    expect(calendarEdgeSide(70, 300, hours, 24, 60)).toBe(-1);
    expect(calendarEdgeSide(10, 300, hours, 24, 60)).toBe(-1); // über der Zeitachse
    expect(calendarEdgeSide(-10, 300, hours, 24, 60)).toBe(0);
    expect(calendarEdgeSide(750, 300, hours, 24, 60)).toBe(1);
    expect(calendarEdgeSide(800, 300, hours, 24, 60)).toBe(1);
    expect(calendarEdgeSide(830, 300, hours, 24, 60)).toBe(0);
    expect(calendarEdgeSide(400, 300, hours, 24, 60)).toBe(0);
    expect(calendarEdgeSide(70, 170, hours, 24, 60)).toBe(-1); // Ganztägig-Zeile
    expect(calendarEdgeSide(70, 70, hours, 24, 60)).toBe(0); // Ablage
    expect(calendarEdgeSide(70, 900, hours, 24, 60)).toBe(0);
  });
  it('schmales Raster: überlappende Zonen → nähere Kante', () => {
    const narrow = { ...hours, dayCount: 1, columnWidth: 40 };
    // Raster 60–100: links bis 84, rechts ab 76 → Überlappung 76–84
    expect(calendarEdgeSide(78, 300, narrow, 24, 60)).toBe(-1);
    expect(calendarEdgeSide(82, 300, narrow, 24, 60)).toBe(1);
    expect(calendarEdgeSide(90, 300, narrow, 24, 60)).toBe(1);
    expect(calendarEdgeSide(70, 300, { ...hours, dayCount: 0 }, 24, 60)).toBe(0);
  });

  // Countdown wie am Handy: Zonen aus calendarEdgeSide, Zeitlogik aus edgeStep (60-Hz-Frames, Sperre 400 ms). r14-gf3 (N215-2):
  // one flip per visit of the edge, as on the phone (before: a second flip after another dwell while the pointer stayed)
  it('Rand-Verweilen: 350 ms → blättern, einmal je Besuch der Kante, Verlassen setzt zurück', () => {
    let state: EdgeState = { side: 0, enteredAt: -1, lockUntil: 0 };
    const flips: [number, number][] = [];
    let progress = 0;
    let maxProgress = 0;
    for (let t = 0; t <= 1500; t += 16) {
      const px = t < 100 ? 400 : t < 1200 ? 800 : 400; // Mitte → rechts hinter dem Raster → Mitte
      const step = edgeStep(state, calendarEdgeSide(px, 300, hours, 24, 60), t, EDGE.dwellMs, 400);
      state = step.state;
      progress = step.progress;
      maxProgress = Math.max(maxProgress, progress);
      if (step.flip !== 0) flips.push([t, step.flip]);
    }
    expect(flips).toEqual([[464, 1]]);
    // the indicator filled up to the flip and stood empty while the pointer stayed
    expect(maxProgress).toBeGreaterThan(0.9);
    expect(maxProgress).toBeLessThan(1);
    expect(progress).toBe(0);
    expect(state.side).toBe(0);
  });

  it('Ablage-Chip am linken Rand blättert nicht (Zone nur über Ganztägig und Tageskörper)', () => {
    let state: EdgeState = { side: 0, enteredAt: -1, lockUntil: 0 };
    for (let t = 0; t <= 1000; t += 16) {
      const step = edgeStep(state, calendarEdgeSide(20, 70, hours, 24, 60), t, EDGE.dwellMs, 400);
      state = step.state;
      expect(step.flip).toBe(0);
    }
  });
});

// r13-kf2 (Anf. 5, KF-E5 A): the hour grid has no range zones any more (r13-kd8 removed) – with the ranges in the geometry
// (sectionCount 3, as the calendar publishes them in the hour view too) every point of the grid is a clock time.
describe('hour grid without range targets (r13-kf2)', () => {
  const g: CalendarHitGeometry = { ...hours, sectionCount: 3, sectionTops: [0, 300, 600], sectionHeights: [240, 240, 240] };
  const colX = (day: number, x: number) => g.gridLeft + day * g.columnWidth + x;
  const winY = (contentY: number, scroll = 0) => g.gridTop + contentY - scroll;

  it('at the start of a range, in its middle and beside it: the clock time, never the range', () => {
    for (const contentY of [8 * 60 * PPM, 8 * 60 * PPM + 10, 10 * 60 * PPM, 13 * 60 * PPM + 5]) {
      for (const x of [4, 20, 80]) {
        const y = winY(contentY, 300);
        expect(calendarTarget(g, colX(2, x), y, y, 300, NO_CALENDAR_TARGET, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TIME);
      }
    }
  });

  it('a range target from before (a stale target) does not hold in the hour grid: the next frame is the clock time', () => {
    const prev: CalendarTarget = { kind: CAL_RANGE, day: 2, section: 0, startMin: -1 };
    const y = winY(9 * 60 * PPM);
    expect(calendarTarget(g, colX(2, 20), y, y, 0, prev, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TIME);
  });
});

// r14-ka2 (E15, Frage 3): the open drawer over the grid is the tray; beneath it nothing else is a target
describe('inDrawer – the open drawer is the tray', () => {
  // the drawer 0–248 from y 100 to 800; the handle (trayTop …) is the head 40–100 over the whole width
  const drawer: CalendarHitGeometry = { ...hours, trayLeft: 0, trayWidth: 1000, drawerShown: 1, drawerTop: 100, drawerHeight: 700, drawerLeft: 0, drawerWidth: 248 };

  it('over the open drawer the target is the tray, not the day beneath it', () => {
    expect(inDrawer(drawer, 120, 400)).toBe(true);
    expect(calendarTarget(drawer, 120, 400, 400, 0, NO_CALENDAR_TARGET, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TRAY);
    // beside it the grid
    expect(inDrawer(drawer, 300, 400)).toBe(false);
    expect(calendarTarget(drawer, 300, 400, 400, 0, NO_CALENDAR_TARGET, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TIME);
  });

  it('a closed drawer is no target: the day beneath it is; the handle stays the tray', () => {
    const closed = { ...drawer, drawerShown: 0 };
    expect(inDrawer(closed, 120, 400)).toBe(false);
    expect(calendarTarget(closed, 120, 400, 400, 0, NO_CALENDAR_TARGET, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TIME);
    expect(calendarTarget(closed, 500, 60, 60, 0, NO_CALENDAR_TARGET, HYSTERESIS_PX, INSERT_DEADZONE_PX).kind).toBe(CAL_TRAY);
    expect(inDrawer(hours, 10, 10)).toBe(false);
  });

  // Nachbesserung r14-ka2 (R14-KA2-B6 g; Abnahme (g) „Heben schließt sie“): the controller's rule – a lift lets the drawer go once
  // the pointer leaves it or draws 32 px sideways; up and down inside it the chip sorts there
  it('drawerLetsGo: out of the drawer or 32 px sideways it lets the item go; up and down inside it keeps it; a closed drawer never', () => {
    const away = 32;
    // pressed at x 120 in the drawer
    expect(drawerLetsGo(drawer, 120, 600, 120, away), 'straight down inside: it sorts there').toBe(false);
    expect(drawerLetsGo(drawer, 150, 300, 120, away), '30 px sideways: still inside').toBe(false);
    expect(drawerLetsGo(drawer, 153, 300, 120, away), '33 px sideways (towards a day under it): away').toBe(true);
    expect(drawerLetsGo(drawer, 260, 400, 240, away), 'over its right edge: away').toBe(true);
    expect(drawerLetsGo(drawer, 120, 820, 120, away), 'below it: away').toBe(true);
    expect(drawerLetsGo({ ...drawer, drawerShown: 0 }, 600, 400, 120, away), 'no open drawer: nothing to let go').toBe(false);
  });
});
