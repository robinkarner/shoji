// Measuring the agent runs (Paket r13-h8; Auftrag runde13-harness „Paket H8 · Messung als Skripte“; Fahrplan §3.10, §5.9):
// one record per agent (workflow step) from the transcripts of Claude Code, read-only. Taken over from the workshop scripts,
// not re-invented: .werkstatt/harness/c-02-messung.cjs (time, tokens, cost, cache rebuilds, reads before the first edit) with
// the extensions of H1 (.werkstatt/messung/h1-02-agenten.cjs: shell reads with paths, test runs by kind, tsc runs, order
// reads, red cases), the test runs of c-07-testlaeufe.cjs and the tool calls per model call of
// .werkstatt/harness-fahrplan/a-zuege.cjs (G-22a). New in H8 (§5.9): calls of the code map (`karte`), the working directory
// of the agent (for the lock protocol), the package section named in the prompt and, for build and run-up agents, the prompt
// itself (for the orientation: which args the package had). New in T1 (r13-t1): the field t1 per agent (timeline with
// background runs, model calls, output; scripts/messung/schritte.cjs) and transcripts read in chunks, never as one string.
// New in W1 (r13-wk1): one price table with Sonnet cache reads at 0.10 $ and Fable (familieVon; an unknown model throws),
// `node scripts/warte.mjs` as waiting, and the findings, done and skipped of collected builds (sammel, scripts/messung/los.cjs).
// New in W3 (r13-wk3): the field last per agent – Jest/Vitest outputs and Playwright start lines in its tool results and the
// logs its commands write (scripts/messung/lastfaktor.cjs agentLast) – and the option --last of npm run messung.
//
//   node scripts/messung/agenten.cjs --lauf <id>[,<id>…] [--quelle <ordner>|laufend] [--planung <wf>,…]
//   node scripts/messung/agenten.cjs --liste [--quelle …]
//
// <id> is a run name (k, g, kd, u, u2, s3, s-rest, h), a prefix of the step names (r13k, r13h, …) or a workflow run id
// (wf_…). Source: the backup .werkstatt/messung/roh/C--Users-robin-GitRepos-boardy (default) or `laufend` = the live
// transcripts under ~/.claude/projects/<repo>/. Writes only .werkstatt/messung/<lauf>/datensatz.json (the H1 files
// agenten.json stay untouched). The format of the transcripts is an internal store of Claude Code, not a promised interface
// (Fahrplan §3.10 „Grenze“). Usually called through `npm run messung` (scripts/messung/auswertung.cjs).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Buffer } = require('buffer');
const { StringDecoder } = require('string_decoder');

const S = require('./schritte.cjs');
const L = require('./los.cjs');
const LF = require('./lastfaktor.cjs');

// module.path = the folder of this file (__dirname, which the linter does not know in .cjs files here)
const REPO = path.resolve(module.path, '..', '..');
const BACKUP = path.join(REPO, '.werkstatt/messung/roh/C--Users-robin-GitRepos-boardy');
const OUT = path.join(REPO, '.werkstatt/messung');

// Engine runs by the prefix of their step names (CLAUDE.md „Abläufe“: fixed step names). Names as in H1, so the raw data of
// a run lands in the same folder .werkstatt/messung/<name>/; a prefix not listed keeps its own name (r14a → r14a).
const LAUF = { r13s2: 's-rest', r13s3: 's3', r13u: 'u', r13u2: 'u2', r13k: 'k', r13kd: 'kd', r13g: 'g', r13h: 'h' };
// Planning and side runs, each assigned to the run it prepared (H1, checked by hand against the run's own labels; „sonst“
// = for no run). A planning run not listed here comes in with --planung.
const PLAN_FUER = {
  'wf_cbbf608f-a33': 'sonst', // argon: briefing N066 (marketing), no Los
  'wf_8ed678db-b50': 's3', // s3:planen
  'wf_7fe7c72c-b11': 'u', // spez:* (specs for the big Los U)
  'wf_a29673b2-256': 'u', // u-auftrag:*
  'wf_21e2de88-f8e': 'u', // pruefung/wortlaut, brauchbarkeit (during U)
  'wf_764548ac-c65': 'sonst', // doku/* (N081 tidy-up)
  'wf_88ac0629-3bc': 'sonst', // doku/nachbessern
  'wf_8e601410-ddc': 'kd', // Kalender-Durchsicht
  'wf_c71f2e85-5e8': 'g', // entwurf:g-*
  'wf_4d028a56-2f8': 'kd', // kd-merge
  'wf_796f2de4-369': 'h', // harness analysis
  'wf_74505cb1-028': 'h', // harness Fahrplan
  'wf_4be7d54e-5fe': 'h', // gesamtplan (register, plan before Los H)
  'wf_c97defbf-c37': 'h', // harness-auftrag
};

const PAUSE_MS = 45 * 60 * 1000; // gaps longer than this count as pause (Monitor max 30 min, Bash max 10 min)

// Prices per 1M tokens, the one price table of every row (agents, Leitung, models): claude-api skill, Stand 2026-11-03 – Opus 5.5
// 4/20 $, cache read 0.20 $; Sonnet 5.5 2/10 $, cache read 0.10 $ (r13-wk1, D-7: until then 0.20, older tables price Sonnet
// steps too high); Fable 5.2 8/40 $, cache read 0.20 $ (r13-wk1 Anf. 11, Los V; until then every model without „sonnet“ at the
// Opus price); cache write 5 min = 1.25x input, 1 h = 2x input. A list-price weight like Analyse §2, no invoice.
const PRICE = {
  opus: { in: 4, out: 20, cr: 0.2 },
  sonnet: { in: 2, out: 10, cr: 0.1 },
  fable: { in: 8, out: 40, cr: 0.2 },
};
/**
 * Price family of a model id (r13-wk1 Anf. 11): fable (also mythos), sonnet, opus; empty or `<synthetic>` (no model call) →
 * null. Any other id throws instead of counting silently at a wrong price. Pure.
 */
function familieVon(model) {
  const m = String(model || '');
  if (!m || m === '<synthetic>') return null;
  if (/fable|mythos/.test(m)) return 'fable';
  if (/sonnet/.test(m)) return 'sonnet';
  if (/opus/.test(m)) return 'opus';
  throw new Error(`unbekanntes Modell „${m}“: keine Preiszeile in PRICE (scripts/messung/agenten.cjs)`);
}
const NO_PRICE = { in: 0, out: 0, cr: 0 };

function norm(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/c\//i, 'c:/').toLowerCase();
}
function relRepo(p) {
  const n = norm(p);
  const i = n.indexOf('gitrepos/boardy/');
  return i >= 0 ? n.slice(i + 'gitrepos/boardy/'.length) : n;
}
const BIG = [
  ['CLAUDE.md', /(^|\/)claude\.md$/],
  ['CODEKARTE', /docs\/codekarte\.md$/],
  ['GEMEINSAM', /auftraege\/gemeinsam\.md$/],
  ['Auftrag (runde*.md)', /auftraege\/runde1[23]-[a-z0-9-]+\.md$/],
  ['STAND', /docs\/stand\.md$/],
  ['PLAN', /docs\/plan\.md$/],
  ['projekt-lehren', /projekt-lehren\.md$/],
  ['NACHRICHTEN-WORTLAUT', /nachrichten-wortlaut\.md$/],
  ['AENDERUNGEN', /docs\/aenderungen\.md$/],
  ['EIGENTUEMER-VORGABEN', /eigentuemer-vorgaben\.md$/],
  ['bereiche.json', /tests\/web\/bereiche\.json$/],
];
const BIG_NAMES = [
  ['CLAUDE.md', /claude\.md/],
  ['CODEKARTE', /codekarte\.md/],
  ['GEMEINSAM', /gemeinsam\.md/],
  ['Auftrag (runde*.md)', /auftraege\/runde1[23]-[a-z0-9-]+\.md/],
  ['STAND', /docs\/stand\.md/],
  ['PLAN', /docs\/plan\.md/],
  ['projekt-lehren', /projekt-lehren\.md/],
  ['NACHRICHTEN-WORTLAUT', /nachrichten-wortlaut\.md/],
  ['AENDERUNGEN', /aenderungen\.md/],
  ['EIGENTUEMER-VORGABEN', /eigentuemer-vorgaben\.md/],
  ['bereiche.json', /bereiche\.json/],
];
function bigOf(p) {
  const r = relRepo(p);
  if (r.includes('docs/archiv/')) return null;
  for (const [n, re] of BIG) if (re.test(r)) return n;
  return null;
}
function bigInCmd(cmd) {
  const c = norm(cmd);
  const out = [];
  for (const [n, re] of BIG_NAMES) if (re.test(c)) out.push(n);
  return out;
}

