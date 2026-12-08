import { describe, expect, it } from 'vitest';

import type { TimeRange } from '@/core/domain/types';
import {
  boundaryZones,
  durationText,
  hoursInside,
  layoutTimeRanges,
  minuteToY,
  RANGE_LABEL_AIR,
  RANGE_SCALE_FLOOR,
  RANGE_STRIP,
  rangeLabelMinHeight,
  rangeStripWidth,
  sectionIndexForMinute,
  yToMinute,
} from '@/core/layout/timeRangeLayout';

// r14-ka1 (E12, Robin N215, N224, N235 Ansatz A R2; L-78): the strip replaces the axis by the longest name (axisWidthFor, 88 to 160 px)
describe('rangeStripWidth (E12)', () => {
  it('is 44 px at the touch and 36 px with a mouse, whatever the names', () => {
    expect(rangeStripWidth(true)).toBe(44);
    expect(rangeStripWidth(false)).toBe(36);
    expect(RANGE_STRIP).toEqual({ touch: 44, mouse: 36 });
  });
});

describe('least height of a band from its turned label (requirement 3)', () => {
  it('is the label and 16 px, never below the 64 px of a band', () => {
    expect(RANGE_LABEL_AIR).toBe(16);
    expect(rangeLabelMinHeight(70.2)).toBe(71 + 16);
    expect(rangeLabelMinHeight(30)).toBe(64);
    expect(rangeLabelMinHeight(0)).toBe(64);
  });
  it('lays a band at least that high, the others share the rest (fit first)', () => {
    const mins = new Map([['k', rangeLabelMinHeight(90)]]);
    const l = layoutTimeRanges([...ranges, short], 560, mins);
    const k = l.sections.find((s) => s.id === 'k')!;
    expect(k.height).toBe(106);
    // the whole still fits the body, and the long bands keep their proportions
    expect(l.totalHeight).toBeCloseTo(560, 5);
    const v = l.sections.find((s) => s.id === 'v')!;
    const n = l.sections.find((s) => s.id === 'n')!;
    expect(v.height).toBeCloseTo(n.height, 5);
    // without the map the short band keeps 64 px (unchanged)
    expect(layoutTimeRanges([...ranges, short], 560).sections.find((s) => s.id === 'k')!.height).toBe(64);
  });
});

const ranges: TimeRange[] = [
  { id: 'v', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'n', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 },
  { id: 'a', name: 'Abend', from: '18:00', to: '22:00', order: 2 },
];
const short: TimeRange = { id: 'k', name: 'Kurz', from: '12:15', to: '12:30', order: 3 };

describe('sectionIndexForMinute', () => {
  const { sections } = layoutTimeRanges(ranges, 600);
  it('findet den enthaltenden Abschnitt', () => {
    expect(sectionIndexForMinute(sections, 9 * 60)).toBe(0);
    expect(sectionIndexForMinute(sections, 16 * 60 + 59)).toBe(1);
  });
  it('ordnet Lücken und Ränder dem nächstliegenden Abschnitt zu (kein Element verschwindet)', () => {
    expect(sectionIndexForMinute(sections, 7 * 60 + 30)).toBe(0); // vor dem ersten
    expect(sectionIndexForMinute(sections, 12 * 60 + 20)).toBe(0); // Lücke, näher am Vormittag
    expect(sectionIndexForMinute(sections, 12 * 60 + 50)).toBe(1); // Lücke, näher am Nachmittag
    expect(sectionIndexForMinute(sections, 23 * 60)).toBe(2); // nach dem letzten
  });
  it('liefert −1 ohne Abschnitte', () => {
    expect(sectionIndexForMinute([], 600)).toBe(-1);
  });
});

describe('layoutTimeRanges', () => {
  it('hält Mindesthöhe und Lücken ein', () => {
    const l = layoutTimeRanges(ranges, 300);
    expect(l.sections.every((s) => s.height >= 64)).toBe(true);
    expect(l.gaps.length).toBe(2);
    expect(l.totalHeight).toBeGreaterThan(0);
  });
  it('ohne Zeitbereiche: keine Abschnitte, Höhe 0', () => {
    expect(layoutTimeRanges([], 600)).toEqual({ sections: [], gaps: [], totalHeight: 0, pxPerMin: 0, scale: { from: [], to: [], top: [], height: [] } });
  });
  it('sortiert nach Beginn, unabhängig von der Eingabereihenfolge', () => {
    const l = layoutTimeRanges([...ranges].reverse(), 600);
    expect(l.sections.map((s) => s.id)).toEqual(['v', 'n', 'a']);
    expect(l.sections.map((s) => [s.fromMin, s.toMin])).toEqual([
      [480, 720],
      [780, 1020],
      [1080, 1320],
    ]);
  });
});

