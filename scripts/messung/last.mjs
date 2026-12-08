// Load writer (Paket r13-wk3, Auftrag runde13-werkzeug „Paket W3 · Last am PC nach N157“, Anf. 1): how busy the PC is while
// agents work, so `npm run messung` can clean tool times afterwards (scripts/messung/lastfaktor.cjs). Robin N157: „… dass auch
// genug Rechenpower am Gerät gerade zur Verfügung ist … die Verfälschungen dahingehend auch so gut es geht herauszurechnen“.
//
//   node scripts/messung/last.mjs --aus <datei.jsonl> [--takt 30] [--max-h 16] [--referenz-alle <min>]
//
// - One JSON line per beat: t (ISO), takt (s), cpu (whole PC, %, from os.cpus()), cpuEigen and cpuFremd (%), frei { physGB,
//   commitGB } (the values of freeMemoryBytes in scripts/ressourcen.mjs: available physical memory and available commit),
//   fremd = the five foreign processes with the most CPU in the beat and every foreign process over 3 GB private { name, pid,
//   cpu, privGB }, groesster = the foreign process with the most private memory. CPU of a process = growth of its processor
//   time ÷ (beat × logical cores).
// - Own = this writer and its sampler, processes named claude, and processes with the repo path in their command line (also
//   .worktrees/), with all their descendants (parent process id, checked against the creation time, so a reused id is no
//   parent); everything else is foreign – also node and chrome (Robin's other project, his own Chrome), services and WSL.
//   The command line is asked once per process and only when no ancestor is own already.
// - One sampler stays alive: a PowerShell child that reads all processes with their times, parents and private memory through
//   NtQuerySystemInformation (services and WSL included, no handle per process) and the memory through GlobalMemoryStatusEx;
//   it answers each sample on stdin, no process start per beat. It samples every ABTAST_S (2 s) and adds up the processor time
//   of each process, so a process seen twice counts with its owner.
// - cpuFremd = the foreign processes seen; cpuEigen = cpu − cpuFremd: what no sample saw (a process shorter than 2 s) counts as
//   own – the many short processes of test runs are ours; a foreign process shorter than 2 s counts as own too (limit).
// - End: the file <aus>.stop (checked every 2 s), SIGINT/SIGTERM/SIGBREAK or --max-h; last line { ende: true, grund, … } with the
//   writer's own CPU seconds, exit 0. Outside Windows one line „nur Windows“, exit 0.
// - --referenz-alle <min>: starts scripts/messung/referenz.mjs at the start and then at this interval, never two at once (output
//   in <aus>.referenz.log).

import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { FOREIGN_MIN_GB } from '../ressourcen.mjs';

export const REPO = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const GB = 1024 ** 3;
/** Beat in s (Anf. 1): 20 lines in 10 min. */
export const TAKT_S = 30;
/** Latest end in hours (Anf. 1). */
export const MAX_H = 16;
/** How often the stop file is looked for: the end follows within 35 s (acceptance). */
export const STOP_PRUEFEN_MS = 2000;
/** Sampling within a beat in s: a process seen in two samples counts with its owner (each sample costs a few ms). */
export const ABTAST_S = 2;
/** Foreign processes per line: the most CPU (Anf. 1). */
export const FREMD_TOP = 5;
/** A sample that takes longer counts as lost. */
export const PROBE_MAX_MS = 20000;
/** Processes not seen for this long leave the register (it stays small over 16 h). */
const VERGESSEN_MS = 10 * 60000;

// ------------------------------------------------------------------------------------------------ pure parts
const runde = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
/** Lower case, forward slashes, no doubled separators: command lines and the repo path compare in this form. */
export const normPfad = (s) => String(s || '').replace(/\\+/g, '/').replace(/\/+/g, '/').toLowerCase();
/** A process is the pair of id and creation time (Windows reuses ids). */
export const schluessel = (p) => `${p.pid}:${p.create}`;

/**
 * One answer of the sampler → { mem: { physB, commitB }, procs: Map(pid → { pid, ppid, create, name, cpuMs, priv }), cmds:
 * Map(pid → command line) }. Lines: „M\t<available physical bytes>\t<available commit bytes>“, „P\t<pid>\t<parent>\t<creation
 * time>\t<image name>\t<processor ms>\t<private bytes>“, „N\t<pid>\t<command line>“.
 */
