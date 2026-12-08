import { beforeEach, describe, expect, it, vi } from 'vitest';

import { todayLocal } from '../../src/core/domain/isoWeek';
import { CAL_ALL_DAY, CAL_NONE, CAL_RANGE, CAL_TIME, CAL_TRAY } from '../../src/core/physics/calendarHit';
import { analyzeFrames } from '../../src/dev/frameLogger';
import { coldStartReport, lastDbWrite, markColdStart, onDbWrite, recordDbWrite, resetPerfMarks } from '../../src/dev/perfMarks';
import type { ProbeExtension } from '../../src/dev/perfProbe';
import {
  analyzeDrag,
  buildExport,
  classifyGesture,
  COLD_START_LIMITS,
  coldStartFromMarks,
  coldStartRows,
  combineOk,
  DB_WRITE_START_WINDOW_MS,
  detectBudget,
  detectBuildKind,
  detectHz,
  deviceLabel,
  formatGroupLine,
  formatHudLine,
  formatLabel,
  formatRenders,
  GATE_A,
  PERF_EXPORT_FORMAT,
  gateCheck,
  gateOk,
  groupSamples,
  histogramRows,
  hudDetailRows,
  isPauseGap,
  legacyStats,
  matchDbWrite,
  PAUSE_GAP_MS,
  percentile,
  PERF_HUD_EMPTY,
  PERF_NO_RECORDING,
  perfFileName,
  recordingHolesNote,
  slug,
  summarize,
  trackDragEnd,
  trackNeighborMoved,
  trackTargetChange,
  workLimitMs,
  type PerfExportMeta,
  type PerfSampleV2,
  type ProbeRaw,
  type TargetTrack,
} from '../../src/dev/perfStats';

const F60 = 1000 / 60;
const F120 = 1000 / 120;

/** n gleiche Abstände */
function rep(dt: number, n: number): number[] {
  return Array.from({ length: n }, () => dt);
}

function raw(over: Partial<ProbeRaw> = {}): ProbeRaw {
  return {
    at: '2026-10-09T10:00:00.000Z',
    view: 'board',
    gesture: 2,
    frameDeltas: rep(F60, 60),
    workMs: [],
    workFrameMs: [],
    startFrameMs: -1,
    ghostFrameMs: -1,
    targetChanges: 0,
    targetToDeltaFrames: [],
    targetUnresolved: 0,
    overflow: 0,
    ...over,
  };
}

/** Altes HUD-Format aus src/dev/PerfHud.tsx – das Präfix muss byte-gleich bleiben (Playwright parst es). */
function oldPrefix(s: { frames: number; drops: number; dropRate: number; longestRun: number; p95: number; max: number }): string {
  return `Frames ${s.frames} · Drops ${s.drops} (${(s.dropRate * 100).toFixed(1)} %) · Folge ${s.longestRun} · p95 ${s.p95.toFixed(1)} ms · max ${s.max.toFixed(1)} ms`;
}

describe('percentile – Nearest-Rank', () => {
  it('p50/p95/p100 auf 1…100', () => {
    const xs = Array.from({ length: 100 }, (_, i) => 100 - i); // unsortiert
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile(xs, 100)).toBe(100);
    expect(percentile(xs, 0)).toBe(1);
  });
  it('kleine Mengen, Klemmen von p, leere Menge, NaN zählt nicht', () => {
    expect(percentile([3, 1, 2, 4], 50)).toBe(2); // untere Mitte
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([1, 2, 3], 150)).toBe(3);
    expect(percentile([1, 2, 3], -5)).toBe(1);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([Number.NaN, 5, Number.POSITIVE_INFINITY], 50)).toBe(5);
  });
  it('verändert die Eingabe nicht', () => {
    const xs = [3, 1, 2];
    percentile(xs, 50);
    expect(xs).toEqual([3, 1, 2]);
  });
});

describe('detectHz / detectBudget – Budget aus dem Median', () => {
  it('60, 90, 120 und 144 Hz', () => {
    expect(detectHz(rep(F60, 30))).toBe(60);
    expect(detectHz(rep(1000 / 90, 30))).toBe(90);
    expect(detectHz(rep(F120, 30))).toBe(120);
    expect(detectHz(rep(1000 / 144, 30))).toBe(144);
    expect(detectBudget(rep(F120, 30))).toBeCloseTo(8.333, 3); // iPhone Pro
    expect(detectBudget(rep(F60, 30))).toBeCloseTo(16.667, 3);
  });
  it('Zittern und einzelne Hänger verschieben den Median nicht', () => {
    const jitter = Array.from({ length: 40 }, (_, i) => F120 + (i % 2 === 0 ? 0.4 : -0.4));
    expect(detectHz([...jitter, 33.3, 16.7, 100])).toBe(120);
  });
  it('ohne gültige Abstände 60 Hz; 0, negative und NaN-Werte zählen nicht', () => {
    expect(detectHz([])).toBe(60);
    expect(detectHz([0, -3, Number.NaN])).toBe(60);
    expect(detectHz([0, 0, 0, F120, F120])).toBe(120);
  });
  it('Grenzfall: mehr als jeder zweite 120-Hz-Frame verpasst → als 60 Hz geschätzt', () => {
    expect(detectHz([...rep(16.7, 6), ...rep(F120, 4)])).toBe(60);
  });
});

describe('analyzeDrag – verpasste Frames je Abstand', () => {
  it('gleichmäßige 60 Hz → keine Drops', () => {
    const s = analyzeDrag(rep(16.7, 10));
    expect(s).toMatchObject({ frames: 10, missed: 0, dropRate: 0, longestRun: 0, hz: 60 });
    expect(s.histogram).toEqual([10, 0, 0, 0]);
  });
  it('[16,7 · 50 · 16,7] → 2 verpasst, Folge 2', () => {
    const s = analyzeDrag([16.7, 50, 16.7], F60);
    expect(s.missed).toBe(2);
    expect(s.longestRun).toBe(2);
    expect(s.dropRate).toBeCloseTo(2 / 5, 10);
    expect(s.histogram).toEqual([2, 0, 1, 0]);
  });
  it('ein 100-ms-Hänger bei 60 Hz = 5 verpasste Frames, Folge 5', () => {
    const s = analyzeDrag([...rep(F60, 20), 100, ...rep(F60, 20)]);
    expect(s.missed).toBe(5);
    expect(s.longestRun).toBe(5);
    expect(s.histogram).toEqual([40, 0, 0, 1]);
    expect(s.max).toBe(100);
  });
  it('120 Hz: ein einzelner 16,7-ms-Abstand ist ein Drop (das alte 16,7-ms-Budget sah ihn nicht)', () => {
    const s = analyzeDrag([...rep(F120, 30), 16.7, ...rep(F120, 30)]);
    expect(s.hz).toBe(120);
    expect(s.missed).toBe(1);
    expect(s.longestRun).toBe(1);
    expect(s.dropRate).toBeCloseTo(1 / 62, 10);
  });
  it('zwei getrennte 33-ms-Abstände ergeben Folge 1, nicht 2', () => {
    const s = analyzeDrag([F60, 33.3, F60, 33.3, F60]);
    expect(s.missed).toBe(2);
    expect(s.longestRun).toBe(1);
  });
  it('Rundung: 24,9 ms bei 60 Hz ist noch kein Drop, 25,1 ms schon', () => {
    expect(analyzeDrag([24.9], F60).missed).toBe(0);
    expect(analyzeDrag([25.1], F60).missed).toBe(1);
    expect(analyzeDrag([4], F60).missed).toBe(0); // kurzer Abstand: 1 VSync, nie negativ
  });
  it('festes Budget hat Vorrang; ungültiges Budget → Schätzung', () => {
    expect(analyzeDrag(rep(16.7, 10), F120).missed).toBe(10);
    expect(analyzeDrag(rep(16.7, 10), 0).hz).toBe(60);
    expect(analyzeDrag(rep(16.7, 10), Number.NaN).hz).toBe(60);
  });
  it('p50/p95/max der Abstände; leer → Nullen', () => {
    const xs = Array.from({ length: 20 }, (_, i) => 10 + i);
    const s = analyzeDrag(xs, F60);
    expect(s.p50).toBe(19);
    expect(s.p95).toBe(28);
    expect(s.max).toBe(29);
    expect(analyzeDrag([])).toMatchObject({ frames: 0, missed: 0, dropRate: 0, longestRun: 0, p50: 0, p95: 0, max: 0 });
  });
});

