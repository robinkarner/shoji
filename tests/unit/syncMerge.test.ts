import { describe, expect, it } from 'vitest';

import { RECOVERED_COLUMN_ID, recoveredColumn } from '../../src/core/domain/columns';
import type { Item } from '../../src/core/domain/types';
import { canonicalJson } from '../../src/core/sync/canonical';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { diffSyncData, materialize } from '../../src/core/sync/materialize';
import { applyLine, createSyncState, joinInto, type LineCandidate, mergeLines, resolveLines, type SyncState } from '../../src/core/sync/merge';
import { diffToOps, putOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncEntity } from '../../src/core/sync/schema';
import { COMPACTION_WAIT_MS, confirmedSeq, encodeSnapshot, parseSnapshot, type ParsedSnapshot, sameSnapshotState } from '../../src/core/sync/snapshot';
import type { FieldValues, LogLine, OpKind } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 9, 12, 0, 0);
const A = 'dev-a';
const B = 'dev-b';
const C = 'dev-c';

const seqs = new Map<string, number>();
/** Zeile mit fortlaufender Sequenznummer je Gerät; HLC aus (Wandzeit, Zähler). */
function line(deviceId: string, wall: number, entity: SyncEntity, id: string, kind: OpKind, fields?: FieldValues, counter = 0): LogLine {
  const seq = (seqs.get(deviceId) ?? 0) + 1;
  seqs.set(deviceId, seq);
  return createLogLine({ hlc: packHlc({ wall, counter, node: deviceId }), deviceId, entity, id, kind, ...(fields ? { fields } : {}) }, seq);
}

const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
const putItem = (deviceId: string, wall: number, it: Item) => createFrom(putOps('item', [it], packHlc({ wall, counter: 0, node: deviceId }), deviceId)[0]);
function createFrom(op: Parameters<typeof createLogLine>[0]): LogLine {
  const seq = (seqs.get(op.deviceId) ?? 0) + 1;
  seqs.set(op.deviceId, seq);
  return createLogLine(op, seq);
}
const placement = (date: string | null, week: string, start: string | null = null, end: string | null = null, timeRangeId: string | null = null) => ({
  date,
  week,
  start,
  end,
  timeRangeId,
});

function base(): LogLine[] {
  seqs.clear();
  return [
    createFrom(putOps('column', [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }], packHlc({ wall: T, counter: 0, node: A }), A)[0]),
    createFrom(putOps('timeRange', [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }], packHlc({ wall: T, counter: 1, node: A }), A)[0]),
    putItem(A, T + 1, item()),
  ];
}

const data = (lines: readonly LogLine[]) => materialize(mergeLines(undefined, lines));
const itemOf = (lines: readonly LogLine[], id = 'i1') => data(lines).data.items.find((i) => i.id === id);

describe('Last-Writer-Wins je Feld', () => {
  it('jedes Feld gewinnt die jüngste HLC, unabhängig vom Gerät', () => {
    const lines = [
      ...base(),
      line(B, T + 5, 'item', 'i1', 'patch', { note: 'von B', updatedAt: T + 5 }),
      line(B, T + 8, 'item', 'i1', 'patch', { title: 'B-Titel', updatedAt: T + 8 }),
      line(A, T + 10, 'item', 'i1', 'patch', { title: 'A-Titel', updatedAt: T + 10 }),
    ];
    expect(itemOf(lines)).toMatchObject({ title: 'A-Titel', note: 'von B', updatedAt: T + 10 });
  });

  it('Gleichstand in Wandzeit und Zähler: die Geräte-ID entscheidet (dev-b > dev-a)', () => {
    const lines = [...base(), line(B, T + 5, 'item', 'i1', 'patch', { title: 'B', updatedAt: T + 5 }), line(A, T + 5, 'item', 'i1', 'patch', { title: 'A', updatedAt: T + 5 })];
    expect(itemOf(lines)?.title).toBe('B');
    expect(itemOf([...lines].reverse())?.title).toBe('B');
  });

  it('Platzierung gewinnt als Ganzes — kein Mischen von Tag und Woche', () => {
    const lines = [
      ...base(),
      line(A, T + 10, 'item', 'i1', 'patch', { ...placement('2026-10-08', '2026-W41', '14:00', '15:00'), updatedAt: T + 10 }),
      line(B, T + 9, 'item', 'i1', 'patch', { ...placement('2026-10-14', '2026-W42', null, null, 't1'), updatedAt: T + 9 }),
    ];
    const r = data(lines);
    expect(r.invalid).toEqual([]);
    expect(r.data.items[0]).toMatchObject({ date: '2026-10-08', week: '2026-W41', start: '14:00', end: '15:00' });
    expect(r.data.items[0].timeRangeId).toBeUndefined();
  });
});

