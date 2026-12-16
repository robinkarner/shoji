// Dokument-Konflikte ohne Verlust (r13-s1b Anforderung 1 und 6): Text-Ops tragen `base` (die Textfassung, von der aus geschrieben
// wurde) und `author`; gleichzeitige Fassungen ergeben auf allen Geräten denselben Text – die jüngste, darunter die anderen als
// Konfliktkopie im Format des Editors. Geprüft: Regeln einzeln (gleichzeitig, nacheinander, drei und mehr, spätere Änderung,
// Ops ohne base wie bisher, alte Quelle taucht wieder auf), Snapshot Format 2 (und 1 lesbar), Prüfung der Ops, Eigenschaften
// des Verbands (Reihenfolge, Duplikate, Teil-Logs, Snapshots) und eine Simulation dreier Geräte über MemoryTransport mit
// AES-GCM, Teil-Sicht auf fremde Logs, veralteten Snapshots und Verdichtung, dazu Elemente, die zwischen Spalten wandern, und
// eine Spalte, die gelöscht und neu angelegt wird (Auffangspalte, Anforderung 2): gleicher Endstand, kein Text und kein
// Element geht verloren.

import { describe, expect, it } from 'vitest';

import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import type { Column, Document, Item } from '../../src/core/domain/types';
import { createCipher } from '../../src/core/sync/aesGcm';
import { canonicalJson } from '../../src/core/sync/canonical';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync } from '../../src/core/sync/engine';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine, parseLogLine } from '../../src/core/sync/logCodec';
import { materialize } from '../../src/core/sync/materialize';
import { applyLine, createSyncState, joinInto, mergeLines, type SyncState, textIdentityOf } from '../../src/core/sync/merge';
import { checkOp, diffToOps, nextTextBases, putOps, withTextBases } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { encodeSnapshot, parseSnapshot } from '../../src/core/sync/snapshot';
import { sha256Hex } from '../../src/core/sync/sha256';
import { conflictCopyLabel, decodeTextState, isSeq, TEXT_AUTHOR_MAX } from '../../src/core/sync/text';
import { logFileName, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import type { LogLine, SyncOp } from '../../src/core/sync/types';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 9, 26, 10, 0, 0);
const A = 'dev-a';
const B = 'dev-b';
const C = 'dev-c';
const COPY = '**Konfliktkopie**';

const hlc = (device: string, wall: number, counter = 0) => packHlc({ wall, counter, node: device });
const doc = (id: string, markdown: string, updatedAt = T): Document => ({ id, title: 'Notiz', markdown, kind: 'document', createdAt: T, updatedAt });

const seqs = new Map<string, number>();
function nextSeq(device: string): number {
  const seq = (seqs.get(device) ?? 0) + 1;
  seqs.set(device, seq);
  return seq;
}

/** Text-Op als Zeile: put (Anlegen) oder patch; mit base (neues Gerät) oder ohne (älteres Gerät). */
function textLine(device: string, wall: number, markdown: string, opts: { base?: string[]; author?: string; id?: string; put?: boolean; counter?: number } = {}): LogLine {
  const h = hlc(device, wall, opts.counter ?? 0);
  const id = opts.id ?? 'd1';
  const op: SyncOp = opts.put
    ? putOps('document', [doc(id, markdown, wall)], h, device)[0]
    : { hlc: h, deviceId: device, entity: 'document', id, kind: 'patch', fields: { markdown, updatedAt: wall } };
  if (opts.base) op.base = opts.base;
  if (opts.author) op.author = opts.author;
  return createLogLine(op, nextSeq(device));
}

const docsOf = (state: SyncState) => materialize(state).data.documents;
const textOf = (lines: readonly LogLine[], id = 'd1') => docsOf(mergeLines(undefined, lines)).find((d) => d.id === id)?.markdown;

/** Zeilen GENAU in dieser Reihenfolge anwenden (ohne resolveLines). */
const direct = (lines: readonly LogLine[]) => canonicalJson(materialize(mergeLines(undefined, lines)));