/** Class of a shell command (c-02): test, check, export, types, wait…, messung, git, read, wait, node, system, fs, http, other. */
function classifyShell(cmd) {
  const c = String(cmd || '').toLowerCase();
  // r13-wk1 Anf. 1: `node scripts/warte.mjs <protokoll>` waits like the wait loop (by the protocol: export or test)
  if (S.istWarteMjs(cmd)) return /export|perf-dist|mess-export|stable/.test(c) ? 'wait-export' : 'wait-test';
  if (/playwright|vitest|\bjest\b|test:web|test:unit|test:timing|test:coverage|npm (run )?test\b|test-web\.mjs|pruefen\.cjs/.test(c)) return 'test';
  if (/npm run check(?!:docs)\b|npm run check$/.test(c)) return 'check';
  if (/export:|expo export|perf:dist|npm run stable|release:check|gradle|prebuild|eas build|stable:serve/.test(c)) return 'export';
  if (/\btsc\b|eslint|npm run lint|typecheck/.test(c)) return 'types';
  if (/check:docs/.test(c)) return 'check';
  if (/(until |while |for i in )/.test(c) && /sleep/.test(c)) return /export|perf-dist|mess-export|stable/.test(c) ? 'wait-export' : 'wait-test';
  if (/node /.test(c) && /tests\/perf\/tools|diagnose\.cjs|latenz\.cjs|\bmess|frame|gate-a/.test(c)) return 'messung';
  const c2 = c.replace(/^\s*(cd\s+[^;&|]+(&&|;)\s*)+/, '').replace(/^\s*set-location\s+[^;]+;\s*/, '');
  if (/^git\b/.test(c2)) return 'git';
  if (/^(cat|head|tail|sed -n|grep|rg|find|ls|wc|awk|get-content|select-string|gc |type |dir\b|get-childitem|stat|file |tree|diff|less|more|cut|sort|uniq|jq|du)\b/.test(c2)) return 'read';
  if (/^(sleep|start-sleep)/.test(c2)) return 'wait';
  if (/^node\b|^npx tsx|^python/.test(c2)) return 'node';
  if (/get-ciminstance|freevirtualmemory|get-process|netstat|tasklist|get-nettcpconnection|stop-process|taskkill/.test(c)) return 'system';
  if (/^(mkdir|cp|mv|rm|touch|echo|printf|new-item|copy-item|move-item|remove-item)\b/.test(c2)) return 'fs';
  if (/^curl|invoke-webrequest/.test(c2)) return 'http';
  return 'other';
}
// R13-H1-B1: a real start of a browser run (the test script or Playwright's test command, never --list) and of a unit run
const WEB_START = /npm run test:web|npm run test:timing|npx playwright test(?![^;&|\n]*--list)|node scripts[\\/]test-web\.mjs|playwright[\\/]test[\\/]cli\.js test(?![^;&|\n]*--list)/;
const UNIT_START = /vitest run|npx vitest|npx jest|test:unit/;
/** Options of the test script and Playwright that take the next word as their value. */
const VALUE_OPTS = /^(--project|--projekt|--grep|--grep-invert|-g|--workers|-j|--repeat-each|--retries|--reporter|--global-timeout|--timeout|-c|--config|--output|--max-failures|-x|--shard|--trace)$/;
/** Short spec names after the start of a browser run (`npm run test:web -- r13-k2 board`): Playwright's file filters. */
function specNames(cmd) {
  const m = /(?:npm run test:web(?::betroffen|:rot)?|npm run test:timing|npx playwright test|node scripts[\\/]test-web\.mjs)([^;&|\n>]*)/.exec(String(cmd || ''));
  if (!m) return [];
  const toks = [...m[1].matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3]);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === '--') continue;
    if (/^-/.test(t)) {
      if (VALUE_OPTS.test(t)) i++;
      continue;
    }
    if (/^\d+$/.test(t) || /[$`%*~^]/.test(t) || !/^[\w./\\:-]+$/.test(t)) continue;
    out.push(t.replace(/\\/g, '/').replace(/:\d+(:\d+)?$/, ''));
  }
  return [...new Set(out)];
}
/** Kind of a test run (H1): web, check or unit, and for web runs gezielt, betroffen, alle, rot, timing, visual, smoke, … */
function testRunOf(cmd) {
  const webStart = WEB_START.test(cmd);
  const kindRun = webStart ? 'web' : /npm run check\b/.test(cmd) ? 'check' : UNIT_START.test(cmd) ? 'unit' : null;
  if (!kindRun) return null;
  const specs = [...new Set((cmd.match(/tests[\\/]web[\\/][\w/.-]+?\.spec\.ts/g) || []).map((s) => s.replace(/\\/g, '/')))];
  // short spec names (`npm run test:web -- r13-k2 r12-p13`) are file filters too
  const names = kindRun === 'web' ? specNames(cmd).filter((n) => !specs.some((s) => s.includes(n))) : [];
  const rep = Number((cmd.match(/--repeat-each[= ](\d+)/) || [])[1] || 1);
  const art =
    kindRun !== 'web' ? kindRun
      : /--alle/.test(cmd) ? 'alle'
        : /test:web:betroffen/.test(cmd) ? 'betroffen'
          : /test:web:rot/.test(cmd) ? 'rot'
            : /test:timing|@timing/.test(cmd) ? 'timing'
              : /@visual/.test(cmd) ? 'visual'
                : /@smoke/.test(cmd) ? 'smoke'
                  : /@perf/.test(cmd) ? 'perf'
                    : specs.length || names.length ? 'gezielt'
                      : /\$SPECS|\$\{?S\b|bereich/i.test(cmd) ? 'bereich' : 'sonst';
  const projects = (cmd.match(/--project[= ](\w+)/g) || []).map((s) => s.split(/[= ]/)[1]);
  return { kindRun, art, rep, specs, names, projects };
}
/** A call of the code map (r13-h7): `npm run karte -- wer …`, `node scripts/karte/karte.mjs tests …` (also under pruefen.cjs). */
function karteCall(cmd) {
  const m = /(?:npm run karte(?:\s+--)?|node\s+(?:\.\/)?scripts[\\/]karte[\\/]karte\.mjs)\s+([a-z]+)/i.exec(String(cmd || ''));
  return m ? m[1].toLowerCase() : null;
}
function classifyMonitor(inp) {
  const s = (String(inp.command || '') + ' ' + String(inp.description || '')).toLowerCase();
  if (/export/.test(s)) return 'mon-export';
  if (/pw|playwright|spec|test|run-|suite|probe|jest|vitest|bereich|handy|lauf|check|tsc|smoke|abnahme|rot/.test(s)) return 'mon-test';
  return 'mon-other';
}
/** What is being read: code, docs, workshop/logs. */
function readTarget(s) {
  const c = norm(s);
  if (/\.werkstatt|\.log\b|\/temp\/|tasks\/|scratchpad|\.worktrees\/[^ ]*\.werkstatt|playwright-report|test-results/.test(c)) return 'lesen-werkstatt';
  if (/(^|[\s'"=/])docs\/|\.md\b|claude\.md|scope\.md|konzept|backlog/.test(c)) return 'lesen-doku';
  if (/(^|[\s'"=/])(src|tests|scripts|app)\/|\.(tsx?|mjs|cjs|js|json)\b|package\.json|metro\.config|playwright\.config/.test(c)) return 'lesen-code';
  return 'lesen-sonst';
}
/** Category of a tool call (c-02), the unit of the time and token attribution. */
function toolCat(name, input) {
  if (name === 'Read') {
    const p = norm(input.file_path);
    if (/\.(png|jpe?g|gif|webp|bmp)$/.test(p)) return 'bild';
    return readTarget(p);
  }
  if (name === 'Grep' || name === 'Glob') return readTarget(String(input.path || '') + ' ' + String(input.glob || '') + ' ');
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return 'schreiben';
  if (name === 'Bash' || name === 'bash' || name === 'PowerShell') {
    const k = classifyShell(input.command);
    if (input.run_in_background) return 'bg-start';
    if (k === 'read') return readTarget(input.command);
    return { test: 'test', check: 'check', export: 'export', types: 'types', git: 'git', read: 'lesen', wait: 'mon-other', 'wait-test': 'mon-test', 'wait-export': 'mon-export', messung: 'messung', node: 'node', system: 'sonst-bash', fs: 'sonst-bash', http: 'sonst-bash', other: 'sonst-bash' }[k];
  }
  if (name === 'Monitor') return classifyMonitor(input);
  if (name.startsWith('mcp__Claude_Browser__')) return 'browser';
  if (name === 'WebFetch' || name === 'WebSearch') return 'web';
  return 'sonst-werkzeug';
}
// Priority for overlapping tool intervals (higher first)
const PRIO = ['test', 'check', 'export', 'types', 'messung', 'mon-test', 'mon-export', 'mon-other', 'browser', 'web', 'node', 'sonst-bash', 'git', 'bild', 'lesen-code', 'lesen-doku', 'lesen-werkstatt', 'lesen-sonst', 'lesen', 'schreiben', 'bg-start', 'sonst-werkzeug'];
const prioOf = (c) => {
  const i = PRIO.indexOf(c);
  return i < 0 ? 99 : i;
};

/** Kind of an engine step from its label `<prefix>/<paket>/<schritt>` (c-02): bau, pruefung1, sammel-bau, suite, … or null. */
function stepKind(label) {
  const parts = String(label || '').split('/');
  if (parts.length === 3 && /^r[1-9]\d/.test(parts[0])) {
    const [, mid, last] = parts;
    if (mid.startsWith('sammel')) return last === 'bau' ? 'sammel-bau' : 'sammel-pruefung';
    if (mid === 'abschluss' && ['suite', 'fehlersuche', 'doku'].includes(last)) return last;
    let k = last.replace(/-fortsetzung$/, '');
    if (k === 'pruefung') k = 'pruefung1';
    return k;
  }
  return null;
}

function contentChars(c) {
  if (typeof c === 'string') return { chars: c.length, images: 0 };
  let chars = 0;
  let images = 0;
  if (Array.isArray(c)) {
    for (const b of c) {
      if (b.type === 'text') chars += (b.text || '').length;
      else if (b.type === 'image') images++;
      else if (b.type === 'tool_reference') chars += 50;
      else chars += JSON.stringify(b).length;
    }
  }
  return { chars, images };
}

// ------------------------------------------------------------------------------------------------ shell reads (H1)
/**
 * The files a read-type shell command looks at: kind inhalt (content with line range a..b, b = Infinity for the whole file,
 * a < 0 for tail), suche (grep/rg/Select-String: target file or folder), meta (ls/find/wc/stat …: no content).
 * → { parts: [{ kind, p, a?, b? }], unparsed }
 */
function shellReadInfo(cmd) {
  const parts = [];
  let unparsed = false;
  const EXT = /\.(md|tsx?|mts|cts|mjs|cjs|jsx?|json|jsonl|txt|log|ya?ml|html|css|csv|patch|sh|ps1|bat|cmd|toml|svg|xml|snap|sql|gradle|properties|plist|env|gitignore)$/i;
  const isPath = (t) => !!t && t.length > 2 && !/^-/.test(t) && !/^\d+$/.test(t) && (EXT.test(t) || /^(\.\/)?(src|tests|scripts|docs|app|\.werkstatt|\.github|drizzle|assets|\.claude|\.stable)([\\/]|$)/.test(t) || /gitrepos[\\/]boardy/i.test(t) || /^[A-Za-z]:[\\/]|^\/[a-z]\//.test(t));
  const toks = (s) => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => ({ v: m[1] ?? m[2] ?? m[3], q: m[1] != null || m[2] != null }));
  // quote-aware split: segments at unquoted && || ; newline, stages at an unquoted single |
  const split = (s, stage) => {
    const out = [];
    let cur = '';
    let q = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) {
        if (ch === q && s[i - 1] !== '\\') q = null;
        cur += ch;
        continue;
      }
      if (ch === '"' || ch === "'") {
        q = ch;
        cur += ch;
        continue;
      }
      if (!stage && ((ch === '&' && s[i + 1] === '&') || (ch === '|' && s[i + 1] === '|'))) {
        out.push(cur);
        cur = '';
        i++;
        continue;
      }
      if (!stage && (ch === ';' || ch === '\n')) {
        out.push(cur);
        cur = '';
        continue;
      }
      if (stage && ch === '|' && s[i + 1] !== '|' && s[i - 1] !== '\\') {
        out.push(cur);
        cur = '';
        continue;
      }
      cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim()).filter(Boolean);
  };
  const segs = split(cmd, false).map((x) => x.replace(/^(do|then|else)\s+/, ''));
  for (const seg of segs) {
    const stages = split(seg, true);
    if (!stages.length) continue;
    const st0 = toks(stages[0]);
    if (!st0.length) continue;
    const c0 = st0[0].v.toLowerCase();
    if (c0 === 'cd' || c0 === 'set-location' || c0 === 'echo' || c0 === 'export' || /^[A-Z_]+=/.test(st0[0].v)) continue;
    // range modifiers from later stages (nl -ba f | sed -n 'a,bp', cat f | head -50, Get-Content f | Select-Object -First n)
    let a = 1;
    let b = Infinity;
    for (const st of stages.slice(1)) {
      let m;
      if ((m = st.match(/sed\s+-n\s+['"]?(\d+),(\d+)p/))) {
        a = Number(m[1]);
        b = Number(m[2]);
      } else if ((m = st.match(/head\s+(?:-n\s*)?-?(\d+)/))) b = Math.min(b, a + Number(m[1]) - 1);
      else if ((m = st.match(/Select-Object\s+(?:-Skip\s+(\d+)\s+)?-First\s+(\d+)/i))) {
        const sk = Number(m[1] || 0);
        a = a + sk;
        b = a + Number(m[2]) - 1;
      } else if ((m = st.match(/tail\s+(?:-n\s*)?-?(\d+)/))) {
        a = -Number(m[1]);
        b = Infinity;
      }
    }
    const rest = st0.slice(1);
    const files = (list) => list.filter((t) => isPath(t.v)).map((t) => t.v);
    const varRef = rest.some((t) => /[$`%]/.test(t.v) && !t.q);
    let kind;
    let ps = [];
    if (/^(cat|type|gc|get-content|less|more|nl|bat)$/.test(c0)) {
      kind = 'inhalt';
      ps = files(rest);
      const tc = stages[0].match(/-(?:TotalCount|Head|First)\s+(\d+)/i);
      if (tc) b = Math.min(b, Number(tc[1]));
      const tl = stages[0].match(/-Tail\s+(\d+)/i);
      if (tl) {
        a = -Number(tl[1]);
        b = Infinity;
      }
    } else if (c0 === 'head') {
      kind = 'inhalt';
      const n = (stages[0].match(/head\s+(?:-n\s*|-c\s*)?-?(\d+)/) || [])[1];
      b = Math.min(b, Number(n || 10));
      ps = files(rest.filter((t) => !/^\d+$/.test(t.v)));
    } else if (c0 === 'tail') {
      kind = 'inhalt';
      const n = (stages[0].match(/tail\s+(?:-n\s*)?-?(\d+)/) || [])[1];
      a = -Number(n || 10);
      b = Infinity;
      ps = files(rest.filter((t) => !/^\d+$/.test(t.v)));
    } else if (c0 === 'sed') {
      kind = 'inhalt';
      const m = stages[0].match(/sed\s+-n\s+['"]?(\d+),(\d+)p/);
      if (m) {
        a = Number(m[1]);
        b = Number(m[2]);
      } else if (/sed\s+-n\s+['"]?(\d+)p/.test(stages[0])) a = b = Number(stages[0].match(/sed\s+-n\s+['"]?(\d+)p/)[1]);
      ps = files(rest);
    } else if (c0 === 'awk') {
      kind = 'inhalt';
      const m = stages[0].match(/NR\s*>=?\s*(\d+)\s*&&\s*NR\s*<=?\s*(\d+)/) || stages[0].match(/NR\s*==\s*(\d+)\s*,\s*NR\s*==\s*(\d+)/);
      if (m) {
        a = Number(m[1]);
        b = Number(m[2]);
      }
      // R13-H1-B3: a program with a pattern (/re/, ~, match()) prints matching lines only – a search, not a read
      if (/(^|[\s&|!(,])\/[^/]+\/|~|\bmatch\(|\bindex\(/.test(String(rest[0]?.v || ''))) kind = 'suche';
      ps = files(rest.slice(1));
    } else if (/^(grep|rg|egrep|select-string|findstr|git)$/.test(c0)) {
      kind = 'suche';
      if (c0 === 'git') {
        if (/^git\s+(show|diff|log|grep|blame|cat-file)/.test(seg)) ps = files(rest.slice(1));
      } else {
        const pv = rest.filter((t) => !/^-/.test(t.v));
        const hasE = rest.some((t) => /^-(e|-regexp)$/.test(t.v) || /^-Pattern$/i.test(t.v));
        ps = files(hasE ? pv : pv.slice(1));
      }
      if (!ps.length) {
        parts.push({ kind, p: null });
        continue;
      }
    } else if (/^(ls|find|wc|stat|du|tree|get-childitem|dir|file|test|diff|cmp|md5sum|sha1sum|get-item|resolve-path)$/.test(c0)) {
      kind = c0 === 'diff' || c0 === 'cmp' ? 'inhalt' : 'meta';
      ps = files(rest);
      if (!ps.length) {
        parts.push({ kind: 'meta', p: null });
        continue;
      }
    } else if (/^(cut|sort|uniq|jq|tr|xargs|node|python)$/.test(c0)) {
      kind = 'inhalt';
      ps = files(rest);
      if (!ps.length) continue;
    } else continue;
    // R13-H1-B3: a later grep stage (`sed -n a,bp f | grep x`) filters the lines – a search within the range, not a read
    if (kind === 'inhalt' && stages.slice(1).some((st) => /^(grep|rg|egrep|select-string|sls|findstr|where-object)\b/i.test(st))) kind = 'suche';
    if (!ps.length) {
      if (varRef) unparsed = true;
      continue;
    }
    for (const p of ps) parts.push({ kind, p: relRepo(p), a: kind === 'inhalt' ? a : undefined, b: kind === 'inhalt' ? b : undefined });
  }
  return { parts, unparsed };
}

// ------------------------------------------------------------------------------------------------ one agent
const AUFTRAG = /docs\/auftraege\/runde1[23]-[\w-]+\.md$/;
const FAIL_W = /^\s*(?:x|✘|×)\s+\d+\s+\[([\w-]+)\]\s+›\s+(tests[\\/]web[\\/][^\s:]+\.spec\.ts):(\d+)/;
const OK_W = /^\s*(?:ok|✓|✔)\s+\d+\s+\[([\w-]+)\]\s+›\s+(tests[\\/]web[\\/][^\s:]+\.spec\.ts):(\d+)/;
const SUM_W = /^\s+\[([\w-]+)\]\s+›\s+(tests[\\/]web[\\/][^\s:]+\.spec\.ts):(\d+):\d+\s+›/;
const FAIL_U = /^\s*(?:FAIL|×)\s+(tests[\\/](?:unit|components)[\\/][^\s>]+\.test\.tsx?)/;
const OK_U = /^\s*(?:PASS|✓)\s+(tests[\\/](?:unit|components)[\\/][^\s>]+\.test\.tsx?)/;
const isShell = (name) => name === 'Bash' || name === 'bash' || name === 'PowerShell';
const isEditTool = (name) => name === 'Edit' || name === 'Write' || name === 'NotebookEdit';
const OUTSIDE = /\.werkstatt|\/temp\/|scratchpad/;

/**
 * The record of one agent from its parsed transcript events (the lines of agent-<id>.jsonl). Pure. Counting rules of c-02
 * and H1 unchanged (same numbers as .werkstatt/harness/c-agents.json and .werkstatt/messung/agenten.json); new fields at the
 * end (karteRuns, cwd, paketAbschnitt). → record, or null when the transcript has no timestamp.
 * @param {object[]} ev
 * @param {{ run: string, agentId: string, label?: string, result?: object|null, lauf?: string|null, planFuer?: string|null }} ctx
 */
function agentRecord(ev, { run, agentId, label = '?', result = null, lauf = null, planFuer = null }) {
  const resE = result;
  const rec = {
    run, agentId, label: label || '?', kind: stepKind(label),
    model: null, effort: null, finished: !!resE, resultLen: resE ? JSON.stringify(resE.result).length : 0,
    urteil: resE && resE.result && resE.result.urteil ? resE.result.urteil : null,
    promptChars: 0, instrChars: 0, skillChars: 0, deferredChars: 0,
    tStart: null, tEnd: null, spanMs: 0, activeMs: 0, pauseMs: 0,
    calls: 0, tok: { in: 0, cc5: 0, cc1h: 0, cr: 0, out: 0, think: 0 }, baseCtx: 0, maxCtx: 0, lastCtx: 0,
    cost: 0, costIn: 0, costCc: 0, costCr: 0, costOut: 0,
    misses: [], tools: {}, shell: {}, bg: {}, timeCat: {}, modelByNext: {},
    resultChars: {}, images: 0, imageTok: [],
    tokCat: {}, costCat: {}, outCat: {},
    reads: [], firstEdit: null, bigReads: [], editFiles: new Set(),
  };

  // prompt + attachments
  const firstUser = ev.find((o) => o.type === 'user' && o.message && typeof o.message.content === 'string');
  if (firstUser) rec.promptChars = firstUser.message.content.length;
  let cwd = null;
  for (const o of ev) {
    if (o.attachment) {
      const a = o.attachment;
      if (a.type === 'instructions' && Array.isArray(a.files)) rec.instrChars += a.files.reduce((s, x) => s + (x.content || '').length, 0);
      if (a.type === 'skill_listing') rec.skillChars += (a.content || '').length;
      if (a.type === 'deferred_tools_delta') rec.deferredChars += JSON.stringify(a.addedNames || []).length;
      if (a.type === 'environment' && a.snapshot && a.snapshot.workingDirectory && !cwd) cwd = a.snapshot.workingDirectory;
    }
    if (!cwd && o.cwd) cwd = o.cwd;
  }

  // timestamps
  const ts = ev.filter((o) => o.timestamp).map((o) => Date.parse(o.timestamp)).sort((a, b) => a - b);
  if (!ts.length) return null;
  rec.tStart = new Date(ts[0]).toISOString();
  rec.tEnd = new Date(ts[ts.length - 1]).toISOString();
  rec.spanMs = ts[ts.length - 1] - ts[0];

  // calls (dedupe by message id), tool uses, tool results
  const callMap = new Map();
  const toolUses = new Map(); // id -> {name,input,ts,callId,cat}
  const results = []; // {id, ts, chars, images}
  let lastEventTs = ts[0];
  for (const o of ev) {
    const t = o.timestamp ? Date.parse(o.timestamp) : null;
    if (o.type === 'assistant' && o.message && o.message.id) {
      const m = o.message;
      // r13-wk1: the first real model (an API error line `<synthetic>` before the first call names none)
      if ((!rec.model || rec.model === '<synthetic>') && m.model) rec.model = m.model;
      if (!rec.effort && o.effort) rec.effort = o.effort;
      let c = callMap.get(m.id);
      if (!c) {
        c = { id: m.id, first: t, last: t, usage: m.usage, reqStart: lastEventTs, tools: [], outMax: 0 };
        callMap.set(m.id, c);
      }
      c.last = t;
      if (m.usage && (m.usage.output_tokens || 0) >= c.outMax) {
        c.usage = m.usage;
        c.outMax = m.usage.output_tokens || 0;
      }
      for (const b of m.content || []) {
        if (b.type === 'tool_use') {
          const cat = toolCat(b.name, b.input || {});
          toolUses.set(b.id, { name: b.name, input: b.input || {}, ts: t, callId: m.id, cat });
          c.tools.push(b.id);
        }
      }
    } else if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) {
        if (b.type === 'tool_result') {
          const cc = contentChars(b.content);
          results.push({ id: b.tool_use_id, ts: t, chars: cc.chars, images: cc.images, isError: !!b.is_error });
        }
      }
      if (t) lastEventTs = t;
    } else if (t && o.type !== 'assistant') {
      lastEventTs = t;
    }
  }
  const calls = [...callMap.values()].sort((a, b) => a.first - b.first);
  rec.calls = calls.length;
  // r13-wk1 Anf. 11: the price family of the model; an unknown model id throws with agent and id
  let fam;
  try {
    fam = familieVon(rec.model);
  } catch (e) {
    throw new Error(`Agent ${agentId} (${label}): ${e.message}`);
  }
  const P = fam ? PRICE[fam] : NO_PRICE;
  rec.fam = fam;
  rec.baseCost = 0; // filled after calls are counted
  let prevCtx = 0;
  let prevStart = null;
  const callIndex = new Map();
  calls.forEach((c, i) => {
    callIndex.set(c.id, i);
    const u = c.usage || {};
    const cc = u.cache_creation || {};
    const cc1h = cc.ephemeral_1h_input_tokens || 0;
    const ccAll = u.cache_creation_input_tokens || 0;
    const cc5 = ccAll - cc1h;
    const inp = u.input_tokens || 0;
    const cr = u.cache_read_input_tokens || 0;
    const out = u.output_tokens || 0;
    const think = (u.output_tokens_details && u.output_tokens_details.thinking_tokens) || 0;
    rec.tok.in += inp;
    rec.tok.cc5 += cc5;
    rec.tok.cc1h += cc1h;
    rec.tok.cr += cr;
    rec.tok.out += out;
    rec.tok.think += think;
    const ctx = inp + ccAll + cr;
    c.ctx = ctx;
    c.out = out;
    c.delta = Math.max(0, ctx - prevCtx);
    if (i === 0) rec.baseCtx = ctx;
    rec.maxCtx = Math.max(rec.maxCtx, ctx);
    rec.lastCtx = ctx;
    const cIn = (inp * P.in) / 1e6;
    const cCc = (cc5 * 1.25 * P.in + cc1h * 2 * P.in) / 1e6;
    const cCr = (cr * P.cr) / 1e6;
    const cOut = (out * P.out) / 1e6;
    rec.costIn += cIn;
    rec.costCc += cCc;
    rec.costCr += cCr;
    rec.costOut += cOut;
    // cache miss: read far below previous context
    if (i > 0 && prevCtx > 20000 && cr < 0.5 * prevCtx) {
      const gap = c.reqStart && prevStart ? c.reqStart - prevStart : null;
      rec.misses.push({ i, prevCtx, cr, cc: ccAll, gapMs: gap, extraCost: ((prevCtx - cr) * (1.25 * P.in - P.cr)) / 1e6 });
    }
    c.miss = i > 0 && prevCtx > 20000 && cr < 0.5 * prevCtx;
    prevCtx = ctx;
    prevStart = c.reqStart;
  });
  if (!fam && rec.tok.in + rec.tok.cc5 + rec.tok.cc1h + rec.tok.cr + rec.tok.out > 0) throw new Error(`Agent ${agentId} (${label}): Token ohne Preisfamilie (Modell „${rec.model || ''}“)`);
  rec.cost = rec.costIn + rec.costCc + rec.costCr + rec.costOut;
  rec.baseCost =(rec.baseCtx * (1.25 * P.in + Math.max(0, calls.length - 1) * P.cr)) / 1e6;
  rec.missCost = rec.misses.reduce((s, m) => s + m.extraCost, 0);

  // tools: counts, shell classes, durations
  const resById = new Map(results.map((r) => [r.id, r]));
  const intervals = [];
  for (const [id, u] of toolUses) {
    rec.tools[u.name] = (rec.tools[u.name] || 0) + 1;
    if (isShell(u.name)) {
      const k = classifyShell(u.input.command);
      if (u.input.run_in_background) rec.bg[k] = (rec.bg[k] || 0) + 1;
      else rec.shell[k] = (rec.shell[k] || 0) + 1;
    }
    const r = resById.get(id);
    if (r) {
      rec.resultChars[u.cat] = (rec.resultChars[u.cat] || 0) + r.chars;
      if (r.images) rec.images += r.images;
      if (r.ts && u.ts && r.ts >= u.ts) intervals.push({ a: u.ts, b: r.ts, cat: u.cat, p: prioOf(u.cat) });
    }
  }

  // timeline attribution
  const points = [...new Set([...ts, ...intervals.flatMap((x) => [x.a, x.b])])].sort((a, b) => a - b);
  // next tool call category after time t (for model time attribution)
  const useList = [...toolUses.values()].filter((u) => u.ts).sort((a, b) => a.ts - b.ts);
  let ui = 0;
  rec.blocks = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k];
    const b = points[k + 1];
    const g = b - a;
    if (g <= 0) continue;
    if (g > PAUSE_MS) {
      rec.pauseMs += g;
      continue;
    }
    rec.activeMs += g;
    const lb = rec.blocks[rec.blocks.length - 1];
    if (lb && lb[1] === a) lb[1] = b;
    else rec.blocks.push([a, b]);
    const mid = (a + b) / 2;
    let best = null;
    for (const x of intervals) if (x.a <= mid && x.b >= mid && (!best || x.p < best.p)) best = x;
    if (best) rec.timeCat[best.cat] = (rec.timeCat[best.cat] || 0) + g;
    else {
      while (ui < useList.length && useList[ui].ts < mid) ui++;
      const nxt = ui < useList.length ? useList[ui].cat : 'antwort';
      const key = nxt === 'bg-start' ? 'sonst-bash' : nxt;
      rec.modelByNext[key] = (rec.modelByNext[key] || 0) + g;
      rec.timeCat.modell = (rec.timeCat.modell || 0) + g;
    }
  }

  // token cost attribution by category: delta of call N split across tool results returned before N
  // results grouped by the call that consumes them (first call starting after result ts)
  const callStarts = calls.map((c) => c.first);
  const pending = new Map(); // callIdx -> [{cat, chars}]
  for (const r of results) {
    const u = toolUses.get(r.id);
    if (!u || !r.ts) continue;
    const idx = callStarts.findIndex((s) => s >= r.ts);
    if (idx < 0) continue;
    if (!pending.has(idx)) pending.set(idx, []);
    pending.get(idx).push({ id: r.id, cat: u.cat, chars: r.chars + r.images * 5000 });
  }
  const nCalls = calls.length;
  const costById = new Map();
  const tokById = new Map();
  calls.forEach((c, i) => {
    // output tokens attributed to the tools this call issues (or 'antwort')
    const cats = c.tools.map((id) => toolUses.get(id).cat);
    // c-02 sorted the categories in place by priority (for a value it then did not use); the first one below depends on it
    if (cats.length) cats.sort((x, y) => prioOf(x) - prioOf(y));
    const ocat = cats.includes('schreiben') ? 'schreiben' : cats[0] || 'antwort';
    rec.outCat[ocat] = (rec.outCat[ocat] || 0) + c.out;
    if (i === 0 || c.miss) return;
    const items = pending.get(i) || [];
    const tot = items.reduce((s, x) => s + x.chars, 0);
    const outPrev = calls[i - 1].out || 0;
    const toolTok = Math.max(0, c.delta - outPrev);
    const later = nCalls - 1 - i;
    const mult = (1.25 * P.in + later * P.cr) / 1e6;
    const addTok = (cat, tk, id) => {
      if (id) {
        costById.set(id, tk * mult);
        tokById.set(id, tk);
      }
      rec.tokCat[cat] = (rec.tokCat[cat] || 0) + tk;
      rec.costCat[cat] = (rec.costCat[cat] || 0) + tk * mult;
    };
    if (tot > 0) for (const x of items) addTok(x.cat, (toolTok * x.chars) / tot, x.id);
    else addTok('ohne-werkzeug', toolTok);
    addTok('eigene-ausgabe', Math.min(outPrev, c.delta));
    if (items.length === 1 && items[0].cat === 'bild') rec.imageTok.push(toolTok);
  });

  // reads, first edit, big files
  const sortedUses = [...toolUses.entries()].sort((a, b) => a[1].ts - b[1].ts);
  rec.orientByCat = {};
  let seenFirst = false;
  let readCalls = 0;
  let grepCalls = 0;
  let shellReads = 0;
  let readChars = 0;
  let firstEditTs = null;
  const distinct = new Set();
  for (const [id, u] of sortedUses) {
    const r = resById.get(id);
    const chars = r ? r.chars : 0;
    if (!seenFirst) rec.orientByCat[u.cat] = (rec.orientByCat[u.cat] || 0) + (costById.get(id) || 0);
    if (u.name === 'Read') {
      const p = relRepo(u.input.file_path);
      const partial = u.input.offset != null || u.input.limit != null;
      rec.reads.push({ p, partial, chars });
      const b = bigOf(u.input.file_path);
      if (b) rec.bigReads.push({ b, partial, chars, via: 'Read', cost: costById.get(id) || 0, tok: tokById.get(id) || 0 });
      if (!seenFirst) {
        readCalls++;
        distinct.add(p);
        readChars += chars;
      }
    } else if (u.name === 'Grep' || u.name === 'Glob') {
      if (!seenFirst) {
        grepCalls++;
        readChars += chars;
      }
      const b = bigOf(u.input.path || '');
      if (b) rec.bigReads.push({ b, partial: true, chars, via: u.name, cost: costById.get(id) || 0, tok: tokById.get(id) || 0 });
    } else if ((u.name === 'Bash' || u.name === 'PowerShell') && classifyShell(u.input.command) === 'read') {
      if (!seenFirst) {
        shellReads++;
        readChars += chars;
      }
      const bs = bigInCmd(u.input.command);
      for (const b of bs) rec.bigReads.push({ b, partial: true, chars, via: 'Shell', cost: (costById.get(id) || 0) / bs.length, tok: (tokById.get(id) || 0) / bs.length });
    }
    if (isEditTool(u.name)) {
      const p = norm(u.input.file_path || u.input.notebook_path);
      if (!OUTSIDE.test(p)) {
        rec.editFiles.add(relRepo(p));
        if (!seenFirst) {
          seenFirst = true;
          firstEditTs = u.ts;
          const ci = callIndex.get(u.callId);
          let act = 0; // active ms until first edit
          for (let k = 0; k + 1 < points.length && points[k + 1] <= u.ts; k++) {
            const g = points[k + 1] - points[k];
            if (g <= PAUSE_MS) act += g;
          }
          rec.firstEdit = { readCalls, distinctFiles: distinct.size, grepCalls, shellReads, readChars, activeMs: act, callIdx: ci, ctxTok: ci != null ? calls[ci].ctx - rec.baseCtx : null, file: relRepo(p) };
        }
      }
    }
  }
  if (!seenFirst) rec.firstEdit = null;
  // cost of everything added to the context before the first edit (orientation), incl. its persistence to the end
  rec.orientCost = 0;
  rec.orientTok = 0;
  if (rec.firstEdit && rec.firstEdit.callIdx != null) {
    for (let i = 1; i <= rec.firstEdit.callIdx && i < calls.length; i++) {
      if (calls[i].miss) continue;
      const later = calls.length - 1 - i;
      rec.orientTok += calls[i].delta;
      rec.orientCost += (calls[i].delta * (1.25 * P.in + later * P.cr)) / 1e6 + ((calls[i - 1].out || 0) * P.out) / 1e6;
    }
  }
  rec.editFiles = [...rec.editFiles];
  rec.distinctReadFiles = new Set(rec.reads.map((x) => x.p)).size;
  rec.readCallsTotal = rec.reads.length;
  rec.repeatReads = rec.reads.length - rec.distinctReadFiles;

  // ------------------------------------------------------------------ H1 extensions
  rec.lauf = lauf;
  rec.planFuer = lauf === 'planung' ? planFuer || 'unbekannt' : null;
  rec.pkey = rec.kind ? String(rec.label).split('/')[1] : null;
  const activeBetween = (a, b) => {
    let s = 0;
    for (const [x, y] of rec.blocks) {
      const lo = Math.max(a, x);
      const hi = Math.min(b, y);
      if (hi > lo) s += hi - lo;
    }
    return s;
  };
  // result summary from the journal
  const R0 = resE && resE.result && typeof resE.result === 'object' ? resE.result : null;
  rec.res = null;
  if (R0) {
    const sev = {};
    for (const fnd of Array.isArray(R0.findings) ? R0.findings : []) sev[fnd.severity || '?'] = (sev[fnd.severity || '?'] || 0) + 1;
    rec.res = {
      sev, nFindings: Array.isArray(R0.findings) ? R0.findings.length : null,
      rot: Array.isArray(R0.rot) ? R0.rot.map((x) => ({ spec: x.spec, projekt: x.projekt, wackelig: !!x.wackelig, timing: !!x.timing })) : null,
      commit: R0.commit || null, committed: R0.committed ?? null,
      handtests: Array.isArray(R0.handtests) ? R0.handtests.length : null,
      findings: Array.isArray(R0.findings) ? R0.findings.map((x) => ({ id: x.id, sev: x.severity, problem: String(x.problem || '').slice(0, 220), fix: String(x.fix || '').slice(0, 160) })) : null,
      files: Array.isArray(R0.files) ? R0.files.length : null,
    };
    // r13-wk1 Anf. 5: done and skipped of a collected build, each entry at most 300 characters
    if (rec.kind === 'sammel-bau') {
      const kurz = (a) => (Array.isArray(a) ? a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 300)) : null);
      rec.res.done = kurz(R0.done);
      rec.res.skipped = kurz(R0.skipped);
    }
  }
  // r13-wk1 Anf. 5: the findings of a collected build (lines under „BEFUNDE:“ of its prompt) against its done and skipped
  rec.sammel = null;
  if (rec.kind === 'sammel-bau') {
    const prompt = ev.find((o) => o.type === 'user' && o.message && typeof o.message.content === 'string' && o.message.content.includes('BEFUNDE:'));
    rec.sammel = L.sammelBau({ prompt: prompt ? prompt.message.content : '', done: R0 && R0.done, skipped: R0 && R0.skipped });
  }
  // G-22a (a-zuege.cjs definition): model calls and tool calls per call before the first repo edit
  {
    const isRepoEdit = (b) => {
      if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(b.name)) return false;
      const p = String((b.input && (b.input.file_path || b.input.notebook_path)) || '').replace(/\\/g, '/').toLowerCase();
      return p.includes('gitrepos/boardy/') && !p.includes('/.werkstatt/');
    };
    const msgs = new Map();
    const order = [];
    let firstMsg = null;
    for (const o of ev) {
      if (o.type !== 'assistant' || !o.message) continue;
      const mid = o.message.id || o.uuid;
      if (!msgs.has(mid)) {
        msgs.set(mid, []);
        order.push(mid);
      }
      for (const b of o.message.content || []) {
        if (b.type === 'tool_use') {
          msgs.get(mid).push(b);
          if (!firstMsg && isRepoEdit(b)) firstMsg = mid;
        }
      }
    }
    const z = { firstEdit: !!firstMsg, calls: 0, tools: 0, multi: 0, allCalls: order.length, allTools: 0, allMulti: 0 };
    const upto = firstMsg ? order.indexOf(firstMsg) : 0;
    order.forEach((mid, i) => {
      const n = msgs.get(mid).length;
      z.allTools += n;
      if (n > 1) z.allMulti++;
      if (firstMsg && i < upto) {
        z.calls++;
        z.tools += n;
        if (n > 1) z.multi++;
      }
    });
    rec.zuege = z;
  }
  // text of tool results (for test outcomes)
  const textById = new Map();
  for (const o of ev) {
    if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) {
        if (b.type === 'tool_result') {
          const c = b.content;
          textById.set(b.tool_use_id, typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x.type === 'text' ? x.text || '' : '')).join('\n') : '');
        }
      }
    }
  }
  // shell reads with paths, test runs by kind, tsc runs, karte calls (H8)
  rec.shellReads = [];
  rec.testRuns = [];
  rec.tscRuns = [];
  rec.karteRuns = [];
  rec.edits = [];
  rec.auftrag = { ganz: 0, teil: 0, suche: 0, ranges: [] };
  const t0a = ts[0];
  for (const [id, u] of sortedUses) {
    const r = resById.get(id);
    const tRel = Math.round((u.ts - t0a) / 1000);
    const fgDur = r && r.ts && !u.input.run_in_background ? (r.ts - u.ts) / 1000 : null;
    if (isEditTool(u.name) || u.name === 'MultiEdit') rec.edits.push([tRel, relRepo(u.input.file_path || u.input.notebook_path)]);
    if (u.name === 'Read' && AUFTRAG.test(relRepo(u.input.file_path))) {
      if (u.input.offset == null && u.input.limit == null) rec.auftrag.ganz++;
      else rec.auftrag.teil++;
      if (!(r && r.isError)) {
        const a = Number(u.input.offset) || 1;
        rec.auftrag.ranges.push([tRel, relRepo(u.input.file_path), a, u.input.limit != null ? a + Number(u.input.limit) - 1 : a + 1999]);
      }
    }
    if ((u.name === 'Grep' || u.name === 'Glob') && AUFTRAG.test(relRepo(u.input.path || ''))) rec.auftrag.suche++;
    if (!isShell(u.name)) continue;
    const cmd = String(u.input.command || '');
    const k = classifyShell(cmd);
    if (k === 'read') {
      const info = shellReadInfo(cmd);
      rec.shellReads.push([tRel, info.parts.map((x) => `${x.kind}:${x.p ?? '-'}${x.a != null ? `:${x.a}-${x.b === Infinity ? 'E' : x.b}` : ''}`).join(' | '), info.unparsed ? 1 : 0, r ? r.chars : 0, cmd.slice(0, 200)]);
      for (const x of info.parts) {
        if (!x.p || !AUFTRAG.test(x.p)) continue;
        if (x.kind === 'suche') rec.auftrag.suche++;
        else {
          if (x.a === 1 && x.b === Infinity) rec.auftrag.ganz++;
          else rec.auftrag.teil++;
          if (x.a > 0) rec.auftrag.ranges.push([tRel, x.p, x.a, x.b === Infinity ? 1e9 : x.b]);
        }
      }
    }
    if (/\btsc\b/.test(cmd) && !/eslint --|tsc-/.test(cmd)) {
      const pure = !/vitest|jest|playwright|test:web|eslint|npm run check|npm run lint|export/.test(cmd);
      rec.tscRuns.push({ t: tRel, bg: !!u.input.run_in_background, d: fgDur, pure, inc: /--incremental/.test(cmd) });
    }
    // R13-H1-B1 (Nachbesserung r13-h3b): only real starts count – a web run starts the test script or `playwright test`
    // (not --list, not a read of package.json, not check:docs); check:docs counts as check, as in c-07
    const run = testRunOf(cmd);
    if (run) {
      const txt = textById.get(id) || '';
      const cases = (txt.match(/Auswahl: [^\n]*?(\d+) Fälle/) || [])[1];
      rec.testRuns.push({ t: tRel, ...run, bg: !!u.input.run_in_background, d: fgDur, cases: cases ? Number(cases) : null });
    }
    const befehl = karteCall(cmd);
    if (befehl) rec.karteRuns.push({ t: tRel, befehl, bg: !!u.input.run_in_background, d: fgDur, chars: r ? r.chars : 0, vorAenderung: firstEditTs == null || u.ts < firstEditTs });
  }
  // orientation: every read access before the first repo edit (c-02 definition of the first edit), with line ranges
  rec.orient = null;
  if (rec.firstEdit) {
    rec.orient = [];
    for (const [id, u] of sortedUses) {
      if (isEditTool(u.name) && !OUTSIDE.test(norm(u.input.file_path || u.input.notebook_path))) break;
      const r = resById.get(id);
      const base = { t: Math.round((u.ts - t0a) / 1000), chars: r ? r.chars : 0, err: r ? r.isError : false };
      if (u.name === 'Read') {
        const a = u.input.offset != null ? Number(u.input.offset) || 1 : 1;
        const b = u.input.limit != null ? a + Number(u.input.limit) - 1 : Infinity;
        rec.orient.push({ ...base, via: 'Read', kind: 'inhalt', p: relRepo(u.input.file_path), a, b });
      } else if (u.name === 'Grep' || u.name === 'Glob') {
        rec.orient.push({ ...base, via: u.name, kind: 'suche', p: u.input.path ? relRepo(u.input.path) : null });
      } else if ((u.name === 'Bash' || u.name === 'PowerShell') && classifyShell(u.input.command) === 'read') {
        const info = shellReadInfo(String(u.input.command || ''));
        if (!info.parts.length) rec.orient.push({ ...base, via: 'Shell', kind: info.unparsed ? 'unbekannt' : 'suche', p: null });
        info.parts.forEach((x, i) => rec.orient.push({ ...base, chars: i === 0 ? base.chars : 0, via: 'Shell', kind: x.kind, p: x.p, a: x.a, b: x.b, multi: info.parts.length, part: i }));
      }
    }
  }
  // red tests: episodes from the first red result of a case to its first green result (active agent time)
  rec.redCases = [];
  if (rec.kind) {
    const open = new Map(); // id -> tStart
    const idW = (m) => `${m[2].replace(/\\/g, '/')}:${m[3]}|${m[1]}`;
    const closeIf = (cid, t) => {
      if (open.has(cid)) {
        rec.redCases.push({ id: cid, ms: activeBetween(open.get(cid), t), closed: true });
        open.delete(cid);
      }
    };
    for (const [id, u] of sortedUses) {
      const txt = textById.get(id);
      const r = resById.get(id);
      if (!txt || !r || !r.ts) continue;
      let inFailed = false;
      for (const line of txt.split(/\r?\n/)) {
        let m;
        if (/^\s+\d+ failed\s*$/.test(line)) {
          inFailed = true;
          continue;
        }
        if (/^\s+\d+ (passed|flaky|skipped|did not run|interrupted)/.test(line)) {
          inFailed = false;
          continue;
        }
        if ((m = line.match(FAIL_W)) || (inFailed && (m = line.match(SUM_W)))) {
          const cid = idW(m);
          if (!open.has(cid)) open.set(cid, r.ts);
          continue;
        }
        if ((m = line.match(OK_W))) {
          closeIf(idW(m), r.ts);
          continue;
        }
        if ((m = line.match(FAIL_U))) {
          const cid = m[1].replace(/\\/g, '/');
          if (!open.has(cid)) open.set(cid, r.ts);
          continue;
        }
        if ((m = line.match(OK_U))) closeIf(m[1].replace(/\\/g, '/'), r.ts);
      }
      // a later web run that names a spec and reports no failure closes the open cases of that spec
      if ((u.name === 'Bash' || u.name === 'PowerShell') && /test:web|playwright test/.test(String(u.input.command || '')) && /\d+ passed/.test(txt) && !/\d+ failed/.test(txt)) {
        const sp = (String(u.input.command).match(/tests[\\/]web[\\/][\w/.-]+?\.spec\.ts/g) || []).map((s) => s.replace(/\\/g, '/'));
        for (const cid of [...open.keys()]) if (sp.some((s) => cid.startsWith(s + ':'))) closeIf(cid, r.ts);
      }
    }
    const tEndMs = ts[ts.length - 1];
    for (const [cid, t] of open) rec.redCases.push({ id: cid, ms: activeBetween(t, tEndMs), closed: false });
  }
  // ------------------------------------------------------------------ H8 extensions
  rec.cwd = cwd ? norm(cwd) : null;
  // the package section and order the engine named in the prompt („Abschnitt „…“ in docs/auftraege/….md“): the orientation
  // takes the seeds from exactly this section
  const pm = firstUser ? /Abschnitt „([^“\n]+)“ in (docs\/auftraege\/[\w./-]+\.md)/.exec(firstUser.message.content) : null;
  rec.paketAbschnitt = pm ? { section: pm[1], auftrag: pm[2] } : null;
  // the prompt of build and run-up agents: when two args files list the package with the same section, the hints in it tell
  // which one the run used (Los U: los-u-args.json and los-u-gross-args.json)
  rec.prompt = firstUser && ['bau', 'anlauf'].includes(rec.kind) ? firstUser.message.content : null;
  // ------------------------------------------------------------------ T1 extensions (r13-t1, scripts/messung/schritte.cjs):
  // the timeline of zeit.cjs with background runs, the model calls from api-request to the end of the answer, the output
  rec.t1 = S.agentT1(ev);
  // W3 extension (r13-wk3): the tool outputs the load review needs (small: a few entries per agent)
  rec.last = LF.agentLast(ev);
  delete rec.reads; // large and not needed beyond c-02's counters (kept: readCallsTotal, distinctReadFiles, repeatReads)
  return rec;
}