describe('Grabsteine', () => {
  it('ein Grabstein schlägt ältere Änderungen und jede spätere Feldänderung — nichts taucht wieder auf', () => {
    const lines = [...base(), line(A, T + 20, 'item', 'i1', 'del'), line(B, T + 30, 'item', 'i1', 'patch', { title: 'zu spät', updatedAt: T + 30 })];
    const r = data(lines);
    expect(r.data.items).toEqual([]);
    expect(r.invalid).toEqual([]);
  });

  it('ein älteres Anlegen nach dem Grabstein gelesen ändert nichts', () => {
    const lines = base();
    const del = line(A, T + 20, 'item', 'i1', 'del');
    expect(itemOf([del, ...lines])).toBeUndefined();
  });

  it('ein jüngeres put (Undo der Löschung) holt den Datensatz vollständig zurück', () => {
    const lines = [...base(), line(A, T + 20, 'item', 'i1', 'del'), putItem(A, T + 40, item({ title: 'zurück', updatedAt: T + 40 }))];
    expect(itemOf(lines)).toEqual(item({ title: 'zurück', updatedAt: T + 40 }));
  });

  it('put setzt nicht genannte optionale Felder zurück (Wiederherstellen ohne Notiz)', () => {
    const lines = [...base(), line(A, T + 5, 'item', 'i1', 'patch', { note: 'alt', updatedAt: T + 5 }), putItem(A, T + 6, item({ updatedAt: T + 6 }))];
    expect(itemOf(lines)?.note).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------
// Eigenschafts-Test: Reihenfolge der Logs, Reihenfolge der Zeilen, Duplikate und Snapshot-Schnitt ändern nichts
// ---------------------------------------------------------------------------------------------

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

function randomLogs(seed: number): LogLine[][] {
  const baseLines = base(); // setzt die Sequenzzählung zurück; die Zufallszeilen zählen danach weiter
  const rnd = mulberry32(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const days = ['2026-10-05', '2026-10-07', '2026-10-09', '2026-10-11'];
  const logs: LogLine[][] = [[], [], []];
  const devices = [A, B, C];
  devices.forEach((d, k) => {
    let wall = T + k; // gleiche Millisekunden über Geräte hinweg kommen vor
    for (let n = 0; n < 40; n++) {
      wall += Math.floor(rnd() * 3); // oft gleiche Wandzeit → Zähler und Geräte-ID entscheiden
      const counter = n;
      const id = pick(['i1', 'i2', 'i3', 'i4']);
      const r = rnd();
      const hlcWall = wall;
      let l: LogLine;
      if (r < 0.2) {
        l = createFrom(putOps('item', [item({ id, title: `${d}-${n}`, columnId: pick(['c1', 'c2']), updatedAt: hlcWall })], packHlc({ wall: hlcWall, counter, node: d }), d)[0]);
      } else if (r < 0.3) {
        l = line(d, hlcWall, 'item', id, 'del', undefined, counter);
      } else if (r < 0.6) {
        const day = pick([null, ...days]);
        const timed = day && rnd() < 0.5;
        l = line(d, hlcWall, 'item', id, 'patch', { ...placement(day, '2026-W41', timed ? '09:00' : null, timed ? '10:30' : null), updatedAt: hlcWall }, counter);
      } else if (r < 0.8) {
        l = line(d, hlcWall, 'item', id, 'patch', { title: `T${n}${d}`, note: rnd() < 0.5 ? null : 'n', updatedAt: hlcWall }, counter);
      } else if (r < 0.9) {
        const column = { id: 'c2', name: `Spalte ${d}`, colorKey: 'red' as const, order: 1, createdAt: T, updatedAt: hlcWall };
        l =
          rnd() < 0.7
            ? createFrom(putOps('column', [column], packHlc({ wall: hlcWall, counter, node: d }), d)[0])
            : line(d, hlcWall, 'column', 'c2', 'del', undefined, counter);
      } else {
        l = line(d, hlcWall, 'settings', 'settings', 'patch', { snapMinutes: pick([5, 10, 15, 30]) }, counter);
      }
      logs[k].push(l);
    }
  });
  logs[0].unshift(...baseLines); // Spalte c1, Zeitbereich t1, Element i1 von dev-a
  return logs;
}

function permutations<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [[...list]];
  return list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Fisher-Yates mit festem Zufall — eine echte Permutation (sort mit Zufalls-Vergleich ist keine). */
function shuffle<T>(list: readonly T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Zeilen GENAU in dieser Reihenfolge anwenden — ohne resolveLines, das sortieren und Duplikate entfernen würde. */
const direct = (lines: readonly LogLine[]) => canonicalJson(materialize(mergeLines(undefined, lines)));

describe('Merge ist unabhängig von der Reihenfolge', () => {
  for (const seed of [1, 7, 42]) {
    it(`Seed ${seed}: alle Permutationen der drei Logs, gemischte Zeilen, Duplikate und Snapshot-Schnitt → derselbe Bestand`, () => {
      const logs = randomLogs(seed);
      const all = logs.flat();
      expect(new Set(all.map((l) => `${l.deviceId}#${l.seq}`)).size).toBe(all.length); // keine Sequenzkonflikte im Generator
      const reference = direct(all);
      expect(JSON.parse(reference).data.items.length).toBeGreaterThan(0); // der Test prüft echten Bestand, nicht nur Leere
      for (const order of permutations([0, 1, 2])) expect(direct(order.flatMap((k) => logs[k]))).toBe(reference);
      // umgekehrt und mehrfach gemischt: Zeilen eines Geräts kommen auch in falscher Sequenz-Reihenfolge an
      expect(direct([...all].reverse())).toBe(reference);
      const rnd = mulberry32(seed + 1000);
      const shuffles = Array.from({ length: 20 }, () => shuffle(all, rnd));
      for (const s of shuffles) expect(direct(s)).toBe(reference);
      // Konfliktkopie / doppeltes Anhängen: Duplikate an zufälligen Stellen, direkt angewandt (Register-Maximum ist idempotent)
      const withDuplicates = shuffle([...all, ...shuffle(all, rnd).slice(0, 60)], rnd);
      expect(direct(withDuplicates)).toBe(reference);
      // Snapshot über einen Teil + Rest als Zeilen
      const shuffled = shuffles[0];
      const cut = Math.floor(all.length / 2);
      const snapState = mergeLines(undefined, shuffled.slice(0, cut));
      const parsed = parseSnapshot(encodeSnapshot(snapState, A, packHlc({ wall: T + 1000, counter: 0, node: A })), 'a.json');
      expect(parsed.ok).toBe(true);
      const state = createSyncState();
      if (parsed.ok) joinInto(state, parsed.snapshot.state);
      for (const l of shuffled.slice(cut)) applyLine(state, l);
      expect(canonicalJson(materialize(state))).toBe(reference);
    });
  }

  it('mergeLines mit Basis: Basis + Rest = alle Zeilen auf einmal; die Basis bleibt tief unverändert (Register, Existenz, Uhren)', () => {
    /** Zustand als kanonischer Text: Tabellen und Uhren nach Schlüssel sortiert. */
    const stateJson = (s: SyncState) =>
      canonicalJson({
        tables: Object.fromEntries(
          Object.entries(s.tables).map(([entity, table]) => [
            entity,
            [...table.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, rec]) => [id, rec.presence ?? null, rec.fields]),
          ]),
        ),
        clock: [...s.clock.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
      });
    for (const seed of [1, 7, 42]) {
      const all = shuffle(randomLogs(seed).flat(), mulberry32(seed + 7));
      const cut = Math.floor(all.length / 2);
      const base = mergeLines(undefined, all.slice(0, cut));
      const frozen = stateJson(base);
      const merged = mergeLines(base, all.slice(cut));
      expect(merged).not.toBe(base);
      expect(stateJson(base)).toBe(frozen);
      expect(stateJson(merged)).toBe(stateJson(mergeLines(undefined, all)));
      expect(canonicalJson(materialize(merged))).toBe(direct(all));
    }
  });

  it('resolveLines: jede Lesereihenfolge mit Duplikaten ergibt dieselben angenommenen Zeilen, sortiert nach (Gerät, seq)', () => {
    const all = randomLogs(3).flat();
    const rnd = mulberry32(99);
    const sorted = [...all].sort((a, b) => (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : a.seq - b.seq));
    for (let n = 0; n < 5; n++) {
      const read = shuffle([...all, ...all.slice(0, 25)], rnd).map((l, i): LineCandidate => ({ line: l, source: i % 2 ? 'a.jsonl' : 'a (1).jsonl', lineNo: i + 1 }));
      const r = resolveLines(read, Number.MAX_SAFE_INTEGER);
      expect(r.accepted).toEqual(sorted);
      expect(r.quarantine).toEqual([]);
    }
  });
});

describe('resolveLines: Duplikate, Konflikte, falsche Uhren', () => {
  const cand = (l: LogLine, source: string, lineNo = 1): LineCandidate => ({ line: l, source, lineNo });

  it('dieselbe Zeile in einer Konfliktkopie zählt einmal, ohne Quarantäne', () => {
    const [l] = base();
    const r = resolveLines([cand(l, 'dev-a.jsonl'), cand(l, 'dev-a (1).jsonl')], T + 10);
    expect(r.accepted).toEqual([l]);
    expect(r.quarantine).toEqual([]);
  });

  it('gleiche Sequenznummer mit anderem Inhalt: alle Fassungen in die Quarantäne', () => {
    seqs.clear();
    const x = line(B, T, 'item', 'i1', 'patch', { title: 'x', updatedAt: T });
    seqs.clear();
    const y = line(B, T, 'item', 'i1', 'patch', { title: 'y', updatedAt: T });
    expect(x.seq).toBe(y.seq);
    const r = resolveLines([cand(y, 'dev-b.jsonl'), cand(x, 'dev-b (1).jsonl')], T + 10);
    expect(r.accepted).toEqual([]);
    expect(r.quarantine.map((q) => [q.source, q.reason])).toEqual([
      ['dev-b (1).jsonl', 'SEQ_CONFLICT'],
      ['dev-b.jsonl', 'SEQ_CONFLICT'],
    ]);
  });

  it('Zeitstempel in der Zukunft gehen in die Quarantäne — außer die eigenen', () => {
    seqs.clear();
    const fremd = line(B, T + 10_000, 'item', 'i1', 'patch', { title: 'Zukunft', updatedAt: T });
    const eigen = line(A, T + 10_000, 'item', 'i1', 'patch', { title: 'meins', updatedAt: T });
    const r = resolveLines([cand(fremd, 'b'), cand(eigen, 'a')], T, A);
    expect(r.accepted).toEqual([eigen]);
    expect(r.quarantine).toMatchObject([{ reason: 'FUTURE', deviceId: B }]);
  });
});

describe('materialize: Domain-Prüfung nach dem Merge', () => {
  // r13-s1b Anforderung 2 (absichtlich geändert): vorher wurde ein solches Element nicht übernommen und als ungültig gemeldet
  it('Element in einer gleichzeitig gelöschten Spalte verschwindet nicht: Spalte „Wiederhergestellt“ mit fester Id und festen Zeitstempeln', () => {
    const extra = createFrom(putOps('column', [{ id: 'c3', name: 'Lesen', colorKey: 'blue', order: 4, createdAt: T, updatedAt: T }], packHlc({ wall: T, counter: 2, node: A }), A)[0]);
    const lines = [...base(), extra, line(A, T + 20, 'column', 'c1', 'del'), putItem(B, T + 21, item({ id: 'i9', slotId: 's1' }))];
    const r = data(lines);
    expect(r.data.columns).toEqual([
      { id: 'c3', name: 'Lesen', colorKey: 'blue', order: 4, createdAt: T, updatedAt: T },
      recoveredColumn(5),
    ]);
    expect(recoveredColumn(5)).toEqual({ id: RECOVERED_COLUMN_ID, name: 'Wiederhergestellt', colorKey: 'olive', order: 5, createdAt: 0, updatedAt: 0 });
    expect(r.data.items.map((i) => [i.id, i.columnId, i.slotId])).toEqual([
      ['i1', RECOVERED_COLUMN_ID, undefined],
      ['i9', RECOVERED_COLUMN_ID, undefined],
    ]);
    expect(r.recovered).toEqual(['i1', 'i9']);
    expect(r.invalid).toEqual([]);
    // jede Reihenfolge rechnet dasselbe
    expect(canonicalJson(data([...lines].reverse()))).toBe(canonicalJson(r));
    // Löschen rückgängig (jüngeres put): die Elemente sind zurück in ihrer Spalte, die Auffangspalte entsteht nicht mehr
    const undo = createFrom(putOps('column', [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T + 30 }], packHlc({ wall: T + 30, counter: 0, node: A }), A)[0]);
    const back = data([...lines, undo]);
    expect(back.data.columns.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(back.data.items.map((i) => i.columnId)).toEqual(['c1', 'c1']);
    expect(back.recovered).toEqual([]);
  });

  it('Auffangspalte: auch Elemente, die eine Person hineingelegt hat, halten sie; eine Spalte, die es nie gab, bleibt ungültig', () => {
    const into = line(B, T + 5, 'item', 'i1', 'patch', { columnId: RECOVERED_COLUMN_ID, updatedAt: T + 5 });
    expect(data([...base(), into]).data.columns.map((c) => c.id)).toEqual(['c1', RECOVERED_COLUMN_ID]);
    const nowhere = data([...base(), line(B, T + 5, 'item', 'i1', 'patch', { columnId: 'gibt-es-nicht', updatedAt: T + 5 })]);
    expect(nowhere.invalid.map((i) => [i.id, i.code])).toEqual([['i1', 'COLUMN_MISSING']]);
    expect(nowhere.data.columns.map((c) => c.id)).toEqual(['c1']);
  });

  it('R13-S1B-H1 (b): the recovery column as a record (an upload, an import file) goes once nothing needs it; renamed it stays', () => {
    // „Diesen Stand hochladen“ wrote the column with its fixed stamps (zero HLC, stampOps)
    const asRecord = createFrom(putOps('column', [recoveredColumn(1)], packHlc({ wall: 0, counter: 0, node: A }), A)[0]);
    expect(data([...base(), asRecord]).data.columns.map((c) => c.id)).toEqual(['c1']);
    // an item lies in it: it stays
    const into = line(B, T + 5, 'item', 'i1', 'patch', { columnId: RECOVERED_COLUMN_ID, updatedAt: T + 5 });
    expect(data([...base(), asRecord, into]).data.columns.map((c) => c.id)).toEqual(['c1', RECOVERED_COLUMN_ID]);
    // a person renamed it (an ordinary column now): it stays empty as well
    const renamed = createFrom(putOps('column', [{ ...recoveredColumn(1), name: 'Gerettet', updatedAt: T + 6 }], packHlc({ wall: T + 6, counter: 0, node: B }), B)[0]);
    expect(data([...base(), asRecord, renamed]).data.columns.map((c) => c.name)).toEqual(['Sport', 'Gerettet']);
  });

  it('Auffangspalte: eine Änderung durch eine Person macht sie zur gewöhnlichen Spalte (put statt patch)', () => {
    const shown = recoveredColumn(1);
    const ops = diffToOps({ ...emptySyncData(), columns: [shown] }, { ...emptySyncData(), columns: [{ ...shown, name: 'Gerettet', updatedAt: T }] }, packHlc({ wall: T, counter: 0, node: A }), A);
    expect(ops.map((o) => [o.kind, o.fields?.name])).toEqual([['put', 'Gerettet']]);
  });

  it('Feldänderung ohne gesehenes Anlegen wartet (orphan), ist kein Fehler', () => {
    const r = data([...base(), line(B, T + 5, 'item', 'i7', 'patch', { title: 'x', updatedAt: T })]);
    expect(r.orphans).toEqual([{ entity: 'item', id: 'i7' }]);
    expect(r.invalid).toEqual([]);
  });

  it('Zeitbereich gelöscht, gleichzeitig ein Element hineingelegt: Element fällt auf Stufe 1 zurück (Konzept §9)', () => {
    const into = line(B, T + 20, 'item', 'i1', 'patch', { ...placement('2026-10-09', '2026-W41', null, null, 't1'), updatedAt: T + 20 });
    const lines = [...base(), line(A, T + 10, 'timeRange', 't1', 'del'), into];
    const r = data(lines);
    expect(r.invalid).toEqual([]);
    expect(r.data.timeRanges).toEqual([]);
    expect(r.data.items).toEqual([item({ date: '2026-10-09', updatedAt: T + 20 })]); // Tag bleibt, timeRangeId entfällt
    expect(data([...lines].reverse()).data.items).toEqual(r.data.items);
    // Undo der Löschung (jüngeres put) holt das Element in den Bereich zurück — das Register hat den Verweis behalten
    const restore = createFrom(putOps('timeRange', [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }], packHlc({ wall: T + 30, counter: 0, node: A }), A)[0]);
    expect(itemOf([...lines, restore])?.timeRangeId).toBe('t1');
  });

  it('Uhrzeit-Element mit Verweis auf gelöschten Bereich bleibt ungültig (nur echte Stufe 2 fällt zurück)', () => {
    const odd = line(B, T + 20, 'item', 'i1', 'patch', { ...placement('2026-10-09', '2026-W41', '09:00', '10:00', 't1'), updatedAt: T + 20 });
    const r = data([...base(), line(A, T + 10, 'timeRange', 't1', 'del'), odd]);
    expect(r.invalid.map((i) => [i.entity, i.id, i.code])).toEqual([['item', 'i1', 'RANGE_AND_TIME']]);
  });

  // r13-g17 (G17-E5, CAL-26) changed this case on purpose: before, the older range stayed and the younger one was reported
  // (RANGE_OVERLAP) and fell out with its items; now the younger span stays as written and the older range is fitted
  it('überlappende Zeitbereiche: der jüngere bleibt unverändert, der ältere wird angepasst, nichts wird gemeldet', () => {
    const lines = [
      ...base(),
      createFrom(putOps('timeRange', [{ id: 't2', name: 'Spätvormittag', from: '11:00', to: '13:00', order: 1 }], packHlc({ wall: T + 3, counter: 0, node: B }), B)[0]),
    ];
    const r = data(lines);
    expect(r.data.timeRanges.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–11:00', 't2 11:00–13:00']);
    expect(r.invalid).toEqual([]);
    expect(data([...lines].reverse()).data.timeRanges).toEqual(r.data.timeRanges);
  });

  it('Verknüpfungen: gelöschtes Element nimmt sie mit, unbekanntes Ziel wird gemeldet', () => {
    const doc = { id: 'd1', title: 'Notiz', markdown: '# x', createdAt: T, updatedAt: T };
    const h = (wall: number, d = A) => packHlc({ wall, counter: 0, node: d });
    const lines = [
      ...base(),
      createFrom(putOps('document', [doc], h(T + 2), A)[0]),
      createFrom(putOps('itemDocument', [{ itemId: 'i1', documentId: 'd1', sort: 0 }], h(T + 3), A)[0]),
      createFrom(putOps('itemDocument', [{ itemId: 'i5', documentId: 'd1', sort: 0 }], h(T + 3, B), B)[0]),
    ];
    expect(data(lines).data.itemDocuments).toEqual([{ itemId: 'i1', documentId: 'd1', sort: 0 }]);
    expect(data(lines).invalid).toMatchObject([{ entity: 'itemDocument', id: 'i5|d1', code: 'LINK_DANGLING' }]);
    const withDelete = [...lines, line(A, T + 9, 'item', 'i1', 'del')];
    expect(data(withDelete).data.itemDocuments).toEqual([]);
  });

  it('Einstellungen: nur wandernde Schlüssel', () => {
    const r = data([...base(), line(B, T + 5, 'settings', 'settings', 'patch', { snapMinutes: 30, hideDone: true })]);
    expect(r.data.settings).toEqual({ hideDone: true, snapMinutes: 30 });
  });

  it('gleiche sortKeys nach gleichzeitigem Anhängen sind kein Fehler (I8 über (sortKey, id))', () => {
    const lines = [...base(), putItem(B, T + 4, item({ id: 'i2', sortKey: 'a0' }))];
    expect(data(lines).invalid).toEqual([]);
    expect(data(lines).data.items).toHaveLength(2);
  });
});

describe('Snapshot', () => {
  it('kodiert und liest verlustfrei; Manipulation und gerätelokale Felder werden abgewiesen', () => {
    const state = mergeLines(undefined, [...base(), line(B, T + 5, 'settings', 'settings', 'patch', { snapMinutes: 30 })]);
    const text = encodeSnapshot(state, A, packHlc({ wall: T + 9, counter: 0, node: A }));
    const parsed = parseSnapshot(text, 'dev-a.json');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(sameSnapshotState(parsed.snapshot.state, state)).toBe(true);
      expect(parsed.snapshot.state.clock.get(B)).toEqual({ seq: 1, hlc: packHlc({ wall: T + 5, counter: 0, node: B }) });
    }
    const tampered = parseSnapshot(text.replace('Laufen', 'Lauffen'), 'dev-a.json');
    expect(tampered).toMatchObject({ ok: false, entry: { reason: 'SNAPSHOT', message: 'Prüfsumme passt nicht zum Inhalt' } });
    const local = parseSnapshot(text.replace('"snapMinutes"', '"hiddenColumnIds"'), 'dev-a.json');
    expect(local.ok).toBe(false);
    expect(parseSnapshot('{', 'x.json').ok).toBe(false);
  });

  it('nicht darstellbare Werte (1e999, -1e999, tiefe Verschachtelung) → Quarantäne statt Ausnahme', () => {
    const state = mergeLines(undefined, [...base(), line(B, T + 5, 'settings', 'settings', 'patch', { snapMinutes: 30 })]);
    const text = encodeSnapshot(state, A, packHlc({ wall: T + 9, counter: 0, node: A }));
    expect(text).toContain('"snapMinutes":[30,');
    const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
    const variants = [
      text.replace('"snapMinutes":[30,', '"snapMinutes":[1e999,'), // Register in einer Tabelle
      text.replace(/("clock":\[\["dev-a",)\d+/, '$1-1e999'), // Vektoruhr
      text.replace('"snapMinutes":[30,', `"snapMinutes":[${deep},`),
    ];
    for (const broken of variants) {
      expect(broken).not.toBe(text);
      expect(parseSnapshot(broken, 'dev-a.json')).toMatchObject({
        ok: false,
        entry: { source: 'dev-a.json', reason: 'SNAPSHOT', message: 'Snapshot enthält einen nicht darstellbaren Wert', deviceId: A },
      });
    }
  });

  it('confirmedSeq: kürzen nur, was alle aktiven Geräte bestätigt haben; inaktive blockieren höchstens 90 Tage', () => {
    const snap = (deviceId: string, ownSeqSeen: number): ParsedSnapshot => {
      const state = createSyncState();
      state.clock.set(A, { seq: ownSeqSeen, hlc: packHlc({ wall: T, counter: 0, node: A }) });
      return { deviceId, hlc: packHlc({ wall: T, counter: 0, node: deviceId }), state };
    };
    const active = new Map([
      [A, T],
      [B, T],
    ]);
    expect(confirmedSeq(A, [snap(A, 10), snap(B, 7)], active, T)).toBe(7);
    expect(confirmedSeq(A, [snap(B, 7)], active, T)).toBe(0); // ohne eigenen Snapshot nie
    const withC = new Map([...active, [C, T]]);
    expect(confirmedSeq(A, [snap(A, 10), snap(B, 7)], withC, T)).toBe(0); // C aktiv, ohne Snapshot
    const oldC = new Map([...active, [C, T - COMPACTION_WAIT_MS - 1]]);
    expect(confirmedSeq(A, [snap(A, 10), snap(B, 7)], oldC, T)).toBe(7);
  });
});

describe('diffSyncData', () => {
  it('liefert nur Änderungen: neu/geändert, entfernt, Einstellungen, Anzahl', () => {
    const before = { ...emptySyncData(), items: [item(), item({ id: 'i2' })], settings: { snapMinutes: 15 as const } };
    const after = { ...emptySyncData(), items: [item({ title: 'neu' }), item({ id: 'i3' })], settings: { snapMinutes: 15 as const, hideDone: true } };
    const d = diffSyncData(before, after, []);
    expect(d.items.put.map((i) => i.id)).toEqual(['i1', 'i3']);
    expect(d.items.remove).toEqual(['i2']);
    expect(d.settings).toEqual({ hideDone: true });
    expect(d.changes).toBe(4);
    expect(diffSyncData(after, after, []).changes).toBe(0);
  });

  it('entfernt lokal nie, was nach dem Merge nur ungültig ist — samt Spalte, Zeitbereich und Verknüpfungen, die es braucht', () => {
    const column = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };
    const range = { id: 't9', name: 'Abend', from: '19:00', to: '21:00', order: 1 };
    const doc = { id: 'd1', title: 'Notiz', markdown: '# x', createdAt: T, updatedAt: T };
    const before = {
      ...emptySyncData(),
      columns: [column],
      timeRanges: [range],
      items: [item({ id: 'i9', date: '2026-10-09', timeRangeId: 't9' }), item({ id: 'i2' })],
      documents: [doc],
      itemDocuments: [{ itemId: 'i9', documentId: 'd1', sort: 0 }],
    };
    // Spalte gelöscht und Bereich überschneidet sich: i9 ist ungültig, kein Gerät hat es gelöscht; i2 wurde gelöscht
    const after = { ...emptySyncData(), documents: [doc] };
    const invalid = [
      { entity: 'item' as const, id: 'i9' },
      { entity: 'timeRange' as const, id: 't9' },
    ];
    const d = diffSyncData(before, after, invalid);
    expect(d.items.remove).toEqual(['i2']);
    expect(d.timeRanges.remove).toEqual([]);
    expect(d.columns.remove).toEqual([]); // i9 braucht c1 lokal, bis der Konflikt gelöst ist
    expect(d.itemDocuments.remove).toEqual([]);
    expect(d.changes).toBe(1);
    // ohne die Meldung wäre alles weg — genau das darf der Store nicht anwenden
    expect(diffSyncData(before, after, []).changes).toBe(5);
  });
});
