// Run heavy checks (tsc, vitest, jest, eslint, Playwright, emulator) of agents in parallel tracks one after another:
// the machine has no pagefile, several of them at once exhaust the commit limit. Limits: CLAUDE.md, Projektteil
// "Grenzen und Zeitbudgets" (single source; the constants below follow it).
//
//   node scripts/pruefen.cjs [--max=<min>] "<command>"
//   e.g. node scripts/pruefen.cjs --max=20 "npx tsc --noEmit"
//
// - Working directory: the command runs in the caller's directory (process.cwd()), so an agent in a worktree under
//   .worktrees/ checks its own tree. Output and exit code of the command are passed through.
// - Lock: folder <main repo>/.werkstatt/sperren/pruefen (mkdir is atomic; .werkstatt/ is git-ignored). The main repo is
//   found with `git rev-parse --git-common-dir`, so the main tree and all worktrees share one lock.
// - Re-entry (Paket r13-h3a; Analyse §4.4 Regel 7): the holder hands its token to its child processes in the environment
//   variable PRUEFEN_SPERRE. A call that finds the token of the current holder there runs nested: no waiting, the lock is
//   not taken again (it stays the outer call's); memory floor and upper limit still hold.
// - One implementation: this file is also the module scripts/test-web.mjs takes the lock from (holdForScript; not in the
//   CI, CI=true). Nothing else implements the lock.
// - Protocol: one JSON line per run in <main repo>/.werkstatt/sperren/protokoll.jsonl (start, quelle, baum, befehl,
//   verschachtelt, warteMs = wait for the lock, speicherMs = wait for memory, dauerMs, ausgang, pid).
// - Heartbeat: the holder rewrites <lock>/lebenszeichen every minute while it waits for memory and while the command
//   runs, so a long run keeps its lock however long it takes; a worker thread writes it, so a main thread blocked in a
//   synchronous step (test build, listing) keeps it too. A lock is orphaned when its heartbeat is older than 3 min or its
//   holder process is gone; a waiter then takes it over. Waiting for the lock ends after 60 min, or after the holder's
//   own upper limit plus 10 min if that is longer (exit 3). Waiters print a line at once and every 5 min.
// - Memory: the command starts only with at least 3 GB free commit; at most 10 min of waiting, then the run is skipped
//   (exit 4) so the caller can retry with fewer parallel runs or report it.
// - Upper limit: --max=<min> or environment variable PRUEFEN_MAX_MIN (minutes, counted from the start of the command).
//   When it is reached the whole process tree is killed and a clear message is printed (exit 124).
// - Tests only: PRUEFEN_SPERRORDNER moves lock and protocol to another folder (tests/unit/sperre.test.ts).
// Exit codes: the command's own code; 1 internal error; 2 wrong call; 3 lock wait exceeded; 4 not enough memory;
// 124 upper limit reached; 130 interrupted.

/* global __dirname, __filename -- CommonJS under docs/, which the lint config does not know as Node */
'use strict';

const { execFileSync, execSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker, isMainThread, workerData } = require('node:worker_threads');

const MIN = 60 * 1000;
const HEARTBEAT_MS = 1 * MIN;
const STALE_MS = 3 * MIN;
const LOCK_WAIT_MS = 60 * MIN;
const LOCK_NOTE_MS = 5 * MIN;
const POLL_LOCK_MS = 5000;
const MEMORY_MIN_GB = 3;
const MEMORY_WAIT_MS = 10 * MIN;
const POLL_MEMORY_MS = 30000;
const LEGACY_STALE_MS = 20 * MIN; // holders started by the older script version have no heartbeat
/** Environment variable with the token of the lock the calling run holds (re-entry). */
const ENV_KEY = 'PRUEFEN_SPERRE';
/** Marks the heartbeat worker thread in its workerData. */
const HEART = 'pruefenHerz';

