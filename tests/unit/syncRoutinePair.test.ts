// r13-w6 (W6 requirement 3; rough criteria b and c): a routine on two devices over the HTTP transport and a storage double, like
// syncHttp.test.ts – encrypted (AES-GCM), each device with its own transport, its own clock, an outbox from diffToOps and the
// store's step after a sync (ensureRecurringWeeks = planAll, never an undo entry). The actions are the core's own: newSeriesPlan
// (create), toggleDay (check), skipEntry (skip and take back), editSeries „Ab hier“, pauseRows, deleteOnlyEntry („Nur diese
// Woche“). Checked: A creates, B joins and has it all; both check the same day offline → one entry; A skips, B takes back → the
// younger change wins (also offline at the same time, both ways), the entry stays; both create the next week → no duplicate;
// A changes „Ab hier“, B checks a later day → the check stays and the numbers are those of one device doing both; A pauses →
// B sees the gap, nothing comes back; a device with an older schema version writes nothing (schema gate) and sends its check
// once it is updated. After every case both devices hold the same data (canonically), at most one week item per series and
// original week and one day entry per key (G2 no. 1).

import { describe, expect, it } from 'vitest';

import type { Id, IsoDate, Item, Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { dayEntryId, originWeekOf, weekItemId } from '../../src/core/recurrence/ids';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { newSeriesPlan } from '../../src/core/recurrence/templates';
import { toggleDay } from '../../src/core/recurrence/toggleDay';
import { isEmptyPlan, planAll, type Series, type WeekPlan } from '../../src/core/recurrence/weekPlan';
import { weekView } from '../../src/core/recurrence/weekView';
import { editSeries } from '../../src/core/recurrence/editSeries';
import { deleteOnlyEntry, pauseRows, pauseStateOf, skipEntry } from '../../src/core/recurrence/exceptions';
import { occurrences } from '../../src/core/recurrence/pattern';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { canonicalJson } from '../../src/core/sync/canonical';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync } from '../../src/core/sync/engine';
import { type FileStore, type ReadResult, type RemoteEntry, storeError, type WriteCondition } from '../../src/core/sync/fileStore';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, SYNC_SCHEMA_VERSION, type SyncData } from '../../src/core/sync/schema';
import type { SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { deviceFilePath, encodeDeviceFile, readSchemaGate, SYNC_FORMAT, SYNC_FORMAT_VERSION, type SyncManifest } from '../../src/core/sync/workspace';
import { webCryptoPort } from './webCryptoPort';

const WORKSPACE = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const SID = 'r-dehnen';
/** Wall time of day `n` after Monday 2026-10-26 (KW 44) at `h` o'clock (UTC is enough: the HLC only needs an order). */
const at = (n: number, h = 8, m = 0) => Date.UTC(2026, 9, 26 + n, h, m);
const dateOf = (n: number): IsoDate => new Date(at(n)).toISOString().slice(0, 10);

/** Storage double: versions, conditional writes – the parts of a remote file store the transport uses. */
class MemoryStore implements FileStore {
  readonly label = 'Testspeicher';
  readonly files = new Map<string, { text: string; version: string }>();
  private v = 0;

  async list(dir: string): Promise<RemoteEntry[]> {
    const prefix = dir ? `${dir}/` : '';
    const out = new Map<string, RemoteEntry>();
    for (const [path, f] of this.files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) out.set(rest, { name: rest, version: f.version, size: f.text.length });
      else out.set(`${rest.slice(0, slash)}/`, { name: `${rest.slice(0, slash)}/`, version: '', size: 0 });
    }
    return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  async read(path: string, knownVersion?: string): Promise<ReadResult> {
    const f = this.files.get(path);
    if (!f) return { kind: 'missing' };
    if (knownVersion && knownVersion === f.version) return { kind: 'unchanged' };
    return { kind: 'file', text: f.text, version: f.version };
  }

  async write(path: string, text: string, c: WriteCondition): Promise<{ version: string }> {
    const f = this.files.get(path);
    if ('ifNew' in c && f) throw storeError('conflict', this.label);
    if ('ifVersion' in c && f?.version !== c.ifVersion) throw storeError('conflict', this.label);
    const version = `v${++this.v}`;
    this.files.set(path, { text, version });
    return { version };
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }
}

/** The store as one device sees it: every write and removal counted (the schema gate's „0 Schreibzugriffe“). */
function counted(store: FileStore, writes: string[]): FileStore {
  return {
    label: store.label,
    list: (dir) => store.list(dir),
    read: (path, known) => store.read(path, known),
    write: (path, text, c) => {
      writes.push(path);
      return store.write(path, text, c);
    },
    remove: (path, version) => {
      writes.push(`-${path}`);
      return store.remove(path, version);
    },
  };
}

function clean<T extends object>(o: T): T {
  const out = {} as T;
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

const seriesOf = (d: SyncData, seriesId = SID): Series => ({ seriesId, sections: d.recurrences.filter((r) => r.seriesId === seriesId), days: d.recurrenceDays.filter((e) => e.seriesId === seriesId) });
const allSeries = (d: SyncData): Series[] => [...new Set(d.recurrences.map((r) => r.seriesId))].sort().map((id) => seriesOf(d, id));

function putSections(d: SyncData, rows: readonly Recurrence[], remove: readonly Id[] = []): SyncData {
  const ids = new Set([...rows.map((r) => r.id), ...remove]);
  return { ...d, recurrences: [...d.recurrences.filter((r) => !ids.has(r.id)), ...rows] };
}

function putDays(d: SyncData, rows: readonly RecurrenceDay[]): SyncData {
  const ids = new Set(rows.map((r) => r.id));
  return { ...d, recurrenceDays: [...d.recurrenceDays.filter((r) => !ids.has(r.id)), ...rows] };
}

function patchItem(d: SyncData, id: Id, after: Partial<Item>): SyncData {
  return { ...d, items: d.items.map((i) => (i.id === id ? clean({ ...i, ...after }) : i)) };
}

function applyPlan(d: SyncData, plan: WeekPlan): SyncData {
  const gone = new Set(plan.deleteItemIds);
  const after = new Map(plan.itemPatches.map((p) => [p.itemId, p.after] as const));
  const items = d.items.filter((i) => !gone.has(i.id)).map((i) => (after.has(i.id) ? clean({ ...i, ...after.get(i.id) }) : i));
  return { ...d, items: [...items, ...plan.items] };
}

/** A device: its data, its clock, an outbox from diffToOps, the engine over its own HTTP transport. */
class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  readonly writes: string[] = [];
  readonly transport: SyncTransport;
  today: IsoDate = dateOf(0);

  constructor(
    readonly id: string,
    store: FileStore,
    readonly cipher: CipherPort,
  ) {
    this.transport = httpTransport(counted(store, this.writes));
  }

  /** One local action at wall time `t` (the store's applyAction: data, then ops in the outbox). */
  change(t: number, fn: (d: SyncData) => SyncData): void {
    const next = fn(structuredClone(this.data));
    this.hlc = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), t));
    this.outbox.push(...diffToOps(this.data, next, this.hlc, this.id));
    this.data = next;
  }

  /** ensureRecurringWeeks: the week items of all series for today (no undo entry; returns the plan). */
  planWeeks(t: number): WeekPlan {
    const plan = planAll(allSeries(this.data), this.data.items, this.today, { now: t });
    if (!isEmptyPlan(plan)) this.change(t, (d) => applyPlan(d, plan));
    return plan;
  }

  /** A sync run, then the week items like the store after every sync. `readOnly`: the schema gate. */
  async sync(t: number, readOnly = false) {
    const r = await runSync(this.transport, { hlc: this.hlc, outbox: this.outbox }, this.id, () => t, { cipher: this.cipher, readOnly });
    this.outbox = this.outbox.slice(r.consumed);
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    this.data = r.data;
    expect(r.quarantine).toEqual([]);
    this.planWeeks(t);
    return r;
  }

  /** „Haken heute“ / „Nachtragen“ of `date` (toggleDay: day entry and mirror in one action). */
  check(t: number, date: IsoDate): void {
    this.change(t, (d) => {
      const toggle = toggleDay(seriesOf(d), d.items, date, this.today, t);
      if (!toggle) throw new Error(`${this.id}: ${date} cannot be checked`);
      const next = putDays(d, [toggle.entry.after]);
      return toggle.mirror ? patchItem(next, toggle.mirror.itemId, toggle.mirror.after) : next;
    });
  }

  /** „Diesen Tag auslassen“ / „Auslassen zurücknehmen“. */
  skip(t: number, key: string, skipped: boolean): void {
    this.change(t, (d) => {
      const edit = skipEntry(seriesOf(d), key, skipped, t);
      return edit ? putDays(d, [edit.after]) : d;
    });
  }
}