describe('layoutTimeRanges – fit first (r13-kd1, KV-08, CAL-18)', () => {
  it('without short ranges one scale for all: body height / span, exactly filled', () => {
    const l = layoutTimeRanges(ranges, 560);
    expect(l.pxPerMin).toBeCloseTo(560 / 840, 9);
    expect(l.totalHeight).toBeCloseTo(560, 6);
    expect(l.sections.map((s) => Math.round(s.height))).toEqual([160, 160, 160]);
  });

  it('a 15-min range: 64 px for itself only, the other bands share the rest in proportion, the whole fits the body', () => {
    const l = layoutTimeRanges([...ranges, short], 560);
    expect(l.totalHeight).toBeCloseTo(560, 6); // no scrolling
    const k = l.sections.find((s) => s.id === 'k')!;
    expect(k.height).toBe(64);
    // the rest: 560 − 64 for 825 min (three 4-h bands, gaps 15, 30, 60) – every long band ± 1 px of its share
    const share = (560 - 64) / (3 * 240 + 15 + 30 + 60);
    for (const id of ['v', 'n', 'a']) expect(Math.abs(l.sections.find((s) => s.id === id)!.height - 240 * share)).toBeLessThanOrEqual(1);
    // before (one scale from the shortest band): 64 / 15 px per minute, about 3600 px – CAL-18
    expect(l.totalHeight).toBeLessThan(((64 / 15) * 840) / 6);
  });

  it('gaps keep 8 px, short gaps too', () => {
    const l = layoutTimeRanges([{ id: 'x', name: 'x', from: '08:00', to: '12:00', order: 0 }, { id: 'y', name: 'y', from: '12:05', to: '20:00', order: 1 }], 400);
    expect(l.gaps[0].height).toBe(8);
    expect(l.totalHeight).toBeCloseTo(400, 6);
  });

  it('when even the minimum heights do not fit, the long bands keep the floor scale and the body scrolls', () => {
    const many: TimeRange[] = Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, name: `r${i}`, from: `${String(8 + i).padStart(2, '0')}:00`, to: `${String(8 + i).padStart(2, '0')}:15`, order: i }));
    many.push({ id: 'lang', name: 'lang', from: '16:00', to: '23:00', order: 9 });
    const l = layoutTimeRanges(many, 400);
    expect(l.pxPerMin).toBe(RANGE_SCALE_FLOOR);
    expect(l.sections.find((s) => s.id === 'lang')!.height).toBeCloseTo(420 * RANGE_SCALE_FLOOR, 6);
    expect(l.totalHeight).toBeGreaterThan(400);
  });
});

describe('minuteToY / yToMinute (the mapping, KV-08)', () => {
  const l = layoutTimeRanges([...ranges, short], 560);
  const { from, to, top, height } = l.scale;
  const y = (m: number) => minuteToY(m, from, to, top, height);
  const m = (px: number) => yToMinute(px, from, to, top, height);

  it('segments cover the span without holes: sections and gaps in time order', () => {
    expect(from[0]).toBe(480);
    expect(to[to.length - 1]).toBe(1320);
    for (let i = 1; i < from.length; i++) {
      expect(from[i]).toBe(to[i - 1]);
      expect(top[i]).toBeCloseTo(top[i - 1] + height[i - 1], 9);
    }
  });

  it('every band edge lies on its section top and bottom; inside a band linear with the band own scale', () => {
    for (const s of l.sections) {
      expect(y(s.fromMin)).toBeCloseTo(s.top, 9);
      expect(y(s.toMin)).toBeCloseTo(s.top + s.height, 9);
      expect(y((s.fromMin + s.toMin) / 2)).toBeCloseTo(s.top + s.height / 2, 9);
    }
  });

  it('inverse both ways and monotonic over the whole span and beyond', () => {
    let last = -Infinity;
    for (let min = 300; min <= 1439; min += 0.7) {
      const px = y(min);
      expect(px).toBeGreaterThan(last);
      last = px;
      expect(m(px)).toBeCloseTo(min, 6);
    }
  });

  it('before the first and after the last band: the scale of that band', () => {
    const v = l.sections[0];
    expect(y(420)).toBeCloseTo(v.top - 60 * (v.height / 240), 9);
    const a = l.sections[l.sections.length - 1];
    expect(y(1380)).toBeCloseTo(a.top + a.height + 60 * (a.height / 240), 9);
  });

  it('no segments: 0', () => {
    expect(minuteToY(600, [], [], [], [])).toBe(0);
    expect(yToMinute(100, [], [], [], [])).toBe(0);
  });
});

