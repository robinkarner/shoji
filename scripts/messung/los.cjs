// Key figures per Los after N149 (Paket r13-wk1, Auftrag runde13-werkzeug „Paket W1 · Messung nach N149“; METHODE.json
// Ränge 13, 16, Gegenprüfung D-1, D-5): pure functions over the records and packages of scripts/messung/auswertung.cjs and the
// register docs/runde12/EIGENTUEMER-VORGABEN.md (read only). No files, no git.
//
// - collected rounds (Durchsicht Punkt 5): findings under „BEFUNDE:“ of the prompt against done and skipped, and the share
//   discarded as unnecessary (a word of VERWORFEN in the reason);
// - the close per package (Durchsicht Punkt 4, Rang 13): output tokens and the review texts it writes;
// - product and tool packages (Durchsicht Punkt 1): a commit that changes a file under src/ is product, else tool;
// - the bound of the method (D-1, W-E4, W-E5) with its base SCHRANKE_BASIS, the weekly quota (D-5, W-E9), the models per
//   price family (Anf. 11).
'use strict';

const MIN = 60000;
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const median = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const spanne = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x));
  return { median: median(s), min: s.length ? Math.min(...s) : null, max: s.length ? Math.max(...s) : null, n: s.length };
};

// ------------------------------------------------------------------------------------------------ collected rounds (Anf. 5)
/**
 * Words of a skip reason that mark a finding as discarded as unnecessary (Durchsicht Punkt 5; each with its own test case): the
 * six of the Auftrag and their English counterparts (R13-WK1-B2: builders write their reasons in either language). „…“ stands
 * for any words of the same sentence (also none).
 */
const VERWORFEN = [
  'überholt', 'unnötig', 'falsch', 'kein Befund', 'nicht nötig', 'entfällt',
  'obsolete', 'superseded', 'unnecessary', 'wrong', 'no finding', 'not a … defect', 'not needed', 'not necessary', 'no longer applies',
];
const wortMuster = (w) => w.split(' … ').map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s(?:[^.;:]*\\s)?');
const VERWORFEN_RE = new RegExp(`(^|[^\\p{L}])(${VERWORFEN.map(wortMuster).join('|')})`, 'iu');
/** Whether a skip reason names a finding unnecessary (a word of VERWORFEN at a word start, any case). Pure. */
const istVerworfen = (grund) => VERWORFEN_RE.test(String(grund || ''));
/**
 * The ids of the findings under „BEFUNDE:“ of a collected build's prompt. The workflow tool indents the prompt by two spaces;
 * without them, every line `<id> (<paket>) [<schwere>] …` after the line „BEFUNDE:“ is one finding (a continuation line of a
 * multi-line problem is none). Pure.
 */
