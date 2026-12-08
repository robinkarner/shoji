// Key figures per run and the comparison between runs (Paket r13-h8 Anf. 1, 3, 4; Fahrplan §3.10 P7, §5.9): the entry of
//
//   npm run messung -- --lauf <id>[,<id>…] [--vergleich <id>[,<id>…]] [--quelle <ordner>|laufend] [--planung <wf>,…]
//                      [--pakete <key>,…] [--vergleich-pakete <key>,…] [--tabelle <datei>] [--ohne-orientierung]
//                      [--kontingent <anfang>,<ende>[,<anfang>,<ende>…]]
//   npm run messung -- --liste [--quelle …]          the runs of the source
//
// r13-wk1 (Auftrag runde13-werkzeug „Paket W1 · Messung nach N149“): new rows with the letter of the rank or finding in front
// (R4, R13, R14, R16, D-1, D-5) under figures.w1 of kennzahlen.json – the Leitung's cost from the main sessions in the active
// sections of the runs and its triggers, Robin's waiting time, the collected rounds, the close, product and tool packages, the
// bound of the method, the weekly quota (--kontingent, percent per week), the models per price family; rules in
// scripts/messung/leitung.cjs and scripts/messung/los.cjs. Sonnet cache reads cost 0.10 $ (note under the table).
//
// r13-wk3 (Auftrag runde13-werkzeug „Paket W3 · Last am PC nach N157“): three new rows N157 (load factor per package, tool
// time and wall time raw and cleaned), the section „6. Last am PC je Paket“ and figures.last in kennzahlen.json; the rules in
// scripts/messung/lastfaktor.cjs. --last <datei.jsonl>[,…] takes these files of the load writer (scripts/messung/last.mjs)
// instead of all under .werkstatt/last/; reference runs (scripts/messung/referenz.mjs) always from .werkstatt/last/.
//
// r13-t1 (Auftrag runde13-harness2 „Paket T1 · Messung je Schritt, nur fertige Pakete“): only finished packages count (a close
// with a commit or a rollback); running and halted ones stand in the row „nicht gezählt“ with their steps, and their agents
// count in no figure. --pakete keeps only the named packages of --lauf (KL1, kl1 or r13-kl1), --vergleich-pakete those of
// --vergleich; then the Los end counts in no figure but its own row, spread over all finished packages of the run. New rows,
// the letter of the H2 package in front (T1 base, T2 Abschlusslauf, T3 Leerlauf, T4 Geometrie, T5 Anlauf, T6 Ausgabe, T7
// Denkaufwand): wall time per step (Analyse2 §1 Tabelle A), activities (Tabelle B), model time, output, bounds and probe, the
// final runs; the figures in kennzahlen.json under figures.t1, the rules in scripts/messung/schritte.cjs.
//
// Taken over, not re-invented: the figures of .werkstatt/messung/h1-04-kennzahlen.mjs (Analyse §7 targets and bounds,
// Fahrplan §2.3 G-22a, §3.6, P0a Punkt 5, the V458 base per size class, the immediate fixes one by one) and the aggregates of
// .werkstatt/harness/c-04-auswertung.cjs (the key set of c-kennzahlen.json: time per group, cost per group, base, output and
// cache rebuild cost, fixes, reads before the first edit). New in H8: e = waiting at the lock from
// .werkstatt/sperren/protokoll.jsonl (r13-h3a; left out with a note when the protocol is missing), the calls of the code map,
// the orientation through scripts/messung/orientierung.cjs and, with --vergleich, the change per figure („Kennzahlen je
// Hebel“: the letter in front of each row names the lever of Analyse §7) and the V458 line „um x % schneller, um y %
// sparsamer“ per size class.
// Input: the data set of scripts/messung/agenten.cjs (backup or live transcripts) and git (read-only). Output: the table in the
// format of docs/nachweise/runde13/r13-h1/MESSUNG.md on stdout and in .werkstatt/messung/<lauf>/messung.md, raw data
// (datensatz.json, kennzahlen.json, orientierung.json) in the same folder; with --vergleich each run's folder keeps its own
// table and the comparison goes to .werkstatt/messung/<lauf>/messung-gegen-<vergleich>.md; --tabelle writes the printed
// table to one more file.
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const A = require('./agenten.cjs');
const L = require('./los.cjs');
const LF = require('./lastfaktor.cjs');
const LT = require('./leitung.cjs');
const O = require('./orientierung.cjs');
const S = require('./schritte.cjs');

const REPO = A.REPO;
const SPERRE = path.join(REPO, '.werkstatt/sperren/protokoll.jsonl');
const REGISTER = path.join(REPO, 'docs/runde12/EIGENTUEMER-VORGABEN.md');
const MIN = 60000;
const NL = '\n';
const TEST = ['test', 'check', 'types', 'messung', 'mon-test', 'export', 'mon-export'];

