// Frame-Logger (Plan §10.1 Zeile 1, §4.1 src/dev/frameLogger.ts): Frame-Abstände eines Drags → Drops, längste Folge,
// p50/p95/max im alten Format (`FrameStats`, dieselben Felder wie der Block `stats` im HUD-Export, den
// tests/web/perf.spec.ts liest). Gerechnet wird ausschließlich in perfStats.analyzeDrag – hier steht nur die Umrechnung.
//
// Semantik seit dem Befund framelogger-drop-semantik: `drops` = verpasste VSyncs (ein 133-ms-Loch bei 60 Hz = 7, nicht 1),
// `longestRun` = verpasste VSyncs in Folge, `dropRate` = drops / (frames + drops); das Budget wird aus dem Median geschätzt
// (60/90/120/144 Hz) oder fest vorgegeben. Werte vor diesem Stand (tests/perf/web-chrome-2026-10-09.json) zählten Lücken.
// Gesammelt wird nicht mehr hier: probeFrame (perfProbe.ts) im Frame-Callback des Perf-HUD schreibt in einen festen
// Puffer ohne Array-Kopie je Frame; Messliste, Export und Abo stehen in perfProbe.ts und perfStats.buildExport.

import { analyzeDrag, type LegacyFrameStats } from './perfStats';

/** Same fields as the export block `stats` (perfStats.LegacyFrameStats) – one definition. */
export type FrameStats = LegacyFrameStats;

/** Frame-Abstände auswerten; `budgetMs` fest vorgeben (z. B. 1000/120) oder aus dem Median schätzen lassen. */
export function analyzeFrames(deltas: readonly number[], budgetMs?: number): FrameStats {
  const s = analyzeDrag(deltas, budgetMs);
  return { frames: s.frames, drops: s.missed, dropRate: s.dropRate, longestRun: s.longestRun, p50: s.p50, p95: s.p95, max: s.max, budgetMs: s.budgetMs };
}