export function parseProbe(text) {
  const out = { mem: null, procs: new Map(), cmds: new Map() };
  for (const raw of String(text).split(/\r?\n/)) {
    const f = raw.split('\t');
    if (f[0] === 'M' && f.length >= 3) out.mem = { physB: Number(f[1]) || null, commitB: Number(f[2]) || null };
    else if (f[0] === 'P' && f.length >= 7) {
      const pid = Number(f[1]);
      out.procs.set(pid, { pid, ppid: Number(f[2]), create: f[3], name: f[4].replace(/\.exe$/i, ''), cpuMs: Number(f[5]), priv: Number(f[6]) || 0 });
    } else if (f[0] === 'N' && f.length >= 2) out.cmds.set(Number(f[1]), f.slice(2).join('\t'));
  }
  return out;
}

/** CPU of the whole PC in % between two readings of os.cpus() (busy = user + nice + sys + irq). */
export function gesamtCpu(vorher, jetzt) {
  let busy = 0;
  let total = 0;
  for (let i = 0; i < Math.min(vorher.length, jetzt.length); i++) {
    const a = vorher[i].times;
    const b = jetzt[i].times;
    const db = b.user - a.user + (b.nice - a.nice) + (b.sys - a.sys) + (b.irq - a.irq);
    busy += db;
    total += db + (b.idle - a.idle);
  }
  return total > 0 ? (100 * busy) / total : 0;
}

/**
 * Keeps every process of a sample in `register` (key → { pid, ppid, create, name, cmd, gesehen }); `cmd` stays undefined until
 * asked. Drops what was not seen for VERGESSEN_MS. Returns the keys new in this sample.
 */
export function merke(register, probe, tMs) {
  const neu = [];
  for (const p of probe.procs.values()) {
    const k = schluessel(p);
    const r = register.get(k);
    if (r) r.gesehen = tMs;
    else {
      register.set(k, { pid: p.pid, ppid: p.ppid, create: p.create, name: p.name, cmd: undefined, gesehen: tMs });
      neu.push(k);
    }
  }
  for (const [k, r] of register) if (tMs - r.gesehen > VERGESSEN_MS) register.delete(k);
  return neu;
}

/** The parent of a process in the register: same id as its ppid and created before it (else the id was reused), or null. */
function elternteil(register, r, nachPid) {
  let best = null;
  for (const c of nachPid.get(r.ppid) || []) if (BigInt(c.create) < BigInt(r.create) && (!best || BigInt(c.create) > BigInt(best.create))) best = c;
  return best;
}

/**
 * Which processes of the register are own (Anf. 1): `selbst` (pids of writer and sampler), name claude, the repo path in the
 * command line, and every descendant of these. → { eigen: Set(key), fragen: [pid] } – fragen = processes neither own by an
 * ancestor nor with a known command line (their command line decides). Pure.
 * @param {Map<string, { pid: number, ppid: number, create: string, name: string, cmd?: string | null }>} register
 * @param {{ repo?: string, selbst?: number[] }} [options]
 */
export function eigeneProzesse(register, { repo = REPO, selbst = [] } = {}) {
  const repoN = normPfad(repo);
  const nachPid = new Map();
  for (const r of register.values()) (nachPid.get(r.pid) || nachPid.set(r.pid, []).get(r.pid)).push(r);
  const wurzel = (r) => selbst.includes(r.pid) || String(r.name).toLowerCase() === 'claude' || (typeof r.cmd === 'string' && normPfad(r.cmd).includes(repoN));
  const memo = new Map();
  const eigen = (r) => {
    const kette = [];
    let cur = r;
    let res = false;
    while (cur && kette.length < 64) {
      const k = schluessel(cur);
      if (memo.has(k)) {
        res = memo.get(k);
        break;
      }
      kette.push(k);
      if (wurzel(cur)) {
        res = true;
        break;
      }
      cur = elternteil(register, cur, nachPid);
    }
    for (const k of kette) memo.set(k, res);
    return res;
  };
  const out = new Set();
  const fragen = [];
  for (const [k, r] of register) {
    if (eigen(r)) out.add(k);
    else if (r.cmd === undefined) fragen.push(r.pid);
  }
  return { eigen: out, fragen };
}

