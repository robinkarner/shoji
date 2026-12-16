// The shared lock for heavy runs (Paket r13-h3a; Auftrag runde13-harness „Paket H3a“): scripts/pruefen.cjs is
// both the command and the one module scripts/test-web.mjs takes the lock from. Re-entry by the holder's token in the
// environment, waiting in turn, orphaned locks, the heartbeat while the main thread is blocked, the protocol line and no
// lock in the CI. Every case works in its own folder under .werkstatt/test-sperre/ (PRUEFEN_SPERRORDNER), never on the
// real lock.

// TypeScript 6 no longer includes @types/node by itself (types: []); this test needs node:module, node:fs and others.
/// <reference types="node" />

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { freeCommitBytes } from '../../scripts/ressourcen.mjs';

interface Paths {
  dir: string;
  lock: string;
  who: string;
  beat: string;
  protocol: string;
}
interface Lock {
  token: string;
  held: boolean;
  acquire(): Promise<{ ok: boolean; waitedMs: number }>;
  startHeartbeat(): void;
  extendBy(ms: number): void;
  release(): void;
}
interface Held {
  ok: boolean;
  ci: boolean;
  nested: boolean;
  waitedMs: number;
  token: string | null;
  note(fields: Record<string, unknown>): void;
}
interface Sperre {
  ENV_KEY: string;
  MEMORY_MIN_GB: number;
  lockPaths(dir?: string): Paths;
  readHolder(whoFile: string): { pid: number; token?: string; maxMin?: number } | null;
  isNested(p: Paths, env?: Record<string, string | undefined>): boolean;
  createLock(options: Record<string, unknown>): Lock;
  holdForScript(options: Record<string, unknown>): Promise<Held>;
}

const require = createRequire(import.meta.url);
const SCRIPT = path.resolve(__dirname, '../../scripts/pruefen.cjs');
const sperre = require(SCRIPT) as Sperre;
const ROOT = path.resolve(__dirname, '../../.werkstatt/test-sperre');