describe('classifyGesture / formatLabel – Gesten nach Plan §3.1', () => {
  it('Board: 1 Umsortieren, 2 Spaltenwechsel, 3 Wochenwechsel', () => {
    expect(classifyGesture('board', { weekChanged: false, columnChanged: false })).toBe(1);
    expect(classifyGesture('board', { weekChanged: false, columnChanged: true })).toBe(2);
    expect(classifyGesture('board', { weekChanged: true, columnChanged: true })).toBe(3);
  });
  it('Handy: 4 über die Kante, sonst 2/1', () => {
    expect(classifyGesture('mobile', { weekChanged: false, columnChanged: false, viaEdge: true })).toBe(4);
    expect(classifyGesture('mobile', { weekChanged: true, columnChanged: false })).toBe(4);
    expect(classifyGesture('mobile', { weekChanged: false, columnChanged: true })).toBe(2);
    expect(classifyGesture('mobile', { weekChanged: false, columnChanged: false })).toBe(1);
  });
  it('Kalender: 5 nur auf dem Uhrzeit-Raster', () => {
    expect(classifyGesture('calendar', { weekChanged: false, columnChanged: false, calendarKind: CAL_TIME })).toBe(5);
    expect(classifyGesture('calendar', { weekChanged: false, columnChanged: false, calendarKind: CAL_RANGE })).toBeNull();
    expect(classifyGesture('calendar', { weekChanged: false, columnChanged: false, calendarKind: CAL_TRAY })).toBeNull();
    expect(classifyGesture('calendar', { weekChanged: false, columnChanged: false })).toBeNull();
  });
  it('Beschriftung', () => {
    expect(formatLabel('board', 2)).toBe('board · Geste 2');
    expect(formatLabel('calendar', null)).toBe('calendar');
  });
  it('Kalender ohne Geste: Zielart beim Drop im Label (Gate A′ misst den Abschnitt-Drop getrennt)', () => {
    expect(formatLabel('calendar', null, CAL_RANGE)).toBe('calendar · Abschnitt');
    expect(formatLabel('calendar', null, CAL_ALL_DAY)).toBe('calendar · Ganztägig');
    expect(formatLabel('calendar', null, CAL_TRAY)).toBe('calendar · Ablage');
    expect(formatLabel('calendar', null, CAL_NONE)).toBe('calendar');
    expect(formatLabel('calendar', 5, CAL_TIME)).toBe('calendar · Geste 5');
    expect(formatLabel('board', null, CAL_RANGE)).toBe('board'); // Zielart zählt nur im Kalender
  });
});

describe('Zielwechsel → erste Nachbarbewegung (Plan §10.1 Zeile 4)', () => {
  function track(): TargetTrack {
    return { frameIdx: 0, targetChanges: 0, pendingTarget: -1, ttd: [], targetUnresolved: 0, overflow: 0 };
  }

  it('Wechsel zwischen zwei Frames, Feder im nächsten Frame → 1; Wechsel im Frame-Callback vor dem Mapper → 0', () => {
    const s = track();
    s.frameIdx = 5;
    trackTargetChange(s); // onUpdate nach Frame 5
    s.frameIdx = 6; // probeFrame in Frame 6, danach der Mapper der Card
    trackNeighborMoved(s, 100);
    expect(s.ttd).toEqual([1]);
    trackTargetChange(s); // Auto-Scroll-Frame 6, der Mapper läuft noch im selben Frame-Durchlauf
    trackNeighborMoved(s, 100);
    expect(s.ttd).toEqual([1, 0]);
    expect(s).toMatchObject({ targetChanges: 2, pendingTarget: -1, targetUnresolved: 0 });
  });

  it('der Abstand wird erst bei der Nachbarbewegung gemessen, nicht im Controller (sonst immer 0)', () => {
    const s = track();
    trackTargetChange(s);
    s.frameIdx = 3; // JS-Umweg: erst drei Frames später federt der erste Nachbar
    trackNeighborMoved(s, 100);
    expect(s.ttd).toEqual([3]);
    expect(gateCheck({ hz: 60, dropRate: 0, longestRun: 0, workP95: null, startLatencyMs: null, targetToDeltaFrames: 3, dbWriteMs: null, mountedViews: null, animatedViewsMax: null }).neighbors).toBe(false);
  });

  it('mehrere Wechsel im selben Frame teilen sich die Messung; weitere Federn lösen nichts mehr auf', () => {
    const s = track();
    trackTargetChange(s);
    trackTargetChange(s);
    s.frameIdx = 1;
    trackNeighborMoved(s, 100);
    trackNeighborMoved(s, 100);
    expect(s.ttd).toEqual([1]);
    expect(s.targetChanges).toBe(2);
  });

  it('Wechsel ohne Nachbarbewegung: beim nächsten Wechsel bzw. am Drag-Ende offen gezählt, nicht als lange Latenz', () => {
    const s = track();
    trackTargetChange(s); // Frame 0, nichts bewegt sich
    s.frameIdx = 30;
    trackTargetChange(s); // überholt den offenen Wechsel
    s.frameIdx = 31;
    trackNeighborMoved(s, 100);
    expect(s.ttd).toEqual([1]);
    expect(s.targetUnresolved).toBe(1);
    trackTargetChange(s);
    trackDragEnd(s);
    expect(s).toMatchObject({ targetUnresolved: 2, pendingTarget: -1 });
    trackDragEnd(s); // zweimal schadet nicht
    expect(s.targetUnresolved).toBe(2);
  });

  it('ohne offenen Wechsel zählt eine Feder nicht; voller Puffer zählt Überlauf', () => {
    const s = track();
    trackNeighborMoved(s, 1);
    expect(s.ttd).toEqual([]);
    trackTargetChange(s);
    trackNeighborMoved(s, 1);
    trackTargetChange(s);
    trackNeighborMoved(s, 1);
    expect(s).toMatchObject({ ttd: [0], overflow: 1, pendingTarget: -1 });
  });
});