const med = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const waitMs = (r) => sum(TEST.map((c) => r.timeCat[c] || 0));
const gitIn = (repo) => (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// ------------------------------------------------------------------------------------------------ packages
const isPkgStep = (r) => !!r.kind && !/^(abschluss|sammel)/.test(r.pkey || '');

/**
 * Packages of a data set (h1-04): steps, mode (direkt / anlauf), minutes, cost, fix, waiting, reading time, Prüfung 1; since
 * r13-t1 whether it is finished (fertig, fertigWie: a close with a commit or a rollback, scripts/messung/schritte.cjs). Pure.
 */
function paketeAus(records) {
  const pk = new Map();
  for (const r of records.filter(isPkgStep)) {
    if (!pk.has(r.pkey)) pk.set(r.pkey, []);
    pk.get(r.pkey).push(r);
  }
  const out = [];
  for (const [key, rs] of pk) {
    rs.sort((a, b) => (a.tStart < b.tStart ? -1 : 1));
    // the close after a repair is abschluss2 (engine), its commit counts the same
    const abs = rs.find((r) => /^abschluss/.test(r.kind) && r.res && r.res.commit);
    const f = S.fertigAus(rs);
    const p = {
      key, lauf: rs[0].lauf, mode: rs.some((r) => r.kind === 'anlauf') ? 'anlauf' : 'direkt', steps: rs.map((r) => r.kind), commit: abs ? abs.res.commit : null, fertig: f.fertig, fertigWie: f.wie, start: rs[0].tStart,
      min: sum(rs.map((r) => r.activeMs)) / MIN, cost: sum(rs.map((r) => r.cost)), nb: rs.some((r) => r.kind === 'nachbesserung'),
      waitMin: sum(rs.map(waitMs)) / MIN,
    };
    const bf = rs.filter((r) => r.kind === 'bau').find((r) => r.firstEdit);
    p.leseMin = bf ? bf.firstEdit.activeMs / MIN : null;
    const p1 = rs.find((r) => r.kind === 'pruefung1' && r.res);
    p.p1 = p1 ? { urteil: p1.urteil, sev: p1.res.sev } : null;
    out.push(p);
  }
  return out;
}

/** The package commit from its subject „Runde <n> Paket <X>: …“ (newest first), key r13-k1 → K1. */
function commitOfMsg(log, key) {
  const x = key.replace(/^r1\d-/, '').toLowerCase();
  const l = log.find((c) => {
    const m = c.match(/^\w+ Runde \d+ Paket ([^:]+):/);
    return m && m[1].toLowerCase().replace(/\+/g, '') === x;
  });
  return l ? l.split(' ')[0] : null;
}

/** Commit, changed files and lines (git show --numstat) and the growth of docs/STAND.md per package (h1-04). */
function paketGit(pkgs, git) {
  let log = null;
  let logAll = null;
  const byMsg = (key) => {
    log = log || git(['log', '--format=%H %s', 'HEAD']).split(NL).filter(Boolean);
    let c = commitOfMsg(log, key);
    if (!c) {
      logAll = logAll || git(['log', '--format=%H %s', '--all']).split(NL).filter(Boolean);
      c = commitOfMsg(logAll, key);
    }
    return c;
  };
  for (const p of pkgs) {
    let commit = p.commit;
    try {
      commit = commit ? git(['rev-parse', commit]).trim() : byMsg(p.key);
    } catch {
      commit = byMsg(p.key);
    }
    p.commit = commit;
    if (!commit) continue;
    const ns = git(['show', '--numstat', '--format=', commit]).split(NL).filter(Boolean).map((l) => l.split('\t'));
    const code = ns.filter((x) => /^(src|tests|scripts)\//.test(x[2]));
    p.files = ns.length;
    // r13-wk1 Anf. 7: a product package changes a file under src/, a tool package none
    p.src = ns.some((x) => /^src\//.test(x[2] || ''));
    p.lines = sum(ns.map((x) => (Number(x[0]) || 0) + (Number(x[1]) || 0)));
    p.codeFiles = code.length;
    p.codeLines = sum(code.map((x) => (Number(x[0]) || 0) + (Number(x[1]) || 0)));
    const st = (rev) => {
      try {
        return git(['show', `${rev}:docs/STAND.md`]).length;
      } catch {
        return null;
      }
    };
    const a = st(commit);
    const b = st(commit + '^');
    p.standDelta = a != null && b != null ? a - b : null;
    p.standPlus = sum(git(['show', '--format=', commit, '--', 'docs/STAND.md']).split(NL).filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.length - 1));
  }
  return pkgs;
}

/**
 * Fahrplan §3.6 „den ganzen Auftrag lesen“ (h1-04): union of the line ranges an agent read from an order file, against its
 * line count at the last commit before the agent started. `linesAt(path, tMs)` → line count or null. Sets r.auftragCover.
 */
function auftragAbdeckung(records, linesAt) {
  for (const r of records) {
    r.auftragCover = null;
    const by = new Map();
    for (const [, p, a, b] of r.auftrag.ranges) {
      if (!by.has(p)) by.set(p, []);
      by.get(p).push([a, b]);
    }
    for (const [p, rs] of by) {
      const n = linesAt(p, Date.parse(r.tStart));
      if (!n) continue;
      rs.sort((x, y) => x[0] - y[0]);
      let cov = 0;
      let end = 0;
      for (const [a, b] of rs) {
        const lo = Math.max(a, end + 1);
        const hi = Math.min(b, n);
        if (hi >= lo) {
          cov += hi - lo + 1;
          end = hi;
        } else end = Math.max(end, Math.min(b, n));
      }
      r.auftragCover = Math.max(r.auftragCover || 0, cov / n);
    }
  }
  return records;
}
/** linesAt from git: the order files' commits (all refs), line count of the file at the newest commit before t. */
function linesAtGit(git) {
  const aufCommits = new Map();
  let cur = null;
  for (const l of git(['log', '--format=@%H %cI', '--name-only', '--all', '--', 'docs/auftraege/']).split(NL)) {
    if (l.startsWith('@')) {
      const [c, t] = l.slice(1).split(' ');
      cur = { c, t: Date.parse(t) };
    } else if (l.trim() && cur) {
      const p = l.trim().toLowerCase();
      if (!aufCommits.has(p)) aufCommits.set(p, []);
      aufCommits.get(p).push(cur);
    }
  }
  const cache = new Map();
  return (p, tMs) => {
    const c = (aufCommits.get(p) || []).filter((x) => x.t <= tMs).sort((a, b) => b.t - a.t)[0];
    if (!c) return null;
    const k = c.c + p;
    if (!cache.has(k)) {
      let n = null;
      try {
        const real = git(['ls-tree', '-r', '--name-only', c.c, '--', 'docs/auftraege/']).split(NL).find((x) => x.toLowerCase() === p);
        n = real ? git(['show', c.c + ':' + real]).split(NL).length : null;
      } catch {
        /* file not at that commit */
      }
      cache.set(k, n);
    }
    return cache.get(k);
  };
}

// ------------------------------------------------------------------------------------------------ figures
/**
 * The figures of one selection (h1-04 `figures`, same definitions), plus the code map calls and the test runs by kind. Pure.
 * @param {{ eng: object[], pkgs: object[], plan: object[] }} sel engine records, packages, planning records
 */
function figures({ eng: E, pkgs: P, plan: planSel }) {
  const bau = E.filter((r) => r.kind === 'bau');
  const bauFE = bau.filter((r) => r.firstEdit);
  const webBau = bau.flatMap((r) => r.testRuns.filter((t) => t.kindRun === 'web'));
  const tscFg = E.flatMap((r) => r.tscRuns.filter((t) => !t.bg && t.d != null));
  const tscPure = tscFg.filter((t) => t.pure);
  const anlaufPk = new Set(P.filter((p) => p.mode === 'anlauf').map((p) => p.key));
  const suite = E.filter((r) => r.kind === 'suite' && r.res && r.res.rot);
  const rot = suite.flatMap((r) => r.res.rot);
  const p1 = E.filter((r) => r.kind === 'pruefung1' && r.res && r.res.sev);
  const red = E.filter((r) => ['bau', 'anlauf', 'nachbesserung', 'sammel-bau', 'fehlersuche', 'suite'].includes(r.kind)).flatMap((r) => r.redCases);
  const redC = red.filter((x) => x.closed);
  const z = bau.filter((r) => r.zuege && r.zuege.firstEdit).map((r) => r.zuege);
  const arts = {};
  for (const r of E) for (const t of r.testRuns) arts[t.art] = (arts[t.art] || 0) + 1;
  const karte = {};
  for (const r of E) for (const k of r.karteRuns || []) karte[k.befehl] = (karte[k.befehl] || 0) + 1;
  return {
    agenten: E.length, pakete: P.length, stunden: sum(E.map((r) => r.activeMs)) / 3.6e6, kosten: sum(E.map((r) => r.cost)),
    // Analyse §7, Zielwerte
    h_testwarten_bau: sum(bau.map(waitMs)) / Math.max(1, sum(bau.map((r) => r.activeMs))),
    h_web_je_bau: webBau.length / Math.max(1, bau.length), h_repeat_je_bau: webBau.filter((t) => t.rep > 1).length / Math.max(1, bau.length),
    k_neuaufbau_100: (100 * sum(E.map((r) => r.misses.length))) / Math.max(1, E.length), k_neuaufbau_kosten: sum(E.map((r) => r.missCost)),
    l_abschluss_suite_doku: sum(E.filter((r) => ['abschluss', 'suite', 'doku'].includes(r.kind)).map((r) => r.cost)),
    l_fehlersuche: sum(E.filter((r) => r.kind === 'fehlersuche').map((r) => r.cost)),
    p_planung_agenten: planSel.length, p_planung_input_mio: sum(planSel.map((r) => r.tok.in + r.tok.cc5 + r.tok.cc1h + r.tok.cr)) / 1e6, p_planung_kosten: sum(planSel.map((r) => r.cost)),
    i_kontext_bau_ktok: med(bauFE.map((r) => r.firstEdit.ctxTok / 1000)),
    j1_nachbesserung: P.filter((p) => p.nb).length / Math.max(1, P.length), j1_n: `${P.filter((p) => p.nb).length}/${P.length}`,
    e3_grundkontext_ktok: med(E.map((r) => r.baseCtx / 1000)),
    e2a_orient_bau_nach_anlauf_ktok: med(bauFE.filter((r) => anlaufPk.has(r.pkey)).map((r) => r.firstEdit.ctxTok / 1000)),
    begleit_min_je_paket_median: med(P.map((p) => p.min)), begleit_kosten_je_paket_mittel: mean(P.map((p) => p.cost)),
    // Schranken
    s_rot_los_abnahme: rot.length, s_rot_echt: rot.filter((x) => !x.wackelig).length, s_rot_wackelig: rot.filter((x) => x.wackelig).length, s_suiten: suite.length,
    s_blocker_p1_je_paket: sum(p1.map((r) => r.res.sev.blocker || 0)) / Math.max(1, p1.length), s_pakete_mit_blocker: p1.filter((r) => r.res.sev.blocker).length, s_p1: p1.length,
    s_major_p1_je_paket: sum(p1.map((r) => r.res.sev.major || 0)) / Math.max(1, p1.length),
    s_neue_handtests: sum(E.filter((r) => ['bau', 'anlauf', 'nachbesserung', 'sammel-bau', 'fehlersuche', 'suite', 'doku'].includes(r.kind)).map((r) => (r.res && r.res.handtests) || 0)),
    s_fehlersuche_faelle: red.length, s_fehlersuche_gruen: redC.length, s_fehlersuche_median_min: med(redC.map((x) => x.ms / MIN)),
    s_fehlersuche_ueber30: redC.filter((x) => x.ms > 30 * MIN).length, s_fehlersuche_ueber30_mit_offenen: red.filter((x) => x.ms > 30 * MIN).length,
    s_fehlersuche_max_min: red.length ? Math.max(...red.map((x) => x.ms / MIN)) : null,
    // Fahrplan §2.3 (G-22a)
    g22a_anteil_mehrfach: sum(z.map((x) => x.multi)) / Math.max(1, sum(z.map((x) => x.calls))), g22a_aufrufe_median: med(z.map((x) => x.calls)), g22a_n: z.length,
    // Fahrplan §3.6
    tsc_s_median: med(tscPure.map((t) => t.d)), tsc_s_mittel: mean(tscPure.map((t) => t.d)), tsc_n: tscPure.length, tsc_alle_n: tscFg.length + E.flatMap((r) => r.tscRuns.filter((t) => t.bg)).length,
    betroffen_je_bau: bau.flatMap((r) => r.testRuns.filter((t) => t.art === 'betroffen')).length / Math.max(1, bau.length),
    auftrag_ganz_anteil: E.filter((r) => r.auftragCover >= 0.9).length / Math.max(1, E.length), auftrag_haelfte_anteil: E.filter((r) => r.auftragCover >= 0.5).length / Math.max(1, E.length), auftrag_ohne_bereich: E.filter((r) => r.auftrag.ganz > 0).length, auftrag_gelesen_anteil: E.filter((r) => r.auftrag.ganz + r.auftrag.teil + r.auftrag.suche > 0).length / Math.max(1, E.length),
    stand_zuwachs_median: med(P.map((p) => p.standDelta)), stand_plus_median: med(P.map((p) => p.standPlus)),
    testlaeufe_nach_art: arts,
    // H8: calls of the code map (§5.9)
    karte_je_bau: sum(bau.map((r) => (r.karteRuns || []).length)) / Math.max(1, bau.length),
    karte_vor_aenderung_je_bau: sum(bau.map((r) => (r.karteRuns || []).filter((k) => k.vorAenderung).length)) / Math.max(1, bau.length),
    karte_nach_befehl: karte,
  };
}

/** V458 base per size class (h1-04): packages of one mode (or all). Pure. */
function v458(pkgs, mode) {
  const P = pkgs.filter((p) => !mode || p.mode === mode);
  return {
    n: P.length, dateien: med(P.map((p) => p.files)), zeilen: med(P.map((p) => p.lines)), codeZeilen: med(P.map((p) => p.codeLines)),
    minMed: med(P.map((p) => p.min)), minMittel: mean(P.map((p) => p.min)), kostenMittel: mean(P.map((p) => p.cost)), kostenMed: med(P.map((p) => p.cost)),
    nb: P.length ? P.filter((p) => p.nb).length / P.length : null, leseMin: med(P.map((p) => p.leseMin)), warteMin: med(P.map((p) => p.waitMin)), warteSumH: sum(P.map((p) => p.waitMin)) / 60,
  };
}

// „genau ein kleiner, örtlicher Fehler“ (h1-04): rule part = Prüfung 1 names exactly one non-minor finding and no blocker;
// manual part = the fix described in that finding lies in one place. Manual „nicht örtlich“ with reason:
const NICHT_OERTLICH = {
  'r13-s6': 'Ursache unbekannt („Vergleichen, was … anders hinterlassen“), keine Stelle benannt',
  'r13-u8': 'derselbe Fehler auf vier Wegen (advanceStage, Taste W, stageDropPatch, placeInSlot)',
};
/** The immediate fixes one by one and the gain of a collected round (h1-04 Anf. 6). Pure. */
function nachbesserungen(records) {
  const runOrder = new Map();
  for (const r of records.filter((x) => x.kind)) {
    if (!runOrder.has(r.run)) runOrder.set(r.run, []);
    runOrder.get(r.run).push(r);
  }
  for (const rs of runOrder.values()) rs.sort((a, b) => (a.tStart < b.tStart ? -1 : 1));
  const rows = [];
  const seen = new Set();
  for (const nb of records.filter((r) => r.kind === 'nachbesserung').sort((a, b) => (a.tStart < b.tStart ? -1 : 1))) {
    if (seen.has(nb.pkey)) continue;
    seen.add(nb.pkey);
    const steps = records.filter((r) => r.pkey === nb.pkey && (r.kind === 'nachbesserung' || r.kind === 'nachpruefung'));
    const p1 = records.find((r) => r.pkey === nb.pkey && r.kind === 'pruefung1' && r.res);
    const sev = (p1 && p1.res.sev) || {};
    const nonMinor = (sev.major || 0) + (sev.blocker || 0);
    const regel = nonMinor === 1 && !sev.blocker;
    const klein = regel && !NICHT_OERTLICH[nb.pkey];
    const tEnd = steps.map((r) => r.tEnd).sort().pop();
    const order = runOrder.get(nb.run);
    const sammel = order.find((r) => r.kind === 'sammel-bau' && r.tStart > tEnd);
    const between = sammel ? [...new Set(order.filter((r) => r.tStart > tEnd && r.tStart < sammel.tStart && isPkgStep(r) && r.pkey !== nb.pkey).map((r) => r.pkey))] : [];
    // does a package in between touch a file this fix touched? (from the edits in the transcripts)
    const fixFiles = new Set(steps.flatMap((r) => r.edits.map((e) => e[1])).filter((p) => /^(src|tests|scripts)\//.test(p)));
    const touched = between.filter((k) => records.some((r) => r.pkey === k && r.edits.some((e) => fixFiles.has(e[1]))));
    const nbR = steps.filter((r) => r.kind === 'nachbesserung');
    const orientMs = sum(nbR.map((r) => (r.firstEdit ? r.firstEdit.activeMs : r.activeMs)));
    rows.push({
      key: nb.pkey, lauf: nb.lauf, sev, regel, klein, grund: NICHT_OERTLICH[nb.pkey] || (sev.blocker ? 'blocker' : nonMinor > 1 ? `${nonMinor} deutliche Befunde` : ''),
      sammel: !!sammel, sammelLabel: sammel ? sammel.label : null, zwischen: between.length, stoert: touched.length,
      nbMin: sum(nbR.map((r) => r.activeMs)) / MIN, npMin: sum(steps.filter((r) => r.kind === 'nachpruefung').map((r) => r.activeMs)) / MIN, nbOrientMin: orientMs / MIN,
    });
  }
  const qual = rows.filter((x) => x.klein && x.sammel && x.stoert === 0);
  const engMin = sum(records.filter((r) => r.kind && r.lauf !== 'planung').map((r) => r.activeMs)) / MIN;
  const gewinn = {
    faelle: rows.length, klein: rows.filter((x) => x.klein).length, sammel: rows.filter((x) => x.sammel).length, beides: qual.length,
    minGerechnet: sum(qual.map((x) => x.nbOrientMin + x.npMin)), minObergrenze: sum(qual.map((x) => x.nbMin + x.npMin)), engineMin: engMin,
  };
  gewinn.anteilGerechnet = engMin ? gewinn.minGerechnet / engMin : null;
  gewinn.anteilObergrenze = engMin ? gewinn.minObergrenze / engMin : null;
  return { rows, gewinn };
}

// c-04 groups of the time categories and of the cost categories
const GROUP = {
  test: 'Tests/Messen', check: 'Tests/Messen', types: 'Tests/Messen', messung: 'Tests/Messen', 'mon-test': 'Tests/Messen',
  export: 'Export/Build', 'mon-export': 'Export/Build', 'mon-other': 'Warten sonst',
  browser: 'Browser', web: 'Web', lesen: 'Lesen/Suchen', 'lesen-code': 'Lesen/Suchen', 'lesen-doku': 'Lesen/Suchen', 'lesen-werkstatt': 'Lesen/Suchen', 'lesen-sonst': 'Lesen/Suchen', bild: 'Lesen/Suchen', schreiben: 'Schreiben', git: 'Git',
  node: 'Sonst', 'sonst-bash': 'Sonst', 'sonst-werkzeug': 'Sonst', 'bg-start': 'Sonst', modell: 'Modell',
};
const CGROUP = { lesen: 'Lesen: sonst', 'lesen-code': 'Lesen: Code (src, tests, scripts, Konfig)', 'lesen-doku': 'Lesen: Doku (docs, *.md)', 'lesen-werkstatt': 'Lesen: Werkstatt/Logs/Testausgaben', 'lesen-sonst': 'Lesen: sonst', bild: 'Bilder', test: 'Test-/Prüf-Ausgaben', check: 'Test-/Prüf-Ausgaben', types: 'Test-/Prüf-Ausgaben', messung: 'Test-/Prüf-Ausgaben', 'mon-test': 'Test-/Prüf-Ausgaben', export: 'Export-Ausgaben', 'mon-export': 'Export-Ausgaben', browser: 'Browser-Ausgaben', git: 'git-Ausgaben', schreiben: 'Edit/Write-Bestätigungen', 'eigene-ausgabe': 'eigene Ausgaben im Kontext', web: 'Web' };
/** The key set of .werkstatt/harness/c-kennzahlen.json for engine records (c-04, same definitions; hours where c-04 has hours). Pure. */
function c04(eng) {
  const h = (ms) => ms / 3600000;
  const modelBefore = (r, cats) => sum(cats.map((c) => r.modelByNext[c] || 0));
  const engAct = sum(eng.map((r) => r.activeMs));
  const g = {};
  for (const r of eng) for (const [k, v] of Object.entries(r.timeCat)) g[GROUP[k] || 'Sonst'] = (g[GROUP[k] || 'Sonst'] || 0) + v;
  const allG = { ...g, mRead: sum(eng.map((r) => modelBefore(r, ['lesen', 'bild', 'lesen-code', 'lesen-doku', 'lesen-werkstatt', 'lesen-sonst']))), mWrite: sum(eng.map((r) => modelBefore(r, ['schreiben']))), act: engAct };
  const cg = {};
  const tg = {};
  for (const r of eng) {
    for (const [k, v] of Object.entries(r.costCat)) cg[CGROUP[k] || 'sonstige Werkzeug-Ausgaben'] = (cg[CGROUP[k] || 'sonstige Werkzeug-Ausgaben'] || 0) + v;
    for (const [k, v] of Object.entries(r.tokCat)) tg[CGROUP[k] || 'sonstige Werkzeug-Ausgaben'] = (tg[CGROUP[k] || 'sonstige Werkzeug-Ausgaben'] || 0) + v;
  }
  const nb = eng.filter((r) => ['nachbesserung', 'nachpruefung'].includes(r.kind));
  return {
    engAgents: eng.length, engActH: h(engAct), engCost: sum(eng.map((r) => r.cost)), allG: Object.fromEntries(Object.entries(allG).map(([k, v]) => [k, h(v)])),
    missCost: sum(eng.flatMap((r) => r.misses.map((m) => m.extraCost))), baseCost: sum(eng.map((r) => r.baseCost)), outCost: sum(eng.map((r) => r.costOut)), cg, tg,
    nbTime: h(sum(nb.map((r) => r.activeMs))), nbCost: sum(nb.map((r) => r.cost)),
    readsBeforeEdit: eng.filter((r) => r.firstEdit && ['bau', 'anlauf'].includes(r.kind)).map((r) => ({ l: r.label, m: r.firstEdit.activeMs / MIN, n: r.firstEdit.readCalls + r.firstEdit.shellReads + r.firstEdit.grepCalls })),
  };
}

// ------------------------------------------------------------------------------------------------ lock (e)
/** The protocol of the lock (r13-h3a): one JSON object per line, or null when the file is missing. */
function sperrProtokoll(file = SPERRE) {
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf8').split(NL).filter(Boolean).flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
}
/**
 * Waiting at the lock (Analyse §7 e: ≤ 10 % of the run's time): the protocol lines that start while an agent of the selection
 * is active in the line's tree (its working directory; an agent without a known one counts for every tree). A line from
 * another tree belongs to the run working there (a track in its own worktree), so parallel runs are not counted twice. Pure.
 * → { entfaellt?, eintraege, warteMs, maxMs, ueber1s, anteil, agentenMs, liste }
 */
function sperreWarten(lines, eng) {
  if (lines == null) return { entfaellt: 'Sperr-Protokoll fehlt (H3a nicht umgesetzt)' };
  const agentenMs = sum(eng.map((r) => r.activeMs));
  const spans = eng.map((r) => ({ a: Date.parse(r.tStart), b: Date.parse(r.tEnd), cwd: r.cwd || null }));
  const tree = (s) => A.norm(s).replace(/\/+$/, '');
  const hits = [];
  for (const l of lines) {
    const t = Date.parse(l.start);
    if (!Number.isFinite(t)) continue;
    if (!spans.some((s) => s.a <= t && t <= s.b && (!s.cwd || tree(s.cwd) === tree(l.baum || '')))) continue;
    hits.push({ start: l.start, warteMs: Number(l.warteMs) || 0, quelle: l.quelle, befehl: String(l.befehl || '').slice(0, 120), verschachtelt: !!l.verschachtelt });
  }
  if (!hits.length) return { entfaellt: 'kein Eintrag im Zeitraum der Agenten (das Protokoll gibt es seit r13-h3a)', eintraege: 0 };
  const warte = sum(hits.map((x) => x.warteMs));
  return { eintraege: hits.length, warteMs: warte, maxMs: Math.max(...hits.map((x) => x.warteMs)), ueber1s: hits.filter((x) => x.warteMs > 1000).length, anteil: agentenMs ? warte / agentenMs : null, agentenMs, liste: hits };
}

/** Robin's hand tests (tests/HANDTESTS.md): entries, open, waiting, answers (h1-04). Pure. */
function handtests(text) {
  const heads = [...String(text).matchAll(/^### (H-\d+) · .* · (.+)$/gm)].map((m) => ({ id: m[1], status: m[2].trim() }));
  const erledigt = String(text).split(/^## Erledigt/m)[1] || '';
  return {
    eintraege: heads.length, offen: heads.filter((x) => x.status === 'offen').length, wartet: heads.filter((x) => /wartet/.test(x.status)).length,
    rueckmeldungen: heads.filter((x) => !/^(offen|wartet|überholt)/.test(x.status)).length + (erledigt.match(/^### H-/gm) || []).length,
  };
}

// ------------------------------------------------------------------------------------------------ table
const LOC = 'de-DE'; // grouping with a dot like MESSUNG.md of r13-h1 (de-AT groups with a space)
const f0 = (x) => (x == null ? '–' : Math.round(x).toLocaleString(LOC));
const f1 = (x) => {
  if (x == null) return '–';
  const s = (Math.round(x * 10) / 10).toLocaleString(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return s === '0,0' ? '0' : s;
};
/** A share with one decimal (the lock: a few minutes in hours of agent time); a share above 0 never reads as 0. */
const pc1 = (x) => {
  if (x == null) return '–';
  if (x === 0) return '0';
  const s = f1(100 * x);
  return s === '0' ? '< 0,1 %' : `${s} %`;
};
/**
 * A share in whole percent; under 1 % with one decimal like MESSUNG.md of r13-h1 („echtes Doppellesen 0,3 %“), so a small
 * share is neither „0“ nor „1 %“ (R13-H8-B1); 0 stays „0“.
 */
const pc = (x) => (x == null ? '–' : x === 0 ? '0' : Math.abs(100 * x) < 0.95 ? pc1(x) : `${f0(100 * x)} %`);
/** Change of a against b in percent (a new, b before), e.g. „−12 %“; – without a base. */
function aenderung(a, b) {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return '–';
  const d = Math.round((100 * (a - b)) / Math.abs(b));
  return d === 0 ? '±0 %' : `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString(LOC)} %`;
}
/** Change of a share in percentage points (a relative change of a share misreads: 10 % → 0 is not „−100 %“), e.g. „−2 Pp“. */
function punkte(a, b) {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return '–';
  const d = 100 * (a - b);
  if (Math.abs(d) < 0.05) return '±0 Pp';
  return `${d > 0 ? '+' : '−'}${(Math.round(Math.abs(d) * 10) / 10).toLocaleString(LOC, { maximumFractionDigits: 1 })} Pp`;
}

// ------------------------------------------------------------------------------------------------ T1 rows (r13-t1)
const f2 = (x) => (x == null ? '–' : x.toLocaleString(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const kilo = (x) => (x == null ? null : x / 1000);
/** The T1 figures of a selection; an empty set where a selection has none (a table built by hand, as in the tests). */
const T1_LEER = S.figuresT1({ eng: [], pkgs: [], offen: [], los: { records: [], pakete: 0 } });
const t1 = (x) => x.t1 || T1_LEER;
const SCHRITT_KOPF = S.SCHRITTE.map((s) => S.SCHRITT_NAME[s]).join(' · ');
const KLASSE = { alle: '', direkt: ' direkt', anlauf: ' mit Anlauf' };
/** One row of Tabelle A: the steps of a class (alle, direkt, anlauf) as mean or median per package; the number of packages. */
function schrittZeile(klasse, wert) {
  const k = (x) => t1(x).schritte[klasse];
  return [
    `T5 Wanduhr je Schritt${KLASSE[klasse]}, ${wert === 'mittel' ? 'Mittel' : 'Median'} je Paket min (${klasse === 'alle' ? '' : 'Pakete; '}${SCHRITT_KOPF})`,
    (x) => (k(x).n ? S.SCHRITTE.map((s) => k(x).schritte[s][wert]) : [null]),
    (x) => (k(x).n ? `${klasse === 'alle' ? '' : `(${k(x).n}) `}${S.SCHRITTE.map((s) => f1(k(x).schritte[s][wert])).join(' · ')}` : '–'),
  ];
}
/** A per-step row of the model figures (tokens or calls, mean per package). */
function modellSchrittZeile(label, feld, teiler) {
  return [label, (x) => (t1(x).n ? S.SCHRITTE.map((s) => t1(x).modell.jeSchritt[s][feld] / teiler) : [null]), (x) => (t1(x).n ? S.SCHRITTE.map((s) => (teiler > 1 ? f1 : f0)(t1(x).modell.jeSchritt[s][feld] / teiler)).join(' · ') : '–')];
}
/** „Bau xhigh · Prüfung 1 xhigh · Abschluss low“: the values of a call field per step (several with their counts). */
function jeSchrittText(o) {
  const teile = S.SCHRITTE.filter((s) => o[s]).map((s) => {
    const e = Object.entries(o[s]).sort((a, b) => b[1] - a[1]);
    return `${S.SCHRITT_NAME[s]} ${e.length === 1 ? e[0][0] : e.map(([k, n]) => `${k} ${n}`).join('/')}`;
  });
  return teile.join(' · ') || '–';
}
/** Speed over all steps: „standard“ or „standard 300/fast 20“. */
function speedText(o) {
  const all = {};
  for (const v of Object.values(o)) for (const [k, n] of Object.entries(v)) all[k] = (all[k] || 0) + n;
  const e = Object.entries(all).sort((a, b) => b[1] - a[1]);
  return e.length ? (e.length === 1 ? e[0][0] : e.map(([k, n]) => `${k} ${n}`).join('/')) : '–';
}
function t1Zeilen() {
  const tae = (x) => t1(x).taetigkeiten;
  const mz = (x) => t1(x).modell;
  const au = (x) => t1(x).ausgabe;
  const sr = (x) => t1(x).schranken;
  const ab = (x) => t1(x).abschluss;
  const le = (x) => t1(x).losende;
  const sum1 = (x) => t1(x).schritte;
  return [
    ['T1 Pakete gezählt (fertig: Commit oder Rücknahme) · nicht gezählt', (x) => [t1(x).n, t1(x).offen.length], (x) => `${t1(x).n} · ${t1(x).offen.length}`],
    ['T1 nicht gezählt (laufend oder angehalten), mit Schritten', (x) => [t1(x).offen.length], (x) => t1(x).offen.map((o) => `${o.key} (${o.steps.join(', ')})`).join('; ') || '–'],
    ['T1 Wanduhr je Paket min: Mittel · Median', (x) => [sum1(x).alle.summe.mittel, sum1(x).alle.summe.median], (x) => `${f1(sum1(x).alle.summe.mittel)} · ${f1(sum1(x).alle.summe.median)}`],
    [
      'T1 Wanduhr je Paket direkt · mit Anlauf, Mittel · Median min (Pakete)',
      (x) => [sum1(x).direkt.summe.mittel, sum1(x).direkt.summe.median, sum1(x).anlauf.summe.mittel, sum1(x).anlauf.summe.median],
      (x) => `${f1(sum1(x).direkt.summe.mittel)} · ${f1(sum1(x).direkt.summe.median)} (${sum1(x).direkt.n}) · ${f1(sum1(x).anlauf.summe.mittel)} · ${f1(sum1(x).anlauf.summe.median)} (${sum1(x).anlauf.n})`,
    ],
    schrittZeile('alle', 'mittel'), schrittZeile('alle', 'median'), schrittZeile('direkt', 'mittel'), schrittZeile('direkt', 'median'), schrittZeile('anlauf', 'mittel'), schrittZeile('anlauf', 'median'),
    [
      'T1 Losende min: Sammelrunden · Suite · Fehlersuche · Doku · umgelegt je fertigem Paket',
      (x) => [le(x).sammel, le(x).suite, le(x).fehlersuche, le(x).doku, le(x).jePaket],
      (x) => `${f1(le(x).sammel)} · ${f1(le(x).suite)} · ${f1(le(x).fehlersuche)} · ${f1(le(x).doku)} · ${f1(le(x).jePaket)}`,
    ],
    [
      'T3 Tätigkeiten je Paket min: Modell allein · Modell neben Hintergrund-Test · Warten auf Tests (davon Abschlusslauf) · Playwright vorn · Vitest/Jest/tsc/Lint/check · Messlauf · Lesen und Schreiben · Sonst',
      (x) => (t1(x).n ? [...S.TAETIGKEITEN.map((k) => tae(x).jePaket[k]), tae(x).wartenAbschlussJePaket] : [null]),
      (x) => (t1(x).n ? S.TAETIGKEITEN.map((k) => (k === 'warten' ? `${f1(tae(x).jePaket[k])} (${f1(tae(x).wartenAbschlussJePaket)})` : f1(tae(x).jePaket[k]))).join(' · ') : '–'),
    ],
    ['T3 Tätigkeiten, Anteil an der Paketzeit (dieselben Gruppen)', (x) => (t1(x).n ? S.TAETIGKEITEN.map((k) => tae(x).anteil[k]) : [null]), (x) => (t1(x).n ? S.TAETIGKEITEN.map((k) => pc(tae(x).anteil[k])).join(' · ') : '–'), 'pppppppp'],
    ['T3 Abschlusslauf: Leerlauf min · Überlappung mit Modellarbeit', (x) => [tae(x).abschluss.leerlaufMin, tae(x).abschluss.ueberlappung], (x) => `${f1(tae(x).abschluss.leerlaufMin)} · ${pc(tae(x).abschluss.ueberlappung)}`, ' p'],
    [
      'T7 Aufrufdauer Opus: fest s · s je 1.000 Ausgabe-Token · R² (Aufrufe)',
      (x) => (mz(x).fit ? [mz(x).fit.festS, mz(x).fit.sJe1000, mz(x).fit.r2] : [null]),
      (x) => (mz(x).fit ? `${f2(mz(x).fit.festS)} · ${f2(mz(x).fit.sJe1000)} · ${f2(mz(x).fit.r2)} (${f0(mz(x).fit.n)})` : '–'),
    ],
    [
      'T7 je Paket: Ausgabe-kTok · Denk-kTok (Denkanteil) · Aufrufe',
      (x) => [kilo(mz(x).jePaket.out), kilo(mz(x).jePaket.think), mz(x).denkanteil, mz(x).jePaket.aufrufe],
      (x) => `${f0(kilo(mz(x).jePaket.out))} · ${f0(kilo(mz(x).jePaket.think))} (${pc1(mz(x).denkanteil)}) · ${f0(mz(x).jePaket.aufrufe)}`,
      '  p',
    ],
    modellSchrittZeile(`T7 Ausgabe-kTok je Schritt, Mittel je Paket (${SCHRITT_KOPF})`, 'out', 1000),
    modellSchrittZeile(`T7 Denk-kTok je Schritt, Mittel je Paket (${SCHRITT_KOPF})`, 'think', 1000),
    modellSchrittZeile(`T7 Aufrufe je Schritt, Mittel je Paket (${SCHRITT_KOPF})`, 'aufrufe', 1),
    ['T7 effort je Schritt · speed (aus den Aufzeichnungen)', () => [null], (x) => `${jeSchrittText(mz(x).effort)}; speed ${speedText(mz(x).speed)}`],
    [
      'T6 Ausgabe je Bau, Mittel: Shell-kZeichen (Heredoc · `node -e`) · Edit/Write-kZeichen an src · tests (Baue)',
      (x) => (au(x).n ? [kilo(au(x).shell), kilo(au(x).heredoc), kilo(au(x).nodeE), kilo(au(x).src), kilo(au(x).tests)] : [null]),
      (x) => (au(x).n ? `${f1(kilo(au(x).shell))} (${f1(kilo(au(x).heredoc))} · ${f1(kilo(au(x).nodeE))}) · ${f1(kilo(au(x).src))} · ${f1(kilo(au(x).tests))} (${au(x).n})` : '–'),
    ],
    [
      'T6 je Bau: Aufrufzeit für eigene Hilfsskripte · Edit-Fehler je Edit · `python`-Versuche · blockierte `sleep` · Aufrufe mit > 1 Werkzeug bis 1. Änderung',
      (x) => (au(x).n ? [au(x).hilfeAnteil, au(x).editFehlerJeEdit, au(x).python, au(x).sleepBlockiert, au(x).mehrereBisAenderung] : [null]),
      (x) => (au(x).n ? `${pc(au(x).hilfeAnteil)} · ${pc(au(x).editFehlerJeEdit)} · ${f1(au(x).python)} · ${f1(au(x).sleepBlockiert)} · ${pc(au(x).mehrereBisAenderung)}` : '–'),
      'pp  p',
    ],
    ['T7 sofortige Nachbesserung (H2-E7): Urteile je Paket (Pakete mit)', (x) => [sr(x).sofortJePaket, sr(x).sofortPakete], (x) => (sr(x).n ? `${f2(sr(x).sofortJePaket)} (${sr(x).sofortPakete}/${sr(x).n})` : '–')],
    [
      'T7 Majors in Prüfung 1 je Paket: alle · direkt (Pakete) · ohne das Paket mit den meisten (H2-E7)',
      (x) => [sr(x).majorsJePaket, sr(x).majorsDirektJePaket, sr(x).majorsOhneMax],
      (x) => (sr(x).n ? `${f2(sr(x).majorsJePaket)} · ${f2(sr(x).majorsDirektJePaket)} (${sr(x).direktN}) · ${f2(sr(x).majorsOhneMax)}` : '–'),
    ],
    ['T4 Geometrie-Befunde in Prüfung 1 je Paket (Summe)', (x) => [sr(x).geometrieJePaket, sr(x).geometrie], (x) => (sr(x).n ? `${f2(sr(x).geometrieJePaket)} (${sr(x).geometrie})` : '–')],
    [
      'T2 Abschlusslauf: Läufe je Paket · Wanduhr Median min · Fälle Median (Summe)',
      (x) => [ab(x).jePaket, ab(x).minMedian, ab(x).faelleMedian, ab(x).faelleSumme],
      (x) => (t1(x).n ? `${f1(ab(x).jePaket)} · ${f1(ab(x).minMedian)} · ${f0(ab(x).faelleMedian)} (${f0(ab(x).faelleSumme)})` : '–'),
    ],
  ];
}
// ------------------------------------------------------------------------------------------------ W1 rows (r13-wk1)
/** The W1 figures of a selection, or null (a table built by hand, as in the tests; the rows then show –). */
const w1 = (x) => x.w1 || null;
const NUR = (f) => (x) => (w1(x) ? f(w1(x)) : '–');
const NUMS = (f, n = 1) => (x) => (w1(x) ? f(w1(x)) : Array(n).fill(null));
const kurzId = (id) => String(id).slice(0, 4);
const spanneText = (s, f = f1) => (s && s.n ? `${f(s.median)} (${f(s.min)} bis ${f(s.max)})` : '–');
const kennzahlText = (k) => (k ? `${f0(k.rest)}/${f0(k.N - 1)} = ${f2(k.wert)} gegen ${f2(k.grenze)}` : 'entfällt (keine Los-Abnahme)');
const FAM_KOPF = L.FAMILIEN.join(' · ');
function w1Zeilen() {
  return [
    [
      'R16 Leitung: Aufrufe · Mio Tok Cache-Lesen · $ · $ je fertigem Paket (Sitzungen; Halte: Zahl, Dauer h)',
      NUMS((w) => [w.leitung.aufrufe, w.leitung.crMio, w.leitung.usd, w.leitung.jePaket], 4),
      NUR((w) => {
        const l = w.leitung;
        const s = Object.entries(l.sitzungen).map(([id, n]) => `${kurzId(id)} ${f0(n)}`).join(', ') || '–';
        return `${f0(l.aufrufe)} · ${f1(l.crMio)} · ${f1(l.usd)} · ${f2(l.jePaket)} (${s}; Halte: ${l.halte.n}, ${f1(l.halte.h)} h)`;
      }),
    ],
    [
      'R4 Leitung nach Auslöser, $ (Aufrufe): Robin · Monitor-Ereignis · Ablauf oder Hintergrund fertig · sonst',
      NUMS((w) => LT.AUSLOESER_NAMEN.map((k) => w.leitung.ausloeser[k].usd), 4),
      NUR((w) => LT.AUSLOESER_NAMEN.map((k) => `${f1(w.leitung.ausloeser[k].usd)} (${f0(w.leitung.ausloeser[k].aufrufe)})`).join(' · ')),
    ],
    [
      'R16 Robins Wartezeit: Auswahlfenster (Fragen) · Median min · Summe h · Halte bis Antwort (Zahl) · Median min · Summe h · offen',
      NUMS((w) => [w.warten.fenster.n, w.warten.fenster.medianMin, w.warten.fenster.summeH, w.warten.halte.n, w.warten.halte.medianMin, w.warten.halte.summeH], 6),
      NUR((w) => {
        const a = w.warten.fenster;
        const b = w.warten.halte;
        return `${a.n} (${a.fragen}) · ${f1(a.medianMin)} · ${f1(a.summeH)} · ${b.n} · ${f1(b.medianMin)} · ${f1(b.summeH)} · ${a.offen + b.offen}`;
      }),
    ],
    [
      'R16 Sammelrunden: gesammelt · behoben · übersprungen mit Grund · als unnötig verworfen (Quote)',
      NUMS((w) => [w.sammel.gesammelt, w.sammel.behoben, w.sammel.uebersprungen, w.sammel.verworfen, w.sammel.quote], 5),
      NUR((w) => (w.sammel.runden ? `${w.sammel.gesammelt} · ${w.sammel.behoben} · ${w.sammel.uebersprungen} · ${w.sammel.verworfen} (${pc(w.sammel.quote)})` : '–')),
      '    p',
    ],
    [
      'R13 Abschluss je Paket: Ausgabe-kTok Mittel · Median (Spanne) · Prüftexte geschrieben kZeichen (Mittel)',
      NUMS((w) => [kilo(w.abschluss.outMittel), kilo(w.abschluss.out.median), kilo(w.abschluss.pruefMittel)], 3),
      NUR((w) => (w.abschluss.n ? `${f1(kilo(w.abschluss.outMittel))} · ${spanneText({ ...w.abschluss.out, median: kilo(w.abschluss.out.median), min: kilo(w.abschluss.out.min), max: kilo(w.abschluss.out.max) })} · ${f1(kilo(w.abschluss.pruefMittel))}` : '–')),
    ],
    [
      'R14 Vordergrund-Warten mit `warte.mjs` je Paket: min · Aufrufe',
      NUMS((w) => [w.warte.minJePaket, w.warte.aufrufeJePaket], 2),
      NUR((w) => (w.warte.pakete ? `${f1(w.warte.minJePaket)} · ${f1(w.warte.aufrufeJePaket)}` : '–')),
    ],
    [
      'R16 Produkt · Werkzeug: Pakete · Wanduhr min Median (Spanne) · $ Median (Spanne)',
      NUMS((w) => [w.produkt.produkt.n, w.produkt.produkt.min.median, w.produkt.produkt.kosten.median, w.produkt.werkzeug.n, w.produkt.werkzeug.min.median, w.produkt.werkzeug.kosten.median], 6),
      NUR((w) => {
        const k = (c) => (c.n ? `${c.n} · ${spanneText(c.min)} · ${spanneText(c.kosten)}` : '0');
        return `Produkt ${k(w.produkt.produkt)}; Werkzeug ${k(w.produkt.werkzeug)}${w.produkt.unbestimmt.length ? `; unbestimmt ${w.produkt.unbestimmt.length}` : ''}`;
      }),
    ],
    [
      'D-1 Schranke: Majors · echte Rote · fehlt/anders (je Rest / (N − 1) gegen 1,5 × Basis)',
      NUMS((w) => [w.schranke.majors.wert, w.schranke.rote ? w.schranke.rote.wert : null, w.schranke.fehlt.wert], 3),
      NUR((w) => `${kennzahlText(w.schranke.majors)} · ${kennzahlText(w.schranke.rote)} · ${kennzahlText(w.schranke.fehlt)}; ${w.schranke.text}`),
    ],
    [
      'D-5 Wochenkontingent: Verbrauch Punkte · je fertigem Paket',
      NUMS((w) => (w.kontingent ? [w.kontingent.punkte, w.kontingent.jePaket] : [null]), 2),
      NUR((w) => (w.kontingent ? `${f1(w.kontingent.punkte)} · ${f2(w.kontingent.jePaket)} (${w.kontingent.wochen} ${w.kontingent.wochen === 1 ? 'Woche' : 'Wochen'})` : 'nicht erfasst')),
    ],
    [
      `R16 Modelle: Agenten · Aufrufe · Ausgabe-kTok · $ je Familie (${FAM_KOPF})`,
      NUMS((w) => L.FAMILIEN.flatMap((f) => [w.modelle[f].agenten, w.modelle[f].aufrufe, kilo(w.modelle[f].out), w.modelle[f].kosten]), 12),
      NUR((w) => L.FAMILIEN.map((f) => `${f0(w.modelle[f].agenten)} · ${f0(w.modelle[f].aufrufe)} · ${f0(kilo(w.modelle[f].out))} · ${f0(w.modelle[f].kosten)}`).join('; ')),
    ],
  ];
}
// ------------------------------------------------------------------------------------------------ W3 rows (r13-wk3)
/** The N157 figures of a selection, or null (a table built by hand, as in the tests; the rows then show –). */
const lastVon = (x) => x.last || null;
const LNUR = (f) => (x) => (lastVon(x) ? f(lastVon(x)) : '–');
const LNUMS = (f, n = 1) => (x) => (lastVon(x) ? f(lastVon(x)) : Array(n).fill(null));
const LAST_QUELLEN = ['Referenz', 'Lastschreiber', 'Sonde', 'Bericht', 'keine'];
const quellenText = (q) => LAST_QUELLEN.map((k) => `${k} ${q[k] || 0}`).join(', ');
function lastZeilen() {
  return [
    [
      'N157 Lastfaktor je Paket: CPU Median (Spanne) · Browser Median (Spanne) · Parallelitätsverlust min · Quelle (Referenz, Lastschreiber, Sonde, keine)',
      LNUMS((l) => [l.cpu.median, l.browser.median, l.verlust.jePaketMin], 3),
      LNUR((l) => `${spanneText(l.cpu, f2)} · ${spanneText(l.browser, f2)} · ${f1(l.verlust.jePaketMin)} (Summe Jest/Vitest ${f1(l.verlust.cpuMin)}, Playwright ${f1(l.verlust.browserMin)}) · ${quellenText(l.quellen)}`),
    ],
    [
      'N157 Werkzeugzeit min roh · bereinigt (CPU · Browser · nicht bereinigt)',
      LNUMS((l) => [l.werkzeug.rohMin, l.werkzeug.berMin], 2),
      LNUR((l) => `${f1(l.werkzeug.rohMin)} · ${f1(l.werkzeug.berMin)} (CPU ${f1(l.werkzeug.cpuRohMin)} → ${f1(l.werkzeug.cpuBerMin)} · Browser ${f1(l.werkzeug.browserRohMin)} → ${f1(l.werkzeug.browserBerMin)} · nicht bereinigt ${f1(l.werkzeug.nichtMin)})`),
    ],
    [
      'N157 Wanduhr min je Paket roh · bereinigt · Modellzeit (unbereinigt)',
      LNUMS((l) => [l.wanduhr.rohJePaket, l.wanduhr.berJePaket, l.wanduhr.modellJePaket], 3),
      LNUR((l) => `${f1(l.wanduhr.rohJePaket)} · ${f1(l.wanduhr.berJePaket)} · ${f1(l.wanduhr.modellJePaket)}`),
    ],
  ];
}
/** Section 6 (r13-wk3): per counted package the load factors, losses, tool and wall time raw and cleaned, model and „sonst“. */
function lastTabelle(x) {
  const l = lastVon(x);
  if (!l) return '';
  const head = ['Paket', 'CPU-Faktor Median (Läufe mit Faktor / CPU-Läufe)', 'Browser-Faktor Median (… / Browser-Läufe)', 'Verlust min Jest/Vitest · Playwright', 'Sperre min', 'Werkzeug min roh · bereinigt', 'Wanduhr min roh · bereinigt', 'Modell min allein · neben Hintergrund', 'sonst (ohne Modell) min roh · bereinigt', 'Quellen R · L · S · B · keine'];
  const rows = [...l.pakete].sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1)).map((p) => [
    p.key, `${f2(p.cpu.median)} (${p.cpu.n}/${p.cpu.laeufe})`, `${f2(p.browser.median)} (${p.browser.n}/${p.browser.laeufe})`, `${f1(p.verlust.cpuMin)} · ${f1(p.verlust.browserMin)}`, f1(p.sperreMin),
    `${f1(p.werkzeug.rohMin)} · ${f1(p.werkzeug.berMin)}`, `${f1(p.wanduhr.rohMin)} · ${f1(p.wanduhr.berMin)}`, `${f1(p.modellMin)} · ${f1(p.modellNebenMin)}`, `${f1(p.sonst.rohMin)} · ${f1(p.sonst.berMin)}`,
    LAST_QUELLEN.map((k) => p.quellen[k] || 0).join(' · '),
  ]);
  const d = l.quellenDaten;
  const bezug = l.bezug ? `Bezug ruhiger PC ${f1(l.bezug.vitestMs / 1000)} s Vitest, ${f1(l.bezug.pwMs / 1000)} s Playwright (${l.bezug.quelle})` : 'kein Bezug ruhiger PC (bezug.json fehlt, unter vier Referenzläufen)';
  return [
    tableMd(head, rows),
    '',
    `Bereinigt = (roh − Sperrwarten − Verlust) ÷ max(1, Faktor) + Sperrwarten, nie über roh; Faktoren unter ${f2(LF.RUHE.cpu)} (CPU) bzw. ${f2(LF.RUHE.browser)} (Browser) zählen als 1; die Wanduhr bereinigt nur gewartete Werkzeugzeit (gewartet roh ${f1(l.gewartet.rohMin)} → ${f1(l.gewartet.berMin)} min), Modellzeit, Token und Kosten bleiben. Quellen: CPU Referenzlauf ± 30 min, Lastschreiber, Sonde (volle Jest-/Vitest-Läufe), Browser der Bericht, sonst Referenzlauf; „keine“ = nicht bereinigt. ${bezug}. Daten: ${f0(d.berichte)} Berichte (${f0(d.berichteMitFaktor)} mit Faktor, Split-half ${d.splitHalf && d.splitHalf.pearsonLog != null ? f2(d.splitHalf.pearsonLog) : '–'}), ${f0(d.messungen)} Jest-/Vitest-Läufe (${f0(d.messungenMitFaktor)} mit Faktor), ${f0(d.referenz)} Referenzläufe, ${f0(d.schreiberZeilen)} Zeilen des Lastschreibers; geladen in ${f1((l.ladeMs || 0) / 1000)} s.`,
  ].join(NL);
}
/**
 * Rows of the key figure table: label (the lever of Analyse §7 in front), the numbers that make the cell (for the change), the
 * cell text and, per number, how it changes ('p' a share in percentage points, else relative). MESSUNG.md of r13-h1 §1 is the
 * format; new rows: e, karte, orientation, start list.
 */
const ZEILEN = [
  ['Agentenzeit h · $', (x) => [x.stunden, x.kosten], (x) => `${f1(x.stunden)} · ${f0(x.kosten)}`],
  ['h Testwarten-Anteil Bau', (x) => [x.h_testwarten_bau], (x) => pc(x.h_testwarten_bau), 'p'],
  ['h Web-Läufe je Bau (echte Starts) · mit `--repeat-each`', (x) => [x.h_web_je_bau, x.h_repeat_je_bau], (x) => `${f1(x.h_web_je_bau)} · ${f1(x.h_repeat_je_bau)}`],
  ['k Cache-Neuaufbauten je 100 Agenten', (x) => [x.k_neuaufbau_100], (x) => f0(x.k_neuaufbau_100)],
  ['l Abschluss+Suite+Doku $ (Fehlersuche $)', (x) => [x.l_abschluss_suite_doku, x.l_fehlersuche], (x) => `${f0(x.l_abschluss_suite_doku)} (${f0(x.l_fehlersuche)})`],
  ['p Planung: Agenten · Mio Eingabe-Tok · $', (x) => [x.p_planung_agenten, x.p_planung_input_mio, x.p_planung_kosten], (x) => (x.p_planung_agenten ? `${x.p_planung_agenten} · ${f0(x.p_planung_input_mio)} · ${f0(x.p_planung_kosten)}` : '–')],
  ['i Kontextzuwachs bis 1. Änderung, Bau, kTok', (x) => [x.i_kontext_bau_ktok], (x) => f0(x.i_kontext_bau_ktok)],
  ['j1 sofortige Nachbesserung', (x) => [x.j1_nachbesserung], (x) => `${x.j1_n} (${pc(x.j1_nachbesserung)})`, 'p'],
  ['E3 Grundkontext 1. Aufruf, kTok', (x) => [x.e3_grundkontext_ktok], (x) => f0(x.e3_grundkontext_ktok)],
  ['E2-A Orientierung Bau nach Anlauf, kTok', (x) => [x.e2a_orient_bau_nach_anlauf_ktok], (x) => f0(x.e2a_orient_bau_nach_anlauf_ktok)],
  ['min je Paket (Median) · $ je Paket (Mittel)', (x) => [x.begleit_min_je_paket_median, x.begleit_kosten_je_paket_mittel], (x) => `${f0(x.begleit_min_je_paket_median)} · ${f0(x.begleit_kosten_je_paket_mittel)}`],
  ['Schranke rote Fälle erst in der Los-Abnahme (echt)', (x) => [x.s_rot_los_abnahme, x.s_rot_echt], (x) => (x.s_suiten ? `${x.s_rot_los_abnahme} (${x.s_rot_echt})` : '–')],
  ['Schranke blocker in Prüfung 1 (Pakete)', (x) => [x.s_pakete_mit_blocker], (x) => (x.s_pakete_mit_blocker ? `${x.s_pakete_mit_blocker}/${x.s_p1}` : '0')],
  ['Fehlersuche je rotem Fall: grün · Median min · > 30 min', (x) => [x.s_fehlersuche_gruen, x.s_fehlersuche_median_min, x.s_fehlersuche_ueber30], (x) => `${x.s_fehlersuche_gruen} · ${f0(x.s_fehlersuche_median_min)} · ${x.s_fehlersuche_ueber30}`],
  ['G-22a Aufrufe mit > 1 Werkzeug · Aufrufe bis 1. Änderung (Bau)', (x) => [x.g22a_anteil_mehrfach, x.g22a_aufrufe_median], (x) => `${pc(x.g22a_anteil_mehrfach)} · ${f0(x.g22a_aufrufe_median)}`, 'pr'],
  ['`tsc` s je Lauf, Median (n)', (x) => [x.tsc_s_median, x.tsc_n], (x) => `${f1(x.tsc_s_median)} (${x.tsc_n})`],
  ['Läufe mit `betroffen` je Bau', (x) => [x.betroffen_je_bau], (x) => f1(x.betroffen_je_bau)],
  ['Auftrag gelesen ≥ 90 % · ≥ 50 % · überhaupt', (x) => [x.auftrag_ganz_anteil, x.auftrag_haelfte_anteil, x.auftrag_gelesen_anteil], (x) => `${pc(x.auftrag_ganz_anteil)} · ${pc(x.auftrag_haelfte_anteil)} · ${pc(x.auftrag_gelesen_anteil)}`, 'ppp'],
  ['STAND-Zuwachs je Paket, Median Zeichen', (x) => [x.stand_zuwachs_median], (x) => f0(x.stand_zuwachs_median)],
  ['e Wartezeit an der Sperre: Anteil Agentenzeit · Summe min (Einträge)', (x) => (x.sperre && !x.sperre.entfaellt ? [x.sperre.anteil, x.sperre.warteMs / MIN] : [null]), (x) => (x.sperre && !x.sperre.entfaellt ? `${pc1(x.sperre.anteil)} · ${f1(x.sperre.warteMs / MIN)} (${x.sperre.eintraege})` : 'entfällt'), 'pr'],
  ['`karte`-Aufrufe je Bau (davon vor der 1. Änderung)', (x) => [x.karte_je_bau, x.karte_vor_aenderung_je_bau], (x) => `${f1(x.karte_je_bau)} (${f1(x.karte_vor_aenderung_je_bau)})`],
  ['E5 Orientierung Bau: Fundstellen · Nachbarn · Doku · Sonstiges · doppelt', (x) => orientTeile(x.orient), (x) => (orientTeile(x.orient)[0] == null ? 'entfällt' : orientTeile(x.orient).map(pc).join(' · ')), 'ppppp'],
  ['i Startliste: gelesene src-Dateien darauf · geänderte src-Dateien außerhalb', (x) => startTeile(x.orient), (x) => startText(x.orient), 'pp'],
  ...t1Zeilen(),
  ...w1Zeilen(),
  ...lastZeilen(),
];
/** Note under the table since r13-wk1 (D-7): which prices the dollars use. */
const PREIS_HINWEIS = 'Preise seit r13-wk1: Sonnet Cache-Lesen 0,10 $ (vorher 0,20); ältere Tabellen weisen Sonnet-Schritte zu teuer aus';
/** Not measurable since r13-wk1 (Anf. 10). */
const W1_NICHT_MESSBAR = 'D-1 (ii) zählt nur Rote der Los-Abnahme, Fehler danach nur die Handtest-Zeile über alle Lose; Halte (b) der Wartezeit zählen Robins Abwesenheit mit';

function orientTeile(o) {
  if (!o || o.entfaellt || !o.bau || !o.bau.n) return [null];
  return ['fundstelle', 'nachbar', 'doku', 'sonst', 'doppel'].map((k) => o.bau.c[k] / o.bau.n);
}
function startTeile(o) {
  if (!o || o.entfaellt || !o.bau || !o.bau.start.pakete) return [null];
  const s = o.bau.start;
  return [s.gelesenSrc ? s.gelesenAufListe / s.gelesenSrc : null, s.geaendertSrc ? s.geaendertAusserhalb / s.geaendertSrc : null];
}
function startText(o) {
  if (!o || o.entfaellt || !o.bau || !o.bau.start.pakete) return 'entfällt';
  const s = o.bau.start;
  return `${pc(s.gelesenSrc ? s.gelesenAufListe / s.gelesenSrc : null)} · ${s.geaendertAusserhalb}/${s.geaendertSrc}`;
}

const tableMd = (head, rows) => ['| ' + head.join(' | ') + ' |', '|' + head.map((_, i) => (i === 0 ? ' --- ' : ' ---: ')).join('|') + '|', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join(NL);

/** V458 row of a class: packages, size, minutes, cost, fixes, reading time, waiting. */
const v458Zelle = (v) => [v.n, `${f0(v.dateien)} · ${f0(v.zeilen)}`, `${f0(v.minMed)} · ${f0(v.minMittel)}`, f0(v.kostenMittel), pc(v.nb), f1(v.leseMin), f0(v.warteMin)];
const KLASSEN = [['direkt', 'direkt'], ['anlauf', 'mit Anlauf'], ['alle', 'alle']];

/**
 * The table as Markdown (MESSUNG.md format of r13-h1). `m` = result of one selection, `v` = the comparison (or null).
 * Each selection: { name, F (figures + sperre + orient), V (per class), N (fixes), notes }.
 */
function tabelle(m, v = null) {
  const out = [];
  const cols = v ? [m.name, v.name, `Änderung ${m.name} gegen ${v.name}`] : [m.name];
  out.push(`## 1. Kennzahlen je Lauf${v ? ' und Hebel' : ''}`, '');
  out.push(tableMd(['Kennzahl', ...cols], ZEILEN.map(([label, nums, text, arten = '']) => {
    const row = [label, text(m.F)];
    if (v) {
      row.push(text(v.F));
      const a = nums(m.F);
      const b = nums(v.F);
      row.push(a.length > 1 || a[0] != null ? a.map((x, i) => (arten[i] === 'p' ? punkte(x, b[i]) : aenderung(x, b[i]))).join(' · ') : '–');
    }
    return row;
  })));
  out.push('', `**Testläufe nach Art (alle Agenten):** ${artText(m.F)}${v ? `; ${v.name}: ${artText(v.F)}` : ''}.`);
  out.push('', `**Nicht messbar, mit Grund:** ${m.notes.join('; ') || '–'}${v && v.notes.length ? ` · ${v.name}: ${v.notes.join('; ')}` : ''}.`);
  out.push('', `${PREIS_HINWEIS}.`);
  out.push('', '## 2. Vergleichsgrundlage V458 je Größenklasse', '');
  const head = ['Klasse', 'Pakete', 'Dateien · Zeilen (Median, Git)', 'min je Paket Median · Mittel', '$ je Paket Mittel', 'sofort nachgebessert', 'Lesezeit bis 1. Änderung min', 'Testwarten je Paket min'];
  const rows = [];
  for (const [k, label] of KLASSEN) {
    rows.push([v ? `${label} · ${m.name}` : label, ...v458Zelle(m.V[k])]);
    if (v) {
      rows.push([`${label} · ${v.name}`, ...v458Zelle(v.V[k])]);
      const a = m.V[k];
      const b = v.V[k];
      rows.push([`${label} · Änderung`, aenderung(a.n, b.n), `${aenderung(a.dateien, b.dateien)} · ${aenderung(a.zeilen, b.zeilen)}`, `${aenderung(a.minMed, b.minMed)} · ${aenderung(a.minMittel, b.minMittel)}`, aenderung(a.kostenMittel, b.kostenMittel), aenderung(a.nb, b.nb), aenderung(a.leseMin, b.leseMin), aenderung(a.warteMin, b.warteMin)]);
    }
  }
  out.push(tableMd(head, rows));
  if (v) out.push('', vergleichSatz(m, v));
  out.push('', '## 3. Orientierung der Bau-Agenten vor der ersten Änderung', '', orientSatz(m));
  if (v) out.push('', `${v.name}: ${orientSatz(v)}`);
  out.push('', '## 4. Sofortige Nachbesserungen und Sperre', '', nbSatz(m), '', sperrSatz(m));
  if (v) out.push('', `${v.name}: ${nbSatz(v)} ${sperrSatz(v)}`);
  out.push('', '## 5. Schritte je Paket (T1)', '', paketTabelle(m.F));
  if (v) out.push('', `${v.name}:`, '', paketTabelle(v.F));
  // r13-wk3: only when the selection has the N157 figures (a table built by hand has none)
  if (lastVon(m.F)) out.push('', '## 6. Last am PC je Paket (N157)', '', lastTabelle(m.F));
  if (v && lastVon(v.F)) out.push('', `${v.name}:`, '', lastTabelle(v.F));
  return out.join(NL) + NL;
}
const artText = (F) => Object.entries(F.testlaeufe_nach_art).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || '–';

/**
 * Per counted package (r13-t1, so every figure of Tabelle A can be recounted): minutes per step and in all, the final runs
 * (minutes · cases, `&` = left behind, no duration), immediate fixes and majors of Prüfung 1, geometry findings.
 */
function paketTabelle(x) {
  const T = t1(x);
  if (!T.n) return `Keine fertigen Pakete.${T.offen.length ? ` Nicht gezählt: ${T.offen.map((o) => o.key).join(', ')}.` : ''}`;
  const sr = new Map(T.schranken.rows.map((r) => [r.key, r]));
  const runs = (key) => T.abschluss.liste.filter((r) => r.key === key).map((r) => `${r.min == null ? '&' : f1(r.min)} · ${f0(r.faelle)}`).join('; ') || '–';
  const head = ['Paket', 'Modus', ...S.SCHRITTE.map((s) => S.SCHRITT_NAME[s]), 'Summe', 'Abschlussläufe min · Fälle', 'sofort · Majors P1', 'Geometrie P1'];
  const rows = [...T.pakete].sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1)).map((p) => {
    const s = sr.get(p.key) || { sofort: 0, majors: 0, geometrie: [] };
    return [p.key, p.mode, ...S.SCHRITTE.map((k) => f1(p.schritte[k])), f1(p.summe), runs(p.key), `${s.sofort} · ${s.majors}`, s.geometrie.join(', ') || '–'];
  });
  const quellen = {};
  for (const r of T.abschluss.liste) quellen[r.quelle || 'ohne'] = (quellen[r.quelle || 'ohne'] || 0) + 1;
  return [
    tableMd(head, rows),
    '',
    `Minuten = aktive Zeit der Agenten (Pausen über 45 min zählen nicht); ${T.pakete.some((p) => p.schritte.sonst) ? 'Schritte, die die Engine nicht kennt, nur in der Summe; ' : ''}Rücknahme beim Abschluss. Fälle der Abschlussläufe aus dem Plan im Verlauf: ${Object.entries(quellen).map(([k, n]) => `${k} ${n}`).join(', ') || '–'}. Nicht gezählt: ${T.offen.map((o) => `${o.key} (${o.steps.join(', ')})`).join('; ') || '–'}.`,
  ].join(NL);
}

/** „um x % schneller, um y % sparsamer“ per class (Fahrplan §3.10 V458), with the range over the runs of the comparison. */
function vergleichSatz(m, v) {
  const teile = [];
  for (const [k, label] of KLASSEN) {
    const a = m.V[k];
    const b = v.V[k];
    if (!a.n || !b.n) {
      teile.push(`${label}: nicht vergleichbar (${a.n} gegen ${b.n} Pakete)`);
      continue;
    }
    const schneller = b.minMed ? (100 * (b.minMed - a.minMed)) / b.minMed : null;
    const sparsamer = b.kostenMittel ? (100 * (b.kostenMittel - a.kostenMittel)) / b.kostenMittel : null;
    const spanne = (v.jeLauf || []).map((x) => x.V[k]).filter((x) => x.n);
    const sp = spanne.length > 1
      ? ` (Spanne der Läufe: ${f0(Math.min(...spanne.map((x) => x.minMed)))}–${f0(Math.max(...spanne.map((x) => x.minMed)))} min, ${f0(Math.min(...spanne.map((x) => x.kostenMittel)))}–${f0(Math.max(...spanne.map((x) => x.kostenMittel)))} $)`
      : '';
    const vorbehalt = [];
    if (a.n < 3 || b.n < 3) vorbehalt.push('wenige Pakete');
    if (a.zeilen && b.zeilen && Math.abs(a.zeilen - b.zeilen) / b.zeilen > 0.5) vorbehalt.push(`Größe weicht um ${aenderung(a.zeilen, b.zeilen)} ab`);
    const wort = (x, plus, minus) => (x == null ? '–' : x >= 0 ? `um ${f0(x)} % ${plus}` : `um ${f0(-x)} % ${minus}`);
    teile.push(`${label}: ${wort(schneller, 'schneller', 'langsamer')}, ${wort(sparsamer, 'sparsamer', 'teurer')}${sp}${vorbehalt.length ? `; Vorbehalt: ${vorbehalt.join(', ')}` : ''}`);
  }
  return `**${m.name} gegen ${v.name}** (Minuten je Paket im Median, Kosten je Paket im Mittel): ${teile.join(' · ')}.`;
}
function orientSatz(x) {
  const o = x.F.orient;
  if (!o) return 'nicht gerechnet (--ohne-orientierung).';
  if (o.entfaellt) return `${o.entfaellt}.`;
  const b = o.bau;
  const a = o.anlauf;
  const share = (g, k) => pc(g.n ? g.c[k] / g.n : null);
  const chs = (g, k) => {
    const t = sum(Object.values(g.ch));
    return pc(t ? g.ch[k] / t : null);
  };
  const subs = Object.entries(b.sub).sort((p, q) => q[1] - p[1]).map(([k, n]) => `${k} ${pc(b.n ? n / b.n : null)}`).join(', ');
  const skip = o.rows.filter((r) => r.skip).length;
  return `${b.agents} Bau-Agenten, ${f0(b.aufrufe)} Leseaufrufe mit ${f0(b.n)} Datei-Zugriffen (Shell mitgezählt), Karte am Eltern-Commit (${o.graphen} Graphen): Fundstellen ${share(b, 'fundstelle')}, direkte Nachbarn ${share(b, 'nachbar')}, Doku ${share(b, 'doku')}, Sonstiges ${share(b, 'sonst')}${subs ? ` (${subs})` : ''}, echtes Doppellesen ${share(b, 'doppel')}; nach Zeichen ${['fundstelle', 'nachbar', 'doku', 'sonst', 'doppel'].map((k) => chs(b, k)).join(' / ')}. Zugeordnet ${pc(b.assigned)}. Anlauf (${a.agents} ${a.agents === 1 ? 'Agent' : 'Agenten'}): ${['fundstelle', 'nachbar', 'doku', 'sonst', 'doppel'].map((k) => share(a, k)).join(' / ')}. Startliste der Karte (höchstens 40 Dateien, ${b.start.pakete} Bau-Agenten): ${startText(o)} (gelesene src-Dateien darauf · geänderte src-Dateien außerhalb). \`karte\`-Aufrufe vor der 1. Änderung: ${b.karteVor}.${skip ? ` Ohne Paket-Commit übersprungen: ${skip}.` : ''}`;
}
function nbSatz(x) {
  const { rows, gewinn: g } = x.N;
  if (!rows.length) return 'Keine sofortige Nachbesserung.';
  const list = rows.map((r) => `${r.key} (${r.klein ? 'klein, örtlich' : `nein: ${r.grund}`}${r.sammel ? ', vor Sammelrunde' : ''})`).join(', ');
  return `${rows.length} ${rows.length === 1 ? 'sofortige Nachbesserung' : 'sofortige Nachbesserungen'}: ${list}. Genau ein kleiner, örtlicher Fehler ${g.klein}, vor einer ohnehin geplanten Sammelrunde ${g.sammel}, beides ohne Konflikt ${g.beides}; Gewinn einer Sammelrunde gerechnet ${f0(g.minGerechnet)} min = ${pc(g.anteilGerechnet)} der Engine-Zeit (Obergrenze ${f0(g.minObergrenze)} min = ${pc(g.anteilObergrenze)}).`;
}
function sperrSatz(x) {
  const s = x.F.sperre;
  if (!s || s.entfaellt) return `Sperre (e): ${s ? s.entfaellt : 'nicht gerechnet'}.`;
  return `Sperre (e): ${s.eintraege} Einträge, gewartet ${f1(s.warteMs / MIN)} min = ${pc1(s.anteil)} der Agentenzeit, längste Wartezeit ${f1(s.maxMs / 1000)} s, über 1 s: ${s.ueber1s}.`;
}

// ------------------------------------------------------------------------------------------------ run
/**
 * One selection end to end: data set, packages with git, order coverage, figures, V458, fixes, c-04 aggregates, lock wait,
 * orientation. → { name, folder, F, V, N, c04, notes, records, pakete, orient, ms }
 */
async function auswerten({ ids, quelle, planung = [], pakete: wanted = [], cat, git, sperrZeilen, ohneOrientierung = false, karte, kontingent = null, register = null, last = [] }) {
  const t0 = performance.now();
  const ds = A.dataset({ quelle, ids, planung, cat });
  const all = ds.records;
  const { records, pkgs, offen, los } = zaehlen(all, paketGit(paketeAus(all), git), wanted);
  const eng = records.filter((r) => r.kind && r.lauf !== 'planung');
  const plan = records.filter((r) => r.lauf === 'planung');
  auftragAbdeckung(records, linesAtGit(git));
  const F = figures({ eng, pkgs, plan });
  F.sperre = sperreWarten(sperrZeilen, eng);
  const orient = ohneOrientierung ? null : await O.orientierung({ records, pakete: pkgs, karte });
  F.orient = orient ? { entfaellt: orient.entfaellt, bau: orient.bau, anlauf: orient.anlauf, graphen: orient.graphen, rows: orient.rows } : null;
  const V = Object.fromEntries(KLASSEN.map(([k]) => [k, v458(pkgs, k === 'alle' ? null : k)]));
  // per run of the selection, for the range of the comparison (V458 „mit Spanne“)
  const laeufe = [...new Set(eng.map((r) => r.lauf))];
  const jeLauf = laeufe.length > 1 ? laeufe.map((l) => ({ lauf: l, V: Object.fromEntries(KLASSEN.map(([k]) => [k, v458(pkgs.filter((p) => p.lauf === l), k === 'alle' ? null : k)])) })) : [];
  const N = nachbesserungen(records);
  F.t1 = S.figuresT1({ eng, pkgs, offen, los });
  const w = w1Kennzahlen({ all, eng, pkgs, los, cat, source: ds.source, register, kontingent, schrankenRows: F.t1.schranken.rows });
  F.w1 = w.figures;
  // r13-wk3: load at the PC (reports, logs and the reference runs are loaded once per call)
  F.last = LF.auswertenLast({ records: all, eng, pkgs, daten: LF.ladeDaten({ lastDateien: last }), sperrZeilen });
  const notes = [];
  if (offen.length) notes.push(`nicht gezählt (ohne Commit des Abschlusses und ohne Rücknahme): ${offen.map((p) => p.key).join(', ')}`);
  if (wanted.length) notes.push(`nur die Pakete ${pkgs.map((p) => p.key).join(', ') || '–'} (--pakete ${wanted.join(',')}); das Losende nur in seiner Zeile, umgelegt auf ${los.pakete} fertige Pakete des Laufs`);
  if (wanted.length && pkgs.length + offen.length < wanted.length) notes.push(`--pakete: ${wanted.length - pkgs.length - offen.length} der genannten Pakete gibt es im Lauf nicht`);
  if (!plan.length) notes.push('p: kein Planungslauf zugeordnet (Tabelle PLAN_FUER in agenten.cjs oder --planung)');
  if (F.sperre.entfaellt) notes.push(`e: ${F.sperre.entfaellt}`);
  if (orient && orient.entfaellt) notes.push(`Orientierung: ${orient.entfaellt}`);
  if (!F.s_suiten) notes.push('Schranke rote Fälle: keine Los-Abnahme (Suite) im Lauf');
  const nieGruen = F.s_fehlersuche_faelle - F.s_fehlersuche_gruen;
  if (nieGruen) notes.push(`Fehlersuche (wahrscheinlich): nur aus sichtbaren Testausgaben; ${nieGruen} rote Fälle wurden im Agenten nie sichtbar grün, mit ihnen ${F.s_fehlersuche_ueber30_mit_offenen} statt ${F.s_fehlersuche_ueber30} Fälle über 30 min`);
  notes.push('Handtest-Befunde Robins: aus tests/HANDTESTS.md, nicht je Lauf zuzuordnen');
  notes.push(...w.notes, W1_NICHT_MESSBAR);
  const folder = A.folderOf(ds.names) + (wanted.length ? `--pakete-${wanted.map((w) => String(w).replace(/^r1\d-/i, '').toLowerCase()).join('-')}` : '');
  const name = ds.names.join(' + ') + (wanted.length ? ` (${pkgs.length} Pakete)` : '');
  return { name, folder, names: ds.names, F, V, N, c04: c04(eng), notes, records: all, pakete: pkgs, offen, orient, jeLauf, source: ds.source, runs: ds.runs, ms: performance.now() - t0 };
}

/** End of each run of a source (newest timestamp over the tails of all its agent transcripts), cached per run folder. */
const ENDEN = new Map();
const laufEndeVon = (c) => {
  if (!ENDEN.has(c.rd)) ENDEN.set(c.rd, LT.laufEnde(c.rd));
  return ENDEN.get(c.rd);
};
/**
 * The W1 figures of one selection (r13-wk1, Anf. 1 and 3 to 11). Leitung and Robin's waiting time over every agent of the
 * selected engine runs (also with --pakete: the run, not the packages), the collected rounds over its Los end, the rest over
 * the counted packages. Reads the main sessions of the source, the tails of the other runs and nothing else; `register` = the
 * text of docs/runde12/EIGENTUEMER-VORGABEN.md (or null). → { figures, notes }
 */
function w1Kennzahlen({ all, eng, pkgs, los, cat, source, register, kontingent, schrankenRows }) {
  const notes = [];
  const lauf = LT.laufAbschnitte(all.filter((r) => r.lauf !== 'planung'));
  const gewaehlt = new Set(lauf.laeufe.map((l) => l.run));
  const andere = (cat || []).filter((c) => !gewaehlt.has(c.run)).map((c) => ({ run: c.run, end: laufEndeVon(c) }));
  const intervalle = LT.wartIntervalle(lauf.laeufe, [...andere, ...lauf.laeufe]);
  const H = lauf.abschnitte.length || intervalle.length ? LT.hauptsitzungenLesen(source, { fenster: lauf.abschnitte }) : { aufrufe: [], fragen: [], halte: [], sitzungen: [] };
  const ende = Math.max(...lauf.laeufe.map((l) => l.end || 0), 0);
  const letzte = Math.max(...H.sitzungen.map((s) => s.letzte || 0), 0);
  if (!H.sitzungen.length) notes.push('Leitung und Wartezeit: keine Hauptsitzungen in der Quelle');
  else if (ende && letzte < ende) notes.push(`Leitung und Wartezeit unvollständig: die Hauptsitzungen der Quelle enden ${new Date(letzte).toISOString().slice(0, 16)}, der Lauf ${new Date(ende).toISOString().slice(0, 16)} (--quelle laufend)`);
  const steps = eng.filter((r) => pkgs.some((p) => p.key === r.pkey));
  const n = pkgs.length;
  const warteMs = sum(steps.map((r) => (r.t1 && r.t1.zeit.warte && r.t1.zeit.warte.ms) || 0));
  const warteN = sum(steps.map((r) => (r.t1 && r.t1.zeit.warte && r.t1.zeit.warte.n) || 0));
  const zaehler = L.schrankeZaehler(eng, pkgs, schrankenRows || []);
  const fa = register == null ? null : L.fehltAnders(L.registerZeilen(register), pkgs.map((p) => p.commit));
  if (fa == null) notes.push('D-1 fehlt/anders: Register fehlt');
  const figures = {
    leitung: LT.leitungKennzahl({ aufrufe: H.aufrufe, halte: lauf.halte, pakete: los.pakete }),
    abschnitte: lauf.abschnitte.map(([a, b]) => [new Date(a).toISOString(), new Date(b).toISOString()]),
    warten: LT.wartezeit({ fragen: H.fragen, halte: H.halte, intervalle }),
    sitzungen: H.sitzungen.map((s) => ({ id: s.id, letzte: s.letzte ? new Date(s.letzte).toISOString() : null })),
    sammel: L.sammelrunden(los.records),
    abschluss: L.abschlussJePaket(steps, pkgs),
    warte: { pakete: n, aufrufe: warteN, min: warteMs / MIN, minJePaket: n ? warteMs / MIN / n : null, aufrufeJePaket: n ? warteN / n : null },
    produkt: L.produktWerkzeug(pkgs),
    schranke: { ...L.schranke({ ...zaehler, fehlt: fa ? fa.faelle.length : 0, wuensche: fa ? fa.wuensche : 0 }), basis: L.SCHRANKE_BASIS, zaehler, faelle: fa ? fa.faelle : null },
    kontingent: L.kontingent(kontingent, los.pakete),
    modelle: L.modelle(eng),
  };
  return { figures, notes };
}

/**
 * Which packages and agents count (Anf. 1 and 7): finished packages of the selection (all, or those of --pakete), their agents
 * and the agents outside packages (Los end, planning; with --pakete only planning). The Los end of the selection's runs stays
 * apart, to be spread over all finished packages of those runs. Pure.
 * → { records, pkgs, offen, los: { records, pakete } }
 */
function zaehlen(all, alle, wanted = []) {
  const inSel = (p) => S.paketPasst(p.key, wanted);
  const pkgs = alle.filter((p) => p.fertig && inSel(p));
  const offen = alle.filter((p) => !p.fertig && inSel(p));
  const zaehlt = new Set(pkgs.map((p) => p.key));
  const records = all.filter((r) => (isPkgStep(r) && r.lauf !== 'planung' ? zaehlt.has(r.pkey) : !wanted.length || r.lauf === 'planung'));
  const losRecords = all.filter((r) => r.kind && r.lauf !== 'planung' && !isPkgStep(r));
  return { records, pkgs, offen, los: { records: losRecords, pakete: alle.filter((p) => p.fertig).length } };
}

/** Writes the raw data of a selection to .werkstatt/messung/<folder>/ (datensatz.json, kennzahlen.json, orientierung.json). */
function schreibeRohdaten(x, { out = A.OUT, handtest, tabelleText }) {
  const dir = path.join(out, x.folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'datensatz.json'), JSON.stringify(x.records));
  const { orient, ...F } = x.F;
  fs.writeFileSync(path.join(dir, 'kennzahlen.json'), JSON.stringify({ erzeugt: new Date().toISOString(), quelle: x.source, laeufe: x.runs, figures: F, v458: x.V, jeLauf: x.jeLauf, pakete: x.pakete, nichtGezaehlt: x.offen || [], nachbesserungen: x.N.rows, gewinn: x.N.gewinn, c04: x.c04, handtest, notes: x.notes, laufzeitMs: Math.round(x.ms) }, null, 1));
  fs.writeFileSync(path.join(dir, 'orientierung.json'), JSON.stringify(x.orient || { entfaellt: 'nicht gerechnet (--ohne-orientierung)' }, null, 1));
  if (tabelleText) fs.writeFileSync(path.join(dir, 'messung.md'), tabelleText);
  return dir;
}

async function main(argv) {
  const t0 = performance.now();
  const o = A.parseArgs(argv);
  const source = A.sourceOf(o.quelle);
  if (o.liste) {
    console.log(A.catalogText(A.catalog(source)));
    return 0;
  }
  if (!o.lauf.length) {
    console.error('Aufruf: npm run messung -- --lauf <id>[,<id>…] [--vergleich <id>[,<id>…]] [--quelle <ordner>|laufend] [--planung <wf>,…] [--pakete <key>,…] [--vergleich-pakete <key>,…] [--tabelle <datei>] [--ohne-orientierung] [--kontingent <anfang>,<ende>[,…]] | --liste (Kopf von scripts/messung/auswertung.cjs)');
    return 2;
  }
  const cat = A.catalog(source);
  const git = gitIn(REPO);
  const sperrZeilen = sperrProtokoll();
  const karte = o.ohneOrientierung ? null : await O.loadKarte();
  const register = fs.existsSync(REGISTER) ? fs.readFileSync(REGISTER, 'utf8') : null;
  const common = { quelle: o.quelle, cat, git, sperrZeilen, ohneOrientierung: o.ohneOrientierung, karte, register, last: o.last };
  // --kontingent belongs to --lauf; the comparison shows „nicht erfasst“
  const m = await auswerten({ ...common, ids: o.lauf, planung: o.planung, pakete: o.pakete, kontingent: o.kontingent });
  const v = o.vergleich.length ? await auswerten({ ...common, ids: o.vergleich, pakete: o.vergleichPakete }) : null;
  const ht = handtests(fs.existsSync(path.join(REPO, 'tests/HANDTESTS.md')) ? fs.readFileSync(path.join(REPO, 'tests/HANDTESTS.md'), 'utf8') : '');
  const kopf = (a, b) => `# Messung ${a.name}${b ? ` gegen ${b.name}` : ''}\n\n**Datensatz:** ${path.relative(REPO, source) || source} (${a.runs.length} Läufe${b ? `; ${b.name}: ${b.runs.length}` : ''}); erzeugt mit \`npm run messung -- ${argv.join(' ')}\`; Dollar = Listenpreis-Gewicht wie Analyse §2. Handtests: ${ht.eintraege} Einträge, ${ht.offen} offen, ${ht.wartet} warten, Rückmeldungen Robins ${ht.rueckmeldungen}.\n\n`;
  const text = kopf(m, v) + tabelle(m, v);
  // messung.md of a folder always holds the table of that run alone, like kennzahlen.json beside it; the comparison gets a
  // file of its own (R13-H8-B2)
  const dir = schreibeRohdaten(m, { handtest: ht, tabelleText: kopf(m, null) + tabelle(m, null) });
  if (v) schreibeRohdaten(v, { handtest: ht, tabelleText: kopf(v, null) + tabelle(v, null) });
  const vergleich = v ? vergleichPfad(dir, v) : null;
  if (vergleich) fs.writeFileSync(vergleich, text);
  if (o.tabelle) fs.writeFileSync(path.resolve(o.tabelle), text);
  console.log(text);
  console.log(`Rohdaten: ${path.relative(REPO, dir)}/${vergleich ? ` · Vergleich: ${path.relative(REPO, vergleich)}` : ''} · Laufzeit ${m.name} ${(m.ms / 1000).toFixed(1)} s${v ? `, ${v.name} ${(v.ms / 1000).toFixed(1)} s` : ''}, gesamt ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return 0;
}

/** Where the comparison table of a run against `v` goes: messung-gegen-<folder of v>.md beside the run's own messung.md. */
function vergleichPfad(dir, v) {
  return path.join(dir, `messung-gegen-${v.folder}.md`);
}

module.exports = {
  isPkgStep, paketeAus, commitOfMsg, paketGit, auftragAbdeckung, linesAtGit, figures, v458, nachbesserungen, c04, sperrProtokoll, sperreWarten, handtests,
  f0, f1, pc, pc1, aenderung, punkte, ZEILEN, tabelle, vergleichSatz, auswerten, schreibeRohdaten, vergleichPfad, main,
  zaehlen, paketTabelle, f2, w1Kennzahlen, PREIS_HINWEIS, W1_NICHT_MESSBAR,
};

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`Fehler: ${e.message}`);
      process.exitCode = 2;
    },
  );
}
