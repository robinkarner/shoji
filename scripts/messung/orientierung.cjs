// Orientation of the build agents before their first edit (Paket r13-h8 Anf. 1 and 2; Fahrplan §5.9; taken over from
// .werkstatt/messung/h1-05-orientierung.mjs): every read access (Read, Grep, Glob and shell reads such as sed -n, cat,
// Get-Content, rg; data set of agenten.cjs) in five classes – Fundstelle (a file the package names: its section of the order
// plus hints, specs and lesen of the args, rules v2 of the code map), direkter Nachbar (imports or is imported by a
// Fundstelle, runtime and type edges, tests included), Doku, Sonstiges, echtes Doppellesen (the same lines of a tracked file
// read again; before the first edit nothing in the repo changed). Seeds and neighbours come from the code map (r13-h7,
// scripts/karte/) at the parent commit of the package; order and args only from git objects at that commit (finished runs'
// args move to the archive). Without the code map the orientation is left out with a note.
// New against H1 (§5.9 „nach P6 zusätzlich“, measured now as the baseline): the start list of the code map for the package
// (at most 40 files) – the share of the read src files that are on it and the changed src files outside it (G-21).
// Read-only: the store of the code map is loaded, never written. Usually called through `npm run messung`.
'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const REPO = path.resolve(module.path, '..', '..'); // module.path = the folder of this file
const KARTE = path.join(REPO, 'scripts/karte');
const KARTE_FILES = ['graph.mjs', 'fundstellen.mjs', 'quellen.mjs', 'speicher.mjs'];
const CL = ['fundstelle', 'nachbar', 'doku', 'sonst', 'doppel', 'unbekannt'];
const NL = '\n';

const DOKU = (p) => /^docs\/|\.md$|^claude\.md$|^scope\.md$|^konzept|^backlog|^agents\.md$/.test(p) || /^\.werkstatt\/leitung\/.*\.md$/.test(p);
const TRACKED = (p) => !!p && !/^\.werkstatt|^\.worktrees|^test-results|^[a-z]:\/|^\/|^~|node_modules/.test(p);
const isSrcPath = (p) => !!p && /^src\/.*\.\w+$/.test(p);

// R13-H1-B3: a glob in a shell read is resolved against the files at the parent commit. A content read
// (`cat src/platform/clipboard*.ts`) reads every matching file: one access each. A search or listing over a glob stays one
// access, assigned to its best matching file (Fundstelle before Nachbar before Doku), so a wide search does not count hundreds.
const GLOB = /[*?]/;
const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '$');
function expandGlobs(orient, tracked, rank) {
  const out = [];
  for (const o of orient) {
    if (o.p && GLOB.test(o.p) && !/^[a-z]:\/|^\/|^~/.test(o.p)) {
      const re = globRe(o.p.replace(/\/$/, ''));
      const hits = tracked.filter((f) => re.test(f));
      if (hits.length && o.kind === 'inhalt') {
        hits.forEach((f, i) => out.push({ ...o, p: f, chars: i === 0 ? o.chars : 0, part: i === 0 ? o.part : Math.max(1, o.part || 0), glob: o.p }));
        continue;
      }
      if (hits.length) {
        out.push({ ...o, p: [...hits].sort((x, y) => rank(x) - rank(y))[0], glob: o.p });
        continue;
      }
    }
    out.push(o);
  }
  return out;
}

/**
 * The five classes of one agent's reads before its first edit (h1-05, unchanged rules). Paths in lower case like the data set.
 * @param {object[]} orient the record's `orient` list
 * @param {{ seeds: Set<string>, nachbarn: Set<string>, tracked: string[] }} sets
 * → { cnt, chars, via, sub, aufrufe, n, globs, gelesen: Set<string> (files with content or search hits) }
 */
function classify(orient, { seeds, nachbarn, tracked }) {
  const list = expandGlobs(orient, tracked, (f) => (seeds.has(f) ? 0 : nachbarn.has(f) ? 1 : DOKU(f) ? 2 : 3));
  const seen = new Map(); // tracked file -> list of [a, b] already read
  const cnt = Object.fromEntries(CL.map((c) => [c, 0]));
  const chars = Object.fromEntries(CL.map((c) => [c, 0]));
  const via = {};
  const sub = {};
  const gelesen = new Set();
  let aufrufe = 0;
  for (const o of list) {
    let c;
    const pth = o.p;
    if (o.kind === 'unbekannt') c = 'unbekannt';
    else if (!pth) c = 'sonst';
    else {
      const a = o.a ?? 1;
      const b = o.b == null ? Infinity : o.b;
      if (o.kind === 'inhalt' && !o.err && TRACKED(pth) && a > 0) {
        const prev = seen.get(pth) || [];
        // covered share of [a, b] by earlier reads (whole = Infinity)
        let covered = 0;
        if (b === Infinity) covered = prev.some(([x, y]) => x <= a && y === Infinity) ? 1 : 0;
        else {
          let n = 0;
          for (let L = a; L <= b && L - a < 5000; L++) if (prev.some(([x, y]) => x <= L && L <= y)) n++;
          covered = n / Math.min(b - a + 1, 5000);
        }
        if (covered >= 0.8) c = 'doppel';
        prev.push([a, b]);
        seen.set(pth, prev);
      }
      if (!c) c = seeds.has(pth) ? 'fundstelle' : nachbarn.has(pth) ? 'nachbar' : DOKU(pth) ? 'doku' : 'sonst';
      if (!o.err) gelesen.add(pth);
    }
    cnt[c]++;
    chars[c] += o.chars || 0;
    if (c === 'sonst') {
      const s = !pth ? 'ohne Ziel' : /^\.werkstatt|^test-results/.test(pth) ? 'Werkstatt/Logs' : /node_modules/.test(pth) ? 'node_modules' : /^(src|tests|scripts)\/.*\.\w+$/.test(pth) ? 'Code anderswo' : /^(src|tests|scripts)(\/|$)/.test(pth) ? 'Code-Ordner' : 'sonst';
      sub[s] = (sub[s] || 0) + 1;
    }
    via[o.via] = (via[o.via] || 0) + 1;
    if (!o.part) aufrufe++;
  }
  return { cnt, chars, via, sub, aufrufe, n: list.length, globs: list.filter((o) => o.glob).length, gelesen };
}

