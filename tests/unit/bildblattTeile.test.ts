// r14-pr2 (Auftrag runde14-1.1-marke-1 Paket PR2 Anf. 4, QW-13): the picture sheet in runs under 25 min – the plan of the runs
// and the merge of their reports (scripts/bildblatt-teile.mjs), without a browser.

import { describe, expect, it } from 'vitest';

import { PARALLEL_WIRKSAM_MAX, schaetzeMinuten, SEKUNDEN_JE_BILD, TEIL_MAX_MIN, TEIL_ZIEL_MIN, teileBildblatt, vereineBerichte } from '../../scripts/bildblatt-teile.mjs';

const ctx = (key: string, pictures: number) => ({ key, pictures });

describe('picture sheet in runs', () => {
  it('estimates a run from the pictures, the speed-up of parallel contexts and its largest context', () => {
    expect(schaetzeMinuten([])).toBe(0);
    expect(schaetzeMinuten([ctx('1440-dark', 60)])).toBeCloseTo((60 * SEKUNDEN_JE_BILD) / 60);
    // three contexts at a time are about 1.9 times as fast, never more than the contexts there are
    expect(schaetzeMinuten([ctx('a', 100), ctx('b', 100), ctx('c', 100)], { parallel: 3 })).toBeCloseTo((300 / PARALLEL_WIRKSAM_MAX) * SEKUNDEN_JE_BILD / 60);
    expect(schaetzeMinuten([ctx('a', 100)], { parallel: 3 })).toBeCloseTo((100 * SEKUNDEN_JE_BILD) / 60);
    // the pool cannot end before its largest context
    expect(schaetzeMinuten([ctx('a', 300), ctx('b', 10)], { parallel: 3 })).toBeCloseTo((300 * SEKUNDEN_JE_BILD) / 60);
  });

  it('packs the contexts in order into runs of at most the planned minutes; a small sheet stays one run', () => {
    expect(teileBildblatt([ctx('1440-dark', 60), ctx('390-dark', 20)])).toEqual([['1440-dark', '390-dark']]);
    // a sheet the size of `--alle` today: 34 contexts, 2,178 pictures
    const widths = [85, 85, 85, 85, 71, 71, 85, 85, 71, 71, 71, 71, 71, 71, 42, 42, 71, 71, 71, 71, 71, 71, 85, 85, 42, 42, 42, 42, 42, 42, 42, 42, 42, 42];
    const all = widths.map((p, i) => ctx(`k${i}`, p));
    expect(all.reduce((s, c) => s + c.pictures, 0)).toBe(2178);
    const parts = teileBildblatt(all, { parallel: 3 });
    expect(parts.flat()).toEqual(all.map((c) => c.key)); // every context once, in order
    for (const p of parts) {
      const est = schaetzeMinuten(all.filter((c) => p.includes(c.key)), { parallel: 3 });
      expect(est).toBeLessThanOrEqual(TEIL_ZIEL_MIN);
    }
    // 3.2 s per picture (2026-12-09): about 61 min at three contexts – five runs (four at the 2.6 s of 2026-11-20)
    expect(parts.length).toBe(5);
    // the default sheet of 2026-12-09 took 335 pictures in 17.6 min at one context: the estimate meets it within half a minute
    expect(Math.abs(schaetzeMinuten([ctx('standard', 335)]) - 17.6)).toBeLessThan(0.5);
    // room between the plan and the limit of a run for a slower PC
    expect(TEIL_MAX_MIN / TEIL_ZIEL_MIN).toBeGreaterThanOrEqual(1.5);
    // a context above the plan alone is a run of its own
    expect(teileBildblatt([ctx('a', 10), ctx('b', 1000), ctx('c', 10)])).toEqual([['a'], ['b'], ['c']]);
  });

  it('merges the runs’ reports: pictures and errors in order, missing states once, a run without a report is an error', () => {
    const fehlend = { ansicht: 'pinnwand', geraet: 'handy', zustand: 'Zz', grund: 'nur Maus' };
    const merged = vereineBerichte([
      { teil: 1, kontexte: ['1440-dark'], ausgang: 0, minuten: 12.34, bericht: { bilder: [{ datei: 'a.png' }], fehler: [], seitenfehler: [], fehlend: [fehlend], r9: [], testfassung: { commit: 'abc' } } },
      { teil: 2, kontexte: ['390-dark'], ausgang: 1, minuten: 3, bericht: { bilder: [{ datei: 'b.png' }], fehler: [{ datei: 'c.png', fehler: 'x' }], seitenfehler: [], fehlend: [fehlend], r9: [] } },
      { teil: 3, kontexte: ['360-dark'], ausgang: 124, minuten: 25, bericht: null },
    ]);
    expect(merged.bilder.map((b: { datei: string }) => b.datei)).toEqual(['a.png', 'b.png']);
    expect(merged.fehlend).toEqual([fehlend]);
    expect(merged.fehler).toEqual([{ datei: 'c.png', fehler: 'x' }, { fehler: 'Teil 3: kein Bericht (Ausgang 124)' }]);
    expect(merged.testfassung).toEqual({ commit: 'abc' });
    expect(merged.teile).toEqual([
      { teil: 1, kontexte: ['1440-dark'], bilder: 1, fehler: 0, minuten: 12.3, ausgang: 0 },
      { teil: 2, kontexte: ['390-dark'], bilder: 1, fehler: 1, minuten: 3, ausgang: 1 },
      { teil: 3, kontexte: ['360-dark'], bilder: 0, fehler: 0, minuten: 25, ausgang: 124 },
    ]);
  });
});