/**
 * Adds the processor time each process used between two samples to `zuwachs` (key → { pid, name, ms, priv }): a process new
 * since `vorher` brings all its processor time; the Idle process (pid 0) is left out. Returns `zuwachs`.
 */
export function sammle(zuwachs, vorher, jetzt) {
  for (const p of jetzt.probe.procs.values()) {
    if (p.pid === 0 || !(p.cpuMs >= 0)) continue;
    const a = vorher.probe.procs.get(p.pid);
    const d = a && a.create === p.create ? p.cpuMs - a.cpuMs : p.cpuMs;
    const k = schluessel(p);
    const z = zuwachs.get(k);
    if (z) {
      z.ms += Math.max(0, d);
      z.priv = p.priv;
    } else zuwachs.set(k, { pid: p.pid, name: p.name, ms: Math.max(0, d), priv: p.priv });
  }
  return zuwachs;
}

/**
 * One line from the samples `von` and `bis` = { tMs, cpus (os.cpus()), probe (parseProbe) }, the processor time `zuwachs` of each
 * process in between (sammle) and the set of own keys. Pure. → { t, takt, cpu, cpuEigen, cpuFremd, frei, fremd, groesster }
 */
export function lastZeile({ von, bis, zuwachs, eigen, top = FREMD_TOP, grossGB = FOREIGN_MIN_GB }) {
  const dt = Math.max(1, bis.tMs - von.tMs);
  const kerne = Math.max(1, bis.cpus.length);
  // processes of the window: those that used processor time in it and those alive at its end
  const alle = new Map(zuwachs);
  for (const p of bis.probe.procs.values()) if (p.pid !== 0 && !alle.has(schluessel(p))) alle.set(schluessel(p), { pid: p.pid, name: p.name, ms: 0, priv: p.priv });
  let cpuFremd = 0;
  const fremd = [];
  for (const [k, z] of alle) {
    if (eigen.has(k)) continue;
    const cpu = (100 * z.ms) / (dt * kerne);
    cpuFremd += cpu;
    fremd.push({ name: z.name, pid: z.pid, cpu, privGB: z.priv / GB });
  }
  const zeig = (p) => ({ name: p.name, pid: p.pid, cpu: runde(p.cpu), privGB: runde(p.privGB, 2) });
  const nachCpu = [...fremd].sort((x, y) => y.cpu - x.cpu).slice(0, top);
  const gross = fremd.filter((p) => p.privGB > grossGB && !nachCpu.includes(p)).sort((x, y) => y.privGB - x.privGB);
  const groesster = fremd.reduce((m, p) => (!m || p.privGB > m.privGB ? p : m), null);
  const mem = bis.probe.mem || {};
  const cpu = gesamtCpu(von.cpus, bis.cpus);
  return {
    t: new Date(bis.tMs).toISOString(),
    takt: runde(dt / 1000),
    cpu: runde(cpu),
    // what no sample saw (processes shorter than ABTAST_S, mostly those of test runs) counts as own
    cpuEigen: runde(Math.max(0, cpu - cpuFremd)),
    cpuFremd: runde(Math.min(cpu, cpuFremd)),
    frei: { physGB: mem.physB ? runde(mem.physB / GB, 2) : null, commitGB: mem.commitB ? runde(mem.commitB / GB, 2) : null },
    fremd: [...nachCpu, ...gross].map(zeig),
    groesster: groesster ? zeig(groesster) : null,
  };
}

/** Options of the command line → { aus, takt, maxH, referenzAlle } (throws on a wrong call). */
export function parseArgs(argv) {
  const o = { aus: null, takt: TAKT_S, maxH: MAX_H, referenzAlle: null };
  for (let i = 0; i < argv.length; i++) {
    const [k, inline] = argv[i].includes('=') ? [argv[i].slice(0, argv[i].indexOf('=')), argv[i].slice(argv[i].indexOf('=') + 1)] : [argv[i], null];
    const val = () => (inline != null ? inline : argv[++i]);
    if (k === '--aus') o.aus = val();
    else if (k === '--takt') o.takt = Number(val());
    else if (k === '--max-h') o.maxH = Number(val());
    else if (k === '--referenz-alle') o.referenzAlle = Number(val());
    else throw new Error(`unbekannte Option ${argv[i]}`);
  }
  if (!o.aus) throw new Error('Aufruf: node scripts/messung/last.mjs --aus <datei.jsonl> [--takt 30] [--max-h 16] [--referenz-alle <min>]');
  for (const [k, v] of [['--takt', o.takt], ['--max-h', o.maxH]]) if (!(v > 0)) throw new Error(`${k} braucht eine Zahl über 0`);
  if (o.referenzAlle != null && !(o.referenzAlle > 0)) throw new Error('--referenz-alle braucht Minuten über 0');
  return o;
}