function snapshotRoundTrip(state: SyncState, device = A): SyncState {
  const parsed = parseSnapshot(encodeSnapshot(state, device, hlc(device, T + 10_000_000)), `${device}.json`);
  if (!parsed.ok) throw new Error(parsed.entry.message);
  return parsed.snapshot.state;
}

describe('Text-Fassungen: Regeln', () => {
  it('gleichzeitig: jüngste Fassung oben, die ältere als Konfliktkopie (Format des Editors, Gerätename, Zeit in UTC) – in jeder Reihenfolge', () => {
    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true, base: [], author: 'iPad' });
    const a1 = textLine(A, T + 60_000, 'Basis\nvon A', { base: [put.hlc], author: 'iPad' });
    const b1 = textLine(B, T + 120_000, 'Basis\nvon B', { base: [put.hlc], author: 'Chrome · Windows' });
    const expected = appendConflictCopy('Basis\nvon B', 'Basis\nvon A', 'iPad, 2026-10-26 10:01 UTC');
    expect(textOf([put, a1, b1])).toBe(expected);
    expect(textOf([b1, put, a1])).toBe(expected);
    // Anlegen noch nicht da (Log fehlt): das Dokument wartet, die Fassungen sind schon gemerkt
    const early = mergeLines(undefined, [a1, b1]);
    expect(docsOf(early)).toEqual([]);
    applyLine(early, put);
    expect(docsOf(early)[0].markdown).toBe(expected);
    expect(conflictCopyLabel({ hlc: hlc(B, T), author: '' })).toBe('Gerät dev-b, 2026-10-26 10:00 UTC');
  });

  it('nacheinander (die Basis gesehen): keine Kopie – auch über mehrere Geräte und mit veralteter Quelle', () => {
    seqs.clear();
    const put = textLine(A, T, 'v0', { put: true, base: [] });
    const a1 = textLine(A, T + 10, 'v1', { base: [put.hlc] });
    const b1 = textLine(B, T + 20, 'v2', { base: [a1.hlc] });
    const c1 = textLine(C, T + 30, 'v3', { base: [b1.hlc] });
    expect(textOf([c1, a1, put, b1])).toBe('v3');
    // veralteter Snapshot (kennt nur a1) + neuer Stand ohne die Zeilen dazwischen (verdichtet): a1 bleibt gesehen
    const old = snapshotRoundTrip(mergeLines(undefined, [put, a1]));
    const fresh = snapshotRoundTrip(mergeLines(undefined, [put, a1, b1, c1]), C);
    const joined = createSyncState();
    joinInto(joined, old);
    joinInto(joined, fresh);
    expect(docsOf(joined)[0].markdown).toBe('v3');
    expect(joined.tables.document.get('d1')?.text?.versions.map((v) => v.hlc)).toEqual([c1.hlc]);
  });

  it('drei und mehr gleichzeitige Fassungen: alle als Kopien, jüngste zuerst; gleicher Text erscheint nur einmal', () => {
    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true, base: [] });
    const a1 = textLine(A, T + 10, 'A', { base: [put.hlc], author: 'Mac' });
    const b1 = textLine(B, T + 20, 'B', { base: [put.hlc], author: 'iPhone' });
    const c1 = textLine(C, T + 30, 'C', { base: [put.hlc], author: 'iPad' });
    const d1 = textLine('dev-d', T + 25, 'B', { base: [put.hlc], author: 'Android' });
    const text = textOf([d1, c1, b1, a1, put])!;
    expect(text).toBe(appendConflictCopy(appendConflictCopy('C', 'B', 'Android, 2026-10-26 10:00 UTC'), 'A', 'Mac, 2026-10-26 10:00 UTC'));
    expect(text.split(COPY).length - 1).toBe(2);
  });

  it('eine spätere Änderung baut auf dem Ergebnis auf (base = alle Köpfe): die Kopie hängt nicht noch einmal an', () => {
    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true, base: [] });
    const a1 = textLine(A, T + 10, 'von A', { base: [put.hlc] });
    const b1 = textLine(B, T + 20, 'von B', { base: [put.hlc] });
    const state = mergeLines(undefined, [put, a1, b1]);
    const shown = docsOf(state)[0].markdown;
    expect(shown).toContain(COPY);
    const identity = textIdentityOf(state, 'd1')!;
    expect(identity).toEqual([a1.hlc, b1.hlc]);
    const later = textLine(A, T + 30, `${shown}\nweiter`, { base: identity });
    expect(textOf([put, a1, b1, later])).toBe(`${shown}\nweiter`);
    expect(textOf([later, b1, put, a1])).toBe(`${shown}\nweiter`);
  });

  it('Ops ohne base (älteres Gerät) wie bisher: die jüngste gewinnt ohne Kopie, sie deckt Älteres, Jüngeres deckt sie', () => {
    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true });
    const a1 = textLine(A, T + 10, 'von A', { base: [put.hlc] });
    const b1 = textLine(B, T + 20, 'von B, alt'); // ohne base
    expect(textOf([put, a1, b1])).toBe('von B, alt');
    expect(textOf([b1, a1, put])).toBe('von B, alt');
    const a2 = textLine(A, T + 30, 'von A, neu', { base: [a1.hlc] });
    expect(textOf([put, a1, b1, a2])).toBe('von A, neu');
    expect(textOf([a2, b1, a1, put])).toBe('von A, neu');
    // nur Ops ohne base: reines Last-Writer-Wins wie vor r13-s1b
    const c1 = textLine(C, T + 40, 'von C');
    expect(textOf([put, c1, b1])).toBe('von C');
  });

  it('Snapshot Format 2 trägt die Fassungen (Text des Registers nicht doppelt); Format 1 bleibt lesbar; Kaputtes wird abgewiesen', () => {
    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true, base: [] });
    const a1 = textLine(A, T + 10, 'von A', { base: [put.hlc] });
    const b1 = textLine(B, T + 20, 'von B', { base: [put.hlc] });
    const state = mergeLines(undefined, [put, a1, b1]);
    const text = encodeSnapshot(state, A, hlc(A, T + 100));
    expect(JSON.parse(text).v).toBe(2);
    expect(text.split('"von B"').length - 1).toBe(1); // nur im Register
    expect(docsOf(snapshotRoundTrip(state))).toEqual(docsOf(state));

    // Format 1 (vor r13-s1b): Zeilen mit drei Elementen
    const body = JSON.parse(encodeSnapshot(mergeLines(undefined, [textLine(B, T + 30, 'alt', { id: 'd2', put: true })]), B, hlc(B, T + 100)));
    delete body.sha256;
    body.v = 1;
    body.tables.document = body.tables.document.map((row: unknown[]) => row.slice(0, 3));
    const v1 = canonicalJson({ ...body, sha256: sha256Hex(canonicalJson(body)) });
    const parsed = parseSnapshot(v1, 'b.json');
    expect(parsed.ok && docsOf(parsed.snapshot.state)[0].markdown).toBe('alt');

    // eine Fassung mit ungültigem base → der ganze Snapshot in die Quarantäne
    const broken = JSON.parse(text);
    delete broken.sha256;
    broken.tables.document[0][3][0][0][3] = ['kein-hlc'];
    const rejected = parseSnapshot(canonicalJson({ ...broken, sha256: sha256Hex(canonicalJson(broken)) }), 'a.json');
    expect(rejected.ok).toBe(false);
  });

  it('Prüfung der Ops: base und author nur an Textänderungen eines Dokuments, base älter als die Op, author ohne Steuerzeichen', () => {
    const h = hlc(A, T + 100);
    const ok: SyncOp = { hlc: h, deviceId: A, entity: 'document', id: 'd1', kind: 'patch', fields: { markdown: 'x', updatedAt: T }, base: [hlc(B, T)], author: 'iPad' };
    expect(checkOp(ok)).toBeUndefined();
    expect(checkOp({ ...ok, base: [] })).toBeUndefined();
    expect(checkOp({ ...ok, base: [hlc(B, T + 200)] })?.reason).toBe('FIELD_INVALID'); // aus der Zukunft der Op
    expect(checkOp({ ...ok, base: [hlc(B, T), hlc(B, T)] })?.reason).toBe('FIELD_INVALID');
    expect(checkOp({ ...ok, base: ['x'] })?.reason).toBe('FIELD_INVALID');
    expect(checkOp({ ...ok, author: 'a\nb' })?.reason).toBe('FIELD_INVALID');
    expect(checkOp({ ...ok, author: 'x'.repeat(TEXT_AUTHOR_MAX + 1) })?.reason).toBe('FIELD_INVALID');
    expect(checkOp({ ...ok, fields: { title: 'T', updatedAt: T } })?.reason).toBe('SHAPE');
    expect(checkOp({ ...ok, entity: 'item', id: 'i1', fields: { title: 'T', updatedAt: T } })?.reason).toBe('SHAPE');
    const { base: _b, ...withoutBase } = ok;
    expect(checkOp(withoutBase)?.reason).toBe('FIELD_INVALID'); // author nur mit base
    expect(checkOp({ hlc: h, deviceId: A, entity: 'document', id: 'd1', kind: 'del', base: [] })?.reason).toBe('SHAPE');
    // Zeile mit base/author: Prüfsumme deckt beide, die Zeile liest sich verlustfrei
    const line = createLogLine(ok, 1);
    const read = parseLogLine(JSON.stringify(line));
    expect(read).toEqual({ ok: true, line });
    expect(parseLogLine(JSON.stringify({ ...line, author: 'Fremd' })).ok).toBe(false); // HASH
  });

  it('withTextBases / nextTextBases: Basis nur an Textänderungen, nie jünger als die Op; Dokumente mit eigenem Text behalten ihre Fassung dazu', () => {
    const fresh = hlc(A, T + 50);
    const ops = diffToOps(
      { ...emptySyncData(), documents: [doc('d1', 'alt'), doc('d2', 'gleich')] },
      { ...emptySyncData(), documents: [doc('d1', 'neu', T + 5), { ...doc('d2', 'gleich', T + 5), title: 'Neu' }, doc('d3', 'frisch')] },
      fresh,
      A,
    );
    const based = withTextBases(ops, (id) => (id === 'd1' ? [hlc(B, T), hlc(C, T + 60)] : id === 'd3' ? [] : undefined), '  iPad\tPro  ');
    const byId = new Map(based.map((o) => [o.id, o] as const));
    expect(byId.get('d1')).toMatchObject({ base: [hlc(B, T)], author: 'iPadPro' });
    expect(byId.get('d2')?.base).toBeUndefined(); // nur der Titel geändert
    expect(byId.get('d3')).toMatchObject({ kind: 'put', base: [] });
    for (const op of based) expect(checkOp(op)).toBeUndefined();

    seqs.clear();
    const put = textLine(A, T, 'Basis', { put: true, base: [] });
    const b1 = textLine(B, T + 20, 'von B', { base: [put.hlc] });
    const state = mergeLines(undefined, [put, b1]);
    const result = docsOf(state);
    expect(nextTextBases([doc('d1', 'von B')], result, state, {})).toEqual({ d1: [b1.hlc] });
    // lokal behalten (während des Laufs geändert): die Köpfe des Ergebnisses UND die frühere Fassung
    expect(nextTextBases([doc('d1', 'lokal')], result, state, { d1: [put.hlc] })).toEqual({ d1: [put.hlc, b1.hlc] });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Eigenschaften des Verbands
// ---------------------------------------------------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: readonly T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Zufällige Text-Ops auf zwei Dokumenten von drei Geräten: mit base (ein bis drei frühere Fassungen), ohne base, Titel. */
function randomTextLines(seed: number): LogLine[] {
  seqs.clear();
  const rnd = mulberry32(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const lines: LogLine[] = [textLine(A, T, 'Start 1', { put: true, base: [], id: 'd1' }), textLine(A, T, 'Start 2', { put: true, base: [], id: 'd2', counter: 1 })];
  const seen: Record<string, string[]> = { d1: [lines[0].hlc], d2: [lines[1].hlc] };
  for (let n = 0; n < 70; n++) {
    const device = pick([A, B, C]);
    const id = pick(['d1', 'd2']);
    const wall = T + 1000 + n * 3 + Math.floor(rnd() * 4); // gleiche Wandzeit kommt vor
    const counter = n + 2;
    const h = hlc(device, wall, counter);
    const older = seen[id].filter((x) => x < h);
    const r = rnd();
    let l: LogLine;
    if (r < 0.75) {
      const base = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(older)))];
      l = textLine(device, wall, `${id} ${device} ${n}`, { id, base, author: pick(['iPad', 'Mac', '']) || undefined, counter });
    } else if (r < 0.85) {
      l = textLine(device, wall, `${id} ohne base ${n}`, { id, counter });
    } else {
      l = createLogLine({ hlc: h, deviceId: device, entity: 'document', id, kind: 'patch', fields: { title: `T${n}`, updatedAt: wall } }, nextSeq(device));
    }
    lines.push(l);
    seen[id].push(l.hlc);
  }
  return lines;
}

