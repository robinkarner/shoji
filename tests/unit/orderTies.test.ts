// Gleichstand der Zahlen-Reihenfolgen (r13-s1b Anforderung 3, DMG-08): Zwei Geräte vergeben offline dieselbe `order` bzw.
// dieselbe `sort` (beide hängen eine Spalte, einen Zeitbereich, eine Pinnwand an, beide verknüpfen ein Dokument). Danach ordnen
// Abgleich, Store, Spaltenhelfer und Export bei gleicher Zahl nach Id – überall gleich, unabhängig davon, wer zuerst kam.

import { describe, expect, it } from 'vitest';

import { removalTargets } from '../../src/core/domain/columns';
import { sortedLinks } from '../../src/core/domain/documents';
import { byItemThenLinkSort, byLinkSort, byOrderThenId } from '../../src/core/domain/order';
import type { Canvas, Column, Document, Item, ItemDocument, TimeRange } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { runSync } from '../../src/core/sync/engine';
import { packHlc } from '../../src/core/sync/hlc';
import { diffSyncData } from '../../src/core/sync/materialize';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';

const T = Date.UTC(2026, 9, 26, 9, 0, 0);
const column = (id: string, order: number): Column => ({ id, name: id, colorKey: 'blue', order, createdAt: T, updatedAt: T });
const range = (id: string, from: string, to: string, order: number): TimeRange => ({ id, name: id, from, to, order });
const canvas = (id: string, order: number): Canvas => ({ id, title: id, order, createdAt: T, updatedAt: T });
const item: Item = { id: 'i1', title: 'Laufen', columnId: 'c0', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T };
const doc = (id: string): Document => ({ id, title: id, markdown: id, kind: 'document', createdAt: T, updatedAt: T });

/** Ein Gerät legt seinen Teil an und gleicht ab (Ops aus dem Vergleich leer → Stand). */
async function upload(folder: MemoryTransport, device: string, wall: number, data: SyncData) {
  const ops = diffToOps(emptySyncData(), data, packHlc({ wall, counter: 0, node: device }), device);
  return runSync(folder, { outbox: ops }, device, () => wall);
}

describe('Gleiche order/sort von zwei Geräten: nach Id, überall gleich', () => {
  it('Abgleich: Spalten, Zeitbereiche, Pinnwände und Verknüpfungen in derselben Reihenfolge, egal wer zuerst abgleicht', async () => {
    const shared: SyncData = { ...emptySyncData(), columns: [column('c0', 0)], items: [item], documents: [doc('doc-a'), doc('doc-z')] };
    const onB: SyncData = {
      ...emptySyncData(),
      columns: [column('col-z', 1)],
      timeRanges: [range('tr-z', '08:00', '09:00', 3)],
      canvases: [canvas('cv-z', 1)],
      itemDocuments: [{ itemId: 'i1', documentId: 'doc-z', sort: 0 }],
    };
    const onA: SyncData = {
      ...emptySyncData(),
      columns: [column('col-a', 1)],
      timeRanges: [range('tr-a', '10:00', '11:00', 3)],
      canvases: [canvas('cv-a', 1)],
      itemDocuments: [{ itemId: 'i1', documentId: 'doc-a', sort: 0 }],
    };
    const results = [];
    for (const order of [
      ['dev-b', 'dev-a'],
      ['dev-a', 'dev-b'],
    ]) {
      const folder = new MemoryTransport();
      await upload(folder, 'dev-s', T, shared);
      for (const [k, device] of order.entries()) await upload(folder, device, T + 10 + k, device === 'dev-a' ? onA : onB);
      results.push((await runSync(folder, { outbox: [] }, 'dev-c', () => T + 100)).data);
    }
    for (const data of results) {
      expect(data.columns.map((c) => c.id)).toEqual(['c0', 'col-a', 'col-z']);
      expect(data.timeRanges.map((t) => t.id)).toEqual(['tr-a', 'tr-z']);
      expect(data.canvases.map((c) => c.id)).toEqual(['cv-a', 'cv-z']);
      expect(data.itemDocuments.map((l) => l.documentId)).toEqual(['doc-a', 'doc-z']);
    }
    expect(results[1]).toEqual(results[0]);
  });

  it('Helfer: Vergleiche, Löschziele der Spalten und Verknüpfungen eines Elements', () => {
    const cols = [column('col-z', 1), column('c0', 0), column('col-a', 1)];
    expect([...cols].sort(byOrderThenId).map((c) => c.id)).toEqual(['c0', 'col-a', 'col-z']);
    expect([...cols].reverse().sort(byOrderThenId).map((c) => c.id)).toEqual(['c0', 'col-a', 'col-z']);
    expect(removalTargets(cols, [], 'c0').map((t) => t.column.id)).toEqual(['col-a', 'col-z']);
    const links: ItemDocument[] = [
      { itemId: 'i2', documentId: 'd1', sort: 0 },
      { itemId: 'i1', documentId: 'dz', sort: 1 },
      { itemId: 'i1', documentId: 'da', sort: 1 },
    ];
    expect(sortedLinks(links.filter((l) => l.itemId === 'i1')).map((l) => l.documentId)).toEqual(['da', 'dz']);
    expect([...links].sort(byItemThenLinkSort).map((l) => `${l.itemId}/${l.documentId}`)).toEqual(['i1/da', 'i1/dz', 'i2/d1']);
    expect(byLinkSort(links[1], links[2])).toBeGreaterThan(0);
  });

  it('Export und Laden: gleiche order nach Id, Verknüpfungen nach Element, sort und Dokument', async () => {
    const repo = createRepository(createDb(`order-ties-${Date.now()}`));
    await repo.putColumns([column('col-z', 1), column('c0', 0), column('col-a', 1)]);
    await repo.putTimeRanges([range('tr-z', '08:00', '09:00', 3), range('tr-a', '10:00', '11:00', 3)]);
    await repo.putItems([item]);
    for (const d of [doc('doc-z'), doc('doc-a')]) await repo.documents.put(d);
    await repo.documents.link({ itemId: 'i1', documentId: 'doc-z', sort: 0 });
    await repo.documents.link({ itemId: 'i1', documentId: 'doc-a', sort: 0 });
    const meta = await repo.loadMeta();
    expect(meta.columns.map((c) => c.id)).toEqual(['c0', 'col-a', 'col-z']);
    expect(meta.timeRanges.map((t) => t.id)).toEqual(['tr-a', 'tr-z']);
    const bundle = JSON.parse(await repo.exportJson()) as SyncData;
    expect(bundle.columns.map((c) => c.id)).toEqual(['c0', 'col-a', 'col-z']);
    expect(bundle.timeRanges.map((t) => t.id)).toEqual(['tr-a', 'tr-z']);
    expect(bundle.itemDocuments.map((l) => l.documentId)).toEqual(['doc-a', 'doc-z']);
    // der Abgleich sieht im exportierten Stand keinen Unterschied zum Ergebnis eines anderen Geräts mit anderer Ablage
    const reordered = { ...emptySyncData(), columns: [...bundle.columns].reverse() };
    expect(diffSyncData({ ...emptySyncData(), columns: bundle.columns }, reordered, []).changes).toBe(0);
  });
});
