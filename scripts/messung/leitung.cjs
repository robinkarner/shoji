// The Leitung's costs and Robin's waiting time per run (Paket r13-wk1 Anf. 3 and 4, Auftrag runde13-werkzeug „Paket W1 ·
// Messung nach N149“, W-E6; Durchsicht N148 Punkte 3 and 7, Rang 4). Read-only.
//
// Main sessions = every *.jsonl directly in the folder of the transcripts (not subagents/), read line by line in chunks, never
// as a whole (the main session has over 120 MB); only assistant lines and user lines without tool results are parsed. Taken
// over, not re-invented (docs/runde13/effizienz-n149/schritt-b/): leitung.cjs (the calls of the main sessions, each
// message.id and requestId once, priced by message.model), ausloeser.cjs (the trigger of a call: the last user message before
// it; which user messages are not Robin's) and fragen.cjs (AskUserQuestion until its tool_result). New: the active sections of
// a run (W-E6) and the halt from a turn-ending text reply of the Leitung to Robin's next message (fragen.cjs names it only in
// a comment). Prices: the one table PRICE of scripts/messung/agenten.cjs.
'use strict';

const fs = require('fs');
const path = require('path');
const { Buffer } = require('buffer');
const { StringDecoder } = require('string_decoder');

const A = require('./agenten.cjs');

const MIN = 60000;
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const median = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ------------------------------------------------------------------------------------------------ user lines and triggers
/**
 * Kind of a user line of a main session (ausloeser.cjs, leitung.cjs): werkzeug (a tool result), monitor, ablauf (a workflow
 * finished), hintergrund (another background task finished), erinnerung (`<system-reminder`), fortsetzung (the summary after a
 * compaction), befehl (a local command or a meta line), robin, leer. Pure.
 */
function nutzerArt(o) {
  if (o._tr) return 'werkzeug';
  const m = o.message && o.message.content;
  const t = typeof m === 'string' ? m : Array.isArray(m) ? m.map((b) => (b.type === 'text' ? b.text : b.type === 'tool_result' ? '[tr]' : '')).join(' ') : '';
  if (/^\s*<task-notification/.test(t)) return /Monitor/.test(t) ? 'monitor' : /orkflow/.test(t) ? 'ablauf' : 'hintergrund';
  if (Array.isArray(m) && m.some((b) => b.type === 'tool_result')) return 'werkzeug';
  if (/^\s*<system-reminder/.test(t)) return 'erinnerung';
  if (!t.trim()) return 'leer';
  if (/continued from a previous/.test(t)) return 'fortsetzung';
  if (o.isMeta || /^\s*<(command-|local-command)/.test(t)) return 'befehl';
  return 'robin';
}
/** The trigger a user line sets (ausloeser.cjs; a local command counts as Robin there); undefined = the trigger continues. */
const AUSLOESER = { robin: 'robin', befehl: 'robin', monitor: 'monitor', ablauf: 'fertig', hintergrund: 'fertig', fortsetzung: 'sonst' };
const AUSLOESER_NAMEN = ['robin', 'monitor', 'fertig', 'sonst'];

/** Dollars of one call at the price of its family (the one table PRICE; cache write 1.25x / 2x input as agenten.cjs). Pure. */
function aufrufKosten(u, fam) {
  const P = fam ? A.PRICE[fam] : A.NO_PRICE;
  const cc = u.cache_creation || {};
  const cc1h = cc.ephemeral_1h_input_tokens || 0;
  const cc5 = (u.cache_creation_input_tokens || 0) - cc1h;
  return ((u.input_tokens || 0) * P.in + (u.output_tokens || 0) * P.out + (u.cache_read_input_tokens || 0) * P.cr + cc5 * 1.25 * P.in + cc1h * 2 * P.in) / 1e6;
}
const tokenVon = (u) => (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);