describe('Text-Fassungen: Reihenfolge, Duplikate, Teil-Logs und Snapshots ändern nichts', () => {
  for (const seed of [1, 7, 42, 99]) {
    it(`Seed ${seed}`, () => {
      const all = randomTextLines(seed);
      const reference = direct(all);
      const rnd = mulberry32(seed + 1000);
      for (let k = 0; k < 20; k++) expect(direct(shuffle(all, rnd))).toBe(reference);
      expect(direct([...all].reverse())).toBe(reference);
      // Duplikate (Konfliktkopie des Anbieters, doppeltes Anhängen)
      expect(direct(shuffle([...all, ...shuffle(all, rnd).slice(0, 40)], rnd))).toBe(reference);
      // Snapshot über einen Teil + Rest als Zeilen
      const shuffled = shuffle(all, rnd);
      const cut = Math.floor(all.length / 2);
      const state = snapshotRoundTrip(mergeLines(undefined, shuffled.slice(0, cut)));
      for (const l of shuffled.slice(cut)) applyLine(state, l);
      expect(canonicalJson(materialize(state))).toBe(reference);
      // mergeLines mit Basis: Basis + Rest = alles; die Basis (samt Textfassungen) bleibt unverändert
      const baseState = mergeLines(undefined, shuffled.slice(0, cut));
      const frozen = canonicalJson(encodeSnapshot(baseState, A, hlc(A, T)));
      expect(canonicalJson(materialize(mergeLines(baseState, shuffled.slice(cut))))).toBe(reference);
      expect(canonicalJson(encodeSnapshot(baseState, A, hlc(A, T)))).toBe(frozen);
      // Teil-Logs: zwei beliebige Teilmengen (mit Überschneidung) je als Snapshot, dann vereint
      const parts = [createSyncState(), createSyncState()];
      for (const l of all) {
        const r = rnd();
        if (r < 0.6) applyLine(parts[0], l);
        if (r > 0.4) applyLine(parts[1], l);
      }
      const joined = createSyncState();
      joinInto(joined, snapshotRoundTrip(parts[1], B));
      joinInto(joined, snapshotRoundTrip(parts[0], A));
      expect(canonicalJson(materialize(joined))).toBe(reference);
    });
  }

  it('der Generator erzeugt echte Konflikte (sonst prüfte der Test nur Last-Writer-Wins)', () => {
    const withCopies = [1, 7, 42, 99].filter((seed) => JSON.parse(direct(randomTextLines(seed))).data.documents.some((d: Document) => d.markdown.includes(COPY)));
    expect(withCopies.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Drei Geräte über einen Ordner: zufällige Änderungen und Abgleiche, Teil-Sicht, veraltete Snapshots, Verdichtung, AES-GCM
// ---------------------------------------------------------------------------------------------------------------------

/** Was ein Gerät vom Ordner sieht: fremde Logs nur bis zu einer Sequenznummer, fremde Snapshots in einer älteren Fassung. */
class PartialView implements SyncTransport {
  readonly logLimit = new Map<string, number>();
  readonly snapshotSeen = new Map<string, string>();
  constructor(
    readonly folder: MemoryTransport,
    readonly own: string,
  ) {}

  /** Sicht nachziehen: je fremdem Log und Snapshot mit Wahrscheinlichkeit p auf den aktuellen Stand (nie zurück). */
  catchUp(rnd: () => number, p: number): void {
    for (const [name, text] of this.folder.logs) {
      if (rnd() >= p) continue;
      const seqs = text.split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { seq: number }).seq);
      this.logLimit.set(name, Math.max(this.logLimit.get(name) ?? 0, ...seqs));
    }
    for (const [name, text] of this.folder.snapshots) if (rnd() < p) this.snapshotSeen.set(name, text);
  }

  listLogs = () => this.folder.listLogs();
  async readLog(name: string): Promise<string> {
    const text = await this.folder.readLog(name);
    if (name === logFileName(this.own)) return text;
    const limit = this.logLimit.get(name) ?? 0;
    return text
      .split('\n')
      .filter((l) => l && (JSON.parse(l) as { seq: number }).seq <= limit)
      .map((l) => `${l}\n`)
      .join('');
  }
  appendLog = (name: string, text: string) => this.folder.appendLog(name, text);
  writeLog = (name: string, text: string) => this.folder.writeLog(name, text);
  async listSnapshots(): Promise<string[]> {
    const own = `${this.own}.json`;
    return (await this.folder.listSnapshots()).filter((n) => n === own || this.snapshotSeen.has(n));
  }
  async readSnapshot(name: string): Promise<string | undefined> {
    return name === `${this.own}.json` ? this.folder.readSnapshot(name) : this.snapshotSeen.get(name);
  }
  writeSnapshot = (name: string, text: string) => this.folder.writeSnapshot(name, text);
  readFile = (path: string) => this.folder.readFile(path);
  writeFile = (path: string, text: string) => this.folder.writeFile(path, text);
  createFile = (path: string, text: string) => this.folder.createFile(path, text);
  listFiles = (dir: string) => this.folder.listFiles(dir);
}

/** Ein Gerät wie syncStore: Basis samt Textfassungen, Ops aus dem Vergleich Basis → jetzt, Ergebnis übernommen. */
const column = (id: string, order: number, at = T): Column => ({ id, name: id, colorKey: 'blue', order, createdAt: at, updatedAt: at });
const simItem = (id: string, columnId: string): Item => ({ id, title: id, columnId, week: '2026-W43', sortKey: `a${id}`, createdAt: T, updatedAt: T });

class Device {
  data: SyncData = emptySyncData();
  base: { data: SyncData; texts: Record<string, string[]> } = { data: emptySyncData(), texts: {} };
  hlc: string | undefined;
  compacted = 0;
  recovered = 0;
  readonly view: PartialView;
  constructor(
    readonly id: string,
    readonly name: string,
    folder: MemoryTransport,
  ) {
    this.view = new PartialView(folder, id);
  }

  /** Element in eine andere Spalte legen (eine der Spalten, die dieses Gerät gerade sieht – auch „Wiederhergestellt“). */
  move(itemId: string, rnd: () => number, now: number): void {
    const columns = this.data.columns;
    const target = columns[Math.floor(rnd() * columns.length)];
    this.data = { ...this.data, items: this.data.items.map((i) => (i.id === itemId ? { ...i, columnId: target.id, slotId: undefined, updatedAt: now } : i)) };
  }

  /** Spalte „cx“ löschen wie die App: ihre Elemente (soweit hier sichtbar) gehen nach „c1“; oder neu anlegen. */
  toggleColumn(now: number): void {
    if (this.data.columns.some((c) => c.id === 'cx')) {
      this.data = {
        ...this.data,
        columns: this.data.columns.filter((c) => c.id !== 'cx'),
        items: this.data.items.map((i) => (i.columnId === 'cx' ? { ...i, columnId: 'c1', updatedAt: now } : i)),
      };
    } else this.data = { ...this.data, columns: [...this.data.columns, column('cx', 1, now)] };
  }

  edit(id: string, token: string, now: number): void {
    const current = this.data.documents.find((d) => d.id === id);
    const next: Document = current ? { ...current, markdown: `${current.markdown}\n- ${token}`, updatedAt: now } : doc(id, `- ${token}`, now);
    this.data = { ...this.data, documents: [...this.data.documents.filter((d) => d.id !== id), next] };
  }

  async sync(now: number, cipher: CipherPort): Promise<void> {
    const last = unpackHlc(this.hlc) ?? zeroHlc(this.id);
    const fresh = packHlc(tickHlc(last, now));
    const inBase = new Set(this.base.data.documents.map((d) => d.id));
    const ops = withTextBases(diffToOps(this.base.data, this.data, fresh, this.id), (id) => (inBase.has(id) ? this.base.texts[id] : []), this.name);
    const r = await runSync(this.view, { hlc: fresh, outbox: ops }, this.id, () => now, { cipher, compactAboveBytes: 600 });
    expect(r.rejected).toEqual([]);
    expect(r.quarantine).toEqual([]);
    this.hlc = r.hlc;
    this.compacted += r.compacted;
    this.recovered += r.recovered.length;
    this.base = { data: structuredClone(r.data), texts: nextTextBases(r.data.documents, r.data.documents, r.state, this.base.texts) };
    this.data = structuredClone(r.data);
  }
}

describe('Drei Geräte über MemoryTransport mit AES-GCM: gleicher Endstand, kein Text geht verloren', () => {
  let recoveredTotal = 0;
  for (const seed of [3, 11, 2026]) {
    it(`Seed ${seed}: zufällige Änderungen und Abgleiche, Teil-Sicht, veraltete Snapshots, Verdichtung`, async () => {
      const rnd = mulberry32(seed);
      const port = webCryptoPort();
      const cipher = createCipher(port, '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', { keyId: '00000000000000aa', key: port.randomBytes(32) });
      const folder = new MemoryTransport();
      const devices = [new Device(A, 'iPad', folder), new Device(B, 'Chrome · Windows', folder), new Device(C, 'iPhone', folder)];
      const tokens: Record<string, string[]> = { d1: [], d2: [] };
      let now = T;
      devices[0].edit('d1', 'start-1', now);
      devices[0].edit('d2', 'start-2', now);
      const itemIds = ['i1', 'i2', 'i3', 'i4'];
      devices[0].data = { ...devices[0].data, columns: [column('c1', 0), column('cx', 1)], items: itemIds.map((id, k) => simItem(id, k % 2 ? 'cx' : 'c1')) };
      tokens.d1.push('start-1');
      tokens.d2.push('start-2');
      await devices[0].sync(now, cipher);
      for (let step = 0; step < 90; step++) {
        now += 1 + Math.floor(rnd() * 5000);
        // r13-su2 (L-78): own snapshots come on occasions (P-SU2-1) – every 15 steps a day passes, so the devices confirm each
        // other's lines (c) and compaction really happens
        if (step % 15 === 14) now += 24 * 60 * 60 * 1000;
        const d = devices[Math.floor(rnd() * devices.length)];
        const r = rnd();
        if (r < 0.4 && d.data.documents.length) {
          const id = rnd() < 0.6 ? 'd1' : 'd2';
          const token = `${d.id}-${step}`;
          d.edit(id, token, now);
          tokens[id].push(token);
        } else if (r < 0.52 && d.data.items.length) {
          d.move(itemIds[Math.floor(rnd() * itemIds.length)], rnd, now);
        } else if (r < 0.58) {
          d.toggleColumn(now);
        } else {
          d.view.catchUp(rnd, 0.5);
          await d.sync(now, cipher);
        }
      }
      // alle sehen alles und gleichen der Reihe nach ab (zweimal herum genügt, ein drittes Mal ändert nichts)
      for (let round = 0; round < 3; round++) {
        for (const d of devices) {
          now += 1000;
          d.view.catchUp(rnd, 1);
          await d.sync(now, cipher);
        }
      }
      const states = devices.map((d) => canonicalJson(d.data));
      // kein Element verschwindet: alle vier da, jedes in einer Spalte des Ergebnisses
      const final = devices[0].data;
      expect(final.items.map((i) => i.id).sort()).toEqual(itemIds);
      for (const i of final.items) expect(final.columns.map((c) => c.id)).toContain(i.columnId);
      recoveredTotal += devices.reduce((n, d) => n + d.recovered, 0);
      // der Lauf prüft echte Konflikte und echte Verdichtung
      expect(states[0]).toContain('Konfliktkopie');
      expect(devices.reduce((n, d) => n + d.compacted, 0)).toBeGreaterThan(0);
      expect(states[1]).toBe(states[0]);
      expect(states[2]).toBe(states[0]);
      for (const id of ['d1', 'd2']) {
        const text = devices[0].data.documents.find((x) => x.id === id)!.markdown;
        for (const token of tokens[id]) expect(text, `${id}: ${token}`).toContain(`- ${token}`);
      }
      // ein Lauf mehr ändert nichts mehr (der Text steht, keine neue Kopie)
      const before = states[0];
      for (const d of devices) await d.sync((now += 1000), cipher);
      expect(canonicalJson(devices[0].data)).toBe(before);
      // im Ordner nur Verschlüsseltes
      expect(JSON.stringify([...folder.logs.values(), ...folder.snapshots.values()])).not.toContain('start-1');
    });
  }

  it('die Simulation trifft die Auffangspalte (gleichzeitig verschoben und gelöscht)', () => {
    expect(recoveredTotal).toBeGreaterThan(0);
  });
});

// r13-h6: the one isSeq of the text state (barrier, versions) and the snapshot (stamps of its records)
describe('isSeq: a log sequence number', () => {
  it('is a safe integer from 1; anything else is rejected', () => {
    for (const ok of [1, 2, 4096, Number.MAX_SAFE_INTEGER]) expect(isSeq(ok), String(ok)).toBe(true);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '1', null, undefined, [1]]) expect(isSeq(bad), String(bad)).toBe(false);
  });

  it('a text state with a barrier of seq 0 or 1.5 is rejected whole, with seq 1 it decodes', () => {
    const hlc = packHlc({ wall: T, counter: 0, node: A });
    expect(decodeTextState([[], [], [hlc, 0]], '')).toBe('Textstand: Grenze ungültig');
    expect(decodeTextState([[], [], [hlc, 1.5]], '')).toBe('Textstand: Grenze ungültig');
    expect(decodeTextState([[], [], [hlc, 1]], '')).toMatchObject({ barrier: { hlc, seq: 1 } });
    expect(decodeTextState([[['x', hlc, 0, [], '']], [], null], '')).toBe('Textstand: Fassung ungültig');
    expect(decodeTextState([[['x', hlc, 1, [], '']], [], null], '')).toMatchObject({ versions: [{ value: 'x', hlc, seq: 1 }] });
  });
});
