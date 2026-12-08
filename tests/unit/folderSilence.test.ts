// A picked sync folder that does not answer (r14-ko, Auftrag runde14-1.1-marke-1 Paket KO requirement 3, KE5; Robin N214): the rule of
// the 20 seconds with a clock of its own (core/sync/folderSilence), and the store's pick with a folder that stays silent – the page's
// state `folderSilent`. The time starts when the dialog closes; whatever the folder answers, the sync does exactly what it did before
// (the calls go through as they are).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { FOLDER_SILENT_MS, folderSilence, folderSilentText, watchedTransport } from '../../src/core/sync/folderSilence';
import { MemoryTransport } from '../../src/core/sync/transport';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { resetSyncForTests, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { webCryptoPort } from './webCryptoPort';

// as tests/unit/syncStore.test.ts: the platform comes through resetSyncForTests
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

/** The key store in memory. */
function memoryKeys(): SyncKeyStore {
  const map = new Map<string, WorkspaceKey>();
  const secrets = new Map<string, string>();
  return {
    get: async (ws) => map.get(ws),
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

/** A clock of the test: runs what is due. */
function fakeClock() {
  let now = 0;
  let id = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    after: (ms: number, fn: () => void) => {
      const key = id++;
      due.set(key, { at: now + ms, fn });
      return () => void due.delete(key);
    },
    timer: {
      set: (fn: () => void, ms: number) => {
        const key = id++;
        due.set(key, { at: now + ms, fn });
        return key;
      },
      clear: (key: unknown) => void due.delete(key as number),
    },
    pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...due].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
    waiting: () => due.size,
  };
}

describe('the rule of the 20 seconds (folderSilence)', () => {
  const setup = () => {
    const clock = fakeClock();
    const shown: boolean[] = [];
    return { clock, shown, silence: folderSilence(clock.after, (s) => shown.push(s)) };
  };

  it('20 s after the dialog closed without an answer: the message; an answer takes it back', () => {
    const { clock, shown, silence } = setup();
    silence.chosen();
    clock.pass(FOLDER_SILENT_MS - 1);
    expect(shown).toEqual([]);
    clock.pass(1);
    expect(shown).toEqual([true]);
    silence.answered();
    expect(shown).toEqual([true, false]);
  });

  it('the dialog open for 5 minutes: no message, the time starts only when it closes', () => {
    const { clock, shown, silence } = setup();
    clock.pass(5 * 60_000);
    expect(shown).toEqual([]);
    silence.chosen();
    clock.pass(FOLDER_SILENT_MS - 1);
    expect(shown).toEqual([]);
    clock.pass(1);
    expect(shown).toEqual([true]);
  });

  it('a long sync whose calls are answered never says it; a call that then hangs does, 20 s after the last answer', () => {
    const { clock, shown, silence } = setup();
    silence.chosen();
    for (let i = 0; i < 30; i++) {
      silence.asked();
      clock.pass(15_000);
      silence.answered();
    }
    expect(shown).toEqual([]);
    silence.asked();
    clock.pass(FOLDER_SILENT_MS);
    expect(shown).toEqual([true]);
    silence.answered();
    expect(shown).toEqual([true, false]);
  });

  it('while the app reckons or waits (nothing asked) the folder cannot be silent', () => {
    const { clock, shown, silence } = setup();
    silence.chosen();
    silence.asked();
    silence.answered();
    clock.pass(10 * 60_000);
    expect(shown).toEqual([]);
    expect(clock.waiting()).toBe(0);
  });

  it('two calls at once: one answer starts the time anew for the other', () => {
    const { clock, shown, silence } = setup();
    silence.chosen();
    silence.asked();
    silence.asked();
    clock.pass(19_000);
    silence.answered();
    clock.pass(19_000);
    expect(shown).toEqual([]);
    clock.pass(1_000);
    expect(shown).toEqual([true]);
  });

  it('the end of the run takes the message back and stops everything; what comes later says nothing', () => {
    const { clock, shown, silence } = setup();
    silence.chosen();
    clock.pass(FOLDER_SILENT_MS);
    silence.end();
    expect(shown).toEqual([true, false]);
    silence.asked();
    silence.answered();
    clock.pass(60_000);
    expect(shown).toEqual([true, false]);
    expect(clock.waiting()).toBe(0);
  });

  it('without a closed dialog (the app) nothing is watched', () => {
    const { clock, shown, silence } = setup();
    silence.asked();
    clock.pass(60_000);
    silence.answered();
    silence.end();
    expect(shown).toEqual([]);
    expect(clock.waiting()).toBe(0);
  });

  it('the sentence: on Windows as ordered, elsewhere without naming it; it advises no other folder', () => {
    expect(folderSilentText(true)).toBe('Der Ordner antwortet nicht. Liegt er in iCloud, lädt Windows ihn vielleicht noch. Versuch es später noch einmal.');
    expect(folderSilentText(false)).toBe('Der Ordner antwortet nicht. Liegt er in iCloud, wird er vielleicht noch geladen. Versuch es später noch einmal.');
  });
});

describe('watchedTransport: the calls go through as they are', () => {
  it('same arguments, same result, same error, the very promise; every call is reported; fields and answers without a promise stay', async () => {
    const log: string[] = [];
    const answer = Promise.resolve('ab');
    const plain = {
      delayedListing: true,
      canPoll: () => true,
      readLog: vi.fn((_name: string) => answer),
      appendLog: vi.fn(async (_name: string, _text: string) => {
        throw new Error('voll');
      }),
    };
    const watched = watchedTransport(plain, { asked: () => log.push('?'), answered: () => log.push('!') });
    expect(watched.delayedListing).toBe(true);
    expect(watched.canPoll()).toBe(true);
    expect('pollChanges' in watched).toBe(false);
    expect(log).toEqual([]);
    expect(watched.readLog('x')).toBe(answer);
    expect(plain.readLog).toHaveBeenCalledWith('x');
    await answer;
    await Promise.resolve();
    expect(log).toEqual(['?', '!']);
    await expect(watched.appendLog('x', 'y')).rejects.toThrow('voll');
    expect(plain.appendLog).toHaveBeenCalledWith('x', 'y');
    expect(log).toEqual(['?', '!', '?', '!']);
  });
});

describe('the store: picking a folder that stays silent', () => {
  let n = 0;
  const sync = () => useSyncStore.getState();
  const tick = async (rounds = 60) => {
    for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
  };

  beforeEach(async () => {
    setRepositoryForTests(createRepository(createDb(`folder-silence-${Date.now()}-${n++}`)));
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await useAppStore.getState().init();
  });
  afterEach(() => resetSyncForTests());

  /** A platform whose dialog closes when the test says, with a folder that answers when the test says; `reports`: the web's report. */
  function scene(reports = true) {
    const clock = fakeClock();
    let close!: () => void;
    const dialog = new Promise<void>((resolve) => (close = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const memory = new MemoryTransport();
    const listFiles = memory.listFiles.bind(memory);
    memory.listFiles = async (dir: string) => {
      await held;
      return listFiles(dir);
    };
    const readFile = memory.readFile.bind(memory);
    memory.readFile = async (path: string) => {
      await held;
      return readFile(path);
    };
    const folder: SyncFolder = { name: 'iCloud Drive', transport: memory };
    const platform: SyncPlatform = {
      isAvailable: () => true,
      unavailableReason: () => undefined,
      pick: async (dialogClosed) => {
        await dialog;
        if (reports) dialogClosed?.();
        return folder;
      },
      restore: async () => undefined,
      forget: async () => undefined,
    };
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeys(), remote: undefined, device: () => ({ name: 'PC', platform: 'web', appVersion: '1.1.0' }), platform, timer: clock.timer, newDeviceId: () => 'dev-a' });
    return { clock, close, release, memory };
  }

  it('dialog open for 5 minutes: nothing; closed and silent for 20 s: the state; the folder answers: gone, and the run goes on', async () => {
    const { clock, close, release } = scene();
    const picking = sync().pickFolder();
    await tick(5);
    clock.pass(5 * 60_000);
    expect(sync().folderSilent).toBe(false);
    close();
    await tick(10);
    expect(sync().running).toBe(true);
    clock.pass(FOLDER_SILENT_MS - 1);
    expect(sync().folderSilent).toBe(false);
    clock.pass(1);
    expect(sync().folderSilent).toBe(true);
    // nothing was stopped: the run still runs, no error, no toast
    expect(sync().running).toBe(true);
    expect(sync().error).toBeUndefined();
    release();
    await picking;
    expect(sync().folderSilent).toBe(false);
    expect(sync().running).toBe(false);
  });

  it('a silent folder never watched without the report (the app); the sync itself the same either way: outcome, calls to the folder, its files', async () => {
    const run = async (reports: boolean) => {
      const { clock, close, release, memory } = scene(reports);
      const calls: string[] = [];
      const names = ['listFiles', 'readFile', 'createFile', 'writeFile', 'listLogs', 'readLog', 'appendLog', 'writeLog', 'listSnapshots', 'readSnapshot', 'writeSnapshot'] as const;
      for (const name of names) {
        const real = (memory[name] as unknown as ((...a: unknown[]) => unknown) | undefined)?.bind(memory);
        if (real) (memory as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => (calls.push(`${name} ${String(a[0] ?? '')}`), real(...a));
      }
      const seen: boolean[] = [];
      const off = useSyncStore.subscribe((s) => seen.push(s.folderSilent));
      close();
      const picking = sync().pickFolder();
      await tick(10);
      clock.pass(FOLDER_SILENT_MS);
      release();
      const outcome = await picking;
      clock.pass(10 * 60_000);
      off();
      expect(seen.includes(true)).toBe(reports);
      expect(sync().folderSilent).toBe(false);
      // a later run goes to the plain folder: nothing is watched any more
      const again = await sync().syncNow();
      return { outcome: outcome.kind, again: again.kind, calls, files: [...memory.files.keys(), ...memory.logs.keys(), ...memory.snapshots.keys()].sort() };
    };
    const plain = await run(false);
    setRepositoryForTests(createRepository(createDb(`folder-silence-${Date.now()}-${n++}`)));
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await useAppStore.getState().init();
    const watched = await run(true);
    expect(watched.calls.length).toBeGreaterThan(5);
    expect(watched).toEqual(plain);
  });
});