/**
 * One main session, its parsed lines in file order. Calls (assistant lines with usage; each message.id and requestId once, the
 * first line counts like leitung.cjs) whose time lies in a section of `fenster`, each with its trigger; every AskUserQuestion
 * with the time of its tool_result (or open); every halt from a turn-ending text reply of the Leitung (the first after Robin's
 * last message) to Robin's next message (other user lines are no answer). Pure.
 * → { aufrufe: [{ key, t, fam, usd, cr, out, ausloeser, session }], fragen: [{ t, antwort, n, session }], halte: [{ a, b, session }], letzte }
 */
function hauptsitzung(zeilen, { fenster = [], session = '?' } = {}) {
  const inFenster = (t) => fenster.some(([a, b]) => t >= a && t <= b);
  const seen = new Set();
  const aufrufe = [];
  const fragen = new Map();
  const halte = [];
  let ausl = 'sonst';
  let haltSeit = null;
  let letzte = null;
  for (const o of zeilen) {
    const t = o.timestamp ? Date.parse(o.timestamp) : NaN;
    if (Number.isFinite(t) && (letzte == null || t > letzte)) letzte = t;
    if (o.type === 'user') {
      const art = nutzerArt(o);
      if (art === 'werkzeug') {
        const ids = o._tr || (Array.isArray(o.message && o.message.content) ? o.message.content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id) : []);
        for (const id of ids) {
          const f = fragen.get(id);
          if (f && f.antwort == null && Number.isFinite(t)) f.antwort = t;
        }
      }
      if (AUSLOESER[art]) ausl = AUSLOESER[art];
      if (art === 'robin' && haltSeit != null && Number.isFinite(t)) {
        halte.push({ a: haltSeit, b: t, session });
        haltSeit = null;
      }
      continue;
    }
    if (o.type !== 'assistant' || !o.message) continue;
    const m = o.message;
    const content = Array.isArray(m.content) ? m.content : [];
    for (const b of content) {
      if (b.type === 'tool_use' && b.name === 'AskUserQuestion' && Number.isFinite(t)) fragen.set(b.id, { t, antwort: null, n: ((b.input && b.input.questions) || []).length, session });
    }
    if (m.stop_reason === 'end_turn' && !content.some((b) => b.type === 'tool_use') && haltSeit == null && Number.isFinite(t)) haltSeit = t;
    if (!m.usage || !m.id) continue;
    const key = `${m.id}:${o.requestId || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!Number.isFinite(t) || !inFenster(t)) continue;
    let fam;
    try {
      fam = A.familieVon(m.model);
    } catch (e) {
      throw new Error(`Hauptsitzung ${session}, Aufruf ${m.id}: ${e.message}`);
    }
    if (!fam) {
      if (tokenVon(m.usage) > 0) throw new Error(`Hauptsitzung ${session}, Aufruf ${m.id}: Token ohne Preisfamilie (Modell „${m.model || ''}“)`);
      continue;
    }
    aufrufe.push({ key, t, fam, usd: aufrufKosten(m.usage, fam), cr: m.usage.cache_read_input_tokens || 0, out: m.usage.output_tokens || 0, ausloeser: ausl, session });
  }
  return { aufrufe, fragen: [...fragen.values()], halte: haltSeit != null ? [...halte, { a: haltSeit, b: null, session }] : halte, letzte };
}

// ------------------------------------------------------------------------------------------------ reading a main session
const TS = /"timestamp":"([^"]+)"/;
/**
 * The lines of a main session for `hauptsitzung`, streamed in chunks of 1 MB (never the whole file): assistant lines and user
 * lines parsed; a user line with a tool result only as { type, timestamp, _tr: [tool_use_id] } (its large content stays
 * unparsed; the first unescaped "timestamp" of such a line is its own, after message); other lines skipped.
 */
function* zeilenAus(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  const dec = new StringDecoder('utf8');
  let rest = '';
  function* take(l) {
    if (!l) return;
    const user = l.includes('"type":"user"');
    const ass = l.includes('"type":"assistant"');
    if (!user && !ass) return;
    if (user && !ass && l.includes('"type":"tool_result"')) {
      yield { type: 'user', timestamp: (TS.exec(l) || [])[1], _tr: [...l.matchAll(/"tool_use_id":"([^"]+)"/g)].map((x) => x[1]) };
      return;
    }
    try {
      yield JSON.parse(l);
    } catch {
      /* a line being written (live source) or broken: skipped */
    }
  }
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      const parts = (rest + dec.write(buf.subarray(0, n))).split('\n');
      rest = parts.pop();
      for (const l of parts) yield* take(l);
    }
    yield* take(rest + dec.end());
  } finally {
    fs.closeSync(fd);
  }
}
/** The main sessions of a source folder: every *.jsonl directly in it (W-E6). */
const hauptsitzungen = (root) => (fs.existsSync(root) ? fs.readdirSync(root).filter((f) => f.endsWith('.jsonl')).sort().map((f) => path.join(root, f)) : []);
/**
 * Every main session of `root` read once: the calls in `fenster` (each key once over all sessions), the questions, the halts and
 * the last time per session. → { aufrufe, fragen, halte, sitzungen: [{ id, letzte }] }
 */
function hauptsitzungenLesen(root, { fenster }) {
  const seen = new Set();
  const out = { aufrufe: [], fragen: [], halte: [], sitzungen: [] };
  for (const f of hauptsitzungen(root)) {
    const id = path.basename(f, '.jsonl');
    const h = hauptsitzung(zeilenAus(f), { fenster, session: id });
    for (const c of h.aufrufe) {
      if (seen.has(c.key)) continue;
      seen.add(c.key);
      out.aufrufe.push(c);
    }
    out.fragen.push(...h.fragen);
    out.halte.push(...h.halte);
    out.sitzungen.push({ id, letzte: h.letzte });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ sections and intervals
/**
 * The active sections of one run (W-E6): the union of the active blocks of its agents (Los end included); a gap without an
 * active agent of at most `pause` (PAUSE_MS, 45 min) belongs to the section, a longer one is a halt. Pure.
 * → { abschnitte: [[a, b]], halte: [{ a, b, ms }] }
 */
function aktiveAbschnitte(bloecke, pause = A.PAUSE_MS) {
  const s = bloecke.filter((x) => x && Number.isFinite(x[0]) && Number.isFinite(x[1]) && x[1] >= x[0]).map((x) => [x[0], x[1]]).sort((x, y) => x[0] - y[0]);
  const abschnitte = [];
  const halte = [];
  for (const [a, b] of s) {
    const last = abschnitte[abschnitte.length - 1];
    if (last && a - last[1] <= pause) last[1] = Math.max(last[1], b);
    else {
      if (last) halte.push({ a: last[1], b: a, ms: a - last[1] });
      abschnitte.push([a, b]);
    }
  }
  return { abschnitte, halte };
}
/** Union of intervals [a, b] (overlapping or touching ones merged). Pure. */
function vereinigung(iv) {
  const s = iv.filter((x) => x && x[1] >= x[0]).map((x) => [x[0], x[1]]).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
/**
 * The halts of a selection (R13-WK1-B1): the union of the runs' halts without the times another selected run is active (the
 * union of all sections), so a gap two runs share counts once; what is left of a halt and lasts at most `pause` is a pause
 * between active sections, no halt. Gaps between two runs one after the other stay out (they are no halt of a run). Pure.
 * @param {{ run, halte: { a, b }[] }[]} laeufe @param {number[][]} abschnitte union of the sections of all runs
 * → [{ a, b, ms, run }] (run: the runs whose halt it is, joined by „, “)
 */
function halteDerAuswahl(laeufe, abschnitte, pause = A.PAUSE_MS) {
  const hs = laeufe.flatMap((l) => l.halte.map((h) => ({ a: h.a, b: h.b, run: l.run }))).sort((x, y) => x.a - y.a);
  const merged = [];
  for (const h of hs) {
    const last = merged[merged.length - 1];
    if (last && h.a <= last.b) {
      last.b = Math.max(last.b, h.b);
      if (!last.runs.includes(h.run)) last.runs.push(h.run);
    } else merged.push({ a: h.a, b: h.b, runs: [h.run] });
  }
  const out = [];
  for (const m of merged) {
    let a = m.a;
    for (const [sa, sb] of abschnitte) {
      if (sb <= a || sa >= m.b) continue;
      if (sa > a) out.push({ a, b: sa, runs: m.runs });
      a = Math.max(a, sb);
    }
    if (a < m.b) out.push({ a, b: m.b, runs: m.runs });
  }
  return out.filter((h) => h.b - h.a > pause).map((h) => ({ a: h.a, b: h.b, ms: h.b - h.a, run: h.runs.join(', ') }));
}
/**
 * The runs of a selection from their records (every agent of an engine run, planning left out): per run its active sections
 * and halts (gaps over PAUSE_MS between its own agents), start and end; the union of the sections over all runs (each call
 * once) and the halts of the selection (halteDerAuswahl: each gap once). Pure.
 * → { laeufe: [{ run, lauf, start, end, abschnitte, halte }], abschnitte, halte }
 */
function laufAbschnitte(records) {
  const by = new Map();
  for (const r of records.filter((x) => x.lauf !== 'planung')) {
    if (!by.has(r.run)) by.set(r.run, []);
    by.get(r.run).push(r);
  }
  const laeufe = [...by].map(([run, rs]) => {
    const { abschnitte, halte } = aktiveAbschnitte(rs.flatMap((r) => r.blocks || []));
    const starts = rs.map((r) => Date.parse(r.tStart)).filter(Number.isFinite);
    const ends = rs.map((r) => Date.parse(r.tEnd)).filter(Number.isFinite);
    return { run, lauf: rs[0].lauf, start: starts.length ? Math.min(...starts) : null, end: ends.length ? Math.max(...ends) : null, abschnitte, halte };
  });
  const abschnitte = vereinigung(laeufe.flatMap((l) => l.abschnitte));
  return { laeufe, abschnitte, halte: halteDerAuswahl(laeufe, abschnitte) };
}
/**
 * Robin's waiting intervals (Anf. 4): per run from the end of the run before it in time (the latest end of another workflow
 * run in the folder of the transcripts before its start; without one its own start) to its own end, so the stop before it is
 * included; several runs merged, each wait once. Pure.
 * @param {{ run, start, end }[]} laeufe @param {{ run, end }[]} andere ends of every run of the source
 */
function wartIntervalle(laeufe, andere) {
  return vereinigung(laeufe.filter((l) => l.start != null && l.end != null).map((l) => {
    const vor = andere.filter((x) => x.run !== l.run && x.end != null && x.end < l.start).map((x) => x.end);
    return [vor.length ? Math.max(...vor) : l.start, l.end];
  }));
}

/** The newest timestamp at the end of one transcript (64 KB of its tail; 1 MB, then the whole file when the tail has none). */
function endeDerAufzeichnung(f) {
  const size = fs.statSync(f).size;
  for (const len of [1 << 16, 1 << 20, size]) {
    const n = Math.min(len, size);
    const fd = fs.openSync(f, 'r');
    const buf = Buffer.alloc(n);
    try {
      fs.readSync(fd, buf, 0, n, size - n);
    } finally {
      fs.closeSync(fd);
    }
    const ts = [...buf.toString('utf8').matchAll(/"timestamp":"([^"]+)"/g)].map((x) => Date.parse(x[1])).filter(Number.isFinite);
    if (ts.length) return Math.max(...ts);
    if (n === size) break;
  }
  return null;
}
/**
 * The last time of a run in the transcripts: the newest timestamp over the ends of all its agent transcripts (R13-WK1-B3: the
 * modification time is no guide, a backup copy sets it to the copy time). → ms or null
 */
function laufEnde(rd) {
  let best = null;
  for (const f of fs.readdirSync(rd).filter((x) => /^agent-.*\.jsonl$/.test(x))) {
    const t = endeDerAufzeichnung(path.join(rd, f));
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

// ------------------------------------------------------------------------------------------------ figures
/**
 * The Leitung row (Anf. 3): calls, cache reads, dollars, dollars per finished package, the sessions with their calls, the halts
 * of the runs; and the calls by trigger (Rang 4). Pure.
 */
function leitungKennzahl({ aufrufe, halte = [], pakete = 0 }) {
  const sitzungen = {};
  for (const c of aufrufe) sitzungen[c.session] = (sitzungen[c.session] || 0) + 1;
  const ausloeser = Object.fromEntries(AUSLOESER_NAMEN.map((k) => [k, { aufrufe: 0, usd: 0 }]));
  for (const c of aufrufe) {
    const x = ausloeser[c.ausloeser] || ausloeser.sonst;
    x.aufrufe++;
    x.usd += c.usd;
  }
  const usd = sum(aufrufe.map((c) => c.usd));
  return {
    aufrufe: aufrufe.length, crMio: sum(aufrufe.map((c) => c.cr)) / 1e6, usd, jePaket: pakete ? usd / pakete : null, pakete, sitzungen,
    halte: { n: halte.length, h: sum(halte.map((h) => h.ms)) / 3.6e6, liste: halte.map((h) => ({ von: new Date(h.a).toISOString(), bis: new Date(h.b).toISOString(), h: h.ms / 3.6e6, run: h.run })) },
    ausloeser, familien: aufrufe.reduce((o, c) => ((o[c.fam] = (o[c.fam] || 0) + 1), o), {}),
  };
}
/**
 * Robin's waiting time (Anf. 4) in the intervals: (a) selection windows = AskUserQuestion to its tool_result (fragen.cjs),
 * (b) halts = a turn-ending text reply to Robin's next message; each counts when it starts in an interval (with its whole
 * duration); open = without an answer yet. Pure.
 */
function wartezeit({ fragen, halte, intervalle }) {
  const drin = (t) => intervalle.some(([a, b]) => t >= a && t <= b);
  const fr = fragen.filter((f) => drin(f.t));
  const ha = halte.filter((h) => drin(h.a));
  const minF = fr.filter((f) => f.antwort != null).map((f) => (f.antwort - f.t) / MIN);
  const minH = ha.filter((h) => h.b != null).map((h) => (h.b - h.a) / MIN);
  return {
    fenster: { n: fr.length, fragen: sum(fr.map((f) => f.n)), medianMin: median(minF), summeH: sum(minF) / 60, offen: fr.filter((f) => f.antwort == null).length },
    halte: { n: ha.length, medianMin: median(minH), summeH: sum(minH) / 60, offen: ha.filter((h) => h.b == null).length },
    intervalle: intervalle.map(([a, b]) => [new Date(a).toISOString(), new Date(b).toISOString()]),
    liste: {
      fenster: fr.map((f) => ({ frage: new Date(f.t).toISOString(), antwort: f.antwort != null ? new Date(f.antwort).toISOString() : null, n: f.n, min: f.antwort != null ? (f.antwort - f.t) / MIN : null, session: f.session })),
      halte: ha.map((h) => ({ von: new Date(h.a).toISOString(), bis: h.b != null ? new Date(h.b).toISOString() : null, min: h.b != null ? (h.b - h.a) / MIN : null, session: h.session })),
    },
  };
}

module.exports = {
  nutzerArt, AUSLOESER, AUSLOESER_NAMEN, aufrufKosten, hauptsitzung, zeilenAus, hauptsitzungen, hauptsitzungenLesen,
  aktiveAbschnitte, vereinigung, halteDerAuswahl, laufAbschnitte, wartIntervalle, laufEnde, leitungKennzahl, wartezeit,
};