describe('boundaryZones (KV-06 (3): zones never overlap)', () => {
  const overlap = (z: { top: number; height: number }[]) => z.some((a, i) => i > 0 && z[i - 1].top + z[i - 1].height > a.top + 1e-9);
  const holds = (ys: number[], z: { top: number; height: number }[]) => ys.every((y, i) => z[i].top <= y + 1e-9 && y <= z[i].top + z[i].height + 1e-9);

  it('far apart: centred on the line, full height', () => {
    expect(boundaryZones([100, 300], 44)).toEqual([
      { top: 78, height: 44 },
      { top: 278, height: 44 },
    ]);
  });

  it('gap 0 (a divider) is one line with one zone; mouse 10 px at gaps 0 and 10 px never overlap', () => {
    expect(boundaryZones([200], 10)).toEqual([{ top: 195, height: 10 }]);
    for (const gap of [0, 1, 8, 10, 12]) {
      const ys = gap === 0 ? [100, 200, 400] : [100, 200, 200 + gap, 400];
      const z = boundaryZones(ys, 10);
      expect(overlap(z)).toBe(false);
      expect(holds(ys, z)).toBe(true);
    }
  });

  it('touch 44 px at gaps 0, 8 and 20 px: every zone ≥ 44 px, split in the gap, reaching into its own band', () => {
    for (const gap of [0, 8, 20]) {
      const ys = gap === 0 ? [50, 210, 370] : [50, 210, 210 + gap, 370 + gap];
      const z = boundaryZones(ys, 44);
      expect(overlap(z)).toBe(false);
      expect(holds(ys, z)).toBe(true);
      for (const zone of z) expect(zone.height).toBeGreaterThanOrEqual(44 - 1e-9);
      if (gap > 0) {
        expect(z[1].top + z[1].height).toBeCloseTo(210 + gap / 2, 9); // end of the upper band: up to the gap's middle
        expect(z[2].top).toBeCloseTo(210 + gap / 2, 9); // start of the lower band: from the gap's middle
      }
    }
  });

  it('a 64-px band between two narrow gaps (touch): no overlap, every zone still holds its line', () => {
    const ys = [100, 108, 172, 180];
    const z = boundaryZones(ys, 44);
    expect(overlap(z)).toBe(false);
    expect(holds(ys, z)).toBe(true);
    // only 76 px between the outer lines for the two inner zones: they share them evenly instead of 32 / 44
    expect(z[1].height).toBeCloseTo(z[2].height, 4);
    expect(z[1].height).toBeGreaterThanOrEqual(37);
  });

  it('R13-KD1-B1: a 15-min band between a 10-px and a 20-px gap – every zone 44 px, the cuts move away from the short band', () => {
    // Vormittag ends at 0, „Kurz“ 10–74 (64 px), Nachmittagsschicht from 94: 94 px between the outer lines, 88 needed
    const ys = [0, 10, 74, 94];
    const z = boundaryZones(ys, 44);
    expect(overlap(z)).toBe(false);
    expect(holds(ys, z)).toBe(true);
    for (const zone of z) expect(zone.height).toBeGreaterThanOrEqual(44 - 1e-9);
    // every line stays at least 2 px inside its own zone
    ys.forEach((y, i) => {
      expect(y - z[i].top).toBeGreaterThanOrEqual(2 - 1e-9);
      expect(z[i].top + z[i].height - y).toBeGreaterThanOrEqual(2 - 1e-9);
    });
    // before (cut in the middle of each gap): 40.4 px each for the two zones of „Kurz“ – the review measured that on the iPad
  });

  it('the content bounds: the first and the last zone stay inside the axis and keep their full height', () => {
    const z = boundaryZones([4, 300, 596], 44, { lo: 0, hi: 600 });
    expect(z[0]).toEqual({ top: 0, height: 44 });
    expect(z[2]).toEqual({ top: 556, height: 44 });
    expect(z[1]).toEqual({ top: 278, height: 44 });
  });
});

describe('axis texts (V416, KV-08)', () => {
  it('durationText: minutes, whole hours, hours and minutes', () => {
    expect(durationText(15)).toBe('15 min');
    expect(durationText(60)).toBe('1 h');
    expect(durationText(240)).toBe('4 h');
    expect(durationText(150)).toBe('2 h 30');
    expect(durationText(65)).toBe('1 h 05');
  });

  it('hoursInside: the full hours strictly inside a band – a 4-h range shows four fields', () => {
    expect(hoursInside(480, 720)).toEqual([540, 600, 660]);
    expect(hoursInside(735, 750)).toEqual([]);
    expect(hoursInside(510, 630)).toEqual([540, 600]);
  });
});