describe('DB-Schreibzeit dem Drop mit Commit zuordnen', () => {
  it('Schreibzugriff kurz nach dem Einsammeln gehört zum Drop', () => {
    expect(matchDbWrite([{ at: 1000 }], 7.5, 1012)).toBe(0); // Beginn 1004,5
    expect(matchDbWrite([{ at: 1000 }], 7.4, 1007)).toBe(0); // Beginn 999,6: Uhren-Spiel
  });
  it('vor dem Einsammeln begonnen oder zu spät begonnen → keine Zuordnung (Inspector, Undo)', () => {
    expect(matchDbWrite([{ at: 1000 }], 5, 990)).toBe(-1);
    expect(matchDbWrite([{ at: 1000 }], 5, 1000 + DB_WRITE_START_WINDOW_MS + 10)).toBe(-1);
    expect(matchDbWrite([], 5, 1010)).toBe(-1);
    expect(matchDbWrite([{ at: 1000 }], Number.NaN, 1010)).toBe(-1);
  });
  it('jüngste passende Erwartung: Drop ohne Schreibzugriff davor stiehlt nichts', () => {
    // Drop A (no-op, schreibt nicht) bei 1000, Drop B bei 1600, B schreibt ab 1605
    expect(matchDbWrite([{ at: 1000 }, { at: 1600 }], 8, 1613)).toBe(1);
  });
  it('langsamer Schreibzugriff nach dem nächsten Drop bleibt beim eigenen Drop', () => {
    // A eingesammelt bei 1000, schreibt ab 1004 für 1,5 s; B wird bei 2000 eingesammelt; A endet bei 2504
    expect(matchDbWrite([{ at: 1000 }, { at: 2000 }], 1500, 2504)).toBe(0);
  });
});

describe('summarize – Rohdaten → PerfSampleV2', () => {
  it('Frames, Geste, Beschriftung, Budget', () => {
    const s = summarize(raw({ frameDeltas: [...rep(F60, 58), 50, Number.NaN, 0] }));
    expect(s).toMatchObject({ version: 2, view: 'board', gesture: 2, label: 'board · Geste 2', frames: 59, missed: 2, longestRun: 2, hz: 60, overflow: 0 });
    expect(s.at).toBe('2026-10-09T10:00:00.000Z');
  });
  it('unbekannte Geste → null', () => {
    expect(summarize(raw({ gesture: 0 })).gesture).toBeNull();
    expect(summarize(raw({ gesture: 7 })).label).toBe('board');
  });
  it('Zielart beim Drop: Kalender-Abschnitt eigene Beschriftung; −1/fehlend → null', () => {
    expect(summarize(raw({ view: 'calendar', gesture: 0, dropKind: CAL_RANGE }))).toMatchObject({ label: 'calendar · Abschnitt', dropKind: CAL_RANGE, gesture: null });
    expect(summarize(raw({ view: 'calendar', gesture: 5, dropKind: CAL_TIME })).label).toBe('calendar · Geste 5');
    expect(summarize(raw({ dropKind: -1 })).dropKind).toBeNull();
    expect(summarize(raw()).dropKind).toBeNull();
  });
  it('Worklet-Zeit je Frame hat Vorrang vor der Zeit je Aufruf', () => {
    const s = summarize(raw({ workMs: [0.5, 0.7, 0.4, 3], workFrameMs: [1.2, 0.4, 3] }));
    expect(s).toMatchObject({ workBasis: 'frame', workEvents: 4, workP50: 1.2, workP95: 3, workMax: 3 });
    const e = summarize(raw({ workMs: [0.5, 0.7, -1, Number.NaN] }));
    expect(e).toMatchObject({ workBasis: 'event', workEvents: 2, workP50: 0.5, workMax: 0.7 });
    expect(summarize(raw())).toMatchObject({ workBasis: null, workP50: null, workP95: null, workMax: null, workEvents: 0 });
  });
  it('Start-Latenz: Ghost-Frame vor erstem Frame; −1 = nicht gemessen', () => {
    expect(summarize(raw({ startFrameMs: 12, ghostFrameMs: 48 }))).toMatchObject({ startLatencyMs: 48, startLatencyBasis: 'ghost' });
    expect(summarize(raw({ startFrameMs: 12 }))).toMatchObject({ startLatencyMs: 12, startLatencyBasis: 'frame' });
    expect(summarize(raw())).toMatchObject({ startLatencyMs: null, startLatencyBasis: null });
  });
  it('Zielwechsel → Deltas: größte Frame-Zahl, offene Wechsel gezählt', () => {
    const s = summarize(raw({ targetChanges: 4, targetToDeltaFrames: [0, 0, 1], targetUnresolved: 1 }));
    expect(s).toMatchObject({ targetChanges: 4, targetToDeltaFrames: 1, targetUnresolved: 1 });
    expect(summarize(raw()).targetToDeltaFrames).toBeNull();
  });
  it('Renders je Komponente (sortiert) und Summe; Views, DB, Tuning', () => {
    const s = summarize(raw({ renders: { WeekRow: 2, Card: 3 }, mountedMax: 212, animatedMax: 18, dbWriteMs: 7.5, tuning: { holdMs: 250 } }));
    expect(Object.keys(s.rendersDuringDrag ?? {})).toEqual(['Card', 'WeekRow']);
    expect(s).toMatchObject({ rendersTotal: 5, mountedViews: 212, animatedViewsMax: 18, dbWriteMs: 7.5, tuning: { holdMs: 250 } });
    const n = summarize(raw({ renders: null, mountedMax: null, animatedMax: Number.NaN }));
    expect(n).toMatchObject({ rendersDuringDrag: null, rendersTotal: null, rendersLift: null, rendersLiftTotal: null, mountedViews: null, animatedViewsMax: null, dbWriteMs: null });
    expect('tuning' in n).toBe(false);
    expect(summarize(raw({ renders: {} })).rendersTotal).toBe(0);
  });
  it('Lift-Commit getrennt vom Ziehen: HUD-Zahl „Renders“ zählt nur das Ziehen', () => {
    const s = summarize(raw({ rendersLift: { WeekRow: 9, Card: 60, DragLayer: 1 }, renders: { Board: 1 } }));
    expect(s).toMatchObject({ rendersLiftTotal: 70, rendersTotal: 1 });
    expect(Object.keys(s.rendersLift ?? {})).toEqual(['Card', 'DragLayer', 'WeekRow']);
    expect(formatHudLine(s)).toContain(' · Renders 1 · ');
  });
  it('festes Budget aus den Rohdaten', () => {
    expect(summarize(raw({ frameDeltas: rep(16.7, 10), budgetMs: F120 })).missed).toBe(10);
  });
});