/** Sum of rows: counts and characters per class, accesses, assigned share, start-list counts. */
function agg(rows) {
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const sub = {};
  for (const x of rows) for (const [k, v] of Object.entries(x.sub)) sub[k] = (sub[k] || 0) + v;
  const c = Object.fromEntries(CL.map((k) => [k, sum(rows.map((x) => x.cnt[k]))]));
  const ch = Object.fromEntries(CL.map((k) => [k, sum(rows.map((x) => x.chars[k]))]));
  const n = sum(Object.values(c));
  const st = rows.filter((x) => x.start);
  const start = {
    pakete: st.length,
    gelesenSrc: sum(st.map((x) => x.start.gelesenSrc)), gelesenAufListe: sum(st.map((x) => x.start.gelesenAufListe)),
    geaendertSrc: sum(st.map((x) => x.start.geaendertSrc)), geaendertAusserhalb: sum(st.map((x) => x.start.geaendertAusserhalb)),
  };
  return { agents: rows.length, n, aufrufe: sum(rows.map((x) => x.aufrufe)), c, ch, sub, assigned: n ? (n - c.unbekannt) / n : null, karteVor: sum(rows.map((x) => x.karteVor || 0)), start };
}

/** The code map's modules, or null when it is missing (H7 not built). */
async function loadKarte(dir = KARTE) {
  if (!KARTE_FILES.every((f) => fs.existsSync(path.join(dir, f)))) return null;
  const mods = await Promise.all(KARTE_FILES.map((f) => import(pathToFileURL(path.join(dir, f)).href)));
  return Object.assign({}, ...mods);
}

/**
 * Seeds, neighbours and start list of a package at one graph (pure, given the code map's functions).
 * → { seeds: Map<file, Set<reason>>, nachbarn: Set<lower>, seedL: Set<lower>, liste: Set<lower> }
 */
function paketSicht(K, graph, text, hubFiles) {
  const { seeds } = K.fundstellen(text, { files: graph.files.keys(), defsByName: graph.defsByName });
  const seedL = new Set([...seeds.keys()].map((f) => f.toLowerCase()));
  const nachbarn = new Set();
  for (const f of seeds.keys()) for (const dir of ['in', 'out']) for (const q of K.neighbours(graph, f, dir)) nachbarn.add(q.toLowerCase());
  for (const s of seedL) nachbarn.delete(s);
  const liste = seeds.size ? new Set(K.startList(K.pprRank(graph, seeds, hubFiles), seeds).map((x) => x.file.toLowerCase())) : new Set();
  return { seeds, seedL, nachbarn, liste };
}

/**
 * The args of the package at the parent commit: of the args files that list it, the one whose section and hints the prompt
 * names (the engine indents the prompt, so whitespace is collapsed), else the one with the section, else the run's prefix.
 */
function paketArgs(list, r) {
  const hits = list.filter((x) => (x.args.packages || []).some((p) => p.key === r.pkey));
  const sec = r.paketAbschnitt && r.paketAbschnitt.section;
  const prefix = String(r.label).split('/')[0];
  const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const prompt = flat(r.prompt);
  const own = (x) => x.args.packages.find((p) => p.key === r.pkey);
  const bySection = hits.filter((x) => sec && own(x).section === sec);
  const byHints = prompt ? bySection.filter((x) => flat(own(x).hints) && prompt.includes(flat(own(x).hints).slice(0, 200))) : [];
  const pick = byHints[0] || bySection[0] || hits.find((x) => x.args.prefix === prefix) || hits[0];
  if (!pick) return { args: {}, paket: {}, file: null };
  return { args: pick.args, paket: pick.args.packages.find((p) => p.key === r.pkey), file: pick.file };
}

/**
 * Orientation of the build and run-up agents of a data set.
 * @param {{ records: object[], pakete: { key: string, commit: string|null }[], karte?: object|null }} input
 * → { entfaellt: string|null, rows, gesamt, bau, anlauf, laufzeitMs }
 */