// ------------------------------------------------------------------------------------------------ runs and sources
/** Name of the run that step-name prefix belongs to. */
const laufName = (prefix) => LAUF[prefix] ?? prefix;

/**
 * What a workflow run is, from its journal: the engine prefix (step names `<prefix>/<paket>/<schritt>`) or none (a planning
 * or side run). → { prefix, labels }
 */
function runInfo(journal) {
  const labels = journal.filter((e) => e.type === 'started').map((e) => String(e.label || ''));
  const prefixes = [...new Set(labels.map((l) => l.split('/')[0].split(':')[0]))];
  const prefix =
    prefixes.find((p) => LAUF[p]) ??
    prefixes.find((p) => /^r[1-9]\d[a-z0-9-]*$/.test(p) && labels.some((l) => l.split('/').length === 3 && l.startsWith(p + '/'))) ??
    null;
  return { prefix, labels };
}

/** The live transcripts of this repo: ~/.claude/projects/<repo path with every : \ / as ->. */
const liveSource = () => path.join(os.homedir(), '.claude', 'projects', REPO.replace(/[:\\/]/g, '-'));
/** The source folder from --quelle: default the backup, `laufend` the live transcripts, else the given folder. */
const sourceOf = (q) => (!q ? BACKUP : q === 'laufend' ? liveSource() : path.resolve(q));