describe('formatHudLine – Präfix wie im alten PerfHud', () => {
  const sample = summarize(
    raw({
      frameDeltas: [...rep(16.6, 100), ...rep(16.8, 17), 33.4, 50.2],
      workFrameMs: [0.8, 1.234, 0.9],
      ghostFrameMs: 47.6,
      renders: { Card: 4 },
      mountedMax: 212,
      animatedMax: 18,
      dbWriteMs: 7.46,
    }),
  );

  it('Präfix byte-gleich zum alten Format, Zahlen wie bisher (toFixed(1))', () => {
    const line = formatHudLine(sample);
    const prefix = oldPrefix({ frames: sample.frames, drops: sample.missed, dropRate: sample.dropRate, longestRun: sample.longestRun, p95: sample.frameP95, max: sample.frameMax });
    expect(line.startsWith(prefix)).toBe(true);
    expect(prefix).toBe('Frames 119 · Drops 3 (2.5 %) · Folge 2 · p95 16.8 ms · max 50.2 ms');
  });
  it('neue Felder dahinter', () => {
    expect(formatHudLine(sample)).toBe(
      'Frames 119 · Drops 3 (2.5 %) · Folge 2 · p95 16.8 ms · max 50.2 ms · Worklet p95 1.23 ms · Start 48 ms · Renders 4 · Views 212/18 · DB 7.5 ms · 60 Hz',
    );
  });
  it('Präfix bleibt mit demselben Muster lesbar, fehlende Werte als „–“', () => {
    const line = formatHudLine(summarize(raw({ frameDeltas: [] })));
    expect(line).toBe('Frames 0 · Drops 0 (0.0 %) · Folge 0 · p95 0.0 ms · max 0.0 ms · Worklet p95 – ms · Start – ms · Renders – · Views –/– · DB – ms · 60 Hz');
    const m = /^Frames (\d+) · Drops (\d+) \(([\d.]+) %\) · Folge (\d+) · p95 ([\d.]+) ms · max ([\d.]+) ms/.exec(formatHudLine(sample));
    expect(m?.slice(1)).toEqual(['119', '3', '2.5', '2', '16.8', '50.2']);
  });
});

describe('Gate A – Grenzen aus Plan §10.1', () => {
  const ok = { hz: 60, dropRate: 0.049, longestRun: 1, workP95: 9.9, startLatencyMs: 99, targetToDeltaFrames: 1, dbWriteMs: 19.9, mountedViews: 300, animatedViewsMax: 50 };
  it('alles knapp innerhalb', () => {
    expect(gateCheck(ok)).toEqual({ drops: true, run: true, work: true, start: true, neighbors: true, db: true, mounted: true, animated: true });
  });
  it('alles knapp verfehlt', () => {
    const bad = { hz: 60, dropRate: 0.05, longestRun: 2, workP95: 10, startLatencyMs: 100, targetToDeltaFrames: 2, dbWriteMs: 20, mountedViews: 301, animatedViewsMax: 51 };
    expect(gateCheck(bad)).toEqual({ drops: false, run: false, work: false, start: false, neighbors: false, db: false, mounted: false, animated: false });
  });
  it('120 Hz: Worklet-Grenze 6 ms; nicht gemessen → null', () => {
    expect(workLimitMs(60)).toBe(GATE_A.workP95Ms60);
    expect(workLimitMs(120)).toBe(6);
    expect(workLimitMs(144)).toBe(6);
    expect(gateCheck({ ...ok, hz: 120, workP95: 6.5 }).work).toBe(false);
    expect(gateCheck({ ...ok, workP95: null, startLatencyMs: null, targetToDeltaFrames: null, dbWriteMs: null, mountedViews: null, animatedViewsMax: null })).toMatchObject({
      work: null,
      start: null,
      neighbors: null,
      db: null,
      mounted: null,
      animated: null,
    });
  });
});

describe('groupSamples / buildExport', () => {
  const a1 = summarize(raw({ gesture: 2, frameDeltas: [...rep(F60, 98), 50], ghostFrameMs: 40, workMs: [2], dbWriteMs: 9 }));
  const b1 = summarize(raw({ gesture: 1, frameDeltas: rep(F60, 50), ghostFrameMs: 70 }));
  const a2 = summarize(raw({ gesture: 2, frameDeltas: [...rep(F60, 99), 33.3], ghostFrameMs: 60, workMs: [4], dbWriteMs: 12, renders: { Card: 1 } }));
  const a3 = summarize(raw({ gesture: 2, frameDeltas: rep(F60, 100), ghostFrameMs: 50, workMs: [3] }));

  it('Gruppen je Beschriftung, Reihenfolge des ersten Auftretens', () => {
    const groups = groupSamples([a1, b1, a2, a3]);
    expect(groups.map((g) => [g.label, g.count])).toEqual([
      ['board · Geste 2', 3],
      ['board · Geste 1', 1],
    ]);
  });
  it('Drop-Anteil gepoolt, schlechtester Wert sonst, Start-Latenz als Median', () => {
    const g = groupSamples([a1, b1, a2, a3])[0];
    expect(g.frames).toBe(299);
    expect(g.missed).toBe(3);
    expect(g.dropRate).toBeCloseTo(3 / 302, 10);
    expect(g.longestRun).toBe(2);
    expect(g.workP95).toBe(4);
    expect(g.startLatencyMs).toBe(50);
    expect(g.dbWriteMs).toBe(12);
    expect(g.rendersMax).toBe(1);
    expect(g.mountedViews).toBeNull();
    expect(g.gate).toMatchObject({ drops: true, run: false, work: true, start: true, db: true, mounted: null });
  });
  it('Export: Format, Meta als Kopie, Gruppen und Messungen', () => {
    const meta: PerfExportMeta = {
      device: 'Pixel 9a',
      platform: 'android',
      os: '16',
      build: 'release',
      dev: false,
      reanimatedFlags: true,
      hz: 60,
      items: 1300,
      date: '2026-10-09T10:00:00.000Z',
      appVersion: '0.1.0',
    };
    const samples: PerfSampleV2[] = [a1, b1];
    const out = buildExport(meta, samples);
    expect(out.format).toBe(PERF_EXPORT_FORMAT);
    expect(PERF_EXPORT_FORMAT).toBe('perf-hud'); // r13-rb1 (N191): neutral; files written before keep „boardy-perf“
    expect(out.version).toBe(2);
    expect(out.meta).toEqual(meta);
    expect(out.meta).not.toBe(meta);
    expect(out.samples.map(({ stats: _stats, ...rest }) => rest)).toEqual(samples);
    expect(out.samples).not.toBe(samples);
    expect(out.groups).toHaveLength(2);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out); // JSON-tauglich (keine Date, keine Funktionen)
  });
  it('Kompatibilitätsblock `stats` wie der alte Frame-Logger: passt zur HUD-Zeile (tests/web/perf.spec.ts)', () => {
    const s = summarize(raw({ frameDeltas: [...rep(16.6, 100), ...rep(16.8, 17), 33.4, 50.2] }));
    const out = buildExport({ device: 'x', platform: 'web', os: '', build: 'web-dev', dev: true, reanimatedFlags: false, hz: 60, items: 0, date: '', appVersion: '0' }, [s]);
    const stats = out.samples[0].stats;
    expect(stats).toEqual(legacyStats(s));
    expect(Object.keys(stats).sort()).toEqual(['budgetMs', 'dropRate', 'drops', 'frames', 'longestRun', 'max', 'p50', 'p95']);
    // dieselbe Lesart wie attachLogger: Frames und Drops gleich, p95 auf 0,05 ms
    const m = /^Frames (\d+) · Drops (\d+) \(([\d.]+) %\) · Folge (\d+) · p95 ([\d.]+) ms · max ([\d.]+) ms/.exec(formatHudLine(s));
    expect(Number(m?.[1])).toBe(stats.frames);
    expect(Number(m?.[2])).toBe(stats.drops);
    expect(Number(m?.[3]) / 100).toBeCloseTo(stats.dropRate, 3);
    expect(Number(m?.[4])).toBe(stats.longestRun);
    expect(Math.abs(Number(m?.[5]) - stats.p95)).toBeLessThanOrEqual(0.051);
    expect(stats).toMatchObject({ frames: 119, drops: 3, longestRun: 2 });
  });
  it('Kalender: Geste 5 und Abschnitt-Drop in getrennten Gruppen', () => {
    const t = summarize(raw({ view: 'calendar', gesture: 5, dropKind: CAL_TIME }));
    const r = summarize(raw({ view: 'calendar', gesture: 0, dropKind: CAL_RANGE }));
    const d = summarize(raw({ view: 'calendar', gesture: 0, dropKind: CAL_ALL_DAY }));
    expect(groupSamples([t, r, d, r]).map((g) => [g.label, g.count])).toEqual([
      ['calendar · Geste 5', 1],
      ['calendar · Abschnitt', 2],
      ['calendar · Ganztägig', 1],
    ]);
  });
});