async function pair(): Promise<{ store: MemoryStore; A: Device; B: Device }> {
  const store = new MemoryStore();
  const key: WorkspaceKey = { keyId: '0123456789abcdef', key: globalThis.crypto.getRandomValues(new Uint8Array(32)) };
  const cipher = createCipher(webCryptoPort(), WORKSPACE, key);
  const A = new Device('dev-a', store, cipher);
  const B = new Device('dev-b', store, cipher);
  // A: an item „Dehnen“ Monday 07:00 becomes a daily routine (W3: the item is the week item of its week), its weeks follow
  const t0 = at(0, 7);
  A.change(t0, (d) => {
    const base: Item = { id: SID, title: 'Dehnen', columnId: 'c1', week: '2026-W44', date: dateOf(0), start: '07:00', end: '07:30', sortKey: 'a0', createdAt: t0, updatedAt: t0 };
    const made = newSeriesPlan(base, { unit: 'day', every: 1, from: dateOf(0) }, { now: t0, counts: true });
    const column = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: t0, updatedAt: t0 };
    return { ...d, columns: [column], items: [clean({ ...base, ...made.itemAfter })], recurrences: [made.section] };
  });
  A.planWeeks(t0);
  A.check(at(0, 7, 30), dateOf(0));
  await A.sync(at(0, 8));
  await B.sync(at(0, 9)); // B joins
  return { store, A, B };
}