/** Every workflow run under a source: [{ session, run, rd }]. */
function listRuns(root) {
  const out = [];
  if (!fs.existsSync(root)) throw new Error(`Quelle fehlt: ${root}`);
  for (const s of fs.readdirSync(root)) {
    const wd = path.join(root, s, 'subagents', 'workflows');
    if (/^[0-9a-f]{8}-/.test(s) && fs.existsSync(wd)) for (const r of fs.readdirSync(wd)) if (r.startsWith('wf_')) out.push({ session: s, run: r, rd: path.join(wd, r) });
  }
  return out;
}
/**
 * The lines of a transcript or journal, streamed in chunks of 1 MB (r13-t1 Anf. 8: never the whole file as one string; a
 * character split across two chunks is joined by the decoder). A line being written (live source) or broken is skipped.
 */
function readJsonl(file) {
  const out = [];
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  const dec = new StringDecoder('utf8');
  let rest = '';
  const take = (l) => {
    if (!l) return;
    try {
      out.push(JSON.parse(l));
    } catch {
      /* a line being written (live source) or broken: skipped */
    }
  };
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      const parts = (rest + dec.write(buf.subarray(0, n))).split('\n');
      rest = parts.pop();
      for (const l of parts) take(l);
    }
    take(rest + dec.end());
  } finally {
    fs.closeSync(fd);
  }
  return out;
}
/** The runs of a source with their prefix and run name (journals only, no transcripts). */
function catalog(root) {
  return listRuns(root).map((x) => {
    const jf = path.join(x.rd, 'journal.jsonl');
    const journal = fs.existsSync(jf) ? readJsonl(jf) : [];
    const { prefix } = runInfo(journal);
    return { ...x, journal, prefix, lauf: prefix ? laufName(prefix) : null, planFuer: prefix ? null : PLAN_FUER[x.run] ?? null };
  });
}