describe('Dateiname und Build-Art', () => {
  it('<gerät>-<datum>.json, nur [a-z0-9-]', () => {
    expect(perfFileName('Pixel 9a', '2026-10-09T08:57:00.000Z')).toBe('pixel-9a-2026-10-09.json');
    expect(perfFileName('iPhone 15 Pro (Grüße)', '2026-10-09')).toBe('iphone-15-pro-gruesse-2026-10-09.json');
    expect(perfFileName('  ', '2026-10-09')).toBe('geraet-2026-10-09.json');
    expect(perfFileName('Web/Chrome 141 · 1440×900', 'gestern')).toBe('web-chrome-141-1440-900-gestern.json');
    expect(perfFileName('x', '')).toBe('x-ohne-datum.json');
    for (const n of [perfFileName('ÄÖÜ ß é ñ', '2026-01-01'), perfFileName('a'.repeat(200), '2026-01-01')]) expect(n).toMatch(/^[a-z0-9-]+\.json$/);
  });
  it('Datum im Dateinamen = lokales Datum (todayLocal), nicht der UTC-Tag eines ISO-Zeitpunkts', () => {
    // 00:30 Ortszeit am 9. Oktober: toISOString() läge in MESZ noch auf dem 8.; todayLocal liest die lokalen Felder
    expect(perfFileName('Pixel 9a', todayLocal(new Date(2026, 9, 9, 0, 30)))).toBe('pixel-9a-2026-10-09.json');
  });
  it('slug kürzt auf 60 Zeichen ohne Bindestrich am Ende', () => {
    expect(slug('a'.repeat(59) + ' b')).toBe('a'.repeat(59));
    expect(slug('Ärger über Öl')).toBe('aerger-ueber-oel');
  });
  it('Build-Art aus Plattform, Ausführungsumgebung und __DEV__', () => {
    expect(detectBuildKind('web', undefined, true)).toBe('web-dev');
    expect(detectBuildKind('web', undefined, false)).toBe('web-export');
    expect(detectBuildKind('ios', 'storeClient', false)).toBe('expo-go');
    expect(detectBuildKind('ios', 'storeClient', true)).toBe('expo-go');
    expect(detectBuildKind('android', 'bare', true)).toBe('dev-build');
    expect(detectBuildKind('android', 'bare', false)).toBe('release');
    expect(detectBuildKind('android', 'standalone', false)).toBe('release');
  });
});

describe('Kaltstart', () => {
  it('Abschnitte aus den Marken; fehlende Marken → null', () => {
    const r = coldStartFromMarks({ jsStart: 100, dbOpen: 180, loadStart: 190, dataLoaded: 420, interactive: 700 }, 1300, false);
    expect(r).toMatchObject({ items: 1300, jsToInteractiveMs: 600, dbOpenMs: 80, loadMs: 230, firstRenderMs: 280, sinceOriginMs: null });
    const partial = coldStartFromMarks({ jsStart: 100, dataLoaded: 420 }, null, true);
    expect(partial).toMatchObject({ jsToInteractiveMs: null, dbOpenMs: null, loadMs: null, firstRenderMs: null, sinceOriginMs: null });
  });
  it('P0-Gate misst nur das Lesen: Seed zwischen dbOpen und loadStart zählt nicht in loadMs', () => {
    // erster Dev-Start: Repository offen bei 150, Seed bis 2150, reload liest 1300 Elemente in 180 ms
    const r = coldStartFromMarks({ jsStart: 100, dbOpen: 150, loadStart: 2150, dataLoaded: 2330, interactive: 2500 }, 1300, false);
    expect(r).toMatchObject({ dbOpenMs: 50, loadMs: 180, firstRenderMs: 170, jsToInteractiveMs: 2400 });
    expect(coldStartFromMarks({ dbOpen: 150, dataLoaded: 2330 }, 1300, false).loadMs).toBeNull(); // ohne loadStart kein Gate-Wert
  });
  it('Web: interactive seit Navigationsbeginn; rückwärts laufende Marken → null', () => {
    expect(coldStartFromMarks({ interactive: 1234 }, null, true).sinceOriginMs).toBe(1234);
    expect(coldStartFromMarks({ loadStart: 500, dataLoaded: 400 }, null, false).loadMs).toBeNull();
  });
});

describe('deviceLabel – Gerätename ohne persönliche Daten', () => {
  const chromeWin = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
  it('Web: Browser, System, Fenster', () => {
    expect(deviceLabel({ platform: 'web', userAgent: chromeWin, viewport: { width: 1440, height: 900 } })).toBe('Web · Chrome 141 · Windows · 1440×900');
    expect(perfFileName(deviceLabel({ platform: 'web', userAgent: chromeWin, viewport: { width: 1440, height: 900 } }), '2026-10-09')).toBe('web-chrome-141-windows-1440-900-2026-10-09.json');
    const headless = chromeWin.replace('Chrome/141', 'HeadlessChrome/141');
    expect(deviceLabel({ platform: 'web', userAgent: headless })).toBe('Web · Chrome 141 headless · Windows');
    const edge = `${chromeWin} Edg/141.0.0.0`;
    expect(deviceLabel({ platform: 'web', userAgent: edge })).toBe('Web · Edge 141 · Windows');
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    expect(deviceLabel({ platform: 'web', userAgent: safari, viewport: { width: 393, height: 852 } })).toBe('Web · Safari 18 · iPhone · 393×852');
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0';
    expect(deviceLabel({ platform: 'web', userAgent: firefox })).toBe('Web · Firefox 143 · Linux');
    expect(deviceLabel({ platform: 'web' })).toBe('Web · Browser');
    expect(deviceLabel({ platform: 'web', userAgent: chromeWin, viewport: { width: 0, height: 900 } })).toBe('Web · Chrome 141 · Windows');
  });
  it('Android: Modell, Marke nur wenn das Modell sie nicht nennt', () => {
    expect(deviceLabel({ platform: 'android', version: 36, constants: { Model: 'Pixel 9a', Brand: 'google', Manufacturer: 'Google' } })).toBe('Google Pixel 9a');
    expect(deviceLabel({ platform: 'android', constants: { Model: 'SM-S921B', Brand: 'samsung' } })).toBe('Samsung SM-S921B');
    expect(deviceLabel({ platform: 'android', constants: { Model: 'Redmi Note 13', Brand: 'Redmi' } })).toBe('Redmi Note 13');
    expect(deviceLabel({ platform: 'android', constants: { Manufacturer: 'Fairphone' } })).toBe('Fairphone Android');
    expect(deviceLabel({ platform: 'android' })).toBe('Android');
  });
  it('iOS: Geräteklasse und Systemversion', () => {
    expect(deviceLabel({ platform: 'ios', version: '18.1', constants: { interfaceIdiom: 'phone' } })).toBe('iPhone · iOS 18.1');
    expect(deviceLabel({ platform: 'ios', version: '18.1', constants: { interfaceIdiom: 'pad' } })).toBe('iPad · iOS 18.1');
    expect(deviceLabel({ platform: 'ios' })).toBe('iOS-Gerät');
    expect(perfFileName(deviceLabel({ platform: 'ios', version: '18.1', constants: { interfaceIdiom: 'phone' } }), '2026-10-09')).toBe('iphone-ios-18-1-2026-10-09.json');
  });
  it('unbekannte Plattform', () => {
    expect(deviceLabel({ platform: 'windows' })).toBe('windows');
    expect(deviceLabel({ platform: '' })).toBe('Gerät');
  });
});