/** Records that differ between two data sets, readable in a failure („items r-dehnen~2026-W45: A {…} B {…}“). */
function differences(a: SyncData, b: SyncData): string[] {
  const out: string[] = [];
  for (const key of Object.keys(a) as (keyof SyncData)[]) {
    const la = a[key];
    const lb = b[key];
    if (!Array.isArray(la) || !Array.isArray(lb)) {
      if (canonicalJson(la) !== canonicalJson(lb)) out.push(`${key}: A ${canonicalJson(la)} B ${canonicalJson(lb)}`);
      continue;
    }
    const idOf = (r: unknown) => (r as { id?: string }).id ?? canonicalJson(r);
    const mb = new Map((lb as unknown[]).map((r) => [idOf(r), canonicalJson(r)] as const));
    const ma = new Map((la as unknown[]).map((r) => [idOf(r), canonicalJson(r)] as const));
    for (const id of new Set([...ma.keys(), ...mb.keys()])) if (ma.get(id) !== mb.get(id)) out.push(`${key} ${id}: A ${ma.get(id)} B ${mb.get(id)}`);
  }
  return out;
}

/** Both devices end with the same data, without duplicates (G2 no. 1); a further run changes nothing. */
async function converged(A: Device, B: Device, t: number): Promise<void> {
  // rounds until neither device has anything left to send (a sync's own week planning can add a change, like in the app)
  let k = 0;
  do {
    await A.sync(t + k * 2000);
    await B.sync(t + k * 2000 + 1000);
    k++;
  } while ((A.outbox.length > 0 || B.outbox.length > 0) && k < 4);
  await A.sync(t + k * 2000);
  expect(A.outbox.concat(B.outbox)).toEqual([]);
  expect(differences(A.data, B.data)).toEqual([]);
  expect(canonicalJson(B.data)).toBe(canonicalJson(A.data));
  for (const dev of [A, B]) {
    const start = dev.data.recurrences.find((r) => r.id === SID)?.from;
    const weeks = dev.data.items.filter((i) => i.recurrenceId === SID).map((i) => originWeekOf(i, SID, start));
    expect(new Set(weeks).size, `${dev.id}: one week item per original week`).toBe(weeks.length);
    const keys = dev.data.recurrenceDays.filter((e) => e.seriesId === SID).map((e) => e.key);
    expect(new Set(keys).size, `${dev.id}: one day entry per key`).toBe(keys.length);
    expect(isEmptyPlan(planAll(allSeries(dev.data), dev.data.items, dev.today, { now: t + 3000 })), `${dev.id}: nothing to create or remove`).toBe(true);
  }
}

