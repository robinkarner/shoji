// r13-g32 (Auftrag runde13-gestaltung Paket G32, G32-E1 and E4): the device's choice „Kurznotizen im Kasterl“ – read once from the
// flag store (absent = off), the test switch gives the start value instead (nothing written for it), a choice in the app is written
// at once and wins over a read still running, a rebuild of the data set writes the device's own choice again, a failed read is off.
// The repository is a double (the app store's getRepository/onDatasetRebuilt).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CARD_NOTES_FLAG } from '../../src/core/layout/cardNote';
import { CARD_NOTES_SWITCH } from '../../src/dev/cardNotesSwitch';
import { loadCardNotesPref, resetCardNotesPrefForTests, setCardNotesPref, useCardNotesPref } from '../../src/ui/state/cardNotesPref';

// vi.hoisted and vi.mock run before the imports (Vitest hoists them): the double is in place when cardNotesPref loads
const repo = vi.hoisted(() => {
  const flags = new Map<string, string>();
  const rebuilt: (() => void)[] = [];
  return {
    flags,
    rebuilt,
    fail: false,
    readFlag: vi.fn(async (key: string) => {
      if (repo.fail) throw new Error('read failed');
      return flags.get(key);
    }),
    writeFlag: vi.fn(async (key: string, value: string) => {
      flags.set(key, value);
    }),
  };
});

vi.mock('@/ui/state/appStore', () => ({
  getRepository: () => ({ readFlag: repo.readFlag, writeFlag: repo.writeFlag }),
  onDatasetRebuilt: (fn: () => void) => {
    repo.rebuilt.push(fn);
  },
}));

const state = () => useCardNotesPref.getState();
/** A rebuild of the data set: the flag store is cleared, then the hooks run. */
const rebuild = () => {
  repo.flags.clear();
  for (const fn of repo.rebuilt) fn();
};

beforeEach(() => {
  repo.flags.clear();
  repo.fail = false;
  repo.readFlag.mockClear();
  repo.writeFlag.mockClear();
  resetCardNotesPrefForTests();
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>)[CARD_NOTES_SWITCH];
});

describe('cardNotesPref: the choice of the device in the flag store', () => {
  it('not read yet: off and not loaded (StoreBoot waits); absent flag = off', async () => {
    expect(state()).toEqual({ on: false, loaded: false });
    await loadCardNotesPref();
    expect(state()).toEqual({ on: false, loaded: true });
    expect(repo.readFlag).toHaveBeenCalledWith(CARD_NOTES_FLAG);
    expect(repo.writeFlag).not.toHaveBeenCalled();
  });

  it('a stored „1“ is on from the start; reading twice reads once', async () => {
    repo.flags.set(CARD_NOTES_FLAG, '1');
    await Promise.all([loadCardNotesPref(), loadCardNotesPref()]);
    expect(state()).toEqual({ on: true, loaded: true });
    expect(repo.readFlag).toHaveBeenCalledTimes(1);
  });

  it('switching writes at once (on „1“, off „0“) and wins over a read still running', async () => {
    repo.flags.set(CARD_NOTES_FLAG, '0');
    const read = loadCardNotesPref();
    setCardNotesPref(true);
    await read;
    expect(state()).toEqual({ on: true, loaded: true });
    expect(repo.flags.get(CARD_NOTES_FLAG)).toBe('1');
    setCardNotesPref(false);
    expect(state().on).toBe(false);
    expect(repo.flags.get(CARD_NOTES_FLAG)).toBe('0');
  });

  it('a rebuild of the data set writes the own choice of the device again (read or chosen)', async () => {
    repo.flags.set(CARD_NOTES_FLAG, '1');
    await loadCardNotesPref();
    rebuild();
    expect(repo.flags.get(CARD_NOTES_FLAG)).toBe('1');
    setCardNotesPref(false);
    rebuild();
    expect(repo.flags.get(CARD_NOTES_FLAG)).toBe('0');
  });

  it('nothing stored and nothing chosen: a rebuild writes nothing (absent stays the default)', async () => {
    await loadCardNotesPref();
    rebuild();
    expect(repo.flags.has(CARD_NOTES_FLAG)).toBe(false);
  });

  it('the test switch gives the start value instead of the flag and is never written; a choice in the app wins and is stored', async () => {
    repo.flags.set(CARD_NOTES_FLAG, '0');
    (globalThis as Record<string, unknown>)[CARD_NOTES_SWITCH] = true;
    await loadCardNotesPref();
    expect(state()).toEqual({ on: true, loaded: true });
    expect(repo.readFlag).not.toHaveBeenCalled();
    rebuild();
    expect(repo.flags.has(CARD_NOTES_FLAG), 'the switch is no choice of the device').toBe(false);
    setCardNotesPref(false);
    expect(repo.flags.get(CARD_NOTES_FLAG)).toBe('0');
  });

  it('a failed read: off, loaded (the start never fails for it)', async () => {
    repo.fail = true;
    await loadCardNotesPref();
    expect(state()).toEqual({ on: false, loaded: true });
  });
});