describe('perfMarks – Kaltstart-Marken und DB-Schreibzeit', () => {
  beforeEach(() => resetPerfMarks());

  it('erste Marke zählt, Neuladen überschreibt nicht', () => {
    markColdStart('jsStart', undefined, 10);
    markColdStart('dbOpen', undefined, 60);
    markColdStart('loadStart', undefined, 70);
    markColdStart('dataLoaded', 1300, 260);
    markColdStart('loadStart', undefined, 800); // Seed/Import: kein Kaltstart
    markColdStart('dataLoaded', 5, 900);
    markColdStart('interactive', undefined, 400);
    const r = coldStartReport(false);
    expect(r).toMatchObject({ items: 1300, jsToInteractiveMs: 390, dbOpenMs: 50, loadMs: 190, firstRenderMs: 140 });
    expect(r.marks).toEqual({ jsStart: 10, dbOpen: 60, loadStart: 70, dataLoaded: 260, interactive: 400 });
  });
  it('ohne Zeitangabe performance.now(); Node hat kein document → Ursprung unbekannt', () => {
    markColdStart('jsStart');
    expect(coldStartReport().marks.jsStart).toBeGreaterThanOrEqual(0);
    expect(coldStartReport().sinceOriginMs).toBeNull();
  });
  it('DB-Schreibzeit: Abonnenten, letzter Wert, Unsinn wird verworfen', () => {
    const seen: [number, number][] = [];
    const off = onDbWrite((ms, at) => seen.push([ms, at]));
    recordDbWrite(7.5, 1000);
    recordDbWrite(Number.NaN, 2000);
    recordDbWrite(-1, 3000);
    off();
    recordDbWrite(3, 4000);
    expect(seen).toEqual([[7.5, 1000]]);
    expect(lastDbWrite()).toEqual({ ms: 3, at: 4000 });
  });
});

describe('Messfenster bis Phase idle: Frames nach dem Loslassen', () => {
  it('releaseFrames aus den Rohdaten; fehlend, −1 oder Unsinn → null', () => {
    expect(summarize(raw({ releaseFrames: 18 })).releaseFrames).toBe(18);
    expect(summarize(raw({ releaseFrames: 0 })).releaseFrames).toBe(0);
    expect(summarize(raw()).releaseFrames).toBeNull();
    expect(summarize(raw({ releaseFrames: -1 })).releaseFrames).toBeNull();
    expect(summarize(raw({ releaseFrames: 2.5 })).releaseFrames).toBeNull();
  });
  it('ein 133-ms-Loch in der Drop-Feder zählt 7 verpasste Frames, nicht 1 (HUD-Befund der Parallel-Sitzung)', () => {
    const s = summarize(raw({ frameDeltas: [...rep(F60, 40), 133.3, ...rep(F60, 10)], releaseFrames: 11 }));
    expect(s).toMatchObject({ frames: 51, missed: 7, longestRun: 7, releaseFrames: 11 });
    expect(s.dropRate).toBeCloseTo(7 / 58, 10);
    expect(legacyStats(s)).toMatchObject({ frames: 51, drops: 7, longestRun: 7 });
    expect(formatHudLine(s).startsWith('Frames 51 · Drops 7 (12.1 %) · Folge 7 · ')).toBe(true);
  });
});

describe('Pausen-Schutz: App im Hintergrund bzw. Tab verdeckt während der Messung', () => {
  it('Grenze 1 s: echtes Ruckeln zählt, eine Pause nicht', () => {
    expect(PAUSE_GAP_MS).toBe(1000);
    expect(isPauseGap(F60)).toBe(false);
    expect(isPauseGap(133.3)).toBe(false);
    expect(isPauseGap(PAUSE_GAP_MS)).toBe(false);
    expect(isPauseGap(PAUSE_GAP_MS + 0.1)).toBe(true);
    expect(isPauseGap(30_000)).toBe(true);
    expect(isPauseGap(0)).toBe(false);
    expect(isPauseGap(Number.NaN)).toBe(false);
  });
  it('ohne Schutz wären 30 s Hintergrund ≈ 1800 verpasste VSyncs in Folge – mit Schutz endet die Messung davor', () => {
    const before = [...rep(F60, 40)];
    expect(analyzeDrag([...before, 30_000]).longestRun).toBeGreaterThan(1700);
    const s = summarize(raw({ frameDeltas: before, releaseFrames: 4, pausedMs: 30_000 }));
    expect(s).toMatchObject({ frames: 40, missed: 0, longestRun: 0, releaseFrames: 4, pausedMs: 30_000 });
  });
  it('pausedMs: fehlend, −1, 0 oder Unsinn → null', () => {
    expect(summarize(raw()).pausedMs).toBeNull();
    expect(summarize(raw({ pausedMs: -1 })).pausedMs).toBeNull();
    expect(summarize(raw({ pausedMs: 0 })).pausedMs).toBeNull();
    expect(summarize(raw({ pausedMs: Number.POSITIVE_INFINITY })).pausedMs).toBeNull();
  });
  it('HUD-Detail kennzeichnet die Pause als eigene Zeile ohne Haken; die HUD-Zeile bleibt in ihrer Form', () => {
    const s = summarize(raw({ pausedMs: 30_412.6 }));
    expect(hudDetailRows(s).at(-1)).toEqual({
      label: 'Pause',
      value: 'Messung nach 30413 ms ohne Frame beendet (App im Hintergrund, Tab verdeckt) – nicht gezählt',
      ok: null,
    });
    expect(hudDetailRows(summarize(raw())).some((r) => r.label === 'Pause')).toBe(false);
    expect(formatHudLine(s).startsWith('Frames 60 · Drops 0 (0.0 %) · Folge 0 · ')).toBe(true);
  });
});