const say = (msg) => console.error(`pruefen: ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- lock location ------------------------------------------------------------------------------------------------
function mainRepo() {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return path.dirname(path.resolve(common));
  } catch {
    // without git: the script lives in <repo>/docs/runde12/qualitaet or <repo>/.worktrees/<name>/docs/runde12/qualitaet
    const parts = path.resolve(__dirname, '..').split(path.sep);
    const i = parts.lastIndexOf('.worktrees');
    return (i > 0 ? parts.slice(0, i) : parts).join(path.sep);
  }
}

/** Lock folder, holder file, heartbeat and protocol under `dir` (default <main repo>/.werkstatt/sperren). */
function lockPaths(dir = process.env.PRUEFEN_SPERRORDNER || path.join(mainRepo(), '.werkstatt', 'sperren')) {
  const lock = path.join(dir, 'pruefen');
  return { dir, lock, who: path.join(lock, 'wer.txt'), beat: path.join(lock, 'lebenszeichen'), protocol: path.join(dir, 'protokoll.jsonl') };
}

// --- holder -------------------------------------------------------------------------------------------------------
function readHolder(whoFile) {
  let text;
  try {
    text = fs.readFileSync(whoFile, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    // older script version: "<pid> <iso time> <command>"
    const [pid, start, ...rest] = text.trim().split(' ');
    return { pid: Number(pid) || 0, start, cmd: rest.join(' ') };
  }
}
const describe = (h) => (h ? `PID ${h.pid || '?'}, seit ${h.start || '?'}, ${String(h.cmd || '').slice(0, 120)}` : 'unbekannt');

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// age of the newest sign of life: heartbeat file, else the lock folder itself; null = no lock
function lockAge(p) {
  for (const f of [p.beat, p.lock]) {
    try {
      return Date.now() - fs.statSync(f).mtimeMs;
    } catch {
      /* try the next one */
    }
  }
  return null;
}

function orphaned(p, holder) {
  const age = lockAge(p);
  if (age === null) return false;
  // a fresh lock is never orphaned: its holder may still be writing wer.txt
  if (age > 10000 && holder && holder.pid && !alive(holder.pid)) return true;
  if (fs.existsSync(p.beat)) return age > STALE_MS;
  return age > LEGACY_STALE_MS && !(holder && holder.pid && alive(holder.pid));
}

function takeOver(p, holder, token, log) {
  const again = readHolder(p.who);
  const same = holder ? !!again && (holder.token ? holder.token === again.token : holder.pid === again.pid && holder.cmd === again.cmd) : !again;
  if (!same || !orphaned(p, again)) return false;
  // rename first (atomic), so two waiters never remove a lock that was just made again
  const grave = `${p.lock}.verwaist-${token}`;
  try {
    fs.renameSync(p.lock, grave);
  } catch {
    return false;
  }
  fs.rmSync(grave, { recursive: true, force: true });
  log(`verwaiste Sperre übernommen (${describe(holder)})`);
  return true;
}

/**
 * Does the environment carry the token of the current, living holder? Then this call runs inside the holder's run
 * (re-entry). A token of a lock that is gone, taken over or orphaned does not count: the call waits like any other.
 */
function isNested(p, env = process.env) {
  const token = env[ENV_KEY];
  if (!token) return false;
  const holder = readHolder(p.who);
  return !!holder && holder.token === token && !orphaned(p, holder);
}

/** Heartbeat for `token`; returns false (and writes nothing) when the lock belongs to someone else now. */
function writeBeat(p, token) {
  const h = readHolder(p.who);
  if (!h || h.token !== token) return false;
  try {
    fs.writeFileSync(p.beat, `${new Date().toISOString()}\n`);
  } catch {
    /* next beat tries again */
  }
  return true;
}

// the heartbeat thread: its own event loop beats on while the main thread is blocked
function heartbeatThread({ paths, token, everyMs }) {
  let lostNoted = false;
  setInterval(() => {
    if (writeBeat(paths, token) || lostNoted) return;
    lostNoted = true;
    say('Achtung: die Sperre gehört nicht mehr diesem Lauf (übernommen oder entfernt); der Befehl läuft ohne Sperre weiter');
  }, everyMs);
}

/**
 * One lock holder. acquire() waits for the lock (taking over an orphaned one) and resolves { ok, waitedMs, holder };
 * ok = false when the wait limit is reached (the caller exits with 3). startHeartbeat() keeps it alive, release() frees it.
 */
function createLock({
  cmd,
  maxMin = 0,
  cwd = process.cwd(),
  paths = lockPaths(),
  log = say,
  pollMs = POLL_LOCK_MS,
  waitMs = LOCK_WAIT_MS,
  noteMs = LOCK_NOTE_MS,
  heartbeatMs = HEARTBEAT_MS,
} = {}) {
  const token = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  let held = false;
  let since = 0;
  let heart = null;
  let fallback = null;

  const lock = {
    token,
    paths,
    get held() {
      return held;
    },
    async acquire() {
      const started = Date.now();
      let lastNote = started;
      let noted = false;
      for (;;) {
        let made = false;
        try {
          fs.mkdirSync(paths.dir, { recursive: true });
          fs.mkdirSync(paths.lock); // atomic: only one run gets it
          made = true;
        } catch {
          /* lock taken (or being removed): wait */
        }
        if (made) {
          const who = { pid: process.pid, token, start: new Date().toISOString(), cwd, cmd, maxMin };
          try {
            fs.writeFileSync(paths.who, `${JSON.stringify(who)}\n`);
          } catch (e) {
            fs.rmSync(paths.lock, { recursive: true, force: true });
            throw e;
          }
          held = true;
          since = Date.now();
          writeBeat(paths, token);
          return { ok: true, waitedMs: since - started };
        }
        const holder = readHolder(paths.who);
        if (orphaned(paths, holder) && takeOver(paths, holder, token, log)) continue;
        const holderEnd = holder && holder.maxMin && Date.parse(holder.start) ? Date.parse(holder.start) + (holder.maxMin + 10) * MIN : 0;
        if (Date.now() > Math.max(started + waitMs, holderEnd)) {
          log(`Sperre seit ${Math.round((Date.now() - started) / MIN)} min belegt (${describe(holder)}) – Abbruch (Exit 3)`);
          return { ok: false, waitedMs: Date.now() - started, holder };
        }
        if (!noted) {
          noted = true;
          log(`Sperre belegt (${describe(holder)}) – warte auf sie`);
        } else if (Date.now() - lastNote >= noteMs) {
          lastNote = Date.now();
          log(`warte seit ${Math.round((Date.now() - started) / MIN)} min auf die Sperre (${describe(holder)})`);
        }
        await sleep(pollMs);
      }
    },
    startHeartbeat() {
      if (!held || heart || fallback) return;
      try {
        heart = new Worker(__filename, { workerData: { [HEART]: true, paths, token, everyMs: heartbeatMs } });
        heart.unref();
        heart.on('error', () => {
          heart = null;
          if (held && !fallback) fallback = setInterval(() => writeBeat(paths, token), heartbeatMs);
        });
      } catch {
        fallback = setInterval(() => writeBeat(paths, token), heartbeatMs); // no worker threads: beat from this thread
      }
    },
    /** The holder needs the lock `ms` longer from now: waiters wait up to that plus 10 min instead of 60 min. */
    extendBy(ms) {
      const h = readHolder(paths.who);
      if (!held || !h || h.token !== token) return;
      const need = Math.ceil((Date.now() - since + ms) / MIN);
      if (need <= (h.maxMin || 0)) return;
      try {
        fs.writeFileSync(paths.who, `${JSON.stringify({ ...h, maxMin: need })}\n`);
      } catch {
        /* waiters keep the former limit */
      }
    },
    release() {
      if (heart) heart.terminate();
      heart = null;
      if (fallback) clearInterval(fallback);
      fallback = null;
      if (!held) return;
      held = false;
      const h = readHolder(paths.who);
      if (h && h.token === token) fs.rmSync(paths.lock, { recursive: true, force: true });
    },
  };
  return lock;
}

/** Appends one line to the protocol; the protocol never fails a run. */
function appendProtocol(p, entry) {
  try {
    fs.mkdirSync(p.dir, { recursive: true });
    fs.appendFileSync(p.protocol, `${JSON.stringify(entry)}\n`);
  } catch {
    /* no protocol line */
  }
}

/**
 * The lock for a script that runs its heavy steps itself (scripts/test-web.mjs). In the CI (CI=true) there is no lock.
 * A nested call (the holder's token in the environment) runs at once and does not take the lock again. Otherwise it waits
 * for the lock, puts the token into `env` for all child processes, keeps the heartbeat in a worker thread and, at exit,
 * releases the lock and writes the protocol line. Resolves { ok, ci, nested, waitedMs, token, note(fields), extendBy(ms) };
 * ok = false when the wait limit is reached (protocol line with ausgang 3 written; the caller exits with 3).
 */
async function holdForScript({ cmd, quelle = 'skript', cwd = process.cwd(), env = process.env, paths, log = say, onExit = (fn) => process.on('exit', fn), ...limits } = {}) {
  const none = { note() {}, extendBy() {} };
  if (env.CI === 'true') return { ok: true, ci: true, nested: false, waitedMs: 0, token: null, ...none };
  const p = paths || lockPaths(env.PRUEFEN_SPERRORDNER || undefined);
  const start = new Date().toISOString();
  const nested = isNested(p, env);
  const extra = {};
  const line = (fields) => appendProtocol(p, { start, quelle, baum: cwd, befehl: cmd, verschachtelt: nested, warteMs: 0, speicherMs: 0, ...extra, ...fields, pid: process.pid });
  let lock = null;
  let waitedMs = 0;
  if (!nested) {
    lock = createLock({ cmd, cwd, paths: p, log, ...limits });
    const got = await lock.acquire();
    waitedMs = got.waitedMs;
    if (!got.ok) {
      line({ warteMs: waitedMs, dauerMs: 0, ausgang: 3 });
      return { ok: false, ci: false, nested, waitedMs, token: null, ...none };
    }
    env[ENV_KEY] = lock.token;
    lock.startHeartbeat();
  }
  const ranFrom = Date.now();
  onExit((code) => {
    if (lock) lock.release();
    line({ warteMs: waitedMs, dauerMs: Date.now() - ranFrom, ausgang: code });
  });
  return {
    ok: true,
    ci: false,
    nested,
    waitedMs,
    token: env[ENV_KEY],
    note: (fields) => Object.assign(extra, fields),
    extendBy: (ms) => lock && lock.extendBy(ms),
  };
}

// --- memory -------------------------------------------------------------------------------------------------------
function freeCommitGb() {
  if (process.platform !== 'win32') return os.freemem() / 1024 ** 3;
  try {
    const out = execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory"', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const kib = Number(out.trim());
    return kib > 0 ? kib / 1024 / 1024 : Infinity;
  } catch {
    return Infinity; // unknown: do not block
  }
}

async function waitForMemory() {
  const started = Date.now();
  let free = freeCommitGb();
  if (free >= MEMORY_MIN_GB) return true;
  say(`warte auf freien Speicher: ${free.toFixed(1)} GB Commit frei, nötig ${MEMORY_MIN_GB} GB (höchstens ${MEMORY_WAIT_MS / MIN} min)`);
  while (Date.now() - started < MEMORY_WAIT_MS) {
    await sleep(POLL_MEMORY_MS);
    free = freeCommitGb();
    if (free >= MEMORY_MIN_GB) return true;
  }
  say(`nach ${MEMORY_WAIT_MS / MIN} min weiter nur ${free.toFixed(1)} GB frei – Lauf ausgelassen (Exit 4); mit weniger parallelen Läufen erneut starten oder melden (CLAUDE.md, Grenzen und Zeitbudgets)`);
  return false;
}

// --- command ------------------------------------------------------------------------------------------------------
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL'); // detached: the command is its own process group
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

function parseMax(value, source) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    say(`ungültige Obergrenze aus ${source}: „${value}“ (Minuten, z. B. --max=20)`);
    process.exit(2);
  }
  return n;
}

function cli() {
  const argv = process.argv.slice(2);
  let maxMin = process.env.PRUEFEN_MAX_MIN ? parseMax(process.env.PRUEFEN_MAX_MIN, 'PRUEFEN_MAX_MIN') : 0;
  while (argv.length && argv[0].startsWith('--max=')) maxMin = parseMax(argv.shift().slice('--max='.length), '--max');
  const cmd = argv.join(' ').trim();
  if (!cmd) {
    console.error('Aufruf: node scripts/pruefen.cjs [--max=<min>] "<befehl>"');
    process.exit(2);
  }

  const paths = lockPaths();
  const nested = isNested(paths);
  const entry = { start: new Date().toISOString(), quelle: 'pruefen', baum: process.cwd(), befehl: cmd, verschachtelt: nested, warteMs: 0, speicherMs: 0, dauerMs: 0 };
  let lock = null;
  let current = null; // running child process
  const release = () => lock && lock.release();

  function run() {
    return new Promise((resolve) => {
      const env = lock ? { ...process.env, [ENV_KEY]: lock.token } : process.env;
      const child = spawn(cmd, { cwd: process.cwd(), env, stdio: 'inherit', shell: true, detached: process.platform !== 'win32' });
      current = child;
      let timedOut = false;
      const timer =
        maxMin > 0
          ? setTimeout(() => {
              timedOut = true;
              say(`Obergrenze von ${maxMin} min erreicht – Befehl mit allen Unterprozessen abgebrochen (Exit 124): ${cmd}`);
              killTree(child);
            }, maxMin * MIN)
          : null;
      child.on('error', (e) => {
        clearTimeout(timer);
        current = null;
        say(`Befehl nicht startbar: ${e.message}`);
        resolve(1);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        current = null;
        resolve(timedOut ? 124 : code ?? 1);
      });
    });
  }

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      say(`unterbrochen (${sig})`);
      killTree(current);
      release();
      process.exit(130);
    });
  }
  process.on('exit', (code) => {
    release();
    appendProtocol(paths, { ...entry, ausgang: code, pid: process.pid });
  });

  (async () => {
    if (nested) {
      say('verschachtelt: die Sperre hält schon der aufrufende Lauf – ohne Warten');
    } else {
      lock = createLock({ cmd, maxMin, paths });
      const got = await lock.acquire();
      entry.warteMs = got.waitedMs;
      if (!got.ok) process.exit(3);
      lock.startHeartbeat();
    }
    let code = 4;
    try {
      const memFrom = Date.now();
      const enough = await waitForMemory();
      entry.speicherMs = Date.now() - memFrom;
      if (enough) {
        const runFrom = Date.now();
        code = await run();
        entry.dauerMs = Date.now() - runFrom;
      }
    } finally {
      release();
    }
    process.exit(code);
  })().catch((e) => {
    say(`interner Fehler: ${e && e.message}`);
    killTree(current);
    release();
    process.exit(1);
  });
}

if (!isMainThread && workerData && workerData[HEART]) heartbeatThread(workerData);
else if (require.main === module) cli();

module.exports = { ENV_KEY, MEMORY_MIN_GB, lockPaths, readHolder, isNested, orphaned, createLock, appendProtocol, holdForScript };
