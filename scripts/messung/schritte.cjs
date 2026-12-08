// Steps, activities, model time and output per package (Paket r13-t1, Auftrag runde13-harness2 „Paket T1 · Messung je
// Schritt, nur fertige Pakete“; Analyse2 §1 Tabellen A and B): pure functions over the parsed lines of one transcript and over
// the records and packages of scripts/messung/auswertung.cjs. Read-only, no files.
//
// Taken over, not re-invented (the workshop scripts of the harness2 analysis):
// - .werkstatt/harness2/zeit/zeit.cjs: the timeline per agent (tool in front, before waiting on a recognised background run,
//   before model; background runs from run_in_background and the task notification, runs started with `&` through the log a
//   wait loop looks at; idle after end_turn; gaps over 45 min are pauses) and final.cjs (the groups of Tabelle B);
// - .werkstatt/harness2/gegenpruefung/g1-pakete.cjs and praxis/latenz.cjs: a call starts at its `api-request` line and ends
//   with the last line of its answer; output_config.effort per call; the regression of the duration on the output tokens;
// - .werkstatt/harness2/praxis/ausgabe.cjs: shell characters, heredoc, `node -e`, Edit and Write characters by target;
// - .werkstatt/harness2/skeptiker/denken.cjs: thinking tokens per step;
// - keyword classes like .werkstatt/harness2/pruefung/p04-aggregat.cjs for the geometry findings of Prüfung 1.
// r13-wk1 (Auftrag runde13-werkzeug „Paket W1 · Messung nach N149“): `node scripts/warte.mjs` is waiting (warten-warte, Rang
// 14a), the foreground calls of it per agent (zeit.warte) and the review texts the close writes (pruefTexte, Rang 13).
'use strict';

const MIN = 60000;
const PAUSE_MS = 45 * 60 * 1000; // as scripts/messung/agenten.cjs and zeit.cjs

const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const median = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const slash = (s) => String(s || '').replace(/\\/g, '/');

