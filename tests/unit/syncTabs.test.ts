// One tab syncs per origin (r13-sic2, P-SIC2-3): two tabs of the web app share device id, base and clock (IndexedDB) and the
// folder. Without a lock two runs at once write the same line numbers with different content – both versions then stand in the
// own log and every reader puts both into the quarantine (lines missing) – and both create the manifest of an empty folder (the
// folder in the browser has no atomic „only new“: two workspaces). With Web Locks (core/sync/tabLock.ts) the second tab neither
// reads nor writes; once the first one is closed, the next tab takes over. Two store instances over the same folder.

import { describe, expect, it, vi } from 'vitest';

import { runSync } from '../../src/core/sync/engine';
import { type LockManagerLike, OTHER_TAB_TEXT, tabLock } from '../../src/core/sync/tabLock';
import { MANIFEST_FILE } from '../../src/core/sync/transport';
import { encodeManifest, SYNC_FORMAT } from '../../src/core/sync/workspace';
import { fsaTransport } from '../../src/platform/sync/transport.web';
import { FakeDir } from '../fakes/fsaFolder';
import { at, column, item } from './syncSa0Device';
import { StoreDevice } from './syncStoreDevice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

/** navigator.locks of one origin: `tab()` is the view of one tab, `close(tab)` ends its locks (the tab was closed). */
class Origin {
  private readonly held = new Map<string, number>();
  private next = 0;
  tab(): { id: number; locks: LockManagerLike } {
    const id = ++this.next;
    return {
      id,
      locks: {
        request: async (name, _options, callback) => {
          if (this.held.has(name)) return callback(null);
          this.held.set(name, id);
          return callback({ name });
        },
      },
    };
  }
  close(tab: number): void {
    for (const [name, holder] of this.held) if (holder === tab) this.held.delete(name);
  }
}

const manifest = (id: string) => encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: id, createdAt: '2026-11-14T00:00:00.000Z', createdBy: 'dev-a', encryption: null });

/** A tab: the shared device (database and flags) and the run as syncStore makes it – the lock first, then manifest and run. */
function tabOf(origin: Origin, root: FakeDir, shared: { device: StoreDevice; created: string[] }, workspace: string, locked: boolean) {
  const { id, locks } = origin.tab();
  const holds = tabLock(locked ? locks : undefined, 'shoji-sync');
  const t = fsaTransport(root);
  return {
    id,
    /** This tab's own view of the data (its memory) – the edits it makes before they are synced. */
    device: new StoreDevice('dev-a', t),
    async run(now: number): Promise<'other-tab' | 'ran'> {
      if (!(await holds())) return 'other-tab';
      // the shared flags (one IndexedDB per origin)
      Object.assign(this.device, { baseRaw: shared.device.baseRaw, hlcFlag: shared.device.hlcFlag });
      if (await t.createFile(MANIFEST_FILE, manifest(workspace))) shared.created.push(workspace);
      await this.device.sync(now);
      Object.assign(shared.device, { baseRaw: this.device.baseRaw, hlcFlag: this.device.hlcFlag, data: this.device.data });
      return 'ran';
    },
  };
}

async function twoTabs(locked: boolean) {
  const origin = new Origin();
  const root = new FakeDir('iCloudDrive/Shoji');
  const shared = { device: new StoreDevice('dev-a', fsaTransport(root)), created: [] as string[] };
  const [t1, t2] = [tabOf(origin, root, shared, 'aaaaaaaa-0000-4000-8000-000000000001', locked), tabOf(origin, root, shared, 'bbbbbbbb-0000-4000-8000-000000000002', locked)];
  // each tab made an item of its own before the runs
  t1.device.edit((d) => ({ ...d, columns: [column], items: [item('vom-tab-1')] }));
  t2.device.edit((d) => ({ ...d, columns: [column], items: [item('vom-tab-2')] }));
  const first = await Promise.all([t1.run(at(1)), t2.run(at(1))]);
  return { origin, root, t1, t2, first, manifests: shared.created };
}

describe('P-SIC2-3: im Web gleicht je Ursprung nur ein Tab ab', () => {
  it('gleichzeitige Läufe zweier Tabs: einer läuft, der andere liest und schreibt nichts; nach dem Schließen übernimmt er – 0 fehlende Zeilen, kein zweites Manifest', async () => {
    const { origin, root, t1, t2, first, manifests } = await twoTabs(true);
    expect(first).toEqual(['ran', 'other-tab']);
    expect(OTHER_TAB_TEXT).toMatch(/anderen Tab/);
    expect(manifests).toEqual(['aaaaaaaa-0000-4000-8000-000000000001']);
    // the first tab is closed: the second takes over and sends its item (its view of the shared database)
    origin.close(t1.id);
    t2.device.edit((d) => ({ ...d, items: [...t1.device.data.items, ...d.items.filter((i) => i.id === 'vom-tab-2')] }));
    expect(await t2.run(at(2))).toBe('ran');
    const reader = await runSync(fsaTransport(root), { outbox: [] }, 'dev-r', () => at(3));
    expect(reader.quarantine).toEqual([]);
    expect(reader.data.items.map((i) => i.id).sort()).toEqual(['vom-tab-1', 'vom-tab-2']);
    expect(JSON.parse(root.fileAt(MANIFEST_FILE)!.text).workspaceId).toBe('aaaaaaaa-0000-4000-8000-000000000001');
  });

  it('Gegenprobe ohne Sperre: beide Tabs schreiben dieselbe Nummer (eine Zeile fehlt beim Lesen) und legen je ein Manifest an', async () => {
    const { root, first, manifests } = await twoTabs(false);
    expect(first).toEqual(['ran', 'ran']);
    const reader = await runSync(fsaTransport(root), { outbox: [] }, 'dev-r', () => at(3));
    expect(reader.data.items.map((i) => i.id).sort()).not.toEqual(['vom-tab-1', 'vom-tab-2']);
    expect(new Set(manifests).size).toBe(2);
  });

  it('ohne Web Locks (App, alter Browser) gleicht jeder Lauf ab; eine Sperre wird nach dem ersten Erfolg nicht mehr gefragt', async () => {
    expect(await tabLock(undefined, 'x')()).toBe(true);
    const origin = new Origin();
    const { locks } = origin.tab();
    let asked = 0;
    const counting: LockManagerLike = { request: (name, options, cb) => (asked++, locks.request(name, options, cb)) };
    const holds = tabLock(counting, 'shoji-sync');
    expect([await holds(), await holds(), await holds()]).toEqual([true, true, true]);
    expect(asked).toBe(1);
  });
});