describe('frameLogger.analyzeFrames – altes Format, Zählung aus perfStats', () => {
  it('verpasste VSyncs statt Lücken; Budget geschätzt oder fest', () => {
    const s = analyzeFrames([...rep(F60, 20), 133.3]);
    expect(s).toMatchObject({ frames: 21, drops: 7, longestRun: 7 });
    expect(s.dropRate).toBeCloseTo(7 / 28, 10);
    expect(analyzeFrames(rep(16.7, 10), F120)).toMatchObject({ frames: 10, drops: 10, longestRun: 1, budgetMs: F120 });
    expect(analyzeFrames([])).toEqual({ frames: 0, drops: 0, dropRate: 0, longestRun: 0, p50: 0, p95: 0, max: 0, budgetMs: 1000 / 60 });
  });
  it('dieselben Zahlen wie der Export-Block „stats“ (tests/web/perf.spec.ts vergleicht HUD und Export)', () => {
    const deltas = [...rep(16.6, 100), ...rep(16.8, 17), 33.4, 50.2];
    expect(analyzeFrames(deltas)).toEqual(legacyStats(summarize(raw({ frameDeltas: deltas }))));
    expect(Object.keys(analyzeFrames(deltas)).sort()).toEqual(['budgetMs', 'dropRate', 'drops', 'frames', 'longestRun', 'max', 'p50', 'p95']);
  });
});

describe('HUD-Detail – Zeilen, Histogramm, Renders, Gruppen', () => {
  const s = summarize(
    raw({
      gesture: 2,
      frameDeltas: [...rep(F60, 97), 33.3, 50],
      workMs: [0.5, 0.7, 0.4, 0.3],
      workFrameMs: [0.8, 1.2, 0.9],
      ghostFrameMs: 47.6,
      targetChanges: 3,
      targetToDeltaFrames: [0, 1],
      targetUnresolved: 1,
      renders: { WeekRow: 1, Card: 2 },
      rendersLift: { Card: 60, DragLayer: 1 },
      mountedMax: 212,
      animatedMax: 18,
      dbWriteMs: 7.46,
      releaseFrames: 20,
    }),
  );

  it('Zeilen der letzten Messung mit Grenzen aus Plan §10.1', () => {
    const rows = hudDetailRows(s);
    expect(rows.map((r) => r.label)).toEqual([
      'Frames',
      'Verpasst',
      'Längste Folge',
      'Frame-Abstand',
      'Worklet',
      'Start-Latenz',
      'Zielwechsel',
      'Renders Ziehen',
      'Renders Lift',
      'Views',
      'DB-Schreibzeit',
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.label, r]));
    expect(by.Frames).toEqual({ label: 'Frames', value: '99 Abstände · 60 Hz · Budget 16.67 ms · davon 20 nach dem Loslassen', ok: null });
    expect(by.Verpasst).toMatchObject({ value: '3 VSyncs (2.9 %) · Ziel < 5 %', ok: true });
    expect(by['Längste Folge']).toMatchObject({ value: '2 · Ziel ≤ 1', ok: false });
    expect(by['Frame-Abstand'].value).toBe('p50 16.7 · p95 16.7 · max 50.0 ms');
    expect(by.Worklet).toMatchObject({ value: 'p50 0.90 · p95 1.20 · max 1.20 ms je Frame (4 Aufrufe) · Ziel < 10 ms', ok: true });
    expect(by['Start-Latenz']).toMatchObject({ value: '48 ms bis Ghost · Ziel < 100 ms', ok: true });
    expect(by.Zielwechsel).toMatchObject({ value: '3 · bis Nachbarn max 1 Frames · offen 1 · Ziel ≤ 1', ok: true });
    expect(by['Renders Ziehen']).toMatchObject({ value: '3 · Card 2 · WeekRow 1', ok: null });
    expect(by['Renders Lift'].value).toBe('61 · Card 60 · DragLayer 1');
    expect(by.Views).toMatchObject({ value: 'montiert max 212 (≤ 300) · animiert max 18 (≤ 50)', ok: true });
    expect(by['DB-Schreibzeit']).toMatchObject({ value: '7.5 ms · Ziel < 20 ms', ok: true });
  });
  it('120 Hz: Worklet-Ziel 6 ms; Start-Latenz nur bis zum ersten Frame; nicht gemessen → „–“ ohne Haken', () => {
    const fast = summarize(raw({ frameDeltas: rep(F120, 50), workMs: [6.5], startFrameMs: 12 }));
    const by = Object.fromEntries(hudDetailRows(fast).map((r) => [r.label, r]));
    expect(by.Worklet).toMatchObject({ value: 'p50 6.50 · p95 6.50 · max 6.50 ms je Aufruf (1 Aufrufe) · Ziel < 6 ms', ok: false });
    expect(by['Start-Latenz'].value).toBe('12 ms bis erster Frame · Ziel < 100 ms');
    const empty = Object.fromEntries(hudDetailRows(summarize(raw({ frameDeltas: [] }))).map((r) => [r.label, r]));
    expect(empty.Frames.value).toBe('0 Abstände · 60 Hz · Budget 16.67 ms');
    for (const k of ['Worklet', 'Start-Latenz', 'Renders Ziehen', 'Renders Lift', 'DB-Schreibzeit']) expect(empty[k], k).toMatchObject({ value: '–', ok: null });
    expect(empty.Views).toMatchObject({ value: 'montiert max – (≤ 300) · animiert max – (≤ 50)', ok: null });
    expect(empty.Zielwechsel).toMatchObject({ value: '0 · bis Nachbarn max – Frames · offen 0 · Ziel ≤ 1', ok: null });
  });
  it('ohne Ghost-Meldung: „Ziehen“ nicht gemessen („–“, nie 0), „Lift“ trägt den ganzen Drag', () => {
    const noGhost = summarize(raw({ rendersLift: { MobileCard: 4, MobilePage: 1 }, renders: null, startFrameMs: 12 }));
    expect(noGhost).toMatchObject({ rendersTotal: null, rendersLiftTotal: 5, startLatencyBasis: 'frame' });
    expect(formatHudLine(noGhost)).toContain(' · Renders – · ');
    const by = Object.fromEntries(hudDetailRows(noGhost).map((r) => [r.label, r]));
    expect(by['Renders Ziehen'].value).toBe('– · ohne Ghost-Meldung nicht getrennt');
    expect(by['Renders Lift'].value).toBe('5 · MobileCard 4 · MobilePage 1 · ganzer Drag');
    expect(groupSamples([noGhost])[0]).toMatchObject({ rendersMax: null, rendersLiftMax: 5 });
  });
  it('Überlauf als eigene, verfehlte Zeile', () => {
    expect(hudDetailRows(s).some((r) => r.label === 'Überlauf')).toBe(false);
    expect(hudDetailRows(summarize(raw({ overflow: 12 }))).at(-1)).toEqual({ label: 'Überlauf', value: '12 Einträge verworfen (Puffer voll)', ok: false });
  });
  it('Drop-Histogramm mit Anteilen', () => {
    expect(s.histogram).toEqual([97, 1, 1, 0]);
    const rows = histogramRows(s.histogram);
    expect(rows.map((r) => [r.label, r.count])).toEqual([
      ['1 VSync (pünktlich)', 97],
      ['2 VSyncs (1 verpasst)', 1],
      ['3 VSyncs (2 verpasst)', 1],
      ['≥ 4 VSyncs', 0],
    ]);
    expect(rows[0].share).toBeCloseTo(97 / 99, 10);
    expect(histogramRows([0, 0, 0, 0]).every((r) => r.share === 0)).toBe(true);
  });
  it('Renders kompakt: meiste zuerst, gleich viele nach Name, Rest gezählt', () => {
    expect(formatRenders({ WeekRow: 1, Card: 2 })).toBe('Card 2 · WeekRow 1');
    expect(formatRenders(null)).toBe('–');
    expect(formatRenders({})).toBe('0');
    expect(formatRenders({ Board: 0 })).toBe('0');
    expect(formatRenders({ E: 1, D: 1, C: 1, B: 1, A: 1, F: 0 })).toBe('A 1 · B 1 · C 1 · D 1 · +1 weitere');
    expect(formatRenders({ A: 1, B: 2 }, 1)).toBe('B 2 · +1 weitere');
  });
  it('combineOk / gateOk: verfehlt schlägt bestanden, nicht gemessen zählt nicht', () => {
    expect(combineOk()).toBeNull();
    expect(combineOk(null, null)).toBeNull();
    expect(combineOk(null, true)).toBe(true);
    expect(combineOk(true, false, null)).toBe(false);
    const ok = gateCheck({ hz: 60, dropRate: 0.01, longestRun: 1, workP95: null, startLatencyMs: null, targetToDeltaFrames: null, dbWriteMs: null, mountedViews: null, animatedViewsMax: null });
    expect(gateOk(ok)).toBe(true);
    expect(gateOk({ ...ok, db: false })).toBe(false);
  });
  it('Gruppenzeile je Geste (Protokoll §10.3)', () => {
    const b = summarize(raw({ gesture: 1, frameDeltas: rep(F60, 50), ghostFrameMs: 70 }));
    const groups = groupSamples([s, b, s]);
    expect(formatGroupLine(groups[0])).toBe('board · Geste 2 ×2 · Drops 2.9 % · Folge 2 · Worklet p95 1.20 ms · Start 48 ms · Renders 3');
    expect(formatGroupLine(groups[1])).toBe('board · Geste 1 ×1 · Drops 0.0 % · Folge 0 · Worklet p95 – ms · Start 70 ms · Renders –');
    expect(gateOk(groups[0].gate)).toBe(false); // Folge 2
    expect(gateOk(groups[1].gate)).toBe(true);
  });
  it('Kaltstart-Zeilen mit den Grenzen aus Plan §0 C und §3.2 P0', () => {
    const r = coldStartFromMarks({ jsStart: 100, dbOpen: 180, loadStart: 190, dataLoaded: 420, interactive: 700 }, 1300, false);
    expect(coldStartRows(r)).toEqual([
      { label: 'Kaltstart', value: `600 ms JS → interaktiv · Ziel < ${COLD_START_LIMITS.interactiveMs} ms`, ok: true },
      { label: 'DB öffnen', value: '80 ms', ok: null },
      { label: 'Laden', value: '230 ms · 1300 Elemente · Ziel < 300 ms', ok: true },
      { label: 'Erster Render', value: '280 ms', ok: null },
    ]);
    const slow = coldStartRows(coldStartFromMarks({ jsStart: 0, loadStart: 100, dataLoaded: 450, interactive: 2600 }, null, true));
    expect(slow.map((x) => [x.label, x.ok])).toEqual([
      ['Kaltstart', false],
      ['DB öffnen', null],
      ['Laden', false],
      ['Erster Render', null],
      ['seit Navigation', null],
    ]);
    expect(slow[2].value).toBe('350 ms · – Elemente · Ziel < 300 ms');
    expect(coldStartRows(coldStartFromMarks({}, null, false)).every((x) => x.value === '–' && x.ok === null)).toBe(true);
  });
});