// ------------------------------------------------------------------------------------------------ tool categories (zeit.cjs)
/** A command without the bodies of its heredocs (a note written with `cat >> x <<'EOF'` that quotes a test command is no run). */
const ohneHeredoc = (cmd) => String(cmd || '').replace(/<<\s*-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, ' ');
// Quoted arguments of echo, printf, Write-Output and Write-Host (with their flags); other quoted strings stay, since the lock
// runs a test command as a quoted argument (`node scripts/pruefen.cjs --max=30 "npm run test:web …"`).
const ECHO_TEXT = /(\b(?:echo|printf|write-output|write-host)\b(?:[ \t]+-{1,2}[\w-]+)*)((?:[ \t]+(?:"(?:[^"\\]|\\[\s\S])*"|'[^']*'))+)/gi;
/** A command without heredoc bodies and echoed text (R13-T1-B1: `{ echo "# … --abschluss"; … } > x.md` is no run). */
const ohneText = (cmd) => ohneHeredoc(cmd).replace(ECHO_TEXT, '$1 ""');
/**
 * r13-wk1 Anf. 1 (Rang 14a): a call of `node scripts/warte.mjs <protokoll> …` (also after `cd … &&`, in PowerShell, with an
 * absolute path), outside heredoc bodies and echoed text. It waits on a run like Monitor.
 */
const WARTE_MJS = /(^|[\s;&|(])node\s+"?[^\s"|;&]*scripts\/warte\.mjs\b/;
const istWarteMjs = (cmd) => WARTE_MJS.test(slash(ohneText(cmd)).toLowerCase());
/**
 * Fine category of a shell command (zeit.cjs `shellCat`): pw-abschluss, pw-gezielt, vitest, messlauf, git, lesen-shell, …
 * The timeline keeps zeit.cjs's rule with the heredoc bodies (a helper script that runs eslint through execSync is lint time,
 * Tabelle B counts it so); the list of runs takes a run only when the command names it outside a heredoc and echoed text.
 */
function shellCat(cmd) {
  const c = slash(cmd).toLowerCase();
  const c2 = c.replace(/^\s*(cd\s+[^;&|]+(&&|;)\s*)+/, '').replace(/^\s*set-location\s+[^;]+;\s*/, '').trim();
  const hasRun = /\b(npm|npx|node)\b/.test(c);
  if (istWarteMjs(cmd)) return 'warten-warte';
  if (/^(cat|head|tail|sed -n|grep|rg|find|ls|wc|awk|get-content|select-string|gc |type |dir\b|get-childitem|stat|file |tree|diff|less|more|cut|sort|uniq|jq|du)\b/.test(c2) && !hasRun) return 'lesen-shell';
  // zeit.cjs only knew the npm script; the test script called directly with --betroffen counts the same
  if (/test:web:betroffen|test-web\.mjs[^;&|]*--betroffen/.test(c)) return /--nur-plan/.test(c) ? 'pw-plan' : /--abschluss/.test(c) ? 'pw-abschluss' : 'pw-betroffen';
  if (/test:web:rot/.test(c)) return 'pw-rot';
  if (/test:timing/.test(c)) return 'pw-timing';
  if (/npm run test:web|playwright test|test-web\.mjs|playwright\/test\/cli/.test(c)) {
    if (/--list/.test(c)) return 'pw-liste';
    if (/--alle/.test(c)) return 'pw-suite';
    if (/@visual/.test(c)) return 'pw-visual';
    if (/@smoke/.test(c)) return 'pw-smoke';
    if (/--grep[ =]"?@/.test(c)) return 'pw-bereich';
    return 'pw-gezielt';
  }
  if (/(export:test|export-test\.mjs)[^;&|]*--serve|serve-dist\.mjs|perf:dist|stable:serve/.test(c)) return 'server';
  if (/^(bash|sh) [^;&|]*suite[^;&|]*\.sh/.test(c2)) return 'pw-suite';
  if (/^(bash|sh) [^;&|]*(test|abnahme|faelle|probe|alt-neu|lauf)[^;&|]*\.sh/.test(c2)) return 'test-skript';
  if (/npm run check(?!:)/.test(c)) return 'check';
  if (/check:docs|check-docs\.mjs/.test(c)) return 'check-docs';
  if (/vitest|npm (run )?test\b(?!:)|npm test$/.test(c)) return 'vitest';
  if (/\bjest\b|test:components/.test(c)) return 'jest';
  if (/\btsc\b|npm run typecheck|typecheck/.test(c)) return 'tsc';
  if (/eslint|npm run lint|expo lint/.test(c)) return 'lint';
  if (/export:test|export-test\.mjs/.test(c)) return 'export-test';
  if (/perf:dist|serve-dist\.mjs/.test(c)) return 'perf-dist';
  if (/npm run stable|stable\.mjs/.test(c)) return 'stable';
  if (/expo export|export:web|export:native|gradle|prebuild/.test(c)) return 'export-sonst';
  if (/tests\/perf\/tools|messen\.cjs|latenz\.cjs|gate-a|diagnose\.cjs/.test(c)) return 'messlauf';
  if (/npm run messung|scripts\/messung/.test(c)) return 'harness-messung';
  if (/karte/.test(c) && /node|npm/.test(c)) return 'karte';
  if (/(until |while |for i in |for \$)/.test(c) && /sleep/.test(c)) return 'warten-schleife';
  if (/^(sleep|start-sleep)/.test(c2)) return 'warten-sleep';
  if (/^git\b/.test(c2) || /&&\s*git (add|commit|push)/.test(c)) return 'git';
  if (/^node\b|^npx tsx|^python/.test(c2)) return 'node-sonst';
  if (/get-ciminstance|freevirtualmemory|get-process|netstat|tasklist|get-nettcpconnection|stop-process|taskkill/.test(c)) return 'system';
  if (/^(mkdir|cp|mv|rm|touch|echo|printf|new-item|copy-item|move-item|remove-item|cat >)/.test(c2)) return 'fs';
  if (/^curl|invoke-webrequest/.test(c2)) return 'http';
  return 'shell-sonst';
}
/** Fine category of a tool call (zeit.cjs `toolCat`). */
function toolCat(name, input) {
  const inp = input || {};
  if (name === 'Read') return /\.(png|jpe?g|gif|webp|bmp)$/i.test(String(inp.file_path || '')) ? 'bild' : 'lesen';
  if (name === 'Grep' || name === 'Glob') return 'suchen';
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit' || name === 'MultiEdit') return 'schreiben';
  if (name === 'Bash' || name === 'PowerShell' || name === 'bash') return shellCat(inp.command);
  if (name === 'Monitor') return 'warten-monitor';
  if (/TaskOutput|BashOutput/.test(name)) return 'warten-taskoutput';
  if (String(name).startsWith('mcp__Claude_Browser__')) return /screenshot|zoom/.test(JSON.stringify(inp)) ? 'bild' : 'browser';
  if (name === 'StructuredOutput') return 'antwort';
  return 'werkzeug-sonst';
}
// Priority for overlapping intervals, highest first (zeit.cjs)
const PRIO = ['pw-suite', 'pw-abschluss', 'pw-bereich', 'pw-gezielt', 'pw-betroffen', 'pw-rot', 'pw-timing', 'pw-visual', 'pw-smoke', 'test-skript', 'check', 'export-test', 'perf-dist', 'stable', 'export-sonst', 'messlauf', 'vitest', 'jest', 'tsc', 'lint', 'check-docs', 'pw-plan', 'pw-liste', 'harness-messung', 'karte', 'warten-monitor', 'warten-warte', 'warten-taskoutput', 'warten-schleife', 'warten-sleep', 'browser', 'bild', 'node-sonst', 'git', 'http', 'system', 'shell-sonst', 'fs', 'lesen-shell', 'suchen', 'lesen', 'schreiben', 'antwort', 'werkzeug-sonst', 'server'];
const prioOf = (c) => {
  if (String(c).startsWith('warten@')) return PRIO.indexOf('warten-monitor');
  const i = PRIO.indexOf(c);
  return i < 0 ? 99 : i;
};
const WAIT = new Set(['warten-monitor', 'warten-warte', 'warten-taskoutput', 'warten-schleife', 'warten-sleep']);
/** Test, export and measuring runs, kept per agent for the run statistics. */
const LAUF_CAT = /^(pw-|test-skript|vitest|jest|tsc|lint|check|export-test|perf-dist|stable|messlauf|export-sonst)/;
const logsOf = (cmd) => [...slash(cmd).matchAll(/(\.werkstatt\/[^\s"'>;|&)]+\.(?:log|txt|out))/g)].map((x) => x[1]);
const writesOf = (cmd) => [...slash(cmd).matchAll(/(?:>>?|tee(?: -a)?)\s*"?(\.werkstatt\/[^\s"'>;|&)]+)/g)].map((x) => x[1]);
/** A command that leaves a run behind with `&` (not `&&`, `2>&1` or `&>`): its duration is not visible in the transcript. */
const detached = (cmd) => /(^|[^&>])&(?![&>])/.test(ohneText(cmd));
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && x.type === 'text' ? x.text || '' : '')).join('\n') : '');

// ------------------------------------------------------------------------------------------------ cases of a final run
// The plan the test script prints first (`1. <Teil>: <Specs> – 522 Fälle mit Wiederholung`, `2. <Teil>: 26 Fälle`; a part
// without cases („keine Fälle … – entfällt“) or one the Los suite takes over („übernimmt …, 722 von 1226 Fällen“) counts 0)
// and the heading of each part as it runs (`Auswahl: <Teil> – 522 Fälle`); an optional `12:` in front comes from grep -n.
// Plan parts are numbered 1 to 5 and their titles carry no Markdown (a numbered list in a note is no plan).
const PLAN_ZEILE = /^\s*(?:\d+[:-])?\s*([1-5])\. ([^:\n*`#|]+?)(?::|$)(.*)$/;
const AUSWAHL_ZEILE = /^\s*(?:\d+[:-])?\s*Auswahl: (.+?) – (\d[\d.]*) Fälle(?![a-zäöüß])/;
const zahl = (s) => Number(String(s).replace(/\./g, ''));
/**
 * The case counts a text shows: plan lines by part number ({ titel, n }) and part headings by title (targeted runs left out).
 * A text has a plan only when one of its numbered lines names a count, „keine Fälle“, „entfällt“ or „übernimmt“; its other
 * numbered lines (cut off before the count, e.g. by `cut -c1-250`) come with n = null. Pure.
 */
function abschlussFaelle(text) {
  const plan = {};
  const auswahl = {};
  let echt = false;
  for (const l of String(text || '').split(/\r?\n/)) {
    const a = AUSWAHL_ZEILE.exec(l);
    if (a) {
      if (!/^gezielt/.test(a[1]) && !(a[1].trim() in auswahl)) auswahl[a[1].trim()] = zahl(a[2]);
      continue;
    }
    const m = PLAN_ZEILE.exec(l);
    if (!m || m[1] in plan) continue;
    const rest = m[3] || '';
    const n = /(\d[\d.]*) Fälle(?![a-zäöüß])/.exec(rest);
    const null0 = /übernimmt|keine Fälle|entfällt/.test(rest);
    if (null0 || n) echt = true;
    plan[m[1]] = { titel: m[2].trim(), n: null0 ? 0 : n ? zahl(n[1]) : null };
  }
  return { plan: echt ? plan : {}, auswahl };
}
/**
 * Cases of each final run of one agent. The parts come from the plan lines shown after its start (before the next final run
 * starts), missing parts from the plans shown before it (a `--nur-plan` call, newest first); a part heading shown after the
 * start („Auswahl: <Teil> – n Fälle“, what the run really selected) wins over the plan of the same title. Without any plan
 * line the part headings alone. Pure.
 * @param {{ t: number }[]} starts final runs in order; @param {{ t: number, text: string }[]} texts tool results in order
 * → [{ faelle, quelle: 'plan' | 'plan-vorher' | 'teile' | null, „…, n Teile ohne Zahl“ when a part stays without a count }]
 */
function faelleDerLaeufe(starts, texts) {
  const parsed = texts.map((x) => ({ t: x.t, ...abschlussFaelle(x.text) }));
  return starts.map((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].t : Infinity;
    const inWin = parsed.filter((x) => x.t >= s.t && x.t < end);
    const before = parsed.filter((x) => x.t < s.t && Object.keys(x.plan).length).reverse();
    const parts = {};
    let quelle = null;
    // window first (in order), then the plans before the start (newest first); a part cut before its count takes the count
    // of a part with the same title from a later source
    for (const [x, q] of [...inWin.map((w) => [w, 'plan']), ...before.map((b) => [b, 'plan-vorher'])]) {
      for (const [k, v] of Object.entries(x.plan)) {
        if (!(k in parts)) {
          parts[k] = { ...v };
          quelle = quelle || q;
        } else if (parts[k].n == null && v.n != null && parts[k].titel === v.titel) parts[k].n = v.n;
      }
    }
    const teile = {};
    for (const x of inWin) for (const [k, n] of Object.entries(x.auswahl)) if (!(k in teile)) teile[k] = n;
    if (!Object.keys(parts).length) return Object.keys(teile).length ? { faelle: sum(Object.values(teile)), quelle: 'teile' } : { faelle: null, quelle: null };
    for (const v of Object.values(parts)) if (v.titel in teile) v.n = teile[v.titel];
    const offen = Object.values(parts).filter((v) => v.n == null).length;
    return { faelle: sum(Object.values(parts).map((v) => v.n)), quelle: offen ? `${quelle}, ${offen} Teil${offen > 1 ? 'e' : ''} ohne Zahl` : quelle };
  });
}

// ------------------------------------------------------------------------------------------------ timeline of one agent
/**
 * The timeline of one agent from its transcript lines (zeit.cjs `agent`, same rules): each active stretch goes to the tool in
 * front, else to waiting on a background run („wartend:<lauf>“) or idle after the answer („leerlauf“), else to the model,
 * marked with the background run beside it („modell||<lauf>“). Pure.
 * → { aktivMs, pauseMs, cat: { <category>: ms }, laeufe: [{ cat, t, ms, bg, ohneMeldung, abgekoppelt, faelle, faelleQuelle }] }
 * (laeufe: test, export and measuring runs; t = start in ms since the epoch; ms = null for a run left behind with `&`)
 */
function zeitachse(ev) {
  const ts = [];
  const uses = new Map();
  const res = new Map();
  const notif = new Map();
  const endTurns = [];
  const logCat = new Map();
  const texts = [];
  for (const o of ev) {
    const t = o.timestamp ? Date.parse(o.timestamp) : null;
    if (t) ts.push(t);
    if (o.type === 'assistant' && o.message) {
      let hasTool = false;
      for (const b of o.message.content || []) {
        if (b.type !== 'tool_use') continue;
        hasTool = true;
        const inp = b.input || {};
        let cat = toolCat(b.name, inp);
        const warte = cat === 'warten-warte';
        const cmdText = String(inp.command || '');
        if (cmdText && !WAIT.has(cat)) for (const p of writesOf(cmdText)) logCat.set(p, cat);
        let target = null;
        if (WAIT.has(cat) || cat === 'lesen-shell') {
          for (const p of logsOf(cmdText)) {
            if (logCat.has(p)) target = logCat.get(p);
            else if (WAIT.has(cat)) {
              const n = p.split('/').pop();
              target = /mess|latenz|gate/.test(n) ? 'messlauf' : /abschluss/.test(n) ? 'pw-abschluss' : /bereich/.test(n) ? 'pw-bereich' : /export/.test(n) ? 'export-test' : /pw|spec|desktop|ipad|mobile|tablet/.test(n) ? 'pw-gezielt' : target;
            }
          }
        }
        if (WAIT.has(cat) && target) cat = 'warten@' + target;
        else if (cat === 'lesen-shell' && target && /sleep/.test(cmdText)) cat = 'warten@' + target;
        const lauf = cmdText && cat === shellCat(cmdText) && cat === shellCat(ohneText(cmdText));
        uses.set(b.id, { cat, ts: t, bg: !!inp.run_in_background, abgekoppelt: !inp.run_in_background && detached(cmdText), lauf, warte });
      }
      if (!hasTool && o.message.stop_reason === 'end_turn' && t) endTurns.push(t);
    } else if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) {
        if (b.type !== 'tool_result' || !t) continue;
        res.set(b.tool_use_id, t);
        const tx = textOf(b.content);
        if (/Fälle/.test(tx)) texts.push({ t, text: tx });
      }
    }
    if (o.attachment && o.attachment.type === 'queued_command' && typeof o.attachment.prompt === 'string') {
      const mm = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(o.attachment.prompt);
      if (mm && t && !notif.has(mm[1])) notif.set(mm[1], t);
    }
    if (o.type === 'user' && o.message && typeof o.message.content === 'string' && o.message.content.includes('<task-notification>')) {
      const mm = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(o.message.content);
      if (mm && t && !notif.has(mm[1])) notif.set(mm[1], t);
    }
  }
  if (!ts.length) return { aktivMs: 0, pauseMs: 0, cat: {}, laeufe: [], warte: { n: 0, ms: 0 } };
  ts.sort((a, b) => a - b);
  const t0 = ts[0];
  const t1 = ts[ts.length - 1];
  const fg = [];
  const bg = [];
  const laeufe = [];
  // r13-wk1 (Rang 14a): foreground calls of scripts/warte.mjs and their wall time (call to result)
  const warte = { n: 0, ms: 0 };
  for (const [id, u] of uses) {
    const r = res.get(id);
    let lauf = null;
    if (u.warte && !u.bg && r && u.ts && r >= u.ts) {
      warte.n++;
      warte.ms += r - u.ts;
    }
    if (u.bg) {
      const a = r || u.ts;
      const b = notif.get(id) || t1;
      bg.push({ a, b, cat: u.cat, p: prioOf(u.cat) });
      lauf = { cat: u.cat, t: u.ts, ms: b - u.ts, bg: true, ohneMeldung: !notif.has(id), abgekoppelt: false };
    } else if (r && u.ts && r >= u.ts) {
      fg.push({ a: u.ts, b: r, cat: u.cat, p: prioOf(u.cat) });
      lauf = { cat: u.cat, t: u.ts, ms: u.abgekoppelt ? null : r - u.ts, bg: false, ohneMeldung: false, abgekoppelt: u.abgekoppelt };
    }
    if (lauf && u.lauf && LAUF_CAT.test(lauf.cat)) laeufe.push(lauf);
  }
  laeufe.sort((a, b) => a.t - b.t);
  const fin = laeufe.filter((x) => x.cat === 'pw-abschluss');
  faelleDerLaeufe(fin, texts).forEach((f, i) => Object.assign(fin[i], { faelle: f.faelle, faelleQuelle: f.quelle }));
  const pts = [...new Set([...ts, ...fg.flatMap((x) => [x.a, x.b]), ...bg.flatMap((x) => [x.a, x.b]).filter((x) => x >= t0 && x <= t1)])].sort((a, b) => a - b);
  const etSet = new Set(endTurns);
  const cat = {};
  let aktiv = 0;
  let pause = 0;
  const add = (k, g) => {
    cat[k] = (cat[k] || 0) + g;
  };
  let idleFrom = null;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const g = b - a;
    if (etSet.has(a)) idleFrom = a;
    if (g <= 0) continue;
    if (g > PAUSE_MS) {
      pause += g;
      continue;
    }
    aktiv += g;
    const mid = (a + b) / 2;
    let f = null;
    for (const x of fg) if (x.a <= mid && x.b >= mid && (!f || x.p < f.p)) f = x;
    let bb = null;
    for (const x of bg) if (x.a <= mid && x.b >= mid && (!bb || x.p < bb.p)) bb = x;
    const bgc = bb ? bb.cat : null;
    if (f) {
      if (String(f.cat).startsWith('warten@')) add('wartend:' + (bgc || f.cat.slice(7)), g);
      else if (WAIT.has(f.cat)) add(bgc ? 'wartend:' + bgc : 'warten-ohne-lauf:' + f.cat, g);
      else add(f.cat, g);
      idleFrom = null;
    } else if (idleFrom !== null && idleFrom <= a) {
      add(bgc ? 'leerlauf:' + bgc : 'leerlauf', g);
    } else {
      add(bgc ? 'modell||' + bgc : 'modell', g);
    }
  }
  return { aktivMs: aktiv, pauseMs: pause, cat, laeufe, warte };
}

// ------------------------------------------------------------------------------------------------ calls and output of one agent
/** A helper script of the agent's own: a file written with a heredoc or `cat >`, inline code (`node -e`, `node -`, python), a
 * script run from the workshop or temp, or an Edit/Write in the workshop, temp or scratchpad. */
function istHilfsskript(name, input) {
  const inp = input || {};
  if (name === 'Edit' || name === 'Write' || name === 'MultiEdit' || name === 'NotebookEdit') return /\.werkstatt\/|\/temp\/|scratchpad/i.test(slash(inp.file_path || inp.notebook_path));
  if (name !== 'Bash' && name !== 'PowerShell' && name !== 'bash') return false;
  const c = slash(inp.command).toLowerCase();
  return /<<\s*-?\s*['"]?\w+['"]?/.test(c) || /\bcat\s*>/.test(c) || /\bnode\s+(-e|--eval|-p|--print)\b/.test(c) || /\bnode\s+-(\s|$)/.test(c)
    || /(^|[\s;&|(])(python3?|py)(\s|$)/.test(c) || /\b(node|bash|sh)\s+[^\s|;&]*(\.werkstatt\/|\/temp\/|scratchpad|\$tmp\b)/.test(c);
}
/**
 * The model calls of one agent (g1-pakete.cjs): a call starts at its `api-request` line and ends with the last line of the
 * answer attached to it (the answer attaches to the newest request still without one; a retried request is dropped). Pure.
 * → [{ start, ms, out, think, model, effort, speed, tools, hilfe }]
 */
function aufrufe(ev) {
  const reqs = [];
  const msgs = new Map();
  for (const o of ev) {
    const t = o.timestamp ? Date.parse(o.timestamp) : NaN;
    if (o.type === 'api-request') {
      const p = o.params || {};
      reqs.push({ start: t, model: p.model || null, effort: (p.output_config && p.output_config.effort) || null, msg: null });
      continue;
    }
    if (o.type !== 'assistant' || !o.message || !o.message.id) continue;
    const id = o.message.id;
    let m = msgs.get(id);
    if (!m) {
      m = { end: t, out: 0, think: 0, speed: null, effort: o.effort || null, tools: 0, hilfe: false };
      msgs.set(id, m);
      const last = reqs[reqs.length - 1];
      if (last && !last.msg) last.msg = id;
    }
    if (Number.isFinite(t)) m.end = Number.isFinite(m.end) ? Math.max(m.end, t) : t;
    const u = o.message.usage || {};
    m.out = Math.max(m.out, u.output_tokens || 0);
    m.think = Math.max(m.think, (u.output_tokens_details && u.output_tokens_details.thinking_tokens) || 0);
    if (u.speed) m.speed = u.speed;
    for (const b of o.message.content || []) {
      if (b.type !== 'tool_use') continue;
      m.tools++;
      if (istHilfsskript(b.name, b.input)) m.hilfe = true;
    }
  }
  return reqs.filter((q) => q.msg && Number.isFinite(q.start)).map((q) => {
    const m = msgs.get(q.msg);
    const end = Number.isFinite(m.end) ? m.end : q.start;
    return { start: q.start, ms: Math.max(0, end - q.start), out: m.out, think: m.think, model: q.model, effort: q.effort || m.effort, speed: m.speed, tools: m.tools, hilfe: m.hilfe };
  });
}
/** Bucket of a written path (ausgabe.cjs): src, tests or null. */
function ziel(p) {
  const s = slash(p).toLowerCase().replace(/^.*gitrepos\/boardy\//, '');
  return s.startsWith('src/') ? 'src' : s.startsWith('tests/') ? 'tests' : null;
}
/**
 * Output without product value of one agent (ausgabe.cjs, tool calls counted once by id): shell characters (heredoc, `node -e`),
 * Edit and Write characters at src and tests, Edit calls and their errors, python attempts, blocked sleeps. Pure.
 */
function ausgabe(ev) {
  const seen = new Set();
  const editIds = new Set();
  const o2 = { shell: 0, heredoc: 0, nodeE: 0, src: 0, tests: 0, edits: 0, editFehler: 0, python: 0, sleepBlockiert: 0 };
  for (const o of ev) {
    if (o.type === 'assistant' && o.message) {
      for (const b of o.message.content || []) {
        if (b.type !== 'tool_use' || seen.has(b.id)) continue;
        seen.add(b.id);
        const inp = b.input || {};
        if (b.name === 'Bash' || b.name === 'PowerShell' || b.name === 'bash') {
          const c = String(inp.command || '');
          o2.shell += c.length;
          if (/<<\s*-?\s*['"]?\w+['"]?|\bcat\s*>|\btee\s/.test(c)) o2.heredoc += c.length;
          else if (/\bnode\s+(-e|--eval|-p|--print)\b/.test(c)) o2.nodeE += c.length;
          if (/(^|[\s;&|(])(python3?|py)(\s|$)/.test(c)) o2.python++;
        } else if (b.name === 'Write') {
          const z = ziel(inp.file_path);
          if (z) o2[z] += String(inp.content || '').length;
        } else if (b.name === 'Edit' || b.name === 'MultiEdit') {
          o2.edits++;
          editIds.add(b.id);
          const z = ziel(inp.file_path);
          const parts = b.name === 'MultiEdit' ? inp.edits || [] : [inp];
          if (z) o2[z] += sum(parts.map((e) => String(e.old_string || '').length + String(e.new_string || '').length));
        }
      }
    } else if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) {
        if (b.type !== 'tool_result') continue;
        if (b.is_error && editIds.has(b.tool_use_id)) o2.editFehler++;
        if (/Blocked: (start-)?sleep\b/i.test(textOf(b.content))) o2.sleepBlockiert++;
      }
    }
  }
  return o2;
}
/**
 * Review texts written (r13-wk1 Anf. 6, Rang 13): Write characters at `*PRUEFUNG*.md` (FRUEHPRUEFUNG.md, PRUEFUNG-1.md,
 * NACHPRUEFUNG.md; the close writes them word for word from the reviewers' results), each tool call once. Pure.
 */
function pruefTexte(ev) {
  const seen = new Set();
  let n = 0;
  for (const o of ev) {
    if (o.type !== 'assistant' || !o.message) continue;
    for (const b of o.message.content || []) {
      if (b.type !== 'tool_use' || b.name !== 'Write' || seen.has(b.id)) continue;
      seen.add(b.id);
      if (/PRUEFUNG[^/]*\.md$/i.test(slash(b.input && b.input.file_path))) n += String((b.input && b.input.content) || '').length;
    }
  }
  return n;
}
/** Everything T1 keeps per agent in the data set (compact: calls as arrays). Pure. */
function agentT1(ev) {
  const z = zeitachse(ev);
  const calls = aufrufe(ev).map((c) => [c.ms, c.out, c.think, c.model, c.effort, c.speed, c.hilfe ? 1 : 0, c.tools]);
  return { zeit: z, aufrufe: calls, ausgabe: ausgabe(ev), pruefTexte: pruefTexte(ev) };
}
const callOf = (a) => ({ ms: a[0], out: a[1], think: a[2], model: a[3], effort: a[4], speed: a[5], hilfe: !!a[6], tools: a[7] });

// ------------------------------------------------------------------------------------------------ packages
/** The columns of Tabelle A and the step names of the engine that go into them (Rücknahme with the close). */
const SCHRITTE = ['anlauf', 'fruehpruefung', 'bau', 'pruefung1', 'nachbesserung', 'pruefung2', 'reparatur', 'abschluss'];
const SCHRITT_NAME = { anlauf: 'Anlauf', fruehpruefung: 'Frühprüfung', bau: 'Bau', pruefung1: 'Prüfung 1', nachbesserung: 'Nachbesserung', pruefung2: 'Prüfung 2', reparatur: 'Reparatur', abschluss: 'Abschluss' };
const SCHRITT_VON = {
  anlauf: 'anlauf', anlauf2: 'anlauf', fruehpruefung: 'fruehpruefung', fruehpruefung2: 'fruehpruefung', bau: 'bau', bau2: 'bau',
  pruefung1: 'pruefung1', 'pruefung1-2': 'pruefung1', nachbesserung: 'nachbesserung', nachpruefung: 'pruefung2', reparatur: 'reparatur',
  abschluss: 'abschluss', abschluss2: 'abschluss', ruecknahme: 'abschluss',
};
/** Column of a step kind (stepKind of agenten.cjs), 'sonst' for a kind the engine does not have. */
const schrittVon = (kind) => SCHRITT_VON[kind] || 'sonst';
/**
 * Whether a package is finished (Anf. 1): a close (abschluss, abschluss2) with a commit, or a finished rollback. Pure.
 * @param {object[]} rs the package's records → { fertig, wie: 'commit' | 'ruecknahme' | null }
 */
function fertigAus(rs) {
  if (rs.some((r) => /^abschluss/.test(r.kind || '') && r.res && (r.res.commit || r.res.committed === true))) return { fertig: true, wie: 'commit' };
  if (rs.some((r) => r.kind === 'ruecknahme' && r.finished)) return { fertig: true, wie: 'ruecknahme' };
  return { fertig: false, wie: null };
}
/** Keys of --pakete: „KL1“, „kl1“ or „r13-kl1“ name the package r13-kl1. */
function paketPasst(key, wanted) {
  if (!wanted || !wanted.length) return true;
  const short = String(key).replace(/^r1\d-/, '').toLowerCase();
  return wanted.some((w) => String(w).toLowerCase() === String(key).toLowerCase() || String(w).replace(/^r1\d-/i, '').toLowerCase() === short);
}

// ------------------------------------------------------------------------------------------------ figures
const stat = (a) => ({ mittel: mean(a), median: median(a), n: a.length });
/** Minutes per step and package (activeMs, pauses over 45 min left out) for the packages `P` with their records. Pure. */
function schrittMinuten(P, byPkg) {
  return P.map((p) => {
    const m = Object.fromEntries(SCHRITTE.map((s) => [s, 0]));
    m.sonst = 0;
    for (const r of byPkg.get(p.key) || []) m[schrittVon(r.kind)] += r.activeMs / MIN;
    return { key: p.key, mode: p.mode, start: p.start || null, schritte: m, summe: sum(Object.values(m)) };
  });
}
/** Tabelle A per class (alle, direkt, anlauf): mean and median per package of every step and of the sum. Pure. */
function schrittTabelle(rows) {
  const out = {};
  for (const [k, f] of [['alle', () => true], ['direkt', (r) => r.mode === 'direkt'], ['anlauf', (r) => r.mode === 'anlauf']]) {
    const rs = rows.filter(f);
    out[k] = { n: rs.length, summe: stat(rs.map((r) => r.summe)), schritte: Object.fromEntries([...SCHRITTE, 'sonst'].map((s) => [s, stat(rs.map((r) => r.schritte[s]))])) };
  }
  return out;
}
/** The Los end (collected rounds, suite, debugging, docs) of the records `L`, in minutes and spread over `n` packages. Pure. */
function losende(L, n) {
  const o = { sammel: 0, suite: 0, fehlersuche: 0, doku: 0, sonst: 0 };
  for (const r of L) {
    const k = /^sammel/.test(r.pkey || '') ? 'sammel' : ['suite', 'fehlersuche', 'doku'].includes(r.kind) ? r.kind : 'sonst';
    o[k] += r.activeMs / MIN;
  }
  o.summe = sum(Object.values(o));
  o.pakete = n;
  o.jePaket = n ? o.summe / n : null;
  return o;
}
/** Group of Tabelle B for a timeline category (final.cjs `grp`, the Playwright close run in front counted with Playwright). */
function taetigkeitVon(k) {
  if (k === 'modell' || k === 'modell||server') return 'modell';
  if (k.startsWith('modell||')) return 'modellNeben';
  if (k.startsWith('leerlauf') || k.startsWith('warten-ohne-lauf')) return 'sonst';
  const w = k.startsWith('wartend:');
  const b = k.replace(/^wartend:/, '');
  if (/^pw-|^test-skript$/.test(b)) return w ? 'warten' : 'pwVorn';
  if (/^(vitest|jest|tsc|lint|check-docs|check)$/.test(b)) return 'unit';
  if (b === 'messlauf') return 'mess';
  if (/^(lesen|suchen|lesen-shell|schreiben)$/.test(b)) return 'lesenSchreiben';
  return 'sonst';
}
const TAETIGKEITEN = ['modell', 'modellNeben', 'warten', 'pwVorn', 'unit', 'mess', 'lesenSchreiben', 'sonst'];
/** Tabelle B for the records `E` of `n` packages: minutes per package and share per group, and the close run (T3). Pure. */
function taetigkeiten(E, n) {
  const g = Object.fromEntries(TAETIGKEITEN.map((k) => [k, 0]));
  let wAbs = 0;
  let pAbs = 0;
  for (const r of E) {
    const c = (r.t1 && r.t1.zeit.cat) || {};
    for (const [k, v] of Object.entries(c)) g[taetigkeitVon(k)] += v / MIN;
    wAbs += (c['wartend:pw-abschluss'] || 0) / MIN;
    pAbs += (c['modell||pw-abschluss'] || 0) / MIN;
  }
  const tot = sum(Object.values(g));
  return {
    min: g, jePaket: Object.fromEntries(TAETIGKEITEN.map((k) => [k, n ? g[k] / n : null])), anteil: Object.fromEntries(TAETIGKEITEN.map((k) => [k, tot ? g[k] / tot : null])),
    wartenAbschlussJePaket: n ? wAbs / n : null, summeMin: tot,
    abschluss: { leerlaufMin: wAbs, nebenMin: pAbs, ueberlappung: wAbs + pAbs ? pAbs / (wAbs + pAbs) : null },
  };
}
/** Least squares y = a + b·x → { a, b, r2, n } (null under 3 points or without spread). Pure. */
function ols(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = sum(xs) / n;
  const my = sum(ys) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx || !syy) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b, r2: (sxy * sxy) / sxx / syy, n };
}
/** Count of values per step: { bau: { xhigh: 3 }, … }. */
function zaehleJeSchritt(E, wert) {
  const o = {};
  for (const r of E) {
    const s = schrittVon(r.kind);
    for (const c of (r.t1 && r.t1.aufrufe) || []) {
      const v = wert(callOf(c)) || '?';
      o[s] = o[s] || {};
      o[s][v] = (o[s][v] || 0) + 1;
    }
  }
  return o;
}
/** Model time (Anf. 4): duration per Opus call = fixed + per 1,000 output tokens, tokens and calls per package and step. Pure. */
function modellzeit(E, n) {
  const calls = E.flatMap((r) => ((r.t1 && r.t1.aufrufe) || []).map(callOf));
  const opus = calls.filter((c) => /opus/.test(c.model || ''));
  const fit = ols(opus.map((c) => c.out), opus.map((c) => c.ms / 1000));
  const jeSchritt = {};
  for (const s of [...SCHRITTE, 'sonst']) jeSchritt[s] = { out: 0, think: 0, aufrufe: 0, ms: 0 };
  for (const r of E) {
    const s = jeSchritt[schrittVon(r.kind)];
    for (const c of ((r.t1 && r.t1.aufrufe) || []).map(callOf)) {
      s.out += c.out;
      s.think += c.think;
      s.aufrufe++;
      s.ms += c.ms;
    }
  }
  const out = sum(calls.map((c) => c.out));
  const think = sum(calls.map((c) => c.think));
  return {
    fit: fit && { festS: fit.a, sJe1000: fit.b * 1000, r2: fit.r2, n: fit.n },
    aufrufe: calls.length, out, think, denkanteil: out ? think / out : null, aufrufMin: sum(calls.map((c) => c.ms)) / MIN,
    jePaket: { out: n ? out / n : null, think: n ? think / n : null, aufrufe: n ? calls.length / n : null },
    jeSchritt: Object.fromEntries(Object.entries(jeSchritt).map(([k, v]) => [k, { out: n ? v.out / n : null, think: n ? v.think / n : null, aufrufe: n ? v.aufrufe / n : null, min: v.ms / MIN }])),
    effort: zaehleJeSchritt(E, (c) => c.effort), speed: zaehleJeSchritt(E, (c) => c.speed),
  };
}
/** Output without product value per build (Anf. 5): sums per package over its build steps (bau, bau2), then the mean. Pure. */
function ausgabeJeBau(E) {
  const by = new Map();
  for (const r of E.filter((x) => x.kind === 'bau' || x.kind === 'bau2')) {
    if (!by.has(r.pkey)) by.set(r.pkey, []);
    by.get(r.pkey).push(r);
  }
  const rows = [...by].map(([key, rs]) => {
    const a = { shell: 0, heredoc: 0, nodeE: 0, src: 0, tests: 0, edits: 0, editFehler: 0, python: 0, sleepBlockiert: 0 };
    let ms = 0;
    let hilfeMs = 0;
    let zCalls = 0;
    let zMulti = 0;
    for (const r of rs) {
      const o = (r.t1 && r.t1.ausgabe) || {};
      for (const k of Object.keys(a)) a[k] += o[k] || 0;
      for (const c of ((r.t1 && r.t1.aufrufe) || []).map(callOf)) {
        ms += c.ms;
        if (c.hilfe) hilfeMs += c.ms;
      }
      if (r.zuege && r.zuege.firstEdit) {
        zCalls += r.zuege.calls;
        zMulti += r.zuege.multi;
      }
    }
    return { key, ...a, aufrufMs: ms, hilfeMs, zCalls, zMulti };
  });
  const m = (k) => mean(rows.map((x) => x[k]));
  return {
    n: rows.length, rows,
    shell: m('shell'), heredoc: m('heredoc'), nodeE: m('nodeE'), src: m('src'), tests: m('tests'), python: m('python'), sleepBlockiert: m('sleepBlockiert'),
    hilfeAnteil: sum(rows.map((x) => x.aufrufMs)) ? sum(rows.map((x) => x.hilfeMs)) / sum(rows.map((x) => x.aufrufMs)) : null,
    editFehlerJeEdit: sum(rows.map((x) => x.edits)) ? sum(rows.map((x) => x.editFehler)) / sum(rows.map((x) => x.edits)) : null,
    mehrereBisAenderung: sum(rows.map((x) => x.zCalls)) ? sum(rows.map((x) => x.zMulti)) / sum(rows.map((x) => x.zCalls)) : null,
  };
}
// A finding of Prüfung 1 about size or clipping (the class T4's helper measures: text cut off, field too narrow or low, touch
// target under 44 px); keywords like p04-aggregat.cjs, on the problem text only; „gekürzt“ alone is left out, it names
// shortened documents (Los H: R13-H5-B1, -B2)
const GEOMETRIE = /\b\d+\s*px\b[^.]*\b(breit|hoch|Höhe|Breite|Zeilen?)\b|\b(breit|hoch|Höhe|Breite)\b[^.]*\b\d+\s*px\b|unter 44|<\s?44\s?px|Touch-Ziel|abgeschnitten|\bkürzt\b|…[“'"’]|nur das Symbol|ragt (über|aus)|überlapp|verdeck/i;
const istGeometrie = (f) => GEOMETRIE.test(String((f && f.problem) || ''));
const P1 = (r) => r.kind === 'pruefung1' || r.kind === 'pruefung1-2';
/**
 * Bounds and probe (Anf. 6, H2-E7): immediate fixes = verdicts „unzufriedenstellend“ or „grob gescheitert“ of Prüfung 1 (second
 * attempt included); majors of Prüfung 1 per package (all and only `direkt`, and without the package with the most); geometry
 * findings of Prüfung 1. Pure.
 */
function schranken(E, P) {
  const by = new Map(P.map((p) => [p.key, { key: p.key, mode: p.mode, sofort: 0, majors: 0, geometrie: [] }]));
  for (const r of E.filter(P1)) {
    const x = by.get(r.pkey);
    if (!x) continue;
    if (r.urteil === 'unzufriedenstellend' || r.urteil === 'grob gescheitert') x.sofort++;
    x.majors += (r.res && r.res.sev && r.res.sev.major) || 0;
    for (const f of (r.res && r.res.findings) || []) if (istGeometrie(f)) x.geometrie.push(f.id);
  }
  const rows = [...by.values()];
  const direkt = rows.filter((x) => x.mode === 'direkt');
  const n = rows.length;
  const majors = sum(rows.map((x) => x.majors));
  const majorsMax = n ? Math.max(...rows.map((x) => x.majors)) : 0;
  return {
    n, rows, sofort: sum(rows.map((x) => x.sofort)), sofortPakete: rows.filter((x) => x.sofort).length, sofortJePaket: n ? sum(rows.map((x) => x.sofort)) / n : null,
    majors, majorsMax, majorsJePaket: n ? majors / n : null, majorsOhneMax: n > 1 ? (majors - majorsMax) / (n - 1) : null,
    direktN: direkt.length, majorsDirektJePaket: direkt.length ? sum(direkt.map((x) => x.majors)) / direkt.length : null,
    geometrie: sum(rows.map((x) => x.geometrie.length)), geometrieJePaket: n ? sum(rows.map((x) => x.geometrie.length)) / n : null, geometrieIds: rows.flatMap((x) => x.geometrie),
  };
}
/** The final runs (Abschlusslauf) per package (Anf. 6, T2): runs, wall time median (runs left behind with `&` without), cases. */
function abschlusslaeufe(E, n) {
  const runs = E.flatMap((r) => ((r.t1 && r.t1.zeit.laeufe) || []).filter((x) => x.cat === 'pw-abschluss').map((x) => ({ ...x, key: r.pkey, schritt: r.kind })));
  const ms = runs.filter((x) => x.ms != null).map((x) => x.ms / MIN);
  const f = runs.filter((x) => x.faelle != null).map((x) => x.faelle);
  return { laeufe: runs.length, jePaket: n ? runs.length / n : null, minMedian: median(ms), minSumme: sum(ms), faelleMedian: median(f), faelleSumme: sum(f), mitFaellen: f.length, liste: runs.map((x) => ({ key: x.key, schritt: x.schritt, min: x.ms != null ? x.ms / MIN : null, bg: x.bg, abgekoppelt: x.abgekoppelt, faelle: x.faelle, quelle: x.faelleQuelle })) };
}
/**
 * All T1 figures of one selection. `eng` = engine records of the counted packages (and, without --pakete, the Los end), `pkgs`
 * = counted packages, `offen` = packages not counted, `los` = the Los end records and the finished packages to spread them on.
 */
function figuresT1({ eng, pkgs, offen, los }) {
  const byPkg = new Map();
  const steps = eng.filter((r) => pkgs.some((p) => p.key === r.pkey));
  for (const r of steps) {
    if (!byPkg.has(r.pkey)) byPkg.set(r.pkey, []);
    byPkg.get(r.pkey).push(r);
  }
  const n = pkgs.length;
  const zeilen = schrittMinuten(pkgs, byPkg);
  return {
    n, offen: offen.map((p) => ({ key: p.key, steps: p.steps })),
    pakete: zeilen, schritte: schrittTabelle(zeilen), losende: losende(los.records, los.pakete),
    taetigkeiten: taetigkeiten(steps, n), modell: modellzeit(steps, n), ausgabe: ausgabeJeBau(steps), schranken: schranken(steps, pkgs), abschluss: abschlusslaeufe(steps, n),
  };
}

module.exports = {
  MIN, PAUSE_MS, SCHRITTE, SCHRITT_NAME, TAETIGKEITEN, GEOMETRIE,
  shellCat, ohneText, istWarteMjs, toolCat, prioOf, detached, abschlussFaelle, faelleDerLaeufe, zeitachse, istHilfsskript, aufrufe, ausgabe, pruefTexte, agentT1, callOf,
  writesOf, textOf, WAIT,
  schrittVon, fertigAus, paketPasst, schrittMinuten, schrittTabelle, losende, taetigkeitVon, taetigkeiten, ols, modellzeit, ausgabeJeBau,
  istGeometrie, schranken, abschlusslaeufe, figuresT1, mean, median,
};
