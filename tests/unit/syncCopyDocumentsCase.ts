// One case of P-SR2-3 (r13-sr2 requirement 3; syncCopyDocuments.test.ts at the real size, syncCopyDocumentsProperty.test.ts as a
// property): A and B write concurrent versions of one document from the same text; together over DOCUMENT_MAX_BYTES the other one
// becomes one document of its own; both texts complete and exactly once on every device, linked like the original, also when two
// devices see the limit at once and after a third device edits the original. Sizes in 1/200 of the limit (1 kB at 200 kB).
import { expect } from 'vitest';

import { DOCUMENT_MAX_BYTES } from '../../src/core/domain/limits';
import { utf8Size } from '../../src/core/domain/markdownBlocks';
import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import type { Column, Document, Item, ItemDocument } from '../../src/core/domain/types';
import { copyDocumentOrigin } from '../../src/core/sync/copyDocuments';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { ICLOUD_ADAPTER } from './syncAdapters';
import { dataText, StoreDevice } from './syncStoreDevice';

export interface CopyCase {
  /** Sizes of the two versions in 1/200 of the limit (together over or under it). */
  sizeA: number;
  sizeB: number;
  bFirst: boolean;
  /** A and C see the limit at the same time (both write the copy before one sees the other's). */
  together: boolean;
  /** A third device edits the original afterwards. */
  thirdEdits: boolean;
  linked: boolean;
  delayed: boolean;
  noSnapshot: boolean[];
}

type Dev = 'A' | 'B' | 'C';
const IDS: Record<Dev, string> = { A: 'dev-a', B: 'dev-b', C: 'dev-c' };
const T = Date.UTC(2026, 10, 2, 8, 0, 0);

export const copyStats = { cases: 0, over: 0, under: 0, together: 0, thirdEdits: 0, delayed: 0, linked: 0 };

export async function runCopyCase(c: CopyCase): Promise<void> {
  const unit = DOCUMENT_MAX_BYTES / 200;
  const bed = c.delayed ? await ICLOUD_ADAPTER.create() : undefined;
  const memory = new MemoryTransport();
  const transportOf = (d: Dev): SyncTransport => (bed ? bed.device(IDS[d]) : memory);
  let t = bed ? bed.now() : T;
  const T0 = t;
  const devices: Record<Dev, StoreDevice> = { A: new StoreDevice(IDS.A, transportOf('A')), B: new StoreDevice(IDS.B, transportOf('B')), C: new StoreDevice(IDS.C, transportOf('C')) };
  const column: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 };
  const doc: Document = { id: 'd1', title: 'Plan', markdown: 'Anfang', kind: 'document', colorKey: 'blue', createdAt: T0, updatedAt: T0 };
  const item: Item = { id: 'x1', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0 };
  const link: ItemDocument = { itemId: 'x1', documentId: 'd1', sort: 0 };
  const seed: SyncData = { ...emptySyncData(), columns: [column], items: [item], documents: [doc], itemDocuments: c.linked ? [link] : [] };
  const textA = `«A» ${'a'.repeat(c.sizeA * unit)}`;
  const textB = `«B» ${'b'.repeat(c.sizeB * unit)}`;
  let k = 0;
  const sync = async (d: Dev) => {
    t += 3000;
    if (bed) await bed.wait(3000);
    const r = await devices[d].sync(t, c.noSnapshot[k++ % c.noSnapshot.length] ? { noSnapshot: true } : {});
    expect(r.invalid).toEqual([]);
    return r;
  };
  const settle = async () => {
    if (bed) await bed.settle();
  };
  const write = (d: Dev, text: string) => devices[d].edit((x) => ({ ...x, documents: x.documents.map((y) => (y.id === 'd1' ? { ...y, markdown: text, updatedAt: t } : y)) }));

  devices.A.edit(() => seed);
  await sync('A');
  await settle();
  await sync('B');
  await sync('C');
  // A and B write concurrently (each from „Anfang“)
  write('A', textA);
  write('B', textB);
  for (const d of c.bFirst ? (['B', 'A'] as const) : (['A', 'B'] as const)) await sync(d);
  await settle();
  if (c.together) {
    await sync('B');
    await Promise.all([sync('A'), sync('C')]);
    copyStats.together++;
  }
  for (let round = 0; round < 3; round++) {
    await settle();
    for (const d of ['A', 'B', 'C'] as const) await sync(d);
  }
  // C edits the original as it shows it (its op names the shown heads as base) – where the editor lets it (within the limit)
  const shown = devices.C.data.documents.find((y) => y.id === 'd1')?.markdown ?? '';
  if (c.thirdEdits && utf8Size(`${shown}\n\nvon C`) <= DOCUMENT_MAX_BYTES) {
    devices.C.edit((x) => ({ ...x, documents: x.documents.map((y) => (y.id === 'd1' ? { ...y, markdown: `${y.markdown}\n\nvon C`, updatedAt: t } : y)) }));
    for (let round = 0; round < 3; round++) {
      await settle();
      for (const d of ['C', 'A', 'B'] as const) await sync(d);
    }
    copyStats.thirdEdits++;
  }
  await settle();
  for (const d of ['A', 'B', 'C'] as const) await sync(d);
  for (const d of ['A', 'B', 'C'] as const) expect(devices[d].results[devices[d].results.length - 1].appended, `${d} quiet`).toBe(0);

  const finals = (['A', 'B', 'C'] as const).map((d) => dataText(devices[d].data));
  expect(finals[1]).toBe(finals[0]);
  expect(finals[2]).toBe(finals[0]);
  const data = devices.A.data;
  const original = data.documents.find((d) => d.id === 'd1')!;
  expect(utf8Size(original.markdown)).toBeLessThanOrEqual(DOCUMENT_MAX_BYTES);
  const copies = data.documents.filter((d) => copyDocumentOrigin(d.id) === 'd1');
  const all = data.documents.map((d) => d.markdown).join('\n');
  // both texts complete, each exactly once
  for (const [marker, text] of [['«A»', textA], ['«B»', textB]] as const) {
    expect(all.split(marker).length - 1, marker).toBe(1);
    expect(all.includes(text), `${marker} whole`).toBe(true);
  }
  // over the limit when the composed text would be (the label has the same length for both devices and both dates)
  const over = utf8Size(appendConflictCopy(textA, textB, 'Gerät dev-a, 2026-11-02 08:00 UTC')) > DOCUMENT_MAX_BYTES;
  if (over) {
    expect(copies).toHaveLength(1);
    const copy = copies[0];
    expect(copy.title.startsWith('Plan (Konfliktkopie Gerät dev-')).toBe(true);
    expect(copy).toMatchObject({ kind: 'document', colorKey: 'blue' });
    expect(data.itemDocuments.filter((l) => l.documentId === copy.id).map((l) => l.itemId)).toEqual(c.linked ? ['x1'] : []);
    copyStats.over++;
  } else {
    expect(copies).toHaveLength(0);
    copyStats.under++;
  }
  copyStats.cases++;
  if (c.delayed) copyStats.delayed++;
  if (c.linked) copyStats.linked++;
}