/**
 * The runs a selection names, from a catalog. `ids`: run names, step-name prefixes or workflow run ids (a unique start of the
 * id is enough). `planung`: extra planning runs for this selection. → { engine, plan, names, unknown }
 */
function selectRuns(cat, ids, planung = []) {
  const engine = [];
  const names = [];
  const unknown = [];
  for (const id of ids) {
    const hit = cat.filter((c) => c.prefix && (c.lauf === id || c.prefix === id));
    const byRun = hit.length ? [] : cat.filter((c) => id.startsWith('wf_') && c.run.startsWith(id));
    const got = hit.length ? hit : byRun;
    if (!got.length) {
      unknown.push(id);
      continue;
    }
    for (const c of got) if (!engine.includes(c)) engine.push(c);
    names.push(hit.length ? got[0].lauf : got[0].run);
  }
  const laeufe = new Set(engine.map((c) => c.lauf));
  const plan = cat.filter((c) => !c.prefix && ((c.planFuer && laeufe.has(c.planFuer)) || planung.some((p) => c.run.startsWith(p))));
  return { engine, plan, names: [...new Set(names)], unknown };
}

/** The records of one run (files of its folder). */
function runRecords(c, { lauf, planFuer = null }) {
  const started = new Map();
  const results = new Map();
  for (const e of c.journal) {
    if (e.type === 'started') started.set(e.agentId, e);
    if (e.type === 'result' && e.agentId && !results.has(e.agentId)) results.set(e.agentId, e);
  }
  const out = [];
  for (const f of fs.readdirSync(c.rd).filter((x) => /^agent-.*\.jsonl$/.test(x))) {
    const agentId = f.replace(/^agent-/, '').replace(/\.jsonl$/, '');
    let meta = {};
    try {
      meta = JSON.parse(fs.readFileSync(path.join(c.rd, `agent-${agentId}.meta.json`), 'utf8'));
    } catch {
      /* no meta file */
    }
    const label = (started.get(agentId) || {}).label || meta.description;
    const rec = agentRecord(readJsonl(path.join(c.rd, f)), { run: c.run, agentId, label, result: results.get(agentId) || null, lauf, planFuer });
    if (rec) out.push(rec);
  }
  return out;
}