function befundeImPrompt(prompt) {
  const lines = String(prompt || '').split(/\r?\n/).map((l) => l.replace(/^ {2}/, ''));
  const i = lines.findIndex((l) => l.trimEnd() === 'BEFUNDE:');
  if (i < 0) return [];
  const ids = [];
  for (const l of lines.slice(i + 1)) {
    const m = /^(\S+) \([^)]*\) \[[\w-]+\]/.exec(l);
    if (m && !ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * The finding ids of `ids` a text names, each with its passage (from its full id to the next full id of the list): the full id
 * („R13-G1-B1“, never inside „R13-G1-B10“) and short forms after a full id („R13-KF1-B1, B2“, „R13-G30-B1, -B4“, „R13-G1-B3
 * und B4“; they share the passage of that id). Pure. → Map(id → passage)
 */
function kuerzelStellen(text, ids) {
  const s = String(text || '');
  const voll = [];
  for (const id of ids) for (const m of s.matchAll(new RegExp(`(^|[^\\w-])${esc(id)}(?!\\w)`, 'g'))) voll.push({ id, pos: m.index + m[1].length });
  voll.sort((a, b) => a.pos - b.pos);
  const stelle = (pos) => {
    const next = voll.find((x) => x.pos > pos);
    return s.slice(pos, next ? next.pos : s.length);
  };
  const out = new Map();
  for (const x of voll) if (!out.has(x.id)) out.set(x.id, stelle(x.pos));
  for (const m of s.matchAll(/(?:^|[^\w-])(R\d+-[A-Z0-9]+-)[A-Z]+\d+((?:\s*(?:,|und|\/)\s*-?[A-Z]+\d+(?![\w-]))+)/g)) {
    for (const k of m[2].matchAll(/-?([A-Z]+\d+)/g)) {
      const id = m[1] + k[1];
      if (ids.includes(id) && !out.has(id)) out.set(id, stelle(m.index + m[0].indexOf(m[1])));
    }
  }
  return out;
}
/** The finding ids of `ids` a text names (kuerzelStellen without the passages). Pure. */
const kuerzelIn = (text, ids) => new Set(kuerzelStellen(text, ids).keys());
/** A passage of `done` that says the finding was already done elsewhere („war schon mit G27 erledigt“): no fix of the round. */
const SCHON_ERLEDIGT = /\b(schon|bereits)\b[^.;]*\berledigt\b/i;
/**
 * One collected build (Anf. 5): gesammelt = findings under „BEFUNDE:“; behoben = their ids in `done`, unless the passage says
 * the finding was already done (SCHON_ERLEDIGT, as the round documents count it); übersprungen = their ids in `skipped` or
 * already done, and not fixed (an entry of `skipped` may name several ids, all with its reason); verworfen = of the skipped,
 * the ids whose entry names a word of VERWORFEN. Pure. → { befunde, behoben, uebersprungen, verworfen, ohneEintrag: [ids] }
 */
function sammelBau({ prompt, done, skipped }) {
  const ids = befundeImPrompt(prompt);
  const txt = (e) => (typeof e === 'string' ? e : JSON.stringify(e));
  const behoben = new Set();
  const erledigt = new Set();
  for (const d of done || []) for (const [id, stelle] of kuerzelStellen(txt(d), ids)) (SCHON_ERLEDIGT.test(stelle) ? erledigt : behoben).add(id);
  const ueber = new Set([...erledigt].filter((id) => !behoben.has(id)));
  const verworfen = new Set();
  for (const e of skipped || []) {
    for (const id of kuerzelIn(txt(e), ids)) {
      if (behoben.has(id)) continue;
      ueber.add(id);
      if (istVerworfen(txt(e))) verworfen.add(id);
    }
  }
  return { befunde: ids.length, behoben: behoben.size, uebersprungen: ueber.size, verworfen: verworfen.size, ohneEintrag: ids.filter((id) => !behoben.has(id) && !ueber.has(id)) };
}
/**
 * The collected rounds of a selection: per round (the step key sammel-<tag>, the newest finished collected build) its counts,
 * and the sums with the share discarded as unnecessary (of all collected findings). Pure.
 */
function sammelrunden(records) {
  const by = new Map();
  for (const r of records.filter((x) => x.kind === 'sammel-bau' && x.sammel)) {
    const k = `${r.run}|${r.pkey}`;
    const p = by.get(k);
    if (!p || (r.finished && (!p.finished || r.tStart > p.tStart))) by.set(k, r);
  }
  const runden = [...by.values()].sort((a, b) => (a.tStart < b.tStart ? -1 : 1)).map((r) => ({ runde: r.pkey, lauf: r.lauf, run: r.run, fertig: !!r.finished, ...r.sammel }));
  const s = (k) => sum(runden.map((x) => x[k]));
  const gesammelt = s('befunde');
  return { runden: runden.length, gesammelt, behoben: s('behoben'), uebersprungen: s('uebersprungen'), verworfen: s('verworfen'), quote: gesammelt ? s('verworfen') / gesammelt : null, liste: runden };
}

// ------------------------------------------------------------------------------------------------ close per package (Anf. 6)
const istAbschluss = (k) => k === 'abschluss' || k === 'abschluss2' || k === 'ruecknahme';
/**
 * The close per counted package (Rang 13): output tokens of its close steps (abschluss, abschluss2, ruecknahme; from the T1
 * calls) and the review texts written (Write characters at *PRUEFUNG*.md). Mean over the packages like the column „Abschluss“
 * of „T7 Ausgabe-kTok je Schritt“. Pure.
 */
function abschlussJePaket(E, P) {
  const rows = P.map((p) => {
    const rs = E.filter((r) => r.pkey === p.key && istAbschluss(r.kind));
    const out = sum(rs.flatMap((r) => ((r.t1 && r.t1.aufrufe) || []).map((c) => c[1] || 0)));
    const pruef = sum(rs.map((r) => (r.t1 && r.t1.pruefTexte) || 0));
    return { key: p.key, out, pruefTexte: pruef };
  });
  const n = rows.length;
  const outs = rows.map((r) => r.out);
  return { n, outMittel: n ? sum(outs) / n : null, out: spanne(outs), pruefMittel: n ? sum(rows.map((r) => r.pruefTexte)) / n : null, liste: rows };
}

// ------------------------------------------------------------------------------------------------ product and tool (Anf. 7)
/**
 * Product and tool packages (Durchsicht Punkt 1): product when the package commit changes a file under src/ (`p.src` from git),
 * tool otherwise; without a commit „unbestimmt“, not counted. Wall time (minutes of the steps) and dollars as median with range.
 * Pure.
 */
function produktWerkzeug(P) {
  const klasse = (ps) => ({ n: ps.length, min: spanne(ps.map((p) => p.min)), kosten: spanne(ps.map((p) => p.cost)), pakete: ps.map((p) => p.key) });
  return { produkt: klasse(P.filter((p) => p.src === true)), werkzeug: klasse(P.filter((p) => p.src === false)), unbestimmt: P.filter((p) => p.src !== true && p.src !== false).map((p) => p.key) };
}

// ------------------------------------------------------------------------------------------------ bound of the method (Anf. 8)
/**
 * Base of the bound (W-E4, Auslegung der Leitung nach V472, Vorschlag, unbestätigt) over Los G to M: `npm run messung -- --lauf
 * g,k,kd,r13m` (Sicherung 2026-11-11; r13m = Los M Teil 1 wf_53882b7a-451 and Teil 2 wf_5efe1aa9-79e), r13-wk1, 2026-11-12.
 * majors = (i) majors of Prüfung 1 per finished `direkt` package, 4 in 37 (as H2-E7 and effortProbe.basisMajors; all 51
 * packages 10/51 = 0.20; G+K+KD alone 0.17 and 0.21); rote = (ii) real reds first found in the Los acceptance per package of
 * the runs with an acceptance, 8 in 43 (Los M Teil 1 had none); fehlt = (iii) „fehlt oder anders gebaut“ per delivered wish,
 * 0 of 67 (V477 reported and taken back, W-E5).
 */
const SCHRANKE_BASIS = {
  majors: 4 / 37,
  rote: 8 / 43,
  fehlt: 0,
  quelle: 'npm run messung -- --lauf g,k,kd,r13m (Sicherung 2026-11-11), r13-wk1',
  datum: '2026-11-12',
};
const SCHRANKE_MIN = 10;
const KENNZAHL_NAME = { majors: 'Majors', rote: 'echte Rote', fehlt: 'fehlt/anders' };
/**
 * One figure of the bound (W-E4, as probeSchranke of the engine): rest = all counted cases without the largest group (the
 * package with the most majors, the spec with the most reds, the first wish); N = max(n, 10); torn when rest ≥ 1 and rest /
 * (N − 1) > 1.5 × base (equal is not torn; the tolerance only absorbs rounding). Pure.
 */
function schrankeKennzahl(gruppen, n, basis) {
  const g = gruppen.filter((x) => x > 0);
  const gesamt = sum(g);
  const rest = gesamt - (g.length ? Math.max(...g) : 0);
  const N = Math.max(n, SCHRANKE_MIN);
  const wert = rest / (N - 1);
  const gerissen = rest >= 1 && wert - 1.5 * basis > 1e-9;
  return { gesamt, rest, n, N, wert, basis, grenze: 1.5 * basis, urteil: gerissen ? 'gerissen' : 'gehalten' };
}
/**
 * The bound of the method (D-1, W-E4) from its counters and base. `z`: { pakete (counted packages), majors: [per direkt
 * package], direktN, rote: [real reds per spec] | null (no Los acceptance), roteN (packages of runs with one), fehlt: number of
 * counting reports, wuensche (delivered wishes) }. → { majors, rote, fehlt, gerissen: [names], text } Pure.
 */
function schranke(z, basis = SCHRANKE_BASIS) {
  const k = {
    majors: schrankeKennzahl(z.majors || [], z.direktN || 0, basis.majors),
    rote: z.rote ? schrankeKennzahl(z.rote, z.roteN || 0, basis.rote) : null,
    // the first report counts as the largest group (a single wish never trips)
    fehlt: schrankeKennzahl(Array.from({ length: z.fehlt || 0 }, () => 1), z.wuensche || 0, basis.fehlt),
  };
  const gerissen = ['majors', 'rote', 'fehlt'].filter((x) => k[x] && k[x].urteil === 'gerissen');
  let text;
  if (gerissen.length) {
    text = `Schranke gerissen (${gerissen.map((x) => KENNZAHL_NAME[x]).join(', ')}) → voller Weg für Schnellweg, Bündeln und eine Prüfrunde${gerissen.includes('rote') ? ' und pruefwegBekannt aus' : ''}`;
  } else text = `Schranke gehalten (${z.pakete} ${z.pakete === 1 ? 'Paket' : 'Pakete'}, ${z.pakete >= SCHRANKE_MIN ? 'bestätigt' : `bestätigt ab ${SCHRANKE_MIN}`})`;
  return { ...k, gerissen, bestaetigt: !gerissen.length && z.pakete >= SCHRANKE_MIN, text };
}
/**
 * Counters (i) and (ii) of the bound from the records `E` and packages `P` of a selection: majors of Prüfung 1 per finished
 * `direkt` package (rows of schritte.cjs `schranken`), real reds of the Los acceptance per spec and the packages of the runs
 * with an acceptance. Pure.
 */
function schrankeZaehler(E, P, schrankenRows) {
  const direkt = schrankenRows.filter((x) => x.mode === 'direkt');
  const suiten = E.filter((r) => r.kind === 'suite' && r.res && Array.isArray(r.res.rot));
  const jeSpec = {};
  // per spec file (a red case names spec:line)
  for (const x of suiten.flatMap((r) => r.res.rot).filter((x) => !x.wackelig)) {
    const spec = String(x.spec || '?').replace(/:\d+(:\d+)?$/, '');
    jeSpec[spec] = (jeSpec[spec] || 0) + 1;
  }
  const mitAbnahme = new Set(suiten.map((r) => r.run));
  const runVon = new Map(E.filter((r) => r.pkey).map((r) => [r.pkey, r.run]));
  return { pakete: P.length, majors: direkt.map((x) => x.majors), direktN: direkt.length, rote: suiten.length ? Object.values(jeSpec) : null, roteN: P.filter((p) => mitAbnahme.has(runVon.get(p.key))).length, jeSpec };
}

// ------------------------------------------------------------------------------------------------ register (W-E5)
/**
 * The V rows of the register (docs/runde12/EIGENTUEMER-VORGABEN.md) with the columns „Beleg“ and „Offen“ of their table. Pure.
 * → [{ v, beleg, offen }]
 */
function registerZeilen(text) {
  const out = [];
  let col = null;
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
  for (const l of String(text || '').split(/\r?\n/)) {
    if (!l.startsWith('|')) {
      col = null;
      continue;
    }
    const c = cells(l);
    if (c.includes('Beleg') && c.includes('Offen')) {
      col = { beleg: c.indexOf('Beleg'), offen: c.indexOf('Offen'), n: c.length };
      continue;
    }
    if (!col || !/^V\d+$/.test(c[0])) continue;
    // a cell with an unescaped | would shift the columns: take Beleg and Offen from the end
    const off = c.length - col.n;
    out.push({ v: c[0], beleg: c[col.beleg + off] || '', offen: c[col.offen + off] || '' });
  }
  return out;
}
/** Commit-like words of a cell (7 to 40 hex digits). */
const commitsIn = (s) => [...String(s || '').matchAll(/(?:^|[^0-9a-f])([0-9a-f]{7,40})(?![0-9a-f])/g)].map((m) => m[1]);
/**
 * „Fehlt oder anders gebaut“ (W-E5): delivered = a V row whose „Beleg“ or marking names a package commit of the counted runs;
 * a report counts when its marking `RM fehlt (N…, <commit>)` or `RM anders (N…, <commit>)` names such a commit and no later
 * `RM zurückgenommen (N…)` in the same row takes it back. Pure.
 * @param {{ v, beleg, offen }[]} rows @param {string[]} commits full package commits → { wuensche, faelle: [{ v, art, n, commit }] }
 */
function fehltAnders(rows, commits) {
  const voll = commits.filter(Boolean).map((c) => c.toLowerCase());
  const istPaket = (c) => c.length >= 7 && voll.some((x) => x.startsWith(c.toLowerCase()));
  let wuensche = 0;
  const faelle = [];
  for (const r of rows) {
    const marks = [...r.offen.matchAll(/RM (fehlt|anders|zurückgenommen) \(([^)]*)\)/g)].map((m) => ({ art: m[1], inhalt: m[2] }));
    const genannt = [...commitsIn(r.beleg), ...marks.flatMap((m) => commitsIn(m.inhalt))];
    if (!genannt.some(istPaket)) continue;
    wuensche++;
    const offen = [];
    for (const m of marks) {
      if (m.art === 'zurückgenommen') offen.pop();
      else {
        const c = commitsIn(m.inhalt).find(istPaket);
        offen.push(c ? { v: r.v, art: m.art, n: (m.inhalt.match(/N\d+/) || [null])[0], commit: c } : null);
      }
    }
    faelle.push(...offen.filter(Boolean));
  }
  return { wuensche, faelle };
}

// ------------------------------------------------------------------------------------------------ quota (Anf. 9)
/** The values of --kontingent: an even list of percentages 0..100, per week start then end (end ≥ start). Throws otherwise. */
function kontingentWerte(v) {
  const xs = String(v || '').split(',').map((x) => x.trim()).filter(Boolean).map(Number);
  if (!xs.length || xs.length % 2 || xs.some((x) => !Number.isFinite(x) || x < 0 || x > 100)) throw new Error(`--kontingent erwartet Paare <anfang>,<ende> in Prozent (0 bis 100), nicht „${v}“`);
  for (let i = 0; i < xs.length; i += 2) if (xs[i + 1] < xs[i]) throw new Error(`--kontingent: Ende ${xs[i + 1]} vor Anfang ${xs[i]} in Woche ${i / 2 + 1}`);
  return xs;
}
/** Use of the weekly quota (D-5): the sum of end − start per week in points, per finished package; null without the option. */
function kontingent(werte, pakete) {
  if (!werte) return null;
  let punkte = 0;
  for (let i = 0; i < werte.length; i += 2) punkte += werte[i + 1] - werte[i];
  return { punkte, wochen: werte.length / 2, jePaket: pakete ? punkte / pakete : null };
}

// ------------------------------------------------------------------------------------------------ models (Anf. 11)
const FAMILIEN = ['opus', 'sonnet', 'fable'];
/** Agents, calls, output tokens and dollars per price family (rec.fam) over the records of the cost rows. Pure. */
function modelle(E) {
  const o = Object.fromEntries(FAMILIEN.map((f) => [f, { agenten: 0, aufrufe: 0, out: 0, kosten: 0 }]));
  for (const r of E) {
    const x = o[r.fam];
    if (!x) continue;
    x.agenten++;
    x.aufrufe += r.calls || 0;
    x.out += (r.tok && r.tok.out) || 0;
    x.kosten += r.cost || 0;
  }
  return o;
}

module.exports = {
  MIN, VERWORFEN, istVerworfen, befundeImPrompt, kuerzelStellen, kuerzelIn, SCHON_ERLEDIGT, sammelBau, sammelrunden, abschlussJePaket, produktWerkzeug,
  SCHRANKE_BASIS, SCHRANKE_MIN, schrankeKennzahl, schranke, schrankeZaehler, registerZeilen, commitsIn, fehltAnders,
  kontingentWerte, kontingent, FAMILIEN, modelle, median, spanne,
};