describe('renderProbe – Fenster „Lift“ und „Ziehen“ (Grenze: Ghost-Meldung probeGhostReady)', () => {
  /** renderProbe frisch laden; perfProbe (Reanimated) ersetzt ein Stub, der die angemeldete Erweiterung festhält. */
  async function loadRenderProbe(): Promise<{ count: (name: string) => void; ext: ProbeExtension }> {
    vi.resetModules();
    let ext: ProbeExtension | undefined;
    const noop = (): void => undefined;
    vi.doMock('../../src/dev/perfProbe', () => ({
      registerProbeExtension: (e: ProbeExtension) => {
        ext = e;
        return noop;
      },
      probeAnimEnd: noop,
      probeAnimStart: noop,
      probeViewAnimEnd: noop,
      probeViewAnimStart: noop,
    }));
    try {
      const mod = await import('../../src/dev/renderProbe');
      if (!ext) throw new Error('renderProbe hat sich nicht angemeldet');
      return { count: mod.useRenderProbe, ext };
    } finally {
      vi.doUnmock('../../src/dev/perfProbe');
    }
  }

  function contributed(ext: ProbeExtension): ProbeRaw {
    const r = raw();
    ext.contribute?.(r);
    return r;
  }

  it('mit Ghost-Meldung: Lift-Commit und Ziehen getrennt, der Drop-Commit zählt nicht', async () => {
    const { count, ext } = await loadRenderProbe();
    ext.onDragBegin?.();
    count('Card');
    count('DragLayer');
    ext.onGhostReady?.();
    count('Board');
    ext.onDragEnd?.();
    count('Card');
    expect(contributed(ext)).toMatchObject({ rendersLift: { Card: 1, DragLayer: 1 }, renders: { Board: 1 } });
  });
  it('ohne Ghost-Meldung: „Ziehen“ null statt 0, alle Renders unter „Lift“; jeder Drag entscheidet neu', async () => {
    const { count, ext } = await loadRenderProbe();
    ext.onDragBegin?.();
    count('MobileCard');
    count('MobileCard');
    count('MobilePage');
    ext.onDragEnd?.();
    const r = contributed(ext);
    expect(r.renders).toBeNull();
    expect(r.rendersLift).toEqual({ MobileCard: 2, MobilePage: 1 });
    expect(summarize(r)).toMatchObject({ rendersTotal: null, rendersLiftTotal: 3 });

    ext.onDragBegin?.();
    ext.onGhostReady?.();
    ext.onDragEnd?.();
    expect(contributed(ext)).toMatchObject({ rendersLift: {}, renders: {} }); // gemessen: wirklich 0
    ext.onDragBegin?.();
    count('Card');
    ext.onDragEnd?.();
    expect(contributed(ext)).toMatchObject({ rendersLift: { Card: 1 }, renders: null }); // Ghost des Vor-Drags zählt nicht
  });
  it('ohne Render-Sonde in einer Komponente: beide Fenster null', async () => {
    const { ext } = await loadRenderProbe();
    ext.onDragBegin?.();
    ext.onGhostReady?.();
    ext.onDragEnd?.();
    expect(contributed(ext)).toMatchObject({ rendersLift: null, renders: null });
  });
});

// Sammelrunde Los 1.0.2-C (R14-BG-B1; r14-bg, E31): the developer texts of the measuring display and the recorder say „Element“
describe('developer texts (r14-bg, E31)', () => {
  it('the measuring display, its recorder message and the recorder note in their words', () => {
    expect(PERF_HUD_EMPTY).toBe('Noch keine Messung – ein Element ziehen und loslassen.');
    expect(PERF_NO_RECORDING).toBe('Noch keine Aufnahme – Recorder an, dann ein Element ziehen');
    expect(recordingHolesNote(3)).toBe('3 Löcher in cardYs/cardHs (Elemente beim Heben noch nicht gemessen, im JSON null, Wiedergabe als NaN)');
  });
});
