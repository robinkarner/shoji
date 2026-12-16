// The picture sheet in runs (r14-pr2, Auftrag runde14-1.1-marke-1 Paket PR2 Anf. 4, QW-13): a sheet whose estimate exceeds
// TEIL_ZIEL_MIN – `--alle` always (2,178 pictures) – goes in several runs of scripts/bildblatt.mjs one after another, each with its
// own upper limit TEIL_MAX_MIN and its own report part; the caller merges the parts and draws the contact sheets once. Before, one
// run of `--alle` stopped at its limit of 30 min after 693 pictures and wrote no report (Durchsicht web-2026-11-20).
// Pure: no browser, no file; scripts/bildblatt.mjs plans with it, tests/unit/bildblattTeile.test.ts checks it.

/** Upper limit of one run of a split sheet (Anf. 4: runs under 25 min); past it the run stops with exit 124 and its report. */
export const TEIL_MAX_MIN = 25;
/** Planned minutes of one run: room for a slower PC up to TEIL_MAX_MIN (×1.6). */
export const TEIL_ZIEL_MIN = 15;
/**
 * Wall seconds per picture at one context at a time (main pictures; a step's page-by-page pictures ride along). Measured: the
 * default sheet of 2026-12-09 took 335 pictures in 17.6 min at one context (3.2 s; the views have grown – 2026-11-20 `--alle` took
 * 693 pictures in 30 min, 2.6 s). At 2.6 the split planned that sheet as one run of 14.5 min, under the 15 min of TEIL_ZIEL_MIN.
 */
export const SEKUNDEN_JE_BILD = 3.2;
/**
 * Speed-up of `--parallel n` over one context: contexts share one Chrome and the CPU, so n contexts are not n times as fast.
 * Measured in r14-pr2 (`--alle`, 3 contexts at a time, quiet PC): 187 pictures in 258 s = 1.38 s per picture, each context 4.2 s –
 * 2.6 / 1.38 = 1.9 (one context's 2.6 s of that time). The split counts min(n, PARALLEL_WIRKSAM_MAX); 4 and more contexts were not
 * measured for the demo data.
 */
export const PARALLEL_WIRKSAM_MAX = 1.9;

/** Minutes of a run with these contexts ({ pictures }), counted from SEKUNDEN_JE_BILD and the speed-up. */
export function schaetzeMinuten(contexts, { parallel = 1, sekundenJeBild = SEKUNDEN_JE_BILD } = {}) {
  if (!contexts.length) return 0;
  const sum = contexts.reduce((s, c) => s + c.pictures, 0);
  const largest = Math.max(...contexts.map((c) => c.pictures));
  const eff = Math.max(1, Math.min(parallel, contexts.length, PARALLEL_WIRKSAM_MAX));
  // the pool cannot end before its largest context
  return (Math.max(sum / eff, largest) * sekundenJeBild) / 60;
}

/**
 * The runs of a sheet: the contexts ({ key, pictures }) in their order, packed while a run's estimate stays at most `zielMin`; a
 * context that alone exceeds it is a run of its own. One run when the whole sheet fits. → [[key, …], …]
 *
 * @param {{ key: string, pictures: number }[]} contexts
 * @param {{ parallel?: number, sekundenJeBild?: number, zielMin?: number }} [options]
 */
export function teileBildblatt(contexts, { parallel = 1, sekundenJeBild = SEKUNDEN_JE_BILD, zielMin = TEIL_ZIEL_MIN } = {}) {
  const parts = [];
  let current = [];
  for (const c of contexts) {
    if (current.length && schaetzeMinuten([...current, c], { parallel, sekundenJeBild }) > zielMin) {
      parts.push(current);
      current = [];
    }
    current.push(c);
  }
  if (current.length) parts.push(current);
  return parts.map((p) => p.map((c) => c.key));
}

/**
 * The reports of the runs → one report: pictures, close-ups, errors, page errors and missing states in order (missing ones once);
 * `teile` names per run its contexts, pictures, errors, minutes and exit. A run without a report is an error of its own. Pure.
 *
 * @param {{ teil: number, kontexte: string[], ausgang: number | null, minuten: number, bericht: any }[]} runs
 * @returns {{ bilder: any[], r9: any[], fehler: any[], seitenfehler: any[], fehlend: any[], teile: any[], testfassung: any }}
 */
export function vereineBerichte(runs) {
  /** @type {{ bilder: any[], r9: any[], fehler: any[], seitenfehler: any[], fehlend: any[], teile: any[], testfassung: any }} */
  const out = { bilder: [], r9: [], fehler: [], seitenfehler: [], fehlend: [], teile: [], testfassung: null };
  const seen = new Set();
  for (const r of runs) {
    const b = r.bericht;
    if (!b) out.fehler.push({ fehler: `Teil ${r.teil}: kein Bericht (Ausgang ${r.ausgang ?? '?'})` });
    else {
      out.bilder.push(...(b.bilder ?? []));
      out.r9.push(...(b.r9 ?? []));
      out.fehler.push(...(b.fehler ?? []));
      out.seitenfehler.push(...(b.seitenfehler ?? []));
      for (const m of b.fehlend ?? []) {
        const k = JSON.stringify(m);
        if (!seen.has(k)) out.fehlend.push(m);
        seen.add(k);
      }
      if (!out.testfassung && b.testfassung) out.testfassung = b.testfassung;
    }
    out.teile.push({ teil: r.teil, kontexte: r.kontexte, bilder: b?.bilder?.length ?? 0, fehler: b?.fehler?.length ?? 0, minuten: Math.round(r.minuten * 10) / 10, ausgang: r.ausgang });
  }
  return out;
}
