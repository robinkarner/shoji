import { describe, expect, it } from 'vitest';

import type { Item, Patch } from '../../src/core/domain/types';
import { canonicalJson } from '../../src/core/sync/canonical';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine, parseLog, parseLogLine, removeLines, splitLog, withoutTornTail } from '../../src/core/sync/logCodec';
import { checkOp, deleteOps, diffToOps, patchesToOps, putOps, settingsToOps, stateToOps, unlinkOps } from '../../src/core/sync/ops';
import { emptySyncData, linkId, PLACEMENT_FIELDS, syncedSettingsOf } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import type { SyncOp } from '../../src/core/sync/types';

const DEV = 'dev-a';
const T = Date.UTC(2026, 9, 9, 12, 0, 0);
const H = packHlc({ wall: T, counter: 0, node: DEV });

function item(over: Partial<Item> = {}): Item {
  return { id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T, updatedAt: T, ...over };
}

const patchOp = (fields: Record<string, unknown>, over: Partial<SyncOp> = {}): SyncOp => ({ hlc: H, deviceId: DEV, entity: 'item', id: 'i1', kind: 'patch', fields, ...over });

/** Zeile mit gültiger Prüfsumme über beliebigen (auch fachlich falschen) Inhalt — prüft, dass checkOp greift, nicht nur der Hash. */
function signed(content: Record<string, unknown>): string {
  return canonicalJson({ ...content, sha256: sha256Hex(canonicalJson(content)) });
}

describe('Log-Zeile: erzeugen, kodieren, lesen', () => {
  it('Zeile ist kanonisches JSON mit „\\n“ und liest sich identisch zurück', () => {
    const line = createLogLine(patchOp({ title: 'Schwimmen', updatedAt: T }), 1);
    const text = encodeLogLine(line);
    expect(text.endsWith('\n')).toBe(true);
    expect(text.indexOf('\n')).toBe(text.length - 1);
    expect(text).toBe(
      `{"deviceId":"dev-a","entity":"item","fields":{"title":"Schwimmen","updatedAt":${T}},"hlc":"${H}","id":"i1","kind":"patch","seq":1,"sha256":"${line.sha256}","v":1}\n`,
    );
    const parsed = parseLogLine(text.trim());
    expect(parsed).toEqual({ ok: true, line });
  });

  it('Grabstein trägt keine Felder', () => {
    const line = createLogLine(deleteOps('item', ['i1'], H, DEV)[0], 2);
    expect(line.fields).toBeUndefined();
    expect(parseLogLine(encodeLogLine(line).trim()).ok).toBe(true);
  });

  it('splitLog trennt die abgerissene letzte Zeile ab; Leerzeilen und CRLF stören nicht', () => {
    const a = encodeLogLine(createLogLine(patchOp({ title: 'A', updatedAt: T }), 1));
    const text = `${a}\r\n${a.replace('\n', '\r\n')}{"v":1,"seq":3`;
    const { segments, torn } = splitLog(text);
    expect(segments.map((s) => s.line)).toEqual([1, 3]);
    expect(segments.every((s) => !s.raw.endsWith('\r'))).toBe(true);
    expect(torn).toEqual({ line: 4, raw: '{"v":1,"seq":3' });
    expect(withoutTornTail(text)).toBe(text.slice(0, text.length - torn!.raw.length));
    expect(splitLog(a).torn).toBeUndefined();
  });

  it('removeLines entfernt genau die genannten physischen Zeilen', () => {
    expect(removeLines('a\nb\nc\n', new Set([2]))).toBe('a\nc\n');
    expect(removeLines('a\nb\nc\n', new Set())).toBe('a\nb\nc\n');
  });
});