/**
 * The data set of a selection: engine records (lauf = run name) and planning records (lauf = 'planung', planFuer = the run
 * they prepared; from --planung = the first name of the selection). → { records, runs, names, source }
 */
function dataset({ quelle, ids, planung = [], cat = null }) {
  const source = sourceOf(quelle);
  const c = cat || catalog(source);
  const sel = selectRuns(c, ids, planung);
  if (sel.unknown.length) {
    const known = [...new Set(c.filter((x) => x.prefix).map((x) => `${x.lauf} (${x.prefix})`))].join(', ');
    throw new Error(`unbekannter Lauf ${sel.unknown.join(', ')} in ${source}; vorhanden: ${known}`);
  }
  const records = [];
  for (const r of sel.engine) records.push(...runRecords(r, { lauf: r.lauf }));
  for (const r of sel.plan) records.push(...runRecords(r, { lauf: 'planung', planFuer: r.planFuer || sel.names[0] }));
  return { records, runs: [...sel.engine, ...sel.plan].map((r) => r.run), names: sel.names, source };
}

// ------------------------------------------------------------------------------------------------ command line
/**
 * Options: --lauf a,b · --quelle <ordner>|laufend · --planung wf_…,… · --vergleich a,b · --tabelle <datei> · --liste; for
 * npm run messung also --pakete k,… and --vergleich-pakete k,… (r13-t1: only the named packages of --lauf / --vergleich) and
 * --kontingent <anfang>,<ende>[,…] (r13-wk1 Anf. 9: the weekly quota in percent read at the start and end of the Los, per week)
 * and --last <datei.jsonl>[,…] (r13-wk3 Anf. 4: the files of the load writer instead of all under .werkstatt/last/).
 */