const entryOf = (d: SyncData, key: string) => d.recurrenceDays.filter((e) => e.id === dayEntryId(SID, key));

describe('r13-w6 Routine auf zwei Geräten (httpTransport, Speicher-Doppel, AES-GCM)', () => {
  it('A legt eine Routine an, B tritt bei: Regel, Wochen-Kasterl und Haken kommen an', async () => {
    const { A, B } = await pair();
    expect(B.data.recurrences.map((r) => r.id)).toEqual([SID]);
    expect(B.data.items.filter((i) => i.recurrenceId === SID).map((i) => i.id).sort()).toEqual(
      [SID, ...['W45', 'W46', 'W47', 'W48', 'W49', 'W50', 'W51', 'W52'].map((w) => weekItemId(SID, `2026-${w}`))].sort(),
    );
    expect(entryOf(B.data, dateOf(0))[0]?.doneAt).toBe(at(0, 7, 30));
    expect(B.outbox).toEqual([]); // B creates nothing of its own: the same ids
    await converged(A, B, at(0, 10));
  });

  it('beide haken offline denselben Tag ab → ein Eintrag, Haken auf beiden', async () => {
    const { A, B } = await pair();
    A.today = B.today = dateOf(1);
    A.check(at(1, 7), dateOf(1));
    B.check(at(1, 7, 5), dateOf(1));
    await converged(A, B, at(1, 9));
    for (const dev of [A, B]) {
      expect(entryOf(dev.data, dateOf(1))).toHaveLength(1);
      expect(entryOf(dev.data, dateOf(1))[0].doneAt).toBe(at(1, 7, 5)); // the younger of the two
      const { sections, days } = seriesOf(dev.data);
      const view = weekView(sections, days, dev.data.items, '2026-W44', dev.today);
      expect(view.dots.filter((p) => p.state === 'done').map((p) => p.date)).toEqual([dateOf(0), dateOf(1)]);
    }
  });

  it('A lässt aus, B nimmt zurück → die jüngere Änderung gilt; auch gleichzeitig offline, in beide Richtungen; der Eintrag bleibt', async () => {
    const { A, B } = await pair();
    const fri = dateOf(4);
    A.skip(at(1, 8), fri, true);
    await converged(A, B, at(1, 9));
    expect(entryOf(B.data, fri)[0].skipped).toBe(true);
    B.skip(at(1, 12), fri, false);
    A.today = dateOf(1);
    A.check(at(1, 12, 30), dateOf(1)); // something else on A meanwhile
    await converged(A, B, at(1, 13));
    for (const dev of [A, B]) {
      expect(entryOf(dev.data, fri)).toHaveLength(1); // taking back keeps the entry (G2 no. 2): nothing comes back
      expect(entryOf(dev.data, fri)[0].skipped).toBeUndefined();
    }
    // offline at the same time: B's take-back is younger than A's skip → not skipped
    const sat = dateOf(5);
    B.skip(at(2, 8), sat, true);
    A.skip(at(2, 9), sat, true);
    B.skip(at(2, 10), sat, false);
    await converged(A, B, at(2, 11));
    expect(entryOf(A.data, sat)[0].skipped).toBeUndefined();
    // … and A's skip younger than B's take-back → skipped
    const sun = dateOf(6);
    B.skip(at(2, 12), sun, true);
    B.skip(at(2, 13), sun, false);
    A.skip(at(2, 14), sun, true);
    await converged(A, B, at(2, 15));
    expect(entryOf(A.data, sun)[0].skipped).toBe(true);
    expect(occurrences(seriesOf(A.data).sections, dateOf(4), dateOf(6)).map((o) => o.date)).toEqual([dateOf(4), dateOf(5), dateOf(6)]);
  });

  it('beide erzeugen Wochen → keine Dublette', async () => {
    const { A, B } = await pair();
    // the week changes on both devices while they are offline: each creates the new last week of the window itself
    A.today = B.today = dateOf(7); // Monday of KW 45
    const planA = A.planWeeks(at(7, 6));
    const planB = B.planWeeks(at(7, 6, 30));
    expect(planA.items.map((i) => i.id)).toEqual([weekItemId(SID, '2026-W53')]);
    expect(planB.items.map((i) => i.id)).toEqual([weekItemId(SID, '2026-W53')]);
    await converged(A, B, at(7, 8));
    for (const dev of [A, B]) expect(dev.data.items.filter((i) => i.recurrenceId === SID && i.week === '2026-W53')).toHaveLength(1);
  });

  it('A ändert „Ab hier“, B hakt einen späteren Tag ab → der Haken bleibt, die Serie stimmt', async () => {
    const { A, B } = await pair();
    for (let n = 1; n <= 7; n++) {
      A.today = dateOf(n);
      A.check(at(n, 7), dateOf(n));
    }
    await converged(A, B, at(7, 9));
    const base = structuredClone(A.data);
    // Tuesday KW 45: A changes the rule from today: working days only, at 06:30 (one undo entry in the app; here one change)
    A.today = dateOf(8);
    const edit = { change: { unit: 'week' as const, every: 1, weekdays: [1, 2, 3, 4, 5] as Recurrence['weekdays'], start: '06:30', end: '07:00' } };
    A.change(at(8, 7), (d) => {
      const r = editSeries(seriesOf(d).sections, 'fromHere', dateOf(8), edit, at(8, 7))!;
      return putSections(d, r.put, r.remove);
    });
    A.planWeeks(at(8, 7));
    A.check(at(8, 7, 10), dateOf(8));
    // Wednesday: B, offline since Monday, checks Tuesday and Wednesday under the old rule
    B.today = dateOf(9);
    B.check(at(9, 7), dateOf(8));
    B.check(at(9, 7, 5), dateOf(9));
    A.today = dateOf(9);
    await converged(A, B, at(9, 9));
    for (const dev of [A, B]) {
      expect(entryOf(dev.data, dateOf(9))[0].doneAt).toBe(at(9, 7, 5));
      expect(dev.data.recurrences.map((r) => r.id).sort()).toEqual([SID, `${SID}~${dateOf(8)}`]);
    }
    // the numbers are those of ONE device doing both in order
    const one = new Device('dev-c', new MemoryStore(), A.cipher);
    one.data = base;
    one.today = dateOf(8);
    one.change(at(8, 7), (d) => {
      const r = editSeries(seriesOf(d).sections, 'fromHere', dateOf(8), edit, at(8, 7))!;
      return putSections(d, r.put, r.remove);
    });
    one.check(at(8, 7, 10), dateOf(8));
    one.today = dateOf(9);
    one.check(at(9, 7, 5), dateOf(9));
    const stats = (dev: Device) => seriesStats(seriesOf(dev.data).sections, seriesOf(dev.data).days, dev.data.items, dateOf(9));
    expect(stats(A)).toEqual(stats(one));
    expect(stats(B)).toEqual(stats(one));
    expect(stats(A).streak).toBeGreaterThanOrEqual(1);
  });

  it('A pausiert → B sieht die Lücke; „Nur diese Woche“ taucht bei B nicht wieder auf', async () => {
    const { A, B } = await pair();
    A.today = B.today = dateOf(10); // Thursday KW 45
    // A pauses until Sunday of KW 46: KW 46 has nothing due, its untouched week item goes
    A.change(at(10, 7), (d) => {
      const r = pauseRows(seriesOf(d).sections, dateOf(10), dateOf(20), at(10, 7));
      if ('error' in r) throw new Error(r.error);
      return putSections(d, r.put);
    });
    A.planWeeks(at(10, 7));
    // and deletes KW 47 „Nur diese Woche“ (the week skipped as a whole, its item removed)
    A.change(at(10, 8), (d) => {
      const item = d.items.find((i) => i.id === weekItemId(SID, '2026-W47'))!;
      const e = deleteOnlyEntry(seriesOf(d), item, at(10, 8))!;
      return { ...putDays(d, [e.after]), items: d.items.filter((i) => i.id !== item.id) };
    });
    await converged(A, B, at(10, 9));
    expect(pauseStateOf(seriesOf(B.data).sections, dateOf(10))).toEqual({ paused: true, until: dateOf(20), running: false });
    expect(occurrences(seriesOf(B.data).sections, dateOf(10), dateOf(20))).toEqual([]);
    expect(occurrences(seriesOf(B.data).sections, dateOf(21), dateOf(21)).map((o) => o.date)).toEqual([dateOf(21)]);
    const weeks = B.data.items.filter((i) => i.recurrenceId === SID).map((i) => i.week);
    expect(weeks).not.toContain('2026-W46');
    expect(weeks).not.toContain('2026-W47');
    // a week later on B: the window moves on, nothing of the pause or the deleted week comes back
    B.today = dateOf(14);
    B.planWeeks(at(14, 6));
    await converged(A, B, at(14, 9));
    expect(B.data.items.filter((i) => i.recurrenceId === SID).map((i) => i.week)).not.toEqual(expect.arrayContaining(['2026-W46']));
    expect(B.data.items.some((i) => i.id === weekItemId(SID, '2026-W47'))).toBe(false);
  });

  it('ein Gerät mit älterer Schemaversion schreibt nichts (Schema-Tor); nach dem Update geht sein Haken hoch', async () => {
    const { store, A, B } = await pair();
    // A runs a newer version: its device file names a higher schema version
    const manifest: SyncManifest = { format: SYNC_FORMAT, formatVersion: SYNC_FORMAT_VERSION, workspaceId: WORKSPACE, createdAt: new Date(at(0)).toISOString(), createdBy: 'dev-a', encryption: null };
    const newer = { deviceId: 'dev-a', name: 'PC', platform: 'web', appVersion: '2.0.0', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: new Date(at(1)).toISOString() };
    await store.write(deviceFilePath('dev-a'), encodeDeviceFile(newer), { overwrite: true });
    const gate = await readSchemaGate(B.transport, manifest);
    expect(gate.readOnly).toBe(true);
    // B (the older one) checks Tuesday and syncs read-only: nothing written, its check stays local and held back
    B.today = A.today = dateOf(1);
    B.check(at(1, 7), dateOf(1));
    const before = B.writes.length;
    const r = await B.sync(at(1, 8), gate.readOnly);
    expect(B.writes.length - before).toBe(0);
    expect(r.heldBack).toBeGreaterThan(0);
    expect(entryOf(B.data, dateOf(1))[0].doneAt).toBe(at(1, 7)); // B still sees its own check
    await A.sync(at(1, 9));
    expect(entryOf(A.data, dateOf(1))).toEqual([]); // nothing of B arrived
    // B is updated (the gate opens): the held-back check goes up, A gets it
    await store.remove(deviceFilePath('dev-a'));
    expect((await readSchemaGate(B.transport, manifest)).readOnly).toBe(false);
    await converged(A, B, at(1, 10));
    expect(entryOf(A.data, dateOf(1))[0].doneAt).toBe(at(1, 7));
  });
});