// ------------------------------------------------------------------------------------------------ sampler (Windows)
/** C#: all processes in one system call (x64 SYSTEM_PROCESS_INFORMATION) and the available memory. */
const PROBE_CS = `
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class AppLastProbe {
  [DllImport("ntdll.dll")] private static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int ret);
  [StructLayout(LayoutKind.Sequential)] private class MemStatus {
    public uint dwLength = 64; public uint dwMemoryLoad; public ulong ullTotalPhys; public ulong ullAvailPhys; public ulong ullTotalPageFile;
    public ulong ullAvailPageFile; public ulong ullTotalVirtual; public ulong ullAvailVirtual; public ulong ullAvailExtendedVirtual;
  }
  [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GlobalMemoryStatusEx([In, Out] MemStatus m);
  public static string Speicher() {
    var m = new MemStatus();
    return GlobalMemoryStatusEx(m) ? "M\\t" + m.ullAvailPhys + "\\t" + m.ullAvailPageFile + "\\n" : "";
  }
  public static string Prozesse() {
    if (IntPtr.Size != 8) return "";
    int len = 4 << 20;
    while (true) {
      IntPtr buf = Marshal.AllocHGlobal(len);
      try {
        int ret;
        int st = NtQuerySystemInformation(5, buf, len, out ret);
        if (st == unchecked((int)0xC0000004)) { len = Math.Max(len * 2, ret + 65536); continue; }
        if (st != 0) return "";
        var sb = new StringBuilder(65536);
        long off = 0;
        while (true) {
          IntPtr p = new IntPtr(buf.ToInt64() + off);
          int next = Marshal.ReadInt32(p, 0);
          long create = Marshal.ReadInt64(p, 32);
          long cpu = (Marshal.ReadInt64(p, 40) + Marshal.ReadInt64(p, 48)) / 10000;
          int nameLen = Marshal.ReadInt16(p, 56) & 0xFFFF;
          IntPtr nameBuf = Marshal.ReadIntPtr(p, 64);
          string name = nameBuf == IntPtr.Zero ? "Idle" : Marshal.PtrToStringUni(nameBuf, nameLen / 2);
          long pid = Marshal.ReadIntPtr(p, 80).ToInt64();
          long ppid = Marshal.ReadIntPtr(p, 88).ToInt64();
          long priv = Marshal.ReadIntPtr(p, 200).ToInt64();
          sb.Append("P\\t").Append(pid).Append("\\t").Append(ppid).Append("\\t").Append(create).Append("\\t").Append(name.Replace('\\t', ' ')).Append("\\t").Append(cpu).Append("\\t").Append(priv).Append("\\n");
          if (next == 0) break;
          off += next;
        }
        return sb.ToString();
      } finally { Marshal.FreeHGlobal(buf); }
    }
  }
}
`;
/** The PowerShell loop: „s“ = one sample, „c <pid,pid,…>“ = command lines of these processes, „q“ = end. Each answer ends with „E“. */
const SAMPLER_PS = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${PROBE_CS}
'@
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line -eq 'q') { break }
  if ($line -eq 's') {
    [Console]::Out.Write([AppLastProbe]::Speicher() + [AppLastProbe]::Prozesse() + "E\`n")
  } elseif ($line.StartsWith('c ')) {
    $sb = New-Object System.Text.StringBuilder
    $ids = $line.Substring(2).Split(',') | Where-Object { $_ -match '^\\d+$' }
    for ($i = 0; $i -lt $ids.Count; $i += 40) {
      $f = ($ids[$i..([Math]::Min($i + 39, $ids.Count - 1))] | ForEach-Object { "ProcessId=$_" }) -join ' OR '
      foreach ($w in (Get-CimInstance Win32_Process -Filter $f -Property ProcessId,CommandLine)) {
        $cl = "$($w.CommandLine)" -replace "[\`t\`r\`n]", ' '
        [void]$sb.Append("N\`t$($w.ProcessId)\`t$cl\`n")
      }
    }
    [void]$sb.Append("E\`n")
    [Console]::Out.Write($sb.ToString())
  } else { [Console]::Out.Write("E\`n") }
  [Console]::Out.Flush()
}
`;

/**
 * Starts the sampler: { pid, probe() → Promise<{ tMs, cpus, probe }>, register, eigen(selbst) → Set, stop(), process }. One
 * PowerShell for the whole run; a probe sends „s“, keeps the processes in the register and asks the command lines it needs.
 */
export function startSampler({ repo = REPO } = {}) {
  const enc = Buffer.from(SAMPLER_PS, 'utf16le').toString('base64');
  const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const register = new Map();
  let buf = '';
  let waiting = null;
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (chunk) => {
    buf += chunk;
    const m = /(^|\n)E\r?\n/.exec(buf);
    if (!m || !waiting) return;
    const end = m.index + m[0].length;
    const text = buf.slice(0, end);
    buf = buf.slice(end);
    const w = waiting;
    waiting = null;
    w(text);
  });
  const frage = (zeile) =>
    new Promise((resolve, reject) => {
      if (ps.exitCode != null) return reject(new Error('Messprozess beendet'));
      const timer = setTimeout(() => {
        waiting = null;
        reject(new Error(`keine Antwort in ${PROBE_MAX_MS / 1000} s`));
      }, PROBE_MAX_MS);
      waiting = (text) => {
        clearTimeout(timer);
        resolve(text);
      };
      ps.stdin.write(`${zeile}\n`);
    });
  const selbst = [process.pid, ps.pid];
  const eigen = () => eigeneProzesse(register, { repo, selbst });
  const probe = async () => {
    const text = await frage('s');
    const cpus = os.cpus();
    const tMs = Date.now();
    const p = parseProbe(text);
    merke(register, p, tMs);
    // command lines only where no ancestor is own already (first sample: all processes once)
    const { fragen } = eigen();
    if (fragen.length) {
      const antwort = parseProbe(await frage(`c ${fragen.join(',')}`));
      for (const r of register.values()) if (r.cmd === undefined && fragen.includes(r.pid)) r.cmd = antwort.cmds.has(r.pid) ? antwort.cmds.get(r.pid) : null;
    }
    return { tMs, cpus, probe: p };
  };
  const stop = () => {
    try {
      ps.stdin.write('q\n');
      ps.stdin.end();
    } catch {
      // already gone
    }
    setTimeout(() => {
      if (ps.exitCode == null) ps.kill();
    }, 2000).unref();
  };
  return { pid: ps.pid, probe, register, eigen: () => eigen().eigen, stop, process: ps };
}

/**
 * A fresh load line over a window (scripts/messung/referenz.mjs: the Vitest part), sampled every ABTAST_S: `start()` takes the
 * first sample, `ende()` the last and returns the line. Without Windows both are no-ops (null).
 */
export function lastFenster({ repo = REPO, abtastMs = ABTAST_S * 1000 } = {}) {
  if (process.platform !== 'win32') return { start: async () => null, ende: async () => null };
  const s = startSampler({ repo });
  const zuwachs = new Map();
  let von = null;
  let vorher = null;
  let timer = null;
  let busy = null;
  const schritt = async () => {
    const jetzt = await s.probe();
    sammle(zuwachs, vorher, jetzt);
    vorher = jetzt;
  };
  const plane = () => {
    timer = setTimeout(() => {
      busy = schritt()
        .catch(() => {})
        .finally(() => {
          busy = null;
          if (timer) plane();
        });
    }, abtastMs);
  };
  return {
    start: async () => {
      von = vorher = await s.probe();
      plane();
      return von;
    },
    ende: async () => {
      try {
        clearTimeout(timer);
        timer = null;
        if (busy) await busy;
        await schritt();
        return lastZeile({ von, bis: vorher, zuwachs, eigen: s.eigen() });
      } finally {
        s.stop();
      }
    },
  };
}

// ------------------------------------------------------------------------------------------------ run
async function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  if (process.platform !== 'win32') {
    console.log('nur Windows');
    return 0;
  }
  const aus = path.resolve(o.aus);
  const stopDatei = `${aus}.stop`;
  fs.mkdirSync(path.dirname(aus), { recursive: true });
  if (fs.existsSync(stopDatei)) fs.rmSync(stopDatei, { force: true });
  const sampler = startSampler();
  let vorher;
  try {
    vorher = await sampler.probe();
  } catch (e) {
    console.error(`Lastschreiber: erste Messung gescheitert (${e.message})`);
    sampler.stop();
    return 1;
  }
  const t0 = Date.now();
  let zeilen = 0;
  let fertig = false;
  let refKind = null;
  let refLaeufe = 0;
  const timers = [];
  console.log(`Lastschreiber: ${path.relative(REPO, aus)} alle ${o.takt} s, höchstens ${o.maxH} h; Stoppdatei ${path.relative(REPO, stopDatei)} (Prozess ${process.pid})`);

  return await new Promise((done) => {
    const ende = (grund, code = 0) => {
      if (fertig) return;
      fertig = true;
      for (const t of timers) clearInterval(t);
      const ps = vorher && vorher.probe.procs.get(sampler.pid);
      const u = process.cpuUsage();
      fs.appendFileSync(aus, JSON.stringify({ t: new Date().toISOString(), ende: true, grund, zeilen, laufzeitMin: runde((Date.now() - t0) / 60000), referenzLaeufe: refLaeufe, eigenCpuS: { node: runde((u.user + u.system) / 1e6, 2), sampler: ps && ps.cpuMs >= 0 ? runde(ps.cpuMs / 1000, 2) : null } }) + '\n');
      sampler.stop();
      if (fs.existsSync(stopDatei)) fs.rmSync(stopDatei, { force: true });
      console.log(`Lastschreiber: beendet (${grund}), ${zeilen} Zeilen`);
      done(code);
    };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => ende(sig));
    sampler.process.on('exit', () => ende('Messprozess beendet', 1));
    timers.push(setInterval(() => fs.existsSync(stopDatei) && ende('Stoppdatei'), STOP_PRUEFEN_MS));
    timers.push(setInterval(() => Date.now() - t0 >= o.maxH * 3600e3 && ende('max-h'), 10000));
    // sample every ABTAST_S on a fixed grid, one line per beat (the processor time of the samples in between added up)
    const abtast = Math.min(ABTAST_S, o.takt) * 1000;
    const zuwachs = new Map();
    let von = vorher;
    let faellig = Date.now() + abtast;
    const schritt = async () => {
      if (fertig) return;
      try {
        const jetzt = await sampler.probe();
        if (fertig) return;
        sammle(zuwachs, vorher, jetzt);
        vorher = jetzt;
        if (jetzt.tMs - von.tMs >= o.takt * 1000 - abtast / 2) {
          fs.appendFileSync(aus, JSON.stringify(lastZeile({ von, bis: jetzt, zuwachs, eigen: sampler.eigen() })) + '\n');
          zeilen++;
          von = jetzt;
          zuwachs.clear();
        }
      } catch (e) {
        console.error(`Lastschreiber: Messung ausgelassen (${e.message})`);
      }
      faellig += abtast;
      if (!fertig) setTimeout(schritt, Math.max(0, faellig - Date.now()));
    };
    setTimeout(schritt, abtast);
    if (o.referenzAlle) {
      const log = `${aus}.referenz.log`;
      const starte = () => {
        if (refKind || fertig) return;
        const fd = fs.openSync(log, 'a');
        refKind = spawn(process.execPath, [path.join(REPO, 'scripts', 'messung', 'referenz.mjs')], { cwd: REPO, stdio: ['ignore', fd, fd], windowsHide: true });
        refLaeufe++;
        refKind.on('exit', () => {
          refKind = null;
          fs.closeSync(fd);
        });
      };
      starte();
      timers.push(setInterval(starte, o.referenzAlle * 60000));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`Lastschreiber: Fehler: ${e.message}`);
      process.exit(1);
    },
  );
}