async function orientierung({ records, pakete, karte }) {
  const t0 = performance.now();
  const K = karte === undefined ? await loadKarte() : karte;
  if (!K) return { entfaellt: 'Karte (H7, scripts/karte/) fehlt – Orientierung entfällt', rows: [], laufzeitMs: 0 };
  const commitOf = new Map(pakete.map((p) => [p.key, p.commit]));
  let store;
  try {
    store = K.loadStore({ file: path.join(REPO, K.STORE_PATH) });
  } catch {
    store = K.emptyStore('nicht lesbar');
  }
  const graphs = new Map();
  const blobs = new Map();
  const argsLists = new Map();
  const blob = (sha) => {
    if (!blobs.has(sha)) blobs.set(sha, K.git(['cat-file', '-p', sha]));
    return blobs.get(sha);
  };
  const at = (parent) => {
    if (!graphs.has(parent)) {
      const src = K.atRev(parent);
      const { facts } = K.factsFor(src, { store, memory: { force: false } });
      const tsc = K.tsconfigOf({ rev: parent });
      const graph = K.buildGraph(facts, { exists: (p) => src.all.has(p), aliases: K.aliasesFrom(tsc.config, tsc.dir) });
      graphs.set(parent, { graph, tracked: [...src.all].map((f) => f.toLowerCase()), hubs: K.hubs(graph).map((h) => h.file) });
    }
    return graphs.get(parent);
  };
  const argsAt = (parent) => {
    if (!argsLists.has(parent)) {
      const list = [];
      for (const l of K.git(['ls-tree', '-r', parent, '--', 'docs/']).split(NL)) {
        const m = /^\d+ blob ([0-9a-f]+)\t(.*\/workflows\/[\w.-]+-args\.json)$/.exec(l);
        if (!m) continue;
        try {
          list.push({ file: m[2], args: JSON.parse(blob(m[1])) });
        } catch {
          /* not JSON at that commit */
        }
      }
      argsLists.set(parent, list);
    }
    return argsLists.get(parent);
  };
  const rows = [];
  try {
    for (const r of records.filter((x) => ['bau', 'anlauf'].includes(x.kind) && x.orient)) {
      const commit = commitOf.get(r.pkey);
      if (!commit) {
        rows.push({ label: r.label, skip: 'kein Paket-Commit' });
        continue;
      }
      const parent = K.parentOf(commit);
      const { graph, tracked, hubs } = at(parent);
      const { args, paket } = paketArgs(argsAt(parent), r);
      const auftrag = (r.paketAbschnitt && r.paketAbschnitt.auftrag) || paket.auftrag || args.auftrag;
      const section = (r.paketAbschnitt && r.paketAbschnitt.section) || paket.section || '';
      const auftragText = auftrag ? K.showAt(parent, auftrag) : null;
      const { text } = K.fundstellenText(auftragText, { ...paket, section });
      const sicht = paketSicht(K, graph, text, hubs);
      const k = classify(r.orient, { seeds: sicht.seedL, nachbarn: sicht.nachbarn, tracked });
      const changedAll = K.git(['diff', '--name-only', parent, commit]).split(NL).filter(Boolean);
      const changed = changedAll.map((f) => f.toLowerCase());
      const changedSrc = changedAll.filter((f) => graph.files.has(f) && f.startsWith('src/')).map((f) => f.toLowerCase());
      const readSrc = [...k.gelesen].filter(isSrcPath);
      const start = sicht.seeds.size
        ? { liste: sicht.liste.size, gelesenSrc: readSrc.length, gelesenAufListe: readSrc.filter((f) => sicht.liste.has(f)).length, geaendertSrc: changedSrc.length, geaendertAusserhalb: changedSrc.filter((f) => !sicht.liste.has(f)).length }
        : null;
      delete k.gelesen;
      rows.push({
        label: r.label, lauf: r.lauf, kind: r.kind, pkey: r.pkey, parent: parent.slice(0, 9), auftrag, section,
        seeds: sicht.seeds.size, seedsChanged: [...sicht.seedL].filter((f) => changed.includes(f)).length, nachbarn: sicht.nachbarn.size,
        ...k, karteVor: (r.karteRuns || []).filter((x) => x.vorAenderung).length, start,
      });
    }
  } catch (e) {
    // the code map's own memory check (under 1 GB free commit memory) or a git failure: no half result
    return { entfaellt: `Orientierung abgebrochen: ${e.message}`, rows: [], laufzeitMs: Math.round(performance.now() - t0) };
  }
  const ok = rows.filter((x) => !x.skip);
  return {
    entfaellt: null, rows, gesamt: agg(ok), bau: agg(ok.filter((x) => x.kind === 'bau')), anlauf: agg(ok.filter((x) => x.kind === 'anlauf')),
    graphen: graphs.size, laufzeitMs: Math.round(performance.now() - t0),
  };
}

module.exports = { CL, DOKU, TRACKED, globRe, expandGlobs, classify, agg, loadKarte, paketSicht, paketArgs, orientierung };