function parseArgs(argv) {
  const o = { lauf: [], vergleich: [], planung: [], pakete: [], vergleichPakete: [], quelle: null, tabelle: null, liste: false, ohneOrientierung: false, kontingent: null, last: [] };
  const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [k, inline] = a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, null];
    const val = () => (inline != null ? inline : argv[++i]);
    if (k === '--lauf') o.lauf.push(...list(val()));
    else if (k === '--vergleich') o.vergleich.push(...list(val()));
    else if (k === '--planung') o.planung.push(...list(val()));
    else if (k === '--pakete') o.pakete.push(...list(val()));
    else if (k === '--vergleich-pakete') o.vergleichPakete.push(...list(val()));
    else if (k === '--quelle') o.quelle = val();
    else if (k === '--tabelle') o.tabelle = val();
    else if (k === '--liste') o.liste = true;
    else if (k === '--ohne-orientierung') o.ohneOrientierung = true;
    else if (k === '--kontingent') o.kontingent = L.kontingentWerte(val());
    else if (k === '--last') o.last.push(...list(val()));
    else throw new Error(`unbekannte Option ${a}`);
  }
  return o;
}
/** Folder name of a selection under .werkstatt/messung/ (names joined with +). */
const folderOf = (names) => names.join('+').replace(/[^\w.+-]/g, '_');