const made: string[] = [];
const locks: Lock[] = [];
function freshPaths(): Paths {
  const dir = path.join(ROOT, `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  made.push(dir);
  return sperre.lockPaths(dir);
}
function newLock(paths: Paths, options: Record<string, unknown> = {}): Lock {
  const lock = sperre.createLock({ cmd: 'probe', paths, log: () => {}, pollMs: 25, ...options });
  locks.push(lock);
  return lock;
}
const protocol = (p: Paths) =>
  fs
    .readFileSync(p.protocol, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  for (const lock of locks.splice(0)) lock.release();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('pruefen.cjs lock', () => {
  it('takes a free lock at once, names its holder and frees it again', async () => {
    const p = freshPaths();
    const lock = newLock(p);
    const got = await lock.acquire();
    expect(got.ok).toBe(true);
    expect(got.waitedMs).toBeLessThan(1000);
    expect(sperre.readHolder(p.who)?.token).toBe(lock.token);
    expect(fs.existsSync(p.beat)).toBe(true);
    lock.release();
    expect(fs.existsSync(p.lock)).toBe(false);
  });

  it('counts a call as nested only with the token of the living holder', async () => {
    const p = freshPaths();
    expect(sperre.isNested(p, { [sperre.ENV_KEY]: 'x' })).toBe(false); // no lock
    const lock = newLock(p);
    await lock.acquire();
    expect(sperre.isNested(p, { [sperre.ENV_KEY]: lock.token })).toBe(true);
    expect(sperre.isNested(p, { [sperre.ENV_KEY]: `${lock.token}-other` })).toBe(false);
    expect(sperre.isNested(p, {})).toBe(false);
  });

  it('serves two holders one after another and reports the wait of the second', async () => {
    const p = freshPaths();
    const first = newLock(p);
    await first.acquire();
    const second = newLock(p);
    const waiting = second.acquire();
    await sleep(300);
    expect(second.held).toBe(false);
    first.release();
    const got = await waiting;
    expect(got.ok).toBe(true);
    expect(got.waitedMs).toBeGreaterThanOrEqual(250);
    expect(sperre.readHolder(p.who)?.token).toBe(second.token);
  });

  it('gives up after the wait limit without touching the holder (exit 3 path)', async () => {
    const p = freshPaths();
    const first = newLock(p);
    await first.acquire();
    const got = await newLock(p, { waitMs: 150 }).acquire();
    expect(got.ok).toBe(false);
    expect(sperre.readHolder(p.who)?.token).toBe(first.token);
  });

  it('takes over a lock whose holder process is gone', async () => {
    const p = freshPaths();
    const dead = spawnSync(process.execPath, ['-e', '0']).pid ?? 0;
    fs.mkdirSync(p.lock, { recursive: true });
    fs.writeFileSync(p.who, `${JSON.stringify({ pid: dead, token: 'old', start: new Date().toISOString(), cmd: 'old' })}\n`);
    fs.writeFileSync(p.beat, 'x\n');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(p.beat, old, old);
    fs.utimesSync(p.lock, old, old);
    const lock = newLock(p);
    const got = await lock.acquire();
    expect(got.ok).toBe(true);
    expect(sperre.readHolder(p.who)?.token).toBe(lock.token);
  });

  it('keeps the heartbeat while the main thread is blocked (worker thread)', async () => {
    const p = freshPaths();
    const lock = newLock(p, { heartbeatMs: 100 });
    await lock.acquire();
    lock.startHeartbeat();
    const first = fs.statSync(p.beat).mtimeMs;
    // the worker starts asynchronously: wait for its first beat (at most 5 s)
    for (let i = 0; i < 100 && fs.statSync(p.beat).mtimeMs === first; i++) await sleep(50);
    const before = fs.statSync(p.beat).mtimeMs;
    expect(before).toBeGreaterThan(first);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600); // like spawnSync of the test build
    expect(fs.statSync(p.beat).mtimeMs).toBeGreaterThan(before);
  });

  it('lets waiters wait as long as the holder says it needs', async () => {
    const p = freshPaths();
    const lock = newLock(p);
    await lock.acquire();
    lock.extendBy(90 * 60_000);
    // minutes from taking the lock, rounded up: 90 min plus the milliseconds since acquire() (0 ms gives exactly 90)
    expect([90, 91]).toContain(sperre.readHolder(p.who)?.maxMin);
  });
});

describe('holdForScript (scripts/test-web.mjs)', () => {
  it('takes no lock in the CI', async () => {
    const p = freshPaths();
    const held = await sperre.holdForScript({ cmd: 'ci', paths: p, env: { CI: 'true' }, onExit: () => {} });
    expect(held).toMatchObject({ ok: true, ci: true, nested: false, token: null });
    expect(fs.existsSync(p.dir)).toBe(false);
  });

  it('runs a call with the token nested, without waiting, and writes one protocol line per run', async () => {
    const p = freshPaths();
    const exits: ((code: number) => void)[] = [];
    const env: Record<string, string> = {};
    const outer = await sperre.holdForScript({ cmd: 'aussen', quelle: 'test-web', cwd: 'C:/baum', paths: p, env, log: () => {}, onExit: (fn: (code: number) => void) => exits.push(fn) });
    expect(outer).toMatchObject({ ok: true, nested: false });
    expect(env[sperre.ENV_KEY]).toBe(outer.token);
    const inner = await sperre.holdForScript({ cmd: 'innen', paths: p, env: { ...env }, log: () => {}, onExit: (fn: (code: number) => void) => exits.push(fn) });
    expect(inner).toMatchObject({ ok: true, nested: true, waitedMs: 0, token: outer.token });
    outer.note({ speicherMs: 7 });
    exits[1](0); // the inner run ends first
    expect(fs.existsSync(p.lock)).toBe(true); // the inner run never frees the outer lock
    exits[0](5);
    expect(fs.existsSync(p.lock)).toBe(false);
    const lines = protocol(p);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ befehl: 'innen', verschachtelt: true, warteMs: 0, ausgang: 0 });
    expect(lines[1]).toMatchObject({ befehl: 'aussen', quelle: 'test-web', baum: 'C:/baum', verschachtelt: false, speicherMs: 7, ausgang: 5 });
    for (const key of ['start', 'warteMs', 'dauerMs', 'pid']) expect(lines[1]).toHaveProperty(key);
  });

  it('writes a protocol line with exit 3 when the wait limit is reached', async () => {
    const p = freshPaths();
    await newLock(p).acquire();
    const held = await sperre.holdForScript({ cmd: 'wartet', paths: p, env: {}, log: () => {}, onExit: () => {}, pollMs: 25, waitMs: 100 });
    expect(held.ok).toBe(false);
    expect(protocol(p)[0]).toMatchObject({ befehl: 'wartet', ausgang: 3 });
  });
});

// the command waits up to 10 min below its memory floor: there the case is skipped instead of running into its time limit
const memoryForCommand = freeCommitBytes() / 1024 ** 3 >= sperre.MEMORY_MIN_GB + 0.5;

describe('pruefen.cjs command', () => {
  it.skipIf(!memoryForCommand)('runs pruefen.cjs inside pruefen.cjs nested without waiting and passes the exit code through', () => {
    const p = freshPaths();
    // pruefen.cjs runs its command with shell: true (cmd.exe here, /bin/sh in the CI): no parentheses, which sh rejects
    const inner = `node "${SCRIPT}" "node -e process.exitCode=7"`;
    const run = spawnSync(process.execPath, [SCRIPT, inner], {
      env: { ...process.env, PRUEFEN_SPERRORDNER: p.dir, [sperre.ENV_KEY]: '' },
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(run.status, run.stderr).toBe(7);
    expect(run.stderr).toContain('verschachtelt');
    const lines = protocol(p);
    expect(lines.map((l) => [l.verschachtelt, l.ausgang])).toEqual([
      [true, 7],
      [false, 7],
    ]);
    expect(lines[0].warteMs).toBe(0);
    expect(fs.existsSync(p.lock)).toBe(false);
  }, 130_000);
});