describe('Quarantäne: jede ungültige Zeile mit Grund, nie still verworfen', () => {
  const valid = createLogLine(patchOp({ title: 'A', updatedAt: T }), 1);
  const content = (over: Record<string, unknown>) => {
    const { sha256: _ignored, ...rest } = valid;
    return { ...rest, ...over };
  };

  const cases: [string, string, string][] = [
    ['kein JSON', '{"v":1,', 'JSON'],
    ['kein Objekt', '[1,2]', 'SHAPE'],
    ['neueres Format', signed(content({ v: 2 })), 'VERSION'],
    ['Prüfsumme falsch', encodeLogLine(valid).trim().replace('"A"', '"B"'), 'HASH'],
    ['unbekannter Schlüssel', signed(content({ extra: 1 })), 'SHAPE'],
    ['Sequenz 0', signed(content({ seq: 0 })), 'SHAPE'],
    ['HLC fremd', signed(content({ hlc: packHlc({ wall: T, counter: 0, node: 'dev-b' }) })), 'HLC'],
    ['Geräte-ID ungültig', signed(content({ deviceId: 'Dev A' })), 'DEVICE'],
    ['unbekannte Art', signed(content({ entity: 'tag' })), 'ENTITY'],
    ['unbekannte Op', signed(content({ kind: 'move' })), 'KIND'],
    ['unbekanntes Feld', signed(content({ fields: { colour: 'x' } })), 'FIELD_UNKNOWN'],
    ['Feldwert falsch', signed(content({ fields: { week: '2026-41' } })), 'FIELD_INVALID'],
    ['Pflichtfeld entfernt', signed(content({ fields: { title: null } })), 'REQUIRED'],
    ['Platzierung halb', signed(content({ fields: { date: '2026-10-09' } })), 'GROUP_PARTIAL'],
    ['gerätelokale Einstellung', signed(content({ entity: 'settings', id: 'settings', fields: { hiddenColumnIds: ['c1'] } })), 'LOCAL_FIELD'],
    ['Einstellungen löschen', signed(content({ entity: 'settings', id: 'settings', kind: 'del', fields: undefined })), 'KIND'],
    ['Grabstein mit Feldern', signed(content({ kind: 'del' })), 'SHAPE'],
    ['put ohne Pflichtfeld', signed(content({ kind: 'put', fields: { title: 'x' } })), 'REQUIRED'],
    ['Verknüpfung passt nicht', signed(content({ entity: 'itemDocument', id: 'i1|d1', kind: 'patch', fields: { itemId: 'i2' } })), 'FIELD_INVALID'],
  ];

  for (const [label, raw, reason] of cases) {
    it(label, () => {
      const r = parseLogLine(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toBe(reason);
        expect(r.message.length).toBeGreaterThan(3);
      }
    });
  }

  describe('nicht darstellbare Werte (1e999 → Infinity, tiefe Verschachtelung) werfen nie', () => {
    const text = encodeLogLine(valid).trim();
    const ZERO = '0'.repeat(64);
    const withZeroHash = (raw: string) => raw.replace(/"sha256":"[0-9a-f]{64}"/, `"sha256":"${ZERO}"`);
    const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
    const broken: [string, string, string][] = [
      ['Feld 1e999', withZeroHash(text.replace('"title":"A"', '"title":1e999')), 'SHAPE'],
      ['Feld -1e999', withZeroHash(text.replace(`"updatedAt":${T}`, '"updatedAt":-1e999')), 'SHAPE'],
      ['oberste Ebene: hlc 1e999', withZeroHash(text.replace(/"hlc":"[^"]+"/, '"hlc":1e999')), 'SHAPE'],
      ['oberste Ebene: id -1e999', withZeroHash(text.replace('"id":"i1"', '"id":-1e999')), 'SHAPE'],
      ['oberste Ebene: seq 1e999', text.replace('"seq":1', '"seq":1e999'), 'SHAPE'],
      ['oberste Ebene: v -1e999', text.replace('"v":1', '"v":-1e999'), 'SHAPE'],
      ['sehr tiefe Verschachtelung im Feld', withZeroHash(text.replace('"title":"A"', `"title":${deep}`)), 'SHAPE'],
    ];
    for (const [label, raw, reason] of broken) {
      it(label, () => {
        expect(JSON.parse(raw)).toBeTruthy(); // die Zeile ist gültiges JSON — erst die Kanonisierung scheiterte früher
        const r = parseLogLine(raw);
        expect(r).toMatchObject({ ok: false, reason });
      });
    }

    it('Meldung nennt den Grund; Gerät und Sequenznummer nur, wenn sie formal taugen', () => {
      expect(parseLogLine(broken[0][1])).toMatchObject({ ok: false, message: 'Zeile enthält einen nicht darstellbaren Wert', deviceId: DEV, seq: 1 });
      const r = parseLogLine(text.replace('"seq":1', '"seq":1e300'));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.seq).toBeUndefined();
      const odd = parseLogLine(signed({ ...valid, sha256: undefined, deviceId: 'Dev A', seq: 2.5 }));
      expect(odd).toMatchObject({ ok: false, deviceId: undefined, seq: undefined });
    });

    it('parseLog legt die Zeile in die Quarantäne und liest den Rest', () => {
      const good = encodeLogLine(valid);
      const r = parseLog(`${broken[0][1]}\n${good}`, 'dev-x.jsonl');
      expect(r.lines.map((l) => l.lineNo)).toEqual([2]);
      expect(r.quarantine).toMatchObject([{ source: 'dev-x.jsonl', line: 1, reason: 'SHAPE' }]);
    });
  });

  it('parseLog sammelt gute Zeilen, Quarantäne (mit Rohtext) und die abgerissene Zeile', () => {
    const good = encodeLogLine(valid);
    const text = `${good}kaputt\n${good}{"v":1`;
    const r = parseLog(text, 'dev-a.jsonl');
    expect(r.lines.map((l) => l.lineNo)).toEqual([1, 3]);
    expect(r.quarantine).toEqual([{ source: 'dev-a.jsonl', line: 2, reason: 'JSON', message: 'Zeile ist kein gültiges JSON', raw: 'kaputt' }]);
    expect(r.torn).toEqual({ source: 'dev-a.jsonl', line: 4, raw: '{"v":1' });
  });
});

describe('patchesToOps: Store-Patches → Ops', () => {
  it('eine Op je Element, Werte aus dem Zustand danach, updatedAt immer dabei', () => {
    const after = item({ title: 'Schwimmen', updatedAt: T + 5 });
    const patches: Patch[] = [{ itemId: 'i1', before: { title: 'Laufen' }, after: { title: 'Schwimmen' } }];
    expect(patchesToOps(patches, H, DEV, { i1: after })).toEqual([patchOp({ title: 'Schwimmen', updatedAt: T + 5 })]);
  });

  it('Platzierung wird vollständig mitgeschickt (null = leer) — sonst mischt LWW Tag und Woche zweier Geräte', () => {
    const after = item({ date: '2026-10-09', week: '2026-W41', updatedAt: T + 1 });
    const ops = patchesToOps([{ itemId: 'i1', before: {}, after: { date: '2026-10-09', week: '2026-W41' } }], H, DEV, { i1: after });
    // r13-g17 (G17-E4): with the estimated duration, which belongs to the placement group
    expect(ops[0].fields).toEqual({ date: '2026-10-09', durationMin: null, end: null, start: null, timeRangeId: null, updatedAt: T + 1, week: '2026-W41' });
    expect(Object.keys(ops[0].fields!).filter((k) => (PLACEMENT_FIELDS as readonly string[]).includes(k))).toHaveLength(PLACEMENT_FIELDS.length);
    expect(checkOp(ops[0])).toBeUndefined();
  });

  it('mehrere Patches auf dasselbe Element werden eine Op', () => {
    const after = item({ title: 'B', sortKey: 'a5' });
    const ops = patchesToOps(
      [
        { itemId: 'i1', before: { title: 'A' }, after: { title: 'B' } },
        { itemId: 'i1', before: { sortKey: 'a0' }, after: { sortKey: 'a5' } },
      ],
      H,
      DEV,
      { i1: after },
    );
    expect(ops).toHaveLength(1);
    expect(Object.keys(ops[0].fields!)).toEqual(['sortKey', 'title', 'updatedAt']);
  });

  it('Existenz-Patches des Stores: Anlegen → put mit allen Feldern, Entfernen → Grabstein', () => {
    const created = item({ id: 'i2', note: 'x' });
    const ops = patchesToOps(
      [
        { itemId: 'i2', before: { id: undefined }, after: { ...created } },
        { itemId: 'i3', before: { ...item({ id: 'i3' }) }, after: { id: undefined } },
      ],
      H,
      DEV,
      { i2: created },
    );
    expect(ops[0]).toMatchObject({ entity: 'item', id: 'i2', kind: 'put' });
    expect(ops[0].fields).toMatchObject({ title: 'Laufen', note: 'x', date: null, doneAt: null });
    expect(ops[1]).toEqual({ hlc: H, deviceId: DEV, entity: 'item', id: 'i3', kind: 'del' });
  });

  it('Patches auf Elemente, die es danach nicht gibt, entfallen wie im Store', () => {
    expect(patchesToOps([{ itemId: 'weg', before: {}, after: { title: 'x' } }], H, DEV, {})).toEqual([]);
  });
});

describe('weitere Op-Erzeuger', () => {
  it('putOps setzt fehlende optionale Felder auf null; Verknüpfung bekommt linkId', () => {
    const [col] = putOps('column', [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }], H, DEV);
    // r12s/p13: the optional compartments of a column are a field too – missing = null like every optional field
    // r13-u5w1: the kind of the compartments likewise
    expect(col.fields).toEqual({ colorKey: 'green', createdAt: T, name: 'Sport', order: 0, slots: null, slotMode: null, updatedAt: T });
    const [tr] = putOps('timeRange', [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }], H, DEV);
    expect(tr.fields!.colorKey).toBeNull();
    const [link] = putOps('itemDocument', [{ itemId: 'i1', documentId: 'd1', sort: 0 }], H, DEV);
    expect(link.id).toBe(linkId('i1', 'd1'));
    expect(checkOp(link)).toBeUndefined();
    expect(unlinkOps([{ itemId: 'i1', documentId: 'd1' }], H, DEV)[0]).toMatchObject({ entity: 'itemDocument', id: 'i1|d1', kind: 'del' });
  });

  it('settingsToOps: gerätelokale Schlüssel (Entscheidung 32, Theme, Dichte) wandern nie', () => {
    expect(settingsToOps({ hiddenColumnIds: ['c1'], theme: 'deep', density: 'compact', hud: true }, H, DEV)).toEqual([]);
    const [op] = settingsToOps({ snapMinutes: 30, hiddenColumnIds: ['c1'], weekEdgeDirection: 'leftIsNext' }, H, DEV);
    expect(op.fields).toEqual({ snapMinutes: 30, weekEdgeDirection: 'leftIsNext' });
    expect(checkOp(op)).toBeUndefined();
    expect(syncedSettingsOf({ snapMinutes: 15, theme: 'lite' })).toEqual({ snapMinutes: 15 });
  });

  it('diffToOps: neu → put, weg → Grabstein, geändert → patch nur der Felder (Platzierung vollständig)', () => {
    const before = { ...emptySyncData(), items: [item(), item({ id: 'i2' })], settings: { snapMinutes: 15 as const } };
    const after = {
      ...emptySyncData(),
      items: [item({ date: '2026-10-08', updatedAt: T + 1 }), item({ id: 'i4' })],
      settings: { snapMinutes: 30 as const },
    };
    const ops = diffToOps(before, after, H, DEV);
    expect(ops.map((o) => `${o.kind}:${o.entity}:${o.id}`)).toEqual(['del:item:i2', 'patch:item:i1', 'put:item:i4', 'patch:settings:settings']);
    // r13-g17 (G17-E4): the estimated duration belongs to the placement group
    expect(Object.keys(ops[1].fields!).sort()).toEqual(['date', 'durationMin', 'end', 'start', 'timeRangeId', 'updatedAt', 'week']);
    for (const op of ops) expect(checkOp(op), `${op.kind}:${op.id}`).toBeUndefined();
    expect(stateToOps(after, H, DEV).every((o) => o.kind === 'put' || o.entity === 'settings')).toBe(true);
  });
});