/** The catalog as text (--liste). */
function catalogText(cat) {
  const rows = new Map();
  for (const c of cat) {
    const key = c.prefix ? `${c.lauf}` : `Planung ${c.planFuer || '–'}`;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(c.prefix ? `${c.run} (${c.prefix})` : c.run);
  }
  return [...rows].map(([k, v]) => `${k}: ${v.join(', ')}`).join('\n');
}

function main(argv) {
  const t0 = performance.now();
  const o = parseArgs(argv);
  if (o.liste) {
    console.log(catalogText(catalog(sourceOf(o.quelle))));
    return 0;
  }
  if (!o.lauf.length) throw new Error('Aufruf: node scripts/messung/agenten.cjs --lauf <id> [--quelle <ordner>|laufend] [--planung <wf>,…] | --liste');
  const ds = dataset({ quelle: o.quelle, ids: o.lauf, planung: o.planung });
  const dir = path.join(OUT, folderOf(ds.names));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'datensatz.json'), JSON.stringify(ds.records));
  console.log(`Datensatz ${ds.names.join(' + ')}: ${ds.records.length} Agenten in ${ds.runs.length} Läufen aus ${ds.source} → ${path.relative(REPO, dir)}/datensatz.json (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  return 0;
}

module.exports = {
  REPO, BACKUP, OUT, LAUF, PLAN_FUER, PAUSE_MS, PRICE, NO_PRICE, familieVon, WEB_START, UNIT_START,
  norm, relRepo, bigOf, bigInCmd, classifyShell, specNames, testRunOf, karteCall, classifyMonitor, readTarget, toolCat, prioOf, stepKind, contentChars, shellReadInfo,
  agentRecord, laufName, runInfo, liveSource, sourceOf, listRuns, readJsonl, catalog, selectRuns, runRecords, dataset, parseArgs, folderOf, catalogText, main,
};

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`Fehler: ${e.message}`);
    process.exitCode = 2;
  }
}
